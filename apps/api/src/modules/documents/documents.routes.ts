import { Router } from 'express';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth';
import { enforceSingleDevice } from '../../middleware/device';
import { assertActiveNoteEntitlement, ensureIndividualizedPdf } from '../../services/pdf.service';
import { createShortLivedGeneratedUrl, downloadPrivateMasterBuffer } from '../../services/storage.service';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { recordAuditLog } from '../../utils/audit';

export const documentsRouter = Router();

// All protected document endpoints enforce: Auth + Verified Email + Active Single Device + Non-expired Entitlement
documentsRouter.post(
  '/:purchaseId/access',
  requireAuth,
  requireVerifiedEmail,
  enforceSingleDevice,
  async (req, res, next) => {
    try {
      const { purchase, entitlement, note } = await assertActiveNoteEntitlement(
        req.user!.id,
        req.params.purchaseId
      );

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: 'STUDENT',
        action: 'PROTECTED_PDF_VIEWER_OPENED',
        entityType: 'PURCHASE',
        entityId: purchase.id,
        metadata: { noteId: note.id, deviceId: req.deviceId },
        ipAddress: req.ip,
      });

      return sendSuccess(res, {
        purchaseId: purchase.id,
        purchaseCode: purchase.purchase_code,
        noteId: note.id,
        title: note.title,
        pageCount: note.page_count,
        accessMode: note.access_mode,
        expiresAt: entitlement.expires_at,
        watermarkBanner: `${req.user!.fullName} • ${req.user!.email} • ${purchase.purchase_code}`,
      });
    } catch (err) {
      return next(err);
    }
  }
);

// Streams PDF bytes for in-browser PDF.js viewer with strict no-cache headers
documentsRouter.get(
  '/:purchaseId/pages/:page',
  requireAuth,
  requireVerifiedEmail,
  enforceSingleDevice,
  async (req, res, next) => {
    try {
      const pageNum = Number(req.params.page);
      const { note } = await assertActiveNoteEntitlement(req.user!.id, req.params.purchaseId);
      if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > note.page_count) {
        return next(Errors.badRequest('Requested page number is out of bounds'));
      }

      const { data: noteFile } = await supabaseAdmin
        .from('note_files')
        .select('note_versions(storage_object_key)')
        .eq('note_id', note.id)
        .single();

      const ver = Array.isArray(noteFile?.note_versions) ? noteFile?.note_versions[0] : noteFile?.note_versions;
      if (!ver?.storage_object_key) {
        return next(Errors.notFound('Master PDF file not found'));
      }

      const pdfBuffer = await downloadPrivateMasterBuffer(ver.storage_object_key);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(pdfBuffer);
    } catch (err) {
      return next(err);
    }
  }
);

// Authorized individualized watermarked + AES-256 encrypted PDF download
documentsRouter.post(
  '/:purchaseId/download',
  requireAuth,
  requireVerifiedEmail,
  enforceSingleDevice,
  async (req, res, next) => {
    try {
      const { purchase, note } = await assertActiveNoteEntitlement(req.user!.id, req.params.purchaseId);
      if (note.access_mode === 'VIEW_ONLY') {
        return next(
          Errors.forbidden('This note is configured as strict browser View-Only and cannot be downloaded.')
        );
      }

      const artifact = await ensureIndividualizedPdf({
        userId: req.user!.id,
        purchaseId: purchase.id,
        noteId: note.id,
      });

      const downloadUrl = await createShortLivedGeneratedUrl(
        artifact.supabase_object_path,
        120,
        `${note.title.replace(/[^a-zA-Z0-9_-]/g, '_')}_${purchase.purchase_code}.pdf`
      );

      await supabaseAdmin
        .from('generated_files')
        .update({
          download_count: (artifact.download_count ?? 0) + 1,
          last_downloaded_at: new Date().toISOString(),
        })
        .eq('id', artifact.id);

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: 'STUDENT',
        action: 'WATERMARKED_PDF_DOWNLOADED',
        entityType: 'GENERATED_FILE',
        entityId: artifact.id,
        metadata: { purchaseId: purchase.id, noteId: note.id, deviceId: req.deviceId },
        ipAddress: req.ip,
      });

      return sendSuccess(res, {
        downloadUrl,
        expiresInSeconds: 120,
        sha256Hash: artifact.sha256_hash,
        isEncrypted: artifact.is_encrypted,
        notice: 'Your individual PDF unlock password has been sent to your verified email address.',
      });
    } catch (err) {
      return next(err);
    }
  }
);

// Re-send individualized PDF password to student's verified email
documentsRouter.post(
  '/:purchaseId/password',
  requireAuth,
  requireVerifiedEmail,
  enforceSingleDevice,
  async (req, res, next) => {
    try {
      const { purchase, note } = await assertActiveNoteEntitlement(req.user!.id, req.params.purchaseId);
      await ensureIndividualizedPdf({
        userId: req.user!.id,
        purchaseId: purchase.id,
        noteId: note.id,
        resendPasswordEmail: true,
      });

      return sendSuccess(
        res,
        { sent: true },
        'Your individual PDF password has been sent to your verified email address.'
      );
    } catch (err) {
      return next(err);
    }
  }
);

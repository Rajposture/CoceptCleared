import { env } from '../config/env';
import { supabaseAdmin } from '../config/supabase';
import { Errors } from '../utils/errors';
import { decryptSecret, encryptSecret, generatePdfUserPassword } from '../utils/crypto';
import { sendPdfPasswordEmail } from './email.service';
import { recordAuditLog } from '../utils/audit';
import {
  downloadPrivateMasterBuffer,
  runSmartStorageCleanup,
  uploadPrivateGeneratedPdf,
} from './storage.service';
import { watermarkPdfInNode } from '../utils/pdfWatermark';
import { logger } from '../middleware/requestLogger';

export async function assertActiveNoteEntitlement(userId: string, purchaseId: string) {
  const { data: purchase, error: pErr } = await supabaseAdmin
    .from('purchases')
    .select('id, purchase_code, user_id, product_id')
    .eq('id', purchaseId)
    .single();

  if (pErr || !purchase) {
    throw Errors.notFound('Purchase record not found');
  }

  if (purchase.user_id !== userId) {
    throw Errors.forbidden('You do not own this purchase.');
  }

  const nowIso = new Date().toISOString();
  const { data: entitlement } = await supabaseAdmin
    .from('entitlements')
    .select('id, status, expires_at, reference_id, product_type')
    .eq('purchase_id', purchaseId)
    .eq('user_id', userId)
    .maybeSingle();

  if (!entitlement || entitlement.product_type !== 'NOTE') {
    throw Errors.forbidden('No valid document entitlement associated with this purchase.');
  }

  if (entitlement.status !== 'ACTIVE' || new Date(entitlement.expires_at) <= new Date(nowIso)) {
    throw Errors.forbidden('Your access to this document has expired or been revoked.');
  }

  const { data: note } = await supabaseAdmin
    .from('notes')
    .select('id, title, access_mode, page_count, status')
    .eq('id', entitlement.reference_id)
    .single();

  if (!note) {
    throw Errors.notFound('Note metadata not found');
  }

  return { purchase, entitlement, note };
}

export async function ensureIndividualizedPdf(params: {
  userId: string;
  purchaseId: string;
  noteId: string;
  resendPasswordEmail?: boolean;
}) {
  const { data: user } = await supabaseAdmin
    .from('profiles')
    .select('id, email, full_name, email_verified')
    .eq('id', params.userId)
    .single();

  if (!user) {
    throw Errors.forbidden('Verified email is required before generating individualized PDFs.');
  }

  if (!user.email_verified) {
    const { data: authUserRes } = await supabaseAdmin.auth.admin.getUserById(params.userId);
    if (authUserRes?.user?.email_confirmed_at) {
      await supabaseAdmin.from('profiles').update({ email_verified: true }).eq('id', params.userId);
    } else {
      throw Errors.forbidden('Verified email is required before generating individualized PDFs.');
    }
  }

  const { data: purchase } = await supabaseAdmin
    .from('purchases')
    .select('id, purchase_code, user_id')
    .eq('id', params.purchaseId)
    .single();
  if (!purchase || purchase.user_id !== params.userId) {
    throw Errors.forbidden('Invalid purchase ownership');
  }

  const { data: note } = await supabaseAdmin
    .from('notes')
    .select('id, title, access_mode')
    .eq('id', params.noteId)
    .single();
  if (!note) {
    throw Errors.notFound('Note not found');
  }

  const { data: noteFile } = await supabaseAdmin
    .from('note_files')
    .select('active_version_id, note_versions(id, version_number, storage_object_key)')
    .eq('note_id', params.noteId)
    .single();

  const versionRow = Array.isArray(noteFile?.note_versions)
    ? noteFile?.note_versions[0]
    : noteFile?.note_versions;

  if (!versionRow) {
    throw Errors.notFound('Active PDF version not found for this note');
  }

  // Retrieve or generate encrypted password credential (NEVER stored in plaintext)
  let { data: cred } = await supabaseAdmin
    .from('access_credentials')
    .select('*')
    .eq('purchase_id', params.purchaseId)
    .eq('note_id', params.noteId)
    .maybeSingle();

  let plainPdfPassword: string;
  if (!cred) {
    plainPdfPassword = generatePdfUserPassword(14);
    const sealed = encryptSecret(plainPdfPassword);
    const { data: insertedCred, error: credErr } = await supabaseAdmin
      .from('access_credentials')
      .insert({
        user_id: params.userId,
        purchase_id: params.purchaseId,
        note_id: params.noteId,
        encrypted_password: sealed.ciphertextHex,
        iv_hex: sealed.ivHex,
        auth_tag_hex: sealed.authTagHex,
        password_fingerprint: sealed.fingerprint,
        delivered_to_email: user.email,
      })
      .select('*')
      .single();

    if (credErr || !insertedCred) {
      if (credErr?.code === '23505') {
        const { data: racedCred } = await supabaseAdmin
          .from('access_credentials')
          .select('*')
          .eq('purchase_id', params.purchaseId)
          .eq('note_id', params.noteId)
          .maybeSingle();
        if (racedCred) {
          cred = racedCred;
          plainPdfPassword = decryptSecret(racedCred.encrypted_password, racedCred.iv_hex, racedCred.auth_tag_hex);
        } else {
          throw new Error(`Failed to store encrypted PDF credential: ${credErr.message}`);
        }
      } else {
        throw new Error(`Failed to store encrypted PDF credential: ${credErr?.message}`);
      }
    } else {
      cred = insertedCred;
    }
  } else {
    plainPdfPassword = decryptSecret(cred.encrypted_password, cred.iv_hex, cred.auth_tag_hex);
  }

  // Check if non-expired individualized artifact already exists for this version
  const { data: existingArtifact } = await supabaseAdmin
    .from('generated_files')
    .select('*')
    .eq('purchase_id', params.purchaseId)
    .eq('note_id', params.noteId)
    .eq('note_version_id', versionRow.id)
    .is('purged_at', null)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();

  const hasNonPersonalWatermark =
    typeof existingArtifact?.watermark_text === 'string' &&
    existingArtifact.watermark_text.startsWith('ConceptCleared Protected Content | Ref: ');
  if (existingArtifact && hasNonPersonalWatermark) {
    if (params.resendPasswordEmail) {
      await sendPdfPasswordEmail({
        userId: user.id,
        to: user.email,
        studentName: user.full_name,
        noteTitle: note.title,
        purchaseCode: purchase.purchase_code,
        pdfPassword: plainPdfPassword,
      });
    }
    return existingArtifact;
  }

  const destinationPath = `${params.userId}/${params.purchaseId}/v${versionRow.version_number}.pdf`;
  const expiresAt = new Date(Date.now() + env.GENERATED_PDF_TTL_HOURS * 60 * 60 * 1000).toISOString();

  let processed: {
    supabase_object_path: string;
    sha256_hash: string;
    page_count: number;
    file_size_bytes: number;
    watermark_text: string;
    is_encrypted: boolean;
  } | null = null;
  let generatedStorageObjId: string | null = null;

  // 1. Attempt external Python PDF processor ONLY when explicitly configured for non-local production or reachable
  const isLocalFallbackInProd =
    env.NODE_ENV === 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(env.PDF_PROCESSOR_URL);

  if (!isLocalFallbackInProd && env.PDF_PROCESSOR_URL) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(`${env.PDF_PROCESSOR_URL}/api/v1/pdf/personalize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Secret': env.PDF_PROCESSOR_SECRET,
        },
        signal: controller.signal,
        body: JSON.stringify({
          storage_object_key: versionRow.storage_object_key,
          supabase_destination_path: destinationPath,
          purchase_id: purchase.purchase_code,
          user_password: plainPdfPassword,
          encrypt_pdf: true,
          allow_printing: true,
        }),
      });

      if (resp.ok) {
        processed = (await resp.json()) as {
          supabase_object_path: string;
          sha256_hash: string;
          page_count: number;
          file_size_bytes: number;
          watermark_text: string;
          is_encrypted: boolean;
        };
      } else {
        logger.warn({ status: resp.status }, 'External PDF processor returned non-200; using built-in Node watermarker');
      }
    } catch (err) {
      logger.warn({ err }, 'External PDF processor unreachable; using built-in Node watermarker');
    } finally {
      clearTimeout(timeout);
    }
  }

  // 2. Built-in pure-Node.js pdf-lib watermarker (zero external service dependency, guaranteed watermark on every page)
  if (!processed) {
    const masterBuffer = await downloadPrivateMasterBuffer(versionRow.storage_object_key);
    const wm = await watermarkPdfInNode({
      masterPdfBuffer: masterBuffer,
      purchaseCode: purchase.purchase_code,
      noteTitle: note.title,
    });

    const uploaded = await uploadPrivateGeneratedPdf({
      objectKey: destinationPath,
      buffer: wm.buffer,
      uploadedBy: params.userId,
      retentionExpiresAt: expiresAt,
    });
    generatedStorageObjId = uploaded.storageObjectId;

    processed = {
      supabase_object_path: destinationPath,
      sha256_hash: wm.sha256Hash,
      page_count: wm.pageCount,
      file_size_bytes: wm.fileSizeBytes,
      watermark_text: wm.watermarkText,
      is_encrypted: false,
    };
  }

  // Persist storage_objects row if generated via external Python service
  if (!generatedStorageObjId) {
    const { data: generatedStorageObj } = await supabaseAdmin
      .from('storage_objects')
      .upsert(
        {
          provider: 'SUPABASE_STORAGE',
          bucket_name: env.SUPABASE_GENERATED_BUCKET,
          object_key: processed.supabase_object_path,
          mime_type: 'application/pdf',
          file_size_bytes: processed.file_size_bytes,
          sha256_hash: processed.sha256_hash,
          is_private: true,
          uploaded_by: params.userId,
          retention_expires_at: expiresAt,
          deleted_at: null,
        },
        { onConflict: 'provider,bucket_name,object_key' }
      )
      .select('id')
      .single();
    generatedStorageObjId = generatedStorageObj?.id ?? null;
  }

  const { data: artifact, error: artErr } = await supabaseAdmin
    .from('generated_files')
    .upsert(
      {
        purchase_id: params.purchaseId,
        note_id: params.noteId,
        note_version_id: versionRow.id,
        user_id: params.userId,
        storage_object_id: generatedStorageObjId,
        supabase_object_path: processed.supabase_object_path,
        sha256_hash: processed.sha256_hash,
        watermark_text: processed.watermark_text,
        is_encrypted: processed.is_encrypted,
        expires_at: expiresAt,
        purged_at: null,
      },
      { onConflict: 'purchase_id,note_id,note_version_id' }
    )
    .select('*')
    .single();

  if (artErr || !artifact) {
    throw new Error(`Failed to record generated artifact: ${artErr?.message}`);
  }

  // Only send unlock password email when AES-256 password encryption was applied; never fail download on SMTP issues
  if (processed.is_encrypted) {
    try {
      await sendPdfPasswordEmail({
        userId: user.id,
        to: user.email,
        studentName: user.full_name,
        noteTitle: note.title,
        purchaseCode: purchase.purchase_code,
        pdfPassword: plainPdfPassword,
      });
      await supabaseAdmin
        .from('access_credentials')
        .update({ delivered_at: new Date().toISOString() })
        .eq('id', cred.id);
    } catch (emailErr) {
      logger.warn({ emailErr }, 'PDF password email failed to dispatch');
    }
  }

  await recordAuditLog({
    actorId: params.userId,
    actorRole: 'STUDENT',
    action: 'INDIVIDUALIZED_PDF_GENERATED',
    entityType: 'GENERATED_FILE',
    entityId: artifact.id,
    metadata: { purchaseId: params.purchaseId, noteId: params.noteId, sha256: processed.sha256_hash },
  });

  // Opportunistically sweep expired generated/temp files in the background
  void runSmartStorageCleanup({ forceAllGenerated: false, limit: 20 }).catch(() => undefined);

  return artifact;
}

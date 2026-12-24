import { supabaseAdmin } from '../config/supabase';
import { ensureIndividualizedPdf } from './pdf.service';
import {
  deleteSupabaseGeneratedFile,
  purgeAbandonedOrders,
  purgeExpiredChatData,
  purgeExpiredTempFiles,
  purgeOldSystemLogs,
  purgeSupersededNoteVersions,
} from './storage.service';
import { logger } from '../middleware/requestLogger';

export async function processPendingBackgroundJobs(limit = 25) {
  // 1. Run SQL maintenance sweep (expired entitlements, expired enrollments, expired orders)
  const { data: maintenanceSummary } = await supabaseAdmin.rpc('run_maintenance_jobs');

  // 2. Purge expired generated PDFs past retention window
  const nowIso = new Date().toISOString();
  const { data: expiredArtifacts } = await supabaseAdmin
    .from('generated_files')
    .select('id, supabase_object_path')
    .is('purged_at', null)
    .lt('expires_at', nowIso)
    .limit(50);

  let purgedFiles = 0;
  for (const file of expiredArtifacts ?? []) {
    try {
      await deleteSupabaseGeneratedFile(file.supabase_object_path);
      await supabaseAdmin.from('generated_files').update({ purged_at: nowIso }).eq('id', file.id);
      purgedFiles += 1;
    } catch (err) {
      logger.warn({ err, fileId: file.id }, 'Temporary generated PDF cleanup failed; will retry');
    }
  }

  // 2b. Purge expired temporary files tracked in storage_objects
  let purgedTempFiles = 0;
  try {
    purgedTempFiles = await purgeExpiredTempFiles(50);
  } catch (err) {
    logger.warn({ err }, 'Temporary storage cleanup failed; will retry');
  }

  // 2c. Auto-expire 7-day chat messages & photos, >14-day logs, abandoned orders, and old PDF versions
  const [chatCleanup, logCleanup, purgedAbandonedOrders, purgedSupersededVersions] = await Promise.all([
    purgeExpiredChatData({ limit: 250 }).catch(() => ({ purgedChatMessages: 0, purgedChatImages: 0 })),
    purgeOldSystemLogs().catch(() => ({ prunedLogRows: 0 })),
    purgeAbandonedOrders().catch(() => 0),
    purgeSupersededNoteVersions({ limit: 25 }).catch(() => 0),
  ]);

  // 3. Process queued jobs from PostgreSQL background_jobs table
  const { data: jobs } = await supabaseAdmin
    .from('background_jobs')
    .select('*')
    .in('status', ['PENDING', 'FAILED'])
    .lte('run_after', nowIso)
    .order('created_at', { ascending: true })
    .limit(limit);

  let processedCount = 0;
  for (const job of jobs ?? []) {
    if (job.attempts >= job.max_attempts) continue;

    await supabaseAdmin
      .from('background_jobs')
      .update({ status: 'RUNNING', attempts: job.attempts + 1, started_at: new Date().toISOString() })
      .eq('id', job.id);

    try {
      if (job.job_type === 'GENERATE_WATERMARKED_PDF') {
        const payload = job.payload as { purchaseId: string; noteId: string; userId: string };
        await ensureIndividualizedPdf({
          userId: payload.userId,
          purchaseId: payload.purchaseId,
          noteId: payload.noteId,
        });
      }

      await supabaseAdmin
        .from('background_jobs')
        .update({ status: 'COMPLETED', completed_at: new Date().toISOString(), last_error: null })
        .eq('id', job.id);
      processedCount += 1;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown job failure';
      const backoffMinutes = Math.pow(2, job.attempts + 1) * 5;
      await supabaseAdmin
        .from('background_jobs')
        .update({
          status: 'FAILED',
          last_error: errMsg,
          run_after: new Date(Date.now() + backoffMinutes * 60 * 1000).toISOString(),
        })
        .eq('id', job.id);
    }
  }

  return {
    maintenanceSummary,
    purgedFiles,
    purgedTempFiles,
    purgedChatMessages: chatCleanup.purgedChatMessages,
    purgedChatImages: chatCleanup.purgedChatImages,
    prunedLogRows: logCleanup.prunedLogRows,
    purgedAbandonedOrders,
    purgedSupersededVersions,
    processedJobs: processedCount,
  };
}

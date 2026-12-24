import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';

export const referralsRouter = Router();

const REFERRAL_GOAL = 3;
const PROFILE_KEY_PREFIX = 'referral_profile:';
const CODE_KEY_PREFIX = 'referral_code:';

interface ReferralProfileRecord {
  code: string;
  referredByUserId: string | null;
  referredByCode: string | null;
  invitedUserIds: string[];
  rewardUnlockedAt: string | null;
  createdAt: string;
}

interface ReferralCodeRecord {
  userId: string;
  referrerName: string;
  createdAt: string;
}

const claimSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{4,24}$/, 'Invalid referral code format'),
});

function generateReferralCode(fullName: string | undefined, userId: string): string {
  const cleanName = (fullName || 'CET')
    .replace(/[^A-Za-z]/g, '')
    .toUpperCase()
    .slice(0, 4) || 'CET';
  const suffix = crypto
    .createHash('sha256')
    .update(userId)
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();
  return `CC-${cleanName}${suffix}`;
}

async function getOrCreateReferralProfile(userId: string, fullName?: string): Promise<ReferralProfileRecord> {
  const profileKey = `${PROFILE_KEY_PREFIX}${userId}`;
  const { data: existing } = await supabaseAdmin
    .from('platform_settings')
    .select('value')
    .eq('key', profileKey)
    .maybeSingle();

  if (existing?.value && typeof (existing.value as Partial<ReferralProfileRecord>).code === 'string') {
    const val = existing.value as Partial<ReferralProfileRecord>;
    return {
      code: val.code!,
      referredByUserId: val.referredByUserId ?? null,
      referredByCode: val.referredByCode ?? null,
      invitedUserIds: Array.isArray(val.invitedUserIds) ? val.invitedUserIds : [],
      rewardUnlockedAt: val.rewardUnlockedAt ?? null,
      createdAt: val.createdAt || new Date().toISOString(),
    };
  }

  const nowIso = new Date().toISOString();
  const code = generateReferralCode(fullName, userId);
  const record: ReferralProfileRecord = {
    code,
    referredByUserId: null,
    referredByCode: null,
    invitedUserIds: [],
    rewardUnlockedAt: null,
    createdAt: nowIso,
  };

  await Promise.all([
    supabaseAdmin.from('platform_settings').upsert(
      {
        key: profileKey,
        value: record,
        description: 'Student referral profile',
        updated_at: nowIso,
      },
      { onConflict: 'key' }
    ),
    supabaseAdmin.from('platform_settings').upsert(
      {
        key: `${CODE_KEY_PREFIX}${code}`,
        value: {
          userId,
          referrerName: (fullName || 'ConceptCleared Student').slice(0, 60),
          createdAt: nowIso,
        } satisfies ReferralCodeRecord,
        description: 'Student referral code lookup',
        updated_at: nowIso,
      },
      { onConflict: 'key' }
    ),
  ]);

  return record;
}

// Strictly READ-ONLY: zero database writes for students who merely view their profile tab.
referralsRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const profileKey = `${PROFILE_KEY_PREFIX}${req.user!.id}`;
    const { data: existing } = await supabaseAdmin
      .from('platform_settings')
      .select('value')
      .eq('key', profileKey)
      .maybeSingle();

    const val = (existing?.value as Partial<ReferralProfileRecord> | null) ?? null;
    const code = typeof val?.code === 'string' ? val.code : generateReferralCode(req.user!.fullName, req.user!.id);
    const invited = Array.isArray(val?.invitedUserIds) ? val.invitedUserIds : [];
    const referralCount = invited.length;
    const rewardUnlocked = referralCount >= REFERRAL_GOAL || Boolean(val?.rewardUnlockedAt);

    return sendSuccess(res, {
      code,
      shareUrl: `https://conceptcleared.site/register?ref=${encodeURIComponent(code)}`,
      referralCount,
      goal: REFERRAL_GOAL,
      remaining: Math.max(0, REFERRAL_GOAL - referralCount),
      rewardUnlocked,
      rewardUnlockedAt: val?.rewardUnlockedAt ?? null,
      alreadyClaimedReferral: Boolean(val?.referredByUserId),
    });
  } catch (err) {
    return next(err);
  }
});

// Lazily persists the referral code lookup ONLY when a student actively copies/shares their link
referralsRouter.post('/activate', requireAuth, async (req, res, next) => {
  try {
    const record = await getOrCreateReferralProfile(req.user!.id, req.user!.fullName);
    return sendSuccess(res, {
      code: record.code,
      shareUrl: `https://conceptcleared.site/register?ref=${encodeURIComponent(record.code)}`,
    });
  } catch (err) {
    return next(err);
  }
});

referralsRouter.post('/claim', requireAuth, validateBody(claimSchema), async (req, res, next) => {
  try {
    const { code } = req.body as z.infer<typeof claimSchema>;
    const currentUserId = req.user!.id;

    // Look up code owner
    const { data: codeRow } = await supabaseAdmin
      .from('platform_settings')
      .select('value')
      .eq('key', `${CODE_KEY_PREFIX}${code}`)
      .maybeSingle();

    const codeOwner = codeRow?.value as ReferralCodeRecord | undefined;
    if (!codeOwner?.userId) {
      return next(Errors.notFound('Referral code not found'));
    }
    if (codeOwner.userId === currentUserId) {
      return next(Errors.badRequest('You cannot apply your own referral code.'));
    }

    const myRecord = await getOrCreateReferralProfile(currentUserId, req.user!.fullName);
    if (myRecord.referredByUserId) {
      return sendSuccess(
        res,
        { claimed: false, alreadyClaimed: true, referrerName: codeOwner.referrerName },
        'Referral already applied to your account'
      );
    }

    const referrerRecord = await getOrCreateReferralProfile(codeOwner.userId, codeOwner.referrerName);
    const nowIso = new Date().toISOString();

    const updatedMyRecord: ReferralProfileRecord = {
      ...myRecord,
      referredByUserId: codeOwner.userId,
      referredByCode: code,
    };

    const nextInvited = referrerRecord.invitedUserIds.includes(currentUserId)
      ? referrerRecord.invitedUserIds
      : [...referrerRecord.invitedUserIds, currentUserId];

    const justUnlockedReward = !referrerRecord.rewardUnlockedAt && nextInvited.length >= REFERRAL_GOAL;
    const updatedReferrerRecord: ReferralProfileRecord = {
      ...referrerRecord,
      invitedUserIds: nextInvited,
      rewardUnlockedAt: justUnlockedReward ? nowIso : referrerRecord.rewardUnlockedAt,
    };

    await Promise.all([
      supabaseAdmin.from('platform_settings').upsert(
        {
          key: `${PROFILE_KEY_PREFIX}${currentUserId}`,
          value: updatedMyRecord,
          description: 'Student referral profile',
          updated_at: nowIso,
        },
        { onConflict: 'key' }
      ),
      supabaseAdmin.from('platform_settings').upsert(
        {
          key: `${PROFILE_KEY_PREFIX}${codeOwner.userId}`,
          value: updatedReferrerRecord,
          description: 'Student referral profile',
          updated_at: nowIso,
        },
        { onConflict: 'key' }
      ),
    ]);

    // Notify referrer inside the app (non-blocking)
    try {
      await supabaseAdmin.from('notifications').insert({
        user_id: codeOwner.userId,
        category: 'ANNOUNCEMENT',
        title: justUnlockedReward ? 'Referral Milestone Unlocked!' : 'New Friend Joined via Your Invite',
        message: justUnlockedReward
          ? `Awesome! ${nextInvited.length} friends joined ConceptCleared with your invite link. Message Mentor Chat to claim your bonus study pack!`
          : `A student joined using your referral link (${nextInvited.length}/${REFERRAL_GOAL} toward your bonus unlock).`,
        action_url: '/dashboard?tab=security',
      });
    } catch {
      // Non-blocking
    }

    return sendSuccess(
      res,
      {
        claimed: true,
        alreadyClaimed: false,
        referrerName: codeOwner.referrerName,
      },
      `Invite code from ${codeOwner.referrerName} applied!`
    );
  } catch (err) {
    return next(err);
  }
});

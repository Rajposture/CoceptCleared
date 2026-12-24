'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Camera, Laptop, LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useAuth, type ActiveDevice, type AuthProfile } from '@/lib/auth-context';
import { GrowthReferralPushSection } from '@/components/dashboard/GrowthReferralPushSection';

export interface DeviceHistoryRow {
  id: string;
  device_label: string;
  user_agent_summary: string;
  is_active: boolean;
  registered_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
}

export function SecurityProfileTab({
  profile,
  activeDevice,
  devices,
  onRegisterDevice,
  onProfileUpdated,
}: {
  profile: AuthProfile;
  activeDevice: ActiveDevice | null;
  devices: DeviceHistoryRow[];
  onRegisterDevice: (label: string) => Promise<void>;
  onProfileUpdated: () => Promise<void>;
}) {
  const router = useRouter();
  const { logout } = useAuth();
  const [fullName, setFullName] = useState(profile.full_name);
  const [targetExam, setTargetExam] = useState(
    profile.target_exam?.startsWith('MHT_CET') ? profile.target_exam : 'MHT_CET_PCM'
  );
  const [targetYear, setTargetYear] = useState(profile.target_year ? String(profile.target_year) : '2027');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile.avatar_url ?? null);
  const [deviceLabel, setDeviceLabel] = useState('Primary Study Browser');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAvatarFile = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 160;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, 160, 160);
        setAvatarUrl(canvas.toDataURL('image/jpeg', 0.82));
      };
      if (typeof reader.result === 'string') img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setError(null);
    try {
      await apiRequest('/students/profile', {
        method: 'PATCH',
        auth: true,
        body: {
          fullName: fullName.trim(),
          targetExam,
          targetYear: targetYear ? Number(targetYear) : null,
          avatarUrl,
        },
      });
      await onProfileUpdated();
      setMsg('Profile updated successfully.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update profile');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
    <div className="grid gap-6 lg:grid-cols-2">
      <form
        onSubmit={handleSaveProfile}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 text-base font-semibold">
          <UserCheck className="h-5 w-5 text-baby-500" />
          Student Profile
        </div>

        {msg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
            {msg}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="flex items-center gap-4">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={fullName}
              className="h-16 w-16 rounded-2xl border border-baby-200 object-cover shadow-sm"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-baby-400 to-baby-600 text-xl font-bold text-white shadow-sm">
              {fullName.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Camera className="h-3.5 w-3.5" />
              Change Photo
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleAvatarFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <p className="mt-1 text-[11px] text-slate-400">PNG, JPG or WebP (auto-cropped to 160x160)</p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-500">Email Address (Verified: {profile.email_verified ? 'Yes' : 'No'})</label>
          <input
            type="email"
            disabled
            value={profile.email}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-950"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Full Name</label>
          <input
            type="text"
            required
            minLength={2}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Target Exam</label>
            <select
              value={targetExam}
              onChange={(e) => setTargetExam(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="MHT_CET_PCM">MHT-CET (PCM)</option>
              <option value="MHT_CET_PCB">MHT-CET (PCB)</option>
              <option value="MHT_CET_PCMB">MHT-CET (PCMB)</option>
              <option value="JEE_MAIN">JEE Main</option>
              <option value="JEE_MAIN_AND_ADVANCED">JEE Main + Adv</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Target Year</label>
            <input
              type="number"
              min={2025}
              max={2035}
              value={targetYear}
              onChange={(e) => setTargetYear(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-baby-500 px-4 py-2 text-sm font-semibold text-white hover:bg-baby-600 disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Profile'}
          </button>

          <button
            type="button"
            onClick={async () => {
              await logout();
              router.push('/login');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </form>

      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-base font-semibold">
          <ShieldCheck className="h-5 w-5 text-baby-500" />
          Single-Device Protection
        </div>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Protected PDFs and individualized downloads are strictly locked to one registered browser. Contact an
          administrator if you switch devices.
        </p>

        {!activeDevice ? (
          <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-950/30 sm:flex-row">
            <input
              type="text"
              value={deviceLabel}
              onChange={(e) => setDeviceLabel(e.target.value)}
              placeholder="Device label"
              className="flex-1 rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={() => void onRegisterDevice(deviceLabel.trim() || 'Primary Study Browser')}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <Laptop className="h-3.5 w-3.5" />
              Bind This Browser
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
            <div className="font-semibold text-emerald-800 dark:text-emerald-300">
              Active Device: {activeDevice.device_label}
            </div>
            <div className="mt-1 text-emerald-700/80 dark:text-emerald-400/80">
              Registered {new Date(activeDevice.registered_at).toLocaleString()}
            </div>
          </div>
        )}

        <div className="space-y-2 pt-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Device Audit Log</div>
          {devices.length === 0 ? (
            <div className="text-xs text-slate-500">No devices registered yet.</div>
          ) : (
            devices.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-xs dark:border-slate-800"
              >
                <div>
                  <div className="font-medium">{d.device_label}</div>
                  <div className="text-[11px] text-slate-500">
                    {new Date(d.registered_at).toLocaleDateString()}
                    {d.revoked_reason ? ` • ${d.revoked_reason}` : ''}
                  </div>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    d.is_active
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                  }`}
                >
                  {d.is_active ? 'ACTIVE' : 'REVOKED'}
                </span>
              </div>
            ))
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-[11px] font-semibold dark:border-slate-800">
          <Link href="/privacy" className="text-slate-500 hover:text-baby-600 dark:text-slate-400">
            Privacy Policy
          </Link>
          <span className="text-slate-300 dark:text-slate-700">&bull;</span>
          <Link href="/terms" className="text-slate-500 hover:text-baby-600 dark:text-slate-400">
            Terms &amp; Refunds
          </Link>
          <span className="text-slate-300 dark:text-slate-700">&bull;</span>
          <Link href="/delete-account" className="text-rose-600 hover:underline dark:text-rose-400">
            Delete Account
          </Link>
        </div>
      </div>
    </div>
    {profile.role === 'STUDENT' && <GrowthReferralPushSection />}
    </div>
  );
}

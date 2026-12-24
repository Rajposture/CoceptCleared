# Deployment Guide — ConceptCleared JEE LMS (Render + Vercel + Android APK)

## 1. Supabase Setup (Database + Private Storage)

1. Run all SQL migrations in `supabase/migrations/` in filename order (`20260101000001` through `20260101000012`).
   - Migration `20260101000008_supabase_storage_migration.sql` provisions the three private buckets (`public = false`):
     - `jee-platform-private-masters`
     - `generated-pdfs`
     - `temp-files`
   - Migration `20260101000012_instant_upi_activation.sql` installs the atomic `activate_upi_payment` RPC for zero-wait direct UPI access activation with duplicate-UTR blocking, plus Admin 1-click Revoke Access.
   - Optional: setting `PAYMENT_SETTLEMENT_WEBHOOK_SECRET` (minimum 32 characters, API only) enables signed bank/acquirer webhooks at `POST /api/v1/payments/webhook` (`X-Payment-Signature` HMAC-SHA256 over raw body). Direct UPI checkout does not require this variable.
   - Direct `anon`/`authenticated` reads on those buckets are blocked by RLS; all file access is mediated by `apps/api` and `services/pdf-processor`.
2. Collect from **Supabase Dashboard -> Project Settings -> API**:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY` (publishable key)
   - `SUPABASE_SERVICE_ROLE_KEY` (secret key — **backend & PDF processor only; never expose to Vercel/frontend**)
3. Configure **Custom SMTP** in **Supabase Dashboard -> Authentication -> SMTP Settings** (e.g. Resend) for production signups without rate limits.

## 2. Backend & PDF Processor on Render (Blueprint: `render.yaml`)

This repository includes a ready-to-import [render.yaml](../render.yaml) Blueprint that deploys both services:
1. **`conceptcleared-pdf-processor`** (`services/pdf-processor`, Python FastAPI, `/health`)
2. **`conceptcleared-api`** (`apps/api`, Node/Express, `/api/v1/health`)

Required Render environment variables for `conceptcleared-api`:
- `FRONTEND_URL=https://conceptcleared.site`
- `ALLOWED_ORIGINS=https://conceptcleared.site,https://www.conceptcleared.site,https://api.conceptcleared.site,https://conceptcleared.vercel.app,http://localhost:3000,http://127.0.0.1:3000,capacitor://localhost,https://localhost`
- `BACKEND_PUBLIC_URL=https://api.conceptcleared.site`
- `PDF_PROCESSOR_URL=https://conceptcleared-pdf-processor.onrender.com`
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `PDF_PROCESSOR_SECRET`, `APP_ENCRYPTION_KEY` (64-char hex), `DEVICE_TOKEN_SECRET`, `JOB_SECRET`
- `RESEND_API_KEY`, `EMAIL_FROM` (use your verified Resend domain: `ConceptCleared <no-reply@mail.conceptcleared.site>`), optional `EMAIL_REPLY_TO` and `EMAIL_LOGO_URL`
- Optional: `PAYMENT_SETTLEMENT_WEBHOOK_SECRET` (minimum 32 characters; only needed if overriding the auto-generated independent bank-alert bridge secret)

> **Low-Load Architecture:** `apps/api` uses an in-memory HTTP response cache + `ETag` (`304 Not Modified`) on public catalog routes (`/academics`, `/courses`, `/notes`, `/test-series`) with automatic invalidation on Admin writes, paired with client-side `localStorage` SWR caching and request deduplication in `apps/web` to keep Render CPU/RAM and Supabase DB load minimal.

## 3. Frontend Web App on Vercel (`apps/web`)

1. Import the repo in Vercel and set **Root Directory** to `apps/web` (uses `apps/web/vercel.json`).
2. Add custom domains `conceptcleared.site` and `www.conceptcleared.site` in Vercel, and `api.conceptcleared.site` in Render.
3. Add **public environment variables only**:
   - `NEXT_PUBLIC_API_URL=https://api.conceptcleared.site`
   - `NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY=<publishable_key>`
4. **Never** add `SUPABASE_SERVICE_ROLE_KEY`, `APP_ENCRYPTION_KEY`, `DEVICE_TOKEN_SECRET`, or `PDF_PROCESSOR_SECRET` to Vercel.

> **Localhost testing:** Set `NEXT_PUBLIC_API_URL=http://localhost:4000` in `apps/web/.env.local` to test against the local API, or `NEXT_PUBLIC_API_URL=https://api.conceptcleared.site` to test localhost directly against production (`http://localhost:3000` and `http://127.0.0.1:3000` are whitelisted in API CORS).

## 4. Android APK Build (Capacitor)

`apps/web/capacitor.config.json` is preconfigured for Android (`com.conceptcleared.lms`) pointing to `https://conceptcleared.site` (with `www.conceptcleared.site`, `api.conceptcleared.site`, and `conceptcleared.vercel.app` allowed in navigation) and the web app includes a native-style bottom tab bar + safe-area viewport + PWA manifest.

1. Keep `server.url` in `apps/web/capacitor.config.json` pointed at `https://conceptcleared.site` (only build a fresh APK after DNS for `conceptcleared.site` is live).
2. Inside `apps/web`, install Capacitor, add Android, and enable **OS-level `FLAG_SECURE`** (blocks Android screenshots, screen recorders, and Recents thumbnails on supported devices):
   ```powershell
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npm run android:sync
   npx cap open android
   ```
   Build and install a fresh APK after enabling this native flag; an already-installed APK will not gain screenshot protection from a web deployment. The APK wraps the remote Vercel app, and its native Android `FLAG_SECURE` blocks ordinary OS screenshot and recording capture on supported devices. Mobile browsers and PWAs cannot block OS-level screenshots or recordings; web-side deterrence is best-effort only.
   Student app screens do not display a watermark overlay. Generated PDF files retain generic branding and a non-personal purchase reference.
3. In Android Studio, choose **Build -> Generate Signed App Bundle / APK -> APK** to produce your release `.apk`.
   - `apps/api` automatically allows `capacitor://localhost`, `https://localhost`, and `http://localhost` via CORS with credentials enabled.

## 5. Background Cleanup Job

Schedule a Render Cron Job calling `POST https://api.conceptcleared.site/api/v1/jobs/run` with header `X-Job-Secret: <JOB_SECRET>` to expire overdue entitlements and purge expired generated/temporary PDFs from Supabase Storage.

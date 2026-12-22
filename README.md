# ConceptCleared — JEE Main & Advanced LMS Platform

Monorepo containing the Express/TypeScript backend API (`apps/api`), shared TypeScript contracts (`packages/shared-types`), Python FastAPI PDF security processor (`services/pdf-processor`), and Supabase PostgreSQL + Storage schema (`supabase/`).

## Storage & PDF Security Architecture

All study materials and generated PDFs are stored exclusively in **private Supabase Storage buckets** (`public = false`):

| Bucket Env Var | Default Bucket | Purpose |
| :--- | :--- | :--- |
| `SUPABASE_MASTERS_BUCKET` | `jee-platform-private-masters` | Admin-uploaded original master PDFs |
| `SUPABASE_GENERATED_BUCKET` | `generated-pdfs` | Per-student watermarked & AES-256 encrypted PDFs |
| `SUPABASE_TEMP_BUCKET` | `temp-files` | Short-lived temporary processing artifacts |

- **Metadata only in PostgreSQL:** `storage_objects`, `note_versions`, and `generated_files` persist only bucket/path metadata, SHA-256 hashes, and retention timestamps.
- **No public bucket access:** `SUPABASE_SERVICE_ROLE_KEY` is restricted to `apps/api` and `services/pdf-processor` and is never exposed to frontend clients.
- **Authorized access only:** Student document viewing (`/api/v1/documents/:purchaseId/pages/:page`) and individualized download (`/api/v1/documents/:purchaseId/download`) enforce Supabase JWT auth, verified email, single-device cookie binding, purchase ownership, and non-expired entitlements before streaming bytes or issuing short-lived (120s) signed URLs.

## Local Development

1. Copy env templates and fill in your Supabase credentials:
   - `apps/api/.env.example` -> `apps/api/.env`
   - `services/pdf-processor/.env.example` -> `services/pdf-processor/.env`
2. Apply all Supabase migrations in `supabase/migrations/` in filename order through `20260101000012_instant_upi_activation.sql`. Migration 012 enables atomic, instant UPI access activation with zero manual admin approval wait.
3. Optional: if you later connect a bank/acquirer settlement relay, set `PAYMENT_SETTLEMENT_WEBHOOK_SECRET` (32+ chars) on the API to enable signed `POST /api/v1/payments/webhook` callbacks (`X-Payment-Signature` HMAC-SHA256). Direct UPI checkout works out of the box without this variable.
4. Start the Python PDF Processor (`http://localhost:8001`):
   ```powershell
   .\services\pdf-processor\.venv\Scripts\uvicorn.exe app.main:app --app-dir services\pdf-processor --host 0.0.0.0 --port 8001 --reload
   ```
5. Start the Backend API (`http://localhost:4000`):
   ```powershell
   npm run dev:api
   ```

## Tests & Checks

```powershell
npm run typecheck
npm run test:api
.\services\pdf-processor\.venv\Scripts\pytest services\pdf-processor\tests
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for production deployment instructions on Render and Vercel.

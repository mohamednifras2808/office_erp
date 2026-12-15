# Cordial Security Management & Services (Sentinel Security Agency ERP)

Production-ready Next.js App Router ERP for managing 80+ security personnel (Guards & Supervisors), 70+ clients/sites, attendance, advances, payroll, salary disbursements, client collections, audit history, and disaster recovery.

## Quick Start (Local Development)

1. **Install dependencies**:
   ```bash
   npm install
   npx prisma generate
   ```
2. **Configure environment**:
   Copy `.env.example` to `.env`:
   - For PostgreSQL: set `DATABASE_URL="postgresql://..."`.
   - For local file-backed PostgreSQL without a separate Postgres daemon: set `PGLITE_DATA_DIR="./.pglite-data"` (persisted to disk, never in-memory).
   - Set `SESSION_SECRET` (32+ chars) and `BACKUP_ENCRYPTION_KEY` (64-char hex = 32 bytes).
3. **Run migrations & seed**:
   ```bash
   # Production / clean office setup (creates operator accounts only, zero sample data):
   npm run db:migrate:deploy
   npm run db:seed:prod

   # Demo / evaluation mode (creates 85 employees + 72 clients/sites + sample data):
   npm run db:seed:demo
   ```
4. **Start the application**:
   ```bash
   npm run dev
   ```
   Default seeded operator accounts (override via `SEED_*_PASSWORD` env vars before running in production):
   - `approver` (`APPROVER` role — full access, payroll lock/reopen, unmasked Aadhaar/bank, backups, settings)
   - `payroll` (`PAYROLL` role — employees, clients, sites, advances, payroll draft, payments)
   - `attendance` (`ATTENDANCE` role — attendance grid)

## Office Setup & Daily Workflow

1. Sign in with an `APPROVER` account and click the **profile card at the bottom of the sidebar** to open **Settings**.
2. Set your **Workspace name**, **Workspace icon**, and **Operator display name**. If demo data was loaded, use **Clear sample data** in Settings before entering live records.
3. Add **Clients & sites** with guard/supervisor rates.
4. Add **Employees** (only **name, phone number, and Aadhaar** are required; PAN and other fields are optional).
5. Record monthly **Attendance**, **Advances**, calculate & lock **Payroll**, and track **Payments** (partial, full, multiple dated transactions, and corrections).

## Google Sheets Backup Configuration

Google Sheets backup uses a **server-side Google Service Account** (never expose keys to the browser):

1. Create a Google Cloud Project and enable the **Google Sheets API**.
2. Create a Service Account and generate a JSON key.
3. Set server environment variables:
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL`: service account client email
   - `GOOGLE_PRIVATE_KEY`: private key PEM string
   - `GOOGLE_SPREADSHEET_ID`: target spreadsheet ID
   - `BACKUP_ENCRYPTION_KEY`: 64-character hex key (32 bytes) stored in your secret manager
4. Share the target Google Spreadsheet with `GOOGLE_SERVICE_ACCOUNT_EMAIL` as **Editor**.
5. **Required OAuth scope**: `https://www.googleapis.com/auth/spreadsheets`
6. **Encryption & Security**: `aadhaar` and `bankAccount` are encrypted with AES-256-GCM (`enc:v1:...`) before upload. Passwords and session tokens are never exported to Sheets.
7. **Fixed Tab Schema**: `Manifest`, `WorkspaceSettings`, `Clients`, `Sites`, `Employees`, `AttendanceEntries`, `Advances`, `PayrollRuns`, `PayrollLines`, `ClientInvoices`, `SalaryPayments`, `ClientPayments`, `PaymentAdjustments`.
8. **Retention & Restore Rehearsal**: Retain monthly encrypted snapshots in Google Sheets version history and local JSON exports in encrypted object storage. Run `npm run restore:rehearse` and `npm run reconcile` before production cutover.

## Verification & Scripts

- `npm run typecheck` — TypeScript strict check
- `npm run lint` — ESLint check
- `npm run test:unit` — Unit tests (decimal math, INR formatting, Zod schemas, Sheets encryption)
- `npm run test:integration` — Integration tests (CRUD, attendance, payroll, payments, backup round-trip, 85 employees / 72 clients)
- `npm run test:e2e` — Playwright E2E smoke tests
- `npm run reconcile` — Independent payroll & payment reconciliation check
- `npm run restore:rehearse` — Isolated backup/restore rehearsal

## Production Deployment & Rollback

See [docs/PRODUCTION-ARCHITECTURE.md](docs/PRODUCTION-ARCHITECTURE.md) for the full 12-area production architecture checklist, hosting/deployment steps, and rollback procedure.

For a no-cost Railway deployment with PostgreSQL, see [docs/FREE-DEPLOYMENT.md](docs/FREE-DEPLOYMENT.md).

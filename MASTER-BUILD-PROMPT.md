# Master Build Prompt — Sentinel Security Agency ERP (Next.js)

You are a senior product engineer and production architect. Rebuild this project as a clean, production-ready Next.js application named **Cordial Security Management & Services** for a security agency. Inspect the existing repository first and preserve working business rules where they are correct. Do not create a generic dashboard, mockup, or AI-slop interface.

## Product goal

Sentinel manages 80+ employees, 70+ clients/sites, attendance, payroll, salary payments, client collections, advances, audit history, and disaster recovery. The most important daily workflow is answering:

- How many employees are active?
- What salary is paid, partially paid, or pending for each employee?
- What has each client paid, partially paid, or left outstanding?
- Which payments were recorded, on what date, by what method, and with what note?

Compliance and Billing are not product areas and must not appear in navigation or the home screen.

## Non-negotiable requirements

1. Every entity must be editable and deletable where business rules permit. Destructive actions require confirmation, a reason, and an audit entry.
2. Employee creation requires only **name, phone number, and Aadhaar**. PAN is optional. Every other employee field is optional and can be completed later.
3. Employee classifications are only **Guard** and **Supervisor**. Do not add unrelated role choices.
4. Payroll must support paid, unpaid, and partially paid states. A payment can be any positive amount up to the remaining balance; multiple payments are allowed.
5. Client collections must support paid, unpaid, and partially paid states, including late payment of multiple months, partial amounts, dated transactions, payment method, notes, and corrections/reversals.
6. Payment dates are recorded independently from the payroll/invoice month. The user may select a date manually or use today.
7. The dashboard must prioritize active employees, salary paid, salary pending, client amount received, client amount pending, and recent payment activity. Do not use site profitability as the primary dashboard metric.
8. Remove compliance, billing, expiring-document cards, and irrelevant home-screen warnings.
9. The profile card shown at the bottom of the sidebar (initials, operator name, and “Sample data”/access label) is the only Settings entry. Do not add a separate Settings navigation item. Clicking the profile card opens Settings.
10. Settings must edit workspace name, workspace icon, and operator name. The new workspace name/icon must immediately update the sidebar and page title.
11. Demo/sample data must be clearly isolated. Provide a Settings action to clear demo records, with confirmation. Production must never seed sample data.
12. Settings must provide full JSON export/import for every entity and workspace settings. Imports are approver-only, schema-validated, transactional, and require explicit confirmation.
13. Settings must provide Google Sheets backup sync, verification, export, and restore using a deterministic, documented schema. Never put secrets in the browser or repository.
14. Forms must use real labels and empty inputs; do not use instructional placeholder text as the only label.
15. Use Indian currency formatting (INR), Asia/Kolkata dates, and exact decimal arithmetic for money.

## Required Next.js stack

- Next.js App Router with TypeScript and strict type checking.
- Server Components by default; Client Components only for interactive tables/forms/dialogs.
- PostgreSQL in production with Prisma migrations (or an equivalent typed SQL migration layer). Do not use an in-memory database.
- Zod validation shared by client and server.
- Secure server-side sessions using httpOnly, secure, sameSite cookies. Never store auth tokens in localStorage.
- Accessible UI using semantic HTML, keyboard navigation, visible focus states, responsive layout, and screen-reader labels.
- A restrained visual system: readable system/UI font, neutral surfaces, one calm accent color, compact but comfortable spacing, consistent button hierarchy, and no excessive gradients, oversized headings, decorative cards, or fake analytics.

## Navigation and screens

The primary navigation is:

1. Overview
2. Employees
3. Attendance
4. Advances
5. Payroll
6. Payments
7. Clients & sites

The bottom profile card opens Settings and is not duplicated elsewhere.

### Overview

Show the current payroll month and concise KPI cards for active employees, salary paid, salary pending, client collections received, client collections pending, and recent payments. Each KPI links to the relevant filtered screen. Show clear empty states and no sample data in production.

### Employees

Search, filter, paginate, create, edit, view, and delete employees. Show Guard/Supervisor, site, status, phone, Aadhaar (masked except where authorized), and salary mode. Keep historical records when an employee is terminated; deletion must explain linked-record consequences.

### Attendance

Month/site attendance grid with assigned employees, present days, weekly offs, extra duties, overtime, missing rows, and explicit save state. Prevent duplicate rows and validate cross-site assignments.

### Advances

Create and edit advances, loans, uniform recoveries, and deductions with dates, amounts, balance, EMI/recovery schedule, and audit history. Do not silently delete financial history.

### Payroll

Calculate a draft for a selected month, show gross, deductions, net, and exceptions, then lock after review. Prevent duplicate locks and stale edits. Keep immutable payroll versions with actor, time, reason, and before/after values.

### Payments

Use two clear sections: employee salary payments and client collections. Each row shows total, paid, pending, status, and an action to record/edit a payment. The payment dialog must include amount, payment date, method, note, and correction/reversal option. Multiple partial payments must appear in dated history.

### Clients & sites

Manage clients and sites with search, pagination, edit, delete, contracts/rates, contact details, and active/inactive status. PAN is optional wherever it appears.

### Settings

Open only from the bottom profile card. Sections:

- Workspace identity: name, icon, operator name.
- Local backup: export all data and import a validated export.
- Google Sheets: sync/export, verify, and restore.
- Demo controls: clear sample data only in demo mode.

## Data model

Create migrations and typed repositories for at least:

- `users`, `sessions`
- `workspace_settings`
- `employees`
- `clients`
- `sites`
- `attendance_entries`
- `advances`
- `payroll_runs`, `payroll_lines`
- `client_invoices`
- `salary_payments`, `client_payments`
- `payment_adjustments`
- `audit_events`
- `backup_manifests`

Every financial row needs an immutable id, created/updated timestamps, actor, effective/payment date, amount in minor units or exact decimal, method, note, and source period where applicable. Use foreign keys, indexes for month/status/site/search queries, and soft-delete or historical status where deletion would break accounting history.

## API and behavior

Implement typed route handlers or server actions with consistent errors:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "...", "fieldErrors": {} } }
```

Required operations include employee/client/site CRUD, attendance save, payroll calculate/lock/reopen, salary payment create/update/delete, client payment create/update/delete, settings update, audit history, JSON export/import, and Google backup operations.

Use idempotency keys for payment creation and payroll lock. Reject negative payments except explicit corrections/reversals. Require a reason for deletions, corrections, reversals, payroll reopening, and other financial changes. Use database transactions for payroll, payments, imports, and restores.

## Authentication and permissions

Use named operator accounts. Separate employee classification (Guard/Supervisor) from operator permissions. At minimum define `attendance`, `payroll`, and `approver` permissions. Only authorized approvers may lock/reopen payroll, view unmasked bank/Aadhaar data, export/import all data, restore backups, or perform destructive financial corrections. Enforce authorization on the server, never only in the UI.

## Backup and Google Sheets contract

The JSON export must include a version, created timestamp, schema version, workspace settings, every entity collection, and checksums. Import must validate the full schema before opening a transaction and roll back completely on any error.

Google Sheets must use fixed tab names and a manifest/schema tab. Export encrypted payloads or otherwise protect sensitive fields; do not place raw Aadhaar, bank account numbers, passwords, or session tokens in Sheets. Verify checksums and row counts before restore. Document required service-account scopes, spreadsheet sharing, encryption key storage, retention, and restore rehearsal.

## Production architecture checklist (production-app-architect)

Address all 12 areas explicitly in the implementation plan:

1. **Frontend:** App Router rendering strategy, responsive/accessibility rules, client state boundaries, pagination, optimistic updates only where safe.
2. **APIs/backend:** typed handlers, Zod validation, transactions, idempotency, consistent errors, audit events.
3. **Database/storage:** PostgreSQL schema, migrations, indexes, constraints, encrypted backup storage, restore tests.
4. **Authentication/permissions:** secure sessions, named accounts, RBAC, session expiry, password reset policy.
5. **Security/RLS:** TLS, CSRF protection, secure headers, secret manager, least-privilege DB role, masking, dependency audit.
6. **Rate limiting:** per-IP and per-account login limits plus stricter limits for imports, exports, payments, and restores.
7. **Hosting/deployment:** separate development/staging/production, private production access, HTTPS, health checks, rollback.
8. **Cloud/compute:** start with one managed Next.js instance and managed PostgreSQL; keep a clear path to private networking and object storage.
9. **CI/CD:** typecheck, lint, unit, integration, migration, accessibility, and Playwright E2E gates on every pull request.
10. **Caching/CDN:** cache only immutable static assets; never cache payroll, payment, employee, or backup responses.
11. **Scaling:** indexed month-scoped queries, pagination, connection pooling, graceful shutdown, and documented scaling triggers.
12. **Logging/observability:** structured redacted logs, error tracking, audit events, backup/restore alerts, health metrics, and retention policy.

## Testing and acceptance criteria

Write tests for:

- employee creation with only name, phone, Aadhaar;
- optional PAN and later editing;
- Guard/Supervisor validation;
- employee/client/site CRUD and deletion safeguards;
- unpaid, partial, full, multiple, dated, and corrected payments;
- payroll calculation, locking, reopening, and immutable audit history;
- import/export round trip preserving every row and setting;
- invalid or incomplete import rolling back without changes;
- Google backup checksum and restore validation;
- permission denial for unauthorized exports, restores, and financial corrections;
- keyboard navigation and accessible labels;
- 80+ employees and 70+ clients with pagination and search;
- profile-card navigation to Settings and immediate branding update.

## Delivery requirements

Before declaring completion:

1. Inspect and migrate existing data/business rules rather than silently discarding them.
2. Provide `.env.example`, migration commands, seed/demo commands, and production deployment instructions.
3. Provide a README covering local development, office setup, Google Sheets configuration, backup recovery, and security boundaries.
4. Run typecheck, lint, unit tests, integration tests, build, and Playwright smoke tests.
5. Report assumptions, known limitations, manual provisioning steps, and rollback steps.
6. Do not claim production readiness until an independent payroll reconciliation and isolated restore rehearsal pass.

Build the smallest complete system that satisfies these requirements, with clear code and predictable workflows. Do not add compliance, billing, profitability dashboards, unnecessary roles, fake data, or decorative features that are not requested.

# Railway deployment manual

This guide deploys the complete Next.js application with a Railway web service
and a Railway PostgreSQL service. It is written for this repository and includes
the local `.env` setup, production variables, migrations, seed users, domain,
and first-login checks.

## What will be deployed

```text
Railway project
├── web       Next.js application
└── Postgres  PostgreSQL database
```

The included `railway.json` configures the web service to:

- build with `npm run build`
- apply Prisma migrations before deployment
- create the initial operator accounts
- start with `npm run start`
- report health through `/api/health`

Railway's no-cost plan is appropriate for a small, low-traffic office system.
Free services can sleep after inactivity, so the first request after a quiet
period may be slower. Monitor usage and keep separate backups; the free plan is
not a backup system.

## 1. Prepare the project

Before deploying, make sure the project builds locally:

```powershell
npm install
npm run typecheck
npm run lint
npm run build
```

Do not commit any of these files or directories:

- `.env`, `.env.local`, or any file containing real secrets
- `.pglite-data`
- `.next`
- database dumps or exported backup files

Push the project to a private GitHub repository. If this directory is not yet a
Git repository, use a new terminal in the project directory:

```powershell
git init
git add .
git commit -m "Prepare Railway deployment"
```

Then create a private repository on GitHub and push this project to it. Do not
paste passwords or secret keys into GitHub.

## 2. Create a local `.env` for development

The production database must be PostgreSQL, but local development can use the
included PGlite fallback. Copy the example file:

```powershell
Copy-Item .env.example .env
```

Open `.env` and comment out or remove the example `DATABASE_URL` line. Then
uncomment `PGLITE_DATA_DIR`. This prevents local development from trying to
connect to a PostgreSQL server that may not exist on your computer.

For a local PGlite-only setup, make the local `.env` look like this. Replace
the placeholder secret values with generated values.

```dotenv
# Local development: leave DATABASE_URL unset so the app uses PGlite.
PGLITE_DATA_DIR="./.pglite-data"

NODE_ENV=development
APP_ENV=development
DEMO_MODE=false

SESSION_SECRET="replace-with-a-long-random-value"
BACKUP_ENCRYPTION_KEY="replace-with-64-hexadecimal-characters"

# Optional local Google Sheets backup settings
# GOOGLE_SERVICE_ACCOUNT_EMAIL=
# GOOGLE_PRIVATE_KEY=
# GOOGLE_SPREADSHEET_ID=
```

Generate secure values in PowerShell:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Use one generated value for `SESSION_SECRET` and one for
`BACKUP_ENCRYPTION_KEY`. The backup key must remain a 64-character hexadecimal
value. Never reuse the production values locally.

Start the local application with:

```powershell
npm run db:seed:prod
npm run dev
```

The local seed creates these initial usernames unless they already exist:

| Username | Password source |
| --- | --- |
| `approver` | `SEED_APPROVER_PASSWORD`, or the development default in `prisma/seed.ts` |
| `payroll` | `SEED_PAYROLL_PASSWORD`, or the development default in `prisma/seed.ts` |
| `attendance` | `SEED_ATTENDANCE_PASSWORD`, or the development default in `prisma/seed.ts` |

For production, always set all three `SEED_*_PASSWORD` variables explicitly;
do not rely on defaults.

## 3. Create the Railway project

1. Sign in at [Railway](https://railway.com/).
2. Select **New Project** and choose **Deploy from GitHub repo**.
3. Select the private repository and create the application service.
4. Add a **PostgreSQL** service to the same Railway project.
5. Rename the application service to `web` if desired. The database service
   name used below is `Postgres`; if you choose a different name, use that
   exact name in the variable reference.

Railway keeps the PostgreSQL service private to the project. The application
should use Railway's private `DATABASE_URL` reference instead of a public
database URL.

## 4. Add production variables

Open the **web** service, open **Variables**, and add the following values:

```dotenv
DATABASE_URL=${{Postgres.DATABASE_URL}}
NODE_ENV=production
APP_ENV=production
DEMO_MODE=false

SESSION_SECRET=<unique-random-secret>
BACKUP_ENCRYPTION_KEY=<64-hexadecimal-characters>

SEED_APPROVER_PASSWORD=<strong-unique-password>
SEED_PAYROLL_PASSWORD=<strong-unique-password>
SEED_ATTENDANCE_PASSWORD=<strong-unique-password>
```

Important:

- `${{Postgres.DATABASE_URL}}` is a Railway variable reference, not a value
  to replace with a local connection string.
- If your database service is named `PostgreSQL`, use
  `${{PostgreSQL.DATABASE_URL}}` instead.
- Do not add `PGLITE_DATA_DIR` in Railway.
- Do not add quotes around the Railway variable-reference syntax.
- Railway provides the `PORT` value; the application does not need a manually
  configured port.

The `SEED_*_PASSWORD` values are used when each account is first created. The
production seed is safe to run on later deployments and does not overwrite an
existing account. Store the final passwords in a password manager. Changing a
seed variable later will not automatically change an existing user's password.

### Optional AI assistant

To enable the in-app AI assistant with the free Gemma model, create an
OpenRouter API key and add these server-only variables to the web service. Never
expose `OPENROUTER_API_KEY` in client-side code:

```dotenv
OPENROUTER_API_KEY=<your-openrouter-api-key>
OPENROUTER_MODEL=google/gemma-4-26b-a4b-it:free
```

If `OPENROUTER_API_KEY` is not configured, the application continues to work
and the assistant displays a configuration message. Free model availability
and rate limits are controlled by OpenRouter and its provider.

### Optional Google Sheets backup variables

Only add these after creating the Google service account and spreadsheet:

```dotenv
GOOGLE_SERVICE_ACCOUNT_EMAIL=service-account@example.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----
GOOGLE_SPREADSHEET_ID=your-spreadsheet-id
```

Keep the private key as one Railway variable with `\n` between key lines. Share
the spreadsheet with the service-account email and grant the required access.

## 5. Deploy and verify

After saving the variables, deploy the web service. The configured pre-deploy
command runs:

```text
npm run db:migrate:deploy && npm run db:seed:prod
```

In the deployment logs, verify that:

1. The Next.js build completes.
2. Prisma migrations complete without a connection error.
3. The production seed completes.
4. The Next.js server starts successfully.

Then open the generated Railway domain and check:

```text
https://<your-railway-domain>/api/health
```

The response should contain `"status":"ok"`. Open the root URL and sign in
with the production `approver`, `payroll`, or `attendance` account you created.

## 6. Generate the public URL

In the web service, open **Settings** → **Networking** → **Generate Domain**.
Use that HTTPS URL for normal access. You do not need to expose the PostgreSQL
service publicly.

## 7. First production checklist

- Confirm `NODE_ENV=production`, `APP_ENV=production`, and `DEMO_MODE=false`.
- Sign in with each required role and change passwords if the application
  provides that workflow.
- Test employee creation, attendance, payroll, payments, and invoice editing.
- Confirm `/api/health` remains healthy after a new deployment.
- Configure encrypted JSON exports or Google Sheets backup before entering
  important business data.
- Download and securely store a backup outside Railway.
- Monitor Railway usage because sleeping and usage limits are part of the free
  plan.

## Troubleshooting

### `DATABASE_URL must be configured in production`

The web service is missing `DATABASE_URL`, or the Railway reference uses the
wrong database service name. Set it to the exact reference, for example:

```text
${{Postgres.DATABASE_URL}}
```

### Prisma cannot connect or reports `P1001`

Confirm that the PostgreSQL service is running and that the web service and
database are in the same Railway project. Recheck the variable reference and
redeploy.

### Login returns `401`

Check the deployment logs for the seed command and verify that the username and
the corresponding `SEED_*_PASSWORD` were entered exactly. A seed variable
change does not reset an already-created user's password.

### Health check fails

Open the deployment logs first. Database configuration and failed migrations
are the most common causes. The health endpoint is:

```text
/api/health
```

### The first request is slow

This is expected when a free Railway service has been sleeping. Keep the app
open during testing and allow the service time to wake up.

### Build fails on Railway

Run the same checks locally:

```powershell
npm run typecheck
npm run lint
npm run build
```

Fix the reported error, push the commit, and redeploy.

## Railway references

- [Railway Free plan](https://docs.railway.com/pricing/free-plan)
- [Railway PostgreSQL](https://docs.railway.com/databases/postgresql)
- [Railway variable references](https://docs.railway.com/variables/reference)
- [Railway build and start commands](https://docs.railway.com/builds/build-and-start-commands)
- [Railway pre-deploy commands](https://docs.railway.com/deployments/pre-deploy-command)


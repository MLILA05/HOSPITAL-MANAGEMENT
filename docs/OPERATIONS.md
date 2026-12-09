# Hospital Management System operations

## Vercel live testing

Deploy the reviewed Git commit to the existing Express project using Node.js 24. Set MONGODB_URI as a sensitive Vercel environment variable and confirm the database is a MongoDB replica set or Atlas cluster. Set MONGODB_DATABASE when testing against a different database. Use a separate database and database user for each environment.

After deployment, check that Login returns HTTP 200, and that signed-out requests to Dashboard, Reports, Billing, Audit log and report downloads redirect to Login. Sign in with sample accounts for each role and confirm the permissions and work queues. In particular, verify an authorised PDF and Excel download and a sample invoice and payment on a disposable test database. To roll back an application release on Vercel, redeploy the earlier reviewed commit. Review its database compatibility first.

The current Vercel site is for sample records. Before real patient use, have the hospital confirm hosting and transfers, access approval, retention, backup recovery targets and incident procedures. Obtain the hospital's review of the [Tanzanian Personal Data Protection Act](https://oagmis.oag.go.tz/portal/acts/237) and [PDPC cross-border transfer guidance](https://pdpc.go.tz/services/cross-border-data-transfer-permit/).

## Account recovery

An authorised database operator can reset an active staff member's account with:

```powershell
npm run staff:reset -- staffusername
```

Run it against the intended environment. Enter a temporary password at the hidden prompt, then give it to the verified staff member through an approved private channel. The reset revokes existing sessions and requires a new password at the next sign-in. The system records an operator reset in the audit log.

## Audit records

Administrators can open Audit log and filter by action. It records sign-ins, account changes, patient registration and demographic updates, visit and clinical workflow actions, catalogue edits, report downloads, and financial and stock movements. The log contains the actor, action, timestamp and a record reference. Clinical notes, passwords and payment references are excluded.

Invoice, payment, stock receipt, dispensing and operator reset events are written in the same transaction as the change. Other website actions log after the successful write. Check server logs and reconcile the underlying record if an audit write fails. Earlier application activity is available from the staff activity report where the underlying records capture it. Audit collection updates and deletions have no application endpoint.

## Backup and restore

For a live environment, prefer Atlas-managed backups with a scheduled policy approved by the hospital. Store backup access separately from application database credentials. Agree recovery and retention targets, and periodically restore a snapshot into an isolated environment. See the [Atlas backup guide](https://www.mongodb.com/docs/atlas/backup-restore-cluster/).

Use the following commands for a sample-data rehearsal on a local replica set with MongoDB Database Tools. Pause writes to the source database during a database-scoped dump so related invoices, payments and stock records are captured consistently. Save any sensitive archive in an approved encrypted location. For remote commands use the tools' restricted configuration file or interactive credential prompt.

```powershell
mongodump --uri="mongodb://127.0.0.1:27017/?replicaSet=hmsTest" --db=hospital_management --excludeCollection=sessions --excludeCollection=signin_limits --archive="hms-sample.archive.gz" --gzip
mongorestore --uri="mongodb://127.0.0.1:27017/?replicaSet=hmsTest" --archive="hms-sample.archive.gz" --gzip --nsFrom="hospital_management.*" --nsTo="hms_restore_check.*" --stopOnError
```

Restore to a new database name. Verify row counts, unique indexes, patient-to-visit links, invoice balances against payment totals, and stock balances against movements. Start a test instance pointed at the restored database and confirm sign-in, permissions and reports. Restored environments must start with fresh sessions. Keep the original database intact during a recovery drill. See the [MongoDB backup and restore tools guide](https://www.mongodb.com/docs/manual/tutorial/backup-and-restore-tools/).

## Application routes

The current live test build uses Express-rendered pages and form submissions. Authentication uses an HTTP-only session cookie. Successful form submissions usually return a 303 redirect. Invalid inputs, insufficient permissions, missing records and stale updates return 400, 403, 404 and 409 respectively. Mutating forms require a CSRF token.

| Workflow | Main entry points |
| --- | --- |
| Account | /login, /logout, /account/password |
| Administration | /dashboard, /staff, /departments, /audit |
| Patient and visit workflow | /patients, /appointments, /visits |
| Clinical | /visits/:id/consultation, /nursing, /laboratory |
| Test and medicine catalogues | /lab-tests, /medicines |
| Pharmacy | /pharmacy, /medicines/:id/stock |
| Billing | /services, /billing, /billing/invoices/:id, /billing/receipts/:id |
| Reports | /reports, /reports/:report/export/:format |

The React and Tailwind frontend, REST JSON API and PostgreSQL migration from the master brief remain separate deliverables. The PostgreSQL schema documentation is kept under foundation in the local workspace.

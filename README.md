# Web-Based Hospital Management System

A staff web application for registering patients and managing appointment requests. It uses Node.js, Express, MongoDB, and HTML, CSS and JavaScript.

## Project folders

- `src/` contains the Express app, database setup, routes, shared logic and server-rendered views.
- `public/` contains browser scripts, styles and images.
- `scripts/` contains local startup and staff account commands.
- `tests/` contains automated tests.
- `docs/` contains the deployment and operations guide.
- `server.js` is the Vercel entry point.

## Run locally

1. Install Node.js 24 or later and start MongoDB. The default connection is mongodb://127.0.0.1:27017.
2. Run npm install in this folder. To use a different MongoDB server, copy .env.example to .env and set MONGODB_URI. You can also set the database name, host and port in that file.
3. Create the first administrator. The command prompts for a password of at least 12 characters and at most 72 UTF-8 bytes.

   ```powershell
   npm run staff:create -- admin admin "System Administrator"
   ```

4. Run npm start and open http://127.0.0.1:3000. Use the Staff sign in link at the bottom of the public website or open /login. Sign in as the administrator and add a department, then create individual accounts under Staff.

## Public hospital website

The public homepage is available at `/`. Set these optional environment variables in the local `.env` file or the Vercel project settings before publishing official hospital information.

| Variables | Public content |
| --- | --- |
| `HOSPITAL_PUBLIC_NAME`, `HOSPITAL_PUBLIC_DESCRIPTION` | Official hospital name and introduction |
| `HOSPITAL_PUBLIC_PHONE`, `HOSPITAL_PUBLIC_EMAIL`, `HOSPITAL_PUBLIC_ADDRESS`, `HOSPITAL_PUBLIC_HOURS` | Reception contact information and opening hours |
| `HOSPITAL_PUBLIC_MAPS_URL`, `HOSPITAL_PUBLIC_SITE_URL` | HTTPS Google Maps link and canonical HTTPS website address. The canonical address enables the sitemap and full sharing metadata. |
| `HOSPITAL_PUBLIC_SERVICES` | Comma-separated list of confirmed services. Supported keys are `general-consultation`, `specialist-consultation`, `laboratory-investigations`, `medical-testing`, `pharmacy`, `inpatient`, `outpatient` and `nursing`. |
| `HOSPITAL_PUBLIC_PATIENT_PORTAL_URL` | HTTPS link to an operational patient portal, if the hospital provides one |
| `HOSPITAL_PUBLIC_PRIVACY_URL`, `HOSPITAL_PUBLIC_TERMS_URL` | HTTPS links to approved hospital policies |
| `HOSPITAL_PUBLIC_FACEBOOK_URL`, `HOSPITAL_PUBLIC_INSTAGRAM_URL`, `HOSPITAL_PUBLIC_LINKEDIN_URL` | HTTPS links to official social media accounts |

Public appointments require a separate public intake endpoint before the form can accept requests. The current appointment endpoint is for authenticated staff. The public enquiry form opens an email draft when an official email address is configured. Stock photography is illustrative, with sources listed at `/photo-credits`.

## Staff access

- Administrators manage departments and staff and view operational totals. Administrator accounts are provisioned through the operator command. An administrator role by itself does not grant permission to register patients or manage appointments.
- A staff account can have more than one operational role. New staff created through the website must replace their initial password before continuing. Deactivation or a role change invalidates existing sessions.
- Nurses can record assessments for assigned visits. Laboratory technicians can work on laboratory orders. Pharmacists can receive stock and dispense prescriptions. Cashiers can issue invoices, record payments and print receipts.
- Existing accounts continue to work with their current passwords. Passwords created or changed in this release use bcrypt.

## Appointment workflow

- Receptionists register patients, submit requests, search the appointment list, and approve or cancel requests.
- Doctors sign in and see only their own appointment requests and appointments.
- Appointments use 30-minute slots from 08:00 to 17:30 East Africa Time. Approval reserves the slot for the selected doctor. Two requests can be pending for the same slot, but only one can be approved. Cancelling the approved appointment releases the slot.

The default server binds to the local computer. Before use on a hospital network, configure authenticated MongoDB access, HTTPS and SECURE_COOKIES=true.

## Testing

Run npm test with a local MongoDB replica set. Stock receipts, dispensing, invoicing and payments use MongoDB transactions, which require a replica set or Atlas. Set HMS_TEST_MONGODB_URI to use a different test server. The integration test creates and removes its own temporary database with sample accounts and patients.

The Vercel deployment uses MongoDB for live testing. Use sample data. The PostgreSQL foundation in foundation/ is reserved for a future migration.

## Patient records

- Receptionists can find patients by name, telephone or patient number, edit demographics and open the appointment form from a profile.
- The displayed patient number is derived from the stable MongoDB record ID, including for patients registered before this release.
- Receptionists can see appointment and visit history. Doctors can open profiles for patients assigned to them through an approved appointment or walk-in. The profile links doctors only to their own consultations.

## Visits and consultations

- Reception can check in an approved appointment on its scheduled date in East Africa Time, or register a walk-in from Visits or the patient profile.
- The visit queue shows Waiting, In consultation and Closed. Reception can track the status. Only the assigned doctor can read or enter the consultation notes.
- Save notes to keep a consultation in progress. Closing it requires symptoms, diagnosis and a treatment plan. Closed notes are read-only.
- The visit is stored with its appointment in one MongoDB document. Walk-ins use the same storage without reserving a booking slot. This allows check-in and cancellation to compete atomically and leaves earlier bookings compatible. Each consultation has an edit revision so concurrent updates cannot silently overwrite notes.

## Nursing

- Reception can assign or change the nurse from an open visit. One nurse is assigned at a time. Previous assessments retain the recording nurse's name and timestamp.
- The nurse opens Nursing to record blood pressure, temperature, pulse, breathing rate, oxygen saturation, weight, height or observations. Record only the measurements that were taken.
- Assessments are added to the history as separate entries. The assigned doctor sees them on the consultation page. Reception can see the assignment and visit status. A closed visit keeps assessments available for review by authorised users.

## Laboratory

- Administrators maintain test codes, names, prices and availability under Lab tests. Orders retain the name, code and price that applied when the doctor ordered the test. Cashiers can invoice these charges through Billing.
- The assigned doctor orders an active test from an open consultation. The technician opens Laboratory to accept the order, record specimen details and enter a result with optional units and reference range.
- Verification and publication are separate permissions assigned under Staff. The assigned doctor sees only the latest published result. An unpublished correction leaves the last published result visible.
- Corrections add a revision and a reason. Result entry, verification and publication record the actor and time. Laboratory staff can finish a test after the originating consultation closes.

## Medicine stock and dispensing

- The administrator registers medicines and selling prices under Medicines. Each medicine has a fixed stock unit. The pharmacist records deliveries by batch number and expiry date. The catalogue shows low stock and expired quantities.
- Doctors see the available quantity when choosing a medicine. Prescriptions retain the price at the time they were issued. Availability excludes reserved stock and batches past their expiry date in East Africa Time.
- In Pharmacy, open the prescription and confirm the quantity to reserve. The system allocates the earliest-expiring usable stock first, across batches when needed. If there is only enough stock for part of the prescription, confirm a smaller quantity with the patient's agreement. The remaining quantity stays open.
- In Billing, open the patient's visit, issue the reserved medicine invoice and record the full payment. Pharmacy can then confirm handover. An unpaid reservation can be released manually. It expires after 30 minutes or at batch expiry, whichever comes first. When the relevant screens are next opened, expired unpaid stock is released and any unpaid medicine invoice is cancelled. Paid stock stays reserved for pickup. If a paid batch later expires, Pharmacy and Billing must resolve it before handover.

## Billing and receipts

- An administrator sets service prices under Service prices. In Billing, a cashier opens a checked-in visit to invoice services and lab orders. Prescriptions created before stock confirmation was introduced keep their existing dispensing-based billing. New prescriptions are charged on a separate reservation invoice, and handover adds no second charge.
- Invoices preserve the selected details and prices. Cashiers record payments in TZS. Medicine reservation invoices require full payment, and other invoices accept partial payments. Non-cash payments need a transaction reference.
- Each payment issues its own printable receipt with the amount paid and the balance at the time of payment. Older receipts retain the original balance. Payment reversals, refunds and insurance are outside this phase.

## Reports and exports

- Administrators can open operational and financial reports. Cashiers can open financial reports. Report pages and downloads require the same permissions.
- Operational reports cover daily and monthly patient registration, consultations, laboratory tests, medicine stock, expired batches and recorded staff workflow activity.
- Financial reports cover daily and monthly revenue, outstanding invoices and payment history. Revenue is based on recorded payments. Outstanding invoices and stock are current snapshots.
- Date filters are inclusive in East Africa Time. Monthly reports include the months covered by the selected dates, with partial months when the selection starts or ends mid-month.
- Report pages support pagination. PDF and Excel downloads include the selected report period. A single export supports up to 5,000 rows and a 4 MiB response. Reports reject larger downloads without silently dropping rows.
- The staff activity report draws on recorded workflow actions. It is separate from a formal system audit history.

## Operations

See [Operations](docs/OPERATIONS.md) for deployment checks, operator password recovery, the audit log, backup and restore procedures, and application routes.

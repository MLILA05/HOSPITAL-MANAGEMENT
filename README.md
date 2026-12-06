# Web-Based Hospital Management System

A staff web application for registering patients and managing appointment requests. It uses Node.js, Express, MongoDB, and HTML, CSS and JavaScript.

## Run locally

1. Install Node.js 24 or later and start MongoDB. The default connection is mongodb://127.0.0.1:27017.
2. Run npm install in this folder. To use a different MongoDB server, copy .env.example to .env and set MONGODB_URI. You can also set the database name, host and port in that file.
3. Create staff accounts. Each command prompts for a password of at least 12 characters. Use different passwords for each account.

   ```powershell
   npm run staff:create -- admin admin "System Administrator"
   npm run staff:create -- receptionist reception "Hospital Reception"
   npm run staff:create -- doctor doctor1 "Doctor One"
   ```

4. Run npm start and open http://127.0.0.1:3000.

## Appointment workflow

- Administrators and receptionists register patients, submit requests, search the appointment list, and approve or cancel requests.
- Doctors sign in and see only their own appointment requests and appointments.
- Appointments use 30-minute slots from 08:00 to 17:30 East Africa Time. Approval reserves the slot for the selected doctor. Two requests can be pending for the same slot, but only one can be approved. Cancelling the approved appointment releases the slot.

The default server binds to the local computer. Before use on a hospital network, configure authenticated MongoDB access, HTTPS and SECURE_COOKIES=true.

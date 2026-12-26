# WhereIsMyDoc

WhereIsMyDoc helps patients find verified doctors and facilities, check location-specific OPD availability, book appointments, and follow their queue token. The repository includes the HTML page prototypes in `pages/` and a same-origin Express API backed by MongoDB.

## Run locally

Requirements: Node.js 20.19 or newer and Docker with the Compose plugin. `TRUST_PROXY` defaults to one hop for the Codespaces proxy; set it to the actual reverse-proxy hop count in other deployments.

1. Start MongoDB: `docker compose up -d mongodb`
2. Create local config: `cp .env.example .env` and set a private `JWT_SECRET`.
3. Install dependencies: `npm install`
4. Load the development directory and demo accounts: `npm run seed`
5. Start the web app and API: `npm start`
6. Open http://localhost:3000/pages/index.html

`npm run dev` restarts the server when backend files change. `npm run check` runs Node syntax checks. `docker compose down` stops the local database; its data remains in the named volume.

### Development accounts

The seed script is disabled when `NODE_ENV=production`. It creates the following local-only accounts; passwords can be overridden with `DEMO_PATIENT_PASSWORD`, `DEMO_PROVIDER_PASSWORD`, and `DEMO_ADMIN_PASSWORD` before running the seed.

| Role | Email | Default password |
| --- | --- | --- |
| Patient | `patient@whereismydoc.test` | `Patient123!` |
| Solo doctor / facility owner | `doctor@whereismydoc.test` | `Provider123!` |
| Doctor | `rohan@whereismydoc.test` | `Provider123!` |
| Platform admin | `admin@whereismydoc.test` | `Admin123!` |

In development, OTP endpoints return a `developmentCode` and the patient registration screen displays it. No SMS or email provider is configured. Do not use real patient details or credentials in this local environment.

## Backend

The Express API uses Mongoose models for users, facilities, departments, doctors, doctor-facility assignments, facility staff, weekly availability, appointments, reviews, specialties, symptoms, cities, leaves, slot holds, and token counters. Doctors and facilities remain separate records connected by `DoctorFacility`, so a doctor can work at multiple facilities and a facility can host multiple doctors.

Implemented API areas include authentication and role checks, public search and profiles, provider facility/departments/staff/roster management, doctor schedules and leaves, appointment slot holds and bookings, patient history and verified reviews, OPD queues, and admin verification/catalog/listing/review endpoints. A unique MongoDB slot key protects concurrent bookings, and expiring holds use a TTL index. Uploaded verification files are stored outside the public static directory and have an admin-only download endpoint.

External integrations still needed before production: SMS/email delivery, password-reset delivery, cloud document storage, online payments, real-time SSE/WebSocket queue updates, audited admin actions, account recovery, and deployment-grade MongoDB authentication/backup. Configure HTTPS and a strong secret; do not expose development OTPs or seed accounts in production.

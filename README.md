# WhereismyDr.

WhereismyDr. is a healthcare discovery and OPD booking platform for finding nearby doctors and clinics, comparing options, booking appointments, tracking digital queue tokens, and managing care records.

The app includes a patient-facing web experience, clinic/provider dashboards, a legacy page prototype set, and an Express + MongoDB API.

## Features

- Search doctors and facilities by specialty, symptoms, location, fee, gender, and availability
- Compare up to three doctors by wait time, fee, distance, rating, and next slot
- View live wait, clinic, telehealth, emergency, and appointment information
- Hold and book appointment slots, then track the digital queue and token
- Manage saved providers, health records, reviews, and patient appointments
- Manage clinic rosters, schedules, reception queues, staff, and analytics
- Review facilities and listings through platform-admin endpoints
- Upload verification documents through protected admin workflows

## Project layout

| Path | Purpose |
| --- | --- |
| `site/` | Primary WhereismyDr. web pages |
| `pages/` | Legacy and role-specific HTML prototypes |
| `public/assets/` | Public assets served before the `assets/` fallback |
| `assets/` | Shared styles and images |
| `server/` | Express routes, models, authentication, seed scripts, and database setup |
| `server.js` | Application entry point |
| `docker-compose.yml` | Local MongoDB service |

The primary routes are available at `/`, `/explore`, `/compare`, `/doctor/:id`, `/clinic/:id`, `/book/:doctorId`, `/track/:bookingId`, and `/dashboard`. Role and legacy routes are also mapped in `server/index.js`.

## Run locally

Requirements: Node.js 20.19 or newer and Docker with the Compose plugin.

```bash
# Start MongoDB
docker compose up -d mongodb

# Create local configuration
copy .env.example .env

# Install dependencies
npm install

# Seed the healthcare directory and demo accounts
npm run seed

# Start the web app and API
npm start
```

Open <http://localhost:3000/>.

`npm run dev` starts the server in watch mode. `npm run check` runs syntax checks for the JavaScript entry points and server modules. `docker compose down` stops MongoDB while preserving data in the `whereismydoc-data` named volume.

## Configuration

Copy `.env.example` to `.env` and set the required values:

| Variable | Description |
| --- | --- |
| `PORT` | Local HTTP port (default: `3000`) |
| `MONGODB_URI` | MongoDB connection string |
| `JWT_SECRET` | Private signing secret for authentication cookies/tokens |
| `TRUST_PROXY` | Reverse-proxy hop count (default: `1`) |
| `UPLOAD_DIR` | Optional verification-upload directory |
| `GEOAPIFY_API_KEY` | Optional routing, geocoding, and distance integration |
| `GOOGLE_MAPS_API_KEY` | Optional Google Maps distance integration |
| `ALLOWED_ORIGINS` | Optional comma-separated CORS origins |

Use a long, private `JWT_SECRET` outside local development.

## Development accounts

The seed script is disabled when `NODE_ENV=production`. Demo passwords can be overridden with `DEMO_PATIENT_PASSWORD`, `DEMO_PROVIDER_PASSWORD`, and `DEMO_ADMIN_PASSWORD`.

| Role | Email | Default password |
| --- | --- | --- |
| Patient | `patient@whereismydoc.test` | `Patient123!` |
| Solo doctor / facility owner | `doctor@whereismydoc.test` | `Provider123!` |
| Doctor | `rohan@whereismydoc.test` | `Provider123!` |
| Platform admin | `admin@whereismydoc.test` | `Admin123!` |

In development, OTP responses include a `developmentCode` and the patient registration screen displays it. No SMS or email provider is configured. Do not use real patient information or credentials in this local environment.

## API and storage

The MongoDB-backed API uses Mongoose for users, facilities, departments, doctors, doctor-facility assignments, staff, schedules, leaves, appointments, reviews, specialties, symptoms, cities, slot holds, token counters, health records, saved items, and other platform data.

Doctors and facilities are separate records connected by `DoctorFacility`, allowing a doctor to serve multiple facilities and a facility to host multiple doctors.

The `/api/wmd` API provides discovery, booking, queue, review, saved-item, record, provider, analytics, and admin workflows. `/api` contains the existing authentication and role-based API. Appointment bookings use slot protection and expiring holds.

Uploaded verification files are written outside the public static directory and are available only through admin-only download endpoints.

## Deployment (Cloudflare Workers)

The repository is configured for **Cloudflare Workers + Workers Static Assets** via [cloudflare.config.ts](cloudflare.config.ts), [vite.config.mjs](vite.config.mjs), and [src/worker.mjs](src/worker.mjs):

- Local Worker preview (`workerd`): `npm run cf:dev`
- Build `.cloudflare/output/v1/`: `npm run cf:build`
- Deploy to Cloudflare: `npm run cf:deploy` (requires `npx cf auth login` or `CLOUDFLARE_API_TOKEN`)

Configure `MONGODB_URI`, `JWT_SECRET`, and optional integration keys (`GEMINI_API_KEY`, `GEOAPIFY_API_KEY`, `GOOGLE_MAPS_API_KEY`) as Cloudflare Worker secrets. If running on Cloudflare without `MONGODB_URI`, the app serves an in-memory interactive preview store with the `X-WMD-Storage: preview-memory` response header.

Once deployed to your final domain or `workers.dev` URL, update all sitemap, `robots.txt`, Open Graph, and canonical URLs with:

```bash
npm run seo:origin -- https://whereismydr.<your-subdomain>.workers.dev
```

Before production, configure HTTPS, deployment-grade MongoDB authentication and backups, SMS/email delivery, password-reset delivery, cloud document storage, online payments, real-time queue updates, audited admin actions, and account recovery.

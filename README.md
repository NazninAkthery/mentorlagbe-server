# MentorLagbe API

Express + MongoDB backend for the MentorLagbe tuition and mentorship platform: Better Auth email/password accounts, role-based JWT middleware, tuition and application flows, admin moderation, Stripe subscriptions and an ImgBB upload proxy. The Next.js client lives in the separate `mentorlagbe-client` repository.

## Collections

| Collection | Purpose |
| --- | --- |
| `users` | Accounts with role (`student` / `tutor` / `admin`), profile fields and plan (`free` / `pro`) |
| `tuitions` | Tutor listings with approval status (`pending` / `approved` / `rejected`) and active flag |
| `applications` | Student applications with status (`pending` / `accepted` / `rejected`) |
| `payments` | Stripe subscription transactions |

Better Auth additionally manages its own `sessions`, `accounts` and `verifications` collections.

## Endpoints

| Method and path | Access |
| --- | --- |
| `ANY /api/auth/*` | Better Auth routes (sign-up, sign-in, session) |
| `POST /api/account/role` | Select the student/tutor role once after sign-up |
| `GET /api/token` | Issue a short-lived JWT for protected API calls |
| `GET /api/tuitions` | Public — search, subject/class level/mode filters, pagination |
| `GET /api/tuitions/:id` | Public — approved and active listing |
| `GET /api/tuitions/mine` · `POST /api/tuitions` | Tutor — own listings, create (free plan capped at two) |
| `PATCH /api/tuitions/:id` · `DELETE /api/tuitions/:id` | Tutor — edit (re-enters approval), delete |
| `POST /api/applications` | Student — apply, duplicates rejected |
| `GET /api/applications/mine` | Student — own applications |
| `GET /api/applications/received` | Tutor — applicants for own tuitions |
| `PATCH /api/applications/:id` | Tutor — accept or reject |
| `DELETE /api/applications/:id` | Student — cancel while pending |
| `GET /api/dashboard` | Authenticated — role-aware stats |
| `GET/PATCH /api/profile` | Authenticated — profile read and update |
| `GET /api/admin/users` · `PATCH /api/admin/users/:email` | Admin — list users, change role |
| `GET /api/admin/tuitions` · `PATCH /api/admin/tuitions/:id` | Admin — approve or reject listings |
| `GET /api/admin/payments` | Admin — Stripe transactions |
| `POST /api/payments/checkout` | Authenticated — Stripe Checkout session (tutor $15 / student $10) |
| `POST /api/stripe/webhook` | Stripe — records the payment and upgrades the plan |
| `POST /api/images` | Authenticated — ImgBB upload proxy (5 MB, common image types) |
| `GET /api/health` | Public — health check |

## Environment variables

Copy `.env.example` to `.env`. `BETTER_AUTH_SECRET` and `JWT_SECRET` must be independent random strings of at least 32 characters.

| Key | Purpose |
| --- | --- |
| `PORT` | HTTP port (default 4000) |
| `CLIENT_ORIGIN` | Client origin allowed by CORS and Better Auth trusted origins |
| `MONGODB_URI` / `MONGODB_DB` | MongoDB connection string (also accepts `MONGO_MONGODB_URL`) and database name |
| `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL` | Better Auth session secret and public base URL |
| `JWT_SECRET` | Signing key for protected-API JWTs |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | Stripe checkout and webhook signature verification |
| `IMGBB_API_KEY` | ImgBB upload proxy |
| `ADMIN_EMAIL` | Account promoted by `npm run promote-admin` |

## Local setup

```powershell
npm install
npm run dev              # tsx watch development server
npm run seed             # realistic sample tutors, tuitions and applications
npm run promote-admin    # grant the admin role to ADMIN_EMAIL
```

## Deployment notes

- Deploy to any Node host (`npm run build` then `npm run start`) and set every environment variable above. `CLIENT_ORIGIN` and `BETTER_AUTH_URL` must match the deployed client and server origins — CORS, cookies and trusted origins depend on them.
- A Vercel serverless entry is included (`api/index.ts` with routing in `vercel.json`): import the repository as an **Other** project on Vercel, set the environment variables, and deploy.
- Create a Stripe webhook endpoint for `/api/stripe/webhook` subscribed to `checkout.session.completed` and set its signing secret as `STRIPE_WEBHOOK_SECRET`.
- Production cookies are automatically `Secure` with `SameSite=None`, so the API can serve a cross-domain client.

## npm packages

Express, MongoDB Node driver, Better Auth with the MongoDB adapter, jose (JWT), Zod, Stripe, Multer, CORS, dotenv, TypeScript, tsx.

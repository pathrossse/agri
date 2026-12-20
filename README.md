# AgriTech — Full-Stack Agricultural Equipment Rental Management System

**Dharti Agri Rentals** full-stack platform built with **Next.js (TypeScript + Tailwind CSS + Recharts)**, **Node.js / Express.js**, and **PostgreSQL (`pg` + raw SQL migrations)**. No ORM (Prisma/Sequelize) or BaaS replacements are used.

**Live website:** https://frontend-seven-lime-37.vercel.app

## Project Structure

| Folder | What it is |
| --- | --- |
| [`backend1/`](backend1/README.md) | Express + TypeScript REST API, `pg` with raw SQL migrations, JWT auth, Zod validation. PostgreSQL `btree_gist` exclusion constraints prevent double-bookings. |
| `frontend/` | Next.js App Router, TypeScript, Tailwind CSS, Recharts. Staff dashboard plus a customer portal at `/customer`. |
| `neon.ts`, `.neon`, `package.json` | Neon CLI project config only. |

## Implemented Features

1. **Authentication & RBAC** — JWT login/logout, role-based access for `owner`, `manager`, `staff`, and `operator`, owner user administration (`/users`), protected routes.
2. **Farmer Management** — CRUD, search, village filter, pagination, detailed farmer profile drawer with fields, bookings, invoices, tool rentals & outstanding khata balance.
3. **Field Management** — Associate fields with farmers, track village, crop & acreage, search/filter/CRUD.
4. **Equipment Management** — Tractors, seed drills, combine harvesters, straw reapers; `available` / `rented` / `maintenance` / `retired` statuses; engine hours & service-due alerts; rate editing per category (existing bookings keep their agreed rate).
5. **Operator Management** — Profiles, active toggle, conflict-free assignment enforcement, operator schedule drawer.
6. **Bookings & Scheduling** — List & calendar scheduling views, live equipment & operator availability checks, confirm/start/cancel/reschedule workflows, rate locked when booked, breakdown rescheduling alerts.
7. **Job Management** — Start and complete jobs with start/end meter, downtime (not charged on hourly jobs), area acres, farmer confirmation; verify/adjust unbilled records.
8. **Fuel Management** — Record diesel refills linked to equipment & jobs (validated server-side), fuel expense summaries & Recharts bar chart.
9. **Maintenance Management** — Service, breakdown & repair logging; automatic maintenance status & booking rescheduling alerts; direct compatible-equipment rescheduling.
10. **Small Tool Rentals** — Tool catalog, checkout with security deposit, return workflow with live late/damage fee & refund calculation, overdue tracking & rental history.
11. **Spare Parts Inventory** — Stock tracking, reorder thresholds, low-stock alerts, atomic usage deduction & usage history.
12. **Billing & Invoicing** — Auto-calculated from verified jobs using the booking's agreed rate, authorized discounts (owner/manager only), duplicate invoice prevention, printable receipt layout.
13. **Payments & Credit Management** — Partial & full payments (`cash`, `upi`, `credit_adjustment`), over-payment prevention, paid/partial/unpaid statuses, payment history.
14. **Analytics Dashboard** — Today / week / season / all-time filter for revenue, costs, jobs and income minus cost per machine; live fleet, stock and dues cards; Recharts charts; CSV report download.
15. **Operator Pay** — Unpaid hours and wages per operator (hourly, daily or monthly), bonus and deduction, payment history; the same work or month cannot be paid twice.
16. **Subsidy Claims** — Claim amount from purchase cost and percentage, application details, status, money received and pending.
17. **AI Assistant** — Chat box on the customer page that answers questions about machines, prices and booking in Hindi or English, using live prices. Needs `ANTHROPIC_API_KEY` on the backend.

## Local Setup

### 1. Database & Backend

```powershell
cd backend1
npm install
Copy-Item .env.example .env
# Edit backend1/.env: set DATABASE_URL and JWT_ACCESS_SECRET (32+ chars)

docker compose up -d   # optional: local PostgreSQL 16
npm run db:setup       # migrations + seed data
npm run dev            # http://localhost:4000
```

- Health check: `http://localhost:4000/health`
- API docs (Swagger): `http://localhost:4000/api/docs`
- Seeded logins are listed in [`backend1/README.md`](backend1/README.md). Change those passwords before deploying.

### 2. Frontend

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev            # http://localhost:3000
```

## Checks

```powershell
cd backend1
npm run typecheck
npm test

cd ../frontend
npm run typecheck
npm run build
```

## Deployment

- **Database (Neon):** use the pooled connection string as `DATABASE_URL`. Optionally set `DATABASE_URL_UNPOOLED` for migrations and seeding.
- **Backend (Render):** root directory `backend1`, build command `npm install --include=dev && npm run build`, start command `npm start`. Set `DATABASE_URL`, `JWT_ACCESS_SECRET` and `CORS_ORIGINS=https://<your-vercel-domain>`. Add `ANTHROPIC_API_KEY` to turn on the AI assistant. Run `npm run db:setup` once.
- **Frontend (Vercel):** root directory `frontend`, with `NEXT_PUBLIC_API_URL=https://<your-render-backend-url>`.

Build output (`dist/`, `.next/`) is generated on deploy and is not committed.

# EcoTrack – E-Waste Collection & EPR Credit Management Platform

**Tagline:** Give Your E-Waste a Second Life.

EcoTrack is a university software engineering project connecting **citizens**, **authorized collection partners**, **certified recyclers**, and **administrators** to manage electronic waste collection, verified recycling batches, and auditable Extended Producer Responsibility (EPR) records.

---

## Confirmed Technology Stack

- **Frontend 1 (`react-app/`):** React + Vite + JavaScript (JSX) + React Router + Tailwind CSS + Lucide React
- **Frontend 2 (`next-app/`):** Planned separate Next.js + JavaScript (JSX) application (communicates with the same Express REST API)
- **Backend (`backend/`):** Node.js + Express.js REST API (`bcrypt` + JWT authentication, role-based authorization, login rate limiting)
- **Database:** PostgreSQL + Standard SQL + Node.js `pg` package (parameterized queries & explicit transactions)

---

## Project Structure

```text
EcoTrack/
├── react-app/                  # Frontend 1: React + Vite + JavaScript (JSX) + Tailwind CSS
├── backend/                    # Backend: Node.js + Express.js + PostgreSQL (pg) + SQL
│   ├── scripts/
│   │   └── bootstrapAdmin.js   # One-time secure initial ADMIN provisioning
│   ├── sql/
│   │   ├── 001_schema.sql                      # PostgreSQL DDL schema, FKs, CHECK constraints & indexes
│   │   ├── 002_seed.sql                        # Standardized e-waste category seed data
│   │   ├── 003_partner_assignment_acceptance.sql # Stage 5 migration: partner_accepted_at + CHECK
│   │   ├── 004_epr_ledger_integrity.sql        # Stage 6 migration: EPR uniqueness & immutability trigger
│   │   └── 005_admin_management.sql            # Stage 7 migration: assignment logs, review metadata & status audits
│   └── src/
│       ├── config/             # env.js, db.js (pg Pool & withTransaction)
│       ├── controllers/        # auth, pickup, partner, recycling, epr, admin controllers
│       ├── middleware/         # authMiddleware, rateLimitMiddleware, errorMiddleware
│       ├── routes/             # health, auth, pickup, partner, recycling, epr, admin routes
│       ├── services/           # auth, pickup, partner, recycling, epr, admin services
│       ├── utils/              # constants, validators, pickup/partner/recycling/epr/admin validators
│       ├── app.js
│       └── server.js
├── documentation/              # Requirements, schema, setup guide, development log
└── README.md
```

---

## Current Progress

- **React UI & Stage 8 Integration (`react-app/`):** Landing Page (`/`), Login (`/login`), Citizen-only Public Registration (`/register`), Forgot Password (`/forgot-password`), centralized same-origin API client (`/api/v1`), `AuthContext` + `ProtectedRoute`, **Global Light/Dark Mode**, and live API-connected dashboards for **Citizen** (`/dashboard/citizen`), **Collection Partner** (`/dashboard/partner`), **Recycler** (`/dashboard/recycler`), and **Admin** (`/dashboard/admin`).
- **Backend Stage 1:** Express initialization, CORS allowlist, `pg` lazy connection pool, transactional helper (`withTransaction`), JWT/RBAC middleware, login rate limiting, and secure one-time admin bootstrap script.
- **Backend Stage 2:** Standard PostgreSQL schema (`users`, `role_audit_logs`, `ewaste_categories`, `pickup_requests`, `collection_records`, `recycling_batches`, `recycling_batch_items`, `epr_ledger`) and reference category seed SQL.
- **Backend Stage 3:** Authentication APIs (`POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `POST /api/v1/auth/logout`) with Citizen-only public registration, bcrypt hashing, rate-limited login, signed JWT issuance, and PostgreSQL-authoritative profile checks.
- **Backend Stage 4:** Citizen Pickup Request APIs (`POST /api/v1/pickups`, `GET /api/v1/pickups/my`, `GET /api/v1/pickups/:id`, `PATCH /api/v1/pickups/:id`, `PATCH /api/v1/pickups/:id/cancel`) with `CITIZEN`-only RBAC, strict ownership checks, transactional updates/cancellations, and parameterized SQL.
- **Backend Stage 5:** Collection Partner APIs (`GET /api/v1/partner/pickups`, `GET /api/v1/partner/pickups/:id`, `PATCH /api/v1/partner/pickups/:id/accept`, `POST /api/v1/partner/pickups/:id/collect`, `GET /api/v1/partner/collections`, `GET /api/v1/partner/collections/:id`) plus numbered migration `003_partner_assignment_acceptance.sql`.
- **Backend Stage 6:** Recycling Batch APIs (`/api/v1/recycling/batches/*`, `/api/v1/recycling/eligible-collections`) and append-only EPR Ledger APIs (`/api/v1/epr/ledger/*`) plus numbered migration `004_epr_ledger_integrity.sql`.
- **Backend Stage 7:** Admin Verification, Assignment, Audited Role/Status Management & Dashboard Stats APIs (`/api/v1/admin/*`) plus numbered migration `005_admin_management.sql`.
- **Next Step:** Run PostgreSQL, the Express backend (`backend/`), and the React frontend (`react-app/`) together locally in VS Code for live end-to-end verification before deployment.

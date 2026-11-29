# EcoTrack Backend (Node.js + Express.js + PostgreSQL)

Standalone REST API designed to serve both the **React (Vite)** application (`react-app/`) and the future **Next.js** application (`next-app/`).

---

## Directory Structure

```text
backend/
├── package.json
├── .env.example
├── README.md
├── scripts/
│   └── bootstrapAdmin.js          # One-time secure initial ADMIN provisioning
├── sql/
│   ├── 001_schema.sql                       # Standard PostgreSQL tables, FKs, CHECKs, indexes
│   ├── 002_seed.sql                         # Standardized e-waste category reference data
│   ├── 003_partner_assignment_acceptance.sql # Stage 5 migration: partner_accepted_at + CHECK
│   ├── 004_epr_ledger_integrity.sql         # Stage 6 migration: EPR uniqueness & immutability trigger
│   └── 005_admin_management.sql             # Stage 7 migration: assignment logs, review metadata & status audit logs
├── tests/
│   ├── pickupValidation.test.js             # Stage 4 validation unit tests
│   ├── partnerValidation.test.js            # Stage 5 validation unit tests
│   ├── recyclingEprValidation.test.js       # Stage 6 recycling & EPR validation unit tests
│   └── adminStage7.test.js                  # Stage 7 admin RBAC, workflow & stats unit tests
└── src/
    ├── config/
    │   ├── env.js                           # Server-side environment configuration
    │   └── db.js                            # Lazy pg Pool, parameterized query(), withTransaction()
    ├── middleware/
    │   ├── authMiddleware.js                # JWT verification + DB-authoritative RBAC middleware
    │   ├── rateLimitMiddleware.js           # Login rate limiter
    │   └── errorMiddleware.js               # Safe centralized error & PG constraint handler
    ├── routes/
    │   ├── healthRoutes.js                  # /api/v1/health and /api/v1/health/db
    │   ├── categoryRoutes.js                # /api/v1/categories (active PostgreSQL e-waste categories)
    │   ├── authRoutes.js                    # /api/v1/auth/* (Stage 3 auth APIs)
    │   ├── pickupRoutes.js                  # /api/v1/pickups/* (Stage 4 citizen pickup APIs)
    │   ├── partnerRoutes.js                 # /api/v1/partner/* (Stage 5 collection partner APIs)
    │   ├── recyclingRoutes.js               # /api/v1/recycling/* (Stage 6 recycling batch APIs)
    │   ├── eprRoutes.js                     # /api/v1/epr/* (Stage 6 EPR ledger APIs)
    │   └── adminRoutes.js                   # /api/v1/admin/* (Stage 7 admin APIs)
    ├── controllers/
    │   ├── authController.js                # Stage 3 authentication handlers
    │   ├── pickupController.js              # Stage 4 citizen pickup handlers
    │   ├── partnerController.js             # Stage 5 collection partner handlers
    │   ├── recyclingController.js           # Stage 6 recycling batch handlers
    │   ├── eprController.js                 # Stage 6 EPR ledger handlers
    │   └── adminController.js               # Stage 7 admin verification, assignment, user & stats handlers
    ├── services/
    │   ├── authService.js                   # Stage 3 bcrypt, JWT, PostgreSQL auth service
    │   ├── pickupService.js                 # Stage 4 transactional citizen pickup service
    │   ├── partnerService.js                # Stage 5 transactional collection partner service
    │   ├── recyclingService.js              # Stage 6 transactional recycling batch service
    │   ├── eprService.js                    # Stage 6 transactional EPR ledger service
    │   ├── adminServiceCore.js              # Stage 7 testable transactional admin service factory
    │   └── adminService.js                  # Stage 7 PostgreSQL-bound admin service exports
    ├── utils/
    │   ├── constants.js                     # Roles, statuses, EPR entry types
    │   ├── validators.js                    # Shared server-side validation helpers
    │   ├── pickupValidators.js              # Stage 4 citizen pickup validators
    │   ├── partnerValidators.js             # Stage 5 collection partner validators
    │   ├── recyclingValidators.js           # Stage 6 recycling batch validators
    │   ├── eprValidators.js                 # Stage 6 EPR ledger validators
    │   └── adminValidators.js               # Stage 7 admin request & query validators
    ├── app.js                               # Express app setup & CORS allowlist
    └── server.js                            # HTTP server entry point
```

---

## Stage 3 Authentication API Endpoints

- `POST /api/v1/auth/register` — Public Citizen-only registration (`CITIZEN` role enforced server-side, email normalized, bcrypt password hashing, duplicate email protection).
- `POST /api/v1/auth/login` — Rate-limited login (`loginRateLimiter`), bcrypt verification, inactive-account rejection, signed JWT with configurable `JWT_EXPIRES_IN`.
- `GET /api/v1/auth/me` — Protected by `authenticateToken`; fetches authoritative user role and `is_active` status directly from PostgreSQL.
- `POST /api/v1/auth/logout` — Protected by `authenticateToken`; acknowledges client-side logout and explicitly documents the stateless JWT limitation (tokens remain valid until `JWT_EXPIRES_IN` unless server-side revocation is added later).

## Stage 4 Citizen Pickup Request API Endpoints (`CITIZEN` Role Required)

- `POST /api/v1/pickups` — Creates a citizen pickup request in `PENDING` status with a unique `request_code`; derives `citizen_id` from the verified JWT/DB user and validates active category, positive weight, and date.
- `GET /api/v1/pickups/my` — Lists paginated pickup requests owned exclusively by the authenticated citizen, sorted newest first, with optional `status`, `categoryId`/`categoryCode`, and `search` filters.
- `GET /api/v1/pickups/:id` — Returns full pickup details only if owned by the authenticated citizen (`404` otherwise, preventing IDOR and existence discovery).
- `PATCH /api/v1/pickups/:id` — Updates editable fields on `PENDING` requests inside a transaction; rejects status, ownership, partner, verified-weight, and EPR field mutations (`403`).
- `PATCH /api/v1/pickups/:id/cancel` — Cancels eligible (`PENDING` or `ASSIGNED`) requests without deleting rows; blocks cancellation if `COLLECTED`, `RECYCLED`, already `CANCELLED`, or linked to a `collection_records` row.

## Stage 5 Collection Partner API Endpoints (`COLLECTION_PARTNER` Role Required)

- `GET /api/v1/partner/pickups` — Lists paginated pickup requests assigned strictly to the authenticated partner, sorted by `preferred_pickup_date ASC, created_at DESC`, with `status`, `preferredPickupDate`, and `search` filters.
- `GET /api/v1/partner/pickups/:id` — Returns full assigned pickup details (`404` if missing or assigned to another partner).
- `PATCH /api/v1/partner/pickups/:id/accept` — Records partner acceptance (`partner_accepted_at = NOW()`) inside a locked transaction for `ASSIGNED` pickups; blocks duplicate or conflicting acceptance (`409`).
- `POST /api/v1/partner/pickups/:id/collect` — Atomically creates one `PENDING` collection record with server-recorded `collection_date` and transitions pickup status from `ASSIGNED` to `COLLECTED`; rejects forged partner IDs, self-verification, duplicate collections, and unaccepted pickups.
- `GET /api/v1/partner/collections` — Lists paginated collection records owned by the authenticated partner with optional `verificationStatus` filter.
- `GET /api/v1/partner/collections/:id` — Returns an individual collection record and linked pickup (`404` if owned by another partner).
- `PATCH` / `PUT /api/v1/partner/collections/:id` — Explicitly rejected with `403 Forbidden` (partners cannot modify or self-verify records after submission).

## Stage 6 Recycling Batch & EPR Ledger API Endpoints

- `GET /api/v1/categories` (public read-only) — Returns active e-waste categories from `ewaste_categories` for pickup request creation and filtering.
- `GET /api/v1/recycling/eligible-collections` (`RECYCLER` / `ADMIN`) — Lists `VERIFIED` collection records not yet linked to any recycling batch so recyclers can compose batches without guessing IDs.
- `POST /api/v1/recycling/batches` (`RECYCLER`) — Atomically locks `VERIFIED` collection records (`FOR UPDATE`), blocks `PENDING`/`REJECTED` or already-batched records, validates weights against total collected weight, and inserts `recycling_batches` + `recycling_batch_items`.
- `GET /api/v1/recycling/batches` (`RECYCLER` own batches / `ADMIN` all batches) — Paginated newest-first list with `status` and date filters.
- `GET /api/v1/recycling/batches/:id` (`RECYCLER` owner / `ADMIN`) — Batch details plus associated collection records (`404` for missing or non-owned).
- `PATCH /api/v1/recycling/batches/:id` (`RECYCLER` owner) — Updates eligible processing details (`RECEIVED`/`IN_PROGRESS`/`COMPLETED` only); blocks self-verification, ownership changes, and edits after EPR issuance.
- `POST /api/v1/epr/ledger` (`ADMIN`) — Issues an immutable `CREDIT_ISSUED` ledger entry for a `VERIFIED` recycling batch with explicit `creditAmount` and `conversionBasis` (no hardcoded conversion rate); prevents duplicate issuance and marks linked pickups `RECYCLED`.
- `GET /api/v1/epr/ledger` & `GET /api/v1/epr/ledger/:id` (`ADMIN`) — Paginated audit listing and individual entry lookup with linked batch and adjustments.
- `POST /api/v1/epr/ledger/:id/adjustment` (`ADMIN`) — Appends a linked `ADJUSTMENT` or `REVERSAL` entry referencing `related_ledger_id` without altering the original entry; blocks duplicate reversals.
- `PATCH` / `PUT` / `DELETE /api/v1/epr/ledger/:id` (`ADMIN`) — Explicitly rejected with `403 Forbidden` (and blocked at PostgreSQL level by trigger `trg_epr_ledger_immutable`).

## Stage 7 Admin Verification, Assignment, Role Management & Dashboard Stats (`ADMIN` Role Required)

- `GET /api/v1/admin/pickups` — Paginated newest-first list of all citizen pickup requests with `status`, `assignedPartnerId`, `categoryId`/`categoryCode`, and `search` filters.
- `PATCH /api/v1/admin/pickups/:id/assign` — Atomically assigns an active `COLLECTION_PARTNER` to a `PENDING` pickup (or safely reassigns an `ASSIGNED` pickup before any collection record exists), resets `partner_accepted_at = NULL`, and writes `pickup_assignment_logs`.
- `GET /api/v1/admin/collections` & `GET /api/v1/admin/collections/:id` — Paginated list and detail view of collection records with `verificationStatus`, `partnerId`, and `date`/`dateFrom`/`dateTo` filters.
- `PATCH /api/v1/admin/collections/:id/review` — Reviews a `PENDING` collection record (`VERIFIED` or `REJECTED`) with required reason, recording `verified_by`, `verified_at`, and `review_reason`; blocks partner self-approval and overwrites; reverts pickup status `COLLECTED -> ASSIGNED` on rejection.
- `GET /api/v1/admin/recycling/batches` & `GET /api/v1/admin/recycling/batches/:id` — Paginated list and detail view of recycling batches with linked collection records and filters (`status`, `recyclerId`).
- `PATCH /api/v1/admin/recycling/batches/:id/review` — Verifies or rejects a recycling batch; verification requires `COMPLETED` status, all linked collection records `VERIFIED`, positive `recovered_weight_kg`, and mass-balance consistency; unlocks Stage 6 `POST /api/v1/epr/ledger`.
- `GET /api/v1/admin/users` — Paginated user directory with `role`, `isActive`, and `search` filters (never returns `password_hash`).
- `PATCH /api/v1/admin/users/:id/role` — Audited role assignment writing `role_audit_logs` (`change_source = 'ADMIN_API'`); blocks self-role-changes and demoting the last active `ADMIN`.
- `PATCH /api/v1/admin/users/:id/status` — Audited account activation/deactivation writing `user_status_audit_logs`; blocks self-deactivation and deactivating the last active `ADMIN` (deactivated accounts are blocked immediately by `authMiddleware`).
- `GET /api/v1/admin/dashboard/stats` — Database-derived aggregate statistics across users, pickup requests, collection records, recycling batches, and EPR ledger (distinguishing `CREDIT_ISSUED`, `ADJUSTMENT`, and `REVERSAL` with `netCreditBalance`).

---

## Local PostgreSQL Setup (When Downloaded to VS Code)

1. Install PostgreSQL locally and create the database:
   ```sql
   CREATE DATABASE ecotrack;
   ```
2. Copy environment template and fill in your local PostgreSQL credentials and a strong random `JWT_SECRET`:
   ```bash
   cd backend
   cp .env.example .env
   npm install
   ```
3. Apply the schema, seed data, and numbered migrations in order:
   ```bash
   psql -U <your_pg_user> -d ecotrack -f sql/001_schema.sql
   psql -U <your_pg_user> -d ecotrack -f sql/002_seed.sql
   psql -U <your_pg_user> -d ecotrack -f sql/003_partner_assignment_acceptance.sql
   psql -U <your_pg_user> -d ecotrack -f sql/004_epr_ledger_integrity.sql
   psql -U <your_pg_user> -d ecotrack -f sql/005_admin_management.sql
   ```
4. Provision the one-time initial platform administrator (never via public registration):
   ```bash
   # Set INITIAL_ADMIN_NAME, INITIAL_ADMIN_EMAIL, INITIAL_ADMIN_PASSWORD in backend/.env
   npm run bootstrap:admin
   # Remove INITIAL_ADMIN_PASSWORD from backend/.env immediately afterward
   ```
5. Start the full-stack server and verify PostgreSQL connectivity:
   ```bash
   npm run dev
   # Test GET /api/v1/health and GET /api/v1/health/db
   ```

---

## Implementation Stage Tracker

- **Stage 1:** Backend initialization & PostgreSQL `pg` connection/transaction config — **Completed (Static files prepared; live DB testing pending local PostgreSQL setup)**
- **Stage 2:** SQL schema (`collection_records`, `recycling_batches`, `recycling_batch_items`, `epr_ledger`, `role_audit_logs`), CHECK constraints, indexes & seed SQL — **Completed**
- **Stage 3:** Authentication & user management APIs (`POST /register`, `POST /login`, `GET /me`, `POST /logout`) — **Completed (Static code & syntax verified; live PostgreSQL/Postman testing pending local setup)**
- **Stage 4:** Citizen pickup request APIs (`POST /pickups`, `GET /pickups/my`, `GET /pickups/:id`, `PATCH /pickups/:id`, `PATCH /pickups/:id/cancel`) — **Completed (Static code, syntax & validation unit tests verified; live PostgreSQL/Postman testing pending local setup)**
- **Stage 5:** Collection partner APIs (`/api/v1/partner/pickups/*`, `/api/v1/partner/collections/*`, migration `003`) — **Completed (Static code, syntax & validation unit tests verified; live PostgreSQL/Postman testing pending local setup)**
- **Stage 6:** Recycling batch & EPR ledger APIs (`/api/v1/recycling/batches/*`, `/api/v1/epr/ledger/*`, migration `004`) — **Completed (Static code, syntax & validation unit tests verified; live PostgreSQL/Postman testing pending local setup)**
- **Stage 7:** Admin verification, assignment, audited role/status management & dashboard stats APIs (`/api/v1/admin/*`, migration `005`) — **Completed (Static code, syntax & mock-DB unit tests verified; live PostgreSQL/Postman testing pending local setup)**
- **Stage 8:** React (`react-app/`) API integration across Citizen, Collection Partner, Recycler, and Admin dashboards — **Completed (React production build, JS syntax checks & backend unit tests verified; live PostgreSQL end-to-end testing pending local setup)**

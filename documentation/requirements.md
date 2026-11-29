# EcoTrack – System Requirements

## 1. Platform Overview
EcoTrack connects four core user roles through a unified Node.js + Express.js REST API backed by PostgreSQL:

1. **Citizens (`CITIZEN`)**: Schedule e-waste pickups, track collection progress, and view verified collected weights. Public registration creates Citizen accounts exclusively.
2. **Collection Partners (`COLLECTION_PARTNER`)**: View assigned pickup requests, collect devices from citizens, and record actual collected weights in `collection_records`.
3. **Recyclers (`RECYCLER`)**: Receive verified collection records into `recycling_batches`, log recovered/residue weights, and update recycling status.
4. **Administrators (`ADMIN`)**: Provision privileged roles with audit logging (`role_audit_logs`), verify collection and recycling records, record auditable EPR ledger entries (`epr_ledger`), and monitor platform activity.

## 2. Security & Integrity Requirements
- Passwords hashed server-side with `bcrypt` (never stored or returned in plain text).
- JWT authentication with expiration, login rate limiting, and database-verified RBAC middleware.
- All PostgreSQL queries parameterized via `pg`; multi-step state changes executed inside database transactions (`BEGIN` / `COMMIT` / `ROLLBACK`).
- No fixed EPR credit conversion rate assumed; every ledger entry documents its explicit `conversion_basis`.
- Database credentials kept strictly server-side in environment variables.

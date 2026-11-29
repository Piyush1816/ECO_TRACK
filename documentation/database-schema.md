# EcoTrack – PostgreSQL Database Schema

The canonical standard SQL schema is located in `backend/sql/001_schema.sql`, with non-sensitive category reference seed data in `backend/sql/002_seed.sql`.

## Core Tables & Relationships

1. **`users`**
   - Stores all platform accounts with `password_hash` (bcrypt), `role` (`CITIZEN` default, `COLLECTION_PARTNER`, `RECYCLER`, `ADMIN`), `is_active`, and case-insensitive unique email index (`LOWER(email)`).
2. **`role_audit_logs`**
   - Immutable audit trail of privileged role assignments (`INITIAL_BOOTSTRAP` or `ADMIN_API`), recording `target_user_id`, `previous_role`, `new_role`, `changed_by`, and `reason`.
3. **`ewaste_categories`**
   - Standardized recovery categories (`LAPTOPS`, `MOBILE_PHONES`, `TABLETS`, `BATTERIES`, `COMPUTERS_ACCESSORIES`, `OTHER_ELECTRONICS`).
4. **`pickup_requests`**
   - Citizen pickup requests referencing `users(id)` (citizen & optional assigned partner) and `ewaste_categories(id)`, with positive weight `CHECK` constraints and status integrity rules.
5. **`collection_records`**
   - Columns: `id`, `pickup_request_id` (UNIQUE FK), `collection_partner_id` (FK), `actual_weight_kg` (`> 0`), `collection_date`, `verification_status` (`PENDING`, `VERIFIED`, `REJECTED`), `verified_by` (FK), `notes`, `created_at`, `updated_at`.
6. **`recycling_batches` & `recycling_batch_items`**
   - `recycling_batches` tracks recycler intake, input weight, recovered weight, residue weight (`recovered + residue <= total_input`), and verification status.
   - `recycling_batch_items` links each batch to one or more `collection_records` with a `UNIQUE (collection_record_id)` constraint so no collection record can be double-counted.
7. **`epr_ledger`**
   - Auditable ledger referencing `recycling_batches(id)` (and optional `collection_records(id)`), `transaction_reference` (UNIQUE), `entry_type` (`CREDIT_ISSUED`, `ADJUSTMENT`, `REVERSAL`), `verified_recycled_weight_kg > 0`, `credit_amount > 0`, `credit_unit`, explicit `conversion_basis` (never assuming a fixed conversion rate), `recorded_by`, `verified_by`, and self-referencing `related_ledger_id` for adjustment/reversal chains.

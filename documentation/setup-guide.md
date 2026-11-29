# EcoTrack – Setup & Local PostgreSQL Guide

## 1. Prerequisites (Local VS Code Environment)
- Node.js (v18+ recommended)
- PostgreSQL (13+ recommended) with `psql` CLI

## 2. Running the React Frontend (`react-app/`)
```bash
# From workspace root
npm install
npm run dev
# Frontend runs at http://localhost:3000
```

## 3. Setting Up PostgreSQL & Express Backend (`backend/`) Locally
1. Create the local PostgreSQL database:
   ```sql
   CREATE DATABASE ecotrack;
   ```
2. Install backend dependencies and create `backend/.env`:
   ```bash
   cd backend
   npm install
   cp .env.example .env
   ```
   Fill in your local `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and a strong random `JWT_SECRET`.
3. Execute the SQL schema and reference seed files:
   ```bash
   psql -U <db_user> -d ecotrack -f sql/001_schema.sql
   psql -U <db_user> -d ecotrack -f sql/002_seed.sql
   ```
4. Run the one-time initial administrator provisioning script:
   ```bash
   # Populate INITIAL_ADMIN_NAME, INITIAL_ADMIN_EMAIL, INITIAL_ADMIN_PASSWORD in backend/.env
   npm run bootstrap:admin
   # Immediately remove INITIAL_ADMIN_PASSWORD from backend/.env afterward
   ```
5. Start the server and verify database connectivity:
   ```bash
   npm run dev
   # Check /api/v1/health and /api/v1/health/db
   ```

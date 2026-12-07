-- =============================================================================
-- EcoTrack – Migration 010: Phase 1 AI Foundation & Multi-Agent Audit History
-- =============================================================================
-- Purpose:
--   Safely and idempotently creates the `ai_conversation_history` table for
--   Phase 1 of the EcoTrack AI Multi-Agent Orchestrator.
--   - Records authenticated user queries, selected agent IDs, advisory AI
--     responses, execution status, model identifier, latency, and timestamp.
--   - Never stores API keys, JWTs, passwords, or sensitive credentials.
--   - Enforces user-level ownership via `user_id` foreign key and indexes.
--   - Non-destructive: does not alter or remove any existing EcoTrack tables,
--     records, triggers, or constraints.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS ai_conversation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_role VARCHAR(32) NOT NULL
    CHECK (user_role IN ('CITIZEN', 'COLLECTION_PARTNER', 'RECYCLER', 'ADMIN')),
  agent_id VARCHAR(64) NOT NULL,
  agent_name VARCHAR(120) NOT NULL,
  user_query TEXT NOT NULL
    CHECK (char_length(trim(user_query)) >= 2 AND char_length(user_query) <= 2000),
  response_text TEXT,
  structured_response JSONB,
  execution_status VARCHAR(32) NOT NULL
    CHECK (execution_status IN ('COMPLETED', 'PLANNED_AGENT_NOTICE', 'UNCONFIGURED', 'PROVIDER_ERROR', 'REJECTED')),
  model_id VARCHAR(120) NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0
    CHECK (latency_ms >= 0),
  error_code VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_history_user_created
  ON ai_conversation_history (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_history_agent_created
  ON ai_conversation_history (agent_id, created_at DESC);

COMMIT;

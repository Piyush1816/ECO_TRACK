-- =============================================================================
-- EcoTrack – Initial Reference Seed Data (Stage 2)
-- =============================================================================
-- Seeds only non-sensitive standardized e-waste recovery categories.
--
-- SECURITY NOTICE:
-- - Do NOT seed users or administrators with hardcoded plaintext or default
--   passwords inside SQL files.
-- - Provision the initial platform administrator once using:
--     cd backend && npm run bootstrap:admin
-- =============================================================================

BEGIN;

INSERT INTO ewaste_categories (code, name, description, handling_guidelines, is_active)
VALUES
  (
    'LAPTOPS',
    'Laptops',
    'Notebooks, ultrabooks, Chromebooks, power adapters, and docking stations.',
    'Advise citizens to wipe personal data before handover; physical drive shredding is logged by certified recyclers.',
    TRUE
  ),
  (
    'MOBILE_PHONES',
    'Mobile Phones',
    'Smartphones, feature phones, chargers, and communication devices.',
    'Isolate swollen batteries prior to transport; route circuit boards for authorized precious-metal recovery.',
    TRUE
  ),
  (
    'TABLETS',
    'Tablets',
    'iPads, Android tablets, e-readers, and digital drawing slates.',
    'Separate glass digitizers and aluminum enclosures from internal lithium polymer cells.',
    TRUE
  ),
  (
    'BATTERIES',
    'Batteries',
    'Lithium-ion packs, UPS lead-acid units, rechargeable power banks, and household cells.',
    'Require insulated containment during pickup to prevent thermal runaway and heavy-metal leaching.',
    TRUE
  ),
  (
    'COMPUTERS_ACCESSORIES',
    'Computers and Accessories',
    'Desktop towers, LCD/LED monitors, keyboards, mice, and motherboards.',
    'Weigh bulk chassis steel, aluminum heatsinks, and copper wiring at intake for verified recovery records.',
    TRUE
  ),
  (
    'OTHER_ELECTRONICS',
    'Other Electronics',
    'Printers, routers, network switches, laboratory instruments, and audio hardware.',
    'Classify by polymer housing grade and circuit board composition during recycler inspection.',
    TRUE
  )
ON CONFLICT (code) DO NOTHING;

COMMIT;

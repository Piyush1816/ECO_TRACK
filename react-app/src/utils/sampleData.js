/**
 * Illustrative Sample Data for Phase 1 UI Preview.
 * Clearly labeled as illustrative preview records prior to PostgreSQL + Express API integration.
 */

export const ILLUSTRATIVE_IMPACT_METRICS = [
  {
    id: 'recovery-rate',
    value: '94.2%',
    unit: 'Material Recovery Target',
    context: 'Illustrative benchmark for certified hydrometallurgical & mechanical e-waste processing',
  },
  {
    id: 'toxins-diverted',
    value: '1,240 kg',
    unit: 'Lead & Mercury Diverted',
    context: 'Illustrative campus & municipal pilot projection per 15 metric tons collected',
  },
  {
    id: 'epr-traceability',
    value: '100%',
    unit: 'Chain-of-Custody Auditability',
    context: 'Illustrative end-to-end ledger tracking from citizen pickup to recycler batch verification',
  },
];

export const INITIAL_SAMPLE_REQUESTS = [
  {
    id: 'REQ-2026-0841',
    itemCategory: 'Laptops & Peripherals',
    itemsSummary: '2x Dell Latitude Laptops, 1x Docking Station',
    submittedDate: '2026-11-14',
    scheduledPickup: '2026-11-16',
    collectionPartner: 'GreenCycle Logistics',
    estimatedWeightKg: 4.8,
    verifiedWeightKg: 4.9,
    status: 'Completed',
    eprReference: 'EPR-BATCH-902A',
  },
  {
    id: 'REQ-2026-0835',
    itemCategory: 'Batteries',
    itemsSummary: '6x Lithium-Ion Laptop Battery Packs, 1x UPS Unit',
    submittedDate: '2026-11-10',
    scheduledPickup: '2026-11-12',
    collectionPartner: 'EcoTransit Authorized Collectors',
    estimatedWeightKg: 8.5,
    verifiedWeightKg: 8.4,
    status: 'Completed',
    eprReference: 'EPR-BATCH-884C',
  },
  {
    id: 'REQ-2026-0849',
    itemCategory: 'Mobile Phones & Tablets',
    itemsSummary: '4x Decommissioned Smartphones, 2x iPads',
    submittedDate: '2026-11-16',
    scheduledPickup: '2026-11-19',
    collectionPartner: 'GreenCycle Logistics',
    estimatedWeightKg: 1.6,
    verifiedWeightKg: null,
    status: 'Pending',
    eprReference: 'Awaiting Collection',
  },
  {
    id: 'REQ-2026-0852',
    itemCategory: 'Computers & Accessories',
    itemsSummary: '1x Desktop Workstation Tower, 2x 24" LCD Monitors',
    submittedDate: '2026-11-17',
    scheduledPickup: '2026-11-20',
    collectionPartner: 'Pending Partner Assignment',
    estimatedWeightKg: 14.2,
    verifiedWeightKg: null,
    status: 'Pending',
    eprReference: 'Awaiting Assignment',
  },
  {
    id: 'REQ-2026-0819',
    itemCategory: 'Other Electronics',
    itemsSummary: '1x Network Switch, 1x Laser Printer, Assorted Cabling',
    submittedDate: '2026-10-28',
    scheduledPickup: '2026-10-30',
    collectionPartner: 'Metro E-Waste Recovery',
    estimatedWeightKg: 11.0,
    verifiedWeightKg: 11.3,
    status: 'Completed',
    eprReference: 'EPR-BATCH-811B',
  },
];

export const ACCEPTED_EWASTE_CATEGORIES = [
  {
    id: 'laptops',
    title: 'Laptops',
    examples: 'Notebooks, ultrabooks, Chromebooks, power adapters, and docking stations',
    handlingNote: 'Recommend wiping personal data prior to collection handover; physical drive shredding is recorded by certified recyclers.',
    iconName: 'Laptop',
  },
  {
    id: 'mobile-phones',
    title: 'Mobile Phones',
    examples: 'Smartphones, feature phones, chargers, and communication devices',
    handlingNote: 'High precious-metal density in circuit boards (gold, palladium, copper) recovered via authorized refining.',
    iconName: 'Smartphone',
  },
  {
    id: 'tablets',
    title: 'Tablets',
    examples: 'iPads, Android tablets, e-readers, and digital drawing slates',
    handlingNote: 'Glass digitizers and aluminum enclosures are separated from internal lithium polymer cells.',
    iconName: 'Tablet',
  },
  {
    id: 'batteries',
    title: 'Batteries',
    examples: 'Lithium-ion packs, UPS lead-acid units, rechargeable power banks, and AA/AAA cells',
    handlingNote: 'Requires insulated containment during pickup to prevent thermal runaway and heavy-metal leaching.',
    iconName: 'BatteryCharging',
  },
  {
    id: 'computers-accessories',
    title: 'Computers and Accessories',
    examples: 'Desktop towers, LCD/LED monitors, mechanical keyboards, mice, and motherboards',
    handlingNote: 'Bulk chassis steel, aluminum heatsinks, and copper wiring are weighed and logged for EPR credit generation.',
    iconName: 'Monitor',
  },
  {
    id: 'other-electronics',
    title: 'Other Electronics',
    examples: 'Printers, routers, network switches, laboratory instruments, and audio hardware',
    handlingNote: 'Categorized by polymer housing type and circuit board grade during recycler intake inspection.',
    iconName: 'Cpu',
  },
];

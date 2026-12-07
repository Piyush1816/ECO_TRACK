import { ROLES } from '../utils/constants.js';

export const AGENT_OPERATIONAL_STATUSES = Object.freeze({
  OPERATIONAL: 'OPERATIONAL',
  PLANNED: 'PLANNED',
});

export const AGENT_IDS = Object.freeze({
  GENERAL_ASSISTANT: 'ecotrack-general-assistant',
  VALIDATION_AGENT: 'validation-agent',
  DISPATCH_AGENT: 'dispatch-agent',
  VERIFICATION_AGENT: 'verification-agent',
  RECYCLING_AGENT: 'recycling-agent',
  EPR_COMPLIANCE_AGENT: 'epr-compliance-agent',
  INTELLIGENCE_AGENT: 'intelligence-agent',
  LIVE_LOGISTICS_AGENT: 'live-logistics-agent',
});

const ALL_AUTHENTICATED_ROLES = Object.freeze([
  ROLES.CITIZEN,
  ROLES.COLLECTION_PARTNER,
  ROLES.RECYCLER,
  ROLES.ADMIN,
]);

/**
 * Default Phase 1 catalog registering the operational General Assistant plus
 * all 7 planned specialized EcoTrack agents.
 */
const DEFAULT_AGENTS = Object.freeze([
  {
    id: AGENT_IDS.GENERAL_ASSISTANT,
    name: 'EcoTrack General Assistant',
    shortName: 'General Assistant',
    phase: 1,
    operationalStatus: AGENT_OPERATIONAL_STATUSES.OPERATIONAL,
    enabled: true,
    isSpecializedDomainAgent: false,
    category: 'Core Orchestration & Platform Guidance',
    description:
      'Operational Phase 1 AI assistant that explains EcoTrack workflows, multi-agent capabilities, logistics lifecycles, batch recovery rules, and role-specific workspace procedures.',
    capabilities: [
      'Explain end-to-end e-waste pickup, dispatch, delivery, and recycling workflows',
      'Guide users through role-specific workspace actions and status transitions',
      'Clarify Admin-authorized recycling batch recovery and EPR ledger rules',
      'Demonstrate the 7-agent EcoTrack AI architecture and routing capabilities',
    ],
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    routingKeywords: ['general', 'help', 'workflow', 'ecotrack', 'agent', 'agents', 'available'],
  },
  {
    id: AGENT_IDS.VALIDATION_AGENT,
    name: 'Validation Agent',
    shortName: 'Validation',
    phase: 2,
    operationalStatus: AGENT_OPERATIONAL_STATUSES.OPERATIONAL,
    enabled: true,
    isSpecializedDomainAgent: true,
    category: 'Pickup Intake & Device Anomaly Analysis',
    description:
      'Operational Phase 2 specialized agent that validates citizen e-waste pickup requests, multi-device tag items, legacy device summaries, completeness, and duplicate or weight anomalies using read-only database inspection.',
    capabilities: [
      'Validate structured multi-device tags and legacy items_summary pickup records',
      'Inspect pickup address, contact completeness, and device-to-weight plausibility',
      'Detect potential duplicate active requests and flag unusual device quantities',
      'Generate structured validation reports (VALID, NEEDS_ATTENTION, INVALID) and pre-submission guidance',
    ],
    allowedRoles: [ROLES.CITIZEN, ROLES.ADMIN],
    routingKeywords: [
      'validate pickup',
      'validation agent',
      'device tag anomaly',
      'weight plausibility',
      'validate my',
      'validate latest',
      'validate request',
      'check whether pickup',
      'incomplete or flagged',
      'missing from my request',
      'validate device',
      'device quantities',
      'duplicate pickup',
    ],
  },
  {
    id: AGENT_IDS.DISPATCH_AGENT,
    name: 'Dispatch Agent',
    shortName: 'Dispatch',
    phase: 2,
    operationalStatus: AGENT_OPERATIONAL_STATUSES.OPERATIONAL,
    enabled: true,
    isSpecializedDomainAgent: true,
    category: 'Partner Matching & Route Advisory',
    description:
      'Operational Phase 2 specialized agent that evaluates collection partner availability, Haversine distance, service radius eligibility, active workload capacity, and recommends optimal dispatch assignments in strictly advisory mode.',
    capabilities: [
      'Evaluate available collection partners using deterministic Haversine distance and radius checks',
      'Compare active workloads against maximum job capacity across eligible partners',
      'Explain why specific partners are recommended or ineligible for a pickup request',
      'Produce structured advisory dispatch recommendations without altering Stage 9 assignments',
    ],
    allowedRoles: [ROLES.COLLECTION_PARTNER, ROLES.ADMIN],
    routingKeywords: [
      'dispatch agent',
      'assign partner',
      'partner matching',
      'reassignment advisory',
      'best collection partner',
      'which collection partner',
      'recommend partner',
      'partner recommended',
      'within the service radius',
      'ineligible for this pickup',
      'workloads of eligible partners',
      'dispatch recommendation',
    ],
  },
  {
    id: AGENT_IDS.VERIFICATION_AGENT,
    name: 'Verification Agent',
    shortName: 'Verification',
    phase: 3,
    operationalStatus: AGENT_OPERATIONAL_STATUSES.OPERATIONAL,
    enabled: true,
    isSpecializedDomainAgent: true,
    category: 'Collection & Delivery Proof Inspection',
    description:
      'Operational Phase 3 specialized agent for assisting administrators, recyclers, and collection partners in reviewing collection weight variances, proof metadata completeness, delivery intake discrepancies, and duplicate collection records.',
    capabilities: [
      'Compare estimated pickup weight, partner collected weight, delivered weight, and recycler received intake weight',
      'Classify records into READY_FOR_HUMAN_REVIEW, NEEDS_MORE_EVIDENCE, DISCREPANCY_DETECTED, HIGH_RISK, or ALREADY_VERIFIED',
      'Detect duplicate same-day collection records and missing handover acknowledgement references',
      'Prepare structured verification checklists without autonomously approving records or claiming photos prove scale weight',
    ],
    allowedRoles: [ROLES.COLLECTION_PARTNER, ROLES.RECYCLER, ROLES.ADMIN],
    routingKeywords: [
      'verification agent',
      'weight discrepancy',
      'proof inspection',
      'verify collection',
      'collection verification',
      'received weight mismatch',
      'delivered vs received',
      'collection proof',
      'handover discrepancy',
      'collection evidence',
    ],
  },
  {
    id: AGENT_IDS.RECYCLING_AGENT,
    name: 'Recycling Agent',
    shortName: 'Recycling',
    phase: 4,
    operationalStatus: AGENT_OPERATIONAL_STATUSES.OPERATIONAL,
    enabled: true,
    isSpecializedDomainAgent: true,
    category: 'Batch Yield & Recovery Readiness Advisory',
    description:
      'Operational Phase 4 specialized agent for evaluating recycling batch mass-balance equations (Input = Recovered + Residue), recovery percentages, residue ratios, processing methods, and rejected batch recovery lineage.',
    capabilities: [
      'Validate deterministic mass balance (Input Weight = Recovered Material Weight + Residue Weight within 0.001 kg)',
      'Calculate exact Recovery % and Residue % and flag unusual recovery yields',
      'Evaluate both saved PostgreSQL recycling batches and unsaved pre-submission draftBatch payloads',
      'Inspect rejected batch recovery authorization lineage without autonomously marking batches verified',
    ],
    allowedRoles: [ROLES.RECYCLER, ROLES.ADMIN],
    routingKeywords: [
      'recycling agent',
      'batch yield',
      'residue ratio',
      'reprocessing readiness',
      'mass balance',
      'recovery percentage',
      'residue percentage',
      'analyze batch',
      'recycling batch analysis',
      'recovered weight',
    ],
  },
  {
    id: AGENT_IDS.EPR_COMPLIANCE_AGENT,
    name: 'EPR Compliance Agent',
    shortName: 'EPR Compliance',
    phase: 5,
    operationalStatus: AGENT_OPERATIONAL_STATUSES.OPERATIONAL,
    enabled: true,
    isSpecializedDomainAgent: true,
    category: 'Extended Producer Responsibility & Ledger Audit',
    description:
      'Operational Phase 5 specialized agent for auditing verified recycling batches prior to EPR credit issuance, verifying chain-of-custody collection/delivery prerequisites, previewing conversion calculations, and inspecting immutable adjustment/reversal chains.',
    capabilities: [
      'Audit batch and collection verification prerequisites before Admin EPR credit issuance',
      'Classify batches into ELIGIBLE_FOR_ADMIN_ISSUANCE, ALREADY_ISSUED, INELIGIBLE_BATCH_NOT_VERIFIED, INELIGIBLE_UNVERIFIED_COLLECTIONS, INELIGIBLE_REPLACEMENT_CONFLICT, or NEEDS_DOCUMENTATION',
      'Calculate verified recycled weight basis and configurable EPR credit previews without inventing statutory rules',
      'Audit replacement-batch lineage and summarize immutable ledger credit balances, adjustments, and reversals',
    ],
    allowedRoles: [ROLES.RECYCLER, ROLES.ADMIN],
    routingKeywords: [
      'epr compliance agent',
      'epr audit',
      'conversion basis advisory',
      'ledger compliance',
      'epr eligibility',
      'epr credit',
      'epr credits',
      'issue epr',
      'credit calculation preview',
      'epr ledger audit',
    ],
  },
  {
    id: AGENT_IDS.INTELLIGENCE_AGENT,
    name: 'Intelligence Agent',
    shortName: 'Intelligence',
    phase: 6,
    operationalStatus: AGENT_OPERATIONAL_STATUSES.OPERATIONAL,
    enabled: true,
    isSpecializedDomainAgent: true,
    category: 'Executive Sustainability & Throughput Analytics',
    description:
      'Operational Phase 6 specialized agent for synthesizing platform-wide PostgreSQL operational analytics across collection, live logistics, recycling mass balance, EPR compliance, and empirical predictive intelligence for administrators.',
    capabilities: [
      'Compute live PostgreSQL analytics across Collection, Logistics, Recycling, and EPR pillars with date and service-area filters',
      'Forecast service-area pickup demand and detect partner workload imbalances and dispatch bottlenecks',
      'Identify recycling yield anomalies and operational stage delay risks with explicit empirical confidence bounds',
      'Produce executive operational briefings and actionable capacity recommendations for platform administrators',
    ],
    allowedRoles: [ROLES.ADMIN],
    routingKeywords: [
      'intelligence agent',
      'executive analytics',
      'throughput forecast',
      'admin intelligence',
      'platform analytics',
      'predictive intelligence',
      'demand forecast',
      'workload imbalance',
      'dispatch bottlenecks',
      'operational briefing',
    ],
  },
  {
    id: AGENT_IDS.LIVE_LOGISTICS_AGENT,
    name: 'Live Logistics Agent',
    shortName: 'Live Logistics',
    phase: 7,
    operationalStatus: AGENT_OPERATIONAL_STATUSES.OPERATIONAL,
    enabled: true,
    isSpecializedDomainAgent: true,
    category: 'End-to-End Transit & SLA Monitoring',
    description:
      'Operational specialized agent for monitoring active citizen-to-recycler transport journeys, partner GPS freshness, milestone progress, SLA acceptance windows, and transit delay exceptions.',
    capabilities: [
      'Track end-to-end pickup-to-recycler transit milestones across 11 canonical stages',
      'Detect delayed assignment acceptance, delayed journey start, stale partner GPS, and transit delays',
      'Provide real-time journey insights and human-intervention flags to citizens, partners, recyclers, and admins',
    ],
    allowedRoles: [ROLES.CITIZEN, ROLES.COLLECTION_PARTNER, ROLES.RECYCLER, ROLES.ADMIN],
    routingKeywords: [
      'live logistics agent',
      'live logistics',
      'transit sla',
      'delivery delay',
      'journey monitor',
      'where is my e-waste',
      'where is my pickup',
      'has my collection partner started',
      'reached the recycling',
      'why is my pickup delayed',
      'what is happening with my current request',
      'show all delayed pickups',
      'stale location',
      'need intervention',
      'journeys need intervention',
    ],
  },
]);

function cloneAgent(agent) {
  return {
    ...agent,
    capabilities: [...agent.capabilities],
    allowedRoles: [...agent.allowedRoles],
    routingKeywords: [...(agent.routingKeywords || [])],
  };
}

/**
 * Factory creating an extensible Agent Registry instance.
 * Allows new agents to be registered or enabled in future phases without
 * rewriting the orchestrator.
 */
export function createAgentRegistry(initialAgents = DEFAULT_AGENTS) {
  const agentsMap = new Map();

  function registerAgent(agentDef) {
    if (!agentDef || typeof agentDef.id !== 'string' || !agentDef.id.trim()) {
      throw new Error('Agent definition requires a non-empty string id.');
    }
    if (typeof agentDef.name !== 'string' || !agentDef.name.trim()) {
      throw new Error('Agent definition requires a non-empty string name.');
    }
    if (!Array.isArray(agentDef.capabilities) || agentDef.capabilities.length === 0) {
      throw new Error('Agent definition requires a non-empty capabilities array.');
    }
    if (!Array.isArray(agentDef.allowedRoles) || agentDef.allowedRoles.length === 0) {
      throw new Error('Agent definition requires a non-empty allowedRoles array.');
    }

    const normalized = {
      id: agentDef.id.trim(),
      name: agentDef.name.trim(),
      shortName: (agentDef.shortName || agentDef.name).trim(),
      phase: Number.isInteger(agentDef.phase) ? agentDef.phase : 1,
      operationalStatus:
        agentDef.operationalStatus === AGENT_OPERATIONAL_STATUSES.OPERATIONAL
          ? AGENT_OPERATIONAL_STATUSES.OPERATIONAL
          : AGENT_OPERATIONAL_STATUSES.PLANNED,
      enabled: Boolean(agentDef.enabled),
      isSpecializedDomainAgent: Boolean(agentDef.isSpecializedDomainAgent),
      category: (agentDef.category || 'EcoTrack AI Agent').trim(),
      description: (agentDef.description || '').trim(),
      capabilities: agentDef.capabilities.map((c) => String(c).trim()).filter(Boolean),
      allowedRoles: [...new Set(agentDef.allowedRoles)],
      routingKeywords: Array.isArray(agentDef.routingKeywords)
        ? agentDef.routingKeywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean)
        : [],
    };

    agentsMap.set(normalized.id, normalized);
    return cloneAgent(normalized);
  }

  for (const agent of initialAgents) {
    registerAgent(agent);
  }

  function getAgentById(agentId) {
    if (typeof agentId !== 'string') return null;
    const found = agentsMap.get(agentId.trim());
    return found ? cloneAgent(found) : null;
  }

  function listAllAgents() {
    return Array.from(agentsMap.values()).map(cloneAgent);
  }

  function listSpecializedAgents() {
    return listAllAgents().filter((a) => a.isSpecializedDomainAgent);
  }

  function listOperationalAgents() {
    return listAllAgents().filter(
      (a) =>
        a.enabled && a.operationalStatus === AGENT_OPERATIONAL_STATUSES.OPERATIONAL
    );
  }

  function listPlannedAgents() {
    return listAllAgents().filter(
      (a) => a.operationalStatus === AGENT_OPERATIONAL_STATUSES.PLANNED
    );
  }

  function listAgentsForRole(userRole) {
    return listAllAgents().map((agent) => ({
      ...agent,
      accessibleToCurrentRole: agent.allowedRoles.includes(userRole),
    }));
  }

  return {
    registerAgent,
    getAgentById,
    listAllAgents,
    listSpecializedAgents,
    listOperationalAgents,
    listPlannedAgents,
    listAgentsForRole,
  };
}

export const defaultAgentRegistry = createAgentRegistry();

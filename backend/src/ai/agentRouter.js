import {
  AGENT_IDS,
  AGENT_OPERATIONAL_STATUSES,
  defaultAgentRegistry,
} from './agentRegistry.js';
import {
  detectDisallowedMutationIntent,
  isSupportedEcoTrackRole,
} from './validators/aiValidators.js';

function createRouterError(statusCode, message, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/**
 * Factory creating the Agent Router responsible for:
 * 1. Verifying authenticated user role permissions.
 * 2. Blocking direct state-mutation or SQL execution attempts.
 * 3. Routing requests either to an explicitly requested agent or matching
 *    intent while enforcing Phase 1 operational boundaries (planned specialized
 *    agents are surfaced transparently without fabricating operational execution).
 */
export function createAgentRouter({ registry = defaultAgentRegistry } = {}) {
  function detectMatchedSpecializedAgent(promptText) {
    if (typeof promptText !== 'string') return null;
    const lower = promptText.toLowerCase();

    for (const agent of registry.listSpecializedAgents()) {
      for (const keyword of agent.routingKeywords || []) {
        if (keyword && lower.includes(keyword)) {
          return agent;
        }
      }
    }

    // Broad intent patterns for Phase 2 Validation Agent
    if (
      /\b(?:validate|validation)\b.*\b(?:pickup|request|device|devices|quantity|quantities|form|items)\b/i.test(
        promptText
      ) ||
      /\b(?:missing|incomplete|flagged|duplicate)\b.*\b(?:pickup|request|device|devices)\b/i.test(
        promptText
      )
    ) {
      return registry.getAgentById(AGENT_IDS.VALIDATION_AGENT);
    }

    // Broad intent patterns for Phase 2 Dispatch Agent
    if (
      /\b(?:which|best|recommend|recommended|eligible|ineligible)\b.*\b(?:collection\s+partner|partner|partners)\b/i.test(
        promptText
      ) ||
      /\b(?:service\s+radius|partner\s+workload|workloads\s+of\s+eligible\s+partners|dispatch\s+priority)\b/i.test(
        promptText
      )
    ) {
      return registry.getAgentById(AGENT_IDS.DISPATCH_AGENT);
    }

    // Broad intent patterns for Live Logistics Agent
    if (
      /\b(?:where\s+is\s+my|why\s+is\s+my|what\s+is\s+happening\s+with\s+my|track\s+my)\b.*\b(?:pickup|e-waste|ewaste|partner|delivery|request|journey)\b/i.test(
        promptText
      ) ||
      /\b(?:has\s+my|did\s+my)\b.*\b(?:partner|e-waste|ewaste|pickup)\b.*\b(?:started|arrived|reached|collected|delivered)\b/i.test(
        promptText
      ) ||
      /\b(?:delayed\s+pickups|stalled\s+journeys|stale\s+location|need\s+intervention|route\s+deviation|logistics\s+status|journey\s+progress)\b/i.test(
        promptText
      )
    ) {
      return registry.getAgentById(AGENT_IDS.LIVE_LOGISTICS_AGENT);
    }

    // Broad intent patterns for Phase 3 Verification Agent
    if (
      /\b(?:weight\s+discrepancy|weight\s+variance|collection\s+proof|collection\s+evidence|verify\s+collection|handover\s+discrepancy|received\s+weight)\b/i.test(
        promptText
      ) ||
      /\b(?:compare|mismatch)\b.*\b(?:estimated|collected|delivered|received)\b.*\b(?:weight|weights)\b/i.test(
        promptText
      )
    ) {
      return registry.getAgentById(AGENT_IDS.VERIFICATION_AGENT);
    }

    // Broad intent patterns for Phase 4 Recycling Agent
    if (
      /\b(?:mass\s+balance|recovery\s+percentage|residue\s+percentage|residue\s+ratio|batch\s+yield)\b/i.test(
        promptText
      ) ||
      /\b(?:analyze|check|validate|evaluate)\b.*\b(?:recycling\s+batch|batch\s+BATCH-)\b/i.test(
        promptText
      )
    ) {
      return registry.getAgentById(AGENT_IDS.RECYCLING_AGENT);
    }

    // Broad intent patterns for Phase 5 EPR Compliance Agent
    if (
      /\b(?:epr\s+compliance|epr\s+eligibility|epr\s+audit|epr\s+credit|epr\s+credits|epr\s+ledger)\b/i.test(
        promptText
      ) ||
      /\b(?:eligible|eligibility)\b.*\b(?:epr|credit\s+issuance)\b/i.test(
        promptText
      )
    ) {
      return registry.getAgentById(AGENT_IDS.EPR_COMPLIANCE_AGENT);
    }

    // Broad intent patterns for Phase 6 Intelligence Agent
    if (
      /\b(?:executive\s+analytics|platform\s+analytics|predictive\s+intelligence|demand\s+forecast|workload\s+imbalance|dispatch\s+bottlenecks|throughput\s+forecast)\b/i.test(
        promptText
      )
    ) {
      return registry.getAgentById(AGENT_IDS.INTELLIGENCE_AGENT);
    }

    return null;
  }

  function routeRequest({ user, requestedAgentId = null, prompt }) {
    if (!user || !user.id || !isSupportedEcoTrackRole(user.role)) {
      throw createRouterError(
        403,
        'An authenticated EcoTrack account with a valid role is required to use AI capabilities.',
        'AI_UNAUTHORIZED_ROLE'
      );
    }

    const disallowedReason = detectDisallowedMutationIntent(prompt);
    if (disallowedReason) {
      throw createRouterError(403, disallowedReason, 'AI_DISALLOWED_OPERATION');
    }

    // If caller explicitly specified an agentId
    if (requestedAgentId) {
      const targetAgent = registry.getAgentById(requestedAgentId);
      if (!targetAgent) {
        throw createRouterError(
          404,
          `Agent '${requestedAgentId}' is not registered in the EcoTrack AI Agent Registry.`,
          'AI_AGENT_NOT_FOUND'
        );
      }

      // Enforce RBAC BEFORE checking operational status so ordinary citizens
      // cannot probe or invoke Admin/Recycler/Partner-restricted agents
      if (!targetAgent.allowedRoles.includes(user.role)) {
        throw createRouterError(
          403,
          `Your role (${user.role}) is not authorized to access the ${targetAgent.name}. Allowed roles: ${targetAgent.allowedRoles.join(', ')}.`,
          'AI_ROLE_FORBIDDEN'
        );
      }

      if (
        !targetAgent.enabled ||
        targetAgent.operationalStatus !== AGENT_OPERATIONAL_STATUSES.OPERATIONAL
      ) {
        const generalAgent = registry.getAgentById(AGENT_IDS.GENERAL_ASSISTANT);
        return {
          mode: 'PLANNED_AGENT_DELEGATION',
          executingAgent: generalAgent,
          requestedPlannedAgent: targetAgent,
          routingReason: `${targetAgent.name} is registered in the catalog as PLANNED (scheduled for Phase ${targetAgent.phase}). Request is handled by the operational ${generalAgent.name} to explain the planned agent's scope and current EcoTrack workflow.`,
        };
      }

      return {
        mode: 'DIRECT_OPERATIONAL',
        executingAgent: targetAgent,
        requestedPlannedAgent: null,
        routingReason: `Routed directly to operational ${targetAgent.name} (Phase ${targetAgent.phase}).`,
      };
    }

    // Automatic routing when no explicit agentId was passed
    const matchedSpecialized = detectMatchedSpecializedAgent(prompt);
    const generalAgent = registry.getAgentById(AGENT_IDS.GENERAL_ASSISTANT);

    if (matchedSpecialized) {
      // If user asks specifically about a role-restricted agent and is not authorized
      if (!matchedSpecialized.allowedRoles.includes(user.role)) {
        throw createRouterError(
          403,
          `Your role (${user.role}) is not authorized to invoke ${matchedSpecialized.name} capabilities. Allowed roles: ${matchedSpecialized.allowedRoles.join(', ')}.`,
          'AI_ROLE_FORBIDDEN'
        );
      }

      if (
        matchedSpecialized.enabled &&
        matchedSpecialized.operationalStatus === AGENT_OPERATIONAL_STATUSES.OPERATIONAL
      ) {
        return {
          mode: 'AUTO_SPECIALIZED_OPERATIONAL',
          executingAgent: matchedSpecialized,
          requestedPlannedAgent: null,
          routingReason: `Automatically routed to operational ${matchedSpecialized.name} (Phase ${matchedSpecialized.phase}).`,
        };
      }

      return {
        mode: 'PLANNED_AGENT_DELEGATION',
        executingAgent: generalAgent,
        requestedPlannedAgent: matchedSpecialized,
        routingReason: `Detected topic related to ${matchedSpecialized.name} (PLANNED for Phase ${matchedSpecialized.phase}); routed to operational ${generalAgent.name} for advisory explanation.`,
      };
    }

    return {
      mode: 'DEFAULT_GENERAL_ASSISTANT',
      executingAgent: generalAgent,
      requestedPlannedAgent: null,
      routingReason: `Routed to operational ${generalAgent.name}.`,
    };
  }

  return {
    routeRequest,
  };
}

export const defaultAgentRouter = createAgentRouter();

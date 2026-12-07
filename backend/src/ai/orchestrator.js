import { AGENT_IDS, defaultAgentRegistry } from './agentRegistry.js';
import { defaultAgentRouter } from './agentRouter.js';
import {
  defaultGeminiClient,
  classifyGeminiError,
} from './geminiClient.js';
import { defaultAiLogger } from './aiLogger.js';
import { createGeneralAssistantAgent } from './agents/generalAssistantAgent.js';
import { createValidationAgent } from './agents/validationAgent.js';
import { createDispatchAgent } from './agents/dispatchAgent.js';
import { createVerificationAgent } from './agents/verificationAgent.js';
import { createRecyclingAgent } from './agents/recyclingAgent.js';
import { createEprComplianceAgent } from './agents/eprComplianceAgent.js';
import { createIntelligenceAgent } from './agents/intelligenceAgent.js';
import { createLiveLogisticsAgent } from './agents/liveLogisticsAgent.js';
import { defaultPickupContextProvider } from './context/pickupContextProvider.js';
import { defaultDispatchContextProvider } from './context/dispatchContextProvider.js';
import { defaultVerificationContextProvider } from './context/verificationContextProvider.js';
import { defaultRecyclingContextProvider } from './context/recyclingContextProvider.js';
import { defaultEprContextProvider } from './context/eprContextProvider.js';
import { defaultIntelligenceContextProvider } from './context/intelligenceContextProvider.js';
import { defaultLogisticsContextProvider } from './context/logisticsContextProvider.js';
import { createCitizenIntakeService } from './services/citizenIntakeService.js';
import { ROLES } from '../utils/constants.js';

/**
 * Central EcoTrack AI Orchestrator.
 *
 * Responsibilities:
 * - Inspects AI & database configuration status without exposing secrets.
 * - Lists registered agents (General Assistant + all 7 specialized operational agents:
 *   Validation Agent, Intelligent Dispatch Agent, Verification Agent, Recycling Agent,
 *   EPR Compliance Agent, Intelligence Agent, and Live Logistics Agent) with role accessibility metadata.
 * - Routes authenticated natural-language requests through the Agent Router.
 * - Executes all 8 operational agents via the server-side Gemini client and read-only context providers.
 * - Strictly validates AI JSON output and records execution audit metadata.
 * - Never executes direct database state mutations on EcoTrack business tables.
 */
export function createAiOrchestrator({
  registry = defaultAgentRegistry,
  router = defaultAgentRouter,
  geminiClient = defaultGeminiClient,
  logger = defaultAiLogger,
  pickupContextProvider = defaultPickupContextProvider,
  dispatchContextProvider = defaultDispatchContextProvider,
  verificationContextProvider = defaultVerificationContextProvider,
  recyclingContextProvider = defaultRecyclingContextProvider,
  eprContextProvider = defaultEprContextProvider,
  intelligenceContextProvider = defaultIntelligenceContextProvider,
  logisticsContextProvider = defaultLogisticsContextProvider,
  citizenIntakeService = null,
} = {}) {
  const generalAssistant = createGeneralAssistantAgent({
    geminiClient,
    registry,
  });

  const validationAgent = createValidationAgent({
    geminiClient,
    pickupContextProvider,
  });

  const dispatchAgent = createDispatchAgent({
    geminiClient,
    dispatchContextProvider,
  });

  const verificationAgent = createVerificationAgent({
    geminiClient,
    verificationContextProvider,
  });

  const recyclingAgent = createRecyclingAgent({
    geminiClient,
    recyclingContextProvider,
  });

  const eprComplianceAgent = createEprComplianceAgent({
    geminiClient,
    eprContextProvider,
  });

  const intelligenceAgent = createIntelligenceAgent({
    geminiClient,
    intelligenceContextProvider,
  });

  const liveLogisticsAgent = createLiveLogisticsAgent({
    geminiClient,
    logisticsContextProvider,
  });

  const intakeService =
    citizenIntakeService ||
    createCitizenIntakeService({
      geminiClient,
      pickupContextProvider,
      logger,
    });

  async function getSystemStatus({ user }) {
    const geminiConfig = geminiClient.getConfigurationStatus();
    const persistence = await logger.getPersistenceStatus();
    const allAgents = registry.listAgentsForRole(user?.role);
    const specializedAgents = allAgents.filter((a) => a.isSpecializedDomainAgent);
    const plannedSpecializedAgents = specializedAgents.filter(
      (a) => a.operationalStatus === 'PLANNED'
    );
    const operationalSpecializedAgents = specializedAgents.filter(
      (a) => a.operationalStatus === 'OPERATIONAL' && a.enabled
    );
    const operationalAgents = allAgents.filter(
      (a) => a.operationalStatus === 'OPERATIONAL' && a.enabled
    );

    return {
      phase: 7,
      orchestratorStatus: geminiConfig.configured ? 'READY' : 'API_KEY_MISSING',
      aiConfigured: geminiConfig.configured,
      provider: geminiConfig.provider,
      model: geminiConfig.model,
      configuredModel: geminiConfig.configuredModel,
      isModelFallback: geminiConfig.isModelFallback,
      warning: geminiConfig.warning,
      timeoutMs: geminiConfig.timeoutMs,
      keyDiagnostics: geminiConfig.keyDiagnostics || null,
      advisoryOnly: true,
      persistence,
      agentSummary: {
        totalRegistered: allAgents.length,
        specializedTotalCount: specializedAgents.length,
        specializedOperationalCount: operationalSpecializedAgents.length,
        specializedPlannedCount: plannedSpecializedAgents.length,
        operationalCount: operationalAgents.length,
      },
      statusMessage: geminiConfig.configured
        ? `EcoTrack Multi-Agent AI Orchestrator is configured and ready (${geminiConfig.model}; ${operationalAgents.length}/${allAgents.length} agents operational).`
        : 'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets (or Render environment variables) to enable live Gemini responses.',
    };
  }

  function getRegisteredAgents({ user }) {
    const allAgents = registry.listAgentsForRole(user?.role);
    const generalAgent = allAgents.find((a) => !a.isSpecializedDomainAgent) || null;
    const specializedAgents = allAgents.filter((a) => a.isSpecializedDomainAgent);
    const operationalAgents = allAgents.filter(
      (a) => a.operationalStatus === 'OPERATIONAL' && a.enabled
    );
    const plannedAgents = allAgents.filter((a) => a.operationalStatus === 'PLANNED');

    return {
      phase: 7,
      generalAssistant: generalAgent,
      specializedAgents,
      operationalAgents,
      plannedAgents,
      allAgents,
    };
  }

  async function ask({
    user,
    prompt,
    requestedAgentId = null,
    pickupId = null,
    requestCode = null,
    draftPickup = null,
    simulatedPickup = null,
    collectionRecordId = null,
    batchId = null,
    batchCode = null,
    draftBatch = null,
    proposedConversionFactor = null,
    proposedConversionBasis = null,
    dateFrom = null,
    dateTo = null,
    serviceArea = null,
  }) {
    const startedAt = Date.now();
    const geminiConfig = geminiClient.getConfigurationStatus();

    // 1. Route and authorize the request first (enforces RBAC & blocks mutation intents)
    const routingDecision = router.routeRequest({
      user,
      requestedAgentId,
      prompt,
    });

    const executingAgent = routingDecision.executingAgent;
    const targetAgentForAudit =
      routingDecision.requestedPlannedAgent || executingAgent;

    // 2. If GEMINI_API_KEY is missing, return a clear 503 configuration status without crashing
    if (!geminiConfig.configured) {
      const latencyMs = Date.now() - startedAt;
      const unconfiguredDiagnostic = {
        error: true,
        category: 'INVALID_API_KEY',
        code: 'AI_NOT_CONFIGURED',
        httpStatus: 503,
        providerStatus: null,
        providerCode: 'AI_NOT_CONFIGURED',
        sanitizedMessage:
          'GEMINI_API_KEY is not configured in server environment variables.',
        model: geminiConfig.model,
        timedOut: false,
        suggestedAction:
          'Set GEMINI_API_KEY in Google AI Studio Settings > Secrets and restart the server.',
      };

      await logger.recordExecution({
        userId: user.id,
        userRole: user.role,
        agentId: targetAgentForAudit.id,
        agentName: targetAgentForAudit.name,
        prompt,
        answer: null,
        structuredResponse: unconfiguredDiagnostic,
        executionStatus: 'UNCONFIGURED',
        model: geminiConfig.model,
        latencyMs,
        errorCode: 'AI_NOT_CONFIGURED',
      });

      const err = new Error(
        'Gemini AI is not configured on the server. Set GEMINI_API_KEY in server environment variables (Settings > Secrets) to enable live AI responses.'
      );
      err.statusCode = 503;
      err.code = 'AI_NOT_CONFIGURED';
      err.category = 'INVALID_API_KEY';
      err.diagnostics = unconfiguredDiagnostic;
      err.details = unconfiguredDiagnostic;
      throw err;
    }

    // 3. Execute operational agent via server-side Gemini client
    try {
      let executionResult;

      if (executingAgent.id === AGENT_IDS.VALIDATION_AGENT) {
        executionResult = await validationAgent.execute({
          user,
          prompt,
          pickupId,
          requestCode,
          draftPickup,
        });
      } else if (executingAgent.id === AGENT_IDS.DISPATCH_AGENT) {
        executionResult = await dispatchAgent.execute({
          user,
          prompt,
          pickupId,
          requestCode,
          simulatedPickup,
        });
      } else if (executingAgent.id === AGENT_IDS.VERIFICATION_AGENT) {
        executionResult = await verificationAgent.execute({
          user,
          prompt,
          collectionRecordId,
          pickupId,
          requestCode,
        });
      } else if (executingAgent.id === AGENT_IDS.RECYCLING_AGENT) {
        executionResult = await recyclingAgent.execute({
          user,
          prompt,
          batchId,
          batchCode,
          draftBatch,
        });
      } else if (executingAgent.id === AGENT_IDS.EPR_COMPLIANCE_AGENT) {
        executionResult = await eprComplianceAgent.execute({
          user,
          prompt,
          batchId,
          batchCode,
          proposedConversionFactor,
          proposedConversionBasis,
        });
      } else if (executingAgent.id === AGENT_IDS.INTELLIGENCE_AGENT) {
        executionResult = await intelligenceAgent.execute({
          user,
          prompt,
          dateFrom,
          dateTo,
          serviceArea,
        });
      } else if (executingAgent.id === AGENT_IDS.LIVE_LOGISTICS_AGENT) {
        executionResult = await liveLogisticsAgent.execute({
          user,
          prompt,
          pickupId,
          requestCode,
        });
      } else {
        executionResult = await generalAssistant.execute({
          user,
          prompt,
          routingDecision,
        });
      }

      const {
        output,
        model,
        validationReport = null,
        dispatchRecommendation = null,
        verificationReport = null,
        recyclingReport = null,
        eprComplianceReport = null,
        intelligenceReport = null,
        logisticsAnalysis = null,
        contextMetadata = null,
      } = executionResult;

      const latencyMs = Date.now() - startedAt;
      const executionStatus = routingDecision.requestedPlannedAgent
        ? 'PLANNED_AGENT_NOTICE'
        : 'COMPLETED';

      const structuredPayload = {
        ...output,
        ...(validationReport ? { validationReport } : {}),
        ...(dispatchRecommendation ? { dispatchRecommendation } : {}),
        ...(verificationReport ? { verificationReport } : {}),
        ...(recyclingReport ? { recyclingReport } : {}),
        ...(eprComplianceReport ? { eprComplianceReport } : {}),
        ...(intelligenceReport ? { intelligenceReport } : {}),
        ...(logisticsAnalysis ? { logisticsAnalysis } : {}),
        ...(contextMetadata ? { contextMetadata } : {}),
      };

      const auditRecord = await logger.recordExecution({
        userId: user.id,
        userRole: user.role,
        agentId: targetAgentForAudit.id,
        agentName: targetAgentForAudit.name,
        prompt,
        answer: output.answer,
        structuredResponse: structuredPayload,
        executionStatus,
        model,
        latencyMs,
      });

      return {
        id: auditRecord.id,
        aiGenerated: true,
        advisoryOnly: true,
        phase: executingAgent.phase || 2,
        model,
        latencyMs,
        persistenceMode: auditRecord.persistenceMode,
        createdAt: auditRecord.createdAt,
        routing: {
          mode: routingDecision.mode,
          reason: routingDecision.routingReason,
          executingAgent: {
            id: executingAgent.id,
            name: executingAgent.name,
            operationalStatus: executingAgent.operationalStatus,
            phase: executingAgent.phase,
          },
          requestedPlannedAgent: routingDecision.requestedPlannedAgent
            ? {
                id: routingDecision.requestedPlannedAgent.id,
                name: routingDecision.requestedPlannedAgent.name,
                operationalStatus:
                  routingDecision.requestedPlannedAgent.operationalStatus,
                phase: routingDecision.requestedPlannedAgent.phase,
              }
            : null,
        },
        response: structuredPayload,
        validationReport,
        dispatchRecommendation,
        verificationReport,
        recyclingReport,
        eprComplianceReport,
        intelligenceReport,
        logisticsAnalysis,
        contextMetadata,
      };
    } catch (error) {
      // Preserve explicit 400/403/404 domain authorization & ownership errors without re-wrapping as 502 provider errors
      if (
        error?.statusCode &&
        error.statusCode >= 400 &&
        error.statusCode < 500 &&
        error.code &&
        !String(error.code).startsWith('AI_PROVIDER')
      ) {
        throw error;
      }

      const latencyMs = Date.now() - startedAt;
      const classified = classifyGeminiError(error, {
        model: error?.model || geminiConfig.model,
        timeoutMs: geminiConfig.timeoutMs,
      });
      const diag = classified.diagnostics || {
        category: classified.category || 'UNKNOWN_PROVIDER_ERROR',
        code: classified.code || 'AI_PROVIDER_ERROR',
        httpStatus: classified.statusCode || 502,
        providerStatus: null,
        providerCode: classified.code || 'AI_PROVIDER_ERROR',
        sanitizedMessage: classified.message,
        model: classified.model || geminiConfig.model,
        timedOut: Boolean(classified.timedOut),
        suggestedAction:
          'Verify GEMINI_API_KEY and GEMINI_MODEL in server environment configuration.',
      };

      await logger.recordExecution({
        userId: user.id,
        userRole: user.role,
        agentId: targetAgentForAudit.id,
        agentName: targetAgentForAudit.name,
        prompt,
        answer: null,
        structuredResponse: {
          error: true,
          ...diag,
        },
        executionStatus: 'PROVIDER_ERROR',
        model: diag.model || geminiConfig.model,
        latencyMs,
        errorCode: diag.category || classified.code || 'AI_PROVIDER_ERROR',
      });
      throw classified;
    }
  }

  async function validatePickup({
    user,
    pickupId = null,
    requestCode = null,
    draftPickup = null,
    prompt = 'Validate pickup request',
  }) {
    return ask({
      user,
      prompt,
      requestedAgentId: AGENT_IDS.VALIDATION_AGENT,
      pickupId,
      requestCode,
      draftPickup,
    });
  }

  async function recommendDispatch({
    user,
    pickupId = null,
    requestCode = null,
    simulatedPickup = null,
    prompt = 'Recommend optimal collection partner for pickup request',
  }) {
    if (!user || user.role !== ROLES.ADMIN) {
      const err = new Error(
        'Only Administrators are authorized to request multi-partner dispatch recommendations.'
      );
      err.statusCode = 403;
      err.code = 'AI_ROLE_FORBIDDEN';
      throw err;
    }

    return ask({
      user,
      prompt,
      requestedAgentId: AGENT_IDS.DISPATCH_AGENT,
      pickupId,
      requestCode,
      simulatedPickup,
    });
  }

  async function verifyCollection({
    user,
    collectionRecordId = null,
    pickupId = null,
    requestCode = null,
    prompt = 'Analyze collection evidence, recycler delivery handover, and weight discrepancy status.',
  }) {
    return ask({
      user,
      prompt,
      requestedAgentId: AGENT_IDS.VERIFICATION_AGENT,
      collectionRecordId,
      pickupId,
      requestCode,
    });
  }

  async function analyzeRecycling({
    user,
    batchId = null,
    batchCode = null,
    draftBatch = null,
    prompt = 'Analyze recycling batch mass balance, recovery percentage, residue percentage, and verification readiness.',
  }) {
    return ask({
      user,
      prompt,
      requestedAgentId: AGENT_IDS.RECYCLING_AGENT,
      batchId,
      batchCode,
      draftBatch,
    });
  }

  async function analyzeEprCompliance({
    user,
    batchId = null,
    batchCode = null,
    proposedConversionFactor = null,
    proposedConversionBasis = null,
    prompt = 'Audit recycling batch EPR credit compliance, verified recycled weight basis, and ledger status.',
  }) {
    return ask({
      user,
      prompt,
      requestedAgentId: AGENT_IDS.EPR_COMPLIANCE_AGENT,
      batchId,
      batchCode,
      proposedConversionFactor,
      proposedConversionBasis,
    });
  }

  async function generateIntelligence({
    user,
    dateFrom = null,
    dateTo = null,
    serviceArea = null,
    prompt = 'Generate platform-wide operational intelligence analytics and predictive recommendations.',
  }) {
    return ask({
      user,
      prompt,
      requestedAgentId: AGENT_IDS.INTELLIGENCE_AGENT,
      dateFrom,
      dateTo,
      serviceArea,
    });
  }

  async function getIntelligenceAnalytics({
    user,
    dateFrom = null,
    dateTo = null,
    serviceArea = null,
  }) {
    const provided = await intelligenceContextProvider.resolveIntelligenceContext({
      user,
      dateFrom,
      dateTo,
      serviceArea,
    });
    return provided.analytics;
  }

  async function analyzeLogistics({
    user,
    pickupId = null,
    requestCode = null,
    prompt = 'Analyze live logistics journey status and milestones',
  }) {
    return ask({
      user,
      prompt,
      requestedAgentId: AGENT_IDS.LIVE_LOGISTICS_AGENT,
      pickupId,
      requestCode,
    });
  }

  async function citizenIntakeChat({
    user,
    message,
    draftPickup = {},
    conversationHistory = [],
  }) {
    return intakeService.processCitizenIntakeTurn({
      user,
      message,
      draftPickup,
      conversationHistory,
    });
  }

  async function confirmCitizenIntake({
    user,
    draftPickup,
    idempotencyKey,
    confirmed,
  }) {
    return intakeService.confirmCitizenIntakePickup({
      user,
      draftPickup,
      idempotencyKey,
      confirmed,
    });
  }

  async function getHistory({ user, limit = 20, agentId = null }) {
    return logger.listUserHistory({
      userId: user.id,
      limit,
      agentId,
    });
  }

  return {
    getSystemStatus,
    getRegisteredAgents,
    ask,
    validatePickup,
    recommendDispatch,
    verifyCollection,
    analyzeRecycling,
    analyzeEprCompliance,
    generateIntelligence,
    getIntelligenceAnalytics,
    analyzeLogistics,
    citizenIntakeChat,
    confirmCitizenIntake,
    getHistory,
  };
}

export const defaultAiOrchestrator = createAiOrchestrator();

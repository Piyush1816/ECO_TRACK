import { defaultAiOrchestrator } from '../ai/orchestrator.js';
import {
  validateAiAskPayload,
  validateAiHistoryQuery,
  validatePickupValidationPayload,
  validateDispatchRecommendationPayload,
  validateLogisticsAnalysisPayload,
  validateVerificationAgentPayload,
  validateRecyclingAgentPayload,
  validateEprCompliancePayload,
  validateIntelligenceAgentPayload,
  validateCitizenIntakeChatPayload,
  validateCitizenIntakeConfirmPayload,
} from '../ai/validators/aiValidators.js';

export function createAiController({ orchestrator = defaultAiOrchestrator } = {}) {
  async function getAiStatus(req, res, next) {
    try {
      const status = await orchestrator.getSystemStatus({ user: req.user });
      return res.status(200).json(status);
    } catch (error) {
      return next(error);
    }
  }

  async function listAiAgents(req, res, next) {
    try {
      const catalog = orchestrator.getRegisteredAgents({ user: req.user });
      return res.status(200).json(catalog);
    } catch (error) {
      return next(error);
    }
  }

  async function askAiOrchestrator(req, res, next) {
    try {
      const validation = validateAiAskPayload(req.body);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const result = await orchestrator.ask({
        user: req.user,
        prompt: validation.data.prompt,
        requestedAgentId: validation.data.agentId,
        pickupId: validation.data.pickupId,
        requestCode: validation.data.requestCode,
        draftPickup: validation.data.draftPickup,
        simulatedPickup: validation.data.simulatedPickup,
        collectionRecordId: validation.data.collectionRecordId,
        batchId: validation.data.batchId,
        batchCode: validation.data.batchCode,
        draftBatch: validation.data.draftBatch,
        proposedConversionFactor: validation.data.proposedConversionFactor,
        proposedConversionBasis: validation.data.proposedConversionBasis,
        dateFrom: validation.data.dateFrom,
        dateTo: validation.data.dateTo,
        serviceArea: validation.data.serviceArea,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async function validatePickupRequest(req, res, next) {
    try {
      const validation = validatePickupValidationPayload(req.body);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const result = await orchestrator.validatePickup({
        user: req.user,
        pickupId: validation.data.pickupId,
        requestCode: validation.data.requestCode,
        draftPickup: validation.data.draftPickup,
        prompt: validation.data.prompt,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async function recommendPickupDispatch(req, res, next) {
    try {
      const validation = validateDispatchRecommendationPayload(req.body);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const result = await orchestrator.recommendDispatch({
        user: req.user,
        pickupId: validation.data.pickupId,
        requestCode: validation.data.requestCode,
        simulatedPickup: validation.data.simulatedPickup,
        prompt: validation.data.prompt,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async function verifyCollectionRecordWithAi(req, res, next) {
    try {
      const validation = validateVerificationAgentPayload(req.body);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const result = await orchestrator.verifyCollection({
        user: req.user,
        collectionRecordId: validation.data.collectionRecordId,
        pickupId: validation.data.pickupId,
        requestCode: validation.data.requestCode,
        prompt: validation.data.prompt,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async function analyzeRecyclingBatchWithAi(req, res, next) {
    try {
      const validation = validateRecyclingAgentPayload(req.body);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const result = await orchestrator.analyzeRecycling({
        user: req.user,
        batchId: validation.data.batchId,
        batchCode: validation.data.batchCode,
        draftBatch: validation.data.draftBatch,
        prompt: validation.data.prompt,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async function analyzeEprComplianceWithAi(req, res, next) {
    try {
      const validation = validateEprCompliancePayload(req.body);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const result = await orchestrator.analyzeEprCompliance({
        user: req.user,
        batchId: validation.data.batchId,
        batchCode: validation.data.batchCode,
        proposedConversionFactor: validation.data.proposedConversionFactor,
        proposedConversionBasis: validation.data.proposedConversionBasis,
        prompt: validation.data.prompt,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async function generatePlatformIntelligenceWithAi(req, res, next) {
    try {
      const validation = validateIntelligenceAgentPayload(req.body);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const result = await orchestrator.generateIntelligence({
        user: req.user,
        dateFrom: validation.data.dateFrom,
        dateTo: validation.data.dateTo,
        serviceArea: validation.data.serviceArea,
        prompt: validation.data.prompt,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async function getPlatformIntelligenceAnalytics(req, res, next) {
    try {
      const validation = validateIntelligenceAgentPayload(req.query);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const analytics = await orchestrator.getIntelligenceAnalytics({
        user: req.user,
        dateFrom: validation.data.dateFrom,
        dateTo: validation.data.dateTo,
        serviceArea: validation.data.serviceArea,
      });

      return res.status(200).json({ analytics });
    } catch (error) {
      return next(error);
    }
  }

  async function analyzeLogisticsJourney(req, res, next) {
    try {
      const validation = validateLogisticsAnalysisPayload(req.body);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const result = await orchestrator.analyzeLogistics({
        user: req.user,
        pickupId: validation.data.pickupId,
        requestCode: validation.data.requestCode,
        prompt: validation.data.prompt,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async function citizenIntakeChat(req, res, next) {
    try {
      const validation = validateCitizenIntakeChatPayload(req.body);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const result = await orchestrator.citizenIntakeChat({
        user: req.user,
        message: validation.data.message,
        draftPickup: validation.data.draftPickup,
        conversationHistory: validation.data.conversationHistory,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async function confirmCitizenIntake(req, res, next) {
    try {
      const validation = validateCitizenIntakeConfirmPayload(req.body);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const result = await orchestrator.confirmCitizenIntake({
        user: req.user,
        draftPickup: validation.data.draftPickup,
        idempotencyKey: validation.data.idempotencyKey,
        confirmed: validation.data.confirmed,
      });

      return res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async function listAiHistory(req, res, next) {
    try {
      const validation = validateAiHistoryQuery(req.query, req.user?.id);
      if (!validation.ok) {
        return res.status(validation.statusCode).json({
          error: validation.error,
          details: validation.details || undefined,
        });
      }

      const history = await orchestrator.getHistory({
        user: req.user,
        limit: validation.data.limit,
        agentId: validation.data.agentId,
      });

      return res.status(200).json(history);
    } catch (error) {
      return next(error);
    }
  }

  return {
    getAiStatus,
    listAiAgents,
    askAiOrchestrator,
    validatePickupRequest,
    recommendPickupDispatch,
    verifyCollectionRecordWithAi,
    analyzeRecyclingBatchWithAi,
    analyzeEprComplianceWithAi,
    generatePlatformIntelligenceWithAi,
    getPlatformIntelligenceAnalytics,
    analyzeLogisticsJourney,
    citizenIntakeChat,
    confirmCitizenIntake,
    listAiHistory,
  };
}

const defaultController = createAiController();

export const getAiStatus = defaultController.getAiStatus;
export const listAiAgents = defaultController.listAiAgents;
export const askAiOrchestrator = defaultController.askAiOrchestrator;
export const validatePickupRequest = defaultController.validatePickupRequest;
export const recommendPickupDispatch = defaultController.recommendPickupDispatch;
export const verifyCollectionRecordWithAi = defaultController.verifyCollectionRecordWithAi;
export const analyzeRecyclingBatchWithAi = defaultController.analyzeRecyclingBatchWithAi;
export const analyzeEprComplianceWithAi = defaultController.analyzeEprComplianceWithAi;
export const generatePlatformIntelligenceWithAi = defaultController.generatePlatformIntelligenceWithAi;
export const getPlatformIntelligenceAnalytics = defaultController.getPlatformIntelligenceAnalytics;
export const analyzeLogisticsJourney = defaultController.analyzeLogisticsJourney;
export const citizenIntakeChat = defaultController.citizenIntakeChat;
export const confirmCitizenIntake = defaultController.confirmCitizenIntake;
export const listAiHistory = defaultController.listAiHistory;

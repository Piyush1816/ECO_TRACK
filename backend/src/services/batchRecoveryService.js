import {
  query,
  withTransaction,
  ensureBatchRecoverySchema,
} from '../config/db.js';
import { createBatchRecoveryService } from './batchRecoveryServiceCore.js';

const batchRecoveryService = createBatchRecoveryService({
  query,
  withTransaction,
  ensureSchema: ensureBatchRecoverySchema,
});

export const {
  getBatchRecoveryEligibility,
  authorizeBatchReprocessing,
  listRecoveryAuthorizations,
  getRecoveryAuthorizationById,
  createReplacementBatchFromAuthorization,
} = batchRecoveryService;

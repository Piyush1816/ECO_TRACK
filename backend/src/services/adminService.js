import { query, withTransaction, ensureBatchRecoverySchema } from '../config/db.js';
import { createAdminService } from './adminServiceCore.js';

const adminService = createAdminService({
  query,
  withTransaction,
  ensureBatchRecoverySchema,
});

export const {
  listAdminPickups,
  assignPickupToPartner,
  listAdminCollections,
  getAdminCollectionById,
  reviewCollectionRecord,
  listAdminRecyclingBatches,
  getAdminRecyclingBatchById,
  reviewRecyclingBatch,
  listAdminUsers,
  changeUserRole,
  changeUserStatus,
  getAdminDashboardStats,
} = adminService;

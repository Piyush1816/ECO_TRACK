import {
  createEprLedgerEntry,
  listEprLedgerEntries,
  getEprLedgerEntryById,
  createEprLedgerAdjustment,
} from '../services/eprService.js';
import { isValidUuid } from '../utils/validators.js';
import {
  validateCreateEprLedgerPayload,
  validateListEprLedgerQuery,
  validateEprAdjustmentPayload,
} from '../utils/eprValidators.js';

/**
 * POST /api/v1/epr/ledger
 * Creates an immutable EPR CREDIT_ISSUED ledger entry (ADMIN only).
 */
export async function issueEprCredits(req, res, next) {
  try {
    const validation = validateCreateEprLedgerPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const ledgerEntry = await createEprLedgerEntry({
      adminId: req.user.id,
      ...validation.data,
    });

    return res.status(201).json({
      message: 'EPR ledger credit entry recorded successfully.',
      ledgerEntry,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/v1/epr/ledger
 * Lists paginated EPR ledger entries with transaction type and date filters (ADMIN only).
 */
export async function listEprLedger(req, res, next) {
  try {
    const validation = validateListEprLedgerQuery(req.query);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await listEprLedgerEntries(validation.data);

    return res.status(200).json({
      entries: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/v1/epr/ledger/:id
 * Returns an individual EPR ledger entry with linked batch info and adjustments (ADMIN only).
 */
export async function getEprLedgerEntry(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid EPR ledger entry ID format. Expected a valid UUID.',
      });
    }

    const ledgerEntry = await getEprLedgerEntryById({
      entryId: id.trim(),
    });

    return res.status(200).json({ ledgerEntry });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/v1/epr/ledger/:id/adjustment
 * Appends a linked ADJUSTMENT or REVERSAL ledger entry without editing the original (ADMIN only).
 */
export async function adjustEprLedgerEntry(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid EPR ledger entry ID format. Expected a valid UUID.',
      });
    }

    const validation = validateEprAdjustmentPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const ledgerEntry = await createEprLedgerAdjustment({
      adminId: req.user.id,
      originalLedgerId: id.trim(),
      ...validation.data,
    });

    return res.status(201).json({
      message: `EPR ledger ${validation.data.entryType} recorded successfully. Original ledger entry remains immutable.`,
      ledgerEntry,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH / PUT / DELETE /api/v1/epr/ledger/:id
 * Explicit immutability guard blocking edits or deletion of existing ledger entries.
 */
export function rejectLedgerMutation(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({
      error: 'Invalid EPR ledger entry ID format. Expected a valid UUID.',
    });
  }

  return res.status(403).json({
    error:
      'EPR ledger entries are immutable and cannot be edited or deleted. Record a linked ADJUSTMENT or REVERSAL via POST /api/v1/epr/ledger/:id/adjustment instead.',
  });
}

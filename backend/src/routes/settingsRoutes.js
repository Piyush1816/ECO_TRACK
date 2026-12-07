import { Router } from 'express';
import { authenticateToken } from '../middleware/authMiddleware.js';
import { ensureDefaultLocationSettingsSchema } from '../config/db.js';
import { getDispatchSettings } from '../services/dispatchService.js';

const router = Router();

/**
 * GET /api/v1/settings/default-locations
 * Returns Admin-configurable suggested default locations for new Citizen pickups,
 * Partner service areas, and Recycler city setup.
 * Requires valid authentication; never returns coordinates or modifies user data.
 */
router.get('/default-locations', authenticateToken, async (_req, res, next) => {
  try {
    await ensureDefaultLocationSettingsSchema().catch(() => null);
    const settings = await getDispatchSettings();
    return res.status(200).json({
      defaultLocations: {
        defaultCitizenPickupLocation: settings.defaultCitizenPickupLocation,
        defaultPartnerServiceArea: settings.defaultPartnerServiceArea,
        defaultRecyclerCity: settings.defaultRecyclerCity,
      },
      notice:
        'Suggested defaults are editable and never overwrite saved user profiles, historical pickups, or actual GPS coordinates.',
    });
  } catch (error) {
    return next(error);
  }
});

export default router;

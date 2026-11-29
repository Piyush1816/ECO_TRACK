import { Router } from 'express';
import { query } from '../config/db.js';

const router = Router();

/**
 * GET /api/v1/categories
 * Read-only reference endpoint returning active standardized e-waste categories
 * from PostgreSQL (ewaste_categories) for pickup form dropdowns and filtering.
 */
router.get('/', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT id, code, name, description, handling_guidelines, is_active
       FROM ewaste_categories
       WHERE is_active = TRUE
       ORDER BY name ASC`
    );

    const categories = result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      description: row.description ?? null,
      handlingGuidelines: row.handling_guidelines ?? null,
      isActive: Boolean(row.is_active),
    }));

    return res.status(200).json({ categories });
  } catch (error) {
    return next(error);
  }
});

export default router;

/**
 * src/routes/categories.routes.js
 *
 * Mounted at /api/categories
 *
 * Public reads only: the menu tree and one category by slug.
 * Category/subcategory management lives in admin-categories.routes.js
 * and admin-subcategories.routes.js (super_admin only).
 */

const express = require("express");

const {
  listCategories,
  getCategoryBySlug,
} = require("../controllers/categories.controller");

const router = express.Router();

// ── Public (no login) ─────────────────────────────────────────────

// GET /api/categories – active categories with nested active subcategories
router.get("/", listCategories);

// GET /api/categories/:slug – one active category with its subcategories
router.get("/:slug", getCategoryBySlug);

module.exports = router;

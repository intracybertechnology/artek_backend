/**
 * src/routes/admin-categories.routes.js
 *
 * Mounted at /api/admin/categories
 *
 * Category management for the admin panel: the list includes inactive
 * categories, and every category and subcategory carries is_active and
 * product_count. Super admin only – every route needs authentication
 * and the super_admin role. Public reads live in categories.routes.js.
 */

const express  = require("express");
const { body } = require("express-validator");

const {
  listAdminCategories,
  createCategory,
  updateCategory,
} = require("../controllers/categories.controller");
const authenticate = require("../middleware/authenticate");
const authorize    = require("../middleware/authorize");

const router = express.Router();

// Every route in this file needs authentication and the super_admin role
router.use(authenticate, authorize("super_admin"));

// ── Validation rules ───────────────────────────────────────────────
// Name is capped at 120 characters per the admin API contract; slug and
// the other lengths match the columns in db/schema.sql.

const createCategoryValidation = [
  body("name")
    .trim()
    .notEmpty()
    .withMessage("Name is required")
    .isLength({ max: 120 })
    .withMessage("Name must be 120 characters or less"),
  body("slug")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Slug cannot be empty")
    .isLength({ max: 150 })
    .withMessage("Slug must be 150 characters or less"),
  body("description")
    .optional({ values: "null" })
    .isString()
    .withMessage("Description must be a string")
    .trim(),
  body("sort_order")
    .optional()
    .isInt({ min: 0 })
    .withMessage("sort_order must be 0 or a positive integer"),
  body("is_active")
    .optional()
    .isBoolean()
    .withMessage("is_active must be a boolean"),
];

const updateCategoryValidation = [
  body("name")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Name cannot be empty")
    .isLength({ max: 120 })
    .withMessage("Name must be 120 characters or less"),
  body("slug")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Slug cannot be empty")
    .isLength({ max: 150 })
    .withMessage("Slug must be 150 characters or less"),
  body("description")
    .optional({ values: "null" })
    .isString()
    .withMessage("Description must be a string")
    .trim(),
  body("sort_order")
    .optional()
    .isInt({ min: 0 })
    .withMessage("sort_order must be 0 or a positive integer"),
  body("is_active")
    .optional()
    .isBoolean()
    .withMessage("is_active must be a boolean"),
  // Only read when is_active is set to false (see the controller)
  body("confirm")
    .optional()
    .isBoolean()
    .withMessage("confirm must be a boolean"),
];

// ── Routes ─────────────────────────────────────────────────────────

// GET /api/admin/categories – every category (inactive included), with
// is_active and product_count on categories and subcategories
router.get("/", listAdminCategories);

// POST /api/admin/categories – body { name, slug?, description?, sort_order?, is_active? }
router.post("/", createCategoryValidation, createCategory);

// PATCH /api/admin/categories/:id – same fields, all optional
router.patch("/:id", updateCategoryValidation, updateCategory);

module.exports = router;

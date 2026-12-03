/**
 * src/routes/admin-subcategories.routes.js
 *
 * Mounted at /api/admin/subcategories
 *
 * Subcategory management for the admin panel. Super admin only – every
 * route needs authentication and the super_admin role. Public reads go
 * through GET /api/categories.
 */

const express  = require("express");
const { body } = require("express-validator");

const {
  createSubcategory,
  updateSubcategory,
} = require("../controllers/subcategories.controller");
const authenticate = require("../middleware/authenticate");
const authorize    = require("../middleware/authorize");

const router = express.Router();

// Every route in this file needs authentication and the super_admin role
router.use(authenticate, authorize("super_admin"));

// ── Validation rules ───────────────────────────────────────────────
// Name is capped at 120 characters per the admin API contract; slug and
// the other lengths match the columns in db/schema.sql.

const createSubcategoryValidation = [
  body("category_id")
    .isInt({ min: 1 })
    .withMessage("category_id must be a positive integer"),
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

const updateSubcategoryValidation = [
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

// POST /api/admin/subcategories – body { category_id, name, slug?, description?, sort_order?, is_active? }
router.post("/", createSubcategoryValidation, createSubcategory);

// PATCH /api/admin/subcategories/:id – same fields (minus category_id), all optional
router.patch("/:id", updateSubcategoryValidation, updateSubcategory);

module.exports = router;

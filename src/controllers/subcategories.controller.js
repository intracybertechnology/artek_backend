/**
 * src/controllers/subcategories.controller.js
 *
 * Admin editing of subcategories (super_admin only – guarded in the
 * routes file), mounted at /api/admin/subcategories. Public reads go
 * through GET /api/categories, so there is no public route here.
 *
 * Subcategories are never hard-deleted; the admin panel only flips
 * is_active. Deactivating a subcategory that still has active products
 * requires confirm:true in the same request (409 otherwise).
 *
 * Slugs: generated from the name when not supplied – see
 * src/utils/slugify.js. Slugs and names are unique within the parent
 * category (db/schema.sql), so two categories may each have a
 * "Rack servers" subcategory.
 */

const { validationResult } = require("express-validator");
const pool    = require("../config/db");
const slugify = require("../utils/slugify");

// ── Columns returned by the admin CRUD endpoints ───────────────────
const SUBCATEGORY_COLUMNS = "id, category_id, name, slug, description, sort_order, is_active";

// ── Helpers ─────────────────────────────────────────────────────────

// The admin endpoints report invalid input as 400, per the API contract
// the frontend is built against.
const validationError = (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({
      success: false,
      message: errors.array()[0].msg,
      errors:  errors.array(),
    });
    return true;
  }
  return false;
};

// express-validator's isBoolean also accepts "true"/"1"-style values;
// turn anything it let through into a real boolean.
const toBoolean = (value) =>
  value === true || value === "true" || value === 1 || value === "1";

// ── POST /api/admin/subcategories ──────────────────────────────────
// Create a subcategory inside the category given by body.category_id.
const createSubcategory = async (req, res, next) => {
  try {
    if (validationError(req, res)) return;

    const categoryId = parseInt(req.body.category_id, 10);

    // The parent category must exist
    const parent = await pool.query("SELECT id FROM categories WHERE id = $1", [categoryId]);
    if (parent.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Category not found" });
    }

    const name = String(req.body.name).trim();

    // Generate the slug from the name when it was not supplied
    const slug = req.body.slug !== undefined ? String(req.body.slug).trim() : slugify(name);
    if (!slug) {
      return res.status(400).json({
        success: false,
        message: "Slug cannot be empty – the name must contain at least one letter or number",
      });
    }

    // Names and slugs are unique within the parent category
    const existing = await pool.query(
      "SELECT id FROM subcategories WHERE category_id = $1 AND (name = $2 OR slug = $3)",
      [categoryId, name, slug]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "A subcategory with this name or slug already exists in this category",
      });
    }

    const result = await pool.query(
      `INSERT INTO subcategories (category_id, name, slug, description, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${SUBCATEGORY_COLUMNS}`,
      [
        categoryId,
        name,
        slug,
        req.body.description || null,
        req.body.sort_order !== undefined ? parseInt(req.body.sort_order, 10) : 0,
        req.body.is_active !== undefined ? toBoolean(req.body.is_active) : true,
      ]
    );

    return res.status(201).json({ success: true, subcategory: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

// ── PATCH /api/admin/subcategories/:id ─────────────────────────────
const updateSubcategory = async (req, res, next) => {
  try {
    if (validationError(req, res)) return;

    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(404).json({ success: false, message: "Subcategory not found" });
    }

    // Load the subcategory first
    const found = await pool.query("SELECT * FROM subcategories WHERE id = $1", [id]);
    if (found.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Subcategory not found" });
    }
    const subcategory = found.rows[0];

    const name        = req.body.name        !== undefined ? String(req.body.name).trim() : undefined;
    const description = req.body.description;
    const sortOrder   = req.body.sort_order  !== undefined ? parseInt(req.body.sort_order, 10) : undefined;
    const isActive    = req.body.is_active   !== undefined ? toBoolean(req.body.is_active) : undefined;
    const confirmed   = req.body.confirm !== undefined && toBoolean(req.body.confirm);

    if (name === "") {
      return res.status(400).json({ success: false, message: "Name cannot be empty" });
    }

    // Slug priority: supplied slug > slug generated from the new name > keep current
    let slug;
    if (req.body.slug !== undefined) {
      slug = String(req.body.slug).trim();
    } else if (name !== undefined) {
      slug = slugify(name);
    }
    if ((req.body.slug !== undefined || name !== undefined) && !slug) {
      return res.status(400).json({
        success: false,
        message: "Slug cannot be empty – the name must contain at least one letter or number",
      });
    }

    // Reject a duplicate name or slug within the same category
    // (excluding this subcategory itself)
    if (name !== undefined || slug !== undefined) {
      const existing = await pool.query(
        `SELECT id FROM subcategories
         WHERE category_id = $1 AND (name = $2 OR slug = $3) AND id <> $4`,
        [subcategory.category_id,
         name !== undefined ? name : subcategory.name,
         slug !== undefined ? slug : subcategory.slug,
         id]
      );
      if (existing.rows.length > 0) {
        return res.status(409).json({
          success: false,
          message: "A subcategory with this name or slug already exists in this category",
        });
      }
    }

    // Deactivating a subcategory that still has active products needs
    // an explicit confirm:true in the same request.
    if (isActive === false && !confirmed) {
      const linked = await pool.query(
        `SELECT COUNT(*)::int AS count FROM products
         WHERE deleted_at IS NULL AND is_active = true AND subcategory_id = $1`,
        [id]
      );
      const count = linked.rows[0].count;
      if (count > 0) {
        return res.status(409).json({
          success: false,
          message:
            `This subcategory still has ${count} active product${count === 1 ? "" : "s"}. ` +
            "Send confirm:true to deactivate it anyway.",
          product_count: count,
        });
      }
    }

    // Build the update dynamically – only set fields that were sent
    const updates = [];
    const values  = [];
    let   idx     = 1;

    if (name !== undefined) {
      updates.push(`name = $${idx++}`);
      values.push(name);
    }
    if (slug !== undefined) {
      updates.push(`slug = $${idx++}`);
      values.push(slug);
    }
    if (description !== undefined) {
      updates.push(`description = $${idx++}`);
      values.push(description || null);
    }
    if (sortOrder !== undefined) {
      updates.push(`sort_order = $${idx++}`);
      values.push(sortOrder);
    }
    if (isActive !== undefined) {
      updates.push(`is_active = $${idx++}`);
      values.push(isActive);
    }

    if (updates.length === 0) {
      return res.status(400).json({ success: false, message: "No fields to update" });
    }

    values.push(id);
    const result = await pool.query(
      `UPDATE subcategories SET ${updates.join(", ")} WHERE id = $${idx}
       RETURNING ${SUBCATEGORY_COLUMNS}`,
      values
    );

    return res.status(200).json({ success: true, subcategory: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

module.exports = { createSubcategory, updateSubcategory };

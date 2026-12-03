/**
 * src/controllers/categories.controller.js
 *
 * Catalog category APIs.
 *
 * Public:   list the menu tree (active categories with their active
 *           subcategories) and fetch one category by slug.
 * Admin:    management list plus create / update for the admin panel,
 *           mounted at /api/admin/categories (super_admin only –
 *           guarded in the routes file).
 *
 * Categories are never hard-deleted; the admin panel only flips
 * is_active. Deactivating a category that still has active products
 * requires confirm:true in the same request (409 otherwise).
 *
 * Slugs:    generated from the name when not supplied – see src/utils/slugify.js.
 */

const { validationResult } = require("express-validator");
const pool    = require("../config/db");
const slugify = require("../utils/slugify");

// ── Columns returned by the admin CRUD endpoints ───────────────────
const CATEGORY_COLUMNS = "id, name, slug, description, sort_order, is_active";

// ── Helpers ─────────────────────────────────────────────────────────

// The admin endpoints report invalid input as 400, per the API contract
// the frontend is built against (the older 422 convention is not used
// on /api/admin/categories).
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

// Products that still reference a category – directly or through any
// of its subcategories. Soft-deleted products (deleted_at set) never
// count; with onlyActive, inactive products do not count either.
const countProductsInCategory = async (categoryId, onlyActive) => {
  const result = await pool.query(
    `SELECT COUNT(*)::int AS count FROM products
     WHERE deleted_at IS NULL
       ${onlyActive ? "AND is_active = true" : ""}
       AND (category_id = $1
            OR subcategory_id IN (SELECT id FROM subcategories WHERE category_id = $1))`,
    [categoryId]
  );
  return result.rows[0].count;
};

// ── GET /api/categories ─────────────────────────────────────────────
// Full menu tree – only active rows, ordered by sort_order then name.
const listCategories = async (req, res, next) => {
  try {
    const categories = await pool.query(
      `SELECT id, name, slug, description, sort_order
       FROM categories
       WHERE is_active = true
       ORDER BY sort_order ASC, name ASC`
    );
    const subcategories = await pool.query(
      `SELECT id, category_id, name, slug, description, sort_order
       FROM subcategories
       WHERE is_active = true
       ORDER BY sort_order ASC, name ASC`
    );

    // Group subcategories by their parent category id
    const subsByCategory = new Map();
    for (const sub of subcategories.rows) {
      const list = subsByCategory.get(sub.category_id) || [];
      list.push({
        id:          sub.id,
        name:        sub.name,
        slug:        sub.slug,
        description: sub.description,
        sort_order:  sub.sort_order,
      });
      subsByCategory.set(sub.category_id, list);
    }

    const result = categories.rows.map((cat) => ({
      id:           cat.id,
      name:         cat.name,
      slug:         cat.slug,
      description:  cat.description,
      sort_order:   cat.sort_order,
      subcategories: subsByCategory.get(cat.id) || [],
    }));

    return res.status(200).json({ success: true, categories: result });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/categories/:slug ──────────────────────────────────────
// One active category with its active subcategories.
const getCategoryBySlug = async (req, res, next) => {
  try {
    const found = await pool.query(
      `SELECT id, name, slug, description, sort_order
       FROM categories
       WHERE slug = $1 AND is_active = true`,
      [req.params.slug]
    );
    if (found.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Category not found" });
    }
    const category = found.rows[0];

    const subcategories = await pool.query(
      `SELECT id, name, slug, description, sort_order
       FROM subcategories
       WHERE category_id = $1 AND is_active = true
       ORDER BY sort_order ASC, name ASC`,
      [category.id]
    );

    return res.status(200).json({
      success: true,
      category: {
        id:           category.id,
        name:         category.name,
        slug:         category.slug,
        description:  category.description,
        sort_order:   category.sort_order,
        subcategories: subcategories.rows,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/admin/categories ──────────────────────────────────────
// Management list: inactive rows included, every category and
// subcategory carries is_active and product_count. product_count covers
// products that are not soft-deleted (active and inactive alike).
const listAdminCategories = async (req, res, next) => {
  try {
    const categories = await pool.query(
      `SELECT c.id, c.name, c.slug, c.description, c.sort_order, c.is_active,
              (SELECT COUNT(*)::int FROM products p
                WHERE p.deleted_at IS NULL
                  AND (p.category_id = c.id
                       OR p.subcategory_id IN
                          (SELECT s.id FROM subcategories s WHERE s.category_id = c.id)))
                AS product_count
       FROM categories c
       ORDER BY c.sort_order ASC, c.name ASC`
    );
    const subcategories = await pool.query(
      `SELECT s.id, s.category_id, s.name, s.slug, s.description,
              s.sort_order, s.is_active,
              (SELECT COUNT(*)::int FROM products p
                WHERE p.deleted_at IS NULL AND p.subcategory_id = s.id)
                AS product_count
       FROM subcategories s
       ORDER BY s.sort_order ASC, s.name ASC`
    );

    const subsByCategory = new Map();
    for (const sub of subcategories.rows) {
      const list = subsByCategory.get(sub.category_id) || [];
      list.push({
        id:            sub.id,
        category_id:   sub.category_id,
        name:          sub.name,
        slug:          sub.slug,
        description:   sub.description,
        sort_order:    sub.sort_order,
        is_active:     sub.is_active,
        product_count: sub.product_count,
      });
      subsByCategory.set(sub.category_id, list);
    }

    const result = categories.rows.map((cat) => ({
      id:            cat.id,
      name:          cat.name,
      slug:          cat.slug,
      description:   cat.description,
      sort_order:    cat.sort_order,
      is_active:     cat.is_active,
      product_count: cat.product_count,
      subcategories: subsByCategory.get(cat.id) || [],
    }));

    return res.status(200).json({ success: true, categories: result });
  } catch (err) {
    next(err);
  }
};

// ── POST /api/admin/categories ─────────────────────────────────────
const createCategory = async (req, res, next) => {
  try {
    if (validationError(req, res)) return;

    const name = String(req.body.name).trim();

    // Generate the slug from the name when it was not supplied
    const slug = req.body.slug !== undefined ? String(req.body.slug).trim() : slugify(name);
    if (!slug) {
      return res.status(400).json({
        success: false,
        message: "Slug cannot be empty – the name must contain at least one letter or number",
      });
    }

    // Reject a duplicate name or slug
    const existing = await pool.query(
      "SELECT id FROM categories WHERE name = $1 OR slug = $2",
      [name, slug]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "A category with this name or slug already exists",
      });
    }

    const result = await pool.query(
      `INSERT INTO categories (name, slug, description, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${CATEGORY_COLUMNS}`,
      [
        name,
        slug,
        req.body.description || null,
        req.body.sort_order !== undefined ? parseInt(req.body.sort_order, 10) : 0,
        req.body.is_active !== undefined ? toBoolean(req.body.is_active) : true,
      ]
    );

    return res.status(201).json({ success: true, category: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

// ── PATCH /api/admin/categories/:id ────────────────────────────────
const updateCategory = async (req, res, next) => {
  try {
    if (validationError(req, res)) return;

    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(404).json({ success: false, message: "Category not found" });
    }

    // Load the category first
    const found = await pool.query("SELECT * FROM categories WHERE id = $1", [id]);
    if (found.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Category not found" });
    }
    const category = found.rows[0];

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

    // Reject a duplicate name or slug (excluding this category itself)
    if (name !== undefined || slug !== undefined) {
      const existing = await pool.query(
        "SELECT id FROM categories WHERE (name = $1 OR slug = $2) AND id <> $3",
        [name !== undefined ? name : category.name,
         slug !== undefined ? slug : category.slug,
         id]
      );
      if (existing.rows.length > 0) {
        return res.status(409).json({
          success: false,
          message: "A category with this name or slug already exists",
        });
      }
    }

    // Deactivating a category that still has active products needs an
    // explicit confirm:true in the same request.
    if (isActive === false && !confirmed) {
      const count = await countProductsInCategory(id, true);
      if (count > 0) {
        return res.status(409).json({
          success: false,
          message:
            `This category still has ${count} active product${count === 1 ? "" : "s"}. ` +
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
      `UPDATE categories SET ${updates.join(", ")} WHERE id = $${idx}
       RETURNING ${CATEGORY_COLUMNS}`,
      values
    );

    return res.status(200).json({ success: true, category: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  listCategories,
  getCategoryBySlug,
  listAdminCategories,
  createCategory,
  updateCategory,
};

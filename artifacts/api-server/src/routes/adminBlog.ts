/**
 * Admin routes for blog content management.
 *
 * All routes require the X-Admin-Secret header to match the ADMIN_SECRET
 * environment variable.  These endpoints are intentionally not wired into the
 * public API surface — they are for internal/developer use only.
 *
 * Available routes:
 *   POST  /admin/blog/generate            — trigger on-demand article generation (auto-publishes)
 *   GET   /admin/blog/articles            — list all articles (optional ?status= filter)
 *   PATCH /admin/blog/:slug/status        — update the status of any article
 *   DELETE /admin/blog/:slug              — delete any article by slug
 */

import { Router } from "express";
import { db, articles } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { generateArticle } from "../cron/blogGenerator";

const router = Router();

// ── Auth middleware ────────────────────────────────────────────────────────────

function requireAdminSecret(
  req: import("express").Request,
  res: import("express").Response,
  next: import("express").NextFunction,
): void {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) {
    res
      .status(503)
      .json({ error: "ADMIN_SECRET is not configured on this server" });
    return;
  }
  const provided = req.headers["x-admin-secret"];
  if (!provided || provided !== secret) {
    res.status(403).json({ error: "Forbidden: invalid or missing X-Admin-Secret header" });
    return;
  }
  next();
}

router.use("/admin/blog", requireAdminSecret);

// ── POST /admin/blog/generate ─────────────────────────────────────────────────

/**
 * Trigger immediate article generation.
 *
 * Body (optional JSON):
 *   { "topic": "string" }  — force a specific topic instead of auto-selecting.
 *
 * The new article is inserted with status = "published" and goes live immediately.
 */
router.post("/admin/blog/generate", async (req, res) => {
  try {
    const topic: string | undefined =
      typeof req.body?.topic === "string" && req.body.topic.trim()
        ? req.body.topic.trim()
        : undefined;

    req.log.info({ topic: topic ?? "(auto)" }, "Admin: triggering article generation");

    const slug = await generateArticle(topic);

    // Fetch the newly-published article so the caller can inspect it immediately
    const [article] = await db
      .select()
      .from(articles)
      .where(eq(articles.slug, slug));

    res.status(201).json({
      message: "Article generated and published.",
      slug,
      article: article ?? null,
    });
  } catch (err) {
    req.log.error({ err }, "Admin: article generation failed");
    res.status(500).json({ error: "Article generation failed", detail: String(err) });
  }
});

// ── GET /admin/blog/articles ──────────────────────────────────────────────────

/**
 * List all articles, newest first.
 *
 * Query params:
 *   status — optional filter, e.g. ?status=published or ?status=draft
 */
router.get("/admin/blog/articles", async (req, res) => {
  try {
    const statusFilter =
      typeof req.query.status === "string" && req.query.status.trim()
        ? req.query.status.trim()
        : undefined;

    const rows = statusFilter
      ? await db
          .select()
          .from(articles)
          .where(eq(articles.status, statusFilter))
          .orderBy(desc(articles.publishDate))
      : await db
          .select()
          .from(articles)
          .orderBy(desc(articles.publishDate));

    res.json({ count: rows.length, articles: rows });
  } catch (err) {
    req.log.error({ err }, "Admin: failed to fetch articles");
    res.status(500).json({ error: "Failed to fetch articles" });
  }
});

// ── PATCH /admin/blog/:slug/status ────────────────────────────────────────────

/**
 * Update the status of any article.
 *
 * Body (required JSON):
 *   { "status": "published" | "draft" | "archived" }
 */
router.patch("/admin/blog/:slug/status", async (req, res) => {
  try {
    const { slug } = req.params;
    const newStatus: string | undefined =
      typeof req.body?.status === "string" && req.body.status.trim()
        ? req.body.status.trim()
        : undefined;

    if (!newStatus) {
      res.status(400).json({ error: 'Body must include a "status" string field' });
      return;
    }

    const [existing] = await db
      .select({ slug: articles.slug, status: articles.status })
      .from(articles)
      .where(eq(articles.slug, slug));

    if (!existing) {
      res.status(404).json({ error: `No article with slug "${slug}"` });
      return;
    }

    await db
      .update(articles)
      .set({ status: newStatus })
      .where(eq(articles.slug, slug));

    req.log.info({ slug, from: existing.status, to: newStatus }, "Admin: article status updated");
    res.json({ message: "Article status updated", slug, status: newStatus });
  } catch (err) {
    req.log.error({ err }, "Admin: failed to update article status");
    res.status(500).json({ error: "Failed to update article status" });
  }
});

// ── DELETE /admin/blog/:slug ──────────────────────────────────────────────────

/** Delete any article by slug. */
router.delete("/admin/blog/:slug", async (req, res) => {
  try {
    const { slug } = req.params;

    const [existing] = await db
      .select({ slug: articles.slug, status: articles.status })
      .from(articles)
      .where(eq(articles.slug, slug));

    if (!existing) {
      res.status(404).json({ error: `No article with slug "${slug}"` });
      return;
    }

    await db.delete(articles).where(eq(articles.slug, slug));

    req.log.info({ slug, status: existing.status }, "Admin: article deleted");
    res.json({ message: "Article deleted", slug });
  } catch (err) {
    req.log.error({ err }, "Admin: failed to delete article");
    res.status(500).json({ error: "Failed to delete article" });
  }
});

export default router;

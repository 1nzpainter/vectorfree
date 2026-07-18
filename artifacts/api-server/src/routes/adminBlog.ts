/**
 * Admin routes for blog content management.
 *
 * All routes require the X-Admin-Secret header to match the ADMIN_SECRET
 * environment variable.  These endpoints are intentionally not wired into the
 * public API surface — they are for internal/developer use only.
 *
 * Available routes:
 *   POST  /admin/blog/generate          — trigger on-demand article generation
 *   GET   /admin/blog/drafts            — list all draft articles
 *   POST  /admin/blog/:slug/publish     — promote a draft to published
 *   DELETE /admin/blog/:slug            — delete a draft (cannot delete published)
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
 * The new article is inserted with status = "draft" so it can be reviewed
 * before being published.
 */
router.post("/admin/blog/generate", async (req, res) => {
  try {
    const topic: string | undefined =
      typeof req.body?.topic === "string" && req.body.topic.trim()
        ? req.body.topic.trim()
        : undefined;

    req.log.info({ topic: topic ?? "(auto)" }, "Admin: triggering article generation");

    const slug = await generateArticle(topic);

    // Fetch the newly-created draft so the caller can review it immediately
    const [draft] = await db
      .select()
      .from(articles)
      .where(eq(articles.slug, slug));

    res.status(201).json({
      message: "Draft article generated. Review it and POST to /admin/blog/:slug/publish when ready.",
      slug,
      article: draft ?? null,
    });
  } catch (err) {
    req.log.error({ err }, "Admin: article generation failed");
    res.status(500).json({ error: "Article generation failed", detail: String(err) });
  }
});

// ── GET /admin/blog/drafts ────────────────────────────────────────────────────

/** List all articles with status = "draft", newest first. */
router.get("/admin/blog/drafts", async (req, res) => {
  try {
    const drafts = await db
      .select()
      .from(articles)
      .where(eq(articles.status, "draft"))
      .orderBy(desc(articles.publishDate));
    res.json({ count: drafts.length, drafts });
  } catch (err) {
    req.log.error({ err }, "Admin: failed to fetch drafts");
    res.status(500).json({ error: "Failed to fetch drafts" });
  }
});

// ── POST /admin/blog/:slug/publish ────────────────────────────────────────────

/** Approve a draft article and set its status to "published". */
router.post("/admin/blog/:slug/publish", async (req, res) => {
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
    if (existing.status === "published") {
      res.status(409).json({ error: "Article is already published" });
      return;
    }

    await db
      .update(articles)
      .set({ status: "published" })
      .where(eq(articles.slug, slug));

    req.log.info({ slug }, "Admin: draft published");
    res.json({ message: "Article published", slug });
  } catch (err) {
    req.log.error({ err }, "Admin: failed to publish article");
    res.status(500).json({ error: "Failed to publish article" });
  }
});

// ── DELETE /admin/blog/:slug ──────────────────────────────────────────────────

/** Delete a draft article.  Published articles cannot be deleted via this route. */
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
    if (existing.status === "published") {
      res
        .status(409)
        .json({ error: "Cannot delete a published article via this route" });
      return;
    }

    await db.delete(articles).where(eq(articles.slug, slug));

    req.log.info({ slug }, "Admin: draft deleted");
    res.json({ message: "Draft deleted", slug });
  } catch (err) {
    req.log.error({ err }, "Admin: failed to delete article");
    res.status(500).json({ error: "Failed to delete article" });
  }
});

export default router;

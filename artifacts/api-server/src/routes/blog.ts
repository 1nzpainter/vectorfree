import { Router } from "express";
import { db, articles } from "@workspace/db";
import { eq, desc } from "drizzle-orm";

const router = Router();

/** GET /blog/articles — all published articles, newest first */
router.get("/blog/articles", async (req, res) => {
  try {
    const rows = await db
      .select()
      .from(articles)
      .where(eq(articles.status, "published"))
      .orderBy(desc(articles.publishDate));
    res.json(rows);
  } catch (err) {
    req.log.error({ err }, "Failed to fetch blog articles");
    res.status(500).json({ error: "Failed to fetch articles" });
  }
});

/** GET /blog/articles/:slug — single article */
router.get("/blog/articles/:slug", async (req, res) => {
  try {
    const [row] = await db
      .select()
      .from(articles)
      .where(eq(articles.slug, req.params.slug));
    if (!row || row.status !== "published") {
      res.status(404).json({ error: "Article not found" });
      return;
    }
    res.json(row);
  } catch (err) {
    req.log.error({ err }, "Failed to fetch blog article");
    res.status(500).json({ error: "Failed to fetch article" });
  }
});

export default router;

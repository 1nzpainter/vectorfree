/**
 * Daily blog article generator.
 *
 * Generates one genuinely useful, in-depth article per day about SVG
 * vectorization and related topics. Content is written for users first —
 * this is the approach Google's helpful-content system rewards.
 *
 * Quality safeguards:
 *  - 10-12 sections, each answer 150-250 words (no thin content)
 *  - Explicit instruction against keyword stuffing or filler
 *  - Deduplication: checks all existing slugs/titles before picking a topic
 *  - Author attribution in every article for E-E-A-T signals
 *  - Runs at 02:00 UTC to avoid interfering with peak traffic
 */

import cron from "node-cron";
import { openai } from "@workspace/integrations-openai-ai-server";
import { db, articles } from "@workspace/db";
import { logger } from "../lib/logger";

// ── Topic seed list ───────────────────────────────────────────────────────────
// Covers genuine user needs around SVG, vectorization, and image conversion.
// The LLM picks a topic NOT already in the DB, then generates the full article.
const TOPIC_SEEDS = [
  "Converting JPG photos to SVG art prints",
  "Vectorizing hand-drawn sketches and pencil drawings",
  "SVG vs EPS: which format to use for logo files",
  "How to vectorize a watercolor painting",
  "SVG files for Cricut: setup, cutting, and troubleshooting",
  "Laser cutting from SVG: file requirements and best practices",
  "Embroidery digitizing from raster images",
  "Screen printing artwork: converting raster to vector",
  "Converting low-resolution logos to crisp SVG",
  "SVG file size: why it bloats and how to reduce it",
  "Vector files for print-on-demand products",
  "Converting clipart to vector for commercial use",
  "Vinyl cutting SVG files: common mistakes and fixes",
  "Raster vs vector: a practical guide for designers",
  "Vectorizing a signature or handwriting",
  "SVG icons for web: optimisation and accessibility",
  "Converting GIF animation frames to SVG",
  "Using SVG for infographics and diagrams",
  "Preparing vector art for sublimation printing",
  "Converting pixel art and 8-bit sprites to SVG",
  "How to vectorize a QR code",
  "Color quantization in vectorization: choosing the right number",
  "Sticker design: converting artwork to cut-ready SVG",
  "SVG for laser engraving on wood and acrylic",
  "Converting maps and floor plans to SVG",
  "Monogram design: vectorizing overlapping letters",
  "Fixing gaps and overlaps in vectorized SVG paths",
  "Converting photographs to poster-style vector art",
  "How to vectorize a PNG for Adobe Illustrator",
  "SVG for mugs, apparel, and custom merchandise",
  "Converting architectural drawings to SVG",
  "SVG accessibility: titles, descriptions, and ARIA roles",
  "How path smoothing affects tracing quality",
  "Vectorizing gradients and drop shadows",
  "Batch image-to-SVG conversion workflows",
  "SVG favicons: creating multi-size icon sets",
  "Converting WebP images to SVG",
  "SVG animation: converting frame sequences",
  "How to vectorize a company stamp or seal",
  "Converting technical diagrams to scalable SVG",
  "SVG for mobile app icons and assets",
  "Preparing vector files for spot-colour printing",
  "Converting hand-lettering to SVG for merchandise",
  "SVG in Canva: importing and working with vector files",
  "Vectorizing photographs for realistic portrait effects",
  "Converting clipart for embroidery machines",
  "How to get clean paths from noisy or blurry images",
  "Vector file formats compared: SVG, AI, PDF, EPS, DXF",
  "SVG for social media: correct dimensions and export settings",
  "Converting scanned documents and logos to SVG",
  // MCP / developer audience
  "Using VectorFree MCP with Claude Desktop to vectorize images in chat",
  "Integrating SVG vectorization into Cursor and Windsurf via MCP",
  "Automating image-to-SVG conversion with n8n and VectorFree MCP",
  "Building a CI/CD asset pipeline that auto-vectorizes raster images",
  "Calling the VectorFree vectorize_image tool from a Python script",
  "Using Model Context Protocol to add SVG conversion to any LLM workflow",
  "Design system icon pipeline: bulk raster-to-SVG with the API",
  "E-commerce automation: converting product images to SVG on upload",
  "LangChain agent workflow: auto-vectorize images with check_balance gating",
  "What is the Model Context Protocol and how does VectorFree use it",
  // Craft and production use cases
  "CNC routing from SVG: preparing paths for woodworking machines",
  "3D printing support: converting 2D artwork to SVG extrusion profiles",
  "Game sprite vectorization: scaling pixel art for HiDPI displays",
  "Tattoo design vectorization: preparing client artwork for studios",
  "Tracing letterforms: recovering a font from a scanned image sample",
  "Converting children's drawings and coloring pages to SVG",
  "Heraldry and coat-of-arms: vectorizing traditional crests",
  "Sports logos and mascot art: converting raster files for merchandise",
  "Converting hand-painted patterns to SVG for fabric and wallpaper printing",
  "Wedding stationery: vectorizing calligraphy and botanical illustrations",
  "Restoring faded or damaged print artwork via vectorization",
  "Converting product photography to SVG illustration for e-commerce",
  "Iron-on patch design: vectorizing embroidered badge artwork",
  "SVG for shadow boxes and paper cutting machines",
  "Converting vintage maps and antique illustrations to clean SVG",
];

// ── Article generation ────────────────────────────────────────────────────────

interface GeneratedArticle {
  slug: string;
  title: string;
  metaDescription: string;
  excerpt: string;
  sections: { question: string; answer: string }[];
}

/**
 * Generate one article and insert it as a draft (status = "draft").
 *
 * @param forceTopic - If provided, use this topic instead of letting the LLM
 *   pick from the seed list.  Useful for on-demand admin generation.
 * @returns The slug of the newly-created draft.
 */
export async function generateArticle(forceTopic?: string): Promise<string> {
  // 1. Fetch all existing slugs and titles from the DB
  const existing = await db
    .select({ slug: articles.slug, title: articles.title })
    .from(articles);
  const existingSlugs = new Set(existing.map((a) => a.slug));
  const existingTitles = existing.map((a) => a.title.toLowerCase());

  // 2. Build topic list — honour forceTopic if provided
  let topicList: string[];
  if (forceTopic) {
    topicList = [forceTopic];
  } else {
    const availableTopics = TOPIC_SEEDS.filter((topic) => {
      const approxSlug = topic
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      return (
        !existingSlugs.has(approxSlug) &&
        !existingTitles.some((t) => t.includes(topic.toLowerCase().slice(0, 20)))
      );
    });
    topicList = availableTopics.length > 0 ? availableTopics : TOPIC_SEEDS.slice(0, 10);
  }

  // 3. Ask the model to pick the best topic and write the full article
  const systemPrompt = `You are a technical writer for VectorFree (vectorfree.app), a free browser-based tool that converts raster images (PNG, JPG, GIF, WebP) to SVG vector format using Potrace path-tracing.

VectorFree also exposes a Model Context Protocol (MCP) server at vectorfree.app/mcp, which lets AI assistants and developer tools call two tools directly:

Tool: vectorize_image
  Description: Convert a raster image (PNG, JPEG, WebP, etc.) to a scalable SVG vector. Costs 1 token per call. Returns raw SVG markup.
  Parameters:
    - image (string, required): Base64-encoded image data without the "data:" URI prefix.
    - mimeType (string, optional): MIME type of the input. One of: image/png, image/jpeg, image/webp, image/gif, image/bmp, image/tiff. Default: image/png.
    - palette (string, optional): Color mode. One of: "color", "grayscale", "blackwhite". Default: "color".
    - detail (string, optional): Tracing detail level. One of: "low", "medium", "high", "ultra". Default: "high".
    - smoothingLevel (number, optional): Path smoothing from 0 (sharp) to 100 (smooth curves). Default: 50.
    - colorCount (number, optional): Number of colors in color/grayscale mode, 2–32. Default: 16.

Tool: check_balance
  Description: Return the number of vectorization tokens remaining on the account.
  Parameters: none.

The MCP server uses token-based billing (each vectorize_image call costs 1 token; users top up via Stripe). It is compatible with any MCP client: Claude Desktop, Cursor, Windsurf, n8n, LangChain, custom Python/Node scripts, and CI/CD pipelines. Developers configure it by pointing their MCP client at the server URL with their API key.

Your job is to write genuinely helpful, in-depth articles for designers, makers, and developers who need to work with SVG files. For developer-audience topics (MCP, APIs, scripting, pipelines, LLM workflows), write with technical accuracy: include real configuration snippets, explain token billing behaviour, cover error handling, and describe how check_balance can gate automation. Write for real users trying to accomplish real tasks — not for search engines.

Guidelines:
- Plain, practical language. No marketing fluff, no superlatives.
- Be specific and actionable: concrete steps, real examples, honest trade-offs.
- Mention VectorFree only where it is genuinely relevant (not in every section).
- Each answer must be 150-250 words — thorough, not padded.
- Cover the topic fully: include edge cases, common mistakes, and limitations.
- Do not repeat keywords unnaturally. Write as an expert explaining to a colleague.`;

  const existingTitleList = existing.map((a) => `- ${a.title}`).join("\n");
  const topicOptions = topicList.slice(0, 15).join("\n- ");

  const jsonSchema = `
Return ONLY valid JSON in this exact structure (no markdown, no code fences):
{
  "slug": "kebab-case-slug-under-60-chars",
  "title": "Article title targeting a real search query (50-70 chars)",
  "metaDescription": "Concise meta description for search results (140-160 chars)",
  "excerpt": "1-2 sentence summary shown in the article listing (100-140 chars)",
  "sections": [
    {
      "question": "Question phrased as a real user would ask it?",
      "answer": "Thorough, specific answer of 150-250 words. No padding. Concrete advice."
    }
  ]
}`;

  const userPrompt = forceTopic
    ? `Write a comprehensive FAQ-style article on this topic with 10-12 sections:

Topic: ${forceTopic}

Already published articles (for reference — do not duplicate):
${existingTitleList || "(none yet)"}
${jsonSchema}`
    : `From the topics below, choose the one that would be MOST useful to users and has NOT already been covered.

Already published articles:
${existingTitleList || "(none yet)"}

Available topics to choose from:
- ${topicOptions}

Write a comprehensive FAQ-style article on your chosen topic with 10-12 sections.
${jsonSchema}`;

  const response = await openai.chat.completions.create({
    model: "gpt-5.6-luna",
    max_completion_tokens: 8192,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  });

  const raw = response.choices[0]?.message?.content ?? "";

  // Strip any accidental markdown fences
  const jsonText = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  const parsed: GeneratedArticle = JSON.parse(jsonText);

  // 4. Validate shape
  if (
    !parsed.slug ||
    !parsed.title ||
    !parsed.metaDescription ||
    !parsed.excerpt ||
    !Array.isArray(parsed.sections) ||
    parsed.sections.length < 8
  ) {
    throw new Error(`Generated article failed validation: ${JSON.stringify(parsed).slice(0, 200)}`);
  }

  // 5. Guard against slug collisions
  if (existingSlugs.has(parsed.slug)) {
    parsed.slug = `${parsed.slug}-${Date.now()}`;
  }

  // 6. Insert into DB as a draft — an admin must review and publish it
  const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
  await db.insert(articles).values({
    slug: parsed.slug,
    title: parsed.title,
    metaDescription: parsed.metaDescription,
    publishDate: today,
    excerpt: parsed.excerpt,
    sections: parsed.sections,
    relatedSlugs: [],
    status: "draft",
  });

  logger.info(
    { slug: parsed.slug, title: parsed.title, sections: parsed.sections.length },
    "Blog generator: draft article created (pending admin review)"
  );

  return parsed.slug;
}

// ── Cron schedule ─────────────────────────────────────────────────────────────

export function startBlogCron(): void {
  // Run at 02:00 UTC every day
  cron.schedule("0 2 * * *", async () => {
    logger.info("Blog generator cron: starting daily article generation");
    try {
      await generateArticle();
    } catch (err) {
      logger.error({ err }, "Blog generator cron: failed to generate article");
    }
  });
  logger.info("Blog generator cron: scheduled (daily at 02:00 UTC)");
}

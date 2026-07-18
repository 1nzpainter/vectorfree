/**
 * Seeds the articles table with the hand-written starter articles on first run.
 * Skips any article whose slug already exists, so it is safe to run on every startup.
 */

import { db, articles } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "../lib/logger";

// Starter articles (manually written, high quality)
const SEED_ARTICLES = [
  {
    slug: "how-to-convert-png-to-svg",
    title: "How to Convert PNG to SVG Free Online (2025 Guide)",
    metaDescription:
      "Convert PNG images to SVG vector format for free in seconds. No software needed — upload your image, adjust settings, and download a clean SVG.",
    publishDate: "2025-03-15",
    updatedDate: "2025-06-10",
    excerpt:
      "Converting a PNG to SVG used to require expensive design software. Today you can do it in seconds, right in your browser.",
    sections: [
      {
        question: "What does converting PNG to SVG actually do?",
        answer:
          "A PNG is a raster image — a grid of colored pixels. An SVG is a vector file — a set of mathematical shapes (paths, curves, polygons) that can be drawn at any size without losing quality. Converting PNG to SVG means tracing the pixel edges of your image and describing them as paths. The result is a file that looks identical at 100px and at 10,000px because the browser recalculates the geometry at every size.",
      },
      {
        question: "How do I convert PNG to SVG for free online?",
        answer:
          "Upload your PNG on VectorFree. The tool automatically traces the image using a path-tracing algorithm (Potrace), which detects color regions and outlines them as Bézier curves. You can choose between Color, Grayscale, and Black & White palettes. Hit 'Vectorize Image' and download the resulting .svg file. The whole process takes under ten seconds for most images.",
      },
      {
        question: "What kinds of PNG images vectorize best?",
        answer:
          "Images with solid colors and clear edges convert best — logos, icons, clip art, illustrations, and simple diagrams. High-contrast black-and-white images produce the cleanest traces. Complex photographs with gradients and subtle color transitions are harder: the vectorizer will approximate them with many colored regions, but the result is artistic rather than photo-realistic.",
      },
      {
        question: "Will the SVG look exactly like the original PNG?",
        answer:
          "For simple images, the SVG will look nearly identical at normal viewing sizes. For complex images, there will be some approximation — the tracer simplifies curves to keep the file size manageable. You can increase Detail Level to 'Ultra' for a closer match at the cost of a larger, more complex SVG file.",
      },
      {
        question: "What file size can I expect the SVG to be?",
        answer:
          "A simple black-and-white logo that is 50 KB as PNG might become 5–20 KB as SVG. A complex color illustration at High detail might produce a larger SVG than the original PNG — because storing thousands of curved paths takes more bytes than storing raw pixel data. For logos and icons, SVG almost always wins on file size.",
      },
      {
        question: "How do I choose between Color, Grayscale, and Black & White modes?",
        answer:
          "Use Color for multi-color logos, illustrations, and artwork. Use Grayscale for photographs or artwork where you want multi-tone shading without full color complexity. Use Black & White for simple silhouettes, stamps, QR codes, and laser engraving designs where you only need outline paths.",
      },
      {
        question: "What does the Max Colors slider control?",
        answer:
          "Max Colors sets the number of distinct color layers the tracer produces. With 2 colors you get a bold, graphic look. With 16 or 32 you get much finer detail and closer fidelity to the original, at the cost of a more complex SVG. Start at 8 and adjust — increase if the result loses too much detail, decrease if you want a cleaner, simpler file.",
      },
      {
        question: "What is Path Smoothing and when should I enable it?",
        answer:
          "Path Smoothing applies a pre-blur to the image before tracing, which softens pixel-staircase edges so Potrace can fit long smooth Bézier arcs instead of short jagged segments. Enable it for logos and illustrations where you want clean, fluid curves. Disable it if you need sharp, pixel-accurate corners — for pixel art, technical diagrams, or QR codes.",
      },
    ],
    relatedSlugs: ["what-is-image-vectorization", "how-to-vectorize-a-logo"],
    status: "published" as const,
  },
  {
    slug: "what-is-image-vectorization",
    title: "What Is Image Vectorization? A Plain-English Explanation",
    metaDescription:
      "Image vectorization converts pixel-based raster images into scalable vector graphics. Learn how it works, when to use it, and what the results look like.",
    publishDate: "2025-04-02",
    excerpt:
      "Vectorization turns pixel grids into mathematical paths. Here is what that actually means, when it helps, and when it does not.",
    sections: [
      {
        question: "What is vectorization in the context of images?",
        answer:
          "Vectorization is the process of converting a raster image (made of pixels) into a vector image (made of mathematical shapes). Where a raster image stores 'pixel at row 14, column 27 is orange', a vector image stores 'draw a curve from point A to point B, fill it orange'. The result scales perfectly to any size because the computer recalculates the geometry rather than stretching pixels.",
      },
      {
        question: "How does auto-tracing work technically?",
        answer:
          "The most widely used algorithm is Potrace, developed by Peter Selinger. It works in three stages: first it converts the image to a high-contrast bitmap; then it traces the boundary between dark and light regions as a sequence of straight line segments; finally it fits Bézier curves to those segments, minimising the number of control points needed to reproduce the original shape to within a configurable tolerance.",
      },
      {
        question: "What types of images benefit most from vectorization?",
        answer:
          "Logos, icons, and brand marks benefit most — they have solid colors and sharp edges that trace cleanly. Clip art, hand-drawn illustrations, QR codes, and technical diagrams also vectorize well. Photographs with continuous tone and subtle color transitions are the hardest case: the tracer has to approximate gradients with many colored flat regions, which works artistically but not photo-realistically.",
      },
      {
        question: "What are the main uses for vectorized images?",
        answer:
          "The most common uses are: large-format printing (banners, signage) where pixel images would look blurry; laser cutting and vinyl cutting, where the machine follows vector paths directly; embroidery digitizing; web use where SVG scales across screen densities; and icon design where you need a single file that works at 16px and 512px.",
      },
      {
        question: "What are the limitations of automatic vectorization?",
        answer:
          "Auto-tracing is an approximation. It cannot reconstruct information that was never in the original image. Very low-resolution sources produce blocky, staircase-shaped paths. Photographs produce many small flat-colored regions rather than the smooth gradients in the original. And the tracer cannot distinguish 'intentional detail' from 'compression artifact' — JPEG artifacts get traced as real shapes.",
      },
      {
        question: "How is auto-tracing different from manual vectorization?",
        answer:
          "Manual vectorization means a human designer opens the raster image as a reference and draws paths on top using a pen tool in Illustrator or Inkscape. The result is cleaner, more intentional, and easier to edit — but it takes 30 minutes to several hours depending on complexity. Auto-tracing takes seconds and is good enough for most uses. Manual is worth it when the source is very low quality or the output needs precise editability.",
      },
      {
        question: "Is vectorization reversible?",
        answer:
          "Vectorization is not directly reversible. You can always export an SVG back to PNG by rendering it at a specific size, but you will lose any information the tracer discarded (gradients, photographic detail, transparency nuance). If you need to keep the original, always save it alongside the SVG.",
      },
      {
        question: "Can I edit the SVG after vectorizing?",
        answer:
          "Yes. SVGs are plain XML files you can open in any vector editor — Illustrator, Inkscape (free), Affinity Designer, or Figma. You can change colors, delete path groups, adjust curves, or combine shapes. The output from VectorFree is standard SVG with no proprietary extensions, so it opens correctly in all these tools.",
      },
    ],
    relatedSlugs: ["how-to-convert-png-to-svg", "how-to-vectorize-a-logo"],
    status: "published" as const,
  },
  {
    slug: "how-to-vectorize-a-logo",
    title: "How to Vectorize a Logo: Step-by-Step Guide",
    metaDescription:
      "Turn any raster logo into a clean, scalable SVG vector file. This guide covers preparation, settings, and common fixes for logo vectorization.",
    publishDate: "2025-04-20",
    excerpt:
      "Whether you have a PNG from a business card or a JPEG from a client, here is how to turn it into a clean, scalable SVG logo.",
    sections: [
      {
        question: "Why do logos need to be in vector format?",
        answer:
          "Logos appear at wildly different sizes — from a 16px favicon to a 3-metre billboard. A raster logo (PNG/JPEG) stored at 500×500px looks fine on a website but blurry when printed large or placed on a banner. A vector logo has no fixed size: it is described mathematically and rendered at any resolution without loss. Printers and sign-makers also prefer vector files because they can send precise cutting or printing instructions directly from the path data.",
      },
      {
        question: "What makes a good source image for logo vectorization?",
        answer:
          "The best source is a high-resolution PNG with a white or transparent background. Ideally at least 500px on the shortest side — more is better. Avoid JPEG logos where possible: JPEG compression adds colour noise around edges that the tracer picks up as shapes. If JPEG is all you have, increase the image size in an editor first, then use Black & White or a low Max Colors setting to reduce noise sensitivity.",
      },
      {
        question: "Should I remove the background before vectorizing?",
        answer:
          "For logos on a coloured background, yes — remove the background first. Transparent PNGs vectorize cleanly because the tracer ignores transparent pixels. If you cannot remove the background, use Black & White mode and set Detail Level to Medium or Low so the tracer does not pick up background colour variation as separate layers.",
      },
      {
        question: "Which color palette setting works best for logos?",
        answer:
          "For multi-colour logos: use Color mode with Max Colors set to the number of actual colours in the logo (not higher). A 4-colour logo works well at Max Colors 4 or 6. For single-colour or two-tone logos: use Black & White. Grayscale is rarely the right choice for logos — it adds grey tones that are usually not part of the intended design.",
      },
      {
        question: "What Detail Level should I use for logos?",
        answer:
          "Start with High. Ultra gives finer detail but significantly increases processing time and file complexity — for logos it rarely improves the visible result. Medium or Low simplify the paths, which can actually help if your source has noise or compression artifacts, since it forces the tracer to ignore small irregularities.",
      },
      {
        question: "How do I fix jagged or spiky paths on a curved logo?",
        answer:
          "Enable Path Smoothing — it applies a pre-blur that converts hard pixel-staircase edges into soft gradients, letting Potrace fit smooth Bézier curves instead of short staircase segments. If the result is still jagged, increase the smoothing slider toward the maximum. For severe cases, scale the source image up (using a nearest-neighbour resize tool) before vectorizing.",
      },
      {
        question: "How do I get the logo colours to match the brand exactly?",
        answer:
          "VectorFree's colour output is derived from the quantised colours in the source image, so it will approximate but may not exactly match Pantone or hex codes. After downloading the SVG, open it in Illustrator, Inkscape, or Figma, select each colour group, and replace the fill with the exact brand colour. This takes two minutes for a typical 4-colour logo.",
      },
      {
        question: "Can I vectorize a logo from a photo or scan?",
        answer:
          "Yes, but expect more cleanup work. Photographs and scans introduce perspective distortion, lighting variation, and background clutter. Crop tightly to the logo, convert to grayscale in a photo editor, boost contrast to make edges crisp, then vectorize in Black & White mode. You will likely need to clean up stray paths in a vector editor afterwards.",
      },
    ],
    relatedSlugs: [
      "how-to-convert-png-to-svg",
      "what-is-image-vectorization",
      "svg-vs-png-for-logos",
    ],
    status: "published" as const,
  },
  {
    slug: "svg-vs-png-for-logos",
    title: "SVG vs PNG for Logos: Which Format Should You Use?",
    metaDescription:
      "SVG and PNG both have a place in logo workflows. This guide explains the real differences and when each format is the right choice.",
    publishDate: "2025-05-10",
    excerpt:
      "SVG scales infinitely; PNG is universally compatible. Here is when each format is the right choice for your logo.",
    sections: [
      {
        question: "What is the core difference between SVG and PNG?",
        answer:
          "PNG (Portable Network Graphics) is a raster format — it stores your logo as a fixed grid of coloured pixels. SVG (Scalable Vector Graphics) stores it as mathematical paths and shapes. Resizing a PNG stretches those pixels, introducing blur. Resizing an SVG just recalculates the geometry, so it always renders sharply. PNG is a photograph of your logo; SVG is a recipe for drawing it.",
      },
      {
        question: "When should I use SVG for a logo?",
        answer:
          "Use SVG when: the logo appears in a web or app context where you control the rendering environment; you need it at multiple sizes (favicon, header, open-graph image) from one file; you want crisp rendering on high-DPI (Retina) screens without serving multiple image sizes; or you need an interactive or animated logo. SVG is also the format required by print bureaus, sign-makers, and embroidery services.",
      },
      {
        question: "When should I stick with PNG?",
        answer:
          "Use PNG when: you need to send the logo to someone who cannot open or process SVG (older software, certain content management systems, email clients); the logo has photographic complexity that does not vectorize cleanly; or the destination platform requires a raster format (some social media platforms, WhatsApp, iMessage thumbnails). PNG is also fine for web use when the logo is only ever shown at one fixed size.",
      },
      {
        question: "Does SVG load faster on websites?",
        answer:
          "For simple logos: yes — an SVG is often 5–20 KB while a comparable high-resolution PNG is 50–300 KB. The SVG also requires no srcset attribute to handle Retina screens, simplifying your HTML. For complex logos with many paths, an SVG can become larger than a PNG, in which case using a compressed PNG or WebP at 2× resolution may be faster.",
      },
      {
        question: "Can SVG be used in email and documents?",
        answer:
          "Not reliably. Most email clients (Outlook, Gmail on some platforms) do not render SVG. For email, use PNG. For Microsoft Office documents, use EMF or a high-resolution PNG. For Google Workspace and PDF, SVG works in some contexts but a vector PDF or high-resolution PNG is safer. Check the target application's format requirements before choosing.",
      },
      {
        question: "Is SVG better for SEO?",
        answer:
          "SVG has minor SEO benefits: smaller file size improves page speed scores, and SVG files can include descriptive title and desc elements that search engines can read. For logo files specifically the SEO difference is negligible — search engines index pages, not logos. Focus on page speed and alt text rather than format for SEO.",
      },
      {
        question: "Which format do printers prefer?",
        answer:
          "Commercial printers universally prefer vector formats: SVG, AI (Adobe Illustrator), or EPS. These let them output at any print resolution without interpolation. If you submit a PNG at 300 DPI it may be acceptable for small formats, but for banners, signage, or vehicle wraps, only vector files guarantee quality. Always supply both: SVG for the printer, PNG for digital contexts.",
      },
      {
        question: "Can I convert a PNG logo to SVG myself?",
        answer:
          "Yes — that is exactly what VectorFree does. Upload your PNG logo, choose Color or Black & White mode depending on the logo, set Max Colors to match the number of colours in the design, and download the SVG. For logos with clean, solid-colour design, the result is typically publication-quality with no manual cleanup needed.",
      },
    ],
    relatedSlugs: [
      "how-to-convert-png-to-svg",
      "how-to-vectorize-a-logo",
      "what-is-image-vectorization",
    ],
    status: "published" as const,
  },
];

export async function seedArticles(): Promise<void> {
  let seeded = 0;
  for (const article of SEED_ARTICLES) {
    try {
      // Check if slug already exists
      const existing = await db
        .select({ id: articles.id })
        .from(articles)
        .where(eq(articles.slug, article.slug));
      if (existing.length > 0) continue;

      await db.insert(articles).values(article);
      seeded++;
    } catch (err: any) {
      // Unique constraint violation = already seeded by a concurrent instance
      if (err?.code !== "23505") {
        logger.warn({ err, slug: article.slug }, "Article seed failed");
      }
    }
  }
  if (seeded > 0) {
    logger.info({ count: seeded }, "Blog: seeded starter articles");
  }
}

export interface ArticleSection {
  question: string;
  answer: string;
}

export interface Article {
  slug: string;
  title: string;
  metaDescription: string;
  publishDate: string; // ISO 8601
  updatedDate?: string; // ISO 8601 — set when the article is meaningfully revised
  excerpt: string;
  sections: ArticleSection[];
  relatedSlugs?: string[];
}

export const articles: Article[] = [
  {
    slug: 'how-to-convert-png-to-svg',
    title: 'How to Convert PNG to SVG Free Online (2025 Guide)',
    metaDescription:
      'Convert PNG images to SVG vector format for free in seconds. No software needed — upload your image, adjust settings, and download a clean SVG.',
    publishDate: '2025-03-15',
    updatedDate: '2025-06-10',
    excerpt:
      'Converting a PNG to SVG used to require expensive design software. Today you can do it in seconds, right in your browser. Here is exactly how.',
    relatedSlugs: ['what-is-image-vectorization', 'how-to-vectorize-a-logo', 'svg-vs-png-for-logos'],
    sections: [
      {
        question: 'What does converting PNG to SVG actually do?',
        answer:
          'A PNG is a raster image — a grid of colored pixels. An SVG is a vector file — a set of mathematical shapes (paths, curves, polygons) that can be drawn at any size without losing quality. Converting PNG to SVG means tracing the pixel edges of your image and describing them as paths. The result is a file that looks identical at 100px and at 10,000px because the browser recalculates the geometry at every size.',
      },
      {
        question: 'How do I convert PNG to SVG for free online?',
        answer:
          'Upload your PNG on this page. The tool automatically traces the image using a path-tracing algorithm (Potrace), which detects color regions and outlines them as Bézier curves. You can choose between Color, Grayscale, Posterized, and Black & White palettes. Hit "Vectorize Image" and download the resulting .svg file. The whole process takes under ten seconds for most images.',
      },
      {
        question: 'What kinds of PNG images vectorize best?',
        answer:
          'Images with solid colors and clear edges convert best — logos, icons, clip art, illustrations, and simple diagrams. High-contrast black-and-white images produce the cleanest traces. Complex photographs with gradients and subtle color transitions are harder: the vectorizer will approximate them with many colored regions, but the result is artistic rather than photo-realistic. For photos, the Posterized palette with a low color count (4–8 colors) gives a striking graphic-art look.',
      },
      {
        question: 'Will the SVG look exactly like the original PNG?',
        answer:
          'For simple images, the SVG will look nearly identical at normal viewing sizes. For complex images, there will be some approximation — the tracer simplifies curves to keep the file size manageable. You can increase Detail Level to "Ultra" for a closer match at the cost of a larger, more complex SVG file. The Path Smoothing slider lets you fine-tune how aggressively curves are simplified after tracing.',
      },
      {
        question: 'What file size can I expect the SVG to be?',
        answer:
          'A simple black-and-white logo that is 50 KB as PNG might become 5–20 KB as SVG. A complex color illustration at High detail might produce a larger SVG than the original PNG — because storing thousands of curved paths takes more bytes than storing the raw pixel data. For logos and icons, SVG almost always wins on file size. For detailed photographs, PNG or WebP remain the better choice.',
      },
      {
        question: 'Can I edit the SVG after downloading?',
        answer:
          'Yes. SVG is an open XML standard. You can open the file in Inkscape (free), Adobe Illustrator, Figma, or any text editor. In Inkscape or Illustrator you can click individual paths, recolor them, simplify them, or combine them into new shapes. This is one of the biggest advantages of vector format — you own fully editable artwork, not a flat image.',
      },
    ],
  },
  {
    slug: 'what-is-image-vectorization',
    title: 'What Is Image Vectorization? A Plain-English Explainer',
    metaDescription:
      'Image vectorization converts pixel-based raster images into scalable SVG paths. Learn how it works, what it is used for, and when you should (and should not) vectorize.',
    publishDate: '2025-03-20',
    excerpt:
      'Vectorization turns a photograph or PNG into a mathematically described graphic. Here is what that means in plain English and why designers care about it.',
    relatedSlugs: ['how-to-convert-png-to-svg', 'svg-vs-png-for-logos', 'color-vs-blackwhite-vectorization'],
    sections: [
      {
        question: 'What is a vector image?',
        answer:
          'A vector image is a graphic described by geometry — points, lines, curves, and filled shapes — rather than by pixels. The defining property is resolution independence: a vector graphic looks sharp at any size because the display device calculates how to draw it fresh each time. SVG (Scalable Vector Graphics) is the web standard for vector images; EPS and AI are older formats used in print workflows.',
      },
      {
        question: 'What does "vectorization" mean?',
        answer:
          'Vectorization (also called image tracing or raster-to-vector conversion) is the process of analyzing a pixel image and describing its shapes as vectors. The algorithm scans the image for color boundaries, fits curves to those boundaries, and outputs a list of paths. Popular tracing engines include Potrace (the open-source engine used by this tool) and autotrace. Adobe Illustrator\'s "Image Trace" feature is a commercial implementation of the same idea.',
      },
      {
        question: 'How does automatic vectorization work under the hood?',
        answer:
          'Most tracers work in stages: (1) threshold or separate the image into color layers, (2) trace the boundary of each color region as a chain of pixels, (3) fit cubic Bézier curves to those pixel chains using least-squares optimization, (4) output the resulting paths as SVG elements. The tracing quality depends heavily on how cleanly the color regions are separated. High-contrast images with solid fills trace cleanly; noisy photographs with subtle gradients produce jagged, over-complex paths.',
      },
      {
        question: 'What is vectorization used for?',
        answer:
          'Common use cases include: preparing logo artwork for print at large sizes (banners, signage, vehicle wraps), exporting icons for web use where SVG is preferred over PNG, preparing designs for laser cutters and CNC routers (which take SVG path data as cutting instructions), creating embroidery patterns, generating stencils for screen printing, and archiving artwork in a resolution-independent format.',
      },
      {
        question: 'What are the limits of automatic vectorization?',
        answer:
          'Automatic vectorization is not perfect. It works best on flat, simple artwork — logos, icons, cartoons. It struggles with: photographic detail and gradients, text in images (you get outlined letterforms, not editable text), very fine linework below a few pixels, and images with heavy noise or compression artifacts. For these, manual redrawing in Inkscape or Illustrator by a human designer will produce better results.',
      },
      {
        question: 'Is vectorization the same as AI upscaling?',
        answer:
          'No. AI upscaling (tools like Topaz Gigapixel or Stable Diffusion upscalers) uses machine learning to synthesize new pixel detail, making a raster image larger without becoming blurry. Vectorization is different: it changes the format entirely from raster to vector. AI upscaling gives you a bigger PNG; vectorization gives you an infinitely scalable SVG. Both solve the problem of "my image looks bad at large sizes" but in completely different ways.',
      },
    ],
  },
  {
    slug: 'svg-vs-png-for-logos',
    title: 'SVG vs PNG for Logos: Which Format Should You Use?',
    metaDescription:
      'Comparing SVG and PNG for logo design and use. SVG scales to any size without blurring; PNG is a pixel grid. See when each format wins and which to send your designer.',
    publishDate: '2025-03-25',
    excerpt:
      'The short answer: SVG for logos, PNG for photos. But the details matter. Here is when each format wins and how to convert between them.',
    relatedSlugs: ['how-to-convert-png-to-svg', 'svg-file-formats-explained', 'why-svg-is-smaller-than-png'],
    sections: [
      {
        question: 'What is the main difference between SVG and PNG?',
        answer:
          'PNG (Portable Network Graphics) is a raster format — it stores a fixed grid of pixels. Zoom in far enough and you see individual squares. SVG (Scalable Vector Graphics) is a vector format — it stores shapes as mathematical descriptions. No matter how far you zoom, the shapes are redrawn at perfect sharpness. For a logo that appears at 32px on a mobile screen and 3 meters wide on a trade-show banner, SVG handles both perfectly. A PNG logo must be exported at the largest size you will ever need.',
      },
      {
        question: 'Why do designers always ask for the SVG or EPS logo?',
        answer:
          'Designers need editable, infinitely scalable source artwork. When they receive a PNG, they are working with a photograph of a logo — a fixed-resolution snapshot. If they need it 10% bigger than the PNG was exported, it blurs. If they want to recolor one element, they are painting pixels. With an SVG, they can recolor paths, adjust sizing, extract individual elements, and apply effects — all non-destructively. EPS is the print-industry equivalent of SVG; both are vector formats.',
      },
      {
        question: 'Which format is smaller for a typical logo?',
        answer:
          'SVG almost always produces a smaller file for logos and icons because it stores shapes mathematically rather than mapping every pixel. A simple two-color logo might be 80 KB as a 500×500 PNG and 8 KB as an SVG — a 10× file size advantage. As logos become more complex (gradients, many colors, fine detail), the SVG file size grows. A very complex illustrated logo with dozens of colors and fine paths can exceed the equivalent PNG size, but this is uncommon for typical brand marks.',
      },
      {
        question: 'When should you use PNG instead of SVG?',
        answer:
          'Use PNG when: (1) the image has photographic content — gradients, shadows, textures — that cannot be cleanly described as paths; (2) you need broad compatibility with software or platforms that do not support SVG (some old email clients, certain document editors); (3) you are embedding the image in a context where SVG is not allowed, such as some social media profile photo uploaders or older CMS platforms.',
      },
      {
        question: 'Can I use SVG on a website?',
        answer:
          'Yes. SVG has had universal browser support since around 2013. You can embed SVGs as <img> tags, as CSS background images, or inline in HTML for maximum control (inline SVGs let you style elements with CSS and animate them with JavaScript). For website logos and icons, SVG is the recommended format: smaller file sizes, perfect sharpness on retina screens, and easy theming via CSS.',
      },
      {
        question: 'How do I convert my PNG logo to SVG?',
        answer:
          'Use this vectorizer: upload your PNG logo, choose "B&W" palette for a simple one-color logo or "Color" for a multi-color mark, set Detail Level to "High" or "Ultra", and download the SVG. For best results, start with the highest-resolution PNG you have — 500px wide or larger. If the automatic trace is not clean enough (for very complex logos), the gold standard is manual redraw by a designer in Inkscape or Adobe Illustrator.',
      },
    ],
  },
  {
    slug: 'how-to-vectorize-a-logo',
    title: 'How to Vectorize a Logo: Step-by-Step Guide',
    metaDescription:
      'Turn your raster logo PNG into a clean, scalable SVG vector in three steps. Works for print, web, embroidery, and laser cutting use cases.',
    publishDate: '2025-04-01',
    excerpt:
      'Vectorizing a logo takes three steps: prepare the source image, run it through a tracer, then clean up the result. Here is the full process.',
    relatedSlugs: ['svg-vs-png-for-logos', 'how-to-convert-png-to-svg', 'use-svg-in-canva-figma'],
    sections: [
      {
        question: 'Why do logos need to be vectorized?',
        answer:
          'Every professional use of a logo — printed on a business card, embroidered on a shirt, cut into a vinyl sticker, scaled up for a trade show banner — requires a vector file. Printers, embroidery machines, and vinyl cutters take SVG or EPS as their input; they cannot work with a pixelated PNG. Vectorizing converts your flat PNG into fully editable, infinitely scalable artwork that these tools and services accept.',
      },
      {
        question: 'Step 1: Prepare your source image',
        answer:
          'Start with the cleanest, highest-resolution PNG you have. Ideal source characteristics: solid background (preferably white or transparent), no JPEG compression artifacts, high contrast between the logo and background, no soft shadows or glows. If your source has a colored background, remove it first using a background-remover tool so the tracer only traces the logo artwork itself. Larger source images (500px+ wide) trace more accurately than thumbnails.',
      },
      {
        question: 'Step 2: Run it through the vectorizer',
        answer:
          'Upload the prepared PNG to this tool. For a typical logo: choose "Color" palette to preserve all colors, or "B&W" for a single-color outline trace. Set Detail Level to "High" (or "Ultra" for very intricate logos — note this creates more complex files). Keep Path Smoothing on to get clean curves instead of jagged pixel outlines. Hit "Vectorize Image" and review the result in the side-by-side preview. If the trace looks off, try adjusting the Detail Level or switching palette modes.',
      },
      {
        question: 'Step 3: Review and clean up',
        answer:
          'Download the SVG and open it in Inkscape (free) or Adobe Illustrator. Common cleanup tasks: (1) delete any stray tiny paths the tracer created around noise; (2) simplify paths — most tracers over-describe curves; Object > Path > Simplify in Illustrator or Path > Simplify in Inkscape removes unnecessary anchor points; (3) ungroup the traced paths and recolor individual elements to match your brand colors exactly (the tracer approximates, not always perfectly); (4) delete the background rectangle if the tracer included one.',
      },
      {
        question: 'What if the automatic trace looks bad?',
        answer:
          'Automatic tracing has limits. For logos with: very fine detail (a thin serif font, a hairline border), complex gradients, overlapping semi-transparent shapes, or heavy JPEG artifacts — the trace will be imperfect. In these cases, manual redraw is the professional answer. A skilled Illustrator or Inkscape user can manually redraw a logo in 30 minutes to an hour, producing a cleaner result than any automatic tracer. Freelancer platforms like Upwork and Fiverr have many vector artists who offer logo redraw services for $20–$100.',
      },
      {
        question: 'Which file format should I save the final logo in?',
        answer:
          'Save the SVG for web and screen use. Export an EPS or PDF from Illustrator for print production workflows. For embroidery, your embroidery software will import SVG or EPS and convert the paths to stitch data. For laser cutting, the laser cutter software (LightBurn, RDWorks) accepts SVG directly. For vinyl cutting, Cricut Design Space and Silhouette Studio both import SVG. Keep the editable SVG as your master file and export format-specific versions as needed.',
      },
    ],
  },
  {
    slug: 'best-free-online-vectorizer',
    title: 'Best Free Online Image Vectorizers in 2025',
    metaDescription:
      'A no-fluff comparison of free online PNG to SVG converters. What to look for, what common tools get wrong, and what makes a vectorizer actually useful.',
    publishDate: '2025-04-08',
    excerpt:
      'There are dozens of free online vectorizers. Most do the same thing with minor differences. Here is what actually separates them.',
    relatedSlugs: ['what-is-image-vectorization', 'how-to-convert-png-to-svg', 'color-vs-blackwhite-vectorization'],
    sections: [
      {
        question: 'What should a free online vectorizer actually do well?',
        answer:
          'The core job is accurate path tracing — detecting color regions and fitting smooth Bézier curves to their boundaries. Beyond that, a good tool gives you control over the key variables: number of colors, detail/smoothing level, and output quality. It should process images quickly (under 10 seconds for typical files), support all common input formats (PNG, JPG, GIF, WebP), and produce a clean SVG without unnecessary cruft like base64-encoded raster fallbacks embedded inside the SVG.',
      },
      {
        question: 'What tracing engine do most free vectorizers use?',
        answer:
          'The majority of free open-source vectorizers are built on Potrace, a well-maintained C library written by Peter Selinger that traces bitmaps into smooth curves. This tool uses Potrace under the hood. Commercial tools (Adobe Illustrator\'s Image Trace, CorelDRAW\'s PowerTRACE) use proprietary engines that may handle color separation differently, but for black-and-white tracing the quality is often comparable to a well-tuned Potrace implementation.',
      },
      {
        question: 'What do most free online vectorizers get wrong?',
        answer:
          'Common problems: (1) no control over tracing parameters — you get one result and cannot adjust; (2) slow server-side processing with long queues; (3) file size limits that reject anything over 1 MB; (4) output SVGs that embed a PNG as a base64 image rather than actual vector paths (a fake vectorization); (5) login walls before you can download. A genuinely useful free tool gives you real vector paths, adjustable parameters, and lets you download without signing up.',
      },
      {
        question: 'Does this vectorizer do server-side or client-side processing?',
        answer:
          'This tool processes images on the server using a Node.js Potrace binding, with parallel per-color tracing for multi-color images. Server-side processing lets the tool handle large files and complex color separation without taxing your device. The tradeoff is a network round-trip, but on a good connection results return in two to five seconds for typical images.',
      },
      {
        question: 'Is there a limit on file size or image dimensions?',
        answer:
          'For color mode, source images are capped at 512px on their longest edge to keep color-separation processing fast; larger images are downsampled before tracing. For black-and-white tracing, larger inputs are supported. Very large images (over 5 MB) may time out. For best results, export your source PNG at 500–1000px before uploading — this is well above the resolution any tracer needs to produce a quality SVG.',
      },
      {
        question: 'When is a paid vectorizer worth it?',
        answer:
          'For high-volume professional work — a design agency vectorizing dozens of logos a week, or a print shop processing batch uploads — a paid API like Vectorizer.AI or a desktop tool like Illustrator may offer better automation and higher accuracy. For occasional personal or small-business use, free browser-based tools handle the vast majority of real-world needs.',
      },
    ],
  },
  {
    slug: 'why-svg-is-smaller-than-png',
    title: 'Why SVG Files Are Smaller Than PNG for Icons and Logos',
    metaDescription:
      'SVG stores shapes as math equations, not pixels — making it dramatically smaller for logos and icons. Here is why, with real file size examples.',
    publishDate: '2025-04-15',
    excerpt:
      'A simple logo can be 80 KB as a PNG and 6 KB as an SVG. Understanding why helps you choose the right format every time.',
    relatedSlugs: ['svg-vs-png-for-logos', 'svg-file-formats-explained', 'use-svg-in-canva-figma'],
    sections: [
      {
        question: 'How does PNG store image data?',
        answer:
          'PNG stores a rectangular grid of pixels, each with a color value. A 500×500 pixel image has 250,000 pixels. Even with PNG\'s lossless compression, storing the color of each pixel requires significant space. Solid color regions compress well (PNG uses DEFLATE compression), but the overhead grows with image size — a 2000×2000 logo PNG is four times the file size of the 1000×1000 version, even if it shows exactly the same shapes.',
      },
      {
        question: 'How does SVG store image data?',
        answer:
          'SVG stores shapes as text commands in XML: "draw a path starting at (10,10), curve to (50,30), curve to (90,10), fill with #6366F1." A circle is stored as a center point and a radius. A rectangle is stored as position and dimensions. The entire visual description might be a few hundred lines of text regardless of what "size" the graphic renders at — because the size is computed when drawing, not stored. This is why an SVG icon file is 2 KB and looks perfect on a 32px phone icon and a 512px app store graphic.',
      },
      {
        question: 'At what point does SVG become larger than PNG?',
        answer:
          'SVG loses its size advantage when the graphic has very many small complex shapes — a landscape illustration with hundreds of trees, a detailed map, a photograph-style image with gradients and textures. Each additional path node adds bytes. A photographic image traced to SVG can easily produce a 2 MB file that contains less visual information than a 200 KB JPEG. For anything with more than ~50–100 distinct color regions and complex curves, raster formats win on file size.',
      },
      {
        question: 'Does SVG compression help?',
        answer:
          'Yes. SVG is plain text (XML), so it compresses extremely well with gzip or Brotli. Web servers typically serve SVG with gzip compression enabled, which can reduce SVG file size by 60–80%. An SVG that is 20 KB uncompressed may transfer as 5 KB over the network. PNG already uses DEFLATE compression internally, so it gets less benefit from additional transfer compression. This gives SVG another practical advantage for web delivery.',
      },
      {
        question: 'Should I use SVG or PNG for favicons?',
        answer:
          'Modern browsers (Chrome, Firefox, Safari) all support SVG favicons. An SVG favicon scales perfectly on any display density — including the extremely high-DPI displays in modern MacBooks and phones — from a single small file. The traditional approach of serving multiple PNG favicons at 16px, 32px, 48px, 192px, and 512px sizes is unnecessary with an SVG favicon. Add <link rel="icon" type="image/svg+xml" href="/favicon.svg"> to your HTML and you are done.',
      },
    ],
  },
  {
    slug: 'how-to-make-svg-from-photo',
    title: 'How to Turn a Photo Into an SVG Vector (2025)',
    metaDescription:
      'Turn any photo into a stylized SVG vector using color vectorization. Ideal for creating artwork, stencils, portraits, and graphic design projects.',
    publishDate: '2025-04-22',
    excerpt:
      'You cannot perfectly vectorize a photograph, but you can create stunning stylized artwork from one. Here is the approach that actually works.',
    relatedSlugs: ['what-is-image-vectorization', 'color-vs-blackwhite-vectorization', 'how-to-convert-png-to-svg'],
    sections: [
      {
        question: 'Can you vectorize a photograph accurately?',
        answer:
          'Not with full photographic fidelity. Photographs contain millions of slightly different color values, subtle gradients, and noise that cannot be efficiently described as a small number of vector paths. A vectorized photograph will always be an artistic approximation — the tracer must decide where to draw edges between colors, and many edges in a photo are gradual, not sharp. Embrace this: vectorized photos can look like striking pop-art or stencil prints, which is often exactly the creative effect people want.',
      },
      {
        question: 'What kind of photos work best for vectorization?',
        answer:
          'High-contrast photos with clear subject separation work best. Portraits with a plain background, silhouettes against a bright sky, product photography on white, bold graphic designs. The tracer needs clear edges to trace. A photo of a person standing in front of a cluttered background will produce a chaotic result; the same photo with the background removed and replaced with white will trace beautifully into a clean portrait illustration.',
      },
      {
        question: 'How do I prepare a photo for vectorization?',
        answer:
          'Three preparation steps make a dramatic difference: (1) Remove the background — use a background-remover app to isolate your subject against white or transparent. (2) Increase contrast — in any photo editor, push contrast up and reduce mid-tones to make color regions more distinct. (3) Reduce detail — consider applying a slight oil-paint or posterize filter in your photo editor to group similar colors before tracing. These steps help the tracer find meaningful edges rather than noise.',
      },
      {
        question: 'What palette setting should I use for a photo?',
        answer:
          'For a stylized illustration look: choose "Color" palette with 4–8 colors. This produces a bold, graphic-print aesthetic — similar to screen-print posters or OBEY-style street art. For a stencil or stamp effect: choose "B&W" or "Posterized" with 2–3 shades. More colors produce a more photo-realistic result but a much larger, more complex SVG file. Start with 6 colors and adjust up or down based on the preview.',
      },
      {
        question: 'What can I do with a vectorized photo?',
        answer:
          'Creative uses include: custom t-shirt designs for screen printing, vinyl sticker artwork, hand-painted canvas references, laser-etched portraits, stencils for spray-painting, custom embroidery patches, and graphic design projects where you want an illustration style rather than a photo. SVG format also makes it easy to recolor the illustration in any design tool — you can turn a portrait into any color scheme by selecting and recoloring the individual path layers.',
      },
      {
        question: 'Is vectorized photo art copyright-free?',
        answer:
          'Vectorizing a photo does not change its copyright status. If you took the photo, you own the copyright to the vectorized version. If you vectorize someone else\'s photograph, you are creating a derivative work — you need the original photographer\'s permission, or the photo must be in the public domain or licensed under Creative Commons. For commercial use (t-shirts, prints for sale), always verify the original image license before creating merchandise.',
      },
    ],
  },
  {
    slug: 'svg-file-formats-explained',
    title: 'SVG File Format Explained: What It Is and How to Open It',
    metaDescription:
      'SVG is an open XML-based vector image format supported by all modern browsers and design tools. Learn what SVG is, how to create it, view it, and edit it.',
    publishDate: '2025-04-29',
    excerpt:
      'SVG is both an image format and a markup language. Understanding what is inside an SVG file gives you real creative control.',
    relatedSlugs: ['svg-vs-png-for-logos', 'why-svg-is-smaller-than-png', 'use-svg-in-canva-figma'],
    sections: [
      {
        question: 'What is an SVG file?',
        answer:
          'SVG stands for Scalable Vector Graphics. An SVG file is an XML text document that describes two-dimensional graphics using elements like <path>, <circle>, <rect>, <polygon>, and <text>. Because it is plain text, you can open an SVG file in any text editor and read (and edit) its contents. Every major web browser renders SVG natively; every professional design tool can open, export, and edit SVG files. It became a W3C standard in 2001 and is now the de-facto web vector format.',
      },
      {
        question: 'What does the inside of an SVG file look like?',
        answer:
          'A simple circle SVG looks like this: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#6366F1"/></svg>. A vectorized logo might contain dozens or hundreds of <path> elements, each with a "d" attribute that encodes a series of move, line, and curve commands. You can read the specification at w3.org/TR/SVG2/ to understand every element and attribute.',
      },
      {
        question: 'How do I open an SVG file?',
        answer:
          'To view: open it in any modern web browser (Chrome, Firefox, Safari, Edge) by dragging it into the browser window. To edit as a graphic: open it in Inkscape (free, cross-platform), Adobe Illustrator, Affinity Designer, or Figma. To edit as code: open it in VS Code, Sublime Text, or any text editor. To use on a website: reference it with an <img> tag, a CSS background-image, or paste the SVG XML directly into your HTML.',
      },
      {
        question: 'What is the difference between SVG and EPS?',
        answer:
          'Both are vector formats. SVG is the open web standard — it works natively in browsers and is based on XML with CSS styling. EPS (Encapsulated PostScript) is an older Adobe/print-industry format based on PostScript — it is not natively supported in browsers and requires Illustrator, CorelDRAW, or a PostScript interpreter to open. For modern digital-first workflows, SVG is preferred. For legacy print production workflows (commercial printers who have been operating for decades), EPS is still common.',
      },
      {
        question: 'Can SVG files contain animations?',
        answer:
          'Yes. SVG supports two types of animation: CSS animations (using keyframes and transitions on SVG properties) and SMIL animations (SVG\'s own animation elements, now somewhat deprecated). JavaScript libraries like GSAP and Anime.js can also animate SVG paths and properties. Animated SVGs are widely used for loading spinners, icon microinteractions, and data visualization transitions on the web.',
      },
      {
        question: 'Why do some SVGs look wrong when I open them?',
        answer:
          'Common issues: (1) Missing viewBox attribute — without a viewBox, the SVG may not scale correctly; (2) External font dependencies — text in SVG may reference fonts that are not available on your system; (3) CSS styles that reference external stylesheets; (4) Absolute pixel dimensions that make the SVG appear at the wrong size. When downloading vectorized SVGs from this tool, all shapes are rendered as paths with inline fill colors — no external dependencies — so they should display consistently everywhere.',
      },
    ],
  },
  {
    slug: 'use-svg-in-canva-figma',
    title: 'How to Use SVG Files in Canva, Figma, Illustrator & More',
    metaDescription:
      'Step-by-step instructions for importing and editing SVG files in Canva, Figma, Adobe Illustrator, Inkscape, and other popular design tools.',
    publishDate: '2025-05-06',
    excerpt:
      'You have your SVG — now how do you actually use it in the tools you already have? Here is a guide for the most popular design platforms.',
    relatedSlugs: ['svg-file-formats-explained', 'how-to-vectorize-a-logo', 'svg-vs-png-for-logos'],
    sections: [
      {
        question: 'How do I use an SVG in Canva?',
        answer:
          'In Canva, click "Uploads" in the left sidebar, then "Upload files" and select your SVG. Once uploaded, drag it onto your canvas. Canva treats uploaded SVGs as flat images — you can resize, rotate, and flip them, but you cannot recolor individual paths or access the underlying vector structure. For full vector editing in Canva, you would need to use Canva\'s own shape tools. If you need to recolor logo paths, do it in Figma or Inkscape first, then re-export and upload.',
      },
      {
        question: 'How do I use an SVG in Figma?',
        answer:
          'In Figma, you can import SVG in two ways: drag the SVG file directly onto the canvas (Figma preserves the full vector structure, importing each path as a Figma vector node), or copy the SVG XML code and paste it with Cmd/Ctrl+V (Figma\'s paste interprets SVG XML). After importing, double-click to enter the group and select individual paths to recolor them. Figma\'s SVG support is excellent — it handles even complex traced SVGs with many paths cleanly.',
      },
      {
        question: 'How do I open and edit an SVG in Adobe Illustrator?',
        answer:
          'In Illustrator, go to File > Open and select your SVG file. Illustrator opens it on a new artboard, preserving all paths. The traced SVG may initially appear as a group — Object > Ungroup (Shift+Cmd/Ctrl+G) to access individual paths. Use the Selection tool (V) to click paths and recolor them via the fill/stroke palette. For complex traces, use Object > Path > Simplify to reduce anchor point count and clean up the curves.',
      },
      {
        question: 'How do I use an SVG in Inkscape?',
        answer:
          'Inkscape is a free, open-source vector editor and the most powerful free option for SVG editing. Open the SVG with File > Open. If paths are grouped, use Object > Ungroup to access individuals. The Node editor tool (N) lets you directly drag anchor points and adjust curve handles — very useful for cleaning up traced paths. Inkscape can also re-export to SVG (optimized via "Plain SVG" export), PDF, EPS, and PNG.',
      },
      {
        question: 'How do I use SVG in CSS as a background image?',
        answer:
          'Reference the SVG file in your CSS like any image: background-image: url("/assets/logo.svg"). SVGs referenced this way are rasterized by the browser and cannot be styled with CSS. For CSS-styleable SVGs, inline them in the HTML: paste the SVG XML directly into your markup and target the paths with CSS selectors. Alternatively, use an <img> tag for display and a separate inline SVG (hidden) that you reference with a <use> element.',
      },
      {
        question: 'Can I use SVG files in Microsoft Office?',
        answer:
          'Yes, with some caveats. Microsoft 365 apps (Word, PowerPoint, Excel) version 2016 and later support SVG import via Insert > Pictures. The SVG is rendered as a vector object that scales cleanly. Some complex SVGs with advanced CSS or filters may not render correctly. For Office documents, vectorized logos and simple illustrations generally work well; very complex SVGs may need to be simplified or exported as high-resolution PNG as a fallback.',
      },
    ],
  },
  {
    slug: 'color-vs-blackwhite-vectorization',
    title: 'Color vs Black & White Vectorization: When to Use Each',
    metaDescription:
      'Choosing between color and B&W vectorization affects file size, trace accuracy, and the best use case for the resulting SVG. Here is how to decide.',
    publishDate: '2025-05-13',
    excerpt:
      'The right palette mode makes a huge difference to your output. B&W gives the cleanest traces; color gives the fullest fidelity. Here is when to use each.',
    relatedSlugs: ['what-is-image-vectorization', 'how-to-convert-png-to-svg', 'how-to-make-svg-from-photo'],
    sections: [
      {
        question: 'What is the difference between color and B&W vectorization?',
        answer:
          'Black & white vectorization converts the image to a single-threshold bitmap first — every pixel is either fully black or fully white — then traces the boundary between those two zones as a single set of paths. The result is a single-color outlined shape. Color vectorization separates the image into multiple color layers (e.g., 8 distinct colors), traces each layer separately, and stacks the resulting paths to reconstruct the original color arrangement. Color traces are more complex files with more paths.',
      },
      {
        question: 'When should I use black & white vectorization?',
        answer:
          'Use B&W for: simple logos that are already one-color or where you want a flat silhouette, stamps and stencils (which are inherently black-on-white or white-on-black), laser engraving designs (lasers burn one color, so only the outline path matters), QR codes and barcodes, and any artwork where you want the cleanest possible paths with minimum file complexity. B&W traces are faster to process and produce the smallest SVG files.',
      },
      {
        question: 'When should I use color vectorization?',
        answer:
          'Use color for: multi-color logos and brand marks, illustrated artwork you want to preserve with its full palette, photo-to-illustration conversions where you want stylized color blocking, designs for color screen printing or vinyl cutting where each color is a separate layer, and embroidery designs where thread colors must be planned. More colors in the input give more visual fidelity; fewer colors give a bolder, more graphic result.',
      },
      {
        question: 'What is posterized vectorization?',
        answer:
          'Posterized mode uses the Potrace "posterizer" function, which is specifically designed for converting color images to a multi-layer vector. It divides the image\'s luminance range into steps and traces each step as a filled layer — similar to how screen-printed posters are separated into a small number of solid ink colors. The result is a stylized, high-contrast illustration that looks like a limited-palette risograph or screen print.',
      },
      {
        question: 'How does the color count setting affect the output?',
        answer:
          'The Max Colors slider sets the maximum number of distinct color layers in the trace. With 2 colors, you get a bold, graphic look — the tool selects the two most visually dominant colors and traces them. With 16 or 32 colors, you get much finer detail and closer fidelity to the original, at the cost of a more complex, larger SVG. Start at 8 colors and adjust: increase if the result loses too much detail, decrease if the file becomes unwieldy or you want a more graphic aesthetic.',
      },
      {
        question: 'Does grayscale vectorization differ from black & white?',
        answer:
          'Yes. Grayscale mode converts the image to grayscale first, then applies color vectorization — the "colors" are shades of gray. This gives you multi-tone traced output (e.g., 8 shades of gray stacked as layers) that captures lighting and shadow information from the original image, without the full color complexity. It is useful for portraits and photographs where you want a realistic grayscale illustration rather than a flat silhouette.',
      },
    ],
  },
];

export function getArticleBySlug(slug: string): Article | undefined {
  return articles.find((a) => a.slug === slug);
}

export function getRelatedArticles(article: Article): Article[] {
  return (article.relatedSlugs ?? [])
    .map((slug) => getArticleBySlug(slug))
    .filter((a): a is Article => a !== undefined)
    .slice(0, 3);
}

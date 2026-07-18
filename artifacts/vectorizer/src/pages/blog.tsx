import { Link } from 'wouter';
import { ArrowRight, BookOpen } from 'lucide-react';
import { useArticles } from '@/hooks/useArticles';
import { Seo } from '@/components/seo';

const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined) ?? 'https://vector.free';
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

export function BlogPage() {
  const { articles, loading } = useArticles();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: 'VectorFree Blog',
    description: 'Guides, tips, and explainers about SVG, image vectorization, and vector graphics for designers and developers.',
    url: `${SITE_URL}/blog`,
    publisher: { '@type': 'Organization', name: 'VectorFree', url: SITE_URL },
    blogPost: articles.map((a) => ({
      '@type': 'BlogPosting',
      headline: a.title,
      description: a.metaDescription,
      url: `${SITE_URL}/blog/${a.slug}`,
      datePublished: a.publishDate,
    })),
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-background text-foreground">
      <Seo
        title="Blog — SVG, Vectorization & Image Conversion Guides"
        description="Practical guides on converting images to SVG, vectorizing logos, understanding vector formats, and getting the most out of your graphic design workflow."
        canonical={`${SITE_URL}/blog`}
        jsonLd={jsonLd}
      />

      {/* Header */}
      <header className="sticky top-0 z-50 w-full border-b border-border/40 bg-background/90 backdrop-blur-sm">
        <div className="flex h-14 items-center justify-between px-4 md:px-8 max-w-5xl mx-auto w-full">
          <Link href={`${BASE}/`} className="flex items-center gap-2.5 hover:opacity-80 transition-opacity">
            <img src="/logo.svg" alt="" className="w-7 h-7" />
            <span className="font-semibold text-foreground">VectorFree</span>
          </Link>
          <Link href={`${BASE}/`} className="text-sm text-muted-foreground hover:text-foreground transition-colors">
            ← Back to app
          </Link>
        </div>
      </header>

      {/* Hero */}
      <section className="w-full max-w-3xl mx-auto px-4 md:px-8 pt-16 pb-10">
        <div className="flex items-center gap-2 text-primary mb-4">
          <BookOpen className="w-5 h-5" />
          <span className="text-sm font-medium uppercase tracking-wider">Learn</span>
        </div>
        <h1 className="text-4xl font-bold tracking-tight mb-4">SVG & Vectorization Guides</h1>
        <p className="text-lg text-muted-foreground max-w-2xl">
          Practical answers to the most common questions about converting images to SVG,
          working with vector files, and getting clean results every time.
        </p>
      </section>

      {/* Article grid */}
      <main className="w-full max-w-3xl mx-auto px-4 md:px-8 pb-20 flex-1">
        {loading ? (
          <div className="grid gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-card border border-border rounded-xl p-6 animate-pulse">
                <div className="h-3 bg-muted rounded w-24 mb-3" />
                <div className="h-5 bg-muted rounded w-3/4 mb-3" />
                <div className="h-4 bg-muted rounded w-full mb-1" />
                <div className="h-4 bg-muted rounded w-2/3" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid gap-6">
            {articles.map((article) => (
              <article
                key={article.slug}
                className="group bg-card border border-border rounded-xl p-6 hover:border-primary/40 hover:bg-card/80 transition-all"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <time dateTime={article.publishDate} className="text-xs text-muted-foreground mb-2 block">
                      {new Date(article.publishDate).toLocaleDateString('en-US', {
                        year: 'numeric', month: 'long', day: 'numeric',
                      })}
                    </time>
                    <h2 className="text-lg font-semibold text-foreground mb-2 group-hover:text-primary transition-colors">
                      <Link href={`${BASE}/blog/${article.slug}`}>{article.title}</Link>
                    </h2>
                    <p className="text-sm text-muted-foreground line-clamp-2">{article.excerpt}</p>
                  </div>
                  <Link
                    href={`${BASE}/blog/${article.slug}`}
                    className="shrink-0 p-2 rounded-lg text-muted-foreground group-hover:text-primary group-hover:bg-primary/10 transition-all"
                    aria-label={`Read ${article.title}`}
                  >
                    <ArrowRight className="w-5 h-5" />
                  </Link>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {article.sections.slice(0, 3).map((s, i) => (
                    <span
                      key={i}
                      className="text-xs px-2.5 py-1 bg-muted/50 text-muted-foreground rounded-full truncate max-w-[260px]"
                    >
                      {s.question.replace(/\?$/, '')}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="w-full border-t border-border/40 py-8 mt-auto">
        <div className="max-w-3xl mx-auto px-4 md:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted-foreground">
          <span>© {new Date().getFullYear()} VectorFree. Free online image to SVG converter.</span>
          <div className="flex gap-6">
            <Link href={`${BASE}/`} className="hover:text-foreground transition-colors">App</Link>
            <Link href={`${BASE}/blog`} className="hover:text-foreground transition-colors">Blog</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

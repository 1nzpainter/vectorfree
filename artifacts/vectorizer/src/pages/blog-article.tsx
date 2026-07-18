import { Link, useParams } from 'wouter';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useArticle, useArticles, getRelatedArticles } from '@/hooks/useArticles';
import { Seo } from '@/components/seo';

const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined) ?? 'https://vector.free';
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

export function BlogArticlePage() {
  const { slug } = useParams<{ slug: string }>();
  const { article, loading, error } = useArticle(slug ?? '');
  const { articles } = useArticles();

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-background text-foreground">
        <header className="sticky top-0 z-50 w-full border-b border-border/40 bg-background/90 backdrop-blur-sm">
          <div className="flex h-14 items-center justify-between px-4 md:px-8 max-w-3xl mx-auto w-full">
            <Link href={`${BASE}/`} className="flex items-center gap-2.5 hover:opacity-80 transition-opacity">
              <img src="/logo.svg" alt="" className="w-7 h-7" />
              <span className="font-semibold text-foreground">VectorFree</span>
            </Link>
          </div>
        </header>
        <main className="w-full max-w-3xl mx-auto px-4 md:px-8 py-12 flex-1 animate-pulse">
          <div className="h-4 bg-muted rounded w-32 mb-6" />
          <div className="h-8 bg-muted rounded w-3/4 mb-4" />
          <div className="h-5 bg-muted rounded w-full mb-2" />
          <div className="h-5 bg-muted rounded w-5/6 mb-10" />
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="mb-10">
              <div className="h-6 bg-muted rounded w-2/3 mb-3" />
              <div className="space-y-2">
                <div className="h-4 bg-muted rounded w-full" />
                <div className="h-4 bg-muted rounded w-5/6" />
                <div className="h-4 bg-muted rounded w-4/5" />
              </div>
            </div>
          ))}
        </main>
      </div>
    );
  }

  if (error?.includes('not_found') || !article) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-background text-foreground">
        <Seo title="Article Not Found" noindex />
        <h1 className="text-2xl font-bold mb-4">Article not found</h1>
        <Link href={`${BASE}/blog`} className="text-primary hover:underline">← Back to blog</Link>
      </div>
    );
  }

  const related = getRelatedArticles(article, articles);
  const canonicalUrl = `${SITE_URL}/blog/${article.slug}`;

  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.metaDescription,
    url: canonicalUrl,
    datePublished: article.publishDate,
    dateModified: article.updatedDate ?? article.publishDate,
    author: { '@type': 'Organization', name: 'VectorFree', url: SITE_URL },
    publisher: { '@type': 'Organization', name: 'VectorFree', url: SITE_URL },
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
  };

  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: article.sections.map((s) => ({
      '@type': 'Question',
      name: s.question,
      acceptedAnswer: { '@type': 'Answer', text: s.answer },
    })),
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-background text-foreground">
      <Seo
        title={article.title}
        description={article.metaDescription}
        canonical={canonicalUrl}
        type="article"
        publishedTime={article.publishDate}
        jsonLd={[articleLd, faqLd]}
      />

      {/* Header */}
      <header className="sticky top-0 z-50 w-full border-b border-border/40 bg-background/90 backdrop-blur-sm">
        <div className="flex h-14 items-center justify-between px-4 md:px-8 max-w-3xl mx-auto w-full">
          <Link href={`${BASE}/`} className="flex items-center gap-2.5 hover:opacity-80 transition-opacity">
            <img src="/logo.svg" alt="" className="w-7 h-7" />
            <span className="font-semibold text-foreground">VectorFree</span>
          </Link>
          <Link href={`${BASE}/blog`} className="text-sm text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1">
            <ArrowLeft className="w-3.5 h-3.5" />
            All articles
          </Link>
        </div>
      </header>

      {/* Article */}
      <main className="w-full max-w-3xl mx-auto px-4 md:px-8 py-12 flex-1">
        <div className="mb-8">
          <Link href={`${BASE}/blog`} className="text-xs text-primary font-medium uppercase tracking-wider mb-4 block hover:underline">
            VectorFree Blog
          </Link>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight mb-4 text-foreground">{article.title}</h1>
          <p className="text-lg text-muted-foreground mb-6">{article.excerpt}</p>
          <div className="flex items-center gap-4 text-sm text-muted-foreground border-b border-border pb-6">
            <time dateTime={article.publishDate}>
              {new Date(article.publishDate).toLocaleDateString('en-US', {
                year: 'numeric', month: 'long', day: 'numeric',
              })}
            </time>
            <span>·</span>
            <span>{article.sections.length * 2} min read</span>
          </div>
        </div>

        {/* CTA */}
        <div className="mb-10 p-5 bg-primary/5 border border-primary/20 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-sm text-foreground">Ready to convert your image?</p>
            <p className="text-sm text-muted-foreground">Free online vectorizer — no download needed.</p>
          </div>
          <Link
            href={`${BASE}/`}
            className="shrink-0 inline-flex items-center gap-2 bg-primary text-primary-foreground text-sm font-semibold px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors"
          >
            Try it free <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {/* Sections */}
        <div className="prose prose-invert prose-p:text-muted-foreground prose-h2:text-foreground prose-h2:text-xl prose-h2:font-semibold max-w-none space-y-10">
          {article.sections.map((section, i) => (
            <section key={i}>
              <h2 className="text-xl font-semibold text-foreground mb-3">{section.question}</h2>
              <p className="text-muted-foreground leading-relaxed">{section.answer}</p>
            </section>
          ))}
        </div>

        {/* Bottom CTA */}
        <div className="mt-12 p-6 bg-card border border-border rounded-xl text-center">
          <h2 className="text-lg font-semibold mb-2">Convert your image to SVG now</h2>
          <p className="text-sm text-muted-foreground mb-4">Free, browser-based, no signup required to preview. Signup only to download.</p>
          <Link
            href={`${BASE}/`}
            className="inline-flex items-center gap-2 bg-primary text-primary-foreground font-semibold px-5 py-2.5 rounded-lg hover:bg-primary/90 transition-colors"
          >
            Open VectorFree <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </main>

      {/* Related articles */}
      {related.length > 0 && (
        <section className="w-full max-w-3xl mx-auto px-4 md:px-8 pb-16">
          <h2 className="text-lg font-semibold mb-6 text-foreground">Related articles</h2>
          <div className="grid sm:grid-cols-3 gap-4">
            {related.map((rel) => (
              <Link
                key={rel.slug}
                href={`${BASE}/blog/${rel.slug}`}
                className="group block p-4 bg-card border border-border rounded-lg hover:border-primary/40 transition-all"
              >
                <p className="text-sm font-medium text-foreground group-hover:text-primary transition-colors line-clamp-3">{rel.title}</p>
                <p className="mt-2 text-xs text-muted-foreground line-clamp-2">{rel.excerpt}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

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

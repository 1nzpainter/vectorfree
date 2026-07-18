import { useState, useEffect } from 'react';

export interface ArticleSection {
  question: string;
  answer: string;
}

export interface Article {
  id?: number;
  slug: string;
  title: string;
  metaDescription: string;
  publishDate: string;
  updatedDate?: string | null;
  excerpt: string;
  sections: ArticleSection[];
  relatedSlugs?: string[] | null;
  status?: string;
}

const BASE_URL = import.meta.env.BASE_URL.replace(/\/$/, '');
const API_BASE = `${BASE_URL}/api`;

// Cache in module scope so navigating between pages doesn't re-fetch
let articlesCache: Article[] | null = null;

export function useArticles() {
  const [articles, setArticles] = useState<Article[]>(articlesCache ?? []);
  const [loading, setLoading] = useState(articlesCache === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (articlesCache !== null) return;
    let cancelled = false;

    fetch(`${API_BASE}/blog/articles`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<Article[]>;
      })
      .then((data) => {
        if (cancelled) return;
        articlesCache = data;
        setArticles(data);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(String(err));
        setLoading(false);
      });

    return () => { cancelled = true; };
  }, []);

  return { articles, loading, error };
}

export function useArticle(slug: string) {
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setLoading(true);
    setArticle(null);
    setError(null);

    fetch(`${API_BASE}/blog/articles/${encodeURIComponent(slug)}`)
      .then((r) => {
        if (r.status === 404) throw new Error('not_found');
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<Article>;
      })
      .then((data) => {
        if (cancelled) return;
        setArticle(data);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(String(err));
        setLoading(false);
      });

    return () => { cancelled = true; };
  }, [slug]);

  return { article, loading, error };
}

export function getRelatedArticles(article: Article, all: Article[]): Article[] {
  const slugs = article.relatedSlugs ?? [];
  const bySlug = all.filter((a) => slugs.includes(a.slug));
  if (bySlug.length >= 3) return bySlug.slice(0, 3);
  // Pad with most recent articles if related list is short
  const others = all.filter((a) => a.slug !== article.slug && !slugs.includes(a.slug));
  return [...bySlug, ...others].slice(0, 3);
}

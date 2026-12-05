import { XMLParser } from 'fast-xml-parser';
import { parseISO, format } from 'date-fns';
import {
  NewsArticle,
  SkippedEntry,
  SitemapAnalysisResult,
  SitemapSummary,
  StructureType,
} from './types';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
});

/** Google News guideline: news sitemaps should only list articles from the last two days. */
export const DEFAULT_WINDOW_HOURS = 48;

/** Guards against sitemap indexes that point to other indexes forever. */
const MAX_INDEX_DEPTH = 3;

export interface ParseOptions {
  /** Maximum nesting of sitemap indexes to follow. */
  maxIndexDepth?: number;
}

type ChildFetcher = (url: string) => Promise<string>;

function getString(val: any): string {
  if (typeof val === 'string') return val;
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (val['#text'] !== undefined) return getString(val['#text']);
    // Fallback for other object structures
    return Object.values(val).filter(v => typeof v === 'string').join(' ') || String(val);
  }
  return String(val);
}

/**
 * Parses a sitemap (or sitemap index) and returns every valid news article.
 * No time window is applied here: use filterByWindow() and summarize() on the result.
 */
export async function parseSitemap(
  xmlText: string,
  fetchChildSitemaps?: ChildFetcher,
  options: ParseOptions = {},
): Promise<SitemapAnalysisResult> {
  const maxDepth = options.maxIndexDepth ?? MAX_INDEX_DEPTH;
  return parseSitemapInternal(xmlText, fetchChildSitemaps, maxDepth, 0, new Set<string>());
}

async function parseSitemapInternal(
  xmlText: string,
  fetchChildSitemaps: ChildFetcher | undefined,
  maxDepth: number,
  depth: number,
  visited: Set<string>,
): Promise<SitemapAnalysisResult> {
  const jsonObj = parser.parse(xmlText);

  // Sitemap index: fetch each child sitemap and merge the results
  if (jsonObj.sitemapindex && jsonObj.sitemapindex.sitemap) {
    const sitemaps = Array.isArray(jsonObj.sitemapindex.sitemap)
      ? jsonObj.sitemapindex.sitemap
      : [jsonObj.sitemapindex.sitemap];

    if (!fetchChildSitemaps) {
      throw new Error('Sitemap Index detected. Please provide a way to fetch child sitemaps.');
    }

    const allArticles: NewsArticle[] = [];
    const allSkipped: SkippedEntry[] = [];

    for (const sm of sitemaps) {
      const loc = getString(sm.loc);
      if (!loc) continue;

      if (visited.has(loc)) {
        allSkipped.push({ url: loc, reason: 'Sitemap already visited (circular reference)' });
        continue;
      }
      if (depth + 1 > maxDepth) {
        allSkipped.push({ url: loc, reason: `Sitemap index nested deeper than ${maxDepth} levels` });
        continue;
      }
      visited.add(loc);

      try {
        const childXml = await fetchChildSitemaps(loc);
        const child = await parseSitemapInternal(childXml, fetchChildSitemaps, maxDepth, depth + 1, visited);
        allArticles.push(...child.articles);
        allSkipped.push(...child.skipped);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        allSkipped.push({ url: loc, reason: `Failed to fetch child sitemap: ${msg}` });
      }
    }

    return { articles: allArticles, skipped: allSkipped, analyzedAt: new Date() };
  }

  const urlset = jsonObj.urlset;
  if (!urlset || !urlset.url) {
    return { articles: [], skipped: [{ reason: 'No <url> elements found in sitemap.' }], analyzedAt: new Date() };
  }

  const urls = Array.isArray(urlset.url) ? urlset.url : [urlset.url];
  const articles: NewsArticle[] = [];
  const skipped: SkippedEntry[] = [];

  for (const entry of urls) {
    const loc = getString(entry.loc);
    const news = entry['n:news'] || entry['news:news'];

    if (!loc || !news || (!news['n:publication_date'] && !news['news:publication_date']) || (!news['n:title'] && !news['news:title'])) {
      skipped.push({
        url: loc || 'unknown',
        reason: 'Missing required fields (loc, publication_date, or title)',
        raw: entry,
      });
      continue;
    }

    const title = getString(news['n:title'] || news['news:title']);
    const pubDateStr = getString(news['n:publication_date'] || news['news:publication_date']);

    try {
      const normalizedDate = parseISO(pubDateStr);

      // Extract wall clock info directly from the string to respect the sitemap's local time
      // Example: 2026-03-03T11:03+02:00 -> 11:03
      const timeMatch = pubDateStr.match(/T(\d{2}:\d{2})/);
      const pubTime = timeMatch ? timeMatch[1] : format(normalizedDate, 'HH:mm');
      const pubHour = parseInt(pubTime.split(':')[0]);

      const dateMatch = pubDateStr.match(/^(\d{4}-\d{2}-\d{2})/);
      const pubDateOnly = dateMatch ? format(parseISO(dateMatch[1]), 'dd-MM-yyyy') : format(normalizedDate, 'dd-MM-yyyy');

      // Derive directory info
      const urlObj = new URL(loc);
      const pathSegments = urlObj.pathname.split('/').filter(s => s.length > 0);

      const topLevelDir = pathSegments.length > 0 ? `/${pathSegments[0]}/` : '/';

      const isArticleSegment = (segment: string) => {
        return segment.includes('.html') ||
               segment.includes('.htm') ||
               /(_|-)?[a-f0-9]{8,}/i.test(segment) ||
               /_\d+$/.test(segment) ||
               segment.length > 50;
      };

      // Classify the URL pattern of the article slug (used to compare publishing systems)
      let structureType: StructureType = 'Other';
      const fileName = pathSegments[pathSegments.length - 1] || '';
      const uuidRegex = /_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
      const idRegex = /_\d+/;

      if (uuidRegex.test(fileName)) {
        structureType = 'UUID';
      } else if (idRegex.test(fileName)) {
        structureType = 'NumericId';
      }

      let subDir = '(root)';
      if (pathSegments.length > 1) {
        const secondSegment = pathSegments[1];
        if (!isArticleSegment(secondSegment)) {
          subDir = `/${pathSegments[0]}/${secondSegment}/`;
        }
      }

      articles.push({
        title,
        url: loc,
        publicationDate: pubDateStr,
        normalizedDate,
        topLevelDir,
        subDir,
        pubDateOnly,
        pubHour,
        pubTime,
        structureType,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      skipped.push({ url: loc, reason: `Date parsing error: ${msg}`, raw: entry });
    }
  }

  return { articles, skipped, analyzedAt: new Date() };
}

/**
 * Keeps only articles published within the last `windowHours` hours before `now`.
 * Pass null as windowHours to keep everything.
 */
export function filterByWindow(articles: NewsArticle[], windowHours: number | null, now: Date): NewsArticle[] {
  if (windowHours === null) return articles;
  const cutoff = now.getTime() - windowHours * 60 * 60 * 1000;
  return articles.filter(a => a.normalizedDate.getTime() >= cutoff);
}

/** Aggregate figures over a set of articles (node/subnode/peak hour/date range). */
export function summarize(articles: NewsArticle[]): SitemapSummary {
  if (articles.length === 0) {
    return {
      totalParsed: 0,
      dateRange: null,
      mostActiveNode: 'N/A',
      mostActiveSubNode: 'N/A',
      peakHour: 0,
    };
  }

  const sortedArticles = [...articles].sort((a, b) => a.normalizedDate.getTime() - b.normalizedDate.getTime());

  const nodeCounts: Record<string, number> = {};
  const subNodeCounts: Record<string, number> = {};
  const hourCounts: Record<number, number> = {};

  articles.forEach(a => {
    nodeCounts[a.topLevelDir] = (nodeCounts[a.topLevelDir] || 0) + 1;
    if (a.subDir !== '(root)') {
      subNodeCounts[a.subDir] = (subNodeCounts[a.subDir] || 0) + 1;
    }
    hourCounts[a.pubHour] = (hourCounts[a.pubHour] || 0) + 1;
  });

  const topEntry = (counts: Record<string, number>) =>
    Object.entries(counts).length > 0
      ? Object.entries(counts).reduce((a, b) => (b[1] > a[1] ? b : a))[0]
      : 'N/A';

  return {
    totalParsed: articles.length,
    dateRange: {
      start: sortedArticles[0].normalizedDate,
      end: sortedArticles[sortedArticles.length - 1].normalizedDate,
    },
    mostActiveNode: topEntry(nodeCounts),
    mostActiveSubNode: topEntry(subNodeCounts),
    peakHour: parseInt(Object.entries(hourCounts).reduce((a, b) => (b[1] > a[1] ? b : a))[0]),
  };
}

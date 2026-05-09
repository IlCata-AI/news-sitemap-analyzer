import { XMLParser } from 'fast-xml-parser';
import { parseISO, format } from 'date-fns';
import { NewsArticle, SkippedEntry, SitemapAnalysisResult } from './types';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
});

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

export async function parseSitemap(xmlText: string, fetchChildSitemaps?: (url: string) => Promise<string>): Promise<SitemapAnalysisResult> {
  const jsonObj = parser.parse(xmlText);
  
  // Check for Sitemap Index
  if (jsonObj.sitemapindex && jsonObj.sitemapindex.sitemap) {
    const sitemaps = Array.isArray(jsonObj.sitemapindex.sitemap) 
      ? jsonObj.sitemapindex.sitemap 
      : [jsonObj.sitemapindex.sitemap];
    
    if (fetchChildSitemaps) {
      let allArticles: NewsArticle[] = [];
      let allSkipped: SkippedEntry[] = [];
      
      for (const sm of sitemaps) {
        const loc = getString(sm.loc);
        if (loc) {
          try {
            const childXml = await fetchChildSitemaps(loc);
            const childResult = await parseSitemap(childXml, fetchChildSitemaps);
            allArticles = [...allArticles, ...childResult.articles];
            allSkipped = [...allSkipped, ...childResult.skipped];
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            allSkipped.push({ url: loc, reason: `Failed to fetch child sitemap: ${msg}` });
          }
        }
      }
      return finalizeResult(allArticles, allSkipped);
    } else {
      throw new Error("Sitemap Index detected. Please provide a way to fetch child sitemaps.");
    }
  }

  const urlset = jsonObj.urlset;
  if (!urlset || !urlset.url) {
    return finalizeResult([], [{ reason: "No <url> elements found in sitemap." }]);
  }

  const urls = Array.isArray(urlset.url) ? urlset.url : [urlset.url];
  const articles: NewsArticle[] = [];
  const skipped: SkippedEntry[] = [];

  for (const entry of urls) {
    const loc = getString(entry.loc);
    const news = entry['n:news'] || entry['news:news'];
    
    if (!loc || !news || !news['n:publication_date'] && !news['news:publication_date'] || !news['n:title'] && !news['news:title']) {
      skipped.push({ 
        url: loc || 'unknown', 
        reason: "Missing required fields (loc, publication_date, or title)",
        raw: entry 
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

      let structureType: 'NumericId' | 'UUID' | 'Other' = 'Other';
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
        structureType
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      skipped.push({ url: loc, reason: `Date parsing error: ${msg}`, raw: entry });
    }
  }

  return finalizeResult(articles, skipped);
}

function finalizeResult(articles: NewsArticle[], skipped: SkippedEntry[]): SitemapAnalysisResult {
  if (articles.length === 0) {
    return {
      articles: [],
      skipped,
      totalParsed: 0,
      dateRange: null,
      mostActiveNode: 'N/A',
      mostActiveSubNode: 'N/A',
      peakHour: 0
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

  const mostActiveNode = Object.entries(nodeCounts).length > 0 
    ? Object.entries(nodeCounts).reduce((a, b) => b[1] > a[1] ? b : a)[0] 
    : 'N/A';
  
  const mostActiveSubNode = Object.entries(subNodeCounts).length > 0
    ? Object.entries(subNodeCounts).reduce((a, b) => b[1] > a[1] ? b : a)[0]
    : 'N/A';

  const peakHour = parseInt(Object.entries(hourCounts).reduce((a, b) => b[1] > a[1] ? b : a)[0]);

  return {
    articles,
    skipped,
    totalParsed: articles.length,
    dateRange: {
      start: sortedArticles[0].normalizedDate,
      end: sortedArticles[sortedArticles.length - 1].normalizedDate
    },
    mostActiveNode,
    mostActiveSubNode,
    peakHour
  };
}

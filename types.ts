export type StructureType = 'NumericId' | 'UUID' | 'Other';

export interface NewsArticle {
  title: string;
  url: string;
  publicationDate: string; // original string from the sitemap
  normalizedDate: Date;
  topLevelDir: string;
  subDir: string;
  pubDateOnly: string;
  pubHour: number;
  pubTime: string;
  structureType: StructureType;
}

export interface SkippedEntry {
  url?: string;
  reason: string;
  raw?: unknown;
}

/** Result of parsing a sitemap: every valid article, no time window applied yet. */
export interface SitemapAnalysisResult {
  articles: NewsArticle[];
  skipped: SkippedEntry[];
  analyzedAt: Date;
}

/** Aggregate figures computed over a (possibly time-windowed) set of articles. */
export interface SitemapSummary {
  totalParsed: number;
  dateRange: { start: Date; end: Date } | null;
  mostActiveNode: string;
  mostActiveSubNode: string;
  peakHour: number;
}

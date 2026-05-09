export interface NewsArticle {
  title: string;
  url: string;
  publicationDate: string; // ISO string
  normalizedDate: Date;
  topLevelDir: string;
  subDir: string;
  pubDateOnly: string;
  pubHour: number;
  pubTime: string;
  structureType: 'NumericId' | 'UUID' | 'Other';
}

export interface SkippedEntry {
  url?: string;
  reason: string;
  raw?: any;
}

export interface SitemapAnalysisResult {
  articles: NewsArticle[];
  skipped: SkippedEntry[];
  totalParsed: number;
  dateRange: {
    start: Date;
    end: Date;
  } | null;
  mostActiveNode: string;
  mostActiveSubNode: string;
  peakHour: number;
}

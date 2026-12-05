import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSitemap, filterByWindow, summarize, DEFAULT_WINDOW_HOURS } from '../sitemapParser';

const sitemap = (entries: string) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${entries}
</urlset>`;

const entry = (loc: string, date: string, title = 'Title') => `
  <url><loc>${loc}</loc><news:news><news:publication_date>${date}</news:publication_date><news:title>${title}</news:title></news:news></url>`;

test('classifies URL patterns: numeric ID, UUID, other', async () => {
  const xml = sitemap([
    entry('https://e.test/news/a_123456.html', '2026-05-01T10:00:00+00:00'),
    entry('https://e.test/news/b_0f8e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b', '2026-05-01T11:00:00+00:00'),
    entry('https://e.test/news/plain-slug', '2026-05-01T12:00:00+00:00'),
  ].join(''));
  const result = await parseSitemap(xml);
  assert.deepEqual(result.articles.map(a => a.structureType), ['NumericId', 'UUID', 'Other']);
  assert.equal(result.skipped.length, 0);
});

test('entries missing title or date are skipped, not crashed on', async () => {
  const xml = sitemap(`<url><loc>https://e.test/news/x</loc><news:news></news:news></url>`);
  const result = await parseSitemap(xml);
  assert.equal(result.articles.length, 0);
  assert.equal(result.skipped.length, 1);
});

test('sitemap index without a fetcher is rejected with a clear message', async () => {
  const index = `<sitemapindex><sitemap><loc>https://e.test/child.xml</loc></sitemap></sitemapindex>`;
  await assert.rejects(parseSitemap(index), /Sitemap Index detected/);
});

test('sitemap index: circular references are skipped instead of looping forever', async () => {
  const index = `<sitemapindex><sitemap><loc>https://e.test/index.xml</loc></sitemap></sitemapindex>`;
  const fetcher = async () => index;
  const result = await parseSitemap(index, fetcher);
  assert.equal(result.articles.length, 0);
  assert.ok(result.skipped.some(s => /circular/i.test(s.reason)));
});

test('sitemap index: nesting depth is capped', async () => {
  // Each child points to a new child, so the chain never ends on its own
  let n = 0;
  const fetcher = async () => `<sitemapindex><sitemap><loc>https://e.test/child-${++n}.xml</loc></sitemap></sitemapindex>`;
  const root = await fetcher();
  const result = await parseSitemap(root, fetcher, { maxIndexDepth: 2 });
  assert.ok(result.skipped.some(s => /nested deeper/.test(s.reason)));
});

test('filterByWindow keeps only articles inside the window', () => {
  const now = new Date('2026-05-10T12:00:00Z');
  const articles = [
    { normalizedDate: new Date('2026-05-10T10:00:00Z') }, // 2h ago: in
    { normalizedDate: new Date('2026-05-08T13:00:00Z') }, // 47h ago: in
    { normalizedDate: new Date('2026-05-08T11:00:00Z') }, // 49h ago: out
  ] as any[];
  assert.equal(filterByWindow(articles, DEFAULT_WINDOW_HOURS, now).length, 2);
  assert.equal(filterByWindow(articles, null, now).length, 3);
});

test('summarize: most active section, subsection and peak hour', () => {
  const mk = (topLevelDir: string, subDir: string, pubHour: number) =>
    ({ topLevelDir, subDir, pubHour, normalizedDate: new Date('2026-05-10T00:00:00Z') }) as any;
  const summary = summarize([
    mk('/news/', '/news/politics/', 9),
    mk('/news/', '/news/politics/', 9),
    mk('/sport/', '/sport/football/', 18),
  ]);
  assert.equal(summary.totalParsed, 3);
  assert.equal(summary.mostActiveNode, '/news/');
  assert.equal(summary.mostActiveSubNode, '/news/politics/');
  assert.equal(summary.peakHour, 9);
});

test('summarize on empty input is safe', () => {
  const summary = summarize([]);
  assert.equal(summary.totalParsed, 0);
  assert.equal(summary.dateRange, null);
});

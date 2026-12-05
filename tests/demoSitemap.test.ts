import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDemoSitemap } from '../demoSitemap';
import { parseSitemap, filterByWindow, summarize, DEFAULT_WINDOW_HOURS } from '../sitemapParser';

test('demo sitemap parses fully and contains all three URL patterns', async () => {
  const now = new Date('2026-05-10T12:00:00Z');
  const result = await parseSitemap(buildDemoSitemap(now, 180));
  assert.equal(result.articles.length, 180);
  assert.equal(result.skipped.length, 0);
  const kinds = new Set(result.articles.map(a => a.structureType));
  assert.ok(kinds.has('NumericId') && kinds.has('UUID') && kinds.has('Other'));
});

test('demo sitemap has data inside the default 48-hour window and outside it', async () => {
  const now = new Date('2026-05-10T12:00:00Z');
  const result = await parseSitemap(buildDemoSitemap(now, 180));
  const inWindow = filterByWindow(result.articles, DEFAULT_WINDOW_HOURS, now).length;
  assert.ok(inWindow > 0 && inWindow < 180, `expected a mix, got ${inWindow}/180`);
  assert.ok(summarize(filterByWindow(result.articles, DEFAULT_WINDOW_HOURS, now)).totalParsed > 0);
});

test('demo sitemap is deterministic for the same "now"', () => {
  const now = new Date('2026-05-10T12:00:00Z');
  assert.equal(buildDemoSitemap(now), buildDemoSitemap(now));
});

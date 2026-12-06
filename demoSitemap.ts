/**
 * Generates a fully synthetic Google News-style sitemap for the public demo.
 * No real publisher, domain or headline is used. Dates are relative to "now",
 * so the default 48-hour window always has data to show.
 */

const SECTIONS = [
  'news/politics', 'news/world', 'business/markets', 'business/startups',
  'sport/football', 'sport/tennis', 'culture/film', 'culture/music',
];

const SUBJECTS = ['The council', 'A regional bank', 'The national team', 'Local startups', 'Researchers', 'The city mayor', 'A tech firm', 'Lawmakers'];
const VERBS = ['announce', 'review', 'delay', 'expand', 'question', 'approve', 'launch', 'reject'];
const OBJECTS = ['a new transport plan', 'quarterly results', 'the summer schedule', 'a funding round', 'the housing budget', 'a training programme', 'an updated forecast', 'the festival lineup'];

const SITE = 'https://demo.ilcata.cloud';

/** Small deterministic PRNG so the same "now" always produces the same sample. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rand: () => number, items: T[]): T {
  return items[Math.floor(rand() * items.length)];
}

function hex(rand: () => number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += Math.floor(rand() * 16).toString(16);
  return out;
}

function pad(n: number): string {
  return n.toString().padStart(2, '0');
}

/** ISO string with +00:00 offset, as Google News expects. */
function isoUtc(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+00:00`;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function buildDemoSitemap(now: Date = new Date(), count = 180): string {
  const rand = mulberry32(20260501);
  const entries: string[] = [];

  for (let i = 0; i < count; i++) {
    const section = pick(rand, SECTIONS);
    const title = `${pick(rand, SUBJECTS)} will ${pick(rand, VERBS)} ${pick(rand, OBJECTS)}`;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    // ~70% of articles fall inside the last 48 hours, the rest are older (shown as excluded)
    const ageMinutes = rand() < 0.7 ? rand() * 48 * 60 : (48 * 60) + rand() * 96 * 60;
    const published = new Date(now.getTime() - ageMinutes * 60 * 1000);

    // Three URL patterns, to exercise the structure classification
    const style = rand();
    const file = style < 0.33
      ? `${slug}_${Math.floor(100000 + rand() * 900000)}`
      : style < 0.66
        ? `${slug}_${hex(rand, 8)}-${hex(rand, 4)}-${hex(rand, 4)}-${hex(rand, 4)}-${hex(rand, 12)}`
        : slug;

    const loc = `${SITE}/${section}/${file}.html`;
    entries.push(
      `  <url>
    <loc>${escapeXml(loc)}</loc>
    <news:news>
      <news:publication>
        <news:name>Demo Newsroom</news:name>
        <news:language>en</news:language>
      </news:publication>
      <news:publication_date>${isoUtc(published)}</news:publication_date>
      <news:title>${escapeXml(title)}</news:title>
    </news:news>
  </url>`,
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${entries.join('\n')}
</urlset>
`;
}

import React, { useState, useMemo, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from 'recharts';
import ExcelJS from 'exceljs';
import {
  Search, Download, AlertCircle, Clock, FileText, LayoutGrid, Activity,
  ChevronDown, ChevronUp, ExternalLink, X, Info, LogOut,
} from 'lucide-react';
import { format } from 'date-fns';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { parseSitemap, filterByWindow, summarize, DEFAULT_WINDOW_HOURS } from './sitemapParser';
import { NewsArticle, SitemapAnalysisResult, StructureType } from './types';

interface AuthUser {
  uid: string;
  email: string;
}

// Chart palette (readable on the dark canvas, AA contrast for labels)
const COLORS = {
  accent: '#60a5fa',
  accentDim: 'rgba(96, 165, 250, 0.55)',
  grid: '#2a2f38',
  tick: '#9ca3af',
  tooltipBg: '#161a21',
  selected: '#e5e7eb',
};

const WINDOW_OPTIONS: { label: string; hours: number | null }[] = [
  { label: 'Last 24 hours', hours: 24 },
  { label: 'Last 48 hours (Google News)', hours: DEFAULT_WINDOW_HOURS },
  { label: 'Last 7 days', hours: 24 * 7 },
  { label: 'All entries', hours: null },
];

const STRUCTURE_LABELS: Record<StructureType, string> = {
  NumericId: 'Numeric ID',
  UUID: 'UUID',
  Other: 'Other',
};

const STRUCTURE_HELP: Record<StructureType, string> = {
  NumericId: 'The article slug ends with a numeric identifier, e.g. "headline_123456".',
  UUID: 'The article slug ends with a UUID, e.g. "headline_0f8e...-...".',
  Other: 'The article slug has no recognizable identifier.',
};

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

async function fetchSitemapViaProxy(sitemapUrl: string): Promise<string> {
  const response = await fetch(`/api/proxy-sitemap?url=${encodeURIComponent(sitemapUrl)}`);
  if (!response.ok) throw new Error(`Failed to fetch sitemap: ${response.statusText}`);
  return response.text();
}

export default function App() {
  const [config, setConfig] = useState<{ demo: boolean } | null>(null);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SitemapAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [windowHours, setWindowHours] = useState<number | null>(DEFAULT_WINDOW_HOURS);
  const [sortConfig, setSortConfig] = useState<{ key: keyof NewsArticle; direction: 'asc' | 'desc' } | null>(null);
  const [filter, setFilter] = useState('');
  const [filterNode, setFilterNode] = useState<string | null>(null);
  const [filterSubDir, setFilterSubDir] = useState<string | null>(null);
  const [filterHour, setFilterHour] = useState<number | null>(null);

  // Startup: read the mode, then check the session (private mode only)
  useEffect(() => {
    fetch('/api/config')
      .then(res => (res.ok ? res.json() : { demo: false }))
      .then(cfg => {
        setConfig(cfg);
        if (cfg.demo) {
          setAuthLoading(false);
          return null;
        }
        return fetch('/api/auth/me')
          .then(res => (res.ok ? res.json() : null))
          .then(data => setUser(data?.user ?? null))
          .finally(() => setAuthLoading(false));
      })
      .catch(() => {
        setConfig({ demo: false });
        setAuthLoading(false);
      });
  }, []);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sign-in failed');
      setUser(data.user);
      setPassword('');
    } catch (err: any) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setResult(null);
      setUrl('');
    }
  };

  const handleAnalyze = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      if (!url) throw new Error('Enter a sitemap URL first.');
      const xml = await fetchSitemapViaProxy(url);
      setResult(await parseSitemap(xml, fetchSitemapViaProxy));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLoadDemo = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/demo/sitemap');
      if (!res.ok) throw new Error(`Demo data unavailable (${res.status})`);
      setResult(await parseSitemap(await res.text()));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Time window and summary figures are derived from the parsed articles, so changing the window needs no new request
  const windowed = useMemo(() => {
    if (!result) return [] as NewsArticle[];
    return filterByWindow(result.articles, windowHours, result.analyzedAt);
  }, [result, windowHours]);

  const excludedByWindow = result ? result.articles.length - windowed.length : 0;
  const summary = useMemo(() => summarize(windowed), [windowed]);

  const filteredArticles = useMemo(() => {
    let items = [...windowed];

    if (filter) {
      const q = filter.toLowerCase();
      items = items.filter(a =>
        a.title.toLowerCase().includes(q) ||
        a.url.toLowerCase().includes(q) ||
        a.subDir.toLowerCase().includes(q)
      );
    }
    if (filterNode) items = items.filter(a => a.topLevelDir === filterNode);
    if (filterSubDir) items = items.filter(a => a.subDir === filterSubDir);
    if (filterHour !== null) items = items.filter(a => a.pubHour === filterHour);

    return items;
  }, [windowed, filter, filterNode, filterSubDir, filterHour]);

  const sortedArticles = useMemo(() => {
    const items = [...filteredArticles];
    if (sortConfig) {
      items.sort((a, b) => {
        const aValue = sortConfig.key === 'pubDateOnly' ? a.normalizedDate : a[sortConfig.key];
        const bValue = sortConfig.key === 'pubDateOnly' ? b.normalizedDate : b[sortConfig.key];
        if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return items;
  }, [filteredArticles, sortConfig]);

  const handleSort = (key: keyof NewsArticle) => {
    setSortConfig(prev => ({
      key,
      direction: prev?.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const subDirData = useMemo(() => {
    // Cross-filtering: respect node and hour filters, but not the subdirectory filter
    let items = windowed;
    if (filterNode) items = items.filter(a => a.topLevelDir === filterNode);
    if (filterHour !== null) items = items.filter(a => a.pubHour === filterHour);

    const counts: Record<string, { count: number; topDir: string; hours: Record<number, number> }> = {};
    items.forEach(a => {
      if (!counts[a.subDir]) counts[a.subDir] = { count: 0, topDir: a.topLevelDir, hours: {} };
      counts[a.subDir].count++;
      counts[a.subDir].hours[a.pubHour] = (counts[a.subDir].hours[a.pubHour] || 0) + 1;
    });

    return Object.entries(counts)
      .map(([name, data]) => {
        const peakHour = parseInt(Object.entries(data.hours).reduce((a, b) => (b[1] > a[1] ? b : a))[0]);
        return {
          name,
          count: data.count,
          topDir: data.topDir,
          peakTime: `${peakHour.toString().padStart(2, '0')}:00`,
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [windowed, filterNode, filterHour]);

  const allSubDirs = useMemo(
    () => Array.from(new Set(windowed.map(a => a.subDir))).sort(),
    [windowed],
  );

  const hourlyData = useMemo(() => {
    // Cross-filtering: respect node and subdirectory filters, but not the hour filter
    let items = windowed;
    if (filterNode) items = items.filter(a => a.topLevelDir === filterNode);
    if (filterSubDir) items = items.filter(a => a.subDir === filterSubDir);

    const counts: Record<number, { count: number; subNodes: Record<string, number> }> = {};
    for (let i = 0; i < 24; i++) counts[i] = { count: 0, subNodes: {} };

    items.forEach(a => {
      counts[a.pubHour].count++;
      counts[a.pubHour].subNodes[a.subDir] = (counts[a.pubHour].subNodes[a.subDir] || 0) + 1;
    });

    return Object.entries(counts).map(([hour, data]) => {
      const subEntries = Object.entries(data.subNodes);
      const mostActiveSubAtHour = subEntries.length > 0
        ? subEntries.reduce((a, b) => (b[1] > a[1] ? b : a))[0]
        : 'N/A';
      return {
        hour: `${hour.toString().padStart(2, '0')}:00`,
        count: data.count,
        hourNum: parseInt(hour),
        activeSubnode: mostActiveSubAtHour,
      };
    });
  }, [windowed, filterNode, filterSubDir]);

  const clearFilters = () => {
    setFilterNode(null);
    setFilterSubDir(null);
    setFilterHour(null);
    setFilter('');
  };

  const exportToExcel = async () => {
    if (!result) return;
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Articles');
    worksheet.columns = [
      { header: 'Title', key: 'title' },
      { header: 'Top-level Directory', key: 'topLevelDir' },
      { header: 'Subdirectory', key: 'subDir' },
      { header: 'URL Pattern', key: 'structureType' },
      { header: 'Publication Date', key: 'pubDateOnly' },
      { header: 'Publication Time', key: 'pubTime' },
      { header: 'Full URL', key: 'url' },
    ];
    // Exports the rows currently visible in the table (window and filters applied)
    sortedArticles.forEach(a => worksheet.addRow({
      title: a.title, topLevelDir: a.topLevelDir, subDir: a.subDir,
      structureType: STRUCTURE_LABELS[a.structureType], pubDateOnly: a.pubDateOnly,
      pubTime: a.pubTime, url: a.url,
    }));
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `sitemap_analysis_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  // ---------- Loading and sign-in ----------

  if (authLoading || config === null) {
    return (
      <div className="min-h-screen bg-canvas flex flex-col items-center justify-center text-subtle">
        <Activity className="w-8 h-8 text-accent animate-spin mb-3" />
        <p className="text-sm">Loading…</p>
      </div>
    );
  }

  if (!config.demo && !user) {
    return (
      <div className="min-h-screen bg-canvas text-fg flex items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-6">
          <div className="text-center space-y-2">
            <h1 className="text-2xl font-semibold">Sitemap Analyzer</h1>
            <p className="text-sm text-subtle">Sign in to continue.</p>
          </div>
          <form onSubmit={handleAuth} className="bg-panel border border-line rounded-lg p-6 space-y-4">
            <label className="block space-y-1">
              <span className="text-sm text-subtle">Email</span>
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-md bg-canvas border border-line text-fg focus:border-accent outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-sm text-subtle">Password</span>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-md bg-canvas border border-line text-fg focus:border-accent outline-none"
              />
            </label>
            {authError && (
              <p role="alert" className="flex items-start gap-2 text-sm text-danger">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </p>
            )}
            <button type="submit" className="w-full py-2.5 rounded-md bg-accent text-accent-fg font-medium hover:opacity-90">
              Sign in
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ---------- Main app ----------

  const hasActiveFilters = !!(filterNode || filterSubDir || filterHour !== null || filter);

  return (
    <div className="min-h-screen bg-canvas text-fg">
      <header className="bg-panel border-b border-line sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Activity className="w-5 h-5 text-accent" />
            <h1 className="text-lg font-semibold">Sitemap Analyzer</h1>
            {config.demo ? (
              <span className="text-xs px-2 py-0.5 rounded-full bg-warn/15 text-warn border border-warn/40">Demo · synthetic data</span>
            ) : (
              <span className="text-xs px-2 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/40">Private</span>
            )}
          </div>
          {!config.demo && user && (
            <div className="flex items-center gap-4 text-sm">
              <span className="hidden md:inline text-subtle">{user.email}</span>
              <button
                onClick={handleLogout}
                className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-line text-subtle hover:text-fg hover:border-subtle"
              >
                <LogOut className="w-4 h-4" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* Input */}
        <section className="bg-panel border border-line rounded-lg p-5 space-y-4">
          <div>
            <h2 className="font-semibold">Analyze a news sitemap</h2>
            <p className="text-sm text-subtle">
              {config.demo
                ? 'This public demo uses a generated sitemap. Connect your own sitemap in the private version.'
                : 'Paste the URL of an XML news sitemap.'}
            </p>
          </div>
          <div className="flex flex-col md:flex-row gap-3">
            {config.demo ? (
              <button
                onClick={handleLoadDemo}
                disabled={loading}
                className="flex-1 py-2.5 rounded-md bg-accent text-accent-fg font-medium hover:opacity-90 disabled:opacity-40"
              >
                {loading ? 'Loading…' : 'Load demo sitemap'}
              </button>
            ) : (
              <>
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-subtle" />
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && url && !loading) handleAnalyze(); }}
                    placeholder="https://example.com/news-sitemap.xml"
                    aria-label="Sitemap URL"
                    className="w-full pl-10 pr-4 py-2.5 rounded-md bg-canvas border border-line text-fg placeholder:text-subtle focus:border-accent outline-none"
                  />
                </div>
                <button
                  onClick={handleAnalyze}
                  disabled={loading || !url}
                  className="px-6 py-2.5 rounded-md bg-accent text-accent-fg font-medium hover:opacity-90 disabled:opacity-40"
                >
                  {loading ? 'Analyzing…' : 'Analyze'}
                </button>
              </>
            )}
          </div>
        </section>

        {error && (
          <div role="alert" className="flex items-start gap-3 p-4 rounded-lg border border-danger/50 bg-danger/10 text-danger">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">Something went wrong</p>
              <p className="text-sm text-fg/90">{error}</p>
            </div>
          </div>
        )}

        {result && (
          <>
            {/* Time window */}
            <section className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <label htmlFor="window" className="text-sm text-subtle">Time window</label>
                <select
                  id="window"
                  value={windowHours === null ? 'all' : String(windowHours)}
                  onChange={(e) => setWindowHours(e.target.value === 'all' ? null : Number(e.target.value))}
                  className="bg-panel border border-line rounded-md px-3 py-2 text-sm text-fg focus:border-accent outline-none"
                >
                  {WINDOW_OPTIONS.map(opt => (
                    <option key={opt.label} value={opt.hours === null ? 'all' : String(opt.hours)}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <p className="text-sm text-subtle">
                {windowed.length} of {result.articles.length} articles in window
                {excludedByWindow > 0 && ` · ${excludedByWindow} outside it`}
              </p>
            </section>

            {/* KPIs */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
              <KPICard
                title="Articles"
                value={filteredArticles.length}
                icon={<FileText className="w-5 h-5 text-accent" />}
                subtitle={hasActiveFilters ? 'Matching filters' : 'In time window'}
              />
              <KPICard
                title="Top section"
                value={summary.mostActiveNode}
                icon={<LayoutGrid className="w-5 h-5 text-accent" />}
                subtitle="Most articles"
                onClick={() => setFilterNode(summary.mostActiveNode)}
                active={filterNode === summary.mostActiveNode}
              />
              <KPICard
                className="lg:col-span-2"
                title="Top subsection"
                value={summary.mostActiveSubNode}
                icon={<LayoutGrid className="w-5 h-5 text-accent" />}
                subtitle="Most articles"
                onClick={() => setFilterSubDir(summary.mostActiveSubNode)}
                active={filterSubDir === summary.mostActiveSubNode}
              />
              <KPICard
                title="Peak hour"
                value={`${summary.peakHour.toString().padStart(2, '0')}:00`}
                icon={<Activity className="w-5 h-5 text-accent" />}
                subtitle="Most articles"
                onClick={() => setFilterHour(summary.peakHour)}
                active={filterHour === summary.peakHour}
              />
              <KPICard
                title="Date range"
                value={summary.dateRange ? `${format(summary.dateRange.start, 'dd/MM')} – ${format(summary.dateRange.end, 'dd/MM')}` : 'N/A'}
                icon={<Clock className="w-5 h-5 text-accent" />}
                subtitle={summary.dateRange ? format(summary.dateRange.start, 'yyyy') : ''}
              />
            </div>

            {/* Active filters */}
            {(filterNode || filterSubDir || filterHour !== null) && (
              <div className="flex flex-wrap items-center gap-2 p-3 rounded-lg bg-accent/10 border border-accent/30">
                <span className="flex items-center gap-2 text-sm text-accent">
                  <Info className="w-4 h-4" />
                  Filters:
                </span>
                {filterNode && <Chip label={`Section: ${filterNode}`} onRemove={() => setFilterNode(null)} />}
                {filterSubDir && <Chip label={`Subsection: ${filterSubDir}`} onRemove={() => setFilterSubDir(null)} />}
                {filterHour !== null && (
                  <Chip label={`Hour: ${filterHour.toString().padStart(2, '0')}:00`} onRemove={() => setFilterHour(null)} />
                )}
                <button onClick={clearFilters} className="text-sm underline text-subtle hover:text-fg ml-1">
                  Clear all
                </button>
              </div>
            )}

            {windowed.length === 0 ? (
              <div className="text-center py-16 bg-panel border border-line rounded-lg">
                <p className="font-medium">No articles in this time window.</p>
                <p className="text-sm text-subtle mt-1">
                  The sitemap has {result.articles.length} entries. Choose a wider window to see them.
                </p>
              </div>
            ) : (
              <>
                {/* Charts */}
                <div className="grid grid-cols-1 gap-8">
                  <ChartCard
                    title="Articles by subsection"
                    subtitle="Click a bar to filter. Peak hour shown in the tooltip."
                  >
                    <div style={{ height: `${Math.max(360, subDirData.length * 32)}px` }} className="w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={subDirData}
                          layout="vertical"
                          margin={{ left: 20, right: 40 }}
                          onClick={(data: any) => {
                            if (data && data.activePayload) {
                              setFilterSubDir(data.activePayload[0].payload.name);
                            }
                          }}
                        >
                          <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke={COLORS.grid} />
                          <XAxis type="number" hide />
                          <YAxis
                            dataKey="name"
                            type="category"
                            width={190}
                            tick={{ fontSize: 12, fill: COLORS.tick }}
                            axisLine={{ stroke: COLORS.grid }}
                            tickLine={{ stroke: COLORS.grid }}
                          />
                          <Tooltip
                            cursor={{ fill: 'rgba(96, 165, 250, 0.08)' }}
                            contentStyle={{ backgroundColor: COLORS.tooltipBg, border: `1px solid ${COLORS.grid}`, borderRadius: 6, color: '#e5e7eb' }}
                            itemStyle={{ color: '#e5e7eb' }}
                            formatter={(value: any, name: any) => (name === 'count' ? [value, 'Articles'] : [value, name])}
                            labelFormatter={(label) => {
                              const item = subDirData.find(d => d.name === label);
                              return `${label} · peak ${item?.peakTime || 'N/A'}`;
                            }}
                          />
                          <Bar dataKey="count" radius={[0, 3, 3, 0]} barSize={18} cursor="pointer">
                            {subDirData.map((entry, index) => (
                              <Cell
                                key={`cell-${index}`}
                                fill={COLORS.accent}
                                fillOpacity={filterSubDir === null || filterSubDir === entry.name ? 1 : 0.45}
                                stroke={filterSubDir === entry.name ? COLORS.selected : 'none'}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </ChartCard>

                  <ChartCard
                    title="Articles by hour"
                    subtitle="Click an hour to filter."
                    extra={
                      <label className="flex items-center gap-2 text-sm text-subtle">
                        Subsection
                        <select
                          value={filterSubDir || ''}
                          onChange={(e) => setFilterSubDir(e.target.value || null)}
                          className="bg-canvas border border-line rounded-md px-2 py-1 text-sm text-fg focus:border-accent outline-none max-w-[220px]"
                        >
                          <option value="">All subsections</option>
                          {allSubDirs.map(s => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                    }
                  >
                    <div className="h-[300px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={hourlyData}
                          onClick={(data: any) => {
                            if (data && data.activePayload) {
                              setFilterHour(data.activePayload[0].payload.hourNum);
                            }
                          }}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={COLORS.grid} />
                          <XAxis dataKey="hour" tick={{ fontSize: 12, fill: COLORS.tick }} axisLine={{ stroke: COLORS.grid }} />
                          <YAxis tick={{ fontSize: 12, fill: COLORS.tick }} axisLine={{ stroke: COLORS.grid }} allowDecimals={false} />
                          <Tooltip
                            cursor={{ fill: 'rgba(96, 165, 250, 0.08)' }}
                            content={({ active, payload, label }) => {
                              if (active && payload && payload.length) {
                                const data: any = payload[0].payload;
                                return (
                                  <div className="bg-panel border border-line rounded-md p-3 space-y-1 text-sm text-fg">
                                    <p className="font-medium pb-1 mb-1 border-b border-line">{label}</p>
                                    <p>Articles: <span className="font-semibold">{payload[0].value}</span></p>
                                    {data?.activeSubnode && data.activeSubnode !== 'N/A' && (
                                      <p className="text-xs text-subtle">Top subsection: {data.activeSubnode}</p>
                                    )}
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          <Bar dataKey="count" radius={[3, 3, 0, 0]} cursor="pointer">
                            {hourlyData.map((entry, index) => (
                              <Cell
                                key={`cell-hour-${index}`}
                                fill={COLORS.accent}
                                fillOpacity={filterHour === null || filterHour === entry.hourNum ? 1 : 0.45}
                                stroke={filterHour === entry.hourNum ? COLORS.selected : 'none'}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </ChartCard>
                </div>

                {/* Data table */}
                <section className="bg-panel border border-line rounded-lg overflow-hidden">
                  <div className="p-5 border-b border-line flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <h2 className="font-semibold">Articles</h2>
                      <p className="text-sm text-subtle">{sortedArticles.length} rows shown</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-subtle" />
                        <input
                          type="text"
                          placeholder="Search title or URL"
                          aria-label="Search articles"
                          value={filter}
                          onChange={(e) => setFilter(e.target.value)}
                          className="pl-9 pr-3 py-2 w-56 rounded-md bg-canvas border border-line text-fg text-sm placeholder:text-subtle focus:border-accent outline-none"
                        />
                      </div>
                      <button
                        onClick={exportToExcel}
                        className="flex items-center gap-2 px-3 py-2 rounded-md border border-accent text-accent text-sm hover:bg-accent/10"
                      >
                        <Download className="w-4 h-4" />
                        Export XLSX
                      </button>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-raised text-subtle">
                        <tr>
                          <TableHead label="Title" sortKey="title" currentSort={sortConfig} onSort={handleSort} />
                          <TableHead label="URL pattern" sortKey="structureType" currentSort={sortConfig} onSort={handleSort} />
                          <TableHead label="Section" sortKey="topLevelDir" currentSort={sortConfig} onSort={handleSort} />
                          <TableHead label="Subsection" sortKey="subDir" currentSort={sortConfig} onSort={handleSort} />
                          <TableHead label="Date" sortKey="pubDateOnly" currentSort={sortConfig} onSort={handleSort} />
                          <TableHead label="Time" sortKey="pubTime" currentSort={sortConfig} onSort={handleSort} />
                          <th className="px-4 py-3 font-medium">Link</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {sortedArticles.map((article, idx) => (
                          <tr key={idx} className="hover:bg-raised/60">
                            <td className="px-4 py-3 max-w-md">
                              <p className="line-clamp-2 text-fg">{article.title}</p>
                            </td>
                            <td className="px-4 py-3">
                              <span
                                title={STRUCTURE_HELP[article.structureType]}
                                className={cn(
                                  'text-xs px-2 py-0.5 rounded-full border whitespace-nowrap',
                                  article.structureType === 'UUID' && 'border-accent/60 text-accent',
                                  article.structureType === 'NumericId' && 'border-warn/60 text-warn',
                                  article.structureType === 'Other' && 'border-line text-subtle',
                                )}
                              >
                                {STRUCTURE_LABELS[article.structureType]}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-subtle font-mono text-xs">{article.topLevelDir}</td>
                            <td className="px-4 py-3 text-subtle font-mono text-xs">{article.subDir}</td>
                            <td className="px-4 py-3 text-subtle whitespace-nowrap">{article.pubDateOnly}</td>
                            <td className="px-4 py-3 text-subtle whitespace-nowrap">{article.pubTime}</td>
                            <td className="px-4 py-3">
                              <a
                                href={article.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open ${article.title}`}
                                className="text-subtle hover:text-accent"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}

            {/* Skipped entries */}
            {result.skipped.length > 0 && (
              <section className="bg-panel border border-line rounded-lg overflow-hidden">
                <div className="p-4 border-b border-line flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-warn" />
                  <h2 className="text-sm font-medium">Skipped entries ({result.skipped.length})</h2>
                </div>
                <div className="max-h-48 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <tbody className="divide-y divide-line">
                      {result.skipped.map((skip, idx) => (
                        <tr key={idx}>
                          <td className="px-4 py-2 font-mono break-all text-subtle">{skip.url}</td>
                          <td className="px-4 py-2 text-fg/90">{skip.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}

        {!result && !loading && !error && (
          <div className="text-center py-20 space-y-2">
            <FileText className="w-12 h-12 text-subtle mx-auto" />
            <p className="font-medium">No sitemap analyzed yet</p>
            <p className="text-sm text-subtle">
              {config.demo ? 'Load the demo sitemap to see an example.' : 'Paste a news sitemap URL above to start.'}
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

function KPICard({ title, value, icon, subtitle, onClick, active, className }: {
  title: string;
  value: string | number;
  icon: React.ReactNode;
  subtitle: string;
  onClick?: () => void;
  active?: boolean;
  className?: string;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={cn(
        'bg-panel border border-line rounded-lg p-4 flex items-start gap-3 text-left min-w-0',
        onClick && 'hover:border-accent cursor-pointer',
        active && 'border-accent ring-1 ring-accent/50 bg-accent/10',
        className,
      )}
    >
      <div className="shrink-0">{icon}</div>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-subtle truncate">{title}</p>
        <p className="text-lg font-semibold mt-0.5 break-words leading-snug">{value}</p>
        <p className="text-xs text-subtle mt-1">{subtitle}</p>
      </div>
    </Tag>
  );
}

function ChartCard({ title, subtitle, children, extra }: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  extra?: React.ReactNode;
}) {
  return (
    <section className="bg-panel border border-line rounded-lg p-5">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm text-subtle mt-0.5">{subtitle}</p>
        </div>
        {extra}
      </div>
      {children}
    </section>
  );
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-panel border border-accent/50 text-sm">
      {label}
      <button onClick={onRemove} aria-label={`Remove filter ${label}`} className="text-subtle hover:text-fg">
        <X className="w-3.5 h-3.5" />
      </button>
    </span>
  );
}

function TableHead({ label, sortKey, currentSort, onSort }: {
  label: string;
  sortKey: keyof NewsArticle;
  currentSort: { key: keyof NewsArticle; direction: 'asc' | 'desc' } | null;
  onSort: (key: keyof NewsArticle) => void;
}) {
  const isActive = currentSort?.key === sortKey;
  return (
    <th
      onClick={() => onSort(sortKey)}
      className="px-4 py-3 font-medium cursor-pointer hover:text-fg whitespace-nowrap select-none"
    >
      <div className="flex items-center gap-1">
        {label}
        <span className={cn(isActive ? 'opacity-100' : 'opacity-30')}>
          {isActive && currentSort?.direction === 'desc' ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </span>
      </div>
    </th>
  );
}

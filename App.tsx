import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Cell
} from 'recharts';
import ExcelJS from 'exceljs';
import { 
  Search, Upload, Download, AlertCircle,
  Clock, FileText, LayoutGrid, Activity, ChevronDown, ChevronUp,
  ExternalLink, Trash2, Info, LogOut, Lock, User as UserIcon
} from 'lucide-react';
import { format } from 'date-fns';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { parseSitemap } from './sitemapParser';
import { NewsArticle, SitemapAnalysisResult, SkippedEntry } from './types';

interface AuthUser {
  uid: string;
  email: string;
}

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SitemapAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isIndex, setIsIndex] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ key: keyof NewsArticle; direction: 'asc' | 'desc' } | null>(null);
  const [filter, setFilter] = useState('');
  const [filterNode, setFilterNode] = useState<string | null>(null);
  const [filterSubDir, setFilterSubDir] = useState<string | null>(null);
  const [filterHour, setFilterHour] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/auth/me')
      .then(res => res.ok ? res.json() : null)
      .then(data => setUser(data?.user ?? null))
      .catch(() => null)
      .finally(() => setAuthLoading(false));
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
      if (!res.ok) throw new Error(data.error || 'Authentication failed');
      setUser(data.user);
    } catch (err: any) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      setUser(null);
      setResult(null);
      setUrl('');
    } catch (err: any) {
      console.error('Logout error', err);
    }
  };

  const fetchSitemap = async (sitemapUrl: string) => {
    const response = await fetch(`/api/proxy-sitemap?url=${encodeURIComponent(sitemapUrl)}`);
    if (!response.ok) throw new Error(`Failed to fetch sitemap: ${response.statusText}`);
    return response.text();
  };

  const handleAnalyze = async (inputXml?: string) => {
    setLoading(true);
    setError(null);
    setResult(null);
    setIsIndex(false);

    try {
      let xml = inputXml;
      if (!xml && url) {
        xml = await fetchSitemap(url);
      }

      if (!xml) throw new Error("No XML content provided");

      const analysis = await parseSitemap(xml, fetchSitemap);
      setResult(analysis);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const xml = event.target?.result as string;
      handleAnalyze(xml);
    };
    reader.readAsText(file);
  };

  const exportToExcel = async () => {
    if (!result) return;
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Articles');
    worksheet.columns = [
      { header: 'Title', key: 'title' },
      { header: 'Top-level Directory', key: 'topLevelDir' },
      { header: 'Subdirectory', key: 'subDir' },
      { header: 'URL Structure', key: 'structureType' },
      { header: 'Publication Date', key: 'pubDateOnly' },
      { header: 'Publication Time', key: 'pubTime' },
      { header: 'Full URL', key: 'url' },
    ];
    result.articles.forEach(a => worksheet.addRow({
      title: a.title, topLevelDir: a.topLevelDir, subDir: a.subDir,
      structureType: a.structureType, pubDateOnly: a.pubDateOnly,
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

  const filteredArticles = useMemo(() => {
    if (!result) return [];
    let items = [...result.articles];
    
    if (filter) {
      items = items.filter(a => 
        a.title.toLowerCase().includes(filter.toLowerCase()) || 
        a.url.toLowerCase().includes(filter.toLowerCase()) ||
        a.subDir.toLowerCase().includes(filter.toLowerCase())
      );
    }

    if (filterNode) items = items.filter(a => a.topLevelDir === filterNode);
    if (filterSubDir) items = items.filter(a => a.subDir === filterSubDir);
    if (filterHour !== null) items = items.filter(a => a.pubHour === filterHour);

    return items;
  }, [result, filter, filterNode, filterSubDir, filterHour]);

  const sortedArticles = useMemo(() => {
    let items = [...filteredArticles];
    if (sortConfig) {
      items.sort((a, b) => {
        const aValue = a[sortConfig.key];
        const bValue = b[sortConfig.key];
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
      direction: prev?.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

  const subDirData = useMemo(() => {
    if (!result) return [];
    // For cross-filtering: respect node and hour filters, but not subDir filter
    let items = result.articles;
    if (filterNode) items = items.filter(a => a.topLevelDir === filterNode);
    if (filterHour !== null) items = items.filter(a => a.pubHour === filterHour);

    const counts: Record<string, { count: number; topDir: string; hours: Record<number, number> }> = {};
    items.forEach(a => {
      if (!counts[a.subDir]) {
        counts[a.subDir] = { count: 0, topDir: a.topLevelDir, hours: {} };
      }
      counts[a.subDir].count++;
      counts[a.subDir].hours[a.pubHour] = (counts[a.subDir].hours[a.pubHour] || 0) + 1;
    });

    return Object.entries(counts)
      .map(([name, data]) => {
        const peakHour = parseInt(Object.entries(data.hours).reduce((a, b) => b[1] > a[1] ? b : a)[0]);
        return { 
          name, 
          count: data.count, 
          topDir: data.topDir,
          peakTime: `${peakHour.toString().padStart(2, '0')}:00`
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [result, filterNode, filterHour]);

  const allSubDirs = useMemo(() => {
    if (!result) return [];
    return Array.from(new Set(result.articles.map(a => a.subDir)))
      .sort();
  }, [result]);

  const hourlyData = useMemo(() => {
    if (!result) return [];
    // For cross-filtering: respect node and subDir filters, but not hour filter
    let items = result.articles;
    if (filterNode) items = items.filter(a => a.topLevelDir === filterNode);
    if (filterSubDir) items = items.filter(a => a.subDir === filterSubDir);

    const counts: Record<number, { count: number; subNodes: Record<string, number> }> = {};
    for (let i = 0; i < 24; i++) counts[i] = { count: 0, subNodes: {} };
    
    items.forEach(a => {
      counts[a.pubHour].count++;
      counts[a.pubHour].subNodes[a.subDir] = (counts[a.pubHour].subNodes[a.subDir] || 0) + 1;
    });

    return Object.entries(counts).map(([hour, data]) => {
      const mostActiveSubAtHour = Object.entries(data.subNodes).length > 0
        ? Object.entries(data.subNodes).reduce((a, b) => b[1] > a[1] ? b : a)[0]
        : 'N/A';
        
      return { 
        hour: `${hour.toString().padStart(2, '0')}:00`, 
        count: data.count,
        hourNum: parseInt(hour),
        activeSubnode: mostActiveSubAtHour
      };
    });
  }, [result, filterNode, filterSubDir]);

  const clearFilters = () => {
    setFilterNode(null);
    setFilterSubDir(null);
    setFilterHour(null);
    setFilter('');
  };

  const matrixGreen = '#00FF41';
  const matrixDeep = '#003B00';

  if (authLoading) {
    return (
      <div className="min-h-screen bg-matrix-dark flex flex-col items-center justify-center font-mono">
        <Activity className="w-12 h-12 text-matrix-green animate-spin mb-4" />
        <p className="text-matrix-green animate-pulse uppercase tracking-[0.3em]">Synching.Identity...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-matrix-dark text-[#D1D1D1] font-mono flex items-center justify-center p-4 selection:bg-matrix-green selection:text-black">
        <div className="w-full max-w-md space-y-8">
          <div className="text-center">
            <div className="inline-block border border-matrix-green p-3 mb-6 relative">
              <div className="absolute -top-1 -left-1 w-2 h-2 bg-matrix-green" />
              <div className="absolute -top-1 -right-1 w-2 h-2 bg-matrix-green" />
              <div className="absolute -bottom-1 -left-1 w-2 h-2 bg-matrix-green" />
              <div className="absolute -bottom-1 -right-1 w-2 h-2 bg-matrix-green" />
              <Lock className="w-10 h-10 text-matrix-green" />
            </div>
            <h1 className="text-2xl font-bold tracking-[0.2em] text-matrix-green matrix-text-glow uppercase mb-2">
              Access.Gate
            </h1>
            <p className="text-matrix-deep text-xs uppercase tracking-widest">Identify.Yourself.To.The.System</p>
          </div>

          <form onSubmit={handleAuth} className="matrix-card space-y-6">
            <div className="space-y-4">
              <div className="relative">
                <UserIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-matrix-deep" />
                <input 
                  type="email" 
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="IDENTITY_EMAIL..."
                  className="w-full pl-10 pr-4 py-3 bg-black border border-matrix-deep text-matrix-green focus:border-matrix-green outline-none transition-all placeholder:text-matrix-deep"
                />
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-matrix-deep" />
                <input 
                  type="password" 
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="PASSCODE..."
                  className="w-full pl-10 pr-4 py-3 bg-black border border-matrix-deep text-matrix-green focus:border-matrix-green outline-none transition-all placeholder:text-matrix-deep"
                />
              </div>
            </div>

            {authError && (
              <div className="flex items-start gap-2 text-red-500 text-[10px] uppercase leading-tight bg-red-950/20 p-2 border border-red-500/30">
                <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <button type="submit" className="matrix-button w-full !py-4 font-bold text-lg">
              INITIALIZE_SESSION
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-matrix-dark text-[#D1D1D1] font-mono selection:bg-matrix-green selection:text-black">
      {/* Header */}
      <header className="bg-black/80 border-b border-matrix-deep sticky top-0 z-10 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="border border-matrix-green p-1.5">
              <Activity className="w-5 h-5 text-matrix-green animate-pulse" />
            </div>
            <h1 className="text-lg font-bold tracking-[0.2em] text-matrix-green matrix-text-glow uppercase">
              Sitemap.Analyzer.v1.0
            </h1>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden md:flex flex-col items-end mr-2 text-[9px] text-matrix-deep uppercase tracking-tighter">
              <span className="text-matrix-green/60">Operator: {user.email}</span>
              <span>Session: Active</span>
            </div>
            <button 
              onClick={() => fileInputRef.current?.click()}
              className="matrix-button !px-3 h-9"
              title="Upload XML"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            <input 
              type="file" 
              ref={fileInputRef} 
              onChange={handleFileUpload} 
              className="hidden" 
              accept=".xml" 
            />
            <button 
              onClick={handleLogout}
              className="matrix-button !border-red-900 !text-red-500 hover:!bg-red-500/10 h-9 !px-3"
              title="End Session"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Input Section */}
        <section className="matrix-card">
          <div className="max-w-3xl mx-auto">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-2 h-2 bg-matrix-green rounded-full animate-ping" />
              <span className="text-[10px] uppercase tracking-widest text-matrix-green">System.Input.Required</span>
            </div>
            <div className="flex gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-matrix-deep" />
                <input 
                  type="url" 
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="ENTER_SITEMAP_URL_HERE..."
                  className="w-full pl-10 pr-4 py-3 bg-black border border-matrix-deep text-matrix-green focus:border-matrix-green outline-none transition-all placeholder:text-matrix-deep"
                />
              </div>
              <button 
                onClick={() => handleAnalyze()}
                disabled={loading || !url}
                className="matrix-button !px-10 !py-3 disabled:opacity-30"
              >
                {loading ? 'EXECUTING...' : 'ANALYZE'}
              </button>
            </div>
          </div>
        </section>

        {error && (
          <div className="bg-red-950/30 border border-red-500/50 p-4 rounded-none flex items-start gap-3 text-red-400">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold uppercase tracking-tighter">System.Error</p>
              <p className="text-xs opacity-90 font-mono">{error}</p>
            </div>
          </div>
        )}

        {result && (
          <>
            {/* KPIs */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
              <KPICard 
                title="Total.Articles" 
                value={filteredArticles.length} 
                icon={<FileText className="w-5 h-5 text-matrix-green" />}
                subtitle={filterNode || filterSubDir || filterHour !== null ? "Filtered.Count" : "Parsed.Count"}
              />
              <KPICard 
                title="Active.Node" 
                value={result.mostActiveNode} 
                icon={<LayoutGrid className="w-5 h-5 text-matrix-green" />}
                subtitle="Primary.Section"
                onClick={() => setFilterNode(result.mostActiveNode)}
                active={filterNode === result.mostActiveNode}
              />
              <KPICard 
                className="lg:col-span-2"
                title="Active.Subnode" 
                value={result.mostActiveSubNode} 
                icon={<LayoutGrid className="w-5 h-5 text-matrix-green" />}
                subtitle="Secondary.Section"
                onClick={() => setFilterSubDir(result.mostActiveSubNode)}
                active={filterSubDir === result.mostActiveSubNode}
              />
              <KPICard 
                title="Peak.Cycle" 
                value={`${result.peakHour.toString().padStart(2, '0')}:00`} 
                icon={<Activity className="w-5 h-5 text-matrix-green" />}
                subtitle="Max.Output"
                onClick={() => setFilterHour(result.peakHour)}
                active={filterHour === result.peakHour}
              />
              <KPICard 
                title="Time.Window" 
                value={result.dateRange ? `${format(result.dateRange.start, 'dd/MM')} - ${format(result.dateRange.end, 'dd/MM')}` : 'N/A'} 
                icon={<Clock className="w-5 h-5 text-matrix-green" />}
                subtitle={result.dateRange ? format(result.dateRange.start, 'yyyy') : ''}
              />
            </div>

            {/* Filter Status */}
            {(filterNode || filterSubDir || filterHour !== null) && (
              <div className="flex items-center gap-4 bg-matrix-green/5 border border-matrix-green/20 p-3">
                <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-matrix-green">
                  <Info className="w-3.5 h-3.5" />
                  Active.Filters:
                </div>
                <div className="flex flex-wrap gap-2">
                  {filterNode && (
                    <span className="px-2 py-0.5 border border-matrix-green text-[9px] uppercase flex items-center gap-2">
                      Node: {filterNode}
                      <Trash2 className="w-3 h-3 cursor-pointer hover:text-white" onClick={() => setFilterNode(null)} />
                    </span>
                  )}
                  {filterSubDir && (
                    <span className="px-2 py-0.5 border border-matrix-green text-[9px] uppercase flex items-center gap-2">
                      Subnode: {filterSubDir}
                      <Trash2 className="w-3 h-3 cursor-pointer hover:text-white" onClick={() => setFilterSubDir(null)} />
                    </span>
                  )}
                  {filterHour !== null && (
                    <span className="px-2 py-0.5 border border-matrix-green text-[9px] uppercase flex items-center gap-2">
                      Hour: {filterHour.toString().padStart(2, '0')}:00
                      <Trash2 className="w-3 h-3 cursor-pointer hover:text-white" onClick={() => setFilterHour(null)} />
                    </span>
                  )}
                  <button 
                    onClick={clearFilters}
                    className="text-[9px] uppercase underline hover:text-white transition-colors ml-2"
                  >
                    Clear.All
                  </button>
                </div>
              </div>
            )}

            {/* Charts */}
            <div className="grid grid-cols-1 gap-8">
              <ChartCard title="Section.Distribution" subtitle="Articles.Per.Subdirectory (Click.To.Filter)">
                <div style={{ height: `${Math.max(400, subDirData.length * 30)}px` }} className="w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart 
                      data={subDirData} 
                      layout="vertical" 
                      margin={{ left: 60, right: 40 }}
                      onClick={(data) => {
                        if (data && data.activePayload) {
                          setFilterSubDir(data.activePayload[0].payload.name);
                        }
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke="#003B00" />
                      <XAxis type="number" hide />
                      <YAxis 
                        dataKey="name" 
                        type="category" 
                        width={180} 
                        tick={{ fontSize: 10, fill: '#00FF41', fontFamily: 'JetBrains Mono' }}
                        axisLine={{ stroke: '#003B00' }}
                        tickLine={{ stroke: '#003B00' }}
                      />
                      <Tooltip 
                        cursor={{ fill: 'rgba(0, 255, 65, 0.05)' }}
                        contentStyle={{ backgroundColor: '#000', border: '1px solid #00FF41', borderRadius: '0', color: '#00FF41' }}
                        itemStyle={{ color: '#00FF41' }}
                        formatter={(value: any, name: any, props: any) => {
                          if (name === 'count') return [value, 'Articles'];
                          return [value, name];
                        }}
                        labelFormatter={(label) => {
                          const item = subDirData.find(d => d.name === label);
                          return `${label} (Peak: ${item?.peakTime || 'N/A'})`;
                        }}
                      />
                      <Bar dataKey="count" radius={[0, 2, 2, 0]} barSize={16} cursor="pointer">
                        {subDirData.map((entry, index) => (
                          <Cell 
                            key={`cell-${index}`} 
                            fill={matrixGreen} 
                            fillOpacity={filterSubDir === entry.name ? 1 : 0.6}
                            stroke={filterSubDir === entry.name ? '#fff' : 'none'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard 
                title="Publishing.Pattern" 
                subtitle="Hourly.Output.Cycle (Click.To.Filter)"
                extra={
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] text-matrix-deep uppercase">Filter.Subnode:</span>
                    <select 
                      value={filterSubDir || ''} 
                      onChange={(e) => setFilterSubDir(e.target.value || null)}
                      className="bg-black border border-matrix-deep text-matrix-green text-[10px] py-1 px-2 outline-none focus:border-matrix-green transition-colors"
                    >
                      <option value="">ALL_SUBNODES</option>
                      {allSubDirs.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                }
              >
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart 
                      data={hourlyData}
                      onClick={(data) => {
                        if (data && data.activePayload) {
                          setFilterHour(data.activePayload[0].payload.hourNum);
                        }
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#003B00" />
                      <XAxis dataKey="hour" tick={{ fontSize: 10, fill: '#00FF41', fontFamily: 'JetBrains Mono' }} axisLine={{ stroke: '#003B00' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#00FF41', fontFamily: 'JetBrains Mono' }} axisLine={{ stroke: '#003B00' }} />
                      <Tooltip 
                        cursor={{ fill: 'rgba(0, 255, 65, 0.05)' }}
                        content={({ active, payload, label }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0].payload;
                            return (
                              <div className="bg-black border border-matrix-green p-3 space-y-1 text-matrix-green font-mono">
                                <p className="font-bold border-b border-matrix-deep pb-1 mb-1">{label}</p>
                                <p className="text-xs">Articles: <span className="font-bold">{payload[0].value}</span></p>
                                {data?.activeSubnode && data.activeSubnode !== 'N/A' && (
                                  <p className="text-[9px] uppercase text-matrix-deep">
                                    Peak.Subnode: <span className="text-matrix-green">{data.activeSubnode}</span>
                                  </p>
                                )}
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Bar dataKey="count" fill={matrixGreen} radius={[2, 2, 0, 0]} cursor="pointer">
                        {hourlyData.map((entry, index) => (
                          <Cell 
                            key={`cell-hour-${index}`} 
                            fill={matrixGreen} 
                            fillOpacity={filterHour === entry.hourNum ? 1 : 0.4}
                            stroke={filterHour === entry.hourNum ? '#fff' : 'none'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>
            </div>

            {/* Data Table */}
            <section className="matrix-card !p-0 overflow-hidden">
              <div className="p-6 border-b border-matrix-deep flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-bold uppercase tracking-widest text-matrix-green">Data.Stream</h2>
                  <p className="text-[10px] text-matrix-deep uppercase">Full.Inventory.Dump</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-matrix-deep" />
                    <input 
                      type="text" 
                      placeholder="FILTER_STREAM..." 
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      className="pl-9 pr-4 py-1.5 bg-black border border-matrix-deep text-matrix-green text-xs focus:border-matrix-green outline-none w-48"
                    />
                  </div>
                  <button 
                    onClick={exportToExcel}
                    className="matrix-button !py-1.5"
                  >
                    <Download className="w-3.5 h-3.5 mr-2 inline" />
                    Export.XLSX
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-black/60 border-b border-matrix-deep">
                      <TableHead label="Title" sortKey="title" currentSort={sortConfig} onSort={handleSort} />
                      <TableHead label="Structure" sortKey="structureType" currentSort={sortConfig} onSort={handleSort} />
                      <TableHead label="Top.Dir" sortKey="topLevelDir" currentSort={sortConfig} onSort={handleSort} />
                      <TableHead label="Sub.Dir" sortKey="subDir" currentSort={sortConfig} onSort={handleSort} />
                      <TableHead label="Date" sortKey="pubDateOnly" currentSort={sortConfig} onSort={handleSort} />
                      <TableHead label="Time" sortKey="pubTime" currentSort={sortConfig} onSort={handleSort} />
                      <th className="px-6 py-4 text-[10px] font-bold text-matrix-deep uppercase tracking-widest">Link</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-matrix-deep/30">
                    {sortedArticles.map((article, idx) => (
                      <tr key={idx} className="hover:bg-matrix-green/5 transition-colors group">
                        <td className="px-6 py-4">
                          <p className="text-xs font-medium line-clamp-2 max-w-md group-hover:text-matrix-green">{article.title}</p>
                        </td>
                        <td className="px-6 py-4">
                          <span className={cn(
                            "text-[9px] px-1.5 py-0.5 border uppercase font-bold",
                            article.structureType === 'UUID' ? "border-matrix-green text-matrix-green" : 
                            article.structureType === 'NumericId' ? "border-red-500 text-red-500" : 
                            "border-matrix-deep text-matrix-deep"
                          )}>
                            {article.structureType}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-[10px] text-matrix-deep group-hover:text-matrix-green/60">
                            {article.topLevelDir}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-[10px] text-matrix-deep group-hover:text-matrix-green/60">{article.subDir}</span>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-[10px] text-matrix-deep group-hover:text-matrix-green/60">{article.pubDateOnly}</span>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-[10px] text-matrix-deep group-hover:text-matrix-green/60">{article.pubTime}</span>
                        </td>
                        <td className="px-6 py-4">
                          <a 
                            href={article.url} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="text-matrix-deep hover:text-matrix-green transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Skipped Entries */}
            {result.skipped.length > 0 && (
              <section className="matrix-card !p-0 border-red-900/30">
                <div className="p-4 border-b border-red-900/30 bg-red-950/10">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-red-500" />
                    <h2 className="text-xs font-bold text-red-500 uppercase tracking-widest">Corrupted.Data.Nodes ({result.skipped.length})</h2>
                  </div>
                </div>
                <div className="max-h-48 overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <tbody className="divide-y divide-red-900/10">
                      {result.skipped.map((skip, idx) => (
                        <tr key={idx} className="text-[10px]">
                          <td className="px-6 py-2 text-red-900 font-mono break-all">{skip.url}</td>
                          <td className="px-6 py-2 text-red-700 uppercase">{skip.reason}</td>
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
          <div className="flex flex-col items-center justify-center py-32 text-center space-y-6">
            <div className="border border-matrix-deep p-8 relative">
              <div className="absolute -top-1 -left-1 w-2 h-2 bg-matrix-green" />
              <div className="absolute -top-1 -right-1 w-2 h-2 bg-matrix-green" />
              <div className="absolute -bottom-1 -left-1 w-2 h-2 bg-matrix-green" />
              <div className="absolute -bottom-1 -right-1 w-2 h-2 bg-matrix-green" />
              <FileText className="w-16 h-16 text-matrix-deep" />
            </div>
            <div className="space-y-2">
              <h3 className="text-lg font-bold text-matrix-green uppercase tracking-[0.3em]">Awaiting.Data.Stream</h3>
              <p className="text-matrix-deep text-xs uppercase tracking-widest max-w-sm mx-auto">Initialize analysis by providing a valid sitemap source.</p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function KPICard({ title, value, icon, subtitle, onClick, active, className }: { title: string; value: string | number; icon: React.ReactNode; subtitle: string; onClick?: () => void; active?: boolean; className?: string }) {
  return (
    <div 
      onClick={onClick}
      className={cn(
        "matrix-card flex items-start gap-4 group transition-all duration-300",
        onClick && "cursor-pointer hover:bg-matrix-green/10",
        active && "border-matrix-green bg-matrix-green/10 ring-1 ring-matrix-green/50",
        className
      )}
    >
      <div className={cn(
        "p-2 border transition-colors shrink-0",
        active ? "border-matrix-green bg-matrix-green/20" : "border-matrix-deep group-hover:border-matrix-green"
      )}>
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className={cn(
          "text-[10px] font-bold uppercase tracking-widest transition-colors truncate",
          active ? "text-matrix-green" : "text-matrix-deep group-hover:text-matrix-green/60"
        )}>{title}</p>
        <p className="text-lg font-bold text-matrix-green mt-1 matrix-text-glow break-all leading-tight">
          {value}
        </p>
        <p className="text-[9px] text-matrix-deep uppercase mt-1">{subtitle}</p>
      </div>
    </div>
  );
}

function ChartCard({ title, subtitle, children, extra }: { title: string; subtitle: string; children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <section className="matrix-card">
      <div className="mb-8 border-l-2 border-matrix-green pl-4 flex items-start justify-between">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-widest text-matrix-green">{title}</h2>
          <p className="text-[10px] text-matrix-deep uppercase tracking-widest mt-1">{subtitle}</p>
        </div>
        {extra}
      </div>
      {children}
    </section>
  );
}

function TableHead({ label, sortKey, currentSort, onSort }: { label: string; sortKey: keyof NewsArticle; currentSort: any; onSort: any }) {
  const isActive = currentSort?.key === sortKey;
  return (
    <th 
      onClick={() => onSort(sortKey)}
      className="px-6 py-4 text-[10px] font-bold text-matrix-deep uppercase tracking-widest cursor-pointer hover:text-matrix-green transition-colors group"
    >
      <div className="flex items-center gap-1">
        {label}
        <span className={cn("transition-opacity", isActive ? "opacity-100" : "opacity-0 group-hover:opacity-50")}>
          {isActive && currentSort.direction === 'desc' ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
        </span>
      </div>
    </th>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookmarkCheck,
  BookmarkPlus,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Filter,
  HelpCircle,
  Layers,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { FilterState, PharmaEvent, WorkbenchPayload } from './types';
import {
  DEFAULT_FILTERS,
  buildMultiBriefText,
  filterAndSortEvents,
  formatDateWithPrecision,
  getActiveFilterChips,
  getClassificationBadgeClass,
  getEvidenceBadgeClass,
  getPolicyStatusBadgeClass,
  qualifiesAsTodayNews,
} from './utils/workbenchLogic';
import { EventDetailView } from './components/EventDetailView';
import { MfpExplorerView } from './components/MfpExplorerView';

type ActiveTab = 'home' | 'explorer' | 'calendar' | 'mfp' | 'runs';
type SnapshotChoice = 'rolling' | 'r02' | 'r01';

const SNAPSHOT_URLS: Record<SnapshotChoice, string> = {
  rolling: './data/workbench_db.json',
  r02: './data/snapshots/snapshot_2026-12-01_1130ET.json',
  r01: './data/snapshots/snapshot_2026-12-01_0700ET.json',
};

export default function App() {
  const [snapshotChoice, setSnapshotChoice] = useState<SnapshotChoice>('rolling');
  const [data, setData] = useState<WorkbenchPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [savedScrollY, setSavedScrollY] = useState(0);
  const [basketIds, setBasketIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('ap_brief_basket');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [basketOpen, setBasketOpen] = useState(false);
  const [basketMode, setBasketMode] = useState<'executive' | 'mba'>('executive');
  const [basketCopied, setBasketCopied] = useState(false);

  const loadSnapshot = async (choice: SnapshotChoice) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const resp = await fetch(`${SNAPSHOT_URLS[choice]}?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json: WorkbenchPayload = await resp.json();
      setData(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载公开数据失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSnapshot(snapshotChoice);
  }, [snapshotChoice]);

  useEffect(() => {
    try {
      localStorage.setItem('ap_brief_basket', JSON.stringify(basketIds));
    } catch {
      // Ignore storage quota issues
    }
  }, [basketIds]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (basketOpen) setBasketOpen(false);
        else if (selectedEventId) handleBackToList();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedEventId, basketOpen, savedScrollY]);

  const handleOpenEvent = (eventId: string) => {
    setSavedScrollY(window.scrollY);
    setSelectedEventId(eventId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToList = () => {
    setSelectedEventId(null);
    setTimeout(() => window.scrollTo({ top: savedScrollY }), 0);
  };

  const toggleBasket = (eventId: string) => {
    setBasketIds((prev) =>
      prev.includes(eventId) ? prev.filter((id) => id !== eventId) : [...prev, eventId]
    );
  };

  const targetDateEt = data?.meta.cutoff_et.slice(0, 10) || '2026-12-01';

  const facets = useMemo(() => {
    if (!data) return { topics: [], companies: [], products: [], payers: [], roles: [] };
    const topics = new Set<string>();
    const companies = new Set<string>();
    const products = new Set<string>();
    const payers = new Set<string>();
    const roles = new Set<string>();
    for (const e of data.events) {
      e.topics.forEach((t) => topics.add(t));
      e.impacted_entities.companies.forEach((c) => companies.add(c));
      e.impacted_entities.products.forEach((p) => products.add(p));
      e.impacted_entities.payers.forEach((p) => payers.add(p));
      e.impacted_entities.roles.forEach((r) => roles.add(r));
    }
    return {
      topics: [...topics].sort(),
      companies: [...companies].sort(),
      products: [...products].sort(),
      payers: [...payers].sort(),
      roles: [...roles].sort(),
    };
  }, [data]);

  const filteredEvents = useMemo(() => {
    if (!data) return [];
    return filterAndSortEvents(data.events, data.claims, filters, targetDateEt);
  }, [data, filters, targetDateEt]);

  const activeChips = useMemo(() => getActiveFilterChips(filters), [filters]);

  if (loading && !data) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: '#475569' }}>
        正在加载 AccessPulse US 美国制药商业情报晨报...
      </div>
    );
  }

  if (!data) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: '#be123c' }}>
        加载失败：{errorMsg || '无法读取数据快照'}
      </div>
    );
  }

  const todayNewEvents = data.events
    .filter((e) => qualifiesAsTodayNews(e, targetDateEt))
    .sort((a, b) => b.commercial_impact_score - a.commercial_impact_score);
  const effectiveTodayEvents = data.events.filter((e) => e.is_effective_today);
  const past7dEvents = data.events
    .filter((e) => e.is_in_7d_window && e.classification !== 'duplicate_only')
    .sort((a, b) => b.commercial_impact_score - a.commercial_impact_score);
  const upcoming90dEvents = data.events
    .filter((e) => e.is_in_90d_calendar)
    .sort((a, b) => (a.dates.effective_date || '9999-12-31').localeCompare(b.dates.effective_date || '9999-12-31'));
  const uncertaintyEvents = data.events
    .filter((e) => e.uncertainties.missing_evidence || e.classification === 'needs_verification' || e.time_uncertainty)
    .sort((a, b) => b.urgency_score - a.urgency_score);
  const mergedDupTotal = data.events.reduce((acc, e) => acc + (e.merged_duplicate_count || 0), 0);

  // Pick #1 must-read morning event: prefer today's top event, else effective today, else top 7d
  const heroEvent: PharmaEvent = todayNewEvents[0] || effectiveTodayEvents[0] || past7dEvents[0] || data.events[0];

  const selectedEvent: PharmaEvent | undefined = selectedEventId
    ? data.events.find((e) => e.event_id === selectedEventId)
    : undefined;

  const basketEvents = data.events.filter((e) => basketIds.includes(e.event_id));
  const multiBriefText = buildMultiBriefText(basketEvents, data.claims, basketMode, data.meta.cutoff_et);

  const handleCopyMultiBrief = async () => {
    try {
      await navigator.clipboard.writeText(multiBriefText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = multiBriefText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setBasketCopied(true);
    setTimeout(() => setBasketCopied(false), 2000);
  };

  const sortReasonLabel: Record<FilterState['sortBy'], string> = {
    priority: '按综合商业优先级排序（0.55×商业影响 + 0.45×紧迫度）',
    impact: '按商业影响分降序排序（优先高净价/高市场体量事件）',
    urgency: '按紧迫度降序排序（优先当日生效与近期截止）',
    announcement_date: '按事件/实质更新日期降序排序',
    effective_date: '按生效/目标日期升序排序（越近越靠前）',
  };

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-inner">
          <div>
            <h1 className="brand-title">
              <ShieldCheck size={20} />
              AccessPulse US｜美国制药商业情报
            </h1>
            <p className="brand-sub">
              手机 2 分钟晨报 · 10 分钟追原文 · Market Access &amp; Rutgers MBA
            </p>
          </div>
          <div className="topbar-actions">
            <select
              aria-label="切换数据版本"
              id="snapshot-selector"
              value={snapshotChoice}
              onChange={(e) => {
                setSelectedEventId(null);
                setSnapshotChoice(e.target.value as SnapshotChoice);
              }}
              style={{
                background: 'rgba(255,255,255,0.14)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.3)',
                borderRadius: 8,
                padding: '7px 10px',
                fontSize: '0.82rem',
                fontWeight: 600,
              }}
            >
              <option value="rolling" style={{ color: '#0f172a' }}>最新滚动版 (Rolling ET)</option>
              <option value="r02" style={{ color: '#0f172a' }}>R02 验收快照 (12/1 11:30 ET)</option>
              <option value="r01" style={{ color: '#0f172a' }}>R01 历史快照 (12/1 07:00 ET)</option>
            </select>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setBasketOpen(true)}
              id="btn-open-basket"
            >
              <BookmarkCheck size={15} /> 简报篮 ({basketEvents.length})
            </button>
            <a className="btn btn-ghost-dark" href="./data/events.csv" download="accesspulse_events.csv">
              <Download size={14} /> CSV
            </a>
          </div>
        </div>
      </header>

      {/* Required R02 Freshness, Cutoff, Full-Check & Gap Strip */}
      <div className="freshness-bar">
        <div className="freshness-inner">
          <div className="freshness-metrics">
            <span className="metric-pill">
              <Sparkles size={13} color="#1d4ed8" />
              实际发布时间：<strong id="meta-published-at">{data.meta.published_at_et || data.meta.last_run_et}</strong>
            </span>
            <span className="metric-pill">
              <CalendarClock size={13} color="#1d4ed8" />
              资料截止时间：<strong id="meta-cutoff-et">{data.meta.cutoff_et}</strong>
            </span>
            <span className="metric-pill">
              <CheckCircle2 size={13} color="#047857" />
              最近完整核查：<strong id="meta-last-full-success">{data.meta.last_full_success_et}</strong>
            </span>
            <span className="metric-pill">
              <Activity size={13} />
              覆盖：{data.meta.seven_day_window_start_et} — {data.meta.seven_day_window_end_et}
            </span>
            <span className="badge badge-slate">公开只读访问（0 Token）· 编辑/发布限本人或 CI 凭据</span>
          </div>
          {data.meta.gap_summary && (
            <div className="gap-strip" id="meta-gap-summary">
              <strong>仍有缺口范围：</strong>{data.meta.gap_summary}
            </div>
          )}
        </div>
      </div>

      {/* Desktop Navigation Tabs */}
      <nav className="nav-tabs" aria-label="主导航">
        <div className="nav-tabs-inner">
          <button
            type="button"
            className={`nav-tab ${activeTab === 'home' && !selectedEvent ? 'active' : ''}`}
            onClick={() => {
              setSelectedEventId(null);
              setActiveTab('home');
            }}
            id="tab-home"
          >
            <Sparkles size={15} /> 晨报首页（四大判断）
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'explorer' && !selectedEvent ? 'active' : ''}`}
            onClick={() => {
              setSelectedEventId(null);
              setActiveTab('explorer');
            }}
            id="tab-explorer"
          >
            <Filter size={15} /> 组合筛选与全部事件 ({data.events.length})
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'calendar' && !selectedEvent ? 'active' : ''}`}
            onClick={() => {
              setSelectedEventId(null);
              setActiveTab('calendar');
            }}
            id="tab-calendar"
          >
            <CalendarClock size={15} /> 90天政策时间轴 ({upcoming90dEvents.length})
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'mfp' && !selectedEvent ? 'active' : ''}`}
            onClick={() => {
              setSelectedEventId(null);
              setActiveTab('mfp');
            }}
            id="tab-mfp"
          >
            <Database size={15} /> IRA MFP 价格台账 ({data.cms_mfp_summary.length})
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'runs' && !selectedEvent ? 'active' : ''}`}
            onClick={() => {
              setSelectedEventId(null);
              setActiveTab('runs');
            }}
            id="tab-runs"
          >
            <Layers size={15} /> 更新日志与 Token 账本 ({data.pipeline_runs.length})
          </button>
        </div>
      </nav>

      <main className="main-content">
        {errorMsg && (
          <div className="callout callout-warn" role="alert">
            提示：{errorMsg}
          </div>
        )}

        {selectedEvent ? (
          <EventDetailView
            event={selectedEvent}
            claims={data.claims}
            inBasket={basketIds.includes(selectedEvent.event_id)}
            onToggleBasket={toggleBasket}
            onBack={handleBackToList}
          />
        ) : (
          <>
            {/* HOME VIEW */}
            {activeTab === 'home' && (
              <>
                {/* 2-MINUTE HERO CARD */}
                <section className="hero-card" aria-label="两分钟晨报头条">
                  <div className="hero-eyebrow">
                    <Sparkles size={14} /> 今天最值得看哪一件事？（2 分钟晨间必读）
                  </div>
                  <button
                    type="button"
                    className="event-title-btn"
                    style={{ fontSize: '1.12rem', marginBottom: 6 }}
                    onClick={() => handleOpenEvent(heroEvent.event_id)}
                    id="hero-event-btn"
                  >
                    {heroEvent.title_zh}
                  </button>
                  <div className="hero-grid">
                    <div className="hero-cell">
                      <div className="hero-cell-title">与以前相比具体改了什么？</div>
                      <div>{heroEvent.new_state || heroEvent.delta_from_prior_state}</div>
                    </div>
                    <div className="hero-cell">
                      <div className="hero-cell-title">影响哪个产品或计划？</div>
                      <div>
                        <strong>{heroEvent.impacted_entities.payers.slice(0, 2).join(' / ')}</strong>
                        <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>
                          产品：{heroEvent.impacted_entities.products.slice(0, 5).join(', ')}
                        </div>
                      </div>
                    </div>
                    <div className="hero-cell">
                      <div className="hero-cell-title">为什么现在要看？</div>
                      <div>{heroEvent.why_now || heroEvent.ranking_rationale}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => handleOpenEvent(heroEvent.event_id)}>
                      打开详情与原文定位 →
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${basketIds.includes(heroEvent.event_id) ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => toggleBasket(heroEvent.event_id)}
                    >
                      {basketIds.includes(heroEvent.event_id) ? <><BookmarkCheck size={14} /> 已在简报篮</> : <><BookmarkPlus size={14} /> 加入简报</>}
                    </button>
                    <span className={`badge ${getEvidenceBadgeClass(heroEvent.evidence_strength)}`}>{heroEvent.evidence_strength_label}</span>
                  </div>
                </section>

                <div className="kpi-grid">
                  <div className="kpi-card">
                    <div className="kpi-label">今日新动态（截止前）</div>
                    <div className="kpi-val" id="kpi-today-new">{todayNewEvents.length}</div>
                    <div className="kpi-sub">截止 {data.meta.cutoff_et.slice(11, 16)} ET</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">今日生效（2026-12-01）</div>
                    <div className="kpi-val" id="kpi-effective-today">{effectiveTodayEvents.length}</div>
                    <div className="kpi-sub">UHC 商业/儿科/特药月报</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">近 7 天主事件</div>
                    <div className="kpi-val" id="kpi-past-7d">{past7dEvents.length}</div>
                    <div className="kpi-sub">已归并 {mergedDupTotal} 篇重复</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">未来 90 天待准备</div>
                    <div className="kpi-val" id="kpi-upcoming-90d">{upcoming90dEvents.length}</div>
                    <div className="kpi-sub">含 12/5、12/15、1/1 节点</div>
                  </div>
                </div>

                <div className="judgment-grid">
                  {/* JUDGMENT 1 */}
                  <section className="panel" aria-label="判断一：今天先看什么">
                    <div className="panel-header">
                      <div>
                        <h2 className="panel-title">1. 今天先看什么？</h2>
                        <p className="panel-sub">按商业影响 × 紧迫性 × 证据排序；转载与重抓不计入今日新进展。</p>
                      </div>
                      <span className="badge badge-blue">截止 {data.meta.cutoff_et.slice(0, 16)} ET</span>
                    </div>

                    {todayNewEvents.length === 0 ? (
                      <div className="callout callout-info" id="today-zero-coverage-box">
                        <strong>截至 {data.meta.cutoff_et} 零新公告。</strong>
                        <div style={{ marginTop: 4, fontSize: '0.82rem' }}>
                          实际研究覆盖范围：{data.meta.coverage_note}
                        </div>
                      </div>
                    ) : (
                      todayNewEvents.map((e) => (
                        <EventCardCompact
                          key={e.event_id}
                          event={e}
                          inBasket={basketIds.includes(e.event_id)}
                          onToggleBasket={toggleBasket}
                          onOpen={handleOpenEvent}
                        />
                      ))
                    )}

                    {effectiveTodayEvents.length > 0 && (
                      <div className="callout callout-today">
                        <strong>今日生效（2026-12-01 当日生效）：</strong>
                        {effectiveTodayEvents.map((e) => (
                          <div key={e.event_id} style={{ marginTop: 6 }}>
                            <button type="button" className="event-title-btn" style={{ fontSize: '0.86rem' }} onClick={() => handleOpenEvent(e.event_id)}>
                              • {e.title_zh}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* JUDGMENT 2 */}
                  <section className="panel" aria-label="判断二：过去7天到底改变了什么">
                    <div className="panel-header">
                      <div>
                        <h2 className="panel-title">2. 过去 7 天到底改变了什么？</h2>
                        <p className="panel-sub">按主事件归并重复报道，直陈旧状态→新状态变化。</p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => {
                          setFilters({ ...DEFAULT_FILTERS, windowScope: 'past_7d' });
                          setActiveTab('explorer');
                        }}
                      >
                        筛选全部 7 天
                      </button>
                    </div>

                    {past7dEvents.slice(0, 6).map((e) => (
                      <div key={e.event_id} className="event-card">
                        <div className="event-card-top">
                          <div className="badge-row">
                            <span className={`badge ${getClassificationBadgeClass(e.classification)}`}>{e.classification_label}</span>
                            <span className={`badge ${getEvidenceBadgeClass(e.evidence_strength)}`}>{e.evidence_strength_label}</span>
                            {e.merged_duplicate_count > 0 && (
                              <span className="badge badge-slate">归并 {e.merged_duplicate_count} 篇</span>
                            )}
                          </div>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-soft)' }}>
                            事件 {e.dates.announcement_date} · 更新 {e.dates.substantive_change_date}
                          </span>
                        </div>
                        <button type="button" className="event-title-btn" onClick={() => handleOpenEvent(e.event_id)}>
                          {e.title_zh}
                        </button>
                        <p className="event-summary" style={{ marginBottom: 6 }}>
                          <strong>改了什么：</strong>{e.delta_from_prior_state}
                        </p>
                        <div className="event-meta-row">
                          <span>渠道：{e.channels.slice(0, 2).join(' / ')}</span>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => toggleBasket(e.event_id)}
                          >
                            {basketIds.includes(e.event_id) ? '✓ 已在简报篮' : '+ 加入简报'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </section>

                  {/* JUDGMENT 3 */}
                  <section className="panel" aria-label="判断三：接下来哪些政策需要准备">
                    <div className="panel-header">
                      <div>
                        <h2 className="panel-title">3. 接下来哪些政策需要准备？</h2>
                        <p className="panel-sub">当日生效单独标识，未来 90 天按生效日排序。</p>
                      </div>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => setActiveTab('calendar')}>
                        完整时间轴
                      </button>
                    </div>

                    {upcoming90dEvents.slice(0, 6).map((e) => (
                      <div key={e.event_id} className="event-card">
                        <div className="event-card-top">
                          <div className="badge-row">
                            <span className={`badge ${e.is_effective_today ? 'badge-emerald' : getPolicyStatusBadgeClass(e.policy_status)}`}>
                              {e.is_effective_today ? '当日生效 2026-12-01' : e.policy_status_label}
                            </span>
                            <span className="badge badge-slate">
                              目标日：{formatDateWithPrecision(e.dates.effective_date, e.dates.effective_date_precision)}
                            </span>
                          </div>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-soft)' }}>{e.dates.contract_year}</span>
                        </div>
                        <button type="button" className="event-title-btn" onClick={() => handleOpenEvent(e.event_id)}>
                          {e.title_zh}
                        </button>
                        <div className="event-meta-row" style={{ marginTop: 6 }}>
                          <span>{e.dates.price_applicability_period}</span>
                        </div>
                      </div>
                    ))}
                  </section>

                  {/* JUDGMENT 4 */}
                  <section className="panel" aria-label="判断四：哪项不确定性最值得先查">
                    <div className="panel-header">
                      <div>
                        <h2 className="panel-title">4. 哪项不确定性最值得先查？</h2>
                        <p className="panel-sub">含时间不确定性、WAF 缺口及待定商业后果。</p>
                      </div>
                      <span className="badge badge-amber">共 {uncertaintyEvents.length} 项</span>
                    </div>

                    {uncertaintyEvents.slice(0, 5).map((e) => (
                      <div key={e.event_id} className="event-card">
                        <div className="event-card-top">
                          <div className="badge-row">
                            <span className="badge badge-amber"><HelpCircle size={12} /> 待查缺口</span>
                            {e.time_uncertainty && <span className="badge badge-rose">时间待核</span>}
                          </div>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-soft)' }}>紧迫 {e.urgency_score}/100</span>
                        </div>
                        <button type="button" className="event-title-btn" onClick={() => handleOpenEvent(e.event_id)}>
                          {e.title_zh}
                        </button>
                        <div style={{ fontSize: '0.81rem', color: 'var(--text-muted)', marginTop: 6 }}>
                          <div><strong>仍缺证据：</strong>{e.uncertainties.missing_evidence}</div>
                          <div><strong>下一步应查：</strong>{e.uncertainties.next_institution_and_doc}</div>
                        </div>
                      </div>
                    ))}
                  </section>
                </div>
              </>
            )}

            {/* EXPLORER VIEW */}
            {activeTab === 'explorer' && (
              <>
                <section className="filter-panel" aria-label="多维组合筛选栏">
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <strong style={{ color: 'var(--navy)' }}>组合筛选器（搜索/筛选消耗 0 模型 Token）</strong>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      id="btn-clear-filters"
                      onClick={() => setFilters(DEFAULT_FILTERS)}
                    >
                      <X size={14} /> 清除全部筛选
                    </button>
                  </div>

                  <div className="filter-grid">
                    <div className="field">
                      <label htmlFor="flt-q">关键词</label>
                      <input
                        id="flt-q"
                        type="text"
                        placeholder="搜索药名、机构、规则号、关键词..."
                        value={filters.q}
                        onChange={(e) => setFilters({ ...filters, q: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="flt-window">时间窗口</label>
                      <select
                        id="flt-window"
                        value={filters.windowScope}
                        onChange={(e) => setFilters({ ...filters, windowScope: e.target.value as FilterState['windowScope'] })}
                      >
                        <option value="all">全部窗口</option>
                        <option value="today_new">今日新动态 ({targetDateEt})</option>
                        <option value="past_7d">近 7 天 (11/25–12/1)</option>
                        <option value="effective_today">当日生效 (2026-12-01)</option>
                        <option value="upcoming_90d">未来 90 天待准备</option>
                        <option value="pre_window">7 天前历史基线</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="flt-cls">进展分类</label>
                      <select
                        id="flt-cls"
                        value={filters.classification}
                        onChange={(e) => setFilters({ ...filters, classification: e.target.value })}
                      >
                        <option value="all">全部分类</option>
                        <option value="new_development">新进展</option>
                        <option value="substantive_update">实质更新</option>
                        <option value="needs_verification">待核实</option>
                        <option value="baseline_policy">基线 / 未来90天</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="flt-topic">主题</label>
                      <select
                        id="flt-topic"
                        value={filters.topic}
                        onChange={(e) => setFilters({ ...filters, topic: e.target.value })}
                      >
                        <option value="all">全部主题</option>
                        {facets.topics.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="flt-status">政策状态</label>
                      <select
                        id="flt-status"
                        value={filters.policyStatus}
                        onChange={(e) => setFilters({ ...filters, policyStatus: e.target.value })}
                      >
                        <option value="all">全部状态</option>
                        <option value="effective_today">当日生效</option>
                        <option value="finalized">已定案 / 已批准</option>
                        <option value="proposed">拟议 / 草案</option>
                        <option value="pending_verification">待核实 / 预期</option>
                        <option value="withdrawn">已撤销</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="flt-ev">证据强度</label>
                      <select
                        id="flt-ev"
                        value={filters.evidenceStrength}
                        onChange={(e) => setFilters({ ...filters, evidenceStrength: e.target.value })}
                      >
                        <option value="all">全部强度</option>
                        <option value="strong_primary">强·官方原文核验</option>
                        <option value="moderate_corroborated">中·多方印证/官方缺口</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="flt-company">公司</label>
                      <select
                        id="flt-company"
                        value={filters.company}
                        onChange={(e) => setFilters({ ...filters, company: e.target.value })}
                      >
                        <option value="all">全部公司</option>
                        {facets.companies.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="flt-product">产品</label>
                      <select
                        id="flt-product"
                        value={filters.product}
                        onChange={(e) => setFilters({ ...filters, product: e.target.value })}
                      >
                        <option value="all">全部产品</option>
                        {facets.products.map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="flt-payer">Payer / 机构</label>
                      <select
                        id="flt-payer"
                        value={filters.payer}
                        onChange={(e) => setFilters({ ...filters, payer: e.target.value })}
                      >
                        <option value="all">全部 Payer</option>
                        {facets.payers.map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="flt-role">影响角色</label>
                      <select
                        id="flt-role"
                        value={filters.role}
                        onChange={(e) => setFilters({ ...filters, role: e.target.value })}
                      >
                        <option value="all">全部角色</option>
                        {facets.roles.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="flt-date">日期筛选（YYYY-MM 或 YYYY-MM-DD）</label>
                      <input
                        id="flt-date"
                        type="text"
                        placeholder="例：2026-12-01 或 2027-01"
                        value={filters.dateFilter}
                        onChange={(e) => setFilters({ ...filters, dateFilter: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="flt-sort">排序方式</label>
                      <select
                        id="flt-sort"
                        value={filters.sortBy}
                        onChange={(e) => setFilters({ ...filters, sortBy: e.target.value as FilterState['sortBy'] })}
                      >
                        <option value="priority">综合商业优先级</option>
                        <option value="impact">商业影响分</option>
                        <option value="urgency">紧迫度</option>
                        <option value="announcement_date">最新事件/更新日</option>
                        <option value="effective_date">最近生效日</option>
                      </select>
                    </div>
                  </div>

                  <div className="filter-status-bar">
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      <strong id="matched-count">匹配结果：{filteredEvents.length} / {data.events.length} 条主事件</strong>
                      {activeChips.map((chip) => (
                        <button
                          key={chip.key}
                          type="button"
                          className="badge badge-blue"
                          style={{ border: 'none', cursor: 'pointer' }}
                          onClick={() => setFilters({ ...filters, [chip.key]: DEFAULT_FILTERS[chip.key] })}
                        >
                          {chip.label} <X size={11} />
                        </button>
                      ))}
                    </div>
                    <span style={{ color: 'var(--text-soft)', fontSize: '0.79rem' }}>
                      排序理由：{sortReasonLabel[filters.sortBy]}
                    </span>
                  </div>
                </section>

                {filteredEvents.length === 0 ? (
                  <div className="panel" id="zero-results-box" style={{ textAlign: 'center', padding: 32 }}>
                    <AlertCircle size={28} color="#1d4ed8" />
                    <h3 style={{ margin: '8px 0 6px' }}>当前筛选条件下无匹配事件（0 条）</h3>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', maxWidth: 680, margin: '0 auto 14px' }}>
                      实际研究覆盖范围：{data.meta.coverage_note}
                    </p>
                    <button type="button" className="btn btn-primary" onClick={() => setFilters(DEFAULT_FILTERS)}>
                      一键清除筛选查看全部 {data.events.length} 条
                    </button>
                  </div>
                ) : (
                  filteredEvents.map((e) => (
                    <EventCardFull
                      key={e.event_id}
                      event={e}
                      inBasket={basketIds.includes(e.event_id)}
                      onToggleBasket={toggleBasket}
                      onOpen={handleOpenEvent}
                    />
                  ))
                )}
              </>
            )}

            {/* CALENDAR VIEW */}
            {activeTab === 'calendar' && (
              <section className="panel" aria-label="未来90天政策时间轴">
                <div className="panel-header">
                  <div>
                    <h2 className="panel-title">当日生效与未来 90 天政策日历（2026-12-01 → 2027-03-01）</h2>
                    <p className="panel-sub">严格区分公告日、规则生效日、价格/支付适用期与合同年度。</p>
                  </div>
                  <span className="badge badge-emerald">当日生效单列：{effectiveTodayEvents.length} 项</span>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>规则生效 / 截止日</th>
                        <th>政策状态</th>
                        <th>政策名称</th>
                        <th>公告日(精度)</th>
                        <th>适用期 &amp; 合同年度</th>
                        <th>受影响角色与下一步</th>
                      </tr>
                    </thead>
                    <tbody>
                      {upcoming90dEvents.map((e) => (
                        <tr key={e.event_id} style={e.is_effective_today ? { background: '#f0fdf4' } : undefined}>
                          <td>
                            <strong>{formatDateWithPrecision(e.dates.effective_date, e.dates.effective_date_precision)}</strong>
                            {e.is_effective_today && <div><span className="badge badge-emerald">今日生效</span></div>}
                            {e.dates.comment_deadline && (
                              <div style={{ fontSize: '0.75rem', color: '#b45309' }}>意见截止 {e.dates.comment_deadline}</div>
                            )}
                          </td>
                          <td>
                            <span className={`badge ${getPolicyStatusBadgeClass(e.policy_status)}`}>{e.policy_status_label}</span>
                          </td>
                          <td>
                            <button type="button" className="event-title-btn" style={{ fontSize: '0.88rem' }} onClick={() => handleOpenEvent(e.event_id)}>
                              {e.title_zh}
                            </button>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-soft)', marginTop: 3 }}>{e.channels.join(' · ')}</div>
                          </td>
                          <td>{formatDateWithPrecision(e.dates.announcement_date, e.dates.announcement_date_precision)}</td>
                          <td>
                            <div>{e.dates.price_applicability_period}</div>
                            <span className="badge badge-slate">{e.dates.contract_year}</span>
                          </td>
                          <td style={{ fontSize: '0.8rem' }}>
                            <div><strong>角色：</strong>{e.impacted_entities.roles.join(', ')}</div>
                            <div style={{ color: 'var(--text-muted)', marginTop: 3 }}>{e.analysis_chain.next_verification_steps}</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* MFP EXPLORER VIEW */}
            {activeTab === 'mfp' && <MfpExplorerView records={data.cms_mfp_summary} />}

            {/* RUNS & TOKEN LEDGER VIEW */}
            {activeTab === 'runs' && (
              <section className="panel" aria-label="运行历史与日常模型 Token 账本">
                <div className="panel-header">
                  <div>
                    <h2 className="panel-title">更新运行日志、来源缺口与日常模型 Token 账本</h2>
                    <p className="panel-sub">
                      日常扫描、哈希比对、去重和发布均由确定性程序执行；文件无变更时跳过模型核验（0 Token）。公开访客浏览/筛选/简报均消耗 0 Token。
                    </p>
                  </div>
                </div>

                {data.pipeline_runs.map((run) => (
                  <div key={run.run_id} className="event-card">
                    <div className="event-card-top">
                      <div className="badge-row">
                        <span className={`badge ${run.status === 'success' ? 'badge-emerald' : run.status === 'partial_failure' ? 'badge-amber' : 'badge-rose'}`}>
                          {run.status_label}
                        </span>
                        <strong>{run.run_id}</strong>
                        {run.is_frozen_snapshot && <span className="badge badge-blue">固定快照</span>}
                      </div>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-soft)' }}>
                        完成：{run.completed_at_et} · 模式：{run.mode}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 6 }}>
                      覆盖区间：{run.coverage_window} ｜ 新增 {run.events_added} · 更新 {run.events_updated} · 跳过/归并重复 {run.duplicates_skipped}
                    </div>
                    {run.llm_telemetry && (
                      <div className="callout callout-info" style={{ marginBottom: 8, padding: '8px 12px', fontSize: '0.79rem' }}>
                        <strong>模型与 Token 消耗记录：</strong>
                        模式 `{run.llm_telemetry.verification_mode}` · 模型 `{run.llm_telemetry.model}` · 推理强度 `{run.llm_telemetry.reasoning_effort}` · 调用次数 `{run.llm_telemetry.calls}` · Input Tokens `{run.llm_telemetry.input_tokens}` · Output Tokens `{run.llm_telemetry.output_tokens}`
                        {run.llm_telemetry.skipped_steps && run.llm_telemetry.skipped_steps.length > 0 && (
                          <div><strong>跳过步骤：</strong>{run.llm_telemetry.skipped_steps.join(' · ')}</div>
                        )}
                      </div>
                    )}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {run.sources_checked.map((s) => (
                        <span key={s.name} className={`badge ${s.status === 'ok' ? 'badge-emerald' : 'badge-amber'}`}>
                          {s.name}: {s.status} (HTTP {s.http}){s.note ? ` — ${s.note}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </main>

      {/* Mobile Sticky Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="手机底部导航">
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'home' && !selectedEvent && !basketOpen ? 'active' : ''}`}
          onClick={() => {
            setBasketOpen(false);
            setSelectedEventId(null);
            setActiveTab('home');
          }}
        >
          <Sparkles size={18} />
          <span>晨报</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'explorer' && !selectedEvent && !basketOpen ? 'active' : ''}`}
          onClick={() => {
            setBasketOpen(false);
            setSelectedEventId(null);
            setActiveTab('explorer');
          }}
        >
          <Filter size={18} />
          <span>筛选</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'calendar' && !selectedEvent && !basketOpen ? 'active' : ''}`}
          onClick={() => {
            setBasketOpen(false);
            setSelectedEventId(null);
            setActiveTab('calendar');
          }}
        >
          <CalendarClock size={18} />
          <span>90天</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'mfp' && !selectedEvent && !basketOpen ? 'active' : ''}`}
          onClick={() => {
            setBasketOpen(false);
            setSelectedEventId(null);
            setActiveTab('mfp');
          }}
        >
          <Database size={18} />
          <span>MFP</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${basketOpen ? 'active' : ''}`}
          onClick={() => setBasketOpen(true)}
          id="mobile-btn-basket"
        >
          <BookmarkCheck size={18} />
          <span>简报篮({basketEvents.length})</span>
        </button>
      </nav>

      {/* Brief Basket Modal */}
      {basketOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="简报篮生成弹窗">
          <div className="modal-sheet">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">简报篮（已选 {basketEvents.length} 项 · 消耗 0 模型 Token）</h2>
                <p className="panel-sub">汇总选中事件的新旧差异、原文链接与不确定性，一键带走早会或课堂笔记。</p>
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setBasketOpen(false)} id="btn-close-basket">
                <X size={16} /> 关闭
              </button>
            </div>

            {basketEvents.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                {basketEvents.map((ev) => (
                  <span key={ev.event_id} className="badge badge-blue">
                    {ev.event_id}: {ev.title_zh.slice(0, 26)}...
                    <button
                      type="button"
                      aria-label={`移除 ${ev.event_id}`}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, marginLeft: 4 }}
                      onClick={() => toggleBasket(ev.event_id)}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setBasketIds([])}>
                  <Trash2 size={13} /> 清空
                </button>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <button
                type="button"
                className={`btn btn-sm ${basketMode === 'executive' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setBasketMode('executive')}
              >
                主管 2 分钟简报
              </button>
              <button
                type="button"
                className={`btn btn-sm ${basketMode === 'mba' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setBasketMode('mba')}
              >
                Rutgers MBA 课堂笔记
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleCopyMultiBrief}
                id="btn-copy-basket"
                disabled={basketEvents.length === 0}
              >
                {basketCopied ? <><Check size={14} /> 已复制</> : <><Copy size={14} /> 复制全部简报</>}
              </button>
            </div>

            <pre className="brief-box" id="basket-brief-output">{multiBriefText}</pre>
          </div>
        </div>
      )}
    </div>
  );
}

const EventCardCompact: React.FC<{
  event: PharmaEvent;
  inBasket: boolean;
  onToggleBasket: (id: string) => void;
  onOpen: (id: string) => void;
}> = ({ event, inBasket, onToggleBasket, onOpen }) => (
  <div className="event-card">
    <div className="event-card-top">
      <div className="badge-row">
        <span className={`badge ${getClassificationBadgeClass(event.classification)}`}>{event.classification_label}</span>
        <span className={`badge ${getEvidenceBadgeClass(event.evidence_strength)}`}>{event.evidence_strength_label}</span>
        {event.is_effective_today && <span className="badge badge-emerald">今日生效</span>}
        {event.time_uncertainty && <span className="badge badge-rose">时间待核</span>}
      </div>
      <span style={{ fontSize: '0.75rem', color: 'var(--text-soft)' }}>
        影响 {event.commercial_impact_score} · 紧迫 {event.urgency_score}
      </span>
    </div>
    <button type="button" className="event-title-btn" onClick={() => onOpen(event.event_id)}>
      {event.title_zh}
    </button>
    <p className="event-summary">{event.summary_2min}</p>
    <div className="event-meta-row">
      <span>事件日：{formatDateWithPrecision(event.dates.announcement_date, event.dates.announcement_date_precision)}</span>
      <button
        type="button"
        className={`btn btn-sm ${inBasket ? 'btn-primary' : 'btn-outline'}`}
        onClick={() => onToggleBasket(event.event_id)}
      >
        {inBasket ? '✓ 已在简报篮' : '+ 加入简报'}
      </button>
    </div>
  </div>
);

const EventCardFull: React.FC<{
  event: PharmaEvent;
  inBasket: boolean;
  onToggleBasket: (id: string) => void;
  onOpen: (id: string) => void;
}> = ({ event, inBasket, onToggleBasket, onOpen }) => (
  <article className="event-card">
    <div className="event-card-top">
      <div className="badge-row">
        <span className="badge badge-slate">{event.event_id}</span>
        <span className={`badge ${getClassificationBadgeClass(event.classification)}`}>{event.classification_label}</span>
        <span className={`badge ${getPolicyStatusBadgeClass(event.policy_status)}`}>{event.policy_status_label}</span>
        <span className={`badge ${getEvidenceBadgeClass(event.evidence_strength)}`}>{event.evidence_strength_label}</span>
        {event.merged_duplicate_count > 0 && (
          <span className="badge badge-slate">归并 {event.merged_duplicate_count} 篇</span>
        )}
        {event.time_uncertainty && <span className="badge badge-rose">时间待核</span>}
      </div>
      <span style={{ fontSize: '0.76rem', color: 'var(--text-soft)', fontWeight: 600 }}>
        影响 {event.commercial_impact_score}/100 · 紧迫 {event.urgency_score}/100
      </span>
    </div>
    <button type="button" className="event-title-btn" onClick={() => onOpen(event.event_id)}>
      {event.title_zh}
    </button>
    <p className="event-summary">{event.summary_2min}</p>
    <div style={{ fontSize: '0.82rem', color: 'var(--navy)', marginBottom: 8 }}>
      <strong>旧→新变化：</strong>{event.delta_from_prior_state}
    </div>
    <div className="event-meta-row">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <span>公告：{formatDateWithPrecision(event.dates.announcement_date, event.dates.announcement_date_precision)}</span>
        <span>更新：{formatDateWithPrecision(event.dates.substantive_change_date, event.dates.substantive_change_precision)}</span>
        <span>生效/目标：{formatDateWithPrecision(event.dates.effective_date, event.dates.effective_date_precision)}</span>
      </div>
      <button
        type="button"
        className={`btn btn-sm ${inBasket ? 'btn-primary' : 'btn-outline'}`}
        onClick={() => onToggleBasket(event.event_id)}
      >
        {inBasket ? '✓ 已在简报篮' : '+ 加入简报'}
      </button>
    </div>
  </article>
);

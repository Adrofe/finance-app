import axios from 'axios';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer, PieChart, Pie, Cell,
} from 'recharts';

import type { Transaction } from '../types/banking';
import { FINANCE_EVENTS } from '../events/financeEvents';
import type { DashboardSummary, SpendingByCategory, TimeSeriesPoint, DashboardPreset } from '../types/dashboard';
import { fetchDashboardSummary, fetchSpendingByCategory, fetchTimeSeries } from '../services/dashboardService';
import { getCategoryVisual } from '../constants/visualConfig';
import { useTransactionCatalogs } from '../hooks/useTransactionCatalogs';
import { fetchBudgetPlans, refreshBudgetSnapshot } from '../services/budgetService';
import type { BudgetPlanDTO, BudgetSnapshotDTO } from '../types/budget';
import { getPresetRange, PRESETS, PRESET_LABELS } from '../utils/dashboardPresets';
import { CHART_COLORS, CHART_TICK, CHART_TOOLTIP_STYLE } from '../constants/chartTheme';
import { assignTagColors, groupByTags, MAX_TAGS, monthlyFlow, remainder, share } from '../utils/tagHighlight';
import type { TagColor } from '../utils/tagHighlight';
import { Icon } from './Icon';
import { TagPicker } from './TagPicker';
import { TagStripes, TagStripesKey, tagFill } from './TagStripes';
import './Dashboard.css';

// ─── Formatters ───────────────────────────────────────────────────────────────

const fmt = (n: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n);

const fmtPct = (n: number | null) => (n != null ? `${n.toFixed(1)}%` : '—');

// ─── KPI card ─────────────────────────────────────────────────────────────────

interface KpiCardProps {
  label: string;
  value: string;
  sub?: string;
  variant: 'income' | 'expenses' | 'investments' | 'net' | 'savings' | 'count';
  onClick?: () => void;
  active?: boolean;
}

function KpiCard({ label, value, sub, variant, onClick, active = false }: KpiCardProps) {
  const className = `db-kpi-card db-kpi--${variant}${onClick ? ' db-kpi-clickable' : ''}${active ? ' is-active' : ''}`;

  if (onClick) {
    return (
      <button type="button" className={className} onClick={onClick}>
        <span className="db-kpi-label">{label}</span>
        <strong className="db-kpi-value">{value}</strong>
        {sub && <span className="db-kpi-sub">{sub}</span>}
      </button>
    );
  }

  return (
    <article className={className}>
      <span className="db-kpi-label">{label}</span>
      <strong className="db-kpi-value">{value}</strong>
      {sub && <span className="db-kpi-sub">{sub}</span>}
    </article>
  );
}

// ─── Recent transaction row ───────────────────────────────────────────────────

interface RecentRowProps {
  tx: Transaction;
  categoryCodeMap: Record<number, string>;
}

function RecentRow({ tx, categoryCodeMap }: RecentRowProps) {
  const catCode = tx.categoryId ? (categoryCodeMap[tx.categoryId] ?? '') : '';
  const { emoji, color } = getCategoryVisual(catCode);
  const isIncome = (tx.amount ?? 0) > 0;

  const dateLabel = tx.bookingDate
    ? new Date(tx.bookingDate).toLocaleDateString('es-ES', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';

  return (
    <li className="db-recent-item">
      <span
        className="db-recent-cat-badge"
        style={{ background: `${color}22`, color }}
        title={catCode}
      >
        {emoji}
      </span>
      <div className="db-recent-info">
        <span className="db-recent-merchant">
          {tx.merchantName || tx.description || '—'}
        </span>
        <span className="db-recent-date">{dateLabel}</span>
      </div>
      <strong className={`db-recent-amount ${isIncome ? 'positive' : 'negative'}`}>
        {fmt(tx.amount ?? 0)}
      </strong>
    </li>
  );
}

// ─── Custom tooltip for bar chart ─────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function BarTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div style={CHART_TOOLTIP_STYLE}>
      <p style={{ margin: '0 0 6px', fontWeight: 700 }}>{label}</p>
      {payload.map((entry: { name: string; value: number; color: string }, i: number) => (
        <p key={i} style={{ margin: '2px 0', paddingLeft: 8, borderLeft: `3px solid ${entry.color}` }}>
          {entry.name}: <strong>{fmt(entry.value)}</strong>
        </p>
      ))}
    </div>
  );
}

type TagFlow = { name: string; color: string; income: number; expense: number };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function TagBarTooltip({ active, payload, label }: any) {
  const row = payload?.[0]?.payload as { Ingresos: number; Gastos: number; tags: TagFlow[] } | undefined;
  if (!active || !row) return null;
  const flows = [
    { title: 'Ingresos', field: 'income' as const, total: row.Ingresos },
    { title: 'Gastos', field: 'expense' as const, total: row.Gastos },
  ];
  return (
    <div style={CHART_TOOLTIP_STYLE}>
      <p className="tag-tooltip-title">{label}</p>
      {flows.map(({ title, field, total }) => (
        <div key={title} className="tag-tooltip-group">
          <p className="tag-tooltip-row"><span>{title}</span><strong>{fmt(total)}</strong></p>
          {row.tags.filter(tag => tag[field] > 0).map(tag => (
            <p key={tag.name} className="tag-tooltip-row">
              <span><span className="tag-swatch" style={{ background: tag.color }} /> {tag.name}</span>
              <span>{fmt(tag[field])} · {share(tag[field], total)}</span>
            </p>
          ))}
        </div>
      ))}
    </div>
  );
}

// ─── Main Dashboard component ─────────────────────────────────────────────────

type DashboardProps = {
  token: string;
  transactions: Transaction[];
  onUnauthorized: (msg: string) => void;
  onOpenBudget?: (planId: number) => void;
};

type CategoryViewMode = 'parent' | 'child';

type PieSlice = {
  level: CategoryViewMode;
  name: string;
  code: string;
  parentCode: string;
  categoryId?: number;
  value: number;
  pct: number;
  count: number;
  color: string;
  emoji: string;
};

type DetailsFilter =
  | { mode: 'all' }
  | { mode: 'income' }
  | { mode: 'expenses' }
  | { mode: 'investments' }
  | { mode: 'category'; categoryId: number; name: string }
  | { mode: 'parentCategory'; parentCode: string; name: string };

export function Dashboard({ token, transactions, onUnauthorized, onOpenBudget }: DashboardProps) {
  const [preset, setPreset]           = useState<DashboardPreset>('this-month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd]     = useState('');
  const [detailsFilter, setDetailsFilter] = useState<DetailsFilter>({ mode: 'all' });
  const [categoryView, setCategoryView] = useState<CategoryViewMode>('parent');
  const [highlighted, setHighlighted] = useState<TagColor[]>([]);
  const [sortField, setSortField] = useState<'date' | 'amount'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const { start, end } = useMemo(() => {
    if (preset === 'custom') return { start: customStart, end: customEnd };
    return getPresetRange(preset);
  }, [preset, customStart, customEnd]);

  const [summary,    setSummary]    = useState<DashboardSummary | null>(null);
  const [categories, setCategories] = useState<SpendingByCategory[]>([]);
  const [timeSeries, setTimeSeries] = useState<TimeSeriesPoint[]>([]);
  const [loading,    setLoading]    = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [primaryBudget, setPrimaryBudget] = useState<BudgetPlanDTO | null>(null);
  const [budgetSnapshot, setBudgetSnapshot] = useState<BudgetSnapshotDTO | null>(null);
  const [budgetYearSnapshot, setBudgetYearSnapshot] = useState<BudgetSnapshotDTO | null>(null);
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const budgetRequest = useRef(0);

  const { categoryCodeMap, typeMap, categories: catalogCategories, tags } = useTransactionCatalogs(token);

  const loadPrimaryBudget = useCallback(async () => {
    const request = ++budgetRequest.current;
    try {
      setBudgetError(null);
      const plans = await fetchBudgetPlans(token);
      const primary = plans.find(plan => plan.primary && plan.active) ?? null;
      if (request !== budgetRequest.current) return;
      setPrimaryBudget(primary);
      setBudgetSnapshot(null);
      setBudgetYearSnapshot(null);
      if (!primary) return;
      const range = getPresetRange('this-month');
      const yearRange = getPresetRange('this-year');
      const [snapshot, yearSnapshot] = await Promise.all([
        refreshBudgetSnapshot(token, primary.id, range.start, range.end),
        primary.period === 'CUSTOM' ? Promise.resolve(null) : refreshBudgetSnapshot(token, primary.id, yearRange.start, yearRange.end),
      ]);
      if (request === budgetRequest.current) {
        setBudgetSnapshot(snapshot);
        setBudgetYearSnapshot(yearSnapshot);
      }
    } catch (error) {
      if (request !== budgetRequest.current) return;
      if (axios.isAxiosError(error) && error.response?.status === 401) onUnauthorized('Sesión expirada. Por favor vuelve a iniciar sesión.');
      else setBudgetError(axios.isAxiosError(error) && error.response?.status === 422
        ? 'El presupuesto principal contiene transacciones en otra divisa; la conversión automática aún no está disponible.'
        : 'No se pudo cargar el presupuesto principal.');
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    if (!token) return;
    void loadPrimaryBudget();
    const refresh = () => { void loadPrimaryBudget(); };
    window.addEventListener(FINANCE_EVENTS.BUDGET_UPDATED, refresh);
    window.addEventListener(FINANCE_EVENTS.TRANSACTIONS_UPDATED, refresh);
    return () => {
      budgetRequest.current += 1;
      window.removeEventListener(FINANCE_EVENTS.BUDGET_UPDATED, refresh);
      window.removeEventListener(FINANCE_EVENTS.TRANSACTIONS_UPDATED, refresh);
    };
  }, [token, loadPrimaryBudget]);

  const isInternalTransfer = useCallback((tx: Transaction): boolean => {
    const typeName = tx.typeId != null ? (typeMap[tx.typeId] || '').toUpperCase() : '';
    if (typeName === 'TRANSFER') return true;
    if (tx.linkedTransactionId != null) return true;
    if (tx.sourceAccountId != null && tx.destinationAccountId != null) return true;
    return false;
  }, [typeMap]);

  const isInvestmentTransaction = useCallback((tx: Transaction): boolean => {
    if (tx.amount == null || tx.amount >= 0 || tx.categoryId == null) return false;
    const code = (categoryCodeMap[tx.categoryId] || '').toUpperCase();
    return code === 'SAV' || code.startsWith('SAV.');
  }, [categoryCodeMap]);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setFetchError(null);
    try {
      const startParam = start || undefined;
      const endParam   = end   || undefined;
      const [s, c, ts] = await Promise.all([
        fetchDashboardSummary(token, startParam, endParam),
        fetchSpendingByCategory(token, startParam, endParam),
        fetchTimeSeries(token, startParam, endParam, 'MONTH'),
      ]);
      setSummary(s);
      setCategories(c);
      setTimeSeries(ts);
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        onUnauthorized('Sesión expirada. Por favor vuelve a iniciar sesión.');
        return;
      }
      setFetchError('Error al cargar el dashboard. Comprueba que el backend está en ejecución.');
    } finally {
      setLoading(false);
    }
  }, [token, start, end, onUnauthorized]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const handleTransactionsUpdated = () => {
      loadData();
    };

    window.addEventListener(FINANCE_EVENTS.TRANSACTIONS_UPDATED, handleTransactionsUpdated);
    return () => {
      window.removeEventListener(FINANCE_EVENTS.TRANSACTIONS_UPDATED, handleTransactionsUpdated);
    };
  }, [loadData]);

  const toTimestamp = useCallback((input?: string): number => {
    if (!input) return 0;
    const date = new Date(input);
    return Number.isNaN(date.getTime()) ? 0 : date.getTime();
  }, []);

  const isInSelectedRange = useCallback((input?: string): boolean => {
    if (!input) return false;
    // Compare calendar days as text: parsing them as dates shifts the limits by the time zone
    const day = input.slice(0, 10);
    return (!start || day >= start) && (!end || day <= end);
  }, [end, start]);

  const periodTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (!isInSelectedRange(tx.bookingDate)) return false;
      return !isInternalTransfer(tx);
    });
  }, [isInSelectedRange, isInternalTransfer, transactions]);

  const visibleTransactions = useMemo(() => {
    const filtered = periodTransactions.filter((tx) => {
      const amount = tx.amount ?? 0;
      if (detailsFilter.mode === 'income') return amount > 0;
      if (detailsFilter.mode === 'expenses') return amount < 0 && !isInvestmentTransaction(tx);
      if (detailsFilter.mode === 'investments') return isInvestmentTransaction(tx);
      if (detailsFilter.mode === 'category') {
        if (amount >= 0 || tx.categoryId == null) return false;
        return tx.categoryId === detailsFilter.categoryId;
      }
      if (detailsFilter.mode === 'parentCategory') {
        if (amount >= 0 || tx.categoryId == null) return false;
        const code = (categoryCodeMap[tx.categoryId] || '').toUpperCase();
        const parentCode = detailsFilter.parentCode.toUpperCase();
        return code === parentCode || code.startsWith(`${parentCode}.`);
      }
      return true;
    });

    return [...filtered]
      .sort((a, b) => {
        const diff = sortField === 'amount'
          ? (a.amount ?? 0) - (b.amount ?? 0)
          : toTimestamp(a.bookingDate) - toTimestamp(b.bookingDate);
        return sortDir === 'asc' ? diff : -diff;
      })
      .slice(0, 15);
  }, [categoryCodeMap, detailsFilter, isInvestmentTransaction, periodTransactions, sortDir, sortField, toTimestamp]);

  const detailsTitle = useMemo(() => {
    if (detailsFilter.mode === 'income') return 'Transacciones que componen los ingresos';
    if (detailsFilter.mode === 'expenses') return 'Transacciones que componen los gastos';
    if (detailsFilter.mode === 'investments') return 'Transacciones de inversión';
    if (detailsFilter.mode === 'category') return `Transacciones de ${detailsFilter.name}`;
    if (detailsFilter.mode === 'parentCategory') return `Transacciones de ${detailsFilter.name} (padre)`;
    return 'Últimas transacciones del periodo';
  }, [detailsFilter]);

  const detailsSubtitle = useMemo(() => {
    if (detailsFilter.mode === 'income') return 'Mostrando solo ingresos del periodo activo';
    if (detailsFilter.mode === 'expenses') return 'Mostrando solo gastos no vinculados a inversión';
    if (detailsFilter.mode === 'investments') return 'Mostrando solo aportaciones a ahorro e inversión';
    if (detailsFilter.mode === 'category') return `Mostrando gastos de la categoría ${detailsFilter.name}`;
    if (detailsFilter.mode === 'parentCategory') return `Mostrando gastos de la categoría padre ${detailsFilter.name} y sus hijas`;
    return 'Mostrando transacciones más recientes en el periodo activo';
  }, [detailsFilter]);

  // ─── Chart data ─────────────────────────────────────────────────────────────

  const barData = timeSeries.map(p => ({
    period: p.period,
    Ingresos: p.income,
    Gastos: Math.abs(p.expenses),
  }));

  const tagChart = useMemo(() => {
    if (highlighted.length === 0) return null;
    const groups = groupByTags(transactions.filter(tx => isInSelectedRange(tx.bookingDate)), highlighted.map(tag => tag.id));
    const flow = (items: Transaction[]) => monthlyFlow(items, typeMap, categoryCodeMap);
    const byTag = highlighted.map(({ id, color }) => ({
      id, color, name: `#${tags.find(tag => tag.id === id)?.name ?? id}`, months: flow(groups.byTag.get(id)!),
    }));
    const segments = groups.segments
      .map(({ key, tagIds, items }) => ({ key, tagIds, months: flow(items) }))
      .filter(({ tagIds, months }) => tagIds.length === 1 || Object.keys(months).length > 0);

    const rows = timeSeries.map(({ period, income, expenses }) => {
      const row: Record<string, unknown> = {
        period,
        Ingresos: income,
        Gastos: Math.abs(expenses),
        income_rest: remainder(income, segments.map(segment => segment.months[period]?.income ?? 0)),
        expense_rest: remainder(Math.abs(expenses), segments.map(segment => segment.months[period]?.expense ?? 0)),
        tags: byTag.map(({ name, color, months }): TagFlow => ({ name, color, income: months[period]?.income ?? 0, expense: months[period]?.expense ?? 0 })),
      };
      segments.forEach(({ key, months }) => {
        row[`income_${key}`] = months[period]?.income ?? 0;
        row[`expense_${key}`] = months[period]?.expense ?? 0;
      });
      return row;
    });

    const sum = (months: ReturnType<typeof flow>, field: 'income' | 'expense') => timeSeries.reduce((total, point) => total + (months[point.period]?.[field] ?? 0), 0);
    return {
      rows,
      segments,
      striped: segments.find(segment => segment.tagIds.length > 1),
      totals: byTag.map(({ id, name, color, months }) => ({ id, name, color, income: sum(months, 'income'), expense: sum(months, 'expense') })),
      income: timeSeries.reduce((total, point) => total + point.income, 0),
      expense: timeSeries.reduce((total, point) => total + Math.abs(point.expenses), 0),
    };
  }, [categoryCodeMap, highlighted, isInSelectedRange, tags, timeSeries, transactions, typeMap]);

  const childPieData = useMemo<PieSlice[]>(() => {
    const childRows = categories.filter(c => (c.categoryCode || '').includes('.'));
    const total = childRows.reduce((sum, c) => sum + Math.abs(c.total ?? 0), 0);

    return childRows
      .slice()
      .map((c) => ({
        level: 'child' as const,
        categoryId: c.categoryId,
        name: c.categoryName,
        code: c.categoryCode,
        parentCode: (c.categoryCode || '').split('.')[0] || c.categoryCode,
        value: Math.abs(c.total),
        pct: total > 0 ? (Math.abs(c.total) / total) * 100 : 0,
        count: c.transactionCount,
        color: getCategoryVisual(c.categoryCode).color,
        emoji: getCategoryVisual(c.categoryCode).emoji,
      }))
      .sort((a, b) => b.pct - a.pct);
  }, [categories]);

  const parentPieData = useMemo<PieSlice[]>(() => {
    const parentNameByCode = new Map<string, string>();
    catalogCategories.forEach((c) => {
      const code = (c.code || '').toUpperCase();
      if (!code) {
        return;
      }
      if (!code.includes('.')) {
        parentNameByCode.set(code, c.name || code);
      }
    });

    const grouped = new Map<string, { value: number; count: number }>();
    categories.forEach((c) => {
      const code = (c.categoryCode || '').toUpperCase();
      const parentCode = code.split('.')[0] || code;
      const prev = grouped.get(parentCode) || { value: 0, count: 0 };
      grouped.set(parentCode, {
        value: prev.value + Math.abs(c.total ?? 0),
        count: prev.count + (c.transactionCount ?? 0),
      });
    });

    const total = Array.from(grouped.values()).reduce((sum, v) => sum + v.value, 0);

    return Array.from(grouped.entries())
      .map(([parentCode, agg]) => ({
        level: 'parent' as const,
        name: parentNameByCode.get(parentCode) || parentCode,
        code: parentCode,
        parentCode,
        value: agg.value,
        pct: total > 0 ? (agg.value / total) * 100 : 0,
        count: agg.count,
        color: getCategoryVisual(parentCode).color,
        emoji: getCategoryVisual(parentCode).emoji,
      }))
      .sort((a, b) => b.pct - a.pct);
  }, [catalogCategories, categories]);

  const pieData = categoryView === 'parent' ? parentPieData : childPieData;

  // ─── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="db-wrap">

      {/* ── Date filter bar ─────────────────────────────────────────────── */}
      <div className="db-filter-bar">
        <div className="db-presets">
          {PRESETS.map(p => (
            <button
              key={p}
              type="button"
              className={`db-preset-btn${preset === p ? ' active' : ''}`}
              onClick={() => setPreset(p)}
            >
              {PRESET_LABELS[p]}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="db-custom-dates">
            <label>
              Desde
              <input
                type="date"
                value={customStart}
                onChange={e => setCustomStart(e.target.value)}
              />
            </label>
            <label>
              Hasta
              <input
                type="date"
                value={customEnd}
                onChange={e => setCustomEnd(e.target.value)}
              />
            </label>
          </div>
        )}

        <button
          type="button"
          className="db-refresh-btn"
          onClick={loadData}
          disabled={loading}
          title="Actualizar"
        >
          {loading ? <Icon name="refresh" spin /> : <Icon name="refresh" />} Actualizar
        </button>
      </div>

      {/* ── Loading / error ──────────────────────────────────────────────── */}
      {loading && <p className="state">Cargando dashboard...</p>}
      {!loading && fetchError && <p className="state error">{fetchError}</p>}

      {!loading && !fetchError && summary && (
        <>
          {/* ── KPI cards ──────────────────────────────────────────────── */}
          <div className="db-kpi-grid">
            <KpiCard
              label="Ingresos"
              variant="income"
              value={fmt(summary.totalIncome)}
              sub={`${summary.transactionCount} transacciones en el periodo`}
              onClick={() => setDetailsFilter(prev => prev.mode === 'income' ? { mode: 'all' } : { mode: 'income' })}
              active={detailsFilter.mode === 'income'}
            />
            <KpiCard
              label="Gastos"
              variant="expenses"
              value={fmt(Math.abs(summary.totalExpenses))}
              onClick={() => setDetailsFilter(prev => prev.mode === 'expenses' ? { mode: 'all' } : { mode: 'expenses' })}
              active={detailsFilter.mode === 'expenses'}
            />
            <KpiCard
              label="Inversiones"
              variant="investments"
              value={fmt(summary.totalInvestments)}
              sub="Aportaciones a ahorro e inversión"
              onClick={() => setDetailsFilter(prev => prev.mode === 'investments' ? { mode: 'all' } : { mode: 'investments' })}
              active={detailsFilter.mode === 'investments'}
            />
            <KpiCard
              label="Neto"
              variant="net"
              value={fmt(summary.net)}
              sub={summary.net >= 0 ? 'Balance positivo' : 'Balance negativo'}
            />
            <KpiCard
              label="Tasa de ahorro"
              variant="savings"
              value={fmtPct(summary.savingsRate)}
              sub="del total de ingresos"
            />
          </div>

          {/* ── Charts ─────────────────────────────────────────────────── */}
          <div className="db-charts-grid">

            {/* Bar chart: income vs expenses time series */}
            <article className="db-chart-card">
              <div className="db-chart-head">
                <h3 className="db-chart-title">Ingresos vs Gastos por periodo</h3>
                <TagPicker
                  tags={tags}
                  selectedIds={highlighted.map(tag => tag.id)}
                  onChange={ids => setHighlighted(current => assignTagColors(current, ids))}
                  label="Resaltar etiquetas"
                  placeholder="Resaltar etiquetas"
                  colors={new Map(highlighted.map(tag => [tag.id, tag.color]))}
                  max={MAX_TAGS}
                />
              </div>
              {barData.length === 0 ? (
                <p className="db-empty">Sin datos para el periodo seleccionado.</p>
              ) : (
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart key={tagChart?.segments.map(segment => segment.key).join() ?? ''} data={tagChart?.rows ?? barData} margin={{ top: 4, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
                    <XAxis
                      dataKey="period"
                      tick={CHART_TICK}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={v => `${(v / 1000).toFixed(0)}k`}
                      tick={CHART_TICK}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip cursor={{ fill: 'var(--surface-2)' }} content={tagChart ? <TagBarTooltip /> : <BarTooltip />} />
                    {!tagChart && <Legend wrapperStyle={{ fontSize: '0.85rem', paddingTop: 8 }} />}
                    {!tagChart && <Bar dataKey="Ingresos" fill={CHART_COLORS.income} radius={[4, 4, 0, 0]} maxBarSize={48} />}
                    {!tagChart && <Bar dataKey="Gastos"   fill={CHART_COLORS.expense} radius={[4, 4, 0, 0]} maxBarSize={48} />}
                    {tagChart && <TagStripes segments={tagChart.segments} highlighted={highlighted} />}
                    {tagChart && (['income', 'expense'] as const).flatMap(flow => [
                      ...tagChart.segments.map(({ key, tagIds }) => (
                        <Bar key={`${flow}_${key}`} dataKey={`${flow}_${key}`} stackId={flow} fill={tagFill(tagIds, highlighted)} maxBarSize={48} />
                      )),
                      <Bar key={`${flow}_rest`} dataKey={`${flow}_rest`} stackId={flow} fill={`var(--${flow}-dim)`} radius={[4, 4, 0, 0]} maxBarSize={48} />,
                    ])}
                  </BarChart>
                </ResponsiveContainer>
              )}
              {tagChart && barData.length > 0 && (
                <>
                  <ul className="db-tag-list" aria-label="Peso de cada etiqueta">
                    {tagChart.totals.map(tag => (
                      <li key={tag.id}>
                        <span className="tag-swatch" style={{ background: tag.color }} />
                        <strong>{tag.name}</strong>
                        <span>
                          {tag.expense === 0 && tag.income === 0 && 'Sin movimientos en el periodo'}
                          {tag.expense > 0 && `${fmt(tag.expense)}, ${share(tag.expense, tagChart.expense)} de los gastos`}
                          {tag.expense > 0 && tag.income > 0 && ' · '}
                          {tag.income > 0 && `${fmt(tag.income)}, ${share(tag.income, tagChart.income)} de los ingresos`}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="db-tag-key">
                    {tagChart.striped && <TagStripesKey tagIds={tagChart.striped.tagIds} highlighted={highlighted} />}
                    <span><span className="tag-swatch" style={{ background: 'var(--income-dim)' }} /> Resto de ingresos</span>
                    <span><span className="tag-swatch" style={{ background: 'var(--expense-dim)' }} /> Resto de gastos</span>
                  </div>
                </>
              )}
            </article>

            {/* Donut chart: spending by category */}
            <article className="db-chart-card">
              <div className="db-chart-head">
                <h3 className="db-chart-title">Gastos por categoría</h3>
                <div className="db-view-toggle" role="group" aria-label="Vista de categorías">
                  <button
                    type="button"
                    className={`db-view-btn${categoryView === 'parent' ? ' active' : ''}`}
                    onClick={() => setCategoryView('parent')}
                  >
                    Padres
                  </button>
                  <button
                    type="button"
                    className={`db-view-btn${categoryView === 'child' ? ' active' : ''}`}
                    onClick={() => setCategoryView('child')}
                  >
                    Hijas
                  </button>
                </div>
              </div>
              <span className="db-view-help">
                {categoryView === 'parent'
                  ? 'Vista agregada por categoría padre.'
                  : 'Vista de categorías hijas agrupadas por relación, no por importe.'}
              </span>
              {pieData.length === 0 ? (
                <p className="db-empty">Sin datos para el periodo seleccionado.</p>
              ) : (
                <div className="db-pie-wrap">
                  <ResponsiveContainer width="100%" height={200}>
                    <PieChart>
                      <Pie
                        data={pieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={90}
                        paddingAngle={2}
                        dataKey="value"
                        labelLine={false}
                        onClick={(entry: { level?: CategoryViewMode; categoryId?: number; parentCode?: string; name?: string }) => {
                          const level = entry?.level;
                          const categoryId = entry?.categoryId;
                          const parentCode = entry?.parentCode;
                          const name = entry?.name || 'Categoría';
                          if (level === 'parent' && parentCode) {
                            setDetailsFilter(prev => (
                              prev.mode === 'parentCategory' && prev.parentCode === parentCode
                                ? { mode: 'all' }
                                : { mode: 'parentCategory', parentCode, name }
                            ));
                            return;
                          }
                          if (categoryId == null) return;
                          setDetailsFilter(prev => (
                            prev.mode === 'category' && prev.categoryId === categoryId
                              ? { mode: 'all' }
                              : { mode: 'category', categoryId, name }
                          ));
                        }}
                      >
                        {pieData.map((entry, i) => (
                          <Cell key={i} fill={entry.color} stroke="none" />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val: unknown) => [fmt(val as number)]}
                        contentStyle={CHART_TOOLTIP_STYLE}
                      />
                    </PieChart>
                  </ResponsiveContainer>

                  <ul className="db-pie-legend">
                    {pieData.map((item, i) => (
                      <li
                        key={i}
                        className={`db-pie-legend-item${
                          (item.level === 'child' && detailsFilter.mode === 'category' && detailsFilter.categoryId === item.categoryId)
                          || (item.level === 'parent' && detailsFilter.mode === 'parentCategory' && detailsFilter.parentCode === item.parentCode)
                            ? ' is-active'
                            : ''
                        }`}
                        onClick={() => {
                          if (item.level === 'parent') {
                            setDetailsFilter(prev => (
                              prev.mode === 'parentCategory' && prev.parentCode === item.parentCode
                                ? { mode: 'all' }
                                : { mode: 'parentCategory', parentCode: item.parentCode, name: item.name }
                            ));
                            return;
                          }
                          if (item.categoryId == null) {
                            return;
                          }
                          const categoryId = item.categoryId;
                          setDetailsFilter(prev => (
                            prev.mode === 'category' && prev.categoryId === categoryId
                              ? { mode: 'all' }
                              : { mode: 'category', categoryId, name: item.name }
                          ));
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (item.level === 'parent') {
                              setDetailsFilter(prev => (
                                prev.mode === 'parentCategory' && prev.parentCode === item.parentCode
                                  ? { mode: 'all' }
                                  : { mode: 'parentCategory', parentCode: item.parentCode, name: item.name }
                              ));
                              return;
                            }
                            if (item.categoryId == null) {
                              return;
                            }
                            const categoryId = item.categoryId;
                            setDetailsFilter(prev => (
                              prev.mode === 'category' && prev.categoryId === categoryId
                                ? { mode: 'all' }
                                : { mode: 'category', categoryId, name: item.name }
                            ));
                          }
                        }}
                      >
                        <span className="db-pie-dot" style={{ background: item.color }} />
                        <span className="db-pie-name">{item.emoji} {item.name}</span>
                        <span className="db-pie-pct">{item.pct.toFixed(1)}%</span>
                        <span className="db-pie-val">{fmt(item.value)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          </div>
        </>
      )}

      {budgetError && <p className="state error">{budgetError}</p>}
      {primaryBudget && budgetSnapshot && (
        <section className="db-budget" aria-label="Presupuesto principal">
          <div className="db-budget-header">
            <div><h3>Presupuesto principal</h3><span>{primaryBudget.name} · {budgetSnapshot.periodStart} — {budgetSnapshot.periodEnd}</span></div>
            {onOpenBudget && <button type="button" className="db-budget-open" onClick={() => onOpenBudget(primaryBudget.id)}>Ver presupuesto</button>}
          </div>
          {budgetSnapshot.lines.some(line => line.lineType !== 'INCOME') && <><div className="db-budget-values">
            <div><span>Presupuesto mensual</span><strong>{new Intl.NumberFormat('es-ES', { style: 'currency', currency: primaryBudget.currency }).format(budgetSnapshot.totalBudget)}</strong></div>
            <div><span>Gastado en partidas mensuales</span><strong>{new Intl.NumberFormat('es-ES', { style: 'currency', currency: primaryBudget.currency }).format(budgetSnapshot.totalSpent)}</strong></div>
            <div><span>Restante</span><strong className={budgetSnapshot.variance < 0 ? 'negative' : 'positive'}>{new Intl.NumberFormat('es-ES', { style: 'currency', currency: primaryBudget.currency }).format(budgetSnapshot.variance)}</strong></div>
            <div><span>Estado</span><strong className={budgetSnapshot.compliant ? 'positive' : 'negative'}>{budgetSnapshot.compliant ? 'Dentro del presupuesto' : 'Presupuesto superado'}</strong></div>
          </div>
          <div className="db-budget-progress" role="progressbar" aria-label="Presupuesto utilizado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={budgetSnapshot.totalBudget > 0 ? Math.min(100, Math.round(budgetSnapshot.totalSpent / budgetSnapshot.totalBudget * 100)) : budgetSnapshot.totalSpent > 0 ? 100 : 0}>
            <span className={budgetSnapshot.compliant ? '' : 'over'} style={{ width: `${budgetSnapshot.totalBudget > 0 ? Math.min(100, Math.max(0, budgetSnapshot.totalSpent / budgetSnapshot.totalBudget * 100)) : budgetSnapshot.totalSpent > 0 ? 100 : 0}%` }} />
          </div></>}
          {(budgetSnapshot.periodicLines ?? []).length > 0 && <div className="db-budget-periodic" aria-label="Partidas por periodo">
            {budgetSnapshot.periodicLines?.map(line => <div className="db-budget-periodic-line" key={line.id ?? `${line.lineType}-${line.categoryId}-${line.linePeriodStart}`}>
              <span>{line.categoryName} · {line.linePeriodStart} — {line.linePeriodEnd} · Hasta {line.lineObservedUntil}</span>
              <strong className={line.lineType !== 'INCOME' && !line.compliant ? 'negative' : ''}>{new Intl.NumberFormat('es-ES', { style: 'currency', currency: primaryBudget.currency }).format(line.spentAmount)} / {new Intl.NumberFormat('es-ES', { style: 'currency', currency: primaryBudget.currency }).format(line.budgetAmount)}</strong>
            </div>)}
          </div>}
          {budgetYearSnapshot && (() => {
            const factors: Record<string, number> = { MONTHLY: 12, QUARTERLY: 4, SEMIANNUAL: 2, ANNUAL: 1 };
            const annualBudget = primaryBudget.lines.filter(line => line.lineType !== 'INCOME')
              .reduce((sum, line) => sum + Number(line.budgetAmount) * factors[line.linePeriod ?? primaryBudget.period], 0);
            const annualSpent = Number(budgetYearSnapshot.totalSpent) + (budgetYearSnapshot.periodicLines ?? [])
              .filter(line => line.lineType !== 'INCOME').reduce((sum, line) => sum + Number(line.spentAmount), 0);
            const format = (amount: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: primaryBudget.currency }).format(amount);
            return <div className="db-budget-annual" aria-label="Resumen anual">
              <h4>Resumen anual · {budgetYearSnapshot.periodEnd.slice(0, 4)}</h4>
              <div className="db-budget-values">
                <div><span>Previsión anual</span><strong>{format(annualBudget)}</strong></div>
                <div><span>Gastado este año</span><strong>{format(annualSpent)}</strong></div>
                <div><span>Margen anual</span><strong className={annualBudget - annualSpent < 0 ? 'negative' : 'positive'}>{format(annualBudget - annualSpent)}</strong></div>
              </div>
            </div>;
          })()}
        </section>
      )}

      {!loading && !fetchError && summary && (
          <article className="db-chart-card">
            <div className="db-recent-header">
              <div className="db-recent-headline">
                <h3 className="db-chart-title">{detailsTitle}</h3>
                <span className="db-recent-subtitle">{detailsSubtitle}</span>
              </div>
              <div className="db-recent-actions">
                <button
                  type="button"
                  className={`db-sort-btn${sortField === 'date' ? ' active' : ''}`}
                  onClick={() => {
                    if (sortField === 'date') setSortDir(direction => direction === 'desc' ? 'asc' : 'desc');
                    else { setSortField('date'); setSortDir('desc'); }
                  }}
                  title="Ordenar por fecha"
                >
                  Fecha {sortField === 'date' && sortDir === 'asc' ? '↑' : '↓'}
                </button>
                <button
                  type="button"
                  className={`db-sort-btn${sortField === 'amount' ? ' active' : ''}`}
                  onClick={() => {
                    if (sortField === 'amount') setSortDir(direction => direction === 'desc' ? 'asc' : 'desc');
                    else { setSortField('amount'); setSortDir('desc'); }
                  }}
                  title="Ordenar por importe"
                >
                  Importe {sortField === 'amount' && sortDir === 'asc' ? '↑' : '↓'}
                </button>
                <span className="db-recent-count">{visibleTransactions.length} mostradas</span>
                {detailsFilter.mode !== 'all' && (
                  <button
                    type="button"
                    className="db-clear-filter"
                    onClick={() => setDetailsFilter({ mode: 'all' })}
                  >
                    Limpiar filtro
                  </button>
                )}
              </div>
            </div>
            {visibleTransactions.length === 0 ? (
              <p className="db-empty">No hay transacciones para este filtro en el periodo seleccionado.</p>
            ) : (
              <>
                <ul className="db-recent-list">
                  {visibleTransactions.map((tx, i) => (
                    <RecentRow
                      key={tx.id ?? tx.externalId ?? i}
                      tx={tx}
                      categoryCodeMap={categoryCodeMap}
                    />
                  ))}
                </ul>
              </>
            )}
          </article>
      )}
    </div>
  );
}

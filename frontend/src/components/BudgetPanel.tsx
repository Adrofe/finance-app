import axios from 'axios';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import {
  createBudgetPlan,
  deleteBudgetPlan,
  fetchBudgetPlans,
  refreshBudgetSnapshot,
  setPrimaryBudgetPlan,
} from '../services/budgetService';
import { dispatchFinanceEvent, FINANCE_EVENTS } from '../events/financeEvents';
import { CatalogService } from '../services/catalogService';
import type { TransactionCategory } from '../services/catalogService';
import { getCategoryVisual } from '../constants/visualConfig';
import type {
  BudgetLineType,
  BudgetPeriod,
  BudgetLinePeriod,
  BudgetPlanDTO,
  BudgetPlanLineRequest,
  BudgetPlanRequest,
  BudgetSnapshotDTO,
  BudgetSnapshotLineDTO,
} from '../types/budget';
import { CHART_COLORS, CHART_TICK, CHART_TOOLTIP_STYLE } from '../constants/chartTheme';
import { Icon } from './Icon';
import './investment-type-filter.css';

/* ── helpers ─────────────────────────────────────────────────────────────── */
const fmt = (n: number, currency = 'EUR') =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency }).format(n);

const pct = (spent: number, budget: number) =>
  budget > 0 ? Math.min(Math.max((spent / budget) * 100, 0), 100) : spent > 0 ? 100 : 0;

const PERIOD_LABELS: Record<BudgetPeriod, string> = {
  MONTHLY: 'Mensual',
  QUARTERLY: 'Trimestral',
  ANNUAL: 'Anual',
  CUSTOM: 'Personalizado',
};
const LINE_PERIOD_LABELS: Record<BudgetLinePeriod, string> = {
  MONTHLY: 'Mensual', QUARTERLY: 'Trimestral', SEMIANNUAL: 'Semestral', ANNUAL: 'Anual',
};
const isLongPeriod = (line: BudgetSnapshotLineDTO) => line.linePeriod != null && line.linePeriod !== 'MONTHLY';

const toISO = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function today(): string {
  return toISO(new Date());
}

function firstDayOfMonth(): string {
  const d = new Date();
  d.setDate(1);
  return toISO(d);
}

type BudgetPreset = 'this-month' | 'last-month' | '3-months' | '6-months' | 'this-year' | 'custom';

const BUDGET_PRESET_LABELS: Record<BudgetPreset, string> = {
  'this-month':  'Este mes',
  'last-month':  'Mes anterior',
  '3-months':    'Últimos 3m',
  '6-months':    'Últimos 6m',
  'this-year':   'Este año',
  'custom':      'Personalizado',
};

const BUDGET_PRESETS: BudgetPreset[] = [
  'this-month', 'last-month', '3-months', '6-months', 'this-year', 'custom',
];

function getBudgetPresetDates(p: BudgetPreset): { start: string; end: string } {
  const t = new Date();
  const y = t.getFullYear();
  const m = t.getMonth();
  switch (p) {
    case 'this-month':  return { start: toISO(new Date(y, m, 1)),     end: toISO(t) };
    case 'last-month':  return { start: toISO(new Date(y, m - 1, 1)), end: toISO(new Date(y, m, 0)) };
    case '3-months':    return { start: toISO(new Date(y, m - 2, 1)), end: toISO(t) };
    case '6-months':    return { start: toISO(new Date(y, m - 5, 1)), end: toISO(t) };
    case 'this-year':   return { start: toISO(new Date(y, 0, 1)),     end: toISO(t) };
    default:            return { start: '', end: '' };
  }
}

/* ── Plan creation modal ─────────────────────────────────────────────────── */
type CreatePlanModalProps = {
  accessToken: string;
  onClose: () => void;
  onSave: (req: BudgetPlanRequest) => Promise<void>;
  saving: boolean;
  initialPlan?: BudgetPlanDTO | null;
};

const emptyLine = (lineType: BudgetLineType = 'EXPENSE'): BudgetPlanLineRequest => ({
  categoryCode: '',
  categoryName: '',
  budgetAmount: 0,
  linePeriod: 'MONTHLY',
  lineType,
});

function CreatePlanModal({ accessToken, onClose, onSave, saving, initialPlan }: CreatePlanModalProps) {
  const [name, setName] = useState(initialPlan?.name ?? '');
  const [description, setDescription] = useState(initialPlan?.description ?? '');
  const [period, setPeriod] = useState<BudgetPeriod>(initialPlan?.period ?? 'MONTHLY');
  const [currency, setCurrency] = useState(initialPlan?.currency ?? 'EUR');
  const [startDate, setStartDate] = useState(initialPlan?.startDate ?? firstDayOfMonth());
  const [endDate, setEndDate] = useState(initialPlan?.endDate ?? today());
  const [lines, setLines] = useState<BudgetPlanLineRequest[]>(
    initialPlan?.lines?.length
      ? initialPlan.lines.map(line => ({
          categoryId: line.categoryId,
          categoryCode: line.categoryCode,
          categoryName: line.categoryName,
          budgetAmount: line.budgetAmount,
          linePeriod: line.linePeriod ?? null,
          lineType: line.lineType,
        }))
      : [emptyLine('EXPENSE')]
  );
  const [error, setError] = useState<string | null>(null);
  const [lineTab, setLineTab] = useState<BudgetLineType>('EXPENSE');

  // Category picker
  const [categories, setCategories] = useState<TransactionCategory[]>([]);
  const [activePickerIdx, setActivePickerIdx] = useState<number | null>(null);
  const [categorySearch, setCategorySearch] = useState('');
  const pickerDialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    CatalogService.fetchCategories(accessToken).then(setCategories).catch(() => {});
  }, [accessToken]);

  // Close picker on outside click
  useEffect(() => {
    if (activePickerIdx === null) return;
    const handle = (e: MouseEvent) => {
      if (pickerDialogRef.current && !pickerDialogRef.current.contains(e.target as Node)) {
        setActivePickerIdx(null);
        setCategorySearch('');
      }
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, [activePickerIdx]);

  const parentCategories = categories.filter(c => !c.parentId);
  const childCategoriesMap = categories.reduce<Record<number, TransactionCategory[]>>((acc, cat) => {
    if (cat.parentId) {
      if (!acc[cat.parentId]) acc[cat.parentId] = [];
      acc[cat.parentId].push(cat);
    }
    return acc;
  }, {});

  const filteredParents = parentCategories.filter(p => {
    if (!categorySearch.trim()) return true;
    const q = categorySearch.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      p.code?.toLowerCase().includes(q) ||
      (childCategoriesMap[p.id] || []).some(c => c.name.toLowerCase().includes(q) || c.code?.toLowerCase().includes(q))
    );
  });

  const getVisibleChildren = (parentId: number): TransactionCategory[] => {
    const children = childCategoriesMap[parentId] || [];
    if (!categorySearch.trim()) return children;
    const q = categorySearch.toLowerCase();
    return children.filter(c => c.name.toLowerCase().includes(q) || c.code?.toLowerCase().includes(q));
  };

  const pickCategory = (lineIdx: number, cat: TransactionCategory | null) => {
    setLines(prev => prev.map((l, i) =>
      i === lineIdx
        ? { ...l, categoryId: cat?.id, categoryCode: cat?.code ?? '', categoryName: cat?.name ?? '' }
        : l
    ));
    setActivePickerIdx(null);
    setCategorySearch('');
  };

  const updateLine = (i: number, field: keyof BudgetPlanLineRequest, value: string | number | null) => {
    setLines(prev => prev.map((l, idx) => idx === i ? { ...l, [field]: value } : l));
  };

  const addLine = () => setLines(prev => [...prev, emptyLine(lineTab)]);
  const removeLine = (i: number) => setLines(prev => prev.filter((_, idx) => idx !== i));
  const visibleLines = lines.map((l, i) => ({ ...l, _idx: i })).filter(l => l.lineType === lineTab);

  const handleSubmit = async () => {
    setError(null);
    if (!name.trim()) { setError('El nombre es obligatorio'); return; }
    if (lines.some(l => !l.categoryCode.trim() || l.budgetAmount <= 0)) {
      setError('Todas las líneas requieren código de categoría y un importe mayor que 0');
      return;
    }
    const req: BudgetPlanRequest = {
      id: initialPlan?.id,
      name: name.trim(),
      description: description.trim() || undefined,
      period,
      currency,
      startDate: period === 'CUSTOM' ? startDate : undefined,
      endDate: period === 'CUSTOM' ? endDate : undefined,
      lines,
    };
    await onSave(req);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ width: 640, maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="modal-header">
          <h4>{initialPlan ? 'Editar plan de presupuesto' : 'Nuevo plan de presupuesto'}</h4>
          <button type="button" className="btn icon-btn" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>
        </div>
        <div className="modal-body" style={{ display: 'block', padding: '20px 24px' }}>
          <div className="bdg-form-grid">
            <div className="bdg-form-field">
              <label>Nombre *</label>
              <input
                type="text"
                className="bdg-input"
                placeholder="Presupuesto mensual"
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </div>
            {initialPlan?.lines.some(line => !line.linePeriod) ? <div className="bdg-form-field">
              <label>Periodicidad de partidas anteriores</label>
              <select className="bdg-input" value={period} onChange={e => setPeriod(e.target.value as BudgetPeriod)}>
                <option value="MONTHLY">Mensual</option>
                <option value="QUARTERLY">Trimestral</option>
                <option value="ANNUAL">Anual</option>
                <option value="CUSTOM">Personalizado</option>
              </select>
            </div> : <div className="bdg-form-field">
              <label htmlFor="budget-plan-validity">Vigencia del plan</label>
              <select id="budget-plan-validity" className="bdg-input" value={period === 'CUSTOM' ? 'CUSTOM' : 'RECURRING'} onChange={event => setPeriod(event.target.value === 'CUSTOM' ? 'CUSTOM' : 'MONTHLY')}>
                <option value="RECURRING">Sin fechas de fin</option>
                <option value="CUSTOM">Fechas personalizadas</option>
              </select>
            </div>}
            <div className="bdg-form-field" style={{ gridColumn: '1 / -1' }}>
              <label>Descripción</label>
              <input
                type="text"
                className="bdg-input"
                placeholder="Descripción opcional"
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            </div>
            {period === 'CUSTOM' && (
              <>
                <div className="bdg-form-field">
                  <label>Fecha inicio</label>
                  <input type="date" className="bdg-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
                </div>
                <div className="bdg-form-field">
                  <label>Fecha fin</label>
                  <input type="date" className="bdg-input" value={endDate} onChange={e => setEndDate(e.target.value)} />
                </div>
              </>
            )}
            <div className="bdg-form-field">
              <label>Moneda</label>
              <select className="bdg-input" value={currency} onChange={e => setCurrency(e.target.value)}>
                <option value="EUR">EUR</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>

          <div className="bdg-lines-header">
            <div className="bdg-line-tabs">
              <button
                type="button"
                className={`bdg-line-tab ${lineTab === 'EXPENSE' ? 'active' : ''}`}
                onClick={() => setLineTab('EXPENSE')}
              ><Icon name="receipt" /> Gastos ({lines.filter(l => l.lineType === 'EXPENSE').length})</button>
              <button
                type="button"
                className={`bdg-line-tab ${lineTab === 'INCOME' ? 'active' : ''}`}
                onClick={() => setLineTab('INCOME')}
              ><Icon name="coins" /> Ingresos ({lines.filter(l => l.lineType === 'INCOME').length})</button>
            </div>
            <button type="button" className="btn small" onClick={addLine}>+ Añadir línea</button>
          </div>

          <div className="bdg-lines-table">
            <div className="bdg-lines-row bdg-lines-head">
              <span>Categoría</span>
              <span>{lineTab === 'INCOME' ? 'Ingreso esperado' : 'Importe'}</span>
              <span>Periodicidad</span>
              <span />
            </div>
            {visibleLines.length === 0 && (
              <div className="bdg-lines-empty">
                <span>Sin líneas de {lineTab === 'INCOME' ? 'ingresos' : 'gastos'}. Pulsa "+ Añadir línea".</span>
              </div>
            )}
            {visibleLines.map((line) => {
              const selectedCat = categories.find(c => c.id === line.categoryId);
              const selectedVisual = selectedCat ? getCategoryVisual(selectedCat.code || selectedCat.name) : undefined;
              const isPickerOpen = activePickerIdx === line._idx;
              return (
                <div key={line._idx} className="bdg-lines-row">
                  {/* Category picker trigger */}
                  <button
                    type="button"
                    className={'category-trigger bdg-cat-trigger' + (isPickerOpen ? ' active' : '')}
                    onClick={() => {
                      setActivePickerIdx(isPickerOpen ? null : line._idx);
                      setCategorySearch('');
                    }}
                  >
                    {selectedCat ? (
                      <span className="category-trigger-value">
                        {selectedVisual && <span className="category-visual-icon" style={{ color: selectedVisual.color, background: `${selectedVisual.color}22` }} aria-hidden="true">{selectedVisual.emoji}</span>}
                        <span>
                          {selectedCat.parentName
                            ? selectedCat.parentName + ' › ' + selectedCat.name
                            : selectedCat.name}
                        </span>
                      </span>
                    ) : (
                      <span className="category-trigger-placeholder">
                        {lineTab === 'INCOME' ? 'Ej: Salario' : 'Ej: Alimentación'}
                      </span>
                    )}
                    <span className="category-trigger-arrow"><Icon name={isPickerOpen ? 'chevron-up' : 'chevron-down'} /></span>
                  </button>

                  <input
                    type="number"
                    className="bdg-input small"
                    min={0}
                    step={10}
                    placeholder="0"
                    value={line.budgetAmount || ''}
                    onChange={e => updateLine(line._idx, 'budgetAmount', parseFloat(e.target.value) || 0)}
                  />
                  <select className="bdg-input small" aria-label={`Periodicidad de ${selectedCat?.name || `partida ${line._idx + 1}`}`} value={line.linePeriod ?? ''} onChange={e => updateLine(line._idx, 'linePeriod', e.target.value || null)}>
                    {(!line.linePeriod || initialPlan?.lines.some(original => original.categoryId === line.categoryId && original.lineType === line.lineType && !original.linePeriod)) && <option value="">Según plan</option>}
                    {Object.entries(LINE_PERIOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <button
                    type="button"
                    className="btn icon-btn danger"
                    onClick={() => removeLine(line._idx)}
                    aria-label="Eliminar línea"
                  ><Icon name="close" /></button>
                </div>
              );
            })}
          </div>

          {/* Category picker floating dialog — rendered once, outside the lines table */}
          {activePickerIdx !== null && (
            <div
              className="category-picker-overlay"
              onClick={() => { setActivePickerIdx(null); setCategorySearch(''); }}
            >
              <div
                ref={pickerDialogRef}
                className="category-picker-dialog"
                onClick={e => e.stopPropagation()}
              >
                <div className="category-picker-header">
                  <span>Seleccionar categoría</span>
                  <button
                    type="button"
                    className="category-picker-close"
                    onClick={() => { setActivePickerIdx(null); setCategorySearch(''); }}
                  ><Icon name="close" /></button>
                </div>

                <div className="category-picker-search-bar">
                  <span className="category-search-icon"><Icon name="search" /></span>
                  <input
                    className="category-search-input"
                    placeholder="Filtrar categorías..."
                    value={categorySearch}
                    onChange={e => setCategorySearch(e.target.value)}
                    autoFocus
                  />
                  {categorySearch && (
                    <button type="button" className="category-search-clear" onClick={() => setCategorySearch('')}><Icon name="close" /></button>
                  )}
                </div>

                <div className="category-picker-list">
                  <div
                    className={'category-none-item' + (!lines[activePickerIdx]?.categoryId ? ' selected' : '')}
                    onClick={() => pickCategory(activePickerIdx, null)}
                  >
                    Sin categoría
                  </div>

                  <div className="category-picker-grid">
                    {filteredParents.map(parent => {
                      const pv = getCategoryVisual(parent.code || parent.name);
                      const children = getVisibleChildren(parent.id);
                      const totalChildren = (childCategoriesMap[parent.id] || []).length;
                      return (
                        <div key={parent.id} className="category-group">
                          <div
                            className={'category-parent-row' + (lines[activePickerIdx]?.categoryId === parent.id ? ' selected' : '')}
                            onClick={() => pickCategory(activePickerIdx, parent)}
                          >
                            <span className="cat-emoji" style={{ color: pv.color, background: `${pv.color}22`, borderRadius: 4 }} aria-hidden="true">{pv.emoji}</span>
                            <span className="cat-name">{parent.name}</span>
                            {totalChildren > 0 && (
                              <span className="cat-count">{totalChildren}</span>
                            )}
                          </div>
                          {children.map(child => {
                            const cv = getCategoryVisual(child.code || child.name);
                            return (
                              <div
                                key={child.id}
                                className={'category-child-row' + (lines[activePickerIdx]?.categoryId === child.id ? ' selected' : '')}
                                onClick={() => pickCategory(activePickerIdx, child)}
                              >
                                <span className="cat-emoji" style={{ color: cv.color, background: `${cv.color}22`, borderRadius: 4 }} aria-hidden="true">{cv.emoji}</span>
                                <span className="cat-name">{child.name}</span>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>

                  {filteredParents.length === 0 && (
                    <div className="category-no-results">
                      Sin resultados para "{categorySearch}"
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {error && <p className="bdg-form-error">{error}</p>}

          <div className="bdg-modal-actions">
            <button type="button" className="btn secondary" onClick={onClose}>Cancelar</button>
            <button type="button" className="btn primary" onClick={handleSubmit} disabled={saving}>
              {saving ? 'Guardando…' : initialPlan ? 'Guardar cambios' : 'Crear plan'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Snapshot compliance line ────────────────────────────────────────────── */
function SnapshotLine({ line, currency, informational = false }: { line: BudgetSnapshotLineDTO; currency: string; informational?: boolean }) {
  const isIncome = line.lineType === 'INCOME';
  const visual = getCategoryVisual(line.categoryCode);
  const progress = pct(line.spentAmount, line.budgetAmount);
  const pendingIncome = isIncome && !line.compliant && !!line.lineObservedUntil && !!line.linePeriodEnd && line.lineObservedUntil < line.linePeriodEnd;
  const over = isIncome
    ? line.spentAmount > line.budgetAmount   // income over = surplus (good)
    : line.spentAmount > line.budgetAmount;  // expense over = bad

  return (
    <div className="bdg-snap-line">
      <div className="bdg-snap-line-header">
        <div className="bdg-snap-line-cat">
          <span className="category-visual-icon" style={{ color: visual.color, background: `${visual.color}22` }} aria-hidden="true">{visual.emoji}</span>
          <span className="bdg-cat-name">{line.categoryName || line.categoryCode}</span>
          {isIncome && <span className="bdg-type-tag income">ingreso</span>}
        </div>
        <div className="bdg-snap-line-amounts">
          <span className={!informational && !isIncome && over ? 'bdg-over' : !informational && isIncome && over ? 'bdg-income-surplus' : ''}>
            {fmt(line.spentAmount, currency)}
          </span>
          {!informational && <><span className="bdg-sep">/</span>
          <span className="bdg-budget">{fmt(line.budgetAmount, currency)}</span>
          <span className={`bdg-badge ${pendingIncome ? '' : line.compliant ? 'ok' : 'ko'}`}>{pendingIncome ? 'Pendiente' : line.compliant ? '✓' : '✗'}</span></>}
        </div>
      </div>
      {informational ? <span className="bdg-pct">{line.linePeriod && LINE_PERIOD_LABELS[line.linePeriod]} · {isIncome ? 'Recibido en el mes' : 'Gastado en el mes'}</span> : <>
      {line.linePeriodStart && <span className="bdg-pct">{line.linePeriod && LINE_PERIOD_LABELS[line.linePeriod]} · {line.linePeriodStart} — {line.linePeriodEnd} · Hasta {line.lineObservedUntil}</span>}
      <div className="bdg-bar-track">
        <div
          className={`bdg-bar-fill ${isIncome ? 'income' : ''} ${over && !isIncome ? 'over' : ''}`}
          style={{ width: `${progress}%` }}
        />
      </div>
      <div className="bdg-snap-line-footer">
        <span className="bdg-pct">
          {isIncome ? `${progress.toFixed(0)}% recibido` : `${progress.toFixed(0)}% utilizado`}
        </span>
        <span className={`bdg-variance ${isIncome ? (line.variance >= 0 ? 'pos' : 'neg') : (line.variance >= 0 ? 'pos' : 'neg')}`}>
          {isIncome
            ? (line.variance >= 0 ? `+${fmt(line.variance, currency)} de más` : `${fmt(line.variance, currency)} pendiente`)
            : (line.variance >= 0 ? `+${fmt(line.variance, currency)} restante` : `${fmt(line.variance, currency)} excedido`)}
        </span>
      </div>
      </>}
    </div>
  );
}

/* ── Plan detail view ────────────────────────────────────────────────────── */
type PlanDetailProps = {
  plan: BudgetPlanDTO;
  token: string;
  onBack: () => void;
  onEdit: (plan: BudgetPlanDTO) => void;
  onUnauthorized?: (msg: string) => void;
};

function PlanDetail({ plan, token, onBack, onEdit, onUnauthorized }: PlanDetailProps) {
  const [snapshot, setSnapshot] = useState<BudgetSnapshotDTO | null>(null);
  const [loadingSnap, setLoadingSnap] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preset, setPreset] = useState<BudgetPreset>('this-month');
  const [startDate, setStartDate] = useState(() => getBudgetPresetDates('this-month').start);
  const [endDate, setEndDate] = useState(() => getBudgetPresetDates('this-month').end);
  const [chartView, setChartView] = useState<'subcategory' | 'parent'>('subcategory');
  const [selectedYear, setSelectedYear] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState<{ key: string; label: string } | null>(null);
  const requestId = useRef(0);

  const doRefresh = useCallback(async (start: string, end: string) => {
    setError(null);
    if (!start || !end) { setError('Selecciona un rango de fechas'); return; }
    if (start > end) { setError('La fecha inicial debe ser anterior a la fecha final'); return; }
    const currentRequest = ++requestId.current;
    try {
      setRefreshing(true);
      const snap = await refreshBudgetSnapshot(token, plan.id, start, end);
      if (currentRequest === requestId.current) setSnapshot(snap);
    } catch (err: unknown) {
      if (currentRequest !== requestId.current) return;
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        onUnauthorized?.('Sesión expirada');
      } else {
        setError(axios.isAxiosError(err) && err.response?.status === 422
          ? 'Hay transacciones en otra divisa. El presupuesto aún no convierte divisas automáticamente.'
          : axios.isAxiosError(err) ? err.response?.data?.message || 'Error calculando el presupuesto' : 'Error calculando el presupuesto');
      }
    } finally {
      if (currentRequest === requestId.current) {
        setRefreshing(false);
        setLoadingSnap(false);
      }
    }
  }, [token, plan.id, onUnauthorized]);

  useEffect(() => {
    const range = getBudgetPresetDates('this-month');
    void doRefresh(range.start, range.end);
    return () => { requestId.current += 1; };
  }, [doRefresh]);

  const prevPlanRef = useRef(plan);
  useEffect(() => {
    if (prevPlanRef.current !== plan) {
      prevPlanRef.current = plan;
      void doRefresh(startDate, endDate);
    }
  }, [plan, doRefresh, startDate, endDate]);

  const handleRefresh = () => {
    setSelectedYear('ALL');
    setSelectedCategory(null);
    void doRefresh(startDate, endDate);
  };

  const handlePreset = (p: BudgetPreset) => {
    setPreset(p);
    if (p !== 'custom') {
      const { start, end } = getBudgetPresetDates(p);
      setStartDate(start);
      setEndDate(end);
      setSelectedYear('ALL');
      setSelectedCategory(null);
      doRefresh(start, end);
    }
  };

  const months = snapshot?.months ?? [];
  const years = [...new Set(months.map(month => month.monthStart.slice(0, 4)))].sort().reverse();
  const shownMonths = selectedYear === 'ALL' ? months : months.filter(month => month.monthStart.startsWith(selectedYear));
  const yearLines = useMemo(() => {
    if (!snapshot) return [];
    if (selectedYear === 'ALL' || months.length === 0) return snapshot.lines;
    const grouped = new Map<string, BudgetSnapshotLineDTO>();
    shownMonths.flatMap(month => month.lines).filter(line => !isLongPeriod(line)).forEach(line => {
      const key = `${line.lineType}:${line.categoryId ?? line.categoryCode}`;
      const previous = grouped.get(key);
      if (!previous) grouped.set(key, { ...line });
      else {
        previous.budgetAmount += Number(line.budgetAmount) || 0;
        previous.spentAmount += Number(line.spentAmount) || 0;
        previous.transactionCount += Number(line.transactionCount) || 0;
      }
    });
    return [...grouped.values()].map(line => {
      const variance = line.lineType === 'INCOME' ? line.spentAmount - line.budgetAmount : line.budgetAmount - line.spentAmount;
      return { ...line, variance, compliant: variance >= 0 };
    });
  }, [snapshot, selectedYear, months, shownMonths]);
  const displayedTotals = useMemo(() => {
    if (!snapshot) return null;
    if (selectedYear === 'ALL' || months.length === 0) return snapshot;
    const totals = shownMonths.reduce((result, month) => ({
      totalBudget: result.totalBudget + Number(month.totalBudget), totalSpent: result.totalSpent + Number(month.totalSpent),
      totalExpectedIncome: result.totalExpectedIncome + Number(month.totalExpectedIncome), totalIncome: result.totalIncome + Number(month.totalIncome),
    }), { totalBudget: 0, totalSpent: 0, totalExpectedIncome: 0, totalIncome: 0 });
    return { ...snapshot, ...totals, variance: totals.totalBudget - totals.totalSpent, compliant: totals.totalSpent <= totals.totalBudget,
      incomeVariance: totals.totalIncome - totals.totalExpectedIncome, netBalance: totals.totalIncome - totals.totalSpent };
  }, [snapshot, selectedYear, months, shownMonths]);
  const totalProgress = displayedTotals ? pct(displayedTotals.totalSpent, displayedTotals.totalBudget) : 0;
  const hasMonthlyExpenses = (snapshot?.lines ?? []).some(line => line.lineType !== 'INCOME');
  const exceededMonths = shownMonths.filter(month => !month.compliant).length;
  const categoryKey = (line: BudgetSnapshotLineDTO) => chartView === 'parent' ? line.categoryCode.split('.')[0] : String(line.categoryId ?? line.categoryCode);
  const matchesCategory = (line: BudgetSnapshotLineDTO) => !selectedCategory || categoryKey(line) === selectedCategory.key;

  const expenseChartData = useMemo(() => {
    if (!snapshot) return [];
    const expenseLines = yearLines.filter(l => l.lineType !== 'INCOME');
    if (chartView === 'subcategory') {
      return expenseLines.map(l => ({
        name: l.categoryName || l.categoryCode, key: String(l.categoryId ?? l.categoryCode), code: l.categoryCode,
        Presupuesto: Number(l.budgetAmount) || 0,
        Gastado: Number(l.spentAmount) || 0,
      }));
    }
    const map = new Map<string, { name: string; key: string; code: string; Presupuesto: number; Gastado: number }>();
    for (const l of expenseLines) {
      const parent = l.categoryCode ? l.categoryCode.split('.')[0] : (l.categoryName || 'OTRO');
      const existing = map.get(parent);
      if (existing) {
        existing.Presupuesto += Number(l.budgetAmount) || 0;
        existing.Gastado += Number(l.spentAmount) || 0;
      } else {
        map.set(parent, {
          name: parent,
          key: parent,
          code: parent,
          Presupuesto: Number(l.budgetAmount) || 0,
          Gastado: Number(l.spentAmount) || 0,
        });
      }
    }
    return Array.from(map.values());
  }, [snapshot, chartView, yearLines]);

  const trendData = shownMonths.map(month => {
    const lines = month.lines.filter(line => line.lineType !== 'INCOME' && !isLongPeriod(line) && matchesCategory(line));
    return {
      name: new Date(Number(month.monthStart.slice(0, 4)), Number(month.monthStart.slice(5, 7)) - 1, 1).toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }),
      Presupuesto: lines.reduce((sum, line) => sum + Number(line.budgetAmount), 0),
      Gastado: lines.reduce((sum, line) => sum + Number(line.spentAmount), 0),
    };
  });

  return (
    <div className="bdg-detail">
      <div className="bdg-detail-topbar">
        <button type="button" className="btn small" onClick={onBack}>← Volver</button>
        <button type="button" className="btn small" onClick={() => onEdit(plan)}><Icon name="edit" /> Editar plan</button>
        <div className="bdg-detail-title">
          <h3>{plan.name}</h3>
          {plan.description && <p>{plan.description}</p>}
        </div>
        <span className="bdg-period-pill">{plan.lines.some(line => line.linePeriod) ? 'Por partida' : PERIOD_LABELS[plan.period]}</span>
      </div>

      {/* Period preset buttons + date range + refresh */}
      <div className="bdg-refresh-bar">
        <div className="bdg-presets">
          {BUDGET_PRESETS.map(p => (
            <button
              key={p}
              type="button"
              className={`bdg-preset-btn${preset === p ? ' active' : ''}`}
              onClick={() => handlePreset(p)}
              disabled={refreshing}
            >
              {BUDGET_PRESET_LABELS[p]}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <>
            <div className="bdg-date-group">
              <label htmlFor="budget-range-start">Desde</label>
              <input id="budget-range-start" type="date" className="bdg-input small" value={startDate} onChange={e => setStartDate(e.target.value)} />
            </div>
            <div className="bdg-date-group">
              <label htmlFor="budget-range-end">Hasta</label>
              <input id="budget-range-end" type="date" className="bdg-input small" value={endDate} onChange={e => setEndDate(e.target.value)} />
            </div>
            <button
              type="button"
              className="btn primary"
              onClick={handleRefresh}
              disabled={refreshing}
            >
              {refreshing ? '⟳ Calculando…' : '⟳ Calcular'}
            </button>
          </>
        )}
        {refreshing && preset !== 'custom' && (
          <span className="bdg-loading-hint">⟳ Calculando…</span>
        )}
        {years.length > 0 && (
          <label className="bdg-year-filter">Año
            <select className="bdg-input small" value={selectedYear} onChange={event => setSelectedYear(event.target.value)}>
              <option value="ALL">Todos</option>
              {years.map(year => <option key={year} value={year}>{year}</option>)}
            </select>
          </label>
        )}
      </div>
      {error && <p className="bdg-error">{error}</p>}

      {/* Snapshot summary */}
      {loadingSnap && <p className="state">Cargando análisis…</p>}
      {!loadingSnap && !snapshot && (
        <div className="bdg-empty-snap">
          <span className="bdg-empty-icon"><Icon name="chart" /></span>
          <p>Aún no hay análisis. Selecciona un rango y pulsa <strong>Calcular</strong>.</p>
        </div>
      )}
      {snapshot && displayedTotals && (
        <>
          {hasMonthlyExpenses && <div className="bdg-snap-summary">
            <div className="bdg-snap-kpi">
              <span className="bdg-kpi-label">Presupuesto mensual</span>
              <span className="bdg-kpi-value">{fmt(displayedTotals.totalBudget, plan.currency)}</span>
            </div>
            <div className="bdg-snap-kpi">
              <span className="bdg-kpi-label">Gastado en partidas mensuales</span>
              <span className={`bdg-kpi-value ${displayedTotals.totalSpent > displayedTotals.totalBudget ? 'bdg-over' : ''}`}>
                {fmt(displayedTotals.totalSpent, plan.currency)}
              </span>
            </div>
            <div className="bdg-snap-kpi">
              <span className="bdg-kpi-label">Restante</span>
              <span className={`bdg-kpi-value ${(displayedTotals.variance ?? 0) < 0 ? 'bdg-over' : 'bdg-ok'}`}>
                {fmt(displayedTotals.variance ?? 0, plan.currency)}
              </span>
            </div>
            <div className="bdg-snap-kpi">
              <span className="bdg-kpi-label">Estado mensual</span>
              <span className={`bdg-badge large ${displayedTotals.compliant ? 'ok' : 'ko'}`}>
                {displayedTotals.compliant ? '✓ Dentro del presupuesto' : '✗ Presupuesto superado'}
              </span>
              {exceededMonths > 0 && <small className="bdg-month-warning">{exceededMonths} {exceededMonths === 1 ? 'mes excedido' : 'meses excedidos'}</small>}
            </div>
          </div>}

          {/* Income summary KPIs (shown only if there are income lines) */}
          {displayedTotals.totalExpectedIncome != null && displayedTotals.totalExpectedIncome > 0 && (
            <div className="bdg-snap-summary income-row">
              <div className="bdg-snap-kpi">
                <span className="bdg-kpi-label">Ingreso esperado</span>
                <span className="bdg-kpi-value income">{fmt(displayedTotals.totalExpectedIncome, plan.currency)}</span>
              </div>
              <div className="bdg-snap-kpi">
                <span className="bdg-kpi-label">Ingreso real</span>
                <span className={`bdg-kpi-value ${(displayedTotals.totalIncome ?? 0) >= displayedTotals.totalExpectedIncome ? 'bdg-ok' : 'bdg-over'}`}>
                  {fmt(displayedTotals.totalIncome ?? 0, plan.currency)}
                </span>
              </div>
              <div className="bdg-snap-kpi">
                <span className="bdg-kpi-label">Balance de partidas mensuales</span>
                <span className={`bdg-kpi-value ${(displayedTotals.netBalance ?? 0) >= 0 ? 'bdg-ok' : 'bdg-over'}`}>
                  {(displayedTotals.netBalance ?? 0) >= 0 ? '+' : ''}{fmt(displayedTotals.netBalance ?? 0, plan.currency)}
                </span>
              </div>
            </div>
          )}

          {/* Global progress bar */}
          {hasMonthlyExpenses && <div className="bdg-global-bar-wrap">
            <div className="bdg-bar-track global">
              <div
                className={`bdg-bar-fill ${displayedTotals.totalSpent > displayedTotals.totalBudget ? 'over' : ''}`}
                style={{ width: `${totalProgress}%` }}
              />
            </div>
            <span className="bdg-pct">{totalProgress.toFixed(0)}%</span>
          </div>}

          <div className="bdg-snap-period">
            Período analizado: <strong>{snapshot.periodStart}</strong> — <strong>{snapshot.periodEnd}</strong>
            &nbsp;·&nbsp; Calculado el {snapshot.generatedAt ? new Date(snapshot.generatedAt).toLocaleString('es-ES') : '—'}
            <span className="bdg-period-note">Los meses parciales se comparan con su presupuesto mensual completo.</span>
          </div>

          {/* Budget vs spent chart */}
          {expenseChartData.length > 0 && (
            <div className="bdg-chart-section">
              <div className="bdg-chart-header">
                <span className="bdg-chart-title"><Icon name="chart" /> Presupuesto vs Gasto por categoría</span>
                <div className="bdg-chart-toggle">
                  <button
                    type="button"
                    className={`bdg-preset-btn small${chartView === 'subcategory' ? ' active' : ''}`}
                    onClick={() => { setChartView('subcategory'); setSelectedCategory(null); }}
                  >Subcategoría</button>
                  <button
                    type="button"
                    className={`bdg-preset-btn small${chartView === 'parent' ? ' active' : ''}`}
                    onClick={() => { setChartView('parent'); setSelectedCategory(null); }}
                  >Categoría padre</button>
                </div>
              </div>
              <div className="bdg-category-options" role="group" aria-label="Filtrar por categoría">
                {expenseChartData.map(item => {
                  const visual = getCategoryVisual(item.code);
                  return (
                    <button type="button" key={item.key} className={`investment-type-filter-button bdg-category-filter${selectedCategory?.key === item.key ? ' active' : ''}`} aria-pressed={selectedCategory?.key === item.key} onClick={() => setSelectedCategory(current => current?.key === item.key ? null : { key: item.key, label: item.name })}>
                      <span className="category-visual-icon" style={{ color: visual.color, background: `${visual.color}22` }} aria-hidden="true">{visual.emoji}</span>
                      <span>{item.name}</span>
                    </button>
                  );
                })}
              </div>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={expenseChartData} margin={{ top: 8, right: 16, left: 16, bottom: 60 }}>
                  <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: 'var(--muted)' }}
                    angle={-35}
                    textAnchor="end"
                    interval={0}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: 'var(--muted)' }}
                    tickFormatter={v => new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 }).format(v)}
                  />
                  <Tooltip
                    formatter={(value, name) => [
                      typeof value === 'number'
                        ? new Intl.NumberFormat('es-ES', { style: 'currency', currency: plan.currency }).format(value)
                        : String(value),
                      name,
                    ]}
                    contentStyle={CHART_TOOLTIP_STYLE}
                  />
                  <Legend verticalAlign="top" wrapperStyle={{ fontSize: '0.85rem', paddingBottom: '8px' }} />
                  <Bar dataKey="Presupuesto" fill={CHART_COLORS.reference} radius={[4, 4, 0, 0]} maxBarSize={48} onClick={entry => { const item = entry.payload as { key: string; name: string }; setSelectedCategory({ key: item.key, label: item.name }); }} />
                  <Bar
                    dataKey="Gastado"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={48}
                    fill={CHART_COLORS.main}
                    label={false}
                    onClick={entry => { const item = entry.payload as { key: string; name: string }; setSelectedCategory({ key: item.key, label: item.name }); }}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {selectedCategory && (
            <div className="bdg-category-selection">
              <span>Categoría: <strong>{selectedCategory.label}</strong></span>
              <button type="button" className="btn small" onClick={() => setSelectedCategory(null)}>Todas las categorías</button>
            </div>
          )}

          {months.length > 0 && (
            <section className="bdg-monthly" aria-label="Seguimiento mensual">
              <h4>Seguimiento mensual{selectedCategory ? ` · ${selectedCategory.label}` : ''}</h4>
              {selectedCategory && trendData.length > 0 && (
                <div className="bdg-trend-chart">
                  <ResponsiveContainer width="100%" height={220}>
                    <LineChart data={trendData} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                      <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
                      <XAxis dataKey="name" tick={CHART_TICK} />
                      <YAxis tick={CHART_TICK} />
                      <Tooltip formatter={value => typeof value === 'number' ? fmt(value, plan.currency) : String(value)} />
                      <Legend />
                      <Line type="monotone" dataKey="Presupuesto" stroke={CHART_COLORS.reference} />
                      <Line type="monotone" dataKey="Gastado" stroke={CHART_COLORS.main} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
              {shownMonths.map(month => {
                const lines = month.lines.filter(line => line.lineType !== 'INCOME' && !isLongPeriod(line) && matchesCategory(line));
                const incomeLines = selectedCategory ? [] : month.lines.filter(line => line.lineType === 'INCOME' && !isLongPeriod(line));
                const periodicMonthLines = month.lines.filter(line => isLongPeriod(line) && (!selectedCategory || matchesCategory(line)) && Number(line.spentAmount) !== 0);
                const budget = selectedCategory ? lines.reduce((sum, line) => sum + Number(line.budgetAmount), 0) : Number(month.totalBudget);
                const spent = selectedCategory ? lines.reduce((sum, line) => sum + Number(line.spentAmount), 0) : Number(month.totalSpent);
                const year = Number(month.monthStart.slice(0, 4));
                const monthNumber = Number(month.monthStart.slice(5, 7));
                const label = new Date(year, monthNumber - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
                const partial = snapshot.periodStart > month.monthStart || snapshot.periodEnd < toISO(new Date(year, monthNumber, 0));
                return (
                  <details key={month.monthStart} className="bdg-month-row">
                    <summary><strong>{label}</strong>{(selectedCategory ? lines.length > 0 : hasMonthlyExpenses) && <><span>{fmt(spent, plan.currency)} / {fmt(budget, plan.currency)}</span><span className={`bdg-badge ${spent <= budget ? 'ok' : 'ko'}`}>{spent > budget ? 'Superado' : partial ? 'Dentro del presupuesto' : 'Cumplido'}</span></>}</summary>
                    <div className="bdg-month-lines">
                      {lines.length > 0 && <strong className="bdg-month-line-heading">Gastos</strong>}
                      {lines.map(line => <SnapshotLine key={line.id ?? `${month.monthStart}-${line.categoryCode}`} line={line} currency={plan.currency} />)}
                      {incomeLines.length > 0 && <strong className="bdg-month-line-heading">Ingresos</strong>}
                      {incomeLines.map(line => <SnapshotLine key={line.id ?? `${month.monthStart}-${line.categoryCode}-income`} line={line} currency={plan.currency} />)}
                      {periodicMonthLines.length > 0 && <strong className="bdg-month-line-heading">Movimientos de otras partidas</strong>}
                      {periodicMonthLines.map(line => <SnapshotLine key={line.id ?? `${month.monthStart}-${line.categoryCode}-periodic`} line={line} currency={plan.currency} informational />)}
                    </div>
                  </details>
                );
              })}
            </section>
          )}

          {(snapshot.periodicLines ?? []).filter(line => (selectedYear === 'ALL' || line.linePeriodStart?.startsWith(selectedYear)) && (!selectedCategory || matchesCategory(line))).length > 0 && (
            <section className="bdg-monthly" aria-label="Seguimiento por periodo">
              <h4>Seguimiento por periodo</h4>
              <div className="bdg-snap-lines">
                {(snapshot.periodicLines ?? []).filter(line => (selectedYear === 'ALL' || line.linePeriodStart?.startsWith(selectedYear)) && (!selectedCategory || matchesCategory(line))).map(line => (
                  <SnapshotLine key={line.id ?? `${line.lineType}-${line.categoryId}-${line.linePeriodStart}`} line={line} currency={plan.currency} />
                ))}
              </div>
            </section>
          )}

          {/* Per-category lines split by type */}
          {(() => {
            const expenseLines = yearLines.filter(l => l.lineType !== 'INCOME' && matchesCategory(l));
            const incomeLines = selectedCategory ? [] : yearLines.filter(l => l.lineType === 'INCOME');
            return (
              <>
                {incomeLines.length > 0 && (
                  <>
                    <div className="bdg-section-divider income">
                      <span><Icon name="coins" /> Ingresos</span>
                      <div className="bdg-section-kpis">
                        <span className="bdg-kpi-inline">Esperado: <strong>{fmt(displayedTotals.totalExpectedIncome ?? 0, plan.currency)}</strong></span>
                        <span className="bdg-kpi-inline">Recibido: <strong>{fmt(displayedTotals.totalIncome ?? 0, plan.currency)}</strong></span>
                        <span className={`bdg-kpi-inline ${(displayedTotals.incomeVariance ?? 0) >= 0 ? 'pos' : 'neg'}`}>
                          Balance ingresos: <strong>{(displayedTotals.incomeVariance ?? 0) >= 0 ? '+' : ''}{fmt(displayedTotals.incomeVariance ?? 0, plan.currency)}</strong>
                        </span>
                      </div>
                    </div>
                    <div className="bdg-snap-lines">
                      {incomeLines.map(line => (
                        <SnapshotLine key={line.id} line={line} currency={plan.currency} />
                      ))}
                    </div>
                  </>
                )}

                {expenseLines.length > 0 && (
                  <>
                    <div className="bdg-section-divider expense">
                      <span><Icon name="receipt" /> Gastos</span>
                    </div>
                    <div className="bdg-snap-lines">
                      {expenseLines.map(line => (
                        <SnapshotLine key={line.id} line={line} currency={plan.currency} />
                      ))}
                    </div>
                  </>
                )}
              </>
            );
          })()}
        </>
      )}
    </div>
  );
}

/* ── Plans grid ──────────────────────────────────────────────────────────── */
type PlansGridProps = {
  plans: BudgetPlanDTO[];
  onSelect: (plan: BudgetPlanDTO) => void;
  onEdit: (plan: BudgetPlanDTO) => void;
  onDelete: (planId: number) => Promise<void>;
  onSetPrimary: (planId: number) => Promise<void>;
  onNew: () => void;
};

function PlansGrid({ plans, onSelect, onEdit, onDelete, onSetPrimary, onNew }: PlansGridProps) {
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [settingPrimaryId, setSettingPrimaryId] = useState<number | null>(null);

  const handleDelete = async (e: React.MouseEvent, planId: number) => {
    e.stopPropagation();
    if (!window.confirm('¿Eliminar este plan de presupuesto?')) return;
    setDeletingId(planId);
    try { await onDelete(planId); } finally { setDeletingId(null); }
  };

  const handleEdit = (e: React.MouseEvent, plan: BudgetPlanDTO) => {
    e.stopPropagation();
    onEdit(plan);
  };

  const handleSetPrimary = async (event: React.MouseEvent, planId: number) => {
    event.stopPropagation();
    setSettingPrimaryId(planId);
    try { await onSetPrimary(planId); } finally { setSettingPrimaryId(null); }
  };

  return (
    <div className="bdg-plans-section">
      <div className="bdg-plans-header">
        <div>
          <h3>Planes de presupuesto</h3>
          <p className="bdg-plans-sub">Define tus límites por categoría y analiza el cumplimiento</p>
        </div>
        <button type="button" className="btn primary" onClick={onNew}>+ Nuevo plan</button>
      </div>

      {plans.length === 0 ? (
        <div className="bdg-empty">
          <span className="bdg-empty-icon"><Icon name="coins" /></span>
          <h4>Sin planes de presupuesto</h4>
          <p>Crea un plan para empezar a controlar tus gastos por categoría.</p>
          <button type="button" className="btn primary" onClick={onNew}>Crear primer plan</button>
        </div>
      ) : (
        <div className="bdg-grid">
          {plans.map(plan => (
            <div
              key={plan.id}
              className="bdg-card"
              role="button"
              tabIndex={0}
              onClick={() => onSelect(plan)}
              onKeyDown={event => {
                if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault();
                  onSelect(plan);
                }
              }}
            >
              <div className="bdg-card-top">
                <span className="bdg-card-icon"><Icon name="clipboard" /></span>
                <span className={`bdg-badge ${plan.active ? 'ok' : ''}`}>
                  {plan.active ? 'Activo' : 'Inactivo'}
                </span>
              </div>
              <div className="bdg-card-name">{plan.name}</div>
              {plan.description && <div className="bdg-card-desc">{plan.description}</div>}
              <div className="bdg-card-meta">
                <span className="bdg-period-pill small">{plan.lines.some(line => line.linePeriod) ? 'Por partida' : PERIOD_LABELS[plan.period]}</span>
                <span className="bdg-card-currency">{plan.currency}</span>
              </div>
              <div className="bdg-card-stats">
                <span><Icon name="receipt" /> {plan.lines.filter(l => l.lineType !== 'INCOME').length} gasto{plan.lines.filter(l => l.lineType !== 'INCOME').length !== 1 ? 's' : ''}
                  {new Set(plan.lines.filter(l => l.lineType !== 'INCOME').map(l => l.linePeriod ?? plan.period)).size <= 1 && <> · {fmt(plan.lines.filter(l => l.lineType !== 'INCOME').reduce((s, l) => s + l.budgetAmount, 0), plan.currency)}</>}
                </span>
                {plan.lines.some(l => l.lineType === 'INCOME') && (
                  <span><Icon name="coins" /> {plan.lines.filter(l => l.lineType === 'INCOME').length} ingreso{plan.lines.filter(l => l.lineType === 'INCOME').length !== 1 ? 's' : ''}
                    {new Set(plan.lines.filter(l => l.lineType === 'INCOME').map(l => l.linePeriod ?? plan.period)).size <= 1 && <> · {fmt(plan.lines.filter(l => l.lineType === 'INCOME').reduce((s, l) => s + l.budgetAmount, 0), plan.currency)}</>}
                  </span>
                )}
              </div>
              <div className="bdg-card-footer">
                <span className="bdg-card-hint">{plan.primary ? 'Principal' : 'Clic para analizar →'}</span>
                <button type="button" className="btn icon-btn small" aria-label={plan.primary ? 'Presupuesto principal' : 'Marcar como principal'} title={plan.primary ? 'Presupuesto principal' : 'Marcar como principal'} aria-pressed={plan.primary} disabled={plan.primary || settingPrimaryId !== null} onClick={event => { void handleSetPrimary(event, plan.id); }}>{plan.primary ? '★' : '☆'}</button>
                <button
                  type="button"
                  className="btn icon-btn small"
                  onClick={e => handleEdit(e, plan)}
                  aria-label="Editar plan"
                ><Icon name="edit" /></button>
                <button
                  type="button"
                  className="btn icon-btn danger small"
                  onClick={e => handleDelete(e, plan.id)}
                  disabled={deletingId === plan.id}
                  aria-label="Eliminar plan"
                ><Icon name="trash" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── BudgetPanel (main export) ───────────────────────────────────────────── */
type Props = {
  token: string;
  onUnauthorized?: (msg: string) => void;
  initialPlanId?: number;
};

export function BudgetPanel({ token, onUnauthorized, initialPlanId }: Props) {
  const [plans, setPlans] = useState<BudgetPlanDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<BudgetPlanDTO | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editingPlan, setEditingPlan] = useState<BudgetPlanDTO | null>(null);
  const [saving, setSaving] = useState(false);

  const loadPlans = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await fetchBudgetPlans(token);
      setPlans(data);
      if (initialPlanId != null) setSelectedPlan(current => current ?? data.find(plan => plan.id === initialPlanId) ?? null);
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        onUnauthorized?.('Sesión expirada');
      } else {
        setError('Error cargando planes de presupuesto');
      }
    } finally {
      setLoading(false);
    }
  }, [token, onUnauthorized, initialPlanId]);

  useEffect(() => { loadPlans(); }, [loadPlans]);

  const handleSavePlan = async (req: BudgetPlanRequest) => {
    setSaving(true);
    try {
      const saved = await createBudgetPlan(token, req);
      setShowCreate(false);
      setEditingPlan(null);
      if (selectedPlan?.id === saved.id) {
        setSelectedPlan(saved);
      }
      await loadPlans();
      dispatchFinanceEvent(FINANCE_EVENTS.BUDGET_UPDATED);
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        onUnauthorized?.('Sesión expirada');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (planId: number) => {
    try {
      await deleteBudgetPlan(token, planId);
      setPlans(prev => prev.filter(p => p.id !== planId));
      if (selectedPlan?.id === planId) setSelectedPlan(null);
      dispatchFinanceEvent(FINANCE_EVENTS.BUDGET_UPDATED);
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        onUnauthorized?.('Sesión expirada');
      }
    }
  };

  const handleEditPlan = (plan: BudgetPlanDTO) => {
    setEditingPlan(plan);
    setShowCreate(true);
  };

  const handleSetPrimary = async (planId: number) => {
    try {
      await setPrimaryBudgetPlan(token, planId);
      setPlans(current => current.map(plan => ({ ...plan, primary: plan.id === planId })));
      dispatchFinanceEvent(FINANCE_EVENTS.BUDGET_UPDATED);
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.status === 401) onUnauthorized?.('Sesión expirada');
      else setError('No se pudo seleccionar el presupuesto principal');
    }
  };

  return (
    <article className="sheet bdg-panel">
      <div className="sheet-header">
        <h3>Presupuesto</h3>
        <span>Controla tus gastos por categoría</span>
      </div>

      {loading && <p className="state">Cargando…</p>}
      {!loading && error && <p className="state error">{error}</p>}

      {!loading && !error && (
        selectedPlan ? (
          <PlanDetail
            plan={selectedPlan}
            token={token}
            onBack={() => setSelectedPlan(null)}
            onEdit={handleEditPlan}
            onUnauthorized={onUnauthorized}
          />
        ) : (
          <PlansGrid
            plans={plans}
            onSelect={setSelectedPlan}
            onEdit={handleEditPlan}
            onDelete={handleDelete}
            onSetPrimary={handleSetPrimary}
            onNew={() => { setEditingPlan(null); setShowCreate(true); }}
          />
        )
      )}

      {showCreate && (
        <CreatePlanModal
          accessToken={token}
          initialPlan={editingPlan}
          onClose={() => { setShowCreate(false); setEditingPlan(null); }}
          onSave={handleSavePlan}
          saving={saving}
        />
      )}
    </article>
  );
}

import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useInvestmentsDashboard } from '../hooks/useInvestmentsDashboard';
import type { ExposureOverviewBucket } from '../types/investments';
import { CHART_COLORS, CHART_SERIES, CHART_TICK, CHART_TOOLTIP_STYLE } from '../constants/chartTheme';
import { Icon } from './Icon';
import { SECTOR_ICONS } from './sectors';
import './investments-dashboard.css';
import { InvestmentTypeFilter } from './InvestmentTypeFilter';

type Props = {
  token: string;
  onUnauthorized?: (message: string) => void;
};


const safeNumber = (value: number | null | undefined) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

const fmtMoney = (value: number | null | undefined, currency = 'EUR') =>
  safeNumber(value).toLocaleString('es-ES', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtPct = (value: number | null | undefined) => {
  const amount = safeNumber(value);
  return `${amount >= 0 ? '+' : ''}${amount.toFixed(2)}%`;
};

const pnlClass = (value: number | null | undefined) => (safeNumber(value) >= 0 ? 'idb-positive' : 'idb-negative');

type HistoryRange = '1m' | '3m' | '6m' | '1y' | 'ytd' | '3y' | '5y' | 'custom';

const localDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const rangeStart = (range: Exclude<HistoryRange, 'custom'>, today: Date) => {
  const start = new Date(today);
  if (range === 'ytd') return `${today.getFullYear()}-01-01`;
  const months = { '1m': 1, '3m': 3, '6m': 6, '1y': 12, '3y': 36, '5y': 60 }[range];
  start.setMonth(start.getMonth() - months);
  return localDate(start);
};

const historyRanges: Array<{ id: HistoryRange; label: string }> = [
  { id: '1m', label: '1 mes' },
  { id: '3m', label: '3 meses' },
  { id: '6m', label: '6 meses' },
  { id: '1y', label: '1 año' },
  { id: 'ytd', label: 'Este año' },
  { id: '3y', label: '3 años' },
  { id: '5y', label: '5 años' },
  { id: 'custom', label: 'Personalizado' },
];

type ExposureSection = {
  key: 'assetClasses' | 'regions' | 'sectors' | 'marketRegimes';
  label: string;
  /** Money the split is made of, and what it is. Without it, the split is over the whole portfolio. */
  base?: 'regionsBase' | 'sectorsBase' | 'marketRegimesBase';
  of?: string;
};

const exposureSections: ExposureSection[] = [
  { key: 'assetClasses', label: 'Tipo de activo' },
  { key: 'regions', label: 'Regiones', base: 'regionsBase', of: 'renta variable y fija' },
  { key: 'sectors', label: 'Sectores', base: 'sectorsBase', of: 'renta variable' },
  { key: 'marketRegimes', label: 'Mercados desarrollados y emergentes', base: 'marketRegimesBase', of: 'renta variable' },
];

/** Asset classes keep their colour whatever the filter leaves in the portfolio. */
const ASSET_CLASS_ORDER = ['EQUITY', 'FIXED_INCOME', 'COMMODITY', 'CASH', 'CRYPTO', 'OTHER'];

/** What the server counted but could not place, for lack of data. */
const UNCLASSIFIED = 'UNCLASSIFIED';
/** The smallest buckets share one slice, but each keeps its line in the legend. */
const MAX_SLICES = 7;

const ExposureDonut: React.FC<{ items: ExposureOverviewBucket[]; empty?: string }> = ({ items, empty }) => {
  if (items.length === 0) {
    return <p className="idb-empty">{empty ?? 'Sin datos para este filtro.'}</p>;
  }

  const unclassified = items.filter((item) => item.code === UNCLASSIFIED);
  const legend = [...items.filter((item) => item.code !== UNCLASSIFIED), ...unclassified].map((item, index) => ({
    name: item.name,
    icon: SECTOR_ICONS[item.code ?? ''],
    value: safeNumber(item.currentValue),
    sharePct: safeNumber(item.sharePct),
    color: item.code === UNCLASSIFIED
      ? 'var(--series-dim)'
      : CHART_SERIES[ASSET_CLASS_ORDER.includes(item.code ?? '') ? ASSET_CLASS_ORDER.indexOf(item.code ?? '') : index < MAX_SLICES ? index : -1]
        ?? 'var(--faint)',
  }));
  const classifiedCount = items.length - unclassified.length;
  const rest = legend.slice(MAX_SLICES, classifiedCount);
  const chartData = rest.length > 1
    ? [
      ...legend.slice(0, MAX_SLICES),
      {
        name: 'Otros',
        value: rest.reduce((sum, item) => sum + item.value, 0),
        sharePct: rest.reduce((sum, item) => sum + item.sharePct, 0),
        color: 'var(--faint)',
      },
      ...legend.slice(classifiedCount),
    ]
    : legend;

  return (
    <div className="idb-exposure-donut-layout">
      <ResponsiveContainer width="100%" height={220}>
        <PieChart>
          <Pie data={chartData} dataKey="value" nameKey="name" innerRadius={54} outerRadius={88} paddingAngle={2}>
            {chartData.map((item) => (
              <Cell key={item.name} fill={item.color} />
            ))}
          </Pie>
          <Tooltip
            formatter={((value: unknown, name: unknown, ctx: unknown) => {
              const payload = (ctx as { payload?: { sharePct?: number } })?.payload;
              return [`${fmtMoney(Number(value))} · ${fmtPct(payload?.sharePct)}`, name];
            }) as never}
            contentStyle={CHART_TOOLTIP_STYLE}
          />
        </PieChart>
      </ResponsiveContainer>

      <ul className="idb-exposure-legend">
        {legend.map((item) => (
          <li key={item.name}>
            {item.icon
              ? <span className="idb-legend-icon" style={{ color: item.color }}><Icon name={item.icon} /></span>
              : <span className="idb-dot" style={{ background: item.color }} />}
            <span className="idb-legend-name">{item.name}</span>
            <strong>{item.sharePct.toFixed(1)}%</strong>
          </li>
        ))}
      </ul>
    </div>
  );
};

export const InvestmentsDashboard: React.FC<Props> = ({ token, onUnauthorized }) => {
  const [historyRange, setHistoryRange] = useState<HistoryRange>('1y');
  const [customFrom, setCustomFrom] = useState(() => rangeStart('1m', new Date()));
  const [customTo, setCustomTo] = useState(() => localDate(new Date()));
  const today = localDate(new Date());
  const historyFrom = historyRange === 'custom' ? customFrom : rangeStart(historyRange, new Date());
  const historyTo = historyRange === 'custom' ? customTo : today;
  const {
    summary,
    taxSummary,
    exposureOverview,
    includeAllExposure,
    setIncludeAllExposure,
    portfolioHistory,
    selectedTypeCodes,
    setSelectedTypeCodes,
    typeFilters,
    selectedYear,
    setSelectedYear,
    availableYears,
    instrumentComposition,
    typeComposition,
    realizedSeries,
    realizedAllTime,
    dividendSeries,
    unrealizedCurrent,
    bestInstrument,
    loading,
    error,
    clearError,
  } = useInvestmentsDashboard(token, onUnauthorized, historyFrom, historyTo);

  const topInstrumentBars = useMemo(() => {
    return instrumentComposition
      .slice(0, 8)
      .map((item) => ({
        name: item.symbol,
        value: item.currentValue,
        pnl: item.pnl,
      }));
  }, [instrumentComposition]);

  const portfolioHistoryDomain = useMemo<[number, number]>(() => {
    const values = (portfolioHistory?.points ?? [])
      .map((point) => point.valueEur)
      .filter((value): value is number => Number.isFinite(value));

    if (values.length === 0) return [0, 1];

    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    const difference = maximum - minimum;
    const padding = difference > 0 ? difference * 0.08 : Math.max(Math.abs(maximum) * 0.02, 1);

    return [Math.max(0, minimum - padding), maximum + padding];
  }, [portfolioHistory]);

  const dividendsAllTime = dividendSeries.reduce((sum, item) => sum + item.net, 0);
  const dividendsThisYear = dividendSeries.find((item) => item.year === today.slice(0, 4))?.net ?? 0;
  const totalReturn = unrealizedCurrent + realizedAllTime + dividendsAllTime;

  if (loading) {
    return <p className="state">Cargando dashboard de inversiones...</p>;
  }

  if (error) {
    return (
      <div className="idb-state">
        <p className="state error">{error}</p>
        <button className="btn secondary" type="button" onClick={clearError}>Cerrar</button>
      </div>
    );
  }

  if (!summary) {
    return <p className="state">No hay datos de inversiones para mostrar todavía.</p>;
  }

  return (
    <div className="idb-wrapper">
      <div className="idb-metrics-grid">
        <article className="metric-card">
          <h3>Valor Cartera</h3>
          <strong>{fmtMoney(summary.totalCurrentValue)}</strong>
          <span>{summary.positions} posiciones activas</span>
        </article>

        <article className="metric-card">
          <h3>Capital Invertido</h3>
          <strong>{fmtMoney(summary.totalInvested)}</strong>
          <span>Coste acumulado de compra</span>
        </article>

        <article className="metric-card">
          <h3>P&amp;L No Realizado</h3>
          <strong className={pnlClass(unrealizedCurrent)}>{fmtMoney(unrealizedCurrent)}</strong>
          <span className={pnlClass(summary.totalPnlPct)}>{fmtPct(summary.totalPnlPct)}</span>
        </article>

        <article className="metric-card">
          <h3>P&amp;L Realizado (Total)</h3>
          <strong className={pnlClass(realizedAllTime)}>{fmtMoney(realizedAllTime)}</strong>
          <span>Ganancias/pérdidas cerradas por ventas</span>
        </article>

        <article className="metric-card">
          <h3>Dividendos (Neto)</h3>
          <strong>{fmtMoney(dividendsAllTime)}</strong>
          <span>{fmtMoney(dividendsThisYear)} este año</span>
        </article>

        <article className="metric-card">
          <h3>Rentabilidad Total</h3>
          <strong className={pnlClass(totalReturn)}>{fmtMoney(totalReturn)}</strong>
          <span>No realizado + realizado + dividendos</span>
        </article>

        <article className="metric-card idb-metric-highlight">
          <h3>Top Instrumento</h3>
          <strong>{bestInstrument ? bestInstrument.symbol : '—'}</strong>
          <span className={bestInstrument ? pnlClass(bestInstrument.pnl) : ''}>
            {bestInstrument ? fmtMoney(bestInstrument.currentValue) : 'Sin datos'}
          </span>
        </article>
      </div>

      <InvestmentTypeFilter options={typeFilters} selected={selectedTypeCodes} onChange={setSelectedTypeCodes} label="Histórico y exposición por tipo" />

      <div className="idb-grid">
        <article className="idb-card idb-card--wide">
          <div className="idb-history-header">
            <div className="sheet-header">
              <h3>Histórico de Cartera</h3>
              <span>Valor de mercado agregado en EUR</span>
            </div>
            <div className="idb-history-ranges" role="group" aria-label="Rango de histórico">
              {historyRanges.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`investment-type-filter-button${historyRange === item.id ? ' active' : ''}`}
                  aria-pressed={historyRange === item.id}
                  onClick={() => setHistoryRange(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          {historyRange === 'custom' && (
            <div className="idb-history-custom-dates">
              <label>Desde<input type="date" value={customFrom} max={customTo} onChange={(event) => setCustomFrom(event.target.value)} /></label>
              <label>Hasta<input type="date" value={customTo} min={customFrom} max={today} onChange={(event) => setCustomTo(event.target.value)} /></label>
            </div>
          )}
          {(portfolioHistory?.points ?? []).length === 0 ? (
            <p className="idb-empty">No hay precios históricos para construir la serie.</p>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={portfolioHistory?.points} margin={{ top: 8, right: 16, left: 0, bottom: 6 }}>
                <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
                <XAxis dataKey="date" tick={CHART_TICK} axisLine={false} tickLine={false} />
                <YAxis
                  domain={portfolioHistoryDomain}
                  tick={CHART_TICK}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(value: number) => `${Math.round(value).toLocaleString('es-ES')} €`}
                  width={76}
                />
                <Tooltip
                  formatter={((value: unknown) => [fmtMoney(Number(value)), 'Valor cartera']) as never}
                  contentStyle={CHART_TOOLTIP_STYLE}
                />
                <Line type="monotone" dataKey="valueEur" stroke={CHART_COLORS.main} strokeWidth={3} dot={false} name="valueEur" />
              </LineChart>
            </ResponsiveContainer>
          )}
        </article>

        <article className="idb-card idb-card--wide">
          <div className="sheet-header">
            <h3>Dividendos por Año</h3>
            <span>Importe neto cobrado en EUR</span>
          </div>
          {dividendSeries.length === 0 ? (
            <p className="idb-empty">Todavía no hay dividendos registrados.</p>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={dividendSeries} margin={{ top: 8, right: 16, left: 0, bottom: 6 }}>
                <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
                <XAxis dataKey="year" tick={CHART_TICK} axisLine={false} tickLine={false} />
                <YAxis
                  tick={CHART_TICK}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(value: number) => `${value.toLocaleString('es-ES')} €`}
                  width={76}
                />
                <Tooltip
                  formatter={((value: unknown) => [fmtMoney(Number(value)), 'Dividendos netos']) as never}
                  contentStyle={CHART_TOOLTIP_STYLE}
                  cursor={{ fill: 'var(--brand-soft)' }}
                />
                <Bar dataKey="net" fill={CHART_COLORS.income} radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </article>

        <article className="idb-card">
          <div className="sheet-header">
            <h3>Beneficio Realizado en el Tiempo</h3>
            <span>Cumulado por ventas (FIFO)</span>
          </div>
          {realizedSeries.length === 0 ? (
            <p className="idb-empty">No hay ventas registradas para construir la serie temporal.</p>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={realizedSeries} margin={{ top: 8, right: 16, left: 0, bottom: 6 }}>
                <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
                <XAxis dataKey="period" tick={CHART_TICK} axisLine={false} tickLine={false} />
                <YAxis tick={CHART_TICK} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={((value: unknown, name: unknown) => [fmtMoney(Number(value)), name === 'realized' ? 'Realizado' : 'Realizado acumulado']) as never}
                  contentStyle={CHART_TOOLTIP_STYLE}
                />
                <Line type="monotone" dataKey="realized" stroke={CHART_COLORS.main} strokeWidth={2} dot={{ r: 2 }} name="realized" />
                <Line type="monotone" dataKey="cumulativeRealized" stroke={CHART_COLORS.income} strokeWidth={3} dot={{ r: 2 }} name="cumulative" />
              </LineChart>
            </ResponsiveContainer>
          )}
        </article>

        <article className="idb-card">
          <div className="sheet-header">
            <h3>Composición por Tipo</h3>
            <span>Distribución por valor actual</span>
          </div>
          {typeComposition.length === 0 ? (
            <p className="idb-empty">No hay tipos de inversión para representar.</p>
          ) : (
            <div className="idb-pie-layout">
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie data={typeComposition} dataKey="currentValue" nameKey="label" innerRadius={58} outerRadius={95} paddingAngle={2}>
                    {typeComposition.map((_, index) => (
                      <Cell key={index} fill={CHART_SERIES[index % CHART_SERIES.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={((value: unknown) => fmtMoney(Number(value))) as never}
                    contentStyle={CHART_TOOLTIP_STYLE}
                  />
                </PieChart>
              </ResponsiveContainer>
              <ul className="idb-legend">
                {typeComposition.map((item, index) => (
                  <li key={item.label}>
                    <span className="idb-dot" style={{ background: CHART_SERIES[index % CHART_SERIES.length] }} />
                    <span className="idb-legend-name">{item.label}</span>
                    <strong>{item.sharePct.toFixed(1)}%</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </article>
      </div>

      <div className="idb-grid idb-grid-2">
        <article className="idb-card">
          <div className="sheet-header">
            <h3>Composición por Instrumento</h3>
            <span>Top 8 por valor actual</span>
          </div>
          {topInstrumentBars.length === 0 ? (
            <p className="idb-empty">No hay instrumentos para representar.</p>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={topInstrumentBars} margin={{ top: 8, right: 16, left: 0, bottom: 6 }}>
                <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
                <XAxis dataKey="name" tick={CHART_TICK} axisLine={false} tickLine={false} />
                <YAxis tick={CHART_TICK} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={((value: unknown, name: unknown) => [fmtMoney(Number(value)), name === 'value' ? 'Valor actual' : 'P&L']) as never}
                  contentStyle={CHART_TOOLTIP_STYLE}
                />
                <Bar dataKey="value" fill={CHART_COLORS.main} radius={[4, 4, 0, 0]} name="value" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </article>

        <article className="idb-card">
          <div className="idb-tax-header">
            <div className="sheet-header">
              <h3>Resumen Fiscal</h3>
              <span>Ganancia/pérdida realizada</span>
            </div>
            <label className="idb-year-select">
              Año
              <select value={selectedYear} onChange={(event) => setSelectedYear(Number(event.target.value))}>
                {availableYears.map((year) => (
                  <option key={year} value={year}>{year}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="idb-tax-total">
            <span>Total {selectedYear}</span>
            <strong className={pnlClass(taxSummary?.totalGainLossEur ?? 0)}>{fmtMoney(taxSummary?.totalGainLossEur ?? 0)}</strong>
          </div>

          <div className="idb-tax-currency-wrap">
            {(taxSummary?.byCurrency ?? []).map((item) => (
              <span key={item.currency} className={`idb-tax-currency ${pnlClass(item.gainLossEur)}`}>
                {item.currency}: {fmtMoney(item.gainLossEur)}
              </span>
            ))}
          </div>

          <div className="idb-tax-table-wrap">
            <table className="table idb-tax-table">
              <thead>
                <tr>
                  <th>Instrumento</th>
                  <th className="idb-right">Ganancia/Pérdida</th>
                </tr>
              </thead>
              <tbody>
                {(taxSummary?.byInstrument ?? []).length === 0 && (
                  <tr>
                    <td colSpan={2} className="idb-empty">No hay ventas fiscalmente realizadas en este año.</td>
                  </tr>
                )}
                {(taxSummary?.byInstrument ?? []).map((item) => (
                  <tr key={`${item.instrumentId}-${item.code || item.symbol || item.name}`}>
                    <td>
                      <div className="idb-instrument-cell">
                        <strong>{item.symbol || item.code || `#${item.instrumentId}`}</strong>
                        <span>{item.name || 'Instrumento sin nombre'}</span>
                      </div>
                    </td>
                    <td className={`idb-right ${pnlClass(item.gainLossEur)}`}>{fmtMoney(item.gainLossEur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      </div>

      <article className="idb-card">
        <div className="idb-tax-header">
          <div className="sheet-header">
            <h3>Exposición de Cartera</h3>
            <span>El filtro también actualiza el histórico de cartera</span>
          </div>
          <div className="idb-exposure-actions">
            <button
              type="button"
              className={`investment-type-filter-button${includeAllExposure ? ' active' : ''}`}
              aria-pressed={includeAllExposure}
              onClick={() => setIncludeAllExposure(!includeAllExposure)}
            >
              Incluir toda la cartera
            </button>
            <span className="idb-exposure-total">Total: {fmtMoney(exposureOverview?.totalCurrentValue ?? 0)}</span>
          </div>
        </div>

        <div className="idb-exposure-grid">
          {exposureSections.map((section) => {
            const items = exposureOverview?.[section.key] ?? [];
            return (
              <section key={section.key} className={`idb-exposure-card idb-exposure-card--${section.key}`}>
                <header>
                  <h4>{section.label}</h4>
                  {section.base && exposureOverview && (
                    <span>
                      Sobre {fmtMoney(exposureOverview[section.base])}
                      {includeAllExposure ? ' de toda la cartera' : ` en ${section.of}`}
                    </span>
                  )}
                </header>
                <ExposureDonut
                  items={items}
                  empty={section.of && !includeAllExposure ? `No hay ${section.of} con este filtro.` : undefined}
                />
              </section>
            );
          })}
        </div>
        <p className="idb-exposure-note">
          {includeAllExposure
            ? 'Con toda la cartera, «Sin clasificar» incluye lo que no tiene región o sector: oro, criptomonedas, efectivo o renta fija.'
            : 'Materias primas, efectivo y criptomonedas solo cuentan en «Tipo de activo». «Sin clasificar» es lo que no tiene datos.'}
        </p>
      </article>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { dispatchFinanceEvent, FINANCE_EVENTS } from '../events/financeEvents';
import { useInvestmentsOverview } from '../hooks/useInvestmentsOverview';
import { recalculateAllPositions } from '../services/investmentOperationsService';
import { fetchExchangeRates } from '../services/exchangeRatesService';
import { getInvestmentTypeVisual } from '../constants/visualConfig';
import { InstrumentHistoryModal } from './InstrumentHistoryModal';
import { Icon } from './Icon';
import './investments-overview.css';
import { InvestmentTypeFilter } from './InvestmentTypeFilter';

type SortKey = 'symbol' | 'investedAmount' | 'currentValue' | 'dividends' | 'pnl' | 'pnlPct' | 'quantity';
type SortDir = 'asc' | 'desc';

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active) return <span className="io-sort-icon io-sort-inactive">⇅</span>;
  return <span className="io-sort-icon">{dir === 'asc' ? '↑' : '↓'}</span>;
}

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

const fmtQty = (value: number | null | undefined) =>
  safeNumber(value).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 6 });

const pnlClass = (value: number | null | undefined) => safeNumber(value) >= 0 ? 'io-pos' : 'io-neg';

export const InvestmentsOverviewTable: React.FC<Props> = ({ token, onUnauthorized }) => {
  const { summary, positions, byInstrument, loading, error, clearError, reload } = useInvestmentsOverview(token, onUnauthorized);
  const [recalculating, setRecalculating] = useState(false);
  const [recalculateError, setRecalculateError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedTypeCodes, setSelectedTypeCodes] = useState<string[]>([]);
  const [countryFilter, setCountryFilter] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [sectorFilter, setSectorFilter] = useState('');
  const [industryFilter, setIndustryFilter] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('currentValue');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [normalizeToEur, setNormalizeToEur] = useState(false);
  const [eurRates, setEurRates] = useState<Map<string, number>>(new Map());
  const [loadingRates, setLoadingRates] = useState(false);
  const [historyInstrument, setHistoryInstrument] = useState<{
    id: number;
    symbol: string;
    name: string;
    currency: string;
  } | null>(null);

  const countryOptions = useMemo(
    () => [...new Set(byInstrument.map((g) => g.countryCode).filter(Boolean))].sort(),
    [byInstrument],
  );
  const typeOptions = useMemo(() => {
    const options = new Map<string, string>();
    byInstrument.forEach(group => {
      if (group.typeCode) options.set(group.typeCode, group.typeName || group.typeCode);
    });
    return [...options].map(([code, name]) => ({ code, name })).sort((left, right) => left.name.localeCompare(right.name));
  }, [byInstrument]);
  const regionOptions = useMemo(
    () => [...new Set(byInstrument.map((g) => g.region).filter(Boolean))].sort(),
    [byInstrument],
  );
  const sectorOptions = useMemo(
    () => [...new Set(byInstrument.map((g) => g.sector).filter(Boolean))].sort(),
    [byInstrument],
  );
  const industryOptions = useMemo(
    () => [...new Set(byInstrument.map((g) => g.industry).filter(Boolean))].sort(),
    [byInstrument],
  );

  const foreignCurrenciesStr = useMemo(
    () => [...new Set(byInstrument.map((g) => g.currency).filter((c) => c && c !== 'EUR'))].sort().join(','),
    [byInstrument],
  );

  useEffect(() => {
    if (!foreignCurrenciesStr) return;
    const currencies = foreignCurrenciesStr.split(',');
    setLoadingRates(true);
    Promise.all(
      currencies.map((curr) =>
        fetchExchangeRates(token, { fromCurrency: 'EUR', toCurrency: curr })
          .then((rates) => ({ currency: curr, rate: rates.length > 0 ? rates[0].rate : null }))
          .catch(() => ({ currency: curr, rate: null as number | null })),
      ),
    )
      .then((results) => {
        const map = new Map<string, number>();
        for (const { currency, rate } of results) {
          if (rate !== null) map.set(currency, rate);
        }
        setEurRates(map);
      })
      .finally(() => setLoadingRates(false));
  }, [token, foreignCurrenciesStr]);

  const toEur = useCallback(
    (value: number, currency: string): number => {
      if (currency === 'EUR') return value;
      const rate = eurRates.get(currency);
      if (!rate) return value;
      return value / rate;
    },
    [eurRates],
  );

  // Dividends are in EUR and the rest of each row in its own currency
  const rows = useMemo(() => byInstrument.map((group) => {
    const dividends = group.dividendsEur * (group.currency === 'EUR' ? 1 : eurRates.get(group.currency) ?? 1);
    const pnl = group.currentValue - group.investedAmount + dividends;
    return { ...group, dividends, pnl, pnlPct: group.investedAmount > 0 ? (pnl / group.investedAmount) * 100 : 0 };
  }), [byInstrument, eurRates]);

  const eurSummary = useMemo(() => {
    if (!normalizeToEur) return null;
    let invested = 0;
    let current = 0;
    for (const g of byInstrument) {
      invested += toEur(g.investedAmount, g.currency);
      current += toEur(g.currentValue, g.currency);
    }
    return { totalInvested: invested, totalCurrentValue: current };
  }, [normalizeToEur, byInstrument, toEur]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const handleRecalculate = () => {
    setRecalculating(true);
    setRecalculateError('');
    recalculateAllPositions(token)
      .then(() => dispatchFinanceEvent(FINANCE_EVENTS.INVESTMENTS_UPDATED))
      .catch((err: unknown) => {
        if (axios.isAxiosError(err) && err.response?.status === 401) onUnauthorized?.('Sesión expirada');
        else setRecalculateError(axios.isAxiosError(err) ? err.response?.data?.message || 'No se pudieron recalcular las inversiones.' : 'No se pudieron recalcular las inversiones.');
      })
      .finally(() => setRecalculating(false));
  };

  const displayRows = useMemo(() => {
    const q = search.toLowerCase().trim();
    const filtered = q
      ? rows.filter(
          (g) =>
            g.instrumentSymbol.toLowerCase().includes(q) ||
            g.instrumentName.toLowerCase().includes(q) ||
            g.typeCode.toLowerCase().includes(q) ||
            g.platforms.some((p) => p.toLowerCase().includes(q)),
        )
      : rows;

    const classificationFiltered = filtered.filter((g) => {
      if (selectedTypeCodes.length > 0 && !selectedTypeCodes.includes(g.typeCode)) return false;
      if (countryFilter && g.countryCode !== countryFilter) return false;
      if (regionFilter && g.region !== regionFilter) return false;
      if (sectorFilter && g.sector !== sectorFilter) return false;
      if (industryFilter && g.industry !== industryFilter) return false;
      return true;
    });

    return [...classificationFiltered].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'symbol':         cmp = a.instrumentSymbol.localeCompare(b.instrumentSymbol); break;
        case 'investedAmount': cmp = (normalizeToEur ? toEur(a.investedAmount, a.currency) : a.investedAmount) - (normalizeToEur ? toEur(b.investedAmount, b.currency) : b.investedAmount); break;
        case 'currentValue':   cmp = (normalizeToEur ? toEur(a.currentValue, a.currency) : a.currentValue) - (normalizeToEur ? toEur(b.currentValue, b.currency) : b.currentValue); break;
        case 'dividends':      cmp = a.dividendsEur - b.dividendsEur; break;
        case 'pnl':            cmp = (normalizeToEur ? toEur(a.pnl, a.currency) : a.pnl) - (normalizeToEur ? toEur(b.pnl, b.currency) : b.pnl); break;
        case 'pnlPct':         cmp = a.pnlPct - b.pnlPct; break;
        case 'quantity':       cmp = a.quantity - b.quantity; break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [rows, search, sortKey, sortDir, normalizeToEur, toEur, countryFilter, regionFilter, sectorFilter, industryFilter, selectedTypeCodes]);

  const hasFilters = Boolean(search.trim() || selectedTypeCodes.length || countryFilter || regionFilter || sectorFilter || industryFilter);
  const filteredSummary = useMemo(
    () => displayRows.reduce((result, group) => ({
      totalInvested: result.totalInvested + (normalizeToEur ? toEur(group.investedAmount, group.currency) : group.investedAmount),
      totalCurrentValue: result.totalCurrentValue + (normalizeToEur ? toEur(group.currentValue, group.currency) : group.currentValue),
      positions: result.positions + group.positions,
    }), { totalInvested: 0, totalCurrentValue: 0, positions: 0 }),
    [displayRows, normalizeToEur, toEur],
  );

  if (loading) {
    return <p className="state">Cargando resumen de inversiones…</p>;
  }

  if (error) {
    return (
      <div className="io-state-row">
        <p className="state error">{error}</p>
        <button className="btn secondary" type="button" onClick={clearError}>Cerrar</button>
      </div>
    );
  }

  if (!summary) {
    return <p className="state">No hay resumen disponible todavía.</p>;
  }

  const displaySummary = hasFilters ? filteredSummary : eurSummary ?? summary;
  const totalDividends = displayRows.reduce((sum, group) => sum + group.dividendsEur, 0);
  const totalPnl = displaySummary.totalCurrentValue - displaySummary.totalInvested + totalDividends;
  const totalPnlPct = displaySummary.totalInvested > 0 ? (totalPnl / displaySummary.totalInvested) * 100 : 0;

  return (
    <div className="io-wrapper">
      {recalculateError && <p className="state error" role="alert">{recalculateError}</p>}
      {historyInstrument && (
        <InstrumentHistoryModal
          instrumentId={historyInstrument.id}
          symbol={historyInstrument.symbol}
          name={historyInstrument.name}
          currency={historyInstrument.currency}
          token={token}
          onSaved={reload}
          onClose={() => setHistoryInstrument(null)}
        />
      )}

      {/* ── KPI cards ───────────────────────────────────────────────────── */}
      <div className="io-kpi-grid">
        <article className="io-kpi io-kpi--invested">
          <span className="io-kpi-label">Total invertido</span>
          <strong className="io-kpi-value">{fmtMoney(displaySummary.totalInvested)}</strong>
          <span className="io-kpi-sub">{hasFilters ? 'Resultado filtrado' : normalizeToEur ? 'Normalizado a EUR' : 'Capital desplegado'}</span>
        </article>

        <article className="io-kpi io-kpi--current">
          <span className="io-kpi-label">Valor actual</span>
          <strong className="io-kpi-value">{fmtMoney(displaySummary.totalCurrentValue)}</strong>
          <span className="io-kpi-sub">{hasFilters ? 'Resultado filtrado' : normalizeToEur ? 'Normalizado a EUR' : 'Manual o por precio'}</span>
        </article>

        <article className={`io-kpi ${totalPnl >= 0 ? 'io-kpi--gain' : 'io-kpi--loss'}`}>
          <span className="io-kpi-label">P&amp;L total</span>
          <strong className={`io-kpi-value ${pnlClass(totalPnl)}`}>
            {fmtMoney(totalPnl)}
          </strong>
          <span className={`io-kpi-sub ${pnlClass(totalPnlPct)}`}>
            {fmtPct(totalPnlPct)}{totalDividends > 0 && ` · incluye ${fmtMoney(totalDividends)} de dividendos`}
          </span>
        </article>

        <article className="io-kpi io-kpi--positions">
          <span className="io-kpi-label">Posiciones</span>
          <strong className="io-kpi-value">{hasFilters ? filteredSummary.positions : summary.positions}</strong>
          <span className="io-kpi-sub">{hasFilters ? displayRows.length : byInstrument.length} instrumentos</span>
        </article>
      </div>

      <InvestmentTypeFilter options={typeOptions} selected={selectedTypeCodes} onChange={setSelectedTypeCodes} />

      {/* ── Toolbar ──────────────────────────────────────────────────────── */}
      <div className="io-toolbar">
        <div className="io-search-wrap">
          <span className="io-search-icon"><Icon name="search" /></span>
          <input
            type="text"
            className="io-search"
            placeholder="Filtrar por símbolo, nombre, tipo o plataforma…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button type="button" className="io-search-clear" onClick={() => setSearch('')}><Icon name="close" /></button>
          )}
        </div>
        <div className="io-toolbar-right">
          <span className="io-count">
            {displayRows.length} / {byInstrument.length} instrumentos · {hasFilters ? filteredSummary.positions : positions.length} posiciones
          </span>
          <button
            type="button"
            className={`io-btn-eur-toggle${normalizeToEur ? ' io-btn-eur-toggle--active' : ''}`}
            onClick={() => setNormalizeToEur((v) => !v)}
            disabled={loadingRates}
            title={normalizeToEur ? 'Mostrando valores en EUR' : 'Normalizar todo a EUR'}
          >
            {loadingRates ? <Icon name="refresh" spin /> : '€'} {normalizeToEur ? 'EUR' : 'Moneda'}
          </button>
          <button
            type="button"
            className="io-btn-recalc"
            title="Recalcular posiciones y lotes FIFO"
            onClick={handleRecalculate}
            disabled={recalculating}
          >
            {recalculating ? <><Icon name="refresh" spin /> Recalculando…</> : <><Icon name="refresh" /> Recalcular</>}
          </button>
        </div>
      </div>

      <div className="io-filters-row">
        <select className="io-filter-select" value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)}>
          <option value="">País (todos)</option>
          {countryOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
        <select className="io-filter-select" value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)}>
          <option value="">Región (todas)</option>
          {regionOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
        <select className="io-filter-select" value={sectorFilter} onChange={(e) => setSectorFilter(e.target.value)}>
          <option value="">Sector (todos)</option>
          {sectorOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
        <select className="io-filter-select" value={industryFilter} onChange={(e) => setIndustryFilter(e.target.value)}>
          <option value="">Industria (todas)</option>
          {industryOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
        <button
          type="button"
          className="io-btn-clear-filters"
          onClick={() => {
            setCountryFilter('');
            setRegionFilter('');
            setSectorFilter('');
            setIndustryFilter('');
            setSearch('');
            setSelectedTypeCodes([]);
          }}
          disabled={!hasFilters}
        >
          Limpiar filtros
        </button>
      </div>

      {/* ── Table ────────────────────────────────────────────────────────── */}
      <div className="io-table-wrap">
        <table className="io-table">
          <thead>
            <tr>
              <th className="io-th-sortable" onClick={() => handleSort('symbol')}>
                Instrumento <SortIcon active={sortKey === 'symbol'} dir={sortDir} />
              </th>
              <th>Plataformas</th>
              <th>Clasificación</th>
              <th className="io-right">Pos.</th>
              <th className="io-right io-th-sortable" onClick={() => handleSort('quantity')}>
                Cantidad <SortIcon active={sortKey === 'quantity'} dir={sortDir} />
              </th>
              <th className="io-right io-th-sortable" onClick={() => handleSort('investedAmount')}>
                Invertido <SortIcon active={sortKey === 'investedAmount'} dir={sortDir} />
              </th>
              <th className="io-right io-th-sortable" onClick={() => handleSort('currentValue')}>
                Valor actual <SortIcon active={sortKey === 'currentValue'} dir={sortDir} />
              </th>
              <th className="io-right io-th-sortable" onClick={() => handleSort('dividends')}>
                Dividendos <SortIcon active={sortKey === 'dividends'} dir={sortDir} />
              </th>
              <th className="io-right io-th-sortable" onClick={() => handleSort('pnl')}>
                P&amp;L <SortIcon active={sortKey === 'pnl'} dir={sortDir} />
              </th>
              <th className="io-right io-th-sortable" onClick={() => handleSort('pnlPct')}>
                Rentab. <SortIcon active={sortKey === 'pnlPct'} dir={sortDir} />
              </th>
              <th className="io-right">Histórico</th>
            </tr>
          </thead>
          <tbody>
            {displayRows.length === 0 && (
              <tr>
                <td colSpan={11} className="io-empty">
                  {hasFilters ? 'No hay instrumentos que coincidan con los filtros.' : 'Todavía no hay inversiones para mostrar.'}
                </td>
              </tr>
            )}

            {displayRows.map((group) => {
              const visual = getInvestmentTypeVisual(group.typeCode, group.typeName);
              const pnlPos = group.pnl >= 0;
              return (
                <tr key={group.instrumentId} className="io-row">
                  <td>
                    <div className="io-instrument-cell">
                      <span
                        className="io-type-badge"
                        style={{ background: visual.background, color: visual.color }}
                        title={group.typeName || group.typeCode}
                      >
                        {visual.emoji}
                      </span>
                      <div className="io-instrument-info">
                        <strong className="io-symbol">{group.instrumentSymbol}</strong>
                        <span className="io-name">{group.instrumentName}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="io-platforms">
                      {group.platforms.map((p) => (
                        <span key={p} className="io-platform-chip">{p}</span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <div className="io-classification">
                      {group.countryCode && <span className="io-class-chip"><Icon name="globe" /> {group.countryCode}</span>}
                      {group.region && <span className="io-class-chip">{group.region}</span>}
                      {group.sector && <span className="io-class-chip">{group.sector}</span>}
                      {group.industry && <span className="io-class-chip">{group.industry}</span>}
                      {!group.countryCode && !group.region && !group.sector && !group.industry && (
                        <span className="io-dim">—</span>
                      )}
                    </div>
                  </td>
                  <td className="io-right io-dim">{group.positions}</td>
                  <td className="io-right io-mono">{fmtQty(group.quantity)}</td>
                  <td className="io-right io-mono">{fmtMoney(normalizeToEur ? toEur(group.investedAmount, group.currency) : group.investedAmount, normalizeToEur ? 'EUR' : group.currency)}</td>
                  <td className="io-right io-mono">{fmtMoney(normalizeToEur ? toEur(group.currentValue, group.currency) : group.currentValue, normalizeToEur ? 'EUR' : group.currency)}</td>
                  <td className="io-right io-mono">
                    {group.dividendsEur > 0
                      ? fmtMoney(normalizeToEur ? group.dividendsEur : group.dividends, normalizeToEur ? 'EUR' : group.currency)
                      : '—'}
                  </td>
                  <td className="io-right">
                    <span className={`io-pnl-badge ${pnlPos ? 'io-pnl-pos' : 'io-pnl-neg'}`}>
                      <Icon name={pnlPos ? 'chevron-up' : 'chevron-down'} /> {fmtMoney(Math.abs(normalizeToEur ? toEur(group.pnl, group.currency) : group.pnl), normalizeToEur ? 'EUR' : group.currency)}
                    </span>
                  </td>
                  <td className="io-right">
                    <span className={`io-pct-badge ${pnlPos ? 'io-pct-pos' : 'io-pct-neg'}`}>
                      {fmtPct(group.pnlPct)}
                    </span>
                  </td>
                  <td className="io-right">
                    <button
                      type="button"
                      className="io-history-button"
                      aria-label={`Ver histórico de ${group.instrumentSymbol}`}
                      title={`Ver histórico de ${group.instrumentSymbol}`}
                      onClick={() => setHistoryInstrument({
                        id: group.instrumentId,
                        symbol: group.instrumentSymbol,
                        name: group.instrumentName,
                        currency: group.instrumentCurrency,
                      })}
                    >
                      <Icon name="history" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

    </div>
  );
};

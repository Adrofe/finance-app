import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { CHART_COLORS, CHART_SERIES, CHART_TICK, CHART_TOOLTIP_STYLE } from '../constants/chartTheme';
import { getCategoryVisual } from '../constants/visualConfig';
import { useTransactionCatalogs } from '../hooks/useTransactionCatalogs';
import type { Transaction } from '../types/banking';
import { assignTagColors, groupByTags, MAX_TAGS, remainder, share } from '../utils/tagHighlight';
import type { TagColor } from '../utils/tagHighlight';
import { buildYearComparison, displayNodes, selectionTotals } from '../utils/yearComparison';
import type { CategoryNode, FlowKind, YearTotals } from '../utils/yearComparison';
import { Icon } from './Icon';
import { TagPicker } from './TagPicker';
import { TagStripes, TagStripesKey, tagFill } from './TagStripes';
import './YearComparison.css';

const KINDS: { id: FlowKind; label: string }[] = [
  { id: 'expense', label: 'Gastos' },
  { id: 'income', label: 'Ingresos' },
  { id: 'investment', label: 'Inversión' },
];

const DEFAULT_YEARS = 5;
const MAX_YEARS = CHART_SERIES.length;
const CHART_ROWS = 8;

const money = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const compact = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 });
const signed = (value: number) => `${value > 0 ? '+' : ''}${money.format(value)}`;

/** A year keeps its colour whatever else is selected. */
const yearColor = (year: number) => CHART_SERIES[year % CHART_SERIES.length];

const normalise = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function CategoryEmoji({ code }: { code: string }) {
  const { emoji, color } = getCategoryVisual(code);
  return <span className="ttf-cat-emoji" style={{ color, background: `${color}22` }} aria-hidden="true">{emoji}</span>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function YearTooltip({ active, payload, label, labels }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div style={CHART_TOOLTIP_STYLE}>
      <p className="tag-tooltip-title">{labels.get(String(label))}</p>
      {payload.map((entry: { name: string; value: number; color: string }) => (
        <p key={entry.name} className="cmp-tooltip-row" style={{ borderColor: entry.color }}>
          {entry.name} <strong>{money.format(entry.value)}</strong>
        </p>
      ))}
    </div>
  );
}

type TagAmount = { name: string; color: string; amount: number };
type TagYearRow = { key: string; perYear: Record<number, { total: number; tags: TagAmount[] }> };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function TagYearTooltip({ active, payload, label, labels, years }: any) {
  const row = payload?.[0]?.payload as TagYearRow | undefined;
  if (!active || !row) return null;
  return (
    <div style={CHART_TOOLTIP_STYLE}>
      <p className="tag-tooltip-title">{labels.get(String(label))}</p>
      {(years as number[]).map(year => (
        <div key={year} className="tag-tooltip-group">
          <p className="tag-tooltip-row"><span>{year}</span><strong>{money.format(row.perYear[year].total)}</strong></p>
          {row.perYear[year].tags.filter(tag => tag.amount > 0).map(tag => (
            <p key={tag.name} className="tag-tooltip-row">
              <span><span className="tag-swatch" style={{ background: tag.color }} /> {tag.name}</span>
              <span>{money.format(tag.amount)} · {share(tag.amount, row.perYear[year].total)}</span>
            </p>
          ))}
        </div>
      ))}
    </div>
  );
}

type YearCellsProps = {
  totals: YearTotals;
  years: number[];
  /** Whether growth reads as good, bad or neither. */
  growth: 'good' | 'bad' | 'neutral';
};

function YearCells({ totals, years, growth }: YearCellsProps) {
  const last = totals[years[years.length - 1]] ?? 0;
  const previous = totals[years[years.length - 2]] ?? 0;
  const diff = Math.round((last - previous) * 100) / 100;
  const tone = diff === 0 || growth === 'neutral' ? '' : (diff > 0) === (growth === 'good') ? ' cmp-diff--good' : ' cmp-diff--bad';

  return (
    <>
      {years.map(year => <td key={year} className="w-num">{totals[year] ? money.format(totals[year]) : '—'}</td>)}
      {years.length > 1 && (
        <td className={`w-num cmp-diff${tone}`}>
          {signed(diff)}
          {previous > 0 && diff !== 0 && <small>{diff > 0 ? '+' : ''}{((diff / previous) * 100).toFixed(1).replace('.', ',')} %</small>}
        </td>
      )}
    </>
  );
}

function YearHeadings({ years, currentYear, dots = true, diff = true }: { years: number[]; currentYear: number; dots?: boolean; diff?: boolean }) {
  return (
    <>
      {years.map(year => (
        <th key={year} scope="col" className="w-num">
          {dots && <><span className="cmp-year-dot" style={{ background: yearColor(year) }} /> </>}{year}
          {year === currentYear && <small> en curso</small>}
        </th>
      ))}
      {diff && years.length > 1 && <th scope="col" className="w-num">{years[years.length - 1]} vs {years[years.length - 2]}</th>}
    </>
  );
}

type YearComparisonProps = {
  token: string;
  transactions: Transaction[];
  loading: boolean;
  error: string;
};

export function YearComparison({ token, transactions, loading, error }: YearComparisonProps) {
  const { categories, types, typeMap, tags, loading: catalogsLoading } = useTransactionCatalogs(token);

  const [kind, setKind] = useState<FlowKind>('expense');
  const [pickedYears, setPickedYears] = useState<number[] | null>(null);
  const [sameSpan, setSameSpan] = useState(false);
  // One selection per flow; until the user changes it, every parent category is compared
  const [selections, setSelections] = useState<Partial<Record<FlowKind, ReadonlySet<string>>>>({});
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [search, setSearch] = useState('');
  const [highlighted, setHighlighted] = useState<TagColor[]>([]);
  const [showAllBars, setShowAllBars] = useState(false);

  const today = new Date();
  const currentYear = today.getFullYear();
  const monthDay = `${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const todayLabel = today.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

  const comparison = useMemo(
    () => buildYearComparison(transactions, categories, typeMap, sameSpan ? monthDay : undefined),
    [transactions, categories, typeMap, sameSpan, monthDay],
  );

  const years = useMemo(
    () => pickedYears ? comparison.years.filter(year => pickedYears.includes(year)) : comparison.years.slice(-DEFAULT_YEARS),
    [comparison.years, pickedYears],
  );

  const nodes = useMemo(() => displayNodes(comparison.nodes[kind], years), [comparison, kind, years]);
  const selected = useMemo(() => selections[kind] ?? new Set(nodes.map(node => node.key)), [selections, kind, nodes]);

  const rows = useMemo(() => nodes.flatMap(node => [
    ...(selected.has(node.key) ? [{ node, nested: false }] : []),
    ...node.children.filter(child => selected.has(child.key)).map(child => ({ node: child, nested: selected.has(node.key) })),
  ]), [nodes, selected]);

  const total = useMemo(() => selectionTotals(nodes, selected, years), [nodes, selected, years]);

  /** Amounts of the highlighted tags, per category and for the whole selection. */
  const tagged = useMemo(() => {
    if (highlighted.length === 0) return null;
    const groups = groupByTags(transactions, highlighted.map(tag => tag.id));
    const measure = (items: Transaction[]) => {
      const found = buildYearComparison(items, categories, typeMap, sameSpan ? monthDay : undefined).nodes[kind];
      return {
        byCategory: new Map(found.flatMap(node => [node, ...node.children]).map(node => [node.key, node.totals])),
        total: selectionTotals(found, selected, years),
      };
    };
    return {
      tags: highlighted.map(({ id, color }) => ({
        id, color, name: `#${tags.find(tag => tag.id === id)?.name ?? id}`, ...measure(groups.byTag.get(id)!),
      })),
      segments: groups.segments
        .map(({ key, tagIds, items }) => ({ key, tagIds, ...measure(items) }))
        .filter(({ tagIds, total: amounts }) => tagIds.length === 1 || years.some(year => amounts[year])),
    };
  }, [transactions, highlighted, categories, typeMap, sameSpan, monthDay, kind, selected, years, tags]);

  const net = useMemo<YearTotals>(() => Object.fromEntries(
    years.map(year => [year, Math.round(((comparison.totals.income[year] ?? 0) - (comparison.totals.expense[year] ?? 0)) * 100) / 100]),
  ), [comparison, years]);

  const foreignCurrencies = useMemo(() => [...new Set(transactions
    .filter(tx => tx.currency && tx.currency !== 'EUR' && years.includes(Number(tx.bookingDate?.slice(0, 4))))
    .map(tx => tx.currency as string))].sort(), [transactions, years]);

  if (loading && transactions.length === 0 || catalogsLoading) return <p className="state">Cargando comparador...</p>;
  if (error) return <p className="state error">{error}</p>;
  // Without the type catalogue, transfers would be counted as expenses
  if (types.length === 0) return <p className="state error">No se pudieron cargar las categorías y los tipos de transacción.</p>;
  if (comparison.years.length === 0) return <p className="state">Todavía no hay gastos ni ingresos para comparar.</p>;

  const toggleYear = (year: number) => setPickedYears(
    years.includes(year) ? years.filter(item => item !== year) : [...years, year],
  );
  const select = (keys: Iterable<string>) => setSelections(current => ({ ...current, [kind]: new Set(keys) }));
  const toggleCategory = (key: string) => {
    const next = new Set(selected);
    if (!next.delete(key)) next.add(key);
    select(next);
  };
  const toggleExpanded = (key: string) => setExpanded(current => {
    const next = new Set(current);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  const query = normalise(search.trim());
  const matches = (node: CategoryNode) => normalise(node.name).includes(query);
  const visibleNodes = query ? nodes.filter(node => matches(node) || node.children.some(matches)) : nodes;

  const barRows = (showAllBars ? rows : rows.slice(0, CHART_ROWS)).map(({ node }) => node);
  const axisLabels = new Map(barRows.map(node => [node.key, node.key.endsWith(':own') ? `${node.parentName}, sin subcategoría` : node.name]));
  const tooltipLabels = new Map(barRows.map(node => [node.key, node.parentName ? `${node.parentName}: ${node.name}` : node.name]));
  const barData = barRows.map(node => ({
    key: node.key,
    ...Object.fromEntries(years.map(year => [`y${year}`, node.totals[year] ?? 0])),
  }));

  const tagBarData = tagged && barRows.map(node => {
    const row: TagYearRow & Record<string, unknown> = { key: node.key, perYear: {} };
    years.forEach(year => {
      const total = node.totals[year] ?? 0;
      const parts = tagged.segments.map(segment => segment.byCategory.get(node.key)?.[year] ?? 0);
      tagged.segments.forEach((segment, index) => { row[`y${year}_${segment.key}`] = parts[index]; });
      row[`y${year}_rest`] = remainder(total, parts);
      row[`y${year}_label`] = total > 0 ? String(year) : '';
      row.perYear[year] = {
        total,
        tags: tagged.tags.map(({ name, color, byCategory }) => ({ name, color, amount: byCategory.get(node.key)?.[year] ?? 0 })),
      };
    });
    return row;
  });
  const striped = tagged?.segments.find(segment => segment.tagIds.length > 1);

  const kindLabel = KINDS.find(item => item.id === kind)!.label;
  const growth = kind === 'expense' ? 'bad' : 'good';
  const hasInvestment = years.some(year => comparison.totals.investment[year]);

  return (
    <div className="cmp">
      <div className="db-filter-bar cmp-bar">
        <div className="cmp-filter" role="group" aria-label="Años">
          <span className="ttf-label">Años</span>
          <div className="db-presets">
            {comparison.years.map(year => {
              const isOn = years.includes(year);
              return (
                <button key={year} type="button" className={`db-preset-btn${isOn ? ' active' : ''}`} aria-pressed={isOn}
                  disabled={!isOn && years.length >= MAX_YEARS} onClick={() => toggleYear(year)}>
                  {year}
                </button>
              );
            })}
          </div>
        </div>
        <div className="cmp-filter" role="group" aria-label="Periodo">
          <span className="ttf-label">Periodo de cada año</span>
          <div className="db-view-toggle">
            <button type="button" className={`db-view-btn${!sameSpan ? ' active' : ''}`} aria-pressed={!sameSpan} onClick={() => setSameSpan(false)}>Año completo</button>
            <button type="button" className={`db-view-btn${sameSpan ? ' active' : ''}`} aria-pressed={sameSpan} onClick={() => setSameSpan(true)}>Hasta el {todayLabel}</button>
          </div>
        </div>
        <div className="cmp-filter cmp-filter--tags">
          <span className="ttf-label">Resaltar etiquetas en las barras</span>
          <TagPicker
            tags={tags}
            selectedIds={highlighted.map(tag => tag.id)}
            onChange={ids => setHighlighted(current => assignTagColors(current, ids))}
            label="Resaltar etiquetas"
            placeholder="Ninguna"
            colors={new Map(highlighted.map(tag => [tag.id, tag.color]))}
            max={MAX_TAGS}
          />
        </div>
      </div>

      {foreignCurrencies.length > 0 && (
        <p className="cmp-note"><Icon name="alert" /> Hay movimientos en {foreignCurrencies.join(', ')}: se suman por su importe original, sin convertir a EUR, igual que en el Dashboard.</p>
      )}

      {years.length === 0 ? <p className="state">Elige al menos un año para comparar.</p> : (
        <>
          <section className="db-chart-card" aria-label="Balance por año">
            <div className="cmp-head">
              <h3 className="db-chart-title">Balance por año</h3>
              <span>Todas las categorías, sin transferencias internas</span>
            </div>
            <div className="cmp-table-wrap">
              <table className="cmp-table">
                <thead><tr><th scope="col">Concepto</th><YearHeadings years={years} currentYear={currentYear} dots={!tagged} /></tr></thead>
                <tbody>
                  <tr><th scope="row">Ingresos</th><YearCells totals={comparison.totals.income} years={years} growth="good" /></tr>
                  <tr><th scope="row">Gastos</th><YearCells totals={comparison.totals.expense} years={years} growth="bad" /></tr>
                  {hasInvestment && <tr><th scope="row">Inversión</th><YearCells totals={comparison.totals.investment} years={years} growth="good" /></tr>}
                </tbody>
                <tfoot><tr><th scope="row">Neto (ingresos − gastos)</th><YearCells totals={net} years={years} growth="good" /></tr></tfoot>
              </table>
            </div>
          </section>

          <div className="cmp-layout">
            <aside className="db-chart-card cmp-picker" aria-label="Categorías a comparar">
              <div className="db-view-toggle cmp-kinds" role="group" aria-label="Tipo de movimiento">
                {KINDS.map(({ id, label }) => (
                  <button key={id} type="button" className={`db-view-btn${kind === id ? ' active' : ''}`} aria-pressed={kind === id}
                    onClick={() => { setKind(id); setSearch(''); setShowAllBars(false); }}>{label}</button>
                ))}
              </div>

              <input type="search" className="ttf-input" placeholder="Buscar categoría..." aria-label="Buscar categoría" value={search} onChange={event => setSearch(event.target.value)} />

              <div className="cmp-quick">
                <button type="button" onClick={() => select(nodes.map(node => node.key))}>Todas las padre</button>
                <button type="button" onClick={() => select(nodes.flatMap(node => node.children.length ? node.children.map(child => child.key) : [node.key]))}>Todas las hijas</button>
                <button type="button" onClick={() => select([])}>Ninguna</button>
              </div>

              <div className="cmp-tree">
                {visibleNodes.map(node => {
                  const isOpen = expanded.has(node.key) || (query !== '' && node.children.some(matches));
                  const children = query && !matches(node) ? node.children.filter(matches) : node.children;
                  const pickedChildren = node.children.filter(child => selected.has(child.key)).length;
                  return (
                    <div key={node.key} className="ttf-cat-group">
                      <div className={`ttf-cat-parent-row${selected.has(node.key) ? ' ttf-cat--selected' : ''}`}>
                        <label className="ttf-cat-parent">
                          <input type="checkbox" className="ttf-checkbox" aria-label={node.name} checked={selected.has(node.key)} onChange={() => toggleCategory(node.key)} />
                          <CategoryEmoji code={node.code} />
                          <span className="ttf-cat-parent-name">{node.name}</span>
                          {node.children.length > 0 && <span className="ttf-cat-count">{pickedChildren > 0 ? `${pickedChildren} de ${node.children.length}` : node.children.length}</span>}
                        </label>
                        {node.children.length > 0 && (
                          <button type="button" className="ttf-cat-expand" aria-label={`${isOpen ? 'Contraer' : 'Desplegar'} ${node.name}`} aria-expanded={isOpen} onClick={() => toggleExpanded(node.key)}>
                            <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} />
                          </button>
                        )}
                      </div>
                      {isOpen && children.length > 0 && (
                        <div className="ttf-cat-children">
                          {children.map(child => (
                            <label key={child.key} className={`ttf-cat-child${selected.has(child.key) ? ' ttf-cat--selected' : ''}`}>
                              <input type="checkbox" className="ttf-checkbox" aria-label={`${child.name} (${node.name})`} checked={selected.has(child.key)} onChange={() => toggleCategory(child.key)} />
                              <CategoryEmoji code={child.code} />
                              <span>{child.name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {visibleNodes.length === 0 && <p className="cmp-empty">{query ? 'Ninguna categoría coincide.' : 'Sin movimientos de este tipo.'}</p>}
              </div>
            </aside>

            <div className="cmp-results">
              {rows.length === 0 ? <p className="state">{nodes.length === 0 ? 'No hay movimientos de este tipo.' : 'Marca una o varias categorías para compararlas.'}</p> : (
                <>
                  <section className="db-chart-card" aria-label={`${kindLabel} por categoría`}>
                    <div className="cmp-head">
                      <h3 className="db-chart-title">{kindLabel} por categoría</h3>
                      <span>{rows.length === 1 ? '1 seleccionada' : `${rows.length} seleccionadas`}</span>
                    </div>
                    <div className="cmp-table-wrap">
                      <table className="cmp-table">
                        <thead><tr><th scope="col">Categoría</th><YearHeadings years={years} currentYear={currentYear} dots={!tagged} /></tr></thead>
                        <tbody>
                          {rows.map(({ node, nested }) => (
                            <tr key={node.key} className={nested ? 'cmp-row--nested' : undefined}>
                              <th scope="row">
                                <span className="cmp-cat">
                                  <CategoryEmoji code={node.code} />
                                  <span>{node.name}{node.parentName && !nested && <small>{node.parentName}</small>}</span>
                                </span>
                              </th>
                              <YearCells totals={node.totals} years={years} growth={growth} />
                            </tr>
                          ))}
                        </tbody>
                        <tfoot><tr><th scope="row">Total seleccionado</th><YearCells totals={total} years={years} growth={growth} /></tr></tfoot>
                      </table>
                    </div>
                    {rows.some(row => row.nested) && <p className="cmp-footnote">Las subcategorías ya están incluidas en su categoría padre; el total no las suma dos veces.</p>}
                  </section>

                  <section className="db-chart-card" aria-label="Gráfico comparativo">
                    <div className="cmp-head">
                      <h3 className="db-chart-title">Comparación visual</h3>
                      {rows.length > CHART_ROWS && (
                        <button type="button" className="db-preset-btn" onClick={() => setShowAllBars(value => !value)}>
                          {showAllBars ? `Ver solo ${CHART_ROWS}` : `Ver las ${rows.length}`}
                        </button>
                      )}
                    </div>
                    {tagged && (
                      <>
                        <div className="cmp-table-wrap">
                          <table className="cmp-table" aria-label="Peso de cada etiqueta en lo seleccionado">
                            <thead><tr><th scope="col">Etiqueta</th><YearHeadings years={years} currentYear={currentYear} dots={false} diff={false} /></tr></thead>
                            <tbody>
                              {tagged.tags.map(tag => (
                                <tr key={tag.id}>
                                  <th scope="row"><span className="cmp-cat"><span className="tag-swatch" style={{ background: tag.color }} />{tag.name}</span></th>
                                  {years.map(year => (
                                    <td key={year} className="w-num cmp-diff">
                                      {tag.total[year] ? <>{money.format(tag.total[year])}<small>{share(tag.total[year], total[year] ?? 0)}</small></> : '—'}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <p className="cmp-footnote cmp-key">
                          <span>Porcentajes sobre el total seleccionado de cada año.</span>
                          {striped && <TagStripesKey tagIds={striped.tagIds} highlighted={highlighted} />}
                          <span><span className="tag-swatch" style={{ background: 'var(--series-dim)' }} /> Resto</span>
                        </p>
                      </>
                    )}
                    {tagged && tagBarData ? (
                      <ResponsiveContainer width="100%" height={tagBarData.length * (years.length * 15 + 18) + 32}>
                        <BarChart key={tagged.segments.map(segment => segment.key).join()} data={tagBarData} layout="vertical" barSize={12} barGap={3} margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                          <CartesianGrid stroke={CHART_COLORS.grid} horizontal={false} />
                          <XAxis type="number" tick={CHART_TICK} tickFormatter={value => `${compact.format(Number(value))} €`} />
                          <YAxis type="category" dataKey="key" width={116} tick={CHART_TICK} interval={0} tickFormatter={key => axisLabels.get(String(key)) ?? ''} />
                          <Tooltip cursor={{ fill: 'var(--surface-2)' }} content={<TagYearTooltip labels={tooltipLabels} years={years} />} />
                          <TagStripes segments={tagged.segments} highlighted={highlighted} />
                          {years.flatMap(year => [
                            ...tagged.segments.map(({ key, tagIds }) => <Bar key={`${year}_${key}`} dataKey={`y${year}_${key}`} stackId={year} fill={tagFill(tagIds, highlighted)} />),
                            <Bar key={`${year}_rest`} dataKey={`y${year}_rest`} stackId={year} fill="var(--series-dim)" radius={[0, 3, 3, 0]}>
                              <LabelList dataKey={`y${year}_label`} position="right" fontSize={10} fill="var(--muted)" />
                            </Bar>,
                          ])}
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <ResponsiveContainer width="100%" height={barData.length * (years.length * 12 + 18) + 64}>
                        <BarChart data={barData} layout="vertical" barSize={10} barGap={2} margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                          <CartesianGrid stroke={CHART_COLORS.grid} horizontal={false} />
                          <XAxis type="number" tick={CHART_TICK} tickFormatter={value => `${compact.format(Number(value))} €`} />
                          <YAxis type="category" dataKey="key" width={116} tick={CHART_TICK} interval={0} tickFormatter={key => axisLabels.get(String(key)) ?? ''} />
                          <Tooltip cursor={{ fill: 'var(--surface-2)' }} content={<YearTooltip labels={tooltipLabels} />} />
                          <Legend verticalAlign="top" align="left" height={32} itemSorter={null} />
                          {years.map(year => <Bar key={year} dataKey={`y${year}`} name={String(year)} fill={yearColor(year)} radius={[0, 3, 3, 0]} />)}
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </section>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

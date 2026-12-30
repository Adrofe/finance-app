import { useMemo, useState } from 'react';

import { CHART_COLORS, CHART_SERIES } from '../constants/chartTheme';
import { getCategoryVisual } from '../constants/visualConfig';
import { useTransactionCatalogs } from '../hooks/useTransactionCatalogs';
import type { Transaction } from '../types/banking';
import { assignTagColors, groupByTags, MAX_TAGS, share } from '../utils/tagHighlight';
import type { TagColor } from '../utils/tagHighlight';
import { buildYearComparison, displayNodes, selectionTotals } from '../utils/yearComparison';
import type { CategoryNode, FlowKind, YearTotals } from '../utils/yearComparison';
import { GroupedBars } from './GroupedBars';
import type { BarSeries } from './GroupedBars';
import { Icon } from './Icon';
import { TagPicker } from './TagPicker';
import './YearComparison.css';

const KINDS: { id: FlowKind; label: string }[] = [
  { id: 'expense', label: 'Gastos' },
  { id: 'income', label: 'Ingresos' },
  { id: 'investment', label: 'Inversión' },
];

const BALANCE_SERIES: BarSeries[] = [
  { key: 'income', name: 'Ingresos', color: CHART_COLORS.income, rest: { name: 'Resto de ingresos', color: 'var(--income-dim)' } },
  { key: 'expense', name: 'Gastos', color: CHART_COLORS.expense, rest: { name: 'Resto de gastos', color: 'var(--expense-dim)' } },
  { key: 'investment', name: 'Inversión', color: 'var(--series-3)', rest: { name: 'Resto de inversión', color: 'var(--investment-dim)' } },
  { key: 'net', name: 'Neto', color: 'var(--series-1)', rest: { name: 'Neto', color: 'var(--series-dim)' } },
];

const DEFAULT_YEARS = 5;
const MAX_YEARS = CHART_SERIES.length;
const CHART_ROWS = 8;

const money = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const signed = (value: number) => `${value > 0 ? '+' : ''}${money.format(value)}`;

/** A year keeps its colour whatever else is selected. */
const yearColor = (year: number) => CHART_SERIES[year % CHART_SERIES.length];

const normalise = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function CategoryEmoji({ code }: { code: string }) {
  const { emoji, color } = getCategoryVisual(code);
  return <span className="ttf-cat-emoji" style={{ color, background: `${color}22` }} aria-hidden="true">{emoji}</span>;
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

  /** Amounts of the highlighted tags: per category, for the whole selection and for the yearly balance. */
  const tagged = useMemo(() => {
    if (highlighted.length === 0) return null;
    const groups = groupByTags(transactions, highlighted.map(tag => tag.id));
    const measure = (items: Transaction[]) => {
      const built = buildYearComparison(items, categories, typeMap, sameSpan ? monthDay : undefined);
      const found = built.nodes[kind];
      return {
        balance: built.totals,
        byCategory: new Map(found.flatMap(node => [node, ...node.children]).map(node => [node.key, node.totals])),
        total: selectionTotals(found, selected, years),
      };
    };
    return {
      tags: highlighted.map(({ id, color }) => ({
        id, color, name: `#${tags.find(tag => tag.id === id)?.name ?? id}`, ...measure(groups.byTag.get(id)!),
      })),
      segments: groups.segments.map(({ key, tagIds, items }) => ({ key, tagIds, ...measure(items) })),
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
  const barGroups = barRows.map(node => ({
    key: node.key,
    label: node.key.endsWith(':own') ? `${node.parentName}, sin subcategoría` : node.name,
    title: node.parentName ? `${node.parentName}: ${node.name}` : node.name,
  }));
  const yearSeries = years.map((year): BarSeries => ({
    key: String(year), name: String(year), color: yearColor(year), shortName: `’${String(year).slice(2)}`, rest: { name: 'Resto', color: 'var(--series-dim)' },
  }));
  const rowTotals = new Map(barRows.map(node => [node.key, node.totals]));

  /** Turns every highlighted tag and segment into the shape the charts expect. */
  const chartTags = (amountOf: (source: NonNullable<typeof tagged>['tags'][number] | NonNullable<typeof tagged>['segments'][number], group: string, series: string) => number) => tagged && {
    highlighted,
    tags: tagged.tags.map(tag => ({ name: tag.name, color: tag.color, amount: (group: string, series: string) => amountOf(tag, group, series) })),
    segments: tagged.segments.map(segment => ({ key: segment.key, tagIds: segment.tagIds, amount: (group: string, series: string) => amountOf(segment, group, series) })),
  };

  const kindLabel = KINDS.find(item => item.id === kind)!.label;
  const growth = kind === 'expense' ? 'bad' : 'good';
  const hasInvestment = years.some(year => comparison.totals.investment[year]);
  const balance: Record<string, YearTotals> = { ...comparison.totals, net };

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
            <GroupedBars
              groups={years.map(year => ({ key: String(year), label: String(year), title: year === currentYear ? `${year}, en curso` : String(year) }))}
              series={BALANCE_SERIES.filter(({ key }) => key !== 'investment' || hasInvestment)}
              amount={(year, concept) => balance[concept][Number(year)] ?? 0}
              tagged={chartTags((source, year, concept) => concept === 'net' ? 0 : source.balance[concept as FlowKind][Number(year)] ?? 0)}
            />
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
                        <p className="cmp-footnote">Porcentajes sobre el total seleccionado de cada año.</p>
                      </>
                    )}
                    <GroupedBars
                      groups={barGroups}
                      series={yearSeries}
                      amount={(category, year) => rowTotals.get(category)?.[Number(year)] ?? 0}
                      tagged={chartTags((source, category, year) => source.byCategory.get(category)?.[Number(year)] ?? 0)}
                    />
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

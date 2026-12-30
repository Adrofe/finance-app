// Shared look for every chart. Values point at the CSS tokens in styles/tokens.css.

/** Categorical series, always assigned in this order. */
export const CHART_SERIES = [1, 2, 3, 4, 5, 6, 7, 8].map((slot) => `var(--series-${slot})`);

export const CHART_COLORS = {
  main: 'var(--brand)',
  reference: 'var(--faint)',
  income: 'var(--series-5)',
  expense: 'var(--series-4)',
  grid: 'var(--line)',
};

export const CHART_TICK = { fontSize: 11, fill: 'var(--muted)' };

export const CHART_TOOLTIP_STYLE = {
  padding: '10px 12px',
  border: '1px solid var(--line)',
  borderRadius: 6,
  background: 'var(--surface)',
  boxShadow: 'var(--shadow-pop)',
  color: 'var(--ink)',
  fontSize: 13,
};

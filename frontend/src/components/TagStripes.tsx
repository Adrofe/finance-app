import type { TagColor } from '../utils/tagHighlight';

const STRIPE = 5;

const colorsOf = (tagIds: number[], highlighted: TagColor[]) =>
  tagIds.map(id => highlighted.find(tag => tag.id === id)?.color ?? 'var(--faint)');

/** Fill of a bar segment: the tag's colour, or stripes with the colours of every tag it carries. */
export const tagFill = (tagIds: number[], highlighted: TagColor[]) =>
  tagIds.length === 1 ? colorsOf(tagIds, highlighted)[0] : `url(#tags-${tagIds.join('-')})`;

/** Patterns that tagFill points to. Goes inside the chart. */
export function TagStripes({ segments, highlighted }: { segments: { tagIds: number[] }[]; highlighted: TagColor[] }) {
  return (
    <defs>
      {segments.filter(({ tagIds }) => tagIds.length > 1).map(({ tagIds }) => (
        <pattern key={tagIds.join('-')} id={`tags-${tagIds.join('-')}`} patternUnits="userSpaceOnUse" patternTransform="rotate(45)" width={STRIPE * tagIds.length} height={STRIPE}>
          {colorsOf(tagIds, highlighted).map((color, index) => <rect key={color} x={index * STRIPE} width={STRIPE + 0.5} height={STRIPE} fill={color} />)}
        </pattern>
      ))}
    </defs>
  );
}

/** Legend entry for the striped segments. */
export function TagStripesKey({ tagIds, highlighted }: { tagIds: number[]; highlighted: TagColor[] }) {
  const stops = colorsOf(tagIds, highlighted).map((color, index) => `${color} ${index * 3}px ${(index + 1) * 3}px`);
  return (
    <span>
      <span className="tag-swatch" style={{ background: `repeating-linear-gradient(45deg, ${stops.join(', ')})` }} /> A rayas: movimientos con varias de estas etiquetas, cuentan en cada una
    </span>
  );
}

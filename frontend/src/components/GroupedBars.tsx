import { Bar, BarChart, CartesianGrid, LabelList, ReferenceLine, ResponsiveContainer, Text, Tooltip, XAxis, YAxis } from 'recharts';

import { CHART_COLORS, CHART_TICK, CHART_TOOLTIP_STYLE } from '../constants/chartTheme';
import { remainder, share } from '../utils/tagHighlight';
import type { TagColor } from '../utils/tagHighlight';
import { TagStripes, TagStripesKey, tagFill } from './TagStripes';
import './GroupedBars.css';

const money = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const compact = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 });

const LABEL = { position: 'top', fontSize: 10, fill: 'var(--muted)' } as const;
const AXIS_WIDTH = 60;
/** Above this many lines the tooltip shows tag percentages only, so it fits in the chart. */
const MAX_DETAIL_LINES = 9;

export type BarGroup = { key: string; label: string; title?: string };

export type BarSeries = {
  key: string;
  name: string;
  color: string;
  /** How the untagged part is drawn and named while tags are highlighted. */
  rest: { name: string; color: string };
  /** Written above the bar while tags are highlighted, when the colour no longer identifies the series. */
  shortName?: string;
};

type Amounts = (groupKey: string, seriesKey: string) => number;

export type BarTags = {
  highlighted: TagColor[];
  tags: { name: string; color: string; amount: Amounts }[];
  segments: { key: string; tagIds: number[]; amount: Amounts }[];
};

type GroupedBarsProps = {
  groups: BarGroup[];
  series: BarSeries[];
  amount: Amounts;
  tagged?: BarTags | null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function BarsTooltip({ active, label, groups, series, amount, tagged }: any) {
  const props = { groups, series, amount, tagged } as GroupedBarsProps;
  const group = props.groups.find(item => item.key === String(label));
  if (!active || !group) return null;
  const tags = props.tagged?.tags ?? [];
  const detailed = props.series.length * (tags.length + 1) <= MAX_DETAIL_LINES;

  return (
    <div style={CHART_TOOLTIP_STYLE}>
      <p className="tag-tooltip-title">{group.title ?? group.label}</p>
      {props.series.map(item => {
        const total = props.amount(group.key, item.key);
        const present = tags.map(tag => ({ ...tag, value: tag.amount(group.key, item.key) })).filter(tag => tag.value > 0);
        return (
          <div key={item.key} className={present.length > 0 ? 'gb-tooltip-block' : undefined}>
            <p className="tag-tooltip-row">
              <span>{!props.tagged && <span className="tag-swatch" style={{ background: item.color }} />} {item.name}</span>
              <strong>{money.format(total)}</strong>
            </p>
            {detailed && present.map(tag => (
              <p key={tag.name} className="tag-tooltip-row">
                <span><span className="tag-swatch" style={{ background: tag.color }} /> {tag.name}</span>
                <span>{money.format(tag.value)} · {share(tag.value, total)}</span>
              </p>
            ))}
            {!detailed && present.length > 0 && (
              <p className="gb-tooltip-shares">
                {present.map(tag => <span key={tag.name}><span className="tag-swatch" style={{ background: tag.color }} /> {share(tag.value, total)}</span>)}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Group name under its bars, wrapped to the space they take. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function GroupTick({ x, y, payload, width, visibleTicksCount, labels }: any) {
  return (
    <Text x={x} y={y} width={width / visibleTicksCount - 8} textAnchor="middle" verticalAnchor="start" fontSize={12} fill="var(--ink-2)" maxLines={3}>
      {labels.get(String(payload.value)) ?? ''}
    </Text>
  );
}

/** Vertical bars: one group per category or year, one bar per series, optionally split by tag. */
export function GroupedBars({ groups, series, amount, tagged }: GroupedBarsProps) {
  const labels = new Map(groups.map(group => [group.key, group.label]));
  const segments = tagged?.segments.filter(segment => segment.tagIds.length === 1
    || groups.some(group => series.some(item => segment.amount(group.key, item.key) > 0))) ?? [];
  const striped = segments.find(segment => segment.tagIds.length > 1);
  const rests = [...new Map(series.map(item => [item.rest.name, item.rest])).values()];

  const data = groups.map(group => {
    const row: Record<string, string | number> = { group: group.key };
    series.forEach(item => {
      const total = amount(group.key, item.key);
      const parts = segments.map(segment => segment.amount(group.key, item.key));
      segments.forEach((segment, index) => { row[`${item.key}_${segment.key}`] = parts[index]; });
      row[item.key] = parts.some(part => part > 0) ? remainder(total, parts) : total;
      // The label goes on the topmost visible piece: empty ones are not drawn, and neither is their label
      const pieces = [...segments.map(segment => `${item.key}_${segment.key}`), item.key];
      const top = pieces.filter(piece => row[piece] !== 0).pop();
      if (top && item.shortName) row[`${top}_label`] = item.shortName;
    });
    return row;
  });

  const count = groups.length * series.length;
  const barSize = count <= 12 ? 30 : count <= 24 ? 22 : 16;
  const minWidth = AXIS_WIDTH + groups.length * Math.max(76, series.length * (barSize + 2) + 20);
  const hasNegative = groups.some(group => series.some(item => amount(group.key, item.key) < 0));

  return (
    <>
      <div className="gb-legend">
        {!tagged && series.map(item => <span key={item.key}><span className="tag-swatch" style={{ background: item.color }} /> {item.name}</span>)}
        {tagged?.tags.map(tag => <span key={tag.name}><span className="tag-swatch" style={{ background: tag.color }} /> {tag.name}</span>)}
        {tagged && striped && <TagStripesKey tagIds={striped.tagIds} highlighted={tagged.highlighted} />}
        {tagged && rests.map(rest => <span key={rest.name}><span className="tag-swatch" style={{ background: rest.color }} /> {rest.name}</span>)}
      </div>
      <div className="gb-scroll">
        <div style={{ minWidth }}>
          <ResponsiveContainer width="100%" height={340}>
            {/* Bars stack in the order they are mounted, so a new set of segments needs a new chart */}
            <BarChart key={segments.map(segment => segment.key).join()} data={data} barSize={barSize} barGap={2} margin={{ top: 18, right: 0, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
              <XAxis dataKey="group" height={52} interval={0} tickLine={false} axisLine={{ stroke: 'var(--line-strong)' }} tickMargin={8} tick={<GroupTick labels={labels} />} />
              <YAxis width={AXIS_WIDTH} tick={CHART_TICK} axisLine={false} tickLine={false} tickFormatter={value => `${compact.format(Number(value))} €`} />
              <Tooltip cursor={{ fill: 'var(--surface-2)' }} content={<BarsTooltip groups={groups} series={series} amount={amount} tagged={tagged} />} />
              {hasNegative && <ReferenceLine y={0} stroke="var(--line-strong)" />}
              {tagged && <TagStripes segments={segments} highlighted={tagged.highlighted} />}
              {series.flatMap(item => [
                ...segments.map(segment => (
                  <Bar key={`${item.key}_${segment.key}`} dataKey={`${item.key}_${segment.key}`} stackId={item.key} fill={tagFill(segment.tagIds, tagged!.highlighted)}>
                    {item.shortName && <LabelList dataKey={`${item.key}_${segment.key}_label`} {...LABEL} />}
                  </Bar>
                )),
                <Bar key={item.key} dataKey={item.key} name={item.name} stackId={item.key} fill={tagged ? item.rest.color : item.color} radius={[4, 4, 0, 0]}>
                  {tagged && item.shortName && <LabelList dataKey={`${item.key}_label`} {...LABEL} />}
                </Bar>,
              ])}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </>
  );
}

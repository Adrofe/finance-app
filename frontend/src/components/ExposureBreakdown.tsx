import React from 'react';
import type { InvestmentInstrumentExposure } from '../types/investments';
import { Icon, type IconName } from './Icon';
import { SECTOR_FAMILIES, SECTOR_ICONS } from './sectors';
import './exposure-breakdown.css';

type Dimension = InvestmentInstrumentExposure['dimension'];

const SECTIONS: Array<{ dimension: Dimension; title: string; icon: IconName }> = [
  { dimension: 'ASSET_CLASS', title: 'Tipo de activo', icon: 'layers' },
  { dimension: 'MARKET_REGIME', title: 'Mercados', icon: 'chart' },
  { dimension: 'REGION', title: 'Regiones', icon: 'globe' },
  { dimension: 'SECTOR', title: 'Sectores', icon: 'briefcase' },
  { dimension: 'COUNTRY', title: 'Países', icon: 'globe' },
  { dimension: 'INDUSTRY', title: 'Industrias', icon: 'briefcase' },
];

const percent = new Intl.NumberFormat('es-ES', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatWeight = (weight: number) => percent.format(weight / 100);
const totalOf = (items: InvestmentInstrumentExposure[]) => items.reduce((sum, item) => sum + Number(item.weightPct || 0), 0);
const nameOf = (item: InvestmentInstrumentExposure) => item.bucketName ?? item.bucketCode ?? '—';

type RowActions = {
  /** Rows can only be changed on demand: while reading, the buttons are in the way. */
  editable?: boolean;
  onEdit: (item: InvestmentInstrumentExposure) => void;
  onDelete: (item: InvestmentInstrumentExposure) => void;
};

const Rows: React.FC<RowActions & { items: InvestmentInstrumentExposure[] }> = ({ items, editable, onEdit, onDelete }) => (
  <ul className="xb-rows">
    {items.map((item) => {
      const icon = item.dimension === 'SECTOR' ? SECTOR_ICONS[item.bucketCode ?? ''] : undefined;
      return (
        <li key={item.id} className="xb-row">
          {item.dimension === 'SECTOR' && (
            <span className="xb-row__icon"><Icon name={icon ?? 'briefcase'} /></span>
          )}
          <div className="xb-row__main">
            <div className="xb-row__line">
              <span className="xb-row__name">{nameOf(item)}</span>
              <strong className="xb-row__weight">{formatWeight(Number(item.weightPct))}</strong>
            </div>
            <span className="xb-bar" aria-hidden="true">
              <span style={{ width: `${Math.min(Math.max(Number(item.weightPct), 0), 100)}%` }} />
            </span>
          </div>
          {editable && (
            <span className="xb-row__actions">
              <button type="button" aria-label={`Editar ${nameOf(item)}`} title="Editar" onClick={() => onEdit(item)}>
                <Icon name="edit" />
              </button>
              <button type="button" className="xb-row__delete" aria-label={`Borrar ${nameOf(item)}`} title="Borrar" onClick={() => onDelete(item)}>
                <Icon name="trash" />
              </button>
            </span>
          )}
        </li>
      );
    })}
  </ul>
);

/** The exact weights of one fund or ETF, grouped by what they are about. */
export const ExposureBreakdown: React.FC<RowActions & { items: InvestmentInstrumentExposure[] }> = ({ items, ...actions }) => (
  <div className="xb-sections">
    {SECTIONS.map(({ dimension, title, icon }) => {
      const rows = items
        .filter((item) => item.dimension === dimension)
        .sort((left, right) => Number(right.weightPct) - Number(left.weightPct));
      if (rows.length === 0) return null;

      const families = dimension === 'SECTOR'
        ? [
          ...SECTOR_FAMILIES.map((family) => ({
            name: family.name,
            rows: rows.filter((item) => family.codes.includes(item.bucketCode ?? '')),
          })),
          { name: 'Otros', rows: rows.filter((item) => !SECTOR_ICONS[item.bucketCode ?? '']) },
        ].filter((family) => family.rows.length > 0)
        : [];

      return (
        <section key={dimension} className={`xb-section xb-section--${dimension.toLowerCase().replace('_', '-')}`} aria-label={title}>
          <header className="xb-section__header">
            <h5><Icon name={icon} /> {title}</h5>
            <span>Suma {formatWeight(totalOf(rows))}</span>
          </header>
          {dimension === 'SECTOR' ? (
            <div className="xb-families">
              {families.map((family) => (
                <div key={family.name} className="xb-family">
                  <h6>{family.name}<span>{formatWeight(totalOf(family.rows))}</span></h6>
                  <Rows items={family.rows} {...actions} />
                </div>
              ))}
            </div>
          ) : <Rows items={rows} {...actions} />}
        </section>
      );
    })}
  </div>
);

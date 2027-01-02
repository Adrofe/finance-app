// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ExposureBreakdown } from './ExposureBreakdown';
import type { InvestmentInstrumentExposure } from '../types/investments';

const row = (id: number, dimension: InvestmentInstrumentExposure['dimension'], bucketCode: string, bucketName: string, weightPct: number) =>
  ({ id, instrumentId: 1, dimension, bucketCode, bucketName, weightPct });

describe('ExposureBreakdown', () => {
  afterEach(cleanup);

  const items = [
    row(1, 'SECTOR', 'HEALTHCARE', 'Salud', 3.85),
    row(2, 'SECTOR', 'TECHNOLOGY', 'Tecnología', 18.12),
    row(3, 'SECTOR', 'INDUSTRIALS', 'Industria', 20.06),
    row(4, 'SECTOR', 'SPACE', 'Espacio', 1),
    row(5, 'REGION', 'EUROPE', 'Europa', 98.28),
  ];

  it('groups the sectors in families, the largest first, and adds up each group', () => {
    render(<ExposureBreakdown items={items} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getAllByRole('region').map(section => section.getAttribute('aria-label'))).toEqual(['Regiones', 'Sectores']);

    const sectors = within(screen.getByRole('region', { name: 'Sectores' }));
    expect(sectors.getAllByRole('heading', { level: 6 }).map(heading => heading.textContent?.replace(/\s/g, ' ')))
      .toEqual(['Sensibles al ciclo38,18 %', 'Defensivos3,85 %', 'Otros1,00 %']);
    expect(sectors.getAllByRole('listitem').map(item => item.querySelector('.xb-row__name')?.textContent))
      .toEqual(['Industria', 'Tecnología', 'Salud', 'Espacio']);
    expect(document.querySelectorAll('.xb-row__icon svg')).toHaveLength(4);
  });

  it('only offers to change the rows when asked to, and does it to the right one', () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const { rerender } = render(<ExposureBreakdown items={items} onEdit={onEdit} onDelete={onDelete} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<ExposureBreakdown items={items} editable onEdit={onEdit} onDelete={onDelete} />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar Europa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Borrar Salud' }));
    expect(onEdit).toHaveBeenCalledWith(items[4]);
    expect(onDelete).toHaveBeenCalledWith(items[0]);
  });
});

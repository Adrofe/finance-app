import { useEffect, useId, useRef, useState } from 'react';

import type { Tag } from '../services/catalogService';
import { Icon } from './Icon';
import './TagPicker.css';

type TagPickerProps = {
  tags: Tag[];
  selectedIds: number[];
  onChange: (ids: number[]) => void;
  label: string;
  placeholder: string;
  /** Colour given to each selected tag, when the selection is drawn in a chart. */
  colors?: ReadonlyMap<number, string>;
  max?: number;
};

export function TagPicker({ tags, selectedIds, onChange, label, placeholder, colors, max }: TagPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const optionsId = useId();

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        root.current?.querySelector<HTMLButtonElement>('.ttf-tags-trigger')?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const query = search.trim().toLocaleLowerCase();
  const visible = tags.filter(tag => tag.name.toLocaleLowerCase().includes(query));
  const isFull = max != null && selectedIds.length >= max;
  const toggle = (id: number) => onChange(selectedIds.includes(id) ? selectedIds.filter(item => item !== id) : [...selectedIds, id]);

  return (
    <div className="ttf-tags-picker" ref={root}>
      <button type="button" className={`ttf-tags-trigger${selectedIds.length ? ' active' : ''}`} aria-label={label} aria-expanded={open} aria-controls={optionsId}
        onClick={() => { setOpen(value => !value); setSearch(''); }}>
        <span>{selectedIds.length ? tags.filter(tag => selectedIds.includes(tag.id)).map(tag => `#${tag.name}`).join(', ') : placeholder}</span>
        {selectedIds.length > 0 && <span className="ttf-tags-count">{selectedIds.length}</span>}
        <span aria-hidden="true"><Icon name={open ? 'chevron-up' : 'chevron-down'} /></span>
      </button>
      {open && <div id={optionsId} className="ttf-tags-dropdown" role="group" aria-label="Seleccionar etiquetas">
        <input type="search" className="ttf-input ttf-tags-search" placeholder="Buscar etiquetas" aria-label="Buscar etiquetas" value={search} onChange={event => setSearch(event.target.value)} />
        <div className="ttf-tags-options">
          {visible.map(tag => {
            const isOn = selectedIds.includes(tag.id);
            return (
              <label key={tag.id} className={`ttf-tag-option${isOn ? ' selected' : ''}`}>
                <input type="checkbox" className="ttf-checkbox" checked={isOn} disabled={!isOn && isFull} onChange={() => toggle(tag.id)} />
                <span>#{tag.name}</span>
                {colors?.has(tag.id) && <span className="tag-swatch" style={{ background: colors.get(tag.id) }} aria-hidden="true" />}
              </label>
            );
          })}
          {visible.length === 0 && <span className="ttf-tags-empty">{tags.length === 0 ? 'Todavía no hay etiquetas' : 'Sin resultados'}</span>}
        </div>
        {isFull && <span className="ttf-tags-empty">Máximo {max} etiquetas a la vez.</span>}
        {selectedIds.length > 0 && <button type="button" className="ttf-tags-clear" onClick={() => onChange([])}>Limpiar selección</button>}
      </div>}
    </div>
  );
}

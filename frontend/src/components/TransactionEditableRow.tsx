import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { Transaction } from '../types/banking';
import type {
  TransactionCategory,
  Account,
  Merchant,
  TransactionStatus,
  TransactionType,
  Tag,
} from '../services/catalogService';
import { getCategoryVisual, getInstitutionLogo, getMerchantLogo } from '../constants/visualConfig';
import { updateTransaction } from '../services/transactionsService';
import { CatalogService } from '../services/catalogService';
import { dividendAmounts } from '../utils/dividends';
import { INTEREST_CATEGORY, INTEREST_TAX_TYPE } from '../utils/interest';
import { Icon } from './Icon';
import './TransactionEditableRow.css';

// ─── Types ────────────────────────────────────────────────────────────────────

type EditField =
  | 'date' | 'description' | 'amount'
  | 'category' | 'merchant' | 'status' | 'type' | 'sourceAccount' | 'tags'
  | null;

type PickerPos = { top: number; left: number; minWidth: number; maxHeight: number };

const STATUS_STYLES: Record<string, { background: string; color: string }> = {
  BOOKED:    { background: 'var(--pos-soft)', color: 'var(--pos-strong)' },
  PENDING:   { background: 'var(--warn-soft)', color: 'var(--warn)' },
  CANCELLED: { background: 'var(--surface-3)', color: 'var(--muted)' },
  REJECTED:  { background: 'var(--neg-soft)', color: 'var(--neg-strong)' },
};

// ─── Sub-components ───────────────────────────────────────────────────────────

function BankLogo({ name }: { name?: string }) {
  const src = getInstitutionLogo(name || '');
  if (src.startsWith('/')) {
    return (
      <img
        src={src}
        alt={name || ''}
        className="tt-bank-logo"
        onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
      />
    );
  }
  return <span className="tt-bank-emoji">{src}</span>;
}

// ─── Props ────────────────────────────────────────────────────────────────────

export interface TransactionEditableRowProps {
  tx: Transaction;
  accessToken: string;
  categories: TransactionCategory[];
  statuses: TransactionStatus[];
  types: TransactionType[];
  accounts: Account[];
  tags: Tag[];
  merchants: Merchant[];
  categoryCodeMap: Record<number, string>;
  categoryMap: Record<number, string>;
  statusMap: Record<number, string>;
  typeMap: Record<number, string>;
  accountDetailMap: Record<number, Account>;
  tagMap: Record<number, string>;
  selectMode: boolean;
  isSelected: boolean;
  onToggleSelect?: (id: number) => void;
  onDelete: () => void;
  onRefresh: () => void;
  onExitEdit: () => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function TransactionEditableRow({
  tx, accessToken,
  categories, statuses, types, accounts, tags, merchants,
  categoryCodeMap, categoryMap, statusMap, typeMap, accountDetailMap, tagMap,
  selectMode, isSelected, onToggleSelect, onDelete, onRefresh, onExitEdit,
}: TransactionEditableRowProps) {

  const [draft, setDraft]           = useState<Transaction>({ ...tx });
  const [activeField, setActiveField] = useState<EditField>(null);
  const [textDraft, setTextDraft]   = useState('');
  const [draftTagIds, setDraftTagIds] = useState<number[]>(tx.tagIds ?? []);
  const [catSearch, setCatSearch]   = useState('');
  const [merchantSearch, setMerchantSearch] = useState('');
  const [merchantOptions, setMerchantOptions] = useState<Merchant[]>(merchants);
  const [tagSearch, setTagSearch] = useState('');
  const [tagOptions, setTagOptions] = useState<Tag[]>(tags);
  const [saving, setSaving]         = useState(false);
  const [error, setError]           = useState<string | null>(null);
  const [pickerPos, setPickerPos]   = useState<PickerPos | null>(null);

  const pickerRef = useRef<HTMLDivElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);

  // Sync draft when parent refreshes tx
  useEffect(() => {
    setDraft({ ...tx });
    setDraftTagIds(tx.tagIds ?? []);
  }, [tx]);

  useEffect(() => {
    setMerchantOptions(merchants);
  }, [merchants]);

  useEffect(() => {
    setTagOptions(tags);
  }, [tags]);

  // Close floating pickers on outside click
  useEffect(() => {
    if (!activeField || activeField === 'date' || activeField === 'description' || activeField === 'amount') return;
    const handle = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setActiveField(null);
      }
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, [activeField]);

  // ── Helpers ────────────────────────────────────────────────────────────────

  const fmt = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });

  const formatDateDisplay = (dateStr?: string) => {
    if (!dateStr) return { day: '—', rest: '' };
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return { day: '—', rest: '' };
    return {
      day: d.getDate().toString().padStart(2, '0'),
      rest: d.toLocaleDateString('es-ES', { month: 'short', year: 'numeric' }),
    };
  };

  // ── Save ───────────────────────────────────────────────────────────────────

  /** Records the default tax of what becomes interest, and removes it, if unchanged, when it stops being so. */
  const updateInterestTax = useCallback(async (id: number, previous: Transaction, updated: Transaction) => {
    const isInterest = (item: Transaction) => categoryCodeMap[item.categoryId ?? -1] === INTEREST_CATEGORY;
    if (isInterest(previous) === isInterest(updated)) return;
    const { gross, withholding } = dividendAmounts(updated.amount ?? 0, true);
    const recorded = await CatalogService.getTransactionTax(accessToken, id);
    if (!isInterest(updated)) {
      if (recorded?.taxType.code === INTEREST_TAX_TYPE && recorded.taxAmount === withholding && !recorded.notes) {
        await CatalogService.deleteTransactionTax(accessToken, id);
      }
    } else if (!recorded && withholding > 0 && updated.destinationAccountId == null && updated.linkedTransactionId == null) {
      const taxType = (await CatalogService.fetchTaxTypes(accessToken)).find(item => item.code === INTEREST_TAX_TYPE);
      if (!taxType) throw new Error(`Banking has no tax type ${INTEREST_TAX_TYPE}`);
      await CatalogService.saveTransactionTax(accessToken, id, { grossAmount: gross, taxAmount: withholding, taxTypeId: taxType.id });
    }
  }, [accessToken, categoryCodeMap]);

  const save = useCallback(async (patch: Partial<Transaction>) => {
    if (!tx.id) return;
    setSaving(true);
    setError(null);
    try {
      const updated = { ...draft, ...patch };
      await updateTransaction(accessToken, tx.id, updated);
      setDraft(updated);
      try {
        await updateInterestTax(tx.id, draft, updated);
      } catch {
        setError('La categoría se ha guardado, pero no se pudo actualizar su retención.');
      }
      onRefresh();
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setError(e?.response?.data?.message || e?.message || 'Error guardando cambio');
    } finally {
      setSaving(false);
    }
  }, [accessToken, draft, tx.id, onRefresh, updateInterestTax]);

  // ── Text fields (date, description, amount) ────────────────────────────────

  const openText = (e: React.MouseEvent, field: 'date' | 'description' | 'amount') => {
    e.stopPropagation();
    setTextDraft(
      field === 'date'        ? (draft.bookingDate ?? '').slice(0, 10) :
      field === 'description' ? (draft.description ?? '') :
      String(draft.amount ?? '')
    );
    setActiveField(field);
    // Focus after render
    setTimeout(() => textInputRef.current?.focus(), 0);
  };

  const confirmText = async () => {
    const prev = activeField;
    setActiveField(null);
    if (prev === 'date')        await save({ bookingDate: textDraft ? `${textDraft}T00:00:00` : undefined });
    else if (prev === 'description') await save({ description: textDraft.trim() || undefined });
    else if (prev === 'amount') {
      const n = parseFloat(textDraft);
      if (!isNaN(n)) await save({ amount: n });
    }
  };

  const cancelText = () => setActiveField(null);

  const handleTextKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter')  confirmText();
    if (e.key === 'Escape') cancelText();
  };

  // ── Picker fields ──────────────────────────────────────────────────────────

  const openPicker = (e: React.MouseEvent, field: EditField) => {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const viewportPadding = 12;
    const gap = 4;
    const preferredHeight = field === 'category' ? 380 : field === 'merchant' ? 360 : field === 'tags' ? 320 : 240;
    const spaceBelow = window.innerHeight - rect.bottom - gap - viewportPadding;
    const spaceAbove = rect.top - gap - viewportPadding;
    const openAbove = spaceBelow < preferredHeight && spaceAbove > spaceBelow;
    const availableHeight = openAbove ? spaceAbove : spaceBelow;
    const maxHeight = Math.min(window.innerHeight - viewportPadding * 2, Math.max(160, Math.min(preferredHeight, availableHeight)));
    const preferredWidth = field === 'merchant' ? 250 : 220;
    const minWidth = Math.min(window.innerWidth - viewportPadding * 2, Math.max(rect.width, preferredWidth));
    const left = Math.max(viewportPadding, Math.min(rect.left, window.innerWidth - minWidth - viewportPadding));
    const preferredTop = openAbove
      ? Math.max(viewportPadding, rect.top - gap - maxHeight)
      : rect.bottom + gap;
    const top = Math.max(viewportPadding, Math.min(preferredTop, window.innerHeight - maxHeight - viewportPadding));

    setPickerPos({ top, left, minWidth, maxHeight });
    setActiveField(field);
    setCatSearch('');
    setMerchantSearch('');
    setTagSearch('');
    if (field === 'tags') setDraftTagIds(draft.tagIds ?? []);
  };

  const closePicker = () => setActiveField(null);

  // ── Category helpers ───────────────────────────────────────────────────────

  const parentCats = categories.filter(c => !c.parentId);
  const childrenByParent: Record<number, TransactionCategory[]> = {};
  categories.forEach(c => {
    if (c.parentId) {
      if (!childrenByParent[c.parentId]) childrenByParent[c.parentId] = [];
      childrenByParent[c.parentId].push(c);
    }
  });

  const filteredParents = parentCats.filter(p => {
    if (!catSearch.trim()) return true;
    const q = catSearch.toLowerCase();
    return p.name.toLowerCase().includes(q) ||
      (childrenByParent[p.id] ?? []).some(c => c.name.toLowerCase().includes(q));
  });

  const visibleChildren = (parentId: number) => {
    const children = childrenByParent[parentId] ?? [];
    if (!catSearch.trim()) return children;
    const q = catSearch.toLowerCase();
    return children.filter(c => c.name.toLowerCase().includes(q));
  };

  const selectCategory = async (id: number | null) => {
    closePicker();
    await save({ categoryId: id ?? undefined });
  };

  const filteredMerchants = merchantOptions.filter(merchant => {
    const query = merchantSearch.trim().toLowerCase();
    if (!query) return true;
    return merchant.name.toLowerCase().includes(query);
  });

  const merchantCanBeCreated = merchantSearch.trim().length > 0
    && !merchantOptions.some(merchant => merchant.name.toLowerCase() === merchantSearch.trim().toLowerCase());

  const selectMerchant = async (merchant?: Merchant) => {
    closePicker();
    await save({
      merchantId: merchant?.id,
      merchantName: merchant?.name,
      categoryId: draft.categoryId ?? merchant?.categoryId ?? undefined,
      description: draft.description?.trim() ? draft.description : merchant?.defaultDescription ?? undefined,
    });
  };

  const createMerchantFromPicker = async () => {
    const name = merchantSearch.trim();
    if (!name) return;

    setSaving(true);
    setError(null);
    try {
      const created = await CatalogService.createMerchant(accessToken, name, {
        categoryId: draft.categoryId ?? undefined,
        defaultDescription: draft.description?.trim() || undefined,
      });
      setMerchantOptions(prev => [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'es')));
      await selectMerchant(created);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setError(e?.response?.data?.message || e?.message || 'Error creando merchant');
      setSaving(false);
    }
  };

  const filteredTags = tagOptions.filter(tag => {
    const query = tagSearch.trim().toLowerCase();
    if (!query) return true;
    return tag.name.toLowerCase().includes(query);
  });

  const tagCanBeCreated = tagSearch.trim().length > 0
    && !tagOptions.some(tag => tag.name.toLowerCase() === tagSearch.trim().toLowerCase());

  const createTagFromPicker = async () => {
    const name = tagSearch.trim();
    if (!name) return;

    setSaving(true);
    setError(null);
    try {
      const created = await CatalogService.createTag(accessToken, name);
      setTagOptions(prev => [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'es')));
      setDraftTagIds(prev => (prev.includes(created.id) ? prev : [...prev, created.id]));
      setTagSearch('');
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setError(e?.response?.data?.message || e?.message || 'Error creando tag');
    } finally {
      setSaving(false);
    }
  };

  // ── Display values ─────────────────────────────────────────────────────────

  const catCode   = draft.categoryId != null ? (categoryCodeMap[draft.categoryId] ?? '') : '';
  const catName   = draft.categoryId != null ? (categoryMap[draft.categoryId] ?? '') : '';
  const catVisual = getCategoryVisual(catCode || 'OTH');

  const statusCode  = draft.statusId != null ? statusMap[draft.statusId] : '';
  const statusStyle = statusCode ? (STATUS_STYLES[statusCode] ?? STATUS_STYLES.BOOKED) : null;

  const typeName  = draft.typeId != null ? typeMap[draft.typeId] : '';
  const typeClass = typeName ? `tt-type-badge tt-type-${typeName.toUpperCase()}` : 'tt-type-badge';

  const srcAcc = draft.sourceAccountId      != null ? accountDetailMap[draft.sourceAccountId]      : undefined;
  const dstAcc = draft.destinationAccountId != null ? accountDetailMap[draft.destinationAccountId] : undefined;
  const tagNameMap = Object.fromEntries(tagOptions.map(tag => [tag.id, tag.name]));
  const isNeg  = (draft.amount ?? 0) < 0;
  const { day, rest } = formatDateDisplay(draft.bookingDate);

  // ── Picker panels ──────────────────────────────────────────────────────────

  const renderCategoryPicker = () => (
    <div
      ref={pickerRef}
      className="tie-picker tie-cat-picker"
      style={{ top: pickerPos!.top, left: pickerPos!.left, maxHeight: pickerPos!.maxHeight }}
    >
      <div className="tie-picker-search">
        <input
          type="text"
          className="tie-search-input"
          placeholder="Buscar categoría…"
          value={catSearch}
          onChange={e => setCatSearch(e.target.value)}
          autoFocus
        />
      </div>
      <div className="tie-picker-body">
        <button className="tie-cat-clear" onClick={() => selectCategory(null)}>
          <span className="tie-cat-emoji"><Icon name="close" /></span>
          <span>Sin categoría</span>
        </button>
        {filteredParents.map(parent => {
          const parentVisual   = getCategoryVisual(parent.code || parent.name);
          const children       = visibleChildren(parent.id);
          const hasChildren    = (childrenByParent[parent.id] ?? []).length > 0;
          return (
            <div key={parent.id}>
              {!hasChildren ? (
                <button
                  className={`tie-cat-item tie-cat-parent${draft.categoryId === parent.id ? ' tie-cat-item--active' : ''}`}
                  onClick={() => selectCategory(parent.id)}
                >
                  <span className="tie-cat-emoji">{parentVisual.emoji}</span>
                  <span>{parent.name}</span>
                </button>
              ) : (
                <>
                  <div className="tie-cat-group-label">
                    <span className="tie-cat-emoji">{parentVisual.emoji}</span>
                    <span>{parent.name}</span>
                  </div>
                  {children.length === 0 && catSearch.trim() && null}
                  {children.map(child => {
                    const childVisual = getCategoryVisual(child.code || child.name);
                    return (
                      <button
                        key={child.id}
                        className={`tie-cat-item tie-cat-child${draft.categoryId === child.id ? ' tie-cat-item--active' : ''}`}
                        onClick={() => selectCategory(child.id)}
                      >
                        <span className="tie-cat-emoji">{childVisual.emoji}</span>
                        <span>{child.name}</span>
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderStatusPicker = () => (
    <div
      ref={pickerRef}
      className="tie-picker tie-status-picker"
      style={{ top: pickerPos!.top, left: pickerPos!.left, minWidth: pickerPos!.minWidth, maxHeight: pickerPos!.maxHeight }}
    >
      {statuses.map(s => {
        const st = STATUS_STYLES[s.code] ?? STATUS_STYLES.BOOKED;
        return (
          <button
            key={s.id}
            className={`tie-status-item${draft.statusId === s.id ? ' tie-item--active' : ''}`}
            onClick={async () => { closePicker(); await save({ statusId: s.id }); }}
          >
            <span className="tt-status-badge" style={st}>{s.code}</span>
          </button>
        );
      })}
    </div>
  );

  const renderMerchantPicker = () => (
    <div
      ref={pickerRef}
      className="tie-picker tie-merchant-picker"
      style={{ top: pickerPos!.top, left: pickerPos!.left, minWidth: pickerPos!.minWidth, maxHeight: pickerPos!.maxHeight }}
    >
      <div className="tie-picker-search">
        <input
          type="text"
          className="tie-search-input"
          placeholder="Buscar merchant…"
          value={merchantSearch}
          onChange={e => setMerchantSearch(e.target.value)}
          autoFocus
        />
      </div>
      <div className="tie-picker-body">
        <button className="tie-cat-clear" onClick={() => selectMerchant(undefined)}>
          <span className="tie-cat-emoji"><Icon name="close" /></span>
          <span>Sin merchant</span>
        </button>
        {merchantCanBeCreated && (
          <button className="tie-merchant-create" onClick={createMerchantFromPicker}>
            <span className="tie-cat-emoji">+</span>
            <span>Crear "{merchantSearch.trim()}"</span>
          </button>
        )}
        {filteredMerchants.length === 0 ? (
          <div className="tie-picker-empty">No hay merchants que coincidan</div>
        ) : filteredMerchants.slice(0, 30).map(merchant => (
          <button
            key={merchant.id}
            className={`tie-merchant-item${draft.merchantId === merchant.id ? ' tie-item--active' : ''}`}
            onClick={() => selectMerchant(merchant)}
          >
            <span className="tie-cat-emoji">{getMerchantLogo(merchant.name)}</span>
            <span className="tie-merchant-name">{merchant.name}</span>
          </button>
        ))}
      </div>
    </div>
  );

  const renderTypePicker = () => (
    <div
      ref={pickerRef}
      className="tie-picker tie-type-picker"
      style={{ top: pickerPos!.top, left: pickerPos!.left, minWidth: pickerPos!.minWidth, maxHeight: pickerPos!.maxHeight }}
    >
      {types.map(t => {
        const cls = `tt-type-badge tt-type-${t.name.toUpperCase()}`;
        return (
          <button
            key={t.id}
            className={`tie-type-item${draft.typeId === t.id ? ' tie-item--active' : ''}`}
            onClick={async () => { closePicker(); await save({ typeId: t.id }); }}
          >
            <span className={cls}>{t.name}</span>
          </button>
        );
      })}
    </div>
  );

  const renderAccountPicker = () => (
    <div
      ref={pickerRef}
      className="tie-picker tie-acc-picker"
      style={{ top: pickerPos!.top, left: pickerPos!.left, minWidth: Math.max(pickerPos!.minWidth, 240), maxHeight: pickerPos!.maxHeight }}
    >
      {accounts.map(acc => (
        <button
          key={acc.id}
          className={`tie-acc-item${draft.sourceAccountId === acc.id ? ' tie-item--active' : ''}`}
          onClick={async () => { closePicker(); await save({ sourceAccountId: acc.id }); }}
        >
          <BankLogo name={acc.institutionName} />
          <div className="tie-acc-info">
            <span className="tie-acc-name">{acc.name}</span>
            {acc.institutionName && <span className="tie-acc-bank">{acc.institutionName}</span>}
          </div>
        </button>
      ))}
    </div>
  );

  const renderTagPicker = () => (
    <div
      ref={pickerRef}
      className="tie-picker tie-tag-picker"
      style={{ top: pickerPos!.top, left: pickerPos!.left, minWidth: Math.max(pickerPos!.minWidth, 240), maxHeight: pickerPos!.maxHeight }}
    >
      <div className="tie-picker-search">
        <input
          type="text"
          className="tie-search-input"
          placeholder="Buscar tag…"
          value={tagSearch}
          onChange={e => setTagSearch(e.target.value)}
          autoFocus
        />
      </div>
      {tagCanBeCreated && (
        <div className="tie-tag-create-wrap">
          <button className="tie-tag-create" onClick={createTagFromPicker} disabled={saving}>
            <span className="tie-cat-emoji">+</span>
            <span>Crear "{tagSearch.trim()}"</span>
          </button>
        </div>
      )}
      <div className="tie-tag-list">
        {filteredTags.length === 0 && <span className="tie-empty-tags">No hay tags que coincidan</span>}
        {filteredTags.map(tag => {
          const isOn = draftTagIds.includes(tag.id);
          return (
            <button
              key={tag.id}
              className={`tie-tag-item${isOn ? ' tie-tag-item--on' : ''}`}
              onClick={() => setDraftTagIds(prev =>
                isOn ? prev.filter(id => id !== tag.id) : [...prev, tag.id]
              )}
            >
              #{tag.name}
            </button>
          );
        })}
      </div>
      <div className="tie-tag-actions">
        <button
          className="tie-picker-save"
          onClick={async () => { closePicker(); await save({ tagIds: draftTagIds }); }}
          disabled={saving}
        >
          Guardar
        </button>
        <button className="tie-picker-cancel" onClick={closePicker}>Cancelar</button>
      </div>
    </div>
  );

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <>
      <tr className={`tt-row tt-row--editing${isSelected ? ' selected' : ''}`}>

        {/* Checkbox */}
        {selectMode && (
          <td className="tt-td tt-td-check">
            {tx.id != null && (
              <input
                type="checkbox"
                className="tt-checkbox"
                aria-label={`Seleccionar ${draft.description || draft.merchantName || `transacción ${tx.id}`}`}
                checked={isSelected}
                onChange={() => onToggleSelect?.(tx.id!)}
              />
            )}
          </td>
        )}

        {/* Date */}
        <td
          className={`tt-td tt-td-date tie-editable${activeField === 'date' ? ' tie-cell--active' : ''}`}
          onClick={activeField !== 'date' ? e => openText(e, 'date') : undefined}
        >
          {activeField === 'date' ? (
            <div className="tie-text-edit tie-text-edit--date">
              <input
                ref={textInputRef}
                type="date"
                className="tie-input tie-input--date"
                value={textDraft}
                onChange={e => setTextDraft(e.target.value)}
                onKeyDown={handleTextKey}
                autoFocus
              />
              <button className="tie-btn-confirm" onClick={confirmText} disabled={saving}>✓</button>
              <button className="tie-btn-cancel" onClick={cancelText}><Icon name="close" /></button>
            </div>
          ) : (
            <>
              <span className="tt-date-day">{day}</span>
              <span className="tt-date-rest">{rest}</span>
            </>
          )}
        </td>

        {/* Description */}
        <td
          className={`tt-td tt-td-desc tie-editable${activeField === 'description' ? ' tie-cell--active' : ''}`}
          onClick={activeField !== 'description' ? e => openText(e, 'description') : undefined}
        >
          {activeField === 'description' ? (
            <div className="tie-text-edit tie-text-edit--wide">
              <input
                ref={textInputRef}
                type="text"
                className="tie-input tie-input--wide"
                value={textDraft}
                placeholder="Descripción…"
                onChange={e => setTextDraft(e.target.value)}
                onKeyDown={handleTextKey}
                autoFocus
              />
              <button className="tie-btn-confirm" onClick={confirmText} disabled={saving}>✓</button>
              <button className="tie-btn-cancel" onClick={cancelText}><Icon name="close" /></button>
            </div>
          ) : (
            <div className="tt-desc-wrap">
              {draft.description
                ? <span className="tt-desc-primary">{draft.description}</span>
                : <span className="tie-placeholder">Añadir descripción…</span>}
              <button
                type="button"
                className={`tie-merchant-trigger${activeField === 'merchant' ? ' tie-merchant-trigger--active' : ''}${draft.merchantName ? '' : ' is-empty'}`}
                onClick={e => openPicker(e, 'merchant')}
              >
                {draft.merchantName ? (
                  <>
                    <span className="tie-merchant-trigger-logo">{getMerchantLogo(draft.merchantName)}</span>
                    <span className="tt-desc-merchant">{draft.merchantName}</span>
                  </>
                ) : (
                  <span className="tie-placeholder">+ Merchant</span>
                )}
              </button>
            </div>
          )}
        </td>

        {/* Amount */}
        <td
          className={`tt-td tt-td-amount tie-editable${activeField === 'amount' ? ' tie-cell--active' : ''}`}
          onClick={activeField !== 'amount' ? e => openText(e, 'amount') : undefined}
        >
          {activeField === 'amount' ? (
            <div className="tie-text-edit tie-text-edit--amount">
              <input
                ref={textInputRef}
                type="number"
                className="tie-input tie-input--amount"
                value={textDraft}
                step="0.01"
                onChange={e => setTextDraft(e.target.value)}
                onKeyDown={handleTextKey}
                onFocus={e => e.target.select()}
                autoFocus
              />
              <button className="tie-btn-confirm" onClick={confirmText} disabled={saving}>✓</button>
              <button className="tie-btn-cancel" onClick={cancelText}><Icon name="close" /></button>
            </div>
          ) : (
            <span className={`tt-amount ${isNeg ? 'tt-amount--neg' : 'tt-amount--pos'}`}>
              {typeof draft.amount === 'number' ? fmt(draft.amount) : '—'}
            </span>
          )}
        </td>

        {/* Category */}
        <td
          className={`tt-td tt-td-cat tie-editable${activeField === 'category' ? ' tie-cell--active' : ''}`}
          onClick={e => openPicker(e, 'category')}
        >
          {catCode ? (
            <span
              className="tt-category-badge"
              style={{ background: `${catVisual.color}1c`, color: 'var(--ink)' }}
            >
              <span className="tt-cat-emoji">{catVisual.emoji}</span>
              <span className="tt-cat-name">{catName}</span>
            </span>
          ) : <span className="tie-placeholder">+ Categoría</span>}
        </td>

        {/* Source account */}
        <td
          className={`tt-td tt-td-acc tt-td-source tie-editable${activeField === 'sourceAccount' ? ' tie-cell--active' : ''}`}
          onClick={e => openPicker(e, 'sourceAccount')}
        >
          <span className="tt-mobile-label">Cuenta</span>
          {srcAcc ? (
            <div className="tt-account-cell">
              <BankLogo name={srcAcc.institutionName} />
              <div className="tt-account-info">
                <span className="tt-account-name">{srcAcc.name}</span>
                {srcAcc.institutionName && <span className="tt-account-bank">{srcAcc.institutionName}</span>}
                <span className="tt-account-balance" title="Saldo real reconstruido tras esta transacción">
                  Saldo real: {tx.balanceAfter != null
                    ? tx.balanceAfter.toLocaleString('es-ES', { style: 'currency', currency: srcAcc.currency || tx.currency || 'EUR' })
                    : '—'}
                </span>
              </div>
            </div>
          ) : <span className="tie-placeholder">+ Cuenta</span>}
        </td>

        {/* Destination account (read-only — changing it affects the linked transfer pair) */}
        <td
          className="tt-td tt-td-acc tt-td-destination tie-readonly"
          title="La cuenta destino es de solo lectura en transferencias enlazadas"
        >
          <span className="tt-mobile-label">Destino</span>
          {dstAcc ? (
            <div className="tt-account-cell">
              <BankLogo name={dstAcc.institutionName} />
              <div className="tt-account-info">
                <span className="tt-account-name">{dstAcc.name}</span>
                {dstAcc.institutionName && <span className="tt-account-bank">{dstAcc.institutionName}</span>}
              </div>
            </div>
          ) : <span className="tt-empty-cell">—</span>}
        </td>

        {/* Status */}
        <td
          className={`tt-td tt-td-status tie-editable${activeField === 'status' ? ' tie-cell--active' : ''}`}
          onClick={e => openPicker(e, 'status')}
        >
          {statusCode && statusStyle
            ? <span className="tt-status-badge" style={statusStyle}>{statusCode}</span>
            : <span className="tie-placeholder">+ Estado</span>}
        </td>

        {/* Type */}
        <td
          className={`tt-td tt-td-type tie-editable${activeField === 'type' ? ' tie-cell--active' : ''}`}
          onClick={e => openPicker(e, 'type')}
        >
          <div className="tt-type-wrap">
            {typeName
              ? <span className={typeClass}>{typeName}</span>
              : <span className="tie-placeholder">+ Tipo</span>}
            {draft.linkedTransactionId != null && (
              <span className="tt-linked-badge" title="Transferencia enlazada"><Icon name="link" /></span>
            )}
          </div>
        </td>

        {/* Tags */}
        <td
          className={`tt-td tt-td-tags tie-editable${activeField === 'tags' ? ' tie-cell--active' : ''}`}
          onClick={e => openPicker(e, 'tags')}
        >
          {draftTagIds.length > 0 ? (
            <div className="tt-tags-wrap">
              {draftTagIds.map(id => (
                <span key={id} className="tt-tag">{tagNameMap[id] ?? tagMap[id] ?? `#${id}`}</span>
              ))}
            </div>
          ) : <span className="tie-placeholder">+ Tags</span>}
        </td>

        {/* Actions */}
        <td className="tt-td tt-td-actions">
          <div className="tie-action-btns">
            {saving
              ? <span className="tie-saving-dot" title="Guardando…" />
              : (
                <button className="tie-exit-btn" title="Salir modo edición" aria-label="Salir modo edición" onClick={onExitEdit}>
                  ✓
                </button>
              )
            }
            {tx.id != null && (
              <button className="tt-btn-delete" title="Eliminar transacción" aria-label="Eliminar transacción" onClick={onDelete}>
                <Icon name="trash" />
              </button>
            )}
          </div>
        </td>

      </tr>

      {/* Error row */}
      {error && (
        <tr className="tie-error-tr">
          <td colSpan={selectMode ? 11 : 10} style={{ padding: '0 14px 6px' }}>
            <div className="tie-error-bar">
              <Icon name="alert" /> {error}
              <button onClick={() => setError(null)}><Icon name="close" /></button>
            </div>
          </td>
        </tr>
      )}

      {/* Portaled floating pickers */}
      {activeField === 'category'      && pickerPos && createPortal(renderCategoryPicker(), document.body)}
      {activeField === 'merchant'      && pickerPos && createPortal(renderMerchantPicker(), document.body)}
      {activeField === 'status'        && pickerPos && createPortal(renderStatusPicker(),   document.body)}
      {activeField === 'type'          && pickerPos && createPortal(renderTypePicker(),     document.body)}
      {activeField === 'sourceAccount' && pickerPos && createPortal(renderAccountPicker(),  document.body)}
      {activeField === 'tags'          && pickerPos && createPortal(renderTagPicker(),      document.body)}
    </>
  );
}

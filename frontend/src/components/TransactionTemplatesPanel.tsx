import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { CatalogService, type Account, type TransactionCategory } from '../services/catalogService';
import { deleteTransactionTemplate, fetchTransactionTemplates, saveTransactionTemplate } from '../services/transactionTemplatesService';
import type { CreateTransactionRequest, TransactionTemplate, TransactionTemplateRequest } from '../types/banking';
import { getCategoryVisual } from '../constants/visualConfig';
import { CreateTransactionModal } from './CreateTransactionModal';
import './transaction-templates.css';

type Props = { token: string; onUnauthorized?: (message: string) => void };
type Dialog = { mode: 'create' } | { mode: 'edit' | 'use'; template: TransactionTemplate };

function templateValues(template: TransactionTemplate): Partial<CreateTransactionRequest> {
  return {
    amount: template.amount ?? undefined,
    sourceAccountId: template.sourceAccountId ?? undefined,
    destinationAccountId: template.destinationAccountId ?? undefined,
    categoryId: template.categoryId ?? undefined,
    merchantId: template.merchantId ?? undefined,
    description: template.description ?? undefined,
    tagIds: template.tagIds ?? [],
  };
}

export function TransactionTemplatesPanel({ token, onUnauthorized }: Props) {
  const [templates, setTemplates] = useState<TransactionTemplate[]>([]);
  const [categories, setCategories] = useState<TransactionCategory[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [items, availableCategories, availableAccounts] = await Promise.all([
        fetchTransactionTemplates(token), CatalogService.fetchCategories(token), CatalogService.fetchAccounts(token),
      ]);
      setTemplates(items);
      setCategories(availableCategories);
      setAccounts(availableAccounts);
    } catch (requestError) {
      if (axios.isAxiosError(requestError) && requestError.response?.status === 401) onUnauthorized?.('Sesión expirada');
      else setError('No se pudieron cargar las plantillas.');
    } finally {
      setLoading(false);
    }
  }, [token, onUnauthorized]);

  useEffect(() => { void load(); }, [load]);

  const save = async (request: TransactionTemplateRequest) => {
    const saved = await saveTransactionTemplate(token, request, dialog?.mode === 'edit' ? dialog.template.id : undefined);
    setTemplates(current => [...current.filter(item => item.id !== saved.id), saved].sort((left, right) => left.name.localeCompare(right.name, 'es')));
  };

  const remove = async (template: TransactionTemplate) => {
    if (!window.confirm(`¿Eliminar la plantilla "${template.name}"?`)) return;
    setDeletingId(template.id);
    setError('');
    try {
      await deleteTransactionTemplate(token, template.id);
      setTemplates(current => current.filter(item => item.id !== template.id));
    } catch (requestError) {
      if (axios.isAxiosError(requestError) && requestError.response?.status === 401) onUnauthorized?.('Sesión expirada');
      else setError('No se pudo eliminar la plantilla.');
    } finally {
      setDeletingId(null);
    }
  };

  const categoryById = new Map(categories.map(category => [category.id, category]));
  const parents = categories.filter(category => category.parentId == null).sort((left, right) => left.name.localeCompare(right.name, 'es'));
  const filtered = templates.filter(template => {
    const category = template.categoryId == null ? undefined : categoryById.get(template.categoryId);
    const matchesCategory = categoryFilter === 'all' || (categoryFilter === 'none' ? !category : template.categoryId === Number(categoryFilter) || category?.parentId === Number(categoryFilter));
    return matchesCategory && template.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  });
  const groups = new Map<string, { label: string; code: string; items: TransactionTemplate[] }>();
  for (const template of filtered) {
    const category = template.categoryId == null ? undefined : categoryById.get(template.categoryId);
    const parent = category?.parentId ? categoryById.get(category.parentId) : category;
    const key = parent ? String(parent.id) : 'none';
    if (!groups.has(key)) groups.set(key, { label: parent?.name ?? 'Sin categoría', code: parent?.code ?? '', items: [] });
    groups.get(key)!.items.push(template);
  }

  return <article className="sheet templates-panel">
    <div className="templates-header">
      <h3>Plantillas de transacciones</h3>
      <button type="button" className="btn primary" onClick={() => setDialog({ mode: 'create' })}>+ Nueva plantilla</button>
    </div>
    <div className="templates-toolbar">
      <label>Categoría
        <select value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}>
          <option value="all">Todas las categorías</option>
          <option value="none">Sin categoría</option>
          {parents.map(parent => <optgroup key={parent.id} label={parent.name}>
            <option value={parent.id}>{parent.name}</option>
            {categories.filter(child => child.parentId === parent.id).map(child => <option key={child.id} value={child.id}>{child.name}</option>)}
          </optgroup>)}
        </select>
      </label>
      <label>Buscar
        <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Nombre de la plantilla" />
      </label>
    </div>
    {loading && <p className="state">Cargando plantillas...</p>}
    {error && <p className="state error" role="alert">{error}</p>}
    {!loading && !error && filtered.length === 0 && <p className="state">{templates.length ? 'No hay plantillas para este filtro.' : 'Todavía no hay plantillas.'}</p>}
    {!loading && [...groups.entries()].sort(([, left], [, right]) => left.label.localeCompare(right.label, 'es')).map(([key, group]) => {
      const visual = getCategoryVisual(group.code);
      return <section className="templates-group" key={key} aria-label={group.label}>
        <h4><span className="category-visual-icon" style={{ color: visual.color, background: `${visual.color}22` }} aria-hidden="true">{visual.emoji}</span>{group.label}</h4>
        <div className="templates-list">{group.items.map(template => {
          const category = template.categoryId == null ? undefined : categoryById.get(template.categoryId);
          const account = accounts.find(item => item.id === template.sourceAccountId);
          const mode = template.mode === 'INCOME' ? 'Ingreso' : template.mode === 'TRANSFER' ? 'Transferencia' : 'Gasto';
          return <div className="templates-row" key={template.id}>
            <div className="templates-row-main"><strong>{template.name}</strong><span>{[mode, category?.name, account ? `${account.name}${account.isActive === false ? ' (inactiva)' : ''}` : 'Cuenta al utilizar'].filter(Boolean).join(' · ')}</span></div>
            <strong className="templates-amount">{template.amount == null ? 'Importe al utilizar' : account?.currency
              ? Math.abs(template.amount).toLocaleString('es-ES', { style: 'currency', currency: account.currency })
              : Math.abs(template.amount).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
            <div className="templates-actions">
              <button type="button" className="btn" onClick={() => setDialog({ mode: 'use', template })}>Utilizar</button>
              <button type="button" className="btn secondary" onClick={() => setDialog({ mode: 'edit', template })}>Editar</button>
              <button type="button" className="btn danger" onClick={() => void remove(template)} disabled={deletingId != null}>Eliminar</button>
            </div>
          </div>;
        })}</div>
      </section>;
    })}
    {dialog && <CreateTransactionModal key={dialog.mode === 'create' ? 'new' : `${dialog.mode}-${dialog.template.id}`} accessToken={token}
      title={dialog.mode === 'create' ? 'Nueva plantilla' : dialog.mode === 'edit' ? 'Editar plantilla' : `Usar ${dialog.template.name}`}
      initialValues={dialog.mode === 'create' ? undefined : templateValues(dialog.template)}
      initialMode={dialog.mode === 'create' ? undefined : dialog.template.mode}
      templateEditor={dialog.mode === 'use' ? undefined : { name: dialog.mode === 'edit' ? dialog.template.name : '', onSave: save }}
      onClose={() => setDialog(null)} onSuccess={() => {}} />}
  </article>;
}
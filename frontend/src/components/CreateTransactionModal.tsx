import { useState, useEffect, useRef } from 'react';
import { dispatchFinanceEvent, FINANCE_EVENTS } from '../events/financeEvents';
import axios from 'axios';
import type { CreateTransactionRequest, Transaction, TaxType, TransactionTemplate, TransactionTemplateMode, TransactionTemplateRequest } from '../types/banking';
import { fetchTransactionTemplates } from '../services/transactionTemplatesService';
import { isAccountActive } from '../types/account';
import { CatalogService, Account, Tag, Merchant, TransactionCategory, TransactionType } from '../services/catalogService';
import { getCategoryVisual, getMerchantLogo, getInstitutionLogo, sortCategoryParents } from '../constants/visualConfig';
import { dividendAmounts } from '../utils/dividends';
import { INTEREST_CATEGORY, INTEREST_TAX_TYPE } from '../utils/interest';
import { Icon } from './Icon';
import './CreateTransactionModal.css';

type TransactionModalInitialValues = Partial<CreateTransactionRequest>;

type CreateTransactionModalProps = {
  accessToken: string;
  onClose: () => void;
  onSuccess: (transaction?: Transaction) => void;
  initialValues?: TransactionModalInitialValues;
  title?: string;
  submitLabel?: string;
  hideDestinationAccount?: boolean;
  lockAmount?: boolean;
  lockBookingDate?: boolean;
  lockValueDate?: boolean;
  onSubmitTransaction?: (createdTransaction: Transaction, payload: CreateTransactionRequest) => Promise<void>;
  initialMode?: TransactionTemplateMode;
  templateEditor?: { name: string; onSave: (template: TransactionTemplateRequest) => Promise<void> };
  onManageTemplates?: () => void;
};

const toInputDate = (value?: string) => {
  if (!value) return '';
  return value.includes('T') ? value.slice(0, 10) : value;
};

const localToday = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export function CreateTransactionModal({
  accessToken,
  onClose,
  onSuccess,
  initialValues,
  title,
  submitLabel,
  hideDestinationAccount = false,
  lockAmount = false,
  lockBookingDate = false,
  onSubmitTransaction,
  initialMode,
  templateEditor,
  onManageTemplates,
}: CreateTransactionModalProps) {
  // Form state
  const [isTransfer, setIsTransfer] = useState(initialMode === 'TRANSFER' && !hideDestinationAccount);
  const [amountKind, setAmountKind] = useState<'expense' | 'income'>(initialMode === 'INCOME' || (initialMode == null && initialValues?.amount != null && initialValues.amount > 0) ? 'income' : 'expense');
  const [templateName, setTemplateName] = useState(templateEditor?.name ?? '');
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [templateLoading, setTemplateLoading] = useState(false);
  const [templateError, setTemplateError] = useState('');
  const [templates, setTemplates] = useState<TransactionTemplate[]>([]);
  const [sourceAccountId, setSourceAccountId] = useState<number | undefined>(initialValues?.sourceAccountId);
  const [destinationAccountId, setDestinationAccountId] = useState<number | undefined>(initialValues?.destinationAccountId);
  const [amount, setAmount] = useState<string>(initialValues?.amount != null ? String(Math.abs(initialValues.amount)) : '');
  const [bookingDate, setBookingDate] = useState<string>(toInputDate(initialValues?.bookingDate) || localToday());
  const valueDate = toInputDate(initialValues?.valueDate);
  const [description, setDescription] = useState<string>(initialValues?.description || '');
  const [categoryId, setCategoryId] = useState<number | undefined>(initialValues?.categoryId);
  const categoryEdited = useRef(initialValues?.categoryId != null);
  const descriptionEdited = useRef(Boolean(initialValues?.description));
  const [merchantId, setMerchantId] = useState<number | undefined>(initialValues?.merchantId);
  const [statusId, setStatusId] = useState<number | undefined>();
  const [selectedTags, setSelectedTags] = useState<number[]>(initialValues?.tagIds || []);
  const [showAdditional, setShowAdditional] = useState(Boolean(initialValues?.description || initialValues?.merchantId || initialValues?.tagIds?.length));

  // Catalogs
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<TransactionCategory[]>([]);
  const [types, setTypes] = useState<TransactionType[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [merchants, setMerchants] = useState<Merchant[]>([]);

  // Category picker state
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const categoryPickerRef = useRef<HTMLDivElement>(null);
  const categoryDialogRef = useRef<HTMLDivElement>(null);

  // Account dropdown state
  const [sourceAccountOpen, setSourceAccountOpen] = useState(false);
  const [destinationAccountOpen, setDestinationAccountOpen] = useState(false);
  const [sourceAccountSearch, setSourceAccountSearch] = useState('');
  const [destinationAccountSearch, setDestinationAccountSearch] = useState('');
  const sourceAccountRef = useRef<HTMLDivElement>(null);
  const destinationAccountRef = useRef<HTMLDivElement>(null);

  // Merchant dropdown state
  const [merchantQuery, setMerchantQuery] = useState('');
  const [merchantOpen, setMerchantOpen] = useState(false);
  const [merchantDraft, setMerchantDraft] = useState<{ name: string; categoryId?: number; defaultDescription: string } | null>(null);
  const [creatingMerchant, setCreatingMerchant] = useState(false);
  const merchantRef = useRef<HTMLDivElement>(null);

  // Tag dropdown state
  const [tagQuery, setTagQuery] = useState('');
  const [tagOpen, setTagOpen] = useState(false);
  const tagRef = useRef<HTMLDivElement>(null);

  // Tax withholding state
  const [hasTax, setHasTax] = useState(false);
  const [taxGross, setTaxGross] = useState('');
  const [taxAmount, setTaxAmount] = useState('');
  const [taxTypeId, setTaxTypeId] = useState<number | undefined>();
  const [taxNotes, setTaxNotes] = useState('');
  const [taxTypes, setTaxTypes] = useState<TaxType[]>([]);
  const [taxEdited, setTaxEdited] = useState(false);
  // Rounding state
  const [roundingEnabled, setRoundingEnabled] = useState(false);
  const [roundingAccountId, setRoundingAccountId] = useState<number | undefined>();
  const [roundingAccountOpen, setRoundingAccountOpen] = useState(false);
  const [roundingAccountSearch, setRoundingAccountSearch] = useState('');
  const roundingAccountRef = useRef<HTMLDivElement>(null);
  // Loading states
  const [loading, setLoading] = useState(false);
  const [catalogsLoading, setCatalogsLoading] = useState(true);
  const [formError, setFormError] = useState('');

  // Load catalogs on mount
  useEffect(() => {
    if (!accessToken) return;
    setCatalogsLoading(true);
    Promise.all([
      CatalogService.fetchAccounts(accessToken),
      CatalogService.fetchCategories(accessToken),
      CatalogService.fetchStatuses(accessToken),
      CatalogService.fetchTypes(accessToken),
      CatalogService.fetchTags(accessToken),
      CatalogService.fetchMerchants(accessToken),
      CatalogService.fetchTaxTypes(accessToken),
    ]).then(([accs, cats, stats, typs, tgs, merch, taxTypesData]) => {
      setAccounts(accs.filter(isAccountActive));
      setCategories(cats);
      setTypes(typs);
      setTags(tgs);
      setMerchants(merch);
      setTaxTypes(taxTypesData);
      const initialStatus = initialValues?.statusId;
      if (initialStatus) {
        setStatusId(initialStatus);
      } else {
        const bookedStatus = stats.find(s => s.code === 'BOOKED');
        if (bookedStatus) setStatusId(bookedStatus.id);
      }
    }).catch(() => setFormError('No se pudieron cargar las cuentas y categorías. Cierra la ventana y vuelve a intentarlo.'))
      .finally(() => setCatalogsLoading(false));
  }, [accessToken, initialValues?.statusId]);

  // Close dropdowns/picker on outside click
  useEffect(() => {
    const handle = (e: MouseEvent) => {
      const target = e.target as Node;

      if (merchantRef.current && !merchantRef.current.contains(e.target as Node)) {
        setMerchantOpen(false);
      }
      if (tagRef.current && !tagRef.current.contains(e.target as Node)) {
        setTagOpen(false);
      }
      if (sourceAccountRef.current && !sourceAccountRef.current.contains(e.target as Node)) {
        setSourceAccountOpen(false);
      }
      if (destinationAccountRef.current && !destinationAccountRef.current.contains(e.target as Node)) {
        setDestinationAccountOpen(false);
      }
      if (roundingAccountRef.current && !roundingAccountRef.current.contains(e.target as Node)) {
        setRoundingAccountOpen(false);
      }

      const clickedCategoryTrigger = categoryPickerRef.current?.contains(target);
      const clickedCategoryDialog = categoryDialogRef.current?.contains(target);
      if (!clickedCategoryTrigger && !clickedCategoryDialog) {
        setShowCategoryPicker(false);
      }
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, []);

  useEffect(() => {
    const accountRef = sourceAccountOpen ? sourceAccountRef
      : destinationAccountOpen ? destinationAccountRef
      : roundingAccountOpen ? roundingAccountRef
      : null;
    accountRef?.current?.querySelector('.ctm-account-results')?.scrollIntoView({ block: 'nearest' });
  }, [sourceAccountOpen, destinationAccountOpen, roundingAccountOpen]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (showCategoryPicker) setShowCategoryPicker(false);
      else if (sourceAccountOpen || destinationAccountOpen || roundingAccountOpen || merchantOpen || tagOpen) {
        setSourceAccountOpen(false);
        setDestinationAccountOpen(false);
        setRoundingAccountOpen(false);
        setMerchantOpen(false);
        setTagOpen(false);
      } else if (!loading) onClose();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [showCategoryPicker, sourceAccountOpen, destinationAccountOpen, roundingAccountOpen, merchantOpen, tagOpen, loading, onClose]);

  // Currency from source account
  const selectedSourceAccount = accounts.find(a => a.id === sourceAccountId);
  const selectedDestinationAccount = accounts.find(a => a.id === destinationAccountId);
  const currency = selectedSourceAccount?.currency || initialValues?.currency;
  const transferCurrencyMismatch = Boolean(isTransfer && selectedSourceAccount?.currency && selectedDestinationAccount?.currency
    && selectedSourceAccount.currency.toUpperCase() !== selectedDestinationAccount.currency.toUpperCase());
  const roundingAccount = accounts.find(account => account.id === roundingAccountId);
  const roundingRequired = !isTransfer && roundingEnabled && Number.isFinite(Number(amount)) && Number(amount) > 0
    && Math.round((Math.ceil(Number(amount)) - Number(amount)) * 100) >= 1;
  const roundingCurrencyMismatch = Boolean(roundingRequired && selectedSourceAccount?.currency && roundingAccount?.currency
    && selectedSourceAccount.currency.toUpperCase() !== roundingAccount.currency.toUpperCase());
  const filterAccounts = (query: string, excludedId?: number) => {
    const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const search = normalize(query.trim());
    return accounts.filter(account => account.id !== excludedId &&
      normalize(`${account.name} ${account.institutionName || ''}`).includes(search));
  };

  const renderInstitutionLogo = (institutionName?: string) => {
    const logo = getInstitutionLogo(institutionName || '');
    if (logo.startsWith('/')) {
      return (
        <>
          <img
            src={logo}
            alt={institutionName || 'Banco'}
            onError={e => {
              (e.currentTarget.style.display = 'none');
              const fallback = e.currentTarget.nextElementSibling as HTMLSpanElement | null;
              if (fallback) fallback.style.display = 'inline';
            }}
          />
          <span style={{ display: 'none' }}>🏦</span>
        </>
      );
    }
    return <span>{logo}</span>;
  };

  // ── Category helpers ──────────────────────────────────────────────────────
  const parentCategories = sortCategoryParents(categories.filter(c => !c.parentId));
  const childCategoriesMap = categories.reduce<Record<number, TransactionCategory[]>>((acc, cat) => {
    if (cat.parentId) {
      if (!acc[cat.parentId]) acc[cat.parentId] = [];
      acc[cat.parentId].push(cat);
    }
    return acc;
  }, {});

  const selectedCategory = categories.find(c => c.id === categoryId);
  const selectedCategoryVisual = selectedCategory ? getCategoryVisual(selectedCategory.code || selectedCategory.name) : undefined;
  const internalTransferCategory = categories.find(c => c.name.toLowerCase() === 'internal transfers' || (c.code ?? '').toUpperCase() === 'INT');

  const openTemplatePicker = async () => {
    setTemplatePickerOpen(true);
    setTemplateLoading(true);
    setTemplateError('');
    try {
      setTemplates(await fetchTransactionTemplates(accessToken));
    } catch {
      setTemplateError('No se pudieron cargar las plantillas.');
    } finally {
      setTemplateLoading(false);
    }
  };

  const applyTemplate = (template: TransactionTemplate) => {
    if ((amount || description || categoryId || merchantId || selectedTags.length || destinationAccountId || hasTax || roundingEnabled)
      && !window.confirm('Se sustituirán los datos actuales por los de la plantilla. ¿Continuar?')) return;
    setIsTransfer(template.mode === 'TRANSFER');
    setAmountKind(template.mode === 'INCOME' ? 'income' : 'expense');
    setSourceAccountId(template.sourceAccountId ?? undefined);
    setDestinationAccountId(template.destinationAccountId ?? undefined);
    setAmount(template.amount == null ? '' : String(Math.abs(template.amount)));
    categoryEdited.current = template.categoryId != null;
    descriptionEdited.current = Boolean(template.description);
    setCategoryId(template.categoryId ?? undefined);
    setDescription(template.description ?? '');
    setMerchantId(template.merchantId ?? undefined);
    setSelectedTags(template.tagIds ?? []);
    setShowAdditional(Boolean(template.description || template.merchantId || template.tagIds?.length));
    setHasTax(false);
    setTaxEdited(false);
    setRoundingEnabled(false);
    setRoundingAccountId(undefined);
    setMerchantDraft(null);
    setFormError('');
    setTemplatePickerOpen(false);
  };

  const groupedTemplates = templates.reduce<Record<string, TransactionTemplate[]>>((groups, template) => {
    const category = categories.find(item => item.id === template.categoryId);
    const parent = category?.parentId ? categories.find(item => item.id === category.parentId) : category;
    const label = parent?.name || 'Sin categoría';
    (groups[label] ??= []).push(template);
    return groups;
  }, {});

  useEffect(() => {
    if (merchantId == null) return;
    const merchant = merchants.find(item => item.id === merchantId);
    if (!merchant) return;
    if (!categoryEdited.current) setCategoryId(merchant.categoryId ?? undefined);
    if (!descriptionEdited.current) setDescription(merchant.defaultDescription ?? '');
  }, [merchantId, merchants]);

  // Interest gets its 19 % of tax filled in, unless the tax is changed by hand
  const interestTaxTypeId = taxTypes.find(item => item.code === INTEREST_TAX_TYPE)?.id;
  const isTaxedInterest = !templateEditor && !isTransfer && amountKind === 'income' && Number(amount) > 0
    && categories.find(item => item.id === categoryId)?.code === INTEREST_CATEGORY && interestTaxTypeId != null;
  useEffect(() => {
    if (taxEdited) return;
    const { gross, withholding } = dividendAmounts(Number(amount), true);
    setHasTax(isTaxedInterest);
    setTaxGross(isTaxedInterest ? String(gross) : '');
    setTaxAmount(isTaxedInterest ? String(withholding) : '');
    setTaxTypeId(isTaxedInterest ? interestTaxTypeId : undefined);
  }, [taxEdited, isTaxedInterest, amount, interestTaxTypeId]);

  const filteredParents = parentCategories.filter(p => {
    if (!categorySearch.trim()) return true;
    const q = categorySearch.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      (childCategoriesMap[p.id] || []).some(c => c.name.toLowerCase().includes(q))
    );
  });

  const getVisibleChildren = (parentId: number): TransactionCategory[] => {
    const children = childCategoriesMap[parentId] || [];
    if (!categorySearch.trim()) return children;
    const q = categorySearch.toLowerCase();
    return children.filter(c => c.name.toLowerCase().includes(q));
  };

  const pickCategory = (id: number | undefined) => {
    categoryEdited.current = true;
    setCategoryId(id);
    setShowCategoryPicker(false);
    setCategorySearch('');
  };

  // ── Merchant helpers ──────────────────────────────────────────────────────
  const selectedMerchant = merchants.find(m => m.id === merchantId);

  const filteredMerchants = merchantQuery.trim()
    ? merchants.filter(m => m.name.toLowerCase().includes(merchantQuery.toLowerCase()))
    : merchants;

  const handleCreateMerchant = async () => {
    if (!merchantDraft?.name.trim() || creatingMerchant) return;

    try {
      setCreatingMerchant(true);
      setFormError('');
      const created = await CatalogService.createMerchant(accessToken, merchantDraft.name.trim(), {
        categoryId: merchantDraft.categoryId,
        defaultDescription: merchantDraft.defaultDescription.trim() || undefined,
      });
      setMerchants(prev => [...prev, created]);
      setMerchantId(created.id);
      setMerchantDraft(null);
      setMerchantQuery('');
      setMerchantOpen(false);
    } catch (err) {
      console.error('Error creating merchant:', err);
      const message = axios.isAxiosError(err)
        ? (err.response?.data?.message || err.response?.data?.error || err.message)
        : 'No se pudo crear el comerciante';
      setFormError(`No se pudo crear el comerciante: ${message}`);
    } finally {
      setCreatingMerchant(false);
    }
  };

  // ── Tag helpers ───────────────────────────────────────────────────────────
  const filteredTags = tagQuery.trim()
    ? tags.filter(t => t.name.toLowerCase().includes(tagQuery.toLowerCase()))
    : tags;

  const toggleTag = (tagId: number) => {
    setSelectedTags(prev =>
      prev.includes(tagId) ? prev.filter(id => id !== tagId) : [...prev, tagId]
    );
  };

  const handleCreateTag = async (name: string) => {
    const cleanName = name.trim();
    if (!cleanName) return;

    try {
      const created = await CatalogService.createTag(accessToken, cleanName);
      setTags(prev => [...prev, created]);
      setSelectedTags(prev => [...prev, created.id]);
      setTagQuery('');
    } catch (err) {
      console.error('Error creating tag:', err);
      const message = axios.isAxiosError(err)
        ? (err.response?.data?.message || err.response?.data?.error || err.message)
        : 'No se pudo crear la etiqueta';
      alert(`Error al crear etiqueta: ${message}`);
    }
  };

  // ── Submit ────────────────────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (templateEditor) {
      if (!templateName.trim() || creatingMerchant || (!isTransfer && merchantDraft) || (amount && (!Number.isFinite(Number(amount)) || Number(amount) <= 0)) || transferCurrencyMismatch) return;
      setLoading(true);
      setFormError('');
      try {
        const signedAmount = amount ? (isTransfer || amountKind === 'expense' ? -Number(amount) : Number(amount)) : null;
        await templateEditor.onSave({ name: templateName.trim(), mode: isTransfer ? 'TRANSFER' : amountKind === 'income' ? 'INCOME' : 'EXPENSE',
          amount: signedAmount, sourceAccountId, destinationAccountId: isTransfer ? destinationAccountId : undefined,
          categoryId: isTransfer ? undefined : categoryId, merchantId: isTransfer ? undefined : merchantId,
          description: isTransfer ? undefined : description.trim() || undefined, tagIds: isTransfer ? [] : selectedTags });
        onClose();
      } catch (error) {
        const message = axios.isAxiosError(error) ? error.response?.data?.message || error.message : 'Error desconocido';
        setFormError(`No se pudo guardar la plantilla: ${message}`);
      } finally {
        setLoading(false);
      }
      return;
    }
    if (!sourceAccountId || !selectedSourceAccount || !amount || !bookingDate || (!isTransfer && merchantDraft) || creatingMerchant || !Number.isFinite(Number(amount)) || Number(amount) <= 0) return;
    if (isTransfer && (!destinationAccountId || !selectedDestinationAccount || destinationAccountId === sourceAccountId || !internalTransferCategory || transferCurrencyMismatch)) return;
    if (roundingRequired && (!roundingAccountId || roundingCurrencyMismatch)) return;

    setLoading(true);
    setFormError('');
    try {
      const amountNum = isTransfer || amountKind === 'expense' ? -Math.abs(parseFloat(amount)) : Math.abs(parseFloat(amount));

      let typeId: number | undefined;
      if (isTransfer) {
        typeId = types.find(t => t.name.toLowerCase().includes('transfer'))?.id;
      } else if (amountNum > 0) {
        typeId = types.find(t => t.name.toLowerCase().includes('income') || t.name.toLowerCase().includes('ingreso'))?.id;
      } else {
        typeId = types.find(t => t.name.toLowerCase().includes('expense') || t.name.toLowerCase().includes('gasto'))?.id;
      }

      const transaction: CreateTransactionRequest = {
        sourceAccountId,
        destinationAccountId: isTransfer ? destinationAccountId : undefined,
        amount: amountNum,
        bookingDate: `${bookingDate}T00:00:00`,
        valueDate: `${(isTransfer ? bookingDate : valueDate || bookingDate)}T00:00:00`,
        currency,
        description: isTransfer ? 'Transferencia Interna' : description || undefined,
        merchantId: isTransfer ? undefined : merchantId,
        categoryId: isTransfer ? internalTransferCategory?.id : categoryId,
        tagIds: !isTransfer && selectedTags.length > 0 ? selectedTags : undefined,
        statusId,
        typeId,
      };

      const { createTransaction } = await import('../services/transactionsService');
      const createdTransaction = await createTransaction(accessToken, transaction);

      // Save tax withholding if enabled
      if (!isTransfer && hasTax && createdTransaction.id && taxGross && taxAmount && taxTypeId) {
        await CatalogService.saveTransactionTax(accessToken, createdTransaction.id, {
          grossAmount: parseFloat(taxGross),
          taxAmount: parseFloat(taxAmount),
          taxTypeId,
          notes: taxNotes || undefined,
        });
      }

      // Rounding transfer
      if (!isTransfer && roundingEnabled && roundingAccountId) {
        const absAmount = Math.abs(amountNum);
        const roundUp = parseFloat((Math.ceil(absAmount) - absAmount).toFixed(2));
        if (roundUp >= 0.01) {
          const transferTypeId = types.find(t => t.name.toLowerCase().includes('transfer') || t.name.toLowerCase().includes('transferencia'))?.id;
          const internalTransferCategoryId = categories.find(c => c.name.toLowerCase() === 'internal transfers' || (c.code ?? '').toUpperCase() === 'INT')?.id;
          await (await import('../services/transactionsService')).createTransaction(accessToken, {
            sourceAccountId,
            destinationAccountId: roundingAccountId,
            amount: -roundUp,
            bookingDate: `${bookingDate}T00:00:00`,
            currency,
            typeId: transferTypeId,
            categoryId: internalTransferCategoryId,
            description: 'Redondeo automático',
          });
        }
      }

      if (onSubmitTransaction) {
        await onSubmitTransaction(createdTransaction, transaction);
      }
      dispatchFinanceEvent(FINANCE_EVENTS.TRANSACTIONS_UPDATED);
      onSuccess(createdTransaction);
      onClose();
    } catch (error) {
      console.error('Error creating transaction:', error);
      const message = axios.isAxiosError(error)
        ? (error.response?.data?.message || error.response?.data?.error || error.message)
        : 'Error desconocido';
      setFormError(`No se pudo crear la transacción: ${message}`);
    } finally {
      setLoading(false);
    }
  };

  const recalculateTaxFromNet = (netValue: string) => {
    const net = parseFloat(netValue);
    const gross = parseFloat(taxGross);
    const tax = parseFloat(taxAmount);

    if (isNaN(net)) return;

    if (!isNaN(gross) && (taxAmount.trim() === '' || isNaN(tax))) {
      setTaxAmount((gross - net).toFixed(2));
      return;
    }

    if (!isNaN(tax) && (taxGross.trim() === '' || isNaN(gross))) {
      setTaxGross((net + tax).toFixed(2));
    }
  };

  const handleTaxFieldChange = (field: 'gross' | 'tax', value: string) => {
    setTaxEdited(true);
    const net = parseFloat(amount);
    const gross = field === 'gross' ? parseFloat(value) : parseFloat(taxGross);
    const tax = field === 'tax' ? parseFloat(value) : parseFloat(taxAmount);

    if (field === 'gross') {
      setTaxGross(value);
      if (!isNaN(gross) && !isNaN(net)) {
        setTaxAmount((gross - net).toFixed(2));
      }
      return;
    }

    setTaxAmount(value);
    if (!isNaN(tax) && !isNaN(net)) {
      setTaxGross((net + tax).toFixed(2));
    }
  };

  // ── Loading screen ────────────────────────────────────────────────────────
  if (catalogsLoading) {
    return (
      <div className="transaction-modal-backdrop" onClick={onClose}>
        <div className="transaction-modal" onClick={e => e.stopPropagation()}>
          <div className="transaction-modal-header">
            <h2>Cargando...</h2>
          </div>
        </div>
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="transaction-modal-backdrop" onClick={() => { if (!loading) onClose(); }}>
      <div className="transaction-modal" role="dialog" aria-modal="true" aria-labelledby="transaction-modal-title" onClick={e => e.stopPropagation()}>
        <div className="transaction-modal-header">
          <h2 id="transaction-modal-title">{title || (templateEditor ? 'Nueva plantilla' : 'Nueva transacción')}</h2>
          <button type="button" className="ctm-close" aria-label="Cerrar" onClick={onClose} disabled={loading}><Icon name="close" /></button>
        </div>

        <form onSubmit={handleSubmit} onInvalidCapture={event => {
          const invalidField = event.target as HTMLElement;
          if (invalidField.closest('.ctm-additional-fields')) {
            setShowAdditional(true);
            requestAnimationFrame(() => invalidField.focus());
          }
        }}>
          <div className="transaction-modal-body">
              <div className="ctm-mode-switch" role="group" aria-label="Tipo de transacción">
                <button type="button" className={!isTransfer && amountKind === 'expense' ? 'active' : ''} aria-pressed={!isTransfer && amountKind === 'expense'} disabled={lockAmount || creatingMerchant} onClick={() => { setIsTransfer(false); setAmountKind('expense'); }}>Gasto</button>
                <button type="button" className={!isTransfer && amountKind === 'income' ? 'active' : ''} aria-pressed={!isTransfer && amountKind === 'income'} disabled={lockAmount || creatingMerchant} onClick={() => { setIsTransfer(false); setAmountKind('income'); }}>Ingreso</button>
                {!hideDestinationAccount && <button type="button" className={isTransfer ? 'active' : ''} aria-pressed={isTransfer} disabled={lockAmount || creatingMerchant} onClick={() => {
                  setIsTransfer(true);
                  if (destinationAccountId === sourceAccountId) setDestinationAccountId(undefined);
                }}>Transferencia</button>}
              </div>
            {!templateEditor && !hideDestinationAccount && <div className="ctm-template-picker">
              <button type="button" className="ctm-template-trigger" aria-expanded={templatePickerOpen} onClick={() => templatePickerOpen ? setTemplatePickerOpen(false) : void openTemplatePicker()}>Cargar plantilla</button>
              {templatePickerOpen && <div className="ctm-template-options">
                {templateLoading ? <span>Cargando plantillas...</span> : templateError ? <><span role="alert">{templateError}</span><button type="button" onClick={() => void openTemplatePicker()}>Reintentar</button></> : templates.length === 0
                  ? <span>No hay plantillas guardadas.</span>
                  : <label>Plantilla
                    <select className="form-input" value="" onChange={event => { const selected = templates.find(item => item.id === Number(event.target.value)); if (selected) applyTemplate(selected); }}>
                      <option value="">Seleccionar plantilla...</option>
                      {Object.entries(groupedTemplates).sort(([left], [right]) => left.localeCompare(right, 'es')).map(([group, entries]) => <optgroup key={group} label={group}>{entries.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>)}
                    </select>
                  </label>}
                {onManageTemplates && <button type="button" className="ctm-template-manage" onClick={() => {
                  if ((sourceAccountId || amount || description || categoryId || merchantId || selectedTags.length || destinationAccountId || hasTax || roundingEnabled || merchantDraft)
                    && !window.confirm('Se descartarán los datos de esta transacción. ¿Continuar?')) return;
                  onManageTemplates();
                }}>Gestionar plantillas</button>}
              </div>}
            </div>}
            <div className="form-grid">

              {templateEditor && <div className="form-group ctm-template-name">
                <label htmlFor="templateName" className="form-label">Nombre de la plantilla <span className="required">*</span></label>
                <input id="templateName" className="form-input" value={templateName} maxLength={120} required onChange={event => setTemplateName(event.target.value)} placeholder="Ej. Alquiler" />
              </div>}

              {/* Accounts */}
              <div className="form-group ctm-source-field">
                <label htmlFor="sourceAccount" className="form-label">
                  Cuenta Origen {!templateEditor && <span className="required">*</span>}
                </label>
                <div className="searchable-dropdown" ref={sourceAccountRef}>
                  <button
                    id="sourceAccount"
                    type="button"
                    className={'form-input account-select-trigger' + (sourceAccountOpen ? ' active' : '')}
                    aria-expanded={sourceAccountOpen}
                    onClick={() => { setSourceAccountSearch(''); setSourceAccountOpen(v => !v); }}
                  >
                    {selectedSourceAccount ? (
                      <span className="account-option">
                        <span className="account-logo">{renderInstitutionLogo(selectedSourceAccount.institutionName)}</span>
                        <span className="account-info">
                          <span className="account-name">{selectedSourceAccount.name}</span>
                          <span className="account-bank">{selectedSourceAccount.institutionName || 'Sin banco'}</span>
                        </span>
                      </span>
                    ) : (
                      <span className="category-trigger-placeholder">{sourceAccountId ? 'Cuenta no disponible' : templateEditor ? 'Sin cuenta predeterminada' : 'Selecciona la cuenta origen'}</span>
                    )}
                    <span className="category-trigger-arrow"><Icon name={sourceAccountOpen ? 'chevron-up' : 'chevron-down'} /></span>
                  </button>

                  {sourceAccountOpen && (
                    <div className="dropdown-results ctm-account-results">
                      <input className="ctm-account-search" type="search" placeholder="Buscar cuenta o banco..." aria-label="Buscar cuenta de origen" value={sourceAccountSearch} onChange={e => setSourceAccountSearch(e.target.value)} autoFocus />
                      {templateEditor && <button type="button" className="dropdown-item" onClick={() => { setSourceAccountId(undefined); setSourceAccountOpen(false); }}>Sin cuenta predeterminada</button>}
                      {filterAccounts(sourceAccountSearch).map(acc => (
                        <button
                          type="button"
                          key={acc.id}
                          className={'dropdown-item' + (sourceAccountId === acc.id ? ' selected' : '')}
                          onClick={() => { setSourceAccountId(acc.id); if (isTransfer && destinationAccountId === acc.id) setDestinationAccountId(undefined); if (roundingAccountId === acc.id) setRoundingAccountId(undefined); setSourceAccountOpen(false); }}
                        >
                          <span className="account-logo">{renderInstitutionLogo(acc.institutionName)}</span>
                          <span className="account-info">
                            <span className="account-name">{acc.name}</span>
                            <span className="account-bank">{acc.institutionName || 'Sin banco'}</span>
                          </span>
                        </button>
                      ))}
                      {filterAccounts(sourceAccountSearch).length === 0 && <div className="dropdown-no-results">No hay cuentas que coincidan</div>}
                    </div>
                  )}
                </div>
              </div>

              {isTransfer && !hideDestinationAccount && (
                <div className="form-group ctm-destination-field">
                  <label htmlFor="destinationAccount" className="form-label">Cuenta Destino {!templateEditor && <span className="required">*</span>}</label>
                  <div className="searchable-dropdown" ref={destinationAccountRef}>
                    <button
                      id="destinationAccount"
                      type="button"
                      className={'form-input account-select-trigger' + (destinationAccountOpen ? ' active' : '')}
                      aria-expanded={destinationAccountOpen}
                      onClick={() => { setDestinationAccountSearch(''); setDestinationAccountOpen(v => !v); }}
                    >
                      {selectedDestinationAccount ? (
                        <span className="account-option">
                          <span className="account-logo">{renderInstitutionLogo(selectedDestinationAccount.institutionName)}</span>
                          <span className="account-info">
                            <span className="account-name">{selectedDestinationAccount.name}</span>
                            <span className="account-bank">{selectedDestinationAccount.institutionName || 'Sin banco'}</span>
                          </span>
                        </span>
                      ) : (
                        <span className="category-trigger-placeholder">{destinationAccountId ? 'Cuenta no disponible' : templateEditor ? 'Sin cuenta predeterminada' : 'Selecciona la cuenta destino'}</span>
                      )}
                      <span className="category-trigger-arrow"><Icon name={destinationAccountOpen ? 'chevron-up' : 'chevron-down'} /></span>
                    </button>

                    {destinationAccountOpen && (
                      <div className="dropdown-results ctm-account-results">
                        <input className="ctm-account-search" type="search" placeholder="Buscar cuenta o banco..." aria-label="Buscar cuenta de destino" value={destinationAccountSearch} onChange={e => setDestinationAccountSearch(e.target.value)} autoFocus />
                        {templateEditor && <button type="button" className="dropdown-item" onClick={() => { setDestinationAccountId(undefined); setDestinationAccountOpen(false); }}>Sin cuenta predeterminada</button>}
                        {filterAccounts(destinationAccountSearch, sourceAccountId).map(acc => (
                          <button
                            type="button"
                            key={acc.id}
                            className={'dropdown-item' + (destinationAccountId === acc.id ? ' selected' : '')}
                            onClick={() => { setDestinationAccountId(acc.id); setDestinationAccountOpen(false); }}
                          >
                            <span className="account-logo">{renderInstitutionLogo(acc.institutionName)}</span>
                            <span className="account-info">
                              <span className="account-name">{acc.name}</span>
                              <span className="account-bank">{acc.institutionName || 'Sin banco'}</span>
                            </span>
                          </button>
                        ))}
                        {filterAccounts(destinationAccountSearch, sourceAccountId).length === 0 && <div className="dropdown-no-results">No hay cuentas que coincidan</div>}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Amount + Status */}
              <div className="form-group ctm-amount-field">
                <label htmlFor="amount" className="form-label">
                  Cantidad {!templateEditor && <span className="required">*</span>}
                </label>
                <input
                  id="amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  inputMode="decimal"
                  className="form-input"
                  value={amount}
                  onChange={e => {
                    const value = e.target.value;
                    setAmount(value);
                    if (hasTax) recalculateTaxFromNet(value);
                  }}
                  placeholder="100.00"
                  required={!templateEditor}
                  disabled={lockAmount}
                />
                {currency && <span className="currency-badge">{currency}</span>}
              </div>

              {/* Dates */}
              {!templateEditor && <div className="form-group ctm-date-field">
                <label htmlFor="bookingDate" className="form-label">
                  {isTransfer ? 'Fecha' : 'Fecha de Reserva'} <span className="required">*</span>
                </label>
                <input
                  id="bookingDate"
                  type="date"
                  className="form-input"
                  value={bookingDate}
                  onChange={e => setBookingDate(e.target.value)}
                  required
                  disabled={lockBookingDate}
                />
              </div>}

              {!isTransfer && <>
              {/* Category Picker */}
              <div className="form-group" ref={categoryPickerRef}>
                <label className="form-label">Categoría</label>

                <button
                  type="button"
                  className={'category-trigger' + (showCategoryPicker ? ' active' : '')}
                  aria-label="Categoría"
                  aria-expanded={showCategoryPicker}
                  onClick={() => { setShowCategoryPicker(v => !v); setCategorySearch(''); }}
                >
                  {selectedCategory ? (
                    <span className="category-trigger-value">
                      {selectedCategoryVisual && <span className="category-visual-icon" style={{ color: selectedCategoryVisual.color, background: `${selectedCategoryVisual.color}22` }} aria-hidden="true">{selectedCategoryVisual.emoji}</span>}
                      <span>
                        {selectedCategory.parentName
                          ? selectedCategory.parentName + ' › ' + selectedCategory.name
                          : selectedCategory.name}
                      </span>
                    </span>
                  ) : (
                    <span className="category-trigger-placeholder">Seleccionar categoría...</span>
                  )}
                  <span className="category-trigger-arrow"><Icon name={showCategoryPicker ? 'chevron-up' : 'chevron-down'} /></span>
                </button>
              </div>

              {/* Category picker floating dialog */}
              {showCategoryPicker && (
                <div
                  className="category-picker-overlay"
                  onClick={() => setShowCategoryPicker(false)}
                >
                  <div
                    ref={categoryDialogRef}
                    className="category-picker-dialog"
                    onClick={e => e.stopPropagation()}
                  >
                    <div className="category-picker-header">
                      <span>Seleccionar categoría</span>
                      <button
                        type="button"
                        className="category-picker-close"
                        aria-label="Cerrar categorías"
                        onClick={() => setShowCategoryPicker(false)}
                      >
                        <Icon name="close" />
                      </button>
                    </div>

                    <div className="category-picker-search-bar">
                      <span className="category-search-icon"><Icon name="search" /></span>
                      <input
                        className="category-search-input"
                        placeholder="Filtrar categorías..."
                        value={categorySearch}
                        onChange={e => setCategorySearch(e.target.value)}
                        autoFocus
                      />
                      {categorySearch && (
                        <button type="button" className="category-search-clear" onClick={() => setCategorySearch('')}><Icon name="close" /></button>
                      )}
                    </div>

                    <div className="category-picker-list">
                      <button
                        type="button"
                        className={'category-none-item' + (!categoryId ? ' selected' : '')}
                        onClick={() => pickCategory(undefined)}
                      >
                        Sin categoría
                      </button>

                      <div className="category-picker-grid">
                        {filteredParents.map(parent => {
                          const pv = getCategoryVisual(parent.code || parent.name);
                          const children = getVisibleChildren(parent.id);
                          const totalChildren = (childCategoriesMap[parent.id] || []).length;
                          return (
                            <div key={parent.id} className="category-group">
                              <button
                                type="button"
                                className={'category-parent-row' + (categoryId === parent.id ? ' selected' : '')}
                                onClick={() => pickCategory(parent.id)}
                              >
                                <span className="cat-emoji" style={{ color: pv.color, background: `${pv.color}22`, borderRadius: 4 }} aria-hidden="true">{pv.emoji}</span>
                                <span className="cat-name">{parent.name}</span>
                                {totalChildren > 0 && (
                                  <span className="cat-count">{totalChildren}</span>
                                )}
                              </button>
                              {children.map(child => {
                                const cv = getCategoryVisual(child.code || child.name);
                                return (
                                  <button
                                    type="button"
                                    key={child.id}
                                    className={'category-child-row' + (categoryId === child.id ? ' selected' : '')}
                                    onClick={() => pickCategory(child.id)}
                                  >
                                    <span className="cat-emoji" style={{ color: cv.color, background: `${cv.color}22`, borderRadius: 4 }} aria-hidden="true">{cv.emoji}</span>
                                    <span className="cat-name">{child.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>

                      {filteredParents.length === 0 && (
                        <div className="category-no-results">
                          Sin resultados para "{categorySearch}"
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <button type="button" className="ctm-additional-toggle" aria-expanded={showAdditional} aria-controls="transaction-additional-fields" onClick={() => setShowAdditional(open => !open)}>
                <span>Más detalles</span><span aria-hidden="true">{showAdditional ? '−' : '+'}</span>
              </button>
              <div id="transaction-additional-fields" className={`ctm-additional-fields${showAdditional ? ' is-open' : ''}`}>
              {/* Merchant live search */}
              <div className="form-group">
                <label htmlFor="transaction-merchant" className="form-label">Comerciante</label>
                <div className="searchable-dropdown" ref={merchantRef}>
                  {selectedMerchant ? (
                    <div className="selected-chip">
                      <span className="chip-emoji">{getMerchantLogo(selectedMerchant.name)}</span>
                      <span className="chip-label">{selectedMerchant.name}</span>
                      <button
                        type="button"
                        className="chip-clear"
                        aria-label="Quitar comerciante"
                        onClick={() => {
                          setMerchantId(undefined);
                          if (!categoryEdited.current) setCategoryId(undefined);
                          if (!descriptionEdited.current) setDescription('');
                        }}
                      >
                        <Icon name="close" />
                      </button>
                    </div>
                  ) : (
                    <input
                      id="transaction-merchant"
                      type="text"
                      className="form-input"
                      placeholder="Buscar comerciante..."
                      value={merchantQuery}
                      onChange={e => { setMerchantQuery(e.target.value); setMerchantOpen(true); }}
                      onFocus={() => setMerchantOpen(true)}
                    />
                  )}

                  {merchantOpen && !selectedMerchant && (
                    <div className="dropdown-results">
                      {filteredMerchants.slice(0, 25).map(m => (
                        <button
                          type="button"
                          key={m.id}
                          className="dropdown-item"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => { setMerchantId(m.id); setMerchantOpen(false); setMerchantQuery(''); }}
                        >
                          <span className="merchant-logo">{getMerchantLogo(m.name)}</span>
                          <span>{m.name}</span>
                        </button>
                      ))}
                      {merchantQuery.trim() && filteredMerchants.length === 0 && (
                        <>
                          <div className="dropdown-no-results">Sin resultados para "{merchantQuery}"</div>
                          <button
                            type="button"
                            className="dropdown-item create-new"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => { setMerchantDraft({ name: merchantQuery.trim(), categoryId, defaultDescription: description }); setMerchantOpen(false); }}
                          >
                            <Icon name="plus" /> Crear "{merchantQuery.trim()}"
                          </button>
                        </>
                      )}
                      {!merchantQuery.trim() && merchants.length === 0 && (
                        <div className="dropdown-no-results">No hay comerciantes aun</div>
                      )}
                    </div>
                  )}
                </div>
                {merchantDraft && <div className="ctm-merchant-draft">
                  <strong>Nuevo comerciante: {merchantDraft.name}</strong>
                  <label>Categoría por defecto
                    <select className="form-input" value={merchantDraft.categoryId ?? ''} onChange={event => setMerchantDraft(current => current && { ...current, categoryId: Number(event.target.value) || undefined })}>
                      <option value="">Sin categoría</option>
                      {parentCategories.map(parent => <optgroup key={parent.id} label={parent.name}>
                        <option value={parent.id}>{parent.name}</option>
                        {(childCategoriesMap[parent.id] ?? []).map(child => <option key={child.id} value={child.id}>{child.name}</option>)}
                      </optgroup>)}
                    </select>
                  </label>
                  <label>Descripción por defecto
                    <input className="form-input" value={merchantDraft.defaultDescription} onChange={event => setMerchantDraft(current => current && { ...current, defaultDescription: event.target.value })} />
                  </label>
                  <div className="ctm-merchant-draft-actions">
                    <button type="button" className="btn btn-secondary" disabled={creatingMerchant} onClick={() => setMerchantDraft(null)}>Cancelar</button>
                    <button type="button" className="btn btn-primary" disabled={creatingMerchant} onClick={() => { void handleCreateMerchant(); }}>{creatingMerchant ? 'Creando...' : 'Crear comerciante'}</button>
                  </div>
                </div>}
              </div>

              {/* Tags live search + multi-select */}
              <div className="form-group">
                <label htmlFor="transaction-tags" className="form-label">Etiquetas</label>
                <div className="searchable-dropdown" ref={tagRef}>
                  <input
                    id="transaction-tags"
                    type="text"
                    className="form-input"
                    placeholder="Buscar o añadir etiquetas..."
                    value={tagQuery}
                    onChange={e => { setTagQuery(e.target.value); setTagOpen(true); }}
                    onFocus={() => setTagOpen(true)}
                  />

                  {tagOpen && (
                    <div className="dropdown-results">
                      {filteredTags.slice(0, 25).map(tag => (
                        <button
                          type="button"
                          key={tag.id}
                          className={'dropdown-item' + (selectedTags.includes(tag.id) ? ' selected' : '')}
                          aria-pressed={selectedTags.includes(tag.id)}
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => { toggleTag(tag.id); setTagQuery(''); }}
                        >
                          <span><Icon name="tag" /></span>
                          <span>{tag.name}</span>
                          {selectedTags.includes(tag.id) && <span className="item-check">✓</span>}
                        </button>
                      ))}
                      {tagQuery.trim() && filteredTags.length === 0 && (
                        <>
                          <div className="dropdown-no-results">Sin resultados para "{tagQuery}"</div>
                          <button
                            type="button"
                            className="dropdown-item create-new"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => handleCreateTag(tagQuery.trim())}
                          >
                            <Icon name="plus" /> Crear "{tagQuery.trim()}"
                          </button>
                        </>
                      )}
                      {!tagQuery.trim() && tags.length === 0 && (
                        <div className="dropdown-no-results">No hay etiquetas aun</div>
                      )}
                    </div>
                  )}
                </div>

                {selectedTags.length > 0 && (
                  <div className="tag-pills">
                    {selectedTags.map(tagId => {
                      const tag = tags.find(t => t.id === tagId);
                      return tag ? (
                        <button type="button" key={tagId} className="tag-pill" aria-label={`Quitar etiqueta ${tag.name}`} onClick={() => toggleTag(tagId)}>
                          {tag.name}
                          <span className="tag-pill-remove"><Icon name="close" /></span>
                        </button>
                      ) : null;
                    })}
                  </div>
                )}
              </div>

              {/* Description */}
              <div className="form-group full-width">
                <label htmlFor="description" className="form-label">Descripción</label>
                <textarea
                  id="description"
                  className="form-input form-textarea"
                  value={description}
                  onChange={e => { descriptionEdited.current = true; setDescription(e.target.value); }}
                  placeholder="Añade una nota sobre esta transacción..."
                  rows={3}
                />
              </div>

              {!templateEditor && <div className="ctm-options">
              {/* Tax withholding section — inline toggle row */}
              <div className="form-group full-width ctm-toggle-row">
                <label className="form-label tax-toggle-label">
                  <input
                    type="checkbox"
                    checked={hasTax}
                    onChange={e => { setTaxEdited(true); setHasTax(e.target.checked); }}
                    className="tax-toggle-checkbox"
                  />
                  Tiene retención fiscal
                </label>

                {hasTax && (
                  <div className="ctm-toggle-panel ctm-tax-panel">
                    <div className="ctm-tax-grid">
                      <div className="form-group">
                        <label htmlFor="taxGross" className="form-label">
                          Importe bruto <span className="required">*</span>
                        </label>
                        <input
                          id="taxGross"
                          type="number"
                          step="0.01"
                          className="form-input"
                          value={taxGross}
                          onChange={e => handleTaxFieldChange('gross', e.target.value)}
                          placeholder="120.00"
                          required={hasTax}
                        />
                        {currency && <span className="currency-badge">{currency}</span>}
                        <small className="form-hint">Importe antes de aplicar la retención</small>
                      </div>

                      <div className="form-group">
                        <label htmlFor="taxAmount" className="form-label">
                          Retención <span className="required">*</span>
                        </label>
                        <input
                          id="taxAmount"
                          type="number"
                          step="0.01"
                          className="form-input"
                          value={taxAmount}
                          onChange={e => handleTaxFieldChange('tax', e.target.value)}
                          placeholder="23.40"
                          required={hasTax}
                        />
                        {currency && <span className="currency-badge">{currency}</span>}
                        <small className="form-hint">Se calcula desde bruto y cantidad (neto)</small>
                      </div>

                      <div className="form-group">
                        <label htmlFor="taxType" className="form-label">
                          Tipo de retención <span className="required">*</span>
                        </label>
                        <select
                          id="taxType"
                          className="form-input"
                          value={taxTypeId || ''}
                          onChange={e => { setTaxEdited(true); setTaxTypeId(Number(e.target.value) || undefined); }}
                          required={hasTax}
                        >
                          <option value="">Seleccionar tipo...</option>
                          {taxTypes.map(tt => (
                            <option key={tt.id} value={tt.id}>{tt.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="form-group">
                        <label htmlFor="taxNotes" className="form-label">Notas (retención)</label>
                        <input
                          id="taxNotes"
                          type="text"
                          className="form-input"
                          value={taxNotes}
                          onChange={e => setTaxNotes(e.target.value)}
                          placeholder="Ej: 19% IRPF sobre dividendos Inditex"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Rounding section — inline toggle row */}
              <div className="form-group full-width ctm-toggle-row">
                <label className="form-label tax-toggle-label ctm-rounding-toggle-label">
                  <input
                    type="checkbox"
                    checked={roundingEnabled}
                    onChange={e => { setRoundingEnabled(e.target.checked); if (!e.target.checked) setRoundingAccountId(undefined); }}
                    className="tax-toggle-checkbox"
                  />
                  <Icon name="coins" /> Redondeo al euro
                </label>

                {roundingEnabled && (
                  <div className="ctm-toggle-panel">
                    <label className="form-label">Cuenta destino</label>
                    <div className="searchable-dropdown" ref={roundingAccountRef}>
                      <button
                        type="button"
                        className={'form-input account-select-trigger' + (roundingAccountOpen ? ' active' : '')}
                        aria-expanded={roundingAccountOpen}
                        onClick={() => { setRoundingAccountSearch(''); setRoundingAccountOpen(v => !v); }}
                      >
                        {roundingAccountId ? (() => {
                          const acc = accounts.find(a => a.id === roundingAccountId);
                          return acc ? (
                            <span className="account-option">
                              <span className="account-logo">{renderInstitutionLogo(acc.institutionName)}</span>
                              <span className="account-info">
                                <span className="account-name">{acc.name}</span>
                                <span className="account-bank">{acc.institutionName || 'Sin banco'}</span>
                              </span>
                            </span>
                          ) : null;
                        })() : (
                          <span className="category-trigger-placeholder">Selecciona cuenta destino…</span>
                        )}
                        <span className="category-trigger-arrow"><Icon name={roundingAccountOpen ? 'chevron-up' : 'chevron-down'} /></span>
                      </button>

                      {roundingAccountOpen && (
                        <div className="dropdown-results ctm-account-results">
                          <input className="ctm-account-search" type="search" placeholder="Buscar cuenta o banco..." aria-label="Buscar cuenta de redondeo" value={roundingAccountSearch} onChange={e => setRoundingAccountSearch(e.target.value)} autoFocus />
                          {filterAccounts(roundingAccountSearch, sourceAccountId).map(acc => (
                            <button
                              type="button"
                              key={acc.id}
                              className={'dropdown-item' + (roundingAccountId === acc.id ? ' selected' : '')}
                              onClick={() => { setRoundingAccountId(acc.id); setRoundingAccountOpen(false); }}
                            >
                              <span className="account-logo">{renderInstitutionLogo(acc.institutionName)}</span>
                              <span className="account-info">
                                <span className="account-name">{acc.name}</span>
                                <span className="account-bank">{acc.institutionName || 'Sin banco'}</span>
                              </span>
                            </button>
                          ))}
                          {filterAccounts(roundingAccountSearch, sourceAccountId).length === 0 && <div className="dropdown-no-results">No hay cuentas que coincidan</div>}
                        </div>
                      )}
                    </div>
                    {roundingAccountId && amount && (() => {
                      const absAmt = Math.abs(parseFloat(amount));
                      const roundUp = parseFloat((Math.ceil(absAmt) - absAmt).toFixed(2));
                      return roundUp >= 0.01 ? (
                        <small className="form-hint">Se transferirán <strong>{roundUp.toFixed(2)} {currency || '€'}</strong> como redondeo</small>
                      ) : (
                        <small className="form-hint">El importe ya es un número entero, no se creará transferencia</small>
                      );
                    })()}
                  </div>
                )}
              </div>
              </div>}

              </div>
              </>}
            </div>
            {isTransfer && !templateEditor && !internalTransferCategory && <p className="ctm-error" role="alert">No se encuentra la categoría de transferencias internas.</p>}
            {!templateEditor && ((sourceAccountId && !selectedSourceAccount) || (isTransfer && destinationAccountId && !selectedDestinationAccount)) && <p className="ctm-error" role="alert">Selecciona una cuenta activa disponible.</p>}
            {transferCurrencyMismatch && <p className="ctm-error" role="alert">Las cuentas tienen distintas divisas; la transferencia no convierte importes automáticamente.</p>}
            {roundingRequired && !roundingAccountId && <p className="ctm-error" role="alert">Selecciona una cuenta para el redondeo en Más detalles.</p>}
            {roundingCurrencyMismatch && <p className="ctm-error" role="alert">La cuenta de redondeo debe tener la misma divisa que la cuenta de origen.</p>}
            {formError && <p className="ctm-error" role="alert">{formError}</p>}
          </div>

          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || creatingMerchant || (!isTransfer && Boolean(merchantDraft)) || (templateEditor
                ? !templateName.trim() || Boolean(amount && (!Number.isFinite(Number(amount)) || Number(amount) <= 0)) || transferCurrencyMismatch
                : !sourceAccountId || !selectedSourceAccount || !amount || !bookingDate || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || (isTransfer && (!destinationAccountId || !selectedDestinationAccount || destinationAccountId === sourceAccountId || !internalTransferCategory || transferCurrencyMismatch)) || (roundingRequired && (!roundingAccountId || roundingCurrencyMismatch)))}
            >
              {loading && <span className="loading-spinner" />}
              {loading ? 'Guardando...' : (templateEditor ? 'Guardar plantilla' : isTransfer ? 'Crear transferencia' : submitLabel || 'Crear Transacción')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import type { BankingSubTab } from '../types/banking';

type BankingSubTabsProps = {
  activeTab: BankingSubTab;
  onSelectTab: (tab: BankingSubTab) => void;
};

const TABS: { id: BankingSubTab; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'templates', label: 'Plantillas' },
  { id: 'budget', label: 'Presupuesto' },
  { id: 'comparison', label: 'Comparador' },
  { id: 'import', label: 'Importar' },
  { id: 'merchants', label: 'Merchants' },
  { id: 'tags', label: 'Tags' },
  { id: 'taxes', label: 'Retenciones' },
];

export function BankingSubTabs({ activeTab, onSelectTab }: BankingSubTabsProps) {
  return (
    <nav className="inv-subtabs" aria-label="Banking sections">
      {TABS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          className={`inv-subtab${activeTab === id ? ' active' : ''}`}
          aria-current={activeTab === id ? 'page' : undefined}
          onClick={() => onSelectTab(id)}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}

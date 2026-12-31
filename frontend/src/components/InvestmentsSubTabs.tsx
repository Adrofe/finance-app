import type { InvestmentsSubTab } from '../types/investments';

type InvestmentsSubTabsProps = {
  activeTab: InvestmentsSubTab;
  onSelectTab: (tab: InvestmentsSubTab) => void;
};

const TABS: { id: InvestmentsSubTab; label: string }[] = [
  { id: 'dashboard',   label: 'Dashboard' },
  { id: 'investments', label: 'Investments' },
  { id: 'fifo',        label: 'FIFO Operations' },
  { id: 'dividends',   label: 'Dividendos' },
  { id: 'catalog',     label: 'Available Assets' },
  { id: 'forex',       label: 'FX Rates' },
];

export function InvestmentsSubTabs({ activeTab, onSelectTab }: InvestmentsSubTabsProps) {
  return (
    <nav className="inv-subtabs" aria-label="Investments sections">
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

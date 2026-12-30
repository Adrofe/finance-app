import type { AppTab } from '../types/banking';
import { BrandMark } from './BrandMark';
import { Icon } from './Icon';

const TABS: { id: AppTab; label: string; description: string }[] = [
  { id: 'banking', label: 'Banking', description: 'Accounts & transactions' },
  { id: 'investments', label: 'Investments', description: 'Portfolio & operations' },
  { id: 'wealth', label: 'Wealth', description: 'Net worth & patrimony' },
];

type AppHeaderProps = {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onLogout: () => void;
};

export function AppHeader({ activeTab, onSelectTab, onLogout }: AppHeaderProps) {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <div className="app-header-brand">
          <BrandMark />
          <span className="app-header-title">Finance App</span>
        </div>

        <nav className="app-header-tabs" aria-label="Main sections">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`app-header-tab${activeTab === tab.id ? ' active' : ''}`}
              title={tab.description}
              onClick={() => onSelectTab(tab.id)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <button className="app-header-logout" type="button" onClick={onLogout}>
          <Icon name="logout" /> Logout
        </button>
      </div>
    </header>
  );
}

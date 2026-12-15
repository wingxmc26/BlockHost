import { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Menu,
  Plus,
  Radio,
  Server,
  Settings,
  Sliders,
  Terminal,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { api } from './lib/api';
import { useRealtimeBots } from './hooks/useRealtimeBots';
import { BotFormModal } from './components/BotFormModal';
import { BotManagerView } from './components/BotManagerView';
import { BotSettingsView } from './components/BotSettingsView';
import { DashboardView } from './components/DashboardView';
import { FleetControlView } from './components/FleetControlView';
import { LiveConsoleView } from './components/LiveConsoleView';
import { PlatformSettingsView } from './components/PlatformSettingsView';
import { CraftRelayMark } from './components/VoxelIcons';
import type { BotConfig, BotStatus, BotView, UserPreferences } from './shared/types';

type NavTab = 'dashboard' | 'manager' | 'fleet' | 'console' | 'bot-settings' | 'preferences';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'manager', label: 'Bot Manager', icon: Server },
  { id: 'fleet', label: 'Fleet Control', icon: Radio },
  { id: 'console', label: 'Live Console', icon: Terminal },
  { id: 'bot-settings', label: 'Bot Settings', icon: Sliders },
  { id: 'preferences', label: 'Preferences', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBot, setEditingBot] = useState<BotConfig | null>(null);
  const [editingStatus, setEditingStatus] = useState<BotStatus>('offline');
  const [actionError, setActionError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);

  const [preliminaryBotId, setPreliminaryBotId] = useState<string | null>(null);
  const consoleBotId = activeTab === 'console' ? preliminaryBotId : null;
  const { bots, logsByBot, wsConnected, loading, loadError, seedBotLogs, setBots } =
    useRealtimeBots(consoleBotId);

  const effectiveBotId =
    selectedBotId && bots.some((b) => b.config.id === selectedBotId)
      ? selectedBotId
      : bots[0]?.config.id ?? null;

  useEffect(() => {
    setPreliminaryBotId(effectiveBotId);
  }, [effectiveBotId]);

  useEffect(() => {
    void api.getPreferences().then(setPreferences).catch(() => {});
  }, []);

  // Load buffered logs via REST whenever viewing console for immediate availability
  useEffect(() => {
    if (activeTab !== 'console' || !effectiveBotId) return;
    let active = true;
    api
      .getLogs(effectiveBotId)
      .then((res) => {
        if (active) {
          seedBotLogs(effectiveBotId, res.logs);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeTab, effectiveBotId, seedBotLogs]);

  const upsertBotState = (updated: BotView) => {
    setBots((prev) => {
      const idx = prev.findIndex((b) => b.config.id === updated.config.id);
      if (idx === -1) return [updated, ...prev];
      const copy = [...prev];
      copy[idx] = updated;
      return copy;
    });
  };

  const handleStartBot = async (botId: string) => {
    setActionError(null);
    try {
      const res = await api.startBot(botId);
      upsertBotState(res.bot);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to start bot.');
    }
  };

  const handleStopBot = async (botId: string) => {
    setActionError(null);
    try {
      const res = await api.stopBot(botId);
      upsertBotState(res.bot);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to stop bot.');
    }
  };

  const handleRestartBot = async (botId: string) => {
    setActionError(null);
    try {
      const res = await api.restartBot(botId);
      upsertBotState(res.bot);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to restart bot.');
    }
  };

  const handleDeleteBot = async (botId: string) => {
    setActionError(null);
    try {
      await api.deleteBot(botId);
      setBots((prev) => prev.filter((b) => b.config.id !== botId));
      if (selectedBotId === botId) {
        setSelectedBotId(null);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete bot.');
    }
  };

  const handleBulkStart = async () => {
    setActionError(null);
    try {
      const res = await api.startAllBots();
      setBots(res.bots);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to start all bots.');
    }
  };

  const handleBulkStop = async () => {
    setActionError(null);
    try {
      const res = await api.stopAllBots();
      setBots(res.bots);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to stop all bots.');
    }
  };

  const handleCloneBot = async (botId: string) => {
    setActionError(null);
    try {
      const res = await api.cloneBot(botId);
      upsertBotState(res.bot);
      setSelectedBotId(res.bot.config.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to clone bot.');
    }
  };

  const handleSendChat = async (botId: string, message: string) => {
    await api.sendChat(botId, message);
  };

  const handleRunCommand = async (botId: string, command: string) => {
    await api.runCommand(botId, command);
  };

  const handleClearLogs = async (botId: string) => {
    await api.clearLogs(botId);
  };

  const openCreateModal = () => {
    setEditingBot(null);
    setEditingStatus('offline');
    setModalOpen(true);
  };

  const openEditModal = (bot: BotConfig, status: BotStatus) => {
    setEditingBot(bot);
    setEditingStatus(status);
    setModalOpen(true);
  };

  const navigateToConsole = (botId: string) => {
    setSelectedBotId(botId);
    setActiveTab('console');
  };

  const navigateToSettings = (botId: string) => {
    setSelectedBotId(botId);
    setActiveTab('bot-settings');
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab)!;

  return (
    <div className="min-h-screen bg-[#0B0E11] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[#12161B] border-r border-[#242B35]">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-[#242B35]">
          <CraftRelayMark className="w-7 h-7 shrink-0" />
          <span className="text-lg font-semibold tracking-tight text-slate-50 whitespace-nowrap">
            CraftRelay
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#181D24] text-emerald-400 border border-[#242B35]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#161B22] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#242B35]">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Backend Link</span>
            <span className={wsConnected ? 'text-emerald-400' : 'text-amber-400'}>
              {wsConnected ? 'Connected' : 'Connecting'}
            </span>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#12161B] border-r border-[#242B35] flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#242B35]">
              <div className="flex items-center gap-2.5">
                <CraftRelayMark className="w-6 h-6" />
                <span className="text-base font-semibold text-slate-50">CraftRelay</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#181D24] text-emerald-400 border border-[#242B35]'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-[#161B22] border border-transparent'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-[#242B35] bg-[#0B0E11] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-[#242B35] bg-[#12161B] text-slate-300"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-slate-50 truncate">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Bot</span>
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {(actionError || loadError) && (
            <div
              role="alert"
              className="mb-6 p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/35 text-sm text-rose-200 flex items-center justify-between gap-3"
            >
              <span>{actionError || loadError}</span>
              {actionError && (
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  aria-label="Dismiss error"
                  className="text-rose-300 hover:text-rose-100 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
            >
              {activeTab === 'dashboard' && (
                <DashboardView
                  bots={bots}
                  loading={loading}
                  onStart={handleStartBot}
                  onStop={handleStopBot}
                  onRestart={handleRestartBot}
                  onOpenConsole={navigateToConsole}
                  onCreateBot={openCreateModal}
                  onNavigateManager={() => setActiveTab('manager')}
                />
              )}

              {activeTab === 'manager' && (
                <BotManagerView
                  bots={bots}
                  onStart={handleStartBot}
                  onStop={handleStopBot}
                  onRestart={handleRestartBot}
                  onBulkStart={handleBulkStart}
                  onBulkStop={handleBulkStop}
                  onClone={handleCloneBot}
                  onDelete={handleDeleteBot}
                  onEdit={openEditModal}
                  onCreate={openCreateModal}
                  onOpenConsole={navigateToConsole}
                  onOpenSettings={navigateToSettings}
                  onBotUpdated={upsertBotState}
                />
              )}

              {activeTab === 'fleet' && (
                <FleetControlView bots={bots} onOpenConsole={navigateToConsole} />
              )}

              {activeTab === 'console' && (
                <LiveConsoleView
                  bots={bots}
                  selectedBotId={effectiveBotId}
                  onSelectBot={setSelectedBotId}
                  logs={effectiveBotId ? logsByBot[effectiveBotId] ?? [] : []}
                  defaultAutoScroll={preferences?.consoleAutoScroll ?? true}
                  defaultTimestamps={preferences?.consoleTimestamps ?? true}
                  onStart={handleStartBot}
                  onStop={handleStopBot}
                  onRestart={handleRestartBot}
                  onSendChat={handleSendChat}
                  onRunCommand={handleRunCommand}
                  onClearLogs={handleClearLogs}
                  onBotUpdated={upsertBotState}
                />
              )}

              {activeTab === 'bot-settings' && (
                <BotSettingsView
                  bots={bots}
                  selectedBotId={effectiveBotId}
                  onSelectBot={setSelectedBotId}
                  onBotUpdated={upsertBotState}
                />
              )}

              {activeTab === 'preferences' && (
                <PlatformSettingsView onPreferencesUpdated={setPreferences} />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {modalOpen && (
        <BotFormModal
          editingBot={editingBot}
          editingStatus={editingStatus}
          onClose={() => {
            setModalOpen(false);
            setEditingBot(null);
            setEditingStatus('offline');
          }}
          onSaved={(savedBot) => {
            upsertBotState(savedBot);
            setSelectedBotId(savedBot.config.id);
          }}
        />
      )}
    </div>
  );
}

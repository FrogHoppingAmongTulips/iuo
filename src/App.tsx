import { AnimatePresence, motion } from "framer-motion";
import { Activity, Lock, Plus, Server, Shield, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import appIcon from "./assets/app-icon.png";
import { ClientsTab } from "./components/ClientsTab";
import { ConnectSheet } from "./components/ConnectSheet";
import { DashboardTab } from "./components/DashboardTab";
import { ProtocolsTab } from "./components/ProtocolsTab";
import { QrModal } from "./components/QrModal";
import { desktopApi } from "./services/desktopApi";
import type { ClientLinkItem, ScreenTab, ServerItem } from "./types";

function normalizeTab(raw: string): ScreenTab {
  if (raw === "protocols" || raw === "clients") {
    return raw;
  }
  return "dashboard";
}

const TAB_META: Record<ScreenTab, { index: string; label: string; subtitle: string }> = {
  dashboard: {
    index: "01",
    label: "Обзор",
    subtitle: "Телеметрия стойки и диагностика портов",
  },
  protocols: {
    index: "02",
    label: "Протоколы",
    subtitle: "Управление ядром Xray-core по запросу",
  },
  clients: {
    index: "03",
    label: "Клиенты",
    subtitle: "Ключи доступа и QR-коды для устройств",
  },
};

export function App() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [activeServerId, setActiveServerId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<ScreenTab>("dashboard");
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [activeQr, setActiveQr] = useState<ClientLinkItem | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const data = await desktopApi.bootstrap();
        if (cancelled) {
          return;
        }
        setServers(data.servers);
        const restoredId = data.ui_state.active_server_id;
        const matched = data.servers.find((s) => s.id === restoredId);
        setActiveServerId(matched ? matched.id : (data.servers[0]?.id ?? null));
        setActiveTab(normalizeTab(data.ui_state.active_screen));
      } catch (err) {
        if (!cancelled) {
          setBootError(
            err instanceof Error ? err.message : "Не удалось инициализировать приложение iuo.",
          );
        }
      } finally {
        if (!cancelled) {
          setBooting(false);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const activeServer = useMemo(
    () => servers.find((s) => s.id === activeServerId) ?? null,
    [servers, activeServerId],
  );

  const selectServer = (serverId: number) => {
    setActiveServerId(serverId);
    void desktopApi.saveUiState(serverId, activeTab).catch(() => {});
  };

  const selectTab = (tab: ScreenTab) => {
    setActiveTab(tab);
    void desktopApi.saveUiState(activeServerId, tab).catch(() => {});
  };

  const handleServerConnected = (server: ServerItem) => {
    setServers((prev) => [...prev, server]);
    setActiveServerId(server.id);
    setActiveTab("dashboard");
    setShowConnectModal(false);
    void desktopApi.saveUiState(server.id, "dashboard").catch(() => {});
  };

  const handleServerDeleted = (deletedId: number) => {
    setServers((prev) => {
      const remaining = prev.filter((s) => s.id !== deletedId);
      const nextId = remaining[0]?.id ?? null;
      setActiveServerId(nextId);
      void desktopApi.saveUiState(nextId, "dashboard").catch(() => {});
      return remaining;
    });
  };

  if (booting) {
    return (
      <main className="flex h-screen w-screen flex-col items-center justify-center bg-black text-white">
        <div className="flex flex-col items-center gap-4">
          <img
            src={appIcon}
            alt="iuo"
            className="h-12 w-12 rounded-2xl object-cover shadow-[0_0_40px_rgba(46,91,255,0.45)] ring-1 ring-white/20"
          />
          <p className="mono-nums text-[11px] uppercase tracking-[0.28em] text-zinc-400">
            INITIALIZING IUO...
          </p>
        </div>
      </main>
    );
  }

  if (bootError) {
    return (
      <main className="flex h-screen w-screen flex-col items-center justify-center bg-black px-6 text-white">
        <div className="obsidian-card w-full max-w-md rounded-2xl p-6 text-center">
          <img
            src={appIcon}
            alt="iuo"
            className="mx-auto mb-4 h-10 w-10 rounded-xl object-cover ring-1 ring-white/20"
          />
          <h1 className="text-lg font-medium text-white">Ошибка запуска</h1>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">{bootError}</p>
        </div>
      </main>
    );
  }

  const navItems: { id: ScreenTab; index: string; label: string; icon: React.ReactNode }[] = [
    { id: "dashboard", index: "01", label: "Обзор", icon: <Activity className="h-4 w-4" /> },
    { id: "protocols", index: "02", label: "Протоколы", icon: <Shield className="h-4 w-4" /> },
    { id: "clients", index: "03", label: "Клиенты", icon: <Users className="h-4 w-4" /> },
  ];

  const currentTabMeta = TAB_META[activeTab];

  return (
    <AnimatePresence mode="wait">
      {!activeServer ? (
        <motion.div
          key="hero-stage"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
        >
          <ConnectSheet mode="hero" onConnected={handleServerConnected} />
        </motion.div>
      ) : (
        <motion.div
          key="workspace-stage"
          initial={{ opacity: 0, scale: 0.99 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          className="flex h-screen w-screen overflow-hidden bg-black text-white"
        >
          <aside className="flex w-[264px] shrink-0 flex-col border-r border-white/[0.08] bg-[#050508]">
            <div
              data-tauri-drag-region
              className="flex h-11 shrink-0 items-center justify-end px-4"
            >
              <span className="mono-nums text-[10px] tracking-[0.18em] text-zinc-600">v1.0</span>
            </div>

            <div className="flex items-center gap-3 border-b border-white/[0.07] px-5 pb-4">
              <img
                src={appIcon}
                alt="iuo"
                className="h-9 w-9 shrink-0 rounded-xl object-cover shadow-[0_0_24px_rgba(46,91,255,0.35)] ring-1 ring-white/20"
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold uppercase tracking-[0.24em] text-white">iuo</p>
                <p className="mono-nums truncate text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                  VPS · VPN CONSOLE
                </p>
              </div>
            </div>

            <div className="px-3 pt-4 pb-2">
              <p className="mono-nums mb-2 px-2.5 text-[10px] uppercase tracking-[0.2em] text-zinc-600">
                Навигация
              </p>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTab(item.id)}
                      className={`relative flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-medium transition ${
                        isActive ? "text-white" : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="sidebar-nav-indicator"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-xl border border-white/12 bg-white/[0.08]"
                        />
                      )}
                      {isActive && (
                        <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-[#3b6bff]" />
                      )}
                      <span className="relative z-10 flex items-center gap-2.5">
                        <span className={isActive ? "text-[#6b93ff]" : "text-zinc-500"}>
                          {item.icon}
                        </span>
                        <span>{item.label}</span>
                      </span>
                      <span
                        className={`mono-nums relative z-10 text-[10px] ${
                          isActive ? "text-zinc-300" : "text-zinc-600"
                        }`}
                      >
                        {item.index}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="mt-3 flex min-h-0 flex-1 flex-col border-t border-white/[0.07] px-3 pt-4">
              <div className="mb-2 flex items-center justify-between px-2.5">
                <span className="mono-nums text-[10px] uppercase tracking-[0.2em] text-zinc-600">
                  Узлы
                </span>
                <span className="mono-nums text-[10px] text-zinc-500">{servers.length}</span>
              </div>

              <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5 pb-3">
                {servers.map((srv) => {
                  const isActive = srv.id === activeServer.id;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => selectServer(srv.id)}
                      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                        isActive
                          ? "border-[#2e5bff]/45 bg-[#2e5bff]/14 text-white"
                          : "border-transparent bg-transparent text-zinc-300 hover:border-white/[0.06] hover:bg-white/[0.03]"
                      }`}
                    >
                      <div
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                          isActive
                            ? "border-[#4c7bff]/50 bg-[#2e5bff]/25 text-white"
                            : "border-white/10 bg-white/[0.03] text-zinc-500"
                        }`}
                      >
                        <Server className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-medium">{srv.name}</p>
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              isActive ? "bg-[#4f7bff] shadow-[0_0_8px_#4f7bff]" : "bg-zinc-600"
                            }`}
                          />
                        </div>
                        <p className="mono-nums truncate text-[10px] text-zinc-500">{srv.host}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-white/[0.07] py-3">
                <button
                  type="button"
                  onClick={() => setShowConnectModal(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-white py-2.5 text-xs font-medium text-black transition hover:bg-zinc-200 active:scale-[0.98]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Добавить сервер</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-2.5">
              <div className="mono-nums flex items-center gap-1.5 text-[10px] text-zinc-500">
                <Lock className="h-3 w-3 text-[#6b93ff]" />
                <span>AES-256-GCM</span>
              </div>
              <span className="mono-nums text-[10px] text-zinc-600">ED25519</span>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col bg-black">
            <header
              data-tauri-drag-region
              className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.08] px-7"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="mono-nums text-xs text-[#6b93ff]">{currentTabMeta.index}</span>
                <h1 className="text-sm font-medium text-white">{currentTabMeta.label}</h1>
                <span className="h-3.5 w-px bg-white/12" />
                <p className="truncate text-xs text-zinc-500">{currentTabMeta.subtitle}</p>
              </div>

              <div className="mono-nums flex shrink-0 items-center gap-2.5 text-[11px] text-zinc-400">
                <span className="h-1.5 w-1.5 rounded-full bg-[#4f7bff]" />
                <span className="text-white">{activeServer.name}</span>
                <span className="text-zinc-600">/</span>
                <span className="text-zinc-500">
                  {activeServer.username}@{activeServer.host}:{activeServer.port}
                </span>
              </div>
            </header>

            <main className="flex-1 overflow-y-auto px-7 py-6">
              <div className="mx-auto w-full max-w-[1440px]">
                <AnimatePresence mode="wait">
                  {activeTab === "dashboard" && (
                    <DashboardTab
                      key={`dash-${activeServer.id}`}
                      server={activeServer}
                      servers={servers}
                      onSelectServer={selectServer}
                      onServerDeleted={handleServerDeleted}
                    />
                  )}
                  {activeTab === "protocols" && (
                    <ProtocolsTab key={`proto-${activeServer.id}`} server={activeServer} />
                  )}
                  {activeTab === "clients" && (
                    <ClientsTab
                      key={`cli-${activeServer.id}`}
                      server={activeServer}
                      onSelectQr={setActiveQr}
                    />
                  )}
                </AnimatePresence>
              </div>
            </main>
          </div>

          <AnimatePresence>
            {showConnectModal && (
              <ConnectSheet
                mode="modal"
                onClose={() => setShowConnectModal(false)}
                onConnected={handleServerConnected}
              />
            )}
          </AnimatePresence>

          <QrModal link={activeQr} onClose={() => setActiveQr(null)} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

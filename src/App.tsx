import { AnimatePresence, motion } from "framer-motion";
import { Activity, Plus, Server, Shield, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ClientsTab } from "./components/ClientsTab";
import { ConnectSheet } from "./components/ConnectSheet";
import { DashboardTab } from "./components/DashboardTab";
import { ProtocolsTab } from "./components/ProtocolsTab";
import { QrModal } from "./components/QrModal";
import { ThermalCanvas } from "./components/ThermalCanvas";
import { desktopApi } from "./services/desktopApi";
import type { ClientLinkItem, ScreenTab, ServerItem } from "./types";

function normalizeTab(raw: string): ScreenTab {
  if (raw === "protocols" || raw === "clients") {
    return raw;
  }
  return "dashboard";
}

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
      <main className="flex min-h-screen flex-col items-center justify-center bg-black px-6 text-white">
        <div className="w-full max-w-sm">
          <ThermalCanvas intensity={0.95} height={140} />
          <p className="mt-5 text-center text-xs uppercase tracking-[0.22em] text-zinc-400">
            Загрузка iuo...
          </p>
        </div>
      </main>
    );
  }

  if (bootError) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-black px-5 text-white">
        <div className="glass-surface w-full max-w-sm rounded-3xl p-6 text-center">
          <ThermalCanvas intensity={0.35} height={110} className="mb-5" />
          <h1 className="text-lg font-medium text-white">Ошибка запуска</h1>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">{bootError}</p>
        </div>
      </main>
    );
  }

  if (!activeServer) {
    return <ConnectSheet mode="hero" onConnected={handleServerConnected} />;
  }

  const navItems: { id: ScreenTab; label: string; icon: React.ReactNode }[] = [
    { id: "dashboard", label: "Обзор", icon: <Activity className="h-4 w-4" /> },
    { id: "protocols", label: "Протоколы", icon: <Shield className="h-4 w-4" /> },
    { id: "clients", label: "Клиенты", icon: <Users className="h-4 w-4" /> },
  ];

  return (
    <div className="flex min-h-screen bg-black text-white">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-white/10 bg-[#050507] md:flex">
        <div
          data-tauri-drag-region
          className="flex h-14 items-end justify-between px-5 pb-2"
        >
          <span className="text-xs font-medium uppercase tracking-[0.24em] text-zinc-300">
            iuo
          </span>
          <span className="mono-nums text-[10px] text-zinc-500">{servers.length} VPS</span>
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto px-3 py-3">
          {servers.map((srv) => {
            const isActive = srv.id === activeServer.id;
            return (
              <button
                key={srv.id}
                type="button"
                onClick={() => selectServer(srv.id)}
                className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                  isActive
                    ? "border-white/25 bg-white text-black"
                    : "border-transparent bg-transparent text-zinc-300 hover:bg-white/[0.04]"
                }`}
              >
                <Server
                  className={`h-4 w-4 shrink-0 ${isActive ? "text-black" : "text-zinc-500"}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{srv.name}</p>
                  <p
                    className={`mono-nums truncate text-[10px] ${
                      isActive ? "text-black/65" : "text-zinc-500"
                    }`}
                  >
                    {srv.host}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        <div className="border-t border-white/10 p-3">
          <button
            type="button"
            onClick={() => setShowConnectModal(true)}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.05] py-2.5 text-xs font-medium text-white transition hover:bg-white/10 active:scale-[0.98]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Добавить сервер</span>
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div
          data-tauri-drag-region
          className="hidden h-14 shrink-0 items-center justify-between border-b border-white/8 px-6 md:flex"
        >
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-white" />
            <span className="text-sm font-medium text-white">{activeServer.name}</span>
            <span className="mono-nums text-xs text-zinc-500">{activeServer.host}</span>
          </div>

          <div className="glass-surface inline-grid grid-cols-3 rounded-full p-1">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`relative flex items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition ${
                    isActive ? "text-black" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="desktop-nav-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-white"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <header
          data-tauri-drag-region
          className="flex items-center gap-2 px-4 pt-9 pb-3 md:hidden"
        >
          <div className="flex flex-1 items-center gap-1.5 overflow-x-auto pb-1">
            {servers.map((srv) => {
              const isActive = srv.id === activeServer.id;
              return (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => selectServer(srv.id)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                    isActive
                      ? "border-white bg-white text-black"
                      : "border-white/12 bg-white/[0.04] text-zinc-300"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isActive ? "bg-black" : "bg-zinc-500"
                    }`}
                  />
                  <span>{srv.name}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowConnectModal(true)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-white transition active:scale-95"
            aria-label="Добавить сервер"
          >
            <Plus className="h-4 w-4" />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto px-4 pt-2 pb-28 md:px-7 md:py-6">
          <div className="mx-auto w-full max-w-4xl">
            <AnimatePresence mode="wait">
              {activeTab === "dashboard" && (
                <DashboardTab
                  key={`dash-${activeServer.id}`}
                  server={activeServer}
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

        <nav className="fixed right-0 bottom-4 left-0 z-40 mx-auto max-w-md px-4 md:hidden">
          <div className="glass-surface grid grid-cols-3 rounded-full p-1.5 shadow-2xl">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`relative flex items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-medium transition ${
                    isActive ? "text-black" : "text-zinc-400"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="mobile-nav-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-white"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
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
    </div>
  );
}

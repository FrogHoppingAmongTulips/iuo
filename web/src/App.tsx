import { AnimatePresence, motion } from "framer-motion";
import { Activity, Plus, Shield, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { ClientsTab } from "./components/ClientsTab";
import { ConnectSheet } from "./components/ConnectSheet";
import { DashboardTab } from "./components/DashboardTab";
import { ProtocolsTab } from "./components/ProtocolsTab";
import { QrModal } from "./components/QrModal";
import { ThermalCanvas } from "./components/ThermalCanvas";
import { hapticImpact, hapticSelect, initTelegramApp } from "./telegram";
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
    initTelegramApp();
    let cancelled = false;

    const load = async () => {
      try {
        const data = await api.bootstrap();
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
            err instanceof Error
              ? err.message
              : "Откройте приложение через Telegram-бот @syilo_bot.",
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
    hapticSelect();
    setActiveServerId(serverId);
    void api.saveUiState(serverId, activeTab).catch(() => {});
  };

  const selectTab = (tab: ScreenTab) => {
    hapticSelect();
    setActiveTab(tab);
    void api.saveUiState(activeServerId, tab).catch(() => {});
  };

  const handleServerConnected = (server: ServerItem) => {
    setServers((prev) => [...prev, server]);
    setActiveServerId(server.id);
    setActiveTab("dashboard");
    setShowConnectModal(false);
    void api.saveUiState(server.id, "dashboard").catch(() => {});
  };

  const handleServerDeleted = (deletedId: number) => {
    setServers((prev) => {
      const remaining = prev.filter((s) => s.id !== deletedId);
      const nextId = remaining[0]?.id ?? null;
      setActiveServerId(nextId);
      void api.saveUiState(nextId, "dashboard").catch(() => {});
      return remaining;
    });
  };

  if (booting) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center bg-black px-6 text-white">
        <ThermalCanvas intensity={0.95} height={140} />
        <p className="mt-5 text-center text-xs uppercase tracking-[0.22em] text-zinc-400">
          Загрузка tgvpn...
        </p>
      </main>
    );
  }

  if (bootError) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center bg-black px-5 text-white">
        <div className="glass-surface rounded-3xl p-6 text-center">
          <ThermalCanvas intensity={0.35} height={110} className="mb-5" />
          <h1 className="text-lg font-medium text-white">Доступ только из Telegram</h1>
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
    <main className="mx-auto min-h-screen max-w-md bg-black px-4 pt-3 pb-28 text-white">
      <header className="mb-4 flex items-center gap-2">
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
          onClick={() => {
            hapticImpact("light");
            setShowConnectModal(true);
          }}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-white transition active:scale-95"
          aria-label="Добавить сервер"
        >
          <Plus className="h-4 w-4" />
        </button>
      </header>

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

      <nav className="fixed right-0 bottom-4 left-0 z-40 mx-auto max-w-md px-4">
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
                    layoutId="active-nav-pill"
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
    </main>
  );
}

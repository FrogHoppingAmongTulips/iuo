import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ConnectSheet } from "./components/ConnectSheet";
import { QrModal } from "./components/QrModal";
import { ServerWorkspace } from "./components/ServerWorkspace";
import { VpnView } from "./components/VpnView";
import { desktopApi } from "./services/desktopApi";
import type { ClientLinkItem, ScreenTab, ServerItem, VpnStatus } from "./types";

const DEFAULT_VPN_STATUS: VpnStatus = {
  connected: false,
  server_id: null,
  server_name: null,
  protocol: null,
  protocol_title: null,
  routing_mode: "global",
  local_http_port: 10809,
  local_socks_port: 10808,
  public_ip: null,
  latency_ms: null,
};

function normalizeTab(raw: string): ScreenTab {
  return raw === "servers" ? "servers" : "vpn";
}

export function App() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [activeServerId, setActiveServerId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<ScreenTab>("vpn");
  const [vpnStatus, setVpnStatus] = useState<VpnStatus>(DEFAULT_VPN_STATUS);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [activeQr, setActiveQr] = useState<ClientLinkItem | null>(null);

  const refreshVpnStatus = useCallback(async () => {
    try {
      const status = await desktopApi.getVpnStatus();
      setVpnStatus(status);
    } catch {
      setVpnStatus(DEFAULT_VPN_STATUS);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const [data, status] = await Promise.all([
          desktopApi.bootstrap(),
          desktopApi.getVpnStatus().catch(() => DEFAULT_VPN_STATUS),
        ]);
        if (cancelled) {
          return;
        }
        setServers(data.servers);
        setVpnStatus(status);
        const restoredId = data.ui_state.active_server_id;
        const matched = data.servers.find((s) => s.id === restoredId);
        setActiveServerId(matched ? matched.id : (data.servers[0]?.id ?? null));
        setActiveTab(normalizeTab(data.ui_state.active_screen));
      } catch (err) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : "Failed to initialize iuo.");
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
    setActiveTab("servers");
    setShowConnectModal(false);
    void desktopApi.saveUiState(server.id, "servers").catch(() => {});
  };

  const handleServerRemoved = (removedId: number) => {
    setServers((prev) => {
      const remaining = prev.filter((s) => s.id !== removedId);
      const nextId = remaining[0]?.id ?? null;
      setActiveServerId(nextId);
      void desktopApi.saveUiState(nextId, activeTab).catch(() => {});
      return remaining;
    });
    void refreshVpnStatus();
  };

  if (booting) {
    return (
      <main className="flex h-screen w-screen items-center justify-center bg-[#020826] text-white">
        <span className="text-xl font-semibold tracking-[0.2em] lowercase">iuo</span>
      </main>
    );
  }

  if (bootError) {
    return (
      <main className="flex h-screen w-screen items-center justify-center bg-[#020826] px-6 text-white">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-medium">Startup error</h1>
          <p className="mt-2 text-xs text-[#9cb4ff]">{bootError}</p>
        </div>
      </main>
    );
  }

  const tabs: { id: ScreenTab; label: string }[] = [
    { id: "vpn", label: "VPN" },
    { id: "servers", label: "Servers" },
  ];

  return (
    <AnimatePresence mode="wait">
      {!activeServer ? (
        <motion.div
          key="hero-stage"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
        >
          <ConnectSheet mode="hero" onConnected={handleServerConnected} />
        </motion.div>
      ) : (
        <motion.div
          key="workspace-stage"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="flex h-screen w-screen overflow-hidden bg-[#020826] text-white"
        >
          <aside className="flex w-[248px] shrink-0 flex-col border-r border-[#6e90ff]/14 bg-[#030b33]">
            <div data-tauri-drag-region className="h-11 shrink-0" />

            <div className="flex items-center justify-between px-5 pb-5">
              <span className="text-xl font-semibold tracking-[0.18em] text-white lowercase">
                iuo
              </span>
              {vpnStatus.connected && (
                <span className="rounded-full bg-[#0d2eff] px-2.5 py-0.5 text-[10px] font-medium text-white">
                  ON
                </span>
              )}
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-4">
              {servers.map((srv) => {
                const isActive = srv.id === activeServer.id;
                const isProtectedNode = vpnStatus.connected && vpnStatus.server_id === srv.id;
                return (
                  <button
                    key={srv.id}
                    type="button"
                    onClick={() => selectServer(srv.id)}
                    className={`w-full rounded-xl px-4 py-3 text-left transition ${
                      isActive
                        ? "bg-[#0d2eff] text-white"
                        : "text-[#b8cbff] hover:bg-[#07165c] hover:text-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium">{srv.name}</p>
                      {isProtectedNode && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-white" />
                      )}
                    </div>
                    <p
                      className={`mono-nums mt-0.5 truncate text-[11px] ${
                        isActive ? "text-white/80" : "text-[#718ee0]"
                      }`}
                    >
                      {srv.host}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-[#6e90ff]/14 p-3">
              <button
                type="button"
                onClick={() => setShowConnectModal(true)}
                className="w-full rounded-full bg-white py-2.5 text-xs font-medium text-[#020826] transition hover:bg-[#dfe8ff] active:scale-[0.99]"
              >
                Add server
              </button>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col bg-[#020826]">
            <header
              data-tauri-drag-region
              className="flex h-14 shrink-0 items-center justify-between border-b border-[#6e90ff]/14 px-8"
            >
              <div className="flex min-w-0 items-baseline gap-3">
                <h1 className="truncate text-base font-medium text-white">{activeServer.name}</h1>
                <span className="mono-nums truncate text-xs text-[#7c9aff]">
                  {activeServer.username}@{activeServer.host}:{activeServer.port}
                </span>
              </div>

              <div className="inline-grid shrink-0 grid-cols-2 rounded-full bg-[#051042] p-1">
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => selectTab(tab.id)}
                      className={`relative rounded-full px-5 py-1.5 text-xs font-medium transition ${
                        isActive ? "text-[#020826]" : "text-[#9cb4ff] hover:text-white"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="top-nav-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-full bg-white"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </header>

            <main className="flex-1 overflow-y-auto px-8 py-7">
              <AnimatePresence mode="wait">
                {activeTab === "vpn" ? (
                  <VpnView
                    key={`vpn-${activeServer.id}`}
                    server={activeServer}
                    vpnStatus={vpnStatus}
                    onVpnStatusChange={setVpnStatus}
                    onOpenServersTab={() => selectTab("servers")}
                  />
                ) : (
                  <ServerWorkspace
                    key={`srv-${activeServer.id}`}
                    server={activeServer}
                    onServerRemoved={handleServerRemoved}
                    onVpnStatusChanged={refreshVpnStatus}
                    onOpenQr={setActiveQr}
                  />
                )}
              </AnimatePresence>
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

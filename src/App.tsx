import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ConnectSheet } from "./components/ConnectSheet";
import { QrModal } from "./components/QrModal";
import { ServerWorkspace } from "./components/ServerWorkspace";
import { SplitTunnelModal } from "./components/SplitTunnelModal";
import { VpnView } from "./components/VpnView";
import { desktopApi } from "./services/desktopApi";
import type {
  ClientLinkItem,
  ScreenTab,
  ServerItem,
  SplitTunnelState,
  VpnStatus,
} from "./types";

const DEFAULT_VPN_STATUS: VpnStatus = {
  connected: false,
  tunnel_healthy: false,
  tun_active: false,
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

const DEFAULT_SPLIT_TUNNEL: SplitTunnelState = {
  enabled: false,
  mode: "bypass",
  use_tun: false,
  rules: [],
};

const MASKED_IP = "•••.•••.•••.•••";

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
  const [splitTunnel, setSplitTunnel] = useState<SplitTunnelState>(DEFAULT_SPLIT_TUNNEL);
  const [revealedServerIps, setRevealedServerIps] = useState<Record<number, boolean>>({});
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [showSplitModal, setShowSplitModal] = useState(false);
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
        const [data, status, split] = await Promise.all([
          desktopApi.bootstrap(),
          desktopApi.getVpnStatus().catch(() => DEFAULT_VPN_STATUS),
          desktopApi.getSplitTunnel().catch(() => DEFAULT_SPLIT_TUNNEL),
        ]);
        if (cancelled) {
          return;
        }
        setServers(data.servers);
        setVpnStatus(status);
        setSplitTunnel(split);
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

  const toggleRevealServerIp = (serverId: number) => {
    setRevealedServerIps((prev) => ({
      ...prev,
      [serverId]: !prev[serverId],
    }));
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

  const handleReconnectWithSplitRules = async () => {
    if (!vpnStatus.connected || vpnStatus.server_id === null) {
      return;
    }
    const next = await desktopApi.connectVpn(
      vpnStatus.server_id,
      vpnStatus.protocol ?? undefined,
      vpnStatus.routing_mode,
    );
    setVpnStatus(next);
  };

  if (booting) {
    return (
      <main className="flex h-screen w-screen items-center justify-center bg-[#0b0b0d] text-white">
        <span className="text-xl font-semibold tracking-[0.2em] lowercase">iuo</span>
      </main>
    );
  }

  if (bootError) {
    return (
      <main className="flex h-screen w-screen items-center justify-center bg-[#0b0b0d] px-6 text-white">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-medium">Startup error</h1>
          <p className="mt-2 text-xs text-zinc-400">{bootError}</p>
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
          className="flex h-screen w-screen overflow-hidden bg-[#0b0b0d] text-white"
        >
          <aside className="flex w-[236px] shrink-0 flex-col border-r border-white/[0.07] bg-[#0e0e11]">
            <div data-tauri-drag-region className="h-11 shrink-0" />

            <div className="flex items-center justify-between px-5 pb-5">
              <span className="text-lg font-semibold tracking-[0.18em] text-white lowercase">
                iuo
              </span>
              {vpnStatus.connected && (
                <span
                  className={`h-2 w-2 rounded-full ${
                    vpnStatus.tunnel_healthy ? "bg-[#3b82ff]" : "bg-[#dc143c]"
                  }`}
                />
              )}
            </div>

            <div className="no-scrollbar flex-1 space-y-1 overflow-y-auto px-3 pb-4">
              {servers.map((srv) => {
                const isActive = srv.id === activeServer.id;
                const isVpnNode = vpnStatus.connected && vpnStatus.server_id === srv.id;
                const isIpRevealed = Boolean(revealedServerIps[srv.id]);
                return (
                  <div
                    key={srv.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => selectServer(srv.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        selectServer(srv.id);
                      }
                    }}
                    className={`w-full cursor-pointer rounded-xl border px-3.5 py-2.5 text-left transition ${
                      isActive
                        ? "border-white/12 bg-[#1a1a1f] text-white"
                        : "border-transparent bg-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium">{srv.name}</p>
                      {isVpnNode && (
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            vpnStatus.tunnel_healthy ? "bg-[#4f8dff]" : "bg-[#ff3b4e]"
                          }`}
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRevealServerIp(srv.id);
                      }}
                      title={isIpRevealed ? "Click to hide IP" : "Click to reveal IP"}
                      className="mono-nums mt-0.5 block max-w-full truncate text-left text-[11px] text-zinc-500 transition hover:text-zinc-300"
                    >
                      {isIpRevealed ? srv.host : MASKED_IP}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-white/[0.07] p-3">
              <button
                type="button"
                onClick={() => setShowConnectModal(true)}
                className="w-full rounded-full border border-white/14 bg-white/[0.04] py-2.5 text-xs font-medium text-white transition hover:bg-white/[0.1] active:scale-[0.99]"
              >
                Add server
              </button>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col bg-[#0b0b0d]">
            <header
              data-tauri-drag-region
              className="relative z-20 flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#0b0b0d]/85 px-8 backdrop-blur-md"
            >
              <h1 className="truncate text-sm font-medium text-white">{activeServer.name}</h1>

              <div className="inline-grid shrink-0 grid-cols-2 rounded-full border border-white/[0.08] bg-[#141417] p-1">
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => selectTab(tab.id)}
                      className={`relative rounded-full px-5 py-1.5 text-xs font-medium transition ${
                        isActive ? "text-[#0b0b0d]" : "text-zinc-400 hover:text-white"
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

            <main className="relative flex-1 overflow-hidden">
              <AnimatePresence mode="wait">
                {activeTab === "vpn" ? (
                  <VpnView
                    key={`vpn-${activeServer.id}`}
                    server={activeServer}
                    vpnStatus={vpnStatus}
                    splitTunnel={splitTunnel}
                    onVpnStatusChange={setVpnStatus}
                    onOpenServersTab={() => selectTab("servers")}
                    onOpenSplitModal={() => setShowSplitModal(true)}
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

          <SplitTunnelModal
            open={showSplitModal}
            state={splitTunnel}
            isConnected={vpnStatus.connected}
            onStateChange={setSplitTunnel}
            onApplyAndReconnect={handleReconnectWithSplitRules}
            onClose={() => setShowSplitModal(false)}
          />

          <QrModal link={activeQr} onClose={() => setActiveQr(null)} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

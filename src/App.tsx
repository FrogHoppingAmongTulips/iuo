import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClientsView } from "./components/ClientsView";
import { ConnectSheet } from "./components/ConnectSheet";
import { ProtocolsView } from "./components/ProtocolsView";
import { QrModal } from "./components/QrModal";
import { SettingsView } from "./components/SettingsView";
import { SplitTunnelModal } from "./components/SplitTunnelModal";
import { VpnView } from "./components/VpnView";
import { getTranslations } from "./i18n/translations";
import { desktopApi } from "./services/desktopApi";
import type {
  AppSettings,
  ClientItem,
  ClientLinkItem,
  ClientLinksData,
  ClientStatItem,
  ProtocolItem,
  ScreenTab,
  ServerItem,
  SplitTunnelState,
  VpnStatus,
} from "./types";

interface ServerCacheEntry {
  loaded: boolean;
  protocols: ProtocolItem[];
  clients: ClientItem[];
  statsByClient: Record<number, ClientStatItem>;
  linksCache: Record<number, ClientLinksData>;
  selectedClientId: number | null;
}

interface ToastMessage {
  id: number;
  kind: "info" | "error";
  text: string;
}

const EMPTY_CACHE_ENTRY: ServerCacheEntry = {
  loaded: false,
  protocols: [],
  clients: [],
  statsByClient: {},
  linksCache: {},
  selectedClientId: null,
};

const DEFAULT_VPN_STATUS: VpnStatus = {
  connected: false,
  tunnel_healthy: false,
  tun_active: false,
  server_id: null,
  server_name: null,
  exit_server_id: null,
  exit_server_name: null,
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

const DEFAULT_SETTINGS: AppSettings = {
  language: "en",
  mask_ips: true,
};

const MASKED_IP = "•••.•••.•••.•••";

function normalizeTab(raw: string): ScreenTab {
  if (raw === "clients" || raw === "servers" || raw === "settings") {
    return raw;
  }
  return "vpn";
}

export function App() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [activeServerId, setActiveServerId] = useState<number | null>(null);
  const [exitServerId, setExitServerId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<ScreenTab>("vpn");
  const [vpnStatus, setVpnStatus] = useState<VpnStatus>(DEFAULT_VPN_STATUS);
  const [splitTunnel, setSplitTunnel] = useState<SplitTunnelState>(DEFAULT_SPLIT_TUNNEL);
  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [ipOverrides, setIpOverrides] = useState<Record<number, boolean>>({});
  const [serverCache, setServerCache] = useState<Record<number, ServerCacheEntry>>({});
  const serverCacheRef = useRef<Record<number, ServerCacheEntry>>(serverCache);
  serverCacheRef.current = serverCache;
  const [refreshingStatsServerId, setRefreshingStatsServerId] = useState<number | null>(null);
  const [loadingLinksId, setLoadingLinksId] = useState<number | null>(null);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [showSplitModal, setShowSplitModal] = useState(false);
  const [activeQr, setActiveQr] = useState<ClientLinkItem | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const t = useMemo(() => getTranslations(appSettings.language), [appSettings.language]);

  const showToast = useCallback((kind: "info" | "error", text: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), kind, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const refreshVpnStatus = useCallback(async () => {
    try {
      const status = await desktopApi.getVpnStatus();
      setVpnStatus(status);
    } catch {
      setVpnStatus(DEFAULT_VPN_STATUS);
    }
  }, []);

  const fetchLinksForClient = useCallback(async (serverId: number, clientId: number) => {
    setLoadingLinksId(clientId);
    try {
      const data = await desktopApi.getClientLinks(serverId, clientId);
      setServerCache((prev) => {
        const entry = prev[serverId] ?? EMPTY_CACHE_ENTRY;
        return {
          ...prev,
          [serverId]: {
            ...entry,
            linksCache: { ...entry.linksCache, [clientId]: data },
          },
        };
      });
    } catch {
      setLoadingLinksId(null);
    } finally {
      setLoadingLinksId((cur) => (cur === clientId ? null : cur));
    }
  }, []);

  const refreshStatsForServer = useCallback(async (serverId: number) => {
    setRefreshingStatsServerId(serverId);
    try {
      const list = await desktopApi.getServerClientStats(serverId);
      const nextMap: Record<number, ClientStatItem> = {};
      for (const item of list) {
        nextMap[item.client_id] = item;
      }
      setServerCache((prev) => {
        const entry = prev[serverId] ?? EMPTY_CACHE_ENTRY;
        return {
          ...prev,
          [serverId]: {
            ...entry,
            statsByClient: nextMap,
          },
        };
      });
    } catch {
      return;
    } finally {
      setRefreshingStatsServerId((cur) => (cur === serverId ? null : cur));
    }
  }, []);

  const hydrateServer = useCallback(
    async (serverId: number) => {
      try {
        const [protoList, clientList] = await Promise.all([
          desktopApi.listProtocols(serverId),
          desktopApi.listClients(serverId),
        ]);
        const existing = serverCacheRef.current[serverId] ?? EMPTY_CACHE_ENTRY;
        const preserved =
          existing.selectedClientId !== null &&
          clientList.some((c) => c.id === existing.selectedClientId)
            ? existing.selectedClientId
            : (clientList[0]?.id ?? null);
        const hasActiveProtos = protoList.some((p) => p.enabled);

        const freshLinks =
          preserved !== null && hasActiveProtos
            ? await desktopApi.getClientLinks(serverId, preserved).catch(() => null)
            : null;

        setServerCache((prev) => {
          const cur = prev[serverId] ?? EMPTY_CACHE_ENTRY;
          const nextLinks =
            freshLinks && preserved !== null
              ? { ...cur.linksCache, [preserved]: freshLinks }
              : cur.linksCache;
          return {
            ...prev,
            [serverId]: {
              ...cur,
              loaded: true,
              protocols: protoList,
              clients: clientList,
              linksCache: nextLinks,
              selectedClientId: preserved,
            },
          };
        });

        if (clientList.length > 0 && hasActiveProtos) {
          void refreshStatsForServer(serverId);
        }
      } catch (err) {
        showToast("error", err instanceof Error ? err.message : "Failed to load server data.");
      }
    },
    [refreshStatsForServer, showToast],
  );

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const [data, status, split, settings] = await Promise.all([
          desktopApi.bootstrap(),
          desktopApi.getVpnStatus().catch(() => DEFAULT_VPN_STATUS),
          desktopApi.getSplitTunnel().catch(() => DEFAULT_SPLIT_TUNNEL),
          desktopApi.getAppSettings().catch(() => DEFAULT_SETTINGS),
        ]);
        if (cancelled) {
          return;
        }
        setServers(data.servers);
        setVpnStatus(status);
        setExitServerId(status.exit_server_id);
        setSplitTunnel(split);
        setAppSettings(settings);
        const restoredId = data.ui_state.active_server_id;
        const matched = data.servers.find((s) => s.id === restoredId);
        const resolvedId = matched ? matched.id : (data.servers[0]?.id ?? null);
        setActiveServerId(resolvedId);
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

  useEffect(() => {
    if (activeServerId !== null) {
      void hydrateServer(activeServerId);
    }
  }, [activeServerId, hydrateServer]);

  const activeServer = useMemo(
    () => servers.find((s) => s.id === activeServerId) ?? null,
    [servers, activeServerId],
  );

  const activeCache =
    activeServer !== null ? (serverCache[activeServer.id] ?? EMPTY_CACHE_ENTRY) : EMPTY_CACHE_ENTRY;

  useEffect(() => {
    if (
      activeServer === null ||
      activeCache.selectedClientId === null ||
      !activeCache.protocols.some((p) => p.enabled) ||
      activeCache.linksCache[activeCache.selectedClientId] ||
      loadingLinksId === activeCache.selectedClientId
    ) {
      return;
    }
    void fetchLinksForClient(activeServer.id, activeCache.selectedClientId);
  }, [activeServer, activeCache, loadingLinksId, fetchLinksForClient]);

  const selectServer = (serverId: number) => {
    setActiveServerId(serverId);
    if (exitServerId === serverId) {
      setExitServerId(null);
    }
    void desktopApi.saveUiState(serverId, activeTab).catch(() => {});
  };

  const toggleRevealServerIp = (serverId: number) => {
    setIpOverrides((prev) => {
      const currentlyHidden = prev[serverId] ?? appSettings.mask_ips;
      return { ...prev, [serverId]: !currentlyHidden };
    });
  };

  const handleSettingsChange = (next: AppSettings) => {
    if (next.mask_ips !== appSettings.mask_ips) {
      setIpOverrides({});
    }
    setAppSettings(next);
  };

  const selectTab = (tab: ScreenTab) => {
    setActiveTab(tab);
    void desktopApi.saveUiState(activeServerId, tab).catch(() => {});
    if (tab === "clients" && activeServer !== null) {
      void hydrateServer(activeServer.id);
    }
  };

  const handleServerConnected = (server: ServerItem) => {
    setServers((prev) => [...prev, server]);
    setActiveServerId(server.id);
    setActiveTab("servers");
    setShowConnectModal(false);
    void desktopApi.saveUiState(server.id, "servers").catch(() => {});
  };

  const handleServerRemoved = (removedId: number) => {
    if (exitServerId === removedId) {
      setExitServerId(null);
    }
    setServerCache((prev) => {
      const next = { ...prev };
      delete next[removedId];
      return next;
    });
    setServers((prev) => {
      const remaining = prev.filter((s) => s.id !== removedId);
      const nextId = remaining[0]?.id ?? null;
      setActiveServerId(nextId);
      void desktopApi.saveUiState(nextId, activeTab).catch(() => {});
      return remaining;
    });
    void refreshVpnStatus();
  };

  const handleSelectClient = (clientId: number) => {
    if (!activeServer) {
      return;
    }
    const serverId = activeServer.id;
    const entry = serverCache[serverId];
    const hasProtocols = entry ? entry.protocols.some((p) => p.enabled) : false;
    const hasCachedLinks = Boolean(entry?.linksCache[clientId]);

    if (hasProtocols && !hasCachedLinks) {
      setLoadingLinksId(clientId);
      void desktopApi
        .getClientLinks(serverId, clientId)
        .then((links) => {
          setServerCache((prev) => {
            const cur = prev[serverId] ?? EMPTY_CACHE_ENTRY;
            return {
              ...prev,
              [serverId]: {
                ...cur,
                selectedClientId: clientId,
                linksCache: { ...cur.linksCache, [clientId]: links },
              },
            };
          });
        })
        .catch(() => {
          setServerCache((prev) => {
            const cur = prev[serverId] ?? EMPTY_CACHE_ENTRY;
            return {
              ...prev,
              [serverId]: { ...cur, selectedClientId: clientId },
            };
          });
        })
        .finally(() => {
          setLoadingLinksId((cur) => (cur === clientId ? null : cur));
        });
      return;
    }

    setServerCache((prev) => {
      const cur = prev[serverId] ?? EMPTY_CACHE_ENTRY;
      return {
        ...prev,
        [serverId]: {
          ...cur,
          selectedClientId: clientId,
        },
      };
    });
  };

  const handleCreateClient = async (name: string) => {
    if (!activeServer) {
      return;
    }
    const serverId = activeServer.id;
    const created = await desktopApi.createClient(serverId, name);
    const hasProtocols = (serverCache[serverId]?.protocols ?? []).some((p) => p.enabled);
    const newLinks = hasProtocols
      ? await desktopApi.getClientLinks(serverId, created.id).catch(() => null)
      : null;

    setServerCache((prev) => {
      const entry = prev[serverId] ?? EMPTY_CACHE_ENTRY;
      const nextLinks = newLinks
        ? { ...entry.linksCache, [created.id]: newLinks }
        : entry.linksCache;
      return {
        ...prev,
        [serverId]: {
          ...entry,
          clients: [...entry.clients, created],
          linksCache: nextLinks,
          selectedClientId: created.id,
        },
      };
    });

    if (hasProtocols) {
      void refreshStatsForServer(serverId);
    }
  };

  const handleDeleteClient = async (clientId: number) => {
    if (!activeServer) {
      return;
    }
    const serverId = activeServer.id;
    await desktopApi.deleteClient(serverId, clientId);

    const currentEntry = serverCache[serverId] ?? EMPTY_CACHE_ENTRY;
    const remainingPreview = currentEntry.clients.filter((c) => c.id !== clientId);
    const nextCandidateId =
      currentEntry.selectedClientId === clientId
        ? (remainingPreview[0]?.id ?? null)
        : currentEntry.selectedClientId;
    const preloadedNextLinks =
      nextCandidateId !== null &&
      currentEntry.protocols.some((p) => p.enabled) &&
      !currentEntry.linksCache[nextCandidateId]
        ? await desktopApi.getClientLinks(serverId, nextCandidateId).catch(() => null)
        : null;

    setServerCache((prev) => {
      const entry = prev[serverId] ?? EMPTY_CACHE_ENTRY;
      const remaining = entry.clients.filter((c) => c.id !== clientId);
      const nextId =
        entry.selectedClientId === clientId ? (remaining[0]?.id ?? null) : entry.selectedClientId;
      const nextLinks = { ...entry.linksCache };
      delete nextLinks[clientId];
      if (preloadedNextLinks && nextCandidateId !== null) {
        nextLinks[nextCandidateId] = preloadedNextLinks;
      }
      return {
        ...prev,
        [serverId]: {
          ...entry,
          clients: remaining,
          linksCache: nextLinks,
          selectedClientId: nextId,
        },
      };
    });
  };

  const handleInstallProtocol = async (proto: ProtocolItem) => {
    if (!activeServer) {
      return;
    }
    const serverId = activeServer.id;
    try {
      const updated = await desktopApi.installProtocol(serverId, proto.id);
      const selectedId = serverCache[serverId]?.selectedClientId ?? null;
      setServerCache((prev) => {
        const entry = prev[serverId] ?? EMPTY_CACHE_ENTRY;
        return {
          ...prev,
          [serverId]: {
            ...entry,
            protocols: updated,
            linksCache: {},
          },
        };
      });
      const installedItem = updated.find((item) => item.id === proto.id);
      showToast(
        "info",
        installedItem
          ? `${proto.title} (${installedItem.transport} :${installedItem.port})`
          : proto.title,
      );
      if (selectedId !== null) {
        void fetchLinksForClient(serverId, selectedId);
      }
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Failed to install protocol.");
    }
  };

  const handleRemoveProtocol = async (proto: ProtocolItem) => {
    if (!activeServer) {
      return;
    }
    const serverId = activeServer.id;
    try {
      const updated = await desktopApi.removeProtocol(serverId, proto.id);
      const selectedId = serverCache[serverId]?.selectedClientId ?? null;
      setServerCache((prev) => {
        const entry = prev[serverId] ?? EMPTY_CACHE_ENTRY;
        return {
          ...prev,
          [serverId]: {
            ...entry,
            protocols: updated,
            linksCache: {},
          },
        };
      });
      await refreshVpnStatus();
      if (selectedId !== null && updated.some((p) => p.enabled)) {
        void fetchLinksForClient(serverId, selectedId);
      }
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Failed to remove protocol.");
    }
  };

  const handleReconnectWithSplitRules = async () => {
    if (!vpnStatus.connected || vpnStatus.server_id === null) {
      return;
    }
    const next = await desktopApi.connectVpn(
      vpnStatus.server_id,
      vpnStatus.protocol ?? undefined,
      vpnStatus.routing_mode,
      vpnStatus.exit_server_id,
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
          <h1 className="text-lg font-medium">{t.common.startupError}</h1>
          <p className="mt-2 text-xs text-zinc-400">{bootError}</p>
        </div>
      </main>
    );
  }

  const tabs: { id: ScreenTab; label: string }[] = [
    { id: "vpn", label: t.tabs.vpn },
    { id: "clients", label: t.tabs.clients },
    { id: "servers", label: t.tabs.servers },
    { id: "settings", label: t.tabs.settings },
  ];

  return (
    <AnimatePresence mode="wait">
      {!activeServer ? (
        <motion.div
          key="hero-stage"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <ConnectSheet mode="hero" t={t} onConnected={handleServerConnected} />
        </motion.div>
      ) : (
        <motion.div
          key="workspace-stage"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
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
                    vpnStatus.tunnel_healthy ? "bg-[#16a34a]" : "bg-[#dc2626]"
                  }`}
                />
              )}
            </div>

            <div className="no-scrollbar flex-1 space-y-1 overflow-y-auto px-3 pb-4">
              {servers.map((srv) => {
                const isActive = srv.id === activeServer.id;
                const isVpnNode =
                  vpnStatus.connected &&
                  (vpnStatus.server_id === srv.id || vpnStatus.exit_server_id === srv.id);
                const isHidden = ipOverrides[srv.id] ?? appSettings.mask_ips;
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
                    className={`w-full cursor-pointer rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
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
                            vpnStatus.tunnel_healthy ? "bg-[#16a34a]" : "bg-[#dc2626]"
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
                      title={isHidden ? t.common.clickToRevealIp : t.common.clickToHideIp}
                      className="mono-nums mt-0.5 block max-w-full truncate text-left text-[11px] text-zinc-500 transition hover:text-zinc-300"
                    >
                      {isHidden ? MASKED_IP : srv.host}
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
                {t.common.addServer}
              </button>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col bg-[#0b0b0d]">
            <header
              data-tauri-drag-region
              className="relative z-20 flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#0b0b0d] px-8"
            >
              <h1 className="truncate text-sm font-medium text-white">{activeServer.name}</h1>

              <div className="inline-grid shrink-0 grid-cols-4 rounded-full border border-white/[0.08] bg-[#141417] p-1">
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => selectTab(tab.id)}
                      className={`relative rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                        isActive ? "text-[#0b0b0d]" : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="top-nav-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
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
                {activeTab === "vpn" && (
                  <VpnView
                    key={`vpn-${activeServer.id}`}
                    server={activeServer}
                    servers={servers}
                    selectedExitServerId={exitServerId}
                    protocols={activeCache.protocols}
                    protocolsLoaded={activeCache.loaded}
                    vpnStatus={vpnStatus}
                    splitTunnel={splitTunnel}
                    t={t}
                    onSelectExitServer={setExitServerId}
                    onVpnStatusChange={setVpnStatus}
                    onOpenServersTab={() => selectTab("servers")}
                    onOpenSplitModal={() => setShowSplitModal(true)}
                  />
                )}

                {activeTab === "clients" && (
                  <ClientsView
                    key={`clients-${activeServer.id}`}
                    server={activeServer}
                    language={appSettings.language}
                    t={t}
                    protocols={activeCache.protocols}
                    clients={activeCache.clients}
                    statsByClient={activeCache.statsByClient}
                    linksCache={activeCache.linksCache}
                    selectedClientId={activeCache.selectedClientId}
                    loadingInitial={!activeCache.loaded}
                    refreshingStats={refreshingStatsServerId === activeServer.id}
                    loadingLinksId={loadingLinksId}
                    onSelectClient={handleSelectClient}
                    onCreateClient={handleCreateClient}
                    onDeleteClient={handleDeleteClient}
                    onRefreshStats={() => refreshStatsForServer(activeServer.id)}
                    onOpenServersTab={() => selectTab("servers")}
                    onOpenQr={setActiveQr}
                    onToast={showToast}
                  />
                )}

                {activeTab === "servers" && (
                  <ProtocolsView
                    key={`servers-${activeServer.id}`}
                    protocols={activeCache.protocols}
                    loading={!activeCache.loaded}
                    t={t}
                    onInstallProtocol={handleInstallProtocol}
                    onRemoveProtocol={handleRemoveProtocol}
                  />
                )}

                {activeTab === "settings" && (
                  <SettingsView
                    key={`settings-${activeServer.id}`}
                    server={activeServer}
                    settings={appSettings}
                    t={t}
                    onSettingsChange={handleSettingsChange}
                    onServerRemoved={handleServerRemoved}
                    onToast={showToast}
                  />
                )}
              </AnimatePresence>

              <AnimatePresence>
                {toast && (
                  <motion.div
                    key={toast.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    transition={{ duration: 0.16 }}
                    className={`pointer-events-none fixed right-6 bottom-6 z-40 max-w-sm rounded-xl border px-4 py-2.5 text-xs shadow-2xl ${
                      toast.kind === "error"
                        ? "border-red-500/35 bg-[#231014] text-red-200"
                        : "border-white/12 bg-[#16161a] text-zinc-200"
                    }`}
                  >
                    {toast.text}
                  </motion.div>
                )}
              </AnimatePresence>
            </main>
          </div>

          <AnimatePresence>
            {showConnectModal && (
              <ConnectSheet
                mode="modal"
                t={t}
                onClose={() => setShowConnectModal(false)}
                onConnected={handleServerConnected}
              />
            )}
          </AnimatePresence>

          <SplitTunnelModal
            open={showSplitModal}
            state={splitTunnel}
            isConnected={vpnStatus.connected}
            t={t}
            onStateChange={setSplitTunnel}
            onApplyAndReconnect={handleReconnectWithSplitRules}
            onClose={() => setShowSplitModal(false)}
          />

          <QrModal link={activeQr} t={t} onClose={() => setActiveQr(null)} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

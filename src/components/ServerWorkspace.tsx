import { AnimatePresence, motion } from "framer-motion";
import QRCode from "qrcode";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { desktopApi } from "../services/desktopApi";
import type {
  ClientItem,
  ClientLinkItem,
  ClientLinksData,
  ClientStatItem,
  ProtocolItem,
  ServerItem,
} from "../types";

interface ServerWorkspaceProps {
  server: ServerItem;
  onServerRemoved: (id: number) => void;
  onVpnStatusChanged: () => Promise<void>;
  onOpenQr: (link: ClientLinkItem) => void;
}

type ServerSubTab = "clients" | "protocols" | "manage";

const VLESS_IDS = new Set(["vless_vision", "vless_xhttp", "vless_grpc"]);

const VLESS_FORMAT_META: Record<string, { label: string; description: string }> = {
  vless_vision: {
    label: "REALITY Vision",
    description: "Stable TCP tunnel with XTLS Vision flow and maximum client compatibility.",
  },
  vless_xhttp: {
    label: "REALITY XHTTP",
    description: "Modern HTTP/2–3 stream transport engineered for strict DPI filtering.",
  },
  vless_grpc: {
    label: "REALITY gRPC",
    description: "Multiplexed gRPC framing over REALITY for steady persistent connections.",
  },
};

const TOP_LEVEL_DESCRIPTIONS: Record<string, string> = {
  hysteria2:
    "High-speed UDP/QUIC protocol with TLS certificate pinning, ideal for unstable mobile links.",
  trojan:
    "Lightweight TLS-encrypted TCP tunnel with pinned certificate verification and broad support.",
  wireguard:
    "Fast kernel-level UDP VPN tunnel on the VPS with native .conf files and scannable QR codes.",
};

function formatDateShort(unixSec: number): string {
  if (!unixSec || unixSec <= 0) {
    return "—";
  }
  const d = new Date(unixSec * 1000);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatLastSeen(unixSec: number | null): string {
  if (!unixSec || unixSec <= 0) {
    return "No activity yet";
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const diff = Math.max(0, nowSec - unixSec);
  if (diff < 60) {
    return "Just now";
  }
  if (diff < 3600) {
    return `${Math.floor(diff / 60)}m ago`;
  }
  if (diff < 86400) {
    return `${Math.floor(diff / 3600)}h ago`;
  }
  const d = new Date(unixSec * 1000);
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function ServerWorkspace({
  server,
  onServerRemoved,
  onVpnStatusChanged,
  onOpenQr,
}: ServerWorkspaceProps) {
  const [subTab, setSubTab] = useState<ServerSubTab>("clients");
  const [protocols, setProtocols] = useState<ProtocolItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [statsByClient, setStatsByClient] = useState<Record<number, ClientStatItem>>({});
  const [loading, setLoading] = useState(true);
  const [loadingStats, setLoadingStats] = useState(false);

  const [vlessExpanded, setVlessExpanded] = useState(false);
  const [busyProtoId, setBusyProtoId] = useState<string | null>(null);
  const [busyProtoAction, setBusyProtoAction] = useState<"install" | "remove" | null>(null);
  const [confirmRemoveProtoId, setConfirmRemoveProtoId] = useState<string | null>(null);

  const [newClientName, setNewClientName] = useState("");
  const [creatingClient, setCreatingClient] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [linksCache, setLinksCache] = useState<Record<number, ClientLinksData>>({});
  const [loadingLinksId, setLoadingLinksId] = useState<number | null>(null);
  const [selectedProtoKey, setSelectedProtoKey] = useState<string | null>(null);
  const [inlineQrUrl, setInlineQrUrl] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteClientId, setConfirmDeleteClientId] = useState<number | null>(null);
  const [deletingClientId, setDeletingClientId] = useState<number | null>(null);

  const [restartingXray, setRestartingXray] = useState(false);
  const [confirmServerAction, setConfirmServerAction] = useState<"local" | "wipe" | null>(null);
  const [serverActionBusy, setServerActionBusy] = useState<"local" | "wipe" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const list = await desktopApi.getServerClientStats(server.id);
      const next: Record<number, ClientStatItem> = {};
      for (const item of list) {
        next[item.client_id] = item;
      }
      setStatsByClient(next);
    } catch {
      setStatsByClient({});
    } finally {
      setLoadingStats(false);
    }
  }, [server.id]);

  const fetchLinks = useCallback(
    async (clientId: number) => {
      setLoadingLinksId(clientId);
      setError(null);
      try {
        const data = await desktopApi.getClientLinks(server.id, clientId);
        setLinksCache((prev) => ({ ...prev, [clientId]: data }));
        setSelectedProtoKey((prev) =>
          prev && data.links.some((l) => l.protocol === prev)
            ? prev
            : (data.links[0]?.protocol ?? null),
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to generate client keys.");
      } finally {
        setLoadingLinksId(null);
      }
    },
    [server.id],
  );

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    setConfirmRemoveProtoId(null);
    setConfirmDeleteClientId(null);
    setConfirmServerAction(null);
    setLinksCache({});
    setStatsByClient({});
    setInlineQrUrl("");
    try {
      const [protoList, clientList] = await Promise.all([
        desktopApi.listProtocols(server.id),
        desktopApi.listClients(server.id),
      ]);
      setProtocols(protoList);
      setClients(clientList);
      const firstClientId = clientList[0]?.id ?? null;
      setSelectedClientId(firstClientId);
      if (firstClientId !== null && protoList.some((p) => p.enabled)) {
        void fetchLinks(firstClientId);
      }
      if (clientList.length > 0 && protoList.some((p) => p.enabled)) {
        void fetchStats();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load server data.");
    } finally {
      setLoading(false);
    }
  }, [server.id, fetchLinks, fetchStats]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const hasAnyInstalled = protocols.some((p) => p.enabled);
  const selectedClient = clients.find((c) => c.id === selectedClientId) ?? null;
  const selectedClientStats =
    selectedClientId !== null ? statsByClient[selectedClientId] : undefined;
  const activeLinksData = selectedClientId !== null ? linksCache[selectedClientId] : undefined;
  const activeLink =
    activeLinksData?.links.find((l) => l.protocol === selectedProtoKey) ??
    activeLinksData?.links[0] ??
    null;

  const vlessProtocols = useMemo(
    () => protocols.filter((p) => VLESS_IDS.has(p.id)),
    [protocols],
  );
  const otherProtocols = useMemo(
    () => protocols.filter((p) => !VLESS_IDS.has(p.id)),
    [protocols],
  );
  const installedVlessCount = useMemo(
    () => vlessProtocols.filter((p) => p.enabled).length,
    [vlessProtocols],
  );

  useEffect(() => {
    if (!activeLink) {
      setInlineQrUrl("");
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(activeLink.uri, {
      width: 460,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0b0b0d",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (!cancelled) {
          setInlineQrUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInlineQrUrl("");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeLink]);

  const handleInstallProtocol = async (proto: ProtocolItem) => {
    if (busyProtoId || serverActionBusy) {
      return;
    }
    setBusyProtoId(proto.id);
    setBusyProtoAction("install");
    setError(null);
    setNotice(null);
    try {
      const updated = await desktopApi.installProtocol(server.id, proto.id);
      setProtocols(updated);
      setLinksCache({});
      const installedItem = updated.find((item) => item.id === proto.id);
      setNotice(
        installedItem
          ? `${proto.title} installed (${installedItem.transport} :${installedItem.port}).`
          : `${proto.title} installed.`,
      );
      if (selectedClientId !== null) {
        void fetchLinks(selectedClientId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to install protocol.");
    } finally {
      setBusyProtoId(null);
      setBusyProtoAction(null);
    }
  };

  const handleRemoveProtocol = async (proto: ProtocolItem) => {
    if (busyProtoId || serverActionBusy) {
      return;
    }
    setBusyProtoId(proto.id);
    setBusyProtoAction("remove");
    setConfirmRemoveProtoId(null);
    setError(null);
    setNotice(null);
    try {
      const updated = await desktopApi.removeProtocol(server.id, proto.id);
      setProtocols(updated);
      setLinksCache({});
      setNotice(`${proto.title} removed from server.`);
      await onVpnStatusChanged();
      if (selectedClientId !== null && updated.some((p) => p.enabled)) {
        void fetchLinks(selectedClientId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove protocol.");
    } finally {
      setBusyProtoId(null);
      setBusyProtoAction(null);
    }
  };

  const handleSelectClient = (clientId: number) => {
    setSelectedClientId(clientId);
    setConfirmDeleteClientId(null);
    const cached = linksCache[clientId];
    if (cached) {
      setSelectedProtoKey(cached.links[0]?.protocol ?? null);
    } else if (hasAnyInstalled) {
      void fetchLinks(clientId);
    }
  };

  const handleCreateClient = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newClientName.trim();
    if (!trimmed) {
      return;
    }
    setCreatingClient(true);
    setError(null);
    try {
      const created = await desktopApi.createClient(server.id, trimmed);
      setClients((prev) => [...prev, created]);
      setNewClientName("");
      setSelectedClientId(created.id);
      if (hasAnyInstalled) {
        await fetchLinks(created.id);
        void fetchStats();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create client.");
    } finally {
      setCreatingClient(false);
    }
  };

  const handleDeleteClient = async (clientId: number) => {
    setDeletingClientId(clientId);
    setError(null);
    try {
      await desktopApi.deleteClient(server.id, clientId);
      const remaining = clients.filter((c) => c.id !== clientId);
      setClients(remaining);
      const nextId = remaining[0]?.id ?? null;
      setSelectedClientId(nextId);
      setConfirmDeleteClientId(null);
      if (nextId !== null && hasAnyInstalled) {
        void fetchLinks(nextId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete client.");
    } finally {
      setDeletingClientId(null);
    }
  };

  const handleRestartXray = async () => {
    setRestartingXray(true);
    setError(null);
    setNotice(null);
    try {
      await desktopApi.restartXray(server.id);
      setNotice("Xray service restarted.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to restart Xray.");
    } finally {
      setRestartingXray(false);
    }
  };

  const handleRemoveLocalServer = async () => {
    setServerActionBusy("local");
    setError(null);
    try {
      await desktopApi.deleteServer(server.id);
      onServerRemoved(server.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove server.");
      setServerActionBusy(null);
    }
  };

  const handleWipeServer = async () => {
    setServerActionBusy("wipe");
    setError(null);
    try {
      await desktopApi.wipeServer(server.id);
      onServerRemoved(server.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to wipe VPS.");
      setServerActionBusy(null);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setError("Failed to copy to clipboard.");
    }
  };

  const renderProtocolAction = (proto: ProtocolItem) => {
    const isBusy = busyProtoId === proto.id;
    const isConfirming = confirmRemoveProtoId === proto.id;

    if (proto.enabled) {
      if (isConfirming) {
        return (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busyProtoId !== null}
              onClick={() => setConfirmRemoveProtoId(null)}
              className="rounded-full border border-white/12 px-3.5 py-1.5 text-xs text-zinc-300 transition hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busyProtoId !== null}
              onClick={() => void handleRemoveProtocol(proto)}
              className="rounded-full bg-[#dc2626] px-4 py-1.5 text-xs font-medium text-white transition hover:bg-red-500"
            >
              {isBusy ? "Removing..." : "Remove"}
            </button>
          </div>
        );
      }
      return (
        <button
          type="button"
          disabled={busyProtoId !== null || serverActionBusy !== null}
          onClick={() => setConfirmRemoveProtoId(proto.id)}
          className="rounded-full border border-white/12 px-4 py-2 text-xs text-zinc-300 transition hover:border-red-500/40 hover:text-[#ff7b82] disabled:opacity-45"
        >
          {isBusy && busyProtoAction === "remove" ? "Removing..." : "Remove"}
        </button>
      );
    }

    return (
      <button
        type="button"
        disabled={busyProtoId !== null || serverActionBusy !== null}
        onClick={() => void handleInstallProtocol(proto)}
        className="rounded-full bg-white px-5 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 active:scale-[0.98] disabled:opacity-50"
      >
        {isBusy && busyProtoAction === "install" ? "Installing..." : "Install"}
      </button>
    );
  };

  const subTabs: { id: ServerSubTab; label: string }[] = [
    { id: "clients", label: "Clients" },
    { id: "protocols", label: "Protocols" },
    { id: "manage", label: "Manage" },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="flex h-full w-full flex-col overflow-hidden bg-[#0b0b0d]"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-8 pt-5">
        <div className="flex items-center gap-8">
          {subTabs.map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSubTab(tab.id);
                  setError(null);
                  setNotice(null);
                }}
                className={`relative pb-3 text-sm font-medium transition ${
                  active ? "text-white" : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {tab.label}
                {active && (
                  <motion.span
                    layoutId="server-subtab-line"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute right-0 bottom-0 left-0 h-[2px] bg-white"
                  />
                )}
              </button>
            );
          })}
        </div>

        {subTab === "clients" && clients.length > 0 && hasAnyInstalled && (
          <button
            type="button"
            disabled={loadingStats}
            onClick={() => void fetchStats()}
            className="mb-3 text-xs text-zinc-400 transition hover:text-white disabled:opacity-45"
          >
            {loadingStats ? "Refreshing..." : "Refresh stats"}
          </button>
        )}
      </div>

      {(notice || error) && (
        <div className="shrink-0 space-y-2 px-8 pt-4">
          {notice && (
            <div className="rounded-xl border border-white/10 bg-[#16161a] px-4 py-3 text-xs text-zinc-200">
              {notice}
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-950/45 px-4 py-3 text-xs text-red-200">
              {error}
            </div>
          )}
        </div>
      )}

      {subTab === "clients" && (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="flex w-[268px] shrink-0 flex-col border-r border-white/[0.08] px-5 py-5">
            <form onSubmit={handleCreateClient} className="mb-4 flex items-center gap-2">
              <input
                type="text"
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="New client"
                maxLength={48}
                disabled={creatingClient}
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#121215] px-3.5 py-2 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/40"
              />
              <button
                type="submit"
                disabled={creatingClient || !newClientName.trim()}
                className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-40"
              >
                {creatingClient ? "..." : "Add"}
              </button>
            </form>

            {loading ? (
              <div className="space-y-2 pt-1">
                {[1, 2, 3].map((idx) => (
                  <div key={idx} className="h-10 animate-pulse rounded-xl bg-[#141417]" />
                ))}
              </div>
            ) : clients.length === 0 ? (
              <div className="flex flex-1 items-center justify-center px-3 text-center text-xs text-zinc-500">
                Add a client to generate keys and track usage.
              </div>
            ) : (
              <div className="no-scrollbar flex-1 space-y-1 overflow-y-auto">
                {clients.map((client) => {
                  const isSelected = client.id === selectedClientId;
                  const stat = statsByClient[client.id];
                  return (
                    <button
                      key={client.id}
                      type="button"
                      onClick={() => handleSelectClient(client.id)}
                      className={`flex w-full [transform:translateZ(0)] items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-sm transition-colors ${
                        isSelected
                          ? "bg-white/[0.09] font-medium text-white"
                          : "bg-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                      }`}
                    >
                      <span className="truncate">{client.name}</span>
                      {stat && stat.total_bytes > 0 && (
                        <span className="mono-nums shrink-0 text-[11px] text-zinc-500">
                          {stat.total_label}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 py-6">
            {!selectedClient ? (
              <div className="flex flex-1 items-center justify-center text-center text-xs text-zinc-500">
                Select a client on the left or create a new one.
              </div>
            ) : (
              <div className="flex flex-1 flex-col space-y-6">
                <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
                  <h2 className="truncate text-lg font-medium text-white">
                    {selectedClient.name}
                  </h2>

                  <div className="flex shrink-0 items-center gap-3">
                    {activeLinksData && activeLinksData.links.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const allUris = activeLinksData.links.map((l) => l.uri).join("\n\n");
                          void copyText(`all-${selectedClient.id}`, allUris);
                        }}
                        className="rounded-full bg-white px-4 py-1.5 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200"
                      >
                        {copiedKey === `all-${selectedClient.id}` ? "Copied" : "Copy all"}
                      </button>
                    )}

                    {confirmDeleteClientId !== selectedClient.id ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteClientId(selectedClient.id)}
                        className="text-xs text-zinc-400 transition hover:text-[#ff7b82]"
                      >
                        Delete
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteClientId(null)}
                          disabled={deletingClientId === selectedClient.id}
                          className="text-xs text-zinc-400"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteClient(selectedClient.id)}
                          disabled={deletingClientId === selectedClient.id}
                          className="rounded-full bg-[#dc2626] px-3.5 py-1 text-xs font-medium text-white"
                        >
                          {deletingClientId === selectedClient.id ? "..." : "Delete"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-6 border-b border-white/[0.08] pb-5">
                  <div>
                    <p className="text-[11px] text-zinc-500">Traffic spent</p>
                    <p className="mono-nums mt-1 text-sm font-medium text-white">
                      {loadingStats && !selectedClientStats
                        ? "..."
                        : (selectedClientStats?.total_label ?? "0 B")}
                    </p>
                    {selectedClientStats && selectedClientStats.total_bytes > 0 && (
                      <p className="mono-nums mt-0.5 text-[11px] text-zinc-500">
                        ↑ {selectedClientStats.uplink_label} · ↓ {selectedClientStats.downlink_label}
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-[11px] text-zinc-500">Last active</p>
                    <p className="mt-1 text-sm font-medium text-white">
                      {loadingStats && !selectedClientStats
                        ? "..."
                        : formatLastSeen(selectedClientStats?.last_seen_at ?? null)}
                    </p>
                  </div>

                  <div>
                    <p className="text-[11px] text-zinc-500">Created</p>
                    <p className="mt-1 text-sm font-medium text-white">
                      {formatDateShort(selectedClient.created_at)}
                    </p>
                  </div>
                </div>

                {!hasAnyInstalled ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-3 py-14 text-center">
                    <p className="text-xs text-zinc-500">
                      Install a protocol first to generate access keys.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSubTab("protocols")}
                      className="rounded-full bg-white px-4 py-1.5 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200"
                    >
                      Open Protocols
                    </button>
                  </div>
                ) : loadingLinksId === selectedClient.id ? (
                  <div className="py-14 text-center text-xs text-zinc-500">Generating keys...</div>
                ) : !activeLinksData || activeLinksData.links.length === 0 ? (
                  <div className="py-14 text-center text-xs text-zinc-500">
                    No active protocols on this server.
                  </div>
                ) : (
                  <div className="grid flex-1 grid-cols-12 items-start gap-8">
                    <div className="col-span-12 space-y-2.5 xl:col-span-7">
                      {activeLinksData.links.map((link) => {
                        const isSelectedLink = activeLink?.protocol === link.protocol;
                        const copyId = `${selectedClient.id}-${link.protocol}`;
                        const isWireGuard = link.protocol === "wireguard";
                        const previewLine = isWireGuard
                          ? link.uri.replace(/\n+/g, " · ")
                          : link.uri;
                        return (
                          <div
                            key={link.protocol}
                            onClick={() => setSelectedProtoKey(link.protocol)}
                            className={`cursor-pointer rounded-xl border px-4 py-3.5 transition ${
                              isSelectedLink
                                ? "border-white/25 bg-white/[0.06]"
                                : "border-white/[0.07] bg-[#111114] hover:border-white/15"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-white">{link.title}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void copyText(copyId, link.uri);
                                }}
                                className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-white transition hover:bg-white/20"
                              >
                                {copiedKey === copyId
                                  ? "Copied"
                                  : isWireGuard
                                    ? "Copy config"
                                    : "Copy"}
                              </button>
                            </div>
                            <p className="mono-nums mt-2 truncate text-[11px] text-zinc-500">
                              {previewLine}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    <div className="col-span-12 flex flex-col items-center justify-center rounded-2xl border border-white/[0.07] bg-[#111114] p-6 xl:col-span-5">
                      <p className="truncate text-xs font-medium text-zinc-300">
                        {activeLink?.title}
                      </p>

                      <div className="my-5 flex aspect-square w-full max-w-[230px] items-center justify-center overflow-hidden rounded-xl bg-white p-3">
                        {inlineQrUrl ? (
                          <img
                            src={inlineQrUrl}
                            alt={activeLink?.label ?? "QR"}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <span className="text-xs text-zinc-500">...</span>
                        )}
                      </div>

                      {activeLink && (
                        <button
                          type="button"
                          onClick={() => onOpenQr(activeLink)}
                          className="text-xs text-zinc-400 transition hover:text-white"
                        >
                          Fullscreen
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === "protocols" && (
        <div className="flex-1 overflow-y-auto px-8 py-6">
          <div className="max-w-[1040px] divide-y divide-white/[0.08]">
            {loading ? (
              <div className="space-y-4 py-4">
                {[1, 2, 3, 4].map((idx) => (
                  <div key={idx} className="h-20 animate-pulse rounded-xl bg-[#141417]" />
                ))}
              </div>
            ) : (
              <>
                <div className="py-5">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setVlessExpanded((prev) => !prev)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setVlessExpanded((prev) => !prev);
                      }
                    }}
                    className="flex cursor-pointer items-center justify-between gap-6"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-3">
                        <h3 className="text-[15px] font-medium text-white">VLESS</h3>
                        <span className="mono-nums text-xs text-zinc-500">
                          REALITY · 3 formats
                        </span>
                        {installedVlessCount > 0 && (
                          <span className="rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-0.5 text-[11px] text-zinc-200">
                            {installedVlessCount} installed
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-400">
                        Modern XTLS protocol with REALITY TLS camouflage. Click to choose Vision,
                        XHTTP, or gRPC transport format.
                      </p>
                    </div>

                    <span className="shrink-0 rounded-full border border-white/12 px-4 py-2 text-xs text-zinc-300 transition hover:border-white/25 hover:text-white">
                      {vlessExpanded ? "Hide formats" : "Formats"}
                    </span>
                  </div>

                  <AnimatePresence initial={false}>
                    {vlessExpanded && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.18 }}
                        className="overflow-hidden"
                      >
                        <div className="mt-4 divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#111114] px-5">
                          {vlessProtocols.map((proto) => {
                            const meta = VLESS_FORMAT_META[proto.id];
                            return (
                              <div
                                key={proto.id}
                                className="flex items-center justify-between gap-6 py-4"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-3">
                                    <h4 className="text-sm font-medium text-white">
                                      {meta?.label ?? proto.title}
                                    </h4>
                                    <span className="mono-nums text-xs text-zinc-500">
                                      {proto.transport} :{proto.port}
                                    </span>
                                    {proto.enabled && (
                                      <span className="rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-0.5 text-[11px] text-zinc-200">
                                        Installed
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 max-w-xl text-xs text-zinc-400">
                                    {meta?.description ?? ""}
                                  </p>
                                </div>
                                <div className="shrink-0">{renderProtocolAction(proto)}</div>
                              </div>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {otherProtocols.map((proto) => (
                  <div
                    key={proto.id}
                    className="flex items-center justify-between gap-6 py-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-3">
                        <h3 className="text-[15px] font-medium text-white">{proto.title}</h3>
                        <span className="mono-nums text-xs text-zinc-500">
                          {proto.transport} :{proto.port}
                        </span>
                        {proto.enabled && (
                          <span className="rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-0.5 text-[11px] text-zinc-200">
                            Installed
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-400">
                        {TOP_LEVEL_DESCRIPTIONS[proto.id] ?? ""}
                      </p>
                    </div>

                    <div className="shrink-0">{renderProtocolAction(proto)}</div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {subTab === "manage" && (
        <div className="flex-1 overflow-y-auto px-8 py-6">
          <div className="max-w-[1040px] divide-y divide-white/[0.08]">
            <div className="flex items-center justify-between gap-6 py-5">
              <div>
                <p className="text-sm font-medium text-white">Restart Xray service</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Validate config and restart Xray-core on the remote server.
                </p>
              </div>
              <button
                type="button"
                disabled={restartingXray || serverActionBusy !== null}
                onClick={() => void handleRestartXray()}
                className="shrink-0 rounded-full border border-white/14 px-4 py-2 text-xs text-white transition hover:bg-white/[0.08] disabled:opacity-45"
              >
                {restartingXray ? "Restarting..." : "Restart"}
              </button>
            </div>

            <div className="flex items-center justify-between gap-6 py-5">
              <div>
                <p className="text-sm font-medium text-[#e87074]">Remove server from app</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Delete this entry locally without touching files or protocols on the VPS.
                </p>
              </div>
              {confirmServerAction === "local" ? (
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={serverActionBusy !== null}
                    onClick={() => setConfirmServerAction(null)}
                    className="rounded-full border border-white/12 px-3.5 py-1.5 text-xs text-zinc-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={serverActionBusy !== null}
                    onClick={() => void handleRemoveLocalServer()}
                    className="rounded-full bg-[#dc2626] px-4 py-1.5 text-xs font-medium text-white"
                  >
                    {serverActionBusy === "local" ? "Removing..." : "Confirm"}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={serverActionBusy !== null}
                  onClick={() => setConfirmServerAction("local")}
                  className="shrink-0 text-xs font-medium text-[#e87074] transition hover:text-[#ff8f93]"
                >
                  Remove
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-6 py-5">
              <div>
                <p className="text-sm font-medium text-[#e87074]">Wipe server from iuo</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Uninstall Xray-core, WireGuard (wg0), configs, certificates, and iuo’s SSH key
                  from the VPS, then remove from app.
                </p>
              </div>
              {confirmServerAction === "wipe" ? (
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={serverActionBusy !== null}
                    onClick={() => setConfirmServerAction(null)}
                    className="rounded-full border border-white/12 px-3.5 py-1.5 text-xs text-zinc-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={serverActionBusy !== null}
                    onClick={() => void handleWipeServer()}
                    className="rounded-full bg-[#dc2626] px-4 py-1.5 text-xs font-medium text-white"
                  >
                    {serverActionBusy === "wipe" ? "Wiping..." : "Wipe VPS"}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={serverActionBusy !== null}
                  onClick={() => setConfirmServerAction("wipe")}
                  className="shrink-0 text-xs font-medium text-[#e87074] transition hover:text-[#ff8f93]"
                >
                  Wipe
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}

import { motion } from "framer-motion";
import QRCode from "qrcode";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { desktopApi } from "../services/desktopApi";
import type { ClientItem, ClientLinkItem, ClientLinksData, ProtocolItem, ServerItem } from "../types";

interface ServerWorkspaceProps {
  server: ServerItem;
  onServerRemoved: (id: number) => void;
  onVpnStatusChanged: () => Promise<void>;
  onOpenQr: (link: ClientLinkItem) => void;
}

type ServerSubTab = "protocols" | "clients" | "manage";

const PROTOCOL_DESCRIPTIONS: Record<string, string> = {
  vless_vision:
    "Stable TCP tunnel with REALITY TLS camouflage. High compatibility and reliable performance.",
  vless_xhttp:
    "Modern HTTP/2-3 transport over REALITY engineered for strict DPI environments.",
  hysteria2:
    "High-speed UDP/QUIC protocol with self-signed TLS certificate pinning for mobile networks.",
};

export function ServerWorkspace({
  server,
  onServerRemoved,
  onVpnStatusChanged,
  onOpenQr,
}: ServerWorkspaceProps) {
  const [subTab, setSubTab] = useState<ServerSubTab>("protocols");
  const [protocols, setProtocols] = useState<ProtocolItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [loading, setLoading] = useState(true);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load server data.");
    } finally {
      setLoading(false);
    }
  }, [server.id, fetchLinks]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const hasAnyInstalled = protocols.some((p) => p.enabled);
  const selectedClient = clients.find((c) => c.id === selectedClientId) ?? null;
  const activeLinksData = selectedClientId !== null ? linksCache[selectedClientId] : undefined;
  const activeLink =
    activeLinksData?.links.find((l) => l.protocol === selectedProtoKey) ??
    activeLinksData?.links[0] ??
    null;

  useEffect(() => {
    if (!activeLink) {
      setInlineQrUrl("");
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(activeLink.uri, {
      width: 440,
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

  const subTabs: { id: ServerSubTab; label: string }[] = [
    { id: "protocols", label: "Protocols" },
    { id: "clients", label: "Clients" },
    { id: "manage", label: "Manage" },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto w-full max-w-[920px] space-y-6"
    >
      <div className="flex items-center gap-8 border-b border-white/[0.08]">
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

      {subTab === "protocols" && (
        <div className="divide-y divide-white/[0.08]">
          {loading ? (
            <div className="space-y-4 py-4">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="h-20 animate-pulse rounded-xl bg-[#141417]" />
              ))}
            </div>
          ) : (
            protocols.map((proto) => {
              const isBusy = busyProtoId === proto.id;
              const isConfirming = confirmRemoveProtoId === proto.id;

              return (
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
                      {PROTOCOL_DESCRIPTIONS[proto.id] ?? ""}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {proto.enabled ? (
                      isConfirming ? (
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
                      ) : (
                        <button
                          type="button"
                          disabled={busyProtoId !== null || serverActionBusy !== null}
                          onClick={() => setConfirmRemoveProtoId(proto.id)}
                          className="rounded-full border border-white/12 px-4 py-2 text-xs text-zinc-300 transition hover:border-red-500/40 hover:text-[#ff7b82] disabled:opacity-45"
                        >
                          {isBusy && busyProtoAction === "remove" ? "Removing..." : "Remove"}
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        disabled={busyProtoId !== null || serverActionBusy !== null}
                        onClick={() => void handleInstallProtocol(proto)}
                        className="rounded-full bg-white px-5 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 active:scale-[0.98] disabled:opacity-50"
                      >
                        {isBusy && busyProtoAction === "install" ? "Installing..." : "Install"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {subTab === "clients" && (
        <div className="grid min-h-[440px] grid-cols-12 gap-5">
          <div className="col-span-12 flex flex-col rounded-2xl border border-white/[0.08] bg-[#121215] p-4 lg:col-span-4">
            <form onSubmit={handleCreateClient} className="mb-4 flex items-center gap-2">
              <input
                type="text"
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="New client"
                maxLength={48}
                disabled={creatingClient}
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0b0b0d] px-3.5 py-2 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/50"
              />
              <button
                type="submit"
                disabled={creatingClient || !newClientName.trim()}
                className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-40"
              >
                {creatingClient ? "..." : "Add"}
              </button>
            </form>

            {clients.length === 0 ? (
              <div className="flex flex-1 items-center justify-center px-4 py-10 text-center text-xs text-zinc-500">
                Add a client to generate keys and QR codes.
              </div>
            ) : (
              <div className="flex-1 space-y-1 overflow-y-auto">
                {clients.map((client) => {
                  const isSelected = client.id === selectedClientId;
                  return (
                    <button
                      key={client.id}
                      type="button"
                      onClick={() => handleSelectClient(client.id)}
                      className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm transition ${
                        isSelected
                          ? "bg-white text-[#0b0b0d] font-medium"
                          : "text-zinc-300 hover:bg-white/[0.05] hover:text-white"
                      }`}
                    >
                      <span className="truncate">{client.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="col-span-12 flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121215] p-6 lg:col-span-8">
            {!selectedClient ? (
              <div className="flex flex-1 items-center justify-center text-center text-xs text-zinc-500">
                Select a client on the left or create a new one.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                  <h3 className="truncate text-base font-medium text-white">
                    {selectedClient.name}
                  </h3>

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

                {!hasAnyInstalled ? (
                  <div className="py-16 text-center text-xs text-zinc-500">
                    Install a protocol first to generate keys.
                  </div>
                ) : loadingLinksId === selectedClient.id ? (
                  <div className="py-16 text-center text-xs text-zinc-500">Generating keys...</div>
                ) : !activeLinksData || activeLinksData.links.length === 0 ? (
                  <div className="py-16 text-center text-xs text-zinc-500">
                    No active protocols on this server.
                  </div>
                ) : (
                  <div className="mt-5 grid flex-1 grid-cols-12 gap-5">
                    <div className="col-span-12 space-y-2.5 md:col-span-7">
                      {activeLinksData.links.map((link) => {
                        const isSelectedLink = activeLink?.protocol === link.protocol;
                        const copyId = `${selectedClient.id}-${link.protocol}`;
                        return (
                          <div
                            key={link.protocol}
                            onClick={() => setSelectedProtoKey(link.protocol)}
                            className={`cursor-pointer rounded-xl border p-4 transition ${
                              isSelectedLink
                                ? "border-white/30 bg-white/[0.06]"
                                : "border-white/[0.07] bg-[#0b0b0d] hover:border-white/15"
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
                                {copiedKey === copyId ? "Copied" : "Copy"}
                              </button>
                            </div>
                            <p className="mono-nums mt-2 truncate text-[11px] text-zinc-500">
                              {link.uri}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    <div className="col-span-12 flex flex-col items-center justify-between rounded-2xl border border-white/[0.07] bg-[#0b0b0d] p-5 md:col-span-5">
                      <p className="truncate text-xs font-medium text-zinc-300">
                        {activeLink?.title}
                      </p>

                      <div className="my-4 flex aspect-square w-full max-w-[205px] items-center justify-center overflow-hidden rounded-xl bg-white p-2.5">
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
              </>
            )}
          </div>
        </div>
      )}

      {subTab === "manage" && (
        <div className="divide-y divide-white/[0.08]">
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
                Uninstall Xray-core, remove configs, certificates, and iuo’s SSH key from the VPS,
                then remove from app.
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
      )}
    </motion.div>
  );
}

import { AnimatePresence, motion } from "framer-motion";
import QRCode from "qrcode";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { desktopApi } from "../services/desktopApi";
import type { ClientItem, ClientLinkItem, ClientLinksData, ProtocolItem, ServerItem } from "../types";

interface ServerWorkspaceProps {
  server: ServerItem;
  onServerRemoved: (id: number) => void;
  onOpenQr: (link: ClientLinkItem) => void;
}

const PROTOCOL_HINTS: Record<string, string> = {
  vless_vision: "Стабильный TCP с маскировкой REALITY",
  vless_xhttp: "Транспорт HTTP/2–3 поверх REALITY для обхода DPI",
  hysteria2: "Скоростной UDP/QUIC для мобильных сетей",
};

export function ServerWorkspace({
  server,
  onServerRemoved,
  onOpenQr,
}: ServerWorkspaceProps) {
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

  const [showServerActions, setShowServerActions] = useState(false);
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
        setError(err instanceof Error ? err.message : "Не удалось получить ключи клиента.");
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
    setShowServerActions(false);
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
      setError(err instanceof Error ? err.message : "Не удалось загрузить данные сервера.");
    } finally {
      setLoading(false);
    }
  }, [server.id, fetchLinks]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const installedProtocols = protocols.filter((p) => p.enabled);
  const hasAnyInstalled = installedProtocols.length > 0;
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
        dark: "#020826",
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
          ? `${proto.title} установлен (${installedItem.transport} :${installedItem.port}).`
          : `${proto.title} установлен.`,
      );
      if (selectedClientId !== null) {
        void fetchLinks(selectedClientId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось установить протокол.");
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
      setNotice(`${proto.title} удалён с сервера.`);
      if (selectedClientId !== null && updated.some((p) => p.enabled)) {
        void fetchLinks(selectedClientId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось удалить протокол.");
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
      setError(err instanceof Error ? err.message : "Не удалось создать клиента.");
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
      setError(err instanceof Error ? err.message : "Не удалось удалить клиента.");
    } finally {
      setDeletingClientId(null);
    }
  };

  const handleRemoveLocalServer = async () => {
    setServerActionBusy("local");
    setError(null);
    try {
      await desktopApi.deleteServer(server.id);
      onServerRemoved(server.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось убрать сервер из списка.");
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
      setError(err instanceof Error ? err.message : "Не удалось очистить сервер.");
      setServerActionBusy(null);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setError("Не удалось скопировать в буфер обмена.");
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-[#020826]">
      <header
        data-tauri-drag-region
        className="flex h-14 shrink-0 items-center justify-between border-b border-[#6e90ff]/14 px-8"
      >
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="truncate text-base font-medium text-white">{server.name}</h1>
          <span className="mono-nums truncate text-xs text-[#7c9aff]">
            {server.username}@{server.host}:{server.port}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowServerActions((prev) => !prev)}
          disabled={serverActionBusy !== null}
          className="shrink-0 text-xs text-[#8da8ff] transition hover:text-white disabled:opacity-50"
        >
          {showServerActions ? "Закрыть" : "Удалить сервер"}
        </button>
      </header>

      <main className="flex-1 overflow-y-auto px-8 py-7">
        <div className="mx-auto w-full max-w-[1180px] space-y-6">
          <AnimatePresence>
            {showServerActions && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#6e90ff]/24 bg-[#051042] px-5 py-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">Удаление «{server.name}»</p>
                    <p className="mt-0.5 text-xs text-[#95b0ff]">
                      Можно убрать только из списка или полностью удалить Xray, конфиги и ключ iuo с
                      самого VPS.
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleRemoveLocalServer()}
                      disabled={serverActionBusy !== null}
                      className="rounded-full border border-[#6e90ff]/35 px-4 py-2 text-xs font-medium text-white transition hover:border-white disabled:opacity-50"
                    >
                      {serverActionBusy === "local" ? "Удаление..." : "Убрать из списка"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleWipeServer()}
                      disabled={serverActionBusy !== null}
                      className="rounded-full bg-red-500 px-4 py-2 text-xs font-medium text-white transition hover:bg-red-400 disabled:opacity-50"
                    >
                      {serverActionBusy === "wipe" ? "Очистка VPS..." : "Очистить VPS и удалить"}
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {notice && (
            <div className="rounded-xl bg-[#0e32ff]/25 px-4 py-3 text-xs text-[#dce6ff]">
              {notice}
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-red-500/20 px-4 py-3 text-xs text-red-100">{error}</div>
          )}

          {loading ? (
            <div className="grid grid-cols-3 gap-4">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-36 animate-pulse rounded-2xl bg-[#051042]"
                />
              ))}
            </div>
          ) : !hasAnyInstalled ? (
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24 }}
              className="py-10"
            >
              <h2 className="text-2xl font-medium tracking-tight text-white">
                Выберите протокол для установки
              </h2>
              <p className="mt-2 text-sm text-[#8da8ff]">
                Нажмите «Установить» — протокол сразу развернётся на сервере.
              </p>

              <div className="mt-7 grid grid-cols-1 gap-4 lg:grid-cols-3">
                {protocols.map((proto) => {
                  const isInstalling = busyProtoId === proto.id && busyProtoAction === "install";
                  return (
                    <div
                      key={proto.id}
                      className="flex min-h-[210px] flex-col justify-between rounded-2xl bg-[#051042] p-6"
                    >
                      <div>
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="text-base font-medium text-white">{proto.title}</h3>
                          <span className="mono-nums text-xs text-[#7c9aff]">
                            {proto.transport} :{proto.port}
                          </span>
                        </div>
                        <p className="mt-2.5 text-xs leading-relaxed text-[#9cb4ff]">
                          {PROTOCOL_HINTS[proto.id] ?? ""}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={busyProtoId !== null || serverActionBusy !== null}
                        onClick={() => void handleInstallProtocol(proto)}
                        className="mt-6 w-full rounded-full bg-white py-2.5 text-xs font-medium text-[#020826] transition hover:bg-[#dfe8ff] active:scale-[0.99] disabled:opacity-55"
                      >
                        {isInstalling ? "Установка..." : "Установить"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </motion.section>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22 }}
              className="space-y-6"
            >
              <section>
                <div className="mb-3 flex items-baseline justify-between">
                  <h2 className="text-xs font-medium uppercase tracking-[0.16em] text-[#7c9aff]">
                    Протоколы
                  </h2>
                  <span className="mono-nums text-xs text-[#7c9aff]">
                    {installedProtocols.length} / {protocols.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
                  {protocols.map((proto) => {
                    const isBusy = busyProtoId === proto.id;
                    const isConfirming = confirmRemoveProtoId === proto.id;

                    return (
                      <div
                        key={proto.id}
                        className={`flex flex-col justify-between rounded-2xl p-5 transition ${
                          proto.enabled ? "bg-[#0d2eff] text-white" : "bg-[#051042] text-white"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-medium text-white">{proto.title}</h3>
                            <p
                              className={`mono-nums mt-1 text-xs ${
                                proto.enabled ? "text-white/80" : "text-[#7c9aff]"
                              }`}
                            >
                              {proto.transport} :{proto.port}
                            </p>
                          </div>

                          {proto.enabled && (
                            <span className="rounded-full bg-white/18 px-2.5 py-0.5 text-[11px] font-medium text-white">
                              Установлен
                            </span>
                          )}
                        </div>

                        <div className="mt-5">
                          {proto.enabled ? (
                            isConfirming ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={busyProtoId !== null}
                                  onClick={() => setConfirmRemoveProtoId(null)}
                                  className="flex-1 rounded-full bg-white/15 py-2 text-xs text-white transition hover:bg-white/25"
                                >
                                  Отмена
                                </button>
                                <button
                                  type="button"
                                  disabled={busyProtoId !== null}
                                  onClick={() => void handleRemoveProtocol(proto)}
                                  className="flex-1 rounded-full bg-white py-2 text-xs font-medium text-[#020826] transition hover:bg-[#dfe8ff]"
                                >
                                  {isBusy ? "Удаление..." : "Удалить"}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busyProtoId !== null || serverActionBusy !== null}
                                onClick={() => setConfirmRemoveProtoId(proto.id)}
                                className="w-full rounded-full bg-white/14 py-2 text-xs font-medium text-white transition hover:bg-white/24 disabled:opacity-50"
                              >
                                {isBusy && busyProtoAction === "remove"
                                  ? "Удаление..."
                                  : "Удалить протокол"}
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              disabled={busyProtoId !== null || serverActionBusy !== null}
                              onClick={() => void handleInstallProtocol(proto)}
                              className="w-full rounded-full bg-white py-2 text-xs font-medium text-[#020826] transition hover:bg-[#dfe8ff] active:scale-[0.99] disabled:opacity-50"
                            >
                              {isBusy && busyProtoAction === "install"
                                ? "Установка..."
                                : "Установить"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section>
                <div className="mb-3 flex items-baseline justify-between">
                  <h2 className="text-xs font-medium uppercase tracking-[0.16em] text-[#7c9aff]">
                    Клиенты и ключи
                  </h2>
                  <span className="mono-nums text-xs text-[#7c9aff]">{clients.length}</span>
                </div>

                <div className="grid min-h-[430px] grid-cols-12 gap-4">
                  <div className="col-span-12 flex flex-col rounded-2xl bg-[#051042] p-4 lg:col-span-4">
                    <form onSubmit={handleCreateClient} className="mb-4 flex items-center gap-2">
                      <input
                        type="text"
                        value={newClientName}
                        onChange={(e) => setNewClientName(e.target.value)}
                        placeholder="Новый клиент"
                        maxLength={48}
                        disabled={creatingClient}
                        className="min-w-0 flex-1 rounded-xl border border-[#6e90ff]/24 bg-[#020826] px-3.5 py-2 text-xs text-white placeholder-[#5e78c4] outline-none transition focus:border-white"
                      />
                      <button
                        type="submit"
                        disabled={creatingClient || !newClientName.trim()}
                        className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-medium text-[#020826] transition hover:bg-[#dfe8ff] disabled:opacity-45"
                      >
                        {creatingClient ? "..." : "Добавить"}
                      </button>
                    </form>

                    {clients.length === 0 ? (
                      <div className="flex flex-1 items-center justify-center px-4 py-10 text-center text-xs text-[#7c9aff]">
                        Добавьте клиента, чтобы получить ключи и QR-код.
                      </div>
                    ) : (
                      <div className="flex-1 space-y-1.5 overflow-y-auto">
                        {clients.map((client) => {
                          const isSelected = client.id === selectedClientId;
                          return (
                            <button
                              key={client.id}
                              type="button"
                              onClick={() => handleSelectClient(client.id)}
                              className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left text-sm transition ${
                                isSelected
                                  ? "bg-[#0d2eff] font-medium text-white"
                                  : "bg-[#030b31] text-[#b8cbff] hover:bg-[#081960] hover:text-white"
                              }`}
                            >
                              <span className="truncate">{client.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="col-span-12 flex flex-col justify-between rounded-2xl bg-[#051042] p-6 lg:col-span-8">
                    {!selectedClient ? (
                      <div className="flex flex-1 items-center justify-center text-center text-xs text-[#7c9aff]">
                        Выберите клиента слева или создайте нового.
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-3 border-b border-[#6e90ff]/16 pb-4">
                          <h3 className="truncate text-lg font-medium text-white">
                            {selectedClient.name}
                          </h3>

                          <div className="flex shrink-0 items-center gap-3">
                            {activeLinksData && activeLinksData.links.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const allUris = activeLinksData.links
                                    .map((l) => l.uri)
                                    .join("\n\n");
                                  void copyText(`all-${selectedClient.id}`, allUris);
                                }}
                                className="rounded-full bg-white px-4 py-2 text-xs font-medium text-[#020826] transition hover:bg-[#dfe8ff]"
                              >
                                {copiedKey === `all-${selectedClient.id}`
                                  ? "Скопировано"
                                  : "Скопировать все"}
                              </button>
                            )}

                            {confirmDeleteClientId !== selectedClient.id ? (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteClientId(selectedClient.id)}
                                className="text-xs text-[#8da8ff] transition hover:text-red-300"
                              >
                                Удалить
                              </button>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteClientId(null)}
                                  disabled={deletingClientId === selectedClient.id}
                                  className="text-xs text-[#8da8ff]"
                                >
                                  Отмена
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteClient(selectedClient.id)}
                                  disabled={deletingClientId === selectedClient.id}
                                  className="rounded-full bg-red-500 px-3.5 py-1.5 text-xs font-medium text-white"
                                >
                                  {deletingClientId === selectedClient.id ? "..." : "Удалить"}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {loadingLinksId === selectedClient.id ? (
                          <div className="py-16 text-center text-xs text-[#8da8ff]">
                            Генерация ключей...
                          </div>
                        ) : !activeLinksData || activeLinksData.links.length === 0 ? (
                          <div className="py-16 text-center text-xs text-[#8da8ff]">
                            Нет активных протоколов для этого клиента.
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
                                    className={`cursor-pointer rounded-xl p-4 transition ${
                                      isSelectedLink
                                        ? "bg-[#0d2eff]/30 ring-1 ring-[#4f7bff]"
                                        : "bg-[#020826] hover:bg-[#030d38]"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs font-medium text-white">
                                        {link.title}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void copyText(copyId, link.uri);
                                        }}
                                        className="rounded-full bg-white/12 px-3 py-1 text-[11px] text-white transition hover:bg-white/24"
                                      >
                                        {copiedKey === copyId ? "Скопировано" : "Копировать"}
                                      </button>
                                    </div>
                                    <p className="mono-nums mt-2 truncate text-[11px] text-[#8da8ff]">
                                      {link.uri}
                                    </p>
                                  </div>
                                );
                              })}
                            </div>

                            <div className="col-span-12 flex flex-col items-center justify-between rounded-2xl bg-[#020826] p-5 md:col-span-5">
                              <p className="truncate text-xs font-medium text-[#b8cbff]">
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
                                  <span className="text-xs text-[#020826]">...</span>
                                )}
                              </div>

                              {activeLink && (
                                <button
                                  type="button"
                                  onClick={() => onOpenQr(activeLink)}
                                  className="text-xs text-[#8da8ff] transition hover:text-white"
                                >
                                  На весь экран
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </section>
            </motion.div>
          )}
        </div>
      </main>
    </div>
  );
}

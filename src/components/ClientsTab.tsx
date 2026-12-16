import { motion } from "framer-motion";
import { Check, Copy, Maximize2, Plus, QrCode, Trash2, Users } from "lucide-react";
import QRCode from "qrcode";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { desktopApi } from "../services/desktopApi";
import type { ClientItem, ClientLinkItem, ClientLinksData, ServerItem } from "../types";

interface ClientsTabProps {
  server: ServerItem;
  onSelectQr: (link: ClientLinkItem) => void;
}

export function ClientsTab({ server, onSelectQr }: ClientsTabProps) {
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [linksCache, setLinksCache] = useState<Record<number, ClientLinksData>>({});
  const [loadingLinksId, setLoadingLinksId] = useState<number | null>(null);
  const [selectedProtocolKey, setSelectedProtocolKey] = useState<string | null>(null);
  const [inlineQrUrl, setInlineQrUrl] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchLinks = useCallback(
    async (clientId: number) => {
      setLoadingLinksId(clientId);
      setError(null);
      try {
        const data = await desktopApi.getClientLinks(server.id, clientId);
        setLinksCache((prev) => ({ ...prev, [clientId]: data }));
        setSelectedProtocolKey(data.links[0]?.protocol ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Не удалось получить ключи клиента.");
      } finally {
        setLoadingLinksId(null);
      }
    },
    [server.id],
  );

  const loadClients = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await desktopApi.listClients(server.id);
      setClients(list);
      const firstId = list[0]?.id ?? null;
      setSelectedId(firstId);
      if (firstId !== null) {
        void fetchLinks(firstId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить клиентов.");
    } finally {
      setLoading(false);
    }
  }, [server.id, fetchLinks]);

  useEffect(() => {
    setLinksCache({});
    setConfirmDeleteId(null);
    setSelectedProtocolKey(null);
    setInlineQrUrl("");
    void loadClients();
  }, [loadClients]);

  const selectedClient = clients.find((c) => c.id === selectedId) ?? null;
  const activeLinksData = selectedId !== null ? linksCache[selectedId] : undefined;
  const activeLink =
    activeLinksData?.links.find((l) => l.protocol === selectedProtocolKey) ??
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
        dark: "#000000",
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

  const handleSelectClient = (clientId: number) => {
    setSelectedId(clientId);
    setConfirmDeleteId(null);
    const cached = linksCache[clientId];
    if (cached) {
      setSelectedProtocolKey(cached.links[0]?.protocol ?? null);
    } else {
      void fetchLinks(clientId);
    }
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const created = await desktopApi.createClient(server.id, trimmed);
      setClients((prev) => [...prev, created]);
      setNewName("");
      setSelectedId(created.id);
      await fetchLinks(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось создать клиента.");
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (clientId: number) => {
    setDeletingId(clientId);
    setError(null);
    try {
      await desktopApi.deleteClient(server.id, clientId);
      const remaining = clients.filter((c) => c.id !== clientId);
      setClients(remaining);
      const nextId = remaining[0]?.id ?? null;
      setSelectedId(nextId);
      setConfirmDeleteId(null);
      if (nextId !== null) {
        void fetchLinks(nextId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось удалить клиента.");
    } finally {
      setDeletingId(null);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setError("Не удалось скопировать текст в буфер обмена.");
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-4"
    >
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      <div className="grid min-h-[560px] grid-cols-12 gap-4">
        <section className="obsidian-card col-span-12 flex flex-col rounded-2xl p-4 lg:col-span-4">
          <div className="mb-3 flex items-center justify-between px-1">
            <span className="mono-nums text-[10px] uppercase tracking-[0.2em] text-zinc-500">
              001 // СПИСОК КЛИЕНТОВ
            </span>
            <span className="mono-nums text-[11px] text-zinc-400">{clients.length}</span>
          </div>

          <form onSubmit={handleCreate} className="mb-4 flex items-center gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Новый клиент..."
              maxLength={48}
              disabled={creating}
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/90 px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none transition focus:border-[#3b6bff]"
            />
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              className="flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-2 text-xs font-medium text-black transition hover:bg-zinc-200 active:scale-[0.98] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{creating ? "..." : "Добавить"}</span>
            </button>
          </form>

          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-14 animate-pulse rounded-xl border border-white/8 bg-white/[0.03]"
                />
              ))}
            </div>
          ) : clients.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/40 px-5 py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04]">
                <Users className="h-4 w-4 text-zinc-400" />
              </div>
              <p className="mt-3 text-xs font-medium text-white">Клиентов пока нет</p>
              <p className="mt-1 text-[11px] text-zinc-500">
                Один профиль сразу получает ключи для всех активных протоколов.
              </p>
            </div>
          ) : (
            <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
              {clients.map((client, idx) => {
                const isSelected = client.id === selectedId;
                return (
                  <button
                    key={client.id}
                    type="button"
                    onClick={() => handleSelectClient(client.id)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition ${
                      isSelected
                        ? "border-[#3b6bff]/50 bg-[#2e5bff]/14 text-white"
                        : "border-white/[0.06] bg-black/50 text-zinc-300 hover:border-white/15 hover:bg-white/[0.03]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-medium ${
                          isSelected
                            ? "border-[#5d84ff]/60 bg-[#2e5bff]/30 text-white"
                            : "border-white/12 bg-white/[0.05] text-zinc-300"
                        }`}
                      >
                        {client.name.slice(0, 1).toUpperCase()}
                      </div>
                      <span className="truncate text-sm font-medium">{client.name}</span>
                    </div>
                    <span className="mono-nums shrink-0 text-[10px] text-zinc-500">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="obsidian-card col-span-12 flex flex-col justify-between rounded-2xl p-6 lg:col-span-8">
          {!selectedClient ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <QrCode className="h-9 w-9 text-zinc-700" />
              <p className="mt-3 text-sm font-medium text-zinc-300">Выберите или создайте клиента</p>
              <p className="mt-1 max-w-sm text-xs text-zinc-500">
                Здесь появятся готовые URI-ключи и QR-код для быстрого импорта в v2RayTun, v2rayNG
                или Hiddify.
              </p>
            </div>
          ) : (
            <>
              <div>
                <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#3b6bff]/45 bg-[#2e5bff]/18 text-sm font-semibold text-white">
                      {selectedClient.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="mono-nums truncate text-[10px] uppercase tracking-[0.2em] text-zinc-500">
                        002 // КЛЮЧИ ДОСТУПА · {server.name}
                      </p>
                      <h2 className="truncate text-base font-medium text-white">
                        {selectedClient.name}
                      </h2>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {activeLinksData && activeLinksData.links.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const allUris = activeLinksData.links.map((l) => l.uri).join("\n\n");
                          void copyText(`all-${selectedClient.id}`, allUris);
                        }}
                        className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-medium text-black transition hover:bg-zinc-200 active:scale-[0.98]"
                      >
                        {copiedKey === `all-${selectedClient.id}` ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {copiedKey === `all-${selectedClient.id}`
                            ? "Все ключи скопированы"
                            : "Скопировать все"}
                        </span>
                      </button>
                    )}

                    {confirmDeleteId !== selectedClient.id ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedClient.id)}
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-zinc-500 transition hover:border-red-500/35 hover:text-red-300"
                        aria-label="Удалить клиента"
                        title="Удалить клиента"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={deletingId === selectedClient.id}
                          className="rounded-full border border-white/15 px-3 py-1.5 text-xs text-zinc-300"
                        >
                          Отмена
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(selectedClient.id)}
                          disabled={deletingId === selectedClient.id}
                          className="rounded-full bg-red-500 px-3.5 py-1.5 text-xs font-medium text-white"
                        >
                          {deletingId === selectedClient.id ? "Удаляю..." : "Удалить"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {loadingLinksId === selectedClient.id ? (
                  <div className="py-16 text-center text-xs text-zinc-400">
                    Генерирую ключи и QR-коды...
                  </div>
                ) : !activeLinksData || activeLinksData.links.length === 0 ? (
                  <div className="mt-6 rounded-2xl border border-dashed border-white/12 bg-black/50 p-6 text-center">
                    <p className="text-sm font-medium text-zinc-200">
                      На сервере не включён ни один протокол
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Откройте раздел «Протоколы» и активируйте VLESS REALITY или Hysteria 2.
                    </p>
                  </div>
                ) : (
                  <div className="mt-5 grid grid-cols-12 gap-5">
                    <div className="col-span-12 space-y-2.5 md:col-span-7">
                      {activeLinksData.links.map((link) => {
                        const isSelectedProto = activeLink?.protocol === link.protocol;
                        const copyId = `${selectedClient.id}-${link.protocol}`;
                        return (
                          <div
                            key={link.protocol}
                            onClick={() => setSelectedProtocolKey(link.protocol)}
                            className={`cursor-pointer rounded-xl border p-4 transition ${
                              isSelectedProto
                                ? "border-[#3b6bff]/55 bg-[#2e5bff]/10"
                                : "border-white/10 bg-black/70 hover:border-white/20"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`h-2 w-2 rounded-full ${
                                    isSelectedProto ? "bg-[#4f7bff]" : "bg-zinc-600"
                                  }`}
                                />
                                <p className="text-xs font-medium text-white">{link.title}</p>
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectQr(link);
                                  }}
                                  className="flex h-7 w-7 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white transition hover:bg-white/15"
                                  aria-label="Увеличить QR-код"
                                  title="Открыть QR на весь экран"
                                >
                                  <Maximize2 className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void copyText(copyId, link.uri);
                                  }}
                                  className="flex h-7 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-2.5 text-[11px] text-white transition hover:bg-white/15"
                                >
                                  {copiedKey === copyId ? (
                                    <>
                                      <Check className="h-3 w-3 text-emerald-300" />
                                      <span>Скопировано</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      <span>Копировать</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>

                            <p className="mono-nums mt-2.5 truncate rounded-lg border border-white/[0.06] bg-black/80 px-2.5 py-1.5 text-[10px] text-zinc-400">
                              {link.uri}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    <div className="col-span-12 flex flex-col items-center justify-between rounded-2xl border border-white/10 bg-black/80 p-5 md:col-span-5">
                      <div className="w-full text-center">
                        <p className="mono-nums text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                          LIVE QR PREVIEW
                        </p>
                        <p className="mt-1 truncate text-xs font-medium text-white">
                          {activeLink?.title}
                        </p>
                      </div>

                      <div className="my-4 flex aspect-square w-full max-w-[220px] items-center justify-center overflow-hidden rounded-xl bg-white p-2.5">
                        {inlineQrUrl ? (
                          <img
                            src={inlineQrUrl}
                            alt={activeLink?.label ?? "QR"}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <span className="text-xs text-zinc-500">Генерация...</span>
                        )}
                      </div>

                      {activeLink && (
                        <button
                          type="button"
                          onClick={() => onSelectQr(activeLink)}
                          className="flex w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.05] py-2 text-xs text-white transition hover:bg-white/10"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          <span>Увеличить QR-код</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <p className="mono-nums mt-5 border-t border-white/[0.06] pt-3 text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                СОВМЕСТИМО С V2RAYTUN · V2RAYNG · HIDDIFY · NEKORAY
              </p>
            </>
          )}
        </section>
      </div>
    </motion.div>
  );
}

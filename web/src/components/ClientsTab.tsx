import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  ChevronDown,
  Copy,
  Plus,
  QrCode,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { hapticImpact, hapticNotify, shareInlineQuery } from "../telegram";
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
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [linksCache, setLinksCache] = useState<Record<number, ClientLinksData>>({});
  const [loadingLinksId, setLoadingLinksId] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadClients = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listClients(server.id);
      setClients(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить клиентов.");
    } finally {
      setLoading(false);
    }
  }, [server.id]);

  useEffect(() => {
    setExpandedId(null);
    setLinksCache({});
    setConfirmDeleteId(null);
    void loadClients();
  }, [loadClients]);

  const fetchLinks = async (clientId: number) => {
    setLoadingLinksId(clientId);
    setError(null);
    try {
      const data = await api.getClientLinks(server.id, clientId);
      setLinksCache((prev) => ({ ...prev, [clientId]: data }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось получить ключи клиента.");
    } finally {
      setLoadingLinksId(null);
    }
  };

  const handleToggleExpand = (clientId: number) => {
    hapticImpact("light");
    if (expandedId === clientId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(clientId);
    setConfirmDeleteId(null);
    void fetchLinks(clientId);
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      return;
    }
    setCreating(true);
    setError(null);
    hapticImpact("medium");
    try {
      const created = await api.createClient(server.id, trimmed);
      setClients((prev) => [...prev, created]);
      setNewName("");
      setExpandedId(created.id);
      hapticNotify("success");
      await fetchLinks(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось создать клиента.");
      hapticNotify("error");
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (clientId: number) => {
    setDeletingId(clientId);
    setError(null);
    hapticImpact("heavy");
    try {
      await api.deleteClient(server.id, clientId);
      setClients((prev) => prev.filter((c) => c.id !== clientId));
      setExpandedId(null);
      setConfirmDeleteId(null);
      hapticNotify("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось удалить клиента.");
      hapticNotify("error");
    } finally {
      setDeletingId(null);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      hapticNotify("success");
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      hapticNotify("error");
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24 }}
      className="space-y-3"
    >
      <form onSubmit={handleCreate} className="glass-surface flex items-center gap-2 rounded-3xl p-2.5">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Новый клиент (например, Максим)"
          maxLength={48}
          disabled={creating}
          className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 text-sm text-white placeholder-zinc-500 outline-none"
        />
        <button
          type="submit"
          disabled={creating || !newName.trim()}
          className="flex shrink-0 items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-medium text-black transition active:scale-[0.98] disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{creating ? "..." : "Добавить"}</span>
        </button>
      </form>

      {error && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-2">
          {[1, 2].map((idx) => (
            <div
              key={idx}
              className="h-16 animate-pulse rounded-3xl border border-white/8 bg-white/[0.03]"
            />
          ))}
        </div>
      ) : clients.length === 0 ? (
        <div className="glass-surface flex flex-col items-center rounded-3xl px-5 py-10 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/12 bg-white/5">
            <Users className="h-5 w-5 text-zinc-300" />
          </div>
          <p className="mt-3 text-sm font-medium text-white">Клиентов пока нет</p>
          <p className="mt-1 text-xs text-zinc-400">
            Один клиент сразу получает доступ ко всем включённым протоколам сервера.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {clients.map((client) => {
            const isExpanded = expandedId === client.id;
            const linksData = linksCache[client.id];
            const isLoadingLinks = loadingLinksId === client.id;

            return (
              <div
                key={client.id}
                className="overflow-hidden rounded-3xl border border-white/10 bg-[#08080b]"
              >
                <button
                  type="button"
                  onClick={() => handleToggleExpand(client.id)}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-xs font-medium text-white">
                      {client.name.slice(0, 1).toUpperCase()}
                    </div>
                    <span className="text-sm font-medium text-white">{client.name}</span>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-zinc-400 transition-transform duration-200 ${
                      isExpanded ? "rotate-180" : ""
                    }`}
                  />
                </button>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22 }}
                      className="overflow-hidden border-t border-white/8"
                    >
                      <div className="space-y-2.5 p-3.5">
                        {isLoadingLinks ? (
                          <div className="py-4 text-center text-xs text-zinc-400">
                            Генерирую ключи и QR-коды...
                          </div>
                        ) : !linksData || linksData.links.length === 0 ? (
                          <p className="rounded-2xl border border-white/8 bg-black/60 p-3 text-xs text-zinc-400">
                            На сервере не включён ни один протокол. Откройте вкладку «Протоколы» и
                            активируйте нужные.
                          </p>
                        ) : (
                          <>
                            <div className="space-y-2">
                              {linksData.links.map((link) => {
                                const copyId = `${client.id}-${link.protocol}`;
                                return (
                                  <div
                                    key={link.protocol}
                                    className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/75 px-3 py-2.5"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-medium text-white">{link.title}</p>
                                      <p className="mono-nums truncate text-[10px] text-zinc-500">
                                        {link.uri}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          hapticImpact("light");
                                          onSelectQr(link);
                                        }}
                                        className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white transition active:scale-95"
                                        aria-label="Показать QR-код"
                                      >
                                        <QrCode className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void copyText(copyId, link.uri)}
                                        className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white transition active:scale-95"
                                        aria-label="Копировать ссылку"
                                      >
                                        {copiedKey === copyId ? (
                                          <Check className="h-3.5 w-3.5 text-emerald-300" />
                                        ) : (
                                          <Copy className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const allUris = linksData.links.map((l) => l.uri).join("\n\n");
                                  void copyText(`all-${client.id}`, allUris);
                                }}
                                className="flex items-center justify-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] py-2 text-xs text-white transition active:scale-[0.98]"
                              >
                                {copiedKey === `all-${client.id}` ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-300" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {copiedKey === `all-${client.id}` ? "Скопировано" : "Все ссылки"}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  hapticImpact("light");
                                  if (!shareInlineQuery(client.name)) {
                                    const allUris = linksData.links
                                      .map((l) => l.uri)
                                      .join("\n\n");
                                    void copyText(`all-${client.id}`, allUris);
                                  }
                                }}
                                className="flex items-center justify-center gap-1.5 rounded-full bg-white py-2 text-xs font-medium text-black transition active:scale-[0.98]"
                              >
                                <Send className="h-3.5 w-3.5" />
                                <span>Отправить в чат</span>
                              </button>
                            </div>
                          </>
                        )}

                        <div className="pt-1">
                          {confirmDeleteId !== client.id ? (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(client.id)}
                              className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-white/8 py-2 text-[11px] text-zinc-500 transition hover:text-red-300"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Удалить клиента</span>
                            </button>
                          ) : (
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                disabled={deletingId === client.id}
                                className="rounded-full border border-white/12 py-1.5 text-xs text-zinc-300"
                              >
                                Отмена
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(client.id)}
                                disabled={deletingId === client.id}
                                className="rounded-full bg-red-500 py-1.5 text-xs font-medium text-white"
                              >
                                {deletingId === client.id ? "Удаляю..." : "Подтвердить"}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}

import { motion } from "framer-motion";
import { FormEvent, useState } from "react";
import type { Translations } from "../i18n/translations";
import type {
  AppLanguage,
  ClientItem,
  ClientLinkItem,
  ClientLinksData,
  ClientStatItem,
  ProtocolItem,
  ServerItem,
} from "../types";

interface ClientsViewProps {
  server: ServerItem;
  language: AppLanguage;
  t: Translations;
  protocols: ProtocolItem[];
  clients: ClientItem[];
  statsByClient: Record<number, ClientStatItem>;
  linksCache: Record<number, ClientLinksData>;
  selectedClientId: number | null;
  loadingInitial: boolean;
  refreshingStats: boolean;
  loadingLinksId: number | null;
  onSelectClient: (clientId: number) => void;
  onCreateClient: (name: string) => Promise<void>;
  onDeleteClient: (clientId: number) => Promise<void>;
  onRefreshStats: () => Promise<void>;
  onOpenServersTab: () => void;
  onOpenQr: (link: ClientLinkItem) => void;
  onToast: (kind: "info" | "error", text: string) => void;
}

function formatDateShort(unixSec: number, lang: AppLanguage): string {
  if (!unixSec || unixSec <= 0) {
    return "—";
  }
  const locale = lang === "ru" ? "ru-RU" : "en-US";
  return new Date(unixSec * 1000).toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatDateTimeExact(unixSec: number, lang: AppLanguage): string {
  if (!unixSec || unixSec <= 0) {
    return "—";
  }
  const locale = lang === "ru" ? "ru-RU" : "en-US";
  const d = new Date(unixSec * 1000);
  const datePart = d.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const timePart = d.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return `${datePart}, ${timePart}`;
}

function formatLastSeenExact(unixSec: number | null, lang: AppLanguage, t: Translations): string {
  if (!unixSec || unixSec <= 0) {
    return t.clients.noActivityYet;
  }
  const date = new Date(unixSec * 1000);
  const now = new Date();
  const locale = lang === "ru" ? "ru-RU" : "en-US";
  const timeStr = date.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return `${t.common.today}, ${timeStr}`;
  }

  const dayStr = date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
  });
  return `${dayStr}, ${timeStr}`;
}

export function ClientsView({
  language,
  t,
  protocols,
  clients,
  statsByClient,
  linksCache,
  selectedClientId,
  loadingInitial,
  refreshingStats,
  loadingLinksId,
  onSelectClient,
  onCreateClient,
  onDeleteClient,
  onRefreshStats,
  onOpenServersTab,
  onOpenQr,
  onToast,
}: ClientsViewProps) {
  const [newClientName, setNewClientName] = useState("");
  const [creatingClient, setCreatingClient] = useState(false);
  const [deletingClientId, setDeletingClientId] = useState<number | null>(null);
  const [pulseState, setPulseState] = useState<{ key: string; seq: number } | null>(null);
  const [showCreatedTime, setShowCreatedTime] = useState<Record<number, boolean>>({});

  const hasAnyInstalled = protocols.some((p) => p.enabled);
  const selectedClient = clients.find((c) => c.id === selectedClientId) ?? null;
  const selectedStats = selectedClientId !== null ? statsByClient[selectedClientId] : undefined;
  const activeLinksData = selectedClientId !== null ? linksCache[selectedClientId] : undefined;

  const handleSubmitNewClient = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newClientName.trim();
    if (!trimmed || creatingClient) {
      return;
    }
    setCreatingClient(true);
    try {
      await onCreateClient(trimmed);
      setNewClientName("");
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Failed to create client.");
    } finally {
      setCreatingClient(false);
    }
  };

  const handleDelete = async (clientId: number) => {
    if (deletingClientId !== null) {
      return;
    }
    setDeletingClientId(clientId);
    try {
      await onDeleteClient(clientId);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Failed to delete client.");
    } finally {
      setDeletingClientId(null);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      const seq = Date.now();
      setPulseState({ key, seq });
      setTimeout(() => {
        setPulseState((cur) => (cur && cur.seq === seq ? null : cur));
      }, 900);
    } catch {
      onToast("error", "Failed to copy to clipboard.");
    }
  };

  const isLoadingSelectedLinks = selectedClient !== null && loadingLinksId === selectedClient.id;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="flex h-full w-full overflow-hidden bg-[#0b0b0d]"
    >
      <div className="flex w-[268px] shrink-0 flex-col border-r border-white/[0.08] px-5 py-5">
        <form onSubmit={handleSubmitNewClient} className="mb-4 flex items-center gap-2">
          <input
            type="text"
            value={newClientName}
            onChange={(e) => setNewClientName(e.target.value)}
            placeholder={t.clients.newClientPlaceholder}
            maxLength={48}
            disabled={creatingClient}
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#121215] px-3.5 py-2 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/40"
          />
          <button
            type="submit"
            disabled={creatingClient || !newClientName.trim()}
            className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-40"
          >
            {creatingClient ? "..." : t.common.add}
          </button>
        </form>

        {loadingInitial && clients.length === 0 ? (
          <div className="space-y-2 pt-1">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-10 animate-pulse rounded-xl bg-[#141417]" />
            ))}
          </div>
        ) : clients.length === 0 ? (
          <div className="flex flex-1 items-center justify-center px-3 text-center text-xs text-zinc-500">
            {t.clients.emptyList}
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
                  onClick={() => onSelectClient(client.id)}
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
            {t.clients.selectClient}
          </div>
        ) : (
          <div className="flex flex-1 flex-col space-y-6">
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
              <h2 className="truncate text-lg font-medium text-white">{selectedClient.name}</h2>

              <div className="flex shrink-0 items-center gap-2.5">
                {hasAnyInstalled && (
                  <button
                    type="button"
                    disabled={refreshingStats}
                    onClick={() => void onRefreshStats()}
                    className="rounded-full border border-white/12 px-3.5 py-1.5 text-xs text-zinc-300 transition hover:border-white/25 hover:text-white disabled:opacity-45"
                  >
                    {refreshingStats ? t.clients.refreshing : t.clients.refreshStats}
                  </button>
                )}

                <button
                  type="button"
                  disabled={deletingClientId === selectedClient.id}
                  onClick={() => void handleDelete(selectedClient.id)}
                  className="rounded-full border border-red-500/35 px-4 py-1.5 text-xs font-medium text-[#ff7b82] transition hover:border-red-400/60 hover:bg-red-500/10 disabled:opacity-45"
                >
                  {deletingClientId === selectedClient.id ? t.common.deleting : t.common.delete}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-6 border-b border-white/[0.08] pb-5">
              <div>
                <p className="text-[11px] text-zinc-500">{t.clients.trafficSpent}</p>
                <p className="mono-nums mt-1 text-sm font-medium text-white">
                  {selectedStats ? selectedStats.total_label : "0 B"}
                </p>
                {selectedStats && selectedStats.total_bytes > 0 && (
                  <p className="mono-nums mt-0.5 text-[11px] text-zinc-500">
                    ↑ {selectedStats.uplink_label} · ↓ {selectedStats.downlink_label}
                  </p>
                )}
              </div>

              <div>
                <p className="text-[11px] text-zinc-500">{t.clients.lastActive}</p>
                <p className="mono-nums mt-1 text-sm font-medium text-white">
                  {formatLastSeenExact(selectedStats?.last_seen_at ?? null, language, t)}
                </p>
              </div>

              <div>
                <p className="text-[11px] text-zinc-500">{t.clients.created}</p>
                <button
                  type="button"
                  onClick={() =>
                    setShowCreatedTime((prev) => ({
                      ...prev,
                      [selectedClient.id]: !prev[selectedClient.id],
                    }))
                  }
                  className="mono-nums mt-1 block text-left text-sm font-medium text-white transition hover:text-zinc-300"
                >
                  {showCreatedTime[selectedClient.id]
                    ? formatDateTimeExact(selectedClient.created_at, language)
                    : formatDateShort(selectedClient.created_at, language)}
                </button>
              </div>
            </div>

            {!hasAnyInstalled ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 py-14 text-center">
                <p className="text-xs text-zinc-500">{t.clients.installProtocolFirst}</p>
                <button
                  type="button"
                  onClick={onOpenServersTab}
                  className="rounded-full bg-white px-4 py-1.5 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200"
                >
                  {t.clients.openProtocols}
                </button>
              </div>
            ) : !activeLinksData ? (
              <div className="max-w-[720px] space-y-2.5">
                {[1, 2].map((idx) => (
                  <div key={idx} className="h-14 animate-pulse rounded-xl bg-[#141417]" />
                ))}
              </div>
            ) : activeLinksData.links.length === 0 ? (
              <div className="py-14 text-center text-xs text-zinc-500">
                {t.clients.noActiveProtocols}
              </div>
            ) : (
              <div
                className={`max-w-[720px] space-y-2.5 transition-opacity duration-200 ${
                  isLoadingSelectedLinks ? "opacity-65" : "opacity-100"
                }`}
              >
                {activeLinksData.links.map((link) => {
                  const copyId = `${selectedClient.id}-${link.protocol}`;
                  const isPulsing = pulseState?.key === copyId;
                  return (
                    <div
                      key={link.protocol}
                      role="button"
                      tabIndex={0}
                      onClick={() => void copyText(copyId, link.uri)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void copyText(copyId, link.uri);
                        }
                      }}
                      className={`relative flex cursor-pointer items-center justify-between gap-4 overflow-hidden rounded-xl border px-5 py-4 transition-all duration-500 active:scale-[0.992] ${
                        isPulsing
                          ? "border-white/45 bg-white/[0.09]"
                          : "border-white/[0.08] bg-[#111114] hover:border-white/20 hover:bg-white/[0.04]"
                      }`}
                    >
                      {isPulsing && (
                        <motion.span
                          key={pulseState.seq}
                          initial={{ x: "-100%", opacity: 0.4 }}
                          animate={{ x: "120%", opacity: 0 }}
                          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                          className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/22 to-transparent"
                        />
                      )}

                      <span className="relative z-10 truncate text-sm font-medium text-white">
                        {link.title}
                      </span>

                      <div className="relative z-10 flex shrink-0 items-center gap-3">
                        <span
                          className={`text-xs transition-opacity duration-300 ${
                            isPulsing ? "text-white opacity-100" : "opacity-0"
                          }`}
                        >
                          {t.common.copied}
                        </span>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenQr(link);
                          }}
                          className="rounded-full border border-white/14 px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/30 hover:bg-white/[0.08] hover:text-white"
                        >
                          QR
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}

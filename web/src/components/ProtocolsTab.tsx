import { motion } from "framer-motion";
import { Shield, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { hapticImpact, hapticNotify } from "../telegram";
import type { ProtocolItem, ServerItem } from "../types";

interface ProtocolsTabProps {
  server: ServerItem;
}

const PROTOCOL_DESCRIPTIONS: Record<string, string> = {
  vless_vision: "Стабильный TCP-протокол с маскировкой REALITY и высокой совместимостью.",
  vless_xhttp: "Современный транспорт HTTP/2–3 поверх REALITY для обхода жёсткого DPI.",
  hysteria2: "Скоростной UDP/QUIC-протокол с автогенерацией TLS-сертификата для мобильных сетей.",
};

export function ProtocolsTab({ server }: ProtocolsTabProps) {
  const [protocols, setProtocols] = useState<ProtocolItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadProtocols = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listProtocols(server.id);
      setProtocols(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить список протоколов.");
    } finally {
      setLoading(false);
    }
  }, [server.id]);

  useEffect(() => {
    setNotice(null);
    void loadProtocols();
  }, [loadProtocols]);

  const handleToggle = async (proto: ProtocolItem) => {
    if (busyId) {
      return;
    }
    setBusyId(proto.id);
    setNotice(null);
    setError(null);
    hapticImpact("medium");
    try {
      const res = await api.toggleProtocol(server.id, proto.id);
      setProtocols(res.protocols);
      setNotice(
        res.enabled
          ? `${proto.title} включён и применён на сервере.`
          : `${proto.title} отключён.`,
      );
      hapticNotify("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось обновить протокол.");
      hapticNotify("error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24 }}
      className="space-y-3"
    >
      <div className="glass-surface rounded-3xl p-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/5">
            <Shield className="h-4 w-4 text-white" />
          </div>
          <div>
            <h2 className="text-sm font-medium text-white">Протоколы Xray-core</h2>
            <p className="text-xs text-zinc-400">
              Включайте только нужные — ядро установится автоматически при первом запуске.
            </p>
          </div>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-3xl border border-white/8 bg-white/[0.03]"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-2.5">
          {protocols.map((proto) => {
            const isBusy = busyId === proto.id;
            return (
              <div
                key={proto.id}
                className={`rounded-3xl border p-4 transition ${
                  proto.enabled
                    ? "border-white/25 bg-white/[0.06]"
                    : "border-white/10 bg-[#08080b]"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-white">{proto.title}</span>
                      {proto.id === "hysteria2" && <Zap className="h-3.5 w-3.5 text-amber-300" />}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                      {PROTOCOL_DESCRIPTIONS[proto.id] ?? ""}
                    </p>
                    <div className="mono-nums mt-2.5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/70 px-2.5 py-0.5 text-[11px] text-zinc-300">
                      <span>{proto.transport}</span>
                      <span className="text-zinc-600">·</span>
                      <span>:{proto.port}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void handleToggle(proto)}
                    aria-label={proto.enabled ? "Выключить протокол" : "Включить протокол"}
                    className={`relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition ${
                      proto.enabled
                        ? "border-white bg-white"
                        : "border-white/15 bg-white/10"
                    } disabled:opacity-50`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full transition ${
                        proto.enabled
                          ? "translate-x-6 bg-black"
                          : "translate-x-1 bg-zinc-300"
                      }`}
                    />
                  </button>
                </div>

                {isBusy && (
                  <div className="mt-3 flex items-center gap-2 border-t border-white/10 pt-2.5 text-[11px] text-zinc-300">
                    <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/25 border-t-white" />
                    <span>Настраиваю Xray-core и проверяю конфигурацию...</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}

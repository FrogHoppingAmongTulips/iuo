import { motion } from "framer-motion";
import { Shield, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { desktopApi } from "../services/desktopApi";
import type { ProtocolItem, ServerItem } from "../types";

interface ProtocolsTabProps {
  server: ServerItem;
}

interface ProtocolVisualMeta {
  index: string;
  tagline: string;
  description: string;
  cipher: string;
  metricA: string;
  metricB: string;
}

const PROTOCOL_META: Record<string, ProtocolVisualMeta> = {
  vless_vision: {
    index: "001",
    tagline: "Больше стабильности, ниже задержка",
    description: "Классический TCP-туннель с XTLS Vision и маскировкой REALITY под легитимный TLS.",
    cipher: "XTLS-RPRX-VISION",
    metricA: "443.00",
    metricB: "TLS 1.3",
  },
  vless_xhttp: {
    index: "002",
    tagline: "Обход жёсткого DPI, гибкий транспорт",
    description: "Современный транспорт HTTP/2–3 поверх REALITY для сложных сетей и фильтрации.",
    cipher: "XHTTP + REALITY",
    metricA: "8443.0",
    metricB: "H2 / H3",
  },
  hysteria2: {
    index: "003",
    tagline: "Максимальная скорость на мобильных сетях",
    description: "Высокоскоростной UDP/QUIC-протокол с автогенерацией TLS-сертификата и pinSHA256.",
    cipher: "QUIC / BBR",
    metricA: "443.U2",
    metricB: "UDP / H3",
  },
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
      const list = await desktopApi.listProtocols(server.id);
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
    try {
      const res = await desktopApi.toggleProtocol(server.id, proto.id);
      setProtocols(res.protocols);
      setNotice(
        res.enabled
          ? `${proto.title} включён и применён на сервере.`
          : `${proto.title} отключён.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось обновить протокол.");
    } finally {
      setBusyId(null);
    }
  };

  const activeCount = protocols.filter((p) => p.enabled).length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-4"
    >
      <div className="obsidian-card flex items-center justify-between gap-4 rounded-2xl px-5 py-4">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#2e5bff]/40 bg-[#2e5bff]/14">
            <Shield className="h-4 w-4 text-[#6b93ff]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-medium text-white">Протоколы Xray-core по запросу</h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Включайте только нужные — ядро установится на VPS автоматически при первом запуске и
              проверит конфиг через <code className="mono-nums text-zinc-300">xray run -test</code>.
            </p>
          </div>
        </div>

        <div className="mono-nums flex shrink-0 items-center gap-2 rounded-full border border-white/10 bg-black/70 px-3.5 py-1.5 text-[11px] text-zinc-300">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              activeCount > 0 ? "bg-[#4f7bff] shadow-[0_0_8px_#4f7bff]" : "bg-zinc-600"
            }`}
          />
          <span>
            АКТИВНО: <strong className="text-white">{activeCount}</strong> / {protocols.length || 3}
          </span>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-[390px] animate-pulse rounded-2xl border border-white/8 bg-white/[0.03]"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {protocols.map((proto, idx) => {
            const isBusy = busyId === proto.id;
            const meta = PROTOCOL_META[proto.id] ?? {
              index: `00${idx + 1}`,
              tagline: "Нативный протокол Xray",
              description: "",
              cipher: proto.transport,
              metricA: `${proto.port}`,
              metricB: proto.transport,
            };

            return (
              <div
                key={proto.id}
                className={`relative flex min-h-[400px] flex-col justify-between overflow-hidden rounded-2xl border p-6 transition duration-300 ${
                  proto.enabled
                    ? "border-[#3b6bff]/45 bg-[#060812] shadow-[0_24px_64px_rgba(24,58,195,0.18)]"
                    : "border-white/10 bg-[#060609] hover:border-white/18"
                }`}
              >
                <div className="tech-grid pointer-events-none absolute inset-0 opacity-45" />

                <div
                  className="pointer-events-none absolute right-0 bottom-14 left-0 h-56 transition-opacity duration-500"
                  style={{
                    opacity: proto.enabled ? 1 : 0.24,
                    background:
                      proto.id === "hysteria2"
                        ? "radial-gradient(ellipse 68% 58% at 55% 60%, rgba(255, 255, 255, 0.34) 0%, rgba(46, 91, 255, 0.42) 32%, rgba(255, 118, 56, 0.22) 56%, rgba(0, 0, 0, 0) 78%)"
                        : proto.id === "vless_xhttp"
                          ? "radial-gradient(ellipse 65% 58% at 48% 58%, rgba(255, 255, 255, 0.3) 0%, rgba(42, 112, 255, 0.44) 36%, rgba(114, 72, 255, 0.2) 60%, rgba(0, 0, 0, 0) 80%)"
                          : "radial-gradient(ellipse 66% 58% at 52% 62%, rgba(255, 255, 255, 0.32) 0%, rgba(34, 86, 255, 0.48) 34%, rgba(255, 134, 62, 0.16) 58%, rgba(0, 0, 0, 0) 78%)",
                    filter: "blur(18px)",
                  }}
                />

                <div className="relative z-10">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-medium tracking-tight text-white">
                          {proto.title}
                        </h3>
                        {proto.id === "hysteria2" && (
                          <Zap className="h-3.5 w-3.5 text-[#ff934f]" />
                        )}
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">{meta.tagline}</p>
                    </div>
                    <span className="mono-nums text-xs text-zinc-500">{meta.index}</span>
                  </div>
                </div>

                <div className="relative z-10 my-6 flex h-36 items-center justify-center">
                  <div className="relative h-full w-full">
                    <div
                      className={`absolute top-2 left-4 h-20 w-28 border transition ${
                        proto.enabled ? "border-white/25 bg-white/[0.03]" : "border-white/10"
                      }`}
                    >
                      <span className="mono-nums absolute -top-4 left-0 text-[9px] text-zinc-500">
                        {meta.metricA}
                      </span>
                      <span className="absolute -top-0.5 -left-0.5 h-1.5 w-1.5 rounded-full bg-white/60" />
                    </div>

                    <div
                      className={`absolute right-4 bottom-2 h-24 w-32 border transition ${
                        proto.enabled
                          ? "border-[#6b93ff]/45 bg-[#2e5bff]/[0.08] backdrop-blur-[2px]"
                          : "border-white/10"
                      }`}
                    >
                      <span className="mono-nums absolute right-0 -bottom-4 text-[9px] text-zinc-500">
                        {meta.metricB}
                      </span>
                      <span className="absolute -right-0.5 -bottom-0.5 h-1.5 w-1.5 rounded-full bg-[#6b93ff]" />
                    </div>

                    <div className="absolute inset-0 flex items-center justify-center">
                      <span className="mono-nums rounded-full border border-white/15 bg-black/75 px-3 py-1 text-[10px] tracking-[0.16em] text-zinc-200 backdrop-blur-md">
                        {meta.cipher}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="relative z-10 space-y-4">
                  <p className="text-xs leading-relaxed text-zinc-400">{meta.description}</p>

                  <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
                    <div className="mono-nums flex items-center gap-2 text-[11px] text-zinc-300">
                      <span className="rounded-md border border-white/10 bg-black/80 px-2 py-0.5">
                        {proto.transport} :{proto.port}
                      </span>
                      <span className={proto.enabled ? "text-[#7aa0ff]" : "text-zinc-500"}>
                        {proto.enabled ? "ACTIVE" : "OFF"}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleToggle(proto)}
                      aria-label={proto.enabled ? "Выключить протокол" : "Включить протокол"}
                      className={`relative inline-flex h-7 w-13 shrink-0 items-center rounded-full border transition ${
                        proto.enabled
                          ? "border-[#5d84ff] bg-[#2e5bff]"
                          : "border-white/15 bg-white/10"
                      } disabled:opacity-50`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
                          proto.enabled ? "translate-x-7" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>

                  {isBusy && (
                    <div className="flex items-center gap-2 rounded-xl border border-[#2e5bff]/35 bg-[#2e5bff]/12 px-3 py-2 text-[11px] text-zinc-200">
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/25 border-t-white" />
                      <span>Применяю конфигурацию Xray-core...</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}

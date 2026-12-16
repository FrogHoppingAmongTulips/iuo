import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import type { Translations } from "../i18n/translations";
import type { ProtocolItem } from "../types";

interface ProtocolsViewProps {
  protocols: ProtocolItem[];
  loading: boolean;
  t: Translations;
  onInstallProtocol: (proto: ProtocolItem) => Promise<void>;
  onRemoveProtocol: (proto: ProtocolItem) => Promise<void>;
}

const VLESS_IDS = new Set(["vless_vision", "vless_xhttp", "vless_grpc", "vless_ws"]);

export function ProtocolsView({
  protocols,
  loading,
  t,
  onInstallProtocol,
  onRemoveProtocol,
}: ProtocolsViewProps) {
  const [vlessExpanded, setVlessExpanded] = useState(false);
  const [busyProtoId, setBusyProtoId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"install" | "remove" | null>(null);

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

  const vlessMeta: Record<string, { label: string; description: string }> = {
    vless_vision: { label: "REALITY Vision", description: t.protocols.visionDesc },
    vless_xhttp: { label: "REALITY XHTTP", description: t.protocols.xhttpDesc },
    vless_grpc: { label: "REALITY gRPC", description: t.protocols.grpcDesc },
    vless_ws: { label: "WebSocket TLS", description: t.protocols.wsDesc },
  };

  const otherDescriptions: Record<string, string> = {
    hysteria2: t.protocols.hy2Desc,
    shadowsocks_2022: t.protocols.ss2022Desc,
    trojan: t.protocols.trojanDesc,
    vmess_tls: t.protocols.vmessDesc,
    wireguard: t.protocols.wgDesc,
  };

  const handleInstall = async (proto: ProtocolItem) => {
    if (busyProtoId !== null) {
      return;
    }
    setBusyProtoId(proto.id);
    setBusyAction("install");
    try {
      await onInstallProtocol(proto);
    } finally {
      setBusyProtoId(null);
      setBusyAction(null);
    }
  };

  const handleRemove = async (proto: ProtocolItem) => {
    if (busyProtoId !== null) {
      return;
    }
    setBusyProtoId(proto.id);
    setBusyAction("remove");
    try {
      await onRemoveProtocol(proto);
    } finally {
      setBusyProtoId(null);
      setBusyAction(null);
    }
  };

  const renderAction = (proto: ProtocolItem) => {
    const isBusy = busyProtoId === proto.id;
    if (proto.enabled) {
      return (
        <button
          type="button"
          disabled={busyProtoId !== null}
          onClick={() => void handleRemove(proto)}
          className="rounded-full border border-red-500/35 px-4 py-2 text-xs font-medium text-[#ff7b82] transition hover:border-red-400/60 hover:bg-red-500/10 disabled:opacity-45"
        >
          {isBusy && busyAction === "remove" ? t.common.removing : t.common.remove}
        </button>
      );
    }
    return (
      <button
        type="button"
        disabled={busyProtoId !== null}
        onClick={() => void handleInstall(proto)}
        className="rounded-full bg-white px-5 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 active:scale-[0.98] disabled:opacity-50"
      >
        {isBusy && busyAction === "install" ? t.common.installing : t.common.install}
      </button>
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="h-full w-full overflow-y-auto bg-[#0b0b0d] px-8 py-6"
    >
      <div className="max-w-[1040px] divide-y divide-white/[0.08]">
        {loading && protocols.length === 0 ? (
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
                    <h3 className="text-[15px] font-medium text-white">{t.protocols.vlessTitle}</h3>
                    <span className="mono-nums text-xs text-zinc-500">
                      {t.protocols.vlessFormatsCount}
                    </span>
                    {installedVlessCount > 0 && (
                      <span className="rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-0.5 text-[11px] text-zinc-200">
                        {t.protocols.installedCount(installedVlessCount)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-400">
                    {t.protocols.vlessSubtitle}
                  </p>
                </div>

                <span className="shrink-0 rounded-full border border-white/14 px-4 py-2 text-xs text-zinc-300 transition hover:border-white/28 hover:text-white">
                  {vlessExpanded ? t.protocols.hideFormatsBtn : t.protocols.formatsBtn}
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
                        const meta = vlessMeta[proto.id];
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
                                    {t.common.installed}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 max-w-xl text-xs text-zinc-400">
                                {meta?.description ?? ""}
                              </p>
                            </div>
                            <div className="shrink-0">{renderAction(proto)}</div>
                          </div>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {otherProtocols.map((proto) => (
              <div key={proto.id} className="flex items-center justify-between gap-6 py-5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-3">
                    <h3 className="text-[15px] font-medium text-white">{proto.title}</h3>
                    <span className="mono-nums text-xs text-zinc-500">
                      {proto.transport} :{proto.port}
                    </span>
                    {proto.enabled && (
                      <span className="rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-0.5 text-[11px] text-zinc-200">
                        {t.common.installed}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-400">
                    {otherDescriptions[proto.id] ?? ""}
                  </p>
                </div>

                <div className="shrink-0">{renderAction(proto)}</div>
              </div>
            ))}
          </>
        )}
      </div>
    </motion.div>
  );
}

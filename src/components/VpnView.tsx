import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Translations } from "../i18n/translations";
import { desktopApi } from "../services/desktopApi";
import type {
  ProtocolItem,
  RoutingMode,
  ServerItem,
  SplitTunnelState,
  VpnStatus,
} from "../types";

interface VpnViewProps {
  server: ServerItem;
  servers: ServerItem[];
  selectedExitServerId: number | null;
  protocols: ProtocolItem[];
  protocolsLoaded: boolean;
  vpnStatus: VpnStatus;
  splitTunnel: SplitTunnelState;
  t: Translations;
  onSelectExitServer: (exitId: number | null) => void;
  onVpnStatusChange: (status: VpnStatus) => void;
  onOpenServersTab: () => void;
  onOpenSplitModal: () => void;
}

const COMPACT_PROTOCOL_LABELS: Record<string, string> = {
  vless_vision: "VLESS Vision",
  vless_xhttp: "VLESS XHTTP",
  vless_grpc: "VLESS gRPC",
  vless_ws: "VLESS WS",
  hysteria2: "Hysteria 2",
  shadowsocks_2022: "Shadowsocks 2022",
  trojan: "Trojan TLS",
  vmess_tls: "VMess TLS",
  wireguard: "WireGuard",
};

export function VpnView({
  server,
  servers,
  selectedExitServerId,
  protocols,
  protocolsLoaded,
  vpnStatus,
  splitTunnel,
  t,
  onSelectExitServer,
  onVpnStatusChange,
  onOpenServersTab,
  onOpenSplitModal,
}: VpnViewProps) {
  const [selectedProtocol, setSelectedProtocol] = useState<string>("");
  const [routingMode, setRoutingMode] = useState<RoutingMode>(vpnStatus.routing_mode);
  const [connecting, setConnecting] = useState(false);
  const [probing, setProbing] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(vpnStatus.latency_ms);
  const [buttonHovered, setButtonHovered] = useState(false);
  const [protoMenuOpen, setProtoMenuOpen] = useState(false);
  const [chainMenuOpen, setChainMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const protoMenuRef = useRef<HTMLDivElement | null>(null);
  const chainMenuRef = useRef<HTMLDivElement | null>(null);

  const installedProtocols = protocols.filter((p) => p.enabled);
  const otherServers = servers.filter((s) => s.id !== server.id);
  const selectedExitServer =
    otherServers.find((s) => s.id === selectedExitServerId) ?? null;

  const isConnectedToThisServer = vpnStatus.connected && vpnStatus.server_id === server.id;
  const isTunnelBroken = isConnectedToThisServer && !vpnStatus.tunnel_healthy;

  const buttonState = connecting
    ? "connecting"
    : error || isTunnelBroken
      ? "error"
      : isConnectedToThisServer
        ? "connected"
        : "idle";

  useEffect(() => {
    const activeOnServer =
      vpnStatus.connected && vpnStatus.server_id === server.id ? vpnStatus.protocol : null;
    if (activeOnServer && installedProtocols.some((p) => p.id === activeOnServer)) {
      setSelectedProtocol(activeOnServer);
    } else if (!installedProtocols.some((p) => p.id === selectedProtocol)) {
      setSelectedProtocol(installedProtocols[0]?.id ?? "");
    }
  }, [
    server.id,
    protocols,
    vpnStatus.connected,
    vpnStatus.server_id,
    vpnStatus.protocol,
    selectedProtocol,
  ]);

  useEffect(() => {
    setError(null);
    setProtoMenuOpen(false);
    setChainMenuOpen(false);
  }, [server.id]);

  useEffect(() => {
    setRoutingMode(vpnStatus.routing_mode);
    if (vpnStatus.latency_ms !== null) {
      setLatencyMs(vpnStatus.latency_ms);
    }
  }, [vpnStatus]);

  useEffect(() => {
    if (!protoMenuOpen && !chainMenuOpen) {
      return;
    }
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (protoMenuRef.current && !protoMenuRef.current.contains(target)) {
        setProtoMenuOpen(false);
      }
      if (chainMenuRef.current && !chainMenuRef.current.contains(target)) {
        setChainMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [protoMenuOpen, chainMenuOpen]);

  const runProbe = useCallback(async () => {
    setProbing(true);
    try {
      const probe = await desktopApi.probeVpnNetwork(server.id);
      setLatencyMs(probe.latency_ms);
      if (vpnStatus.connected && vpnStatus.server_id === server.id) {
        onVpnStatusChange({
          ...vpnStatus,
          tunnel_healthy: probe.healthy,
          public_ip: probe.public_ip,
          latency_ms: probe.latency_ms,
        });
      }
    } catch {
      setLatencyMs(null);
    } finally {
      setProbing(false);
    }
  }, [server.id, vpnStatus, onVpnStatusChange]);

  const connectWith = async (protoId: string, mode: RoutingMode, exitId: number | null) => {
    setConnecting(true);
    setError(null);
    try {
      const next = await desktopApi.connectVpn(server.id, protoId || undefined, mode, exitId);
      onVpnStatusChange(next);
      setLatencyMs(next.latency_ms);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connection failed.");
    } finally {
      setConnecting(false);
    }
  };

  const handlePrimaryToggle = async () => {
    if (connecting) {
      return;
    }
    if (isConnectedToThisServer) {
      setConnecting(true);
      setError(null);
      try {
        const next = await desktopApi.disconnectVpn();
        onVpnStatusChange(next);
        setLatencyMs(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to disconnect.");
      } finally {
        setConnecting(false);
      }
      return;
    }

    if (installedProtocols.length === 0) {
      onOpenServersTab();
      return;
    }

    await connectWith(
      selectedProtocol || installedProtocols[0].id,
      routingMode,
      selectedExitServer?.id ?? null,
    );
  };

  const handleSelectProtocol = async (protoId: string) => {
    setSelectedProtocol(protoId);
    setProtoMenuOpen(false);
    setError(null);
    if (isConnectedToThisServer && protoId !== vpnStatus.protocol) {
      await connectWith(protoId, routingMode, selectedExitServer?.id ?? null);
    }
  };

  const handleSelectExit = async (exitId: number | null) => {
    onSelectExitServer(exitId);
    setChainMenuOpen(false);
    setError(null);
    if (isConnectedToThisServer && exitId !== vpnStatus.exit_server_id) {
      await connectWith(
        selectedProtocol || installedProtocols[0]?.id || "",
        routingMode,
        exitId,
      );
    }
  };

  const handleSelectRouting = async (mode: RoutingMode) => {
    setRoutingMode(mode);
    if (isConnectedToThisServer && mode !== vpnStatus.routing_mode) {
      await connectWith(
        selectedProtocol || installedProtocols[0]?.id || "",
        mode,
        selectedExitServer?.id ?? null,
      );
    }
  };

  const activeProto =
    installedProtocols.find((p) => p.id === selectedProtocol) ?? installedProtocols[0];
  const ruleCount = splitTunnel.rules.length;

  const buttonLabel = connecting
    ? isConnectedToThisServer
      ? t.vpn.disconnecting
      : t.vpn.connecting
    : isTunnelBroken
      ? t.vpn.notWorking
      : isConnectedToThisServer
        ? t.vpn.connected
        : installedProtocols.length === 0 && protocolsLoaded
          ? t.vpn.setup
          : t.vpn.connect;

  const ringClass =
    buttonState === "error"
      ? "border-[#dc2626] shadow-[0_0_34px_rgba(185,28,28,0.44),inset_0_0_20px_rgba(185,28,28,0.16)]"
      : buttonState === "connected"
        ? "border-[#16a34a] shadow-[0_0_32px_rgba(21,128,61,0.38),inset_0_0_18px_rgba(21,128,61,0.14)]"
        : buttonState === "connecting"
          ? "border-[#15803d] shadow-[0_0_26px_rgba(21,128,61,0.28),inset_0_0_14px_rgba(21,128,61,0.10)]"
          : buttonHovered
            ? "border-zinc-400 shadow-[0_0_30px_rgba(161,161,170,0.22),inset_0_0_14px_rgba(161,161,170,0.08)]"
            : "border-zinc-700 shadow-[0_0_14px_rgba(113,113,122,0.10),inset_0_0_8px_rgba(113,113,122,0.04)]";

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-[#0b0b0d]"
    >
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6">
        <button
          type="button"
          disabled={connecting || !protocolsLoaded}
          onMouseEnter={() => setButtonHovered(true)}
          onMouseLeave={() => setButtonHovered(false)}
          onClick={() => void handlePrimaryToggle()}
          className={`flex h-[206px] w-[206px] flex-col items-center justify-center rounded-full border-[1.5px] bg-[#0e0e11] transition-all duration-1000 ease-in-out active:scale-[0.98] disabled:opacity-75 ${ringClass}`}
        >
          <span
            className={`text-[20px] font-medium tracking-tight transition-colors duration-700 ${
              buttonHovered || isConnectedToThisServer ? "text-white" : "text-zinc-200"
            }`}
          >
            {buttonLabel}
          </span>
        </button>

        {selectedExitServer && !error && !isTunnelBroken && (
          <p className="mt-5 text-xs text-zinc-400">
            {server.name} → {selectedExitServer.name}
          </p>
        )}

        {error && (
          <p className="mt-6 max-w-md text-center text-xs leading-relaxed text-[#ff8b94]">
            {error}
          </p>
        )}

        {!error && isTunnelBroken && (
          <p className="mt-6 max-w-md text-center text-xs leading-relaxed text-[#ff8b94]">
            {t.vpn.tunnelBrokenHint}
          </p>
        )}

        {!error && protocolsLoaded && installedProtocols.length === 0 && (
          <button
            type="button"
            onClick={onOpenServersTab}
            className="mt-6 rounded-full bg-white px-5 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200"
          >
            {t.vpn.installProtocolCta}
          </button>
        )}
      </div>

      <div className="relative z-20 mx-auto mb-6 w-full max-w-[740px] px-6">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#141417]/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <div ref={protoMenuRef} className="relative">
              {installedProtocols.length > 0 ? (
                <>
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={() => {
                      setProtoMenuOpen((prev) => !prev);
                      setChainMenuOpen(false);
                    }}
                    className="inline-flex items-center gap-2 rounded-full border border-white/14 bg-white/[0.07] px-3.5 py-1.5 text-xs font-medium text-white transition hover:border-white/25 hover:bg-white/[0.11] disabled:opacity-50"
                  >
                    <span>
                      {activeProto
                        ? (COMPACT_PROTOCOL_LABELS[activeProto.id] ?? activeProto.title)
                        : t.vpn.noProtocolInstalled}
                    </span>
                    <svg
                      viewBox="0 0 16 16"
                      fill="none"
                      className={`h-3.5 w-3.5 text-zinc-400 transition-transform duration-200 ${
                        protoMenuOpen ? "rotate-180" : ""
                      }`}
                    >
                      <path
                        d="M4.5 6.5L8 10L11.5 6.5"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>

                  <AnimatePresence>
                    {protoMenuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.98 }}
                        transition={{ duration: 0.15, ease: "easeOut" }}
                        className="absolute bottom-full left-0 z-30 mb-2.5 min-w-[190px] overflow-hidden rounded-xl border border-white/12 bg-[#16161a] p-1.5 shadow-2xl"
                      >
                        {installedProtocols.map((proto) => {
                          const active = activeProto?.id === proto.id;
                          const label = COMPACT_PROTOCOL_LABELS[proto.id] ?? proto.title;
                          return (
                            <button
                              key={proto.id}
                              type="button"
                              onClick={() => void handleSelectProtocol(proto.id)}
                              className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition ${
                                active
                                  ? "bg-white/[0.1] font-medium text-white"
                                  : "text-zinc-400 hover:bg-white/[0.05] hover:text-white"
                              }`}
                            >
                              <span>{label}</span>
                              {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                            </button>
                          );
                        })}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </>
              ) : (
                <span className="px-2 text-xs text-zinc-500">{t.vpn.noProtocolInstalled}</span>
              )}
            </div>

            {otherServers.length > 0 && installedProtocols.length > 0 && (
              <div ref={chainMenuRef} className="relative">
                <button
                  type="button"
                  disabled={connecting}
                  onClick={() => {
                    setChainMenuOpen((prev) => !prev);
                    setProtoMenuOpen(false);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                    selectedExitServer
                      ? "border-white/25 bg-white/[0.1] text-white"
                      : "border-white/[0.1] bg-[#0b0b0d] text-zinc-400 hover:border-white/20 hover:text-white"
                  }`}
                >
                  <span className="max-w-[120px] truncate">
                    {selectedExitServer ? `→ ${selectedExitServer.name}` : t.vpn.addSecondServer}
                  </span>
                </button>

                <AnimatePresence>
                  {chainMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.98 }}
                      transition={{ duration: 0.15, ease: "easeOut" }}
                      className="absolute bottom-full left-0 z-30 mb-2.5 min-w-[200px] overflow-hidden rounded-xl border border-white/12 bg-[#16161a] p-1.5 shadow-2xl"
                    >
                      <button
                        type="button"
                        onClick={() => void handleSelectExit(null)}
                        className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition ${
                          !selectedExitServer
                            ? "bg-white/[0.1] font-medium text-white"
                            : "text-zinc-400 hover:bg-white/[0.05] hover:text-white"
                        }`}
                      >
                        <span>{t.vpn.singleServer}</span>
                        {!selectedExitServer && (
                          <span className="h-1.5 w-1.5 rounded-full bg-white" />
                        )}
                      </button>

                      <div className="my-1 border-t border-white/[0.08]" />

                      {otherServers.map((candidate) => {
                        const active = selectedExitServer?.id === candidate.id;
                        return (
                          <button
                            key={candidate.id}
                            type="button"
                            onClick={() => void handleSelectExit(candidate.id)}
                            className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition ${
                              active
                                ? "bg-white/[0.1] font-medium text-white"
                                : "text-zinc-300 hover:bg-white/[0.05] hover:text-white"
                            }`}
                          >
                            <span className="truncate">→ {candidate.name}</span>
                            {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white" />}
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {isConnectedToThisServer && (
              <button
                type="button"
                disabled={probing}
                onClick={() => void runProbe()}
                className={`mono-nums rounded-full border border-white/[0.08] bg-[#0b0b0d] px-3 py-1 text-[11px] transition-opacity duration-300 hover:border-white/20 hover:text-white ${
                  probing ? "text-zinc-400 opacity-55" : "text-zinc-300 opacity-100"
                }`}
                title={t.vpn.testLatency}
              >
                {latencyMs !== null ? `${latencyMs} ms` : t.vpn.checkPing}
              </button>
            )}

            <button
              type="button"
              onClick={onOpenSplitModal}
              className={`rounded-full border px-3.5 py-1.5 text-[11px] font-medium transition ${
                ruleCount > 0
                  ? "border-white/25 bg-white/[0.1] text-white"
                  : "border-white/[0.1] bg-[#0b0b0d] text-zinc-400 hover:border-white/20 hover:text-white"
              }`}
            >
              {ruleCount > 0 ? `${t.vpn.split} · ${ruleCount}` : t.vpn.split}
            </button>

            <div className="inline-flex rounded-full border border-white/[0.08] bg-[#0b0b0d] p-0.5">
              {(["global", "direct"] as RoutingMode[]).map((mode) => {
                const active = routingMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    disabled={connecting}
                    onClick={() => void handleSelectRouting(mode)}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                      active ? "bg-white/15 text-white" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {mode === "global" ? t.vpn.global : t.vpn.direct}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

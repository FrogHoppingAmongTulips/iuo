import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { desktopApi } from "../services/desktopApi";
import type {
  ProtocolItem,
  RoutingMode,
  ServerItem,
  SplitTunnelState,
  VpnStatus,
} from "../types";
import { AuraMode, AuraWaveCanvas } from "./AuraWaveCanvas";

interface VpnViewProps {
  server: ServerItem;
  vpnStatus: VpnStatus;
  splitTunnel: SplitTunnelState;
  onVpnStatusChange: (status: VpnStatus) => void;
  onOpenServersTab: () => void;
  onOpenSplitModal: () => void;
}

const COMPACT_PROTOCOL_LABELS: Record<string, string> = {
  vless_vision: "Vision",
  vless_xhttp: "XHTTP",
  vless_grpc: "gRPC",
  hysteria2: "Hysteria 2",
  trojan: "Trojan",
  wireguard: "WireGuard",
};

const MASKED_IP = "•••.•••.•••.•••";

export function VpnView({
  server,
  vpnStatus,
  splitTunnel,
  onVpnStatusChange,
  onOpenServersTab,
  onOpenSplitModal,
}: VpnViewProps) {
  const [protocols, setProtocols] = useState<ProtocolItem[]>([]);
  const [selectedProtocol, setSelectedProtocol] = useState<string>("");
  const [routingMode, setRoutingMode] = useState<RoutingMode>(vpnStatus.routing_mode);
  const [loadingProtos, setLoadingProtos] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [probing, setProbing] = useState(false);
  const [publicIp, setPublicIp] = useState<string | null>(vpnStatus.public_ip);
  const [revealPublicIp, setRevealPublicIp] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(vpnStatus.latency_ms);
  const [error, setError] = useState<string | null>(null);

  const installedProtocols = protocols.filter((p) => p.enabled);
  const isConnectedToThisServer = vpnStatus.connected && vpnStatus.server_id === server.id;
  const isTunnelBroken = isConnectedToThisServer && !vpnStatus.tunnel_healthy;

  const auraMode: AuraMode = connecting
    ? "connecting"
    : error || isTunnelBroken
      ? "error"
      : isConnectedToThisServer
        ? "connected"
        : "idle";

  const runProbe = useCallback(async () => {
    setProbing(true);
    try {
      const probe = await desktopApi.probeVpnNetwork(server.id);
      setPublicIp(probe.public_ip);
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

  useEffect(() => {
    let cancelled = false;
    setLoadingProtos(true);
    setError(null);
    setRevealPublicIp(false);

    const load = async () => {
      try {
        const list = await desktopApi.listProtocols(server.id);
        if (cancelled) {
          return;
        }
        setProtocols(list);
        const installed = list.filter((p) => p.enabled);
        const activeOnServer =
          vpnStatus.connected && vpnStatus.server_id === server.id ? vpnStatus.protocol : null;
        if (activeOnServer && installed.some((p) => p.id === activeOnServer)) {
          setSelectedProtocol(activeOnServer);
        } else {
          setSelectedProtocol(installed[0]?.id ?? "");
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load protocols.");
        }
      } finally {
        if (!cancelled) {
          setLoadingProtos(false);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [server.id, vpnStatus.connected, vpnStatus.server_id, vpnStatus.protocol]);

  useEffect(() => {
    setRoutingMode(vpnStatus.routing_mode);
    if (vpnStatus.public_ip) {
      setPublicIp(vpnStatus.public_ip);
    }
    if (vpnStatus.latency_ms !== null) {
      setLatencyMs(vpnStatus.latency_ms);
    }
  }, [vpnStatus]);

  const connectWith = async (protoId: string, mode: RoutingMode) => {
    setConnecting(true);
    setError(null);
    try {
      const next = await desktopApi.connectVpn(server.id, protoId || undefined, mode);
      onVpnStatusChange(next);
      setPublicIp(next.public_ip);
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
        setPublicIp(null);
        setLatencyMs(null);
        setRevealPublicIp(false);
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

    await connectWith(selectedProtocol || installedProtocols[0].id, routingMode);
  };

  const handleSelectProtocol = async (protoId: string) => {
    setSelectedProtocol(protoId);
    setError(null);
    if (isConnectedToThisServer && protoId !== vpnStatus.protocol) {
      await connectWith(protoId, routingMode);
    }
  };

  const handleSelectRouting = async (mode: RoutingMode) => {
    setRoutingMode(mode);
    if (isConnectedToThisServer && mode !== vpnStatus.routing_mode) {
      await connectWith(selectedProtocol || installedProtocols[0]?.id || "", mode);
    }
  };

  const activeProto =
    installedProtocols.find((p) => p.id === selectedProtocol) ?? installedProtocols[0];
  const ruleCount = splitTunnel.rules.length;

  const buttonLabel = connecting
    ? isConnectedToThisServer
      ? "Disconnecting"
      : "Connecting"
    : isTunnelBroken
      ? "Not working"
      : isConnectedToThisServer
        ? "Connected"
        : installedProtocols.length === 0 && !loadingProtos
          ? "Setup"
          : "Connect";

  const ringClass =
    auraMode === "error"
      ? "border-[#ff3b4e] shadow-[0_0_42px_rgba(220,20,60,0.6),inset_0_0_26px_rgba(220,20,60,0.22)]"
      : auraMode === "connected"
        ? "border-white/95 shadow-[0_0_46px_rgba(92,155,255,0.48),inset_0_0_28px_rgba(255,255,255,0.12)]"
        : auraMode === "connecting"
          ? "border-white/80 shadow-[0_0_34px_rgba(140,175,255,0.35)]"
          : "border-white/75 shadow-[0_0_28px_rgba(255,255,255,0.18),inset_0_0_18px_rgba(255,255,255,0.05)] hover:border-white hover:shadow-[0_0_38px_rgba(255,255,255,0.28)]";

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-[#0b0b0d]"
    >
      <AuraWaveCanvas mode={auraMode} />

      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6">
        <button
          type="button"
          disabled={connecting || loadingProtos}
          onClick={() => void handlePrimaryToggle()}
          className={`flex h-[204px] w-[204px] flex-col items-center justify-center rounded-full border-[1.5px] bg-[#0b0b0d]/78 backdrop-blur-md transition duration-300 active:scale-[0.97] disabled:opacity-75 ${ringClass}`}
        >
          <span className="text-[20px] font-medium tracking-tight text-white">{buttonLabel}</span>
          {isConnectedToThisServer && !connecting && (
            <span className="mt-1.5 text-[11px] text-zinc-400">
              {isTunnelBroken
                ? "Tap to stop"
                : vpnStatus.tun_active
                  ? "TUN active · Tap to stop"
                  : "Tap to disconnect"}
            </span>
          )}
        </button>

        {error && (
          <p className="mt-6 max-w-md text-center text-xs leading-relaxed text-[#ff8b94]">
            {error}
          </p>
        )}

        {!error && isTunnelBroken && (
          <p className="mt-6 max-w-md text-center text-xs leading-relaxed text-[#ff8b94]">
            No traffic through VPN — verify server firewall/port or switch protocol.
          </p>
        )}

        {!error && !loadingProtos && installedProtocols.length === 0 && (
          <button
            type="button"
            onClick={onOpenServersTab}
            className="mt-6 rounded-full bg-white px-5 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200"
          >
            Install a protocol
          </button>
        )}
      </div>

      <div className="relative z-10 mx-auto mb-6 w-full max-w-[780px] px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#141417]/88 px-5 py-3.5 backdrop-blur-xl">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {installedProtocols.length > 0 ? (
              installedProtocols.map((proto) => {
                const active = activeProto?.id === proto.id;
                const label = COMPACT_PROTOCOL_LABELS[proto.id] ?? proto.title;
                return (
                  <button
                    key={proto.id}
                    type="button"
                    disabled={connecting}
                    onClick={() => void handleSelectProtocol(proto.id)}
                    className={`rounded-full px-3 py-1 text-xs transition ${
                      active
                        ? "bg-white font-medium text-[#0b0b0d]"
                        : "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                );
              })
            ) : (
              <span className="text-xs text-zinc-500">No protocol installed</span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {isConnectedToThisServer && (
              <div className="flex items-center gap-2 text-xs text-zinc-300">
                <button
                  type="button"
                  onClick={() => setRevealPublicIp((prev) => !prev)}
                  className="mono-nums rounded-md px-1.5 py-0.5 text-zinc-300 transition hover:bg-white/[0.06] hover:text-white"
                  title={revealPublicIp ? "Click to hide IP" : "Click to reveal IP"}
                >
                  {publicIp ? (revealPublicIp ? publicIp : MASKED_IP) : "no response"}
                </button>
                <span className="text-zinc-600">·</span>
                <button
                  type="button"
                  disabled={probing}
                  onClick={() => void runProbe()}
                  className="mono-nums text-zinc-400 transition hover:text-white disabled:opacity-50"
                  title="Test latency"
                >
                  {probing ? "..." : latencyMs !== null ? `${latencyMs} ms` : "Check"}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onOpenSplitModal}
              className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                splitTunnel.enabled
                  ? "border-white/25 bg-white/[0.1] text-white"
                  : "border-white/[0.08] bg-[#0b0b0d] text-zinc-400 hover:text-white"
              }`}
            >
              {splitTunnel.enabled
                ? `${splitTunnel.use_tun ? "TUN" : "Split"}${ruleCount > 0 ? ` · ${ruleCount}` : ""}`
                : "Split"}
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
                    className={`rounded-full px-3 py-1 text-[11px] font-medium capitalize transition ${
                      active ? "bg-white/15 text-white" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {mode}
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

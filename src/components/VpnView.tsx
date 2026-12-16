import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { desktopApi } from "../services/desktopApi";
import type { ProtocolItem, RoutingMode, ServerItem, VpnStatus } from "../types";

interface VpnViewProps {
  server: ServerItem;
  vpnStatus: VpnStatus;
  onVpnStatusChange: (status: VpnStatus) => void;
  onOpenServersTab: () => void;
}

export function VpnView({
  server,
  vpnStatus,
  onVpnStatusChange,
  onOpenServersTab,
}: VpnViewProps) {
  const [protocols, setProtocols] = useState<ProtocolItem[]>([]);
  const [selectedProtocol, setSelectedProtocol] = useState<string>("");
  const [routingMode, setRoutingMode] = useState<RoutingMode>(vpnStatus.routing_mode);
  const [loadingProtos, setLoadingProtos] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [probing, setProbing] = useState(false);
  const [publicIp, setPublicIp] = useState<string | null>(vpnStatus.public_ip);
  const [latencyMs, setLatencyMs] = useState<number | null>(vpnStatus.latency_ms);
  const [error, setError] = useState<string | null>(null);

  const installedProtocols = protocols.filter((p) => p.enabled);
  const isConnectedToThisServer = vpnStatus.connected && vpnStatus.server_id === server.id;

  const runProbe = useCallback(async () => {
    setProbing(true);
    try {
      const probe = await desktopApi.probeVpnNetwork(server.id);
      setPublicIp(probe.public_ip);
      setLatencyMs(probe.latency_ms);
    } catch {
      setLatencyMs(null);
    } finally {
      setProbing(false);
    }
  }, [server.id]);

  useEffect(() => {
    let cancelled = false;
    setLoadingProtos(true);
    setError(null);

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
    void runProbe();
    return () => {
      cancelled = true;
    };
  }, [server.id, vpnStatus.connected, vpnStatus.server_id, vpnStatus.protocol, runProbe]);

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
      setError(err instanceof Error ? err.message : "Failed to connect VPN.");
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
        void runProbe();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to disconnect VPN.");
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

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24 }}
      className="mx-auto flex min-h-full w-full max-w-[760px] flex-col items-center justify-center py-6"
    >
      <div className="relative flex flex-col items-center">
        <div className="relative flex h-[244px] w-[244px] items-center justify-center">
          <motion.div
            animate={
              isConnectedToThisServer
                ? { scale: [1, 1.07, 1], opacity: [0.55, 0.2, 0.55] }
                : connecting
                  ? { scale: [0.96, 1.09, 0.96], opacity: [0.25, 0.65, 0.25] }
                  : { scale: 1, opacity: 0.16 }
            }
            transition={{
              duration: connecting ? 1.4 : 3.2,
              repeat: Number.POSITIVE_INFINITY,
              ease: "easeInOut",
            }}
            className={`pointer-events-none absolute inset-0 rounded-full border ${
              isConnectedToThisServer ? "border-[#5d87ff]" : "border-[#6e90ff]"
            }`}
          />

          <motion.div
            animate={
              isConnectedToThisServer
                ? { scale: [1, 1.03, 1], opacity: [0.42, 0.75, 0.42] }
                : { scale: 1, opacity: 0.22 }
            }
            transition={{
              duration: 2.8,
              repeat: Number.POSITIVE_INFINITY,
              ease: "easeInOut",
            }}
            className="pointer-events-none absolute inset-4 rounded-full border border-[#6e90ff]/45"
          />

          <button
            type="button"
            disabled={connecting || loadingProtos}
            onClick={() => void handlePrimaryToggle()}
            className={`group relative z-10 flex h-[184px] w-[184px] flex-col items-center justify-center rounded-full transition duration-300 active:scale-[0.97] disabled:opacity-75 ${
              isConnectedToThisServer
                ? "bg-[#0d2eff] text-white shadow-[0_0_80px_rgba(13,46,255,0.58)] hover:bg-[#193bff]"
                : "border border-[#6e90ff]/35 bg-[#051042] text-white hover:border-white/75 hover:bg-[#081963]"
            }`}
          >
            <span className="text-xl font-medium tracking-tight">
              {connecting
                ? isConnectedToThisServer
                  ? "Stopping..."
                  : "Connecting..."
                : isConnectedToThisServer
                  ? "Protected"
                  : installedProtocols.length === 0 && !loadingProtos
                    ? "Setup"
                    : "Connect"}
            </span>
            <span
              className={`mt-1.5 text-xs transition ${
                isConnectedToThisServer
                  ? "text-white/75 group-hover:text-white"
                  : "text-[#8da8ff]"
              }`}
            >
              {connecting
                ? "Please wait"
                : isConnectedToThisServer
                  ? "Click to disconnect"
                  : installedProtocols.length === 0 && !loadingProtos
                    ? "Install a protocol"
                    : server.name}
            </span>
          </button>
        </div>

        <p className="mt-5 text-sm text-[#a6bdff]">
          {isConnectedToThisServer
            ? `Active tunnel: ${vpnStatus.protocol_title ?? vpnStatus.protocol}`
            : vpnStatus.connected && vpnStatus.server_name
              ? `Connected to ${vpnStatus.server_name} — click Connect to switch`
              : installedProtocols.length === 0 && !loadingProtos
                ? "No protocols installed on this server yet."
                : "Connection is not protected."}
        </p>

        {!loadingProtos && installedProtocols.length === 0 && (
          <button
            type="button"
            onClick={onOpenServersTab}
            className="mt-4 rounded-full bg-white px-5 py-2.5 text-xs font-medium text-[#020826] transition hover:bg-[#dfe8ff]"
          >
            Go to Servers
          </button>
        )}
      </div>

      {error && (
        <div className="mt-6 w-full rounded-xl bg-red-500/20 px-4 py-3 text-center text-xs text-red-100">
          {error}
        </div>
      )}

      <div className="mt-10 grid w-full grid-cols-3 gap-3.5">
        <div className="rounded-2xl bg-[#051042] px-5 py-4">
          <p className="text-[11px] uppercase tracking-[0.14em] text-[#7c9aff]">Public IP</p>
          <p className="mono-nums mt-2 truncate text-base font-medium text-white">
            {probing && !publicIp ? "..." : (publicIp ?? "—")}
          </p>
        </div>

        <div className="rounded-2xl bg-[#051042] px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.14em] text-[#7c9aff]">Ping</p>
            <button
              type="button"
              disabled={probing}
              onClick={() => void runProbe()}
              className="text-[11px] text-[#9cb4ff] transition hover:text-white disabled:opacity-45"
            >
              {probing ? "..." : "Test"}
            </button>
          </div>
          <p className="mono-nums mt-2 text-base font-medium text-white">
            {latencyMs !== null ? `${latencyMs} ms` : "—"}
          </p>
        </div>

        <div className="rounded-2xl bg-[#051042] px-5 py-4">
          <p className="text-[11px] uppercase tracking-[0.14em] text-[#7c9aff]">Routing</p>
          <div className="mt-2 flex items-center gap-1.5">
            {(["global", "direct"] as RoutingMode[]).map((mode) => {
              const active = routingMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  disabled={connecting}
                  onClick={() => void handleSelectRouting(mode)}
                  className={`flex-1 rounded-full py-1 text-xs font-medium capitalize transition ${
                    active
                      ? "bg-white text-[#020826]"
                      : "bg-[#020826] text-[#9cb4ff] hover:text-white"
                  }`}
                >
                  {mode}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {installedProtocols.length > 0 && (
        <div className="mt-5 w-full rounded-2xl bg-[#051042] p-4">
          <p className="mb-3 text-[11px] uppercase tracking-[0.14em] text-[#7c9aff]">Protocol</p>
          <div className="flex flex-wrap gap-2">
            {installedProtocols.map((proto) => {
              const active = selectedProtocol === proto.id;
              return (
                <button
                  key={proto.id}
                  type="button"
                  disabled={connecting}
                  onClick={() => void handleSelectProtocol(proto.id)}
                  className={`rounded-full px-4 py-2 text-xs font-medium transition ${
                    active
                      ? "bg-[#0d2eff] text-white"
                      : "bg-[#020826] text-[#a6bdff] hover:text-white"
                  }`}
                >
                  {proto.title}
                  <span className="mono-nums ml-2 opacity-75">
                    {proto.transport} :{proto.port}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {isConnectedToThisServer && (
        <p className="mono-nums mt-5 text-[11px] text-[#7c9aff]">
          System Proxy · 127.0.0.1:{vpnStatus.local_http_port} / SOCKS5 :{vpnStatus.local_socks_port}
        </p>
      )}
    </motion.div>
  );
}

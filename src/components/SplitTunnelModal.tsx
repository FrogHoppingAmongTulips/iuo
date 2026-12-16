import { AnimatePresence, motion } from "framer-motion";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { desktopApi } from "../services/desktopApi";
import type { InstalledAppItem, SplitTunnelMode, SplitTunnelState } from "../types";

interface SplitTunnelModalProps {
  open: boolean;
  state: SplitTunnelState;
  isConnected: boolean;
  onStateChange: (next: SplitTunnelState) => void;
  onApplyAndReconnect: () => Promise<void>;
  onClose: () => void;
}

type ModalTab = "apps" | "domains";

const DOMAIN_PRESETS: { label: string; value: string }[] = [
  { label: ".ru", value: "ru" },
  { label: ".рф", value: "xn--p1ai" },
  { label: "discord.com", value: "discord.com" },
  { label: "youtube.com", value: "youtube.com" },
  { label: "telegram.org", value: "telegram.org" },
  { label: "twitch.tv", value: "twitch.tv" },
  { label: "instagram.com", value: "instagram.com" },
];

export function SplitTunnelModal({
  open,
  state,
  isConnected,
  onStateChange,
  onApplyAndReconnect,
  onClose,
}: SplitTunnelModalProps) {
  const [tab, setTab] = useState<ModalTab>("apps");
  const [installedApps, setInstalledApps] = useState<InstalledAppItem[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [appSearch, setAppSearch] = useState("");
  const [customApp, setCustomApp] = useState("");
  const [customDomain, setCustomDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [dirtyWhileConnected, setDirtyWhileConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setDirtyWhileConnected(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoadingApps(true);
    desktopApi
      .listDesktopApps()
      .then((apps) => {
        if (!cancelled) {
          setInstalledApps(apps);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInstalledApps([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingApps(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  const appRules = useMemo(() => state.rules.filter((r) => r.kind === "app"), [state.rules]);
  const domainRules = useMemo(() => state.rules.filter((r) => r.kind === "domain"), [state.rules]);

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    if (!q) {
      return installedApps;
    }
    return installedApps.filter(
      (app) => app.name.toLowerCase().includes(q) || app.value.toLowerCase().includes(q),
    );
  }, [installedApps, appSearch]);

  const markDirty = () => {
    if (isConnected) {
      setDirtyWhileConnected(true);
    }
  };

  const updateConfig = async (enabled: boolean, mode: SplitTunnelMode, useTun: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const next = await desktopApi.updateSplitTunnelConfig(enabled, mode, useTun);
      onStateChange(next);
      markDirty();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save split tunnel config.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleApp = async (app: InstalledAppItem) => {
    setBusy(true);
    setError(null);
    try {
      const existing = appRules.find((r) => r.value === app.value);
      let next: SplitTunnelState;
      if (existing) {
        next = await desktopApi.deleteSplitTunnelRule(existing.id);
      } else {
        next = await desktopApi.addSplitTunnelRule("app", app.value, app.name);
        if (!next.enabled || !next.use_tun) {
          next = await desktopApi.updateSplitTunnelConfig(true, next.mode, true);
        }
      }
      onStateChange(next);
      markDirty();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update app rule.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddCustomApp = async (event: FormEvent) => {
    event.preventDefault();
    const raw = customApp.trim();
    if (!raw) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const display = raw.split("/").pop()?.replace(/\.app$/i, "") || raw;
      let next = await desktopApi.addSplitTunnelRule("app", raw, display);
      if (!next.enabled || !next.use_tun) {
        next = await desktopApi.updateSplitTunnelConfig(true, next.mode, true);
      }
      onStateChange(next);
      setCustomApp("");
      markDirty();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add app rule.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDomain = async (value: string, label: string) => {
    setBusy(true);
    setError(null);
    try {
      const existing = domainRules.find((r) => r.value === value);
      let next: SplitTunnelState;
      if (existing) {
        next = await desktopApi.deleteSplitTunnelRule(existing.id);
      } else {
        next = await desktopApi.addSplitTunnelRule("domain", value, label);
        if (!next.enabled) {
          next = await desktopApi.updateSplitTunnelConfig(true, next.mode, next.use_tun);
        }
      }
      onStateChange(next);
      markDirty();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update domain rule.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddCustomDomain = async (event: FormEvent) => {
    event.preventDefault();
    const normalized = customDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .split("/")[0]
      .replace(/^\*\./, "")
      .replace(/^\./, "");
    if (!normalized || /\s/.test(normalized)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let next = await desktopApi.addSplitTunnelRule("domain", normalized, normalized);
      if (!next.enabled) {
        next = await desktopApi.updateSplitTunnelConfig(true, next.mode, next.use_tun);
      }
      onStateChange(next);
      setCustomDomain("");
      markDirty();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add domain rule.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRule = async (ruleId: number) => {
    setBusy(true);
    setError(null);
    try {
      const next = await desktopApi.deleteSplitTunnelRule(ruleId);
      onStateChange(next);
      markDirty();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove rule.");
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    setReconnecting(true);
    setError(null);
    try {
      await onApplyAndReconnect();
      setDirtyWhileConnected(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reconnect with new rules.");
    } finally {
      setReconnecting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[84vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#121215] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
              <div>
                <h2 className="text-sm font-medium text-white">Split Tunneling</h2>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  Choose which apps and domains bypass or exclusively use the VPN.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full px-3 py-1 text-xs text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="space-y-4 border-b border-white/[0.08] px-6 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void updateConfig(!state.enabled, state.mode, state.use_tun)}
                    className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                      state.enabled
                        ? "bg-white text-[#0b0b0d]"
                        : "border border-white/14 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]"
                    }`}
                  >
                    {state.enabled ? "Enabled" : "Disabled"}
                  </button>

                  <div className="inline-flex rounded-full border border-white/[0.08] bg-[#0b0b0d] p-0.5">
                    {(
                      [
                        { id: "bypass", label: "Bypass selected" },
                        { id: "only", label: "Only selected via VPN" },
                      ] as { id: SplitTunnelMode; label: string }[]
                    ).map((item) => {
                      const active = state.mode === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={busy}
                          onClick={() => void updateConfig(state.enabled, item.id, state.use_tun)}
                          className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                            active
                              ? "bg-white/15 text-white"
                              : "text-zinc-500 hover:text-zinc-300"
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void updateConfig(state.enabled, state.mode, !state.use_tun)}
                  className={`rounded-full border px-3.5 py-1.5 text-[11px] font-medium transition ${
                    state.use_tun
                      ? "border-white/30 bg-white/[0.1] text-white"
                      : "border-white/[0.08] bg-[#0b0b0d] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Per-App TUN: {state.use_tun ? "On" : "Off"}
                </button>
              </div>

              {state.use_tun && (
                <p className="text-[11px] text-zinc-400">
                  TUN mode routes individual apps via local sing-box into Xray and asks for your
                  system admin password when connecting.
                </p>
              )}

              {error && (
                <div className="rounded-xl border border-red-500/30 bg-red-950/45 px-3.5 py-2.5 text-xs text-red-200">
                  {error}
                </div>
              )}
            </div>

            <div className="flex items-center gap-6 border-b border-white/[0.08] px-6">
              {(
                [
                  { id: "apps", label: `Apps (${appRules.length})` },
                  { id: "domains", label: `Domains (${domainRules.length})` },
                ] as { id: ModalTab; label: string }[]
              ).map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`relative py-3 text-xs font-medium transition ${
                      active ? "text-white" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {item.label}
                    {active && (
                      <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-white" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              {tab === "apps" ? (
                <div className="space-y-4">
                  {appRules.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {appRules.map((rule) => (
                        <span
                          key={rule.id}
                          className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1 text-xs text-white"
                        >
                          <span>{rule.display_name}</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteRule(rule.id)}
                            className="text-zinc-400 transition hover:text-white"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={appSearch}
                      onChange={(e) => setAppSearch(e.target.value)}
                      placeholder="Filter installed apps (e.g. Discord, Chrome, Telegram)..."
                      className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0b0b0d] px-3.5 py-2 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/40"
                    />
                  </div>

                  {loadingApps ? (
                    <p className="py-6 text-center text-xs text-zinc-500">Scanning apps...</p>
                  ) : filteredApps.length === 0 ? (
                    <p className="py-6 text-center text-xs text-zinc-500">
                      No matching apps found.
                    </p>
                  ) : (
                    <div className="max-h-[220px] divide-y divide-white/[0.06] overflow-y-auto rounded-xl border border-white/[0.07] bg-[#0b0b0d]">
                      {filteredApps.map((app) => {
                        const selected = appRules.some((r) => r.value === app.value);
                        return (
                          <button
                            key={app.value}
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleApp(app)}
                            className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left transition hover:bg-white/[0.04]"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-white">{app.name}</p>
                              <p className="mono-nums truncate text-[10px] text-zinc-500">
                                {app.value}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium ${
                                selected
                                  ? "bg-white text-[#0b0b0d]"
                                  : "border border-white/12 text-zinc-400"
                              }`}
                            >
                              {selected ? "Added" : "Add"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <form onSubmit={handleAddCustomApp} className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={customApp}
                      onChange={(e) => setCustomApp(e.target.value)}
                      placeholder="Custom process or path (e.g. discord.exe or /Applications/App.app)"
                      className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0b0b0d] px-3.5 py-2 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/40"
                    />
                    <button
                      type="submit"
                      disabled={busy || !customApp.trim()}
                      className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-40"
                    >
                      Add
                    </button>
                  </form>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {DOMAIN_PRESETS.map((preset) => {
                      const active = domainRules.some((r) => r.value === preset.value);
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleDomain(preset.value, preset.label)}
                          className={`rounded-full px-3.5 py-1.5 text-xs transition ${
                            active
                              ? "bg-white font-medium text-[#0b0b0d]"
                              : "border border-white/12 bg-[#0b0b0d] text-zinc-300 hover:border-white/25 hover:text-white"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <form onSubmit={handleAddCustomDomain} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customDomain}
                      onChange={(e) => setCustomDomain(e.target.value)}
                      placeholder="Add domain or TLD (e.g. ru, ozon.ru, openai.com)"
                      className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0b0b0d] px-3.5 py-2 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/40"
                    />
                    <button
                      type="submit"
                      disabled={busy || !customDomain.trim()}
                      className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-40"
                    >
                      Add
                    </button>
                  </form>

                  {domainRules.length === 0 ? (
                    <p className="py-6 text-center text-xs text-zinc-500">
                      No domain rules added yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-[#0b0b0d]">
                      {domainRules.map((rule) => (
                        <div
                          key={rule.id}
                          className="flex items-center justify-between px-4 py-2.5"
                        >
                          <span className="mono-nums text-xs text-zinc-200">
                            {rule.display_name}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteRule(rule.id)}
                            className="text-xs text-zinc-500 transition hover:text-[#ff7b82]"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {dirtyWhileConnected && (
              <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] bg-[#16161a] px-6 py-3.5">
                <span className="text-xs text-zinc-300">
                  Reconnect VPN to apply updated split tunneling rules.
                </span>
                <button
                  type="button"
                  disabled={reconnecting}
                  onClick={() => void handleApply()}
                  className="shrink-0 rounded-full bg-white px-4 py-1.5 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-50"
                >
                  {reconnecting ? "Applying..." : "Apply & Reconnect"}
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

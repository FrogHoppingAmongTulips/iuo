import { AnimatePresence, motion } from "framer-motion";
import { FormEvent, useEffect, useMemo, useState } from "react";
import type { Translations } from "../i18n/translations";
import { desktopApi } from "../services/desktopApi";
import type { InstalledAppItem, SplitTunnelMode, SplitTunnelState } from "../types";

interface SplitTunnelModalProps {
  open: boolean;
  state: SplitTunnelState;
  isConnected: boolean;
  t: Translations;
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

function AppIconBadge({
  name,
  iconUrl,
  size = "md",
}: {
  name: string;
  iconUrl: string | null;
  size?: "sm" | "md";
}) {
  const dim = size === "sm" ? "h-4 w-4 rounded" : "h-7 w-7 rounded-lg";
  if (iconUrl) {
    return <img src={iconUrl} alt="" className={`${dim} shrink-0 object-contain`} />;
  }
  const letter = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <span
      className={`${dim} inline-flex shrink-0 items-center justify-center border border-white/10 bg-white/[0.07] font-medium text-zinc-300 ${
        size === "sm" ? "text-[9px]" : "text-[11px]"
      }`}
    >
      {letter}
    </span>
  );
}

export function SplitTunnelModal({
  open,
  state,
  isConnected,
  t,
  onStateChange,
  onApplyAndReconnect,
  onClose,
}: SplitTunnelModalProps) {
  const [tab, setTab] = useState<ModalTab>("apps");
  const [installedApps, setInstalledApps] = useState<InstalledAppItem[]>([]);
  const [appsLoaded, setAppsLoaded] = useState(false);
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
    if (appsLoaded) {
      return;
    }
    let cancelled = false;
    desktopApi
      .listDesktopApps()
      .then((apps) => {
        if (!cancelled) {
          setInstalledApps(apps);
          setAppsLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInstalledApps([]);
          setAppsLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, appsLoaded]);

  const iconMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const app of installedApps) {
      map.set(app.value, app.icon_data_url);
      map.set(app.name.toLowerCase(), app.icon_data_url);
    }
    return map;
  }, [installedApps]);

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
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-[590px] max-h-[86vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#121215] shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-6 py-4">
              <div>
                <h2 className="text-sm font-medium text-white">{t.split.title}</h2>
                <p className="mt-0.5 text-[11px] text-zinc-500">{t.split.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-white/12 px-3.5 py-1 text-xs text-zinc-300 transition hover:border-white/25 hover:text-white"
              >
                {t.common.close}
              </button>
            </div>

            <div className="shrink-0 space-y-3 border-b border-white/[0.08] px-6 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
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
                    {state.enabled ? t.common.enabled : t.common.disabled}
                  </button>

                  <div className="inline-flex rounded-full border border-white/[0.08] bg-[#0b0b0d] p-0.5">
                    {(
                      [
                        { id: "bypass", label: t.split.bypassSelected },
                        { id: "only", label: t.split.onlySelected },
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
                  {t.split.perAppTun}: {state.use_tun ? t.common.on : t.common.off}
                </button>
              </div>

              <p
                className={`text-[11px] transition-opacity duration-200 ${
                  state.use_tun ? "text-zinc-400 opacity-100" : "text-zinc-600 opacity-75"
                }`}
              >
                {t.split.tunHint}
              </p>

              {error && (
                <div className="rounded-xl border border-red-500/30 bg-red-950/45 px-3.5 py-2 text-xs text-red-200">
                  {error}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-6 border-b border-white/[0.08] px-6">
              {(
                [
                  { id: "apps", label: t.split.appsTab(appRules.length) },
                  { id: "domains", label: t.split.domainsTab(domainRules.length) },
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

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 py-4">
              {tab === "apps" ? (
                <div className="flex min-h-0 flex-1 flex-col gap-3">
                  <div className="flex min-h-[30px] shrink-0 items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {appRules.length === 0 ? (
                      <span className="text-[11px] text-zinc-600">
                        {t.split.filterAppsPlaceholder}
                      </span>
                    ) : (
                      appRules.map((rule) => {
                        const icon =
                          iconMap.get(rule.value) ??
                          iconMap.get(rule.display_name.toLowerCase()) ??
                          null;
                        return (
                          <span
                            key={rule.id}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] py-1 pr-2.5 pl-2 text-xs text-white"
                          >
                            <AppIconBadge name={rule.display_name} iconUrl={icon} size="sm" />
                            <span>{rule.display_name}</span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteRule(rule.id)}
                              className="ml-0.5 text-zinc-400 transition hover:text-white"
                            >
                              ×
                            </button>
                          </span>
                        );
                      })
                    )}
                  </div>

                  <input
                    type="text"
                    value={appSearch}
                    onChange={(e) => setAppSearch(e.target.value)}
                    placeholder={t.split.filterAppsPlaceholder}
                    className="w-full shrink-0 rounded-xl border border-white/10 bg-[#0b0b0d] px-3.5 py-2 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/40"
                  />

                  <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-white/[0.07] bg-[#0b0b0d]">
                    {!appsLoaded ? (
                      <p className="py-10 text-center text-xs text-zinc-500">
                        {t.split.scanningApps}
                      </p>
                    ) : filteredApps.length === 0 ? (
                      <p className="py-10 text-center text-xs text-zinc-500">
                        {t.split.noAppsFound}
                      </p>
                    ) : (
                      <div className="divide-y divide-white/[0.06]">
                        {filteredApps.map((app) => {
                          const selected = appRules.some((r) => r.value === app.value);
                          return (
                            <button
                              key={app.value}
                              type="button"
                              disabled={busy}
                              onClick={() => void handleToggleApp(app)}
                              className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <AppIconBadge name={app.name} iconUrl={app.icon_data_url} />
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-medium text-white">
                                    {app.name}
                                  </p>
                                  <p className="mono-nums truncate text-[10px] text-zinc-500">
                                    {app.value}
                                  </p>
                                </div>
                              </div>
                              <span
                                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                                  selected
                                    ? "bg-white text-[#0b0b0d]"
                                    : "border border-white/12 text-zinc-400"
                                }`}
                              >
                                {selected ? t.common.added : t.common.add}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <form onSubmit={handleAddCustomApp} className="flex shrink-0 items-center gap-2">
                    <input
                      type="text"
                      value={customApp}
                      onChange={(e) => setCustomApp(e.target.value)}
                      placeholder={t.split.customAppPlaceholder}
                      className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0b0b0d] px-3.5 py-2 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/40"
                    />
                    <button
                      type="submit"
                      disabled={busy || !customApp.trim()}
                      className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-40"
                    >
                      {t.common.add}
                    </button>
                  </form>
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col gap-3">
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {DOMAIN_PRESETS.map((preset) => {
                      const active = domainRules.some((r) => r.value === preset.value);
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleDomain(preset.value, preset.label)}
                          className={`rounded-full px-3.5 py-1.5 text-xs transition-colors ${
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

                  <form onSubmit={handleAddCustomDomain} className="flex shrink-0 items-center gap-2">
                    <input
                      type="text"
                      value={customDomain}
                      onChange={(e) => setCustomDomain(e.target.value)}
                      placeholder={t.split.customDomainPlaceholder}
                      className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0b0b0d] px-3.5 py-2 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/40"
                    />
                    <button
                      type="submit"
                      disabled={busy || !customDomain.trim()}
                      className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-40"
                    >
                      {t.common.add}
                    </button>
                  </form>

                  <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-white/[0.07] bg-[#0b0b0d]">
                    {domainRules.length === 0 ? (
                      <p className="py-10 text-center text-xs text-zinc-500">
                        {t.split.noDomainRules}
                      </p>
                    ) : (
                      <div className="divide-y divide-white/[0.06]">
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
                              className="rounded-full border border-red-500/30 px-3 py-1 text-[11px] text-[#ff7b82] transition hover:border-red-400/60 hover:bg-red-500/10"
                            >
                              {t.common.remove}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex h-[54px] shrink-0 items-center justify-between gap-4 border-t border-white/[0.08] bg-[#151519] px-6">
              <span className="text-xs text-zinc-400">
                {dirtyWhileConnected ? t.split.reconnectNotice : ""}
              </span>
              {dirtyWhileConnected && (
                <button
                  type="button"
                  disabled={reconnecting}
                  onClick={() => void handleApply()}
                  className="shrink-0 rounded-full bg-white px-4 py-1.5 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-50"
                >
                  {reconnecting ? t.split.applying : t.split.applyReconnect}
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

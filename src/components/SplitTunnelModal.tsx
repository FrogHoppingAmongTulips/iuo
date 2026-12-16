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

type ModalTab = "apps" | "sites";

const SITE_PRESETS: { label: string; value: string }[] = [
  { label: ".ru", value: "ru" },
  { label: ".рф", value: "xn--p1ai" },
  { label: "YouTube", value: "youtube.com" },
  { label: "Discord", value: "discord.com" },
  { label: "Telegram", value: "telegram.org" },
  { label: "Instagram", value: "instagram.com" },
  { label: "Twitch", value: "twitch.tv" },
];

const PRESET_VALUES = new Set(SITE_PRESETS.map((p) => p.value));

function AppIcon({ name, iconUrl }: { name: string; iconUrl: string | null }) {
  if (iconUrl) {
    return <img src={iconUrl} alt="" className="h-7 w-7 shrink-0 rounded-lg object-contain" />;
  }
  const letter = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.06] text-[11px] font-medium text-zinc-300">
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
  const [search, setSearch] = useState("");
  const [customSite, setCustomSite] = useState("");
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setDirty(false);
      setError(null);
      setSearch("");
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

  const appRules = useMemo(() => state.rules.filter((r) => r.kind === "app"), [state.rules]);
  const siteRules = useMemo(() => state.rules.filter((r) => r.kind === "domain"), [state.rules]);
  const customSiteRules = useMemo(
    () => siteRules.filter((r) => !PRESET_VALUES.has(r.value)),
    [siteRules],
  );

  const selectedAppValues = useMemo(
    () => new Set(appRules.map((r) => r.value)),
    [appRules],
  );

  const displayedApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? installedApps.filter((app) => app.name.toLowerCase().includes(q))
      : installedApps;
    return [...filtered].sort((a, b) => {
      const aSel = selectedAppValues.has(a.value) ? 0 : 1;
      const bSel = selectedAppValues.has(b.value) ? 0 : 1;
      if (aSel !== bSel) {
        return aSel - bSel;
      }
      return a.name.localeCompare(b.name);
    });
  }, [installedApps, search, selectedAppValues]);

  const syncEngineFlags = async (next: SplitTunnelState, modeOverride?: SplitTunnelMode) => {
    const hasRules = next.rules.length > 0;
    const hasApps = next.rules.some((r) => r.kind === "app");
    const targetMode = modeOverride ?? next.mode;
    if (
      next.enabled !== hasRules ||
      next.use_tun !== hasApps ||
      next.mode !== targetMode
    ) {
      return desktopApi.updateSplitTunnelConfig(hasRules, targetMode, hasApps);
    }
    return next;
  };

  const handleChangeMode = async (mode: SplitTunnelMode) => {
    if (busy || state.mode === mode) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await syncEngineFlags(state, mode);
      onStateChange(next);
      setDirty(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update mode.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleApp = async (app: InstalledAppItem) => {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const existing = appRules.find((r) => r.value === app.value);
      const rawNext = existing
        ? await desktopApi.deleteSplitTunnelRule(existing.id)
        : await desktopApi.addSplitTunnelRule("app", app.value, app.name);
      const synced = await syncEngineFlags(rawNext);
      onStateChange(synced);
      setDirty(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update app.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSite = async (value: string, label: string) => {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const existing = siteRules.find((r) => r.value === value);
      const rawNext = existing
        ? await desktopApi.deleteSplitTunnelRule(existing.id)
        : await desktopApi.addSplitTunnelRule("domain", value, label);
      const synced = await syncEngineFlags(rawNext);
      onStateChange(synced);
      setDirty(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update site.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddCustomSite = async (event: FormEvent) => {
    event.preventDefault();
    const normalized = customSite
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .split("/")[0]
      .replace(/^\*\./, "")
      .replace(/^\./, "");
    if (!normalized || /\s/.test(normalized) || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const rawNext = await desktopApi.addSplitTunnelRule("domain", normalized, normalized);
      const synced = await syncEngineFlags(rawNext);
      onStateChange(synced);
      setCustomSite("");
      setDirty(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add site.");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveRule = async (ruleId: number) => {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const rawNext = await desktopApi.deleteSplitTunnelRule(ruleId);
      const synced = await syncEngineFlags(rawNext);
      onStateChange(synced);
      setDirty(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove site.");
    } finally {
      setBusy(false);
    }
  };

  const handleDone = async () => {
    if (applying) {
      return;
    }
    if (dirty && isConnected) {
      setApplying(true);
      setError(null);
      try {
        await onApplyAndReconnect();
        setDirty(false);
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to apply rules.");
      } finally {
        setApplying(false);
      }
      return;
    }
    onClose();
  };

  const totalSelected = state.rules.length;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={() => void handleDone()}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-[560px] max-h-[84vh] w-full max-w-[540px] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#121215] shadow-2xl"
          >
            <div className="shrink-0 space-y-3.5 border-b border-white/[0.08] px-6 pt-5 pb-4">
              <h2 className="text-sm font-medium text-white">{t.split.title}</h2>

              <div className="grid grid-cols-2 rounded-full border border-white/[0.09] bg-[#0b0b0d] p-1">
                {(
                  [
                    { id: "bypass", label: t.split.bypassLabel },
                    { id: "only", label: t.split.onlyLabel },
                  ] as { id: SplitTunnelMode; label: string }[]
                ).map((item) => {
                  const active = state.mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={busy || applying}
                      onClick={() => void handleChangeMode(item.id)}
                      className={`rounded-full py-1.5 text-xs font-medium transition-colors ${
                        active ? "bg-white text-[#0b0b0d]" : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <p className="text-xs leading-relaxed text-zinc-400">
                {state.mode === "bypass" ? t.split.bypassHint : t.split.onlyHint}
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
                  { id: "apps", label: t.split.appsTab, count: appRules.length },
                  { id: "sites", label: t.split.sitesTab, count: siteRules.length },
                ] as { id: ModalTab; label: string; count: number }[]
              ).map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`relative flex items-center gap-1.5 py-3 text-xs font-medium transition-colors ${
                      active ? "text-white" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.count > 0 && (
                      <span className="mono-nums rounded-full bg-white/12 px-1.5 py-0.5 text-[10px] text-zinc-200">
                        {item.count}
                      </span>
                    )}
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
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t.split.searchAppsPlaceholder}
                    className="w-full shrink-0 rounded-xl border border-white/10 bg-[#0b0b0d] px-3.5 py-2.5 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/40"
                  />

                  <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto rounded-xl border border-white/[0.07] bg-[#0b0b0d]">
                    {!appsLoaded ? (
                      <p className="py-12 text-center text-xs text-zinc-500">
                        {t.split.scanningApps}
                      </p>
                    ) : displayedApps.length === 0 ? (
                      <p className="py-12 text-center text-xs text-zinc-500">
                        {t.split.noAppsFound}
                      </p>
                    ) : (
                      <div className="divide-y divide-white/[0.06]">
                        {displayedApps.map((app) => {
                          const selected = selectedAppValues.has(app.value);
                          return (
                            <button
                              key={app.value}
                              type="button"
                              disabled={busy || applying}
                              onClick={() => void handleToggleApp(app)}
                              className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                                selected ? "bg-white/[0.06]" : "hover:bg-white/[0.03]"
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <AppIcon name={app.name} iconUrl={app.icon_data_url} />
                                <span className="truncate text-sm font-medium text-white">
                                  {app.name}
                                </span>
                              </div>

                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                  selected
                                    ? "border-white bg-white text-[#0b0b0d]"
                                    : "border-white/20 bg-transparent"
                                }`}
                              >
                                {selected && (
                                  <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
                                    <path
                                      d="M2.5 6.2L5 8.6L9.5 3.6"
                                      stroke="currentColor"
                                      strokeWidth="1.8"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                  </svg>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col gap-4">
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {SITE_PRESETS.map((preset) => {
                      const active = siteRules.some((r) => r.value === preset.value);
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          disabled={busy || applying}
                          onClick={() => void handleToggleSite(preset.value, preset.label)}
                          className={`rounded-full px-4 py-1.5 text-xs transition-colors ${
                            active
                              ? "bg-white font-medium text-[#0b0b0d]"
                              : "border border-white/12 bg-[#0b0b0d] text-zinc-300 hover:border-white/28 hover:text-white"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <form onSubmit={handleAddCustomSite} className="flex shrink-0 items-center gap-2">
                    <input
                      type="text"
                      value={customSite}
                      onChange={(e) => setCustomSite(e.target.value)}
                      placeholder={t.split.customSitePlaceholder}
                      className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0b0b0d] px-3.5 py-2.5 text-xs text-white placeholder-zinc-600 outline-none transition focus:border-white/40"
                    />
                    <button
                      type="submit"
                      disabled={busy || applying || !customSite.trim()}
                      className="shrink-0 rounded-full bg-white px-4 py-2.5 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-40"
                    >
                      {t.common.add}
                    </button>
                  </form>

                  <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto rounded-xl border border-white/[0.07] bg-[#0b0b0d]">
                    {customSiteRules.length === 0 ? (
                      <p className="py-10 text-center text-xs text-zinc-500">
                        {t.split.noSitesAdded}
                      </p>
                    ) : (
                      <div className="divide-y divide-white/[0.06]">
                        {customSiteRules.map((rule) => (
                          <div
                            key={rule.id}
                            className="flex items-center justify-between px-4 py-3"
                          >
                            <span className="mono-nums text-xs text-zinc-200">
                              {rule.display_name}
                            </span>
                            <button
                              type="button"
                              disabled={busy || applying}
                              onClick={() => void handleRemoveRule(rule.id)}
                              className="rounded-full border border-white/12 px-3 py-1 text-[11px] text-zinc-400 transition hover:border-white/25 hover:text-white"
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

            <div className="flex h-[56px] shrink-0 items-center justify-between border-t border-white/[0.08] bg-[#151519] px-6">
              <span className="text-xs text-zinc-400">
                {totalSelected > 0 ? t.split.selectedCount(totalSelected) : t.split.noneSelected}
              </span>
              <button
                type="button"
                disabled={applying}
                onClick={() => void handleDone()}
                className="rounded-full bg-white px-5 py-1.5 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 disabled:opacity-55"
              >
                {applying ? t.split.applying : t.common.done}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

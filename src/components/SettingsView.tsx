import { motion } from "framer-motion";
import { useState } from "react";
import type { Translations } from "../i18n/translations";
import { desktopApi } from "../services/desktopApi";
import type { AppLanguage, AppSettings, ServerItem } from "../types";
import { ConfirmModal } from "./ConfirmModal";

interface SettingsViewProps {
  server: ServerItem;
  settings: AppSettings;
  t: Translations;
  onSettingsChange: (next: AppSettings) => void;
  onServerRemoved: (id: number) => void;
  onToast: (kind: "info" | "error", text: string) => void;
}

export function SettingsView({
  server,
  settings,
  t,
  onSettingsChange,
  onServerRemoved,
  onToast,
}: SettingsViewProps) {
  const [savingSettings, setSavingSettings] = useState(false);
  const [restartingXray, setRestartingXray] = useState(false);
  const [pendingAction, setPendingAction] = useState<"local" | "wipe" | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const updateSettings = async (language: AppLanguage, maskIps: boolean) => {
    if (savingSettings) {
      return;
    }
    setSavingSettings(true);
    try {
      const next = await desktopApi.updateAppSettings(language, maskIps);
      onSettingsChange(next);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRestartXray = async () => {
    setRestartingXray(true);
    try {
      await desktopApi.restartXray(server.id);
      onToast("info", t.settings.restartSuccess);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Failed to restart Xray.");
    } finally {
      setRestartingXray(false);
    }
  };

  const handleConfirmServerAction = async () => {
    if (!pendingAction) {
      return;
    }
    setActionBusy(true);
    try {
      if (pendingAction === "local") {
        await desktopApi.deleteServer(server.id);
      } else {
        await desktopApi.wipeServer(server.id);
      }
      setPendingAction(null);
      onServerRemoved(server.id);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Operation failed.");
      setActionBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="h-full w-full overflow-y-auto bg-[#0b0b0d] px-8 py-7"
    >
      <div className="max-w-[960px] space-y-10">
        <section>
          <h2 className="mb-2 text-xs font-medium tracking-wider text-zinc-500 uppercase">
            {t.settings.generalSection}
          </h2>

          <div className="divide-y divide-white/[0.08]">
            <div className="flex items-center justify-between gap-6 py-5">
              <div>
                <p className="text-sm font-medium text-white">{t.settings.languageTitle}</p>
                <p className="mt-1 text-xs text-zinc-500">{t.settings.languageDesc}</p>
              </div>
              <div className="inline-flex shrink-0 rounded-full border border-white/[0.1] bg-[#141417] p-0.5">
                {(
                  [
                    { id: "en", label: "English" },
                    { id: "ru", label: "Русский" },
                  ] as { id: AppLanguage; label: string }[]
                ).map((item) => {
                  const active = settings.language === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={savingSettings}
                      onClick={() => void updateSettings(item.id, settings.mask_ips)}
                      className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                        active
                          ? "bg-white text-[#0b0b0d]"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-6 py-5">
              <div>
                <p className="text-sm font-medium text-white">{t.settings.maskIpsTitle}</p>
                <p className="mt-1 text-xs text-zinc-500">{t.settings.maskIpsDesc}</p>
              </div>
              <div className="inline-flex shrink-0 rounded-full border border-white/[0.1] bg-[#141417] p-0.5">
                {(
                  [
                    { value: false, label: t.common.off },
                    { value: true, label: t.common.on },
                  ] as { value: boolean; label: string }[]
                ).map((item) => {
                  const active = settings.mask_ips === item.value;
                  return (
                    <button
                      key={String(item.value)}
                      type="button"
                      disabled={savingSettings}
                      onClick={() => void updateSettings(settings.language, item.value)}
                      className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                        active ? "bg-white text-[#0b0b0d]" : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-xs font-medium tracking-wider text-zinc-500 uppercase">
            {t.settings.serverSection} · {server.name}
          </h2>

          <div className="divide-y divide-white/[0.08]">
            <div className="flex items-center justify-between gap-6 py-5">
              <div>
                <p className="text-sm font-medium text-white">{t.settings.restartTitle}</p>
                <p className="mt-1 text-xs text-zinc-500">{t.settings.restartDesc}</p>
              </div>
              <button
                type="button"
                disabled={restartingXray || actionBusy}
                onClick={() => void handleRestartXray()}
                className="shrink-0 rounded-full border border-white/14 px-4 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-white/[0.06] disabled:opacity-45"
              >
                {restartingXray ? t.settings.restarting : t.settings.restartBtn}
              </button>
            </div>

            <div className="flex items-center justify-between gap-6 py-5">
              <div>
                <p className="text-sm font-medium text-[#e87074]">{t.settings.removeTitle}</p>
                <p className="mt-1 text-xs text-zinc-500">{t.settings.removeDesc}</p>
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setPendingAction("local")}
                className="shrink-0 rounded-full border border-red-500/35 px-4 py-2 text-xs font-medium text-[#ff7b82] transition hover:border-red-400/60 hover:bg-red-500/10 disabled:opacity-45"
              >
                {t.settings.removeBtn}
              </button>
            </div>

            <div className="flex items-center justify-between gap-6 py-5">
              <div>
                <p className="text-sm font-medium text-[#e87074]">{t.settings.wipeTitle}</p>
                <p className="mt-1 text-xs text-zinc-500">{t.settings.wipeDesc}</p>
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setPendingAction("wipe")}
                className="shrink-0 rounded-full border border-red-500/35 px-4 py-2 text-xs font-medium text-[#ff7b82] transition hover:border-red-400/60 hover:bg-red-500/10 disabled:opacity-45"
              >
                {t.settings.wipeBtn}
              </button>
            </div>
          </div>
        </section>
      </div>

      <ConfirmModal
        open={pendingAction !== null}
        title={
          pendingAction === "wipe" ? t.settings.wipeConfirmTitle : t.settings.removeConfirmTitle
        }
        body={
          pendingAction === "wipe"
            ? t.settings.wipeConfirmBody(server.name)
            : t.settings.removeConfirmBody(server.name)
        }
        confirmLabel={
          actionBusy
            ? pendingAction === "wipe"
              ? t.settings.wiping
              : t.common.removing
            : pendingAction === "wipe"
              ? t.settings.wipeBtn
              : t.settings.removeBtn
        }
        cancelLabel={t.common.cancel}
        busy={actionBusy}
        onConfirm={() => void handleConfirmServerAction()}
        onCancel={() => setPendingAction(null)}
      />
    </motion.div>
  );
}

import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Cpu,
  HardDrive,
  Network,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { desktopApi } from "../services/desktopApi";
import type { PortsData, ServerItem, ServerSummary } from "../types";
import { IsometricRack } from "./IsometricRack";

interface DashboardTabProps {
  server: ServerItem;
  servers: ServerItem[];
  onSelectServer: (serverId: number) => void;
  onServerDeleted: (id: number) => void;
}

export function DashboardTab({
  server,
  servers,
  onSelectServer,
  onServerDeleted,
}: DashboardTabProps) {
  const [summary, setSummary] = useState<ServerSummary | null>(null);
  const [ports, setPorts] = useState<PortsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [restarting, setRestarting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, portsRes] = await Promise.all([
        desktopApi.getSummary(server.id),
        desktopApi.getPorts(server.id),
      ]);
      setSummary(summaryRes);
      setPorts(portsRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить данные сервера.");
    } finally {
      setLoading(false);
    }
  }, [server.id]);

  useEffect(() => {
    setConfirmDelete(false);
    setNotice(null);
    void loadData();
  }, [loadData]);

  const handleRestart = async () => {
    setRestarting(true);
    setNotice(null);
    setError(null);
    try {
      const res = await desktopApi.restartXray(server.id);
      setNotice(`Xray перезапущен. Статус: ${res.status}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка перезапуска Xray.");
    } finally {
      setRestarting(false);
    }
  };

  const handleDeleteServer = async () => {
    setDeleting(true);
    setError(null);
    try {
      await desktopApi.deleteServer(server.id);
      onServerDeleted(server.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось удалить сервер.");
      setDeleting(false);
    }
  };

  const xrayActive = summary?.xray_status === "работает";

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className={`mono-nums inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[11px] ${
              xrayActive
                ? "border-[#2e5bff]/45 bg-[#2e5bff]/15 text-[#9eb8ff]"
                : "border-white/12 bg-white/[0.04] text-zinc-400"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                xrayActive ? "bg-[#4f7bff] shadow-[0_0_8px_#4f7bff]" : "bg-zinc-500"
              }`}
            />
            {summary
              ? `XRAY: ${summary.xray_status.toUpperCase()}${summary.xray_version ? ` · ${summary.xray_version}` : ""}`
              : "ОПРОС УЗЛА..."}
          </span>

          <span className="mono-nums hidden text-[11px] text-zinc-500 lg:inline">
            АПТАЙМ: {summary ? summary.uptime_label : "—"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-medium text-white transition hover:border-white/25 hover:bg-white/[0.08] active:scale-[0.98] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Обновить</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRestart()}
            disabled={restarting}
            className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-medium text-black transition hover:bg-zinc-200 active:scale-[0.98] disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${restarting ? "animate-spin" : ""}`} />
            <span>{restarting ? "Перезапуск..." : "Рестарт Xray"}</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmDelete((prev) => !prev)}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-zinc-500 transition hover:border-red-500/35 hover:text-red-300"
            aria-label="Удалить сервер"
            title="Удалить сервер из приложения"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <AnimatePresence>
        {confirmDelete && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3">
              <p className="text-xs text-red-100">
                Удалить сервер «{server.name}» из локального списка? На самом VPS файлы и Xray
                затронуты не будут.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  disabled={deleting}
                  className="rounded-full border border-white/15 bg-black/60 px-4 py-1.5 text-xs text-zinc-200 transition hover:bg-black"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteServer()}
                  disabled={deleting}
                  className="rounded-full bg-red-500 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-red-400 disabled:opacity-60"
                >
                  {deleting ? "Удаляю..." : "Удалить узел"}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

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

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 xl:col-span-7">
          <IsometricRack
            server={server}
            servers={servers}
            summary={summary}
            loading={loading}
            onSelectServer={onSelectServer}
          />
        </div>

        <div className="col-span-12 grid grid-cols-2 gap-3.5 xl:col-span-5">
          <IndexedMetricCard
            index="001"
            icon={<Cpu className="h-3.5 w-3.5 text-[#6b93ff]" />}
            label="CPU"
            value={summary ? `${summary.cpu_usage_percent.toFixed(1)}%` : "—"}
            detail={
              summary ? `${summary.cpu_cores} яд. · load ${summary.load_avg[0].toFixed(2)}` : "—"
            }
            percent={summary?.cpu_usage_percent ?? 0}
          />
          <IndexedMetricCard
            index="002"
            icon={<Activity className="h-3.5 w-3.5 text-[#6b93ff]" />}
            label="Память RAM"
            value={summary ? `${summary.ram_usage_percent}%` : "—"}
            detail={summary ? `${summary.ram_used_mb} / ${summary.ram_total_mb} МБ` : "—"}
            percent={summary?.ram_usage_percent ?? 0}
          />
          <IndexedMetricCard
            index="003"
            icon={<HardDrive className="h-3.5 w-3.5 text-[#6b93ff]" />}
            label="Диск /"
            value={summary ? `${summary.disk_usage_percent}%` : "—"}
            detail={
              summary
                ? `${summary.disk_used_gb.toFixed(1)} / ${summary.disk_total_gb.toFixed(1)} ГБ`
                : "—"
            }
            percent={summary?.disk_usage_percent ?? 0}
          />
          <IndexedMetricCard
            index="004"
            icon={<Network className="h-3.5 w-3.5 text-[#6b93ff]" />}
            label="Трафик сети"
            value={summary ? summary.net_rx_label : "—"}
            detail={summary ? `↑ ${summary.net_tx_label}` : "—"}
            percent={null}
          />
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <section className="obsidian-card col-span-12 flex flex-col rounded-2xl p-5 xl:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#6b93ff]" />
              <h3 className="text-sm font-medium text-white">Диагностика протоколов</h3>
            </div>
            <span className="mono-nums text-[10px] uppercase tracking-[0.18em] text-zinc-500">
              HEALTH
            </span>
          </div>

          {ports && ports.checks.length > 0 ? (
            <div className="space-y-2.5">
              {ports.checks.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-black/75 px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-white">{item.title}</p>
                    <p className="mono-nums mt-0.5 text-[11px] text-zinc-500">
                      {item.transport} :{item.port}
                    </p>
                  </div>
                  <span
                    className={`mono-nums shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] uppercase tracking-[0.12em] ${
                      item.listening
                        ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-300"
                        : "border-red-400/30 bg-red-500/15 text-red-300"
                    }`}
                  >
                    {item.listening ? "слушает" : "не слушает"}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/40 px-4 py-8 text-center">
              <p className="text-xs font-medium text-zinc-300">Активных VPN-протоколов нет</p>
              <p className="mt-1 text-[11px] text-zinc-500">
                Откройте раздел «Протоколы», чтобы включить VLESS REALITY или Hysteria 2.
              </p>
            </div>
          )}
        </section>

        <section className="obsidian-card col-span-12 flex flex-col rounded-2xl p-5 xl:col-span-7">
          <div className="mb-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-[#6b93ff]" />
              <h3 className="text-sm font-medium text-white">Открытые порты</h3>
            </div>
            <span className="mono-nums text-[11px] text-zinc-500">
              {ports ? `${ports.ports.length} LISTENING` : "..."}
            </span>
          </div>

          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-black/75">
            <div className="mono-nums grid grid-cols-12 border-b border-white/[0.08] bg-white/[0.025] px-3.5 py-2 text-[10px] uppercase tracking-[0.16em] text-zinc-500">
              <span className="col-span-2">PROTO</span>
              <span className="col-span-2">PORT</span>
              <span className="col-span-4">ADDRESS</span>
              <span className="col-span-4 text-right">PROCESS</span>
            </div>

            <div className="max-h-56 divide-y divide-white/[0.04] overflow-y-auto">
              {ports && ports.ports.length > 0 ? (
                ports.ports.slice(0, 30).map((item, idx) => (
                  <div
                    key={`${item.protocol}-${item.port}-${item.address}-${idx}`}
                    className="mono-nums grid grid-cols-12 items-center px-3.5 py-2 text-[11px] transition hover:bg-white/[0.03]"
                  >
                    <span className="col-span-2 text-zinc-400">{item.protocol}</span>
                    <span className="col-span-2 font-medium text-white">:{item.port}</span>
                    <span className="col-span-4 truncate text-zinc-400">{item.address}</span>
                    <span className="col-span-4 truncate text-right text-zinc-200">
                      {item.process}
                    </span>
                  </div>
                ))
              ) : (
                <p className="py-8 text-center text-xs text-zinc-500">
                  {loading ? "Сканирую сокеты..." : "Нет открытых портов."}
                </p>
              )}
            </div>
          </div>
        </section>
      </div>
    </motion.div>
  );
}

interface IndexedMetricCardProps {
  index: string;
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
  percent: number | null;
}

function IndexedMetricCard({
  index,
  icon,
  label,
  value,
  detail,
  percent,
}: IndexedMetricCardProps) {
  const isHot = percent !== null && percent >= 80;

  return (
    <div className="obsidian-card relative flex flex-col justify-between overflow-hidden rounded-2xl p-4">
      <div
        className="pointer-events-none absolute -top-10 -right-10 h-24 w-24 rounded-full opacity-35 blur-2xl"
        style={{ backgroundColor: isHot ? "#ff6a2b" : "#2e5bff" }}
      />

      <div className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-2">
          {icon}
          <span className="mono-nums text-[10px] uppercase tracking-[0.16em] text-zinc-400">
            {label}
          </span>
        </div>
        <span className="mono-nums text-[10px] text-zinc-600">{index}</span>
      </div>

      <div className="relative z-10 mt-4">
        <div className="mono-nums text-2xl font-medium tracking-tight text-white">{value}</div>
        <div className="mono-nums mt-1 truncate text-[11px] text-zinc-500">{detail}</div>
      </div>

      <div className="relative z-10 mt-4">
        {percent !== null ? (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <motion.div
              initial={false}
              animate={{ width: `${Math.max(3, Math.min(100, percent))}%` }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className={`h-full rounded-full ${isHot ? "spectral-bar-hot" : "spectral-bar-h"}`}
            />
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#3b6bff]" />
            <span className="mono-nums text-[10px] uppercase tracking-[0.16em] text-zinc-500">
              RX / TX LIVE
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

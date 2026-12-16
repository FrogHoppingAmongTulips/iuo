import { motion } from "framer-motion";
import {
  Activity,
  Cpu,
  HardDrive,
  Network,
  Radio,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { hapticImpact, hapticNotify } from "../telegram";
import type { PortsData, ServerItem, ServerSummary } from "../types";
import { ThermalCanvas } from "./ThermalCanvas";

interface DashboardTabProps {
  server: ServerItem;
  onServerDeleted: (id: number) => void;
}

export function DashboardTab({ server, onServerDeleted }: DashboardTabProps) {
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
        api.getSummary(server.id),
        api.getPorts(server.id),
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
    hapticImpact("medium");
    try {
      const res = await api.restartXray(server.id);
      setNotice(`Xray перезапущен. Статус: ${res.status}.`);
      hapticNotify("success");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка перезапуска Xray.");
      hapticNotify("error");
    } finally {
      setRestarting(false);
    }
  };

  const handleDeleteServer = async () => {
    setDeleting(true);
    setError(null);
    hapticImpact("heavy");
    try {
      await api.deleteServer(server.id);
      hapticNotify("success");
      onServerDeleted(server.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось удалить сервер.");
      hapticNotify("error");
      setDeleting(false);
    }
  };

  const thermalEnergy = loading
    ? 1.05
    : summary
      ? Math.max(0.35, Math.min(1.25, 0.35 + summary.cpu_usage_percent / 100))
      : 0.4;

  const xrayActive = summary?.xray_status === "работает";

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24 }}
      className="space-y-3.5"
    >
      <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#08080b]">
        <ThermalCanvas intensity={thermalEnergy} height={134} className="rounded-none border-0" />
        <div className="absolute inset-0 flex flex-col justify-between p-4">
          <div className="flex items-start justify-between">
            <div>
              <p className="mono-nums text-[11px] text-zinc-300/90">
                {server.username}@{server.host}:{server.port}
              </p>
              <h2 className="mt-0.5 text-xl font-medium tracking-tight text-white">
                {summary?.hostname ?? server.name}
              </h2>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] backdrop-blur-md ${
                xrayActive
                  ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
                  : "border-white/15 bg-black/50 text-zinc-300"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  xrayActive ? "bg-emerald-400" : "bg-zinc-400"
                }`}
              />
              {summary
                ? `Xray: ${summary.xray_status}${summary.xray_version ? ` ${summary.xray_version}` : ""}`
                : "Загрузка..."}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs text-zinc-200">
            <span className="mono-nums">
              Аптайм: {summary ? summary.uptime_label : "—"}
            </span>
            <span className="mono-nums">
              Протоколы: {summary?.active_protocols ?? 0} · Клиенты: {summary?.clients_count ?? 0}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            hapticImpact("light");
            void loadData();
          }}
          disabled={loading}
          className="flex items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-4 py-2.5 text-xs font-medium text-white transition active:scale-[0.98] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Обновить</span>
        </button>
        <button
          type="button"
          onClick={() => void handleRestart()}
          disabled={restarting}
          className="flex items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 text-xs font-medium text-black transition active:scale-[0.98] disabled:opacity-50"
        >
          <RotateCcw className={`h-3.5 w-3.5 ${restarting ? "animate-spin" : ""}`} />
          <span>{restarting ? "Перезапуск..." : "Рестарт Xray"}</span>
        </button>
      </div>

      {notice && (
        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5">
        <MetricCard
          icon={<Cpu className="h-3.5 w-3.5 text-zinc-400" />}
          label="CPU"
          value={summary ? `${summary.cpu_usage_percent.toFixed(1)}%` : "—"}
          detail={
            summary
              ? `${summary.cpu_cores} яд. · load ${summary.load_avg[0].toFixed(2)}`
              : "—"
          }
          percent={summary?.cpu_usage_percent ?? 0}
        />
        <MetricCard
          icon={<Activity className="h-3.5 w-3.5 text-zinc-400" />}
          label="RAM"
          value={summary ? `${summary.ram_usage_percent}%` : "—"}
          detail={summary ? `${summary.ram_used_mb} / ${summary.ram_total_mb} МБ` : "—"}
          percent={summary?.ram_usage_percent ?? 0}
        />
        <MetricCard
          icon={<HardDrive className="h-3.5 w-3.5 text-zinc-400" />}
          label="Диск /"
          value={summary ? `${summary.disk_usage_percent}%` : "—"}
          detail={
            summary
              ? `${summary.disk_used_gb.toFixed(1)} / ${summary.disk_total_gb.toFixed(1)} ГБ`
              : "—"
          }
          percent={summary?.disk_usage_percent ?? 0}
        />
        <MetricCard
          icon={<Network className="h-3.5 w-3.5 text-zinc-400" />}
          label="Сеть"
          value={summary ? summary.net_rx_label : "—"}
          detail={summary ? `↑ ${summary.net_tx_label}` : "—"}
          percent={null}
        />
      </div>

      <section className="glass-surface rounded-3xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-zinc-400" />
            <h3 className="text-sm font-medium text-white">Порты и диагностика</h3>
          </div>
          <span className="mono-nums text-[11px] text-zinc-500">
            {ports ? `${ports.ports.length} открыто` : "..."}
          </span>
        </div>

        {ports && ports.checks.length > 0 && (
          <div className="mb-3 space-y-1.5">
            {ports.checks.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between rounded-2xl border border-white/8 bg-black/70 px-3 py-2 text-xs"
              >
                <span className="text-zinc-200">{item.title}</span>
                <div className="flex items-center gap-2">
                  <span className="mono-nums text-zinc-400">
                    {item.transport} :{item.port}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] ${
                      item.listening
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-red-500/15 text-red-300"
                    }`}
                  >
                    {item.listening ? "слушает" : "не слушает"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
          {ports && ports.ports.length > 0 ? (
            ports.ports.slice(0, 20).map((item, idx) => (
              <div
                key={`${item.protocol}-${item.port}-${item.address}-${idx}`}
                className="mono-nums flex items-center justify-between rounded-xl px-2.5 py-1.5 text-[11px] odd:bg-white/[0.025]"
              >
                <span className="w-10 text-zinc-500">{item.protocol}</span>
                <span className="w-14 text-white">:{item.port}</span>
                <span className="flex-1 truncate text-zinc-400">{item.address}</span>
                <span className="max-w-24 truncate text-right text-zinc-300">{item.process}</span>
              </div>
            ))
          ) : (
            <p className="py-3 text-center text-xs text-zinc-500">
              {loading ? "Сканирую порты..." : "Нет открытых портов."}
            </p>
          )}
        </div>
      </section>

      <div className="pt-1">
        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => {
              hapticImpact("light");
              setConfirmDelete(true);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/8 bg-white/[0.02] py-2.5 text-xs text-zinc-500 transition hover:border-red-500/30 hover:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Удалить сервер из бота</span>
          </button>
        ) : (
          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3">
            <p className="mb-2.5 text-xs text-red-100">
              Удалить сервер «{server.name}» из бота? Файлы на самом VPS затронуты не будут.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={deleting}
                className="rounded-full border border-white/15 bg-black/50 py-2 text-xs text-zinc-200"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteServer()}
                disabled={deleting}
                className="rounded-full bg-red-500 py-2 text-xs font-medium text-white disabled:opacity-60"
              >
                {deleting ? "Удаляю..." : "Удалить"}
              </button>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}

interface MetricCardProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
  percent: number | null;
}

function MetricCard({ icon, label, value, detail, percent }: MetricCardProps) {
  return (
    <div className="glass-surface rounded-2xl p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-[0.14em] text-zinc-400">{label}</span>
        {icon}
      </div>
      <div className="mono-nums mt-2 text-xl font-medium tracking-tight text-white">{value}</div>
      <div className="mono-nums mt-0.5 truncate text-[11px] text-zinc-400">{detail}</div>
      {percent !== null && (
        <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-white transition-all duration-500"
            style={{ width: `${Math.max(2, Math.min(100, percent))}%` }}
          />
        </div>
      )}
    </div>
  );
}

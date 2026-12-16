import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Eye, EyeOff, KeyRound, Server, Terminal, X } from "lucide-react";
import { FormEvent, useState } from "react";
import { api } from "../api";
import { hapticImpact, hapticNotify } from "../telegram";
import type { ServerItem } from "../types";
import { ThermalCanvas } from "./ThermalCanvas";

interface ConnectSheetProps {
  mode: "hero" | "modal";
  onClose?: () => void;
  onConnected: (server: ServerItem) => void;
}

export function ConnectSheet({ mode, onClose, onConnected }: ConnectSheetProps) {
  const [name, setName] = useState("");
  const [agentUrl, setAgentUrl] = useState("");
  const [agentToken, setAgentToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedUrl = agentUrl.trim();
    const trimmedToken = agentToken.trim();

    if (!trimmedName || !trimmedUrl || !trimmedToken) {
      setError("Заполните название сервера, URL агента и токен.");
      hapticNotify("error");
      return;
    }
    if (!trimmedUrl.startsWith("http://") && !trimmedUrl.startsWith("https://")) {
      setError("URL агента должен начинаться с http:// или https://.");
      hapticNotify("error");
      return;
    }

    setLoading(true);
    hapticImpact("medium");

    try {
      const server = await api.createServer({
        name: trimmedName,
        agent_url: trimmedUrl,
        agent_token: trimmedToken,
      });
      setAgentToken("");
      hapticNotify("success");
      onConnected(server);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось подключиться к агенту.");
      hapticNotify("error");
    } finally {
      setLoading(false);
    }
  };

  const formCard = (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="relative w-full overflow-hidden rounded-3xl border border-white/10 bg-[#070709] p-5 shadow-2xl"
    >
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/5">
            <Server className="h-4 w-4 text-white" />
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-zinc-400">tgvpn-agent</p>
            <h2 className="text-base font-medium tracking-tight text-white">
              {mode === "hero" ? "Подключение сервера" : "Новый сервер"}
            </h2>
          </div>
        </div>
        {mode === "modal" && onClose && (
          <button
            type="button"
            onClick={() => {
              hapticImpact("light");
              onClose();
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-400 transition hover:text-white"
            aria-label="Закрыть"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <ThermalCanvas
        intensity={loading ? 1.25 : 0.48}
        height={mode === "hero" ? 132 : 96}
        className="mb-5"
      />

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="mb-1.5 block text-[11px] uppercase tracking-[0.14em] text-zinc-400">
            Название
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Например, DE-1 или Финляндия"
            disabled={loading}
            className="w-full rounded-2xl border border-white/10 bg-black px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/35"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-[11px] uppercase tracking-[0.14em] text-zinc-400">
            URL агента на VPS
          </label>
          <input
            type="url"
            value={agentUrl}
            onChange={(e) => setAgentUrl(e.target.value)}
            placeholder="http://198.51.100.10:9443"
            autoCapitalize="off"
            autoCorrect="off"
            disabled={loading}
            className="mono-nums w-full rounded-2xl border border-white/10 bg-black px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/35"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-[11px] uppercase tracking-[0.14em] text-zinc-400">
            Токен агента
          </label>
          <div className="relative">
            <input
              type={showToken ? "text" : "password"}
              value={agentToken}
              onChange={(e) => setAgentToken(e.target.value)}
              placeholder="64 hex-символа из /etc/tgvpn-agent/agent.token"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              disabled={loading}
              className="mono-nums w-full rounded-2xl border border-white/10 bg-black py-2.5 pr-9 pl-3.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/35"
            />
            <button
              type="button"
              onClick={() => setShowToken((prev) => !prev)}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-500 transition hover:text-zinc-200"
              aria-label="Показать токен"
            >
              {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowGuide((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-2xl border border-white/8 bg-white/[0.03] px-3 py-2 text-[11px] text-zinc-400 transition hover:text-zinc-200"
        >
          <span className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 text-zinc-300" />
            <span>Как поставить tgvpn-agent на VPS</span>
          </span>
          <span>{showGuide ? "Скрыть" : "Показать"}</span>
        </button>

        <AnimatePresence>
          {showGuide && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden rounded-2xl border border-white/10 bg-black p-3 text-[11px] leading-relaxed text-zinc-300"
            >
              <p className="mb-1.5 text-zinc-400">
                1. Скопируйте собранный <code className="text-white">tgvpn-agent</code> и{" "}
                <code className="text-white">deploy/install-agent.sh</code> на Ubuntu/Debian VPS.
              </p>
              <p className="mono-nums rounded-xl bg-white/[0.05] px-2.5 py-1.5 text-[10px] text-zinc-200">
                sudo bash install-agent.sh ./tgvpn-agent
              </p>
              <p className="mt-2 mb-1 text-zinc-400">2. Прочитайте токен на сервере:</p>
              <p className="mono-nums rounded-xl bg-white/[0.05] px-2.5 py-1.5 text-[10px] text-zinc-200">
                sudo cat /etc/tgvpn-agent/agent.token
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex items-center gap-2 rounded-2xl border border-white/8 bg-white/[0.03] px-3 py-2 text-[11px] text-zinc-400">
          <KeyRound className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
          <span>Бот работает в облаке Telegram и общается с VPS по токену агента.</span>
        </div>

        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden rounded-2xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
            >
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        <button
          type="submit"
          disabled={loading}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-medium text-black transition active:scale-[0.98] disabled:opacity-60"
        >
          {loading ? (
            <>
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-black/25 border-t-black" />
              <span>Проверяю связь с агентом...</span>
            </>
          ) : (
            <>
              <span>Подключить сервер</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </motion.div>
  );

  if (mode === "hero") {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-8">
        <div className="mb-6 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/5 px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-zinc-300">
            tgvpn · cloud
          </span>
          <h1 className="mt-4 text-3xl font-medium tracking-tight text-white">
            Управление VPS
            <span className="block text-zinc-400">прямо в Telegram</span>
          </h1>
        </div>
        {formCard}
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-3 backdrop-blur-md sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading && onClose) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md">{formCard}</div>
    </motion.div>
  );
}

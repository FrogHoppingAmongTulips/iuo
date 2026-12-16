import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Eye, EyeOff, Lock, Server, X } from "lucide-react";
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
  const [host, setHost] = useState("");
  const [port, setPort] = useState("22");
  const [username, setUsername] = useState("root");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const parsedPort = Number.parseInt(port.trim(), 10);
    if (!name.trim() || !host.trim() || !username.trim() || !password) {
      setError("Заполните название сервера, IP-адрес, пользователя и пароль.");
      hapticNotify("error");
      return;
    }
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setError("Порт SSH должен быть числом от 1 до 65535.");
      hapticNotify("error");
      return;
    }

    setLoading(true);
    hapticImpact("medium");

    try {
      const server = await api.createServer({
        name: name.trim(),
        host: host.trim(),
        port: parsedPort,
        username: username.trim(),
        password,
      });
      setPassword("");
      hapticNotify("success");
      onConnected(server);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось подключиться к серверу.");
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
            <p className="text-[11px] uppercase tracking-[0.18em] text-zinc-400">SSH доступ</p>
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

        <div className="grid grid-cols-3 gap-2.5">
          <div className="col-span-2">
            <label className="mb-1.5 block text-[11px] uppercase tracking-[0.14em] text-zinc-400">
              IP или домен
            </label>
            <input
              type="text"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="198.51.100.10"
              autoCapitalize="off"
              autoCorrect="off"
              disabled={loading}
              className="mono-nums w-full rounded-2xl border border-white/10 bg-black px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/35"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[11px] uppercase tracking-[0.14em] text-zinc-400">
              Порт
            </label>
            <input
              type="number"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              disabled={loading}
              className="mono-nums w-full rounded-2xl border border-white/10 bg-black px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/35"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1.5 block text-[11px] uppercase tracking-[0.14em] text-zinc-400">
              Пользователь
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoCapitalize="off"
              autoCorrect="off"
              disabled={loading}
              className="mono-nums w-full rounded-2xl border border-white/10 bg-black px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/35"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[11px] uppercase tracking-[0.14em] text-zinc-400">
              Пароль SSH
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="off"
                disabled={loading}
                className="w-full rounded-2xl border border-white/10 bg-black py-2.5 pr-9 pl-3.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/35"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-500 transition hover:text-zinc-200"
                aria-label="Показать пароль"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-white/8 bg-white/[0.03] px-3 py-2 text-[11px] text-zinc-400">
          <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
          <span>Пароль используется один раз: бот установит ключ Ed25519 и зашифрует его.</span>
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
              <span>Подключаю и ставлю ключ...</span>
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
            tgvpn
          </span>
          <h1 className="mt-4 text-3xl font-medium tracking-tight text-white">
            Управление VPS
            <span className="block text-zinc-400">без лишних панелей</span>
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

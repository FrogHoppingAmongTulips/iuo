import { AnimatePresence, motion } from "framer-motion";
import { FormEvent, useState } from "react";
import type { Translations } from "../i18n/translations";
import { desktopApi } from "../services/desktopApi";
import type { ServerItem } from "../types";

interface ConnectSheetProps {
  mode: "hero" | "modal";
  t: Translations;
  onClose?: () => void;
  onConnected: (server: ServerItem) => void;
}

type ConnectPhase = "idle" | "connecting";

export function ConnectSheet({ mode, t, onClose, onConnected }: ConnectSheetProps) {
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("22");
  const [username, setUsername] = useState("root");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phase, setPhase] = useState<ConnectPhase>("idle");
  const [error, setError] = useState<string | null>(null);

  const isBusy = phase !== "idle";

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const parsedPort = Number.parseInt(port.trim(), 10);
    if (!name.trim() || !host.trim() || !username.trim() || !password) {
      setError(t.connect.fillFields);
      return;
    }
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setError(t.connect.invalidPort);
      return;
    }

    setPhase("connecting");
    try {
      const server = await desktopApi.addServer({
        name: name.trim(),
        host: host.trim(),
        port: parsedPort,
        username: username.trim(),
        password,
      });
      setPassword("");
      onConnected(server);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect to server.");
      setPhase("idle");
    }
  };

  const fields = (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="mb-1.5 block text-xs font-medium text-zinc-400">{t.connect.name}</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Server 1"
          disabled={isBusy}
          className="w-full rounded-xl border border-white/10 bg-[#141417] px-4 py-3 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/55"
        />
      </div>

      <div className="grid grid-cols-12 gap-3">
        <div className="col-span-8">
          <label className="mb-1.5 block text-xs font-medium text-zinc-400">{t.connect.ip}</label>
          <input
            type="text"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="198.51.100.10"
            autoCapitalize="off"
            autoCorrect="off"
            disabled={isBusy}
            className="mono-nums w-full rounded-xl border border-white/10 bg-[#141417] px-4 py-3 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/55"
          />
        </div>
        <div className="col-span-4">
          <label className="mb-1.5 block text-xs font-medium text-zinc-400">{t.connect.port}</label>
          <input
            type="text"
            inputMode="numeric"
            value={port}
            onChange={(e) => setPort(e.target.value.replace(/[^0-9]/g, "").slice(0, 5))}
            placeholder="22"
            disabled={isBusy}
            className="mono-nums w-full rounded-xl border border-white/10 bg-[#141417] px-4 py-3 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/55"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-400">
            {t.connect.username}
          </label>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoCapitalize="off"
            autoCorrect="off"
            disabled={isBusy}
            className="mono-nums w-full rounded-xl border border-white/10 bg-[#141417] px-4 py-3 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/55"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-400">
            {t.connect.password}
          </label>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="off"
              disabled={isBusy}
              className="w-full rounded-xl border border-white/10 bg-[#141417] py-3 pr-14 pl-4 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-white/55"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-[11px] text-zinc-400 transition hover:text-white"
            >
              {showPassword ? t.connect.hide : t.connect.show}
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden rounded-xl border border-red-500/30 bg-red-950/50 px-4 py-2.5 text-xs text-red-200"
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>

      <button
        type="submit"
        disabled={isBusy}
        className="mt-2 w-full rounded-full bg-white py-3.5 text-sm font-medium text-[#0b0b0d] transition hover:bg-zinc-200 active:scale-[0.99] disabled:opacity-65"
      >
        {isBusy ? t.connect.connecting : t.connect.connect}
      </button>
    </form>
  );

  if (mode === "hero") {
    return (
      <div className="relative flex h-screen w-screen flex-col items-center justify-center overflow-hidden bg-[#0b0b0d] text-white">
        <div data-tauri-drag-region className="fixed top-0 right-0 left-0 z-20 h-11" />

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="relative z-10 w-full max-w-[400px] px-6"
        >
          <h1 className="mb-10 text-center text-3xl font-semibold tracking-[0.18em] text-white lowercase">
            iuo
          </h1>
          {fields}
        </motion.div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy && onClose) {
          onClose();
        }
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.98 }}
        transition={{ duration: 0.16, ease: "easeOut" }}
        className="w-full max-w-[430px] rounded-2xl border border-white/10 bg-[#121215] p-7 shadow-2xl"
      >
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-base font-medium text-white">{t.connect.title}</h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="rounded-full border border-white/12 px-3 py-1 text-xs text-zinc-400 transition hover:border-white/25 hover:text-white disabled:opacity-40"
            >
              {t.common.close}
            </button>
          )}
        </div>
        {fields}
      </motion.div>
    </motion.div>
  );
}

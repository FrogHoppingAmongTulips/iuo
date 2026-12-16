import { AnimatePresence, motion } from "framer-motion";
import { FormEvent, useEffect, useRef, useState } from "react";
import { desktopApi } from "../services/desktopApi";
import type { ServerItem } from "../types";
import { DitherBackdrop } from "./DitherBackdrop";

interface ConnectSheetProps {
  mode: "hero" | "modal";
  onClose?: () => void;
  onConnected: (server: ServerItem) => void;
}

type ConnectPhase = "idle" | "connecting" | "entering";

export function ConnectSheet({ mode, onClose, onConnected }: ConnectSheetProps) {
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("22");
  const [username, setUsername] = useState("root");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phase, setPhase] = useState<ConnectPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const isBusy = phase !== "idle";

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const parsedPort = Number.parseInt(port.trim(), 10);
    if (!name.trim() || !host.trim() || !username.trim() || !password) {
      setError("Fill in name, IP, username, and password.");
      return;
    }
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setError("Port must be between 1 and 65535.");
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
      setPhase("entering");
      timerRef.current = window.setTimeout(() => {
        onConnected(server);
      }, 320);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect to server.");
      setPhase("idle");
    }
  };

  const fields = (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="mb-1.5 block text-xs font-medium text-[#c8d8ff]">Name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="DE-1"
          disabled={isBusy}
          className="w-full rounded-xl border border-[#6e90ff]/28 bg-[#030b33]/92 px-4 py-3 text-sm text-white placeholder-[#5670ba] outline-none transition focus:border-white"
        />
      </div>

      <div className="grid grid-cols-12 gap-3">
        <div className="col-span-8">
          <label className="mb-1.5 block text-xs font-medium text-[#c8d8ff]">IP</label>
          <input
            type="text"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="198.51.100.10"
            autoCapitalize="off"
            autoCorrect="off"
            disabled={isBusy}
            className="mono-nums w-full rounded-xl border border-[#6e90ff]/28 bg-[#030b33]/92 px-4 py-3 text-sm text-white placeholder-[#5670ba] outline-none transition focus:border-white"
          />
        </div>
        <div className="col-span-4">
          <label className="mb-1.5 block text-xs font-medium text-[#c8d8ff]">Port</label>
          <input
            type="number"
            value={port}
            onChange={(e) => setPort(e.target.value)}
            disabled={isBusy}
            className="mono-nums w-full rounded-xl border border-[#6e90ff]/28 bg-[#030b33]/92 px-4 py-3 text-sm text-white placeholder-[#5670ba] outline-none transition focus:border-white"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#c8d8ff]">Username</label>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoCapitalize="off"
            autoCorrect="off"
            disabled={isBusy}
            className="mono-nums w-full rounded-xl border border-[#6e90ff]/28 bg-[#030b33]/92 px-4 py-3 text-sm text-white placeholder-[#5670ba] outline-none transition focus:border-white"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#c8d8ff]">Password</label>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="off"
              disabled={isBusy}
              className="w-full rounded-xl border border-[#6e90ff]/28 bg-[#030b33]/92 py-3 pr-14 pl-4 text-sm text-white placeholder-[#5670ba] outline-none transition focus:border-white"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-[11px] text-[#9cb4ff] transition hover:text-white"
            >
              {showPassword ? "hide" : "show"}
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
            className="overflow-hidden rounded-xl bg-red-500/20 px-4 py-2.5 text-xs text-red-100"
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>

      <button
        type="submit"
        disabled={isBusy}
        className="mt-2 w-full rounded-full bg-white py-3.5 text-sm font-medium text-[#020826] transition hover:bg-[#dfe8ff] active:scale-[0.99] disabled:opacity-65"
      >
        {phase === "connecting"
          ? "Connecting..."
          : phase === "entering"
            ? "Connected"
            : "Connect"}
      </button>
    </form>
  );

  if (mode === "hero") {
    return (
      <div className="relative flex h-screen w-screen flex-col items-center justify-center overflow-hidden bg-[#020826] text-white">
        <DitherBackdrop active={isBusy} />
        <div
          data-tauri-drag-region
          className="fixed top-0 right-0 left-0 z-20 h-11"
        />

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={phase === "entering" ? { opacity: 0, y: -12 } : { opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-10 w-full max-w-[420px] px-6"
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020826]/88 p-6 backdrop-blur-xl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy && onClose) {
          onClose();
        }
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 12 }}
        transition={{ duration: 0.22 }}
        className="w-full max-w-[440px] rounded-2xl bg-[#040e3b] p-7 shadow-[0_32px_90px_rgba(0,0,0,0.65)]"
      >
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-lg font-medium text-white">Add Server</h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="text-xs text-[#8da8ff] transition hover:text-white disabled:opacity-40"
            >
              Close
            </button>
          )}
        </div>
        {fields}
      </motion.div>
    </motion.div>
  );
}

import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, Eye, EyeOff, KeyRound, Lock, Radio, Server, Shield, X } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import appIcon from "../assets/app-icon.png";
import handHumanRight from "../assets/hand-human-right.png";
import handRobotLeft from "../assets/hand-robot-left.png";
import { desktopApi } from "../services/desktopApi";
import type { ServerItem } from "../types";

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
  const [isFocused, setIsFocused] = useState(false);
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
      setError("Заполните название сервера, IP-адрес, пользователя и пароль.");
      return;
    }
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setError("Порт SSH должен быть числом от 1 до 65535.");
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
      }, 780);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось подключиться к серверу.");
      setPhase("idle");
    }
  };

  const formSurface = (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.98 }}
      animate={
        phase === "entering"
          ? { opacity: 0, scale: 1.04, y: -8 }
          : { opacity: 1, y: 0, scale: 1 }
      }
      transition={{ duration: phase === "entering" ? 0.55 : 0.42, ease: [0.22, 1, 0.36, 1] }}
      className="relative w-full overflow-hidden rounded-2xl border border-white/12 bg-[#06070b]/92 p-6 shadow-[0_28px_90px_rgba(0,0,0,0.92)] backdrop-blur-2xl"
    >
      <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#3b6bff] to-transparent opacity-90" />
      <span className="pointer-events-none absolute top-2.5 left-2.5 h-2.5 w-2.5 border-t border-l border-white/25" />
      <span className="pointer-events-none absolute top-2.5 right-2.5 h-2.5 w-2.5 border-t border-r border-white/25" />
      <span className="pointer-events-none absolute bottom-2.5 left-2.5 h-2.5 w-2.5 border-b border-l border-white/25" />
      <span className="pointer-events-none absolute right-2.5 bottom-2.5 h-2.5 w-2.5 border-r border-b border-white/25" />

      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#2e5bff]/35 bg-[#2e5bff]/12">
            <Server className="h-4 w-4 text-[#6b93ff]" />
          </div>
          <div>
            <p className="mono-nums text-[10px] uppercase tracking-[0.22em] text-zinc-400">
              {mode === "hero" ? "01 // SSH HANDSHAKE" : "NEW NODE // SSH"}
            </p>
            <h2 className="text-[15px] font-medium tracking-tight text-white">
              {mode === "hero" ? "Подключение сервера" : "Добавить новый сервер"}
            </h2>
          </div>
        </div>

        {mode === "modal" && onClose ? (
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-zinc-400 transition hover:border-white/25 hover:text-white disabled:opacity-40"
            aria-label="Закрыть"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <span className="mono-nums inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[10px] text-zinc-400">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                phase === "connecting"
                  ? "animate-ping bg-[#3b6bff]"
                  : phase === "entering"
                    ? "bg-emerald-400"
                    : "bg-[#3b6bff]"
              }`}
            />
            {phase === "connecting" ? "SYNC" : phase === "entering" ? "LINKED" : "READY"}
          </span>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        className="space-y-3.5"
      >
        <div>
          <label className="mono-nums mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-zinc-400">
            Название узла
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Например, DE-1 или Финляндия"
            disabled={isBusy}
            className="w-full rounded-xl border border-white/10 bg-black/90 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-[#3b6bff] focus:shadow-[0_0_0_3px_rgba(46,91,255,0.16)]"
          />
        </div>

        <div className="grid grid-cols-12 gap-3">
          <div className="col-span-8">
            <label className="mono-nums mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-zinc-400">
              IP или домен
            </label>
            <input
              type="text"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="198.51.100.10"
              autoCapitalize="off"
              autoCorrect="off"
              disabled={isBusy}
              className="mono-nums w-full rounded-xl border border-white/10 bg-black/90 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-[#3b6bff] focus:shadow-[0_0_0_3px_rgba(46,91,255,0.16)]"
            />
          </div>
          <div className="col-span-4">
            <label className="mono-nums mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-zinc-400">
              Порт
            </label>
            <input
              type="number"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              disabled={isBusy}
              className="mono-nums w-full rounded-xl border border-white/10 bg-black/90 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-[#3b6bff] focus:shadow-[0_0_0_3px_rgba(46,91,255,0.16)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mono-nums mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-zinc-400">
              Пользователь
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoCapitalize="off"
              autoCorrect="off"
              disabled={isBusy}
              className="mono-nums w-full rounded-xl border border-white/10 bg-black/90 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-[#3b6bff] focus:shadow-[0_0_0_3px_rgba(46,91,255,0.16)]"
            />
          </div>
          <div>
            <label className="mono-nums mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-zinc-400">
              Пароль SSH
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="off"
                disabled={isBusy}
                className="w-full rounded-xl border border-white/10 bg-black/90 py-2.5 pr-9 pl-3.5 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-[#3b6bff] focus:shadow-[0_0_0_3px_rgba(46,91,255,0.16)]"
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

        <div className="flex items-center gap-2.5 rounded-xl border border-white/8 bg-white/[0.025] px-3.5 py-2.5 text-[11px] text-zinc-400">
          <Lock className="h-3.5 w-3.5 shrink-0 text-[#6b93ff]" />
          <span>
            Пароль нужен один раз: приложение установит ключ Ed25519 и зашифрует его в локальном
            хранилище.
          </span>
        </div>

        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
            >
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        <button
          type="submit"
          disabled={isBusy}
          className="mt-1 flex w-full items-center justify-center gap-2.5 rounded-full bg-white px-5 py-3 text-sm font-medium text-black transition hover:bg-zinc-200 active:scale-[0.985] disabled:opacity-75"
        >
          {phase === "connecting" ? (
            <>
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-black/25 border-t-black" />
              <span>Устанавливаю SSH-ключ Ed25519...</span>
            </>
          ) : phase === "entering" ? (
            <>
              <Check className="h-4 w-4 text-emerald-700" />
              <span>Подключено</span>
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
    const leftHandAnimate =
      phase === "entering"
        ? { x: 64, y: -10, scale: 1.06, opacity: 0 }
        : phase === "connecting"
          ? { x: 34, y: -6, scale: 1.03, opacity: 1 }
          : isFocused
            ? { x: 14, y: -4, scale: 1.01, opacity: 0.98 }
            : { x: 0, y: 0, scale: 1, opacity: 0.92 };

    const rightHandAnimate =
      phase === "entering"
        ? { x: -64, y: 10, scale: 1.06, opacity: 0 }
        : phase === "connecting"
          ? { x: -34, y: 6, scale: 1.03, opacity: 1 }
          : isFocused
            ? { x: -14, y: 4, scale: 1.01, opacity: 0.98 }
            : { x: 0, y: 0, scale: 1, opacity: 0.94 };

    return (
      <div className="relative flex h-screen w-screen flex-col justify-between overflow-hidden bg-black text-white">
        <div className="tech-grid pointer-events-none absolute inset-0 opacity-75" />

        <motion.div
          animate={{
            opacity: phase === "entering" ? 1 : phase === "connecting" ? 0.9 : isFocused ? 0.72 : 0.55,
            scale: phase === "entering" ? 2.1 : phase === "connecting" ? 1.18 : 1,
          }}
          transition={{ duration: phase === "entering" ? 0.7 : 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-none absolute top-1/2 left-1/2 h-[560px] w-[780px] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(46, 91, 255, 0.30) 0%, rgba(114, 152, 255, 0.11) 36%, rgba(255, 114, 72, 0.05) 58%, rgba(0, 0, 0, 0) 76%)",
            filter: "blur(26px)",
          }}
        />

        <div className="pointer-events-none absolute top-1/2 right-0 left-0 h-px -translate-y-1/2 bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" />
        <div className="pointer-events-none absolute top-16 bottom-14 left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-white/[0.06] to-transparent" />

        <div className="pointer-events-none absolute top-24 left-8 hidden flex-col items-center gap-3 xl:flex">
          <span className="mono-nums text-[9px] tracking-[0.22em] text-zinc-600">+</span>
          <div className="spectral-bar h-28 w-[3px] rounded-full opacity-85" />
          <span className="mono-nums text-[9px] tracking-[0.22em] text-zinc-600">01</span>
        </div>

        <div className="pointer-events-none absolute top-24 right-8 hidden flex-col items-center gap-3 xl:flex">
          <div className="flex h-6 w-6 items-center justify-center rounded-full border border-white/15">
            <span className="h-1 w-1 rounded-full bg-white/50" />
          </div>
          <div className="h-24 w-px bg-gradient-to-b from-white/25 to-transparent" />
          <span className="mono-nums text-[9px] tracking-[0.2em] text-zinc-600">SSH</span>
        </div>

        <header
          data-tauri-drag-region
          className="relative z-20 flex h-14 shrink-0 items-center justify-between border-b border-white/[0.06] pr-8 pl-24"
        >
          <div className="flex items-center gap-3">
            <img
              src={appIcon}
              alt="iuo"
              className="h-6 w-6 rounded-md object-cover ring-1 ring-white/20"
            />
            <span className="text-xs font-semibold uppercase tracking-[0.28em] text-white">
              iuo
            </span>
            <span className="h-3.5 w-px bg-white/15" />
            <span className="mono-nums text-[10px] uppercase tracking-[0.2em] text-zinc-500">
              DIRECT VPS & VPN CONSOLE
            </span>
          </div>

          <div className="mono-nums flex items-center gap-4 text-[10px] uppercase tracking-[0.18em] text-zinc-500">
            <span>ED25519</span>
            <span className="text-zinc-700">/</span>
            <span>AES-256-GCM</span>
            <span className="text-zinc-700">/</span>
            <span className="text-[#6b93ff]">XRAY CORE</span>
          </div>
        </header>

        <main className="relative z-10 flex flex-1 items-center justify-center px-8">
          <motion.div
            initial={{ x: -120, opacity: 0 }}
            animate={leftHandAnimate}
            transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute top-[18%] -left-6 z-0 w-[33vw] max-w-[440px] min-w-[240px] lg:left-0"
          >
            <motion.img
              src={handRobotLeft}
              alt=""
              draggable={false}
              animate={phase === "idle" ? { y: [0, -7, 0] } : { y: 0 }}
              transition={{ duration: 5.8, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
              className="w-full select-none object-contain"
              style={{
                filter:
                  phase === "connecting"
                    ? "drop-shadow(0 0 28px rgba(46, 91, 255, 0.52))"
                    : "drop-shadow(0 0 18px rgba(130, 170, 255, 0.16))",
              }}
            />
          </motion.div>

          <motion.div
            initial={{ x: 120, opacity: 0 }}
            animate={rightHandAnimate}
            transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute -right-6 bottom-[12%] z-0 w-[33vw] max-w-[440px] min-w-[240px] lg:right-0"
          >
            <motion.img
              src={handHumanRight}
              alt=""
              draggable={false}
              animate={phase === "idle" ? { y: [0, 7, 0] } : { y: 0 }}
              transition={{
                duration: 6.2,
                repeat: Number.POSITIVE_INFINITY,
                ease: "easeInOut",
                delay: 0.4,
              }}
              className="w-full select-none object-contain"
              style={{
                filter:
                  phase === "connecting"
                    ? "drop-shadow(0 0 28px rgba(255, 168, 122, 0.42))"
                    : "drop-shadow(0 0 16px rgba(255, 200, 175, 0.14))",
              }}
            />
          </motion.div>

          <div className="relative z-10 flex w-full max-w-[492px] flex-col items-center">
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={phase === "entering" ? { opacity: 0, y: -20 } : { opacity: 1, y: 0 }}
              transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
              className="mb-6 text-center"
            >
              <h1 className="text-[36px] leading-[1.08] font-medium tracking-[-0.03em] text-white">
                Управление VPS и VPN{" "}
                <span className="block text-zinc-400">напрямую с устройства</span>
              </h1>
              <p className="mono-nums mt-2.5 text-[11px] tracking-[0.14em] text-zinc-500">
                SSH · VLESS REALITY · HYSTERIA 2 · ZERO CLOUD
              </p>
            </motion.div>

            {formSurface}
          </div>

          <AnimatePresence>
            {phase === "entering" && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35 }}
                className="pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center bg-black/75 backdrop-blur-md"
              >
                <motion.div
                  initial={{ scale: 0.4, opacity: 0.9 }}
                  animate={{ scale: 2.8, opacity: 0 }}
                  transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute h-44 w-44 rounded-full border border-[#4c7bff]"
                />
                <motion.div
                  initial={{ scale: 0.75, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.32 }}
                  className="flex flex-col items-center gap-3"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#4c7bff]/50 bg-[#2e5bff]/20 shadow-[0_0_40px_rgba(46,91,255,0.65)]">
                    <Check className="h-6 w-6 text-white" />
                  </div>
                  <p className="mono-nums text-xs uppercase tracking-[0.24em] text-white">
                    SSH LINK ESTABLISHED
                  </p>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <footer className="relative z-20 flex h-11 shrink-0 items-center justify-between border-t border-white/[0.06] px-8">
          <span className="mono-nums text-[10px] uppercase tracking-[0.2em] text-zinc-500">
            LOCAL VAULT · NO INTERMEDIARIES
          </span>
          <div className="flex items-center gap-4 text-zinc-600">
            <KeyRound className="h-3.5 w-3.5" />
            <Shield className="h-3.5 w-3.5" />
            <Radio className="h-3.5 w-3.5" />
            <Server className="h-3.5 w-3.5" />
          </div>
          <span className="mono-nums text-[10px] uppercase tracking-[0.2em] text-zinc-500">
            MACOS · WINDOWS · LINUX
          </span>
        </footer>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-6 backdrop-blur-lg"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy && onClose) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[540px]">{formSurface}</div>
    </motion.div>
  );
}

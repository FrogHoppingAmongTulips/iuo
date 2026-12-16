import { AnimatePresence, motion } from "framer-motion";
import { Check, Copy, X } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import type { ClientLinkItem } from "../types";

interface QrModalProps {
  link: ClientLinkItem | null;
  onClose: () => void;
}

export function QrModal({ link, onClose }: QrModalProps) {
  const [copied, setCopied] = useState(false);
  const [qrUrl, setQrUrl] = useState<string>("");

  useEffect(() => {
    if (!link) {
      setQrUrl("");
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(link.uri, {
      width: 640,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#000000",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrUrl("");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [link]);

  const handleCopy = async () => {
    if (!link) {
      return;
    }
    try {
      await navigator.clipboard.writeText(link.uri);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <AnimatePresence>
      {link && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-6 backdrop-blur-xl"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12 }}
            transition={{ duration: 0.22 }}
            className="obsidian-card relative w-full max-w-md overflow-hidden rounded-2xl p-6 shadow-2xl"
          >
            <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#3b6bff] to-transparent" />

            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="mono-nums text-[10px] uppercase tracking-[0.2em] text-[#6b93ff]">
                  {link.title}
                </p>
                <h3 className="mt-0.5 truncate text-sm font-medium text-white">{link.label}</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-zinc-400 transition hover:text-white"
                aria-label="Закрыть QR-код"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-white p-3.5">
              {qrUrl ? (
                <img
                  src={qrUrl}
                  alt={link.label}
                  className="mx-auto aspect-square w-full max-w-[300px] object-contain"
                />
              ) : (
                <span className="text-xs text-zinc-500">Генерация QR-кода...</span>
              )}
            </div>

            <p className="mt-3.5 text-center text-[11px] text-zinc-400">
              Отсканируйте камерой телефона в v2RayTun, v2rayNG или Hiddify
            </p>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-white py-2.5 text-xs font-medium text-black transition hover:bg-zinc-200 active:scale-[0.98]"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Ссылка скопирована" : "Скопировать ссылку"}</span>
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

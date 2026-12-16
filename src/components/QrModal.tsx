import { AnimatePresence, motion } from "framer-motion";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import type { Translations } from "../i18n/translations";
import type { ClientLinkItem } from "../types";

interface QrModalProps {
  link: ClientLinkItem | null;
  t: Translations;
  onClose: () => void;
}

export function QrModal({ link, t, onClose }: QrModalProps) {
  const [copied, setCopied] = useState(false);
  const [qrUrl, setQrUrl] = useState("");

  useEffect(() => {
    if (!link) {
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(link.uri, {
      width: 640,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0b0b0d",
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
      setTimeout(() => setCopied(false), 1600);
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
          transition={{ duration: 0.24, ease: "easeOut" }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 10 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#141417] p-6 shadow-2xl"
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-zinc-400">{link.title}</p>
                <h3 className="mt-0.5 truncate text-sm font-medium text-white">{link.label}</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 rounded-full border border-white/12 px-3 py-1 text-xs text-zinc-400 transition hover:border-white/25 hover:text-white"
              >
                {t.common.close}
              </button>
            </div>

            <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-white p-3.5">
              {qrUrl && (
                <motion.img
                  key={qrUrl}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.22 }}
                  src={qrUrl}
                  alt={link.label}
                  className="mx-auto aspect-square w-full max-w-[300px] object-contain"
                />
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="mt-5 w-full rounded-full bg-white py-2.5 text-xs font-medium text-[#0b0b0d] transition hover:bg-zinc-200 active:scale-[0.99]"
            >
              {copied
                ? t.common.copied
                : link.protocol === "wireguard"
                  ? t.common.copyConfig
                  : t.common.copyLink}
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

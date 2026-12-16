import { AnimatePresence, motion } from "framer-motion";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import type { ClientLinkItem } from "../types";

interface QrModalProps {
  link: ClientLinkItem | null;
  onClose: () => void;
}

export function QrModal({ link, onClose }: QrModalProps) {
  const [copied, setCopied] = useState(false);
  const [qrUrl, setQrUrl] = useState("");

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
        dark: "#020826",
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#020826]/88 p-6 backdrop-blur-xl"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.2 }}
            className="w-full max-w-sm rounded-2xl bg-[#051042] p-6 shadow-2xl"
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-[#8da8ff]">{link.title}</p>
                <h3 className="mt-0.5 truncate text-sm font-medium text-white">{link.label}</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 text-xs text-[#8da8ff] transition hover:text-white"
              >
                Закрыть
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
                <span className="text-xs text-[#020826]">...</span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="mt-5 w-full rounded-full bg-white py-2.5 text-xs font-medium text-[#020826] transition hover:bg-[#dfe8ff] active:scale-[0.99]"
            >
              {copied ? "Скопировано" : "Скопировать ссылку"}
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

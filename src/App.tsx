import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { ConnectSheet } from "./components/ConnectSheet";
import { QrModal } from "./components/QrModal";
import { ServerWorkspace } from "./components/ServerWorkspace";
import { desktopApi } from "./services/desktopApi";
import type { ClientLinkItem, ServerItem } from "./types";

export function App() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [activeServerId, setActiveServerId] = useState<number | null>(null);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [activeQr, setActiveQr] = useState<ClientLinkItem | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const data = await desktopApi.bootstrap();
        if (cancelled) {
          return;
        }
        setServers(data.servers);
        const restoredId = data.ui_state.active_server_id;
        const matched = data.servers.find((s) => s.id === restoredId);
        setActiveServerId(matched ? matched.id : (data.servers[0]?.id ?? null));
      } catch (err) {
        if (!cancelled) {
          setBootError(
            err instanceof Error ? err.message : "Не удалось инициализировать приложение iuo.",
          );
        }
      } finally {
        if (!cancelled) {
          setBooting(false);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const activeServer = useMemo(
    () => servers.find((s) => s.id === activeServerId) ?? null,
    [servers, activeServerId],
  );

  const selectServer = (serverId: number) => {
    setActiveServerId(serverId);
    void desktopApi.saveUiState(serverId, "workspace").catch(() => {});
  };

  const handleServerConnected = (server: ServerItem) => {
    setServers((prev) => [...prev, server]);
    setActiveServerId(server.id);
    setShowConnectModal(false);
    void desktopApi.saveUiState(server.id, "workspace").catch(() => {});
  };

  const handleServerRemoved = (removedId: number) => {
    setServers((prev) => {
      const remaining = prev.filter((s) => s.id !== removedId);
      const nextId = remaining[0]?.id ?? null;
      setActiveServerId(nextId);
      void desktopApi.saveUiState(nextId, "workspace").catch(() => {});
      return remaining;
    });
  };

  if (booting) {
    return (
      <main className="flex h-screen w-screen items-center justify-center bg-[#020826] text-white">
        <span className="text-xl font-semibold tracking-[0.2em] lowercase">iuo</span>
      </main>
    );
  }

  if (bootError) {
    return (
      <main className="flex h-screen w-screen items-center justify-center bg-[#020826] px-6 text-white">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-medium">Ошибка запуска</h1>
          <p className="mt-2 text-xs text-[#9cb4ff]">{bootError}</p>
        </div>
      </main>
    );
  }

  return (
    <AnimatePresence mode="wait">
      {!activeServer ? (
        <motion.div
          key="hero-stage"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
        >
          <ConnectSheet mode="hero" onConnected={handleServerConnected} />
        </motion.div>
      ) : (
        <motion.div
          key="workspace-stage"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="flex h-screen w-screen overflow-hidden bg-[#020826] text-white"
        >
          <aside className="flex w-[248px] shrink-0 flex-col border-r border-[#6e90ff]/14 bg-[#030b33]">
            <div data-tauri-drag-region className="h-11 shrink-0" />

            <div className="px-5 pb-5">
              <span className="text-xl font-semibold tracking-[0.18em] text-white lowercase">
                iuo
              </span>
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-4">
              {servers.map((srv) => {
                const isActive = srv.id === activeServer.id;
                return (
                  <button
                    key={srv.id}
                    type="button"
                    onClick={() => selectServer(srv.id)}
                    className={`w-full rounded-xl px-4 py-3 text-left transition ${
                      isActive
                        ? "bg-[#0d2eff] text-white"
                        : "text-[#b8cbff] hover:bg-[#07165c] hover:text-white"
                    }`}
                  >
                    <p className="truncate text-sm font-medium">{srv.name}</p>
                    <p
                      className={`mono-nums mt-0.5 truncate text-[11px] ${
                        isActive ? "text-white/80" : "text-[#718ee0]"
                      }`}
                    >
                      {srv.host}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-[#6e90ff]/14 p-3">
              <button
                type="button"
                onClick={() => setShowConnectModal(true)}
                className="w-full rounded-full bg-white py-2.5 text-xs font-medium text-[#020826] transition hover:bg-[#dfe8ff] active:scale-[0.99]"
              >
                Добавить сервер
              </button>
            </div>
          </aside>

          <ServerWorkspace
            key={activeServer.id}
            server={activeServer}
            onServerRemoved={handleServerRemoved}
            onOpenQr={setActiveQr}
          />

          <AnimatePresence>
            {showConnectModal && (
              <ConnectSheet
                mode="modal"
                onClose={() => setShowConnectModal(false)}
                onConnected={handleServerConnected}
              />
            )}
          </AnimatePresence>

          <QrModal link={activeQr} onClose={() => setActiveQr(null)} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

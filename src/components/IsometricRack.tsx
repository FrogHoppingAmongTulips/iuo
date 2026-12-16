import { motion } from "framer-motion";
import type { ServerItem, ServerSummary } from "../types";

interface IsometricRackProps {
  server: ServerItem;
  servers: ServerItem[];
  summary: ServerSummary | null;
  loading: boolean;
  onSelectServer: (serverId: number) => void;
}

const BLADE_COUNT = 6;

export function IsometricRack({
  server,
  servers,
  summary,
  loading,
  onSelectServer,
}: IsometricRackProps) {
  const activeServerIdx = Math.max(
    0,
    servers.findIndex((item) => item.id === server.id),
  );
  const activeSlot = Math.min(BLADE_COUNT - 1, activeServerIdx % BLADE_COUNT);
  const cpu = summary?.cpu_usage_percent ?? 0;
  const ram = summary?.ram_usage_percent ?? 0;
  const isHot = cpu >= 80 || ram >= 85;
  const heatRatio = Math.max(0.06, Math.min(1, Math.max(cpu, ram) / 100));

  const accentStroke = isHot ? "#ff884d" : "#5e87ff";
  const accentTop = isHot ? "#ff7738" : "#325dff";
  const accentLeft = isHot ? "#d84e18" : "#1f46e0";
  const accentRight = isHot ? "#a3370c" : "#1532ab";
  const glowColor = isHot ? "rgba(255, 107, 43, 0.55)" : "rgba(46, 91, 255, 0.62)";

  return (
    <div className="obsidian-card relative flex h-full min-h-[344px] flex-col justify-between overflow-hidden rounded-2xl p-5">
      <div className="tech-grid pointer-events-none absolute inset-0 opacity-60" />

      <div
        className="pointer-events-none absolute top-1/2 left-[42%] h-64 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors duration-500"
        style={{
          background: isHot
            ? "radial-gradient(circle, rgba(255, 107, 43, 0.24) 0%, rgba(0, 0, 0, 0) 70%)"
            : "radial-gradient(circle, rgba(46, 91, 255, 0.28) 0%, rgba(0, 0, 0, 0) 70%)",
          filter: "blur(24px)",
        }}
      />

      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="mono-nums flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-zinc-400">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: isHot ? "#ff7738" : "#3b6bff" }}
          />
          <span>RACK // {server.name}</span>
          <span className="text-zinc-600">·</span>
          <span className="text-zinc-500">
            {server.username}@{server.host}:{server.port}
          </span>
        </div>
        <span className="mono-nums text-[10px] uppercase tracking-[0.2em] text-zinc-500">
          {servers.length} {servers.length === 1 ? "NODE" : "NODES"}
        </span>
      </div>

      <div className="relative z-10 my-2 flex flex-1 items-center justify-between gap-4">
        <div className="hidden flex-col items-center gap-2 pl-1 sm:flex">
          <span className="mono-nums text-[9px] text-zinc-600">100</span>
          <div className="relative h-32 w-[4px] overflow-hidden rounded-full bg-white/10">
            <div className="spectral-bar absolute inset-0 opacity-85" />
            <motion.div
              animate={{ bottom: `${Math.round(heatRatio * 100)}%` }}
              transition={{ type: "spring", stiffness: 220, damping: 26 }}
              className="absolute -right-1 -left-1 h-[3px] rounded-full bg-white shadow-[0_0_8px_#fff]"
            />
          </div>
          <span className="mono-nums text-[9px] text-zinc-600">00</span>
        </div>

        <div className="relative flex flex-1 items-center justify-center">
          <svg
            viewBox="0 0 540 280"
            className="h-[235px] w-full max-w-[520px] overflow-visible select-none"
            role="img"
            aria-label="Изометрическая стойка серверов"
          >
            <defs>
              <pattern
                id="bladeDots"
                width="9"
                height="9"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(27)"
              >
                <circle cx="2" cy="2" r="0.85" fill="rgba(255,255,255,0.22)" />
              </pattern>
              <pattern
                id="bladeDotsActive"
                width="9"
                height="9"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(27)"
              >
                <circle cx="2" cy="2" r="0.9" fill="rgba(255,255,255,0.42)" />
              </pattern>
              <filter id="activeBladeGlow" x="-40%" y="-40%" width="180%" height="180%">
                <feDropShadow dx="0" dy="0" stdDeviation="12" floodColor={glowColor} />
              </filter>
            </defs>

            {Array.from({ length: BLADE_COUNT }, (_, idx) => {
              const slotFromTop = BLADE_COUNT - 1 - idx;
              const isActive = slotFromTop === activeSlot;
              const mappedServer = servers[slotFromTop];
              const baseY = 58 + slotFromTop * 25;
              const baseX = 215;

              const topPoints = `${baseX},${baseY - 46} ${baseX + 124},${baseY + 8} ${baseX},${baseY + 62} ${baseX - 124},${baseY + 8}`;
              const leftPoints = `${baseX - 124},${baseY + 8} ${baseX},${baseY + 62} ${baseX},${baseY + 82} ${baseX - 124},${baseY + 28}`;
              const rightPoints = `${baseX},${baseY + 62} ${baseX + 124},${baseY + 8} ${baseX + 124},${baseY + 28} ${baseX},${baseY + 82}`;

              const slideX = isActive ? -36 : 0;
              const slideY = isActive ? 15 : 0;

              return (
                <motion.g
                  key={slotFromTop}
                  initial={false}
                  animate={{ x: slideX, y: slideY }}
                  transition={{ type: "spring", stiffness: 260, damping: 26 }}
                  onClick={() => {
                    if (mappedServer && mappedServer.id !== server.id) {
                      onSelectServer(mappedServer.id);
                    }
                  }}
                  style={{
                    cursor: mappedServer ? "pointer" : "default",
                    filter: isActive ? "url(#activeBladeGlow)" : undefined,
                  }}
                >
                  <polygon
                    points={leftPoints}
                    fill={isActive ? accentLeft : "#0d0f16"}
                    stroke={isActive ? accentStroke : "rgba(255,255,255,0.16)"}
                    strokeWidth={isActive ? 1.1 : 0.8}
                  />
                  <polygon
                    points={rightPoints}
                    fill={isActive ? accentRight : "#08090e"}
                    stroke={isActive ? accentStroke : "rgba(255,255,255,0.13)"}
                    strokeWidth={isActive ? 1.1 : 0.8}
                  />
                  <polygon
                    points={topPoints}
                    fill={isActive ? accentTop : "#11131c"}
                    stroke={isActive ? "#9cb8ff" : "rgba(255,255,255,0.2)"}
                    strokeWidth={isActive ? 1.1 : 0.8}
                  />
                  <polygon
                    points={topPoints}
                    fill={isActive ? "url(#bladeDotsActive)" : "url(#bladeDots)"}
                  />

                  {[0, 1, 2, 3, 4].map((bay) => {
                    const bx = baseX - 110 + bay * 22;
                    const by = baseY + 19 + bay * 9.5;
                    return (
                      <polygon
                        key={bay}
                        points={`${bx},${by} ${bx + 14},${by + 6} ${bx + 14},${by + 16} ${bx},${by + 10}`}
                        fill={
                          isActive && bay === 1
                            ? "rgba(255,255,255,0.85)"
                            : isActive
                              ? "rgba(255,255,255,0.12)"
                              : "rgba(255,255,255,0.03)"
                        }
                        stroke={isActive ? "rgba(255,255,255,0.34)" : "rgba(255,255,255,0.12)"}
                        strokeWidth={0.7}
                      />
                    );
                  })}

                  {[0, 1, 2, 3, 4, 5].map((vent) => {
                    const vx = baseX + 16 + vent * 18;
                    const vy = baseY + 60 - vent * 7.8;
                    return (
                      <line
                        key={vent}
                        x1={vx}
                        y1={vy}
                        x2={vx}
                        y2={vy + 11}
                        stroke={isActive ? "rgba(255,255,255,0.3)" : "rgba(255,255,255,0.14)"}
                        strokeWidth={0.9}
                      />
                    );
                  })}
                </motion.g>
              );
            })}

            <g>
              <line
                x1={305}
                y1={64 + activeSlot * 25 + 15}
                x2={372}
                y2={64 + activeSlot * 25 + 15}
                stroke="rgba(255,255,255,0.45)"
                strokeWidth={1}
              />
              <circle
                cx={305}
                cy={64 + activeSlot * 25 + 15}
                r={3.2}
                fill="#ffffff"
              />
              <foreignObject
                x={374}
                y={Math.max(14, Math.min(182, 30 + activeSlot * 25))}
                width={158}
                height={84}
              >
                <div className="rounded-lg border border-white/25 bg-white px-3 py-2 text-black shadow-2xl">
                  <div className="mono-nums flex items-center gap-1.5 text-sm font-semibold tracking-tight">
                    <span
                      className="h-2 w-2 rounded-[2px]"
                      style={{ backgroundColor: isHot ? "#ff6a2b" : "#2552ff" }}
                    />
                    <span>{loading ? "..." : `${cpu.toFixed(1)}% CPU`}</span>
                  </div>
                  <div className="mono-nums mt-1 text-[10px] leading-tight text-zinc-600">
                    RAM {summary ? `${summary.ram_usage_percent}%` : "—"} · LOAD{" "}
                    {summary ? summary.load_avg[0].toFixed(2) : "—"}
                  </div>
                  <div className="mono-nums mt-0.5 truncate text-[10px] text-zinc-500">
                    UP {summary ? summary.uptime_label : "—"}
                  </div>
                </div>
              </foreignObject>
            </g>
          </svg>
        </div>
      </div>

      <div className="relative z-10 flex flex-wrap items-end justify-between gap-3 border-t border-white/[0.08] pt-3.5">
        <div>
          <p className="text-lg font-medium tracking-tight text-white">
            {summary?.hostname ?? server.name}
          </p>
          <p className="mono-nums text-[11px] text-zinc-500">
            {isHot
              ? "Высокая нагрузка на узел — проверьте процессы"
              : "Штатный режим · прямой SSH-канал активен"}
          </p>
        </div>

        <div className="mono-nums flex items-center gap-3 text-[11px] text-zinc-400">
          <span>
            ПРОТОКОЛЫ: <strong className="text-white">{summary?.active_protocols ?? 0}</strong>
          </span>
          <span className="text-zinc-700">|</span>
          <span>
            КЛИЕНТЫ: <strong className="text-white">{summary?.clients_count ?? 0}</strong>
          </span>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef } from "react";

interface ThermalCanvasProps {
  intensity?: number;
  height?: number;
  className?: string;
}

function spectralColor(value: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, value));
  if (t < 0.25) {
    const k = t / 0.25;
    return [Math.round(8 + 20 * k), Math.round(14 + 62 * k), Math.round(46 + 135 * k)];
  }
  if (t < 0.52) {
    const k = (t - 0.25) / 0.27;
    return [Math.round(28 + 38 * k), Math.round(76 + 124 * k), Math.round(181 + 38 * k)];
  }
  if (t < 0.78) {
    const k = (t - 0.52) / 0.26;
    return [Math.round(66 + 174 * k), Math.round(200 - 34 * k), Math.round(219 - 140 * k)];
  }
  const k = (t - 0.78) / 0.22;
  return [Math.round(240 + 15 * k), Math.round(166 - 78 * k), Math.round(79 - 46 * k)];
}

export function ThermalCanvas({
  intensity = 0.45,
  height = 148,
  className = "",
}: ThermalCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const intensityRef = useRef(intensity);
  intensityRef.current = intensity;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const cols = 72;
    const rows = 28;
    canvas.width = cols;
    canvas.height = rows;

    const imageData = ctx.createImageData(cols, rows);
    const pixels = imageData.data;

    let rafId = 0;
    let time = 0;
    let lastTimestamp = performance.now();

    const renderFrame = (now: number) => {
      if (document.hidden) {
        lastTimestamp = now;
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
      lastTimestamp = now;
      const energy = Math.max(0.2, Math.min(1.4, intensityRef.current));
      time += dt * (0.9 + energy * 0.9);

      for (let y = 0; y < rows; y++) {
        const ny = y / (rows - 1);
        const ridgeWeight = Math.exp(-Math.pow((ny - 0.68) * 3.1, 2));
        for (let x = 0; x < cols; x++) {
          const nx = x / (cols - 1);
          const waveA = Math.sin(nx * 7.2 + time * 1.15) * 0.5 + 0.5;
          const waveB = Math.cos(nx * 14.5 - time * 1.65 + ny * 3.2) * 0.5 + 0.5;
          const columnPulse = Math.pow(Math.sin(nx * 24.0 + time * 0.65) * 0.5 + 0.5, 2);
          const verticalFlow = Math.sin(ny * 5.2 - time * 1.3 + waveA * 2.1) * 0.5 + 0.5;

          const combined =
            (waveA * 0.34 + waveB * 0.24 + verticalFlow * 0.22 + columnPulse * 0.2) *
              (0.55 + ridgeWeight * 0.72) *
              (0.75 + energy * 0.35);

          const [r, g, b] = spectralColor(combined);
          const fadeTop = Math.min(1, ny * 2.4);
          const idx = (y * cols + x) * 4;
          pixels[idx] = Math.round(r * fadeTop);
          pixels[idx + 1] = Math.round(g * fadeTop);
          pixels[idx + 2] = Math.round(b * fadeTop);
          pixels[idx + 3] = 255;
        }
      }

      ctx.putImageData(imageData, 0, 0);
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-white/10 bg-black ${className}`}
      style={{ height }}
    >
      <canvas
        ref={canvasRef}
        className="h-full w-full scale-105 object-cover blur-[10px] saturate-125"
      />
      <div className="dot-matrix pointer-events-none absolute inset-0 opacity-45" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/70" />
    </div>
  );
}

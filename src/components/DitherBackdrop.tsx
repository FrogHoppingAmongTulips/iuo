import { useEffect, useRef } from "react";

interface DitherBackdropProps {
  active?: boolean;
}

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export function DitherBackdrop({ active = false }: DitherBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const width = 360;
    const height = 230;
    canvas.width = width;
    canvas.height = height;

    const image = ctx.createImageData(width, height);
    const data = image.data;

    let rafId = 0;
    let phase = 0;
    let lastDraw = 0;

    const render = (now: number) => {
      if (document.hidden) {
        rafId = requestAnimationFrame(render);
        return;
      }
      if (now - lastDraw < 75) {
        rafId = requestAnimationFrame(render);
        return;
      }
      const dt = lastDraw === 0 ? 0.075 : Math.min(0.12, (now - lastDraw) / 1000);
      lastDraw = now;
      phase += dt * (activeRef.current ? 1.2 : 0.25);

      for (let y = 0; y < height; y++) {
        const ny = y / height;
        const dy = (ny - 0.5) * 2.0;
        const bayerRow = BAYER_4X4[y & 3];
        for (let x = 0; x < width; x++) {
          const nx = x / width;
          const dx = (nx - 0.5) * 2.0;

          const safeEllipticalDist = Math.sqrt((dx * dx) / 0.56 + (dy * dy) / 0.72);
          const idx = (y * width + x) * 4;

          if (safeEllipticalDist < 0.94) {
            data[idx] = 2;
            data[idx + 1] = 8;
            data[idx + 2] = 38;
            data[idx + 3] = 255;
            continue;
          }

          const edgeFactor = Math.min(1, (safeEllipticalDist - 0.94) / 0.85);
          const ringWave = Math.sin(safeEllipticalDist * 7.5 - phase) * 0.1 + 0.9;
          const boost = activeRef.current ? 0.16 : 0;
          const intensity = Math.max(0, Math.min(1, edgeFactor * edgeFactor * 0.92 * ringWave + boost * edgeFactor));
          const threshold = (bayerRow[x & 3] + 0.5) / 16;

          if (intensity > 0.78 && intensity - 0.52 > threshold * 0.5) {
            data[idx] = 178;
            data[idx + 1] = 204;
            data[idx + 2] = 255;
            data[idx + 3] = 255;
          } else if (intensity > threshold * 0.85) {
            data[idx] = 10;
            data[idx + 1] = 44;
            data[idx + 2] = 235;
            data[idx + 3] = 255;
          } else if (intensity > threshold * 0.42) {
            data[idx] = 5;
            data[idx + 1] = 20;
            data[idx + 2] = 118;
            data[idx + 3] = 255;
          } else {
            data[idx] = 2;
            data[idx + 1] = 8;
            data[idx + 2] = 38;
            data[idx + 3] = 255;
          }
        }
      }

      ctx.putImageData(image, 0, 0);
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 h-full w-full object-cover opacity-90"
      style={{ imageRendering: "pixelated" }}
    />
  );
}

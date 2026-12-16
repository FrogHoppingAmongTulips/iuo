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

    const width = 320;
    const height = 205;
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
      if (now - lastDraw < 64) {
        rafId = requestAnimationFrame(render);
        return;
      }
      const dt = lastDraw === 0 ? 0.06 : Math.min(0.12, (now - lastDraw) / 1000);
      lastDraw = now;
      phase += dt * (activeRef.current ? 1.1 : 0.28);

      const boost = activeRef.current ? 0.14 : 0;

      for (let y = 0; y < height; y++) {
        const ny = y / height;
        const bayerRow = BAYER_4X4[y & 3];
        for (let x = 0; x < width; x++) {
          const nx = x / width;
          const diag = ny - (nx * 0.72 + 0.08) + Math.sin(nx * 3.1 + phase) * 0.025;
          const beamCore = Math.exp(-Math.pow(diag * 7.8, 2));
          const beamHalo = Math.exp(-Math.pow((diag - 0.06) * 2.9, 2));
          const cornerGlow = Math.exp(-Math.pow((nx - 0.14) * 2.2, 2) - Math.pow((ny - 0.18) * 2.2, 2));
          const centerClear = Math.exp(
            -Math.pow((nx - 0.5) * 3.3, 2) - Math.pow((ny - 0.5) * 2.9, 2),
          );

          const intensity = Math.max(
            0,
            Math.min(
              1,
              (beamCore * 0.78 + beamHalo * 0.36 + cornerGlow * 0.24 + boost) *
                (1 - centerClear * 0.72),
            ),
          );

          const threshold = (bayerRow[x & 3] + 0.5) / 16;
          const idx = (y * width + x) * 4;

          if (intensity > 0.52 && intensity - 0.38 > threshold * 0.62) {
            data[idx] = 226;
            data[idx + 1] = 236;
            data[idx + 2] = 255;
            data[idx + 3] = 255;
          } else if (intensity > threshold * 0.75) {
            data[idx] = 8;
            data[idx + 1] = 44;
            data[idx + 2] = 242;
            data[idx + 3] = 255;
          } else if (intensity > threshold * 0.36) {
            data[idx] = 5;
            data[idx + 1] = 22;
            data[idx + 2] = 132;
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
      className="pointer-events-none fixed inset-0 h-full w-full object-cover opacity-85"
      style={{ imageRendering: "pixelated" }}
    />
  );
}

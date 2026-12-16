import { useEffect, useRef } from "react";

export type AuraMode = "idle" | "connecting" | "connected" | "error";

interface AuraWaveCanvasProps {
  mode: AuraMode;
}

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface Palette {
  c1: RGB;
  c2: RGB;
  c3: RGB;
  intensity: number;
  speed: number;
  spread: number;
}

const PALETTES: Record<AuraMode, Palette> = {
  idle: {
    c1: { r: 220, g: 225, b: 235 },
    c2: { r: 120, g: 130, b: 155 },
    c3: { r: 70, g: 76, b: 92 },
    intensity: 0.14,
    speed: 0.32,
    spread: 0.72,
  },
  connecting: {
    c1: { r: 90, g: 150, b: 255 },
    c2: { r: 145, g: 110, b: 255 },
    c3: { r: 220, g: 235, b: 255 },
    intensity: 0.52,
    speed: 1.55,
    spread: 0.96,
  },
  connected: {
    c1: { r: 32, g: 98, b: 255 },
    c2: { r: 124, g: 68, b: 255 },
    c3: { r: 44, g: 205, b: 255 },
    intensity: 0.88,
    speed: 1.05,
    spread: 1.18,
  },
  error: {
    c1: { r: 185, g: 12, b: 30 },
    c2: { r: 118, g: 4, b: 18 },
    c3: { r: 245, g: 44, b: 58 },
    intensity: 0.92,
    speed: 0.9,
    spread: 1.16,
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  return {
    r: lerp(a.r, b.r, t),
    g: lerp(a.g, b.g, t),
    b: lerp(a.b, b.b, t),
  };
}

export function AuraWaveCanvas({ mode }: AuraWaveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<AuraMode>(mode);
  modeRef.current = mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const particles = Array.from({ length: 54 }, (_, idx) => ({
      angle: (idx / 54) * Math.PI * 2,
      radiusFactor: 0.42 + ((idx * 37) % 100) / 140,
      speed: 0.18 + ((idx * 19) % 100) / 280,
      size: 1.1 + ((idx * 13) % 10) / 6,
      phase: idx * 0.73,
    }));

    let current: Palette = {
      c1: { ...PALETTES[modeRef.current].c1 },
      c2: { ...PALETTES[modeRef.current].c2 },
      c3: { ...PALETTES[modeRef.current].c3 },
      intensity: PALETTES[modeRef.current].intensity,
      speed: PALETTES[modeRef.current].speed,
      spread: PALETTES[modeRef.current].spread,
    };

    let rafId = 0;
    let time = 0;
    let lastTs = performance.now();

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) {
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      if (w > 0 && h > 0) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resize();
    window.addEventListener("resize", resize);

    const draw = (now: number) => {
      if (document.hidden) {
        lastTs = now;
        rafId = requestAnimationFrame(draw);
        return;
      }

      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const target = PALETTES[modeRef.current];
      const blend = Math.min(1, dt * 3.8);
      current = {
        c1: lerpRgb(current.c1, target.c1, blend),
        c2: lerpRgb(current.c2, target.c2, blend),
        c3: lerpRgb(current.c3, target.c3, blend),
        intensity: lerp(current.intensity, target.intensity, blend),
        speed: lerp(current.speed, target.speed, blend),
        spread: lerp(current.spread, target.spread, blend),
      };

      time += dt * current.speed;

      const parent = canvas.parentElement;
      const w = parent ? parent.clientWidth : 900;
      const h = parent ? parent.clientHeight : 640;
      const cx = w * 0.5;
      const cy = h * 0.45;
      const baseRadius = Math.min(w, h) * 0.34 * current.spread;

      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#0b0b0d";
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = "lighter";

      const blobs: { ox: number; oy: number; r: number; color: RGB; alpha: number }[] = [
        {
          ox: Math.cos(time * 0.85) * baseRadius * 0.28,
          oy: Math.sin(time * 0.72) * baseRadius * 0.22,
          r: baseRadius * (1.05 + Math.sin(time * 1.1) * 0.08),
          color: current.c1,
          alpha: 0.46 * current.intensity,
        },
        {
          ox: Math.cos(time * 0.62 + 2.1) * baseRadius * 0.34,
          oy: Math.sin(time * 0.94 + 1.4) * baseRadius * 0.26,
          r: baseRadius * (0.95 + Math.cos(time * 0.9) * 0.1),
          color: current.c2,
          alpha: 0.42 * current.intensity,
        },
        {
          ox: Math.cos(time * 1.08 + 4.2) * baseRadius * 0.25,
          oy: Math.sin(time * 0.8 + 3.6) * baseRadius * 0.24,
          r: baseRadius * (0.82 + Math.sin(time * 1.45) * 0.09),
          color: current.c3,
          alpha: 0.34 * current.intensity,
        },
        {
          ox: Math.sin(time * 0.5) * baseRadius * 0.14,
          oy: Math.cos(time * 0.65) * baseRadius * 0.14,
          r: baseRadius * 0.65,
          color: current.c1,
          alpha: 0.28 * current.intensity,
        },
      ];

      for (const blob of blobs) {
        const grad = ctx.createRadialGradient(
          cx + blob.ox,
          cy + blob.oy,
          blob.r * 0.04,
          cx + blob.ox,
          cy + blob.oy,
          blob.r,
        );
        const rr = Math.round(blob.color.r);
        const gg = Math.round(blob.color.g);
        const bb = Math.round(blob.color.b);
        grad.addColorStop(0, `rgba(${rr}, ${gg}, ${bb}, ${blob.alpha.toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(${rr}, ${gg}, ${bb}, ${(blob.alpha * 0.36).toFixed(3)})`);
        grad.addColorStop(1, "rgba(11, 11, 13, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx + blob.ox, cy + blob.oy, blob.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (current.intensity > 0.2) {
        for (let ring = 0; ring < 3; ring++) {
          ctx.beginPath();
          const ringRadius = baseRadius * (0.56 + ring * 0.16);
          const steps = 96;
          for (let i = 0; i <= steps; i++) {
            const theta = (i / steps) * Math.PI * 2;
            const wobble =
              Math.sin(theta * 3 + time * (1.2 + ring * 0.35) + ring) * (10 + ring * 4) +
              Math.cos(theta * 5 - time * 0.9 + ring * 1.7) * 5;
            const r = ringRadius + wobble * current.intensity;
            const px = cx + Math.cos(theta) * r;
            const py = cy + Math.sin(theta) * r;
            if (i === 0) {
              ctx.moveTo(px, py);
            } else {
              ctx.lineTo(px, py);
            }
          }
          ctx.closePath();
          const rc = ring === 1 ? current.c3 : current.c1;
          ctx.strokeStyle = `rgba(${Math.round(rc.r)}, ${Math.round(rc.g)}, ${Math.round(rc.b)}, ${(0.18 * current.intensity).toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }

        for (const p of particles) {
          const a = p.angle + time * p.speed;
          const radialPulse = 1 + Math.sin(time * 1.6 + p.phase) * 0.12;
          const dist = baseRadius * p.radiusFactor * radialPulse;
          const px = cx + Math.cos(a) * dist;
          const py = cy + Math.sin(a) * dist;
          const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * 2.4 + p.phase));
          const pColor = p.phase % 2 > 1 ? current.c3 : current.c1;
          ctx.fillStyle = `rgba(${Math.round(pColor.r)}, ${Math.round(pColor.g)}, ${Math.round(pColor.b)}, ${(0.45 * current.intensity * twinkle).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}

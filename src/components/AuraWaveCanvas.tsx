import { useEffect, useRef } from "react";

export type AuraMode = "idle" | "connecting" | "connected" | "error";

interface AuraWaveCanvasProps {
  mode: AuraMode;
  hovered?: boolean;
}

const VERTEX_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAGMENT_SRC = `
precision highp float;
varying vec2 vUv;
uniform vec2 uRes;
uniform float uTime;
uniform float uIntensity;
uniform float uError;
uniform float uHover;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = m * p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 aspect = vec2(uRes.x / max(uRes.y, 1.0), 1.0);
  vec2 p = (vUv - 0.5) * aspect * 2.15;
  float t = uTime * 0.24;

  vec2 q = vec2(
    fbm(p + vec2(t * 0.65, -t * 0.45)),
    fbm(p + vec2(-t * 0.50 + 5.2, t * 0.60 + 1.3))
  );

  vec2 r = vec2(
    fbm(p + 2.35 * q + vec2(1.7 + t * 0.35, 9.2 - t * 0.28)),
    fbm(p + 2.35 * q + vec2(8.3 - t * 0.30, 2.8 + t * 0.40))
  );

  float field = fbm(p + 2.1 * r);

  float topBias = smoothstep(-0.35, 0.92, vUv.y + (q.y - 0.5) * 0.48);
  float distCenter = length((vUv - vec2(0.5, 0.46)) * aspect);
  float centerAura = exp(-distCenter * distCenter * 2.5);

  float ridgeA = 1.0 - smoothstep(0.0, 0.055, abs(field - 0.52));
  float ridgeB = 1.0 - smoothstep(0.0, 0.085, abs(q.x - 0.48));
  float halo = 1.0 - smoothstep(0.0, 0.24, abs(field - 0.52));

  float body = smoothstep(0.32, 0.82, field) * (0.48 + 0.65 * topBias);
  float filament = pow(ridgeA, 1.65) * 0.92 + pow(ridgeB, 2.0) * 0.35 + halo * 0.22;

  vec3 baseBg = vec3(0.043, 0.043, 0.051);
  vec3 monoCloud = vec3(0.68, 0.70, 0.74);
  vec3 monoEdge = vec3(0.96, 0.97, 1.0);

  vec3 errCloud = vec3(0.56, 0.04, 0.09);
  vec3 errEdge = vec3(1.0, 0.22, 0.28);

  vec3 cloudCol = mix(monoCloud, errCloud, uError);
  vec3 edgeCol = mix(monoEdge, errEdge, uError);

  float effective = clamp(uIntensity + uHover * 0.30, 0.0, 1.18);
  vec3 col = baseBg;
  col += cloudCol * body * (0.58 * effective);
  col += edgeCol * filament * (0.64 * effective);
  col += mix(vec3(0.90, 0.92, 0.96), vec3(0.84, 0.08, 0.14), uError) * centerAura * (0.14 * effective + uHover * 0.22);

  float vignette = smoothstep(1.38, 0.28, distCenter);
  col = mix(baseBg, col, 0.38 + 0.62 * vignette);

  float grain = (hash(gl_FragCoord.xy + fract(uTime) * 37.0) - 0.5) * 0.022;
  col = clamp(col + grain, 0.0, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) {
    return null;
  }
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl: WebGLRenderingContext): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SRC);
  if (!vs || !fs) {
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function targetForMode(mode: AuraMode): { intensity: number; speed: number; error: number } {
  switch (mode) {
    case "connected":
      return { intensity: 0.95, speed: 1.0, error: 0.0 };
    case "connecting":
      return { intensity: 0.56, speed: 1.45, error: 0.0 };
    case "error":
      return { intensity: 1.0, speed: 0.85, error: 1.0 };
    default:
      return { intensity: 0.12, speed: 0.42, error: 0.0 };
  }
}

export function AuraWaveCanvas({ mode, hovered = false }: AuraWaveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<AuraMode>(mode);
  const hoverRef = useRef<boolean>(hovered);
  modeRef.current = mode;
  hoverRef.current = hovered;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "low-power",
    });

    if (gl) {
      const program = createProgram(gl);
      if (program) {
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
          gl.STATIC_DRAW,
        );

        const posLoc = gl.getAttribLocation(program, "aPos");
        const uRes = gl.getUniformLocation(program, "uRes");
        const uTime = gl.getUniformLocation(program, "uTime");
        const uIntensity = gl.getUniformLocation(program, "uIntensity");
        const uError = gl.getUniformLocation(program, "uError");
        const uHover = gl.getUniformLocation(program, "uHover");

        const initial = targetForMode(modeRef.current);
        let curIntensity = initial.intensity;
        let curSpeed = initial.speed;
        let curError = initial.error;
        let curHover = hoverRef.current ? 1 : 0;
        let simTime = 0;
        let lastTs = performance.now();
        let rafId = 0;

        const resize = () => {
          const parent = canvas.parentElement;
          if (!parent) {
            return;
          }
          const dpr = Math.min(window.devicePixelRatio || 1, 1.35);
          const w = Math.max(1, Math.round(parent.clientWidth * dpr));
          const h = Math.max(1, Math.round(parent.clientHeight * dpr));
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
            gl.viewport(0, 0, w, h);
          }
        };

        resize();
        window.addEventListener("resize", resize);

        const render = (now: number) => {
          if (document.hidden) {
            lastTs = now;
            rafId = requestAnimationFrame(render);
            return;
          }
          const dt = Math.min(0.05, (now - lastTs) / 1000);
          lastTs = now;

          const target = targetForMode(modeRef.current);
          const modeBlend = Math.min(1, dt * 2.4);
          const hoverBlend = Math.min(1, dt * 1.75);
          curIntensity += (target.intensity - curIntensity) * modeBlend;
          curSpeed += (target.speed - curSpeed) * modeBlend;
          curError += (target.error - curError) * modeBlend;
          curHover += ((hoverRef.current ? 1 : 0) - curHover) * hoverBlend;

          simTime += dt * curSpeed;

          gl.useProgram(program);
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.enableVertexAttribArray(posLoc);
          gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

          gl.uniform2f(uRes, canvas.width, canvas.height);
          gl.uniform1f(uTime, simTime);
          gl.uniform1f(uIntensity, curIntensity);
          gl.uniform1f(uError, curError);
          gl.uniform1f(uHover, curHover);

          gl.drawArrays(gl.TRIANGLES, 0, 6);
          rafId = requestAnimationFrame(render);
        };

        rafId = requestAnimationFrame(render);
        return () => {
          cancelAnimationFrame(rafId);
          window.removeEventListener("resize", resize);
          gl.deleteBuffer(buffer);
          gl.deleteProgram(program);
        };
      }
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    let rafId = 0;
    let time = 0;
    let lastTs = performance.now();
    let curIntensity = targetForMode(modeRef.current).intensity;
    let curError = targetForMode(modeRef.current).error;
    let curHover = hoverRef.current ? 1 : 0;

    const resize2d = () => {
      const parent = canvas.parentElement;
      if (!parent) {
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(parent.clientWidth * dpr);
      canvas.height = Math.round(parent.clientHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize2d();
    window.addEventListener("resize", resize2d);

    const draw2d = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const target = targetForMode(modeRef.current);
      curIntensity += (target.intensity - curIntensity) * Math.min(1, dt * 2.5);
      curError += (target.error - curError) * Math.min(1, dt * 2.5);
      curHover += ((hoverRef.current ? 1 : 0) - curHover) * Math.min(1, dt * 2.0);
      time += dt * target.speed;

      const w = canvas.parentElement?.clientWidth ?? 900;
      const h = canvas.parentElement?.clientHeight ?? 640;
      ctx.fillStyle = "#0b0b0d";
      ctx.fillRect(0, 0, w, h);

      const r = Math.round(215 + curError * 25);
      const g = Math.round(220 * (1 - curError) + 26 * curError);
      const b = Math.round(230 * (1 - curError) + 38 * curError);
      const alpha = Math.min(0.55, (curIntensity + curHover * 0.25) * 0.42);
      const grad = ctx.createRadialGradient(
        w * (0.5 + Math.cos(time * 0.5) * 0.08),
        h * (0.42 + Math.sin(time * 0.4) * 0.06),
        20,
        w * 0.5,
        h * 0.45,
        Math.min(w, h) * 0.55,
      );
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
      grad.addColorStop(1, "rgba(11, 11, 13, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      rafId = requestAnimationFrame(draw2d);
    };

    rafId = requestAnimationFrame(draw2d);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize2d);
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

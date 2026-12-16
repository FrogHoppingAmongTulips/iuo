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
uniform float uTime;
uniform float uIntensity;
uniform float uGreen;
uniform float uRed;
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
    p = m * p * 2.02 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 centered = (vUv - 0.5) * 2.0;
  float dist = length(centered);
  float t = uTime * 0.34;

  vec2 p = centered * 2.2;
  vec2 q = vec2(
    fbm(p + vec2(t * 0.6, -t * 0.45)),
    fbm(p + vec2(-t * 0.5 + 4.3, t * 0.55 + 1.9))
  );
  float field = fbm(p + 1.85 * q);

  float outerFade = 1.0 - smoothstep(0.45, 0.98, dist);
  float innerSoft = smoothstep(0.30, 0.50, dist);
  float rimPeak = exp(-pow((dist - 0.52) / 0.20, 2.0));
  float waveDist = dist + (field - 0.5) * 0.14;
  float waveEnvelope = (1.0 - smoothstep(0.46, 0.94, waveDist)) * innerSoft;

  float ridge = 1.0 - smoothstep(0.0, 0.075, abs(field - 0.5));
  float filament = pow(ridge, 1.75) * waveEnvelope;

  vec3 baseBg = vec3(0.043, 0.043, 0.051);
  vec3 idleBody = vec3(0.58, 0.60, 0.66);
  vec3 idleEdge = vec3(0.88, 0.90, 0.95);

  vec3 greenBody = vec3(0.07, 0.64, 0.36);
  vec3 greenEdge = vec3(0.32, 0.94, 0.58);

  vec3 redBody = vec3(0.68, 0.06, 0.12);
  vec3 redEdge = vec3(1.0, 0.24, 0.30);

  vec3 bodyCol = idleBody;
  vec3 edgeCol = idleEdge;
  bodyCol = mix(bodyCol, greenBody, uGreen);
  edgeCol = mix(edgeCol, greenEdge, uGreen);
  bodyCol = mix(bodyCol, redBody, uRed);
  edgeCol = mix(edgeCol, redEdge, uRed);

  float hoverBoost = uHover * (1.0 - max(uGreen, uRed)) * 0.34 + uHover * 0.12;
  float strength = clamp(uIntensity + hoverBoost, 0.0, 1.05);

  float bodyMask = (rimPeak * 0.62 + waveEnvelope * smoothstep(0.32, 0.78, field) * 0.55) * outerFade;
  vec3 col = baseBg;
  col += bodyCol * bodyMask * (0.68 * strength);
  col += edgeCol * filament * (0.58 * strength);

  float edgeClamp = smoothstep(1.0, 0.84, dist);
  col = mix(baseBg, col, edgeClamp);

  float grain = (hash(gl_FragCoord.xy + fract(uTime) * 29.0) - 0.5) * 0.014 * outerFade;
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

function targetForMode(mode: AuraMode): {
  intensity: number;
  speed: number;
  green: number;
  red: number;
} {
  switch (mode) {
    case "connected":
      return { intensity: 0.88, speed: 0.95, green: 1.0, red: 0.0 };
    case "connecting":
      return { intensity: 0.62, speed: 1.45, green: 0.9, red: 0.0 };
    case "error":
      return { intensity: 0.92, speed: 0.85, green: 0.0, red: 1.0 };
    default:
      return { intensity: 0.1, speed: 0.4, green: 0.0, red: 0.0 };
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

    const size = 430;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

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
        gl.viewport(0, 0, canvas.width, canvas.height);
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
          gl.STATIC_DRAW,
        );

        const posLoc = gl.getAttribLocation(program, "aPos");
        const uTime = gl.getUniformLocation(program, "uTime");
        const uIntensity = gl.getUniformLocation(program, "uIntensity");
        const uGreen = gl.getUniformLocation(program, "uGreen");
        const uRed = gl.getUniformLocation(program, "uRed");
        const uHover = gl.getUniformLocation(program, "uHover");

        const initial = targetForMode(modeRef.current);
        let curIntensity = initial.intensity;
        let curSpeed = initial.speed;
        let curGreen = initial.green;
        let curRed = initial.red;
        let curHover = hoverRef.current ? 1 : 0;
        let simTime = 0;
        let lastTs = performance.now();
        let rafId = 0;

        const render = (now: number) => {
          if (document.hidden) {
            lastTs = now;
            rafId = requestAnimationFrame(render);
            return;
          }
          const dt = Math.min(0.05, (now - lastTs) / 1000);
          lastTs = now;

          const target = targetForMode(modeRef.current);
          const modeBlend = Math.min(1, dt * 2.6);
          const hoverBlend = Math.min(1, dt * 1.75);
          curIntensity += (target.intensity - curIntensity) * modeBlend;
          curSpeed += (target.speed - curSpeed) * modeBlend;
          curGreen += (target.green - curGreen) * modeBlend;
          curRed += (target.red - curRed) * modeBlend;
          curHover += ((hoverRef.current ? 1 : 0) - curHover) * hoverBlend;

          simTime += dt * curSpeed;

          gl.useProgram(program);
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.enableVertexAttribArray(posLoc);
          gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

          gl.uniform1f(uTime, simTime);
          gl.uniform1f(uIntensity, curIntensity);
          gl.uniform1f(uGreen, curGreen);
          gl.uniform1f(uRed, curRed);
          gl.uniform1f(uHover, curHover);

          gl.drawArrays(gl.TRIANGLES, 0, 6);
          rafId = requestAnimationFrame(render);
        };

        rafId = requestAnimationFrame(render);
        return () => {
          cancelAnimationFrame(rafId);
          gl.deleteBuffer(buffer);
          gl.deleteProgram(program);
        };
      }
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;
    let lastTs = performance.now();
    const initial = targetForMode(modeRef.current);
    let curIntensity = initial.intensity;
    let curGreen = initial.green;
    let curRed = initial.red;
    let curHover = hoverRef.current ? 1 : 0;

    const draw2d = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const target = targetForMode(modeRef.current);
      curIntensity += (target.intensity - curIntensity) * Math.min(1, dt * 2.5);
      curGreen += (target.green - curGreen) * Math.min(1, dt * 2.5);
      curRed += (target.red - curRed) * Math.min(1, dt * 2.5);
      curHover += ((hoverRef.current ? 1 : 0) - curHover) * Math.min(1, dt * 1.8);

      ctx.fillStyle = "#0b0b0d";
      ctx.fillRect(0, 0, size, size);

      const r = Math.round(180 * (1 - curGreen) * (1 - curRed) + 34 * curGreen + 235 * curRed);
      const g = Math.round(186 * (1 - curGreen) * (1 - curRed) + 197 * curGreen + 42 * curRed);
      const b = Math.round(196 * (1 - curGreen) * (1 - curRed) + 94 * curGreen + 58 * curRed);
      const alpha = Math.min(0.55, (curIntensity + curHover * 0.25) * 0.42);
      const grad = ctx.createRadialGradient(size / 2, size / 2, 95, size / 2, size / 2, 205);
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
      grad.addColorStop(1, "rgba(11, 11, 13, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      rafId = requestAnimationFrame(draw2d);
    };

    rafId = requestAnimationFrame(draw2d);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 left-1/2 h-[430px] w-[430px] -translate-x-1/2 -translate-y-1/2"
    />
  );
}

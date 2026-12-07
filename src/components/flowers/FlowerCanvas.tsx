import { useEffect, useRef } from 'react';
import {
  FLOWER_CALIBRATION,
  FLOWER_PRESET_MAP,
  type FlowerId,
} from './FlowerConfig';
import { buildBotanicalScene } from './botanicalBuilders';

interface FlowerCanvasProps {
  selectedFlower: FlowerId;
  pinchDistancesRef: React.MutableRefObject<[number, number]>;
}

const VS = `
attribute vec3 aPos, aCol, aVec;
attribute vec2 aSF;
uniform mat3 uR;
uniform float uT, uF, uAsp, uPs, uAlpha, uBias, uHair, uCamW, uCamY;
uniform float uGrowth, uBloom, uTransition, uDir, uRim;
uniform vec3 uBudAnchor;
varying vec4 vC;
varying float vRim;

vec3 flow(vec3 p, float t) {
  return vec3(
    sin(p.y * 1.9 + t * 0.55) + 0.6 * sin(p.z * 3.1 + p.x * 1.3 + t * 0.37),
    sin(p.x * 2.2 + t * 0.47 + 1.7) + 0.6 * sin(p.z * 2.7 - t * 0.41 + p.y * 0.9),
    sin(p.x * 2.9 + p.y * 1.1 + t * 0.43) + 0.6 * sin(p.y * 2.5 - t * 0.52)
  );
}

void main() {
  float s = aSF.x;
  float tip = aSF.y;
  vec3 p = aPos;

  // Staggered botanical bloom unfurl: stems rise with left hand (uGrowth),
  // petals & filaments spiral open with right hand (uBloom), modulated by species transition.
  float radial = length(p.xz);
  float heightNorm = clamp((p.y - uBudAnchor.y) / 4.2, 0.0, 1.0);
  float stagger = clamp(heightNorm * 0.34 + radial * 0.20 + s * 0.16, 0.0, 0.68);

  float bRaw = clamp((uBloom * uTransition - stagger * 0.65) / max(0.001, 1.0 - stagger * 0.65), 0.0, 1.0);
  float invB = 1.0 - bRaw;
  float bloomUnfurl = 1.0 - invB * invB * invB * (1.0 - 0.38 * sin(min(bRaw, 1.0) * 3.14159265));

  float gRaw = clamp((uGrowth * uTransition - heightNorm * 0.24) / 0.76, 0.0, 1.0);
  float invG = 1.0 - gRaw;
  float growthUnfurl = 1.0 - invG * invG * invG;

  vec3 rel = p - uBudAnchor;
  float twist = (1.0 - bloomUnfurl) * 1.35 * uDir;
  float ct = cos(twist), st = sin(twist);
  rel.xz = mat2(ct, -st, st, ct) * rel.xz;
  rel.xz *= mix(0.14, 1.0, bloomUnfurl);
  rel.y *= mix(0.18, 1.0, smoothstep(0.0, 0.90, growthUnfurl));
  p = uBudAnchor + rel;

  p += 0.042 * flow(p, uT);
  p += 0.011 * flow(p * 3.7 + 4.0, uT * 1.9);
  p += 0.0035 * vec3(
    sin(uT * 2.3 + s * 90.0),
    cos(uT * 2.9 + s * 70.0),
    sin(uT * 1.7 + s * 50.0)
  );

  vec3 hv = aVec * uHair * (0.7 + 0.5 * sin(uT * 1.4 + s * 40.0));
  hv += length(aVec) * 0.4 * vec3(
    sin(uT * 2.1 + s * 61.0),
    cos(uT * 1.7 + s * 47.0),
    sin(uT * 1.3 + s * 29.0)
  );
  p += tip * hv * bloomUnfurl;

  vec3 q = uR * p;
  float w = uCamW - q.z;
  gl_Position = vec4(q.x * uF / uAsp, (q.y + uCamY) * uF, (-q.z * 0.15 - uBias) * w, w);

  float hasNormal = uRim * step(0.5, length(aVec));
  float tipAttenuation = 1.0 - 0.18 * hasNormal * smoothstep(0.70, 1.0, s);
  gl_PointSize = uPs * (0.45 + 0.55 * bloomUnfurl) * uCamW / w * tipAttenuation;

  vec3 normal = uR * aVec;
  float normalLength = length(normal);
  if (normalLength > 0.001) normal /= normalLength;
  else normal = vec3(0.0, 0.0, 1.0);
  vec3 viewDir = normalize(vec3(-q.x, -q.y, uCamW - q.z));
  vRim = hasNormal * pow(1.0 - abs(dot(normal, viewDir)), 2.5);

  float transFade = smoothstep(0.0, 0.25, uTransition);
  float vitality = 0.55 + 0.45 * clamp(0.5 * (growthUnfurl + bloomUnfurl), 0.0, 1.0);
  vC = vec4(aCol * (0.50 + 0.50 * vitality), uAlpha * transFade * (1.0 - 0.45 * tip));
}
`;

const FS = `
precision mediump float;
varying vec4 vC;
varying float vRim;
uniform float uPoint;
void main() {
  vec4 color = vC;
  color.rgb = mix(color.rgb, vec3(0.48, 0.70, 1.0), clamp(vRim * 0.78, 0.0, 0.78));
  if (uPoint > 0.5) {
    float radius = length(gl_PointCoord - vec2(0.5));
    float falloff = 1.0 - smoothstep(0.20, 0.50, radius);
    if (falloff < 0.025) discard;
    color.rgb *= falloff;
    color.a *= falloff;
  }
  gl_FragColor = color;
}
`;

function clamp(x: number, a = 0, b = 1): number {
  return x < a ? a : x > b ? b : x;
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type);
  if (!s) throw new Error('Failed to create WebGL shader');
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(info || 'Shader compilation failed');
  }
  return s;
}

interface BufferSlot {
  b: WebGLBuffer;
  n: number;
}

export default function FlowerCanvas({ selectedFlower, pinchDistancesRef }: FlowerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const transitionRef = useRef<{
    activeId: FlowerId;
    pendingId: FlowerId | null;
    phase: 'closing' | 'opening' | 'idle';
    progress: number;
    dir: number;
  }>({
    activeId: selectedFlower,
    pendingId: null,
    phase: 'opening',
    progress: 0,
    dir: 1,
  });

  // Trigger smooth close -> swap -> open transition when selectedFlower changes
  useEffect(() => {
    const tr = transitionRef.current;
    if (selectedFlower === tr.activeId && tr.pendingId === null && tr.phase !== 'closing') {
      return;
    }
    tr.pendingId = selectedFlower;
    tr.dir = 1;
    if (tr.phase !== 'closing') {
      tr.phase = 'closing';
    }
  }, [selectedFlower]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;

    const gl = cv.getContext('webgl', {
      antialias: true,
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VS);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FS);
    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const loc = {
      aPos: gl.getAttribLocation(prog, 'aPos'),
      aCol: gl.getAttribLocation(prog, 'aCol'),
      aVec: gl.getAttribLocation(prog, 'aVec'),
      aSF: gl.getAttribLocation(prog, 'aSF'),
    };

    const U = {
      uR: gl.getUniformLocation(prog, 'uR'),
      uT: gl.getUniformLocation(prog, 'uT'),
      uF: gl.getUniformLocation(prog, 'uF'),
      uAsp: gl.getUniformLocation(prog, 'uAsp'),
      uPs: gl.getUniformLocation(prog, 'uPs'),
      uAlpha: gl.getUniformLocation(prog, 'uAlpha'),
      uBias: gl.getUniformLocation(prog, 'uBias'),
      uHair: gl.getUniformLocation(prog, 'uHair'),
      uCamW: gl.getUniformLocation(prog, 'uCamW'),
      uCamY: gl.getUniformLocation(prog, 'uCamY'),
      uGrowth: gl.getUniformLocation(prog, 'uGrowth'),
      uBloom: gl.getUniformLocation(prog, 'uBloom'),
      uTransition: gl.getUniformLocation(prog, 'uTransition'),
      uDir: gl.getUniformLocation(prog, 'uDir'),
      uPoint: gl.getUniformLocation(prog, 'uPoint'),
      uRim: gl.getUniformLocation(prog, 'uRim'),
      uBudAnchor: gl.getUniformLocation(prog, 'uBudAnchor'),
    };

    const createSlot = (): BufferSlot => ({
      b: gl.createBuffer() as WebGLBuffer,
      n: 0,
    });

    const B = {
      pts: createSlot(),
      hair: createSlot(),
      fil: createSlot(),
      conn: createSlot(),
      ref: createSlot(),
      depth: createSlot(),
    };

    const uploadBuf = (slot: BufferSlot, data: Float32Array) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, slot.b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      slot.n = data.length / 11;
    };

    const bindBuf = (slot: BufferSlot) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, slot.b);
      const S = 44;
      gl.enableVertexAttribArray(loc.aPos);
      gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, S, 0);
      gl.enableVertexAttribArray(loc.aCol);
      gl.vertexAttribPointer(loc.aCol, 3, gl.FLOAT, false, S, 12);
      gl.enableVertexAttribArray(loc.aVec);
      gl.vertexAttribPointer(loc.aVec, 3, gl.FLOAT, false, S, 24);
      gl.enableVertexAttribArray(loc.aSF);
      gl.vertexAttribPointer(loc.aSF, 2, gl.FLOAT, false, S, 36);
    };

    const loadSpeciesGeometry = (id: FlowerId) => {
      const buffers = buildBotanicalScene(id);
      uploadBuf(B.pts, buffers.pts);
      uploadBuf(B.hair, buffers.hair);
      uploadBuf(B.fil, buffers.fil);
      uploadBuf(B.conn, buffers.conn);
      uploadBuf(B.ref, buffers.ref);
      uploadBuf(B.depth, buffers.depth);
    };

    loadSpeciesGeometry(transitionRef.current.activeId);

    let W = window.innerWidth;
    let H = window.innerHeight;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      cv.width = W * dpr;
      cv.height = H * dpr;
      gl.viewport(0, 0, cv.width, cv.height);
    };
    window.addEventListener('resize', resize);
    resize();

    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    const zoom = { cur: 1.0, target: 1.0 };
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let pinchDist = 0;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerUp = () => {
      isDragging = false;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && !isDragging) {
        mouse.tx = (e.clientX / Math.max(W, 1)) * 2 - 1;
        mouse.ty = (e.clientY / Math.max(H, 1)) * 2 - 1;
      } else if (isDragging) {
        const dx = (e.clientX - lastX) / Math.max(W, 1);
        const dy = (e.clientY - lastY) / Math.max(H, 1);
        lastX = e.clientX;
        lastY = e.clientY;
        mouse.tx = clamp(mouse.tx + dx * 2.4, -1.4, 1.4);
        mouse.ty = clamp(mouse.ty + dy * 2.4, -1.4, 1.4);
      }
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const d = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
        if (pinchDist > 0) {
          zoom.target = clamp(zoom.target * (d / pinchDist), 0.55, 2.10);
        }
        pinchDist = d;
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom.target = clamp(zoom.target * Math.exp(-e.deltaY * 0.0012), 0.55, 2.10);
    };

    cv.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointermove', onPointerMove);
    cv.addEventListener('touchstart', onTouchStart, { passive: true });
    cv.addEventListener('touchmove', onTouchMove, { passive: true });
    cv.addEventListener('wheel', onWheel, { passive: false });

    // Calibration state:
    // - growth: Left hand pinch distance -> linear lerp (Stem.tsx parity)
    // - bloom:  Right hand pinch distance -> spring physics (Bloom.tsx parity)
    let growth = 0;
    let bloom = 0;
    let bloomVelocity = 0;

    let t = 0;
    let last = performance.now();
    let rafId = 0;

    const frameLoop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;

      // 1. Hand-tracking calibration
      const [leftDist, rightDist] = pinchDistancesRef.current;
      const mapPinch = (d: number) =>
        clamp(
          (d - FLOWER_CALIBRATION.PINCH_CLOSED_THRESHOLD) /
            FLOWER_CALIBRATION.PINCH_OPEN_SPAN,
          0,
          1,
        );

      const targetGrowth = mapPinch(leftDist);
      const targetBloom = mapPinch(rightDist);

      growth += (targetGrowth - growth) * Math.min(1, FLOWER_CALIBRATION.STEM_GROWTH_LERP * dt);

      const accel =
        FLOWER_CALIBRATION.BLOOM_SPRING_TENSION * (targetBloom - bloom) -
        FLOWER_CALIBRATION.BLOOM_SPRING_FRICTION * bloomVelocity;
      bloomVelocity += accel * dt;
      bloom = clamp(bloom + bloomVelocity * dt, 0, FLOWER_CALIBRATION.BLOOM_MAX_OVERSHOOT);

      // 2. Species transition state machine
      const tr = transitionRef.current;
      if (tr.phase === 'closing') {
        tr.progress = Math.max(0.0, tr.progress - dt / 0.42);
        if (tr.progress <= 0.0) {
          if (tr.pendingId) {
            tr.activeId = tr.pendingId;
            tr.pendingId = null;
            loadSpeciesGeometry(tr.activeId);
          }
          tr.phase = 'opening';
        }
      } else if (tr.phase === 'opening') {
        tr.progress = Math.min(1.0, tr.progress + dt / 1.15);
        if (tr.progress >= 1.0) {
          tr.phase = 'idle';
        }
      }

      const effectiveGrowth =
        FLOWER_CALIBRATION.DORMANT_MIN_GROWTH +
        (1.0 - FLOWER_CALIBRATION.DORMANT_MIN_GROWTH) * growth;
      const effectiveBloom =
        FLOWER_CALIBRATION.DORMANT_MIN_BLOOM +
        (1.0 - FLOWER_CALIBRATION.DORMANT_MIN_BLOOM) * bloom;

      mouse.x += (mouse.tx - mouse.x) * 0.06;
      mouse.y += (mouse.ty - mouse.y) * 0.06;
      zoom.cur += (zoom.target - zoom.cur) * 0.08;

      const ay = Math.sin(t * 0.23) * 0.10 + mouse.x * 0.32;
      const ax =
        tr.activeId === 'waterlily'
          ? 0.52 + Math.sin(t * 0.17 + 1.0) * 0.02 + mouse.y * 0.08
          : Math.sin(t * 0.17 + 1.0) * 0.04 + mouse.y * 0.18;
      const cy = Math.cos(ay);
      const sy = Math.sin(ay);
      const cx = Math.cos(ax);
      const sx = Math.sin(ax);

      const R = [
        cy, sx * sy, -cx * sy,
        0, cx, sx,
        sy, -sx * cy, cx * cy,
      ];

      const meta = FLOWER_PRESET_MAP[tr.activeId];
      const asp = cv.width / Math.max(cv.height, 1);
      const baseF = Math.min(meta.camW / meta.spanY, (meta.camW * asp) / meta.spanX);

      // Transparent background so the live webcam feed shows behind every flower
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);

      gl.uniformMatrix3fv(U.uR, false, R);
      gl.uniform1f(U.uT, t);
      gl.uniform1f(U.uAsp, asp);
      gl.uniform1f(U.uCamW, meta.camW);
      gl.uniform1f(U.uCamY, meta.camY);
      gl.uniform1f(U.uF, baseF * zoom.cur);
      gl.uniform1f(
        U.uPs,
        Math.max(1.45, (Math.min(cv.height, cv.width * 1.2) / 900) * 2.25 * Math.sqrt(zoom.cur)),
      );
      gl.uniform1f(U.uHair, 1.0 + 0.45 * Math.sin(t * 0.55));
      gl.uniform1f(U.uGrowth, effectiveGrowth);
      gl.uniform1f(U.uBloom, effectiveBloom);
      gl.uniform1f(U.uTransition, tr.progress);
      gl.uniform1f(U.uDir, tr.dir);
      gl.uniform3fv(U.uBudAnchor, meta.budAnchor);

      if (B.depth.n > 0) {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        gl.colorMask(false, false, false, false);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1, 1);
        gl.uniform1f(U.uAlpha, 0.0);
        gl.uniform1f(U.uBias, tr.activeId === 'waterlily' ? -0.002 : -0.012);
        gl.uniform1f(U.uPoint, 0.0);
        gl.uniform1f(U.uRim, 0.0);
        bindBuf(B.depth);
        gl.drawArrays(gl.TRIANGLES, 0, B.depth.n);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.colorMask(true, true, true, true);
      }

      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.uniform1f(U.uAlpha, 1.0);
      gl.uniform1f(U.uBias, 0.0);
      gl.uniform1f(U.uPoint, 1.0);
      gl.uniform1f(U.uRim, tr.activeId === 'waterlily' ? 1.0 : 0.0);
      bindBuf(B.pts);
      gl.drawArrays(gl.POINTS, 0, B.pts.n);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);

      if (B.ref.n > 0) {
        gl.uniform1f(U.uAlpha, 0.32);
        gl.uniform1f(U.uBias, 0.004);
        gl.uniform1f(U.uPoint, 1.0);
        gl.uniform1f(U.uRim, 0.0);
        bindBuf(B.ref);
        gl.drawArrays(gl.POINTS, 0, B.ref.n);
      }

      gl.uniform1f(U.uPoint, 0.0);
      gl.uniform1f(U.uRim, 0.0);

      if (B.conn.n > 0) {
        gl.uniform1f(U.uAlpha, 0.2);
        bindBuf(B.conn);
        gl.drawArrays(gl.LINES, 0, B.conn.n);
      }

      if (B.fil.n > 0) {
        gl.uniform1f(U.uAlpha, 0.88);
        gl.uniform1f(U.uBias, tr.activeId === 'waterlily' ? 0.0 : 0.002);
        bindBuf(B.fil);
        gl.drawArrays(gl.LINES, 0, B.fil.n);
      }

      if (B.hair.n > 0) {
        gl.uniform1f(U.uAlpha, 0.72);
        gl.uniform1f(U.uBias, 0.004);
        bindBuf(B.hair);
        gl.drawArrays(gl.LINES, 0, B.hair.n);
      }

      rafId = requestAnimationFrame(frameLoop);
    };

    rafId = requestAnimationFrame(frameLoop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      cv.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointermove', onPointerMove);
      cv.removeEventListener('touchstart', onTouchStart);
      cv.removeEventListener('touchmove', onTouchMove);
      cv.removeEventListener('wheel', onWheel);

      for (const slot of Object.values(B)) {
        gl.deleteBuffer(slot.b);
      }
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [pinchDistancesRef]);

  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 10 }}>
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          touchAction: 'none',
        }}
      />
    </div>
  );
}

import type { FlowerId } from './FlowerConfig';

export interface BotanicalSceneBuffers {
  pts: Float32Array;
  hair: Float32Array;
  fil: Float32Array;
  conn: Float32Array;
  ref: Float32Array;
  depth: Float32Array;
}

type Vec3 = [number, number, number];

const TAU = Math.PI * 2;
const WATERLINE = 0;

let _s = 20261110;
function seedRng(s = 20261110) { _s = s >>> 0; }
function rand() { _s = (_s * 1664525 + 1013904223) >>> 0; return _s / 4294967296; }
const rnd = (a: number, b: number) => a + rand() * (b - a);
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const LIGHT: Vec3 = norm([-0.35, 0.55, 0.78]);

let PTS: number[] = [];
let HAIR: number[] = [];
let FIL: number[] = [];
let CONN: number[] = [];
let REF: number[] = [];
let DEPTH: number[] = [];
let surfSamples: Vec3[] = [];

function clearBuffers() {
  PTS = [];
  HAIR = [];
  FIL = [];
  CONN = [];
  REF = [];
  DEPTH = [];
  surfSamples = [];
}

function put(arr: number[], p: Vec3, c: Vec3, v: Vec3, seed: number, flag: number) {
  arr.push(p[0], p[1], p[2], c[0], c[1], c[2], v[0], v[1], v[2], seed, flag);
}

function putDepthVertex(p: Vec3, seed?: number) {
  const seedValue = seed === undefined
    ? Math.sin(p[0] * 12.9898 + p[1] * 78.233 + p[2] * 37.719) * 43758.5453
    : seed;
  DEPTH.push(p[0], p[1], p[2], 0, 0, 0, 0, 0, 0, seedValue - Math.floor(seedValue), 0);
}

function addDepthTriangle(a: Vec3, b: Vec3, c: Vec3, seedA?: number, seedB?: number, seedC?: number) {
  putDepthVertex(a, seedA);
  putDepthVertex(b, seedB);
  putDepthVertex(c, seedC);
}

function addDepthQuad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, seedA?: number, seedB?: number, seedC?: number, seedD?: number) {
  addDepthTriangle(a, b, c, seedA, seedB, seedC);
  addDepthTriangle(b, d, c, seedB, seedD, seedC);
}

interface LocalFrame {
  pt: (p: Vec3) => Vec3;
  dir: (p: Vec3) => Vec3;
}

function frame(center: Vec3, axis: Vec3): LocalFrame {
  const Z = norm(axis);
  let X = cross([0, 1, 0], Z);
  if (Math.hypot(...X) < 1e-3) X = [1, 0, 0];
  X = norm(X);
  const Y = cross(Z, X);
  return {
    pt: (p: Vec3): Vec3 => [
      center[0] + X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2],
      center[1] + X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2],
      center[2] + X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2],
    ],
    dir: (p: Vec3): Vec3 => [
      X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2],
      X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2],
      X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2],
    ],
  };
}

function addStem(
  a: Vec3,
  ctrl: Vec3,
  b: Vec3,
  rad: number,
  nPts = 3600,
  darkCol: Vec3 = [0.14, 0.30, 0.11],
  liteCol: Vec3 = [0.28, 0.50, 0.18],
) {
  for (let i = 0; i < nPts; i++) {
    const t = rand();
    const m = 1 - t;
    const th = rnd(0, TAU);
    const c: Vec3 = [
      m * m * a[0] + 2 * m * t * ctrl[0] + t * t * b[0],
      m * m * a[1] + 2 * m * t * ctrl[1] + t * t * b[1],
      m * m * a[2] + 2 * m * t * ctrl[2] + t * t * b[2],
    ];
    const n: Vec3 = [Math.cos(th), 0, Math.sin(th)];
    const p: Vec3 = [c[0] + n[0] * rad, c[1], c[2] + n[2] * rad];
    const diff = Math.max(0, n[0] * LIGHT[0] + Math.abs(n[2]) * LIGHT[2]);
    const col = mix3(darkCol, liteCol, 0.25 + 0.75 * diff);
    const sh = rnd(0.82, 1.15);
    put(PTS, p, [Math.min(1, col[0] * sh), Math.min(1, col[1] * sh), Math.min(1, col[2] * sh)], [0, 0, 0], rand(), 0);
    if (i % 45 === 0) surfSamples.push(p);
  }
}

function addConnections(count = 5600, tint: Vec3 = [1.0, 0.94, 0.92]) {
  const bins = new Map<number, number[]>();
  const bh = 0.022;
  surfSamples.forEach((p, i) => {
    const k = Math.floor(p[1] / bh);
    let arr = bins.get(k);
    if (!arr) {
      arr = [];
      bins.set(k, arr);
    }
    arr.push(i);
  });
  let made = 0;
  let guard = 0;
  while (made < count && guard++ < 220000) {
    const a = surfSamples[(rand() * surfSamples.length) | 0];
    if (!a) break;
    const row = bins.get(Math.floor(a[1] / bh) + ((rand() * 3) | 0) - 1);
    if (!row) continue;
    const b = surfSamples[row[(rand() * row.length) | 0]];
    const dx = Math.abs(a[0] - b[0]);
    if (dx < 0.24 || dx > 1.48) continue;
    const z = Math.min(a[2], b[2]) - rnd(0.22, 0.54);
    const g = rnd(0.30, 0.88);
    const col: Vec3 = [g * tint[0], g * tint[1], g * tint[2]];
    put(CONN, [a[0], a[1], z], col, [0, 0, 0], rand(), 0);
    put(CONN, [b[0], b[1], z], col, [0, 0, 0], rand(), 0);
    made++;
  }
}

interface PetalSurfaceOpts {
  L: number;
  W: number;
  az: number;
  r0?: number;
  wp1?: number;
  wp2?: number;
  phi0: number;
  a1: number;
  a2: number;
  tw: number;
  bend: number;
  k: number;
  ruf: number;
  fr: number;
  ph: number;
  keel?: number;
}

function petalSurface(o: PetalSurfaceOpts) {
  const N = 130;
  const R = new Float32Array(N + 1);
  const Zt = new Float32Array(N + 1);
  const PH = new Float32Array(N + 1);
  let r = (o.r0 ?? 0.03) * o.L;
  let z = 0;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const ph = o.phi0 + o.a1 * u + o.a2 * u * u * u;
    R[i] = r;
    Zt[i] = z;
    PH[i] = ph;
    r += (Math.sin(ph) * o.L) / N;
    z += (Math.cos(ph) * o.L) / N;
  }
  const ca = Math.cos(o.az);
  const sa = Math.sin(o.az);
  const p1 = o.wp1 ?? 0.78;
  const p2 = o.wp2 ?? 0.72;
  const width = (u: number) => o.W * Math.pow(Math.sin(Math.PI * Math.pow(clamp(u, 0, 1), p1)), p2);

  function pos(u: number, v: number): Vec3 {
    const uc = clamp(u, 0, 1);
    const f = uc * N;
    const i = Math.min(N - 1, f | 0);
    const t = f - i;
    const rr = R[i] + (R[i + 1] - R[i]) * t;
    const zz = Zt[i] + (Zt[i + 1] - Zt[i]) * t;
    const ph = PH[i] + (PH[i + 1] - PH[i]) * t;
    const w = width(uc);
    const nr = -Math.cos(ph);
    const nz = Math.sin(ph);
    const tw = o.tw * uc;
    const ct = Math.cos(tw);
    const st = Math.sin(tw);
    const off =
      w *
      (-o.k * v * v +
        o.ruf * Math.sin(uc * o.fr + o.ph + v * 1.3) * v * v * smooth(0.15, 0.6, uc) +
        o.ruf * 0.45 * Math.sin(uc * o.fr * 2.2 + o.ph * 2 - v * 2.0) * Math.abs(v) * v * v * uc -
        (o.keel ?? 0.1) * Math.exp(-(v * v) / 0.02));
    const sv = v * w;
    const sideAmt = sv * ct - off * st;
    const nAmt = sv * st + off * ct;
    const rad = rr + nr * nAmt;
    const zloc = zz + nz * nAmt;
    const tang = sideAmt + o.bend * uc * uc * o.L;
    return [ca * rad - sa * tang, sa * rad + ca * tang, zloc];
  }

  function inner(u: number): Vec3 {
    const i = Math.round(clamp(u, 0, 1) * N);
    const ph = PH[i];
    return [-Math.cos(ph) * ca, -Math.cos(ph) * sa, Math.sin(ph)];
  }

  return { pos, width, inner };
}

function addLeaf(
  origin: Vec3,
  axis: Vec3,
  az: number,
  L: number,
  wRatio = 0.14,
  dCol: Vec3 = [0.10, 0.26, 0.08],
  lCol: Vec3 = [0.32, 0.52, 0.18],
  nPts = 5200,
) {
  const fr = frame(origin, axis);
  const o: PetalSurfaceOpts = {
    L,
    W: L * wRatio,
    az,
    phi0: rnd(0.85, 1.25),
    a1: rnd(0.25, 0.65),
    a2: rnd(0, 0.45),
    tw: rnd(-0.5, 0.5),
    bend: rnd(-0.12, 0.12),
    k: 0.45,
    ruf: 0.06,
    fr: 9,
    ph: rnd(0, TAU),
  };
  const S = petalSurface(o);
  for (let i = 0; i < nPts; i++) {
    const u = Math.pow(rand(), 0.85);
    const v = rnd(-1, 1);
    const av = Math.abs(v);
    const P = S.pos(u, v);
    const e = 0.004;
    const Pu = S.pos(u + e, v);
    const Pv = S.pos(u, v + e);
    let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
    const ni = S.inner(u);
    if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) nl = [-nl[0], -nl[1], -nl[2]];
    let n = fr.dir(nl);
    const W = fr.pt(P);
    if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
    let c = mix3(dCol, lCol, 0.25 + 0.55 * rand() * u);
    if (av < 0.07) c = mix3(c, lCol, 0.6);
    const diff = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    const sh = (0.36 + 0.78 * diff) * (0.55 + 0.45 * smooth(0, 0.3, u)) * (0.85 + 0.3 * rand());
    put(PTS, W, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
    if (i % 18 === 0) surfSamples.push(W);
  }
  for (let i = 0; i < 140; i++) {
    const u = 0.08 + 0.92 * Math.pow(rand(), 0.8);
    const v = rand() < 0.5 ? -1 : 1;
    const P = S.pos(u, v);
    const Q = S.pos(Math.min(1.02, u + 0.03 * rnd(-1, 2)), v * 1.3);
    let d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
    d = norm([d[0] + rnd(-0.4, 0.4), d[1] + rnd(-0.4, 0.4), d[2] + rnd(-0.4, 0.4)]);
    const W = fr.pt(P);
    const dir = fr.dir(d);
    const scale = o.L * rnd(0.02, 0.048);
    const V: Vec3 = [dir[0] * scale, dir[1] * scale, dir[2] * scale];
    const seed = rand();
    put(HAIR, W, [0.45, 0.62, 0.32], V, seed, 0);
    put(HAIR, W, [0.72, 0.84, 0.56], V, seed, 1);
  }
}

// ============================================================================
// SPECIES 1: STARGAZER LILY
// ============================================================================
function addLilyPetal(fr: LocalFrame, o: PetalSurfaceOpts, mode: 'lily' | 'wilt', nPts: number, nHair: number) {
  const C = {
    crimson: [0.82, 0.07, 0.27] as Vec3,
    pink: [0.95, 0.33, 0.52] as Vec3,
    pale: [1.0, 0.86, 0.91] as Vec3,
    deep: [0.46, 0.01, 0.14] as Vec3,
    nectar: [0.90, 0.82, 0.22] as Vec3,
    backPink: [0.80, 0.42, 0.55] as Vec3,
    backGreen: [0.66, 0.70, 0.34] as Vec3,
    wiltY: [0.88, 0.76, 0.26] as Vec3,
    wiltP: [0.74, 0.40, 0.50] as Vec3,
  };
  const S = petalSurface(o);
  const spots: [number, number, number][] = [];
  for (let i = 0; i < (mode === 'lily' ? 105 : 40); i++) {
    spots.push([0.07 + 0.62 * Math.pow(rand(), 1.25), rnd(-0.8, 0.8), rnd(0.004, 0.011) * o.L]);
  }
  for (let i = 0; i < nPts; i++) {
    const u = Math.pow(rand(), 0.85);
    const v = rnd(-1, 1);
    const av = Math.abs(v);
    const P = S.pos(u, v);
    const e = 0.004;
    const Pu = S.pos(u + e, v);
    const Pv = S.pos(u, v + e);
    let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
    const ni = S.inner(u);
    if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) nl = [-nl[0], -nl[1], -nl[2]];
    let n = fr.dir(nl);
    const W = fr.pt(P);
    const front = n[2] > 0;
    if (!front) n = [-n[0], -n[1], -n[2]];
    let c: Vec3;
    if (mode === 'wilt') {
      c = mix3(C.wiltY, C.wiltP, smooth(0.25, 0.9, av) * 0.8 + 0.15 * Math.sin(u * 9 + v * 3));
      c = mix3(c, C.pale, smooth(0.86, 1, av) * 0.8);
    } else if (front) {
      c = mix3(C.crimson, C.pink, smooth(0.3, 0.85, av));
      if (av < 0.12 && u > 0.25) c = mix3(c, C.deep, 0.35 * (1 - av / 0.12));
      c = mix3(c, C.pale, Math.max(smooth(0.8, 1.0, av), smooth(0.86, 1, u) * 0.6));
      const nect = (1 - smooth(0.12, 0.5, u)) * (1 - smooth(0.08, 0.3 + 0.2 * (1 - u), av));
      c = mix3(c, C.nectar, nect);
    } else {
      c = mix3(C.backPink, C.backGreen, (1 - smooth(0.0, 0.35, av)) * 0.75);
      c = mix3(c, C.pale, smooth(0.8, 1, av) * 0.7);
    }
    if (front || mode === 'wilt') {
      const w = S.width(u);
      for (let s = 0; s < spots.length; s++) {
        const sp = spots[s];
        const du = (u - sp[0]) * o.L;
        const dv = (v - sp[1]) * w;
        if (du * du * 0.5 + dv * dv < sp[2] * sp[2]) {
          c = mix3(c, C.deep, mode === 'lily' ? 0.9 : 0.5);
          break;
        }
      }
    }
    const diff = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    let sh = (0.36 + 0.8 * diff) * (0.55 + 0.45 * smooth(0, 0.3, u)) * (0.84 + 0.3 * rand());
    if (rand() < 0.04) sh *= 1.5;
    c = [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)];
    put(PTS, W, c, [0, 0, 0], rand(), 0);
    if (i % 15 === 0) surfSamples.push(W);
  }
  for (let i = 0; i < nHair; i++) {
    const u = 0.06 + 0.94 * Math.pow(rand(), 0.8);
    const v = rand() < 0.5 ? -1 : 1;
    const P = S.pos(u, v);
    const Q = S.pos(Math.min(1.02, u + 0.03 * rnd(-1, 2)), v * 1.3);
    let d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
    d = norm([d[0] + rnd(-0.45, 0.45), d[1] + rnd(-0.45, 0.45), d[2] + rnd(-0.45, 0.45)]);
    const len = o.L * rnd(0.025, 0.072) * (rand() < 0.08 ? 2.1 : 1);
    const W = fr.pt(P);
    const dir = fr.dir(d);
    const V: Vec3 = [dir[0] * len, dir[1] * len, dir[2] * len];
    const base: Vec3 = mode === 'wilt' ? [0.95, 0.88, 0.6] : [0.97, 0.8, 0.86];
    const seed = rand();
    put(HAIR, W, base, V, seed, 0);
    put(HAIR, W, [1, 0.95, 0.96], V, seed, 1);
  }
}

function addLily(center: Vec3, axis: Vec3, L: number, opts: { wilt?: boolean; n?: number } = {}) {
  const fr = frame(center, axis);
  const base = rnd(0, TAU);
  const droop = !!opts.wilt;
  const n = opts.n || 11500;
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < 3; i++) {
      const az = base + (i * TAU) / 3 + (k ? TAU / 6 : 0) + rnd(-0.12, 0.12);
      const o: PetalSurfaceOpts = {
        L: L * rnd(0.9, 1.06),
        W: L * (k ? rnd(0.2, 0.235) : rnd(0.15, 0.18)),
        az,
        phi0: droop ? rnd(0.05, 0.25) : rnd(0.7, 0.9),
        a1: droop ? rnd(0.3, 0.7) : rnd(0.9, 1.25),
        a2: droop ? rnd(0.2, 1.2) : rnd(1.2, 2.3),
        tw: rnd(-1.0, 1.0),
        bend: rnd(-0.18, 0.18),
        k: rnd(0.22, 0.4),
        ruf: rnd(0.16, 0.3),
        fr: rnd(16, 26),
        ph: rnd(0, TAU),
      };
      addLilyPetal(fr, o, droop ? 'wilt' : 'lily', k ? n : (n * 0.8) | 0, droop ? 320 : 540);
    }
  }
  if (!droop) {
    const sb = rnd(0, TAU);
    for (let i = 0; i < 7; i++) {
      const pist = i === 6;
      const a = pist ? rnd(0, TAU) : sb + (i * TAU) / 6 + rnd(-0.25, 0.25);
      const len = L * (pist ? 0.78 : rnd(0.55, 0.68));
      const spread = pist ? 0.12 : rnd(0.28, 0.42);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const at = (t: number): Vec3 => {
        const r = spread * len * t * t;
        const z = len * t * (1 - 0.15 * t);
        return [ca * r, sa * r, z];
      };
      for (let k = 0; k < 420; k++) {
        const t = rand();
        const p = at(t);
        const j = 0.007 * L;
        const c: Vec3 = pist ? [0.72, 0.8, 0.42] : mix3([0.80, 0.86, 0.36], [0.97, 0.80, 0.2], t);
        const sh = rnd(0.7, 1.15);
        put(
          PTS,
          fr.pt([p[0] + rnd(-j, j), p[1] + rnd(-j, j), p[2] + rnd(-j, j)]),
          [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)],
          [0, 0, 0],
          rand(),
          0,
        );
      }
      const tip = at(1);
      const t0 = at(0.96);
      const ax = norm([tip[0] - t0[0], tip[1] - t0[1], tip[2] - t0[2]]);
      const side = norm(cross(ax, [ca, sa, 0.3]));
      for (let k = 0; k < (pist ? 140 : 340); k++) {
        const s = rnd(-1, 1);
        const th = rnd(0, TAU);
        const rr = (pist ? 0.022 : 0.02) * L * Math.sqrt(1 - s * s);
        const along = pist ? ax : side;
        const o2 = cross(along, pist ? side : ax);
        const hl = (pist ? 0.02 : 0.075) * L;
        const p: Vec3 = [
          tip[0] + along[0] * s * hl + (o2[0] * Math.cos(th) + (pist ? side[0] : ax[0]) * Math.sin(th)) * rr,
          tip[1] + along[1] * s * hl + (o2[1] * Math.cos(th) + (pist ? side[1] : ax[1]) * Math.sin(th)) * rr,
          tip[2] + along[2] * s * hl + (o2[2] * Math.cos(th) + (pist ? side[2] : ax[2]) * Math.sin(th)) * rr,
        ];
        const c: Vec3 = pist ? [0.45, 0.5, 0.22] : mix3([0.55, 0.2, 0.05], [0.9, 0.5, 0.15], rand());
        put(PTS, fr.pt(p), c, [0, 0, 0], rand(), 0);
      }
    }
  }
}

function addLilyBud(center: Vec3, axis: Vec3, L: number) {
  const fr = frame(center, axis);
  for (let i = 0; i < 7200; i++) {
    const s = rand();
    const th = rnd(0, TAU);
    const rib = Math.cos(3 * th);
    const rad = 0.17 * L * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.72)), 0.8) * (1 + 0.1 * rib);
    const p = fr.pt([rad * Math.cos(th), rad * Math.sin(th), s * L]);
    let n = fr.dir(norm([Math.cos(th), Math.sin(th), 0.25 - s * 0.5]));
    if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
    let c = mix3([0.28, 0.46, 0.14], [0.88, 0.84, 0.3], smooth(0.05, 0.55, s));
    if (rib < -0.75) c = mix3(c, [0.3, 0.4, 0.1], 0.6);
    const sh = (0.3 + 0.8 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])) * rnd(0.85, 1.15);
    put(PTS, p, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
    if (i % 15 === 0) surfSamples.push(p);
    if (i % 24 === 0) {
      const dir = fr.dir(norm([Math.cos(th) + rnd(-0.4, 0.4), Math.sin(th) + rnd(-0.4, 0.4), rnd(-0.3, 0.5)]));
      const scale = L * rnd(0.02, 0.05);
      const d: Vec3 = [dir[0] * scale, dir[1] * scale, dir[2] * scale];
      const seed = rand();
      put(HAIR, p, [0.9, 0.88, 0.5], d, seed, 0);
      put(HAIR, p, [1, 1, 0.85], d, seed, 1);
    }
  }
}

function buildLilyScene() {
  const root: Vec3 = [0.12, -2.5, -0.35];
  const F: { c: Vec3; a: Vec3; L: number }[] = [
    { c: [-0.52, 0.80, 0.00], a: [-0.72, 0.28, 0.63], L: 1.15 },
    { c: [0.52, 0.18, 0.28], a: [0.30, 0.02, 0.95], L: 1.2 },
    { c: [-0.60, -0.85, 0.12], a: [-0.42, -0.5, 0.75], L: 1.18 },
  ];
  const wilt = { c: [0.78, -0.8, -0.1] as Vec3, a: [0.22, -0.95, 0.2] as Vec3, L: 0.95 };
  const bud = { c: [0.34, 1.2, -0.3] as Vec3, a: [0.25, 0.95, 0.15] as Vec3, L: 0.72 };
  for (const f of [...F, wilt, bud]) {
    const ax = norm(f.a);
    const back: Vec3 = [f.c[0] - ax[0] * 0.7, f.c[1] - ax[1] * 0.7 - 0.3, f.c[2] - ax[2] * 0.7];
    addStem(f.c, back, root, 0.032, 3600);
  }
  addLeaf([0.05, 0.75, -0.3], [0.2, 0.9, 0.3], 0.3, 0.9);
  addLeaf([0.1, -0.2, -0.3], [-0.1, 0.9, 0.3], 2.6, 0.85);
  addLeaf([0.2, -0.5, -0.35], [0.5, 0.7, 0.3], 0.0, 0.95);
  addLeaf([0.1, -1.4, -0.3], [-0.5, 0.6, 0.4], 3.3, 0.8);
  addLeaf([0.55, 0.9, -0.4], [0.6, 0.6, 0.2], 0.4, 0.7);
  addLilyBud(bud.c, bud.a, bud.L);
  addLily(wilt.c, wilt.a, wilt.L, { wilt: true, n: 7500 });
  for (const f of F) addLily(f.c, f.a, f.L, { n: 11500 });
  addConnections(5600, [1.0, 0.95, 0.93]);
}

// ============================================================================
// SPECIES 2: GARDEN CABBAGE ROSE
// ============================================================================
function addRose(
  center: Vec3,
  axis: Vec3,
  L: number,
  opts: { petals?: number; variant?: 'crimson' | 'blush' | 'coral' } = {},
) {
  const fr = frame(center, axis);
  const nPetals = opts.petals || 22;
  const variant = opts.variant || 'crimson';
  const baseAz = rnd(0, TAU);
  const goldenAngle = 2.3999632;

  const pal =
    variant === 'blush'
      ? { heart: [0.76, 0.16, 0.30] as Vec3, mid: [0.96, 0.56, 0.66] as Vec3, rim: [1.00, 0.88, 0.90] as Vec3, dark: [0.46, 0.06, 0.16] as Vec3 }
      : variant === 'coral'
      ? { heart: [0.72, 0.08, 0.14] as Vec3, mid: [0.95, 0.28, 0.32] as Vec3, rim: [1.00, 0.64, 0.58] as Vec3, dark: [0.38, 0.02, 0.06] as Vec3 }
      : { heart: [0.44, 0.01, 0.08] as Vec3, mid: [0.84, 0.05, 0.18] as Vec3, rim: [0.98, 0.36, 0.48] as Vec3, dark: [0.24, 0.00, 0.04] as Vec3 };

  for (let i = 0; i < 1100; i++) {
    const s = rand();
    const th = rnd(0, TAU);
    const rad = (0.04 + 0.11 * Math.sin(Math.PI * Math.pow(s, 0.7))) * L;
    const p = fr.pt([rad * Math.cos(th), rad * Math.sin(th), (s - 1.0) * 0.16 * L]);
    const c = mix3([0.14, 0.30, 0.10], [0.32, 0.52, 0.18], rand());
    put(PTS, p, c, [0, 0, 0], rand(), 0);
  }

  for (let s = 0; s < 5; s++) {
    const saz = baseAz + (s * TAU) / 5;
    addLeaf(fr.pt([0, 0, -0.02 * L]), fr.dir([0, 0, -1]), saz, L * 0.46, 0.22, [0.14, 0.32, 0.10], [0.34, 0.54, 0.20], 750);
  }

  for (let k = 0; k < 520; k++) {
    const th = rnd(0, TAU);
    const r = 0.085 * L * Math.sqrt(rand());
    const z = (0.06 + 0.14 * rand()) * L;
    const p = fr.pt([r * Math.cos(th), r * Math.sin(th), z]);
    const c: Vec3 = rand() < 0.6 ? [0.98, 0.82, 0.22] : [0.82, 0.44, 0.10];
    put(PTS, p, c, [0, 0, 0], rand(), 0);
  }

  for (let idx = 0; idx < nPetals; idx++) {
    const t = idx / (nPetals - 1);
    const az = baseAz + idx * goldenAngle;
    const pL = L * (0.48 + 0.54 * Math.pow(t, 0.72));
    const pW = pL * (0.64 + 0.28 * t);
    const o: PetalSurfaceOpts = {
      L: pL,
      W: pW,
      az,
      r0: 0.03 + 0.14 * t,
      wp1: 0.52,
      wp2: 0.48,
      phi0: 0.18 + 0.92 * Math.pow(t, 1.15),
      a1: 0.25 + 0.45 * t,
      a2: -0.15 + 1.05 * Math.pow(t, 1.5),
      tw: rnd(-0.22, 0.22),
      bend: rnd(-0.08, 0.08),
      k: 0.42 - 0.14 * t,
      ruf: 0.06 + 0.08 * t,
      fr: rnd(9, 14),
      ph: rnd(0, TAU),
      keel: 0.02,
    };

    const S = petalSurface(o);
    const nPts = (2400 + 1800 * t) | 0;
    for (let i = 0; i < nPts; i++) {
      const u = Math.pow(rand(), 0.85);
      const v = rnd(-1, 1);
      const av = Math.abs(v);
      const P = S.pos(u, v);
      const e = 0.004;
      const Pu = S.pos(u + e, v);
      const Pv = S.pos(u, v + e);
      let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
      const ni = S.inner(u);
      if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) nl = [-nl[0], -nl[1], -nl[2]];
      let n = fr.dir(nl);
      const W = fr.pt(P);
      if (n[2] < 0) n = [-n[0], -n[1], -n[2]];

      let c = mix3(pal.heart, pal.mid, smooth(0.10, 0.72, u) * (0.45 + 0.55 * t));
      c = mix3(c, pal.dark, (1.0 - t) * (1.0 - smooth(0.35, 0.95, u)) * 0.65);
      const rimMask = Math.max(smooth(0.76, 1.0, u), smooth(0.78, 1.0, av) * 0.75);
      c = mix3(c, pal.rim, rimMask * (0.45 + 0.45 * t));

      const diff = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      let sh = (0.38 + 0.80 * diff) * (0.52 + 0.48 * smooth(0.0, 0.40, u)) * (0.86 + 0.28 * rand());
      if (rimMask > 0.45 && rand() < 0.07) sh *= 1.45;
      put(PTS, W, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
      if (i % 18 === 0) surfSamples.push(W);
    }

    const nHair = (95 + 85 * t) | 0;
    for (let i = 0; i < nHair; i++) {
      const u = 0.25 + 0.75 * Math.pow(rand(), 0.75);
      const v = rnd(-1, 1);
      if (u < 0.82 && Math.abs(v) < 0.85) continue;
      const P = S.pos(u, v);
      const Q = S.pos(Math.min(1.02, u + 0.03), v * 1.15);
      let d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
      d = norm([d[0] + rnd(-0.4, 0.4), d[1] + rnd(-0.4, 0.4), d[2] + rnd(-0.4, 0.4)]);
      const W = fr.pt(P);
      const dir = fr.dir(d);
      const scale = pL * rnd(0.025, 0.065);
      const V: Vec3 = [dir[0] * scale, dir[1] * scale, dir[2] * scale];
      const seed = rand();
      put(HAIR, W, pal.rim, V, seed, 0);
      put(HAIR, W, [1.0, 0.92, 0.94], V, seed, 1);
    }
  }
}

function buildRoseScene() {
  const root: Vec3 = [0.04, -2.55, -0.25];
  const blooms: { c: Vec3; a: Vec3; L: number; petals: number; variant: 'crimson' | 'blush' | 'coral' }[] = [
    { c: [-0.04, 0.26, 0.36], a: [-0.04, 0.34, 0.94], L: 1.02, petals: 24, variant: 'crimson' },
    { c: [-0.66, 0.72, 0.05], a: [-0.46, 0.48, 0.75], L: 0.86, petals: 21, variant: 'blush' },
    { c: [0.68, 0.56, 0.12], a: [0.46, 0.42, 0.78], L: 0.88, petals: 22, variant: 'coral' },
    { c: [-0.56, -0.68, 0.18], a: [-0.42, -0.18, 0.89], L: 0.84, petals: 20, variant: 'crimson' },
    { c: [0.60, -0.62, 0.14], a: [0.44, -0.16, 0.88], L: 0.82, petals: 20, variant: 'blush' },
  ];
  for (const b of blooms) {
    const ax = norm(b.a);
    const ctrl: Vec3 = [b.c[0] - ax[0] * 0.75, b.c[1] - ax[1] * 0.75 - 0.35, b.c[2] - ax[2] * 0.75 - 0.12];
    addStem(b.c, ctrl, root, 0.030, 3400, [0.12, 0.26, 0.09], [0.26, 0.46, 0.15]);
    addRose(b.c, b.a, b.L, b);
  }
  addLeaf([-0.12, -1.25, -0.22], [-0.55, 0.72, 0.42], 3.1, 0.82, 0.26);
  addLeaf([0.14, -1.18, -0.20], [0.55, 0.72, 0.42], 0.1, 0.82, 0.26);
  addLeaf([-0.08, -0.45, -0.28], [-0.62, 0.65, 0.44], 2.8, 0.76, 0.25);
  addLeaf([0.12, -0.38, -0.26], [0.62, 0.65, 0.44], 0.3, 0.76, 0.25);
  addLeaf([0.00, -1.65, -0.16], [0.02, 0.82, 0.56], 1.5, 0.74, 0.25);
  addConnections(5400, [1.0, 0.92, 0.93]);
}

// ============================================================================
// SPECIES 3: RED SPIDER LILY
// ============================================================================
function addSpiderFloret(center: Vec3, axis: Vec3, L: number, umbelUpWorld: Vec3, nPtsPerTepal = 1850) {
  const fr = frame(center, axis);
  const baseAz = rnd(0, TAU);
  const C = {
    scarlet: [0.88, 0.06, 0.18] as Vec3,
    crimson: [0.68, 0.02, 0.12] as Vec3,
    maroon: [0.42, 0.01, 0.08] as Vec3,
    coralRim: [1.00, 0.34, 0.42] as Vec3,
    rubyGlow: [1.00, 0.20, 0.28] as Vec3,
    throatGrn: [0.46, 0.58, 0.20] as Vec3,
    filament: [0.92, 0.07, 0.17] as Vec3,
    filTip: [1.00, 0.28, 0.32] as Vec3,
    anther: [0.98, 0.78, 0.22] as Vec3,
    pollen: [1.00, 0.94, 0.54] as Vec3,
  };

  for (let i = 0; i < 260; i++) {
    const t = rand();
    const th = rnd(0, TAU);
    const rad = (0.022 + 0.015 * t) * L;
    const p = fr.pt([rad * Math.cos(th), rad * Math.sin(th), -0.05 * L * (1 - t)]);
    put(PTS, p, mix3([0.28, 0.52, 0.20], C.crimson, smooth(0.32, 1.0, t)), [0, 0, 0], rand(), 0);
  }

  for (let i = 0; i < 6; i++) {
    const az = baseAz + (i * TAU) / 6 + rnd(-0.10, 0.10);
    const o: PetalSurfaceOpts = {
      L: L * rnd(0.92, 1.08),
      W: L * rnd(0.064, 0.076),
      az,
      r0: 0.014,
      wp1: 0.72,
      wp2: 0.62,
      phi0: rnd(0.76, 0.98),
      a1: rnd(1.30, 1.65),
      a2: rnd(0.75, 1.25),
      tw: rnd(-0.55, 0.55),
      bend: rnd(-0.15, 0.15),
      k: -rnd(0.28, 0.42),
      ruf: rnd(0.28, 0.42),
      fr: rnd(28, 42),
      ph: rnd(0, TAU),
      keel: 0.15,
    };
    const S = petalSurface(o);
    for (let j = 0; j < nPtsPerTepal; j++) {
      const u = Math.pow(rand(), 0.88);
      const v = rnd(-1, 1);
      const av = Math.abs(v);
      const P = S.pos(u, v);
      const e = 0.0032;
      const Pu = S.pos(u + e, v);
      const Pv = S.pos(u, v + e);
      let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
      const ni = S.inner(u);
      if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) nl = [-nl[0], -nl[1], -nl[2]];
      let n = fr.dir(nl);
      const W = fr.pt(P);
      if (n[2] < 0) n = [-n[0], -n[1], -n[2]];

      const ruffleCrest = 0.5 + 0.5 * Math.sin(u * o.fr + o.ph + v * 1.55);
      let c = mix3(C.crimson, C.scarlet, 0.30 + 0.62 * smooth(0.10, 0.85, u));
      if (av < 0.24) c = mix3(c, C.rubyGlow, 0.56 * (1.0 - av / 0.24));
      c = mix3(c, C.maroon, (1.0 - ruffleCrest) * smooth(0.28, 0.96, av) * 0.68);
      const crestMask = smooth(0.58, 1.0, av) * (0.42 + 0.58 * ruffleCrest);
      c = mix3(c, C.coralRim, Math.max(crestMask, smooth(0.84, 1.0, u) * 0.52) * 0.74);
      c = mix3(c, C.throatGrn, (1.0 - smooth(0.0, 0.14, u)) * 0.72);

      const diff = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      let sh = (0.42 + 0.78 * diff) * (0.64 + 0.36 * smooth(0.0, 0.20, u)) * (0.86 + 0.28 * rand());
      if (crestMask > 0.45 && rand() < 0.11) sh *= 1.58;
      put(PTS, W, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
      if (j % 18 === 0) surfSamples.push(W);
    }
    for (let j = 0; j < 150; j++) {
      const u = 0.06 + 0.94 * Math.pow(rand(), 0.80);
      const v = rand() < 0.5 ? -1 : 1;
      const P = S.pos(u, v);
      const Q = S.pos(Math.min(1.02, u + 0.03 * rnd(-1, 2)), v * 1.35);
      let d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
      d = norm([d[0] + rnd(-0.46, 0.46), d[1] + rnd(-0.46, 0.46), d[2] + rnd(-0.46, 0.46)]);
      const W = fr.pt(P);
      const dir = fr.dir(d);
      const scale = o.L * rnd(0.03, 0.08);
      const V: Vec3 = [dir[0] * scale, dir[1] * scale, dir[2] * scale];
      const seed = rand();
      put(HAIR, W, [1.0, 0.38, 0.44], V, seed, 0);
      put(HAIR, W, [1.0, 0.86, 0.88], V, seed, 1);
    }
  }

  const sb = rnd(0, TAU);
  const worldSky = norm([umbelUpWorld[0] * 0.25, 0.96, umbelUpWorld[2] * 0.25 + 0.12]);
  const eX = fr.dir([1, 0, 0]);
  const eY = fr.dir([0, 1, 0]);
  const eZ = fr.dir([0, 0, 1]);
  const upLocal = norm([
    worldSky[0] * eX[0] + worldSky[1] * eX[1] + worldSky[2] * eX[2],
    worldSky[0] * eY[0] + worldSky[1] * eY[1] + worldSky[2] * eY[2],
    worldSky[0] * eZ[0] + worldSky[1] * eZ[1] + worldSky[2] * eZ[2],
  ]);
  for (let i = 0; i < 7; i++) {
    const isStyle = i === 6;
    const a = isStyle ? rnd(0, TAU) : sb + (i * TAU) / 6 + rnd(-0.14, 0.14);
    const len = L * (isStyle ? rnd(2.5, 2.8) : rnd(2.1, 2.6));
    const spread = isStyle ? rnd(0.24, 0.34) : rnd(0.38, 0.54);
    const upLift = isStyle ? rnd(0.56, 0.70) : rnd(0.42, 0.62);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const at = (t: number): Vec3 => {
      const r = spread * len * Math.pow(t, 1.08);
      const z = len * (0.68 * t - 0.28 * t * t);
      const lift = upLift * len * Math.pow(t, 1.95);
      return [ca * r + upLocal[0] * lift, sa * r + upLocal[1] * lift, z + upLocal[2] * lift];
    };
    const filSeed = rand();
    for (let s = 0; s < 22; s++) {
      const t0 = s / 22;
      const t1 = (s + 1) / 22;
      const c0 = mix3(C.crimson, C.filament, smooth(0.0, 0.45, t0));
      const c1 = mix3(c0, C.filTip, smooth(0.55, 1.0, t1));
      put(FIL, fr.pt(at(t0)), t0 > 0.92 ? mix3(c0, C.anther, (t0 - 0.92) / 0.08) : c0, [0, 0, 0], filSeed, t0 * 0.25);
      put(FIL, fr.pt(at(t1)), t1 > 0.92 ? mix3(c1, C.anther, (t1 - 0.92) / 0.08) : c1, [0, 0, 0], filSeed, t1 * 0.25);
    }
    for (let k = 0; k < 340; k++) {
      const t = Math.pow(rand(), 0.94);
      const p = at(t);
      const j = 0.0034 * L * (1 - 0.3 * t);
      const c = mix3(mix3(C.crimson, C.filament, smooth(0, 0.45, t)), C.filTip, smooth(0.65, 1, t));
      put(PTS, fr.pt([p[0] + rnd(-j, j), p[1] + rnd(-j, j), p[2] + rnd(-j, j)]), c, [0, 0, 0], rand(), 0);
    }
    const tip = at(1);
    const tPrev = at(0.95);
    const tangent = norm([tip[0] - tPrev[0], tip[1] - tPrev[1], tip[2] - tPrev[2]]);
    const side = norm(cross(tangent, [ca, sa, 0.25]));
    const ortho = cross(tangent, side);
    if (!isStyle) {
      const halfArc = 0.056 * L;
      for (let k = 0; k < 260; k++) {
        const s = rnd(-1, 1);
        const th = rnd(0, TAU);
        const rad = 0.014 * L * Math.sqrt(Math.max(0.05, 1 - 0.78 * s * s));
        const curveBack = -0.020 * L * s * s;
        const ap: Vec3 = [
          tip[0] + side[0] * s * halfArc + tangent[0] * curveBack + (ortho[0] * Math.cos(th) + tangent[0] * Math.sin(th)) * rad,
          tip[1] + side[1] * s * halfArc + tangent[1] * curveBack + (ortho[1] * Math.cos(th) + tangent[1] * Math.sin(th)) * rad,
          tip[2] + side[2] * s * halfArc + tangent[2] * curveBack + (ortho[2] * Math.cos(th) + tangent[2] * Math.sin(th)) * rad,
        ];
        put(PTS, fr.pt(ap), rand() < 0.48 ? C.pollen : C.anther, [0, 0, 0], rand(), 0);
      }
    }
  }
}

function addSpiderUmbel(
  center: Vec3,
  normalAxis: Vec3,
  opts: { count?: number; L?: number; pedicel?: number; forward?: number; ptsPerTepal?: number } = {},
) {
  const nFlorets = opts.count || 7;
  const L = opts.L || 0.64;
  const pedLen = opts.pedicel || 0.17;
  const tiltForward = opts.forward || 0.22;
  const fr = frame(center, normalAxis);
  const startAz = rnd(0, TAU);
  for (let i = 0; i < 900; i++) {
    const s = rand();
    const th = rnd(0, TAU);
    const rad = 0.054 * Math.sin(Math.PI * Math.pow(s, 0.75)) + 0.012;
    put(PTS, fr.pt([rad * Math.cos(th), rad * Math.sin(th), (s - 0.4) * 0.09]), mix3([0.11, 0.28, 0.11], [0.28, 0.52, 0.20], rand()), [0, 0, 0], rand(), 0);
  }
  for (let i = 0; i < nFlorets; i++) {
    const az = startAz + (i * TAU) / nFlorets + rnd(-0.12, 0.12);
    const ca = Math.cos(az);
    const sa = Math.sin(az);
    const pedDirLocal = norm([ca * rnd(0.84, 0.98), sa * rnd(0.84, 0.98), tiltForward + rnd(-0.12, 0.14)]);
    const fcLocal: Vec3 = [pedDirLocal[0] * pedLen, pedDirLocal[1] * pedLen, pedDirLocal[2] * pedLen];
    const fcWorld = fr.pt(fcLocal);
    const faWorld = fr.dir(norm([pedDirLocal[0] * 0.95, pedDirLocal[1] * 0.95, pedDirLocal[2] + 0.18]));
    addStem(center, fr.pt([fcLocal[0] * 0.5, fcLocal[1] * 0.5, fcLocal[2] * 0.5 - 0.015]), fcWorld, 0.012, 420);
    addSpiderFloret(fcWorld, faWorld, L * rnd(0.92, 1.08), norm(normalAxis), opts.ptsPerTepal || 1750);
  }
}

function buildSpiderLilyScene() {
  const root: Vec3 = [0.04, -2.62, -0.18];
  const umbels: { c: Vec3; a: Vec3; count: number; L: number; ptsPerTepal: number }[] = [
    { c: [0.06, 0.95, 0.08], a: [0.05, 0.88, 0.47], count: 7, L: 0.65, ptsPerTepal: 1850 },
    { c: [-0.04, 0.14, 0.44], a: [-0.04, 0.62, 0.78], count: 7, L: 0.67, ptsPerTepal: 1950 },
    { c: [-0.74, 0.54, 0.15], a: [-0.46, 0.74, 0.49], count: 6, L: 0.62, ptsPerTepal: 1700 },
    { c: [0.76, 0.46, 0.12], a: [0.48, 0.72, 0.50], count: 6, L: 0.61, ptsPerTepal: 1700 },
    { c: [-0.60, -0.44, 0.25], a: [-0.42, 0.58, 0.69], count: 6, L: 0.59, ptsPerTepal: 1650 },
    { c: [0.62, -0.48, 0.22], a: [0.44, 0.56, 0.70], count: 6, L: 0.59, ptsPerTepal: 1650 },
  ];
  for (const u of umbels) {
    const ctrl: Vec3 = [u.c[0] * 0.56, (u.c[1] + root[1]) * 0.52 - 0.15, u.c[2] * 0.55 - 0.08];
    addStem(u.c, ctrl, root, 0.025, 3400);
    addSpiderUmbel(u.c, u.a, u);
  }
  addLeaf([0.00, -2.50, -0.16], [-0.46, 0.85, 0.26], 2.8, 0.98, 0.06, [0.07, 0.20, 0.09], [0.20, 0.40, 0.18], 2200);
  addLeaf([0.08, -2.53, -0.14], [0.48, 0.84, 0.24], 0.3, 0.92, 0.06, [0.07, 0.20, 0.09], [0.20, 0.40, 0.18], 2200);
  addConnections(5600, [1.0, 0.90, 0.91]);
}

// ============================================================================
// SPECIES 4: GOLDEN SUNFLOWER
// ============================================================================
function addSunflower(center: Vec3, axis: Vec3, L: number, opts: { rays?: number } = {}) {
  const fr = frame(center, axis);
  const discR = L * 0.46;
  const nRay = opts.rays || 28;
  const baseAz = rnd(0, TAU);
  const golden = 2.3999632;

  for (let b = 0; b < 18; b++) {
    const baz = baseAz + (b * TAU) / 18 + rnd(-0.08, 0.08);
    addLeaf(
      fr.pt([Math.cos(baz) * discR * 0.85, Math.sin(baz) * discR * 0.85, -0.04 * L]),
      fr.dir([0, 0, -0.25]),
      baz,
      L * 0.48,
      0.24,
      [0.12, 0.28, 0.08],
      [0.30, 0.50, 0.16],
      520,
    );
  }

  const nDiscPts = 14500;
  for (let i = 0; i < nDiscPts; i++) {
    const idx = rand() * 900;
    const t = Math.sqrt(idx / 900);
    const th = idx * golden + rnd(-0.18, 0.18);
    const r = discR * t;
    const domeZ = (0.14 * (1 - 0.72 * t * t) + 0.025 * Math.sin(t * 58.0)) * L;
    const p = fr.pt([r * Math.cos(th), r * Math.sin(th), domeZ]);

    let c: Vec3;
    if (t < 0.56) {
      const cell = 0.5 + 0.5 * Math.cos(t * 72.0);
      c = mix3([0.11, 0.05, 0.02], [0.32, 0.16, 0.05], cell * 0.75 + 0.25 * rand());
    } else if (t < 0.84) {
      c = mix3([0.52, 0.26, 0.04], [0.98, 0.72, 0.12], smooth(0.56, 0.80, t));
    } else {
      c = mix3([0.96, 0.62, 0.08], [1.00, 0.86, 0.22], rand());
    }
    const sh = rnd(0.82, 1.22);
    put(PTS, p, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
    if (i % 24 === 0) surfSamples.push(p);
  }

  for (let k = 0; k < nRay; k++) {
    const layer = k % 2;
    const az = baseAz + (k * TAU) / nRay + rnd(-0.04, 0.04);
    const pL = L * (layer ? rnd(0.68, 0.78) : rnd(0.74, 0.84));
    const o: PetalSurfaceOpts = {
      L: pL,
      W: pL * rnd(0.17, 0.21),
      az,
      r0: (discR * 0.92) / pL,
      wp1: 0.74,
      wp2: 0.68,
      phi0: (layer ? 1.38 : 1.52) + rnd(-0.06, 0.06),
      a1: rnd(0.12, 0.32),
      a2: rnd(-0.18, 0.25),
      tw: rnd(-0.24, 0.24),
      bend: rnd(-0.08, 0.08),
      k: rnd(0.14, 0.26),
      ruf: rnd(0.06, 0.12),
      fr: rnd(14, 22),
      ph: rnd(0, TAU),
      keel: 0.08,
    };
    const S = petalSurface(o);
    for (let i = 0; i < 1450; i++) {
      const u = Math.pow(rand(), 0.86);
      const v = rnd(-1, 1);
      const av = Math.abs(v);
      const P = S.pos(u, v);
      const e = 0.004;
      const Pu = S.pos(u + e, v);
      const Pv = S.pos(u, v + e);
      let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
      const ni = S.inner(u);
      if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) nl = [-nl[0], -nl[1], -nl[2]];
      let n = fr.dir(nl);
      const W = fr.pt(P);
      if (n[2] < 0) n = [-n[0], -n[1], -n[2]];

      let c = mix3([0.88, 0.42, 0.04], [1.00, 0.82, 0.12], smooth(0.06, 0.72, u));
      c = mix3(c, [1.00, 0.94, 0.42], Math.max(smooth(0.75, 1.0, u), smooth(0.82, 1.0, av) * 0.5) * 0.65);
      const rib = 0.5 + 0.5 * Math.cos(v * 18.0);
      c = mix3(c, [0.85, 0.54, 0.06], (1.0 - rib) * 0.22);

      const diff = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      let sh = (0.44 + 0.76 * diff) * (0.68 + 0.32 * smooth(0, 0.25, u)) * (0.86 + 0.28 * rand());
      if (rand() < 0.05) sh *= 1.42;
      put(PTS, W, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
      if (i % 20 === 0) surfSamples.push(W);
    }
    for (let i = 0; i < 75; i++) {
      const u = 0.10 + 0.90 * Math.pow(rand(), 0.8);
      const v = rand() < 0.5 ? -1 : 1;
      const P = S.pos(u, v);
      const Q = S.pos(Math.min(1.02, u + 0.03), v * 1.25);
      let d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
      d = norm([d[0] + rnd(-0.4, 0.4), d[1] + rnd(-0.4, 0.4), d[2] + rnd(-0.4, 0.4)]);
      const W = fr.pt(P);
      const dir = fr.dir(d);
      const scale = pL * rnd(0.025, 0.065);
      const V: Vec3 = [dir[0] * scale, dir[1] * scale, dir[2] * scale];
      const seed = rand();
      put(HAIR, W, [1.0, 0.86, 0.28], V, seed, 0);
      put(HAIR, W, [1.0, 0.98, 0.74], V, seed, 1);
    }
  }
}

function buildSunflowerScene() {
  const root: Vec3 = [0.04, -2.58, -0.25];
  const blooms: { c: Vec3; a: Vec3; L: number; rays: number }[] = [
    { c: [-0.14, 0.54, 0.28], a: [-0.16, 0.24, 0.96], L: 1.08, rays: 30 },
    { c: [0.64, -0.10, 0.22], a: [0.42, 0.10, 0.90], L: 0.92, rays: 26 },
    { c: [-0.62, -0.58, 0.16], a: [-0.46, -0.16, 0.87], L: 0.86, rays: 24 },
  ];
  for (const b of blooms) {
    const ax = norm(b.a);
    const ctrl: Vec3 = [b.c[0] - ax[0] * 0.65, b.c[1] - ax[1] * 0.65 - 0.35, b.c[2] - ax[2] * 0.65 - 0.15];
    addStem(b.c, ctrl, root, 0.038, 3800, [0.16, 0.30, 0.09], [0.34, 0.52, 0.16]);
    addSunflower(b.c, b.a, b.L, b);
  }
  addLeaf([-0.10, -1.25, -0.22], [-0.55, 0.68, 0.48], 3.0, 1.05, 0.34, [0.12, 0.26, 0.08], [0.28, 0.48, 0.15], 4600);
  addLeaf([0.14, -1.15, -0.20], [0.55, 0.68, 0.48], 0.1, 1.02, 0.34, [0.12, 0.26, 0.08], [0.28, 0.48, 0.15], 4600);
  addLeaf([0.02, -1.72, -0.16], [0.05, 0.78, 0.62], 1.6, 0.92, 0.32, [0.12, 0.26, 0.08], [0.28, 0.48, 0.15], 4000);
  addConnections(5400, [1.0, 0.96, 0.86]);
}

// ============================================================================
// SPECIES 5: ENGLISH LAVENDER
// ============================================================================
function addLavenderSpike(basePt: Vec3, tipPt: Vec3, ctrlPt: Vec3, L = 1.15) {
  const C = {
    deepViolet: [0.26, 0.10, 0.48] as Vec3,
    royalLav: [0.50, 0.32, 0.84] as Vec3,
    periwinkle: [0.68, 0.56, 0.98] as Vec3,
    lilacMist: [0.88, 0.82, 1.00] as Vec3,
    calyxSage: [0.34, 0.38, 0.42] as Vec3,
  };

  const nWhorls = 8;
  for (let w = 0; w < nWhorls; w++) {
    const wt = 0.12 + 0.86 * (w / (nWhorls - 1));
    const m = 1 - wt;
    const center: Vec3 = [
      m * m * basePt[0] + 2 * m * wt * ctrlPt[0] + wt * wt * tipPt[0],
      m * m * basePt[1] + 2 * m * wt * ctrlPt[1] + wt * wt * tipPt[1],
      m * m * basePt[2] + 2 * m * wt * ctrlPt[2] + wt * wt * tipPt[2],
    ];
    const tang = norm([
      2 * m * (ctrlPt[0] - basePt[0]) + 2 * wt * (tipPt[0] - ctrlPt[0]),
      2 * m * (ctrlPt[1] - basePt[1]) + 2 * wt * (tipPt[1] - ctrlPt[1]),
      2 * m * (ctrlPt[2] - basePt[2]) + 2 * wt * (tipPt[2] - ctrlPt[2]),
    ]);
    const fr = frame(center, tang);

    const taper = 1.0 - 0.48 * Math.pow(wt, 1.3);
    const nFlorets = w === nWhorls - 1 ? 4 : 6;
    const whorlAz = w * 0.55 + rnd(-0.15, 0.15);

    for (let f = 0; f < nFlorets; f++) {
      const az = whorlAz + (f * TAU) / nFlorets + rnd(-0.16, 0.16);
      const ca = Math.cos(az);
      const sa = Math.sin(az);
      const fLen = L * 0.165 * taper * rnd(0.88, 1.14);
      const fRad = L * 0.056 * taper;
      const fDir = fr.dir(norm([ca * 0.86, sa * 0.86, 0.48 + 0.25 * wt]));
      const fCenter = fr.pt([ca * 0.025, sa * 0.025, 0]);
      const fFrame = frame(fCenter, fDir);

      const nPts = (1350 * taper) | 0;
      for (let i = 0; i < nPts; i++) {
        const u = Math.pow(rand(), 0.85);
        const th = rnd(0, TAU);
        const lobeFlare = u > 0.45 ? 1.0 + 0.65 * smooth(0.45, 1.0, u) * (0.6 + 0.4 * Math.cos(2 * th)) : 0.72;
        const r = fRad * (0.45 + 0.55 * Math.sin(Math.PI * Math.pow(u, 0.65))) * lobeFlare;
        const p = fFrame.pt([r * Math.cos(th), r * Math.sin(th), u * fLen]);

        let c: Vec3;
        if (u < 0.42) {
          c = mix3(C.calyxSage, C.deepViolet, smooth(0.15, 0.42, u));
        } else {
          c = mix3(C.deepViolet, C.royalLav, smooth(0.42, 0.78, u));
          c = mix3(c, C.periwinkle, smooth(0.72, 0.96, u) * 0.75);
          if (u > 0.86) c = mix3(c, C.lilacMist, smooth(0.86, 1.0, u) * 0.65);
        }
        const sh = rnd(0.82, 1.24);
        put(PTS, p, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
        if (i % 16 === 0) surfSamples.push(p);
      }

      for (let h = 0; h < 22; h++) {
        const u = 0.25 + 0.75 * rand();
        const th = rnd(0, TAU);
        const r = fRad * 0.85;
        const p = fFrame.pt([r * Math.cos(th), r * Math.sin(th), u * fLen]);
        const dir = fFrame.dir(norm([Math.cos(th) + rnd(-0.4, 0.4), Math.sin(th) + rnd(-0.4, 0.4), rnd(0.1, 0.7)]));
        const scale = fLen * rnd(0.18, 0.42);
        const d: Vec3 = [dir[0] * scale, dir[1] * scale, dir[2] * scale];
        const seed = rand();
        put(HAIR, p, C.periwinkle, d, seed, 0);
        put(HAIR, p, C.lilacMist, d, seed, 1);
      }
    }
  }
}

function buildLavenderScene() {
  const root: Vec3 = [0.02, -2.55, -0.18];
  const stalks: { top: Vec3; mid: Vec3; spkBase: Vec3 }[] = [
    { top: [-0.04, 1.48, 0.14], mid: [-0.02, 0.22, 0.22], spkBase: [-0.03, 0.25, 0.20] },
    { top: [-0.58, 1.26, 0.04], mid: [-0.34, 0.08, 0.12], spkBase: [-0.36, 0.10, 0.10] },
    { top: [0.56, 1.30, 0.08], mid: [0.32, 0.10, 0.14], spkBase: [0.34, 0.12, 0.12] },
    { top: [-0.96, 0.88, -0.06], mid: [-0.58, -0.18, 0.02], spkBase: [-0.60, -0.15, 0.00] },
    { top: [0.94, 0.92, -0.04], mid: [0.56, -0.15, 0.04], spkBase: [0.58, -0.12, 0.02] },
    { top: [-0.28, 1.12, 0.34], mid: [-0.16, -0.06, 0.28], spkBase: [-0.18, -0.04, 0.28] },
    { top: [0.28, 1.06, 0.32], mid: [0.16, -0.08, 0.26], spkBase: [0.18, -0.06, 0.26] },
  ];

  for (const s of stalks) {
    const stemCtrl: Vec3 = [s.mid[0] * 0.55, (s.spkBase[1] + root[1]) * 0.5, s.mid[2] * 0.55 - 0.05];
    addStem(s.spkBase, stemCtrl, root, 0.020, 2600, [0.20, 0.32, 0.22], [0.42, 0.56, 0.42]);
    addStem(s.top, s.mid, s.spkBase, 0.016, 1400, [0.24, 0.34, 0.28], [0.46, 0.58, 0.48]);
    addLavenderSpike(s.spkBase, s.top, s.mid, 1.18);
  }

  const leafSpecs: [number, number, number, number, number][] = [
    [-0.52, 0.82, 0.24, 2.9, 1.15],
    [0.52, 0.82, 0.24, 0.2, 1.15],
    [-0.36, 0.88, 0.32, 2.4, 1.05],
    [0.36, 0.88, 0.32, 0.7, 1.05],
    [-0.14, 0.92, 0.36, 1.8, 0.95],
    [0.16, 0.92, 0.36, 1.2, 0.95],
  ];
  for (const [ax, ay, az, rot, len] of leafSpecs) {
    addLeaf([0.02, -2.35, -0.14], [ax, ay, az], rot, len, 0.075, [0.20, 0.34, 0.24], [0.48, 0.64, 0.50], 2100);
  }
  addConnections(5400, [0.92, 0.88, 1.0]);
}

// ============================================================================
// SPECIES 6: MOPHEAD HYDRANGEA
// ============================================================================
interface HydrangeaPalette {
  eye: Vec3;
  base: Vec3;
  rim: Vec3;
  vein: Vec3;
}

function addHydrangeaFloret(center: Vec3, axis: Vec3, L: number, palette: HydrangeaPalette) {
  const fr = frame(center, axis);
  const baseAz = rnd(0, TAU);
  const tilt = rnd(-0.18, 0.18);

  for (let i = 0; i < 120; i++) {
    const th = rnd(0, TAU);
    const r = 0.06 * L * Math.sqrt(rand());
    const z = 0.04 * L * rand();
    put(PTS, fr.pt([r * Math.cos(th), r * Math.sin(th), z]), palette.eye, [0, 0, 0], rand(), 0);
  }

  for (let s = 0; s < 4; s++) {
    const az = baseAz + (s * TAU) / 4 + rnd(-0.08, 0.08);
    const sL = L * (s % 2 === 0 ? rnd(0.94, 1.06) : rnd(0.84, 0.96));
    const o: PetalSurfaceOpts = {
      L: sL,
      W: sL * rnd(0.68, 0.82),
      az,
      r0: 0.04,
      wp1: 0.56,
      wp2: 0.52,
      phi0: 1.32 + tilt + rnd(-0.08, 0.08),
      a1: rnd(0.18, 0.36),
      a2: rnd(-0.12, 0.18),
      tw: rnd(-0.18, 0.18),
      bend: rnd(-0.06, 0.06),
      k: rnd(0.18, 0.30),
      ruf: rnd(0.04, 0.08),
      fr: rnd(10, 15),
      ph: rnd(0, TAU),
      keel: 0.04,
    };
    const S = petalSurface(o);
    for (let i = 0; i < 620; i++) {
      const u = Math.pow(rand(), 0.85);
      const v = rnd(-1, 1);
      const av = Math.abs(v);
      const P = S.pos(u, v);
      const e = 0.004;
      const Pu = S.pos(u + e, v);
      const Pv = S.pos(u, v + e);
      let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
      const ni = S.inner(u);
      if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) nl = [-nl[0], -nl[1], -nl[2]];
      let n = fr.dir(nl);
      const W = fr.pt(P);
      if (n[2] < 0) n = [-n[0], -n[1], -n[2]];

      const vein = 0.5 + 0.5 * Math.cos(v * 14.0 + u * 4.0);
      let c = mix3(palette.eye, palette.base, smooth(0.05, 0.55, u));
      c = mix3(c, palette.rim, Math.max(smooth(0.68, 1.0, u), smooth(0.75, 1.0, av) * 0.65) * 0.75);
      c = mix3(c, palette.vein, (1.0 - vein) * 0.22);

      const diff = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      let sh = (0.44 + 0.76 * diff) * (0.66 + 0.34 * smooth(0, 0.25, u)) * (0.86 + 0.28 * rand());
      if (rand() < 0.05) sh *= 1.40;
      put(PTS, W, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
      if (i % 16 === 0) surfSamples.push(W);
    }
    for (let i = 0; i < 28; i++) {
      const u = 0.15 + 0.85 * Math.pow(rand(), 0.8);
      const v = rand() < 0.5 ? -1 : 1;
      const P = S.pos(u, v);
      const Q = S.pos(Math.min(1.02, u + 0.03), v * 1.2);
      let d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
      d = norm([d[0] + rnd(-0.4, 0.4), d[1] + rnd(-0.4, 0.4), d[2] + rnd(-0.4, 0.4)]);
      const W = fr.pt(P);
      const dir = fr.dir(d);
      const scale = sL * rnd(0.04, 0.09);
      const V: Vec3 = [dir[0] * scale, dir[1] * scale, dir[2] * scale];
      const seed = rand();
      put(HAIR, W, palette.rim, V, seed, 0);
      put(HAIR, W, [0.96, 0.98, 1.00], V, seed, 1);
    }
  }
}

function addHydrangeaHead(center: Vec3, normalAxis: Vec3, radius = 0.74, hueMode: 'blue' | 'pink' = 'blue') {
  const fr = frame(center, normalAxis);
  const nFlorets = 34;
  const golden = 2.3999632;

  const palettes: HydrangeaPalette[] =
    hueMode === 'pink'
      ? [
          { eye: [0.86, 0.92, 0.64], base: [0.94, 0.44, 0.66], rim: [1.00, 0.82, 0.90], vein: [0.76, 0.26, 0.48] },
          { eye: [0.80, 0.88, 0.72], base: [0.82, 0.48, 0.86], rim: [0.96, 0.84, 1.00], vein: [0.62, 0.30, 0.70] },
        ]
      : [
          { eye: [0.82, 0.94, 0.72], base: [0.34, 0.64, 0.98], rim: [0.82, 0.93, 1.00], vein: [0.22, 0.46, 0.84] },
          { eye: [0.86, 0.92, 0.78], base: [0.56, 0.52, 0.96], rim: [0.90, 0.88, 1.00], vein: [0.38, 0.34, 0.82] },
          { eye: [0.84, 0.94, 0.76], base: [0.44, 0.76, 0.96], rim: [0.88, 0.96, 1.00], vein: [0.26, 0.56, 0.80] },
        ];

  for (let i = 0; i < nFlorets; i++) {
    const t = (i + 0.5) / nFlorets;
    const phi = Math.acos(1 - 0.78 * t);
    const theta = i * golden + rnd(-0.14, 0.14);
    const rShell = radius * rnd(0.92, 1.08);
    const localDir: Vec3 = [Math.sin(phi) * Math.cos(theta), Math.sin(phi) * Math.sin(theta), Math.cos(phi)];
    const fCenter = fr.pt([localDir[0] * rShell, localDir[1] * rShell, localDir[2] * rShell * 0.85]);
    const fAxis = fr.dir(norm([localDir[0] + rnd(-0.15, 0.15), localDir[1] + rnd(-0.15, 0.15), localDir[2] + 0.15]));
    const pal = palettes[(rand() * palettes.length) | 0];
    addHydrangeaFloret(fCenter, fAxis, radius * rnd(0.28, 0.34), pal);
  }
}

function buildHydrangeaScene() {
  const root: Vec3 = [0.02, -2.55, -0.22];
  const heads: { c: Vec3; a: Vec3; r: number; hue: 'blue' | 'pink' }[] = [
    { c: [-0.18, 0.48, 0.24], a: [-0.14, 0.34, 0.93], r: 0.76, hue: 'blue' },
    { c: [0.58, 0.14, 0.18], a: [0.38, 0.24, 0.89], r: 0.68, hue: 'pink' },
    { c: [-0.46, -0.46, 0.20], a: [-0.34, 0.08, 0.94], r: 0.64, hue: 'blue' },
  ];
  for (const h of heads) {
    const ax = norm(h.a);
    const ctrl: Vec3 = [h.c[0] - ax[0] * 0.55, h.c[1] - ax[1] * 0.55 - 0.38, h.c[2] - ax[2] * 0.55 - 0.15];
    addStem(h.c, ctrl, root, 0.036, 3600, [0.14, 0.30, 0.10], [0.32, 0.54, 0.18]);
    addHydrangeaHead(h.c, h.a, h.r, h.hue);
  }
  addLeaf([-0.14, -1.15, -0.20], [-0.56, 0.66, 0.50], 3.0, 1.05, 0.36, [0.10, 0.28, 0.08], [0.28, 0.52, 0.16], 4800);
  addLeaf([0.16, -1.08, -0.18], [0.56, 0.66, 0.50], 0.1, 1.02, 0.36, [0.10, 0.28, 0.08], [0.28, 0.52, 0.16], 4800);
  addLeaf([0.02, -1.62, -0.14], [0.04, 0.78, 0.62], 1.5, 0.92, 0.34, [0.10, 0.28, 0.08], [0.28, 0.52, 0.16], 4200);
  addConnections(5400, [0.90, 0.95, 1.0]);
}

// ============================================================================
// SPECIES 7: REMBRANDT TULIP
// ============================================================================
interface TulipSurfaceOpts {
  L: number;
  W: number;
  az: number;
  phi0: number;
  cup: number;
  lip: number;
  tw: number;
  bend: number;
  k: number;
  ruf: number;
  fr: number;
  ph: number;
}

function tulipSurface(o: TulipSurfaceOpts) {
  const N = 140;
  const R = new Float32Array(N + 1);
  const Zt = new Float32Array(N + 1);
  const PH = new Float32Array(N + 1);
  let r = 0.04 * o.L;
  let z = 0;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const ph = o.phi0 - o.cup * Math.sin(Math.PI * Math.pow(u, 0.74)) + o.lip * Math.pow(u, 3.0);
    R[i] = r;
    Zt[i] = z;
    PH[i] = ph;
    r += (Math.sin(ph) * o.L) / N;
    z += (Math.cos(ph) * o.L) / N;
  }
  const ca = Math.cos(o.az);
  const sa = Math.sin(o.az);
  const width = (u: number) => o.W * Math.pow(Math.sin(Math.PI * Math.pow(clamp(u, 0, 1), 0.68)), 0.56);
  function pos(u: number, v: number): Vec3 {
    const uc = clamp(u, 0, 1);
    const f = uc * N;
    const i = Math.min(N - 1, f | 0);
    const t = f - i;
    const rr = R[i] + (R[i + 1] - R[i]) * t;
    const zz = Zt[i] + (Zt[i + 1] - Zt[i]) * t;
    const ph = PH[i] + (PH[i + 1] - PH[i]) * t;
    const w = width(uc);
    const nr = -Math.cos(ph);
    const nz = Math.sin(ph);
    const tw = o.tw * uc;
    const ct = Math.cos(tw);
    const st = Math.sin(tw);
    const off =
      w *
      (-o.k * (1.0 - 0.30 * uc) * v * v +
        o.ruf * Math.sin(uc * o.fr + o.ph + v * 1.6) * v * v * smooth(0.45, 0.95, uc) -
        0.075 * Math.exp(-(v * v) / 0.025) * Math.sin(Math.PI * uc));
    const sv = v * w;
    const sideAmt = sv * ct - off * st;
    const nAmt = sv * st + off * ct;
    const rad = rr + nr * nAmt;
    const zloc = zz + nz * nAmt;
    const tang = sideAmt + o.bend * uc * uc * o.L;
    return [ca * rad - sa * tang, sa * rad + ca * tang, zloc];
  }
  function inner(u: number): Vec3 {
    const i = Math.round(clamp(u, 0, 1) * N);
    const ph = PH[i];
    return [-Math.cos(ph) * ca, -Math.cos(ph) * sa, Math.sin(ph)];
  }
  return { pos, inner };
}

const TULIP_COLORS = {
  crimson: [0.84, 0.08, 0.28] as Vec3,
  pink: [0.96, 0.35, 0.54] as Vec3,
  pale: [1.0, 0.88, 0.91] as Vec3,
  deep: [0.42, 0.01, 0.14] as Vec3,
  indigo: [0.12, 0.03, 0.20] as Vec3,
  gold: [0.94, 0.78, 0.20] as Vec3,
  backPink: [0.82, 0.44, 0.56] as Vec3,
  backGreen: [0.60, 0.68, 0.34] as Vec3,
  wiltY: [0.90, 0.72, 0.28] as Vec3,
  wiltP: [0.82, 0.34, 0.48] as Vec3,
};

function addTulipTepal(fr: LocalFrame, o: TulipSurfaceOpts, wilt: boolean, nPts: number, nHair: number) {
  const S = tulipSurface(o);
  const flameSeed = rnd(0, 40);
  for (let i = 0; i < nPts; i++) {
    const u = Math.pow(rand(), 0.86);
    const v = rnd(-1, 1);
    const av = Math.abs(v);
    const P = S.pos(u, v);
    const e = 0.004;
    const Pu = S.pos(u + e, v);
    const Pv = S.pos(u, v + e);
    let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
    const ni = S.inner(u);
    if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) nl = [-nl[0], -nl[1], -nl[2]];
    let n = fr.dir(nl);
    const W = fr.pt(P);
    const front = n[2] > 0;
    if (!front) n = [-n[0], -n[1], -n[2]];

    let c: Vec3;
    if (wilt) {
      const flame = 0.5 + 0.5 * Math.sin(v * 16.0 + Math.sin(u * 8.0 + flameSeed) * 2.0);
      c = mix3(TULIP_COLORS.wiltY, TULIP_COLORS.wiltP, smooth(0.22, 0.88, av) * 0.78 + 0.22 * flame);
      c = mix3(c, TULIP_COLORS.pale, smooth(0.84, 1.0, av) * 0.78);
      c = mix3(c, TULIP_COLORS.indigo, (1.0 - smooth(0.10, 0.30, u)) * 0.85);
    } else if (front) {
      const flame = 0.5 + 0.5 * Math.sin(v * 17.0 + Math.sin(u * 8.5 + flameSeed) * 2.1);
      const flameMask = smooth(0.25, 0.85, flame) * smooth(0.20, 0.90, u);
      c = mix3(TULIP_COLORS.crimson, TULIP_COLORS.pink, smooth(0.30, 0.86, av));
      if (av < 0.14 && u > 0.25) c = mix3(c, TULIP_COLORS.deep, 0.35 * (1 - av / 0.14));
      c = mix3(c, TULIP_COLORS.pale, Math.max(flameMask * 0.62, Math.max(smooth(0.82, 1.0, av), smooth(0.88, 1.0, u) * 0.55)));
      const eye = 1.0 - smooth(0.10, 0.31, u);
      const goldRing = smooth(0.16, 0.26, u) * (1.0 - smooth(0.26, 0.38, u));
      c = mix3(c, TULIP_COLORS.indigo, eye * 0.92);
      c = mix3(c, TULIP_COLORS.gold, goldRing * 0.78);
    } else {
      c = mix3(TULIP_COLORS.backPink, TULIP_COLORS.backGreen, (1 - smooth(0.0, 0.42, u)) * 0.72);
      c = mix3(c, TULIP_COLORS.pale, smooth(0.82, 1.0, av) * 0.65);
    }

    const diff = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    let sh = (0.38 + 0.8 * diff) * (0.58 + 0.42 * smooth(0, 0.28, u)) * (0.84 + 0.3 * rand());
    if (rand() < 0.04) sh *= 1.5;
    c = [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)];
    put(PTS, W, c, [0, 0, 0], rand(), 0);
    if (i % 14 === 0) surfSamples.push(W);
  }
  for (let i = 0; i < nHair; i++) {
    const u = 0.06 + 0.94 * Math.pow(rand(), 0.8);
    const v = rand() < 0.5 ? -1 : 1;
    const P = S.pos(u, v);
    const Q = S.pos(Math.min(1.02, u + 0.03 * rnd(-1, 2)), v * 1.28);
    let d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
    d = norm([d[0] + rnd(-0.42, 0.42), d[1] + rnd(-0.42, 0.42), d[2] + rnd(-0.42, 0.42)]);
    const len = o.L * rnd(0.024, 0.072) * (rand() < 0.08 ? 2.1 : 1);
    const W = fr.pt(P);
    const dir = fr.dir(d);
    const V: Vec3 = [dir[0] * len, dir[1] * len, dir[2] * len];
    const seed = rand();
    put(HAIR, W, wilt ? [0.96, 0.88, 0.62] : [0.98, 0.82, 0.87], V, seed, 0);
    put(HAIR, W, wilt ? [1, 0.96, 0.82] : [1, 0.96, 0.96], V, seed, 1);
  }
}

function tulipTepalOpts(L: number, az: number, inner: boolean, openBoost: number): TulipSurfaceOpts {
  return {
    L: L * (inner ? rnd(0.92, 1.0) : rnd(0.95, 1.04)),
    W: L * (inner ? rnd(0.28, 0.33) : rnd(0.26, 0.31)),
    az,
    phi0: (inner ? 0.82 : 0.94) + openBoost + rnd(-0.04, 0.04),
    cup: (inner ? 0.48 : 0.56) - openBoost * 0.45 + rnd(-0.04, 0.04),
    lip: rnd(0.16, 0.32) + openBoost * 0.35,
    tw: rnd(-0.24, 0.24),
    bend: rnd(-0.06, 0.06),
    k: inner ? rnd(0.30, 0.38) : rnd(0.34, 0.44),
    ruf: rnd(0.06, 0.14),
    fr: rnd(12, 18),
    ph: rnd(0, TAU),
  };
}

function addTulipStamens(fr: LocalFrame, L: number) {
  const base = rnd(0, TAU);
  for (let k = 0; k < 760; k++) {
    const t = rand();
    const th = rnd(0, TAU);
    const lobe = 1.0 + 0.26 * Math.cos(3.0 * th) * smooth(0.62, 1.0, t);
    const rad = (0.036 + 0.025 * smooth(0.68, 1.0, t)) * L * lobe * Math.sqrt(rand());
    const p: Vec3 = [rad * Math.cos(th), rad * Math.sin(th), L * 0.48 * t];
    const c = mix3([0.52, 0.68, 0.28], [0.90, 0.94, 0.58], smooth(0.55, 1.0, t));
    const sh = rnd(0.75, 1.15);
    put(PTS, fr.pt(p), [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
  }
  for (let i = 0; i < 6; i++) {
    const a = base + (i * TAU) / 6 + rnd(-0.16, 0.16);
    const len = L * rnd(0.46, 0.55);
    const spread = rnd(0.16, 0.24);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const at = (t: number): Vec3 => {
      const r = spread * len * Math.sin(t * 1.45);
      return [ca * r, sa * r, len * t];
    };
    for (let k = 0; k < 360; k++) {
      const t = rand() * 0.60;
      const p = at(t);
      const j = 0.010 * L;
      const c = mix3([0.24, 0.14, 0.30], [0.60, 0.50, 0.28], t);
      put(PTS, fr.pt([p[0] + rnd(-j, j), p[1] + rnd(-j, j), p[2] + rnd(-j, j)]), c, [0, 0, 0], rand(), 0);
    }
    for (let k = 0; k < 500; k++) {
      const t = 0.56 + 0.44 * rand();
      const p = at(t);
      const th = rnd(0, TAU);
      const rad = 0.024 * L * Math.sin(Math.PI * ((t - 0.56) / 0.44));
      const ap: Vec3 = [p[0] + rad * Math.cos(th), p[1] + rad * Math.sin(th), p[2]];
      const c: Vec3 = rand() < 0.42 ? [0.98, 0.84, 0.18] : [0.14, 0.06, 0.22];
      put(PTS, fr.pt(ap), c, [0, 0, 0], rand(), 0);
    }
  }
}

function addTulip(center: Vec3, axis: Vec3, L: number, opts: { wilt?: boolean; open?: number; n?: number } = {}) {
  const fr = frame(center, axis);
  const base = rnd(0, TAU);
  const wilt = !!opts.wilt;
  const openBoost = opts.open ?? (wilt ? 0.24 : 0.12);
  const n = opts.n || 14000;
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < 3; i++) {
      const az = base + (i * TAU) / 3 + (k ? TAU / 6 : 0) + rnd(-0.08, 0.08);
      addTulipTepal(fr, tulipTepalOpts(L, az, k === 1, openBoost), wilt, k ? n : (n * 0.88) | 0, wilt ? 450 : 620);
    }
  }
  addTulipStamens(fr, L);
}

function addTulipBud(center: Vec3, axis: Vec3, L: number) {
  const fr = frame(center, axis);
  for (let i = 0; i < 9000; i++) {
    const s = rand();
    const th = rnd(0, TAU);
    const seam = Math.cos(3 * th);
    const rad = 0.24 * L * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.66)), 0.74) * (1 + 0.08 * seam);
    const p = fr.pt([rad * Math.cos(th), rad * Math.sin(th), s * L]);
    let n = fr.dir(norm([Math.cos(th), Math.sin(th), 0.22 - s * 0.45]));
    if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
    let c = mix3([0.32, 0.54, 0.20], [0.88, 0.34, 0.48], smooth(0.30, 0.90, s));
    if (seam < -0.72) c = mix3(c, [0.24, 0.42, 0.16], 0.55);
    const sh = (0.32 + 0.8 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])) * rnd(0.85, 1.15);
    put(PTS, p, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
    if (i % 14 === 0) surfSamples.push(p);
    if (i % 22 === 0) {
      const dir = fr.dir(norm([Math.cos(th) + rnd(-0.4, 0.4), Math.sin(th) + rnd(-0.4, 0.4), rnd(-0.3, 0.5)]));
      const scale = L * rnd(0.02, 0.05);
      const d: Vec3 = [dir[0] * scale, dir[1] * scale, dir[2] * scale];
      const seed = rand();
      put(HAIR, p, [0.86, 0.88, 0.60], d, seed, 0);
      put(HAIR, p, [1, 0.98, 0.92], d, seed, 1);
    }
  }
}

function buildTulipScene() {
  const root: Vec3 = [0.12, -2.5, -0.35];
  const blooms: { c: Vec3; a: Vec3; L: number; open: number }[] = [
    { c: [-0.52, 0.78, 0.05], a: [-0.46, 0.14, 0.88], L: 1.08, open: 0.12 },
    { c: [0.54, 0.16, 0.30], a: [0.18, 0.04, 0.98], L: 1.12, open: 0.10 },
    { c: [-0.58, -0.84, 0.16], a: [-0.30, -0.28, 0.91], L: 1.10, open: 0.20 },
  ];
  const wilt = { c: [0.76, -0.78, -0.02] as Vec3, a: [0.34, -0.58, 0.74] as Vec3, L: 0.94, open: 0.22 };
  const bud = { c: [0.30, 1.18, -0.26] as Vec3, a: [0.22, 0.94, 0.26] as Vec3, L: 0.70 };

  for (const flower of [...blooms, wilt, bud]) {
    const ax = norm(flower.a);
    const back: Vec3 = [flower.c[0] - ax[0] * 0.75, flower.c[1] - ax[1] * 0.75 - 0.32, flower.c[2] - ax[2] * 0.75];
    addStem(flower.c, back, root, 0.032, 3400);
  }
  addLeaf([0.05, 0.55, -0.30], [0.20, 0.90, 0.30], 0.3, 1.05, 0.22, [0.11, 0.27, 0.12], [0.34, 0.54, 0.36], 5200);
  addLeaf([0.08, -0.30, -0.30], [-0.14, 0.90, 0.30], 2.6, 1.02, 0.22, [0.11, 0.27, 0.12], [0.34, 0.54, 0.36], 5200);
  addLeaf([0.18, -0.60, -0.34], [0.48, 0.72, 0.30], 0.0, 1.12, 0.22, [0.11, 0.27, 0.12], [0.34, 0.54, 0.36], 5200);
  addLeaf([0.08, -1.45, -0.30], [-0.48, 0.65, 0.38], 3.3, 1.00, 0.22, [0.11, 0.27, 0.12], [0.34, 0.54, 0.36], 5200);
  addLeaf([0.48, 0.75, -0.38], [0.55, 0.65, 0.24], 0.4, 0.88, 0.22, [0.11, 0.27, 0.12], [0.34, 0.54, 0.36], 4600);

  addTulipBud(bud.c, bud.a, bud.L);
  addTulip(wilt.c, wilt.a, wilt.L, { wilt: true, open: wilt.open, n: 9500 });
  for (const flower of blooms) addTulip(flower.c, flower.a, flower.L, { open: flower.open, n: 14000 });
  addConnections(6000, [1.0, 0.95, 0.95]);
}

// ============================================================================
// MIXED BOUQUET
// ============================================================================
function buildBouquetScene() {
  const root: Vec3 = [0.02, -2.62, -0.22];

  const lilyPos: Vec3 = [-0.06, 0.16, 0.44];
  const lilyAx: Vec3 = [-0.05, 0.22, 0.97];
  addStem(lilyPos, [-0.04, -1.15, 0.18], root, 0.030, 3200);
  addLily(lilyPos, lilyAx, 1.02, { n: 8500 });

  const sunPos: Vec3 = [0.06, 1.02, 0.06];
  const sunAx: Vec3 = [0.04, 0.34, 0.94];
  addStem(sunPos, [0.05, -0.75, -0.05], root, 0.034, 3400);
  addSunflower(sunPos, sunAx, 0.88, { rays: 26 });

  const spidPos: Vec3 = [-0.74, 0.64, 0.14];
  const spidAx: Vec3 = [-0.44, 0.66, 0.61];
  addStem(spidPos, [-0.42, -0.95, -0.04], root, 0.024, 3000);
  addSpiderUmbel(spidPos, spidAx, { count: 6, L: 0.56, pedicel: 0.15, forward: 0.22, ptsPerTepal: 1450 });

  const hydPos: Vec3 = [0.74, 0.56, 0.14];
  const hydAx: Vec3 = [0.44, 0.32, 0.84];
  addStem(hydPos, [0.44, -0.95, -0.04], root, 0.032, 3200);
  addHydrangeaHead(hydPos, hydAx, 0.62, 'blue');

  const rose1Pos: Vec3 = [-0.62, -0.54, 0.22];
  const rose1Ax: Vec3 = [-0.44, -0.10, 0.89];
  addStem(rose1Pos, [-0.34, -1.55, 0.02], root, 0.028, 3000);
  addRose(rose1Pos, rose1Ax, 0.82, { petals: 20, variant: 'crimson' });

  const rose2Pos: Vec3 = [0.60, -0.52, 0.20];
  const rose2Ax: Vec3 = [0.44, -0.10, 0.89];
  addStem(rose2Pos, [0.34, -1.55, 0.02], root, 0.028, 3000);
  addRose(rose2Pos, rose2Ax, 0.80, { petals: 20, variant: 'blush' });

  const lavStalks: { top: Vec3; mid: Vec3; base: Vec3 }[] = [
    { top: [-0.44, 1.38, -0.12], mid: [-0.26, 0.18, -0.04], base: [-0.28, 0.20, -0.06] },
    { top: [0.46, 1.34, -0.10], mid: [0.28, 0.16, -0.02], base: [0.30, 0.18, -0.04] },
    { top: [-0.94, 0.12, -0.04], mid: [-0.56, -0.78, -0.08], base: [-0.58, -0.75, -0.10] },
    { top: [0.94, 0.08, -0.04], mid: [0.56, -0.80, -0.08], base: [0.58, -0.78, -0.10] },
  ];
  for (const s of lavStalks) {
    addStem(s.base, [s.mid[0] * 0.55, (s.base[1] + root[1]) * 0.5, -0.14], root, 0.018, 2200, [0.20, 0.32, 0.22], [0.42, 0.56, 0.42]);
    addStem(s.top, s.mid, s.base, 0.015, 1100, [0.24, 0.34, 0.28], [0.46, 0.58, 0.48]);
    addLavenderSpike(s.base, s.top, s.mid, 1.02);
  }

  addLeaf([-0.14, -1.25, -0.22], [-0.55, 0.70, 0.45], 3.0, 0.96, 0.24);
  addLeaf([0.16, -1.18, -0.20], [0.55, 0.70, 0.45], 0.1, 0.94, 0.24);
  addLeaf([0.00, -1.68, -0.15], [0.02, 0.80, 0.58], 1.5, 0.88, 0.22);
  addConnections(5800, [1.0, 0.95, 0.95]);
}

// ============================================================================
// SPECIES 8: BLUE WATER LILY
// ============================================================================
const WATER_LILY_COLORS = {
  base: [0.059, 0.129, 0.360] as Vec3,
  blue: [0.153, 0.310, 0.722] as Vec3,
  bright: [0.369, 0.573, 1.000] as Vec3,
  pale: [0.839, 0.910, 1.000] as Vec3,
  shadow: [0.035, 0.040, 0.160] as Vec3,
  gold: [1.000, 0.694, 0.000] as Vec3,
  goldLight: [1.000, 0.878, 0.510] as Vec3,
  stamenTip: [1.000, 0.878, 0.510] as Vec3,
  sepalPurple: [0.137, 0.090, 0.169] as Vec3,
  sepalOlive: [0.165, 0.200, 0.141] as Vec3,
  fringe: [0.839, 0.910, 1.000] as Vec3,
  padDark: [0.055, 0.20, 0.12] as Vec3,
  padLight: [0.16, 0.38, 0.23] as Vec3,
  padVein: [0.22, 0.43, 0.27] as Vec3,
};

function addWaterLilyLine(start: Vec3, vector: Vec3, color0: Vec3, color1: Vec3 = color0) {
  const seed = rand();
  put(FIL, start, color0, [0, 0, 0], seed, 0);
  put(FIL, [start[0] + vector[0], start[1] + vector[1], start[2] + vector[2]], color1, [0, 0, 0], seed, 1);
}

function addWaterLilyDepthSurface(fr: LocalFrame, surface: ReturnType<typeof petalSurface>, segmentsU = 48, segmentsV = 16) {
  for (let i = 0; i < segmentsU; i++) {
    const u0 = i / segmentsU;
    const u1 = (i + 1) / segmentsU;
    for (let j = 0; j < segmentsV; j++) {
      const v0 = -1 + (2 * j) / segmentsV;
      const v1 = -1 + (2 * (j + 1)) / segmentsV;
      addDepthQuad(
        fr.pt(surface.pos(u0, v0)),
        fr.pt(surface.pos(u1, v0)),
        fr.pt(surface.pos(u0, v1)),
        fr.pt(surface.pos(u1, v1)),
        u0,
        u1,
        u0,
        u1,
      );
    }
  }
}

function addBlueWaterLilyPetal(fr: LocalFrame, o: PetalSurfaceOpts, layer: number, nPts: number) {
  const S = petalSurface(o);
  addWaterLilyDepthSurface(fr, S);
  for (let i = 0; i < nPts; i++) {
    const u = Math.pow(rand(), 0.88);
    const v = rnd(-1, 1);
    const av = Math.abs(v);
    const P = S.pos(u, v);
    const e = 0.004;
    const Pu = S.pos(u + e, v);
    const Pv = S.pos(u, v + e);
    let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
    const ni = S.inner(u);
    if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) nl = [-nl[0], -nl[1], -nl[2]];
    let n = fr.dir(nl);
    const W = fr.pt(P);
    const front = n[2] > 0;
    if (!front) n = [-n[0], -n[1], -n[2]];

    let c = mix3(WATER_LILY_COLORS.base, WATER_LILY_COLORS.blue, smooth(0.04, 0.68, u) * 0.9);
    c = mix3(c, WATER_LILY_COLORS.bright, smooth(0.76, 0.99, u) * 0.66);
    c = mix3(c, WATER_LILY_COLORS.pale, smooth(0.955, 1.0, u) * 0.24);
    c = mix3(c, WATER_LILY_COLORS.bright, Math.exp(-(v * v) / 0.055) * (0.12 + 0.06 * layer));
    const vein = 0.5 + 0.5 * Math.cos(v * 12.0 + u * 3.4);
    c = mix3(c, WATER_LILY_COLORS.bright, (1.0 - vein) * 0.12);
    c = mix3(c, WATER_LILY_COLORS.shadow, smooth(0.72, 1.0, av) * 0.16);
    if (!front) c = mix3(c, WATER_LILY_COLORS.shadow, 0.20);

    const diff = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    const spec = Math.pow(Math.max(0, n[0] * -LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]), 10);
    const sh = (0.42 + 0.76 * diff + 0.32 * spec) * (0.76 + 0.24 * smooth(0, 0.25, u)) * rnd(0.88, 1.14);
    c = [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)];
    put(PTS, W, c, n, u, 0);
    if (i % 16 === 0) surfSamples.push(W);
  }

  for (const v of [-0.98, 0, 0.98]) {
    const segments = 24;
    for (let i = 0; i < segments; i++) {
      const u0 = 0.055 + (0.89 * i) / segments;
      const u1 = 0.055 + (0.89 * (i + 1)) / segments;
      const p0 = S.pos(u0, v);
      const p1 = S.pos(u1, v);
      const start = fr.pt(p0);
      const vector = fr.dir([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
      const midrib = v === 0;
      addWaterLilyLine(
        start,
        vector,
        midrib ? [0.34, 0.50, 0.82] : [0.48, 0.62, 0.84],
        midrib ? [0.68, 0.80, 0.98] : WATER_LILY_COLORS.fringe,
      );
    }
  }

  for (const side of [-1, 1]) {
    const startV = side * 0.98;
    for (let i = 0; i < 24; i++) {
      const u0 = 0.055 + (0.89 * i) / 24;
      const u1 = 0.055 + (0.89 * (i + 1)) / 24;
      const p0 = S.pos(u0, startV);
      const p1 = S.pos(u1, startV);
      addWaterLilyLine(
        fr.pt(p0),
        fr.dir([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]),
        [0.58, 0.72, 0.94],
        WATER_LILY_COLORS.fringe,
      );
    }
  }

  for (let i = 0; i < 10; i++) {
    const u = 0.12 + 0.84 * rand();
    const v = rand() < 0.5 ? -1 : 1;
    const P = S.pos(u, v);
    const Q = S.pos(Math.min(1.01, u + 0.012), v * 1.06);
    let d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
    d = norm([d[0] + rnd(-0.045, 0.045), d[1] + rnd(-0.045, 0.045), d[2] + rnd(-0.045, 0.045)]);
    const dir = fr.dir(d);
    const scale = o.L * rnd(0.012, 0.026);
    const V: Vec3 = [dir[0] * scale, dir[1] * scale, dir[2] * scale];
    const W = fr.pt(P);
    const seed = rand();
    put(HAIR, W, [0.48, 0.66, 0.94], V, seed, 0);
    put(HAIR, W, WATER_LILY_COLORS.fringe, V, seed, 1);
  }
}

function addBlueWaterLilySepal(fr: LocalFrame, o: PetalSurfaceOpts) {
  const S = petalSurface(o);
  addWaterLilyDepthSurface(fr, S);
  for (let i = 0; i < 1900; i++) {
    const u = Math.pow(rand(), 0.86);
    const v = rnd(-1, 1);
    const av = Math.abs(v);
    const P = S.pos(u, v);
    const e = 0.004;
    const Pu = S.pos(u + e, v);
    const Pv = S.pos(u, v + e);
    let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
    const ni = S.inner(u);
    if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) nl = [-nl[0], -nl[1], -nl[2]];
    let n = fr.dir(nl);
    const front = n[2] > 0;
    if (!front) n = [-n[0], -n[1], -n[2]];
    let c = mix3(WATER_LILY_COLORS.sepalPurple, WATER_LILY_COLORS.sepalOlive, smooth(0.08, 0.88, u));
    c = mix3(c, [0.24, 0.15, 0.28], smooth(0.72, 1.0, av) * 0.38);
    if (!front) c = mix3(c, [0.08, 0.06, 0.10], 0.28);
    const diff = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    const sh = (0.42 + 0.72 * diff) * rnd(0.88, 1.12);
    const W = fr.pt(P);
    put(PTS, W, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], n, u, 0);
    if (i % 16 === 0) surfSamples.push(W);
  }
  for (const v of [-0.98, 0.98]) {
    for (let i = 0; i < 17; i++) {
      const u0 = 0.05 + (0.9 * i) / 17;
      const u1 = 0.05 + (0.9 * (i + 1)) / 17;
      const p0 = S.pos(u0, v);
      const p1 = S.pos(u1, v);
      addWaterLilyLine(fr.pt(p0), fr.dir([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]), [0.32, 0.24, 0.42], [0.54, 0.48, 0.68]);
    }
  }
}

function addWaterLilyBud(center: Vec3, axis: Vec3, L: number) {
  const fr = frame(center, axis);
  const phase = rnd(0, TAU);
  const axisUnit = norm(axis);
  let localX = cross([0, 1, 0], axisUnit);
  if (Math.hypot(...localX) < 1e-3) localX = [1, 0, 0];
  localX = norm(localX);
  const localY = cross(axisUnit, localX);
  const frontAngle = Math.atan2(localY[2], localX[2]);
  const radiusAt = (t: number) => 0.17 * L * Math.pow(Math.sin(Math.PI * Math.pow(clamp(t), 0.72)), 0.8);
  const budPoint = (t: number, angle: number): Vec3 => {
    const radius = radiusAt(t) * (1 + 0.055 * Math.cos(4 * angle + phase));
    return fr.pt([radius * Math.cos(angle), radius * Math.sin(angle), t * L]);
  };
  const budRows = 24;
  const budSides = 24;
  for (let row = 0; row < budRows; row++) {
    const t0 = 0.025 + (0.95 * row) / budRows;
    const t1 = 0.025 + (0.95 * (row + 1)) / budRows;
    for (let side = 0; side < budSides; side++) {
      const a0 = (side * TAU) / budSides;
      const a1 = ((side + 1) * TAU) / budSides;
      addDepthQuad(budPoint(t0, a0), budPoint(t1, a0), budPoint(t0, a1), budPoint(t1, a1), t0, t1, t0, t1);
    }
  }
  for (let i = 0; i < 6800; i++) {
    const t = rnd(0.025, 0.98);
    const th = rnd(0, TAU);
    const rib = Math.cos(4 * th + phase);
    const radius = radiusAt(t) * (1 + 0.055 * rib);
    const p: Vec3 = [radius * Math.cos(th), radius * Math.sin(th), t * L];
    const n = norm([Math.cos(th), Math.sin(th), 0.28 - 0.48 * t]);
    let c = mix3(WATER_LILY_COLORS.sepalPurple, WATER_LILY_COLORS.sepalOlive, 0.35 + 0.48 * (0.5 + 0.5 * rib));
    const seam = 1 - smooth(0, 0.30, Math.abs(Math.sin(2 * th + phase)));
    c = mix3(c, WATER_LILY_COLORS.blue, smooth(0.80, 0.96, t) * seam * 0.94);
    c = mix3(c, WATER_LILY_COLORS.bright, smooth(0.94, 1.0, t) * seam * 0.44);
    const worldNormal = fr.dir(n);
    const diffuse = Math.max(0, worldNormal[0] * LIGHT[0] + worldNormal[1] * LIGHT[1] + worldNormal[2] * LIGHT[2]);
    const shade = (0.42 + 0.72 * diffuse) * rnd(0.88, 1.12);
    put(PTS, fr.pt(p), [Math.min(1, c[0] * shade), Math.min(1, c[1] * shade), Math.min(1, c[2] * shade)], [0, 0, 0], t, 0);
    if (i % 20 === 0) surfSamples.push(fr.pt(p));
  }

  for (let rib = 0; rib < 4; rib++) {
    const angle = phase + (rib * TAU) / 4;
    for (let i = 0; i < 18; i++) {
      const t0 = 0.10 + (0.74 * i) / 18;
      const t1 = 0.10 + (0.74 * (i + 1)) / 18;
      const r0 = radiusAt(t0) * 1.035;
      const r1 = radiusAt(t1) * 1.035;
      const p0: Vec3 = [r0 * Math.cos(angle), r0 * Math.sin(angle), t0 * L];
      const p1: Vec3 = [r1 * Math.cos(angle), r1 * Math.sin(angle), t1 * L];
      addWaterLilyLine(fr.pt(p0), fr.dir([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]), [0.30, 0.22, 0.38], [0.58, 0.52, 0.72]);
    }
  }
  for (let seam = 0; seam < 4; seam++) {
    const angle = -phase * 0.5 + (seam * Math.PI) / 2;
    for (let i = 0; i < 14; i++) {
      const t = 0.82 + (0.15 * i) / 14;
      const radius = radiusAt(t) * 1.01;
      const p = fr.pt([radius * Math.cos(angle), radius * Math.sin(angle), t * L]);
      put(PTS, p, mix3(WATER_LILY_COLORS.blue, WATER_LILY_COLORS.bright, i / 13), [0, 0, 0], rand(), 0);
    }
  }
  for (let i = 0; i < 38; i++) {
    const t = 0.80 + (0.17 * i) / 37;
    const radius = radiusAt(t) * 1.06;
    for (const spread of [-0.055, 0, 0.055]) {
      const angle = frontAngle + spread;
      const p = fr.pt([radius * Math.cos(angle), radius * Math.sin(angle), t * L]);
      put(PTS, p, mix3(WATER_LILY_COLORS.blue, WATER_LILY_COLORS.bright, 0.42 + (0.48 * i) / 37), [0, 0, 0], rand(), 0);
    }
  }
}

function addWaterLilyStemDepth(a: Vec3, ctrl: Vec3, b: Vec3, radius: number) {
  const segments = 28;
  const sides = 8;
  const centerAt = (t: number): Vec3 => {
    const m = 1 - t;
    return [
      m * m * a[0] + 2 * m * t * ctrl[0] + t * t * b[0],
      m * m * a[1] + 2 * m * t * ctrl[1] + t * t * b[1],
      m * m * a[2] + 2 * m * t * ctrl[2] + t * t * b[2],
    ];
  };
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const makeRing = (t: number): Vec3[] => {
      const center = centerAt(t);
      const tangent = norm([
        2 * (1 - t) * (ctrl[0] - a[0]) + 2 * t * (b[0] - ctrl[0]),
        2 * (1 - t) * (ctrl[1] - a[1]) + 2 * t * (b[1] - ctrl[1]),
        2 * (1 - t) * (ctrl[2] - a[2]) + 2 * t * (b[2] - ctrl[2]),
      ]);
      const reference: Vec3 = Math.abs(tangent[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const side = norm(cross(tangent, reference));
      const other = cross(tangent, side);
      return Array.from({ length: sides }, (_, j) => {
        const angle = (j * TAU) / sides;
        return [
          center[0] + radius * (side[0] * Math.cos(angle) + other[0] * Math.sin(angle)),
          center[1] + radius * (side[1] * Math.cos(angle) + other[1] * Math.sin(angle)),
          center[2] + radius * (side[2] * Math.cos(angle) + other[2] * Math.sin(angle)),
        ];
      });
    };
    const ring0 = makeRing(t0);
    const ring1 = makeRing(t1);
    for (let j = 0; j < sides; j++) {
      const next = (j + 1) % sides;
      addDepthQuad(ring0[j], ring1[j], ring0[next], ring1[next]);
    }
  }
}

function addBlueWaterLily(center: Vec3, axis: Vec3, L: number, openness: number) {
  const openingDelta = openness - 0.75;
  const sepals = frame(center, axis);
  const sepalPhase = rnd(0, TAU);
  for (let i = 0; i < 4; i++) {
    const az = sepalPhase + (i * TAU) / 4 + rnd(-0.05, 0.05);
    const petalL = L * rnd(0.84, 0.94);
    addBlueWaterLilySepal(sepals, {
      L: petalL,
      W: petalL * 0.22,
      az,
      r0: 0.025,
      wp1: 0.76,
      wp2: 0.70,
      phi0: 1.10 + rnd(-0.04, 0.04),
      a1: 0.34 + openingDelta * 0.10,
      a2: 0.32 + openingDelta * 0.18,
      tw: rnd(-0.10, 0.10),
      bend: rnd(-0.025, 0.025),
      k: 0.24,
      ruf: 0.035,
      fr: 11,
      ph: rnd(0, TAU),
      keel: 0.035,
    });
  }

  const whorls = [
    { count: 15, length: 1.00, width: 0.19, rise: 0.00, phi: 0.30, a1: 0.49, a2: 0.325, spread: 0.70, layer: 0, points: 2700 },
    { count: 12, length: 0.82, width: 0.175, rise: 0.045, phi: 0.14, a1: 0.35, a2: 0.285, spread: 0.40, layer: 1, points: 2300 },
    { count: 9, length: 0.52, width: 0.14, rise: 0.085, phi: 0.04, a1: 0.18, a2: 0.14, spread: 0.18, layer: 2, points: 1900 },
  ];
  for (const whorl of whorls) {
    const fr = frame([center[0], center[1], center[2]], axis);
    const offset = fr.pt([0, 0, whorl.rise * L]);
    const petalFrame = frame(offset, axis);
    const phase = rnd(0, TAU) + (whorl.layer * Math.PI) / whorl.count;
    for (let i = 0; i < whorl.count; i++) {
      const az = phase + (i * TAU) / whorl.count + rnd(-0.055, 0.055);
      const petalL = L * whorl.length * rnd(0.94, 1.06);
      const o: PetalSurfaceOpts = {
        L: petalL,
        W: petalL * whorl.width * rnd(0.92, 1.08),
        az,
        r0: 0.035,
        wp1: 0.74,
        wp2: 0.72,
        phi0: whorl.phi + (openness - 0.75) * 0.40 + (whorl.layer === 2 ? 0.45 : 0) + rnd(-0.04, 0.04),
        a1: whorl.a1 + openingDelta * whorl.spread * 0.85 + rnd(-0.035, 0.035),
        a2: whorl.a2 + openingDelta * whorl.spread * 1.65 + rnd(-0.045, 0.045),
        tw: rnd(-0.20, 0.20),
        bend: rnd(-0.045, 0.045),
        k: rnd(0.18, 0.28),
        ruf: rnd(0.035, 0.075),
        fr: rnd(10, 15),
        ph: rnd(0, TAU),
        keel: 0.055,
      };
      addBlueWaterLilyPetal(petalFrame, o, whorl.layer, whorl.points);
    }
  }

  const fr = frame(center, axis);
  const crownScale = 0.72 + 0.28 * openness;
  const crownBaseZ = L * (0.25 + 0.06 * openness);
  for (let i = 0; i < 9200; i++) {
    const th = rnd(0, TAU);
    const r = 0.22 * L * crownScale * Math.sqrt(rand());
    const z = crownBaseZ + rnd(-0.012, 0.012) * L;
    const p = fr.pt([r * Math.cos(th), r * Math.sin(th), z]);
    const c = mix3(WATER_LILY_COLORS.gold, WATER_LILY_COLORS.goldLight, smooth(0.015, 0.15 * L, r));
    const sh = rnd(0.86, 1.28);
    put(PTS, p, [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)], [0, 0, 0], rand(), 0);
  }

  for (let i = 0; i < 64; i++) {
    const innerTier = i >= 48;
    const index = innerTier ? i - 48 : i;
    const count = innerTier ? 16 : 48;
    const a = (index * TAU) / count + (innerTier ? 0.11 : 0) + rnd(-0.025, 0.025);
    const length = L * rnd(innerTier ? 0.35 : 0.36, innerTier ? 0.42 : 0.44) * (0.94 + openness * 0.06);
    const baseR = L * rnd(innerTier ? 0.012 : 0.018, innerTier ? 0.028 : 0.038) * crownScale;
    const tipR = L * rnd(innerTier ? 0.075 : 0.10, innerTier ? 0.13 : 0.16) * crownScale;
    const filamentAt = (t: number): Vec3 => {
      const r = baseR + (tipR - baseR) * Math.sin(t * Math.PI * 0.5) + 0.012 * L * Math.sin(Math.PI * t) - 0.008 * L * t * t;
      return [r * Math.cos(a), r * Math.sin(a), crownBaseZ + length * t];
    };
    const segments = 5;
    for (let s = 0; s < segments; s++) {
      const t0 = s / segments;
      const t1 = (s + 1) / segments;
      const p0 = filamentAt(t0);
      const p1 = filamentAt(t1);
      const color0 = mix3(WATER_LILY_COLORS.gold, WATER_LILY_COLORS.stamenTip, t0 * 0.78);
      const color1 = mix3(WATER_LILY_COLORS.gold, WATER_LILY_COLORS.stamenTip, t1 * 0.78);
      addWaterLilyLine(fr.pt(p0), fr.dir([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]), color0, color1);
    }
    for (let sample = 0; sample < 18; sample++) {
      const t = (sample + 0.5) / 18;
      const p = filamentAt(t);
      const color = mix3(WATER_LILY_COLORS.gold, WATER_LILY_COLORS.goldLight, smooth(0.52, 0.96, t));
      put(PTS, fr.pt(p), color, [0, 0, 0], t, 0);
    }
    const tip = fr.pt(filamentAt(1));
    for (let k = 0; k < 10; k++) {
      const p: Vec3 = [tip[0] + rnd(-0.012, 0.012), tip[1] + rnd(-0.012, 0.012), tip[2] + rnd(-0.012, 0.012)];
      put(PTS, p, WATER_LILY_COLORS.goldLight, [0, 0, 0], rand(), 0);
    }
  }
}

function waterLilyPadPoint(center: Vec3, radius: number, rotation: number, angle: number, r: number, lip: number): Vec3 {
  const rr = r * radius;
  const localX = rr * Math.cos(angle);
  const localZ = rr * Math.sin(angle);
  const x = center[0] + localX * Math.cos(rotation) - localZ * Math.sin(rotation);
  const z = center[2] + localX * Math.sin(rotation) + localZ * Math.cos(rotation);
  const edge = smooth(0.78, 1.0, r);
  const y = center[1] + 0.025 * (1 - r * r) + edge * lip * (0.5 + 0.5 * Math.cos(angle * 8 + rotation));
  return [x, y, z];
}

function addWaterLilyPad(center: Vec3, radius: number, rotation: number, lip = 0.012) {
  const gap = 0.72;
  const samples = 7200;
  const angularSegments = 72;
  const radialSegments = 10;
  const startAngle = Math.PI + gap * 0.5;
  const endAngle = Math.PI + TAU - gap * 0.5;
  for (let ring = 0; ring < radialSegments; ring++) {
    const r0 = ring / radialSegments;
    const r1 = (ring + 1) / radialSegments;
    for (let segment = 0; segment < angularSegments; segment++) {
      const a0 = startAngle + ((endAngle - startAngle) * segment) / angularSegments;
      const a1 = startAngle + ((endAngle - startAngle) * (segment + 1)) / angularSegments;
      addDepthQuad(
        waterLilyPadPoint(center, radius, rotation, a0, r0, lip),
        waterLilyPadPoint(center, radius, rotation, a0, r1, lip),
        waterLilyPadPoint(center, radius, rotation, a1, r0, lip),
        waterLilyPadPoint(center, radius, rotation, a1, r1, lip),
        r0,
        r1,
        r0,
        r1,
      );
    }
  }
  for (let i = 0; i < samples; i++) {
    const angle = Math.PI + gap * 0.5 + rand() * (TAU - gap);
    const r = Math.sqrt(rand());
    const p = waterLilyPadPoint(center, radius, rotation, angle, r, lip);
    const vein = 0.5 + 0.5 * Math.cos(angle * 16);
    let c = mix3(WATER_LILY_COLORS.padDark, WATER_LILY_COLORS.padLight, 0.22 + 0.42 * (1 - r) + 0.16 * vein);
    if (rand() < 0.003) c = mix3(c, [0.66, 0.86, 0.54], 0.48);
    put(PTS, p, c, [0, 0, 0], r, 0);
  }

  for (let i = 0; i < 18; i++) {
    const angle = (i * TAU) / 18;
    if (Math.abs(Math.atan2(Math.sin(angle - Math.PI), Math.cos(angle - Math.PI))) < gap * 0.65) continue;
    for (let s = 0; s < 7; s++) {
      const r0 = 0.10 + (0.76 * s) / 7;
      const r1 = 0.10 + (0.76 * (s + 1)) / 7;
      const p0 = waterLilyPadPoint(center, radius, rotation, angle, r0, lip);
      const p1 = waterLilyPadPoint(center, radius, rotation, angle, r1, lip);
      addWaterLilyLine(p0, [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], WATER_LILY_COLORS.padVein);
      if (s === 3 && i % 2 === 0) {
        for (const side of [-1, 1]) {
          const branch0 = waterLilyPadPoint(center, radius, rotation, angle, 0.45, lip);
          const branch1 = waterLilyPadPoint(center, radius, rotation, angle + side * 0.16, 0.67, lip);
          addWaterLilyLine(branch0, [branch1[0] - branch0[0], branch1[1] - branch0[1], branch1[2] - branch0[2]], WATER_LILY_COLORS.padVein);
        }
      }
    }
  }
}

function addWaterLilyRipples(center: Vec3, radius: number) {
  const rings = [radius * 1.35, radius * 1.85, radius * 2.35];
  for (let r = 0; r < rings.length; r++) {
    const segments = 64;
    for (let i = 0; i < segments; i++) {
      const a0 = (i * TAU) / segments;
      const a1 = ((i + 1) * TAU) / segments;
      const col: Vec3 = [0.22 + r * 0.035, 0.38 + r * 0.04, 0.52 + r * 0.045];
      addWaterLilyLine(
        [center[0] + Math.cos(a0) * rings[r], WATERLINE, center[2] + Math.sin(a0) * rings[r]],
        [Math.cos(a1) * rings[r] - Math.cos(a0) * rings[r], 0, Math.sin(a1) * rings[r] - Math.sin(a0) * rings[r]],
        col,
      );
    }
  }
}

function addWaterLilyConnection(start: Vec3, vector: Vec3, color0: Vec3, color1: Vec3 = color0) {
  const seed = rand();
  put(CONN, start, color0, [0, 0, 0], seed, 0);
  put(CONN, [start[0] + vector[0], start[1] + vector[1], start[2] + vector[2]], color1, [0, 0, 0], seed, 1);
}

function addWaterSurfaceShimmer() {
  for (let i = 0; i < 82; i++) {
    const x = rnd(-2.25, 1.75);
    const y = rnd(0.15, 1.85);
    const z = rnd(-2.0, -1.35);
    const length = rnd(0.18, 0.76);
    const start: Vec3 = [x, y, z];
    const vector: Vec3 = [length, rnd(-0.006, 0.006), rnd(-0.012, 0.012)];
    addWaterLilyConnection(start, vector, [0.40, 0.49, 0.60], [0.66, 0.74, 0.82]);
  }
  for (let i = 0; i < 30; i++) {
    const x = rnd(-1.8, 1.55);
    const z = rnd(-1.5, 1.3);
    const length = rnd(0.18, 0.52);
    addWaterLilyConnection([x, WATERLINE + 0.003, z], [length, rnd(-0.003, 0.003), rnd(-0.006, 0.006)], [0.22, 0.31, 0.42], [0.38, 0.49, 0.60]);
  }
}

function addWaterLilyReflections() {
  for (let i = 0; i + 10 < PTS.length; i += 33) {
    const height = PTS[i + 1] - WATERLINE;
    if (height < 0.08) continue;
    const fade = 0.22 * Math.exp(-height * 0.38);
    put(
      REF,
      [PTS[i] + Math.sin(i * 0.01) * 0.018, WATERLINE - height * 0.70, PTS[i + 2] - 0.025],
      [PTS[i + 3] * fade * 0.56, PTS[i + 4] * fade * 0.72, PTS[i + 5] * fade],
      [0, 0, 0],
      rand(),
      0,
    );
  }
}

function buildBlueWaterLilyScene() {
  const pads: { c: Vec3; r: number; a: number; lip: number }[] = [
    { c: [-0.95, WATERLINE, 0.25], r: 0.80, a: 0.10, lip: 0.035 },
    { c: [0.55, WATERLINE, 0.58], r: 0.84, a: -0.58, lip: 0.012 },
    { c: [1.10, WATERLINE, -0.60], r: 0.63, a: 1.08, lip: 0.030 },
    { c: [-0.50, WATERLINE, -0.90], r: 0.65, a: 1.82, lip: 0.012 },
  ];
  const blooms: { c: Vec3; a: Vec3; L: number; opening?: number; bud?: boolean; base: Vec3 }[] = [
    { c: [0.48, 1.62, 0.42], a: [0.14, 0.70, 0.70], L: 1.12, opening: 1.0, base: [0.88, WATERLINE, 0.18] },
    { c: [-0.58, 2.02, -0.12], a: [-0.30, 0.90, 0.42], L: 0.92, opening: 0.78, base: [-1.52, WATERLINE, -0.28] },
    { c: [-0.68, 1.08, 0.42], a: [-0.10, 0.74, 0.66], L: 0.76, opening: 0.46, base: [-0.48, WATERLINE, -1.18] },
    { c: [1.64, 1.88, -0.46], a: [0.18, 0.96, 0.20], L: 0.68, bud: true, base: [2.00, WATERLINE, -0.96] },
  ];

  for (const pad of pads) {
    addWaterLilyPad(pad.c, pad.r, pad.a, pad.lip);
  }
  for (const bloom of blooms) {
    const axis = norm(bloom.a);
    const ctrl: Vec3 = [
      (bloom.c[0] + bloom.base[0]) * 0.5 + axis[0] * 0.12,
      WATERLINE + (bloom.c[1] - WATERLINE) * 0.44,
      (bloom.c[2] + bloom.base[2]) * 0.5 + axis[2] * 0.22,
    ];
    addStem(bloom.c, ctrl, bloom.base, 0.024, 3200, [0.12, 0.09, 0.07], [0.24, 0.24, 0.14]);
    addWaterLilyStemDepth(bloom.c, ctrl, bloom.base, 0.024);
    addWaterLilyRipples(bloom.base, 0.16);
    if (bloom.bud) addWaterLilyBud(bloom.c, bloom.a, bloom.L);
    else addBlueWaterLily(bloom.c, bloom.a, bloom.L, bloom.opening ?? 0.75);
  }
  addWaterSurfaceShimmer();
  addWaterLilyReflections();
}

const BUILDERS: Record<FlowerId, () => void> = {
  waterlily: buildBlueWaterLilyScene,
  lily: buildLilyScene,
  rose: buildRoseScene,
  spider: buildSpiderLilyScene,
  sunflower: buildSunflowerScene,
  lavender: buildLavenderScene,
  hydrangea: buildHydrangeaScene,
  tulip: buildTulipScene,
  bouquet: buildBouquetScene,
};

export function buildBotanicalScene(id: FlowerId): BotanicalSceneBuffers {
  seedRng(20261110);
  clearBuffers();
  BUILDERS[id]();
  const result: BotanicalSceneBuffers = {
    pts: new Float32Array(PTS),
    hair: new Float32Array(HAIR),
    fil: new Float32Array(FIL),
    conn: new Float32Array(CONN),
    ref: new Float32Array(REF),
    depth: new Float32Array(DEPTH),
  };
  clearBuffers();
  return result;
}


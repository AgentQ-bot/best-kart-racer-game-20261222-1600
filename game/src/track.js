// Track definitions and centreline maths for Bramble Bay Kart GP.
// A circuit is a closed Catmull-Rom spline through control points, sampled
// densely once. Everything else (progress, laps, off-track, AI steering,
// the minimap) is measured against those samples.

export const WORLD_W = 2600;
export const WORLD_H = 1800;

export const TRACKS = [
  {
    id: 'bramble',
    name: 'Bramble Bay Circuit',
    tag: 'Sea air, hedgerows and one very smug lighthouse.',
    width: 168,
    theme: {
      grassA: '#4d9b4a', grassB: '#438c42', sand: '#e8d29a', water: '#2e7fb8',
      asphalt: '#3c4148', asphaltEdge: '#2c3036', kerbA: '#d83a34', kerbB: '#f4f1e6',
      tree: '#2e6b34', treeHi: '#57a047', trunk: '#6b4a2f', flower: ['#ffd94d', '#ff8fb2', '#ffffff'],
    },
    points: [
      [520, 1380], [500, 830], [690, 470], [1080, 360], [1390, 560], [1740, 410],
      [2090, 510], [2210, 920], [1960, 1160], [2060, 1460], [1660, 1560],
      [1310, 1320], [960, 1520], [660, 1520],
    ],
    boostAt: [0.18, 0.52, 0.84],
    itemAt: [0.08, 0.34, 0.62, 0.92],
    coinAt: [0.24, 0.46, 0.72],
  },
  {
    id: 'dune',
    name: 'Dune Loop',
    tag: 'Sunset sand, cacti, and corners that bite back.',
    width: 158,
    theme: {
      grassA: '#dfb96e', grassB: '#d3ab58', sand: '#f0d69a', water: '#3d9db5',
      asphalt: '#47404a', asphaltEdge: '#352f38', kerbA: '#e2703a', kerbB: '#fdf3df',
      tree: '#4d7c4f', treeHi: '#74a35e', trunk: '#7a5a36', flower: ['#ff9d5c', '#ffe08a', '#e86a92'],
    },
    points: [
      [460, 920], [590, 470], [1040, 360], [1300, 660], [1640, 410], [2140, 460],
      [2260, 960], [1910, 1260], [2110, 1510], [1560, 1590], [1210, 1360],
      [810, 1560], [490, 1310],
    ],
    boostAt: [0.14, 0.48, 0.79],
    itemAt: [0.06, 0.31, 0.58, 0.89],
    coinAt: [0.22, 0.43, 0.7],
  },
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build the sampled centreline: position, tangent, normal, curvature, arc s.
export function buildTrack(def) {
  const pts = def.points;
  const per = 16;
  const raw = [];
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[(i - 1 + pts.length) % pts.length];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    const p3 = pts[(i + 2) % pts.length];
    for (let j = 0; j < per; j++) raw.push(catmull(p0, p1, p2, p3, j / per));
  }
  const n = raw.length;
  const samples = [];
  let length = 0;
  for (let i = 0; i < n; i++) {
    const [x, y] = raw[i];
    const [px, py] = raw[(i - 1 + n) % n];
    const [qx, qy] = raw[(i + 1) % n];
    let tx = qx - px, ty = qy - py;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    if (i > 0) length += Math.hypot(x - raw[i - 1][0], y - raw[i - 1][1]);
    samples.push({ x, y, tx, ty, nx: -ty, ny: tx, s: length, curv: 0 });
  }
  const closing = Math.hypot(raw[0][0] - raw[n - 1][0], raw[0][1] - raw[n - 1][1]);
  length += closing;
  for (let i = 0; i < n; i++) {
    const a = samples[(i - 3 + n) % n], b = samples[(i + 3) % n];
    let d = Math.atan2(b.ty, b.tx) - Math.atan2(a.ty, a.tx);
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    samples[i].curv = Math.abs(d);
  }
  return { def, samples, length, width: def.width };
}

// Point at arc position s (wraps), shifted sideways by `lateral`.
export function pointAt(track, s, lateral = 0) {
  const L = track.length;
  let w = ((s % L) + L) % L;
  const sm = track.samples;
  let lo = 0, hi = sm.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (sm[mid].s <= w) lo = mid; else hi = mid - 1;
  }
  const a = sm[lo], b = sm[(lo + 1) % sm.length];
  const segLen = ((b.s - a.s) + L) % L || 1;
  const f = Math.min(1, Math.max(0, (w - a.s) / segLen));
  const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
  const tx = a.tx + (b.tx - a.tx) * f, ty = a.ty + (b.ty - a.ty) * f;
  const tl = Math.hypot(tx, ty) || 1;
  const ux = tx / tl, uy = ty / tl;
  return {
    x: x - uy * lateral, y: y + ux * lateral,
    tx: ux, ty: uy, nx: -uy, ny: ux,
    angle: Math.atan2(uy, ux), index: lo, curv: a.curv,
  };
}

// Nearest centreline sample to (x, y). With a hint index the search stays in
// a window around it, which keeps progress continuous through hairpins.
export function nearest(track, x, y, hint = -1) {
  const sm = track.samples, n = sm.length;
  let best = 0, bestD = Infinity;
  const scan = (i) => {
    const dx = x - sm[i].x, dy = y - sm[i].y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  };
  if (hint >= 0) {
    for (let k = -42; k <= 42; k++) scan(((hint + k) % n + n) % n);
  } else {
    for (let i = 0; i < n; i++) scan(i);
  }
  const p = sm[best];
  const lateral = (x - p.x) * p.nx + (y - p.y) * p.ny;
  const along = (x - p.x) * p.tx + (y - p.y) * p.ty;
  return { index: best, dist: Math.sqrt(bestD), lateral, s: p.s + along, sample: p };
}

// Small deterministic RNG so decorations are identical on every load.
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

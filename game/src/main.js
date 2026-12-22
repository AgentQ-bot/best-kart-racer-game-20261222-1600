// Bramble Bay Kart GP — an original top-down kart racer.
// Eight karts, two circuits, drift boosts, item boxes, soap slicks and a
// finish line worth crossing first. Canvas 2D, no libraries, no network.
import { TRACKS, WORLD_W, WORLD_H, buildTrack, pointAt, nearest, seeded } from './track.js';
import { SoundBank } from './audio.js';

const VIEW_W = 1280, VIEW_H = 800;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const sound = new SoundBank();

const DRIVERS = [
  { name: 'You', color: '#12b5a5', dark: '#0a7a6e', helmet: '#ffffff', skill: 1.0 },
  { name: 'Pip', color: '#e84a4a', dark: '#a52a2a', helmet: '#ffd94d', skill: 0.985 },
  { name: 'Juno', color: '#7b5cd6', dark: '#53389e', helmet: '#ffffff', skill: 0.975 },
  { name: 'Milo', color: '#f2992e', dark: '#b56a14', helmet: '#2e4a8f', skill: 0.965 },
  { name: 'Sana', color: '#3e8fe0', dark: '#2563a5', helmet: '#ff8fb2', skill: 0.955 },
  { name: 'Otto', color: '#58b03c', dark: '#39752a', helmet: '#f4f1e6', skill: 0.945 },
  { name: 'Ivy', color: '#e05c9a', dark: '#a53a6e', helmet: '#12b5a5', skill: 0.935 },
  { name: 'Rex', color: '#5a6270', dark: '#383e48', helmet: '#e84a4a', skill: 0.925 },
];
const ITEMS = {
  boost: { label: 'Pepper Boost', icon: '🌶', color: '#e84a4a' },
  shield: { label: 'Bubble Shield', icon: '🫧', color: '#3e8fe0' },
  slick: { label: 'Soap Slick', icon: '🧼', color: '#9adbe8' },
  comet: { label: 'Comet Star', icon: '⭐', color: '#ffd94d' },
};
const DIFFS = [
  { name: 'Sunday Drive', ai: 0.9 },
  { name: 'Club Race', ai: 0.97 },
  { name: 'Grand Prix', ai: 1.03 },
];

const params = new URLSearchParams(location.search);
const shot = params.get('shot');

const G = {
  state: 'menu', // menu | countdown | race | paused | finished
  trackIdx: 0, diffIdx: 1, lapsTotal: 3,
  track: null, worldCanvas: null, decorations: [],
  karts: [], boxes: [], coins: [], slicks: [], pads: [], particles: [],
  raceTime: 0, countdown: 0, lastBeep: 9,
  banner: '', bannerT: 0, toast: '', toastT: 0,
  camX: WORLD_W / 2, camY: WORLD_H / 2, camZoom: 0.5,
  shake: 0, finishOrder: [], menuT: 0, muted: false,
  keys: {}, touch: {}, pointer: null,
};

function fmtTime(t) {
  if (!isFinite(t) || t == null) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}
function angWrap(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function player() { return G.karts[0]; }

// ---------- race setup ----------
function setupTrack(idx) {
  G.trackIdx = idx;
  G.track = buildTrack(TRACKS[idx]);
  G.decorations = makeDecorations(G.track);
  G.worldCanvas = renderWorld(G.track, G.decorations);
  G.pads = G.track.def.boostAt.map((f) => {
    const p = pointAt(G.track, f * G.track.length, 0);
    return { x: p.x, y: p.y, angle: p.angle, s: f * G.track.length };
  });
}

function resetRace() {
  const tr = G.track;
  G.karts = DRIVERS.map((d, i) => {
    const row = Math.floor(i / 2), col = i % 2;
    const back = 70 + row * 78;
    const lat = col === 0 ? -42 : 42;
    const p = pointAt(tr, -back, lat);
    return {
      ...d, idx: i, isPlayer: i === 0,
      x: p.x, y: p.y, angle: p.angle, vx: 0, vy: 0, steerVis: 0,
      sampleIdx: p.index, totalS: -back, lap: 1, lapStart: 0,
      lapTimes: [], bestLap: null, finished: false, finishTime: null,
      item: null, itemRoulette: 0, boostT: 0, shieldT: 0, cometT: 0,
      spinT: 0, driftT: 0, driftDir: 0, coins: 0, offTrack: false,
      aiOffset: (i % 3 - 1) * 34, aiOffsetT: 2 + i, aiItemT: 0,
      wrongWay: false, place: i + 1, gridBack: back,
    };
  });
  // Player starts at the back of the grid: places have to be earned.
  const order = [1, 2, 3, 4, 5, 6, 7, 0];
  order.forEach((kartIdx, slot) => {
    const row = Math.floor(slot / 2), col = slot % 2;
    const back = 70 + row * 78 + (kartIdx === 0 ? 16 : 0), lat = col === 0 ? -42 : 42;
    const p = pointAt(tr, -back, lat);
    const k = G.karts[kartIdx];
    k.x = p.x; k.y = p.y; k.angle = p.angle; k.sampleIdx = p.index; k.totalS = -back;
  });
  G.boxes = [];
  for (const f of tr.def.itemAt) {
    for (const lat of [-52, 0, 52]) {
      const p = pointAt(tr, f * tr.length, lat);
      G.boxes.push({ x: p.x, y: p.y, active: true, respawn: 0, bob: Math.random() * 6 });
    }
  }
  G.coins = [];
  for (const f of tr.def.coinAt) {
    for (let j = 0; j < 6; j++) {
      const p = pointAt(tr, f * tr.length + j * 46, Math.sin(j * 1.1) * 44);
      G.coins.push({ x: p.x, y: p.y, taken: false, respawn: 0 });
    }
  }
  G.slicks = [];
  G.particles = [];
  G.raceTime = 0;
  G.finishOrder = [];
  G.banner = ''; G.bannerT = 0; G.toast = ''; G.toastT = 0;
  const p = player();
  G.camX = p.x; G.camY = p.y; G.camZoom = 1;
  updatePlaces();
}

function startCountdown() {
  resetRace();
  G.state = 'countdown';
  G.countdown = 3.6;
  G.lastBeep = 9;
}

function updatePlaces() {
  const sorted = [...G.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalS - a.totalS;
  });
  sorted.forEach((k, i) => { k.place = i + 1; });
  return sorted;
}

// ---------- items ----------
function grantItem(kart) {
  if (kart.item || kart.itemRoulette > 0) return;
  kart.itemRoulette = 0.9;
}
function rollItem(kart) {
  const r = Math.random();
  const place = kart.place;
  if (place === 1) return r < 0.55 ? 'slick' : 'shield';
  if (place <= 3) return r < 0.4 ? 'boost' : r < 0.7 ? 'shield' : 'slick';
  if (place <= 6) return r < 0.55 ? 'boost' : r < 0.8 ? 'shield' : 'slick';
  return r < 0.45 ? 'comet' : 'boost';
}
function useItem(kart) {
  if (!kart.item || kart.spinT > 0 || kart.finished) return;
  const item = kart.item;
  kart.item = null;
  if (item === 'boost') {
    kart.boostT = Math.max(kart.boostT, 1.7);
    if (kart.isPlayer) sound.boost();
  } else if (item === 'shield') {
    kart.shieldT = 9;
    if (kart.isPlayer) sound.shield();
  } else if (item === 'comet') {
    kart.cometT = 5.5;
    kart.boostT = Math.max(kart.boostT, 5.5);
    if (kart.isPlayer) sound.boost();
  } else if (item === 'slick') {
    const bx = kart.x - Math.cos(kart.angle) * 44;
    const by = kart.y - Math.sin(kart.angle) * 44;
    G.slicks.push({ x: bx, y: by, owner: kart.idx, age: 0 });
    if (kart.isPlayer) toast('Soap slick dropped!');
  }
  if (kart.isPlayer && item !== 'slick') toast(ITEMS[item].label + '!');
}
function toast(msg) { G.toast = msg; G.toastT = 2.2; }
function banner(msg, t = 2.4) { G.banner = msg; G.bannerT = t; }

// ---------- driving ----------
function kartInput(kart, dt) {
  if (kart.isPlayer) {
    const k = G.keys, t = G.touch;
    return {
      throttle: (k.arrowup || k.w || t.gas) ? 1 : 0,
      brake: (k.arrowdown || k.s || t.brake) ? 1 : 0,
      steer: ((k.arrowleft || k.a || t.left) ? -1 : 0) + ((k.arrowright || k.d || t.right) ? 1 : 0),
      drift: !!(k.shift || t.drift),
    };
  }
  // AI: aim at a point up the centreline, offset to a personal line.
  const tr = G.track;
  const speed = Math.hypot(kart.vx, kart.vy);
  kart.aiOffsetT -= dt;
  if (kart.aiOffsetT <= 0) {
    kart.aiOffsetT = 2.5 + Math.random() * 3;
    kart.aiOffset = (Math.random() * 2 - 1) * (tr.width / 2 - 34);
  }
  // Steer around soap slicks just ahead.
  let offset = kart.aiOffset;
  for (const s of G.slicks) {
    const dx = s.x - kart.x, dy = s.y - kart.y;
    const ahead = dx * Math.cos(kart.angle) + dy * Math.sin(kart.angle);
    const side = -dx * Math.sin(kart.angle) + dy * Math.cos(kart.angle);
    if (ahead > 0 && ahead < 150 && Math.abs(side) < 46) offset = clamp(offset + (side > 0 ? -70 : 70), -60, 60);
  }
  const look = 130 + speed * 0.55;
  const target = pointAt(tr, kart.totalS + look, offset);
  const want = Math.atan2(target.y - kart.y, target.x - kart.x);
  const diff = angWrap(want - kart.angle);
  const aheadPt = pointAt(tr, kart.totalS + 260, 0);
  const curve = Math.max(target.curv, aheadPt.curv);
  let topSpeed = 432 * kart.skill * DIFFS[G.diffIdx].ai;
  // Gentle rubber-banding keeps the pack honest but beatable.
  const gap = player().totalS - kart.totalS;
  topSpeed *= clamp(1 + gap / 9000, 0.94, 1.06);
  const cornerSpeed = clamp(topSpeed * (1.28 - curve * 0.88), 245, topSpeed);
  return {
    throttle: speed < cornerSpeed ? 1 : 0,
    brake: speed > cornerSpeed + 55 ? 1 : 0,
    steer: clamp(diff * 2.4, -1, 1),
    drift: Math.abs(diff) > 0.55 && speed > 300,
    aiTop: topSpeed,
  };
}

function stepKart(kart, dt) {
  const tr = G.track;
  const input = kartInput(kart, dt);
  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  let fSpeed = kart.vx * fx + kart.vy * fy;
  const near = nearest(tr, kart.x, kart.y, kart.sampleIdx);
  kart.sampleIdx = near.index;
  kart.offTrack = Math.abs(near.lateral) > tr.width / 2 + 14;
  kart.nearLat = near.lateral;

  if (kart.spinT > 0) {
    kart.spinT -= dt;
    kart.angle += dt * 11 * (kart.spinDir || 1);
    kart.vx *= Math.pow(0.12, dt); kart.vy *= Math.pow(0.12, dt);
  } else {
    const drifting = input.drift && Math.abs(input.steer) > 0.15 && fSpeed > 210;
    if (drifting) {
      if (kart.driftDir === 0) kart.driftDir = Math.sign(input.steer);
      kart.driftT += dt;
    } else {
      if (kart.driftT > 0.75 && fSpeed > 160) {
        kart.boostT = Math.max(kart.boostT, kart.driftT > 1.6 ? 1.15 : 0.65);
        if (kart.isPlayer) { sound.boost(); toast('Drift boost!'); }
      }
      kart.driftT = 0; kart.driftDir = 0;
    }
    kart.drifting = drifting;
    const steerRate = (drifting ? 3.1 : 2.35) * clamp(Math.abs(fSpeed) / 190, 0, 1) *
      (fSpeed < -5 ? -1 : 1);
    kart.angle += input.steer * steerRate * dt * (drifting ? 1 : 0.92);
    kart.steerVis = input.steer;

    let top = kart.isPlayer ? 438 : (input.aiTop || 420);
    top += Math.min(26, kart.coins * 2.2);
    if (kart.boostT > 0) top += 185;
    if (kart.offTrack && kart.boostT <= 0 && kart.cometT <= 0) top = Math.min(top, 185);
    const accel = kart.boostT > 0 ? 560 : 385;
    if (input.throttle && fSpeed < top) {
      kart.vx += fx * accel * dt; kart.vy += fy * accel * dt;
    }
    if (input.brake) {
      if (fSpeed > 24) { kart.vx -= fx * 620 * dt; kart.vy -= fy * 620 * dt; }
      else if (fSpeed > -150) { kart.vx -= fx * 260 * dt; kart.vy -= fy * 260 * dt; }
    }
    if (kart.boostT > 0) { kart.vx += fx * 300 * dt; kart.vy += fy * 300 * dt; }
  }

  // Grip: kill sideways velocity, less of it while drifting.
  const nfx = Math.cos(kart.angle), nfy = Math.sin(kart.angle);
  const fwd = kart.vx * nfx + kart.vy * nfy;
  const side = -kart.vx * nfy + kart.vy * nfx;
  const grip = kart.drifting ? 2.1 : 9.5;
  const sideKeep = Math.exp(-grip * dt);
  kart.vx = nfx * fwd - nfy * side * sideKeep;
  kart.vy = nfy * fwd + nfx * side * sideKeep;
  const drag = kart.offTrack ? 0.85 : 0.22;
  const keep = Math.exp(-drag * dt);
  kart.vx *= keep; kart.vy *= keep;

  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.x = clamp(kart.x, 30, WORLD_W - 30);
  kart.y = clamp(kart.y, 30, WORLD_H - 30);

  // Progress along the circuit, unwrapped so laps count themselves.
  const after = nearest(tr, kart.x, kart.y, kart.sampleIdx);
  kart.sampleIdx = after.index;
  let dS = after.s - kart.prevS;
  if (kart.prevS === undefined) dS = 0;
  while (dS > tr.length / 2) dS -= tr.length;
  while (dS < -tr.length / 2) dS += tr.length;
  kart.prevS = after.s;
  if (Math.abs(dS) < 90) kart.totalS += dS;
  kart.wrongWay = (kart.vx * after.sample.tx + kart.vy * after.sample.ty) < -70;

  kart.boostT = Math.max(0, kart.boostT - dt);
  kart.shieldT = Math.max(0, kart.shieldT - dt);
  kart.cometT = Math.max(0, kart.cometT - dt);
  if (kart.itemRoulette > 0) {
    kart.itemRoulette -= dt;
    if (kart.itemRoulette <= 0) {
      kart.item = rollItem(kart);
      if (kart.isPlayer) { sound.pickup(); toast(ITEMS[kart.item].label + ' — SPACE to use'); }
      kart.aiItemT = 1.2 + Math.random() * 2.4;
    }
  }
  if (!kart.isPlayer && kart.item) {
    kart.aiItemT -= dt;
    if (kart.aiItemT <= 0) useItem(kart);
  }

  // Lap crossing.
  const lapNow = Math.floor(kart.totalS / tr.length) + 1;
  if (lapNow > kart.lap && !kart.finished) {
    const lapTime = G.raceTime - kart.lapStart;
    if (kart.lap >= 1 && kart.totalS > 0) {
      kart.lapTimes.push(lapTime);
      if (!kart.bestLap || lapTime < kart.bestLap) kart.bestLap = lapTime;
    }
    kart.lapStart = G.raceTime;
    kart.lap = lapNow;
    if (kart.lap > G.lapsTotal) {
      kart.finished = true;
      kart.finishTime = G.raceTime;
      G.finishOrder.push(kart);
      if (kart.isPlayer) finishRace();
      else if (G.state === 'race') toast(`${kart.name} finished ${ordinal(kart.place)}`);
    } else if (kart.isPlayer) {
      sound.lap(kart.lap === G.lapsTotal);
      banner(kart.lap === G.lapsTotal ? 'FINAL LAP!' : `LAP ${kart.lap} / ${G.lapsTotal}`);
    }
  }
}

function ordinal(n) { return n + (['th', 'st', 'nd', 'rd'][((n % 100) > 10 && (n % 100) < 14) ? 0 : Math.min(n % 10, 4)] || 'th'); }

function finishRace() {
  G.state = 'finished';
  sound.fanfare();
  const p = player();
  for (let i = 0; i < 160; i++) {
    G.particles.push({
      x: p.x + (Math.random() - 0.5) * 500, y: p.y - 260 - Math.random() * 160,
      vx: (Math.random() - 0.5) * 90, vy: 60 + Math.random() * 130,
      life: 2.6 + Math.random() * 1.6, t: 0, size: 4 + Math.random() * 5,
      color: ['#e84a4a', '#ffd94d', '#12b5a5', '#7b5cd6', '#f2992e'][i % 5], confetti: true,
    });
  }
}

function stepWorld(dt) {
  G.raceTime += dt;
  for (const kart of G.karts) if (!kart.finished || G.state === 'race') stepKart(kart, dt);
  // Kart-to-kart bumps.
  for (let i = 0; i < G.karts.length; i++) {
    for (let j = i + 1; j < G.karts.length; j++) {
      const a = G.karts[i], b = G.karts[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.01 && d < 52) {
        const push = (52 - d) / 2, ux = dx / d, uy = dy / d;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
        const rel = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
        if (rel < 0) {
          a.vx += ux * rel * 0.55; a.vy += uy * rel * 0.55;
          b.vx -= ux * rel * 0.55; b.vy -= uy * rel * 0.55;
          if ((a.isPlayer || b.isPlayer) && rel < -70) { sound.bump(); G.shake = Math.min(7, -rel / 28); }
        }
        if (a.cometT > 0 && b.spinT <= 0 && b.shieldT <= 0) spinKart(b);
        if (b.cometT > 0 && a.spinT <= 0 && a.shieldT <= 0) spinKart(a);
      }
    }
  }
  // Pickups.
  for (const box of G.boxes) {
    if (!box.active) {
      box.respawn -= dt;
      if (box.respawn <= 0) box.active = true;
      continue;
    }
    for (const kart of G.karts) {
      if (!kart.item && kart.itemRoulette <= 0 && Math.hypot(kart.x - box.x, kart.y - box.y) < 40) {
        grantItem(kart);
        box.active = false; box.respawn = 6;
        burst(box.x, box.y, '#ffd94d', 10);
        break;
      }
    }
  }
  for (const coin of G.coins) {
    if (coin.taken) {
      coin.respawn -= dt;
      if (coin.respawn <= 0) coin.taken = false;
      continue;
    }
    for (const kart of G.karts) {
      if (Math.hypot(kart.x - coin.x, kart.y - coin.y) < 34) {
        coin.taken = true; coin.respawn = 14;
        kart.coins = Math.min(12, kart.coins + 1);
        if (kart.isPlayer) sound.coin();
        burst(coin.x, coin.y, '#ffe08a', 7);
        break;
      }
    }
  }
  for (const pad of G.pads) {
    for (const kart of G.karts) {
      if (Math.hypot(kart.x - pad.x, kart.y - pad.y) < 52 && kart.boostT < 0.4) {
        kart.boostT = 1.05;
        if (kart.isPlayer) sound.boost();
      }
    }
  }
  for (let i = G.slicks.length - 1; i >= 0; i--) {
    const s = G.slicks[i];
    s.age += dt;
    if (s.age > 26) { G.slicks.splice(i, 1); continue; }
    for (const kart of G.karts) {
      if (s.age < 0.7 && kart.idx === s.owner) continue;
      if (kart.spinT > 0) continue;
      if (Math.hypot(kart.x - s.x, kart.y - s.y) < 34) {
        if (kart.shieldT > 0 || kart.cometT > 0) {
          kart.shieldT = 0;
          G.slicks.splice(i, 1);
          burst(s.x, s.y, '#9adbe8', 14);
          if (kart.isPlayer) toast('Shield saved you!');
        } else {
          spinKart(kart);
          G.slicks.splice(i, 1);
        }
        break;
      }
    }
  }
  updatePlaces();
  stepParticles(dt);
}

function spinKart(kart) {
  kart.spinT = 1.15;
  kart.spinDir = Math.random() < 0.5 ? -1 : 1;
  kart.coins = Math.max(0, kart.coins - 3);
  burst(kart.x, kart.y, '#ffffff', 16);
  if (kart.isPlayer) { sound.slip(); toast('You slipped on soap!'); G.shake = 6; }
}

function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 150;
    G.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.55, t: 0, size: 3 + Math.random() * 4, color });
  }
}
function stepParticles(dt) {
  for (let i = G.particles.length - 1; i >= 0; i--) {
    const p = G.particles[i];
    p.t += dt;
    if (p.t > p.life) { G.particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= Math.exp(-1.6 * dt); p.vy *= Math.exp(-1.6 * dt);
    if (p.confetti) p.vy += 26 * dt;
  }
  // Drift smoke and boost flames.
  for (const kart of G.karts) {
    const sp = Math.hypot(kart.vx, kart.vy);
    if (kart.drifting && sp > 200 && Math.random() < 0.75) {
      G.particles.push({
        x: kart.x - Math.cos(kart.angle) * 20, y: kart.y - Math.sin(kart.angle) * 20,
        vx: -kart.vx * 0.12, vy: -kart.vy * 0.12, life: 0.7, t: 0,
        size: 7 + Math.random() * 8, color: kart.driftT > 1.6 ? '#c792ff' : kart.driftT > 0.75 ? '#6ec6ff' : '#e8e8e8', smoke: true,
      });
    }
    if (kart.boostT > 0 && sp > 120) {
      G.particles.push({
        x: kart.x - Math.cos(kart.angle) * 30, y: kart.y - Math.sin(kart.angle) * 30,
        vx: -Math.cos(kart.angle) * 190, vy: -Math.sin(kart.angle) * 190,
        life: 0.32, t: 0, size: 8 + Math.random() * 7,
        color: kart.cometT > 0 ? '#ffd94d' : '#ff8a3c', flame: true,
      });
    }
    if (kart.offTrack && sp > 160 && Math.random() < 0.5) {
      G.particles.push({
        x: kart.x, y: kart.y, vx: -kart.vx * 0.2, vy: -kart.vy * 0.2,
        life: 0.5, t: 0, size: 4 + Math.random() * 5, color: '#8a6b42', smoke: true,
      });
    }
  }
}

// ---------- world painting (pre-rendered once per circuit) ----------
function makeDecorations(track) {
  const rnd = seeded(track.def.id === 'bramble' ? 1234567 : 7654321);
  const out = [];
  let guard = 0;
  while (out.length < 230 && guard++ < 6000) {
    const x = 50 + rnd() * (WORLD_W - 100);
    const y = 50 + rnd() * (WORLD_H - 100);
    const near = nearest(track, x, y);
    if (Math.abs(near.lateral) < track.width / 2 + 46) continue;
    const r = rnd();
    out.push({
      x, y, kind: r < 0.52 ? 'tree' : r < 0.68 ? 'bush' : r < 0.86 ? 'flowers' : 'rock',
      size: 16 + rnd() * 30, tone: rnd(), seed: rnd() * 10,
    });
  }
  return out;
}

function tracePath(c, track, lateral = 0) {
  const sm = track.samples;
  c.beginPath();
  for (let i = 0; i <= sm.length; i++) {
    const p = sm[i % sm.length];
    const x = p.x + p.nx * lateral, y = p.y + p.ny * lateral;
    if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
  }
  c.closePath();
}

function renderWorld(track, decorations) {
  const th = track.def.theme;
  const c = document.createElement('canvas');
  c.width = WORLD_W; c.height = WORLD_H;
  const g = c.getContext('2d');
  const rnd = seeded(4242);

  // Ground with mowing stripes / dune bands.
  g.fillStyle = th.grassA;
  g.fillRect(0, 0, WORLD_W, WORLD_H);
  g.fillStyle = th.grassB;
  for (let x = -WORLD_H; x < WORLD_W; x += 190) {
    g.beginPath();
    g.moveTo(x, 0); g.lineTo(x + 95, 0); g.lineTo(x + 95 + WORLD_H * 0.35, WORLD_H);
    g.lineTo(x + WORLD_H * 0.35, WORLD_H); g.closePath(); g.fill();
  }
  // A pond / oasis tucked inside the loop.
  const pond = track.def.id === 'bramble' ? [1300, 950, 250, 150] : [1320, 1010, 210, 125];
  g.fillStyle = th.sand;
  g.beginPath(); g.ellipse(pond[0], pond[1], pond[2] + 26, pond[3] + 22, 0.3, 0, Math.PI * 2); g.fill();
  const waterGrad = g.createRadialGradient(pond[0] - 60, pond[1] - 40, 30, pond[0], pond[1], pond[2]);
  waterGrad.addColorStop(0, '#7cc7e8'); waterGrad.addColorStop(1, th.water);
  g.fillStyle = waterGrad;
  g.beginPath(); g.ellipse(pond[0], pond[1], pond[2], pond[3], 0.3, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 4;
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.ellipse(pond[0] - 90 + i * 46, pond[1] - 30 + (i % 3) * 34, 34, 9, 0.3, 0.2, Math.PI * 1.25);
    g.stroke();
  }
  // Ground speckle.
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.06)' : 'rgba(255,255,255,.05)';
    g.fillRect(rnd() * WORLD_W, rnd() * WORLD_H, 5, 5);
  }

  // Kerbs: alternating segments just outside the asphalt.
  const sm = track.samples;
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (let i = 0; i < sm.length; i += 2) {
    const a = sm[i], b = sm[(i + 2) % sm.length];
    g.strokeStyle = (Math.floor(i / 4) % 2 === 0) ? th.kerbA : th.kerbB;
    g.lineWidth = track.width + 34;
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
  }
  // Asphalt with a darker shoulder and a worn centre.
  tracePath(g, track);
  g.strokeStyle = th.asphaltEdge; g.lineWidth = track.width + 8; g.stroke();
  tracePath(g, track);
  g.strokeStyle = th.asphalt; g.lineWidth = track.width; g.stroke();
  tracePath(g, track);
  g.strokeStyle = 'rgba(255,255,255,.045)'; g.lineWidth = track.width * 0.62; g.stroke();
  // Tyre-polished racing line.
  tracePath(g, track, 6);
  g.strokeStyle = 'rgba(0,0,0,.10)'; g.lineWidth = 52; g.stroke();
  // Edge lines and centre dashes.
  for (const lat of [-track.width / 2 + 9, track.width / 2 - 9]) {
    tracePath(g, track, lat);
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 5; g.stroke();
  }
  g.setLineDash([30, 38]);
  tracePath(g, track);
  g.strokeStyle = 'rgba(255,217,77,.55)'; g.lineWidth = 5; g.stroke();
  g.setLineDash([]);
  // Asphalt speckle.
  for (let i = 0; i < 1500; i++) {
    const p = pointAt(track, rnd() * track.length, (rnd() * 2 - 1) * (track.width / 2 - 8));
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.13)' : 'rgba(255,255,255,.07)';
    g.fillRect(p.x, p.y, 4, 4);
  }

  // Start / finish checker band + grid slots.
  const start = pointAt(track, 0, 0);
  g.save();
  g.translate(start.x, start.y);
  g.rotate(start.angle);
  const sq = 21, rows = Math.floor(track.width / sq);
  for (let r = 0; r < rows; r++) {
    for (let colI = 0; colI < 2; colI++) {
      g.fillStyle = (r + colI) % 2 ? '#16181c' : '#f4f1e6';
      g.fillRect(colI * sq - sq, -track.width / 2 + r * sq, sq, sq);
    }
  }
  g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 4;
  for (let slot = 0; slot < 8; slot++) {
    const row = Math.floor(slot / 2), colI = slot % 2;
    g.strokeRect(-70 - row * 78 - 30, (colI === 0 ? -42 : 42) - 24, 60, 48);
  }
  g.restore();

  // Boost pads (chevrons) painted on the asphalt.
  for (const f of track.def.boostAt) {
    const p = pointAt(track, f * track.length, 0);
    g.save();
    g.translate(p.x, p.y); g.rotate(p.angle);
    g.fillStyle = 'rgba(30,120,220,.85)';
    g.beginPath(); g.roundRect(-52, -46, 104, 92, 14); g.fill();
    g.strokeStyle = '#bfe3ff'; g.lineWidth = 5;
    for (let i = -1; i <= 1; i++) {
      g.beginPath();
      g.moveTo(i * 30 - 14, -30); g.lineTo(i * 30 + 14, 0); g.lineTo(i * 30 - 14, 30);
      g.stroke();
    }
    g.restore();
  }

  // Grandstand + banners near the start.
  const gs = pointAt(track, -140, track.width / 2 + 120);
  g.save();
  g.translate(gs.x, gs.y); g.rotate(gs.angle + (Math.cos(gs.angle) < 0 ? Math.PI : 0));
  g.fillStyle = 'rgba(0,0,0,.22)';
  g.beginPath(); g.roundRect(-150, -52, 320, 118, 12); g.fill();
  g.fillStyle = '#e8e2d2';
  g.beginPath(); g.roundRect(-158, -62, 320, 118, 12); g.fill();
  const crowd = ['#e84a4a', '#ffd94d', '#12b5a5', '#7b5cd6', '#f2992e', '#3e8fe0'];
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 34; i++) {
      g.fillStyle = crowd[(i + r * 3) % crowd.length];
      g.beginPath(); g.arc(-138 + i * 8.6, -38 + r * 22, 4.4, 0, Math.PI * 2); g.fill();
    }
  }
  g.fillStyle = '#123524';
  g.font = 'bold 25px "Trebuchet MS", sans-serif';
  g.textAlign = 'center';
  g.fillText(track.def.name.toUpperCase(), 2, 46);
  g.restore();

  // Decorations.
  for (const d of decorations) drawDecoration(g, d, th);
  // Tyre stacks on corner outsides.
  for (let i = 0; i < sm.length; i += 9) {
    const p = sm[i];
    if (p.curv < 0.16) continue;
    const side = 1;
    const x = p.x + p.nx * side * (track.width / 2 + 42);
    const y = p.y + p.ny * side * (track.width / 2 + 42);
    for (let tI = 0; tI < 3; tI++) {
      g.fillStyle = tI % 2 ? '#f4f1e6' : '#d83a34';
      g.beginPath(); g.arc(x, y - tI * 7, 17 - tI * 2, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#2c3036';
      g.beginPath(); g.arc(x, y - tI * 7, 7, 0, Math.PI * 2); g.fill();
    }
  }
  return c;
}

function drawDecoration(g, d, th) {
  g.save();
  g.translate(d.x, d.y);
  if (d.kind === 'tree') {
    g.fillStyle = 'rgba(0,0,0,.20)';
    g.beginPath(); g.ellipse(9, 12, d.size * 0.95, d.size * 0.6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = th.trunk;
    g.fillRect(-4, -2, 8, 16);
    for (let i = 0; i < 5; i++) {
      const a = d.seed + i * 1.26;
      g.fillStyle = i % 2 ? th.tree : th.treeHi;
      g.beginPath();
      g.arc(Math.cos(a) * d.size * 0.42, Math.sin(a) * d.size * 0.42 - 8, d.size * (0.55 + (i % 3) * 0.13), 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,.14)';
    g.beginPath(); g.arc(-d.size * 0.3, -d.size * 0.55, d.size * 0.34, 0, Math.PI * 2); g.fill();
  } else if (d.kind === 'bush') {
    g.fillStyle = 'rgba(0,0,0,.16)';
    g.beginPath(); g.ellipse(5, 8, d.size * 0.8, d.size * 0.45, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = th.treeHi;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.arc((i - 1.5) * d.size * 0.36, (i % 2) * -6, d.size * 0.42, 0, Math.PI * 2);
      g.fill();
    }
  } else if (d.kind === 'flowers') {
    for (let i = 0; i < 9; i++) {
      const a = d.seed * 3 + i * 2.4, r = d.size * (0.3 + (i % 4) * 0.22);
      g.fillStyle = th.flower[i % th.flower.length];
      g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r * 0.7, 4.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff7cc';
      g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r * 0.7, 1.7, 0, Math.PI * 2); g.fill();
    }
  } else {
    g.fillStyle = 'rgba(0,0,0,.18)';
    g.beginPath(); g.ellipse(6, 9, d.size * 0.75, d.size * 0.42, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#9aa0a3';
    g.beginPath();
    g.moveTo(-d.size * 0.7, d.size * 0.35);
    g.lineTo(-d.size * 0.35, -d.size * 0.5);
    g.lineTo(d.size * 0.3, -d.size * 0.62);
    g.lineTo(d.size * 0.75, d.size * 0.3);
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.25)';
    g.beginPath();
    g.moveTo(-d.size * 0.35, -d.size * 0.5);
    g.lineTo(d.size * 0.3, -d.size * 0.62);
    g.lineTo(d.size * 0.1, -d.size * 0.05);
    g.closePath(); g.fill();
  }
  g.restore();
}

// ---------- drawing ----------
function roundRectPath(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawKart(c, kart, t) {
  c.save();
  c.translate(kart.x, kart.y);
  // Shadow
  c.fillStyle = 'rgba(0,0,0,.30)';
  c.beginPath(); c.ellipse(4, 8, 34, 22, kart.angle, 0, Math.PI * 2); c.fill();
  c.rotate(kart.angle);
  const wobble = kart.offTrack && Math.hypot(kart.vx, kart.vy) > 120 ? Math.sin(t * 42 + kart.idx) * 1.6 : 0;
  c.translate(0, wobble);
  // Wheels
  const wheel = (x, y, steer) => {
    c.save(); c.translate(x, y); c.rotate(steer || 0);
    c.fillStyle = '#191b1f';
    roundRectPath(c, -11, -6, 22, 12, 5); c.fill();
    c.fillStyle = '#c8ccd2';
    c.beginPath(); c.arc(0, 0, 4.4, 0, Math.PI * 2); c.fill();
    c.restore();
  };
  wheel(20, -21, kart.steerVis * 0.42);
  wheel(20, 21, kart.steerVis * 0.42);
  wheel(-20, -22, 0);
  wheel(-20, 22, 0);
  // Body: nose, side pods, seat
  c.fillStyle = kart.dark;
  roundRectPath(c, -30, -19, 62, 38, 13); c.fill();
  c.fillStyle = kart.color;
  roundRectPath(c, -28, -17, 60, 34, 12); c.fill();
  c.beginPath();
  c.moveTo(34, 0); c.lineTo(14, -13); c.lineTo(14, 13); c.closePath();
  c.fillStyle = kart.color; c.fill();
  c.fillStyle = 'rgba(255,255,255,.85)';
  c.beginPath();
  c.moveTo(33, 0); c.lineTo(17, -6); c.lineTo(17, 6); c.closePath(); c.fill();
  c.fillStyle = kart.dark;
  roundRectPath(c, -16, -20, 26, 9, 4); c.fill();
  roundRectPath(c, -16, 11, 26, 9, 4); c.fill();
  // Spoiler
  c.fillStyle = kart.dark;
  roundRectPath(c, -36, -23, 10, 46, 4); c.fill();
  c.fillStyle = 'rgba(255,255,255,.9)';
  c.font = 'bold 13px "Trebuchet MS", sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.save(); c.translate(-31, 0); c.rotate(-Math.PI / 2);
  c.fillText(String(kart.idx + 1), 0, 0); c.restore();
  // Driver: suit, helmet, visor, arms to the wheel
  c.fillStyle = kart.dark;
  c.beginPath(); c.ellipse(-4, 0, 15, 13, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = kart.dark; c.lineWidth = 6; c.lineCap = 'round';
  c.beginPath(); c.moveTo(2, -10); c.lineTo(13, -7); c.stroke();
  c.beginPath(); c.moveTo(2, 10); c.lineTo(13, 7); c.stroke();
  c.strokeStyle = '#22252b'; c.lineWidth = 4;
  c.beginPath(); c.arc(15, 0, 8, -1.2, 1.2); c.stroke();
  const helmetGrad = c.createRadialGradient(-8, -6, 2, -4, 0, 14);
  helmetGrad.addColorStop(0, '#ffffff');
  helmetGrad.addColorStop(0.35, kart.helmet);
  helmetGrad.addColorStop(1, kart.dark);
  c.fillStyle = helmetGrad;
  c.beginPath(); c.arc(-4, 0, 12.5, 0, Math.PI * 2); c.fill();
  c.fillStyle = kart.color;
  c.beginPath(); c.arc(-4, 0, 12.5, -0.5, 0.5); c.lineTo(-4, 0); c.closePath(); c.fill();
  c.fillStyle = '#1c2733';
  roundRectPath(c, 3, -7, 7, 14, 3); c.fill();
  c.fillStyle = 'rgba(255,255,255,.75)';
  c.fillRect(5, -5, 2.4, 6);
  c.restore();

  // Bubble shield / comet aura
  if (kart.shieldT > 0 || kart.cometT > 0) {
    c.save();
    c.translate(kart.x, kart.y);
    const pulse = 1 + Math.sin(t * 6 + kart.idx) * 0.05;
    c.strokeStyle = kart.cometT > 0 ? 'rgba(255,217,77,.95)' : 'rgba(120,205,255,.9)';
    c.fillStyle = kart.cometT > 0 ? 'rgba(255,217,77,.16)' : 'rgba(120,205,255,.15)';
    c.lineWidth = 3.5;
    c.beginPath(); c.arc(0, 0, 44 * pulse, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.8)';
    c.beginPath(); c.arc(-18, -22, 6, 0, Math.PI * 2); c.fill();
    c.restore();
  }
  // Name plate (AI) / marker (player)
  c.save();
  c.translate(kart.x, kart.y);
  if (kart.isPlayer) {
    const bob = Math.sin(t * 5) * 3;
    c.fillStyle = '#ffd94d';
    c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -52 + bob); c.lineTo(-11, -68 + bob); c.lineTo(11, -68 + bob);
    c.closePath(); c.fill(); c.stroke();
  } else {
    c.font = 'bold 14px "Trebuchet MS", sans-serif';
    c.textAlign = 'center';
    const w = c.measureText(kart.name).width + 14;
    c.fillStyle = 'rgba(10,18,14,.62)';
    roundRectPath(c, -w / 2, -58, w, 20, 9); c.fill();
    c.fillStyle = '#fff';
    c.fillText(kart.name, 0, -43);
  }
  c.restore();
}

function drawPickups(c, t) {
  for (const box of G.boxes) {
    if (!box.active) continue;
    const bobY = Math.sin(t * 3 + box.bob) * 4;
    c.save();
    c.translate(box.x, box.y + bobY);
    c.rotate(Math.sin(t * 2 + box.bob) * 0.14);
    c.fillStyle = 'rgba(0,0,0,.25)';
    c.beginPath(); c.ellipse(0, 20 - bobY, 20, 7, 0, 0, Math.PI * 2); c.fill();
    const grad = c.createLinearGradient(-20, -20, 20, 20);
    grad.addColorStop(0, '#ffe9a8'); grad.addColorStop(0.5, '#ffb52e'); grad.addColorStop(1, '#e2703a');
    c.fillStyle = grad;
    roundRectPath(c, -20, -20, 40, 40, 9); c.fill();
    c.strokeStyle = '#fff3cf'; c.lineWidth = 3; c.stroke();
    c.fillStyle = '#7a3c08';
    c.font = 'bold 27px "Trebuchet MS", sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('?', 0, 1);
    c.restore();
  }
  for (const coin of G.coins) {
    if (coin.taken) continue;
    const squish = Math.abs(Math.cos(t * 3.4 + coin.x * 0.02));
    c.save();
    c.translate(coin.x, coin.y);
    c.scale(0.35 + squish * 0.65, 1);
    c.fillStyle = '#ffd94d';
    c.strokeStyle = '#b8860b'; c.lineWidth = 3;
    c.beginPath(); c.arc(0, 0, 13, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#fff3b0';
    c.font = 'bold 15px "Trebuchet MS", sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('★', 0, 1);
    c.restore();
  }
  for (const s of G.slicks) {
    c.save();
    c.translate(s.x, s.y);
    const grad = c.createRadialGradient(-6, -6, 3, 0, 0, 30);
    grad.addColorStop(0, 'rgba(220,245,255,.95)');
    grad.addColorStop(0.6, 'rgba(140,205,235,.8)');
    grad.addColorStop(1, 'rgba(90,160,210,.55)');
    c.fillStyle = grad;
    c.beginPath();
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const r = 27 + Math.sin(a * 3 + s.x) * 5;
      const x = Math.cos(a) * r, y = Math.sin(a) * r * 0.78;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,.9)';
    c.beginPath(); c.arc(-9, -8, 5, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(11, 4, 3.4, 0, Math.PI * 2); c.fill();
    c.restore();
  }
}

function drawParticles(c) {
  for (const p of G.particles) {
    const f = 1 - p.t / p.life;
    c.save();
    c.globalAlpha = clamp(f, 0, 1) * (p.smoke ? 0.5 : 0.95);
    c.fillStyle = p.color;
    if (p.confetti) {
      c.translate(p.x, p.y);
      c.rotate(p.t * 7 + p.x);
      c.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    } else {
      c.beginPath();
      c.arc(p.x, p.y, p.size * (p.smoke ? (1.6 - f * 0.6) : f), 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
}

function drawScene(t) {
  const p = player();
  // Camera follows with velocity lookahead; menu shows the whole circuit.
  let targetZoom = 1, tx = p.x + p.vx * 0.34, ty = p.y + p.vy * 0.34;
  if (G.state === 'menu') { targetZoom = Math.min(VIEW_W / WORLD_W, VIEW_H / WORLD_H) * 1.02; tx = WORLD_W / 2; ty = WORLD_H / 2; }
  if (shot === 'cover') { targetZoom = 0.62; tx = p.x + 260; ty = p.y - 130; }
  const ease = shot ? 1 : 0.09;
  G.camX += (tx - G.camX) * ease;
  G.camY += (ty - G.camY) * ease;
  G.camZoom += (targetZoom - G.camZoom) * (shot ? 1 : 0.05);
  const halfW = VIEW_W / 2 / G.camZoom, halfH = VIEW_H / 2 / G.camZoom;
  const camX = clamp(G.camX, halfW - 60, WORLD_W - halfW + 60);
  const camY = clamp(G.camY, halfH - 60, WORLD_H - halfH + 60);
  const shakeX = G.shake > 0 ? (Math.random() - 0.5) * G.shake : 0;
  const shakeY = G.shake > 0 ? (Math.random() - 0.5) * G.shake : 0;

  ctx.fillStyle = G.track.def.theme.grassB;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.save();
  ctx.translate(VIEW_W / 2 + shakeX, VIEW_H / 2 + shakeY);
  ctx.scale(G.camZoom, G.camZoom);
  ctx.translate(-camX, -camY);
  ctx.drawImage(G.worldCanvas, 0, 0);
  drawPickups(ctx, t);
  const sorted = [...G.karts].sort((a, b) => a.y - b.y);
  for (const kart of sorted) drawKart(ctx, kart, t);
  drawParticles(ctx);
  ctx.restore();
  // Soft vignette.
  const vg = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.52, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,.28)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

function panel(x, y, w, h, alpha = 0.72) {
  ctx.fillStyle = `rgba(9,20,15,${alpha})`;
  roundRectPath(ctx, x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.22)';
  ctx.lineWidth = 1.5; ctx.stroke();
}
function text(str, x, y, size, color = '#fff', align = 'left', weight = 'bold') {
  ctx.font = `${weight} ${size}px "Trebuchet MS", "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function drawHUD(t) {
  const p = player();
  // Position + lap, top left.
  panel(18, 16, 238, 104);
  text(ordinal(p.place), 36, 82, 56, p.place === 1 ? '#ffd94d' : '#fff');
  text(`of ${G.karts.length}`, 132, 82, 20, 'rgba(255,255,255,.75)');
  text(`LAP ${Math.min(p.lap, G.lapsTotal)} / ${G.lapsTotal}`, 36, 108, 19, '#9fe8d8');
  // Times, top centre.
  panel(VIEW_W / 2 - 190, 16, 380, 76);
  text(fmtTime(G.raceTime), VIEW_W / 2, 56, 36, '#fff', 'center');
  const curLap = p.finished ? p.lapTimes[p.lapTimes.length - 1] : G.raceTime - p.lapStart;
  text(`LAP ${fmtTime(curLap)}    BEST ${fmtTime(p.bestLap)}`, VIEW_W / 2, 82, 16, 'rgba(255,255,255,.8)', 'center');
  // Item slot, top right.
  panel(VIEW_W - 196, 16, 178, 104);
  text('ITEM', VIEW_W - 107, 42, 15, 'rgba(255,255,255,.7)', 'center');
  if (p.itemRoulette > 0) {
    const icons = Object.values(ITEMS);
    const it = icons[Math.floor(t * 14) % icons.length];
    text(it.icon, VIEW_W - 107, 96, 44, '#fff', 'center');
  } else if (p.item) {
    text(ITEMS[p.item].icon, VIEW_W - 107, 92, 42, '#fff', 'center');
    text(ITEMS[p.item].label, VIEW_W - 107, 112, 14, ITEMS[p.item].color, 'center');
  } else {
    text('—', VIEW_W - 107, 92, 34, 'rgba(255,255,255,.4)', 'center');
    text('grab a ? box', VIEW_W - 107, 112, 14, 'rgba(255,255,255,.6)', 'center');
  }
  // Leaderboard, left.
  const sorted = updatePlaces();
  panel(18, 134, 196, 26 + sorted.length * 25);
  sorted.forEach((k, i) => {
    const y = 162 + i * 25;
    ctx.fillStyle = k.color;
    roundRectPath(ctx, 30, y - 13, 16, 16, 4); ctx.fill();
    text(`${i + 1}. ${k.name}`, 54, y, 16, k.isPlayer ? '#ffd94d' : '#fff');
    if (k.finished) text('🏁', 196, y, 14, '#fff', 'right');
    else if (i > 0) {
      const gapM = Math.round((sorted[0].totalS - k.totalS) / 26);
      text(gapM > 0 ? `-${gapM}m` : '', 200, y, 13, 'rgba(255,255,255,.65)', 'right');
    }
  });
  // Speedometer + coins, bottom left.
  const speed = Math.hypot(p.vx, p.vy);
  panel(18, VIEW_H - 132, 226, 114);
  const kmh = Math.round(speed * 0.32);
  text(String(kmh), 40, VIEW_H - 50, 48, p.boostT > 0 ? '#ffb52e' : '#fff');
  text('km/h', 138, VIEW_H - 50, 18, 'rgba(255,255,255,.75)');
  ctx.fillStyle = 'rgba(255,255,255,.18)';
  roundRectPath(ctx, 40, VIEW_H - 38, 182, 10, 5); ctx.fill();
  ctx.fillStyle = p.boostT > 0 ? '#ffb52e' : '#12b5a5';
  roundRectPath(ctx, 40, VIEW_H - 38, 182 * clamp(speed / 640, 0, 1), 10, 5); ctx.fill();
  text(`★ ${p.coins} coins`, 40, VIEW_H - 104, 17, '#ffe08a');
  if (p.driftT > 0.15) {
    text(p.driftT > 1.6 ? 'DRIFT MAX!' : p.driftT > 0.75 ? 'DRIFT READY' : 'drifting…',
      150, VIEW_H - 104, 15, p.driftT > 0.75 ? '#c792ff' : 'rgba(255,255,255,.7)');
  }
  drawMinimap();
  drawTouchButtons();
  // Banner / toast / wrong way.
  if (G.bannerT > 0) {
    ctx.save();
    ctx.globalAlpha = clamp(G.bannerT, 0, 1);
    text(G.banner, VIEW_W / 2, 196, 58, '#ffd94d', 'center');
    ctx.restore();
  }
  if (G.toastT > 0) {
    ctx.save();
    ctx.globalAlpha = clamp(G.toastT, 0, 1);
    const w = ctx.measureText(G.toast).width;
    panel(VIEW_W / 2 - 190, VIEW_H - 96, 380, 44, 0.66);
    text(G.toast, VIEW_W / 2, VIEW_H - 67, 20, '#fff', 'center');
    ctx.restore();
  }
  if (p.wrongWay && G.state === 'race') {
    if (Math.floor(t * 2.4) % 2 === 0) text('⚠ WRONG WAY!', VIEW_W / 2, 262, 40, '#ff6b5e', 'center');
  }
  if (p.offTrack && G.state === 'race' && speed > 60) {
    text('off track — grass is slow!', VIEW_W / 2, VIEW_H - 116, 16, 'rgba(255,255,255,.85)', 'center');
  }
}

function drawMinimap() {
  const w = 252, h = 178, x = VIEW_W - w - 18, y = VIEW_H - h - 18;
  panel(x, y, w, h, 0.62);
  const sx = (w - 28) / WORLD_W, sy = (h - 28) / WORLD_H;
  const s = Math.min(sx, sy);
  const ox = x + (w - WORLD_W * s) / 2, oy = y + (h - WORLD_H * s) / 2;
  ctx.beginPath();
  G.track.samples.forEach((p, i) => {
    const px = ox + p.x * s, py = oy + p.y * s;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,255,255,.9)';
  ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.strokeStyle = '#3c4148';
  ctx.lineWidth = 4; ctx.stroke();
  for (const k of G.karts) {
    ctx.fillStyle = k.color;
    ctx.strokeStyle = k.isPlayer ? '#ffd94d' : 'rgba(0,0,0,.5)';
    ctx.lineWidth = k.isPlayer ? 3 : 1.5;
    ctx.beginPath();
    ctx.arc(ox + k.x * s, oy + k.y * s, k.isPlayer ? 7 : 5.4, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
}

const TOUCH_BTNS = [
  { id: 'left', label: '◀', x: 34, y: VIEW_H - 252, r: 44 },
  { id: 'right', label: '▶', x: 140, y: VIEW_H - 252, r: 44 },
  { id: 'brake', label: '▼', x: VIEW_W - 330, y: VIEW_H - 252, r: 44 },
  { id: 'gas', label: '▲', x: VIEW_W - 224, y: VIEW_H - 252, r: 44 },
  { id: 'item', label: '★', x: VIEW_W - 118, y: VIEW_H - 252, r: 44 },
];
function drawTouchButtons() {
  if (!G.showTouch) return;
  for (const b of TOUCH_BTNS) {
    ctx.save();
    ctx.globalAlpha = G.touch[b.id] ? 0.85 : 0.45;
    ctx.fillStyle = '#0c1f16';
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    text(b.label, b.x, b.y + 11, 30, '#fff', 'center');
    ctx.restore();
  }
}

function drawCountdown() {
  const n = Math.ceil(G.countdown - 0.6);
  panel(VIEW_W / 2 - 190, 118, 380, 178, 0.66);
  for (let i = 0; i < 3; i++) {
    const lit = G.countdown <= 3.6 - i * 1.0;
    ctx.fillStyle = lit ? (n <= 0 ? '#37d67a' : '#e84a4a') : 'rgba(255,255,255,.22)';
    ctx.beginPath();
    ctx.arc(VIEW_W / 2 - 80 + i * 80, 172, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 3; ctx.stroke();
  }
  text(n > 0 ? String(n) : 'GO!', VIEW_W / 2, 252, 52, n > 0 ? '#fff' : '#37d67a', 'center');
  text('hold ▲ / W — release on GO for a clean start', VIEW_W / 2, 282, 15, 'rgba(255,255,255,.85)', 'center');
}

function drawMenu(t) {
  // Dim the circuit overview behind the menu card.
  ctx.fillStyle = 'rgba(6,18,12,.42)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(190, 54, 900, 692, 0.82);
  // Chequered ribbon.
  for (let i = 0; i < 30; i++) {
    for (let r = 0; r < 2; r++) {
      ctx.fillStyle = (i + r) % 2 ? '#16181c' : '#f4f1e6';
      ctx.fillRect(214 + i * 28.4, 78 + r * 15, 28.4, 15);
    }
  }
  text('BRAMBLE BAY', VIEW_W / 2, 182, 74, '#ffd94d', 'center');
  text('K A R T   G P', VIEW_W / 2, 238, 52, '#fff', 'center');
  text('Eight karts. Two circuits. One very slippery soap slick.', VIEW_W / 2, 274, 19, 'rgba(255,255,255,.85)', 'center', 'normal');

  // Track cards.
  TRACKS.forEach((def, i) => {
    const x = 250 + i * 410, y = 300, w = 370, h = 168;
    const sel = G.trackIdx === i;
    ctx.fillStyle = sel ? 'rgba(18,181,165,.24)' : 'rgba(255,255,255,.07)';
    roundRectPath(ctx, x, y, w, h, 16); ctx.fill();
    ctx.strokeStyle = sel ? '#12b5a5' : 'rgba(255,255,255,.3)';
    ctx.lineWidth = sel ? 4 : 2; ctx.stroke();
    // Mini outline.
    const tr = buildTrack(def);
    const s = Math.min((w - 50) / WORLD_W, 92 / WORLD_H);
    const ox = x + (w - WORLD_W * s) / 2, oy = y + 14;
    ctx.beginPath();
    tr.samples.forEach((p, j) => {
      const px = ox + p.x * s, py = oy + p.y * s;
      if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.strokeStyle = def.theme.kerbA; ctx.lineWidth = 9; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = '#f4f1e6'; ctx.lineWidth = 5; ctx.stroke();
    text(def.name, x + w / 2, y + 138, 21, '#fff', 'center');
    text(def.tag, x + w / 2, y + 160, 13.5, 'rgba(255,255,255,.75)', 'center', 'normal');
  });

  // Options row.
  text(`Difficulty:  ◀ ${DIFFS[G.diffIdx].name} ▶`, 400, 516, 21, '#fff', 'center');
  text(`Laps:  ◀ ${G.lapsTotal} ▶`, 880, 516, 21, '#fff', 'center');
  text('click a circuit · ←/→ difficulty · ↑/↓ laps', VIEW_W / 2, 544, 14.5, 'rgba(255,255,255,.65)', 'center', 'normal');

  // Start button.
  const pulse = 1 + Math.sin(t * 4) * 0.02;
  ctx.save();
  ctx.translate(VIEW_W / 2, 606);
  ctx.scale(pulse, pulse);
  const grad = ctx.createLinearGradient(0, -34, 0, 34);
  grad.addColorStop(0, '#ffb52e'); grad.addColorStop(1, '#e2703a');
  ctx.fillStyle = grad;
  roundRectPath(ctx, -190, -36, 380, 72, 18); ctx.fill();
  ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 3; ctx.stroke();
  text('🏁  START RACE', 0, 13, 34, '#3a1e04', 'center');
  ctx.restore();

  text('W/▲ drive · S/▼ brake · A D / ◀ ▶ steer · SHIFT drift (release for boost)', VIEW_W / 2, 682, 17, 'rgba(255,255,255,.92)', 'center');
  text('SPACE use item · P pause · R restart · M mute · touch buttons on tap', VIEW_W / 2, 708, 16, 'rgba(255,255,255,.75)', 'center');
}

function drawResults() {
  const sorted = updatePlaces();
  const p = player();
  ctx.fillStyle = 'rgba(6,18,12,.45)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(330, 92, 620, 616, 0.88);
  for (let i = 0; i < 21; i++) {
    for (let r = 0; r < 2; r++) {
      ctx.fillStyle = (i + r) % 2 ? '#16181c' : '#f4f1e6';
      ctx.fillRect(356 + i * 27.2, 116 + r * 14, 27.2, 14);
    }
  }
  text(p.place === 1 ? '🏆 YOU WIN!' : `YOU FINISHED ${ordinal(p.place).toUpperCase()}`,
    VIEW_W / 2, 206, 46, p.place === 1 ? '#ffd94d' : '#fff', 'center');
  text(`${G.track.def.name} · ${G.lapsTotal} laps · best lap ${fmtTime(p.bestLap)} · ★ ${p.coins} coins`,
    VIEW_W / 2, 238, 17, 'rgba(255,255,255,.85)', 'center', 'normal');
  sorted.forEach((k, i) => {
    const y = 292 + i * 42;
    if (k.isPlayer) {
      ctx.fillStyle = 'rgba(255,217,77,.20)';
      roundRectPath(ctx, 366, y - 28, 548, 38, 10); ctx.fill();
    }
    text(`${i + 1}.`, 404, y, 22, i === 0 ? '#ffd94d' : '#fff', 'right');
    ctx.fillStyle = k.color;
    roundRectPath(ctx, 420, y - 19, 26, 22, 6); ctx.fill();
    text(k.name, 458, y, 22, k.isPlayer ? '#ffd94d' : '#fff');
    const when = k.finished ? fmtTime(k.finishTime)
      : `+${Math.max(1, Math.round((G.lapsTotal * G.track.length - k.totalS) / 380))}s est.`;
    text(when, 884, y, 20, 'rgba(255,255,255,.9)', 'right');
    text(`best ${fmtTime(k.bestLap)}`, 884, y + 0, 20, 'rgba(0,0,0,0)', 'right');
  });
  text('ENTER / click — race again        ESC — back to menu', VIEW_W / 2, 672, 18, 'rgba(255,255,255,.9)', 'center');
}

function drawPaused() {
  ctx.fillStyle = 'rgba(6,18,12,.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(VIEW_W / 2 - 260, 250, 520, 290, 0.9);
  text('PAUSED', VIEW_W / 2, 340, 52, '#fff', 'center');
  text('P / ESC — resume', VIEW_W / 2, 396, 20, 'rgba(255,255,255,.9)', 'center');
  text('R — restart race', VIEW_W / 2, 432, 20, 'rgba(255,255,255,.9)', 'center');
  text('Q — quit to menu', VIEW_W / 2, 468, 20, 'rgba(255,255,255,.9)', 'center');
  text(G.muted ? 'M — sound on' : 'M — mute', VIEW_W / 2, 504, 20, 'rgba(255,255,255,.9)', 'center');
}

// ---------- input ----------
const KEYMAP = {
  ArrowUp: 'arrowup', ArrowDown: 'arrowdown', ArrowLeft: 'arrowleft', ArrowRight: 'arrowright',
  KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', ShiftLeft: 'shift', ShiftRight: 'shift',
};
window.addEventListener('keydown', (e) => {
  sound.unlock();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  const mapped = KEYMAP[e.code];
  if (mapped) G.keys[mapped] = true;
  if (e.repeat) return;
  if (e.code === 'Space' || e.code === 'KeyE') {
    if (G.state === 'race') useItem(player());
    else if (G.state === 'menu') startCountdown();
  }
  if (e.code === 'Enter') {
    if (G.state === 'menu' || G.state === 'finished') startCountdown();
  }
  if (e.code === 'KeyM') {
    G.muted = !G.muted;
    sound.setMuted(G.muted);
    toast(G.muted ? 'Sound off' : 'Sound on');
  }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (G.state === 'race' || G.state === 'countdown') { G.prevState = G.state; G.state = 'paused'; }
    else if (G.state === 'paused') G.state = G.prevState || 'race';
    else if (G.state === 'finished' && e.code === 'Escape') { G.state = 'menu'; resetRace(); }
  }
  if (e.code === 'KeyR' && G.state !== 'menu') startCountdown();
  if (e.code === 'KeyQ' && G.state === 'paused') { G.state = 'menu'; resetRace(); }
  if (G.state === 'menu') {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') G.diffIdx = (G.diffIdx + DIFFS.length - 1) % DIFFS.length;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') G.diffIdx = (G.diffIdx + 1) % DIFFS.length;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') G.lapsTotal = G.lapsTotal >= 5 ? 1 : G.lapsTotal + 1;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') G.lapsTotal = G.lapsTotal <= 1 ? 5 : G.lapsTotal - 1;
    if (e.code === 'Digit1') setupTrack(0), resetRace();
    if (e.code === 'Digit2') setupTrack(1), resetRace();
    if (e.code === 'Tab') { e.preventDefault(); setupTrack(1 - G.trackIdx); resetRace(); }
  }
});
window.addEventListener('keyup', (e) => {
  const mapped = KEYMAP[e.code];
  if (mapped) G.keys[mapped] = false;
});
window.addEventListener('blur', () => { G.keys = {}; G.touch = {}; });

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) / r.width * VIEW_W,
    y: (e.clientY - r.top) / r.height * VIEW_H,
  };
}
canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  const pos = canvasPos(e);
  if (e.pointerType === 'touch') G.showTouch = true;
  if (G.state === 'menu') {
    TRACKS.forEach((def, i) => {
      const x = 250 + i * 410, y = 300;
      if (pos.x > x && pos.x < x + 370 && pos.y > y && pos.y < y + 168) {
        setupTrack(i); resetRace(); sound.pickup();
      }
    });
    if (Math.abs(pos.x - VIEW_W / 2) < 195 && Math.abs(pos.y - 606) < 42) startCountdown();
    if (Math.abs(pos.y - 516) < 26 && pos.x > 240 && pos.x < 560) {
      G.diffIdx = (G.diffIdx + (pos.x < 400 ? DIFFS.length - 1 : 1)) % DIFFS.length;
    }
    if (Math.abs(pos.y - 516) < 26 && pos.x > 760 && pos.x < 1000) {
      G.lapsTotal = clamp(G.lapsTotal + (pos.x < 880 ? -1 : 1), 1, 5);
    }
    return;
  }
  if (G.state === 'finished') { startCountdown(); return; }
  if (G.state === 'paused') { G.state = G.prevState || 'race'; return; }
  for (const b of TOUCH_BTNS) {
    if (Math.hypot(pos.x - b.x, pos.y - b.y) < b.r + 14) {
      G.showTouch = true;
      if (b.id === 'item') { if (G.state === 'race') useItem(player()); }
      else G.touch[b.id] = true;
      canvas.setPointerCapture(e.pointerId);
    }
  }
});
function releasePointer(e) {
  const pos = canvasPos(e);
  for (const b of TOUCH_BTNS) {
    if (Math.hypot(pos.x - b.x, pos.y - b.y) < b.r + 30) G.touch[b.id] = false;
  }
}
canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', () => { G.touch = {}; });

// ---------- main loop ----------
let lastTs = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  const t = ts / 1000;
  let dt = Math.min(0.05, lastTs ? t - lastTs : 0.016);
  lastTs = t;
  G.menuT += dt;
  G.shake = Math.max(0, G.shake - dt * 26);
  G.bannerT = Math.max(0, G.bannerT - dt);
  G.toastT = Math.max(0, G.toastT - dt);

  if (shot) {
    stepParticles(dt);
  } else if (G.state === 'countdown') {
    G.countdown -= dt;
    const n = Math.ceil(G.countdown - 0.6);
    if (n !== G.lastBeep && n >= 0 && n <= 3) { G.lastBeep = n; sound.beep(n === 0); }
    for (const k of G.karts) k.steerVis = k.isPlayer
      ? ((G.keys.arrowleft || G.keys.a) ? -1 : 0) + ((G.keys.arrowright || G.keys.d) ? 1 : 0)
      : Math.sin(t * 2 + k.idx) * 0.3;
    if (G.countdown <= 0) {
      G.state = 'race';
      banner('GO!', 1.1);
      const p = player();
      if (G.keys.arrowup || G.keys.w || G.touch.gas) {
        p.boostT = 0.65;
        toast('Rocket start!');
      }
      for (const k of G.karts) k.lapStart = 0;
    }
  } else if (G.state === 'race') {
    // Sub-step so fast karts never tunnel through each other.
    const steps = 2;
    for (let i = 0; i < steps; i++) stepWorld(dt / steps);
  } else if (G.state === 'finished') {
    stepParticles(dt);
    // AI karts cruise on behind the results card.
    for (const k of G.karts) if (!k.isPlayer && !k.finished) stepKart(k, dt * 0.6);
    updatePlaces();
  } else if (G.state === 'menu') {
    stepParticles(dt);
  }

  const p = player();
  sound.engine(clamp(Math.hypot(p.vx, p.vy) / 620, 0, 1), G.state === 'race' || G.state === 'countdown');

  drawScene(t);
  if (G.state === 'menu') drawMenu(t);
  else {
    drawHUD(t);
    if (G.state === 'countdown') drawCountdown();
    if (G.state === 'paused') drawPaused();
    if (G.state === 'finished') drawResults();
    if (shot === 'cover') {
      panel(240, 126, 800, 128, 0.78);
      text('BRAMBLE BAY KART GP', VIEW_W / 2, 192, 56, '#ffd94d', 'center');
      text('drift · boost · soap-slick your rivals', VIEW_W / 2, 232, 22, '#fff', 'center');
    }
  }
}

// ---------- screenshot staging (?shot=cover|grid|race|finish) ----------
function placeKart(kart, s, lat, totalS) {
  const p = pointAt(G.track, s, lat);
  kart.x = p.x; kart.y = p.y; kart.angle = p.angle;
  kart.vx = Math.cos(p.angle) * 380; kart.vy = Math.sin(p.angle) * 380;
  kart.sampleIdx = p.index;
  kart.prevS = nearest(G.track, kart.x, kart.y, p.index).s;
  kart.totalS = totalS;
  kart.lap = Math.floor(totalS / G.track.length) + 1;
}
function stageShot(name) {
  const L = G.track.length;
  if (name === 'grid') {
    G.state = 'countdown';
    G.countdown = 2.45; G.lastBeep = 3;
    for (const k of G.karts) { k.vx = 0; k.vy = 0; }
    const p = player();
    G.camX = p.x + 120; G.camY = p.y - 40; G.camZoom = 1.06;
  } else if (name === 'cover' || name === 'race') {
    G.state = 'race';
    G.raceTime = name === 'cover' ? 6.8 : 25.1;
    const base = (name === 'cover' ? 0.055 : 0.315) * L;
    const lapBase = name === 'cover' ? 0 : L;
    const spots = [
      [0, -18], [95, 40], [150, -46], [-70, 44], [-130, -40], [215, 8], [-205, 6], [300, -30],
    ];
    G.karts.forEach((k, i) => {
      placeKart(k, base + spots[i][0], spots[i][1], lapBase + base + spots[i][0]);
      k.lapStart = name === 'cover' ? 0 : G.raceTime - 8.9;
      k.bestLap = name === 'cover' ? null : 16.8;
      k.coins = [6, 4, 5, 3, 4, 2, 3, 1][i];
    });
    const p = player();
    p.boostT = 1.4;
    p.item = name === 'cover' ? 'boost' : 'slick';
    G.karts[2].shieldT = 6;
    G.slicks.push({ x: p.x - Math.cos(p.angle) * 150 + 40, y: p.y - Math.sin(p.angle) * 150, owner: 3, age: 3 });
    banner(name === 'cover' ? '' : 'LAP 2 / 3', name === 'cover' ? 0 : 2.4);
    G.camX = p.x + p.vx * 0.34; G.camY = p.y + p.vy * 0.34; G.camZoom = 1;
    for (let i = 0; i < 26; i++) stepParticles(0.016);
    updatePlaces();
  } else if (name === 'finish') {
    G.state = 'race';
    G.raceTime = 52.4;
    const Ltot = G.lapsTotal * L;
    G.karts.forEach((k, i) => {
      const total = Ltot + (7 - i) * 160 - (i === 0 ? 0 : 420);
      placeKart(k, total % L, (i % 3 - 1) * 38, i === 0 ? Ltot + 60 : Ltot - 300 - i * 260);
      k.bestLap = 16.9 + i * 0.4;
      k.lapTimes = [17.8, 17.1, 17.5];
      k.coins = 9 - i;
      k.vx = 0; k.vy = 0;
    });
    const p = player();
    p.finished = true; p.finishTime = 52.4; p.lap = G.lapsTotal + 1;
    G.finishOrder = [p];
    updatePlaces();
    p.place = 1;
    G.state = 'finished';
    G.camX = p.x; G.camY = p.y; G.camZoom = 1;
    for (let i = 0; i < 120; i++) {
      G.particles.push({
        x: p.x + (Math.random() - 0.5) * 900, y: p.y - 200 + Math.random() * 420,
        vx: 0, vy: 40, life: 4, t: Math.random(), size: 5 + Math.random() * 5,
        color: ['#e84a4a', '#ffd94d', '#12b5a5', '#7b5cd6'][i % 4], confetti: true,
      });
    }
  }
  window.__shotReady = true;
}

// ---------- boot ----------
setupTrack(0);
resetRace();
G.state = 'menu';
if (shot) stageShot(shot);
requestAnimationFrame(frame);

window.__game = {
  state: () => G.state,
  player: () => {
    const p = player();
    return {
      x: p.x, y: p.y, angle: p.angle, speed: Math.hypot(p.vx, p.vy),
      lap: p.lap, place: p.place, totalS: p.totalS, item: p.item,
      coins: p.coins, finished: p.finished, offTrack: p.offTrack,
    };
  },
  karts: () => G.karts.map((k) => ({ name: k.name, place: k.place, lap: k.lap, totalS: Math.round(k.totalS) })),
  raceTime: () => G.raceTime,
  trackLength: () => G.track.length,
  start: () => startCountdown(),
  setKeys: (keys) => { G.keys = { ...keys }; },
  useItem: () => useItem(player()),
  giveItem: (item) => { player().item = item; },
  aim: (ahead = 240) => {
    const p = player();
    const t = pointAt(G.track, p.totalS + ahead, 0);
    return { x: t.x, y: t.y, curv: t.curv };
  },
  teleport: (frac) => {
    const p = player();
    placeKart(p, frac * G.track.length, 0, frac * G.track.length);
  },
};

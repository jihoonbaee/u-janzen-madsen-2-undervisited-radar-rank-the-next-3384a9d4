import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

type Game = {
  id: string; visits: number; avg_session_min: number;
  days_since_release: number; daily_visits: number[];
};

const HALF_PLATFORM = 3;
const HALF_GAME = 7;
const SHRINK_DAYS = 20;
const LEVEL_WINDOW = 7;
const SLOPE_CLIP = 0.5;
const SPIKE_RATIO = 4;
const SPIKE_AGE = 10;
const YOUNG_AGE = 7;
const SESSION_FLOOR = 25;
const SESSION_BONUS = 0.1;
const SESSION_BONUS_CAP = 12;

const MU = [-3.573673922490335, -0.029769563457281777];
const SD = [1.6708308798880203, 0.1209281107146617];
const W = [-6.227131101522083, 2.0132252067512404, 1.9865541472608192];

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) >> 1] : 0.5 * (s[(n >> 1) - 1] + s[n >> 1]);
}

function theilSen(ys: number[], lo = 0, hi = ys.length): number {
  const slopes: number[] = [];
  for (let i = lo; i < hi; i++) {
    for (let j = i + 1; j < hi; j++) slopes.push((ys[j] - ys[i]) / (j - i));
  }
  return slopes.length ? median(slopes) : 0;
}

function log1pAll(xs: number[]): number[] {
  const out = new Array(xs.length);
  for (let i = 0; i < xs.length; i++) out[i] = Math.log1p(xs[i]);
  return out;
}

function driftOf(games: Game[]): number {
  const slopes: number[] = [];
  for (const g of games) {
    if (g.visits >= 25000) slopes.push(theilSen(log1pAll(g.daily_visits)));
  }
  return median(slopes);
}

type Feat = { id: string; age: number; session: number; m: number; g: number };

function featuresOf(g: Game, d: number): Feat {
  const L = g.daily_visits.length;
  const pre = Math.max(0, L - g.days_since_release);
  const activeY = g.daily_visits.slice(pre);
  const y = log1pAll(activeY);
  const active = activeY.length;

  let rawG = theilSen(y);
  let gg = rawG;
  if (active < SHRINK_DAYS) gg = d + (gg - d) * (active / SHRINK_DAYS);
  gg = Math.max(-SLOPE_CLIP, Math.min(SLOPE_CLIP, gg));

  const lastIdx = y.length - 1;
  const nLevel = Math.min(LEVEL_WINDOW, y.length);
  const det: number[] = [];
  for (let k = 0; k < nLevel; k++) {
    const t = y.length - nLevel + k;
    det.push(y[t] + gg * (lastIdx - t));
  }
  let level = det.length ? median(det) : (y.length ? y[y.length - 1] : 0);

  if (activeY.length >= 3) {
    let peakIdx = 0;
    for (let i = 1; i < activeY.length; i++) if (activeY[i] > activeY[peakIdx]) peakIdx = i;
    const peak = activeY[peakIdx];
    const others: number[] = [];
    for (let i = 0; i < activeY.length; i++) if (i !== peakIdx) others.push(activeY[i]);
    const ratio = peak / Math.max(1, median(others));
    const page = lastIdx - peakIdx;
    const post = peakIdx + 1 < activeY.length ? theilSen(log1pAll(activeY), peakIdx + 1, activeY.length) : 0;
    if (ratio > SPIKE_RATIO && page <= SPIKE_AGE && page >= 2 && post < 0) {
      gg = Math.min(gg, Math.max(post, -SLOPE_CLIP));
      level = median(y.slice(-2));
    }
  }

  const rhoP = Math.pow(2, -1 / HALF_PLATFORM);
  const rhoG = Math.pow(2, -1 / HALF_GAME);
  let sp = 0, sg = 0, f = 0;
  for (let h = 1; h <= 30; h++) {
    sp += Math.pow(rhoP, h - 1);
    sg += Math.pow(rhoG, h - 1);
    const lr = level + d * sp + (gg - d) * sg;
    f += Math.max(0, Math.exp(lr) - 1);
  }
  const need = Math.max(1, 100000 - g.visits);
  const m = Math.log((1 + f) / (1 + need));
  return { id: g.id, age: g.days_since_release, session: g.avg_session_min, m, g: gg };
}

function score(f: Feat): number {
  const x1 = (f.m - MU[0]) / SD[0];
  const x2 = (f.g - MU[1]) / SD[1];
  let z = W[0] + W[1] * x1 + W[2] * x2;
  if (f.age <= YOUNG_AGE) {
    const extra = Math.min(SESSION_BONUS_CAP, Math.max(0, f.session - SESSION_FLOOR));
    z += SESSION_BONUS * extra;
  }
  return z;
}

function chooseCount(d: number, eligible: number): number {
  let k: number;
  if (d < -0.018) k = 0;
  else if (d < 0) k = 2;
  else if (d < 0.012) k = 4;
  else k = 10;
  return Math.min(k, eligible);
}

function solveSnapshot(snapshot: { games: Game[] }): string[] {
  const d = driftOf(snapshot.games);
  const elig = snapshot.games.filter(g => g.visits < 25000);
  if (elig.length === 0) return [];
  const k = chooseCount(d, elig.length);
  if (k === 0) return [];
  const scored = elig.map(g => {
    const f = featuresOf(g, d);
    return { id: f.id, age: f.age, s: score(f) };
  });
  scored.sort((a, b) => {
    const ao = a.age >= 60 ? 1 : 0;
    const bo = b.age >= 60 ? 1 : 0;
    if (ao !== bo) return ao - bo;
    if (b.s !== a.s) return b.s - a.s;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return scored.slice(0, k).map(x => x.id);
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
mkdirSync(outputDir, { recursive: true });

for (const name of readdirSync(inputDir).sort()) {
  if (!name.endsWith('.in')) continue;
  const snapshot = JSON.parse(readFileSync(join(inputDir, name), 'utf8'));
  const ranked = solveSnapshot(snapshot);
  writeFileSync(join(outputDir, name.slice(0, -3) + '.out'), JSON.stringify({ ranked }));
}

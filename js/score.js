// The Strength Score: 0 to 100, for strength relative to body weight, sex and age.
// Always worked out from logged sets and the strength questions, never saved.
//
// How it works:
//  1. The best recent set of a lift gives an estimated 1-rep max (same formula as the rest of the app).
//  2. That is scaled up to the squat + bench + deadlift total it suggests, using SHARE.
//  3. DOTS, a published powerlifting formula, adjusts the total for body weight and sex.
//  4. A published age table adjusts the result, and toScore() turns it into 0 to 100.
import { norm, findExercise } from './logic.js';

const DAY = 864e5, WINDOW = 90 * DAY, KG = 0.45359237;

// DOTS by Tim Konertz (2019). Body weight in kg, held to the range the formula was made for.
const DOTS = {
  m: { c: [-307.75076, 24.0900756, -0.1918759221, 0.0007391293, -0.000001093], max: 210 },
  f: { c: [-57.96288, 13.6175032, -0.1126655495, 0.0005158568, -0.0000010706], max: 150 },
};
export function dots(totalKg, bodyKg, sex) {
  const { c, max } = DOTS[sex], x = Math.min(max, Math.max(40, bodyKg));
  return totalKg * 500 / c.reduce((t, k, i) => t + k * x ** i, 0);
}

// USA Powerlifting's age table (2023), with straight lines between these ages.
const AGES = [[14, 1.23], [15, 1.18], [16, 1.13], [17, 1.08], [18, 1.06], [19, 1.04], [20, 1.03], [21, 1.02], [22, 1.01], [23, 1], [40, 1], [44, 1.02], [50, 1.066], [55, 1.12], [60, 1.194], [69, 1.385], [75, 1.562], [80, 1.745], [90, 2.224]];
export function ageFactor(age) {
  if (age == null) return 1;
  if (age <= AGES[0][0]) return AGES[0][1];
  const i = AGES.findIndex(a => age <= a[0]);
  if (i < 0) return AGES.at(-1)[1];
  const [a, x] = AGES[i - 1], [b, y] = AGES[i];
  return x + (y - x) * (age - a) / (b - a);
}

// 150 DOTS is 25, 275 is 50, 400 is 75 and 525 is 100. Chosen to sit near common DOTS level guides.
export const toScore = d => Math.min(100, Math.max(0, d < 150 ? d / 6 : 25 + (d - 150) / 5));
export const SCORE_LEVELS = [[0, 'Beginner'], [33, 'Novice'], [55, 'Intermediate'], [80, 'Advanced'], [90, 'Elite'], [95, 'Super Elite']];
export const scoreLevel = s => SCORE_LEVELS.filter(l => s >= l[0]).at(-1)[1];
const toDots = s => (s < 25 ? s * 6 : 150 + (s - 25) * 5); // toScore() backwards
// Every level, plus a halfway step before the ones that are far apart.
export const MILESTONES = SCORE_LEVELS.slice(1).flatMap(([at, name], i) => { const from = SCORE_LEVELS[i][0]; return [...(at - from > 15 ? [{ at: Math.round((from + at) / 2), name: 'Halfway to ' + name }] : []), { at, name, level: true }]; });
export const nextLevel = s => SCORE_LEVELS.find(l => s < l[0]) || null;

// share: what part of a squat + bench + deadlift total the main lift usually is.
// The first three follow competition results. Overhead and pull are estimates, as DOTS doesn't cover them.
export const CATS = [
  { key: 'squat', name: 'Squat', weight: 0.25, share: { m: 0.358, f: 0.365 } },
  { key: 'deadlift', name: 'Deadlift', weight: 0.25, share: { m: 0.408, f: 0.41 } },
  { key: 'press', name: 'Bench', weight: 0.25, share: { m: 0.233, f: 0.225 } },
  { key: 'overhead', name: 'Overhead press', weight: 0.125, share: { m: 0.145, f: 0.15 } },
  { key: 'pull', name: 'Pull', weight: 0.125, share: { m: 0.25, f: 0.29 } },
];
export const NEEDED = 3;

// part: how this lift usually compares with the main lift. body: body weight counts as part of the load.
const LIFTS = [
  ['squat', 1, 'Barbell Back Squat'], ['squat', 0.82, 'Front Squat'],
  ['deadlift', 1, 'Deadlift'], ['deadlift', 1, 'Sumo Deadlift'], ['deadlift', 0.6, 'Power Clean'],
  ['press', 1, 'Barbell Bench Press'], ['press', 0.82, 'Incline Barbell Bench Press'], ['press', 1.12, 'Dip', true],
  ['overhead', 1, 'Overhead Press'], ['overhead', 1.25, 'Push Press'],
  ['pull', 1, 'Pull-Up', true], ['pull', 1, '2-Grip Pull-Up', true], ['pull', 1, 'Wide-Grip Pull-Up', true], ['pull', 1, 'Neutral-Grip Pull-Up', true],
  ['pull', 1.05, 'Chin-Up', true], ['pull', 0.78, 'Barbell Row'],
].map(([cat, part, name, body]) => ({ cat, part, name, body: !!body, id: findExercise(name, [])?.id, key: norm(name) }));
export const liftOf = (id, name) => LIFTS.find(l => l.id === id) || (name && LIFTS.find(l => l.key === norm(name))) || null;

// Estimates get shaky past 12 reps. Bodyweight lifts earn half credit for reps 13 to 20, as adding weight isn't always an option.
const grow = (r, body) => (r <= 1 ? 1 : 1 + (Math.min(r, 12) + (body ? Math.max(0, Math.min(r, 20) - 12) / 2 : 0)) / 30);
function maxOf(lift, s, body) {
  if (lift.body && !(s.r > 0)) return body * 0.9; // can't do one yet: a little under your body weight
  return ((lift.body ? body : 0) + (s.w || 0)) * grow(s.r, lift.body);
}
const bodyAt = (p, t) => { const l = p.log || []; return (l.filter(x => x.at <= t).at(-1) || l[0])?.w || p.body; };
const ageAt = (p, t) => (p.age ? p.age + Math.floor((t - p.at) / (365.25 * DAY)) : null);
function liftScore(lift, s, p, body, age) {
  const cat = CATS.find(c => c.key === lift.cat);
  return toScore(dots(maxOf(lift, s, body) / lift.part / cat.share[p.sex] * KG, body * KG, p.sex) * ageFactor(age));
}
const total = cats => {
  const on = CATS.filter(c => cats[c.key]);
  return on.length < NEEDED ? null : on.reduce((a, c) => a + cats[c.key].score * c.weight, 0) / on.reduce((a, c) => a + c.weight, 0);
};

// ex: history per exercise. nameOf(id): its name. told: [lift name, set] pairs from the strength questions.
export function strength({ ex, nameOf, profile: p, majors, now = Date.now() }) {
  const events = [];
  for (const id in ex) {
    const lift = liftOf(id, nameOf(id)); if (!lift) continue;
    for (const s of ex[id].sessions) for (const x of s.sets) if (!x.drop && x.r > 0 && (lift.body || x.w > 0)) events.push({ at: s.start, id: s.id, exId: id, lift, set: { w: x.w || null, r: x.r } });
  }
  if (p) for (const m of majors) if (p.lifts[m.key]) events.push({ at: p.lifts[m.key].at || p.at, exId: m.exId, lift: liftOf(m.exId), set: p.lifts[m.key], told: true });
  events.sort((a, b) => a.at - b.at);
  const have = CATS.filter(c => events.some(e => e.lift.cat === c.key)).map(c => c.key);
  const ready = !!(p?.sex && p.body);
  if (!ready) return { ready, have, now: null, cats: {}, history: [], gain: () => null, steps: () => [], mains: {} };

  const by = Object.fromEntries(CATS.map(c => [c.key, events.filter(e => e.lift.cat === c.key)]));
  // Each category uses the best set from the 90 days up to its latest one, so a program that
  // leaves a lift out doesn't lower the score.
  const done = new Map(); // answers already worked out, so a long history stays fast
  const at = t => {
    const cats = {}, body = bodyAt(p, t), age = ageAt(p, t);
    for (const c of CATS) {
      const list = by[c.key];
      let n = 0, hi = list.length; // n: how many sets had been done by then
      while (n < hi) { const mid = (n + hi) >> 1; if (list[mid].at <= t) n = mid + 1; else hi = mid; }
      if (!n) continue;
      const last = list[n - 1].at, key = [c.key, n, body, age].join();
      if (!done.has(key)) {
        let best = null;
        for (let i = n - 1; i >= 0 && list[i].at > last - WINDOW; i--) {
          const e = list[i], same = [e.exId, e.set.w, e.set.r, body, age].join();
          if (!done.has(same)) done.set(same, liftScore(e.lift, e.set, p, body, age));
          const score = done.get(same);
          if (!best || score > best.score) best = { ...e, score, last };
        }
        done.set(key, best);
      }
      cats[c.key] = { ...done.get(key), old: t - last > WINDOW };
    }
    return { cats, score: total(cats), kinds: Object.keys(cats).sort().join() };
  };
  const times = new Map();
  for (const e of events) if (!times.get(e.at)) times.set(e.at, e.id || null);
  for (const b of p.log || []) if (!times.has(b.at)) times.set(b.at, null);
  const history = [...times].sort((a, b) => a[0] - b[0]).map(([t, id]) => { const { score, kinds } = at(t); return { at: t, id, score, kinds }; }).filter(h => h.score != null);
  const cur = at(now);
  // How much the score would rise if this set were done today.
  const gain = ({ exId, w, r }) => {
    const lift = liftOf(exId, nameOf(exId)); if (!lift || cur.score == null) return null;
    const score = liftScore(lift, { w, r }, p, bodyAt(p, now), ageAt(p, now)), old = cur.cats[lift.cat];
    return !old || score > old.score ? total({ ...cur.cats, [lift.cat]: { score } }) - cur.score : 0;
  };
  // Milestones for one kind of lift, as sets of the lift and reps that count for it now.
  const steps = key => {
    const c = cur.cats[key], lift = c?.lift || LIFTS.find(l => l.cat === key), exId = c?.exId || lift.id, body = bodyAt(p, now), age = ageAt(p, now);
    const share = CATS.find(x => x.key === key).share[p.sex], reps = Math.min(12, c?.set.r || 5), first = by[key].map(e => ({ at: e.at, told: e.told, score: liftScore(e.lift, e.set, p, bodyAt(p, e.at), ageAt(p, e.at)) }));
    const perPoint = dots(1, body * KG, p.sex) * ageFactor(age); // DOTS for each kg of total
    return MILESTONES.map(m => {
      const max = toDots(m.at) / perPoint / KG * share * lift.part, up5 = x => Math.ceil(x / 5 - 1e-9) * 5;
      let set = null;
      if (lift.body && !(c?.set.w > 0)) for (let r = 1; r <= 20 && !set; r++) if (body * grow(r, true) >= max) set = { w: null, r };
      if (!set) {
        const r = lift.body && !(c?.set.w > 0) ? 5 : reps, w = up5(max / grow(r, lift.body) - (lift.body ? body : 0));
        set = w > 0 ? { w, r } : { w: null, r };
      }
      const hit = !!c && c.score >= m.at, when = hit ? first.find(e => e.score >= m.at) : null;
      return { ...m, exId, body: lift.body, set, hit, when: when && !when.told ? when.at : null, told: !!when?.told, score: liftScore(lift, set, p, body, age) };
    }).filter((m, i, all) => { const up = all[i + 1]; return !(up && up.hit === m.hit && up.set.w === m.set.w && up.set.r === m.set.r); }); // one set can pass two at once
  };
  // Your estimated max on each main lift, for the weight suggestions.
  const mains = Object.fromEntries(Object.entries(cur.cats).map(([k, c]) => [k, { cat: k, exId: c.exId, set: c.set, at: c.at, told: !!c.told, old: now - c.last > WINDOW, max: maxOf(c.lift, c.set, bodyAt(p, c.at)) / c.lift.part }]));
  return { ready, have, steps, mains, now: cur.score, kinds: cur.kinds, cats: cur.cats, history, gain, scoreAt: t => at(t).score };
}

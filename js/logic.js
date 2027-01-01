// Calculations and data checking. Nothing in here touches the screen or the database.
import { LIBRARY, MUSCLES } from './data.js';

export const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

const WORD = { db: 'dumbbell', bb: 'barbell', flye: 'fly', flyes: 'fly', flies: 'fly' };
export function norm(name) {
  return String(name).toLowerCase()
    .replace(/\b(pull|chin|push|sit|step)[- ]?ups?\b/g, '$1up')
    .replace(/\bez(?:[- ]?bar)?\b/g, 'ez')
    .split(/[^a-z0-9]+/).filter(Boolean)
    .map(w => WORD[w] || w.replace(/(ch|sh|ss)es$/, '$1')).map(w => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w))
    // Word order doesn't matter ("DB Incline Press"), except in names like "Low to High Crossover".
    .sort(/\bto\b/i.test(name) ? () => 0 : undefined).join(' ');
}
export function findExercise(name, customs) {
  const n = norm(name);
  return customs.find(e => norm(e.name) === n) || LIBRARY.find(e => norm(e.name) === n)
    || LIBRARY.find(e => e.aliases.some(a => norm(a) === n));
}

/* ---------- cleaning anything that comes from a file ---------- */
const str = (v, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const num = v => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return typeof n === 'number' && isFinite(n) && n >= 0 ? n : null; };
const okId = v => typeof v === 'string' && /^[\w.-]{1,80}$/.test(v);
const arr = v => (Array.isArray(v) ? v : []);
const obj = v => v && typeof v === 'object' && !Array.isArray(v);

export function cleanItem(i) {
  return {
    exId: i.exId, label: str(i.label, 30), sets: Math.min(20, Math.max(1, Math.round(num(i.sets) || 1))),
    reps: str(i.reps, 60), effort: str(i.effort, 60), rest: num(i.rest), warmup: str(i.warmup, 40),
    superset: str(i.superset, 3), drop: ['last', 'all'].includes(i.drop) ? i.drop : '',
    subs: arr(i.subs).map(s => str(s, 80)).filter(Boolean).slice(0, 6), note: str(i.note, 1000),
  };
}
const cleanExercise = e => obj(e) && okId(e.id) && str(e.name) ? { id: e.id, name: str(e.name, 80), group: str(e.group, 30) || 'Other', bodyweight: !!e.bodyweight } : null;
const cleanDay = d => ({ name: str(d?.name, 80) || 'Workout', items: arr(d?.items).filter(i => obj(i) && okId(i.exId)).map(cleanItem) });
const cleanRoutine = r => obj(r) && okId(r.id) ? { id: r.id, created: num(r.created) || 0, ...cleanDay(r) } : null;
const cleanProgram = p => obj(p) && okId(p.id) ? {
  id: p.id, name: str(p.name, 100) || 'Program', source: str(p.source, 60), notes: str(p.notes, 2000), created: num(p.created) || 0, startedAt: num(p.startedAt) || 0, pickedAt: num(p.pickedAt) || 0,
  weeks: arr(p.weeks).filter(obj).map((w, n) => ({ name: str(w.name, 60) || 'Week ' + (n + 1), days: arr(w.days).map(cleanDay) })),
} : null;
export function cleanWorkout(w) {
  if (!obj(w) || !okId(w.id) || !num(w.start)) return null;
  const s = obj(w.source) ? w.source : {};
  return {
    id: w.id, name: str(w.name, 100) || 'Workout', start: num(w.start), end: num(w.end), notes: str(w.notes, 5000),
    source: { routineId: okId(s.routineId) ? s.routineId : null, programId: okId(s.programId) ? s.programId : null, w: num(s.w), d: num(s.d) },
    entries: arr(w.entries).filter(e => obj(e) && okId(e.exId)).map(e => ({
      ...cleanItem({ ...e, sets: 1 }), name: str(e.name, 80), target: num(e.target) || 0,
      sets: arr(e.sets).filter(obj).map(x => ({ w: num(x.w), r: num(x.r), done: !!x.done, ...(x.drop ? { drop: true } : {}) })),
    })),
  };
}

// Goals were removed from the app, but saved ones are kept and backed up.
// A strength goal: weight w for at least r reps, or just r reps when there is no weight.
export function cleanGoal(g) {
  if (!obj(g) || !okId(g.id)) return null;
  if (g.kind === 'score') { const t = Math.round(num(g.target) || 0); return t >= 1 && t <= 100 ? { id: g.id, kind: 'score', target: t, by: num(g.by), created: num(g.created) || 0 } : null; }
  if (!okId(g.exId)) return null;
  const r = Math.round(num(g.r) || 0);
  if (r < 1) return null;
  return { id: g.id, exId: g.exId, name: str(g.name, 80), w: num(g.w) || null, r, by: num(g.by), created: num(g.created) || 0 };
}

// Answers to the strength questions: { at, age, sex, body, exp, lifts: { bench: { w, r }, ... }, log: body weights over time }
export const MAJORS = [
  { key: 'bench', name: 'Bench press', exId: 'lib-barbell-bench-press', marks: [0.75, 1.15, 1.5] },
  { key: 'squat', name: 'Squat', exId: 'lib-barbell-back-squat', marks: [1, 1.5, 2] },
  { key: 'deadlift', name: 'Deadlift', exId: 'lib-deadlift', marks: [1.25, 1.9, 2.4] },
  { key: 'press', name: 'Overhead press', exId: 'lib-overhead-press', marks: [0.45, 0.7, 0.95] },
  { key: 'pullup', name: 'Pull-ups', exId: 'lib-pull-up', marks: [3, 8, 15] },
];
export function cleanProfile(p) {
  if (!obj(p)) return null;
  const within = (v, a, b) => { const x = num(v); return x != null && x >= a && x <= b ? x : null; };
  const lifts = {};
  for (const m of MAJORS) {
    const l = obj(p.lifts) && p.lifts[m.key], r = obj(l) ? within(l.r, 0, 100) : null, w = obj(l) ? within(l.w, 0, 2000) : null;
    if (r != null && (m.key === 'pullup' || (w > 0 && r >= 1))) lifts[m.key] = { w: w || null, r: Math.round(r), ...(num(l.at) ? { at: num(l.at) } : {}) }; // at: when this answer was given
  }
  const body = within(p.body, 50, 800), at = num(p.at) || 0;
  const log = arr(p.log).filter(obj).map(x => ({ at: num(x.at), w: within(x.w, 50, 800) })).filter(x => x.at && x.w).sort((a, b) => a.at - b.at).slice(-2000);
  const exp = [0, 1, 2, 3].includes(p.exp) ? p.exp : null, sex = ['m', 'f'].includes(p.sex) ? p.sex : null; // exp: years of lifting, asked in older versions
  if (exp == null && !sex && !body && !Object.keys(lifts).length) return null;
  return { at, age: within(p.age, 10, 100), sex, body, exp, lifts, log: body && !log.length ? [{ at, w: body }] : log };
}

export const BACKUP_FORMAT = 'workout-tracker-backup', BACKUP_VERSION = 1;
export function readBackup(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('This file isn\'t a workout backup, or it is damaged.'); }
  if (o?.format === 'workout-program') throw new Error('This is a program, not a backup. Add it from Programs → Add program.');
  if (o?.format !== BACKUP_FORMAT || !obj(o.data)) throw new Error('This file isn\'t a workout backup.');
  if (o.version > BACKUP_VERSION) throw new Error('This backup was made by a newer version of the app. Update the app, then try again.');
  const d = o.data, take = (list, f) => arr(list).map(f).filter(Boolean);
  const out = {
    exportedAt: num(o.exportedAt),
    exercises: take(d.exercises, cleanExercise), routines: take(d.routines, cleanRoutine),
    programs: take(d.programs, cleanProgram), workouts: take(d.workouts, cleanWorkout),
    settings: cleanSettings(d.settings), active: cleanWorkout(d.active),
    goals: Array.isArray(d.goals) ? take(d.goals, cleanGoal) : null, // null: backup is from before goals existed
    profile: 'profile' in d ? cleanProfile(d.profile) : undefined, // undefined: from before the strength questions existed
  };
  out.skipped = ['exercises', 'routines', 'programs', 'workouts'].reduce((n, k) => n + arr(d[k]).length - out[k].length, 0);
  return out;
}
export const DEFAULTS = { theme: 'auto', timer: true, rest: 90, step: 5, accent: 'orange', backup: true, days: 3 };
export function cleanSettings(s) {
  s = obj(s) ? s : {};
  return {
    theme: ['auto', 'light', 'dark'].includes(s.theme) ? s.theme : DEFAULTS.theme,
    timer: typeof s.timer === 'boolean' ? s.timer : DEFAULTS.timer,
    backup: typeof s.backup === 'boolean' ? s.backup : DEFAULTS.backup, // offer a backup after each workout
    rest: Math.min(600, Math.max(15, num(s.rest) || DEFAULTS.rest)), step: [2.5, 5, 10].includes(s.step) ? s.step : DEFAULTS.step,
    days: Math.min(7, Math.max(1, Math.round(num(s.days) || DEFAULTS.days))), // training days a week that keep the streak going
    accent: ['orange', 'yellow', 'red', 'blue'].includes(s.accent) ? s.accent : DEFAULTS.accent,
  };
}
// Combine a backup with what's on the phone. The phone's copy wins when both have the same item.
export function mergeBackup(cur, inc) {
  const map = {};
  const exercises = [...cur.exercises];
  for (const e of inc.exercises) {
    if (exercises.some(x => x.id === e.id)) continue;
    const same = findExercise(e.name, exercises);
    if (same) map[e.id] = same.id; else exercises.push(e);
  }
  const fix = i => ({ ...i, exId: map[i.exId] || i.exId });
  const add = (a, b, f) => [...a, ...b.filter(x => !a.some(y => y.id === x.id)).map(f)];
  return {
    exercises,
    routines: add(cur.routines, inc.routines, r => ({ ...r, items: r.items.map(fix) })),
    programs: add(cur.programs, inc.programs, p => ({ ...p, weeks: p.weeks.map(w => ({ ...w, days: w.days.map(d => ({ ...d, items: d.items.map(fix) })) })) })),
    workouts: add(cur.workouts, inc.workouts, w => ({ ...w, entries: w.entries.map(fix) })),
    goals: add(cur.goals, inc.goals || [], g => (g.kind === 'score' ? g : fix(g))),
  };
}

/* ---------- importing programs ---------- */
export function readProgram(text, customs) {
  let t = String(text).replace(/^\uFEFF/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('No program found in that text. Copy Claude\'s whole answer, from the first { to the last }.');
  const fence = t.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
  t = fence ? fence[1] : t.slice(a, b + 1);
  let o;
  try { o = JSON.parse(t); } catch {
    try { o = JSON.parse(t.replace(/[\u201C\u201D]/g, '"').replace(/\u00A0/g, ' ').replace(/,\s*([}\]])/g, '$1')); }
    catch { throw new Error('The program is incomplete or damaged. Ask Claude to send the whole code block again, then copy all of it.'); }
  }
  if (o.format === BACKUP_FORMAT) throw new Error('This is a backup, not a program. Restore it from Settings → Import backup.');
  const newEx = [];
  const resolve = (name, bodyweight) => {
    const hit = findExercise(name, [...customs, ...newEx]);
    if (hit) return hit.id;
    const e = { id: 'c-' + uid(), name, group: muscleOf({ name }), bodyweight: !!bodyweight };
    newEx.push(e);
    return e.id;
  };
  const weeks = [];
  for (const w of arr(o.weeks).filter(obj)) {
    const days = arr(w.days).filter(obj).map(d => ({
      name: str(d.name, 80) || 'Workout',
      items: arr(d.exercises).filter(e => obj(e) && str(e.name)).map(e => cleanItem({
        exId: resolve(str(e.name, 80), e.bodyweight), label: e.label, sets: e.sets, reps: e.reps, effort: e.effort, rest: e.rest_seconds,
        warmup: str(e.warmup) === '0' ? '' : e.warmup, superset: e.superset, drop: e.drop_set, subs: e.substitutes, note: e.notes,
      })),
    })).filter(d => d.items.length);
    if (!days.length) continue;
    const times = Math.min(52, Math.max(1, Math.round(num(w.repeat) || 1)));
    for (let i = 0; i < times && weeks.length < 104; i++)
      weeks.push({ name: times > 1 || !str(w.name) ? 'Week ' + (weeks.length + 1) : str(w.name, 60), days: structuredClone(days) });
  }
  if (!weeks.length) throw new Error('No workouts were found in that program.');
  return { program: { id: uid(), name: str(o.name, 100) || 'My program', source: str(o.source, 60), notes: str(o.notes, 2000), created: Date.now(), startedAt: 0, weeks }, newEx };
}

/* ---------- logging ---------- */
export const byStart = (a, b) => a.start - b.start;
const nth = (text, i) => { const p = String(text || '').split(','); return (p[i] ?? p[p.length - 1]).trim(); };
export const targetFor = (e, i) => ({ reps: nth(e.reps, i), effort: nth(e.effort, i) });
const firstNumber = t => { const m = /\d+/.exec(t); return m && !/sec|min/i.test(t) ? +m[0] : null; };

export function lastTime(workouts, exId, label, before = Infinity, skipId = null) {
  let any = null;
  for (const w of [...workouts].sort(byStart).reverse()) {
    if (w.start >= before || w.id === skipId) continue;
    for (const e of w.entries) {
      if (e.exId !== exId) continue;
      const sets = e.sets.filter(s => s.done);
      if (!sets.length) continue;
      if ((e.label || '') === (label || '')) return { start: w.start, sets };
      any ||= { start: w.start, sets, label: e.label };
    }
  }
  return any;
}
export function makeSets(item, last) {
  const n = last ? last.sets.filter(s => !s.drop) : [], d = last ? last.sets.filter(s => s.drop) : [];
  const out = [];
  for (let i = 0; i < item.sets; i++) {
    const p = n[i] || n[n.length - 1];
    const want = firstNumber(targetFor(item, i).reps);
    out.push({ w: p ? p.w : null, r: p ? p.r : want, done: false });
    if (item.drop === 'all' || (item.drop === 'last' && i === item.sets - 1)) {
      const q = d[out.filter(s => s.drop).length] || d[d.length - 1];
      out.push({ w: q ? q.w : null, r: q ? q.r : want, done: false, drop: true });
    }
  }
  return out;
}
export const makeEntry = (item, name, last) => ({ ...structuredClone(item), name, target: item.sets, sets: makeSets(item, last) });

// Neighbours done back to back with entry e.
export function supersetOf(entries, e) {
  const k = entries[e].superset;
  if (!k) return [e];
  let a = e, b = e;
  while (a > 0 && entries[a - 1].superset === k) a--;
  while (b < entries.length - 1 && entries[b + 1].superset === k) b++;
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}
export function nextSet(entries, e, s) {
  const open = i => entries[i].sets.findIndex(x => !x.done);
  if (entries[e]?.sets[s + 1]?.drop && !entries[e].sets[s + 1].done) return { e, s: s + 1 };
  const g = supersetOf(entries, e), at = g.indexOf(e);
  for (let k = 1; k <= g.length; k++) { const i = g[(at + k) % g.length]; if (open(i) >= 0) return { e: i, s: open(i) }; }
  for (let k = 1; k <= entries.length; k++) { const i = (g[g.length - 1] + k) % entries.length; if (open(i) >= 0) return { e: i, s: open(i) }; }
  return null;
}

// Where to carry on: the first unfinished exercise, or whichever half of a superset is behind.
export function resumeAt(entries) {
  const open = i => entries[i].sets.findIndex(x => !x.done);
  const e = entries.findIndex((_, i) => open(i) >= 0);
  if (e < 0) return null;
  const i = supersetOf(entries, e).filter(i => open(i) >= 0).sort((a, b) => open(a) - open(b) || a - b)[0];
  return { e: i, s: open(i) };
}

/* ---------- records ---------- */
// Epley estimate; not meaningful for very high reps, so only sets of 12 or fewer count.
export const e1rm = s => (s.w > 0 && s.r >= 1 && s.r <= 12 ? (s.r === 1 ? s.w : s.w * (1 + s.r / 30)) : 0);
export const KINDS = { weight: 'Heaviest weight', e1rm: 'Estimated 1-rep max', reps: 'Most reps in a set' };
// Drop sets are done tired and lighter on purpose, so they never count as records.
export function bests(sets, bodyweight) {
  const b = {};
  const up = (k, v, set) => { if (v > (b[k]?.v || 0) + 1e-9) b[k] = { v, set }; };
  for (const s of sets) {
    if (!s.done || s.drop || !(s.r > 0)) continue;
    if (s.w > 0) up('weight', s.w, s);
    if (!bodyweight) up('e1rm', e1rm(s), s);
    up('reps', s.r, s);
  }
  return b;
}
export function beaten(prev, now) {
  if (!Object.keys(prev).length) return [];
  return Object.keys(KINDS).filter(k => now[k] && now[k].v > (prev[k]?.v || 0) + 1e-9);
}
export function join(a, b) {
  const o = { ...a };
  for (const k in b) if (!o[k] || b[k].v > o[k].v + 1e-9) o[k] = b[k];
  return o;
}
// Walks through history once. Recalculated after every change, so edits and deletions always count.
export function analyse(workouts, isBodyweight) {
  const ex = {}, prs = {};
  for (const w of [...workouts].sort(byStart)) {
    const sets = {};
    for (const e of w.entries) (sets[e.exId] ||= []).push(...e.sets.filter(s => s.done));
    for (const id in sets) {
      if (!sets[id].length) continue;
      const h = ex[id] ||= { sessions: [], best: {} };
      const b = bests(sets[id], isBodyweight(id));
      const won = beaten(h.best, b);
      if (won.length) (prs[w.id] ||= []).push(...won.map(kind => ({ exId: id, kind, ...b[kind] })));
      for (const k in b) if (!h.best[k] || b[k].v > h.best[k].v + 1e-9) h.best[k] = { ...b[k], start: w.start };
      h.sessions.push({ id: w.id, start: w.start, sets: sets[id], best: b, volume: volume(sets[id]) });
    }
  }
  return { ex, prs };
}
export const volume = sets => sets.reduce((t, s) => t + (s.done ? (s.w || 0) * (s.r || 0) : 0), 0);

export function programPlace(p, workouts) {
  const mine = workouts.filter(w => w.source?.programId === p.id && w.start >= (p.startedAt || 0)).sort(byStart);
  const done = new Set(mine.map(w => w.source.w + '.' + w.source.d));
  const l = mine[mine.length - 1]?.source;
  let next = { w: 0, d: 0 };
  if (l) {
    next = { w: l.w, d: l.d + 1 };
    if (next.d >= (p.weeks[l.w]?.days.length || 0)) next = { w: l.w + 1, d: 0 };
  }
  return { done, next: p.weeks[next.w]?.days[next.d] ? next : null, begun: !!l, last: mine[mine.length - 1]?.start || 0 };
}
// The program last trained or last chosen on the Train screen, whichever is more recent.
export function currentProgram(programs, workouts) {
  const when = p => Math.max(p.pickedAt || 0, programPlace(p, workouts).last);
  return [...programs].sort((a, b) => when(b) - when(a) || b.created - a.created)[0] || null;
}

/* ---------- weeks and streak ---------- */
// Weeks run Sunday to Saturday. Uses calendar days, so clock changes don't matter.
export const weekStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - d.getDay()); return d.getTime(); };
// days: which days of this week were trained (Sunday first). weeks: weeks in a row that reached the target.
// This week adds to the streak once it reaches the target, and never breaks it before it's over.
export function streak(workouts, target, now = Date.now()) {
  const by = {};
  for (const w of workouts) (by[weekStart(w.start)] ||= new Set()).add(new Date(w.start).getDay());
  let at = weekStart(now), weeks = 0;
  const days = by[at] || new Set(), hit = t => (by[t]?.size || 0) >= target;
  if (hit(at)) weeks++;
  while (hit(at = weekStart(at - 1))) weeks++;
  return { weeks, days };
}

/* ---------- program sources ---------- */
// "Iron-Gym" and "irongym" count as the same source.
const sourceKey = t => { const s = String(t || '').trim().toLowerCase(); return s.replace(/[^\p{L}\p{N}]/gu, '') || s; };
export const sameSource = (a, b) => sourceKey(a) === sourceKey(b);
// Programs in groups, A to Z by source. Programs without one come last, under ''.
export function bySource(programs) {
  const groups = [];
  for (const p of [...programs].sort((a, b) => a.created - b.created)) {
    const g = groups.find(g => sameSource(g.source, p.source));
    if (g) g.programs.push(p); else groups.push({ source: (p.source || '').trim(), programs: [p] });
  }
  return groups.sort((a, b) => !a.source - !b.source || a.source.localeCompare(b.source));
}

/* ---------- muscle groups ---------- */
// The one main muscle an exercise trains, worked out from its name. First match wins.
const HINTS = [
  ['Core', /crunch|sit-?up|plank|\babs?\b|(leg|knee) raise|rollout|twist|hollow/],
  ['Calves', /calf|calves|toe press/],
  ['Hamstrings', /(leg|ham|hamstring) curl|nordic|ham raise|romanian|\brdl|stiff|straight-?leg|good morning/],
  ['Glutes', /hip (thrust|drop|ab|ad)|glute|swing|reverse hyper|pull-?through|clam|curtsy/],
  ['Quads', /squat|lunge|\bleg\b|step-?up|quad/],
  ['Shoulders', /upright row|high pull|face pull|pull-?apart|delt|shoulder|overhead press|military|arnold|z press|reverse pec|(lateral|front|side|sword) raise|external rotation/],
  ['Triceps', /tricep|skull|pushdown|french press|close-?grip (bench|press)/],
  ['Biceps', /curl|bicep/],
  ['Back', /row|pull-?down|pull-?up|chin|\blat\b|deadlift|shrug|trap|clean|extension/],
  ['Chest', /press|bench|fly|crossover|chest|pec|\bdip|push-?up/],
];
export function muscleOf(e) {
  if (MUSCLES.includes(e.group)) return e.group;
  // "Arms", "Legs" and "Other" are from before the list was this detailed.
  const guess = HINTS.find(h => h[1].test(String(e.name).toLowerCase()))?.[0];
  return guess || { Arms: 'Biceps', Legs: 'Quads' }[e.group] || 'Other';
}

/* ---------- next target ---------- */
// Whether a target (weight and reps) has already been done.
export function goalState(g, sessions) {
  let have = 0, hit = null;
  for (const s of sessions || []) {
    for (const x of s.sets) if (!x.drop && x.r > 0 && (!g.w || x.r >= g.r)) have = Math.max(have, g.w ? x.w || 0 : x.r);
    if (!hit && have >= (g.w || g.r)) hit = s;
  }
  return { have, target: g.w || g.r, met: !!hit, metAt: hit?.start, metId: hit?.id };
}

const GAIN = [0.1, 0.06, 0.035, 0.025]; // strength added over about 8 weeks: new, beginner, intermediate, advanced
const DAY = 864e5, RECENT = 90 * DAY;
const grow = r => (r <= 1 ? 1 : 1 + Math.min(r, 12) / 30); // same estimate as e1rm
const floor5 = w => Math.floor((w + 1e-9) / 5) * 5;

// Starts from years of training. Being strong for your size can only raise it. Uses the Strength Score when there is one.
export function levelOf(p, points = null) {
  if (!p) return null;
  const seen = MAJORS.filter(m => p.lifts[m.key] && (m.key === 'pullup' || p.body)).map(m => {
    const l = p.lifts[m.key], v = m.key === 'pullup' ? l.r : l.w * grow(l.r) / p.body;
    return m.marks.filter(x => v >= x).length;
  });
  const strong = points != null ? Math.min(3, Math.floor(points / 25)) : seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : 0;
  if (p.exp == null) return points == null && !seen.length ? null : Math.round(strong);
  return strong > p.exp ? Math.min(3, Math.round((p.exp + strong) / 2)) : p.exp;
}
export const ageNow = (p, now = Date.now()) => (p?.age ? p.age + Math.floor(Math.max(0, now - p.at) / (365.25 * DAY)) : null);
const score = (s, bw, body) => (bw ? (s.w > 0 ? 1e4 + ((body || 0) + s.w) * grow(s.r) : s.r) : (s.w || 0) * grow(s.r) + s.r / 1e3);
const bestOf = (sets, bw, body) => sets.filter(s => !s.drop && s.r > 0 && (bw || s.w > 0)).reduce((a, s) => (!a || score(s, bw, body) > score(a, bw, body) ? s : a), null);

// How much stronger you've been getting, per week, as a share of what you lift. Needs 3 workouts over 3 weeks.
function trend(sessions) {
  const p = sessions.map(s => [s.start / DAY / 7, s.best.e1rm?.v]).filter(x => x[1]);
  if (p.length < 3 || p[p.length - 1][0] - p[0][0] < 3) return null;
  const mx = p.reduce((a, x) => a + x[0], 0) / p.length, my = p.reduce((a, x) => a + x[1], 0) / p.length;
  return p.reduce((a, x) => a + (x[0] - mx) * (x[1] - my), 0) / p.reduce((a, x) => a + (x[0] - mx) ** 2, 0) / my;
}

// One realistic next target for an exercise, or null when there is nothing to base it on.
export function suggestFor(exId, { sessions = [], bw = false, muscle = '', profile = null, points = null, now = Date.now() }) {
  const recent = sessions.filter(s => now - s.start < RECENT), body = profile?.body, key = MAJORS.find(m => m.exId === exId)?.key;
  let from = null;
  for (const s of recent) {
    const b = bestOf(s.sets, bw, body);
    if (b && (!from || score(b, bw, body) >= score(from, bw, body))) from = { w: b.w || null, r: b.r, start: s.start };
  }
  const told = key && profile?.lifts[key];
  // Answers count until they're old news, or when they beat what's been logged since.
  if (told && (!from || (now - profile.at < RECENT && score(told, bw, body) > score(from, bw, body)))) from = { ...told, start: null };
  if (!from) return null;

  const level = levelOf(profile, points), age = ageNow(profile, now), weeks = level === 3 ? 12 : 8;
  let gain = level == null ? 0.045 : GAIN[level];
  if (age >= 60) gain *= 0.7; else if (age >= 50) gain *= 0.8; else if (age >= 40) gain *= 0.9;
  if (['Quads', 'Hamstrings', 'Glutes'].includes(muscle) || key === 'deadlift') gain *= 1.2;
  const t = trend(recent);
  if (t != null) gain = Math.min(gain * 1.5, Math.max(gain * 0.5, t * weeks));

  let w = from.w, r = from.r;
  if (bw && !w) {
    if (r < 15) r += r < 1 ? 1 : Math.min(5, Math.max(1, Math.round(r * gain * 4)));
    else { w = body ? Math.max(10, floor5(body * 0.1)) : 10; r = 8; }
  } else if (bw) w = Math.max(floor5(w) + 5, body ? floor5((body + w) * (1 + gain) - body) : 0);
  else if (r > 12) r += 2;
  else {
    if (age && age < 18 && r < 5) { w = Math.max(5, floor5(w * grow(r) / grow(5))); r = 5; } // no heavy singles for teenagers
    const more = floor5(w * (1 + gain));
    if (more > w) w = more;
    else if (5 / w <= gain * 1.6) w = floor5(w) + 5;
    else r += 2; // 5 lbs is a big jump on a light lift, so add reps first
  }
  // Something heavier done in the past would complete the target straight away, so aim just past it.
  const byWeight = w && (bw ? !!from.w : w !== from.w);
  for (let i = 0; goalState({ w, r }, sessions).met; i++) { if (i > 5) return null; if (byWeight) w += 5; else r += 1; }
  const by = new Date(now + weeks * 7 * DAY); by.setHours(12, 0, 0, 0);
  return { exId, w: w || null, r, by: by.getTime(), from };
}


// Calculations and data checking. Nothing in here touches the screen or the database.
import { LIBRARY } from './data.js';

export const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

const WORD = { db: 'dumbbell', bb: 'barbell', flye: 'fly', flyes: 'fly', flies: 'fly' };
export function norm(name) {
  return String(name).toLowerCase()
    .replace(/\b(pull|chin|push|sit|step)[- ]?ups?\b/g, '$1up')
    .replace(/\bez(?:[- ]?bar)?\b/g, 'ez')
    .split(/[^a-z0-9]+/).filter(Boolean)
    .map(w => WORD[w] || w.replace(/(ch|sh|ss)es$/, '$1')).map(w => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w))
    .sort().join(' ');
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
  id: p.id, name: str(p.name, 100) || 'Program', notes: str(p.notes, 2000), created: num(p.created) || 0, startedAt: num(p.startedAt) || 0,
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

export const BACKUP_FORMAT = 'workout-tracker-backup', BACKUP_VERSION = 1;
export function readBackup(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('This file isn\'t a workout backup, or it is damaged.'); }
  if (o?.format === 'workout-program') throw new Error('This is a program, not a backup. Add it from Routines → Add program.');
  if (o?.format !== BACKUP_FORMAT || !obj(o.data)) throw new Error('This file isn\'t a workout backup.');
  if (o.version > BACKUP_VERSION) throw new Error('This backup was made by a newer version of the app. Update the app, then try again.');
  const d = o.data, take = (list, f) => arr(list).map(f).filter(Boolean);
  const out = {
    exportedAt: num(o.exportedAt),
    exercises: take(d.exercises, cleanExercise), routines: take(d.routines, cleanRoutine),
    programs: take(d.programs, cleanProgram), workouts: take(d.workouts, cleanWorkout),
    settings: cleanSettings(d.settings), active: cleanWorkout(d.active),
  };
  out.skipped = ['exercises', 'routines', 'programs', 'workouts'].reduce((n, k) => n + arr(d[k]).length - out[k].length, 0);
  return out;
}
export const DEFAULTS = { theme: 'auto', timer: true, rest: 90, step: 5 };
export function cleanSettings(s) {
  s = obj(s) ? s : {};
  return {
    theme: ['auto', 'light', 'dark'].includes(s.theme) ? s.theme : DEFAULTS.theme,
    timer: typeof s.timer === 'boolean' ? s.timer : DEFAULTS.timer,
    rest: Math.min(600, Math.max(15, num(s.rest) || DEFAULTS.rest)), step: [2.5, 5, 10].includes(s.step) ? s.step : DEFAULTS.step,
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
    const e = { id: 'c-' + uid(), name, group: 'Other', bodyweight: !!bodyweight };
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
  return { program: { id: uid(), name: str(o.name, 100) || 'My program', notes: str(o.notes, 2000), created: Date.now(), startedAt: 0, weeks }, newEx };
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
  return { done, next: p.weeks[next.w]?.days[next.d] ? next : null, begun: !!l };
}

// Suggests a weight for each set of an exercise. Worked out when asked for, never saved.
//
// Where the number comes from, best first:
//  1. Your own logged sets of that exercise (today's first, then your last three workouts with it).
//  2. Your answer to the strength questions, if they asked about that exact lift.
//  3. An estimate from the lifts behind the Strength Score: how you compare with the average lifter on
//     those, applied to the average for this exercise. Kept about 10% light, as it's a guess.
import { norm, findExercise, targetFor } from './logic.js';
import { liftOf } from './score.js';

const DAY = 864e5;
// Average one-rep maxes in lbs (men, women) for the lifts behind the score, rounded from public community
// averages (strengthlevel.com, 2026). Pull counts body weight plus any added weight.
const MAIN = { squat: [289, 167], deadlift: [340, 200], press: [212, 112], overhead: [137, 72], pull: [250, 165] };
const LIFT_NAMES = { squat: 'squat', deadlift: 'deadlift', press: 'bench', overhead: 'overhead press', pull: 'pull-ups' };

// name: men, women, the main lifts it follows, kind. b barbell, d one dumbbell of a pair, s a single dumbbell,
// m machine, c cable. A trailing ? marks our own estimate from a similar exercise, as no average was published.
const TABLE = `
Incline Barbell Bench Press|190|95|press|b
Dumbbell Bench Press|85|44|press|d
Incline Dumbbell Press|83|44|press|d
Machine Chest Press|189|83|press|m
Incline Machine Press|170|75|press|m?
Smith Machine Bench Press|199|102|press|m
Incline Smith Machine Press|178|91|press|m?
Pec Deck|188|88|press|m
Cable Fly|76|41|press|c
Low-to-High Crossover|65|35|press|c?
Hi-to-Low Crossover|65|35|press|c?
Dumbbell Fly|50|26|press|d
Close-Grip Bench Press|206|111|press|b
Lat Pulldown|180|105|pull,press|c
2-Grip Lat Pulldown|180|105|pull,press|c
Underhand Lat Pulldown|199|117|pull,press|c
Machine Pulldown|180|105|pull,press|m?
Barbell Row|192|98|pull,press|b
Pendlay Row|202|116|pull,press|b
Single-Arm Dumbbell Row|91|48|pull,press|s
Seated Cable Row|186|105|pull,press|c
T-Bar Row|177|98|pull,press|b
Chest-Supported T-Bar Row|150|83|pull,press|m?
Machine Row|221|118|pull,press|m
Incline Chest-Supported Dumbbell Row|78|47|pull,press|d
Helms Dumbbell Row|78|47|pull,press|d
Meadows Row|125|68|pull,press|b
Straight-Arm Pulldown|115|68|pull,press|c
Barbell Shrug|279|149|deadlift|b
Dumbbell Shrug|93|55|deadlift|d
Seated Dumbbell Shoulder Press|71|37|overhead,press|d
Machine Shoulder Press|162|69|overhead,press|m
Arnold Press|52|27|overhead,press|d
Z Press|130|65|overhead|b
Dumbbell Lateral Raise|35|20|overhead,press|d
Cable Lateral Raise|34|24|overhead,press|c
Machine Lateral Raise|129|62|overhead,press|m
Face Pull|100|73|pull,press|c
Reverse Pec Deck|141|67|pull,press|m
Rear Delt Fly|37|22|pull,press|d
Dumbbell High Pull|65|36|overhead,pull|d
Barbell Curl|99|54|pull,press|b
Dumbbell Curl|46|27|pull,press|d
EZ-Bar Curl|100|59|pull,press|b
Cable EZ-Bar Curl|108|56|pull,press|c
Cable Curl|108|56|pull,press|c
Hammer Curl|50|27|pull,press|d
Cross-Body Hammer Curl|50|27|pull,press|d
Incline Dumbbell Curl|41|25|pull,press|d
Preacher Curl|96|55|pull,press|b
Dumbbell Preacher Curl|45|26|pull,press|d
Spider Curl|71|46|pull,press|b
Inverse Zottman Curl|39|23|pull,press|d
Dumbbell Zottman Curl|39|23|pull,press|d
Triceps Pushdown|119|66|press,overhead|c
Overhead Cable Triceps Extension|90|48|press,overhead|c
EZ-Bar Skull Crusher|92|46|press,overhead|b
Lying Triceps Extension|92|46|press,overhead|b
Dumbbell French Press|45|26|press,overhead|s
Front Squat|231|138|squat|b
Hack Squat|335|203|squat|m
Machine Squat|246|136|squat|m?
Goblet Squat|88|58|squat|s
Leg Press|500|333|squat|m
Single-Leg Leg Press|272|163|squat|m
Romanian Deadlift|270|151|deadlift|b
Dumbbell Romanian Deadlift|92|61|deadlift|d
Dumbbell Stiff-Leg Deadlift|92|61|deadlift|d
Dumbbell Bulgarian Split Squat|69|45|squat|d
Dumbbell Walking Lunge|58|37|squat|d
Alternating Reverse Dumbbell Lunge|63|41|squat|d
Alternating Reverse Barbell Lunge|178|110|squat|b
Dumbbell Step-Up|57|37|squat|d?
Leg Extension|219|135|squat|m
Seated Leg Curl|176|108|deadlift,squat|m
Lying Leg Curl|140|83|deadlift,squat|m
Hip Thrust|309|225|deadlift,squat|b
Pull-Through|131|89|deadlift|c
Hang Clean|189|116|deadlift|b
Standing Calf Raise|302|195|squat,deadlift|m
Dumbbell Standing Calf Raise|75|48|squat,deadlift|d
Seated Calf Raise|200|146|squat,deadlift|m
Leg Press Toe Press|434|296|squat,deadlift|m
Hip Abduction Machine|203|157|squat,deadlift|m
Hip Adduction Machine|218|147|squat,deadlift|m
Cable Crunch|144|106|press,squat|c
Machine Crunch|163|96|press,squat|m`.trim().split('\n').map(l => {
  const [name, m, f, refs, k] = l.split('|');
  return { name, avg: [+m, +f], refs: refs.split(','), kind: k[0], ours: k.endsWith('?'), id: findExercise(name, [])?.id, key: norm(name) };
});
const rowOf = (id, name) => TABLE.find(t => t.id === id) || TABLE.find(t => t.key === norm(name)) || null;
const PER = { d: 'In each hand.', s: 'One dumbbell.' };
const EXTRA = { 'Cable Fly': 'Both sides added together.', 'Low-to-High Crossover': 'Both sides added together.', 'Hi-to-Low Crossover': 'Both sides added together.', 'Cable Lateral Raise': 'Each side.', 'Spider Curl': 'For an EZ bar. With dumbbells, use about half in each hand.', 'Single-Leg Leg Press': 'One leg at a time.' };

/* ---------- reading the goal ---------- */
export function readReps(t) { // { lo, hi }, or null when it's timed or has no number
  if (/sec|min|amrap/i.test(t || '')) return null;
  const m = /(\d+)(?:\s*[-–]\s*(\d+))?/.exec(t || '');
  return m && +m[1] > 0 ? { lo: +m[1], hi: Math.max(+m[1], +(m[2] || m[1])) } : null;
}
// Reps left in the tank that the goal asks for. 2 when it doesn't say.
export function readEffort(t) {
  const s = t || '', pair = /(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?/.exec(s);
  if (/fail/i.test(s)) return 0;
  if (!pair || /%/.test(s)) return 2;
  const a = +pair[1], b = +(pair[2] || pair[1]);
  const left = /RIR|reserve/i.test(s) ? (a + b) / 2 : /RPE/i.test(s) ? 10 - (a < 5 ? b : (a + b) / 2) : 2; // a misprint like "RPE 1-9" counts as 9
  return Math.min(4, Math.max(0, left));
}
const grow = r => (r <= 1 ? 1 : 1 + r / 30);

/* ---------- finding your strength on this exercise ---------- */
// One set as an estimated max. Hitting the goal counts the reps it left in reserve; missing it means there were none.
function maxFrom(s, goal, body) {
  const g = readReps(goal.reps), left = g && goal.effort && s.r >= g.lo ? readEffort(goal.effort) : 0;
  return (body + (s.w || 0)) * grow(Math.min(15, s.r + left));
}
function ownSets(entries, body, bw) {
  let best = null;
  for (const e of entries) {
    let i = -1;
    for (const s of e.sets) {
      if (!s.drop) i++;
      if (s.drop || !s.done || !(s.r > 0) || (!bw && !(s.w > 0))) continue;
      const goal = targetFor(e, i), max = maxFrom(s, goal, bw ? body : 0);
      if (!best || max > best.max) best = { max, set: s, goal };
    }
  }
  return best;
}
const logged = (w, exId) => w.entries.filter(e => e.exId === exId);

// entry: the exercise in the workout. power: from strength(). Returns { sets, from, sure, note } or { none: reason }.
export function adviseFor({ entry, name, bw, workouts, active, profile, power, age = null, step = 5, now = Date.now() }) {
  const exId = entry.exId, body = profile?.body || 0, row = rowOf(exId, name), lift = liftOf(exId, name);
  const plan = [];
  let i = -1;
  entry.sets.forEach((s, si) => { if (s.drop) return; i++; if (!s.done) plan.push({ si, n: i + 1, goal: targetFor(entry, i), typed: s.r }); });
  if (!plan.length) return { none: 'done' };
  for (const p of plan) p.reps = readReps(p.goal.reps) || (p.goal.reps ? null : { lo: p.typed > 0 ? p.typed : 8, hi: p.typed > 0 ? p.typed : 8 });
  const timed = plan.every(p => !p.reps);
  if (timed) return { none: 'timed' };
  if (bw && !lift) return { none: 'body' };
  if (bw && !body) return { none: 'setup' };

  let max = null, from = null, sure = 'high', cut = 1, today = false, near = true;
  const mine = active ? ownSets(logged(active, exId), body, bw) : null;
  const past = workouts.filter(w => w.id !== active?.id && ownSets(logged(w, exId), body, bw)).sort((a, b) => b.start - a.start).slice(0, 3);
  if (mine) { max = mine.max; today = mine; from = { how: 'today', set: mine.set }; }
  else if (past.length) {
    const fresh = past.filter(w => past[0].start - w.start < 90 * DAY);
    const best = fresh.map(w => ({ ...ownSets(logged(w, exId), body, bw), start: w.start })).reduce((a, b) => (b.max > a.max ? b : a));
    const gap = (now - past[0].start) / DAY;
    max = best.max; from = { how: 'own', set: best.set, start: best.start, gap };
    if (gap > 28) { cut = 0.9; sure = 'medium'; }
  } else {
    if (!power?.ready) return { none: row || lift ? 'setup' : 'unknown' };
    const main = power.mains, own = lift && main[lift.cat];
    if (own) {
      max = own.max * lift.part;
      const same = own.exId === exId;
      from = { how: same ? 'told' : 'lifts', lifts: [own] }; sure = 'medium';
      if (!same) cut = 0.9;
      if (own.old) { cut = 0.85; sure = 'low'; }
    } else if (row || lift) {
      const sex = profile.sex === 'f' ? 1 : 0, refs = (row?.refs || []).filter(k => main[k]), used = refs.length ? refs : Object.keys(main);
      if (!used.length) return { none: 'setup' };
      // How you compare with the average lifter. Body weight hides most of the spread in pull-ups, so that one is stretched
      // out. Below average, smaller lifts fall off faster than big ones, so those come out a little lighter.
      const each = used.map(k => (main[k].max / MAIN[k][sex]) ** (k === 'pull' ? 1.85 : 1));
      const ratio = Math.min(each.reduce((a, b) => a + b, 0) / each.length, Math.min(...each) * 1.25); // when two lifts disagree, lean toward the weaker
      const avg = row ? row.avg[sex] : MAIN[lift.cat][sex] * lift.part;
      max = avg * Math.min(2, ratio < 1 ? ratio ** 1.15 : ratio);
      cut = 0.9; from = { how: 'lifts', lifts: used.map(k => main[k]) };
      sure = refs.length && !row?.ours && 'bds'.includes(row?.kind || 'x') && !used.some(k => main[k].old) ? 'medium' : 'low';
      if (used.some(k => main[k].old)) cut = 0.85;
    } else return { none: 'unknown' };
  }

  const own = from.how === 'today' || from.how === 'own';
  const sets = plan.filter(p => p.reps).map(p => {
    let left = readEffort(p.goal.effort);
    if (age != null && age < 18) left = Math.max(2, left); // teenagers keep a couple of reps in reserve
    const share = /(\d+(?:\.\d+)?)\s*%/.exec(p.goal.effort || ''), reach = p.reps.lo + left;
    if (own && Math.abs(reach - (from.set.r || 0)) > 6) near = false;
    const load = max * cut * (share && +share[1] >= 30 && +share[1] <= 100 ? +share[1] / 100 : 1 / grow(Math.min(20, reach))) - (bw ? body : 0);
    let w = (own && !today && cut === 1 ? Math.round(load / step + 1e-9) : Math.floor(load / step + 1e-9)) * step;
    if (today && p.reps.lo >= (readReps(today.goal.reps)?.lo || 0) && today.set.r <= (readReps(today.goal.reps)?.hi || today.set.r)) w = Math.min(w, Math.max(today.set.w || 0, 0)); // you're tiring, so don't add weight unless you beat the goal
    if (bw) return { ...p, w: w > 0 ? w : null, short: load < -0.05 * body };
    return { ...p, w: Math.max(w, step) };
  });
  if (own && !near && sure === 'high') sure = 'medium';
  const note = [row ? EXTRA[row.name] || PER[row.kind] : '', row && 'mc'.includes(row.kind) && !own ? 'Machines and cables vary a lot between gyms, so try an easy set first.' : '',
    (row?.kind === 'b' || (lift && !bw)) && sets.some(s => s.w < 45) && !/curl|extension|skull/i.test(name) ? 'A standard bar weighs 45 lbs on its own, so this needs a lighter one.' : ''].filter(Boolean);
  return { sets, from, sure, note, body: bw };
}
export const liftWords = list => list.map(l => LIFT_NAMES[l.cat]);

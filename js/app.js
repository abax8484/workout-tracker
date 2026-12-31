import { loadAll, write, settled } from './db.js';
import { LIBRARY, GROUPS, programPrompt } from './data.js';
import * as L from './logic.js';

/* ================= state ================= */
const S = { exercises: [], routines: [], programs: [], workouts: [], settings: { ...L.DEFAULTS }, active: null, meta: {} };
let tab = 'workout';
let stack = [{ v: 'workout' }];
let sel = null;            // which set is open for editing: { e, s }
let edit = null;           // copy of a finished workout while it is being edited
let draft = null;          // imported program waiting to be checked: { program, newEx }
let snap = null;           // a program day as it was when opened
const ui = { cues: new Set(), metric: 'weight', persisted: null, version: '', update: null, week: {} };
const $ = s => document.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const top = () => stack[stack.length - 1];

const ex = id => S.exercises.find(e => e.id === id) || draft?.newEx.find(e => e.id === id) || LIBRARY.find(e => e.id === id);
const exName = (id, fallback) => ex(id)?.name || fallback || 'Unknown exercise';
const isBW = id => !!ex(id)?.bodyweight;
let cache = null;
const stats = () => (cache ||= L.analyse(S.workouts, isBW));

async function save(...ops) {
  cache = null;
  try { await write(ops); return true; }
  catch (err) { console.error(err); toast('Couldn\'t save that. Export a backup in Settings, then close and reopen the app.', '', 8000); return false; }
}
const saveActive = () => save(S.active ? ['put', 'meta', { id: 'active', value: S.active }] : ['del', 'meta', 'active']);
const saveSettings = () => save(['put', 'meta', { id: 'settings', value: S.settings }]);

/* ================= formatting ================= */
const n = v => (v == null ? '–' : (Math.round(v * 100) / 100).toLocaleString('en-US'));
const date = (t, o = { month: 'short', day: 'numeric' }) => new Date(t).toLocaleDateString('en-US', new Date(t).getFullYear() === new Date().getFullYear() ? o : { ...o, year: 'numeric' });
const fullDate = t => new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const time = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const clock = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const mins = w => (w.end ? Math.max(1, Math.round((w.end - w.start) / 60000)) : 0);
const plural = (c, w) => c + ' ' + w + (c === 1 ? '' : 's');
const setText = (s, bw) => (s.w > 0 ? (bw ? '+' : '') + n(s.w) + ' lbs × ' : bw ? '' : n(s.w) + ' lbs × ') + n(s.r) + (bw && !s.w ? ' reps' : '');
const setsText = (sets, bw) => sets.map(s => (s.drop ? 'drop ' : '') + setText(s, bw)).join(', ');
const restText = r => (r == null ? '' : r === 0 ? 'no rest' : 'rest ' + (r % 60 ? clock(r) : r / 60 + ' min'));
const targetText = (i, sets = i.sets) => [plural(sets, 'set') + (i.reps ? ' of ' + i.reps : ''), i.effort, i.drop ? (i.drop === 'all' ? 'drop sets' : 'drop set at the end') : '', restText(i.rest)].filter(Boolean).join(' · ');
const recText = (k, r, bw) => (k === 'reps' ? plural(r.v, 'rep') : (k === 'weight' && bw ? '+' : '') + n(Math.round(r.v * 10) / 10) + ' lbs');

/* ================= small pieces ================= */
const I = {
  workout: '<path d="M3 9v6M6.5 6v12M17.5 6v12M21 9v6M6.5 12h11"/>', routines: '<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  progress: '<path d="M3 17l6-6 4 4 8-9M15 6h6v6"/>', history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/>', tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>',
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
const act = (a, ...x) => `data-a="${a}" data-x="${esc(x.join('|'))}"`;
const inp = (a, ...x) => `data-i="${a}" data-x="${esc(x.join('|'))}"`;
const btn = (label, cls, a, ...x) => `<button class="btn ${cls}" ${act(a, ...x)}>${esc(label)}</button>`;
const head = (title, { back = false, end = '' } = {}) => `<header class="${back ? 'sub' : ''}">${back ? `<button class="icon" ${act('back')} aria-label="Back">${svg('back')}</button>` : ''}<h1>${esc(title)}</h1>${end}</header>`;
const gear = `<button class="icon" ${act('go', 'settings')} aria-label="Settings">${svg('gear')}</button>`;
const row = (title, sub, end, a, ...x) => `<button class="row" ${act(a, ...x)}><span><b>${esc(title)}</b>${sub ? `<span class="mute small">${esc(sub)}</span>` : ''}</span>${end ? `<span class="end">${end}</span>` : ''}</button>`;
const field = (label, control) => `<label class="field"><span>${esc(label)}</span>${control}</label>`;
const stepper = (label, value, dn, up, input) => `<div class="stepper"><button class="step" ${dn} aria-label="Less ${esc(label)}">−</button><div><label>${esc(label)}</label><input ${input} aria-label="${esc(label)}" value="${value ?? ''}" placeholder="–" autocomplete="off"></div><button class="step" ${up} aria-label="More ${esc(label)}">+</button></div>`;

let toastTimer;
function toast(msg, cls = '', ms = 3200) {
  const t = $('#toast');
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(t);
  t.textContent = msg; t.className = 'on ' + cls;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = cls; }, ms);
}

// Opens a panel from the bottom. Resolves with whatever closeSheet() is given.
const sheets = [];
function sheet(html, full = false) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = full ? 'full' : '';
    d.innerHTML = `<div class="sheet">${html}</div>`;
    d.addEventListener('click', e => { if (e.target === d) closeSheet(null, d); });
    d.addEventListener('cancel', e => { e.preventDefault(); closeSheet(null, d); });
    document.body.append(d);
    sheets.push({ d, resolve });
    d.showModal();
  });
}
function closeSheet(value = null, d = sheets[sheets.length - 1]?.d) {
  const i = sheets.findIndex(s => s.d === d);
  if (i < 0) return;
  const [s] = sheets.splice(i, 1);
  if (d.contains($('#toast'))) document.body.append($('#toast'));
  d.close(); d.remove(); s.resolve(value);
}
const choose = (title, text, options) => sheet(`<h2>${esc(title)}</h2>${text ? `<p class="mute">${esc(text)}</p>` : ''}<div class="gap">${options.map(o => btn(o[0], o[2] || '', 'pick', o[1])).join('')}${btn('Cancel', '', 'pick', '')}</div>`);
const confirmSheet = async (title, text, label, cls = 'bad') => (await choose(title, text, [[label, 'yes', cls]])) === 'yes';

/* ================= picking an exercise ================= */
const allExercises = () => [...S.exercises, ...(draft?.newEx || []), ...LIBRARY];
function pickList(q) {
  const words = L.norm(q).split(' ').filter(Boolean), raw = q.trim().toLowerCase();
  const hit = e => !raw || [e.name, ...(e.aliases || [])].some(x => x.toLowerCase().includes(raw) || words.every(w => L.norm(x).includes(w)));
  const list = allExercises().filter(hit).sort((a, b) => a.name.localeCompare(b.name));
  const exact = raw && allExercises().some(e => L.norm(e.name) === L.norm(q));
  return (raw && !exact ? `<div class="gap" style="margin-bottom:14px">${btn(`Create “${q.trim()}”`, 'go', 'newExercise', q.trim())}</div>` : '') +
    GROUPS.map(g => {
      const r = list.filter(e => (GROUPS.includes(e.group) ? e.group : 'Other') === g);
      return r.length ? `<h2>${g}</h2><div class="list">${r.map(e => row(e.name, e.id.startsWith('lib-') ? '' : 'Your exercise', '', 'pick', e.id)).join('')}</div>` : '';
    }).join('') || '';
}
const pickExercise = title => sheet(`<div class="sticky"><div><h2>${esc(title)}</h2><button class="icon" ${act('pick', '')} aria-label="Close">${svg('close')}</button></div><input class="search" type="search" placeholder="Search or type a new name" aria-label="Search exercises" autocomplete="off" autocorrect="off" ${inp('search')}></div><div class="gap" style="margin:4px 0">${btn('Create my own exercise', '', 'newExercise', '')}</div><div id="picks">${pickList('')}</div>`, true);
const exerciseForm = (e, title, button) => sheet(`<h2>${esc(title)}</h2>
  ${field('Name', `<input id="xn" value="${esc(e.name)}" maxlength="80" autocomplete="off">`)}
  ${field('Muscle group', `<select id="xg">${GROUPS.map(g => `<option ${g === e.group ? 'selected' : ''}>${g}</option>`).join('')}</select>`)}
  <label class="toggle"><span><b>Bodyweight exercise</b><br><span class="mute small">Weight is optional and means added weight</span></span><input type="checkbox" id="xb" ${e.bodyweight ? 'checked' : ''}></label>
  <div class="gap" style="margin-top:12px">${btn(button, 'go', 'exerciseOk')}${btn('Cancel', '', 'pick', '')}</div>`);

/* ================= logging screen ================= */
const W = () => (top().v === 'edit' ? edit : S.active);
const isEdit = () => top().v === 'edit';
const saveW = () => { if (!isEdit()) saveActive(); };

function logCards(w) {
  return w.entries.map((e, ei) => {
    const bw = isBW(e.exId), last = L.lastTime(S.workouts, e.exId, e.label, w.start, w.id);
    const g = L.supersetOf(w.entries, ei);
    let count = 0;
    const rows = e.sets.map((s, si) => {
      if (!s.drop) count++;
      const name = s.drop ? 'Drop' : 'Set ' + count;
      if (sel && sel.e === ei && sel.s === si) {
        const t = L.targetFor(e, Math.max(0, count - 1));
        const goal = [t.reps && 'Goal: ' + t.reps, t.effort].filter(Boolean).join(' · ');
        return `<div class="panel"><div class="panel-top">${name}<span>${esc(s.drop ? 'Lighter weight, no rest' : goal)}</span></div>
          ${stepper(bw ? 'Added weight (lbs)' : 'Weight (lbs)', s.w, act('bump', ei, si, 'w', -1), act('bump', ei, si, 'w', 1), inp('set', ei, si, 'w') + ' inputmode="decimal"')}
          ${stepper('Reps', s.r, act('bump', ei, si, 'r', -1), act('bump', ei, si, 'r', 1), inp('set', ei, si, 'r') + ' inputmode="numeric"')}
          ${isEdit() ? '' : btn(s.done ? 'Undo this set' : s.drop ? 'Drop set done' : 'Set done', (s.done ? '' : 'go') + ' big', 'tick', ei, si)}
          <div class="two">${s.drop ? btn('Close', '', 'closeSet') : btn('Add drop set', '', 'addDrop', ei, si)}${btn('Remove set', 'bad', 'delSet', ei, si)}</div></div>`;
      }
      return `<button class="set num ${s.done && !isEdit() ? 'done' : ''}" ${act('open', ei, si)}><span>${name}</span><span>${s.w == null && !(bw && s.r) ? '<span class="mute">Tap to log</span>' : esc(setText(s, bw))}</span>${isEdit() ? '<span class="mute small">Edit</span>' : `<span class="st" aria-label="${s.done ? 'Done' : 'Not done'}">${s.done ? svg('tick') : ''}</span>`}</button>`;
    }).join('');
    return `<section class="card" data-e="${ei}"><div class="ex-head"><div>
        ${g.length > 1 ? `<p class="ss">Superset ${esc(e.superset)}, ${g.indexOf(ei) + 1} of ${g.length}</p>` : ''}
        <h3>${esc(exName(e.exId, e.name))}${e.label ? ` <span class="mute">(${esc(e.label)})</span>` : ''}</h3>
        ${e.target ? `<p class="mute small">${esc(targetText(e, e.target))}</p>` : ''}${e.warmup ? `<p class="mute small">Warm-up: ${esc(/^\d+(-\d+)?$/.test(e.warmup) ? e.warmup + (e.warmup === '1' ? ' set' : ' sets') : e.warmup)}</p>` : ''}</div>
        <button class="icon" ${act('entryMenu', ei)} aria-label="Options for ${esc(exName(e.exId, e.name))}">${svg('more')}</button></div>
      ${e.note ? `<button class="cue ${ui.cues.has(ei + e.exId) ? 'open' : ''}" ${act('cue', ei + e.exId)}><span>${esc(e.note)}</span></button>` : ''}
      <div class="last"><b>${last ? 'Last time, ' + date(last.start) + (last.label ? ` (${esc(last.label)})` : '') : 'Last time'}</b><span class="num">${last ? esc(setsText(last.sets, bw)) : 'Nothing logged yet'}</span></div>
      <div class="sets">${rows}</div><button class="add" ${act('addSet', ei)}>+ Add set</button></section>`;
  }).join('');
}

/* ================= screens ================= */
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const DAY = 864e5;
function notices() {
  let h = '';
  if (ui.update) h += `<div class="note"><b>An update is ready</b><p class="small">Your workouts stay exactly as they are.</p>${btn('Update now', 'go', 'update')}</div>`;
  if (isIOS && !standalone) h += `<div class="note"><b>Add this app to your Home Screen first</b><p class="small">In Safari, tap Share, then “Add to Home Screen”, and open it from there. The installed app keeps its own data, so anything you log here in Safari won't carry over.</p></div>`;
  const since = S.meta.lastBackup || S.workouts.reduce((m, w) => Math.min(m, w.start), Infinity);
  if (S.workouts.length >= 3 && Date.now() - since > 14 * DAY) h += `<div class="note"><b>Time for a backup</b><p class="small">${S.meta.lastBackup ? 'Your last one was ' + date(S.meta.lastBackup) + '.' : 'You haven\'t made one yet.'} It protects your workouts if you lose your phone or delete the app.</p>${btn('Back up now', 'go', 'export')}</div>`;
  return h;
}
const dayTitle = (p, w, d) => `${p.weeks[w].name}, ${p.weeks[w].days[d].name}`;

const V = {
  workout() {
    if (S.active) {
      const w = S.active;
      return head(w.name, { end: `<button class="icon" ${act('workoutMenu')} aria-label="Workout options">${svg('more')}</button>` }) +
        `<p class="mute" style="margin:-10px 0 14px">Started ${time(w.start)}</p>` + (ui.update ? notices() : '') +
        logCards(w) +
        `<div class="gap" style="margin-top:14px">${btn('Add exercise', '', 'addEntry')}${btn('Finish workout', 'go big', 'finish')}</div>`;
    }
    const progs = S.programs.map(p => ({ p, ...L.programPlace(p, S.workouts) })).filter(x => x.next).sort((a, b) => b.begun - a.begun || b.p.created - a.p.created);
    return head('Workout', { end: gear }) + notices() +
      progs.slice(0, 3).map(({ p, next, begun }) => `<section class="card"><p class="mute small">${esc(p.name)}</p><h3>${esc(dayTitle(p, next.w, next.d))}</h3><p class="mute small" style="margin:2px 0 12px">${plural(p.weeks[next.w].days[next.d].items.length, 'exercise')}</p>${btn(begun ? 'Start next workout' : 'Start program', 'go big', 'startDay', p.id, next.w, next.d)}</section>`).join('') +
      (S.routines.length ? `<h2>Your routines</h2><div class="list">${S.routines.map(r => `<div class="split">${row(r.name, plural(r.items.length, 'exercise'), '', 'go', 'routine', r.id)}${btn('Start', progs.length ? '' : 'go', 'startRoutine', r.id)}</div>`).join('')}</div>` : '') +
      `<div class="gap" style="margin-top:16px">${btn('Start an empty workout', progs.length || S.routines.length ? '' : 'go big', 'startEmpty')}${!progs.length && !S.routines.length ? btn('Create a routine', '', 'newRoutine') + btn('Add a program from a PDF', '', 'go', 'import') : ''}</div>`;
  },
  routines() {
    return head('Routines', { end: gear }) + `<h2 style="margin-top:0">Your routines</h2>` +
      (S.routines.length ? `<div class="list">${S.routines.map(r => row(r.name, r.items.map(i => exName(i.exId)).slice(0, 3).join(', ') || 'No exercises yet', '', 'go', 'routine', r.id)).join('')}</div>` : `<p class="empty">Save the workouts you repeat, like Push Day, and start them with one tap.</p>`) +
      `<div class="gap" style="margin-top:12px">${btn('New routine', 'go', 'newRoutine')}</div><h2>Programs</h2>` +
      (S.programs.length ? `<div class="list">${S.programs.map(p => { const { done } = L.programPlace(p, S.workouts); const t = p.weeks.reduce((a, w) => a + w.days.length, 0); return row(p.name, `${plural(p.weeks.length, 'week')}, ${done.size} of ${t} workouts done`, '', 'go', 'program', p.id); }).join('')}</div>` : `<p class="empty">Turn a program PDF into workouts you can follow week by week.</p>`) +
      `<div class="gap" style="margin-top:12px">${btn('Add program', '', 'go', 'import')}</div>`;
  },
  routine({ id }) {
    const r = S.routines.find(r => r.id === id);
    if (!r) return missing();
    return head('Edit routine', { back: true }) + field('Name', `<input value="${esc(r.name)}" maxlength="80" autocomplete="off" ${inp('dayName')}>`) + items(r) +
      `<div class="gap" style="margin-top:20px">${btn('Start this workout', 'go big', 'startRoutine', id)}${btn('Make a copy', '', 'copyRoutine', id)}${btn('Delete routine', 'bad', 'delRoutine', id)}</div>`;
  },
  program({ id }) {
    const p = S.programs.find(p => p.id === id);
    if (!p) return missing();
    const place = L.programPlace(p, S.workouts);
    const w = Math.min(ui.week[id] ?? place.next?.w ?? 0, p.weeks.length - 1);
    return head(p.name, { back: true }) + (p.notes ? `<p class="mute" style="margin-bottom:12px">${esc(p.notes)}</p>` : '') + weekTabs(p, w, id) +
      `<div class="list">${p.weeks[w].days.map((d, i) => `<div class="split">${row(d.name, plural(d.items.length, 'exercise') + (place.done.has(w + '.' + i) ? ', done' : ''), '', 'go', 'day', id, w, i)}${btn(place.done.has(w + '.' + i) ? 'Repeat' : 'Start', place.next && place.next.w === w && place.next.d === i ? 'go' : '', 'startDay', id, w, i)}</div>`).join('')}</div>` +
      `<div class="gap" style="margin-top:20px">${place.begun ? btn('Start the program over', '', 'restartProgram', id) : ''}${btn('Rename program', '', 'renameProgram', id)}${btn('Delete program', 'bad', 'delProgram', id)}</div>`;
  },
  day({ id, w, d }) {
    const p = prog(id), day = p?.weeks[w]?.days[d];
    if (!day) return missing();
    const same = sameLater(p, +w, +d);
    return head(p.weeks[w].name, { back: true }) + field('Name', `<input value="${esc(day.name)}" maxlength="80" autocomplete="off" ${inp('dayName')}>`) +
      (same.length ? `<div class="note"><b>Make the same change later on?</b><p class="small">${esc(same.map(i => p.weeks[i].name).join(', '))} had this same workout.</p>${btn('Change ' + (same.length > 1 ? 'those weeks' : 'that week') + ' too', 'go', 'spread')}</div>` : '') + items(day) +
      (id === 'draft' ? `<div class="gap" style="margin-top:20px">${btn('Back to preview', '', 'back')}</div>` : `<div class="gap" style="margin-top:20px">${btn('Start this workout', 'go big', 'startDay', id, w, d)}</div>`);
  },
  import() {
    return head('Add program', { back: true }) + `<section class="card"><h3>1. Get the instructions</h3><p class="mute small" style="margin:6px 0 12px">Copy them, open the Claude app, attach your program PDF, paste, and send.</p>${btn('Copy instructions', 'go', 'copyPrompt')}</section>
      <section class="card"><h3>2. Bring back the answer</h3><p class="mute small" style="margin:6px 0 12px">Copy Claude's whole answer and paste it here, or choose a program file.</p>
      ${field('Claude\'s answer', `<textarea id="paste" placeholder="Paste here" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></textarea>`)}
      <div class="gap">${btn('Check this program', '', 'readPaste')}${btn('Choose a program file', '', 'fileProgram')}</div></section>
      <p class="mute small" style="margin-top:14px">You can check everything before it's saved. This step needs internet; the rest of the app doesn't.</p>`;
  },
  preview() {
    if (!draft) return missing();
    const p = draft.program, w = Math.min(ui.week.draft ?? 0, p.weeks.length - 1), used = usedNew();
    return head('Check program', { back: true }) + field('Name', `<input value="${esc(p.name)}" maxlength="100" autocomplete="off" ${inp('draftName')}>`) +
      `<p class="mute small" style="margin-bottom:12px">${plural(p.weeks.length, 'week')}, ${plural(p.weeks.reduce((a, x) => a + x.days.length, 0), 'workout')}. Tap a workout to check or fix it.</p>` + weekTabs(p, w, 'draft') +
      `<div class="list">${p.weeks[w].days.map((d, i) => row(d.name, d.items.map(x => exName(x.exId)).join(', '), '', 'go', 'day', 'draft', w, i)).join('')}</div>` +
      (used.length ? `<h2>New exercises</h2><p class="mute small" style="margin:-4px 0 10px">These aren't in your list yet and will be added. If one is really an exercise you already have, tap it to match them.</p><div class="list">${used.map(e => row(e.name, e.bodyweight ? 'Bodyweight' : '', 'Match', 'match', e.id)).join('')}</div>` : '') +
      `<div class="gap" style="margin-top:20px">${btn('Save program', 'go big', 'saveDraft')}${btn('Discard', 'bad', 'dropDraft')}</div>`;
  },
  progress() {
    const { ex: h } = stats();
    const ids = Object.keys(h).sort((a, b) => h[b].sessions.at(-1).start - h[a].sessions.at(-1).start);
    const rest = S.exercises.filter(e => !h[e.id]).sort((a, b) => a.name.localeCompare(b.name));
    return head('Progress', { end: gear }) +
      (ids.length ? `<div class="list">${ids.map(id => { const b = h[id].best, k = b.weight ? 'weight' : 'reps'; return row(exName(id), plural(h[id].sessions.length, 'workout') + ', last ' + date(h[id].sessions.at(-1).start), b[k] ? `<span class="num">${esc(recText(k, b[k], isBW(id)))}</span><br><span class="small">best</span>` : '', 'go', 'exercise', id); }).join('')}</div>` : `<p class="empty">Finish a workout and each exercise shows up here with its chart and records.</p>`) +
      (rest.length ? `<h2>Your exercises, not logged yet</h2><div class="list">${rest.map(e => row(e.name, e.group, '', 'go', 'exercise', e.id)).join('')}</div>` : '');
  },
  exercise({ id }) {
    const h = stats().ex[id], bw = isBW(id), mine = S.exercises.some(e => e.id === id);
    let body = '';
    if (h) {
      const kinds = Object.keys(L.KINDS).filter(k => h.best[k]);
      const metrics = metricList(h);
      if (!metrics.some(m => m[0] === ui.metric)) ui.metric = metrics[0]?.[0];
      body = `<section class="card"><h3>Records</h3><div class="recs">${kinds.map(k => `<div><span>${L.KINDS[k]}<br><span class="mute small">${date(h.best[k].start)}</span></span><span><strong>${esc(recText(k, h.best[k], bw))}</strong>${k === 'weight' ? '' : `<span class="mute small">${k === 'e1rm' ? 'from ' : 'at '}${esc(setText(h.best[k].set, bw))}</span>`}</span></div>`).join('')}</div></section>
        <section class="card"><div class="seg">${metrics.map(([k, l]) => `<button ${act('metric', k)} aria-pressed="${k === ui.metric}">${l}</button>`).join('')}</div><div id="chart"></div></section>
        <h2>Every workout</h2><div class="list">${[...h.sessions].reverse().map(s => row(fullDate(s.start), setsText(s.sets, bw), '', 'go', 'session', s.id)).join('')}</div>`;
    } else body = `<p class="empty">Nothing logged yet.</p>`;
    return head(exName(id), { back: true }) + body + (mine ? `<div class="gap" style="margin-top:20px">${btn('Edit exercise', '', 'editExercise', id)}${h || inUse(id) ? '' : btn('Delete exercise', 'bad', 'delExercise', id)}</div>` : '');
  },
  history() {
    const list = [...S.workouts].sort(L.byStart).reverse(), { prs } = stats();
    let month = '', h = '';
    for (const w of list) {
      const m = new Date(w.start).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      if (m !== month) { h += (month ? '</div>' : '') + `<h2>${m}</h2><div class="list">`; month = m; }
      const c = prs[w.id]?.length;
      h += row(w.name, `${new Date(w.start).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })}, ${plural(w.entries.length, 'exercise')}`, c ? `<span class="badge">${plural(c, 'record')}</span>` : '', 'go', 'session', w.id);
    }
    return head('History', { end: gear }) + (h ? h + '</div>' : `<p class="empty">Finished workouts are listed here. You can edit or delete any of them.</p>`);
  },
  session({ id, fresh }) {
    const w = S.workouts.find(w => w.id === id);
    if (!w) return missing();
    const prs = stats().prs[id] || [], sets = w.entries.flatMap(e => e.sets), vol = L.volume(sets);
    return head(fresh ? 'Workout saved' : w.name, { back: true }) +
      `<section class="card">${fresh ? `<h3>${esc(w.name)}</h3>` : ''}<p>${fullDate(w.start)}, ${time(w.start)}</p><p class="mute">${[mins(w) ? mins(w) + ' min' : '', plural(sets.length, 'set'), vol ? n(vol) + ' lbs lifted in total' : ''].filter(Boolean).join(' · ')}</p>
      ${prs.length ? `<div style="margin-top:12px">${prs.map(p => `<p class="pr"><span class="badge">Record</span><span><b>${esc(exName(p.exId))}</b><br>${L.KINDS[p.kind]}: ${esc(recText(p.kind, p, isBW(p.exId)))}</span></p>`).join('')}</div>` : ''}${w.notes ? `<p style="margin-top:12px;white-space:pre-wrap">${esc(w.notes)}</p>` : ''}</section>` +
      `<h2>Exercises</h2><div class="list">${w.entries.map(e => row(exName(e.exId, e.name) + (e.label ? ` (${e.label})` : ''), setsText(e.sets, isBW(e.exId)), '', 'go', 'exercise', e.exId)).join('')}</div>` +
      `<div class="gap" style="margin-top:20px">${fresh ? btn('Done', 'go big', 'back') : ''}${btn('Edit workout', '', 'editWorkout', id)}${btn('Delete workout', 'bad', 'delWorkout', id)}</div>`;
  },
  edit() {
    if (!edit) return missing();
    const d = new Date(edit.start - new Date(edit.start).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    return head('Edit workout', { back: true }) + field('Name', `<input value="${esc(edit.name)}" maxlength="100" autocomplete="off" ${inp('editName')}>`) + field('Date and time', `<input type="datetime-local" value="${d}" ${inp('editDate')}>`) +
      logCards(edit) + `<div style="margin-top:14px">${field('Notes', `<textarea ${inp('editNotes')}>${esc(edit.notes)}</textarea>`)}</div><div class="gap">${btn('Add exercise', '', 'addEntry')}${btn('Save changes', 'go big', 'saveEdit')}${btn('Cancel', '', 'back')}</div>`;
  },
  settings() {
    const s = S.settings, seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button ${act('setting', k, v)} aria-pressed="${String(s[k]) === String(v)}">${l}</button>`).join('')}</div>`;
    return head('Settings', { back: true }) + (ui.update ? notices() : '') +
      `<section class="card"><h3 style="margin-bottom:10px">Appearance</h3>${seg('theme', [['auto', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']])}</section>
      <section class="card"><label class="toggle"><span><b>Rest timer</b><br><span class="mute small">Starts when you finish a set</span></span><input type="checkbox" ${inp('timerOn')} ${s.timer ? 'checked' : ''}></label>
      ${s.timer ? `<div class="stepper" style="margin:10px 0 6px"><button class="step" ${act('rest', -15)} aria-label="Shorter rest">−</button><div style="text-align:center"><label>Rest time</label><strong class="num" style="font-size:28px">${clock(s.rest)}</strong></div><button class="step" ${act('rest', 15)} aria-label="Longer rest">+</button></div><p class="mute small">Programs with their own rest times use those instead. The timer can't alert you while your phone is locked.</p>` : ''}</section>
      <section class="card"><h3 style="margin-bottom:10px">Weight + and − buttons change by</h3>${seg('step', [[2.5, '2.5 lbs'], [5, '5 lbs'], [10, '10 lbs']])}</section>
      <section class="card"><h3>Backup</h3><p class="mute small" style="margin:6px 0 12px">Saves everything to one file: workouts, routines, programs and settings. Keep it in iCloud Drive or email it to yourself. ${S.meta.lastBackup ? 'Last backup: ' + fullDate(S.meta.lastBackup) + '.' : 'No backup made yet.'}</p>
      <div class="gap">${btn('Export backup', 'go', 'export')}${btn('Import backup', '', 'import')}${S.meta.undo ? btn('Undo last import', '', 'undoImport') : ''}</div></section>
      <section class="card"><h3>Storage</h3><p class="mute small" style="margin-top:6px">${plural(S.workouts.length, 'workout')} saved on this device. ${ui.persisted ? 'Persistent storage is on, so your phone won\'t clear your data to free up space.' : 'Persistent storage isn\'t on yet. Your data is saved, but your phone could clear it if you run very low on space, so keep a recent backup.'} Deleting the app from your Home Screen can delete your data.</p>${ui.persisted ? '' : `<div class="gap" style="margin-top:12px">${btn('Ask for persistent storage', '', 'persist')}</div>`}</section>
      <p class="mute small" style="text-align:center;margin-top:18px">${ui.version ? 'Version ' + esc(ui.version) : ''}</p>`;
  },
};
const missing = () => head('Not found', { back: true }) + `<p class="empty">This has been deleted.</p>`;
const prog = id => (id === 'draft' ? draft?.program : S.programs.find(p => p.id === id));
const weekTabs = (p, w, id) => (p.weeks.length < 2 ? `<h2>${esc(p.weeks[0].name)}</h2>` : `<div class="weeks">${p.weeks.map((x, i) => `<button ${act('week', id, i)} aria-pressed="${i === w}">${esc(p.weeks.length > 5 ? x.name.replace(/^Week /, 'Wk ') : x.name)}</button>`).join('')}</div>`);
const items = d => `<h2>Exercises</h2>` + (d.items.length ? `<div class="list">${d.items.map((i, k) => row(exName(i.exId) + (i.label ? ` (${i.label})` : ''), (i.superset ? 'Superset ' + i.superset + ' · ' : '') + targetText(i), 'Edit', 'item', k)).join('')}</div>` : `<p class="empty">Add the first exercise.</p>`) + `<div class="gap" style="margin-top:12px">${btn('Add exercise', d.items.length ? '' : 'go', 'addItem')}</div>`;
const usedNew = () => { const u = new Set(draft.program.weeks.flatMap(w => w.days.flatMap(d => d.items.map(i => i.exId)))); return draft.newEx.filter(e => u.has(e.id)); };
const inUse = id => [...S.routines, ...S.programs.flatMap(p => p.weeks.flatMap(w => w.days))].some(d => d.items.some(i => i.exId === id)) || !!S.active?.entries.some(e => e.exId === id);
const metricList = h => [['weight', 'Weight'], ['e1rm', 'Est. max'], ['reps', 'Reps'], ['volume', 'Volume']].filter(([k]) => h.sessions.some(s => (k === 'volume' ? s.volume : s.best[k]?.v) > 0));

// The day being edited: a saved routine, a program day, or a day in an import preview.
function currentDay() {
  const t = top();
  return t.v === 'routine' ? S.routines.find(r => r.id === t.id) : prog(t.id)?.weeks[t.w]?.days[t.d];
}
function saveDay() {
  const t = top();
  if (t.v === 'routine') save(['put', 'routines', currentDay()]);
  else if (t.id !== 'draft') save(['put', 'programs', prog(t.id)]);
}
function sameLater(p, w, d) {
  if (!snap || JSON.stringify(p.weeks[w].days[d].items) === snap) return [];
  return p.weeks.map((x, i) => i).filter(i => i > w && p.weeks[i].days[d] && JSON.stringify(p.weeks[i].days[d].items) === snap);
}

/* ================= drawing the screen ================= */
function render({ keep = true } = {}) {
  const y = scrollY, f = document.activeElement?.dataset?.a ? [document.activeElement.dataset.a, document.activeElement.dataset.x] : null;
  const wk = $('.weeks')?.scrollLeft;
  $('#app').innerHTML = V[top().v](top());
  $('#nav').innerHTML = [['workout', 'Workout'], ['routines', 'Routines'], ['progress', 'Progress'], ['history', 'History']].map(([k, l]) => `<button ${act('tab', k)} ${tab === k ? 'aria-current="page"' : ''}>${svg(k)}${l}</button>`).join('');
  if (top().v === 'exercise') drawChart(top().id);
  scrollTo(0, keep ? y : 0);
  const weeks = $('.weeks');
  if (weeks) { const on = weeks.querySelector('[aria-pressed=true]'); weeks.scrollLeft = keep && wk != null ? wk : on.offsetLeft - weeks.clientWidth / 2 + 30; }
  if (keep && f) [...document.querySelectorAll(`#app [data-a="${f[0]}"]`)].find(b => b.dataset.x === f[1])?.focus({ preventScroll: true });
  tickTimer();
}
function go(v, params = {}) { top().y = scrollY; stack.push({ v, ...params }); render({ keep: false }); }
function back() {
  const was = stack.pop();
  if (was.v === 'edit') { edit = null; sel = null; }
  if (was.v === 'day') snap = null;
  if (!stack.length) stack = [{ v: tab }];
  render({ keep: false });
  scrollTo(0, top().y || 0);
}
function goTab(k) {
  if (stack.some(s => s.v === 'edit')) sel = null;
  tab = k; stack = [{ v: k }]; edit = null; snap = null; draft = null;
  if (S.active && !S.active.entries[sel?.e]?.sets[sel?.s]) sel = L.resumeAt(S.active.entries);
  render({ keep: false });
  if (k === 'workout' && S.active) showOpenSet();
}
// Ask before leaving a screen that has unsaved work on it.
async function mayLeave(all) {
  if (edit && (all || isEdit()) && JSON.stringify(edit) !== JSON.stringify(S.workouts.find(w => w.id === edit.id)))
    return confirmSheet('Leave without saving?', 'Your changes to this workout will be lost.', 'Leave without saving');
  if (draft && (all || top().v === 'preview')) return confirmSheet('Discard this program?', 'It hasn\'t been saved yet.', 'Discard');
  return true;
}
function applyTheme() {
  const t = S.settings.theme, dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name=theme-color]').content = dark ? '#101214' : '#f2f3f0';
}

/* ================= chart ================= */
function drawChart(id) {
  const box = $('#chart'), h = stats().ex[id];
  if (!box || !h || !ui.metric) return;
  const k = ui.metric, pts = h.sessions.map(s => ({ t: s.start, v: k === 'volume' ? s.volume : s.best[k]?.v || 0 })).filter(p => p.v > 0);
  const Wd = box.clientWidth || 310, H = 210, R = 12, T = 14, B = 26;
  let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  if (lo === hi) { lo = Math.max(0, lo - (k === 'reps' ? 2 : 10)); hi += k === 'reps' ? 2 : 10; }
  const raw = (hi - lo) / 3, mag = 10 ** Math.floor(Math.log10(raw));
  const st = Math.max(k === 'reps' ? 1 : 0, [1, 2, 2.5, 5, 10].map(m => m * mag).find(m => m >= raw));
  lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st;
  const ticks = []; for (let v = lo; v <= hi + st / 2; v += st) ticks.push(v);
  const Lf = 14 + 8 * Math.max(...ticks.map(t => n(t).length));
  const t0 = pts[0].t, t1 = pts.at(-1).t;
  const x = t => (t1 === t0 ? (Lf + Wd - R) / 2 : Lf + 6 + (t - t0) / (t1 - t0) * (Wd - R - Lf - 6)), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const unit = v => (k === 'reps' ? plural(v, 'rep') : n(Math.round(v * 10) / 10) + ' lbs');
  const label = { weight: 'Heaviest set', e1rm: 'Estimated 1-rep max', reps: 'Most reps in a set', volume: 'Total lifted (weight × reps)' }[k];
  box.innerHTML = `<div class="read"><strong></strong><span class="mute small"></span></div><p class="mute small">${label}</p>
    <svg class="chart" viewBox="0 0 ${Wd} ${H}" role="img" tabindex="0" aria-label="${label} over time, from ${unit(pts[0].v)} on ${date(t0)} to ${unit(pts.at(-1).v)} on ${date(t1)}">
    ${ticks.map(v => `<line x1="${Lf}" x2="${Wd - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${Lf - 8}" y="${y(v) + 4}" text-anchor="end">${n(v)}</text>`).join('')}
    ${t1 === t0 ? `<text x="${x(t0)}" y="${H - 6}" text-anchor="middle">${date(t0)}</text>` : `<text x="${Lf}" y="${H - 6}">${date(t0)}</text><text x="${Wd - R}" y="${H - 6}" text-anchor="end">${date(t1)}</text>`}
    <line class="cross" y1="${T}" y2="${H - B}" stroke="var(--mute)"/>
    <path d="M${pts.map(p => x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1)).join('L')}" fill="none" stroke="var(--data)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${pts.length <= 25 ? pts.map(p => `<circle cx="${x(p.t)}" cy="${y(p.v)}" r="4" fill="var(--data)" stroke="var(--card)" stroke-width="2"/>`).join('') : ''}
    <circle class="dot" r="6" fill="var(--data)" stroke="var(--card)" stroke-width="2"/></svg>`;
  let at = pts.length - 1;
  const s = box.querySelector('svg');
  const show = i => {
    at = Math.min(pts.length - 1, Math.max(0, i));
    const p = pts[at], px = x(p.t);
    box.querySelector('.read strong').textContent = unit(p.v);
    box.querySelector('.read span').textContent = fullDate(p.t);
    s.querySelector('.cross').setAttribute('x1', px); s.querySelector('.cross').setAttribute('x2', px);
    s.querySelector('.dot').setAttribute('cx', px); s.querySelector('.dot').setAttribute('cy', y(p.v));
  };
  const near = e => { const r = s.getBoundingClientRect(), mx = (e.clientX - r.left) * Wd / r.width; let b = 0; pts.forEach((p, i) => { if (Math.abs(x(p.t) - mx) < Math.abs(x(pts[b].t) - mx)) b = i; }); show(b); };
  s.onpointerdown = s.onpointermove = near;
  s.onkeydown = e => { if (e.key === 'ArrowLeft') show(at - 1); if (e.key === 'ArrowRight') show(at + 1); };
  show(at);
}

/* ================= rest timer ================= */
// Uses the finish time, not a running count, so it is still right after switching apps.
function startTimer(sec) { S.active.timer = sec > 0 ? { end: Date.now() + sec * 1000, total: sec } : null; }
function tickTimer() {
  const t = S.active?.timer, el = $('#timer');
  const show = !!t && S.settings.timer && Date.now() - t.end < 10 * 60000;
  document.body.classList.toggle('timing', show);
  el.hidden = !show;
  if (!show) return;
  const left = Math.ceil((t.end - Date.now()) / 1000), over = left <= 0;
  el.classList.toggle('over', over);
  if (!el.firstChild || el.dataset.over !== String(over)) {
    el.dataset.over = over;
    el.innerHTML = `<strong><small>${over ? 'Rest is over' : 'Rest'}</small><span></span></strong>${over ? '' : `<button ${act('timer', -15)} aria-label="15 seconds less">−15</button><button ${act('timer', 15)} aria-label="15 seconds more">+15</button>`}<button ${act('timer', 0)}>${over ? 'Close' : 'Skip'}</button><i></i>`;
  }
  el.querySelector('strong span').textContent = over ? 'Next set' : clock(left);
  el.querySelector('i').style.width = over ? '0' : Math.min(100, left / t.total * 100) + '%';
}
setInterval(tickTimer, 250);

/* ================= actions ================= */
async function start(name, list, source = {}) {
  if (S.active) {
    const c = await choose('You have a workout in progress', `“${S.active.name}” isn't finished yet.`, [['Go back to it', 'resume', 'go'], ['Discard it and start this one', 'new', 'bad']]);
    if (c === 'resume') return goTab('workout');
    if (c !== 'new') return;
  }
  const entries = list.map(i => L.makeEntry(i, exName(i.exId), L.lastTime(S.workouts, i.exId, i.label)));
  S.active = { id: L.uid(), name, start: Date.now(), end: null, notes: '', source: { routineId: null, programId: null, w: null, d: null, ...source }, entries };
  ui.cues.clear();
  saveActive();
  askPersist();
  goTab('workout');
  if (!entries.length) A.addEntry();
}
async function askPersist() {
  try { ui.persisted = (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false; } catch { ui.persisted = false; }
}
function showOpenSet() {
  requestAnimationFrame(() => {
    const p = $('.panel'); if (!p) return;
    const box = p.getBoundingClientRect(), low = innerHeight - $('#nav').offsetHeight - ($('#timer').hidden ? 0 : $('#timer').offsetHeight) - 12;
    // On small phones the whole panel can't fit, so make sure the main button does.
    const end = box.height < low - 12 ? box.bottom : (p.querySelector('.big') || p).getBoundingClientRect().bottom;
    const by = end > low ? end - low : box.top < 12 ? Math.max(box.top - 60, end - low) : 0;
    if (by) scrollBy({ top: by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
}
function setValue(ei, si, k, v) {
  const e = W().entries[ei], s = e.sets[si], old = s[k];
  s[k] = v;
  // Changing the weight also changes the sets after it that still had the same weight.
  if (k === 'w' && !isEdit() && !s.drop) for (let i = si + 1; i < e.sets.length; i++) { const x = e.sets[i]; if (!x.done && !x.drop && x.w === old) x.w = v; }
  saveW();
}
const blankItem = exId => L.cleanItem({ exId, sets: 3, reps: '8-12' });

const A = {
  async tab(k) { if (await mayLeave(true)) goTab(k); },
  async back() { if (!await mayLeave(false)) return; if (top().v === 'preview') draft = null; back(); },
  go(v, a, b, c) {
    if (v === 'day') { snap = JSON.stringify(prog(a).weeks[b].days[c].items); return go('day', { id: a, w: b, d: c }); }
    go(v, a ? { id: a } : {});
  },
  pick: v => closeSheet(v || null),
  async newExercise(...parts) {
    const name = parts.join('|');
    const id = await exerciseForm({ name, group: 'Chest', bodyweight: false }, 'New exercise', 'Create exercise');
    if (id) closeSheet(id);
  },
  exerciseOk() {
    const name = $('#xn').value.trim(), id = $('#xn').dataset.id;
    if (!name) return toast('Type a name first.');
    const same = allExercises().find(e => e.id !== id && L.norm(e.name) === L.norm(name));
    if (same && !id) { toast(`“${same.name}” is already in your list, so I used that.`); return closeSheet(same.id); }
    if (same) return toast(`You already have “${same.name}”.`);
    const e = { id: id || 'c-' + L.uid(), name, group: $('#xg').value, bodyweight: $('#xb').checked };
    S.exercises = [...S.exercises.filter(x => x.id !== e.id), e];
    save(['put', 'exercises', e]);
    closeSheet(e.id);
  },
  async editExercise(id) {
    const p = exerciseForm(ex(id), 'Edit exercise', 'Save');
    $('#xn').dataset.id = id;
    await p; render();
  },
  async delExercise(id) {
    if (!await confirmSheet('Delete this exercise?', exName(id), 'Delete exercise')) return;
    S.exercises = S.exercises.filter(e => e.id !== id); save(['del', 'exercises', id]); back();
  },

  startEmpty: () => start('Workout', []),
  startRoutine(id) { const r = S.routines.find(r => r.id === id); r.items.length ? start(r.name, r.items, { routineId: id }) : toast('Add an exercise to this routine first.'); },
  startDay(id, w, d) { const p = prog(id); start(dayTitle(p, w, d), p.weeks[w].days[d].items, { programId: id, w: +w, d: +d }); },

  open(e, s) { sel = { e: +e, s: +s }; render(); showOpenSet(); },
  closeSet() { sel = null; render(); },
  bump(e, s, k, dir) {
    const v = W().entries[e].sets[s][k], step = k === 'w' ? S.settings.step : 1;
    setValue(+e, +s, k, Math.max(0, Math.round(((v || 0) + dir * step) * 100) / 100)); render();
  },
  tick(ei, si) {
    ei = +ei; si = +si;
    const w = S.active, e = w.entries[ei], s = e.sets[si], bw = isBW(e.exId);
    if (s.done) { s.done = false; saveActive(); return render(); }
    if (!(s.r > 0)) return toast('Enter how many reps you did.');
    if (s.w == null && !bw) return toast('Enter the weight first. Use 0 if there was none.');
    const others = w.entries.filter(x => x.exId === e.exId).flatMap(x => x.sets).filter(x => x.done);
    const prev = L.join(stats().ex[e.exId]?.best || {}, L.bests(others, bw));
    s.done = true;
    $('#toast').className = '';
    const won = stats().ex[e.exId] ? L.beaten(prev, L.bests([s], bw)) : [];
    const g = L.supersetOf(w.entries, ei), next = L.nextSet(w.entries, ei, si);
    const drop = next && w.entries[next.e].sets[next.s];
    if (drop?.drop && next.e === ei && drop.w == null && s.w) drop.w = Math.round(s.w / 2 / 5) * 5;
    const rest = e.rest ?? (g.length > 1 && ei !== g.at(-1) ? 0 : S.settings.rest);
    startTimer(next && S.settings.timer && !(drop?.drop && next.e === ei) ? rest : 0);
    sel = next;
    saveActive(); render(); showOpenSet();
    if (won.length) toast('New record! ' + won.map(k => L.KINDS[k] + ': ' + recText(k, L.bests([s], bw)[k], bw)).join(', '), 'pr', 4500);
    else if (!next) toast('All sets done. Tap Finish workout when you\'re ready.');
  },
  addSet(ei) {
    const e = W().entries[ei], p = [...e.sets].reverse().find(s => !s.drop);
    e.sets.push({ w: p?.w ?? null, r: p?.r ?? null, done: isEdit() }); sel = { e: +ei, s: e.sets.length - 1 }; saveW(); render(); showOpenSet();
  },
  addDrop(ei, si) {
    const e = W().entries[ei], s = e.sets[si];
    e.sets.splice(+si + 1, 0, { w: s.w ? Math.round(s.w / 2 / 5) * 5 : null, r: s.r, done: isEdit(), drop: true });
    if (s.done) sel = { e: +ei, s: +si + 1 }; else toast('Drop set added after this one.');
    saveW(); render(); showOpenSet();
  },
  delSet(ei, si) { W().entries[ei].sets.splice(si, 1); sel = null; saveW(); render(); },
  cue(k) { ui.cues.has(k) ? ui.cues.delete(k) : ui.cues.add(k); render(); },
  async addEntry() {
    const id = await pickExercise('Add exercise'); const w = W();
    if (!id || !w) return;
    const i = blankItem(id), en = L.makeEntry(i, exName(id), L.lastTime(S.workouts, id, '', w.start, w.id));
    en.target = 0; en.reps = '';
    if (isEdit()) en.sets = [{ w: null, r: null, done: true }];
    w.entries.push(en); sel = { e: w.entries.length - 1, s: 0 }; saveW(); render(); showOpenSet();
  },
  async entryMenu(ei) {
    ei = +ei;
    const w = W(), e = w.entries[ei], subs = e.subs || [];
    const c = await choose(exName(e.exId, e.name), subs.length ? 'Swapping keeps the same sets and reps.' : '', [
      ...subs.map((s, i) => ['Swap for ' + s, 'sub' + i]), ['Swap for another exercise', 'swap'],
      ...(isEdit() ? [] : [['See progress and records', 'progress']]),
      ...(ei > 0 ? [['Move up', 'up']] : []), ...(ei < w.entries.length - 1 ? [['Move down', 'down']] : []), ['Remove from workout', 'del', 'bad']]);
    if (!c) return;
    if (c === 'progress') return go('exercise', { id: e.exId });
    if (c === 'up' || c === 'down') { const t = ei + (c === 'up' ? -1 : 1); [w.entries[ei], w.entries[t]] = [w.entries[t], e]; }
    else if (c === 'del') {
      if (e.sets.some(s => s.done) && !await confirmSheet('Remove ' + exName(e.exId, e.name) + '?', 'The sets you logged for it in this workout will be removed too.', 'Remove')) return;
      w.entries.splice(ei, 1);
    } else {
      let id;
      if (c === 'swap') id = await pickExercise('Swap for');
      else {
        const name = subs[+c.slice(3)], hit = L.findExercise(name, S.exercises);
        if (hit) id = hit.id;
        else { const made = { id: 'c-' + L.uid(), name, group: ex(e.exId)?.group || 'Other', bodyweight: false }; S.exercises.push(made); save(['put', 'exercises', made]); id = made.id; }
      }
      if (!id || id === e.exId) return;
      const old = exName(e.exId, e.name), others = [old, ...subs.filter(s => L.findExercise(s, S.exercises)?.id !== id)];
      if (isEdit()) { e.exId = id; e.name = exName(id); }
      else {
        // Sets already done stay with the original exercise; only what's left moves over.
        const done = e.sets.filter(s => s.done), left = Math.max(1, e.sets.filter(s => !s.done && !s.drop).length);
        const fresh = L.makeEntry({ ...e, exId: id, sets: left, subs: others }, exName(id), L.lastTime(S.workouts, id, e.label));
        if (done.length) { e.sets = done; w.entries.splice(ei + 1, 0, fresh); } else w.entries[ei] = fresh;
      }
    }
    sel = isEdit() ? null : L.resumeAt(w.entries);
    saveW(); render();
  },
  async workoutMenu() {
    const c = await choose(S.active.name, '', [['Rename workout', 'name'], ['Add a note', 'note'], ['Settings', 'settings'], ['Discard workout', 'del', 'bad']]);
    if (c === 'settings') go('settings');
    if (c === 'name' || c === 'note') {
      const k = c === 'name' ? 'name' : 'notes', v = await ask(c === 'name' ? 'Rename workout' : 'Workout note', S.active[k], c === 'note');
      if (v != null && (v || c === 'note')) { S.active[k] = v; saveActive(); render(); }
    }
    if (c === 'del' && await confirmSheet('Discard this workout?', 'Everything you logged in it will be lost.', 'Discard workout')) { S.active = null; sel = null; saveActive(); goTab('workout'); }
  },
  askOk: () => closeSheet({ text: $('#ask').value.trim() }),
  async finish() {
    const w = S.active, all = w.entries.flatMap(e => e.sets), done = all.filter(s => s.done).length;
    if (!done) { if (await confirmSheet('No sets are marked done', 'There is nothing to save yet. Keep going, or discard this workout.', 'Discard workout')) { S.active = null; saveActive(); goTab('workout'); } return; }
    if (all.length > done && !await confirmSheet('Finish workout?', `${plural(all.length - done, 'set')} not marked done will be left out.`, 'Finish workout', 'go')) return;
    const f = { ...w, end: Date.now(), entries: w.entries.map(e => ({ ...e, sets: e.sets.filter(s => s.done) })).filter(e => e.sets.length) };
    delete f.timer;
    if (!await save(['put', 'workouts', f], ['del', 'meta', 'active'])) return;
    S.workouts.push(f); S.active = null; cache = null; sel = null;
    tab = 'workout'; stack = [{ v: 'workout' }]; go('session', { id: f.id, fresh: true });
  },
  timer(d) { d = +d; if (!d) S.active.timer = null; else { S.active.timer.end += d * 1000; S.active.timer.total = Math.max(1, S.active.timer.total + d); } saveActive(); tickTimer(); },

  editWorkout(id) { edit = structuredClone(S.workouts.find(w => w.id === id)); sel = null; go('edit'); },
  async saveEdit() {
    const w = edit;
    for (const e of w.entries) e.sets = e.sets.filter(s => s.r > 0).map(s => ({ ...s, done: true }));
    const bad = w.entries.find(e => !isBW(e.exId) && e.sets.some(s => s.w == null));
    if (bad) return toast(`Enter a weight for ${exName(bad.exId, bad.name)}. Use 0 if there was none.`);
    w.entries = w.entries.filter(e => e.sets.length);
    if (!w.entries.length) { render(); return toast('A workout needs at least one set. To remove it, use Delete workout.'); }
    w.name = w.name.trim() || 'Workout';
    if (!await save(['put', 'workouts', w])) return;
    S.workouts = S.workouts.map(x => (x.id === w.id ? w : x)); cache = null; back(); toast('Changes saved.');
  },
  async delWorkout(id) {
    const w = S.workouts.find(w => w.id === id);
    if (!await confirmSheet('Delete this workout?', `${w.name}, ${fullDate(w.start)}. Records and charts will update. This can't be undone.`, 'Delete workout')) return;
    if (!await save(['del', 'workouts', id])) return;
    S.workouts = S.workouts.filter(w => w.id !== id); cache = null; back(); toast('Workout deleted.');
  },

  async newRoutine() {
    const name = await ask('Name your routine', '', false, 'Push Day'); if (!name) return;
    const r = { id: L.uid(), created: Date.now(), name, items: [] };
    S.routines.push(r); save(['put', 'routines', r]); go('routine', { id: r.id });
  },
  copyRoutine(id) { const r = { ...structuredClone(S.routines.find(r => r.id === id)), id: L.uid(), created: Date.now() }; r.name += ' copy'; S.routines.push(r); save(['put', 'routines', r]); back(); go('routine', { id: r.id }); toast('Copy made. You\'re editing the copy.'); },
  async delRoutine(id) {
    if (!await confirmSheet('Delete this routine?', 'Workouts you already logged with it stay in your history.', 'Delete routine')) return;
    S.routines = S.routines.filter(r => r.id !== id); save(['del', 'routines', id]); back();
  },
  async addItem() { const id = await pickExercise('Add exercise'); if (!id) return; const d = currentDay(); d.items.push(blankItem(id)); saveDay(); render(); A.item(d.items.length - 1); },
  async item(k) {
    k = +k;
    const d = currentDay(), i = d.items[k];
    const p = sheet(`<h2>${esc(exName(i.exId))}</h2>
      ${stepper('Sets', i.sets, act('itemSets', k, -1), act('itemSets', k, 1), inp('itemF', k, 'sets') + ' inputmode="numeric" id="isets"')}
      ${field('Reps', `<input value="${esc(i.reps)}" ${inp('itemF', k, 'reps')} placeholder="8-12" autocomplete="off">`)}
      <div class="two">${field('Effort (optional)', `<input value="${esc(i.effort)}" ${inp('itemF', k, 'effort')} placeholder="RPE 8" autocomplete="off">`)}${field('Rest in seconds', `<input value="${i.rest ?? ''}" ${inp('itemF', k, 'rest')} inputmode="numeric" placeholder="${S.settings.rest}" autocomplete="off">`)}</div>
      <div class="two">${field('Drop sets', `<select ${inp('itemF', k, 'drop')}>${[['', 'None'], ['last', 'Last set'], ['all', 'Every set']].map(o => `<option value="${o[0]}" ${o[0] === i.drop ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>`)}${field('Superset', `<select ${inp('itemF', k, 'superset')}>${[...new Set(['', 'A', 'B', 'C', 'D', i.superset])].map(o => `<option value="${esc(o)}" ${o === i.superset ? 'selected' : ''}>${esc(o) || 'None'}</option>`).join('')}</select>`)}</div>
      ${field('Notes', `<textarea ${inp('itemF', k, 'note')}>${esc(i.note)}</textarea>`)}
      <div class="gap">${btn('Done', 'go', 'pick', '')}<div class="two">${btn('Move up', '', 'pick', 'up')}${btn('Move down', '', 'pick', 'down')}</div>${btn('Swap for another exercise', '', 'pick', 'swap')}${btn('Remove', 'bad', 'pick', 'del')}</div>`);
    const c = await p, t = c === 'up' ? k - 1 : k + 1;
    if ((c === 'up' || c === 'down') && d.items[t]) [d.items[k], d.items[t]] = [d.items[t], d.items[k]];
    if (c === 'del') d.items.splice(k, 1);
    if (c === 'swap') { const id = await pickExercise('Swap for'); if (id) i.exId = id; }
    saveDay(); render();
  },
  itemSets(k, dir) { const i = currentDay().items[k]; i.sets = Math.min(20, Math.max(1, i.sets + +dir)); $('#isets').value = i.sets; saveDay(); },
  spread() {
    const { id, w, d } = top(), p = prog(id), weeks = sameLater(p, +w, +d);
    for (const i of weeks) p.weeks[i].days[d].items = structuredClone(p.weeks[w].days[d].items);
    snap = JSON.stringify(p.weeks[w].days[d].items); saveDay(); render(); toast(plural(weeks.length, 'more week') + ' changed.');
  },

  week(id, i) { ui.week[id] = +i; render(); },
  async renameProgram(id) { const p = prog(id), v = await ask('Rename program', p.name); if (v) { p.name = v; save(['put', 'programs', p]); render(); } },
  async restartProgram(id) { if (!await confirmSheet('Start the program over?', 'You\'ll go back to the first workout. Everything you logged stays in your history.', 'Start over', 'go')) return; const p = prog(id); p.startedAt = Date.now(); delete ui.week[id]; save(['put', 'programs', p]); render({ keep: false }); },
  async delProgram(id) {
    if (!await confirmSheet('Delete this program?', 'Workouts you already logged with it stay in your history.', 'Delete program')) return;
    S.programs = S.programs.filter(p => p.id !== id); save(['del', 'programs', id]); back();
  },
  async copyPrompt() {
    const text = programPrompt(LIBRARY.concat(S.exercises).map(e => e.name));
    try { await navigator.clipboard.writeText(text); toast('Copied. Now paste it into Claude with your PDF.'); }
    catch { sheet(`<h2>Copy this text</h2><p class="mute">Tap inside the box, choose Select All, then Copy.</p>${field('Instructions', `<textarea readonly style="min-height:240px">${esc(text)}</textarea>`)}${btn('Close', '', 'pick', '')}`); }
  },
  readPaste() { const t = $('#paste').value; t.trim() ? openProgram(t) : toast('Paste Claude\'s answer first.'); },
  async fileProgram() { const t = await pickFile(); if (t != null) openProgram(t); },
  async match(id) {
    const to = await pickExercise('Match ' + exName(id) + ' to'); if (!to || to === id) return;
    for (const w of draft.program.weeks) for (const d of w.days) for (const i of d.items) if (i.exId === id) i.exId = to;
    render(); toast('Matched to ' + exName(to) + '.');
  },
  async saveDraft() {
    const p = draft.program, add = usedNew(); p.name = p.name.trim() || 'My program';
    if (!await save(['put', 'programs', p], ...add.map(e => ['put', 'exercises', e]))) return;
    S.exercises.push(...add); S.programs.push(p); delete ui.week.draft;
    goTab('routines'); go('program', { id: p.id }); toast('Program saved.');
  },
  async dropDraft() { if (await mayLeave(true)) goTab('routines'); },
  metric(k) { ui.metric = k; render(); },

  setting(k, v) { S.settings[k] = k === 'step' ? +v : v; saveSettings(); applyTheme(); render(); },
  rest(d) { S.settings.rest = Math.min(600, Math.max(15, S.settings.rest + +d)); saveSettings(); render(); },
  async persist() { await askPersist(); render(); toast(ui.persisted ? 'Persistent storage is on.' : 'Your phone said not yet. Install the app to your Home Screen and use it for a while, then try again.', '', 5000); },
  async export() {
    const now = Date.now(), d = new Date(now), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-');
    const file = new File([JSON.stringify(backupData(now))], `workout-backup-${day}.json`, { type: 'application/json' });
    if (isIOS && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; return toast('Couldn\'t open the share menu. Try again.'); }
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    S.meta.lastBackup = now; save(['put', 'meta', { id: 'lastBackup', value: now }]); render(); toast('Backup file made.');
  },
  async import() {
    const t = await pickFile(); if (t == null) return;
    let b; try { b = L.readBackup(t); } catch (e) { return choose('Couldn\'t import that file', e.message + ' Nothing on your phone was changed.', []); }
    const c = await choose('Import this backup?', `${b.exportedAt ? 'Made ' + fullDate(b.exportedAt) + '. ' : ''}It has ${plural(b.workouts.length, 'workout')}, ${plural(b.routines.length, 'routine')} and ${plural(b.programs.length, 'program')}. Your phone has ${plural(S.workouts.length, 'workout')}, ${plural(S.routines.length, 'routine')} and ${plural(S.programs.length, 'program')}.${b.skipped ? ` ${plural(b.skipped, 'damaged item')} in the file will be skipped.` : ''}`, [['Add what\'s missing', 'merge', 'go'], ['Replace everything on my phone', 'replace', 'bad']]);
    if (!c) return;
    if (c === 'replace' && !await confirmSheet('Replace everything?', 'All workouts, routines and programs on this phone will be swapped for the ones in the backup.', 'Replace everything')) return;
    const next = c === 'merge' ? { ...L.mergeBackup(S, b), settings: S.settings, active: S.active } : b;
    if (await swapData(next, backupData(Date.now()).data)) toast('Backup imported.');
  },
  async undoImport() {
    if (!await confirmSheet('Undo the last import?', 'Your data goes back to how it was just before that import. Anything you logged since then will be removed.', 'Undo import')) return;
    if (await swapData(S.meta.undo, null)) toast('Import undone.');
  },
  async update() { await settled(); ui.reload = true; ui.update.postMessage('update'); },
};
const backupData = now => ({ format: L.BACKUP_FORMAT, version: L.BACKUP_VERSION, exportedAt: now, data: { exercises: S.exercises, routines: S.routines, programs: S.programs, workouts: S.workouts, settings: S.settings, active: S.active } });
// Replaces all data in a single all-or-nothing step, keeping a copy so it can be undone.
async function swapData(next, undo) {
  const ops = ['exercises', 'routines', 'programs', 'workouts'].flatMap(k => [['clear', k], ...next[k].map(v => ['put', k, v])]);
  ops.push(['put', 'meta', { id: 'settings', value: next.settings }], next.active ? ['put', 'meta', { id: 'active', value: next.active }] : ['del', 'meta', 'active'], undo ? ['put', 'meta', { id: 'undo', value: undo }] : ['del', 'meta', 'undo']);
  if (!await save(...ops)) return false;
  for (const k of ['exercises', 'routines', 'programs', 'workouts', 'settings', 'active']) S[k] = structuredClone(next[k]);
  S.meta.undo = undo; sel = null; draft = null; ui.week = {}; cache = null; applyTheme(); render(); return true;
}
function openProgram(text) {
  try { draft = L.readProgram(text, S.exercises); } catch (e) { return choose('Couldn\'t read that program', e.message, []); }
  delete ui.week.draft; go('preview');
}
const ask = async (title, value = '', long = false, hint = '') => {
  const p = sheet(`<h2>${esc(title)}</h2>${field(long ? 'Note' : 'Name', long ? `<textarea id="ask">${esc(value)}</textarea>` : `<input id="ask" value="${esc(value)}" maxlength="80" placeholder="${esc(hint)}" autocomplete="off" enterkeyhint="done">`)}<div class="gap">${btn('Save', 'go', 'askOk')}${btn('Cancel', '', 'pick', '')}</div>`);
  $('#ask').focus();
  return (await p)?.text ?? null;
};
function pickFile() {
  return new Promise(resolve => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,.txt,application/json,text/plain'; i.id = 'file'; i.hidden = true;
    $('#file')?.remove(); document.body.append(i);
    i.onchange = async () => { try { resolve(i.files[0] ? await i.files[0].text() : null); } catch { toast('Couldn\'t open that file.'); resolve(null); } i.remove(); };
    i.oncancel = () => { i.remove(); resolve(null); };
    i.click();
  });
}

const number = v => { const x = parseFloat(String(v).replace(',', '.')); return isFinite(x) && x >= 0 ? Math.min(x, 9999) : null; };
const IN = {
  search: v => { $('#picks').innerHTML = pickList(v); },
  set: (v, e, s, k) => setValue(+e, +s, k, k === 'r' && number(v) != null ? Math.round(number(v)) : number(v)),
  dayName: v => { if (v.trim()) { currentDay().name = v.trim(); saveDay(); } },
  draftName: v => { draft.program.name = v; },
  editName: v => { edit.name = v; },
  editNotes: v => { edit.notes = v; },
  editDate: v => { const t = new Date(v).getTime(); if (t) { if (edit.end) edit.end += t - edit.start; edit.start = t; } },
  itemF(v, k, f) { const i = currentDay().items[k]; Object.assign(i, L.cleanItem({ ...i, [f]: f === 'rest' ? number(v) : f === 'sets' ? number(v) || i.sets : v })); saveDay(); },
  timerOn(v, el) { S.settings.timer = el; if (S.active) S.active.timer = null; saveSettings(); render(); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
  A[b.dataset.a]?.(...(b.dataset.x ? b.dataset.x.split('|') : []));
});
document.addEventListener('input', e => {
  const i = e.target.dataset?.i; if (!i) return;
  if (i === 'timerOn') return IN.timerOn(null, e.target.checked);
  IN[i](e.target.value, ...(e.target.dataset.x ? e.target.dataset.x.split('|') : []));
});
document.addEventListener('focusin', e => { if (e.target.matches('.stepper input')) setTimeout(() => e.target.select(), 0); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
  if (e.target.id === 'ask') A.askOk(); else e.target.blur();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
addEventListener('resize', () => { if (top().v === 'exercise') drawChart(top().id); });

/* ================= app updates ================= */
async function setupUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  const ready = w => { ui.update = w; if (!isEdit() && !sheets.length && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) render(); };
  if (reg.waiting && navigator.serviceWorker.controller) ready(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ready(w); });
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (ui.reload) location.reload(); });
  let checked = Date.now();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - checked > 36e5) { checked = Date.now(); reg.update().catch(() => {}); } });
  await navigator.serviceWorker.ready;
  const keys = (await caches.keys()).filter(k => k.startsWith('workout-tracker-v'));
  ui.version = keys.map(k => k.slice(17)).sort((a, b) => a - b)[0] || '';
}

/* ================= start ================= */
(async () => {
  try {
    const d = await loadAll();
    const meta = Object.fromEntries(d.meta.map(m => [m.id, m.value]));
    Object.assign(S, { exercises: d.exercises, routines: d.routines.sort((a, b) => a.created - b.created), programs: d.programs, workouts: d.workouts, settings: L.cleanSettings(meta.settings), active: meta.active || null, meta });
  } catch (err) {
    console.error(err);
    $('#app').innerHTML = `<div class="empty" style="margin-top:20vh"><b>Your saved workouts couldn't be opened</b><p style="margin:8px 0 16px">Nothing has been erased. Close the app completely and open it again. If you're in a private browsing tab, use a normal one.</p><button class="btn go" onclick="location.reload()">Try again</button></div>`;
    return;
  }
  applyTheme();
  goTab('workout');
  askPersist();
  setupUpdates().catch(console.error);
})();

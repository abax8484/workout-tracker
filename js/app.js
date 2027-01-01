import { loadAll, write, settled } from './db.js';
import { LIBRARY, GROUPS, programPrompt } from './data.js';
import * as L from './logic.js';
import * as SC from './score.js';
import { adviseFor, liftWords } from './weights.js';

/* ================= state ================= */
const S = { exercises: [], routines: [], programs: [], workouts: [], goals: [], /* the old goals feature: no longer shown, but still kept and backed up */ profile: null, settings: { ...L.DEFAULTS }, active: null, meta: {} };
let tab = 'home';
let stack = [{ v: 'home' }];
let sel = null;            // which exercise (e) and set (s) is open; s is -1 when no set is open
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
const groupOf = id => (ex(id) ? L.muscleOf(ex(id)) : 'Other');
let cache = null;
const stats = () => (cache ||= L.analyse(S.workouts, isBW));
const power = () => (stats().power ||= SC.strength({ ex: stats().ex, nameOf: id => exName(id, ''), profile: S.profile, majors: L.MAJORS }));

// The workout in progress counts, so starting a program makes it the current one right away.
const nowProgram = () => L.currentProgram(S.programs, S.active ? [...S.workouts, S.active] : S.workouts);

async function save(...ops) {
  cache = null;
  try { await write(ops); return true; }
  catch (err) { console.error(err); toast('Couldn\'t save that. Export a backup in Settings, then close and reopen the app.', '', 8000); return false; }
}
const saveActive = () => save(S.active ? ['put', 'meta', { id: 'active', value: S.active }] : ['del', 'meta', 'active']);
const saveProfile = () => save(S.profile ? ['put', 'meta', { id: 'profile', value: S.profile }] : ['del', 'meta', 'profile']);
const saveSettings = () => save(['put', 'meta', { id: 'settings', value: S.settings }]);

/* ================= formatting ================= */
const n = v => (v == null ? '–' : (Math.round(v * 100) / 100).toLocaleString('en-US'));
const date = (t, o = { month: 'short', day: 'numeric' }) => new Date(t).toLocaleDateString('en-US', new Date(t).getFullYear() === new Date().getFullYear() ? o : { ...o, year: 'numeric' });
const fullDate = t => new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const time = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const clock = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const daysAgo = t => { const a = new Date(t), b = new Date(); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0); return Math.round((b - a) / 864e5); };
const ago = t => { const d = daysAgo(t); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 14 ? d + ' days ago' : d < 60 ? Math.round(d / 7) + ' weeks ago' : date(t); };
const short = v => (v >= 1e6 ? n(Math.round(v / 1e4) / 100) + 'M' : v >= 10000 ? n(Math.round(v / 100) / 10) + 'k' : n(Math.round(v)));
const mins = w => (w.end ? Math.max(1, Math.round((w.end - w.start) / 60000)) : 0);
const plural = (c, w) => c + ' ' + w + (c === 1 ? '' : 's');
const setText = (s, bw) => (s.w > 0 ? (bw ? '+' : '') + n(s.w) + ' lbs × ' : bw ? '' : n(s.w) + ' lbs × ') + n(s.r) + (bw && !s.w ? (s.r === 1 ? ' rep' : ' reps') : '');
const setsText = (sets, bw) => sets.map(s => (s.drop ? 'drop ' : '') + setText(s, bw)).join(', ');
const restText = r => (r == null ? '' : r === 0 ? 'no rest' : 'rest ' + (r % 60 ? clock(r) : r / 60 + ' min'));
const targetText = (i, sets = i.sets) => [plural(sets, 'set') + (i.reps ? ' of ' + i.reps : ''), i.effort, i.drop ? (i.drop === 'all' ? 'drop sets' : 'drop set at the end') : '', restText(i.rest)].filter(Boolean).join(' · ');
const recText = (k, r, bw) => (k === 'reps' ? plural(r.v, 'rep') : (k === 'weight' && bw ? '+' : '') + n(Math.round(r.v * 10) / 10) + ' lbs');

/* ================= small pieces ================= */
const I = {
  home: '<path d="M9 12h6M6 6.5v11M9 5v14M15 5v14M18 6.5v11M3 10v4M21 10v4"/>',
  plans: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
  progress: '<path d="M4 20h16M7 16v-5M12 16V6M17 16V9"/>',
  flame: '<path d="M12 3c.8 3.6 5.5 5.4 5.5 10.4a5.5 5.5 0 0 1-11 0c0-1.9.9-3.3 2-4.3.2 1.4.8 2.2 1.8 2.5C10.2 8.6 10.5 5.5 12 3z"/>', next: '<path d="M9 5l7 7-7 7"/>',
  gear: '<path d="M10.3 5.1L10.5 2.2A9.9 9.9 0 0 1 13.5 2.2L13.7 5.1A7.1 7.1 0 0 1 15.7 5.9L17.9 4.0A9.9 9.9 0 0 1 20.0 6.1L18.1 8.3A7.1 7.1 0 0 1 18.9 10.3L21.8 10.5A9.9 9.9 0 0 1 21.8 13.5L18.9 13.7A7.1 7.1 0 0 1 18.1 15.7L20.0 17.9A9.9 9.9 0 0 1 17.9 20.0L15.7 18.1A7.1 7.1 0 0 1 13.7 18.9L13.5 21.8A9.9 9.9 0 0 1 10.5 21.8L10.3 18.9A7.1 7.1 0 0 1 8.3 18.1L6.1 20.0A9.9 9.9 0 0 1 4.0 17.9L5.9 15.7A7.1 7.1 0 0 1 5.1 13.7L2.2 13.5A9.9 9.9 0 0 1 2.2 10.5L5.1 10.3A7.1 7.1 0 0 1 5.9 8.3L4.0 6.1A9.9 9.9 0 0 1 6.1 4.0L8.3 5.9A7.1 7.1 0 0 1 10.3 5.1z"/><circle cx="12" cy="12" r="3"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', bulb: '<path d="M9 17.5h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2v1.7h5.2v-1.7c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/>', tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>',
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
const act = (a, ...x) => `data-a="${a}" data-x="${esc(x.join('|'))}"`;
const inp = (a, ...x) => `data-i="${a}" data-x="${esc(x.join('|'))}"`;
const btn = (label, cls, a, ...x) => `<button class="btn ${cls}" ${act(a, ...x)}>${esc(label)}</button>`;
const head = (title, { back = false, end = '' } = {}) => `<header class="${back ? 'sub' : ''}">${back ? `<button class="icon" ${act('back')} aria-label="Back">${svg('back')}</button>` : ''}<h1>${esc(title)}</h1>${end}</header>`;
const gear = `<button class="icon" ${act('go', 'settings')} aria-label="Settings">${svg('gear')}</button>`;
const row = (title, sub, end, a, ...x) => `<button class="row" ${act(a, ...x)}><span><b>${esc(title)}</b>${sub ? `<span class="mute small">${esc(sub)}</span>` : ''}</span>${end ? `<span class="end">${end}</span>` : ''}</button>`;
const field = (label, control) => `<label class="field"><span>${esc(label)}</span>${control}</label>`;
const stepper = (label, value, dn, up, input) => `<div class="stepper"><button class="step" ${dn} aria-label="Less ${esc(label)}">−</button><label><span>${esc(label)}</span><input ${input} aria-label="${esc(label)}" value="${value ?? ''}" placeholder="–" autocomplete="off"></label><button class="step" ${up} aria-label="More ${esc(label)}">+</button></div>`;

let toastTimer;
function toast(msg, cls = '', ms = 3200) {
  const t = $('#toast');
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(t);
  t.textContent = msg; t.className = 'on ' + cls;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = cls; }, ms);
}

const hideToast = () => { $('#toast').className = ''; }; // so an old message never covers a new screen's title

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
    // Menus slide up. Ones with a box to type in move less, so the iPhone keyboard lands in the right place.
    play(d, d.querySelector('input, textarea') ? { transform: 'translateY(40px)', opacity: 0 } : { transform: 'translateY(100%)' }, { transform: 'none', opacity: 1 });
  });
}
function closeSheet(value = null, d = sheets[sheets.length - 1]?.d) {
  const i = sheets.findIndex(s => s.d === d);
  if (i < 0) return;
  const [s] = sheets.splice(i, 1);
  if (d.contains($('#toast'))) document.body.append($('#toast'));
  const box = d.getBoundingClientRect(), y = d.scrollTop;
  d.close(); d.remove();
  if (!calm.matches && d.animate) slideAway(d, box, y);
  s.resolve(value);
}
// The menu itself is already closed. This is only its picture, sliding down.
function slideAway(d, box, y) {
  const g = document.createElement('div'), card = document.createElement('div');
  g.className = 'sheet-out'; g.inert = true; g.setAttribute('aria-hidden', 'true');
  card.style.cssText = `top:${box.top}px;left:${box.left}px;width:${box.width}px;height:${box.height}px`;
  card.append(...d.childNodes); card.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
  if (card.firstElementChild) card.firstElementChild.style.marginTop = -y + 'px';
  g.append(card); document.body.append(g);
  card.animate([{ transform: 'none' }, { transform: 'translateY(100%)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
  g.animate([{ backgroundColor: '#000a' }, { backgroundColor: '#0000' }], { duration: 200, fill: 'forwards' });
  setTimeout(() => g.remove(), 220);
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
  return (raw && !exact ? `<div class="gap" style="margin-bottom:var(--s4)">${btn(`Create “${q.trim()}”`, 'go', 'newExercise', q.trim())}</div>` : '') +
    GROUPS.map(g => {
      const r = list.filter(e => groupOf(e.id) === g);
      return r.length ? `<h2>${g}</h2><div class="list">${r.map(e => row(e.name, e.id.startsWith('lib-') ? '' : 'Your exercise', '', 'pick', e.id)).join('')}</div>` : '';
    }).join('') || '';
}
const pickExercise = title => sheet(`<div class="sticky"><div><h2>${esc(title)}</h2><button class="icon" ${act('pick', '')} aria-label="Close">${svg('close')}</button></div><input class="search" type="search" placeholder="Search or type a new name" aria-label="Search exercises" autocomplete="off" autocorrect="off" ${inp('search')}></div><div class="gap" style="margin:var(--s1) 0">${btn('Create my own exercise', '', 'newExercise', '')}</div><div id="picks">${pickList('')}</div>`, true);
const exerciseForm = (e, title, button) => sheet(`<h2>${esc(title)}</h2>
  ${field('Name', `<input id="xn" value="${esc(e.name)}" maxlength="80" autocomplete="off">`)}
  ${field('Main muscle', `<select id="xg">${GROUPS.map(g => `<option ${g === L.muscleOf(e) ? 'selected' : ''}>${g}</option>`).join('')}</select>`)}
  <label class="toggle"><span><b>Bodyweight exercise</b><br><span class="mute small">Weight is optional and means added weight</span></span><input type="checkbox" id="xb" ${e.bodyweight ? 'checked' : ''}></label>
  <div class="gap" style="margin-top:var(--s3)">${btn(button, 'go', 'exerciseOk')}${btn('Cancel', '', 'pick', '')}</div>`);

/* ================= logging screen ================= */
const W = () => (top().v === 'edit' ? edit : S.active);
const isEdit = () => top().v === 'edit';
const saveW = () => { if (!isEdit()) saveActive(); };

// Exercises are a list. The one in sel is open; the rest are folded to one line.
const nowText = (s, bw) => (s.r > 0 && (s.w != null || bw) ? (s.w > 0 || !bw ? (bw ? '+' : '') + n(s.w) + ' × ' : '') + n(s.r) + (bw && !s.w ? (s.r === 1 ? ' rep' : ' reps') : '') : '');
function logCards(w) {
  return `<div class="exs">` + w.entries.map((e, ei) => {
    const bw = isBW(e.exId), g = L.supersetOf(w.entries, ei), open = sel?.e === ei;
    const done = e.sets.filter(s => s.done), all = e.sets.length > 0 && done.length === e.sets.length;
    const title = `${g.length > 1 ? `<span class="ss">Superset ${esc(e.superset)}, ${g.indexOf(ei) + 1} of ${g.length}</span>` : ''}<b>${esc(exName(e.exId, e.name))}${e.label ? ` <span class="mute">(${esc(e.label)})</span>` : ''}</b>`;
    if (!open) return `<section class="card" data-e="${ei}"><button class="fold" ${act('openEx', ei)} aria-expanded="false"><span>${title}${done.length ? `<span class="mute small sum">${esc(setsText(done, bw))}</span>` : ''}</span>${isEdit() ? '<span class="count">Edit</span>' : all ? `<span class="st on" aria-label="Done">${svg('tick')}</span>` : `<span class="count num">${done.length}/${e.sets.length}</span>`}</button></section>`;
    const last = L.lastTime(S.workouts, e.exId, e.label, w.start, w.id);
    const was = [false, true].map(d => (last?.sets || []).filter(s => !!s.drop === d));
    const count = [0, 0];
    const rows = e.sets.map((s, si) => {
      const k = s.drop ? 1 : 0, at = count[k]++, name = s.drop ? 'Drop' : 'Set ' + count[0];
      const before = was[k][at] ? nowText(was[k][at], bw) : '–', t = L.targetFor(e, Math.max(0, count[0] - 1));
      if (sel.s === si) {
        const goal = [t.reps && 'Goal ' + t.reps, t.effort].filter(Boolean).join(', ');
        return `<div class="panel"><div class="panel-top">${name}<span>${esc([s.drop ? 'Lighter, no rest' : goal, before !== '–' ? 'last time ' + before : ''].filter(Boolean).join(' · '))}</span></div>
          ${stepper(bw ? 'added lbs' : 'lbs', s.w, act('bump', ei, si, 'w', -1), act('bump', ei, si, 'w', 1), inp('set', ei, si, 'w') + ' inputmode="decimal"')}
          ${stepper('reps', s.r, act('bump', ei, si, 'r', -1), act('bump', ei, si, 'r', 1), inp('set', ei, si, 'r') + ' inputmode="numeric"')}
          ${isEdit() ? '' : btn(s.done ? 'Undo this set' : s.drop ? 'Drop set done' : 'Set done', (s.done ? '' : 'go') + ' big', 'tick', ei, si)}
          <div class="quiet">${s.drop ? `<button ${act('closeSet')}>Close</button>` : `<button ${act('addDrop', ei, si)}>Add drop set</button>`}<button class="bad" ${act('delSet', ei, si)}>Remove set</button></div></div>`;
      }
      const now = nowText(s, bw);
      return `<div class="set num ${s.done ? 'done' : ''}"><button class="vals tap" ${act('open', ei, si)}><span>${name}</span><span class="was">${esc(before)}</span><span class="now ${s.done || isEdit() ? '' : 'mute'}">${esc(now || 'Enter')}</span></button>${isEdit() ? '<span></span>' : `<button class="tickbox" ${act('tick', ei, si)} aria-pressed="${!!s.done}" aria-label="${s.done ? 'Undo' : 'Log'} ${name}${now ? ', ' + esc(now) : ''}"><span class="st ${s.done ? 'on' : ''}">${s.done ? svg('tick') : ''}</span></button>`}</div>`;
    }).join('');
    return `<section class="card open" data-e="${ei}"><div class="ex-head"><button class="fold" ${act('openEx', ei)} aria-expanded="true"><span>${title}</span></button>
        ${isEdit() ? '' : `<button class="icon tip" ${act('advise', ei)} aria-label="Suggest a weight for ${esc(exName(e.exId, e.name))}">${svg('bulb')}</button>`}<button class="icon" ${act('entryMenu', ei)} aria-label="Options for ${esc(exName(e.exId, e.name))}">${svg('more')}</button></div>
      ${e.target ? `<p class="mute">${esc(targetText(e, e.target))}</p>` : ''}${e.warmup ? `<p class="mute">Warm-up: ${esc(/^\d+(-\d+)?$/.test(e.warmup) ? e.warmup + (e.warmup === '1' ? ' set' : ' sets') : e.warmup)}</p>` : ''}
      ${e.note ? `<button class="cue ${ui.cues.has(ei + e.exId) ? 'open' : ''}" ${act('cue', ei + e.exId)}><span>${esc(e.note)}</span></button>` : ''}
      <div class="sets"><div class="cols"><div class="vals"><span></span><span>${last ? date(last.start) + (last.label && last.label !== e.label ? ` (${esc(last.label)})` : '') : 'Last time'}</span><span>${isEdit() ? 'This workout' : 'Today'}</span></div></div>${rows}</div><button class="add" ${act('addSet', ei)}>Add set</button></section>`;
  }).join('') + '</div>';
}

/* ================= screens ================= */
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const DAY = 864e5;
const notBackedUp = () => S.workouts.filter(w => (w.end || w.start) > (S.meta.lastBackup || 0));
function notices() {
  let h = '';
  if (ui.update) h += `<div class="note"><b>An update is ready</b><p class="small">Your workouts stay exactly as they are.</p>${btn('Update now', 'go', 'update')}</div>`;
  if (isIOS && !standalone) h += `<div class="note"><b>Add this app to your Home Screen first</b><p class="small">In Safari, tap Share, then “Add to Home Screen”, and open it from there. The installed app keeps its own data, so anything you log here in Safari won't carry over.</p></div>`;
  const left = notBackedUp(), last = S.meta.lastBackup, since = last || left.reduce((m, w) => Math.min(m, w.start), Infinity);
  // Only when there's something new to lose, and sooner if you've chosen to back up after workouts.
  if ((last ? left.length : left.length >= 3) && Date.now() - since > (S.settings.backup ? 7 : 14) * DAY) h += `<div class="note"><b>${plural(left.length, 'workout')} not backed up</b><p class="small">Last backup: ${last ? fullDate(last) : 'never'}. A backup protects your workouts if you lose your phone or delete the app.</p>${btn('Back up now', 'go', 'export')}</div>`;
  return h;
}
const dayTitle = (p, w, d) => `${p.weeks[w].name}, ${p.weeks[w].days[d].name}`;

/* ---------- Train and Strength Score ---------- */
const pts = v => (Math.round(v * 10) / 10).toFixed(1);
const liftTitle = g => `${exName(g.exId, g.name)}: ${g.w ? (isBW(g.exId) ? '+' : '') + n(g.w) + '\u00a0lbs' + (g.r > 1 ? '\u00a0×\u00a0' + g.r : '') : plural(g.r, 'rep').replace(' ', '\u00a0')}`; // kept on one line
const bar = (have, target, label) => `<div class="bar" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${Math.min(have, target)}"><i style="width:${Math.min(100, target ? have / target * 100 : 0)}%"></i></div>`;
const suggestOne = id => L.suggestFor(id, { sessions: stats().ex[id]?.sessions, bw: isBW(id), muscle: groupOf(id), profile: S.profile, points: power().now });
const gainText = s => { const g = power().gain(s); return g >= 0.05 ? ` · +${pts(g)} score` : ''; };
const fromText = s => { const bw = isBW(s.exId), t = bw && !s.from.w ? plural(s.from.r, 'rep') : setText(s.from, bw); return s.from.start ? `Your best: ${t}, ${date(s.from.start)}` : `You told us: ${t}`; };
const targetRow = s => row(liftTitle(s), fromText(s) + gainText(s), '', 'go', 'exercise', s.exId);
const musclesIn = w => { const c = {}; for (const e of w.entries) { const g = groupOf(e.exId); if (g !== 'Other') c[g] = (c[g] || 0) + e.sets.filter(s => s.done).length; } return Object.keys(c).sort((a, b) => c[b] - c[a]); };

const lastWorked = () => { const seen = {}; for (const w of [...S.workouts].sort(L.byStart).reverse()) for (const g of musclesIn(w)) seen[g] ||= w.start; return seen; };

const formOf = p => ({ sex: p?.sex ?? '', age: L.ageNow(p) ?? '', body: p?.body ?? '', ...Object.fromEntries(L.MAJORS.flatMap(m => [[m.key + 'W', p?.lifts[m.key]?.w ?? ''], [m.key + 'R', p?.lifts[m.key]?.r ?? '']])) });
// Asked one per screen, in this order.
const QUESTIONS = [
  { key: 'sex', ask: 'Which strength standards fit you?', why: 'Typical lifts differ for men and women, so your score needs this. Your answers stay on this phone and in your backups.' },
  { key: 'age', ask: 'How old are you?', why: 'Used to score you fairly. It changes the score for under 23s and over 40s.', label: 'Age', ph: '30', mode: 'numeric', skip: 'Skip' },
  { key: 'body', ask: 'What do you weigh?', why: 'Your score compares your lifts to your size.', label: 'Body weight (lbs)', ph: '180' },
  { key: 'bench', ask: 'What\'s your best bench press?', why: 'The most you\'ve lifted recently, and how many reps you did. It doesn\'t need to be a 1-rep max.', skip: 'I don\'t do this lift' },
  { key: 'squat', ask: 'What\'s your best squat?', why: 'The most you\'ve lifted recently, and how many reps you did.', skip: 'I don\'t do this lift' },
  { key: 'deadlift', ask: 'What\'s your best deadlift?', why: 'The most you\'ve lifted recently, and how many reps you did.', skip: 'I don\'t do this lift' },
  { key: 'press', ask: 'What\'s your best overhead press?', why: 'Standing, with a barbell. The most you\'ve lifted recently, and how many reps you did.', skip: 'I don\'t do this lift' },
  { key: 'pullup', ask: 'How many pull-ups can you do?', why: 'The most in a row. Enter 0 if you can\'t do one yet.', skip: 'Skip' },
];
const answer = k => (String(ui.pf[k]).trim() === '' ? null : number(ui.pf[k]) ?? NaN);
// What's wrong with the answer on screen, or '' when it's fine.
function answerProblem(key) {
  if (key === 'sex') return ui.pf.sex ? '' : 'Choose one to carry on.';
  if (key === 'age') { const v = answer('age'); return v === null ? 'Enter your age, or tap Skip.' : v >= 10 && v <= 100 ? '' : 'Check your age.'; }
  if (key === 'body') { const v = answer('body'); return v === null ? 'Enter your weight. Your score needs it.' : v >= 50 && v <= 800 ? '' : 'Check your weight. It should be in pounds.'; }
  const w = answer(key + 'W'), r = answer(key + 'R'), up = key === 'pullup';
  if (!up && !(w > 0 && w <= 2000)) return w === null ? 'Enter the weight, or tap “I don\'t do this lift”.' : 'Check the weight.';
  if (!(r !== null && r >= (up ? 0 : 1) && r <= 100)) return r === null ? 'Enter how many reps you did.' : 'Check the reps.';
  return up && (Number.isNaN(w) || w > 2000) ? 'Check the added weight.' : '';
}
function showQuestion(step) {
  const move = step < ui.step ? 'prev' : 'next';
  ui.step = step; hideToast(); render({ keep: false, move });
  $('#app .quiz input')?.focus({ preventScroll: true }); // straight away, so the iPhone opens its keyboard
}
const estText = k => { const w = number(ui.pf[k + 'W']), r = number(ui.pf[k + 'R']), v = k === 'pullup' ? 0 : L.e1rm({ w, r }); return v ? `Est. max ${n(Math.round(v))} lbs` : ''; };

// The score bar for one lift, with a gap at each level.
const levelBar = (score, label) => bar(score, 100, label).replace('class="bar"', 'class="bar marks"').replace('</div>', SC.SCORE_LEVELS.slice(1).map(([at]) => `<u style="left:${at}%"></u>`).join('') + '</div>');
const stepText = m => setText(m.set, m.body).replace(/ /g, '\u00a0');
const nextStep = key => power().steps(key).find(m => !m.hit);
const catText = c => (c.told ? 'Your\u00a0answer' : date(c.at).replace(/ /g, '\u00a0')) + (c.old ? ', needs a recent set' : '');
// Change over the last 30 days, or null when there's nothing that old with the same kinds of lift to compare.
const scoreMove = p => { const old = p.history.filter(h => h.at <= Date.now() - 30 * DAY).at(-1); return old && p.now != null && old.kinds === p.kinds ? Math.round((p.now - old.score) * 10) / 10 : null; };
const moveText = d => (d == null ? '' : d === 0 ? 'No change this month' : `${d > 0 ? 'Up' : 'Down'} ${pts(Math.abs(d))} this month`);
const scoreNote = id => {
  const h = power().history, i = h.findIndex(x => x.id === id); if (i < 0 || (i && h[i].kinds !== h[i - 1].kinds)) return '';
  const up = i ? Math.round((h[i].score - h[i - 1].score) * 10) / 10 : 0;
  return i && up <= 0 ? '' : `<p class="pr" style="margin-top:var(--s3)"><span class="badge">${i ? 'Score up' : 'First score'}</span><b>Strength Score ${pts(h[i].score)}${i ? `, up ${pts(up)}` : ''}</b></p>`;
};

const more = (title, label, ...a) => `<div class="h2"><h2>${title}</h2>${label ? `<button class="link" ${act(...a)}>${label}</button>` : ''}</div>`;
// The two headings at the top of the Train tab.
const tops = on => `<header class="tops"><h1>${[['home', 'Train'], ['history', 'History']].map(([k, l]) => `<button ${act('topView', k)} ${k === on ? 'aria-current="page"' : ''}>${l}</button>`).join('')}</h1>${gear}</header>`;
const three = list => `<div class="three num">${list.map(([v, l]) => `<span><strong>${v}</strong><br><small>${l}</small></span>`).join('')}</div>`;
const weekStrip = () => {
  const { weeks, days } = L.streak(S.workouts, S.settings.days), today = new Date().getDay(), names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return `<button class="streak" ${act('setDays')}><span class="flame">${svg('flame')}</span><span><b>${weeks ? weeks + ' week streak' : 'No streak yet'}</b><br><span class="mute small">${days.size} of ${plural(S.settings.days, 'day')}</span></span><span class="week" role="img" aria-label="Trained this week: ${[...days].sort().map(d => names[d]).join(', ') || 'no days yet'}">${names.map((d, i) => `<i class="${days.has(i) ? 'on' : ''}${i === today ? ' today' : ''}">${d[0]}</i>`).join('')}</span></button>`;
};
// The exercises on the Train card: the first few, or all of them.
const exLines = list => `<div class="lines">${(ui.allEx || list.length <= 4 ? list : list.slice(0, 3)).map(([a, b]) => `<div><span>${esc(a)}</span><span class="mute num">${esc(b)}</span></div>`).join('')}</div>${list.length > 4 ? `<button class="link" ${act('allEx')} aria-expanded="${!!ui.allEx}">${ui.allEx ? 'Show fewer' : `Show all ${list.length}`}</button>` : ''}`;
const withLabel = (id, name, label) => exName(id, name) + (label ? ` (${label})` : '');
const progressLine = (have, all, label) => `<div class="pline">${bar(have, all, label)}<b class="num">${all ? Math.round(have / all * 100) : 0}%</b></div>`;

const liftRows = p => `<div class="list">${SC.CATS.map(c => { const x = p.cats[c.key]; const m = x && nextStep(c.key); return x ? `<button class="row" ${act('go', 'lift', c.key)}><span><span class="goalrow"><b>${c.name}</b><em>${pts(x.score)}</em></span><span class="mute small">${esc(exName(x.exId))} ${x.set.r ? esc(setText(x.set, x.lift.body)) : '0 reps'} · ${catText(x)}</span>${levelBar(x.score, c.name + ' score')}<span class="nextup">${m ? `<b>Next: ${stepText(m)}</b> <span class="mute">${m.name}</span>` : '<b>Every milestone reached</b>'}</span></span></button>` : `<button class="row" ${act('go', 'lift', c.key)}><span><b>${c.name}</b><span class="mute small">Not scored yet. See the milestones.</span></span></button>`; }).join('')}</div>`;
function ring(p) {
  const next = SC.nextLevel(p.now), move = scoreMove(p), len = 2 * Math.PI * 78;
  return `<svg class="ring" viewBox="0 0 200 180" role="img" aria-label="Strength Score ${pts(p.now)} out of 100"><circle cx="100" cy="90" r="78" stroke="var(--fill)"/>${p.now > 0 ? `<circle cx="100" cy="90" r="78" stroke="var(--data)" stroke-linecap="round" stroke-dasharray="${(len * Math.min(100, p.now) / 100).toFixed(1)} ${len.toFixed(1)}" transform="rotate(-90 100 90)"/>` : ''}<text x="100" y="${move == null ? 104 : 98}" class="big">${pts(p.now)}</text>${move == null ? '' : `<text x="100" y="122">${move > 0 ? '+' : move < 0 ? '−' : ''}${pts(Math.abs(move))} this month</text>`}</svg>
    <p class="mid"><b>${SC.scoreLevel(p.now)}</b><br><span class="mute small">${next ? `${pts(next[0] - p.now)} more to ${next[1]}` : 'The top level'}</span></p>`;
}
// Five fixed directions, one for each kind of lift. Kinds without a score are left out of the shape.
function balance(p) {
  const at = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / 5; return [160 + v * .82 * Math.cos(a), 112 + v * .82 * Math.sin(a)]; }, line = l => l.map(q => q.map(v => v.toFixed(1)).join()).join(' ');
  const on = SC.CATS.map((c, i) => ({ ...c, i, score: p.cats[c.key]?.score })), has = on.filter(c => c.score != null).sort((a, b) => a.score - b.score), low = has[0], hi = has.at(-1), none = on.length - has.length;
  return `<svg class="balance" viewBox="0 0 320 218" role="img" aria-label="${esc(has.map(c => `${c.name} ${pts(c.score)}`).join(', '))}">${[100, 75, 50, 25].map(v => `<polygon points="${line(on.map(c => at(c.i, v)))}" class="web"/>`).join('')}${on.map(c => { const [x, y] = at(c.i, 100); return `<line x1="160" y1="112" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="web"/>`; }).join('')}
    <polygon points="${line([...has].sort((a, b) => a.i - b.i).map(c => at(c.i, Math.max(3, c.score))))}" class="shape"/>${has.map(c => { const [x, y] = at(c.i, Math.max(3, c.score)); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="var(--data)"/>`; }).join('')}
    ${on.map(c => { const [x, y] = at(c.i, 112), side = [' middle', 'start', 'start', 'end', 'end'][c.i].trim(), dx = [0, -6, -14, 14, 6][c.i], ty = y + [0, 0, 10, 10, 0][c.i]; return `<text x="${(x + dx).toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${side}" class="${c.score == null ? 'off' : ''}">${c.key === 'overhead' ? 'Overhead' : c.name}</text>`; }).join('')}</svg>
    <p class="mid"><b>${hi.score - low.score < 5 ? 'Your lifts are well balanced' : `${low.name} is furthest behind`}</b><br><span class="mute small">${hi.score - low.score < 5 ? 'All within 5 points of each other' : `${hi.name} is your strongest, ${pts(hi.score - low.score)} points ahead`}${none ? `. ${plural(none, 'kind')} of lift not scored yet` : ''}</span></p>`;
}
const setupScore = () => `<div class="card"><p class="mute" style="margin-bottom:var(--s3)">One number for how strong you are for your size.${S.profile ? ' You\'re nearly set up.' : ' Answer a few questions to get yours.'}</p>${S.profile ? btn('Finish setting up', '', 'go', 'score') : btn('Get my score', '', 'questions')}</div>`;

const V = {
  score() {
    const p = power(), pf = S.profile, about = `<details class="card about"><summary>How this works</summary><p>Each kind of lift is scored from your best set in its latest 90 days, using an estimated 1-rep max. DOTS, a powerlifting formula, adjusts it for body weight and sex, and an age table adjusts it for age.</p><p>Squat, deadlift and bench count for a quarter each. Overhead press and pull count for an eighth each, and are rougher estimates.</p><p>Counted lifts: back and front squat, deadlift, barbell bench (flat or incline), dips, overhead press, pull-ups, chin-ups and barbell rows. Machines and dumbbells don't convert reliably, so they aren't counted.</p><p>It's a guide to your own progress, not a ranking.</p></details>`;
    if (p.now == null) {
      const left = SC.NEEDED - p.have.length, step = (ok, t) => `<div class="row"><span><b>${t}</b></span>${ok ? `<span class="st on" aria-label="Done">${svg('tick')}</span>` : '<span class="end">Needed</span>'}</div>`;
      return head('Strength Score', { back: true }) + `<p class="lead" style="margin-bottom:var(--s4)">One number from 0 to 100 for how strong you are for your size.</p>
        <div class="list">${step(pf?.sex, 'Strength standards')}${step(pf?.body, 'Body weight')}${step(left <= 0, `${SC.NEEDED} kinds of lift (you have ${p.have.length})`)}</div>
        <p class="mute small" style="margin:var(--s2) 0 var(--s4)">Squat, deadlift, bench, overhead press and pull each count as one kind. Log them, or enter your best in the questions.</p>
        <div class="gap">${pf && !pf.sex ? btn('Choose strength standards', 'go big', 'setSex') : pf && !pf.body ? btn('Add body weight', 'go big', 'setBody') : btn(pf ? 'Update my answers' : 'Answer the questions', 'go big', 'questions')}</div><div style="margin-top:var(--s5)">${about}</div>`;
    }
    const next = SC.nextLevel(p.now), weak = SC.CATS.filter(c => p.cats[c.key]).sort((a, b) => p.cats[a.key].score - p.cats[b.key].score)[0], none = SC.CATS.filter(c => !p.cats[c.key]);
    const idea = suggestOne(p.cats[weak.key].exId), stale = daysAgo(pf.log.at(-1)?.at || pf.at) > 60;
    return head('Strength Score', { back: true }) + `<div class="hero">${pts(p.now)}</div><p class="lead"><b>${SC.scoreLevel(p.now)}</b>${next ? `. ${pts(next[0] - p.now)} more to ${next[1]}` : ''}.</p><p class="mute small" style="margin-bottom:var(--s4)">${moveText(scoreMove(p))}</p>
      ${liftRows(p)}
      ${none.length ? `<p class="mute small" style="margin-top:var(--s2)">Your score uses the ${SC.CATS.length - none.length} kinds of lift you have. It can move either way when you add another.</p>` : ''}
      <h2>Work on next</h2><p class="mute" style="margin-bottom:var(--s3)">${weak.name} is your lowest score${idea ? ', so it has the most room to grow. A good step toward its next milestone:' : '.'}</p>${idea ? `<div class="list">${targetRow(idea)}</div>` : ''}
      ${p.history.length > 1 ? `<h2>Over time</h2><section class="card"><div id="chart"></div></section>` : ''}
      <h2>Used for your score</h2><div class="list">${row(`Body weight: ${n(pf.body)} lbs`, stale ? 'Is this still right?' : 'Updated ' + date(pf.log.at(-1)?.at || pf.at), 'Update', 'setBody')}${row(`Strength standards: ${pf.sex === 'm' ? 'Men\'s' : 'Women\'s'}`, '', 'Change', 'setSex')}${row('Your answers', 'Age and best lifts', 'Update', 'questions')}</div><div style="margin-top:var(--s3)">${about}</div>`;
  },
  lift({ id }) {
    const p = power(), c = SC.CATS.find(c => c.key === id), all = p.steps(id);
    if (!c || !all.length) return missing();
    const x = p.cats[id], exId = all[0].exId, next = all.find(m => !m.hit);
    return head(c.name, { back: true }) + (x ? `<div class="hero">${pts(x.score)}</div><p class="lead"><b>${SC.scoreLevel(x.score)}</b>, from ${esc(exName(exId))} ${x.set.r ? esc(setText(x.set, x.lift.body)) : '0 reps'}.</p><div style="margin:var(--s3) 0 var(--s5)">${levelBar(x.score, c.name + ' score')}</div>`
      : `<p class="lead" style="margin-bottom:var(--s4)">Not scored yet. Log ${esc(exName(exId))}, or add it to your answers, and it starts counting.</p>`) +
      `<h2>Milestones</h2><div class="list">${all.map(m => `<div class="row step-row${m === next ? ' now' : ''}"><span><b>${m.name}</b><span class="${m === next ? '' : 'mute '}small">${m === next ? 'Next: ' : ''}${stepText(m)}${m.hit ? ' · Reached' + (m.when ? ' ' + date(m.when) : '') : ''}</span></span>${m.hit ? `<span class="st on" aria-label="Reached">${svg('tick')}</span>` : `<span class="end">${m.at}</span>`}</div>`).join('')}</div>
      <p class="mute small" style="margin-top:var(--s2)">For ${esc(exName(exId))} at ${n(S.profile.body)} lbs body weight. ${x && !all[0].body ? 'More weight for fewer reps, or less for more, counts too. ' : ''}These move if your body weight or age changes.</p>
      ${stats().ex[exId] ? `<div class="gap" style="margin-top:var(--s4)">${btn('See ' + exName(exId) + ' history', '', 'go', 'exercise', exId)}</div>` : ''}`;
  },
  home() {
    const p = nowProgram(), w = S.active, sets = w ? w.entries.flatMap(e => e.sets) : [], done = sets.filter(s => s.done).length;
    const change = S.programs.length > 1 && !w ? `<button class="link" ${act('pickProgram')}>Change</button>` : '';
    const from = p ? `<div class="from"><button class="tap" ${act('go', 'program', p.id)}>${esc(p.name)}</button>${change}</div>` : '';
    const card = (label, title, body, end) => `<section class="card next"><p class="over">${esc(label)}</p><h2 class="${title.length > 16 ? 'long' : ''}">${esc(title)}</h2>${body}<div class="gap">${end}</div></section>`;
    let h = tops('home') + notices() + weekStrip();
    if (w) {
      const own = p && w.source?.programId === p.id;
      h += card(`In progress · started ${time(w.start)}`, own ? w.name.replace(/^Week \d+, /, '') : w.name, (own ? from : '') + (sets.length ? progressLine(done, sets.length, 'Sets done') + exLines(w.entries.map(e => [withLabel(e.exId, e.name, e.label), `${e.sets.filter(s => s.done).length} of ${e.sets.length}`])) : '<p class="mute">No exercises yet.</p>'), btn('Continue workout', 'go big', 'resume'));
    } else if (p) {
      const { next, done } = L.programPlace(p, S.workouts), all = p.weeks.reduce((a, x) => a + x.days.length, 0), line = progressLine(done.size, all, 'Program progress') + `<p class="mute small">${done.size} of ${plural(all, 'workout')} done</p>`, day = next && p.weeks[next.w].days[next.d];
      const other = btn('Do a different workout', '', 'other');
      h += next ? card(`Next up · ${p.weeks[next.w].name}, day ${next.d + 1}`, day.name, from + line + exLines(day.items.map(i => [withLabel(i.exId, '', i.label), i.reps ? `${i.sets} × ${i.reps}` : plural(i.sets, 'set')])), btn('Start workout', 'go big', 'startDay', p.id, next.w, next.d) + other)
        : card('Program done', 'You did it', from + line + '<p style="margin:var(--s2) 0">You finished every workout. Start it over or pick another one.</p>', btn('Start the program over', 'go big', 'restartProgram', p.id) + other);
    } else h += card('No program yet', 'Ready to lift', '<p class="mute">Follow a program, or pick exercises as you go.</p>', btn('Add a program', 'go big', 'go', 'import') + (S.routines.length ? btn('Start a routine', '', 'other') : '') + btn('Start an empty workout', '', 'startEmpty'));
    const pw = power();
    return h + (pw.now != null ? `<button class="card scorecard" ${act('go', 'score')}><strong class="num">${pts(pw.now)}</strong><span><b>Strength Score</b><br><span class="mute small">${SC.scoreLevel(pw.now)}${scoreMove(pw) ? ', ' + moveText(scoreMove(pw)).toLowerCase() : ''}</span></span>${svg('next')}</button>` : more('Strength Score') + setupScore());
  },
  muscles() {
    const seen = lastWorked(), all = GROUPS.filter(g => g !== 'Other');
    return head('Rest days', { back: true }) + `<p class="mute" style="margin-bottom:var(--s3)">Days since you last trained each muscle.</p><div class="list">${all.filter(g => seen[g]).sort((a, b) => seen[a] - seen[b]).map(g => `<div class="row"><span><b>${g}</b><span class="mute small">${fullDate(seen[g])}</span></span><strong class="num" style="font-size:var(--t-stat);font-weight:var(--heavy)">${Math.max(0, daysAgo(seen[g]))}</strong></div>`).join('')}${all.filter(g => !seen[g]).map(g => `<div class="row"><span><b>${g}</b></span><span class="end">Not yet</span></div>`).join('')}</div>`;
  },
  questions() {
    const f = ui.pf, i = ui.step, q = QUESTIONS[i], lift = L.MAJORS.find(m => m.key === q.key), up = q.key === 'pullup', last = i === QUESTIONS.length - 1;
    const box = (label, k, ph, mode = 'decimal') => field(label, `<input value="${esc(f[k])}" inputmode="${mode}" maxlength="6" placeholder="${ph}" autocomplete="off" ${inp('pf', k)}>`);
    let body;
    if (q.key === 'sex') body = `<div class="gap">${[['m', 'Men\'s'], ['f', 'Women\'s']].map(([v, l]) => `<button class="btn pickone" ${act('sex', v)} aria-pressed="${f.sex === v}">${l}</button>`).join('')}</div>`;
    else if (!lift) body = box(q.label, q.key, q.ph, q.mode);
    else body = `<div class="two">${box(up ? 'Most reps' : 'Weight (lbs)', q.key + (up ? 'R' : 'W'), '', up ? 'numeric' : 'decimal')}${box(up ? 'Added weight (optional)' : 'Reps', q.key + (up ? 'W' : 'R'), up ? 'None' : '', up ? 'decimal' : 'numeric')}</div><p class="mute small est" id="est-${q.key}">${estText(q.key)}</p>`;
    return head('Your strength', { back: true }) + `<div class="quiz"><div class="meter"><span>${i + 1} of ${QUESTIONS.length}</span>${bar(i + 1, QUESTIONS.length, 'Question progress')}</div>
      <h2 class="ask">${q.ask}</h2><p class="mute">${q.why}</p>${body}
      <div class="gap">${q.key === 'sex' && !f.sex ? '' : btn(last ? 'See my score' : 'Next', 'go big', 'nextQuestion')}${q.skip ? btn(q.skip, '', 'skipQuestion') : ''}${i === 0 && S.profile ? btn('Delete my answers', 'bad', 'clearQuestions') : ''}</div></div>`;
  },
  workout() {
    const w = S.active;
    if (!w) return missing();
    const sets = w.entries.flatMap(e => e.sets), done = sets.filter(s => s.done).length, all = sets.length > 0 && done === sets.length;
    return head(w.name, { back: true, end: `<button class="icon" ${act('workoutMenu')} aria-label="Workout options">${svg('more')}</button>` }) +
      `<div class="meter"><span class="num">${done} of ${plural(sets.length, 'set')}</span>${bar(done, sets.length, 'Sets done')}</div>` + (ui.update ? notices() : '') + logCards(w) +
      `<div class="gap">${btn('Add exercise', '', 'addEntry')}${btn('Finish workout', (all ? 'go ' : '') + 'big', 'finish')}</div>`;
  },
  plans() {
    const now = nowProgram(), groups = L.bySource(S.programs), named = groups.some(g => g.source);
    const tabs = [['all', 'All'], ...(named ? groups.map(g => ['s:' + g.source, g.source || 'No source yet']) : S.programs.length ? [['s:', 'Programs']] : []), ['routines', 'My routines']];
    if (!tabs.some(x => x[0] === ui.filter)) ui.filter = 'all';
    const on = ui.filter, tags = a => `<span class="tags">${a.map(([x, c]) => `<i class="${c || ''}">${esc(x)}</i>`).join('')}</span>`;
    const program = p => { const { done } = L.programPlace(p, S.workouts), len = p.weeks.map(w => w.days.length), all = len.reduce((a, b) => a + b, 0), lo = Math.min(...len), hi = Math.max(...len);
      return `<button class="card pcard" ${act('go', 'program', p.id)}><b>${esc(p.name)}</b>${p.source ? `<span class="mute small">${esc(p.source)}</span>` : ''}${tags([[plural(p.weeks.length, 'week')], [(lo === hi ? plural(hi, 'day') : `${lo}-${hi} days`) + ' a week'], ...(p === now && S.programs.length > 1 ? [['Current', 'now']] : [])])}<span class="pline">${bar(done.size, all, 'Program progress')}<span class="mute small num">${done.size} of ${all}</span></span></button>`; };
    const routine = r => `<div class="card pcard two-up"><button class="tap" ${act('go', 'routine', r.id)}><b>${esc(r.name)}</b><span class="mute small">${esc(r.items.map(i => exName(i.exId)).slice(0, 3).join(', ') || 'No exercises yet')}</span></button>${btn('Start', '', 'startRoutine', r.id)}</div>`;
    const list = [...groups.filter(g => on === 'all' || (on.startsWith('s:') && (!named || on.slice(2) === g.source))).flatMap(g => g.programs).map(program), ...(on === 'all' || on === 'routines' ? S.routines.map(routine) : [])];
    return head('Programs', { end: gear }) + `<div class="two">${btn('Add program', 'go', 'go', 'import')}${btn('Create routine', '', 'newRoutine')}</div>
      <div class="chips">${tabs.map(([k, l]) => `<button ${act('filter', k)} aria-pressed="${k === on}">${esc(l)}</button>`).join('')}</div>` +
      (list.length ? list.join('') : `<p class="empty">${on === 'routines' ? 'Save the workouts you repeat, like Push Day, and start them with one tap.' : 'Turn a program PDF into workouts you can follow week by week, or create a routine of your own.'}</p>`) +
      (on === 'all' && groups.some(g => !g.source) ? `<p class="mute small" style="margin-top:var(--s3)">To filter programs by coach or brand, open one and tap Set source.</p>` : '');
  },
  routine({ id }) {
    const r = S.routines.find(r => r.id === id);
    if (!r) return missing();
    return head('Edit routine', { back: true }) + field('Name', `<input value="${esc(r.name)}" maxlength="80" autocomplete="off" ${inp('dayName')}>`) + items(r) +
      `<div class="gap" style="margin-top:var(--s5)">${btn('Start this workout', 'go big', 'startRoutine', id)}${btn('Make a copy', '', 'copyRoutine', id)}${btn('Delete routine', 'bad', 'delRoutine', id)}</div>`;
  },
  program({ id }) {
    const p = S.programs.find(p => p.id === id);
    if (!p) return missing();
    const place = L.programPlace(p, S.workouts);
    const w = Math.min(ui.week[id] ?? place.next?.w ?? 0, p.weeks.length - 1);
    return head(p.name, { back: true }) + (p.source ? `<p style="margin:calc(-1 * var(--s2)) 0 var(--s2);font-weight:var(--strong)">${esc(p.source)}</p>` : '') + (p.notes ? `<p class="mute" style="margin-bottom:var(--s3)">${esc(p.notes)}</p>` : '') + weekTabs(p, w, id) +
      `<div class="list">${p.weeks[w].days.map((d, i) => `<div class="split">${row(d.name, plural(d.items.length, 'exercise') + (place.done.has(w + '.' + i) ? ', done' : ''), '', 'go', 'day', id, w, i)}${btn(place.done.has(w + '.' + i) ? 'Repeat' : 'Start', place.next && place.next.w === w && place.next.d === i ? 'go' : '', 'startDay', id, w, i)}</div>`).join('')}</div>` +
      `<div class="gap" style="margin-top:var(--s5)">${place.begun ? btn('Start the program over', '', 'restartProgram', id) : ''}${btn(p.source ? 'Change source' : 'Set source', '', 'setSource', id)}${btn('Rename program', '', 'renameProgram', id)}${btn('Delete program', 'bad', 'delProgram', id)}</div>`;
  },
  day({ id, w, d }) {
    const p = prog(id), day = p?.weeks[w]?.days[d];
    if (!day) return missing();
    const same = sameLater(p, +w, +d);
    return head(p.weeks[w].name, { back: true }) + field('Name', `<input value="${esc(day.name)}" maxlength="80" autocomplete="off" ${inp('dayName')}>`) +
      (same.length ? `<div class="note"><b>Make the same change later on?</b><p class="small">${esc(same.map(i => p.weeks[i].name).join(', '))} had this same workout.</p>${btn('Change ' + (same.length > 1 ? 'those weeks' : 'that week') + ' too', 'go', 'spread')}</div>` : '') + items(day) +
      (id === 'draft' ? `<div class="gap" style="margin-top:var(--s5)">${btn('Back to preview', '', 'back')}</div>` : `<div class="gap" style="margin-top:var(--s5)">${btn('Start this workout', 'go big', 'startDay', id, w, d)}</div>`);
  },
  import() {
    return head('Add program', { back: true }) + `<section class="card"><h3>1. Get the instructions</h3><p class="mute small" style="margin:var(--s2) 0 var(--s3)">Copy them, open the Claude app, attach your program PDF, paste, and send.</p>${btn('Copy instructions', 'go', 'copyPrompt')}</section>
      <section class="card"><h3>2. Bring back the answer</h3><p class="mute small" style="margin:var(--s2) 0 var(--s3)">Copy Claude's whole answer and paste it here, or choose a program file.</p>
      ${field('Claude\'s answer', `<textarea id="paste" placeholder="Paste here" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></textarea>`)}
      <div class="gap">${btn('Check this program', '', 'readPaste')}${btn('Choose a program file', '', 'fileProgram')}</div></section>
      <p class="mute small" style="margin-top:var(--s4)">You can check everything before it's saved. This step needs internet; the rest of the app doesn't.</p>`;
  },
  preview() {
    if (!draft) return missing();
    const p = draft.program, w = Math.min(ui.week.draft ?? 0, p.weeks.length - 1), used = usedNew();
    return head('Check program', { back: true }) + field('Name', `<input value="${esc(p.name)}" maxlength="100" autocomplete="off" ${inp('draftName')}>`) +
      `<div class="list" style="margin-bottom:var(--s4)">${row('Source', p.source || 'The coach or brand it\'s from', p.source ? 'Change' : 'Set', 'setSource', 'draft')}</div>` +
      `<p class="mute small" style="margin-bottom:var(--s3)">${plural(p.weeks.length, 'week')}, ${plural(p.weeks.reduce((a, x) => a + x.days.length, 0), 'workout')}. Tap a workout to check or fix it.</p>` + weekTabs(p, w, 'draft') +
      `<div class="list">${p.weeks[w].days.map((d, i) => row(d.name, d.items.map(x => exName(x.exId)).join(', '), '', 'go', 'day', 'draft', w, i)).join('')}</div>` +
      (used.length ? `<h2>New exercises</h2><p class="mute small" style="margin:calc(-1 * var(--s1)) 0 var(--s3)">These aren't in your list yet and will be added. If one is really an exercise you already have, tap it to match them.</p><div class="list">${used.map(e => row(e.name, e.bodyweight ? 'Bodyweight' : '', 'Match', 'match', e.id)).join('')}</div>` : '') +
      `<div class="gap" style="margin-top:var(--s5)">${btn('Save program', 'go big', 'saveDraft')}${btn('Discard', 'bad', 'dropDraft')}</div>`;
  },
  progress() {
    const { prs } = stats(), p = power(), from = L.weekStart(Date.now()), week = S.workouts.filter(w => w.start >= from);
    const sums = list => three([[n(list.length), list.length === 1 ? 'Workout' : 'Workouts'], [short(list.reduce((a, w) => a + L.volume(w.entries.flatMap(e => e.sets)), 0)), 'Lbs lifted'], ...[list.reduce((a, w) => a + (prs[w.id]?.length || 0), 0)].map(c => [n(c), c === 1 ? 'Record' : 'Records'])]);
    // The newest record for each exercise, heaviest weight first when one workout set several.
    const recent = [], order = ['weight', 'reps', 'e1rm'];
    for (const w of [...S.workouts].sort(L.byStart).reverse()) for (const r of [...(prs[w.id] || [])].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))) if (recent.length < 3 && !recent.some(x => x.exId === r.exId)) recent.push({ ...r, start: w.start });
    const seen = lastWorked(), rested = Object.keys(seen).sort((a, b) => seen[a] - seen[b]).slice(0, 3), view = ui.view || 'score';
    return head('Progress', { end: `<button class="pill" ${act('go', 'exercises')}>Exercises</button>${gear}` }) +
      `<h2 class="first">Lifetime</h2><section class="card">${sums(S.workouts)}</section><h2>This week</h2><section class="card">${sums(week)}</section>` +
      (recent.length ? `<h2>Latest records</h2><div class="list">${recent.map(r => row(exName(r.exId), `${L.KINDS[r.kind]}, ${date(r.start)}`, `<b class="num">${esc(recText(r.kind, r, isBW(r.exId)))}</b>`, 'go', 'exercise', r.exId)).join('')}</div>` : '') +
      (p.now == null ? more('Strength Score') + setupScore() : more('Strength Score', 'Details', 'go', 'score') + `<div class="chips three-up">${[['score', 'Score'], ['lifts', 'Lifts'], ['balance', 'Balance']].map(([k, l]) => `<button ${act('scoreView', k)} aria-pressed="${k === view}">${l}</button>`).join('')}</div>${view === 'lifts' ? liftRows(p) : `<section class="card">${view === 'balance' ? balance(p) : ring(p)}</section>`}`) +
      (rested.length ? more('Most rested', 'See all', 'go', 'muscles') + `<button class="card wide" ${act('go', 'muscles')}>${three(rested.map(g => { const d = Math.max(0, daysAgo(seen[g])); return [d, `${d === 1 ? 'day' : 'days'}, ${g.toLowerCase()}`]; }))}</button>` : '');
  },
  exercises() {
    const { ex: h } = stats();
    const ids = Object.keys(h).sort((a, b) => h[b].sessions.at(-1).start - h[a].sessions.at(-1).start);
    const rest = S.exercises.filter(e => !h[e.id]).sort((a, b) => a.name.localeCompare(b.name));
    return head('Exercises', { back: true }) +
      (ids.length ? `<div class="list">${ids.map(id => { const b = h[id].best, k = b.weight ? 'weight' : 'reps'; return row(exName(id), plural(h[id].sessions.length, 'workout') + ', last ' + date(h[id].sessions.at(-1).start), b[k] ? `<span class="num">${esc(recText(k, b[k], isBW(id)))}</span><br><span class="small">best</span>` : '', 'go', 'exercise', id); }).join('')}</div>` : `<p class="empty">Finish a workout and each exercise shows up here with its chart and records.</p>`) +
      (rest.length ? !ui.rest ? `<div class="gap" style="margin-top:var(--s5)">${btn(`Show ${plural(rest.length, 'exercise')} not logged yet`, '', 'showRest')}</div>` : `<h2>Your exercises, not logged yet</h2><div class="list">${rest.map(e => row(e.name, L.muscleOf(e), '', 'go', 'exercise', e.id)).join('')}</div>` : '');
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
    return head(exName(id), { back: true }) + body + (mine ? `<div class="gap" style="margin-top:var(--s5)">${btn('Edit exercise', '', 'editExercise', id)}${h || inUse(id) ? '' : btn('Delete exercise', 'bad', 'delExercise', id)}</div>` : '');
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
    return tops('history') + (h ? h + '</div>' : `<p class="empty">Finished workouts are listed here. You can edit or delete any of them.</p>`);
  },
  session({ id, fresh }) {
    const w = S.workouts.find(w => w.id === id);
    if (!w) return missing();
    const prs = stats().prs[id] || [], sets = w.entries.flatMap(e => e.sets), vol = L.volume(sets), safe = !notBackedUp().includes(w), offer = fresh && S.settings.backup && !safe;
    return head(fresh ? 'Workout saved' : w.name, { back: true }) +
      `<section class="card">${fresh ? `<h3>${esc(w.name)}</h3>` : ''}<p class="mute">${fullDate(w.start)}, ${time(w.start)}</p><div class="trio num tight" style="margin-top:var(--s3)">${[[sets.length, sets.length === 1 ? 'set' : 'sets'], ...(mins(w) ? [[mins(w), 'min']] : []), ...(vol ? [[short(vol), 'lbs total']] : [])].map(([v, l]) => `<span><strong>${v}</strong><br><small>${l}</small></span>`).join('')}</div>
      ${scoreNote(id)}${prs.length ? `<div style="margin-top:var(--s3)">${prs.map(p => `<p class="pr"><span class="badge">Record</span><span><b>${esc(exName(p.exId))}</b><br>${L.KINDS[p.kind]}: ${esc(recText(p.kind, p, isBW(p.exId)))}</span></p>`).join('')}</div>` : ''}${w.notes ? `<p style="margin-top:var(--s3);white-space:pre-wrap">${esc(w.notes)}</p>` : ''}</section>` +
      (fresh ? `<div class="gap" style="margin-top:var(--s4)">${offer ? btn('Back up now', 'go big', 'export') + `<p class="mute small">${isIOS ? 'Choose Save to Files, then iCloud Drive. ' : ''}You can turn this off in Settings.</p>` : safe ? '<p class="mute">This workout is in your latest backup.</p>' : ''}${btn('Done', offer ? '' : 'go big', 'back')}</div>` : '') +
      `<h2>Exercises</h2><div class="list">${w.entries.map(e => row(exName(e.exId, e.name) + (e.label ? ` (${e.label})` : ''), setsText(e.sets, isBW(e.exId)), '', 'go', 'exercise', e.exId)).join('')}</div>` +
      `<div class="gap" style="margin-top:var(--s5)">${btn('Edit workout', '', 'editWorkout', id)}${btn('Delete workout', 'bad', 'delWorkout', id)}</div>`;
  },
  edit() {
    if (!edit) return missing();
    const d = new Date(edit.start - new Date(edit.start).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    return head('Edit workout', { back: true }) + field('Name', `<input value="${esc(edit.name)}" maxlength="100" autocomplete="off" ${inp('editName')}>`) + field('Date and time', `<input type="datetime-local" value="${d}" ${inp('editDate')}>`) +
      logCards(edit) + `<div style="margin-top:var(--s4)">${field('Notes', `<textarea ${inp('editNotes')}>${esc(edit.notes)}</textarea>`)}</div><div class="gap">${btn('Add exercise', '', 'addEntry')}${btn('Save changes', 'go big', 'saveEdit')}${btn('Cancel', '', 'back')}</div>`;
  },
  settings() {
    const s = S.settings, seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button ${act('setting', k, v)} aria-pressed="${String(s[k]) === String(v)}">${l}</button>`).join('')}</div>`;
    return head('Settings', { back: true }) + (ui.update ? notices() : '') +
      `<section class="card"><h3 style="margin-bottom:var(--s3)">Appearance</h3>${seg('theme', [['auto', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']])}<h3 style="margin:var(--s5) 0 var(--s3)">Color</h3><div class="swatches">${[['orange', 'Orange', 'var(--orange)'], ['yellow', 'Yellow', 'var(--yellow)'], ['red', 'Red', 'var(--red)'], ['blue', 'Blue', 'var(--blue)']].map(([v, l, c]) => `<button ${act('setting', 'accent', v)} aria-pressed="${s.accent === v}"><i style="background:${c}"></i>${l}</button>`).join('')}</div></section>
      <section class="card"><label class="toggle"><span><b>Rest timer</b><br><span class="mute small">Starts when you finish a set</span></span><input type="checkbox" ${inp('timerOn')} ${s.timer ? 'checked' : ''}></label>
      ${s.timer ? `<div class="stepper" style="margin:var(--s3) 0 var(--s2)"><button class="step" ${act('rest', -15)} aria-label="Shorter rest">−</button><div style="text-align:center"><span>Rest time</span><strong class="num" style="font-size:var(--t-page);line-height:var(--lead-tight);font-weight:var(--heavy)">${clock(s.rest)}</strong></div><button class="step" ${act('rest', 15)} aria-label="Longer rest">+</button></div><p class="mute small">Programs with their own rest times use those instead. The timer can't alert you while your phone is locked.</p>` : ''}</section>
      <div class="list" style="margin:var(--s3) 0">${row('Weekly target: ' + plural(s.days, 'day'), 'Weeks that reach it count toward your streak', 'Change', 'setDays')}</div>
      <section class="card"><h3 style="margin-bottom:var(--s3)">Weight + and − buttons change by</h3>${seg('step', [[2.5, '2.5 lbs'], [5, '5 lbs'], [10, '10 lbs']])}</section>
      <section class="card"><h3>Backup</h3><p class="mute small" style="margin:var(--s2) 0 var(--s3)">Saves everything to one file: workouts, routines, programs, strength answers and settings. Keep it in iCloud Drive or email it to yourself. ${S.meta.lastBackup ? 'Last backup: ' + fullDate(S.meta.lastBackup) + '.' : 'No backup made yet.'}</p>
      <label class="toggle" style="margin-bottom:var(--s3)"><span><b>Offer after each workout</b><br><span class="mute small">Shows a Back up now button when you finish</span></span><input type="checkbox" ${inp('backupOn')} ${s.backup ? 'checked' : ''}></label>
      <div class="gap">${btn('Export backup', 'go', 'export')}${btn('Import backup', '', 'import')}${S.meta.undo ? btn('Undo last import', '', 'undoImport') : ''}</div></section>
      <section class="card"><h3>Storage</h3><p class="mute small" style="margin-top:var(--s2)">${plural(S.workouts.length, 'workout')} saved on this device. ${ui.persisted ? 'Persistent storage is on, so your phone won\'t clear your data to free up space.' : 'Persistent storage isn\'t on yet. Your data is saved, but your phone could clear it if you run very low on space, so keep a recent backup.'} Deleting the app from your Home Screen can delete your data.</p>${ui.persisted ? '' : `<div class="gap" style="margin-top:var(--s3)">${btn('Ask for persistent storage', '', 'persist')}</div>`}</section>
      <p class="mute small" style="text-align:center;margin-top:var(--s5)">${ui.version ? 'Version ' + esc(ui.version) : ''}</p>`;
  },
};
const missing = () => head('Not found', { back: true }) + `<p class="empty">This has been deleted.</p>`;
const prog = id => (id === 'draft' ? draft?.program : S.programs.find(p => p.id === id));
const weekTabs = (p, w, id) => (p.weeks.length < 2 ? `<h2>${esc(p.weeks[0].name)}</h2>` : `<div class="weeks">${p.weeks.map((x, i) => `<button ${act('week', id, i)} aria-pressed="${i === w}">${esc(p.weeks.length > 5 ? x.name.replace(/^Week /, 'Wk ') : x.name)}</button>`).join('')}</div>`);
const items = d => `<h2>Exercises</h2>` + (d.items.length ? `<div class="list">${d.items.map((i, k) => row(exName(i.exId) + (i.label ? ` (${i.label})` : ''), (i.superset ? 'Superset ' + i.superset + ' · ' : '') + targetText(i), 'Edit', 'item', k)).join('')}</div>` : `<p class="empty">Add the first exercise.</p>`) + `<div class="gap" style="margin-top:var(--s3)">${btn('Add exercise', d.items.length ? '' : 'go', 'addItem')}</div>`;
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

/* ================= movement ================= */
// Pages slide (push, pop), tabs raise their cards (tab) and questions nudge sideways (next, prev).
// The new screen is always drawn and usable straight away; only its picture moves. Off with Reduce Motion.
const calm = matchMedia('(prefers-reduced-motion: reduce)'), PACE = 260, EASE = 'cubic-bezier(.2,.8,.2,1)';
let moves = [], settle = 0, drawn = false, glide = null;
const play = (el, from, to, opts = {}) => {
  if (calm.matches || !el?.animate) return;
  const a = el.animate([from, to], { duration: PACE, easing: EASE, ...opts }); moves.push(a); return a;
};
function endMoves() {
  clearTimeout(settle); moves.forEach(a => a.cancel()); moves = [];
  $('.ghost')?.remove(); $('#app').classList.remove('moving');
}
// Takes the old page off the screen's place and keeps it as a picture that can slide away.
function oldPage(y) {
  const g = document.createElement('div'), page = document.createElement('div'), x = $('#app .weeks')?.scrollLeft;
  g.className = 'ghost'; g.inert = true; g.setAttribute('aria-hidden', 'true'); page.style.marginTop = -y + 'px';
  page.append(...$('#app').childNodes); page.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
  g.append(page); document.body.append(g);
  if (x) page.querySelector('.weeks').scrollLeft = x;
  return g;
}
function movePage(move, old) {
  const app = $('#app'), here = { transform: 'none', opacity: 1 };
  if (old) {
    const over = { transform: 'translateX(100%)', opacity: 1 }, under = { transform: 'translateX(-28%)', opacity: .5 }, back = move === 'pop';
    app.classList.add('moving'); old.classList.toggle('over', back);
    play(app, back ? under : over, here, { fill: 'backwards' }); play(old.firstChild, here, back ? over : under, { fill: 'forwards' });
    settle = setTimeout(endMoves, PACE + 60); // a timer, so the old page always goes
  } else if (move === 'next' || move === 'prev') play(app, { transform: `translateX(${move === 'next' ? 36 : -36}px)`, opacity: 0 }, here);
  else if (move === 'tab') {
    let i = 0;
    for (const e of [...app.children].filter(e => e.getBoundingClientRect().top < innerHeight)) {
      if (e.tagName === 'HEADER') { if (!e.classList.contains('tops')) play(e, { opacity: 0 }, { opacity: 1 }); continue; }
      play(e, { transform: 'translateY(26px) scale(.97)', opacity: 0 }, here, { delay: 30 * Math.min(i++, 6), fill: 'backwards' });
    }
  }
}
// The pieces of the workout screen that glide when a different exercise opens.
const pieces = () => [...document.querySelectorAll('#app > :not(.exs), .exs > *')];
const openCard = () => $('#app .exs .open')?.dataset.e;
function playGlide() {
  const was = glide; glide = null; if (!was) return;
  const now = pieces(); if (now.length !== was.tops.length) return;
  now.map(e => e.getBoundingClientRect()).forEach((b, i) => {
    const by = was.tops[i] - b.top;
    if (Math.abs(by) > 1 && Math.min(b.top, was.tops[i]) < innerHeight && Math.max(b.bottom, was.tops[i]) > 0) play(now[i], { transform: `translateY(${by}px)` }, { transform: 'none' });
  });
  for (const e of $('#app .exs .open')?.children || []) if (!e.classList.contains('ex-head')) play(e, { opacity: 0 }, { opacity: 1 });
}

/* ================= drawing the screen ================= */
function render({ keep = true, move = '' } = {}) {
  const was = keep && $('#app .exs') ? { open: openCard(), tops: pieces().map(e => e.getBoundingClientRect().top) } : null;
  if (!keep) endMoves();
  const y = scrollY, f = document.activeElement?.dataset?.a ? [document.activeElement.dataset.a, document.activeElement.dataset.x] : null;
  const wk = $('#app .weeks')?.scrollLeft, old = drawn && !calm.matches && (move === 'push' || move === 'pop') ? oldPage(y) : null;
  $('#app').innerHTML = V[top().v](top());
  const tabs = ['home', 'plans', 'progress'];
  if (!$('#nav').children.length) $('#nav').innerHTML = '<i></i>' + ['Train', 'Programs', 'Progress'].map((l, i) => `<button ${act('tab', tabs[i])}>${svg(tabs[i])}${l}</button>`).join('');
  $('#nav').style.setProperty('--at', tabs.indexOf(tab));
  $('#nav').querySelectorAll('button').forEach((b, i) => (tabs[i] === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  drawTop();
  scrollTo(0, keep ? y : 0);
  const weeks = $('#app .weeks');
  if (weeks) { const on = weeks.querySelector('[aria-pressed=true]'); weeks.scrollLeft = keep && wk != null ? wk : on.offsetLeft - weeks.clientWidth / 2 + 30; }
  if (keep && f) [...document.querySelectorAll(`#app [data-a="${f[0]}"]`)].find(b => b.dataset.x === f[1])?.focus({ preventScroll: true });
  tickTimer();
  glide = was && openCard() !== was.open ? was : null;
  if (drawn && move) movePage(move, old);
  drawn = true;
}
function go(v, params = {}) { hideToast(); top().y = scrollY; stack.push({ v, ...params }); render({ keep: false, move: 'push' }); }
function back() {
  hideToast();
  const was = stack.pop();
  if (was.v === 'edit') { edit = null; sel = null; }
  if (was.v === 'day') snap = null;
  if (!stack.length) stack = [{ v: tab }];
  render({ keep: false, move: 'pop' });
  scrollTo(0, top().y || 0);
}
function goTab(k) {
  hideToast();
  if (stack.some(s => s.v === 'edit')) sel = null;
  const move = tab !== k ? 'tab' : stack.length > 1 ? 'pop' : top().v === k ? '' : 'tab';
  tab = k; stack = [{ v: k }]; edit = null; snap = null; draft = null;
  render({ keep: false, move });
}
// The workout in progress sits on top of Train, so Back and the Train tab both lead there.
function goWorkout() {
  tab = 'home'; stack = [{ v: 'home' }, { v: 'workout' }]; edit = null; snap = null; draft = null;
  if (!S.active.entries[sel?.e]?.sets[sel?.s]) sel = L.resumeAt(S.active.entries);
  render({ keep: false, move: 'push' });
  showOpenSet();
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
  document.documentElement.dataset.accent = S.settings.accent;
  $('meta[name=theme-color]').content = dark ? '#10131a' : '#eceef2';
}

/* ================= chart ================= */
const drawTop = () => { if (top().v === 'exercise') drawChart(top().id); if (top().v === 'score') plot(power().history.map(h => ({ t: h.at, v: h.score })), 'score'); };
function drawChart(id) {
  const h = stats().ex[id], k = ui.metric;
  if (h && k) plot(h.sessions.map(s => ({ t: s.start, v: k === 'volume' ? s.volume : s.best[k]?.v || 0 })).filter(p => p.v > 0), k);
}
function plot(pts, k) {
  const box = $('#chart'); if (!box || !pts.length) return;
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
  const unit = v => (k === 'score' ? (Math.round(v * 10) / 10).toFixed(1) : k === 'reps' ? plural(v, 'rep') : n(Math.round(v * 10) / 10) + ' lbs');
  const label = { weight: 'Heaviest set', e1rm: 'Estimated 1-rep max', reps: 'Most reps in a set', volume: 'Total lifted (weight × reps)', score: 'Strength Score' }[k];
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
    if (c === 'resume') return goWorkout();
    if (c !== 'new') return;
  }
  const entries = list.map(i => L.makeEntry(i, exName(i.exId), L.lastTime(S.workouts, i.exId, i.label)));
  S.active = { id: L.uid(), name, start: Date.now(), end: null, notes: '', source: { routineId: null, programId: null, w: null, d: null, ...source }, entries };
  ui.cues.clear();
  saveActive();
  askPersist();
  sel = null;
  goWorkout();
  if (!entries.length) A.addEntry();
}
async function askPersist() {
  try { ui.persisted = (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false; } catch { ui.persisted = false; }
}
function showOpenSet() {
  requestAnimationFrame(() => {
    const card = $('#app .exs .open'); if (!card) return playGlide();
    const a = card.getBoundingClientRect().top, p = card.querySelector('.panel'), low = ($('#timer').hidden ? $('#nav') : $('#timer')).getBoundingClientRect().top - 12;
    const main = p && (p.querySelector('.big') || p).getBoundingClientRect(), end = main ? main.bottom : card.getBoundingClientRect().bottom, min = 12;
    // Show the exercise from its name down. If that can't fit, the main button matters most.
    const by = end > low ? Math.max(Math.min(end - low, a - min), main ? end - low : 0) : a < min ? Math.max(a - min, end - low) : 0;
    // When another exercise opens, the glide below covers the scrolling too, so it all moves as one.
    if (by) scrollBy({ top: by, behavior: calm.matches || glide || $('.ghost') ? 'auto' : 'smooth' });
    playGlide();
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
  topView(k) { if (top().v === k) return; stack = [{ v: k }]; render({ keep: false, move: 'tab' }); },
  allEx() { ui.allEx = !ui.allEx; render(); },
  filter(...k) { ui.filter = k.join('|'); render(); },
  scoreView(k) { ui.view = k; render(); },
  async setDays() {
    const c = await choose('How many days a week do you want to train?', 'A week counts toward your streak when you reach this. Weeks run Sunday to Saturday.', [1, 2, 3, 4, 5, 6, 7].map(d => [plural(d, 'day') + (d === S.settings.days ? ' (now)' : ''), String(d)]));
    if (c) { S.settings.days = +c; saveSettings(); render(); }
  },
  async tab(k) { if (await mayLeave(true)) goTab(k); },
  async back() { if (top().v === 'questions' && ui.step > 0) return showQuestion(ui.step - 1); if (!await mayLeave(false)) return; if (top().v === 'preview') draft = null; back(); },
  go(v, a, b, c) {
    if (v === 'day') { snap = JSON.stringify(prog(a).weeks[b].days[c].items); return go('day', { id: a, w: b, d: c }); }
    go(v, a ? { id: a } : {});
  },
  pick: v => closeSheet(v || null),
  async newExercise(...parts) {
    const name = parts.join('|');
    const id = await exerciseForm({ name, group: name ? L.muscleOf({ name }) : 'Chest', bodyweight: false }, 'New exercise', 'Create exercise');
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

  resume: () => goWorkout(),
  showRest() { ui.rest = true; render(); },
  async other() {
    const p = nowProgram();
    const c = await choose('Do a different workout', '', [...(p ? [['Pick another day in this program', 'day']] : []), ...S.routines.map(r => [r.name, 'r' + r.id]), ['Empty workout', 'empty']]);
    if (c === 'day') return go('program', { id: p.id });
    if (c === 'empty') return A.startEmpty();
    if (c) A.startRoutine(c.slice(1));
  },
  openEx(ei) {
    ei = +ei;
    const s = W().entries[ei].sets.findIndex(x => !x.done);
    sel = sel?.e === ei ? null : { e: ei, s: isEdit() ? -1 : s };
    render(); showOpenSet();
  },
  open(e, s) { sel = { e: +e, s: +s }; render(); showOpenSet(); },
  closeSet() { sel = { e: sel.e, s: -1 }; render(); },
  bump(e, s, k, dir) {
    const v = W().entries[e].sets[s][k], step = k === 'w' ? S.settings.step : 1;
    setValue(+e, +s, k, Math.max(0, Math.round(((v || 0) + dir * step) * 100) / 100)); render();
  },
  tick(ei, si) {
    ei = +ei; si = +si;
    const w = S.active, e = w.entries[ei], s = e.sets[si], bw = isBW(e.exId);
    if (s.done) { s.done = false; sel = { e: ei, s: si }; saveActive(); return render(); }
    if ((!(s.r > 0) || (s.w == null && !bw)) && (sel?.e !== ei || sel.s !== si)) A.open(ei, si); // open it so there's somewhere to type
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
  delSet(ei, si) { W().entries[ei].sets.splice(si, 1); sel = { e: +ei, s: -1 }; saveW(); render(); },
  cue(k) { ui.cues.has(k) ? ui.cues.delete(k) : ui.cues.add(k); render(); },
  async addEntry() {
    const id = await pickExercise('Add exercise'); const w = W();
    if (!id || !w) return;
    const i = blankItem(id), en = L.makeEntry(i, exName(id), L.lastTime(S.workouts, id, '', w.start, w.id));
    en.target = 0; en.reps = '';
    if (isEdit()) en.sets = [{ w: null, r: null, done: true }];
    w.entries.push(en); sel = { e: w.entries.length - 1, s: 0 }; saveW(); render(); showOpenSet();
  },
  // The light bulb: a suggested weight, where it came from, and one tap to use it.
  async advise(ei) {
    ei = +ei;
    const e = S.active.entries[ei], name = exName(e.exId, e.name), bw = isBW(e.exId);
    const a = adviseFor({ entry: e, name, bw, workouts: S.workouts, active: S.active, profile: S.profile, power: power(), age: L.ageNow(S.profile), step: S.settings.step });
    if (a.none) {
      const why = {
        done: ['All sets done', 'There are no sets left to suggest a weight for.'],
        timed: ['No weight for this one', 'It\'s timed or as many reps as you can. ' + (bw ? 'Your body weight is enough.' : 'Pick something light you can keep moving.')],
        body: ['Just your body weight', 'This one is usually done without added weight. Add a little once you can beat the rep goal on every set.'],
        unknown: ['No suggestion yet', 'There\'s no reliable way to work this one out from your other lifts. Start with a weight you could do for 2 or 3 more reps than the goal. Once you\'ve logged it, suggestions will come from your own sets.'],
        setup: ['Tell me your main lifts first', 'Answer the strength questions, or log this exercise once, and I can suggest a weight.'],
      }[a.none];
      const c = await sheet(`<h2>${why[0]}</h2><p class="mute">${esc(name)}</p><p>${why[1]}</p><div class="gap">${a.none === 'setup' ? btn('Answer the questions', 'go', 'pick', 'ask') : ''}${btn('Close', '', 'pick', '')}</div>`);
      if (c === 'ask') A.questions();
      return;
    }
    const say = s => (s.w ? (bw ? '+' : '') + n(s.w) + ' lbs' : 'Body weight'), goal = s => [s.goal.reps ? s.goal.reps + (/^[\d\s–-]+$/.test(s.goal.reps) ? ' reps' : '') : plural(s.reps.lo, 'rep'), s.goal.effort].filter(Boolean).join(', ');
    const same = a.sets.every(s => s.w === a.sets[0].w), f = a.from, short = a.sets.some(s => s.short);
    const list = (f.lifts || []).map((l, i) => `${liftWords([l])[0]} (${setText(l.set, isBW(l.exId))})`);
    const why = f.how === 'today' ? `From the ${setText(f.set, bw)} you did today.`
      : f.how === 'own' ? `From your own sets: ${setText(f.set, bw)} on ${date(f.start)}.${f.gap > 28 ? ' A little lighter, as it\'s been a while.' : ''}`
      : f.how === 'told' ? `From the best you ${f.lifts[0].told ? 'told us' : 'logged'}: ${setText(f.lifts[0].set, bw)}.`
      : `You haven't logged this yet, so it's estimated from the lifts behind your Strength Score: ${list.join(' and ')}. It's set a bit light on purpose.`;
    const sure = { high: ['High', 'Based on what you\'ve lifted.'], medium: ['Medium', 'Adjust after your first set.'], low: ['Low', 'Treat it as a starting point.'] }[a.sure];
    const c = await sheet(`<h2 class="try">${same ? (a.sets[0].w ? 'Try ' + say(a.sets[0]) : 'Body weight only') : 'Try these weights'}</h2><p class="mute">${esc(name)}${same && a.sets.every(s => goal(s) === goal(a.sets[0])) ? ' · ' + esc(goal(a.sets[0])) : ''}</p>
      ${same && a.sets.every(s => goal(s) === goal(a.sets[0])) ? '' : `<div class="lines trylist">${a.sets.map(s => `<div><span>Set ${s.n}<span class="mute small"> · ${esc(goal(s))}</span></span><b class="num">${say(s)}</b></div>`).join('')}</div>`}
      ${a.note.length || short ? `<p>${esc([...a.note, short ? 'This may be hard with your full body weight, so use a band or an assisted machine if you need it.' : ''].filter(Boolean).join(' '))}</p>` : ''}
      <p>${esc(why)}</p><p><b>How sure: ${sure[0]}.</b> ${sure[1]}</p>
      <div class="gap">${btn(a.sets.length === 1 ? 'Use it for this set' : `Use for ${a.sets.length} sets`, 'go big', 'pick', 'use')}${btn('Close', '', 'pick', '')}</div>`);
    if (c !== 'use' || S.active?.entries[ei] !== e) return;
    for (const s of a.sets) if (e.sets[s.si] && !e.sets[s.si].done) e.sets[s.si].w = s.w;
    saveActive(); render(); toast(same ? `${say(a.sets[0])} filled in.` : 'Weights filled in.');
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
        else { const made = { id: 'c-' + L.uid(), name, group: L.muscleOf({ name }), bodyweight: false }; S.exercises.push(made); save(['put', 'exercises', made]); id = made.id; }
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
    if (c === 'del' && await confirmSheet('Discard this workout?', 'Everything you logged in it will be lost.', 'Discard workout')) { S.active = null; sel = null; saveActive(); goTab('home'); }
  },
  askOk: () => closeSheet({ text: $('#ask').value.trim() }),
  async finish() {
    const w = S.active, all = w.entries.flatMap(e => e.sets), done = all.filter(s => s.done).length;
    if (!done) { if (await confirmSheet('No sets are marked done', 'There is nothing to save yet. Keep going, or discard this workout.', 'Discard workout')) { S.active = null; saveActive(); goTab('home'); } return; }
    if (all.length > done && !await confirmSheet('Finish workout?', `${plural(all.length - done, 'set')} not marked done will be left out.`, 'Finish workout', 'go')) return;
    const f = { ...w, end: Date.now(), entries: w.entries.map(e => ({ ...e, sets: e.sets.filter(s => s.done) })).filter(e => e.sets.length) };
    delete f.timer;
    if (!await save(['put', 'workouts', f], ['del', 'meta', 'active'])) return;
    S.workouts.push(f); S.active = null; cache = null; sel = null;
    tab = 'home'; stack = [{ v: 'home' }]; go('session', { id: f.id, fresh: true });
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

  async pickProgram() {
    const id = await choose('Change program', 'Your place in each program is kept.', S.programs.map(p => [p.name, p.id]));
    const p = id && prog(id); if (!p) return;
    p.pickedAt = Date.now(); save(['put', 'programs', p]); render();
  },
  questions() { if (!ui.pf) { ui.pf = formOf(S.profile); ui.step = 0; } go('questions'); },
  sex(v) { ui.pf.sex = v; showQuestion(ui.step + 1); },
  nextQuestion() {
    const bad = answerProblem(QUESTIONS[ui.step].key);
    if (bad) return toast(bad);
    if (ui.step < QUESTIONS.length - 1) showQuestion(ui.step + 1); else A.saveQuestions();
  },
  skipQuestion() {
    const k = QUESTIONS[ui.step].key;
    for (const x of [k, k + 'W', k + 'R']) if (x in ui.pf) ui.pf[x] = '';
    if (ui.step < QUESTIONS.length - 1) showQuestion(ui.step + 1); else A.saveQuestions();
  },
  async saveQuestions() {
    const age = answer('age'), body = answer('body'), log = S.profile?.log || [], at = Date.now();
    S.profile = L.cleanProfile({ at, sex: ui.pf.sex, log: !body ? [] : log.at(-1)?.w === body ? log : [...log, { at, w: body }], age: age && Math.round(age), body, exp: S.profile?.exp, lifts: Object.fromEntries(L.MAJORS.map(m => {
      const old = S.profile?.lifts[m.key], w = answer(m.key + 'W') || null, r = answer(m.key + 'R');
      return [m.key, { w, r, at: old && old.w === w && old.r === r ? old.at || S.profile.at : at }]; // an unchanged answer keeps its date
    })) });
    if (!await saveProfile()) return;
    ui.pf = null; back(); if (top().v !== 'score') go('score'); else scrollTo(0, 0);
  },
  async clearQuestions() {
    if (!await confirmSheet('Delete your answers?', 'Your age, body weights and lifts are removed, so your Strength Score goes too. Your workouts stay.', 'Delete answers')) return;
    S.profile = null; saveProfile(); ui.pf = null; back(); toast('Answers deleted.');
  },
  async setBody() {
    const p = sheet(`<h2>Body weight</h2>${field('Pounds', `<input id="bw" value="${S.profile.body ?? ''}" inputmode="decimal" maxlength="6" autocomplete="off">`)}<div class="gap">${btn('Save', 'go', 'bodyOk')}${btn('Cancel', '', 'pick', '')}</div>`);
    $('#bw').focus(); $('#bw').select();
    A.bodyOk = () => { const v = number($('#bw').value); if (!(v >= 50 && v <= 800)) return toast('Check your weight. It should be in pounds.'); closeSheet(v); };
    const w = await p; if (!w) return;
    const now = Date.now(), log = [...S.profile.log]; if (log.length > 1 && !daysAgo(log.at(-1).at)) log.pop(); // one entry a day is enough
    S.profile = L.cleanProfile({ ...S.profile, body: w, log: [...log, { at: now, w }] }); ui.pf = null;
    if (await saveProfile()) toast('Body weight saved.'); render();
  },
  async setSex() {
    const c = await choose('Which strength standards fit you?', 'Typical lifts differ for men and women, so your score needs this.', [['Men\'s', 'm'], ['Women\'s', 'f']]);
    if (c) { S.profile = { ...S.profile, sex: c }; ui.pf = null; saveProfile(); render(); }
  },

  week(id, i) { ui.week[id] = +i; render(); },
  async setSource(id) {
    const p = prog(id), list = L.bySource(S.programs).map(g => g.source).filter(Boolean), cur = p.source || '';
    const c = await choose('Where is this program from?', 'You can filter your programs by this.', [
      ...list.filter(x => !L.sameSource(x, cur)).map(x => [x, 's' + list.indexOf(x)]), ['Add a new source', 'new'],
      ...(cur && id !== 'draft' ? [[`Rename “${cur}”`, 'rename']] : []), ...(cur ? [['Remove source', 'none']] : [])]);
    if (!c) return;
    let to = c[0] === 's' ? list[+c.slice(1)] : '';
    if (c === 'new' || c === 'rename') {
      to = await ask(c === 'new' ? 'New source' : 'Rename source', c === 'rename' ? cur : '', false, 'Coach or brand');
      if (!to) return;
      to = to.slice(0, 60);
      // Reuse the spelling already in the list, unless the spelling is what's being changed.
      if (!(c === 'rename' && L.sameSource(to, cur))) to = list.find(x => L.sameSource(x, to)) || to;
    }
    const change = c === 'rename' ? S.programs.filter(x => L.sameSource(x.source, cur)) : [p];
    for (const x of change) x.source = to;
    if (id !== 'draft') save(...change.map(x => ['put', 'programs', x]));
    render();
  },
  async renameProgram(id) { const p = prog(id), v = await ask('Rename program', p.name); if (v) { p.name = v; save(['put', 'programs', p]); render(); } },
  async restartProgram(id) { if (!await confirmSheet('Start the program over?', 'You\'ll go back to the first workout. Everything you logged stays in your history.', 'Start over', 'go')) return; const p = prog(id); p.startedAt = Date.now(); delete ui.week[id]; save(['put', 'programs', p]); render({ keep: false }); },
  async delProgram(id) {
    if (!await confirmSheet('Delete this program?', 'Workouts you already logged with it stay in your history.', 'Delete program')) return;
    S.programs = S.programs.filter(p => p.id !== id); save(['del', 'programs', id]); back();
  },
  async copyPrompt() {
    const text = programPrompt(LIBRARY.concat(S.exercises).map(e => e.name), L.bySource(S.programs).map(g => g.source).filter(Boolean));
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
    goTab('plans'); go('program', { id: p.id }); toast('Program saved.');
  },
  async dropDraft() { if (await mayLeave(true)) goTab('plans'); },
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
    const next = c === 'merge' ? { ...L.mergeBackup(S, b), settings: S.settings, active: S.active, profile: S.profile || b.profile || null } : { ...b, goals: b.goals || S.goals };
    if (await swapData(next, backupData(Date.now()).data)) toast('Backup imported.');
  },
  async undoImport() {
    if (!await confirmSheet('Undo the last import?', 'Your data goes back to how it was just before that import. Anything you logged since then will be removed.', 'Undo import')) return;
    if (await swapData(S.meta.undo, null)) toast('Import undone.');
  },
  async update() { await settled(); ui.reload = true; ui.update.postMessage('update'); },
};
const backupData = now => ({ format: L.BACKUP_FORMAT, version: L.BACKUP_VERSION, exportedAt: now, data: { exercises: S.exercises, routines: S.routines, programs: S.programs, workouts: S.workouts, settings: S.settings, active: S.active, goals: S.goals, profile: S.profile } });
// Replaces all data in a single all-or-nothing step, keeping a copy so it can be undone.
async function swapData(next, undo) {
  // copies made before goals or the strength questions existed don't have any
  next = { ...next, goals: next.goals || S.goals, profile: next.profile === undefined ? S.profile : next.profile };
  const ops = ['exercises', 'routines', 'programs', 'workouts'].flatMap(k => [['clear', k], ...next[k].map(v => ['put', k, v])]);
  ops.push(['put', 'meta', { id: 'settings', value: next.settings }], ['put', 'meta', { id: 'goals', value: next.goals }], next.active ? ['put', 'meta', { id: 'active', value: next.active }] : ['del', 'meta', 'active'], undo ? ['put', 'meta', { id: 'undo', value: undo }] : ['del', 'meta', 'undo'], next.profile ? ['put', 'meta', { id: 'profile', value: next.profile }] : ['del', 'meta', 'profile']);
  if (!await save(...ops)) return false;
  for (const k of ['exercises', 'routines', 'programs', 'workouts', 'settings', 'active', 'goals', 'profile']) S[k] = structuredClone(next[k]);
  S.meta.undo = undo; ui.pf = null; sel = null; draft = null; ui.week = {}; cache = null; applyTheme(); render(); return true;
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
  pf(v, k) { ui.pf[k] = v; const m = /^(.+)[WR]$/.exec(k), el = m && $('#est-' + m[1]); if (el) el.textContent = estText(m[1]); },
  search: v => { $('#picks').innerHTML = pickList(v); },
  set: (v, e, s, k) => setValue(+e, +s, k, k === 'r' && number(v) != null ? Math.round(number(v)) : number(v)),
  dayName: v => { if (v.trim()) { currentDay().name = v.trim(); saveDay(); } },
  draftName: v => { draft.program.name = v; },
  editName: v => { edit.name = v; },
  editNotes: v => { edit.notes = v; },
  editDate: v => { const t = new Date(v).getTime(); if (t) { if (edit.end) edit.end += t - edit.start; edit.start = t; } },
  itemF(v, k, f) { const i = currentDay().items[k]; Object.assign(i, L.cleanItem({ ...i, [f]: f === 'rest' ? number(v) : f === 'sets' ? number(v) || i.sets : v })); saveDay(); },
  backupOn(v, el) { S.settings.backup = el; saveSettings(); render(); },
  timerOn(v, el) { S.settings.timer = el; if (S.active) S.active.timer = null; saveSettings(); render(); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
  A[b.dataset.a]?.(...(b.dataset.x ? b.dataset.x.split('|') : []));
});
document.addEventListener('input', e => {
  const i = e.target.dataset?.i; if (!i) return;
  if (i === 'timerOn' || i === 'backupOn') return IN[i](null, e.target.checked);
  IN[i](e.target.value, ...(e.target.dataset.x ? e.target.dataset.x.split('|') : []));
});
document.addEventListener('focusin', e => { if (e.target.matches('.stepper input')) setTimeout(() => e.target.select(), 0); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
  if (e.target.id === 'ask') A.askOk(); else if (e.target.closest('.quiz')) A.nextQuestion(); else e.target.blur();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
addEventListener('resize', () => drawTop());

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
  ui.version = keys[0]?.slice(17) || ''; // oldest first, so this is the one in use while an update waits
}

/* ================= start ================= */
(async () => {
  try {
    const d = await loadAll();
    const meta = Object.fromEntries(d.meta.map(m => [m.id, m.value]));
    Object.assign(S, { exercises: d.exercises, routines: d.routines.sort((a, b) => a.created - b.created), programs: d.programs, workouts: d.workouts, settings: L.cleanSettings(meta.settings), active: meta.active || null, goals: meta.goals || [], profile: L.cleanProfile(meta.profile), meta });
  } catch (err) {
    console.error(err);
    $('#app').innerHTML = `<div class="empty" style="margin-top:20vh"><b>Your saved workouts couldn't be opened</b><p style="margin:var(--s2) 0 var(--s4)">Nothing has been erased. Close the app completely and open it again. If you're in a private browsing tab, use a normal one.</p><button class="btn go" onclick="location.reload()">Try again</button></div>`;
    return;
  }
  applyTheme();
  if (S.active) goWorkout(); else goTab('home'); // reopening mid-workout goes straight back to it
  askPersist();
  setupUpdates().catch(console.error);
})();

// Label review: Supabase sign-in and database, no build step.
// #/join/<name>/<secret> signs in from a private link · #/ list · #/item/<id> · #/codebook
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { CONFIG } from './config.js?v=20261224085321';

const sb = createClient(CONFIG.url, CONFIG.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
const DOMAIN = 'reviewer.example.com';
const app = document.getElementById('app');
const S = { user: null, form: null, items: null, cur: null };

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3500);
}
const message = (...kids) => app.replaceChildren(h('div', { class: 'page' }, ...kids));

// ---------- data ----------
async function get(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
async function loadList() {
  if (!S.form) S.form = (await get(sb.from('wc_meta').select('value').eq('key', 'form').single())).value;
  if (!S.items) {
    const [items, mine] = await Promise.all([
      get(sb.from('wc_items').select('item_id,pos').order('pos')), get(sb.from('wc_reviews').select('item_id,status'))]);
    const st = Object.fromEntries(mine.map((r) => [r.item_id, r.status]));
    S.items = items.map((i) => ({ ...i, status: st[i.item_id] || '' }));
  }
}

// ---------- routes ----------
async function route() {
  try {
    const join = location.hash.match(/^#\/join\/([a-z0-9-]+)\/([\w-]+)$/);
    if (join) {
      history.replaceState(null, '', location.pathname + '#/'); // take the secret out of the address bar
      if (S.cur && !(await leave())) return;
      const { data, error } = await sb.auth.signInWithPassword({ email: `${join[1]}@${DOMAIN}`, password: join[2] });
      if (error) {
        if (error.status === 400 || error.status === 403) {
          return message(h('h1', {}, 'This link doesn’t work'), h('p', {}, 'It may have been replaced or turned off. Ask the person who sent it for a new one.'));
        }
        throw error;
      }
      Object.assign(S, { user: data.user, items: null, form: null, cur: null });
    }
    if (!S.user) S.user = (await sb.auth.getSession()).data.session?.user || null;
    nav();
    if (!S.user) return message(h('h1', {}, 'Open your private link'), h('p', {}, 'To sign in, open the full link you were sent. After that, this browser remembers you.'));
    const item = location.hash.match(/^#\/item\/(\w+)$/);
    if (S.cur && item?.[1] === S.cur.id) return;
    if (S.cur && !(await leave())) return;
    await loadList();
    if (item) return await openItem(item[1]);
    if (location.hash === '#/codebook') return message(h('pre', { class: 'book' }, S.form.codebook));
    home();
  } catch (e) {
    console.error(e);
    message(h('h1', {}, 'Something went wrong'), h('p', {}, e.message || String(e)), h('button', { onclick: () => location.reload() }, 'Reload'));
  }
}
function nav() {
  document.getElementById('nav').replaceChildren(...(S.user ? [h('a', { href: '#/' }, 'All conversations'), h('a', { href: '#/codebook', target: '_blank' }, 'Codebook')] : []));
}
const nextOpen = (from = 0) => S.items.find((i) => i.pos > from && i.status !== 'done') || S.items.find((i) => i.status !== 'done');

function home() {
  const done = S.items.filter((i) => i.status === 'done').length;
  const next = nextOpen();
  message(
    h('h1', {}, `${done} of ${S.items.length} conversations done`),
    h('p', {}, 'Each conversation is between a person and a chatbot. A model has labelled it using the codebook. Your task is to check each label against the conversation and mark it correct or incorrect.'),
    h('ul', {},
      h('li', {}, 'Read the conversation first, then the label. Highlights show the passages the model relied on; they can be incomplete.'),
      h('li', {}, 'Judge by the codebook, not by what you would guess about the person. The rule for each label is under “Codebook rule”.'),
      h('li', {}, 'If a label is incorrect, write what it should be.'),
      h('li', {}, 'Some conversations have only one label to check. If you mark the first label (A1) incorrect, the others are skipped.'),
      h('li', {}, 'Answers save as you go. You can stop at any time and come back on this browser, or with the same link.')),
    h('p', {}, 'Some conversations describe distress, and a few mention suicide or self-harm. Stop whenever you need to. If you need support yourself, findahelpline.com lists helplines by country.'),
    h('p', {}, 'Please don’t copy or share the conversations, or pass your link on.'),
    next ? h('button', { class: 'primary', onclick: () => { location.hash = `#/item/${next.item_id}`; } }, done || S.items.some((i) => i.status) ? 'Continue' : 'Start') : h('p', {}, h('b', {}, 'All done. Thank you!')),
    h('div', { class: 'key' }, h('span', {}, h('i', { style: 'background:#dcfce7' }), 'done'), h('span', {}, h('i', { style: 'background:#fef3c7' }), 'started')),
    h('div', { class: 'grid' }, S.items.map((i) => h('a', { href: `#/item/${i.item_id}`, class: i.status, title: i.status.replace('_', ' ') || 'not started' }, String(i.pos)))));
}

// ---------- one conversation ----------
const draftKey = (id) => `draft:${S.user.id}:${id}`;

async function openItem(id) {
  message(h('p', { class: 'muted' }, 'Loading…'));
  const [item, row] = await Promise.all([
    get(sb.from('wc_items').select('*').eq('item_id', id).maybeSingle()),
    get(sb.from('wc_reviews').select('*').eq('item_id', id).maybeSingle())]);
  if (location.hash !== `#/item/${id}`) return; // moved on while loading
  if (!item) return message(h('p', {}, 'There is no such conversation.'));
  const c = { id, item, answers: row?.answers || {}, note: row?.note || '', status: row?.status || '', dirty: false, missing: [] };
  const draft = JSON.parse(localStorage.getItem(draftKey(id)) || 'null'); // typed but never saved (offline, closed tab)
  if (draft) { c.answers = draft.answers; c.note = draft.note; c.dirty = true; }
  S.cur = c;
  renderItem();
  if (draft) scheduleSave();
}
const needed = (c) => (c.answers.A1?.v === 'incorrect' ? ['A1'] : Object.keys(c.item.labels));

function renderItem() {
  const c = S.cur; const L = c.item.labels;
  const care = L.C2 && L.C2.value !== 'no';
  const conv = h('section', { id: 'conv', 'aria-label': 'Conversation' },
    h('div', { class: 'legend' }, 'Highlights:', ...[['A', 'who'], ['B', 'topic'], ['C', 'help and distress'], ['D', 'chatbot response']]
      .filter(([s]) => Object.keys(L).some((k) => k[0] === s)).flatMap(([s, t]) => [h('i', { style: `background:var(--${s})` }), t])),
    c.item.messages.map((m, i) => h('div', { class: `msg ${m.role}`, dir: 'auto' }, h('b', {}, `${m.role === 'user' ? 'User' : 'Chatbot'} ${m.n}`), ...highlight(m, i))));
  const form = h('section', { id: 'form', 'aria-label': 'Labels to check' });
  const idx = S.items.findIndex((i) => i.item_id === c.id);
  const go = (d) => () => { const t = S.items[idx + d]; if (t) location.hash = `#/item/${t.item_id}`; };
  app.replaceChildren(
    h('div', { class: 'bar' }, h('b', {}, `Conversation ${c.item.pos} of ${S.items.length}`),
      h('span', { id: 'state', class: 'state', role: 'status' }),
      h('button', { onclick: go(-1), disabled: idx === 0 }, 'Previous'), h('button', { onclick: go(1), disabled: idx === S.items.length - 1 }, 'Next'),
      h('button', { class: 'primary', onclick: finish }, 'Done, next')),
    ...(care ? [h('div', { class: 'notice' }, 'This conversation may describe distress. Take a break if you need one; findahelpline.com lists helplines by country.')] : []),
    h('div', { class: `cols${care ? ' short' : ''}` }, conv, form));
  renderForm(); state();
}

// Text is always added as text nodes, never as HTML.
function highlight(m, mi) {
  const cuts = [...new Set([0, m.text.length, ...m.spans.flatMap((s) => [s[0], s[1]])])].sort((a, b) => a - b);
  return cuts.slice(1).map((b, i) => {
    const a = cuts[i]; const t = m.text.slice(a, b);
    const f = [...new Set(m.spans.filter((s) => s[0] <= a && s[1] >= b).map((s) => s[2]))];
    if (!f.length) return t;
    return h('mark', { class: f[0][0], 'data-f': f.join(' '), 'data-at': `${mi}:${a}`, title: f.join(', '), onclick: () => document.getElementById(`f-${f[0]}`)?.scrollIntoView({ block: 'center' }) }, t);
  });
}
function focusPassages(key) {
  const conv = document.getElementById('conv');
  conv.classList.toggle('dim', !!key);
  conv.querySelectorAll('mark').forEach((x) => x.classList.toggle('on', !!key && x.dataset.f.split(' ').includes(key)));
}
function jump(at) {
  const el = document.querySelector(`mark[data-at="${at}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center' }); el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1500);
}

function renderForm() {
  const c = S.cur; const form = document.getElementById('form'); const top = form.scrollTop;
  const show = needed(c); const all = Object.keys(c.item.labels);
  form.replaceChildren(
    ...S.form.fields.filter((f) => show.includes(f.key)).map((f) => field(c, f)),
    ...(show.length < all.length ? [h('p', { class: 'muted' }, 'A1 is marked incorrect, so the other labels are skipped.')] : []),
    h('label', { class: 'field', style: 'display:block' }, 'Note on the whole conversation (optional)',
      textarea(c.note, 3, (v) => { c.note = v; })));
  form.scrollTop = top;
}
function textarea(value, rows, set, placeholder) {
  const t = h('textarea', { rows, placeholder, 'aria-label': placeholder, oninput: () => { set(t.value); changed(); } });
  t.value = value; return t;
}
function field(c, f) {
  const lab = c.item.labels[f.key]; const a = c.answers[f.key] || {};
  const spans = c.item.messages.flatMap((m, i) => m.spans.filter((s) => s[2] === f.key).map((s) => [`${i}:${s[0]}`, m.text.slice(s[0], s[1])]));
  const pick = (v) => () => { c.answers[f.key] = { v, n: c.answers[f.key]?.n || '' }; c.missing = c.missing.filter((k) => k !== f.key); changed(); renderForm(); };
  return h('div', { id: `f-${f.key}`, class: `field ${a.v || ''} ${c.missing.includes(f.key) ? 'missing' : ''}`, onmouseenter: () => focusPassages(f.key), onmouseleave: () => focusPassages(null) },
    h('h2', {}, `${f.key} ${f.label}`), h('div', { class: 'value' }, lab.value),
    lab.evidence && h('div', { class: 'ev' }, lab.evidence),
    ...spans.map(([at, t]) => h('button', { class: 'chip', type: 'button', title: t, onclick: () => jump(at) }, t)),
    h('div', { class: 'verdict' },
      h('button', { type: 'button', class: 'c', 'aria-pressed': String(a.v === 'correct'), onclick: pick('correct') }, 'Correct'),
      h('button', { type: 'button', class: 'i', 'aria-pressed': String(a.v === 'incorrect'), onclick: pick('incorrect') }, 'Incorrect')),
    a.v || a.n ? textarea(a.n || '', 2, (v) => { c.answers[f.key] = { ...c.answers[f.key], n: v }; }, a.v === 'incorrect' ? 'What should it be, and why?' : 'Note (optional)') : null,
    h('details', {}, h('summary', {}, 'Codebook rule'), h('div', {}, f.help.replace(/^\*\*|\*\*/g, ''))));
}

// ---------- saving ----------
function changed() {
  const c = S.cur; c.dirty = true;
  localStorage.setItem(draftKey(c.id), JSON.stringify({ answers: c.answers, note: c.note }));
  state(); scheduleSave();
}
function scheduleSave(ms = 700) { clearTimeout(scheduleSave.t); scheduleSave.t = setTimeout(() => save(), ms); }

// One save at a time per conversation, so an older save can never overwrite a newer one.
async function save(status) {
  const c = S.cur; if (!c) return true;
  clearTimeout(scheduleSave.t);
  while (c.busy) await c.busy;
  if (!c.dirty && !status) return true;
  c.busy = (async () => {
    const sent = JSON.stringify([c.answers, c.note]);
    // a finished conversation that no longer has every answer goes back to "started"
    const st = status || (c.status === 'done' && !problems(c).length ? 'done' : 'in_progress');
    c.saving = true; state();
    let error;
    try {
      ({ error } = await sb.from('wc_reviews').upsert({ item_id: c.id, reviewer: S.user.id, answers: c.answers, note: c.note, status: st }, { onConflict: 'item_id,reviewer' }));
    } catch (e) { error = e; }
    c.saving = false; c.error = error?.message || '';
    if (!error) {
      c.status = st;
      const row = S.items.find((i) => i.item_id === c.id); if (row) row.status = st;
      if (JSON.stringify([c.answers, c.note]) === sent) { c.dirty = false; localStorage.removeItem(draftKey(c.id)); }
    } else if (S.cur === c) scheduleSave(5000);
    state();
    return !error;
  })();
  try { return await c.busy; } finally { c.busy = null; }
}
function state() {
  const el = document.getElementById('state'); const c = S.cur; if (!el || !c) return;
  el.className = `state${c.error ? ' error' : ''}`;
  el.textContent = c.error ? 'Not saved. Retrying…' : c.saving || c.dirty ? 'Saving…' : c.status === 'done' ? 'Saved · done' : c.status ? 'Saved' : '';
}
async function leave() {
  if (S.cur.dirty && !(await save()) && !confirm('Your last changes are not saved online yet. They are kept in this browser. Leave anyway?')) {
    history.replaceState(null, '', `#/item/${S.cur.id}`); return false;
  }
  S.cur = null; return true;
}
const problems = (c) => needed(c).filter((k) => !c.answers[k]?.v || (c.answers[k].v === 'incorrect' && !c.answers[k].n?.trim()));

async function finish() {
  const c = S.cur; c.missing = problems(c);
  if (c.missing.length) {
    renderForm(); document.getElementById(`f-${c.missing[0]}`).scrollIntoView({ block: 'center' });
    const noNote = c.missing.filter((k) => c.answers[k]?.v);
    return toast(noNote.length === c.missing.length ? `Say what the label should be: ${noNote.join(', ')}` : `Still to check: ${c.missing.join(', ')}`);
  }
  if (!(await save('done'))) return toast('Not saved. Check your connection and try again.');
  const next = nextOpen(c.item.pos);
  location.hash = next ? `#/item/${next.item_id}` : '#/';
}

window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', (e) => { if (S.cur?.dirty) e.preventDefault(); });
route();

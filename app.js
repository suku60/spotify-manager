'use strict';
const $ = id => document.getElementById(id);
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');
const SCOPES = 'playlist-read-private playlist-read-collaborative playlist-modify-public playlist-modify-private';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let me, playlists = [], busy = false;

const say = t => { $('status').textContent = t; };

/* ---------- Autenticación (Authorization Code + PKCE) ---------- */
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function login() {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(48)));
  const state = b64(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem('pkce', JSON.stringify({ verifier, state }));
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: CONFIG.clientId, response_type: 'code', redirect_uri: REDIRECT,
    scope: SCOPES, state, code_challenge_method: 'S256', code_challenge: challenge
  }));
}

async function token(params) {
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', body: new URLSearchParams({ client_id: CONFIG.clientId, ...params })
  });
  if (!r.ok) { sessionStorage.removeItem('token'); throw new Error('La sesión ha caducado. Vuelve a entrar.'); }
  const t = await r.json();
  const old = JSON.parse(sessionStorage.getItem('token') || '{}');
  sessionStorage.setItem('token', JSON.stringify({
    access: t.access_token, refresh: t.refresh_token || old.refresh,
    expires: Date.now() + (t.expires_in - 60) * 1000
  }));
}

async function api(path, options = {}, tries = 0) {
  let t = JSON.parse(sessionStorage.getItem('token') || 'null');
  if (!t) throw new Error('No has iniciado sesión.');
  if (Date.now() > t.expires) {
    await token({ grant_type: 'refresh_token', refresh_token: t.refresh });
    t = JSON.parse(sessionStorage.getItem('token'));
  }
  const r = await fetch('https://api.spotify.com/v1' + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + t.access, 'Content-Type': 'application/json' }
  });
  if (r.status === 429) {
    const wait = Number(r.headers.get('Retry-After')) || 5;
    if (tries >= 4 || wait > 120) throw new Error('Spotify ha limitado las peticiones. Prueba más tarde.');
    say(`Spotify pide esperar ${wait} s…`);
    await sleep(wait * 1000);
    return api(path, options, tries + 1);
  }
  if (!r.ok) {
    const e = new Error(r.status === 403
      ? `Sin permiso (403). Si no tienes acceso a la app, pídeselo a ${CONFIG.owner}.`
      : `Error ${r.status} de Spotify.`);
    e.status = r.status;
    throw e;
  }
  const text = await r.text();
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

/* ---------- Datos ---------- */
// Spotify devuelve las descripciones con entidades HTML (&#x27; etc.)
const decode = s => new DOMParser().parseFromString(s || '', 'text/html').documentElement.textContent;
const fields = p => ({ name: p.name, description: p.description, public: p.public });
const changesOf = p => Object.fromEntries(Object.entries(fields(p)).filter(([k, v]) => v !== p.original[k]));
const changed = () => playlists.filter(p => Object.keys(changesOf(p)).length);

async function load() {
  me = await api('/me');
  $('who').textContent = me.display_name || me.id;
  const found = [];
  for (let offset = 0; ; offset += 50) {
    const page = await api(`/me/playlists?limit=50&offset=${offset}`);
    found.push(...page.items.filter(Boolean));
    say(`Cargando playlists… ${found.length}`);
    if (!page.next) break;
  }
  playlists = found.filter(p => p.owner.id === me.id).map(p => {
    const row = {
      id: p.id, name: p.name, description: decode(p.description), public: !!p.public,
      total: (p.items || p.tracks || {}).total ?? '', selected: false
    };
    row.original = fields(row);
    return row;
  });
  say(`${playlists.length} playlists tuyas. Las de otros usuarios no se pueden editar.`);
  render();
}

/* ---------- Interfaz ---------- */
const visible = () => {
  const q = $('filter').value.toLowerCase();
  return playlists.filter(p => (p.name + ' ' + p.description).toLowerCase().includes(q));
};

function input(type, value, onchange) {
  const el = document.createElement('input');
  el.type = type;
  if (type === 'checkbox') el.checked = value; else el.value = value;
  el.onchange = () => onchange(type === 'checkbox' ? el.checked : el.value);
  return el;
}

function counters() {
  const n = changed().length;
  $('count').textContent = `${playlists.filter(p => p.selected).length} seleccionadas · ${n} con cambios`;
  $('apply').disabled = $('discard').disabled = busy || !n;
  $('undo').disabled = busy || !localStorage.getItem('undo:' + me.id);
}

function render() {
  $('rows').replaceChildren(...visible().map(p => {
    const tr = document.createElement('tr');
    const mark = () => { tr.className = Object.keys(changesOf(p)).length ? 'changed' : ''; counters(); };
    const cells = [
      input('checkbox', p.selected, v => { p.selected = v; counters(); }),
      input('text', p.name, v => { p.name = v.trim().slice(0, 100) || p.original.name; mark(); }),
      input('text', p.description, v => { p.description = v.slice(0, 300); mark(); }),
      input('checkbox', p.public, v => { p.public = v; mark(); }),
      document.createTextNode(p.total)
    ];
    for (const c of cells) { const td = document.createElement('td'); td.append(c); tr.append(td); }
    tr.className = Object.keys(changesOf(p)).length ? 'changed' : '';
    return tr;
  }));
  counters();
}

async function describeByArtists(p) {
  const count = new Map();
  for (let offset = 0; offset < 500; offset += 50) {
    const page = await api(`/playlists/${p.id}/items?limit=50&offset=${offset}`);
    for (const it of page.items) {
      for (const a of (it.item || it.track)?.artists || []) count.set(a.name, (count.get(a.name) || 0) + 1);
    }
    if (!page.next) break;
  }
  const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 5).map(a => a[0]);
  if (top.length) p.description = `Con ${top.join(', ')} y más.`.slice(0, 300);
}

async function bulk(act) {
  // Solo las seleccionadas que además se ven con el filtro actual
  const chosen = visible().filter(p => p.selected);
  if (!chosen.length) return say('Selecciona al menos una playlist visible.');
  const find = $('find').value;
  for (const [i, p] of chosen.entries()) {
    if (act === 'replace' && find) p.name = p.name.split(find).join($('replace').value).trim().slice(0, 100) || p.original.name;
    if (act === 'affix') p.name = ($('prefix').value + p.name + $('suffix').value).slice(0, 100);
    if (act === 'desc' && $('desc').value) p.description = $('desc').value.split('{nombre}').join(p.name).slice(0, 300);
    if (act === 'public') p.public = true;
    if (act === 'private') p.public = false;
    if (act === 'artists') { say(`Analizando ${i + 1}/${chosen.length}: ${p.name}`); await describeByArtists(p); }
  }
  say('Cambios preparados. Todavía no se ha modificado nada en Spotify.');
  render();
}

async function send(list) {
  const done = [];
  try {
    for (const [i, { p, body }] of list.entries()) {
      say(`Aplicando ${i + 1}/${list.length}: ${p.name}`);
      // Se guarda el valor anterior antes de escribir, por si algo falla a medias
      done.push({ id: p.id, body: Object.fromEntries(Object.keys(body).map(k => [k, p.original[k]])) });
      localStorage.setItem('undo:' + me.id, JSON.stringify(done));
      await api('/playlists/' + p.id, { method: 'PUT', body: JSON.stringify(body) });
      Object.assign(p, body);
      Object.assign(p.original, body);
      await sleep(250);
    }
    say(`Hecho: ${list.length} playlists actualizadas.`);
  } finally { render(); }
}

function review() {
  const list = changed().map(p => ({ p, body: changesOf(p) }));
  const label = { name: 'nombre', description: 'descripción', public: 'pública' };
  $('changes').replaceChildren(...list.flatMap(({ p, body }) => Object.entries(body).map(([k, v]) => {
    const li = document.createElement('li');
    li.textContent = `${p.original.name} · ${label[k]}: «${p.original[k]}» → «${v}»`;
    return li;
  })));
  $('review').returnValue = 'no';
  $('review').onclose = () => { if ($('review').returnValue === 'ok') run(() => send(list)); };
  $('review').showModal();
}

function undo() {
  const saved = JSON.parse(localStorage.getItem('undo:' + me.id) || '[]');
  for (const { id, body } of saved) {
    const p = playlists.find(x => x.id === id);
    if (p) Object.assign(p, body);
  }
  render();
  if (changed().length) review(); else say('No hay nada que deshacer.');
}

function backup() {
  const url = URL.createObjectURL(new Blob(
    [JSON.stringify(playlists.map(p => ({ id: p.id, ...p.original })), null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'playlists-backup.json' });
  a.click();
  URL.revokeObjectURL(url);
}

// Evita que dos operaciones largas se pisen
async function run(fn) {
  if (busy) return;
  busy = true;
  document.querySelector('main').inert = true;
  try { await fn(); } catch (e) { say(e.message); render(); }
  finally { busy = false; document.querySelector('main').inert = false; if (me) counters(); }
}

/* ---------- Arranque ---------- */
$('login').onclick = login;
$('logout').onclick = () => { sessionStorage.clear(); location.assign(REDIRECT); };
$('filter').oninput = render;
$('all').onchange = () => { visible().forEach(p => p.selected = $('all').checked); render(); };
document.querySelectorAll('[data-act]').forEach(b => b.onclick = () => run(() => bulk(b.dataset.act)));
$('apply').onclick = review;
$('discard').onclick = () => { playlists.forEach(p => Object.assign(p, p.original)); render(); };
$('undo').onclick = undo;
$('backup').onclick = backup;
window.onbeforeunload = e => { if (busy || changed().length) e.preventDefault(); };

(async () => {
  const q = new URLSearchParams(location.search);
  try {
    if (q.has('code') || q.has('error')) {
      const saved = JSON.parse(sessionStorage.getItem('pkce') || '{}');
      history.replaceState(null, '', REDIRECT);
      sessionStorage.removeItem('pkce');
      if (q.has('error') || q.get('state') !== saved.state) throw new Error('No se completó el inicio de sesión.');
      await token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: REDIRECT, code_verifier: saved.verifier });
    }
    if (!sessionStorage.getItem('token')) return;
    $('loginView').hidden = true;
    $('app').hidden = $('logout').hidden = false;
    await load();
  } catch (e) { say(e.message); }
})();

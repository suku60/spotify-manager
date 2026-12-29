'use strict';
const $ = id => document.getElementById(id);
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');
const SCOPES = 'playlist-read-private playlist-read-collaborative playlist-modify-public playlist-modify-private';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let me, playlists = [], busy = false, stopped = false, pending = 0;

const say = (t, error = false) => {
  $('statusBox').hidden = !t;
  $('statusBox').classList.toggle('error', error);
  const text = error ? 'Error: ' + t : t;
  if (text && $('status').textContent !== text) animate($('statusBox'), [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }]);
  $('status').textContent = text;
  if (!error) $('retry').hidden = true;
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const code = n => String(n).padStart(2, '0');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const EASE_OUT = 'cubic-bezier(.2,.8,.2,1)';
// Con movimiento reducido no se anima nada: el estado final ya está pintado
const animate = (node, frames, duration = 200, options = {}) =>
  calm.matches ? null : node.animate(frames, { duration, easing: EASE_OUT, ...options });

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
  if (!r.ok) { sessionStorage.removeItem('token'); showLogin(); throw new Error('La sesión ha caducado. Vuelve a entrar.'); }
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
  say('Cargando playlists…');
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
  say('');
  render();
}

/* ---------- Interfaz ---------- */
const byName = (a, b) => a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' });
const hasDesc = p => p.description.trim() ? 1 : 0;
const SORTS = {
  most: (a, b) => (b.total || 0) - (a.total || 0) || byName(a, b),
  least: (a, b) => (a.total || 0) - (b.total || 0) || byName(a, b),
  az: byName,
  za: (a, b) => byName(b, a),
  nodesc: (a, b) => hasDesc(a) - hasDesc(b) || byName(a, b),
  desc: (a, b) => hasDesc(b) - hasDesc(a) || byName(a, b)
};
// filter() devuelve una copia: ordenar no altera el orden original
const visible = () => {
  const q = $('filter').value.toLowerCase();
  const shown = playlists.filter(p => (p.name + ' ' + p.description).toLowerCase().includes(q));
  const order = SORTS[$('sort').value];
  return order ? shown.sort(order) : shown;
};
const isChanged = p => Object.keys(changesOf(p)).length > 0;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function counters() {
  const shown = visible(), n = changed().length;
  const selected = playlists.filter(p => p.selected).length;
  const target = shown.filter(p => p.selected).length;
  $('count').textContent = plural(selected, 'seleccionada', 'seleccionadas') +
    (selected > target ? ` (${selected - target} fuera del filtro, no se tocan)` : '');
  document.querySelectorAll('.act .code').forEach(c => c.textContent = code(target));
  document.querySelectorAll('[data-act]').forEach(b => b.disabled = busy || !target);
  $('all').checked = shown.length > 0 && target === shown.length;
  $('all').indeterminate = target > 0 && target < shown.length;
  $('pending').textContent = n ? plural(n, 'playlist con cambios', 'playlists con cambios') : 'Sin cambios pendientes';
  $('pending').classList.toggle('dirty', n > 0);
  $('apply').textContent = n ? `Revisar y aplicar ${code(n)}` : 'Revisar y aplicar';
  $('apply').disabled = $('discard').disabled = busy || !n;
  if (n && n !== pending) animate($('apply'), [{ scale: 1 }, { scale: 1.06 }, { scale: 1 }], 320);
  pending = n;
  const saved = !!(me && localStorage.getItem('undo:' + me.id));
  $('undo').disabled = busy || n > 0 || !saved;
  $('undoHelp').textContent = !saved ? 'Todavía no hay nada que deshacer.'
    : n ? 'Aplica o descarta los cambios pendientes antes de deshacer.'
    : 'Recupera los valores anteriores a tu última aplicación.';
}

function row(p, i) {
  const id = 'p' + i;
  const li = el('li');
  const tag = el('span', { className: 'tag', textContent: 'Con cambios' });
  const mark = () => {
    li.classList.toggle('changed', isChanged(p));
    li.classList.toggle('selected', p.selected);
    if (tag.hidden && isChanged(p)) animate(tag, [{ opacity: 0, scale: .6 }, { opacity: 1, scale: 1 }]);
    tag.hidden = !isChanged(p);
    label();
    counters();
  };
  // Cada control dice de qué playlist es (se actualiza al renombrar)
  const label = () => {
    select.setAttribute('aria-label', 'Seleccionar ' + p.name);
    desc.setAttribute('aria-label', 'Descripción de ' + p.name);
    pub.setAttribute('aria-label', `${p.public ? 'Pública' : 'Privada'}: ${p.name}`);
  };
  const select = el('input', { type: 'checkbox', checked: p.selected });
  select.onchange = () => { p.selected = select.checked; mark(); };
  const pick = el('label', { className: 'pick' }, select,
    el('b', { textContent: p.total === '' ? '—' : p.total }),
    el('small', { textContent: p.total === 1 ? 'canción' : 'canciones' }));

  const name = el('input', { id: id + 'n', value: p.name, maxLength: 100, autocomplete: 'off' });
  name.onchange = () => {
    const v = name.value.trim();
    if (!v) say('El nombre no puede quedar vacío: se conserva el anterior.', true);
    name.value = p.name = v || p.original.name;
    mark();
  };
  const desc = el('textarea', { id: id + 'd', value: p.description, maxLength: 300, rows: 1, placeholder: 'Sin descripción' });
  desc.onchange = () => { desc.value = p.description = desc.value.replace(/\s*\n\s*/g, ' '); mark(); };
  const pub = el('input', { type: 'checkbox', checked: p.public });
  pub.setAttribute('role', 'switch');
  const pubText = el('span', { textContent: p.public ? 'Pública' : 'Privada' });
  pub.onchange = () => { p.public = pub.checked; pubText.textContent = p.public ? 'Pública' : 'Privada'; mark(); };

  li.append(pick, el('div', { className: 'body' },
    el('div', { className: 'f-name' }, el('label', { htmlFor: id + 'n', className: 'sr', textContent: 'Nombre' }), name),
    el('div', { className: 'f-desc' }, el('label', { htmlFor: id + 'd', className: 'sr', textContent: 'Descripción' }), desc),
    el('div', { className: 'meta' }, el('label', { className: 'switch' }, pub, pubText), tag)));
  li.classList.toggle('changed', isChanged(p));
  li.classList.toggle('selected', p.selected);
  tag.hidden = !isChanged(p);
  label();
  li.dataset.id = p.id;
  li.mark = mark;
  return li;
}

function render() {
  const shown = visible();
  $('rows').replaceChildren(...shown.map(row));
  $('empty').hidden = shown.length > 0;
  $('emptyText').textContent = playlists.length
    ? 'Ninguna playlist coincide con el filtro.'
    : 'No tienes playlists propias. Las de otros usuarios no se pueden editar.';
  $('clearFilter').hidden = !playlists.length;
  counters();
}

// Sin total conocido la barra es indeterminada; con total, avanza
function progress(done, total) {
  const bar = $('progress');
  $('meter').hidden = false;
  $('stop').hidden = !total;
  bar.classList.toggle('unknown', !total);
  if (total) {
    bar.setAttribute('aria-valuemax', total);
    bar.setAttribute('aria-valuenow', done);
    $('fill').style.scale = `${done / total} 1`;
  } else {
    bar.removeAttribute('aria-valuenow');
    $('fill').style.scale = '';
  }
}

async function describeByArtists(p) {
  const count = new Map();
  for (let offset = 0; offset < 500 && !stopped; offset += 50) {
    const page = await api(`/playlists/${p.id}/items?limit=50&offset=${offset}`);
    for (const it of page.items) {
      for (const a of (it.item || it.track)?.artists || []) count.set(a.name, (count.get(a.name) || 0) + 1);
    }
    if (!page.next) break;
  }
  const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 5).map(a => a[0]);
  if (top.length) p.description = `Con ${top.join(', ')} y más.`.slice(0, 300);
}

// Un único destello sobre las filas afectadas, como mucho las primeras 40
function flash(list) {
  const ids = new Set(list.map(p => p.id));
  [...$('rows').children].filter(li => ids.has(li.dataset.id)).slice(0, 40).forEach(li =>
    animate(li.querySelector('.body'), [{ opacity: .25 }, { opacity: 1 }], 480));
}

async function bulk(act) {
  // Solo las seleccionadas que además se ven con el filtro actual
  const chosen = visible().filter(p => p.selected);
  if (!chosen.length) return say('Selecciona al menos una playlist visible.', true);
  const find = $('find').value;
  if (act === 'replace' && !find) return say('Escribe qué quieres buscar en el nombre.', true);
  if (act === 'affix' && !$('prefix').value && !$('suffix').value) return say('Escribe un prefijo o un sufijo.', true);
  if (act === 'desc' && !$('desc').value.trim()) return say('Escribe la descripción.', true);
  const before = chosen.map(p => JSON.stringify(fields(p)));
  let cut = 0;
  const limit = (v, max) => { if (v.length > max) cut++; return v.slice(0, max); };
  try {
    for (const [i, p] of chosen.entries()) {
      if (stopped) break;
      if (act === 'replace') p.name = limit(p.name.split(find).join($('replace').value).trim(), 100) || p.original.name;
      if (act === 'affix') p.name = limit($('prefix').value + p.name + $('suffix').value, 100);
      if (act === 'desc') p.description = limit($('desc').value.replace(/\s*\n\s*/g, ' ').split('{nombre}').join(p.name), 300);
      if (act === 'public') p.public = true;
      if (act === 'private') p.public = false;
      if (act === 'artists') {
        progress(i, chosen.length);
        say(`Analizando ${i + 1} de ${chosen.length}: ${p.name}`);
        await describeByArtists(p);
        progress(i + 1, chosen.length);
      }
    }
  } finally { render(); }
  const touched = chosen.filter((p, i) => JSON.stringify(fields(p)) !== before[i]);
  flash(touched);
  const n = touched.length;
  say((stopped ? 'Detenido. ' : '') +
    (n ? `${plural(n, 'playlist preparada', 'playlists preparadas')}. Aún no se ha cambiado nada en Spotify.` : 'Ninguna playlist cambia con esa acción.') +
    (cut ? ` ${plural(cut, 'texto recortado', 'textos recortados')} por el límite de Spotify.` : ''));
}

async function send(list) {
  const done = [];
  let ok = 0;
  try {
    for (const [i, { p, body }] of list.entries()) {
      if (stopped) break;
      progress(i, list.length);
      say(`Aplicando ${i + 1} de ${list.length}: ${p.name}`);
      // Se guarda el valor anterior antes de escribir, por si algo falla a medias
      done.push({ id: p.id, body: Object.fromEntries(Object.keys(body).map(k => [k, p.original[k]])) });
      localStorage.setItem('undo:' + me.id, JSON.stringify(done));
      await api('/playlists/' + p.id, { method: 'PUT', body: JSON.stringify(body) });
      Object.assign(p, body);
      Object.assign(p.original, body);
      ok++;
      progress(ok, list.length);
      await sleep(250);
    }
    say(stopped ? `Detenido: ${ok} de ${list.length} aplicadas. El resto sigue pendiente.`
      : `Hecho: ${plural(ok, 'playlist actualizada', 'playlists actualizadas')}.`);
  } catch (e) {
    throw new Error(`${e.message} Aplicadas ${ok} de ${list.length}; el resto sigue pendiente.`);
  } finally { render(); }
}

function review(onCancel) {
  const list = changed().map(p => ({ p, body: changesOf(p) }));
  const label = { name: 'Nombre', description: 'Descripción', public: 'Visibilidad' };
  const show = (k, v) => k === 'public' ? (v ? 'Pública' : 'Privada') : v || '(vacía)';
  $('changes').replaceChildren(...list.map(({ p, body }) => el('li', {}, el('h3', { textContent: p.original.name }),
    ...Object.entries(body).flatMap(([k, v]) => [
      el('h4', { textContent: label[k] }),
      el('p', { className: 'old' }, el('span', { textContent: 'Antes' }), show(k, p.original[k])),
      el('p', { className: 'new' }, el('span', { textContent: 'Después' }), show(k, v)),
      ...(k === 'description' && !v ? [el('p', { textContent: 'Aviso: Spotify puede ignorar una descripción vacía.' })] : [])
    ]))));
  $('confirm').textContent = `Aplicar ${code(list.length)}`;
  $('review').returnValue = 'no';
  $('review').onclose = () => {
    document.documentElement.classList.remove('locked');
    if ($('review').returnValue === 'ok') run(() => send(list));
    else if (onCancel) onCancel();
  };
  document.documentElement.classList.add('locked');
  $('review').showModal();
}

// La salida (140 ms) es más corta que la entrada (320 ms)
let closing = false;
async function closeReview(value) {
  const d = $('review');
  if (closing || !d.open) return;
  closing = true;
  const options = { fill: 'forwards', easing: 'cubic-bezier(.4,0,1,1)' };
  const out = animate(d, [{ opacity: 1, translate: '0 0', scale: 1 }, { opacity: 0, translate: '0 12px', scale: .97 }], 140, options);
  const shade = out && animate(d, [{ opacity: 1 }, { opacity: 0 }], 140, { ...options, pseudoElement: '::backdrop' });
  if (out) await out.finished.catch(() => {});
  d.close(value);
  out?.cancel();
  shade?.cancel();
  closing = false;
}

function undo() {
  const saved = JSON.parse(localStorage.getItem('undo:' + me.id) || '[]');
  for (const { id, body } of saved) {
    const p = playlists.find(x => x.id === id);
    if (p) Object.assign(p, body);
  }
  render();
  const revert = () => { playlists.forEach(p => Object.assign(p, p.original)); render(); };
  if (changed().length) review(revert); else say('No hay nada que deshacer.');
}

function backup() {
  const url = URL.createObjectURL(new Blob(
    [JSON.stringify(playlists.map(p => ({ id: p.id, ...p.original })), null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'playlists-backup.json' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  say('Copia descargada: playlists-backup.json');
}

// Evita que dos operaciones largas se pisen
async function run(fn) {
  if (busy) return;
  const opener = document.activeElement;
  busy = true;
  stopped = false;
  $('work').inert = true;
  counters();
  try { await fn(); } catch (e) { say(e.message, true); }
  finally {
    busy = false;
    $('work').inert = false;
    $('meter').hidden = true;
    counters();
    // inert quita el foco: se devuelve a donde estaba (o a Descartar/filtro)
    if (document.activeElement === document.body || !document.activeElement.getClientRects().length) (opener !== document.body && opener?.getClientRects().length && !opener.disabled ? opener : $('filter')).focus({ preventScroll: true });
  }
}

function showLogin() {
  $('loginView').before($('statusBox'));
  $('loginView').hidden = false;
  $('app').hidden = $('logout').hidden = true;
  $('who').textContent = '';
}

async function start() {
  $('retry').hidden = true;
  progress(0);
  try {
    await load();
    animate($('rows'), [{ opacity: 0, translate: '0 12px' }, { opacity: 1, translate: '0 0' }], 320);
  }
  catch (e) { say(e.message, true); $('retry').hidden = !sessionStorage.getItem('token'); }
  finally { $('meter').hidden = true; }
}

/* ---------- Sonido (opcional) ---------- */
let audio, soundOn = false;
try { soundOn = localStorage.getItem('sound') === '1'; } catch {}
function paintSound() {
  $('sound').textContent = soundOn ? 'Sonido sí' : 'Sonido no';
  $('sound').setAttribute('aria-pressed', soundOn);
}
function chirp() {
  if (!soundOn) return;
  audio ||= new AudioContext();
  const osc = audio.createOscillator(), gain = audio.createGain(), t = audio.currentTime;
  osc.frequency.setValueAtTime(1320, t);
  osc.frequency.setValueAtTime(1760, t + 0.04);
  gain.gain.value = 0.04;
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.08);
}

/* ---------- Pestañas ---------- */
const tabs = [...document.querySelectorAll('[role=tab]')];
function openTab(tab) {
  const from = tabs.findIndex(t => t.getAttribute('aria-selected') === 'true'), to = tabs.indexOf(tab);
  if (from === to) return;
  document.querySelector('.banks').style.setProperty('--dir', to > from ? 1 : -1);
  for (const t of tabs) {
    t.setAttribute('aria-selected', t === tab);
    t.tabIndex = t === tab ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = t !== tab;
  }
}
tabs.forEach((t, i) => {
  t.onclick = () => openTab(t);
  t.onkeydown = e => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs.at(-1) : step && tabs[(i + step + tabs.length) % tabs.length];
    if (!next) return;
    e.preventDefault();
    openTab(next);
    next.focus();
  };
});

/* ---------- Arranque ---------- */
paintSound();
document.addEventListener('click', e => { if (e.target.closest('button')) chirp(); });
$('sound').onclick = () => {
  soundOn = !soundOn;
  try { localStorage.setItem('sound', soundOn ? '1' : '0'); } catch {}
  paintSound();
};
$('login').onclick = login;
$('retry').onclick = () => start();
$('logout').onclick = () => {
  if (changed().length && $('logout').dataset.sure !== '1') {
    $('logout').dataset.sure = '1';
    setTimeout(() => delete $('logout').dataset.sure, 5000);
    return say('Tienes cambios sin aplicar. Pulsa Salir otra vez para descartarlos.', true);
  }
  playlists = [];
  sessionStorage.clear();
  location.assign(REDIRECT);
};
$('filter').oninput = render;
$('sort').onchange = () => {
  render();
  animate($('rows'), [{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }]);
};
$('clearFilter').onclick = () => { $('filter').value = ''; render(); $('filter').focus(); };
$('all').onchange = () => {
  const on = $('all').checked;
  visible().forEach(p => p.selected = on);
  for (const li of $('rows').children) {
    li.querySelector('.pick input').checked = on;
    li.classList.toggle('selected', on);
  }
  counters();
};
document.querySelectorAll('[data-act]').forEach(b => b.onclick = () => run(() => bulk(b.dataset.act)));
$('stop').onclick = () => { stopped = true; say('Deteniendo…'); };
$('apply').onclick = () => review();
$('discard').onclick = () => { playlists.forEach(p => Object.assign(p, p.original)); render(); say('Cambios descartados.'); };
$('undo').onclick = undo;
$('backup').onclick = backup;
$('close').onclick = () => closeReview('no');
$('review').onclick = e => { if (e.target === $('review')) closeReview('no'); };
$('review').oncancel = e => { e.preventDefault(); closeReview('no'); };
$('review').querySelector('form').onsubmit = e => { e.preventDefault(); closeReview(e.submitter.value); };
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
    document.querySelector('.dock').prepend($('statusBox'));
    await start();
  } catch (e) { say(e.message, true); }
})();

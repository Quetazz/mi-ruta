import { parseAddresses, mergeDuplicates, completeAddress, hasPlace, hasZip, sameStreet, isNear, nearest, median, optimize, haversine, stopLink, legLink, LEG, parseFlex, mergeFlex, byNumber, missingNumbers, ranges } from './logic.js?v=9';
const $ = id => document.getElementById(id);
const KEY = 'mi-ruta';
let st = { stops: [], ordered: false, nav: 'google', mode: 'flex', skipped: [] }, busy = false;
try { st = { ...st, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
const say = t => { $('status').textContent = t; };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const appName = { google: 'Google Maps', waze: 'Waze', apple: 'Apple Maps' };
// En iPhone la navegación debe salir de donde estás. En computadora, los mapas no trazan la ruta sin una salida.
const isPhone = /iPhone|iPad|iPod/.test(navigator.userAgent);
const departure = () => isPhone ? null : st.stops.filter(s => s.done && s.lat != null).at(-1) || st.origin || null;
const number = s => s.n ?? Math.max(0, ...st.stops.map(x => x.n || 0)) + st.stops.filter(x => x.n == null).indexOf(s) + 1;
const tags = s => [s.retry && 'Reintentar', s.due && `Antes de las ${s.due}`].filter(Boolean);
const chips = s => el('div', { className: 'chips' }, ...tags(s).map(t => el('span', { className: t === 'Reintentar' ? 'chip retry' : 'chip', textContent: t })));
const pending = () => st.stops.filter(s => !s.done);

// Grupos de 10 para Google o Apple Maps. Un toque cierra el grupo actual y abre el siguiente.
function groupLink(group) {
  let from = departure(), to = group;
  if (!isPhone && !from) { from = group[0]; to = group.slice(1); }
  return to.length ? legLink(st.nav, to, from) : stopLink(st.nav, group[0], from);
}
function groupActions() {
  const groups = [];
  for (let i = 0; i < st.stops.length; i += LEG) groups.push(st.stops.slice(i, i + LEG).filter(s => !s.done));
  const [now, next] = groups.filter(g => g.length);
  const span = g => g.length > 1 ? `${number(g[0])} a ${number(g.at(-1))}` : `${number(g[0])}`;
  const id = now.map(number).join(), open = st.opened === id;
  const link = (cls, text, group, onclick) => el('a', { className: cls, href: groupLink(group), target: '_blank', rel: 'noopener', textContent: text, onclick });
  // El cambio de pantalla espera para no interrumpir la apertura del mapa.
  const later = change => () => setTimeout(() => { change(); render(); });
  const finish = () => { st.undo = now.map(number); for (const s of now) s.done = true; st.opened = next ? next.map(number).join() : ''; say(next ? '' : 'Terminaste todas las paradas.'); };
  if (!open) return [link('btn go big', `Abrir paradas ${span(now)} en ${appName[st.nav]}`, now, later(() => { st.opened = id; }))];
  const main = next
    ? link('btn go big', `Terminé la ${number(now.at(-1))}, abrir ${span(next)}`, next, later(finish))
    : el('button', { className: 'go big', textContent: `Terminé la ${number(now.at(-1))}: ruta completa`, onclick: () => { finish(); render(); } });
  return [main, link('btn', `Volver a abrir ${span(now)}`, now)];
}

function render() {
  save();
  const left = pending(), n = $('next'), ready = st.ordered && left.length;
  const undo = st.stops.filter(s => s.done && st.undo?.includes(number(s)));
  $('undo').hidden = !undo.length;
  $('undo').textContent = undo.length ? `Deshacer: volver a marcar pendientes ${undo.length} paradas` : '';
  n.hidden = !ready; n.replaceChildren();
  if (ready) {
    const s = left[0];
    n.append(el('div', { className: 'head' }, el('span', { className: 'badge', textContent: number(s) }),
      el('div', {}, el('div', { className: 'soft', textContent: 'Próxima parada' }), chips(s))),
      el('strong', { textContent: s.address }));
    if (s.unit) n.append(el('p', { textContent: s.unit }));
    if (s.approx) n.append(el('p', { className: 'warn', textContent: 'Ubicación dudosa. Verifica la dirección en la app de Flex.' }));
    const one = [el('a', { className: st.nav === 'waze' ? 'btn go' : 'btn', href: stopLink(st.nav, s, departure()), target: '_blank', rel: 'noopener', textContent: st.nav === 'waze' ? 'Ir con Waze' : `Ir solo a la parada ${number(s)}` }),
      el('button', { textContent: 'Entregado, siguiente', onclick: () => { s.done = true; say(left.length === 1 ? 'Terminaste todas las paradas.' : ''); render(); } })];
    n.append(el('div', { className: 'stack' }, ...(st.nav === 'waze' ? [...one, el('p', { className: 'soft', textContent: 'Waze recibe una parada a la vez. Al terminar cada una, vuelve aquí y toca «Entregado, siguiente».' })] : [...groupActions(), el('details', {}, el('summary', { textContent: 'Una parada a la vez' }), el('div', { className: 'stack' }, ...one))])));
  }
  $('listBox').hidden = !st.stops.length;
  const gaps = missingNumbers(st.stops, st.skipped), total = st.stops.length, delivered = total - left.length;
  $('missing').hidden = !gaps.length;
  $('missing').textContent = gaps.length ? `Faltan las paradas ${ranges(gaps)}. Agrega esa captura.` : '';
  $('progress').hidden = !total; $('bar').style.width = total ? `${delivered / total * 100}%` : 0;
  $('progressText').textContent = `${delivered} de ${total} entregadas`;
  $('count').textContent = `${left.length} ${left.length === 1 ? 'parada pendiente' : 'paradas pendientes'}`;
  $('list').replaceChildren(...st.stops.map(s => {
    const input = el('input', { value: s.address, onchange: () => {
      s.address = input.value.trim(); for (const k of ['lat', 'lng', 'matched', 'approx', 'error']) delete s[k];
      if (!s.address) st.stops = st.stops.filter(x => x !== s);
      st.ordered = false; render();
    } });
    input.setAttribute('aria-label', `Dirección de la parada ${number(s)}`);
    const del = el('button', { textContent: '×', onclick: () => { st.stops = st.stops.filter(x => x !== s); render(); } });
    del.setAttribute('aria-label', `Quitar ${s.address}`);
    const box = el('div', {}, input);
    if (tags(s).length) box.append(chips(s));
    if (s.unit) box.append(el('p', { className: 'soft', textContent: s.unit }));
    if (s.error) box.append(el('p', { className: 'warn', textContent: s.error }));
    else if (s.matched) box.append(el('p', { className: s.approx ? 'warn' : 'soft', textContent: (s.approx ? 'Revisa, encontré: ' : 'Encontrada: ') + s.matched }));
    if (s.done) box.append(el('button', { textContent: 'Volver a pendiente', style: 'font-size:16px;margin-top:6px', onclick: () => { s.done = false; render(); } }));
    return el('li', { className: s.done ? 'done' : '' }, el('span', { className: 'num', textContent: number(s) }), box, del);
  }));
  $('route').textContent = st.ordered && st.mode === 'flex' ? 'Actualizar la ruta' : st.ordered ? 'Volver al orden de Flex' : 'Crear la ruta';
  $('route').hidden = $('optimize').hidden = !left.length;
  $('route').classList.toggle('go', !st.ordered);
  drawMap();
}

// Mapa propio: todas las paradas numeradas a la vez, en el orden de la ruta.
const LEAFLET = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet';
let map, mapLoad, pins, line, me, fitted = '', lineKey = '', drawing = 0;
function loadMap() {
  return mapLoad ||= (async () => {
    document.head.append(el('link', { rel: 'stylesheet', href: LEAFLET + '.css' }));
    if (!window.L) await loadScript(LEAFLET + '.js', 20000);
    map = L.map('map', { zoomControl: false }).setView([25.77, -80.2], 10);
    base = L.layerGroup().addTo(map); showBase();
    line = L.layerGroup().addTo(map); pins = L.layerGroup().addTo(map);
    navigator.geolocation?.watchPosition(p => {
      const at = [p.coords.latitude, p.coords.longitude];
      if (me) me.setLatLng(at);
      else me = L.marker(at, { icon: L.divIcon({ className: 'me', iconSize: [18, 18] }), interactive: false, zIndexOffset: 2000 }).addTo(map);
    }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
  })().catch(e => { mapLoad = null; throw e; });
}
async function drawMap() {
  const shown = st.ordered ? st.stops.filter(s => s.lat != null) : [], turn = ++drawing;
  $('mapBox').hidden = !shown.length;
  if (!shown.length) { fullMap(false); return; }
  try { await loadMap(); $('mapMsg').hidden = true; } catch { $('mapMsg').hidden = false; return; }
  if (turn !== drawing) return;
  map.invalidateSize(); pins.clearLayers();
  const next = pending()[0];
  for (const s of shown) {
    const kind = s.done ? 'done' : s === next ? 'current' : '';
    const m = L.marker([s.lat, s.lng], { title: `Parada ${number(s)}: ${s.address}`, zIndexOffset: s === next ? 1000 : s.done ? -1000 : 0,
      icon: L.divIcon({ className: `pin ${kind}`, iconSize: [44, 44], html: `<span>${number(s)}</span>` }) });
    m.bindPopup(() => {
      const box = el('div', {}, el('b', { textContent: `Parada ${number(s)}${s.done ? ' (entregada)' : ''}` }), el('div', { textContent: s.address }));
      if (s.unit) box.append(el('div', { textContent: s.unit }));
      if (tags(s).length) box.append(chips(s));
      if (s.approx) box.append(el('div', { className: 'warn', textContent: 'Ubicación dudosa' }));
      if (!s.done) box.append(el('a', { className: 'btn go', href: stopLink(st.nav, s, departure()), target: '_blank', rel: 'noopener', textContent: `Ir con ${appName[st.nav]}` }));
      box.append(el('button', { textContent: s.done ? 'Volver a pendiente' : 'Entregado', onclick: () => { map.closePopup(); s.done = !s.done; render(); } }));
      return box;
    });
    pins.addLayer(m);
  }
  const key = shown.map(s => `${s.lng.toFixed(5)},${s.lat.toFixed(5)}`).join(';');
  if (fitted !== key) { fitted = key; fitMap(); }
  if (lineKey === key) return;
  lineKey = key; line.clearLayers();
  if (shown.length < 2) return;
  const put = (pts, dash) => { if (lineKey === key) { line.clearLayers(); L.polyline(pts, { color: '#00b8d4', weight: 4, opacity: .9, dashArray: dash, interactive: false }).addTo(line); } };
  put(shown.map(s => [s.lat, s.lng]), '6 8'); // Recta provisional hasta tener las calles.
  try {
    const j = await getJson(`https://router.project-osrm.org/route/v1/driving/${key}?overview=full&geometries=geojson`, 20000);
    if (j.code === 'Ok') put(j.routes[0].geometry.coordinates.map(([x, y]) => [y, x]));
  } catch {}
}
// Satélite con nombres de calles por defecto; el otro modo es el mapa de calles claro.
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
let base;
function showBase() {
  const sat = st.view !== 'streets';
  $('mapView').title = sat ? 'Ver mapa de calles' : 'Ver satélite';
  $('mapView').setAttribute('aria-label', $('mapView').title);
  $('map').classList.toggle('sat', sat);
  if (!base) return;
  base.clearLayers();
  const tiles = (url, options) => L.tileLayer(url, { maxZoom: 19, ...options }).addTo(base);
  if (!sat) return tiles('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' });
  tiles(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics', className: 'sat-img' });
  // Las líneas de calles van semitransparentes para que no tapen la foto.
  tiles(ESRI + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { opacity: .65, className: 'sat-roads' });
  tiles(ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}');
}
$('mapView').onclick = () => { st.view = st.view === 'streets' ? 'satellite' : 'streets'; save(); showBase(); };
function fitMap() { map.fitBounds(L.latLngBounds(st.stops.filter(s => s.lat != null).map(s => [s.lat, s.lng])), { padding: [30, 30], maxZoom: 16, animate: false }); }
function fullMap(on) {
  $('mapBox').classList.toggle('full', on); document.body.style.overflow = on ? 'hidden' : '';
  $('mapSize').textContent = on ? 'Cerrar mapa' : 'Ver mapa en pantalla completa';
}
$('mapSize').onclick = () => { fullMap(!$('mapBox').classList.contains('full')); if (map) { map.invalidateSize(); fitMap(); } };

function add(text) {
  const before = st.stops.length, found = parseAddresses(text);
  const known = new Map(st.stops.map(s => [s.address, s]));
  st.stops = byNumber(mergeDuplicates([...st.stops, ...found]).map(s => Object.assign(known.get(s.address) || s, s)));
  const added = st.stops.length - before;
  if (added) { st.ordered = false; st.mode = 'flex'; }
  render();
  return { found: found.length, added, replaced: 0 };
}
function addFlex({ stops, done }) {
  st.skipped = [...new Set([...st.skipped, ...done])].filter(n => !stops.some(s => s.n === n));
  for (const s of st.stops) if (done.includes(s.n)) s.done = true;
  const r = mergeFlex(st.stops, stops);
  st.stops = r.stops;
  if (r.added || r.replaced) { st.ordered = false; st.mode = 'flex'; }
  render();
  return { found: stops.length + done.length, added: r.added, replaced: r.replaced };
}

let worker;
async function getWorker() {
  if (!worker) worker = (async () => {
    if (!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js', 30000);
    const w = await Tesseract.createWorker('eng');
    await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '0' });
    return w;
  })().catch(e => { worker = null; throw e; });
  return worker;
}
function loadScript(src, ms) {
  return new Promise((ok, no) => {
    const s = el('script', { src }), t = setTimeout(() => { s.remove(); no(Error('tiempo')); }, ms);
    s.onload = () => { clearTimeout(t); s.remove(); ok(); };
    s.onerror = () => { clearTimeout(t); s.remove(); no(Error('red')); };
    document.head.append(s);
  });
}
async function loadImage(file) {
  const url = URL.createObjectURL(file), img = new Image();
  try { img.src = url; await img.decode(); } finally { URL.revokeObjectURL(url); }
  const c = el('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
  return c;
}
const pixels = c => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
// Recorta una zona, la amplía y pinta cada pixel como gris según 'tone'.
function crop(src, x, y, w, h, k, tone, pad = 0) {
  const c = el('canvas'); c.width = Math.round(w * k) + pad * 2; c.height = Math.round(h * k) + pad * 2;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, x, y, w, h, pad, pad, c.width - pad * 2, c.height - pad * 2);
  const d = g.getImageData(pad, pad, c.width - pad * 2, c.height - pad * 2);
  tone(d); g.putImageData(d, pad, pad); return c;
}
// Gris, con texto oscuro sobre fondo claro (también para capturas en modo oscuro).
function plain(src) {
  const k = Math.min(2, 1800 / src.width, 4500 / src.height);
  return crop(src, 0, 0, src.width, src.height, k, d => {
    const p = d.data; let sum = 0;
    for (let i = 0; i < p.length; i += 4) { const g = p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11; p[i] = p[i + 1] = p[i + 2] = g; sum += g; }
    if (sum / (p.length / 4) < 110) for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = 255 - p[i];
  });
}
// Círculos numerados de Flex: manchas en la columna izquierda, de tamaño parecido al de un número.
function findBadges(src) {
  const { data: p } = pixels(src), w = src.width, rows = [];
  const diff = (x, y, bg) => { const i = (y * w + x) * 4; return Math.abs(p[i] - p[bg]) + Math.abs(p[i + 1] - p[bg + 1]) + Math.abs(p[i + 2] - p[bg + 2]); };
  for (let y = 0; y < src.height; y++) {
    const bg = (y * w + Math.round(w * .02)) * 4; let n = 0;
    for (let x = Math.round(w * .06); x < w * .13; x++) if (diff(x, y, bg) > 60) n++;
    if (n > w * .025 && diff(Math.round(w * .165), y, bg) <= 60) rows.push(y);
  }
  const blobs = [];
  for (const y of rows) { const b = blobs.at(-1); if (b && y - b.bottom <= 3) b.bottom = y; else blobs.push({ top: y, bottom: y }); }
  return blobs.filter(b => b.bottom - b.top > w * .035 && b.bottom - b.top < w * .1);
}
async function readFlex(w, src) {
  const blobs = findBadges(src);
  if (!blobs.length) return null;
  const W = src.width, k = 1.5, left = W * .155;
  // Texto a la derecha de los números, corrigiendo el fondo fila por fila (las entregadas van en gris).
  const back = pixels(crop(src, W * .02, 0, 1, src.height, 1, () => {})).data;
  const text = crop(src, left, 0, W - left, src.height, k, d => {
    const p = d.data;
    for (let y = 0; y < d.height; y++) {
      const j = Math.min(src.height - 1, Math.floor(y / k)) * 4, bg = back[j] * .3 + back[j + 1] * .59 + back[j + 2] * .11, gain = bg > 50 ? 2.4 : 1.3;
      for (let x = 0; x < d.width; x++) { const i = (y * d.width + x) * 4; p[i] = p[i + 1] = p[i + 2] = 255 - Math.min(255, Math.abs(p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11 - bg) * gain); }
    }
  });
  await w.setParameters({ tessedit_char_whitelist: '', tessedit_pageseg_mode: '6' });
  const { data } = await w.recognize(text);
  if (!/entregar|se espera|entregado|itinerar|deliver|expected/i.test(data.text)) return null;
  const lines = data.lines.map(l => ({ text: l.text.trim(), y: (l.bbox.y0 + l.bbox.y1) / 2 / k }));
  await w.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '7' });
  for (const b of blobs) {
    const digits = crop(src, W * .0675, b.bottom - W * .057, W * .052, W * .036, 4, d => {
      const p = d.data;
      for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = Math.min(p[i], p[i + 1], p[i + 2]) > 160 ? 0 : 255;
    }, 24);
    b.n = parseInt((await w.recognize(digits)).data.text, 10) || null;
  }
  await w.setParameters({ tessedit_char_whitelist: '', tessedit_pageseg_mode: '6' });
  // Los números de una captura van seguidos: corregir el que no encaje con sus vecinos.
  blobs.forEach((b, i) => {
    const prev = blobs[i - 1]?.n, next = blobs[i + 1]?.n, after = blobs[i + 2]?.n;
    if (prev && next && next - prev === 2) b.n = prev + 1;
    else if (!prev && next && after === next + 1) b.n = next - 1 || null;
    else if (prev && (!b.n || b.n <= prev || b.n > prev + 5)) b.n = prev + 1;
  });
  const r = parseFlex(blobs.filter(b => b.n), lines, W);
  return r.stops.length || r.done.length ? r : null;
}
function setBusy(b) { busy = b; $('photos').disabled = $('optimize').disabled = $('route').disabled = $('addText').disabled = $('clear').disabled = b; $('photosLabel').style.opacity = b ? .5 : 1; $('list').inert = b; }

$('photos').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length || busy) return;
  setBusy(true); let found = 0, added = 0, bad = 0, replaced = 0;
  try {
    say('Preparando el lector de fotos…');
    const w = await getWorker();
    for (let i = 0; i < files.length; i++) {
      say(`Leyendo foto ${i + 1} de ${files.length}…`);
      try {
        const src = await loadImage(files[i]), flex = await readFlex(w, src);
        const r = flex ? addFlex(flex) : add((await w.recognize(plain(src))).data.text);
        found += r.found; added += r.added; replaced += r.replaced; if (!r.found) bad++;
      } catch (err) { console.error(err); bad++; }
    }
    say(found ? `Agregué ${added} ${added === 1 ? 'parada' : 'paradas'}.${replaced ? ` Cambié ${replaced} que tenían el mismo número; si es una ruta nueva, borra las anteriores.` : ''}${bad ? ` No encontré direcciones en ${bad} foto(s).` : ''}` : 'No encontré direcciones. Usa una captura de pantalla nítida de la lista, o pégalas como texto.');
  } catch { say('No pude cargar el lector de fotos. Revisa tu conexión e inténtalo otra vez.'); }
  setBusy(false);
};
$('addText').onclick = () => {
  const r = add($('paste').value);
  if (r.found) $('paste').value = '';
  say(r.found ? `Agregué ${r.added} direcciones.` : 'No reconocí direcciones. Escríbelas así: 123 Main St, Miami, FL 33101');
};

const wait = ms => new Promise(r => setTimeout(r, ms));
let cb = 0, lastOsm = 0;
async function census(q) {
  const name = `censo${++cb}`; let data; window[name] = d => { data = d; };
  try { await loadScript(`https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=jsonp&callback=${name}&address=${encodeURIComponent(q)}`, 12000); }
  catch { return []; } finally { setTimeout(() => { window[name] = () => {}; }); }
  return (data?.result?.addressMatches || []).map(m => ({ lat: m.coordinates.y, lng: m.coordinates.x, matched: m.matchedAddress, street: m.matchedAddress.split(',')[0] }));
}
async function getJson(url, ms = 12000) { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); if (!r.ok) throw Error(r.status); return r.json(); }
async function osmGet(path) {
  // Una consulta por segundo como máximo: cada llamada reserva su turno.
  lastOsm = Math.max(Date.now(), lastOsm + 1100); await wait(lastOsm - Date.now());
  return getJson(`https://nominatim.openstreetmap.org/${path}&format=jsonv2&addressdetails=1&accept-language=en`);
}
// Con 'refs' solo se buscan resultados dentro del área alrededor de tu zona.
async function osm(q, refs = []) {
  let box = '';
  if (refs.length) {
    const la = refs.map(r => r.lat), ln = refs.map(r => r.lng);
    box = `&bounded=1&viewbox=${Math.min(...ln) - 1},${Math.max(...la) + .9},${Math.max(...ln) + 1},${Math.min(...la) - .9}`;
  }
  return (await osmGet(`search?countrycodes=us&limit=5${box}&q=${encodeURIComponent(q)}`))
    .map(m => ({ lat: +m.lat, lng: +m.lon, matched: m.display_name, street: `${m.address?.house_number || ''} ${m.address?.road || ''}`, home: homeOf(m) }));
}
function homeOf(m) {
  const a = m?.address || {}, state = a['ISO3166-2-lvl4']?.split('-')[1], city = a.city || a.town || a.village || a.municipality || a.suburb || a.county;
  return state && city ? { city, state } : null;
}
/* ctx: home = ciudad y estado por defecto, refs = puntos conocidos (GPS), cities = ciudades ya vistas en esta ruta.
   Devuelve la ubicación o { error }; nunca acepta un resultado fuera de la zona. Lanza error si no hay conexión. */
async function locate(address, ctx) {
  const known = hasPlace(address), street = address.split(',')[0].replace(/(\D)\s+\d{5}(-\d{4})?$/, '$1'), zip = hasZip(address) && address.match(/\b\d{5}(?=(?:-\d{4})?\s*$)/)?.[0];
  const near = c => isNear(c, ctx.refs), result = (c, approx) => ({ lat: c.lat, lng: c.lng, matched: c.matched, approx });
  const exact = c => sameStreet(c.street, street);
  let far = false, loose = null;
  if (known) {
    const q = completeAddress(address, ctx.home);
    for (const search of [() => census(q), () => osm(q)]) {
      const all = await search(), ok = all.filter(near);
      if (all.length && !ok.length) far = true;
      const c = nearest(ok.filter(exact), ctx.refs);
      if (c) return result(c, !!(zip && !c.matched.includes(zip)));
      loose ||= ok[0];
    }
    if (loose) return result(loose, true); // Misma ciudad, pero la calle o el número no coinciden del todo.
  } else if (!ctx.home && !ctx.cities.size) return { error: 'Falta la ciudad. Agrégala aquí o activa la ubicación.' };
  // Sin ciudad, o con una ciudad o código postal mal leídos: probar la calle solo dentro de la zona.
  if (!ctx.refs.length && known) return { error: far ? 'La encontré muy lejos.' : 'No la encontré. Revisa la calle, la ciudad y el código postal.' };
  const cities = [...new Set([...(ctx.home ? [`${ctx.home.city}, ${ctx.home.state}`] : []), ...ctx.cities].map(c => c.toUpperCase()))].slice(0, 6);
  let cands = (await Promise.all(cities.map(c => census(`${street}, ${c}`)))).flat().filter(c => near(c) && exact(c));
  if (!cands.length && ctx.refs.length) cands = (await osm(street, ctx.refs)).filter(c => near(c) && exact(c));
  // Sin ciudad en la foto siempre queda marcada para que la compares.
  if (cands.length) return result(nearest(cands, ctx.center ? [ctx.center] : ctx.refs), true);
  return { error: far ? 'Solo la encontré lejos de tu zona. Revisa la ciudad y el código postal.' : known ? 'No la encontré. Revisa la calle, la ciudad y el código postal.' : 'No la encontré cerca de ti. Agrega la ciudad o el código postal.' };
}
const here = () => new Promise(ok => {
  if (!navigator.geolocation) return ok(null);
  navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => ok(null), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
});
async function matrix(pts) {
  if (pts.length <= 100) try {
    const j = await getJson(`https://router.project-osrm.org/table/v1/driving/${pts.map(p => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';')}?annotations=duration`, 20000);
    if (j.code === 'Ok' && j.durations.every(r => r.every(v => v !== null))) return { m: j.durations, real: true };
  } catch {}
  return { m: pts.map(a => pts.map(b => haversine(a, b))), real: false };
}

async function createRoute(mode) {
  if (busy) return; setBusy(true);
  try {
    say('Buscando tu ubicación…');
    const gps = await here();
    if (!gps) { say('Activa la ubicación para crear la ruta: en Ajustes del iPhone, Privacidad y seguridad, Localización, permítela para Safari. Luego vuelve a tocar el botón.'); return; }
    const home = homeOf(await osmGet(`reverse?zoom=12&lat=${gps.lat.toFixed(3)}&lon=${gps.lng.toFixed(3)}`)), refs = [gps];
    const todo = pending(); let offline = false;
    // Descartar ubicaciones guardadas por una versión anterior o que quedaron fuera de la zona.
    for (const s of todo) if (s.lat != null && (s.gv !== 4 || !isNear(s, refs))) for (const k of ['lat', 'lng', 'matched', 'approx']) delete s[k];
    const ctx = { home, refs, cities: new Set(), center: null };
    const learn = () => {
      const sure = todo.filter(s => s.lat != null && !s.approx);
      if (sure.length) ctx.center = median(sure);
      for (const s of sure) { const c = s.matched.split(', '); if (c.length === 4) ctx.cities.add(`${c[1]}, ${c[2]}`); }
    };
    // Primero las direcciones completas: ayudan a ubicar las incompletas.
    const rank = s => hasZip(s.address) ? 0 : hasPlace(s.address) ? 1 : 2;
    const queue = todo.filter(s => s.lat == null).sort((a, b) => rank(a) - rank(b));
    learn();
    let ready = 0;
    const progress = () => say(`Ubicando direcciones: ${ready} de ${queue.length}…`);
    const find = async s => {
      delete s.error;
      try { Object.assign(s, await locate(s.address, ctx), { gv: 4 }); }
      catch { s.error = 'No se pudo buscar. Revisa tu conexión e inténtalo otra vez.'; offline = true; }
      ready++; progress();
    };
    if (queue.length) progress();
    // Varias a la vez, pero cada grupo termina antes del siguiente para aprender las ciudades.
    for (const level of [0, 1, 2]) {
      const group = queue.filter(s => rank(s) === level);
      for (let i = 0; i < group.length; i += 5) { await Promise.all(group.slice(i, i + 5).map(find)); learn(); }
    }
    const bad = todo.filter(s => s.lat == null), doubt = todo.filter(s => s.approx).length;
    const review = doubt && `Revisa ${doubt} ${doubt === 1 ? 'ubicación dudosa' : 'ubicaciones dudosas'}.`;
    if (offline) { st.ordered = false; say('Falló la conexión al buscar direcciones. Inténtalo otra vez.'); return; }
    st.origin = gps; st.opened = ''; st.undo = [];
    if (mode === 'flex') {
      st.stops = byNumber(st.stops); st.mode = 'flex'; st.ordered = true;
      say(['Ruta lista en el orden de Flex.', bad.length && `No ubiqué ${bad.length === 1 ? 'la parada' : 'las paradas'} ${bad.map(number).join(', ')}: corrígelas en la lista.`, review].filter(Boolean).join(' '));
      return;
    }
    if (bad.length) { st.ordered = false; say(`Corrige ${bad.length} ${bad.length === 1 ? 'dirección' : 'direcciones'} para reordenar la ruta.`); return; }
    say('Calculando el mejor orden…');
    const { m, real } = await matrix([gps, ...todo]);
    await wait(30);
    const idx = optimize(m), order = idx.slice(1).map(i => todo[i - 1]);
    let secs = 0; for (let i = 1; i < idx.length; i++) secs += m[idx[i - 1]][idx[i]];
    st.stops = [...st.stops.filter(s => s.done), ...order]; st.mode = 'distance'; st.ordered = true;
    say([real ? `Reordenada: unos ${Math.max(1, Math.round(secs / 60))} minutos manejando, sin tráfico ni entregas.` : 'Reordenada por distancia en línea recta porque no pude consultar las calles.',
      todo.some(s => s.due) && 'Este orden no respeta las horas límite; revísalas.', review].filter(Boolean).join(' '));
  } catch (err) { console.error(err); say('No pude crear la ruta. Revisa tu conexión e inténtalo otra vez.'); }
  finally { setBusy(false); render(); }
}
$('undo').onclick = () => {
  for (const s of st.stops) if (st.undo.includes(number(s))) s.done = false;
  st.undo = []; st.opened = ''; say(''); render();
};
$('route').onclick = () => createRoute('flex');
$('optimize').onclick = () => createRoute('distance');
$('clear').onclick = () => { if (confirm('¿Borrar todas las paradas?')) { st.stops = []; st.skipped = []; st.opened = ''; st.undo = []; st.mode = 'flex'; st.ordered = false; say(''); render(); } };
showBase();
$('nav').value = st.nav; $('nav').onchange = () => { st.nav = $('nav').value; render(); };
render();

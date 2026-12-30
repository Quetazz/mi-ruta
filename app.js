import { parseAddresses, mergeDuplicates, completeAddress, hasPlace, hasZip, sameStreet, isNear, nearest, median, optimize, haversine, stopLink, legLink, LEG } from './logic.js?v=4';
const $ = id => document.getElementById(id);
const KEY = 'mi-ruta';
let st = { stops: [], ordered: false, nav: 'google', zone: '', start: '' }, busy = false;
try { st = { ...st, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
const say = t => { $('status').textContent = t; };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const appName = { google: 'Google Maps', waze: 'Waze', apple: 'Apple Maps' };
// En iPhone la navegación debe salir de donde estás. En computadora, los mapas no trazan la ruta sin una salida.
const isPhone = /iPhone|iPad|iPod/.test(navigator.userAgent);
const departure = () => isPhone ? null : st.stops.filter(s => s.done && s.lat != null).at(-1) || st.origin || null;
const number = s => st.stops.indexOf(s) + 1;
const pending = () => st.stops.filter(s => !s.done);

function render() {
  save();
  const left = pending(), n = $('next'), ready = st.ordered && left.length;
  n.hidden = !ready; n.replaceChildren();
  if (ready) {
    const s = left[0];
    n.append(el('div', { className: 'soft', textContent: `Próxima parada (${number(s)} de ${st.stops.length})` }),
      el('strong', { textContent: s.address }));
    if (s.unit) n.append(el('p', { textContent: s.unit }));
    if (s.approx) n.append(el('p', { className: 'warn', textContent: 'Ubicación dudosa. Verifica la dirección en la app de Flex.' }));
    n.append(el('div', { className: 'stack' },
      el('a', { className: 'btn go', href: stopLink(st.nav, s, departure()), target: '_blank', rel: 'noopener', textContent: `Ir con ${appName[st.nav]}` }),
      el('button', { textContent: 'Entregado, siguiente', onclick: () => { s.done = true; say(left.length === 1 ? 'Terminaste todas las paradas.' : ''); render(); } })));
  }
  $('listBox').hidden = !st.stops.length;
  $('count').textContent = `${left.length} ${left.length === 1 ? 'parada pendiente' : 'paradas pendientes'}`;
  $('list').replaceChildren(...st.stops.map((s, i) => {
    const input = el('input', { value: s.address, onchange: () => {
      s.address = input.value.trim(); for (const k of ['lat', 'lng', 'matched', 'approx', 'error']) delete s[k];
      if (!s.address) st.stops = st.stops.filter(x => x !== s);
      st.ordered = false; render();
    } });
    input.setAttribute('aria-label', `Dirección ${i + 1}`);
    const del = el('button', { textContent: '×', onclick: () => { st.stops = st.stops.filter(x => x !== s); render(); } });
    del.setAttribute('aria-label', `Quitar ${s.address}`);
    const box = el('div', {}, input);
    if (s.unit) box.append(el('p', { className: 'soft', textContent: s.unit }));
    if (s.error) box.append(el('p', { className: 'warn', textContent: s.error }));
    else if (s.matched) box.append(el('p', { className: s.approx ? 'warn' : 'soft', textContent: (s.approx ? 'Revisa, encontré: ' : 'Encontrada: ') + s.matched }));
    if (s.done) box.append(el('button', { textContent: 'Volver a pendiente', style: 'font-size:16px;margin-top:6px', onclick: () => { s.done = false; render(); } }));
    return el('li', { className: s.done ? 'done' : '' }, el('span', { className: 'num', textContent: i + 1 }), box, del);
  }));
  $('route').textContent = st.ordered ? 'Volver a ordenar desde aquí' : 'Ordenar la ruta';
  $('route').hidden = !left.length;
  const legs = $('legs'); legs.replaceChildren();
  if (ready && st.nav === 'waze') legs.append(el('p', { className: 'soft', textContent: 'Waze recibe una parada a la vez. Al terminar cada una, vuelve aquí y toca «Entregado, siguiente».' }));
  else if (ready && left.length > 1) for (let i = 0; i < left.length; i += LEG) {
    const g = left.slice(i, i + LEG);
    let from = isPhone ? null : i ? left[i - 1] : departure(), to = g;
    if (!isPhone && !from) { from = g[0]; to = g.slice(1); }
    legs.append(el('a', { className: 'btn', href: legLink(st.nav, to, from), target: '_blank', rel: 'noopener', textContent: `Abrir paradas ${number(g[0])} a ${number(g.at(-1))} en ${appName[st.nav]}` }));
  }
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
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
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
  const put = (pts, dash) => { if (lineKey === key) { line.clearLayers(); L.polyline(pts, { color: '#1f3f8f', weight: 4, opacity: .65, dashArray: dash, interactive: false }).addTo(line); } };
  put(shown.map(s => [s.lat, s.lng]), '6 8'); // Recta provisional hasta tener las calles.
  try {
    const j = await getJson(`https://router.project-osrm.org/route/v1/driving/${key}?overview=full&geometries=geojson`, 20000);
    if (j.code === 'Ok') put(j.routes[0].geometry.coordinates.map(([x, y]) => [y, x]));
  } catch {}
}
function fitMap() { map.fitBounds(L.latLngBounds(st.stops.filter(s => s.lat != null).map(s => [s.lat, s.lng])), { padding: [30, 30], maxZoom: 16, animate: false }); }
function fullMap(on) {
  $('mapBox').classList.toggle('full', on); document.body.style.overflow = on ? 'hidden' : '';
  $('mapSize').textContent = on ? 'Cerrar mapa' : 'Ver mapa en pantalla completa';
}
$('mapSize').onclick = () => { fullMap(!$('mapBox').classList.contains('full')); if (map) { map.invalidateSize(); fitMap(); } };

function add(text) {
  const before = st.stops.length, found = parseAddresses(text);
  const known = new Map(st.stops.map(s => [s.address, s]));
  st.stops = mergeDuplicates([...st.stops, ...found]).map(s => Object.assign(known.get(s.address) || s, s));
  const added = st.stops.length - before;
  if (added) st.ordered = false;
  render();
  return { found: found.length, added };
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
// Gris, tamaño legible y texto oscuro sobre fondo claro (también para capturas en modo oscuro).
async function prepare(file) {
  const url = URL.createObjectURL(file), img = new Image();
  try { img.src = url; await img.decode(); } finally { URL.revokeObjectURL(url); }
  const k = Math.min(2, 1800 / img.naturalWidth, 4500 / img.naturalHeight), c = el('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data; let sum = 0;
  for (let i = 0; i < p.length; i += 4) { const g = p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11; p[i] = p[i + 1] = p[i + 2] = g; sum += g; }
  if (sum / (p.length / 4) < 110) for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = 255 - p[i];
  x.putImageData(d, 0, 0); return c;
}
function setBusy(b) { busy = b; $('photos').disabled = $('route').disabled = $('addText').disabled = $('clear').disabled = b; $('photosLabel').style.opacity = b ? .5 : 1; $('list').inert = b; }

$('photos').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length || busy) return;
  setBusy(true); let found = 0, added = 0, bad = 0;
  try {
    say('Preparando el lector de fotos…');
    const w = await getWorker();
    for (let i = 0; i < files.length; i++) {
      say(`Leyendo foto ${i + 1} de ${files.length}…`);
      try { const r = add((await w.recognize(await prepare(files[i]))).data.text); found += r.found; added += r.added; if (!r.found) bad++; } catch { bad++; }
    }
    say(found ? `Agregué ${added} ${added === 1 ? 'dirección' : 'direcciones'}.${found > added ? ` ${found - added} ya estaban en la lista.` : ''}${bad ? ` No encontré direcciones en ${bad} foto(s).` : ''}` : 'No encontré direcciones. Usa una captura de pantalla nítida de la lista, o pégalas como texto.');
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
  await wait(Math.max(0, lastOsm + 1100 - Date.now())); lastOsm = Date.now();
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
/* ctx: home = ciudad y estado por defecto, refs = puntos conocidos (GPS, zona, salida), cities = ciudades ya vistas en esta ruta.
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
  } else if (!ctx.home && !ctx.cities.size) return { error: 'Falta la ciudad. Agrégala aquí o escribe tu zona en Ajustes.' };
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

$('route').onclick = async () => {
  if (busy) return; setBusy(true);
  try {
    say('Buscando tu punto de salida…');
    const zone = st.zone.trim(), startText = st.start.trim(), gps = await here();
    let origin = startText ? null : gps, home = null;
    const refs = gps ? [gps] : [];
    if (zone) {
      const [z] = await osm(zone);
      if (!z?.home) { say('No encontré tu zona. Escríbela así en Ajustes: Miami, FL. O bórrala para usar tu ubicación.'); return; }
      if (gps && !startText && !isNear(z, [gps], 160)) { say(`Tu zona en Ajustes (${z.home.city}, ${z.home.state}) está muy lejos de donde estás. Corrígela o bórrala para usar tu ubicación.`); return; }
      home = z.home;
      if (startText) refs.length = 0; // Planificando desde otro lugar: manda la zona.
      refs.push({ lat: z.lat, lng: z.lng });
    } else if (gps) home = homeOf(await osmGet(`reverse?zoom=12&lat=${gps.lat.toFixed(3)}&lon=${gps.lng.toFixed(3)}`));
    if (startText) {
      const g = await locate(startText, { home, refs: zone ? refs : [], cities: new Set() });
      if (g.error) { say('No encontré la dirección de salida. Corrígela en Ajustes.'); return; }
      origin = g;
      if (!zone) { refs.length = 0; const c = g.matched.split(', '); if (c.length === 4) home = { city: c[1], state: c[2] }; }
      refs.push(origin);
    }
    const todo = pending(); let offline = false;
    // Descartar ubicaciones guardadas por la versión anterior o que quedaron fuera de la zona.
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
    for (let i = 0; i < queue.length; i++) {
      const s = queue[i];
      say(`Ubicando dirección ${i + 1} de ${queue.length}…`);
      delete s.error;
      try { const g = await locate(s.address, ctx); Object.assign(s, g, { gv: 4 }); learn(); }
      catch { s.error = 'No se pudo buscar. Revisa tu conexión e inténtalo otra vez.'; offline = true; }
    }
    // Sin ubicación ni zona, comparar cada parada con el centro del grupo.
    const placed = todo.filter(s => s.lat != null);
    if (!refs.length && placed.length > 2) { const mid = median(placed); for (const s of placed) if (!isNear(s, [mid])) { delete s.lat; delete s.lng; delete s.matched; s.error = 'Quedó muy lejos de las demás paradas. Revisa la ciudad y el código postal.'; } }
    const bad = todo.filter(s => s.lat == null);
    if (bad.length) { st.ordered = false; say(offline ? 'Falló la conexión al buscar direcciones. Inténtalo otra vez.' : `Corrige ${bad.length} ${bad.length === 1 ? 'dirección' : 'direcciones'} para crear la ruta.`); return; }
    say('Calculando el mejor orden…');
    const pts = origin ? [origin, ...todo] : todo;
    let { m, real } = await matrix(pts);
    // Sin punto de salida: nodo ficticio con costo cero, así cualquier parada puede ser la primera.
    if (!origin) m = [Array(todo.length + 1).fill(0), ...m.map(r => [0, ...r])];
    await wait(30);
    const order = optimize(m).slice(1).map(i => todo[i - 1]);
    let secs = 0; const idx = [0, ...order.map(s => todo.indexOf(s) + 1)];
    for (let i = 1; i < idx.length; i++) secs += m[idx[i - 1]][idx[i]];
    st.stops = [...st.stops.filter(s => s.done), ...order]; st.ordered = true; st.origin = origin || null;
    const doubt = order.filter(s => s.approx).length;
    say([real ? `Ruta lista: unos ${Math.max(1, Math.round(secs / 60))} minutos manejando, sin tráfico ni entregas.` : 'Ruta lista, ordenada por distancia en línea recta porque no pude consultar las calles.',
      !origin && 'No tuve tu ubicación, así que elegí la primera parada. Puedes escribir la salida en Ajustes.',
      doubt && `Revisa ${doubt} ${doubt === 1 ? 'ubicación dudosa' : 'ubicaciones dudosas'}.`].filter(Boolean).join(' '));
  } catch { say('No pude crear la ruta. Revisa tu conexión e inténtalo otra vez.'); }
  finally { setBusy(false); render(); }
};
$('clear').onclick = () => { if (confirm('¿Borrar todas las paradas?')) { st.stops = []; st.ordered = false; say(''); render(); } };
for (const k of ['nav', 'zone', 'start']) { $(k).value = st[k]; $(k).onchange = () => {
  st[k] = $(k).value;
  if (k === 'zone') { for (const s of pending()) for (const f of ['lat', 'lng', 'matched', 'approx', 'error']) delete s[f]; st.ordered = false; }
  render();
}; }
render();

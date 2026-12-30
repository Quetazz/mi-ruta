// Lógica pura: leer direcciones, ordenar paradas y crear enlaces de navegación.
const SUFFIX = '(?:ST|STREET|AVE?|AVENUE|RD|ROAD|DR|DRIVE|LN|LANE|CT|COURT|BLVD|BOULEVARD|WAY|PL|PLACE|TER|TERR|TERRACE|CIR|CIRCLE|PKWY|PARKWAY|HWY|HIGHWAY|TRL|TRAIL|SQ|SQUARE|LOOP|PATH|PT|POINT|CV|COVE|XING|CROSSING|RUN|ROW|PIKE|PLZ|PLAZA|ALY|ALLEY|CSWY|CAUSEWAY|EXPY|BND|BEND|HOLW|HOLLOW|RDG|RIDGE|BROADWAY)';
const STREET = new RegExp(`\\b\\d{1,6}[A-Z]?(?:-\\d+)?\\s+(?:[A-Z0-9.'’-]+\\s+){0,6}?${SUFFIX}\\b\\.?`, 'i');
// Calles sin sufijo reconocible: "123 US 41", "45 Calle Ocho"
const STREET_ALT = /\b\d{1,6}\s+(?:US|SR|CR|FM|STATE ROAD|COUNTY ROAD|CALLE|AVENIDA|CAMINO|VIA)\s+[A-Z0-9]+/i;
const UNIT = /(?:\b(?:apt|apartment|unit|ste|suite|bldg|building|lot)\b\.?\s*#?\s*[\w-]+|#\s*[\w-]+)/ig;
const NOISE = /\b(packages?|paquetes?|deliver|delivery|entregar?|pick ?up|stops?|paradas?|itinerary|itinerario|map|mapa|list|lista|summary|help|ayuda|navigate|start|today|hoy|by \d|\d+:\d\d|am|pm|remaining|locker|customer|scan)\b/i;
const ZIP = /\b\d{5}(?:-\d{4})?\b/;
const clean = s => s.replace(/[|•·●○©®]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,.;:-]+|[\s,;:-]+$/g, '').trim();

function looksLikeCity(line) {
  if (!line || NOISE.test(line) || STREET.test(line)) return false;
  if (/^[A-Za-z .'-]+,?\s+[A-Z]{2}\.?,?\s*\d{5}/.test(line)) return true;
  return /^[A-Za-z][A-Za-z .'-]{2,30}(?:,\s*[A-Za-z]{2})?(?:,?\s*\d{5}(?:-\d{4})?)?$/.test(line);
}

export function parseAddresses(text) {
  const lines = text.split(/\r?\n/).map(l => clean(clean(l).replace(/^\d{1,3}[.)]?\s+(?=\d+\s)/, ''))).filter(Boolean);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(STREET) || lines[i].match(STREET_ALT);
    if (!m) continue;
    const street = clean(m[0]);
    let rest = lines[i].slice(m.index + m[0].length);
    // Cuadrante posterior: "123 Main St NW"
    const quad = rest.match(/^\s+(NW|NE|SW|SE|N|S|E|W)\b/i);
    if (quad) rest = rest.slice(quad[0].length);
    const units = rest.match(UNIT) || [];
    let city = clean(rest.replace(UNIT, ' '));
    if (NOISE.test(city) || city.length < 3) city = '';
    let j = i + 1;
    if (!city && lines[j]) {
      const u = lines[j].match(UNIT);
      if (u && !STREET.test(lines[j]) && clean(lines[j].replace(UNIT, '')).length < 3) { units.push(...u); j++; }
      if (looksLikeCity(lines[j])) { city = lines[j]; i = j; }
    }
    out.push({ address: [street + (quad ? ' ' + quad[1].toUpperCase() : ''), city].filter(Boolean).join(', '), unit: clean(units.join(' ')) });
  }
  return mergeDuplicates(out);
}

const key = a => a.toLowerCase().replace(/[^a-z0-9]/g, '');
export function mergeDuplicates(items) {
  const seen = new Map();
  for (const it of items) {
    const k = key(it.address), old = seen.get(k);
    if (!old) seen.set(k, { ...it });
    else if (it.unit && !old.unit.split(' / ').includes(it.unit)) old.unit = [old.unit, it.unit].filter(Boolean).join(' / ');
  }
  return [...seen.values()];
}

const STATE = /[,\s](?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|PR|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])$/i;
const afterStreet = a => a.includes(',') ? a.slice(a.indexOf(',') + 1).trim() : '';
export const hasPlace = a => !!afterStreet(a) || ZIP.test(a.replace(/^\s*\d+/, ''));
export const hasZip = a => ZIP.test(a.replace(/^\s*\d+/, ''));
// "1 Main St, Hialeah" + {city:'Miami', state:'FL'} => "1 Main St, Hialeah, FL"
export function completeAddress(address, home) {
  if (!home || hasZip(address)) return address;
  const place = afterStreet(address);
  if (!place) return `${address.replace(/,\s*$/, '')}, ${home.city}, ${home.state}`;
  return STATE.test(' ' + place) ? address : `${address}, ${home.state}`;
}

// Compara número, nombre, tipo (Ave, Dr…) y orientación (NW, SW…), sin importar abreviaturas.
const SHORT = Object.fromEntries(('STREET ST,AVENUE AVE,AV AVE,ROAD RD,DRIVE DR,LANE LN,COURT CT,BOULEVARD BLVD,PLACE PL,TERRACE TER,TERR TER,CIRCLE CIR,PARKWAY PKWY,HIGHWAY HWY,TRAIL TRL,SQUARE SQ,POINT PT,COVE CV,CROSSING XING,PLAZA PLZ,ALLEY ALY,CAUSEWAY CSWY,EXPRESSWAY EXPY,BEND BND,HOLLOW HOLW,RIDGE RDG,NORTH N,SOUTH S,EAST E,WEST W,NORTHWEST NW,NORTHEAST NE,SOUTHWEST SW,SOUTHEAST SE,SAINT ST,'
  + 'FIRST 1,SECOND 2,THIRD 3,FOURTH 4,FIFTH 5,SIXTH 6,SEVENTH 7,EIGHTH 8,NINTH 9,TENTH 10').split(',').map(x => x.split(' ')));
const streetKey = s => s.toUpperCase().replace(/['’.]/g, '').split(/[^A-Z0-9]+/).filter(Boolean).map(w => SHORT[w] || w.replace(/^(\d+)(?:ST|ND|RD|TH)$/, '$1')).sort().join(' ');
export const sameStreet = (a, b) => streetKey(a) === streetKey(b);

// Ninguna parada puede quedar a más de esta distancia de tu zona.
export const MAX_KM = 100;
export const isNear = (p, refs, km = MAX_KM) => !refs.length || refs.some(r => haversine(r, p) <= km * 1000);
export function nearest(cands, refs) {
  if (!refs.length) return cands[0];
  const d = c => Math.min(...refs.map(r => haversine(r, c)));
  return [...cands].sort((x, y) => d(x) - d(y))[0];
}
export function median(pts) {
  const mid = k => pts.map(p => p[k]).sort((x, y) => x - y)[Math.floor(pts.length / 2)];
  return { lat: mid('lat'), lng: mid('lng') };
}

export function haversine(a, b) {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2), y = Math.sin((b.lng - a.lng) * r / 2);
  return 12742000 * Math.asin(Math.sqrt(x * x + Math.cos(a.lat * r) * Math.cos(b.lat * r) * y * y));
}

const cost = (o, m) => { let s = 0; for (let i = 1; i < o.length; i++) s += m[o[i - 1]][o[i]]; return s; };

// Mejora local: invertir tramos (2-opt) y mover grupos de 1 a 3 paradas.
function improve(o, m) {
  const n = o.length;
  let c = cost(o, m), improved = true, rounds = 0;
  while (improved && rounds++ < 60) {
    improved = false;
    for (let i = 1; i < n; i++) for (let j = i + 1; j < n; j++) {
      const t = [...o.slice(0, i), ...o.slice(i, j + 1).reverse(), ...o.slice(j + 1)], tc = cost(t, m);
      if (tc < c - 1e-6) { o = t; c = tc; improved = true; }
    }
    for (let len = 1; len <= 3; len++) for (let i = 1; i + len <= n; i++) {
      const seg = o.slice(i, i + len), base = [...o.slice(0, i), ...o.slice(i + len)];
      for (let p = 1; p <= base.length; p++) {
        const t = [...base.slice(0, p), ...seg, ...base.slice(p)], tc = cost(t, m);
        if (tc < c - 1e-6) { o = t; c = tc; improved = true; break; }
      }
    }
  }
  return [o, c];
}

// Nodo 0 = salida fija; la ruta no regresa al inicio.
export function optimize(m) {
  const n = m.length;
  if (n < 3) return [...Array(n).keys()];
  const firsts = [...Array(n - 1).keys()].map(i => i + 1).sort((a, b) => m[0][a] - m[0][b]);
  let best = null, bestCost = Infinity;
  const keep = ([o, c]) => { if (c < bestCost - 1e-6) { best = o; bestCost = c; } };
  for (const first of firsts.slice(0, 12)) {
    const o = [0, first], left = new Set(firsts); left.delete(first);
    while (left.size) {
      const last = o[o.length - 1];
      let next = null;
      for (const c of left) if (next === null || m[last][c] < m[last][next]) next = c;
      o.push(next); left.delete(next);
    }
    keep(improve(o, m));
  }
  // Sacudir la mejor ruta y volver a mejorarla, para salir de óptimos locales.
  let seed = 12345;
  const rnd = k => (seed = seed * 16807 % 2147483647) % k;
  const until = Date.now() + 1500;
  for (let k = 0; k < 80 && Date.now() < until; k++) {
    const cut = [1 + rnd(n), 1 + rnd(n), 1 + rnd(n)].sort((a, b) => a - b);
    keep(improve([...best.slice(0, cut[0]), ...best.slice(cut[1], cut[2]), ...best.slice(cut[0], cut[1]), ...best.slice(cut[2])], m));
  }
  return best;
}

const place = s => s.matched || (s.lat != null ? `${s.lat},${s.lng}` : s.address);
// 'from' es opcional: sin él, la app de mapas del teléfono sale de la ubicación actual.
const param = (name, from) => from ? `&${name}=${encodeURIComponent(place(from))}` : '';
export function stopLink(app, s, from) {
  const q = encodeURIComponent(place(s));
  if (app === 'waze') return s.lat == null ? `https://waze.com/ul?q=${q}&navigate=yes` : `https://waze.com/ul?ll=${s.lat}%2C${s.lng}&navigate=yes`;
  if (app === 'apple') return `https://maps.apple.com/directions?destination=${q}${param('source', from)}&mode=driving`;
  return `https://www.google.com/maps/dir/?api=1&destination=${q}${param('origin', from)}&travelmode=driving&dir_action=navigate`;
}
// Tramo con varias paradas. Google admite 9 intermedias + destino. Waze solo admite un destino.
export const LEG = 10;
export function legLink(app, stops, from) {
  const mid = stops.slice(0, -1).map(place), dest = encodeURIComponent(place(stops[stops.length - 1]));
  if (app === 'waze') return null;
  if (app === 'apple') return `https://maps.apple.com/directions?destination=${dest}${mid.map(w => '&waypoint=' + encodeURIComponent(w)).join('')}${param('source', from)}&mode=driving`;
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}${mid.length ? '&waypoints=' + encodeURIComponent(mid.join('|')) : ''}${param('origin', from)}&travelmode=driving`;
}

// ---- Capturas de la «Lista de Itinerario» de Amazon Flex ----
const SKIP = /se espera|expected|pr[oó]xima parada|next stop|entregar\s+\d|deliver\s+\d|reintentar|entregado|delivered|parada actual|despu[eé]s de que|las ver[aá]|itinerario|^#|\b[A-Z]\.[A-Z0-9]{2,4}\.[A-Z]{1,3}\b/i;
/* badges: [{n, top}] círculos numerados; lines: [{text, y}] texto a su derecha; size: ancho de la captura.
   Cada número es dueño de las líneas que hay hasta el siguiente. */
export function parseFlex(badges, lines, width) {
  const stops = [], done = [], sorted = [...badges].sort((a, b) => a.top - b.top);
  sorted.forEach((b, i) => {
    const from = b.top - width * .02, to = Math.min(sorted[i + 1]?.top - width * .02 || Infinity, b.top + width * .55);
    const block = lines.filter(l => l.y >= from && l.y < to).sort((a, c) => a.y - c.y).map(l => ({ ...l, text: clean(l.text) })).filter(l => l.text);
    const all = block.map(l => l.text).join('\n');
    const retry = /reintentar|retry/i.test(all);
    if (!retry && /entregado|delivered/i.test(all)) { done.push(b.n); return; }
    const end = block.findIndex(l => /entregar\s+\d|deliver\s+\d/i.test(l.text));
    const rows = (end < 0 ? block : block.slice(0, end)).map(l => l.text).filter(t => !SKIP.test(t) && t.length > 2);
    const start = rows.findIndex(t => /^\d/.test(t));
    if (start < 0) return;
    const part = rows.slice(start), city = part.length > 1 ? part.pop() : '';
    let street = part.join(' ').replace(/\bAPT(?=[A-Z0-9]{1,3}\b)/g, 'APT ');
    const units = street.match(UNIT) || [];
    street = clean(street.replace(UNIT, ' '));
    const twice = street.match(/^(.*\D)\s+(\d+)$/); // "701 HOLLY LN 701"
    if (twice && street.startsWith(twice[2] + ' ')) { street = twice[1]; units.push(twice[2]); }
    const due = all.match(/(?:se espera para|expected by)\s*(\d{1,2}[:.]\d{2})\s*([ap])/i);
    stops.push({ n: b.n, address: [street, city].filter(Boolean).join(', '), unit: clean(units.join(' ')),
      due: due ? `${due[1].replace('.', ':')} ${due[2].toLowerCase()}.m.` : '', retry });
  });
  return { stops, done };
}

// Une paradas por su número de Flex; las capturas se pueden encimar.
export function mergeFlex(list, found) {
  const out = [...list]; let added = 0, replaced = 0;
  for (const f of found) {
    const i = out.findIndex(s => s.n === f.n);
    if (i < 0) { out.push(f); added++; continue; }
    const a = key(out[i].address), b = key(f.address);
    if (a === b || a.startsWith(b)) { out[i].due ||= f.due; out[i].retry ||= f.retry; continue; }
    if (!b.startsWith(a)) replaced++;
    out[i] = f;
  }
  return { stops: byNumber(out), added, replaced };
}
export const byNumber = list => [...list].sort((a, b) => (a.n ?? 1e9) - (b.n ?? 1e9));
export function missingNumbers(stops, done = []) {
  const have = new Set([...stops.map(s => s.n), ...done].filter(Boolean));
  const out = [];
  for (let n = 1; n < Math.max(0, ...have); n++) if (!have.has(n)) out.push(n);
  return out;
}
// [5,6,7,8,12] => "5 a 8, 12"
export function ranges(nums) {
  const out = [];
  for (const n of nums) { const last = out.at(-1); if (last && last[1] === n - 1) last[1] = n; else out.push([n, n]); }
  return out.map(([a, b]) => a === b ? `${a}` : `${a} a ${b}`).join(', ');
}

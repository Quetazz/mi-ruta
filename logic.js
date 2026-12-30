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

const place = s => s.matched || `${s.lat},${s.lng}`;
// 'from' es opcional: sin él, la app de mapas del teléfono sale de la ubicación actual.
const param = (name, from) => from ? `&${name}=${encodeURIComponent(place(from))}` : '';
export function stopLink(app, s, from) {
  const q = encodeURIComponent(place(s));
  if (app === 'waze') return `https://waze.com/ul?ll=${s.lat}%2C${s.lng}&navigate=yes`;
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

// HentaiLA - v6 (inicio con recién salidos y estrenos, como la portada de la web)
// Filtros completos de la web (40 géneros multi, estado, orden, sin censura, letra, año) y leídos en vivo;
// catálogo, ficha y servidores desde los datos internos de la web (/__data.json); cola + caché.
const BASE_URL = 'https://hentaila.com';
const CDN = 'https://cdn.hentaila.com';

/* ---------- RED: cola + reintentos + caché ---------- */
const MIN_GAP_MS = 350;
let nextSlot = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rawText(url, opt) {
  let lastErr;
  for (let attempt = 0; attempt < 5; attempt++) {
    const slot = Math.max(Date.now(), nextSlot);
    nextSlot = slot + MIN_GAP_MS;
    if (slot > Date.now()) await sleep(slot - Date.now());
    try {
      return await api.text(url, opt);
    } catch (e) {
      lastErr = e;
      const st = e && e.status;
      if ((st === 403 || st === 429 || st === 503) && attempt < 4) {
        await sleep(1200 * (attempt + 1));
        nextSlot = Math.max(nextSlot, Date.now() + MIN_GAP_MS);
        continue;
      }
      if (!st && attempt < 2) {
        await sleep(700 * (attempt + 1));
        nextSlot = Math.max(nextSlot, Date.now() + MIN_GAP_MS);
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

// Caché corta de GET. Guarda la promesa: dos pantallas que piden lo mismo comparten una petición.
const cache = new Map(); // url -> { t, p }
function cachedText(url, ttl = 120000) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = rawText(url).catch((e) => { cache.delete(url); throw e; });
  cache.set(url, { t: Date.now(), p });
  if (cache.size > 150) cache.delete(cache.keys().next().value);
  return p;
}
async function getPage(url, ttl) {
  const html = await cachedText(url, ttl);
  return { html, doc: new DOMParser().parseFromString(html, 'text/html') };
}

/* ---------- DATOS INTERNOS DE LA WEB (SvelteKit: /ruta/__data.json, formato "devalue") ---------- */
function devalueDecode(arr) {
  const memo = new Map();
  const rev = (i) => {
    if (i === -1) return undefined;
    if (i === -2) return NaN;
    if (i === -3) return Infinity;
    if (i === -4) return -Infinity;
    if (i === -5) return -0;
    if (memo.has(i)) return memo.get(i);
    const v = arr[i];
    if (v === null || typeof v !== 'object') { memo.set(i, v); return v; }
    if (Array.isArray(v)) {
      if (typeof v[0] === 'string') {
        if (v[0] === 'Date') { memo.set(i, v[1]); return v[1]; }
        if (v[0] === 'BigInt') { const n = Number(v[1]); memo.set(i, n); return n; }
        if (v[0] === 'Set') { const s = []; memo.set(i, s); v.slice(1).forEach((x) => s.push(rev(x))); return s; }
        if (v[0] === 'Map' || v[0] === 'RegExp' || v[0] === 'Object') { memo.set(i, null); return null; }
      }
      const out = [];
      memo.set(i, out);
      v.forEach((x) => out.push(rev(x)));
      return out;
    }
    const obj = {};
    memo.set(i, obj);
    Object.keys(v).forEach((k) => { obj[k] = rev(v[k]); });
    return obj;
  };
  return arr.length ? rev(0) : null;
}

// /catalogo?genre=x  ->  /catalogo/__data.json?genre=x ; devuelve el nodo de datos de la página
async function svelteData(pathOrUrl, ttl = 120000, wantKey = '') {
  const u = new URL(api.abs(pathOrUrl, BASE_URL));
  u.pathname = u.pathname.replace(/\/+$/, '') + '/__data.json';
  const txt = await cachedText(u.href, ttl);
  const j = JSON.parse(txt);
  if (j && j.type === 'redirect' && j.location) return svelteData(j.location, ttl, wantKey);
  const nodes = (j && j.nodes) || [];
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (!n || n.type !== 'data' || !Array.isArray(n.data)) continue;
    const d = devalueDecode(n.data);
    if (d && typeof d === 'object' && (!wantKey || wantKey in d)) return d;
  }
  throw new Error('Sin datos en ' + u.pathname);
}

/* ---------- FILTROS ---------- */
// Los 40 géneros de la web (valor v = slug de la URL). Respaldo si no se pueden leer en vivo.
const GENRES = [
  ['3d', '3D'], ['ahegao', 'Ahegao'], ['anal', 'Anal'], ['bondage', 'Bondage'], ['casadas', 'Casadas'],
  ['chikan', 'Chikan'], ['ecchi', 'Ecchi'], ['elfas', 'Elfas'], ['enfermeras', 'Enfermeras'],
  ['escolares', 'Escolares'], ['futanari', 'Futanari'], ['gal', 'Gal'], ['gore', 'Gore'],
  ['hardcore', 'Hardcore'], ['harem', 'Harem'], ['incesto', 'Incesto'], ['juegos-sexuales', 'Juegos Sexuales'],
  ['maids', 'Maids'], ['milfs', 'Milfs'], ['netorare', 'Netorare'], ['ninfomania', 'Ninfomanía'],
  ['ninjas', 'Ninjas'], ['orgias', 'Orgías'], ['oyakodon', 'Oyakodon'], ['paizuri', 'Paizuri'],
  ['petit', 'Petit'], ['romance', 'Romance'], ['softcore', 'Softcore'],
  ['succubus', 'Succubus'], ['suspenso', 'Suspenso'], ['teacher', 'Teacher'], ['tentaculos', 'Tentáculos'],
  ['tetonas', 'Tetonas'], ['threesome', 'Threesome'], ['vanilla', 'Vanilla'], ['violacion', 'Violación'],
  ['virgenes', 'Vírgenes'], ['yaoi', 'Yaoi'], ['yuri', 'Yuri']
].map(([v, t]) => ({ v, t }));

const NICE_NAME = Object.fromEntries(GENRES.map((g) => [g.v, g.t]));

const STATUS_OPTS = [{ v: 'emision', t: 'En emisión' }, { v: 'finalizado', t: 'Finalizado' }];
const ORDER_OPTS = [{ v: 'popular', t: 'Populares' }, { v: 'rating', t: 'Mejor valorados' }]; // sin elegir = recientes
const UNCENSORED_OPTS = [{ v: 'true', t: 'Sin censura' }];
const LETTER_OPTS = ['0-9'].concat('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')).map((l) => ({ v: l, t: l }));

function yearOptions(min = 1990, max = new Date().getFullYear()) {
  const out = [];
  for (let y = max; y >= min; y--) out.push({ v: String(y), t: String(y) });
  return out;
}

function buildFilters(genres, categories, minYear, maxYear) {
  const f = [
    { id: 'genre', label: 'Género', multi: true, options: genres },
    { id: 'status', label: 'Estado', multi: false, options: STATUS_OPTS },
    { id: 'order', label: 'Orden', multi: false, options: ORDER_OPTS },
    { id: 'uncensored', label: 'Censura', multi: false, options: UNCENSORED_OPTS }
  ];
  // El tipo solo tiene sentido si la web tiene más de una categoría (hoy solo existe OVA)
  if (categories && categories.length > 1) f.push({ id: 'type', label: 'Tipo', multi: false, options: categories });
  f.push({ id: 'year', label: 'Año', multi: false, options: yearOptions(minYear, maxYear) });
  f.push({ id: 'letter', label: 'Letra', multi: false, options: LETTER_OPTS });
  return f;
}

const FILTERS = buildFilters(GENRES, [], 1990, new Date().getFullYear());

let liveFilters = null;
let liveFiltersAt = 0;

/* ---------- UTILIDADES ---------- */
const isNotFound = (e) => !!e && (e.status === 404 || /\b404\b/.test(String(e.message || '')));
const firstVal = (v) => (Array.isArray(v) ? v.find(Boolean) : v) || '';
const allVals = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(String).filter(Boolean);

function isStaticAsset(url) {
  return /\.(css|js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|map)(\?|$)/i.test(url);
}

function detectSourceType(url) {
  if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
  if (/\.mp4(\?|$)/i.test(url)) return 'mp4';
  if (/(mega\.nz\/file|drive\.google\.com|mediafire\.com|1fichier\.com|fireload\.com)/i.test(url)) return 'external';
  return 'embed';
}

function slugFromUrl(url) {
  try {
    const m = new URL(api.abs(url, BASE_URL)).pathname.match(/^\/media\/([^/]+)/i);
    return m ? decodeURIComponent(m[1]) : '';
  } catch (_) { return ''; }
}

function coverOf(id) { return id != null && id !== '' ? `${CDN}/covers/${id}.jpg` : ''; }

const coverBySlug = new Map(); // slug -> portada (se llena con el catálogo)

function itemFromResult(r) {
  if (!r || !r.slug || !r.title) return null;
  if (r.id != null && r.id !== '') coverBySlug.set(r.slug, coverOf(r.id));
  return {
    title: String(r.title).replace(/\s+/g, ' ').trim(),
    url: `${BASE_URL}/media/${r.slug}`,
    cover: coverOf(r.id),
    sub: r.category && r.category.name ? r.category.name : undefined
  };
}

// Filtros elegidos en la app -> parámetros del catálogo de la web
function catalogQuery(q, page, filters) {
  const f = filters && typeof filters === 'object' ? filters : {};
  const params = [];
  const add = (k, v) => params.push(`${k}=${encodeURIComponent(v)}`);

  allVals(f.genre).forEach((g) => add('genre', g));        // varios géneros a la vez
  allVals(f.type).forEach((c) => add('category', c));
  const status = firstVal(f.status);
  if (status) add('status', status);
  const order = firstVal(f.order);
  if (order) add('order', order);
  const unc = firstVal(f.uncensored);
  if (unc) add('uncensored', 'true');
  const letter = firstVal(f.letter);
  if (letter) add('letter', letter);
  const year = firstVal(f.year);
  if (year) { add('minYear', year); add('maxYear', year); }
  if (q) add('search', q);
  add('page', String(page));
  return { qs: params.join('&'), hasFilters: params.length > 1 };
}

/* ---------- RESPALDO HTML (si los datos internos fallan) ---------- */
function parseSeriesList(doc, baseUrl) {
  const seen = new Set();
  const items = [];
  for (const a of Array.from(doc.querySelectorAll('a[href*="/media/"]'))) {
    if (a.closest('header, nav, footer, .menu, .navbar')) continue;
    let abs = '';
    try { abs = api.abs(a.getAttribute('href') || '', baseUrl); } catch (_) { continue; }
    const m = abs.match(/\/media\/([^/?#]+)\/?(?:[?#].*)?$/i); // solo fichas, no episodios
    if (!m) continue;
    const url = `${BASE_URL}/media/${m[1]}`;
    if (seen.has(url)) continue;
    const card = a.closest('article, li, .card, [class*="card"]') || a;
    const img = card.querySelector('img') || a.querySelector('img');
    const raw = img ? img.getAttribute('data-src') || img.getAttribute('src') || '' : '';
    const title = (
      card.querySelector('h2, h3, h4, .title')?.textContent ||
      img?.getAttribute('alt') || a.getAttribute('title') || a.textContent || ''
    ).replace(/\s+/g, ' ').replace(/^Ver\s+/i, '').trim();
    if (!title) continue;
    seen.add(url);
    items.push({ title, url, cover: raw && !/^data:/i.test(raw) ? api.abs(raw, baseUrl) : '' });
  }
  return items;
}

function episodesFromHtml(doc, html, slug) {
  const byNum = new Map();
  const esc = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('/media/' + esc + '/(\\d+(?:\\.\\d+)?)(?![\\d.])', 'g');
  const text = String(html || '').replace(/\\\//g, '/');
  let m;
  while ((m = re.exec(text))) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && !byNum.has(n)) byNum.set(n, { number: n, title: `Episodio ${n}`, url: `${BASE_URL}/media/${slug}/${m[1]}` });
  }
  return [...byNum.values()].sort((a, b) => a.number - b.number);
}

/* ---------- SERVIDORES ---------- */
// Orden: primero los que mejor reproduce la app. Cambia el orden según tus extractores.
const SERVER_RANK = ['streamwish', 'vidhide', 'mp4upload', 'yourupload', 'vip', 'filemoon', 'streamtape', 'okru', 'voe', 'netu', 'mega'];
function rankOf(label, url, type) {
  if (type === 'hls' || type === 'mp4') return -1;
  if (type === 'external') return 90;
  const key = String(label || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  let i = SERVER_RANK.findIndex((k) => key.includes(k));
  if (i < 0 && /hqq|waaw|netu/i.test(url)) i = SERVER_RANK.indexOf('netu');
  if (i < 0 && /mega\.nz/i.test(url)) i = SERVER_RANK.indexOf('mega');
  return i < 0 ? 50 : i;
}
const LANG_NAME = { SUB: 'Sub', LAT: 'Latino', DUB: 'Latino', ESP: 'Castellano', CAST: 'Castellano' };

// Fin de páginas: si la página N empieza igual que la 1, la web está repitiendo
const firstSeen = new Map();

async function catalogPage(qs, page, key) {
  try {
    const d = await svelteData(`/catalogo?${qs}`, 120000, 'results');
    const list = (d.results || []).map(itemFromResult).filter(Boolean);
    if (!list.length) return [];
    if (page <= 1) firstSeen.set(key, list[0].url);
    else if (firstSeen.get(key) === list[0].url) return [];
    return list;
  } catch (e) {
    if (page > 1 && isNotFound(e)) return [];
    // Respaldo: página HTML del catálogo
    try {
      const { doc } = await getPage(api.abs(`/catalogo?${qs}`, BASE_URL));
      const list = parseSeriesList(doc, BASE_URL);
      if (page > 1 && list.length && firstSeen.get(key) === list[0].url) return [];
      if (page <= 1 && list.length) firstSeen.set(key, list[0].url);
      return list;
    } catch (e2) {
      if (page > 1) return [];
      throw e2;
    }
  }
}

/* ---------- INICIO: recién salidos y estrenos (como la portada de la web) ---------- */
// Convierte un elemento de la portada (episodio reciente o serie) en una tarjeta de serie.
function mapHomeItem(x) {
  if (!x || typeof x !== 'object') return null;
  const m = (x.media && typeof x.media === 'object' && x.media) ||
    (x.anime && typeof x.anime === 'object' && x.anime) ||
    (x.series && typeof x.series === 'object' && x.series) || null;
  const src = m && m.slug ? m : x;
  if (!src.slug || !src.title) return null;
  const hasNum = x.number != null && x.number !== '' && Number.isFinite(Number(x.number));
  const isEpisode = hasNum && (m || x.mediaId != null || x.media_id != null);
  let id = null;
  if (m && m.id != null) id = m.id;
  else if (x.mediaId != null) id = x.mediaId;
  else if (x.media_id != null) id = x.media_id;
  else if (!hasNum && x.id != null) id = x.id;
  const slug = String(src.slug);
  if (id != null && id !== '') coverBySlug.set(slug, coverOf(id));
  const cat = src.category && src.category.name ? src.category.name : undefined;
  return {
    title: String(src.title).replace(/\s+/g, ' ').trim(),
    url: `${BASE_URL}/media/${slug}`,
    cover: id != null && id !== '' ? coverOf(id) : '',
    sub: isEpisode ? `Episodio ${Number(x.number)}` : cat
  };
}

// Busca en los datos de la portada las listas de tarjetas (cada una es una sección de la web)
function collectSections(d) {
  const out = [];
  const seenArr = new Set();
  const walk = (v, key, depth) => {
    if (!v || typeof v !== 'object' || depth > 3) return;
    if (Array.isArray(v)) {
      if (seenArr.has(v)) return;
      seenArr.add(v);
      if (v.length >= 3 && v.length <= 100) {
        const items = v.map(mapHomeItem).filter(Boolean);
        if (items.length >= Math.ceil(v.length * 0.7)) out.push({ key: String(key), items });
      }
      return;
    }
    for (const k of Object.keys(v)) walk(v[k], k, depth + 1);
  };
  walk(d, '', 0);
  return out;
}

const HOME_YES = /episod|air|latest|recent|ultim|nuev|new|estren|emisi|airing|ongoing|premier|release|fresh|today|hoy|week|semana|added|agregad/i;
const HOME_NO = /popular|top|rank|best|rating|random|favorit|trend|slider|banner|carousel|hero|genre|categor|related/i;

async function fillCovers(list) {
  if (!list.some((it) => !it.cover)) return;
  if (list.some((it) => !it.cover && !coverBySlug.has(slugFromUrl(it.url)))) {
    try { await catalogPage('page=1', 1, 'cov'); } catch (_) {}
  }
  list.forEach((it) => { if (!it.cover) it.cover = coverBySlug.get(slugFromUrl(it.url)) || ''; });
}

// Lo que aparece en la pantalla de inicio de la app: primero lo de la portada de la web
// (últimos episodios y estrenos), después las series en emisión. Páginas siguientes: el catálogo por recientes.
async function latestList(page) {
  const p = Math.max(1, Number(page) || 1);
  if (p > 1) return catalogPage(`page=${p}`, p, 'home');

  const out = [];
  const seen = new Set();
  const push = (it) => { if (it && it.url && !seen.has(it.url)) { seen.add(it.url); out.push(it); } };

  try {
    const d = await svelteData('/', 120000);
    const secs = collectSections(d);
    const pref = secs.filter((s) => HOME_YES.test(s.key) && !HOME_NO.test(s.key));
    (pref.length ? pref : secs).forEach((s) => s.items.forEach(push));
  } catch (e) {
    try { api.log('HentaiLA inicio (datos): ' + ((e && e.message) || e)); } catch (_) {}
  }

  // Estrenos: series en emisión (igual que "En emisión" de la web)
  if (out.length < 24) {
    try {
      (await catalogPage('status=emision&page=1', 1, 'emision'))
        .forEach((it) => push(Object.assign({}, it, { sub: it.sub ? `${it.sub} · En emisión` : 'En emisión' })));
    } catch (_) {}
  }
  // Último respaldo: el catálogo por recientes
  if (out.length < 12) {
    try { (await catalogPage('page=1', 1, 'home')).forEach(push); } catch (_) {}
  }
  await fillCovers(out);
  return out.slice(0, 60);
}

return {
  id: 'hentaila',
  name: 'HentaiLA',
  version: 6,
  baseUrl: BASE_URL,

  filters: FILTERS,

  // Filtros leídos de la propia web: si añade géneros o tipos nuevos, aparecen solos
  async getFilters() {
    if (liveFilters && Date.now() - liveFiltersAt < 30 * 60 * 1000) return liveFilters;
    try {
      const d = await svelteData('/catalogo?page=1', 30 * 60 * 1000, 'genresIdsMap');
      const genres = Object.values(d.genresIdsMap || {})
        .filter((g) => g && g.slug && g.name && !/loli|shota/i.test(g.slug + ' ' + g.name))
        .map((g) => ({ v: g.slug, t: NICE_NAME[g.slug] || g.name }))
        .sort((a, b) => a.t.localeCompare(b.t, 'es'));
      const categories = Object.values(d.categoriesIdsMap || {})
        .filter((c) => c && c.slug && c.name)
        .map((c) => ({ v: c.slug, t: c.name }));
      const years = Array.isArray(d.years) ? d.years.map(Number).filter(Number.isFinite) : [];
      const minY = years.length ? Math.min(...years) : 1990;
      const maxY = Math.max(years.length ? Math.max(...years) : 0, new Date().getFullYear());
      if (genres.length >= 10) {
        liveFilters = buildFilters(genres, categories, minY, maxY);
        liveFiltersAt = Date.now();
        return liveFilters;
      }
    } catch (e) {
      try { api.log('HentaiLA filtros: ' + ((e && e.message) || e)); } catch (_) {}
    }
    return FILTERS;
  },

  // "Últimos episodios" de la pantalla de inicio de la app
  async latest(page = 1) {
    return latestList(page);
  },

  async home(page = 1) {
    // Refleja la portada de HentaiLA: episodios recién publicados y estrenos.
    // latestList obtiene las secciones recientes y conserva el catálogo como respaldo.
    return latestList(page);
  },

  async search(query, page = 1, filters = {}) {
    const q = String(query || '').trim();
    const p = Math.max(1, Number(page) || 1);
    const { qs, hasFilters } = catalogQuery(q, p, filters);
    if (!q && !hasFilters) return this.home(p);
    try {
      return await catalogPage(qs, p, 'q:' + qs.replace(/&?page=\d+/, ''));
    } catch (_) {
      return []; // una búsqueda sin resultados no es un error
    }
  },

  async details(url) {
    const slug = slugFromUrl(url);
    const seriesUrl = slug ? `${BASE_URL}/media/${slug}` : api.abs(url, BASE_URL);

    // 1) Datos internos de la ficha: título, géneros, estado, año, episodios y relacionados
    try {
      const d = await svelteData(`/media/${slug}`, 120000, 'media');
      const m = d.media;
      if (m && m.title) {
        const s = m.slug || slug;
        const nums = (Array.isArray(m.episodes) ? m.episodes : [])
          .map((e) => Number(e && e.number))
          .filter((n) => Number.isFinite(n) && n >= 0);
        if (!nums.length && Number(m.episodesCount) > 0) {
          for (let n = 1; n <= Math.min(Number(m.episodesCount), 500); n++) nums.push(n);
        }
        const episodes = [...new Set(nums)].sort((a, b) => a - b)
          .map((n) => ({ number: n, title: `Episodio ${n}`, url: `${BASE_URL}/media/${s}/${n}` }));

        const year = /^(\d{4})/.test(String(m.startDate || '')) && !/^1970/.test(String(m.startDate))
          ? Number(String(m.startDate).slice(0, 4)) : undefined;

        const related = (Array.isArray(m.relations) ? m.relations : [])
          .map((r) => r && r.destination)
          .filter((x) => x && x.slug && x.title)
          .map((x) => ({ title: x.title, url: `${BASE_URL}/media/${x.slug}`, cover: coverOf(x.id), relation: 'Relacionado' }));

        return {
          url: `${BASE_URL}/media/${s}`,
          title: String(m.title).trim(),
          cover: coverOf(m.id),
          banner: typeof m.backdrop === 'string' && m.backdrop ? api.abs(m.backdrop, CDN) : undefined,
          description: String(m.synopsis || '').trim(),
          genres: (Array.isArray(m.genres) ? m.genres : []).map((g) => (g && (NICE_NAME[g.slug] || g.name)) || '').filter(Boolean),
          year,
          status: m.status === 1 ? 'En emisión' : m.status === 0 ? 'Finalizado' : undefined,
          episodes,
          related
        };
      }
    } catch (e) {
      try { api.log('HentaiLA ficha (datos): ' + ((e && e.message) || e)); } catch (_) {}
    }

    // 2) Respaldo HTML
    const { html, doc } = await getPage(seriesUrl);
    const title = (doc.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim();
    const og = doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
    const description = (doc.querySelector('meta[name="description"]')?.getAttribute('content') || '').trim();
    let episodes = slug ? episodesFromHtml(doc, html, slug) : [];
    if (!episodes.length && slug) episodes = [{ number: 1, title: 'Episodio 1', url: `${BASE_URL}/media/${slug}/1` }];
    return { url: seriesUrl, title, cover: og ? api.abs(og, seriesUrl) : '', description, genres: [], episodes };
  },

  async videos(episodeUrl, ctx) {
    const absUrl = api.abs(episodeUrl, BASE_URL);
    const results = [];
    const seen = new Set();

    const add = (rawUrl, server, lang, forceType) => {
      let url = String(rawUrl || '').trim().replace(/\\\//g, '/');
      if (url.startsWith('//')) url = 'https:' + url;
      if (!/^https?:\/\//i.test(url) || isStaticAsset(url) || seen.has(url)) return;
      seen.add(url);
      const type = forceType || detectSourceType(url);
      let label = String(server || '').trim();
      if (!label) { try { label = new URL(url).hostname.replace(/^www\./, ''); } catch (_) { label = 'Servidor'; } }
      results.push({ label, url, type, lang: lang || '', referer: BASE_URL + '/', _r: rankOf(label, url, type) });
    };

    // 1) Lista oficial de servidores del episodio: embeds = { SUB: [{server, url}], LAT: [...] }
    let downloads = null;
    try {
      const u = new URL(absUrl);
      const d = await svelteData(u.pathname, 60000, 'embeds');
      for (const [lang, list] of Object.entries(d.embeds || {})) {
        for (const e of Array.isArray(list) ? list : []) add(e && e.url, e && e.server, LANG_NAME[lang] || lang);
      }
      downloads = d.downloads || null;
    } catch (e) {
      try { api.log('HentaiLA servidores (datos): ' + ((e && e.message) || e)); } catch (_) {}
    }

    // 2) Respaldo HTML: iframes y enlaces de reproductores dentro de los scripts
    if (!results.length) {
      const html = await rawText(absUrl);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      doc.querySelectorAll('iframe[src], iframe[data-src]').forEach((f) =>
        add(api.abs(f.getAttribute('src') || f.getAttribute('data-src'), absUrl), f.getAttribute('title') || '', '', 'embed'));
      const un = html.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
      const re = /\{[^{}]*?["']?server["']?\s*:\s*["']([^"']{2,24})["'][^{}]*?["']?url["']?\s*:\s*["'](https?:[^"']+)["']/gi;
      let m;
      while ((m = re.exec(un))) add(m[2], m[1], '');
    }

    // 3) Descargas (MediaFire, 1Fichier...) solo si no hay ningún reproductor
    if (!results.length && downloads) {
      for (const [lang, list] of Object.entries(downloads)) {
        for (const e of Array.isArray(list) ? list : []) add(e && e.url, e && e.server, LANG_NAME[lang] || lang, 'external');
      }
    }

    if (!results.length) throw new Error('No se encontraron servidores para este episodio');

    // Orden por prioridad; el idioma solo se muestra si hay más de uno
    const langs = new Set(results.map((r) => r.lang).filter(Boolean));
    return results
      .map((r, i) => ({ r, i }))
      .sort((a, b) => a.r._r - b.r._r || a.i - b.i)
      .map(({ r }) => {
        const out = { label: langs.size > 1 && r.lang ? `${r.label} · ${r.lang}` : r.label, url: r.url, type: r.type, referer: r.referer };
        if (r.lang) out.lang = r.lang;
        return out;
      });
  }
};
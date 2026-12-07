const BASE_URL = 'https://veohentai.com';

/* ---------- Cola anti-rate-limit + reintentos + caché ---------- */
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
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return { doc, html };
}

/* ---------- FILTROS ----------
   La web real filtra en /explorar con parámetros:
   /explorar?genero=<slug>&orden=<slug>&estudio=<slug>&anio=<año>&page=N
   Los géneros y estudios se leen en vivo (getFilters); esta lista es el respaldo. */
const GENRES = [
  { v: 'tetonas', t: 'Tetonas' },
  { v: 'petit', t: 'Petit' },
  { v: 'virgenes', t: 'Vírgenes' },
  { v: 'violacion', t: 'Violación' },
  { v: 'romance', t: 'Romance' },
  { v: 'anal', t: 'Anal' },
  { v: 'harem', t: 'Harem' },
  { v: 'corridas', t: 'Corridas' },
  { v: 'oral', t: 'Oral' },
  { v: 'hentai-sin-censura', t: 'Sin Censura' },
  { v: 'censurado', t: 'Censurado' },
  { v: 'orgias', t: 'Orgías' },
  { v: 'ahegao', t: 'Ahegao' },
  { v: 'milfs', t: 'Milfs' },
  { v: 'ninfomania', t: 'Ninfomanía' },
  { v: 'incesto', t: 'Incesto' },
  { v: 'lolis', t: 'Lolis' },
  { v: 'yuri', t: 'Yuri' },
  { v: 'juegos-sexuales', t: 'Juegos Sexuales' },
  { v: 'hardcore', t: 'Hardcore' },
  { v: 'bondage', t: 'Bondage' },
  { v: 'netorare', t: 'Netorare' },
  { v: 'vanilla', t: 'Vanilla' },
  { v: 'fantasia', t: 'Fantasía' },
  { v: 'tentaculos', t: 'Tentáculos' },
  { v: 'maids', t: 'Maids' },
  { v: 'teacher', t: 'Teacher' },
  { v: 'casadas', t: 'Casadas' },
  { v: 'enfermeras', t: 'Enfermeras' },
  { v: 'ecchi', t: 'Ecchi' },
  { v: 'futanari', t: 'Futanari' },
  { v: 'masturbacion', t: 'Masturbación' },
  { v: 'chikan', t: 'Chikan' },
  { v: 'gore', t: 'Gore' },
  { v: 'succubus', t: 'Succubus' },
  { v: 'yaoi', t: 'Yaoi' },
  { v: 'shota', t: 'Shota' },
  { v: 'softcore', t: 'Softcore' },
  { v: 'josei', t: 'Josei' },
  { v: 'ninjas', t: 'Ninjas' },
  { v: 'manga', t: 'Manga' },
  { v: '3d', t: '3D' },
  { v: 'lesbico', t: 'Lésbico' }
];

const ORDER_OPTS = [
  { v: 'recientes', t: 'Recientes' },
  { v: 'vistos', t: 'Vistos' },
  { v: 'gustados', t: 'Gustados' },
  { v: 'titulo', t: 'Título' }
];

// Estudios principales de respaldo (se leen en vivo en getFilters)
const STUDIOS = [
  { v: 'pink-pineapple', t: 'Pink Pineapple' },
  { v: 'ms-pictures', t: 'MS Pictures' },
  { v: 'poro', t: 'PoRO' },
  { v: 'mary-jane', t: 'Mary Jane' },
  { v: 'queen-bee', t: 'Queen Bee' },
  { v: 't-rex', t: 'T-Rex' },
  { v: 'suzuki-mirano', t: 'Suzuki Mirano' },
  { v: 'bunnywalker', t: 'Bunnywalker' },
  { v: 'vanilla', t: 'Vanilla' },
  { v: 'collaboration-works', t: 'Collaboration Works' },
  { v: 'magic-bus', t: 'Magic Bus' },
  { v: 'green-bunny', t: 'Green Bunny' }
];

function yearOptions(min = 1990, max = new Date().getFullYear()) {
  const out = [];
  for (let y = max; y >= min; y--) out.push({ v: String(y), t: String(y) });
  return out;
}

function buildFilters(genres, studios, maxYear) {
  const f = [
    { id: 'genre', label: 'Género', multi: false, options: genres },
    { id: 'order', label: 'Orden', multi: false, options: ORDER_OPTS },
    { id: 'year', label: 'Año', multi: false, options: yearOptions(1990, maxYear) }
  ];
  if (studios && studios.length) f.push({ id: 'studio', label: 'Estudio', multi: false, options: studios });
  return f;
}

const FILTERS = buildFilters(GENRES, STUDIOS, new Date().getFullYear());

let liveFilters = null;
let liveFiltersAt = 0;

const slugify = (s) =>
  String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const firstVal = (v) => (Array.isArray(v) ? v.find(Boolean) : v) || '';

const GOOD_HOSTS = [
  { re: /hentaiplayer/i, label: 'HentaiPlayer', type: 'embed', prio: 0 },
  { re: /mp4upload/i, label: 'Mp4upload', type: 'embed', prio: 1 },
  { re: /streamwish|wishembed|hglink|filelions|vidhide|hlswish/i, label: 'Streamwish', type: 'embed', prio: 2 },
  { re: /filemoon|moonplayer|kerapoxy/i, label: 'Filemoon', type: 'embed', prio: 3 },
  { re: /streamtape|strtape|strcloud/i, label: 'Streamtape', type: 'embed', prio: 4 },
  { re: /dood|ds2play|d0000d|do7go/i, label: 'Doodstream', type: 'embed', prio: 5 },
  { re: /ok\.ru|odnoklassniki/i, label: 'Okru', type: 'embed', prio: 6 },
  { re: /yourupload/i, label: 'YourUpload', type: 'embed', prio: 7 },
  { re: /mega\.nz|mega\.io/i, label: 'Mega', type: 'embed', prio: 30 }
];

const BAD_URL = /(?:javascript:|data:|blob:|#|\/cdn-cgi\/|cloudflare|beacon|analytics|doubleclick|googlesyndication|adservice|facebook|twitter|disqus|adtng|\.(?:css|js|woff2?|svg|png|jpe?g|gif|webp|ico)(?:\?|$))/i;
const SAFE_MEDIA = /\.m3u8|\.mp4|hentaiplayer/i;

function abs(url, base = BASE_URL) {
  try { return api.abs(url, base); } catch (_) { return ''; }
}
function text(el) { return (el?.textContent || '').replace(/\s+/g, ' ').trim(); }
function firstText(root, selectors) {
  for (const s of selectors) { const el = root.querySelector(s); if (text(el)) return text(el); }
  return '';
}
function attr(el, names) {
  for (const n of names) { const v = el?.getAttribute(n); if (v && v.trim()) return v.trim(); }
  return '';
}

function videoType(url) {
  if (/\.m3u8(?:\?|$)/i.test(url)) return 'hls';
  if (/\.mp4(?:\?|$)/i.test(url)) return 'mp4';
  return 'embed';
}

function classifyServer(url, hint = '') {
  const u = String(url || '');
  for (const h of GOOD_HOSTS) {
    if (h.re.test(u) || h.re.test(hint)) return { label: h.label, type: h.type || videoType(u), prio: h.prio };
  }
  if (/\.m3u8(?:\?|$)/i.test(u)) return { label: 'HLS', type: 'hls', prio: 1 };
  if (/\.mp4(?:\?|$)/i.test(u) && !/(thumb|poster|preview|cover|sample)/i.test(u)) return { label: 'MP4', type: 'mp4', prio: 0 };
  const cleanHint = String(hint || '').replace(/\s+/g, ' ').trim();
  if (cleanHint && cleanHint.length < 40) return { label: cleanHint, type: videoType(u), prio: 15 };
  try {
    const host = new URL(u).hostname.replace(/^www\./, '');
    if (host && !/veohentai/i.test(host)) return { label: host, type: videoType(u), prio: 18 };
  } catch (_) {}
  return { label: 'Servidor', type: videoType(u), prio: 25 };
}

function decodeCandidate(raw, base) {
  if (!raw) return '';
  let s = String(raw).trim().replace(/\\\//g, '/').replace(/&amp;/g, '&').replace(/\\u0026/g, '&').replace(/\\"/g, '"');
  if (BAD_URL.test(s) && !SAFE_MEDIA.test(s)) return '';
  if (/^[A-Za-z0-9+/=]{28,}$/.test(s) && s.length % 4 === 0) {
    try { const d = atob(s); if (/^https?:\/\//i.test(d)) s = d; } catch (_) {}
  }
  if (s.startsWith('//')) s = 'https:' + s;
  const u = abs(s, base);
  if (!/^https?:\/\//i.test(u)) return '';
  if (BAD_URL.test(u) && !SAFE_MEDIA.test(u)) return '';
  return u;
}

function numberFrom(value) {
  const s = String(value || '');
  const m = s.match(/episodio[_-]?(\d+(?:\.\d+)?)/i)
        || s.match(/(?:episodio|cap[ií]tulo|capitulo|cap|ep)[\s\-_:]*(\d+(?:\.\d+)?)/i)
        || s.match(/[?&](?:ep|episode|cap)=(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) : 0;
}

function seriesUrlFromEpisode(epUrl) {
  try {
    const u = new URL(epUrl, BASE_URL);
    const path = u.pathname.replace(/\/+$/, '');
    const m = path.match(/\/ver\/(.+?)-episodio-\d+(?:\.\d+)?$/i);
    if (m) return abs(`/serie/${m[1]}/`);
  } catch (_) {}
  return '';
}

function serieSlugFromEpisode(epUrl) {
  try {
    const u = new URL(epUrl, BASE_URL);
    const m = u.pathname.replace(/\/+$/, '').match(/\/ver\/(.+?)-episodio-\d+(?:\.\d+)?$/i);
    return m ? m[1] : '';
  } catch (_) { return ''; }
}

function seriesTitleFrom(title) {
  return String(title || '')
    .replace(/\s*Episodio\s*\d+(?:\.\d+)?\s*$/i, '')
    .replace(/\s*Ep\.?\s*\d+(?:\.\d+)?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function imageOf(el, base) {
  if (!el) return '';
  const img = el.querySelector ? el.querySelector('img') : null;
  const node = img || (el.tagName === 'IMG' ? el : null);
  if (!node) return '';
  const raw = attr(node, ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'src'])
    || (node.getAttribute && (node.getAttribute('srcset') || '').split(/\s+/)[0]);
  if (!raw || /^data:/.test(raw)) return '';
  return abs(raw, base);
}

function parseEpisodeCardsAsSeries(doc, base) {
  const bySerie = new Map();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/ver/"]'))) {
    const href = attr(a, ['href']);
    if (!href) continue;
    const epUrl = abs(href, base);
    if (!epUrl || !/\/ver\//i.test(epUrl)) continue;
    const serieUrl = seriesUrlFromEpisode(epUrl);
    if (!serieUrl || bySerie.has(serieUrl)) continue;
    const card = a.closest('article, .card, li, [class*="card"], [class*="item"]') || a;
    let title = text(card.querySelector('h2, h3, h4, .title, [class*="title"]')) || attr(a, ['title', 'aria-label']) || text(a);
    title = seriesTitleFrom(title);
    if (!title || title.length < 2) continue;
    const cover = imageOf(card, base) || imageOf(a, base);
    bySerie.set(serieUrl, { title, url: serieUrl, cover, sub: 'Episodio ' + (numberFrom(epUrl) || 1) });
  }
  return Array.from(bySerie.values());
}

function parseDirectory(doc, base) {
  const out = [], seen = new Set();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/serie/"]'))) {
    const href = attr(a, ['href']);
    if (!href) continue;
    const url = abs(href, base);
    if (!url || seen.has(url)) continue;
    let title = text(a).replace(/\(\d+\)\s*$/, '').trim();
    if (!title || title.length < 2) continue;
    seen.add(url);
    out.push({ title, url, cover: imageOf(a.closest('article, li, .card') || a, base), sub: undefined });
  }
  return out;
}

function parseEpisodes(doc, base) {
  const byNum = new Map();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/ver/"]'))) {
    const href = attr(a, ['href']);
    if (!href) continue;
    const url = abs(href, base);
    const label = text(a) || attr(a, ['title', 'aria-label']);
    const n = numberFrom(`${href} ${label}`);
    if (!n || !url) continue;
    if (!byNum.has(n)) byNum.set(n, { number: n, title: label && /episodio/i.test(label) ? label : `Episodio ${n}`, url });
  }
  return Array.from(byNum.values()).sort((a, b) => a.number - b.number);
}

async function fetchList(paths, parser) {
  for (const path of paths) {
    try {
      const { doc } = await getPage(abs(path));
      const items = parser(doc, BASE_URL);
      if (items.length) return items;
    } catch (_) {}
  }
  return [];
}

/* ---------- Paginación ---------- */
const PAGE_IDX = [/([?&]page=)(\d+)/, /(\/page\/)(\d+)(\/?)/, /(\/)(\d+)(\/?)(?:[?#].*)?$/];

function derivePage(href, t, p) {
  for (const re of PAGE_IDX) {
    const m = href.match(re);
    if (!m) continue;
    const offset = parseInt(m[2], 10) - t;
    if (offset < -1 || offset > 1) continue;
    const idx = p + offset;
    if (idx < 0) continue;
    return href.replace(re, (_all, a, _n, c) => a + idx + (typeof c === 'string' ? c : ''));
  }
  return '';
}

function pageCandidates(doc1, url1, p) {
  const out = [];
  const push = (u) => { if (u && !out.includes(u)) out.push(u); };
  const links = Array.from(doc1.querySelectorAll('.pagination a[href], [class*="pagin"] a[href], nav a[href], a[rel="next"]'));
  const numeric = links
    .map(a => ({ t: /^\d+$/.test(text(a)) ? parseInt(text(a), 10) : 0, href: abs(a.getAttribute('href'), url1) }))
    .filter(x => x.t > 0 && x.href);
  const exact = numeric.find(x => x.t === p);
  if (exact) push(exact.href);
  if (p === 2) {
    const next = doc1.querySelector('a[rel="next"], link[rel="next"], a.next, .next a, a[aria-label*="iguiente"], a[aria-label*="ext"]');
    if (next) push(abs(next.getAttribute('href'), url1));
  }
  for (const x of numeric) push(derivePage(x.href, x.t, p));
  // La web de Explorar pagina con ?page=N sobre la misma URL de filtros
  try {
    const u = new URL(url1);
    u.searchParams.set('page', String(p));
    push(u.href);
  } catch (_) {}
  return out;
}

function parseAny(doc, base) {
  let items = parseEpisodeCardsAsSeries(doc, base);
  if (items.length) return items;
  const out = [], seen = new Set();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/serie/"], a[href*="/ver/"]'))) {
    const href = attr(a, ['href']);
    if (!href) continue;
    let url = abs(href, base);
    if (/\/ver\//i.test(url)) url = seriesUrlFromEpisode(url) || url;
    if (!url || !/\/serie\//i.test(url) || seen.has(url)) continue;
    const title = seriesTitleFrom(text(a) || attr(a, ['title']) || '');
    if (!title) continue;
    seen.add(url);
    out.push({ title, url, cover: imageOf(a.closest('a, div, li') || a, base) });
  }
  return out;
}

async function listPage(url1, p) {
  const { doc: doc1 } = await getPage(url1);
  const list1 = parseAny(doc1, url1);
  if (p <= 1) return list1;
  const firstSet = new Set(list1.map(x => x.url));
  for (const target of pageCandidates(doc1, url1, p)) {
    if (target === url1) continue;
    try {
      const { doc } = await getPage(target);
      const list = parseAny(doc, target);
      if (!list.length) continue;
      if (list.every(x => firstSet.has(x.url))) continue;
      return list;
    } catch (e) {
      api.log('VeoHentai: página ' + p + ' falló en ' + target + ' -> ' + ((e && e.message) || e));
    }
  }
  return [];
}

async function pagedList(paths, p) {
  for (const path of paths) {
    try {
      const list = await listPage(abs(path), p);
      if (list.length) return list;
    } catch (e) {
      api.log('VeoHentai: ' + path + ' -> ' + ((e && e.message) || e));
    }
  }
  return [];
}

// Construye la URL de /explorar con los filtros elegidos
function explorarUrl(filters, page) {
  const f = filters && typeof filters === 'object' ? filters : {};
  const params = [];
  const genre = firstVal(f.genre);
  const order = firstVal(f.order);
  const year = firstVal(f.year);
  const studio = firstVal(f.studio);
  // En la web no se combinan género y estudio: el estudio tiene prioridad
  if (studio) params.push(`estudio=${encodeURIComponent(studio)}`);
  else if (genre) params.push(`genero=${encodeURIComponent(genre)}`);
  if (order && order !== 'recientes') params.push(`orden=${encodeURIComponent(order)}`);
  if (year) params.push(`anio=${encodeURIComponent(year)}`);
  if (page > 1) params.push(`page=${page}`);
  return `/explorar${params.length ? '?' + params.join('&') : ''}`;
}

/* ---------- EPISODIOS POR AJAX / SCRIPTS ---------- */
function findAjaxEndpoints(html, pageUrl) {
  const found = [];
  const re = /["'`]((?:https?:\/\/[^"'`]+)?\/(?:wp-admin\/admin-ajax\.php|ajax\/[^"'`]*|wp-json\/[^"'`]*))["'`]/gi;
  let m;
  while ((m = re.exec(html || ''))) {
    let full = '';
    try { full = abs(m[1], pageUrl); } catch (_) { continue; }
    if (full && !found.includes(full)) found.push(full);
    if (found.length >= 4) break;
  }
  return found;
}

function findSerieId(html) {
  const m = String(html || '').match(/(?:post|serie|anime)[_-]?id["']?\s*[:=]\s*["']?(\d+)/i)
    || String(html || '').match(/data-(?:id|post)=["'](\d+)["']/i);
  return m ? m[1] : '';
}

async function episodesFromAjax(html, pageUrl) {
  const byNum = new Map();
  const id = findSerieId(html);
  const endpoints = findAjaxEndpoints(html, pageUrl);
  for (const ep of endpoints) {
    const tries = id
      ? [`${ep}${ep.includes('?') ? '&' : '?'}action=get_episodes&id=${id}`, `${ep}${ep.includes('?') ? '&' : '?'}post_id=${id}`]
      : [ep];
    for (const u of tries) {
      try {
        const txt = await rawText(u, { headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: '*/*' } });
        const frag = new DOMParser().parseFromString(
          txt.trim().startsWith('{') || txt.trim().startsWith('[') ? (JSON.parse(txt).data || JSON.parse(txt).html || '') : txt,
          'text/html'
        );
        for (const e of parseEpisodes(frag, pageUrl)) if (!byNum.has(e.number)) byNum.set(e.number, e);
        if (byNum.size) return byNum;
      } catch (_) {}
    }
  }
  return byNum;
}

function declaredEpisodeCount(doc, html) {
  let best = 0;
  const take = (v) => { const n = Number(v); if (Number.isFinite(n) && n > best && n <= 2000) best = n; };
  const body = doc.body ? (doc.body.textContent || '').replace(/\s+/g, ' ') : '';
  let m = body.match(/(?:Episodios|Cap[ií]tulos)\s*:?\s*(\d{1,4})\b/i);
  if (m) take(m[1]);
  m = String(html || '').match(/"numberOfEpisodes"\s*:\s*"?(\d{1,4})/i);
  if (m) take(m[1]);
  return best;
}

return {
  id: 'veohentai',
  name: 'VeoHentai',
  version: 4,
  filters: FILTERS,

  // Géneros y estudios leídos de la web: si añade más, aparecen solos
  async getFilters() {
    if (liveFilters && Date.now() - liveFiltersAt < 30 * 60 * 1000) return liveFilters;
    let genres = GENRES, studios = STUDIOS;
    try {
      const { doc } = await getPage(abs('/generos'), 30 * 60 * 1000);
      const g = [];
      const seen = new Set();
      for (const a of Array.from(doc.querySelectorAll('a[href*="/genero/"], a[href*="genero="]'))) {
        if (a.closest('footer')) continue;
        let href = attr(a, ['href']);
        let slug = '';
        const m = href.match(/\/genero\/([^/?#]+)/i) || href.match(/genero=([^&]+)/i);
        if (m) slug = decodeURIComponent(m[1]);
        const t = text(a).replace(/\s*\d+\s*episodios?\s*$/i, '').replace(/\d+$/, '').trim();
        if (!slug || !t || t.length > 30 || seen.has(slug)) continue;
        seen.add(slug);
        g.push({ v: slug, t });
      }
      if (g.length >= 20) genres = g.sort((a, b) => a.t.localeCompare(b.t, 'es'));
    } catch (_) {}
    try {
      const { doc } = await getPage(abs('/estudios'), 30 * 60 * 1000);
      const s = [];
      const seen = new Set();
      for (const a of Array.from(doc.querySelectorAll('a[href*="/estudio/"], a[href*="estudio="]'))) {
        if (a.closest('footer')) continue;
        let href = attr(a, ['href']);
        let slug = '';
        const m = href.match(/\/estudio\/([^/?#]+)/i) || href.match(/estudio=([^&]+)/i);
        if (m) slug = decodeURIComponent(m[1]);
        const t = text(a).replace(/\s*\d+\s*episodios?\s*$/i, '').replace(/\d+$/, '').trim();
        if (!slug || !t || seen.has(slug)) continue;
        seen.add(slug);
        s.push({ v: slug, t });
      }
      if (s.length >= 10) studios = s.slice(0, 60);
    } catch (_) {}

    liveFilters = buildFilters(genres, studios, new Date().getFullYear());
    liveFiltersAt = Date.now();
    return liveFilters;
  },

  async home(page = 1, filters = {}) {
    if (filters && typeof filters === 'object' && Object.values(filters).some(Boolean)) return [];
    const p = Math.max(1, Number(page || 1));
    if (p <= 1) {
      const recent = await fetchList(['/', '/explorar', '/explorar?orden=vistos'], parseEpisodeCardsAsSeries);
      if (recent.length) return recent;
      return fetchList(['/directorio-hentai/', '/directorio-hentai/?view=grid'], parseDirectory);
    }
    return pagedList(['/explorar'], p);
  },

  async search(query = '', page = 1, filters = {}) {
    const q = String(query || '').trim();
    const p = Math.max(1, Number(page || 1));
    const f = filters && typeof filters === 'object' ? filters : {};
    const hasFilter = firstVal(f.genre) || firstVal(f.order) || firstVal(f.year) || firstVal(f.studio);

    // Filtros (género, orden, año, estudio): pantalla Explorar con parámetros
    if (hasFilter && !q) {
      return pagedList([explorarUrl(f, p)], p);
    }

    // Texto: buscador de la web
    if (q) {
      const enc = encodeURIComponent(q);
      return pagedList([`/buscar/?q=${enc}`, `/explorar?q=${enc}`], p);
    }

    return this.home(p, f);
  },

  async details(url) {
    let pageUrl = abs(url);
    const slugHint = /\/ver\//i.test(pageUrl) ? serieSlugFromEpisode(pageUrl) : '';
    if (/\/ver\//i.test(pageUrl)) {
      const serie = seriesUrlFromEpisode(pageUrl);
      if (serie) pageUrl = serie;
    }

    const { doc, html } = await getPage(pageUrl);

    const title = firstText(doc, ['h1', '.entry-title', 'main h1']) || 'VeoHentai';
    const coverEl = doc.querySelector('meta[property="og:image"]');
    const coverRaw = attr(coverEl, ['content'])
      || attr(doc.querySelector('.poster img, [class*="poster"] img, main img, img'), ['data-src', 'src']);
    const description = firstText(doc, ['.description', '.synopsis', '.summary', '[class*="synopsis"]', '[class*="description"]', 'article p', 'main p']);

    const info = doc.querySelector('.entry-content, article, main, .single, [class*="single"]') || doc.body || doc.documentElement;
    let genreEls = Array.from(info.querySelectorAll('a[href*="/genero/"], a[href*="genero="]'));
    if (genreEls.length === 0) {
      genreEls = Array.from(doc.querySelectorAll('a[href*="/genero/"], a[href*="genero="]'))
        .filter((el) => !el.closest('header, nav, footer, .header, .footer, .menu, .navbar'));
    }
    const genres = genreEls.map(el => text(el).replace(/\s*\d+\s*episodios?\s*$/i, '').replace(/\d+$/, '').trim()).filter(g => g && g.length > 1 && g.length <= 30);

    const infoText = (info.textContent || '').replace(/\s+/g, ' ');
    const ym = infoText.match(/(?:Emitido|Estreno|Fecha|Año|Lanzamiento)[^0-9]{0,30}(19\d{2}|20\d{2})/i) || infoText.match(/\b(19\d{2}|20\d{2})\b/);

    const byNum = new Map();
    for (const e of parseEpisodes(doc, pageUrl)) byNum.set(e.number, e);

    if (html) {
      const re = /href=["']([^"']*\/ver\/[^"']+)["']/gi;
      let m;
      while ((m = re.exec(html))) {
        const u = abs(m[1], pageUrl);
        const n = numberFrom(u);
        if (n && u && !byNum.has(n)) byNum.set(n, { number: n, title: `Episodio ${n}`, url: u });
      }
    }

    if (html) {
      try {
        const ajax = await episodesFromAjax(html, pageUrl);
        ajax.forEach((e, n) => { if (!byNum.has(n)) byNum.set(n, e); });
      } catch (_) {}
    }

    const declared = declaredEpisodeCount(doc, html);
    const maxFound = byNum.size ? Math.max(...byNum.keys()) : 0;
    const slug =
      slugHint ||
      (byNum.size ? serieSlugFromEpisode([...byNum.values()][0].url) : '') ||
      (() => { try { return new URL(pageUrl).pathname.match(/\/serie\/([^/]+)/)?.[1] || ''; } catch (_) { return ''; } })();
    const target = Math.max(declared, maxFound);
    if (slug && target > byNum.size) {
      for (let n = 1; n <= Math.min(target, 2000); n++) {
        if (!byNum.has(n)) byNum.set(n, { number: n, title: `Episodio ${n}`, url: abs(`/ver/${slug}-episodio-${n}/`) });
      }
    }

    let episodes = Array.from(byNum.values()).sort((a, b) => a.number - b.number);
    if (!episodes.length && /\/ver\//i.test(url)) {
      const n = numberFrom(url) || 1;
      episodes = [{ number: n, title: `Episodio ${n}`, url: abs(url) }];
    }

    return {
      title,
      cover: coverRaw ? abs(coverRaw, pageUrl) : '',
      description: description || '',
      genres: [...new Set(genres)],
      year: ym ? Number(ym[1]) : undefined,
      episodes
    };
  },

  async videos(episodeUrl) {
    const pageUrl = abs(episodeUrl);
    const html = await rawText(pageUrl).catch(() => '');
    const doc = new DOMParser().parseFromString(html || '', 'text/html');
    const results = [];
    const seen = new Set();

    const add = (raw, labelHint = '') => {
      const url = decodeCandidate(raw, pageUrl);
      if (!url) return;
      const clean = url.replace(/\/$/, '').split('?')[0];
      if (seen.has(url) || seen.has(clean)) return;
      if (clean === pageUrl.replace(/\/$/, '').split('?')[0]) return;
      seen.add(url); seen.add(clean);
      const info = classifyServer(url, labelHint);
      results.push({ label: info.label, url, type: info.type, _prio: info.prio });
    };

    for (const el of Array.from(doc.querySelectorAll('iframe, video, video source, source'))) {
      add(attr(el, ['src', 'data-src', 'data-lazy-src', 'data-url']), attr(el, ['title', 'data-server', 'data-name', 'label']) || text(el));
    }

    for (const el of Array.from(doc.querySelectorAll('[data-src],[data-url],[data-embed],[data-player],[data-video],[data-iframe],[data-file]'))) {
      add(attr(el, ['data-src', 'data-url', 'data-embed', 'data-player', 'data-video', 'data-iframe', 'data-file']), attr(el, ['data-server', 'data-name', 'title']) || text(el));
    }

    for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
      const href = attr(a, ['href']);
      if (href && /hentaiplayer|mega\.nz|mp4upload|streamwish|filemoon|streamtape|dood|ok\.ru|embed|player|\/e\/|\/v\//i.test(href)) {
        add(href, text(a) || 'Servidor');
      }
    }

    const unescaped = String(html || '').replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/\\"/g, '"');
    for (const u of unescaped.match(/https?:[^\s"'<>`\\]+/gi) || []) {
      if (/hentaiplayer|\.m3u8|\.mp4|\/embed\/|\/player\/|\/v\/|\/e\/|mp4upload|streamwish|filemoon|streamtape|dood|ok\.ru|mega\.nz/i.test(u)) add(u, '');
    }

    results.sort((a, b) => (a._prio ?? 99) - (b._prio ?? 99));
    const hasBetter = results.some(r => (r._prio ?? 99) < 30);
    const filtered = hasBetter ? results.filter(r => (r._prio ?? 99) < 30) : results;
    return filtered.map(({ label, url, type }) => ({ label, url, type }));
  }
};
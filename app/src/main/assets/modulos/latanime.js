// LatAnime - v5
// Cola anti-rate-limit + reintentos + caché; URLs de episodio reales (/ver/slug-episodio-N);
// tarjetas de episodio -> serie; latest(); ficha acotada; servidores ordenados por prioridad.
const BASE_URL = 'https://latanime.org';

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

/* ---------- FILTROS (los de la web: /genero/<slug>?p=2 y /emision?p=2) ---------- */
const slugify = (s) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, '-');

// Géneros tal como los lista la web en el Directorio. Si alguno no devuelve resultados, corrige su slug aquí.
const GENRE_NAMES = [
  'Acción', 'Aventura', 'Carreras', 'Ciencia Ficción', 'Comedia', 'Cyberpunk', 'Deportes', 'Drama', 'Ecchi',
  'Escolares', 'Fantasía', 'Gore', 'Harem', 'Horror', 'Josei', 'Lucha', 'Magia', 'Mecha', 'Militar',
  'Misterio', 'Música', 'Parodias', 'Psicológico', 'Recuerdos de la vida', 'Seinen', 'Shojo', 'Shonen',
  'Sobrenatural', 'Vampiros', 'Yaoi', 'Yuri', 'Latino', 'Espacial', 'Histórico', 'Samurai', 'Artes Marciales',
  'Demonios', 'Romance', 'Dementia', 'Policía', 'Castellano', 'Historia paralela', 'Aenime', 'Donghua',
  'Blu-ray', 'Monogatari', 'Suspenso', 'Isekai'
];

const FILTERS = [
  { id: 'genre', label: 'Género', multi: false, options: GENRE_NAMES.map((n) => ({ v: slugify(n), t: n })) },
  { id: 'status', label: 'Estado', multi: false, options: [{ v: 'emision', t: 'En emisión' }] }
];

const normText = (s) =>
  String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const isNotFound = (e) => !!e && (e.status === 404 || /\b404\b/.test(String(e.message || '')));

function isStaticAsset(url) {
  return /\.(css|js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|map)(\?|$)/i.test(url);
}

function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./i, ''); } catch (_) { return ''; }
}
const SITE_HOST = hostOf(BASE_URL);

function detectSourceType(url, hintLabel = '') {
  const combined = `${url} ${hintLabel}`;
  if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
  if (/\.mp4(\?|$)/i.test(url)) return 'mp4';
  if (/(mega\.nz|drive\.google\.com|mediafire\.com|1fichier\.com)/i.test(combined)) return 'external';
  return 'embed';
}

const KNOWN_HOSTS = [
  [/uqload/i, 'Uqload'],
  [/streamwish|wishembed|hglink|swhoi|swdyu|iplayerhls|strwish|hlswish|awish/i, 'StreamWish'],
  [/vidhide|streamhide|guccihide|smoothpre|dhtpre|peytonepre|earnvids|ryderjet|filelions|vidhidepro/i, 'VidHide'],
  [/filemoon|moonplayer|kerapoxy|files\.im/i, 'Filemoon'],
  [/mp4upload/i, 'Mp4upload'],
  [/ok\.ru|okru|odnoklassniki/i, 'Okru'],
  [/yourupload/i, 'YourUpload'],
  [/streamtape|strtape|stape|shavetape/i, 'Streamtape'],
  [/dood|d0000|ds2play|ds2video|d-s\.io|do7go/i, 'Doodstream'],
  [/mixdrop|mxdrop/i, 'Mixdrop'],
  [/voe\.sx|voe-|\bvoe\b/i, 'VOE'],
  [/wolfstream/i, 'WolfStream'],
  [/netu|hqq|waaw/i, 'Netu'],
  [/mega\.nz/i, 'Mega'],
  [/mediafire/i, 'MediaFire'],
  [/drive\.google/i, 'Google Drive'],
  [/1fichier/i, '1fichier'],
  [/\.m3u8|\.mp4/i, 'Directo']
];

function knownHostName(url) {
  for (const [re, name] of KNOWN_HOSTS) if (re.test(url)) return name;
  return '';
}

// Orden de servidores: primero los que mejor reproduce la app. Cambia el orden según tus extractores.
const SERVER_RANK = [
  'StreamWish', 'VidHide', 'Filemoon', 'Mp4upload', 'Okru', 'YourUpload', 'Uqload',
  'Streamtape', 'Doodstream', 'Mixdrop', 'VOE', 'WolfStream'
];
function rankOf(item) {
  if (item.type === 'hls' || item.type === 'mp4') return -1;          // directo: reproducción nativa
  const host = knownHostName(item.url);
  const i = SERVER_RANK.indexOf(host);
  if (i >= 0) return i;
  if (host === 'Netu') return 30;                                     // casi nunca carga en apps
  if (item.type === 'external') return 40;                            // Mega, MediaFire, Drive, 1fichier
  return 20;                                                          // desconocido
}

function detectLang(text) {
  const s = String(text || '');
  if (/\blatino\b/i.test(s)) return 'Latino';
  if (/\bcastellano\b|\bespa[ñn]a\b/i.test(s)) return 'Castellano';
  if (/\bsub(?:titulado|s)?\b|\bjapon[eé]s\b/i.test(s)) return 'Sub';
  return '';
}

function tryDecode(raw) {
  let s = String(raw || '').trim();
  if (!s || /^(https?:)?\/\//i.test(s)) return s;
  if (/%[0-9A-F]{2}/i.test(s)) { try { s = decodeURIComponent(s); } catch (_) {} }
  if (/^[A-Za-z0-9+/_-]{12,}={0,2}$/.test(s)) {
    let b = s.replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    try { const d = atob(b).trim(); if (/^(https?:)?\/\//i.test(d) || d.startsWith('/')) return d; } catch (_) {}
  }
  return s;
}

// Enlaces tipo /reproductor?url=BASE64 -> la URL real del embed
function unwrapParam(full) {
  try {
    const u = new URL(full);
    for (const k of ['url', 'u', 'src', 'link', 'embed', 'video', 'id', 'data']) {
      const v = u.searchParams.get(k);
      if (!v) continue;
      const d = tryDecode(v);
      if (/^https?:\/\//i.test(d)) return d;
    }
  } catch (_) {}
  return full;
}

function cleanUrlCandidate(raw, baseUrl) {
  if (!raw) return '';
  let s = String(raw).trim();
  if (!s) return '';
  s = s.replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&').replace(/^["']+|["']+$/g, '').trim();
  s = tryDecode(s);
  if (!s || /^(javascript:|data:|blob:|#)/i.test(s)) return '';
  if (s.startsWith('//')) s = 'https:' + s;
  // Un token suelto (que no sea URL ni ruta) no es un servidor
  if (!/^https?:\/\//i.test(s) && !s.startsWith('/')) return '';
  try {
    let full = api.abs(s, baseUrl);
    if (!/^https?:\/\//i.test(full) || isStaticAsset(full)) return '';
    full = unwrapParam(full);
    if (!/^https?:\/\//i.test(full) || isStaticAsset(full)) return '';
    return full;
  } catch (_) {
    return '';
  }
}

function pickText(root, selectors) {
  for (const sel of selectors) {
    const el = root.querySelector(sel);
    if (el && el.textContent && el.textContent.trim()) return el.textContent.replace(/\s+/g, ' ').trim();
  }
  return '';
}

function pickAttr(root, selectors, attr) {
  for (const sel of selectors) {
    const el = root.querySelector(sel);
    const val = el ? el.getAttribute(attr) : '';
    if (val && val.trim()) return val.trim();
  }
  return '';
}

// Portada real: atributos "lazy" antes que src, sin logos ni marcadores de posición
function imgUrl(img, baseUrl) {
  if (!img) return '';
  const bad = (u) => !u || /^data:/i.test(u) || /(placeholder|blank|loading|lazy\.|noimage|no-image|default|logo|favicon|avatar)/i.test(u);
  const fromSet = (v) => String(v || '').trim().split(/\s+/)[0];
  const cand = ['data-src', 'data-lazy-src', 'data-original', 'data-lazy']
    .map((a) => img.getAttribute(a) || '')
    .concat([fromSet(img.getAttribute('data-srcset')), img.getAttribute('src') || '', fromSet(img.getAttribute('srcset'))]);
  const raw = cand.find((u) => !bad(u)) || '';
  try { return raw ? api.abs(raw, baseUrl) : ''; } catch (_) { return ''; }
}

/* ---------- URLs de episodio y de serie ---------- */
// /ver/<slug>-episodio-<n>  (también acepta -capitulo-, -ep- o solo -<n>)
function episodeInfo(url) {
  let path = '';
  try { path = new URL(url, BASE_URL).pathname.replace(/\/+$/, ''); } catch (_) { return null; }
  let m = path.match(/^\/ver\/(.+?)-(?:episodio|capitulo|cap|ep)-(\d+(?:\.\d+)?)$/i);
  if (!m) m = path.match(/^\/ver\/(.+)-(\d+(?:\.\d+)?)$/i);
  return m ? { slug: m[1], ep: m[2] } : null;
}

function seriesUrlFromEpisode(url) {
  const info = episodeInfo(url);
  return info ? api.abs(`/anime/${info.slug}`, BASE_URL) : '';
}

function isNavOrCategoryUrl(path) {
  const p = String(path || '').replace(/\/+$/, '') || '/';
  return (
    p === '/' ||
    /^\/(?:genero|generos|categoria|categorias|category|tag|emision|estrenos|directorio|animes|peliculas|ova|buscar|search|login|registro|cuenta|perfil|calendario|horario|contacto|dmca|terminos|privacidad|page)(?:\/|$)/i.test(p)
  );
}

function extractSubBadge(card, title) {
  const badges = Array.from(
    card.querySelectorAll('.badge, .type, .idioma, .audio, .quality, .calidad, .meta, .sub, span')
  )
    .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
    .filter((txt) => {
      if (!txt || txt === title || txt.length > 45) return false;
      return /(anime|pel[ií]cula|ova|latino|castellano|sub|hd|ep\.?\s*\d+|episodio\s*\d+|\d{4})/i.test(txt);
    });
  return badges.length > 0 ? [...new Set(badges)].join(' · ') : undefined;
}

function cleanTitle(t) {
  return String(t || '').replace(/\s+/g, ' ').trim()
    .replace(/^ver\s+/i, '')
    .replace(/\s*[-–:]?\s*(?:episodio|cap[ií]tulo|ep\.?)\s*\d+(?:\.\d+)?.*$/i, '')
    .replace(/\s+(?:online|sub español|latino)\s*$/i, '')
    .trim();
}

function parseCards(cards, baseUrl) {
  const seen = new Set();
  const items = [];

  for (const card of cards) {
    const link = card.matches('a')
      ? card
      : card.querySelector('a[href*="/anime/"], a[href*="/ver/"]') || card.querySelector('a[href]');
    const href = link ? (link.getAttribute('href') || '').trim() : '';
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    let absUrl = '';
    try { absUrl = api.abs(href, baseUrl); } catch (_) { continue; }
    if (hostOf(absUrl) !== SITE_HOST) continue;

    let path = '';
    try { path = new URL(absUrl).pathname; } catch (_) { continue; }
    if (isNavOrCategoryUrl(path)) continue;

    // Tarjeta de episodio (/ver/...): se abre la serie y se indica el episodio
    let sub = '';
    if (/^\/ver\//i.test(path)) {
      const info = episodeInfo(absUrl);
      if (!info) continue;
      absUrl = api.abs(`/anime/${info.slug}`, BASE_URL);
      sub = 'Episodio ' + info.ep;
    } else if (!/^\/anime\/[^/]+/i.test(path)) {
      continue;
    }
    if (seen.has(absUrl)) continue;

    const img = card.querySelector('img') || link.querySelector('img');
    const title = cleanTitle(
      card.querySelector('h2, h3, h4, h5, .title, .entry-title, .name')?.textContent ||
      img?.getAttribute('alt') ||
      link?.getAttribute('title') ||
      link?.textContent ||
      ''
    );
    if (!title || title.length < 2 || /^cargando/i.test(title)) continue;

    seen.add(absUrl);
    items.push({
      title,
      cover: imgUrl(img, baseUrl),
      url: absUrl,
      sub: sub || extractSubBadge(card, title)
    });
  }
  return items;
}

// Prueba todos los selectores y se queda con el que da MÁS tarjetas
function parseList(doc, baseUrl) {
  const selectors = ['article', '.anime-card', '.item', '.post', '.grid article', '.grid .item', '.card'];
  let best = [];
  for (const sel of selectors) {
    const found = Array.from(doc.querySelectorAll(sel));
    if (!found.length) continue;
    const items = parseCards(found, baseUrl);
    if (items.length > best.length) best = items;
  }
  if (best.length < 3) {
    const anchors = Array.from(doc.querySelectorAll('a[href*="/anime/"], a[href*="/ver/"]'))
      .filter((a) => !a.closest('header, nav, footer, .menu, .navbar'));
    const cards = anchors.map((a) => a.closest('article, li, .item, .card, .post') || a);
    const items = parseCards(cards, baseUrl);
    if (items.length > best.length) best = items;
  }
  return best;
}

// Fin de páginas: si la página N empieza igual que la 1, la web está repitiendo
const firstSeen = new Map();

async function listing(key, urls, page) {
  let lastErr = null;
  for (const u of urls) {
    try {
      const { doc } = await getPage(u);
      const list = parseList(doc, u);
      if (!list.length) continue;
      if (page <= 1) firstSeen.set(key, list[0].url);
      else if (firstSeen.get(key) === list[0].url) return [];
      return list;
    } catch (e) {
      if (page > 1 && isNotFound(e)) return [];
      lastErr = e;
    }
  }
  if (lastErr && page <= 1) throw new Error(`No se pudo cargar (${lastErr.message || lastErr})`);
  return [];
}

/* ---------- EPISODIOS ---------- */
function extractEpisodes(doc, htmlText, pageUrl) {
  const byNum = new Map();
  const cleanBase = pageUrl.replace(/\/+$/, '');
  const slugMatch = cleanBase.match(/\/anime\/([^/?#]+)/i);
  const slug = slugMatch ? slugMatch[1] : '';

  const add = (number, title, epUrl) => {
    const num = Number(number);
    if (!Number.isFinite(num) || num < 0 || !epUrl) return; // el episodio 0 existe en algunas series
    if (byNum.has(num)) return;
    const t = String(title || '').replace(/\s+/g, ' ').trim();
    byNum.set(num, {
      number: num,
      title: t && t.length <= 60 && /\d/.test(t) ? t : `Episodio ${num}`,
      url: epUrl
    });
  };

  // 1. Enlaces /ver/<slug>-episodio-N de ESTA serie
  for (const a of Array.from(doc.querySelectorAll('a[href*="/ver/"]'))) {
    if (a.closest('header, nav, footer, aside, .sidebar, .menu')) continue;
    let abs = '';
    try { abs = api.abs(a.getAttribute('href') || '', pageUrl); } catch (_) { continue; }
    const info = episodeInfo(abs);
    if (!info) continue;
    if (slug && info.slug !== slug) continue; // episodios de otras series (barras laterales)
    add(info.ep, (a.textContent || a.getAttribute('title') || ''), abs);
  }

  // 2. Atributos data-*
  for (const el of Array.from(doc.querySelectorAll('[data-episode], [data-ep], [data-cap], [data-href], [data-url]'))) {
    const hrefAttr = el.getAttribute('data-href') || el.getAttribute('data-url') || '';
    if (!hrefAttr) continue;
    let abs = '';
    try { abs = api.abs(hrefAttr, pageUrl); } catch (_) { continue; }
    const info = episodeInfo(abs);
    if (info && (!slug || info.slug === slug)) add(info.ep, el.textContent, abs);
  }

  // 3. URLs /ver/ dentro de scripts o JSON
  if (byNum.size === 0 && htmlText) {
    const unescaped = htmlText.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    for (const u of unescaped.match(/https?:\/\/[^\s"'<>]+\/ver\/[^\s"'<>]+/gi) || []) {
      const info = episodeInfo(u);
      if (info && (!slug || info.slug === slug)) add(info.ep, '', u.replace(/[),.;]+$/, ''));
    }
  }

  // 4. Huecos: se rellenan con el MISMO formato que los enlaces reales (o /ver/<slug>-episodio-N)
  let template = '';
  const anyReal = byNum.size ? [...byNum.values()][0].url : '';
  if (anyReal) template = anyReal.replace(/\/+$/, '').replace(/(\d+(?:\.\d+)?)$/, '{n}');
  else if (slug) template = `${BASE_URL}/ver/${slug}-episodio-{n}`;

  const ints = [...byNum.keys()].filter(Number.isInteger);
  let maxNum = ints.length ? Math.max(...ints) : 0;

  // Sin enlaces: se usa el total que declare la ficha ("Episodios: 24")
  if (maxNum === 0 && template) {
    const body = (doc.querySelector('main, article, .container') || doc.body || doc.documentElement).textContent || '';
    const m = body.replace(/\s+/g, ' ').match(/(?:episodios|cap[ií]tulos)\s*:?\s*(\d{1,4})\b/i);
    if (m) maxNum = Math.min(Number(m[1]), 2000);
  }
  if (template && maxNum > 0) {
    for (let n = 1; n <= maxNum; n++) {
      if (!byNum.has(n)) byNum.set(n, { number: n, title: `Episodio ${n}`, url: template.replace('{n}', String(n)) });
    }
  }

  // 5. Si se abrió directamente un episodio
  if (byNum.size === 0 && /\/ver\//i.test(pageUrl)) {
    const info = episodeInfo(pageUrl);
    const n = info ? Number(info.ep) : 1;
    byNum.set(n, { number: n, title: `Episodio ${n}`, url: pageUrl });
  }

  return [...byNum.values()].sort((a, b) => a.number - b.number);
}

return {
  id: 'latanime',
  name: 'LatAnime',
  version: 5,
  baseUrl: BASE_URL,

  filters: FILTERS,

  async home(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    // El Directorio pagina con /animes?p=N
    const urls = p > 1
      ? [api.abs(`/animes?p=${p}`, BASE_URL), api.abs(`/animes/page/${p}/`, BASE_URL)]
      : [api.abs('/animes', BASE_URL), api.abs('/', BASE_URL)];
    return listing('home', urls, p);
  },

  // Episodios recién publicados (portada). "Cargar más" sigue con el directorio.
  async latest(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    if (p > 1) return this.home(p - 1 || 1);
    try {
      const { doc } = await getPage(api.abs('/', BASE_URL));
      const out = [];
      const seen = new Set();
      for (const a of Array.from(doc.querySelectorAll('a[href*="/ver/"]'))) {
        if (a.closest('header, nav, footer, .menu, .navbar')) continue;
        let epUrl = '';
        try { epUrl = api.abs(a.getAttribute('href') || '', BASE_URL); } catch (_) { continue; }
        const info = episodeInfo(epUrl);
        if (!info || seen.has(info.slug)) continue;

        // Tarjeta: sube mientras el contenedor no incluya episodios de otra serie
        let box = a;
        for (let i = 0; i < 4 && box.parentElement; i++) {
          const parent = box.parentElement;
          const others = Array.from(parent.querySelectorAll('a[href*="/ver/"]'))
            .map((x) => episodeInfo(api.abs(x.getAttribute('href') || '', BASE_URL)))
            .filter((x) => x && x.slug !== info.slug);
          if (others.length) break;
          box = parent;
        }
        const img = box.querySelector('img');
        let title = cleanTitle(
          box.querySelector('h2, h3, h4, h5, .title, .name')?.textContent ||
          img?.getAttribute('alt') || a.getAttribute('title') || a.textContent || ''
        );
        if (!title) title = info.slug.replace(/-/g, ' ');

        seen.add(info.slug);
        out.push({
          title,
          cover: imgUrl(img, BASE_URL),
          url: api.abs(`/anime/${info.slug}`, BASE_URL),
          note: 'Episodio ' + info.ep,
          sub: 'Episodio ' + info.ep,
          epUrl
        });
      }
      if (out.length) return out;
    } catch (e) {
      try { api.log('LatAnime latest: ' + ((e && e.message) || e)); } catch (_) {}
    }
    return this.home(1);
  },

  async search(query, page = 1, filters = {}) {
    const text = (query || '').trim();
    const p = Math.max(1, Number(page) || 1);
    const pick = (id) => {
      const sel = filters && filters[id];
      return Array.isArray(sel) ? sel[0] : sel;
    };
    const genre = pick('genre');
    const status = pick('status');

    // Filtros -> /genero/<slug>?p=N  o  /emision?p=N
    if (genre || status) {
      const path = genre ? `/genero/${encodeURIComponent(genre)}` : '/emision';
      let list = [];
      try {
        list = await listing(`f:${path}`, [api.abs(`${path}?p=${p}`, BASE_URL), api.abs(`${path}/page/${p}/`, BASE_URL)], p);
      } catch (e) {
        if (p === 1) throw e;
        return [];
      }
      if (text) {
        const needle = normText(text);
        list = list.filter((it) => normText(it.title).includes(needle));
      }
      return list;
    }

    if (!text) return this.home(p);

    const q = encodeURIComponent(text);
    const urls = [
      api.abs(`/buscar?q=${q}&p=${p}`, BASE_URL),
      api.abs(`/buscar?q=${q}&page=${p}`, BASE_URL),
      api.abs(`/animes?q=${q}&p=${p}`, BASE_URL),
      api.abs(`/?s=${q}&paged=${p}`, BASE_URL)
    ];
    try {
      return await listing(`q:${text}`, urls, p);
    } catch (_) {
      return []; // una búsqueda sin resultados no es un error
    }
  },

  async details(url) {
    let absUrl = api.abs(url, BASE_URL);
    if (/\/ver\//i.test(absUrl)) absUrl = seriesUrlFromEpisode(absUrl) || absUrl;

    const { html: htmlText, doc } = await getPage(absUrl);

    const title = cleanTitle(
      pickText(doc, ['h1', '.entry-title', 'header h1', 'main h1']) ||
      pickAttr(doc, ['meta[property="og:title"]'], 'content')
    );

    // Portada: imágenes de póster (con atributos lazy) y, si no, og:image
    let cover = '';
    for (const sel of ['.poster img', '.cover img', '[class*="poster"] img', '[class*="ficha"] img', '[class*="serie"] img', 'article img', 'main img']) {
      for (const img of Array.from(doc.querySelectorAll(sel)).slice(0, 6)) {
        if (img.closest('header, nav, footer, .menu, .navbar')) continue;
        cover = imgUrl(img, absUrl);
        if (cover) break;
      }
      if (cover) break;
    }
    if (!cover) {
      const og = pickAttr(doc, ['meta[property="og:image"]'], 'content');
      if (og) { try { cover = api.abs(og, absUrl); } catch (_) {} }
    }

    const bannerRaw = pickAttr(doc, ['.banner img', '.backdrop img', '.bg img'], 'src');
    const banner = bannerRaw ? api.abs(bannerRaw, absUrl) : undefined;

    // Bloque de la ficha: año, estado y géneros se leen solo de aquí
    const info =
      doc.querySelector('.anime-info, .ficha, [class*="ficha"], main, article, .container') ||
      doc.body || doc.documentElement;
    const infoText = (info.textContent || '').replace(/\s+/g, ' ');

    const description =
      pickText(info, ['.synopsis', '.sinopsis', '.description', '[class*="sinopsis"]', '[class*="synopsis"]', '[class*="description"]', '.entry-content p', 'p']) ||
      pickAttr(doc, ['meta[name="description"]', 'meta[property="og:description"]'], 'content');

    const GENRE_SEL = 'a[href*="/genero/"], a[href*="/generos/"], a[href*="/genre/"], a[href*="genre="], .genres a, .tags a';
    let genreEls = Array.from(info.querySelectorAll(GENRE_SEL))
      .filter((el) => !el.closest('header, nav, footer, .menu, .navbar, .dropdown-menu, aside'));
    if (genreEls.length > 25) genreEls = []; // eso es el menú del directorio, no la ficha
    const genres = genreEls.map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim()).filter((g) => g && g.length <= 30);

    const yearMatch =
      infoText.match(/(?:Emitido|Estreno|Fecha|Año|Aired)[^0-9]{0,30}(19\d\d|20\d\d)/i) ||
      infoText.match(/\b(19\d\d|20\d\d)\b/);
    const year = yearMatch ? Number(yearMatch[1]) : undefined;

    let status;
    if (/en emisi[oó]n/i.test(infoText)) status = 'En emisión';
    else if (/finalizado|completado|concluido/i.test(infoText)) status = 'Finalizado';
    else if (/pr[oó]ximamente|por estrenar/i.test(infoText)) status = 'Próximamente';

    const episodes = extractEpisodes(doc, htmlText, absUrl);
    try { api.log(`LatAnime ${absUrl}: episodios=${episodes.length} estado=${status || '-'}`); } catch (_) {}

    return {
      url: absUrl,
      title,
      cover,
      banner,
      description,
      genres: [...new Set(genres)],
      year,
      status,
      episodes
    };
  },

  async videos(episodeUrl, ctx) {
    const absUrl = api.abs(episodeUrl, BASE_URL);
    const html = await rawText(absUrl); // una sola descarga y sin caché: los enlaces caducan
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const candidates = [];
    const seen = new Set();

    const add = (rawUrl, hintLabel = '', forceType = '') => {
      const full = cleanUrlCandidate(rawUrl, absUrl);
      if (!full || seen.has(full)) return;
      if (full.replace(/\/+$/, '') === absUrl.replace(/\/+$/, '')) return;
      seen.add(full);

      let hint = String(hintLabel || '').replace(/\s+/g, ' ').trim();
      const lang = detectLang(hint);
      if (hint.length > 28) hint = '';
      const label = (knownHostName(full) || hint || hostOf(full) || `Servidor ${candidates.length + 1}`).trim();
      const type = forceType || detectSourceType(full, label);
      candidates.push({ label, url: full, type, lang, referer: BASE_URL + '/' });
    };

    // 1. Iframes
    doc.querySelectorAll('iframe').forEach((iframe) => {
      const src = iframe.getAttribute('src') || iframe.getAttribute('data-src') || iframe.getAttribute('data-lazy-src') || '';
      const label = iframe.getAttribute('data-server') || iframe.getAttribute('data-label') || iframe.getAttribute('title') || '';
      add(src, label, 'embed');
    });

    // 2. Video / Source
    doc.querySelectorAll('video, video source').forEach((el) => {
      add(el.getAttribute('src') || el.getAttribute('data-src') || '', el.getAttribute('label') || '');
    });

    // 3. Atributos data-* (los botones de servidor suelen traer data-player en base64)
    const dataAttrs = ['data-player', 'data-src', 'data-url', 'data-embed', 'data-link', 'data-video', 'data-file', 'data-iframe'];
    doc.querySelectorAll('*').forEach((el) => {
      if (el.tagName === 'IMG' || el.tagName === 'SCRIPT' || el.tagName === 'LINK') return;
      for (const attr of dataAttrs) {
        const val = el.getAttribute(attr);
        if (!val) continue;
        const hint =
          el.getAttribute('data-server') ||
          el.getAttribute('data-name') ||
          el.getAttribute('title') ||
          (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40) ||
          '';
        add(val, hint);
      }
    });

    // 4. Enlaces directos y embeds dentro de scripts, y tokens base64 que decodifican a URL
    const unescaped = html.replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
    const mediaRegex =
      /https?:\/\/[^\s"'<>`\\)]+(?:\.m3u8|\.mp4|\/embed\/|\/e\/|\/player\/|\/v\/|\/watch\?|mega\.nz\/|drive\.google\.com\/|mediafire\.com\/|1fichier\.com\/)[^\s"'<>`\\)]*/gi;
    (unescaped.match(mediaRegex) || []).forEach((u) => add(u, ''));

    for (const token of (unescaped.match(/["']([A-Za-z0-9+/=]{32,})["']/g) || []).slice(0, 60)) {
      add(token.slice(1, -1), ''); // cleanUrlCandidate descarta lo que no sea una URL
    }

    // 5. Páginas intermedias del propio sitio (/reproductor, /embed...): se abren y se saca el iframe real
    const wrappers = candidates.filter((c) => {
      try {
        const u = new URL(c.url);
        return hostOf(c.url) === SITE_HOST && /reproduc|embed|player|video/i.test(u.pathname);
      } catch (_) { return false; }
    }).slice(0, 8);
    for (const w of wrappers) {
      try {
        const wtxt = await rawText(w.url, { headers: { Referer: absUrl } });
        const wdoc = new DOMParser().parseFromString(wtxt, 'text/html');
        const before = candidates.length;
        wdoc.querySelectorAll('iframe[src], iframe[data-src], video source[src], video[src]').forEach((el) => {
          add(el.getAttribute('src') || el.getAttribute('data-src'), w.label, el.tagName === 'IFRAME' ? 'embed' : '');
        });
        const un = wtxt.replace(/\\\//g, '/').replace(/&amp;/g, '&');
        (un.match(mediaRegex) || []).forEach((u) => add(u, w.label));
        if (candidates.length > before) w._expanded = true;
      } catch (_) {}
    }

    // Ruido: redes sociales, la propia web y los envoltorios ya expandidos
    const isNoise = (c) => {
      try {
        const u = new URL(c.url);
        if (/facebook|twitter|instagram|t\.me|telegram|whatsapp|discord|google-analytics|googletagmanager|doubleclick|youtube\.com\/(?:channel|@)/i.test(u.hostname + u.pathname)) return true;
        if (c._expanded) return true;
        if (hostOf(c.url) === SITE_HOST && !/\.(m3u8|mp4)/i.test(u.pathname) && !/reproduc|embed|player/i.test(u.pathname)) return true;
      } catch (_) { return true; }
      return false;
    };
    const clean = candidates.filter((c) => !isNoise(c)).map(({ _expanded, ...r }) => r);

    // Uqload: la URL real del video está en el reproductor (sources: ["...mp4"]). Solo las 2 primeras copias.
    const extra = [];
    let uqTries = 0;
    for (const r of clean) {
      if (!/uqload/i.test(r.url) || r.type === 'mp4' || r.type === 'hls' || uqTries >= 2) continue;
      uqTries++;
      try {
        const pagina = await rawText(r.url, { headers: { Referer: BASE_URL + '/' } });
        const plano = pagina.replace(/\\\//g, '/');
        const m =
          plano.match(/sources\s*:\s*\[\s*["']([^"']+\.(?:mp4|m3u8)[^"']*)["']/i) ||
          plano.match(/(https?:\/\/[^"'\s<>)]+\.(?:mp4|m3u8)(?:\?[^"'\s<>)]*)?)/i);
        if (m && /^https?:\/\//i.test(m[1]) && !seen.has(m[1])) {
          seen.add(m[1]);
          const origen = new URL(r.url).origin + '/';
          extra.push({
            label: 'Uqload (directo)',
            url: m[1],
            type: /\.m3u8/i.test(m[1]) ? 'hls' : 'mp4',
            lang: r.lang,
            referer: origen,
            headers: { Referer: origen }
          });
        }
      } catch (_) {}
    }

    const all = extra.concat(clean);
    if (!all.length) throw new Error('No se encontraron servidores (¿Cloudflare o episodio sin video?)');

    // Orden por prioridad (estable) y nombres únicos: "StreamWish", "StreamWish 2"... + idioma
    const sorted = all.map((c, i) => ({ c, i })).sort((x, y) => rankOf(x.c) - rankOf(y.c) || x.i - y.i).map((x) => x.c);
    const counts = {};
    return sorted.map((r) => {
      counts[r.label] = (counts[r.label] || 0) + 1;
      let label = counts[r.label] > 1 ? `${r.label} ${counts[r.label]}` : r.label;
      if (r.lang && !label.includes(r.lang)) label += ` · ${r.lang}`;
      const out = { label, url: r.url, type: r.type, referer: r.referer };
      if (r.headers) out.headers = r.headers;
      if (r.lang) out.lang = r.lang;
      return out;
    });
  }
};
// MiraHentai - v4
// v4.2: una sola tarjeta por anime en "Últimos episodios" (los episodios salen dentro de la ficha).
// v4.1: "Últimos episodios" ya no usa el fotograma de la tarjeta; la portada sale del catálogo (/animes) o de la ficha del anime.
// filtros completos leídos de toda la web (géneros, estado, año, orden,
// idioma, tipo, estudio, letra), caché de portadas por ID de anime,
// respaldo reforzado para episodios en scripts, selectores de portada ampliados.
const BASE_URL = 'https://www.mirahentai.net';
const SITE_HOST = 'mirahentai.net';

/* ------------------------------------------------------------------ */
/*  RED: cola + reintentos + caché                                     */
/* ------------------------------------------------------------------ */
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

const cache = new Map();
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

/* ------------------------------------------------------------------ */
/*  FILTROS                                                            */
/* ------------------------------------------------------------------ */
const GENRE_NAMES = [
  'Acción', 'Ahegao', 'Anal', 'BBW', 'BDSM', 'Bondage', 'Casadas', 'Castellano', 'Comedia',
  'Demonios', 'Drama', 'Ecchi', 'Enfermeras', 'Escolar', 'Felación', 'Furry', 'Futanari',
  'Gals', 'Hardcore', 'Harem', 'Incesto', 'Jovencita', 'Juegos Sexuales', 'Latino', 'Maids',
  'Masturbación', 'Mil', 'Milfs', 'Monstruos', 'Netorare', 'Ninfomanía', 'NTR', 'Orgías',
  'Psicológico', 'Romance', 'Sin censura', 'Softcore', 'Succubus', 'Sumisión', 'Teacher',
  'Tentáculos', 'Terror', 'Tetonas', 'Tsundere', 'Vanilla', 'Vírgenes', 'Waifus', 'Yaoi', 'Yuri'
];
const GENRES = GENRE_NAMES.map((t, i) => ({ v: String(i + 1), t }));

const STATUS_OPTS = [
  { v: 'emision', t: 'En emisión' },
  { v: 'finalizado', t: 'Finalizado' },
  { v: 'estreno', t: 'Estreno' }
];

const ORDER_OPTS = [
  { v: 'created', t: 'Recientes' },
  { v: 'views', t: 'Más vistos' },
  { v: 'rating', t: 'Mejor valorados' },
  { v: 'name', t: 'A-Z' }
];

function yearOptions(min = 1990, max = new Date().getFullYear() + 1) {
  const out = [];
  for (let y = max; y >= min; y--) out.push({ v: String(y), t: String(y) });
  return out;
}

const FALLBACK_PARAM = { genre: 'genre[]', status: 'status', year: 'year', order: 'order' };
const FALLBACK_FILTERS = [
  { id: 'genre', label: 'Género', multi: false, options: GENRES },
  { id: 'status', label: 'Estado', multi: false, options: STATUS_OPTS },
  { id: 'year', label: 'Año', multi: false, options: yearOptions() },
  { id: 'order', label: 'Orden', multi: false, options: ORDER_OPTS }
];

let filterParam = Object.assign({}, FALLBACK_PARAM);
let liveFilters = null;
let liveFiltersAt = 0;

const NICE_LABEL = {
  genre: 'Género', genero: 'Género', generos: 'Género', genres: 'Género',
  status: 'Estado', estado: 'Estado', year: 'Año', anio: 'Año', ano: 'Año',
  order: 'Orden', orden: 'Orden', sort: 'Orden', type: 'Tipo', tipo: 'Tipo',
  category: 'Categoría', categoria: 'Categoría', letter: 'Letra', letra: 'Letra',
  studio: 'Estudio', estudio: 'Estudio', lang: 'Idioma', language: 'Idioma',
  idioma: 'Idioma', demography: 'Demografía', demografia: 'Demografía',
  censura: 'Censura', uncensored: 'Censura', quality: 'Calidad', calidad: 'Calidad'
};
const IGNORED_PARAMS = /^(?:page|paged|p|search|q|s|busqueda|query|_token|csrf|per_page|limit|offset|view|utf8)$/i;

function niceLabelFor(id, fallbackText) {
  if (NICE_LABEL[id]) return NICE_LABEL[id];
  const t = String(fallbackText || '').replace(/\s+/g, ' ').trim();
  if (t && t.length <= 24) return t;
  return id.charAt(0).toUpperCase() + id.slice(1);
}

function labelNear(el, doc) {
  const id = el.getAttribute('id');
  if (id) {
    const l = doc.querySelector(`label[for="${id}"]`);
    if (l && text(l)) return text(l);
  }
  const parentLabel = el.closest('label');
  if (parentLabel && text(parentLabel)) return text(parentLabel);
  let n = el.previousElementSibling;
  for (let i = 0; i < 3 && n; i++, n = n.previousElementSibling) {
    const t = text(n);
    if (t && t.length <= 24 && !/^(todos|todas|cualquiera)$/i.test(t)) return t;
  }
  const box = el.parentElement;
  if (box) {
    const h = box.querySelector('label, legend, h2, h3, h4, h5, .title, strong, b');
    if (h && text(h) && text(h).length <= 24) return text(h);
  }
  return '';
}

function optionTextOf(input, doc) {
  const id = input.getAttribute('id');
  if (id) {
    const l = doc.querySelector(`label[for="${id}"]`);
    if (l && text(l)) return text(l);
  }
  const parentLabel = input.closest('label');
  if (parentLabel && text(parentLabel)) return text(parentLabel);
  const sib = input.nextElementSibling;
  if (sib && text(sib)) return text(sib);
  return input.getAttribute('value') || '';
}

function parseFiltersFromPage(doc) {
  const byId = new Map();
  const ensure = (rawName, labelHint, multi) => {
    const param = String(rawName || '').trim();
    if (!param) return null;
    const id = param.replace(/\[\]$/, '').replace(/[^A-Za-z0-9_]/g, '').toLowerCase();
    if (!id || IGNORED_PARAMS.test(id)) return null;
    if (!byId.has(id)) {
      byId.set(id, { id, label: niceLabelFor(id, labelHint), multi: !!multi || /\[\]$/.test(param), options: new Map(), param });
    }
    const f = byId.get(id);
    if (multi) f.multi = true;
    if (/\[\]$/.test(param)) { f.param = param; f.multi = true; }
    return f;
  };

  for (const sel of Array.from(doc.querySelectorAll('select[name]'))) {
    const f = ensure(sel.getAttribute('name'), labelNear(sel, doc), sel.hasAttribute('multiple'));
    if (!f) continue;
    for (const op of Array.from(sel.querySelectorAll('option'))) {
      const v = (op.getAttribute('value') || '').trim();
      const t = text(op);
      if (!v || !t || /^(todos|todas|cualquiera|seleccionar|--)/i.test(t)) continue;
      if (!f.options.has(v)) f.options.set(v, t);
    }
  }

  for (const input of Array.from(doc.querySelectorAll('input[type="checkbox"][name], input[type="radio"][name]'))) {
    const name = input.getAttribute('name') || '';
    if (/^(?:_|csrf|utf8)/i.test(name)) continue;
    const f = ensure(name, labelNear(input.closest('fieldset, .filter, .filtro, div') || input, doc), input.type === 'checkbox');
    if (!f) continue;
    const v = (input.getAttribute('value') || '').trim();
    const t = optionTextOf(input, doc);
    if (!v || !t || v === 'on') continue;
    if (!f.options.has(v)) f.options.set(v, t);
  }

  // Enlaces de filtro en TODA la página (sidebar, menú, footer): así salen todos los géneros
  for (const a of Array.from(doc.querySelectorAll('a[href*="?"], a[href*="&"]'))) {
    let u;
    try { u = new URL(abs(a.getAttribute('href') || '')); } catch (_) { continue; }
    if (!/\/animes?\b/i.test(u.pathname) && !/\/catalogo|\/directorio/i.test(u.pathname)) continue;
    const t = text(a).replace(/\s*\(\d+\)\s*$/, '').trim();
    if (!t || t.length > 28) continue;
    for (const [k, v] of u.searchParams.entries()) {
      if (!v || IGNORED_PARAMS.test(k.replace(/\[\]$/, ''))) continue;
      const f = ensure(k, '', /\[\]$/.test(k));
      if (!f) continue;
      if (!f.options.has(v)) f.options.set(v, t);
    }
  }

  const out = [];
  const params = {};
  for (const f of byId.values()) {
    if (f.options.size < 2) continue;
    params[f.id] = f.param;
    let options = Array.from(f.options, ([v, t]) => ({ v, t }));
    if (f.id === 'year') options.sort((a, b) => Number(b.v) - Number(a.v));
    out.push({ id: f.id, label: f.label, multi: f.multi, options });
  }
  const rank = ['genre', 'status', 'type', 'category', 'lang', 'studio', 'year', 'order', 'letter'];
  out.sort((a, b) => {
    const ia = rank.indexOf(a.id), ib = rank.indexOf(b.id);
    return (ia < 0 ? 50 : ia) - (ib < 0 ? 50 : ib);
  });
  return { filters: out, params };
}

/* ------------------------------------------------------------------ */
/*  Utilidades                                                         */
/* ------------------------------------------------------------------ */
function abs(url, base = BASE_URL) {
  try { return api.abs(url, base); } catch (_) { return ''; }
}
function text(el) { return (el?.textContent || '').replace(/\s+/g, ' ').trim(); }
function firstText(doc, selectors) {
  for (const s of selectors) { const el = doc.querySelector(s); if (text(el)) return text(el); }
  return '';
}
function attr(el, names) {
  for (const n of names) { const v = el?.getAttribute?.(n); if (v && v.trim()) return v.trim(); }
  return '';
}
function bgUrl(el) {
  const st = el?.getAttribute?.('style') || '';
  const m = st.match(/background(?:-image)?\s*:\s*url\(["']?([^"')]+)["']?\)/i);
  return m ? m[1].trim() : '';
}

// Una URL de imagen huele a "fotograma de episodio" si contiene estas pistas
const EPISODE_IMG = /(screen|screenshot|frame|capture|captura|episod|\/ep[\/_-]|\/ver\/|\/cap(?:[\-_]|[0-9]))/i;
const BAD_IMG = /(placeholder|blank|loading|noimage|no-image|default|logo|favicon|avatar|spinner|lazy)/i;

function imageOf(card, base, { avoidEpisode = false } = {}) {
  if (!card) return '';
  const bad = (u) => !u || /^data:/i.test(u) || BAD_IMG.test(u) || (avoidEpisode && EPISODE_IMG.test(u));
  const collect = (node) => {
    if (!node) return [];
    const set = (node.getAttribute('data-srcset') || node.getAttribute('srcset') || '')
      .split(',').map(s => s.trim().split(/\s+/)[0]).filter(Boolean);
    return [
      attr(node, ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'data-thumb', 'data-cover', 'data-poster']),
      ...set,
      node.getAttribute('src') || ''
    ].filter(Boolean);
  };
  const imgs = card.querySelectorAll ? Array.from(card.querySelectorAll('img')) : [];
  if (card.tagName === 'IMG') imgs.unshift(card);
  for (const node of imgs) {
    const cands = collect(node);
    const raw = cands.find((u) => !bad(u));
    if (raw) return abs(raw, base);
  }
  // Fondo CSS
  const bgEl = card.querySelector ? (card.querySelector('[style*="url("]') || card) : card;
  const bg = bgUrl(bgEl);
  if (bg && !bad(bg)) return abs(bg, base);
  // Si todo lo que había era "sospechoso de fotograma", en el 2º paso aceptamos lo que haya
  if (avoidEpisode) {
    for (const node of imgs) {
      const cands = collect(node);
      const raw = cands.find((u) => u && !/^data:/i.test(u) && !BAD_IMG.test(u));
      if (raw) return abs(raw, base);
    }
  }
  return '';
}

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}
function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return ''; }
}
function hostIs(host, list) { return list.some(d => host === d || host.endsWith('.' + d)); }
function normUrl(u) {
  try {
    const x = new URL(u);
    return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '')).toLowerCase();
  } catch (_) { return String(u || '').replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase(); }
}
function unesc(s) {
  return String(s || '')
    .replace(/\\u0026/gi, '&').replace(/\\u002F/gi, '/').replace(/\\x26/gi, '&').replace(/\\x2F/gi, '/')
    .replace(/\\\//g, '/').replace(/&amp;/g, '&');
}
const firstVal = (v) => (Array.isArray(v) ? v.find(Boolean) : v) || '';
const allVals = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(String).filter(Boolean);

// ID del anime dentro de la URL: /anime/123/slug -> "123"
function animeIdOf(url) {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    const i = parts.indexOf('anime');
    const n = i >= 0 ? parts[i + 1] : '';
    return /^\d+$/.test(n) ? n : '';
  } catch (_) { return ''; }
}

/* ------------------------------------------------------------------ */
/*  Caché de portadas por ID de anime                                  */
/* ------------------------------------------------------------------ */
const coverCache = new Map(); // animeId -> cover URL
async function coverForAnime(url, depth = 0) {
  const id = animeIdOf(url);
  if (id && coverCache.has(id)) return coverCache.get(id);
  try {
    const { doc } = await getPage(abs(url), 15 * 60 * 1000);
    // Página de un episodio: su og:image suele ser un fotograma. Se salta a la ficha de la serie.
    if (!id && depth < 1) {
      const sa = Array.from(doc.querySelectorAll('a[href*="/anime/"]'))
        .map((x) => abs(attr(x, ['href']), BASE_URL))
        .find((u) => u && !u.includes('/ver/') && animeIdOf(u));
      if (sa) return coverForAnime(sa, depth + 1);
      return '';
    }
    const cover = pickDetailCover(doc, url);
    if (id && cover) coverCache.set(id, cover);
    return cover;
  } catch (_) { return ''; }
}

function pickDetailCover(doc, pageUrl) {
  // Prioridad: og:image > twitter:image > selectores de poster > primera imagen grande que no sea fotograma
  const og = attr(doc.querySelector('meta[property="og:image"], meta[name="og:image"]'), ['content']);
  if (og && !BAD_IMG.test(og) && !EPISODE_IMG.test(og)) return abs(og, pageUrl);
  const tw = attr(doc.querySelector('meta[name="twitter:image"], meta[property="twitter:image"]'), ['content']);
  if (tw && !BAD_IMG.test(tw) && !EPISODE_IMG.test(tw)) return abs(tw, pageUrl);

  const sel = [
    '.poster img', '.cover img', '.anime-image img', '.anime-poster img',
    '[class*="poster"] img', '[class*="cover"] img', '[class*="portada"] img',
    'img[src*="/covers/"]', 'img[src*="/portadas/"]', 'img[src*="/posters/"]',
    'img[data-src*="/covers/"]', 'img[data-src*="/portadas/"]', 'img[data-src*="/posters/"]'
  ];
  for (const s of sel) {
    const el = doc.querySelector(s);
    const v = attr(el, ['data-src', 'data-lazy-src', 'data-original', 'src']);
    if (v && !BAD_IMG.test(v) && !EPISODE_IMG.test(v)) return abs(v, pageUrl);
  }
  // Primera imagen grande dentro de main/article que no sea fotograma
  const info = doc.querySelector('main, article, .single, [class*="ficha"]') || doc.body;
  if (info) {
    for (const img of Array.from(info.querySelectorAll('img'))) {
      const v = attr(img, ['data-src', 'data-lazy-src', 'data-original', 'src']);
      if (v && !BAD_IMG.test(v) && !EPISODE_IMG.test(v)) return abs(v, pageUrl);
    }
  }
  return '';
}

/* ------------------------------------------------------------------ */
/*  Listados                                                           */
/* ------------------------------------------------------------------ */
function parseList(doc, base) {
  const links = Array.from(doc.querySelectorAll('a[href*="/anime/"]'));
  const out = [], seen = new Set();
  for (const a of links) {
    const href = attr(a, ['href']);
    if (!href || href.includes('/ver/')) continue;
    if (a.closest('header, footer, nav')) continue;
    const url = abs(href, base);
    const key = normUrl(url);
    if (!url || seen.has(key)) continue;
    const card = a.closest('article, .item, .anime, .anime-item, .post, .card, li, .col') || a.parentElement;
    const img = card?.querySelector('img') || a.querySelector('img');
    const title = text(card?.querySelector('h2,h3,h4,.title,.name')) || attr(a, ['title', 'aria-label']) || attr(img, ['alt']) || text(a);
    if (!title || title.length < 2) continue;
    seen.add(key);
    const cover = imageOf(card || a, base, { avoidEpisode: true });
    // Guarda la portada encontrada para que coverForAnime no la vuelva a pedir
    const id = animeIdOf(url);
    if (id && cover && !coverCache.has(id)) coverCache.set(id, cover);
    out.push({
      title,
      url,
      cover,
      sub: text(card?.querySelector('.genre,.genres,.type,.meta,.year')) || undefined
    });
  }
  return out;
}

const firstSeen = new Map();

// Portadas reales para una lista de títulos: nunca se usa la imagen de la tarjeta del episodio.
// 1) caché por ID  2) catálogo /animes (una sola petición trae muchas portadas)  3) ficha de cada anime
async function fillCovers(items, maxDetail = 24) {
  const idOf = (it) => animeIdOf(it.url);
  const apply = () => items.forEach((it) => {
    const id = idOf(it);
    if (id && coverCache.has(id)) it.cover = coverCache.get(id);
  });
  const missing = () => items.filter((it) => { const id = idOf(it); return !(id && coverCache.has(id)); });
  apply();
  if (missing().length) {
    for (const path of ['/animes?order=created', '/animes?page=2&order=created', '/animes?page=3&order=created']) {
      try { const { doc } = await getPage(abs(path)); parseList(doc, BASE_URL); } catch (_) {}
      apply();
      if (!missing().length) break;
    }
  }
  const targets = missing().slice(0, maxDetail);
  for (let i = 0; i < targets.length; i += 4) {
    await Promise.all(targets.slice(i, i + 4).map(async (it) => {
      const c = await coverForAnime(it.url);
      if (c) it.cover = c;
    }));
  }
  apply();
}

async function listing(key, paths, page) {
  for (const path of paths) {
    try {
      const { doc } = await getPage(abs(path));
      const items = parseList(doc, BASE_URL);
      if (!items.length) continue;
      if (page <= 1) firstSeen.set(key, items[0].url);
      else if (firstSeen.get(key) === items[0].url) return [];
      return items;
    } catch (_) {}
  }
  return [];
}

/* ------------------------------------------------------------------ */
/*  Episodios                                                          */
/* ------------------------------------------------------------------ */
function numberFrom(value) {
  const m = String(value || '').match(/(?:episodio|cap[ií]tulo|capitulo|cap|ep)[\s\-_]*(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) : 0;
}
function episodeNumber(url, label) {
  let last = '';
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    last = decodeURIComponent(parts[parts.length - 1] || '');
  } catch (_) { last = String(url || ''); }
  let n = numberFrom(last);
  if (n) return n;
  n = numberFrom(label);
  if (n) return n;
  let m = String(last).match(/-(\d+(?:\.\d+)?)$/);
  if (m) return Number(m[1]);
  m = String(label || '').match(/^\s*(\d+(?:\.\d+)?)\s*$/);
  return m ? Number(m[1]) : 0;
}
function slugOf(url) {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    const i = parts.lastIndexOf('anime');
    return (i >= 0 ? parts[i + 1] : parts[parts.length - 1] || '').toLowerCase();
  } catch (_) { return ''; }
}
const OTHER_AREAS = 'header, footer, nav, aside, .sidebar, .widget, .related, .recommended, .recomendados, .latest, .ultimos, .recent, .slider, .swiper, .carousel';

function groupEpisodes(entries, slug) {
  let pool = entries.filter(x => x.outside);
  if (!pool.length) pool = entries;
  if (slug) {
    const same = pool.filter(x => x.url.toLowerCase().includes(slug));
    if (same.length) pool = same;
  }
  if (pool.length && pool.every(x => !x.n)) {
    const uniq = []; const seenU = new Set();
    for (const x of pool) { const k = normUrl(x.url); if (!seenU.has(k)) { seenU.add(k); uniq.push(x); } }
    uniq.forEach((x, i) => { x.n = i + 1; });
    pool = uniq;
  }
  const byNumber = new Map();
  for (const x of pool) {
    if (!x.n) continue;
    if (!byNumber.has(x.n)) byNumber.set(x.n, []);
    byNumber.get(x.n).push(x);
  }
  const out = [];
  for (const [n, list] of byNumber) {
    const urls = []; const seenU = new Set();
    for (const x of list) { const k = normUrl(x.url); if (!seenU.has(k)) { seenU.add(k); urls.push(x.url); } }
    const label = (list.find(x => x.label) || {}).label;
    out.push({ number: n, title: label || `Episodio ${n}`, url: urls[0], alts: urls.slice(1) });
  }
  out.sort((a, b) => a.number - b.number);
  return out;
}

function parseEpisodes(doc, base, detailUrl) {
  const entries = [];
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const href = attr(a, ['href']);
    if (!href || !/\/ver\//i.test(href)) continue;
    const url = abs(href, base);
    if (!url) continue;
    const label = text(a) || attr(a, ['title', 'aria-label']);
    entries.push({ url, label, n: episodeNumber(url, label), outside: !a.closest(OTHER_AREAS) });
  }
  return groupEpisodes(entries, slugOf(detailUrl));
}

/* ------------------------------------------------------------------ */
/*  Servidores de video                                                */
/* ------------------------------------------------------------------ */
const SKIP_DOMAINS = [
  'google.com', 'googletagmanager.com', 'google-analytics.com', 'googlesyndication.com', 'doubleclick.net',
  'facebook.com', 'twitter.com', 'x.com', 'instagram.com', 't.me', 'telegram.me', 'telegram.org', 'discord.gg',
  'discord.com', 'whatsapp.com', 'youtube.com', 'youtu.be', 'histats.com', 'cloudflare.com', 'jquery.com',
  'bootstrapcdn.com', 'fontawesome.com', 'gstatic.com', 'googleapis.com', 'tsyndicate.com', 'exoclick.com',
  'juicyads.com', 'trafficjunky.com', 'adsterra.com', 'disqus.com', 'gravatar.com', 'w3.org', 'schema.org',
  'mediafire.com', 'mega.nz', 'mega.io', 'patreon.com', 'ko-fi.com', 'paypal.com', 'github.com'
];
const KNOWN_HOSTS = /(streamwish|wishfast|hgcloud|awish|dwish|swish|filemoon|moonplayer|bysezoxexe|voe\.sx|\bvoe\b|dood|ds2play|d000d|d0000d|vidhide|filelions|lulustream|luluvdo|mixdrop|mixdroop|uqload|streamtape|stape|mp4upload|yourupload|ok\.ru|fembed|femax|vembed|streamsb|sbembed|sbplay|sbfull|embedsb|upstream|vidmoly|vtube|vidoza|netu|waaw|hqq|krakenfiles|pixeldrain|gofile|supervideo|streamhg|earnvids|dhtpre|minochinos|savefiles|vidguard|vgfplay|listeamed|bigwarp|burstcloud)/i;
const HOST_NAMES = [
  [/streamwish|wishfast|hgcloud|awish|dwish|swish/, 'StreamWish'],
  [/filemoon|moonplayer|bysezoxexe/, 'Filemoon'],
  [/(^|\.)voe\./, 'Voe'],
  [/dood|ds2play|d000d|d0000d/, 'Doodstream'],
  [/vidhide|filelions|dhtpre|minochinos|earnvids|streamhg/, 'VidHide'],
  [/lulu/, 'LuluStream'],
  [/mixdro/, 'Mixdrop'],
  [/uqload/, 'Uqload'],
  [/streamtape|stape/, 'Streamtape'],
  [/mp4upload/, 'Mp4upload'],
  [/yourupload/, 'YourUpload'],
  [/(^|\.)ok\.ru/, 'Okru'],
  [/fembed|femax|vembed/, 'Fembed'],
  [/streamsb|sbembed|sbplay|sbfull|embedsb/, 'StreamSB'],
  [/vidmoly/, 'Vidmoly'],
  [/pixeldrain/, 'Pixeldrain'],
  [/netu|waaw|hqq/, 'Netu'],
  [/vidguard|vgfplay|listeamed/, 'VidGuard'],
  [/upstream/, 'Upstream'],
  [/vidoza/, 'Vidoza'],
  [/gofile/, 'Gofile'],
  [/drive\.google/, 'Google Drive'],
  [/krakenfiles/, 'Krakenfiles']
];
const SERVER_RANK = [
  'StreamWish', 'VidHide', 'Filemoon', 'Mp4upload', 'YourUpload', 'Okru', 'LuluStream',
  'Streamtape', 'Doodstream', 'Mixdrop', 'Uqload', 'Voe', 'VidGuard', 'Vidmoly', 'StreamSB',
  'Upstream', 'Vidoza', 'Fembed', 'Pixeldrain', 'Gofile', 'Krakenfiles', 'Google Drive'
];
function rankOf(label, type) {
  if (type === 'hls' || type === 'mp4' || type === 'dash') return -1;
  const base = String(label || '').replace(/\s*\(directo\)\s*/i, '').replace(/\s*·.*$/, '').trim();
  const i = SERVER_RANK.indexOf(base);
  if (i >= 0) return i;
  if (/netu|hqq|waaw/i.test(base)) return 90;
  return 60;
}
const GENERIC_LABEL = /^(?:servidor|server|opci[oó]n|option|player|reproductor|video|ver(?: online)?|ir a la secci[oó]n|descargar|download|play|fuente)\s*\d*$/i;
const JUNK_VIDEO = /(thumb|poster|preview|sprite|sample|trailer|promo|banner|favicon|logo)/i;

function nameFor(url, hint) {
  const host = hostOf(url);
  for (const [re, name] of HOST_NAMES) if (re.test(host)) return name;
  if (hint) return hint;
  return host || 'Servidor';
}

function videoType(url) {
  if (/\.m3u8(?:\?|#|$)/i.test(url)) return 'hls';
  if (/\.mpd(?:\?|#|$)/i.test(url)) return 'dash';
  if (/\.(?:mp4|webm|mkv)(?:\?|#|$)/i.test(url) || /pixeldrain\.com\/api\/file\//i.test(url)) return 'mp4';
  return 'embed';
}

function fixKnown(url) {
  let m = url.match(/^https?:\/\/(?:www\.)?pixeldrain\.com\/u\/([A-Za-z0-9_-]+)/i);
  if (m) return `https://pixeldrain.com/api/file/${m[1]}`;
  m = url.match(/^(https?:\/\/drive\.google\.com\/file\/d\/[^/]+)\/(?:view|edit)/i);
  if (m) return `${m[1]}/preview`;
  return url;
}

function acceptable(url, pageUrl) {
  const host = hostOf(url);
  if (!host) return false;
  if (/drive\.google\.com\/file\/d\//i.test(url)) return true;
  if (hostIs(host, SKIP_DOMAINS)) return false;
  if (/\.(?:css|js|json|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|vtt|srt|xml|txt|php)(?:\?|#|$)/i.test(url)) return false;
  if (/\.(?:m3u8|mp4|webm|mkv|mpd)(?:\?|#|$)/i.test(url)) return !JUNK_VIDEO.test(url);
  if (normUrl(url) === normUrl(pageUrl)) return false;
  let path = '';
  try { path = new URL(url).pathname; } catch (_) { return false; }
  if (KNOWN_HOSTS.test(host)) return path.length > 1;
  return /\/(?:embed|player|reproductor|e|v|f|video|play)(?:[\/\-.]|$)/i.test(path);
}

function cleanUrl(raw, base) {
  if (!raw) return '';
  let s = unesc(raw).trim().replace(/^["'`]+|["'`,;]+$/g, '');
  if (/^(javascript:|data:|blob:|mailto:|tel:|#)/i.test(s)) return '';
  const fr = s.match(/<iframe[^>]+src=["']([^"']+)["']/i);
  if (fr) s = fr[1];
  if (/^(?:aHR0|PGlmcm|PElGUk)/.test(s)) {
    try {
      const d = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
      const fr2 = d.match(/<iframe[^>]+src=["']([^"']+)["']/i);
      if (fr2) s = fr2[1];
      else if (/^(?:https?:)?\/\//i.test(d)) s = d;
    } catch (_) {}
  }
  if (/^https?%3A/i.test(s)) { try { s = decodeURIComponent(s); } catch (_) {} }
  if (s.startsWith('//')) s = 'https:' + s;
  const u = abs(s, base);
  return /^https?:\/\//i.test(u) ? u : '';
}

function urlsIn(str) {
  const s = unesc(str);
  const out = [];
  for (const m of s.match(/(?:https?:)?\/\/[^\s"'<>`\\)]+/gi) || []) out.push(m.replace(/[,;.]+$/, ''));
  for (const m of s.match(/(?:aHR0|PGlmcm|PElGUk)[A-Za-z0-9+/_-]{16,}={0,2}/g) || []) out.push(m);
  return out;
}

function hintOf(el) {
  if (!el) return '';
  const cands = [attr(el, ['data-server', 'data-name', 'data-title', 'data-label', 'aria-label', 'title'])];
  let n = el;
  for (let i = 0; i < 3 && n; i++, n = n.parentElement) {
    if (/^(A|BUTTON|LI|OPTION|SPAN)$/.test(n.tagName)) cands.push(text(n));
  }
  return cands.find(c => c && c.length >= 2 && c.length <= 24 && !GENERIC_LABEL.test(c)) || '';
}

function langOf(el, label) {
  const bag = [label];
  let n = el;
  for (let i = 0; n && i < 4; i++, n = n.parentElement) {
    bag.push(n.id, typeof n.className === 'string' ? n.className : '',
      attr(n, ['data-lang', 'data-language', 'data-audio', 'data-tab', 'aria-controls']));
  }
  const s = bag.filter(Boolean).join(' ').toLowerCase();
  if (/castellano|espa[nñ]a|\bes-es\b|\bcast\b/.test(s)) return 'castellano';
  if (/latino|\blat\b|\bdub\b|doblad/.test(s)) return 'latino';
  if (/subtitulad|\bsub\b|\bsubs\b|japon/.test(s)) return 'sub';
  return '';
}

function harvest(value, attrName, el, base, add) {
  const s = String(value).trim();
  if (!s) return;
  const hint = hintOf(el), lang = langOf(el, hint);
  const wholeUrl = /^(?:https?:)?\/\//i.test(s) || /^(?:aHR0|PGlmcm|PElGUk)/.test(s) || /<iframe/i.test(s) || /^https?%3A/i.test(s) ||
    (/^\/[^\s]*$/.test(s) && /src|url|embed|player|video|iframe|link|file|source|href/i.test(attrName));
  if (wholeUrl) add(s, hint, lang, base);
  else for (const u of urlsIn(s)) add(u, hint, lang, base);
}

function domScan(root, base, add) {
  let all;
  try { all = Array.from(root.querySelectorAll('*')); } catch (_) { return; }
  for (const el of all) {
    const tag = el.tagName;
    if (/^(SCRIPT|STYLE|LINK|META|HEAD|TITLE|IMG|SVG|PATH)$/i.test(tag)) continue;
    for (const at of Array.from(el.attributes || [])) {
      const n = at.name.toLowerCase();
      if (/^(class|style|id|alt|title|rel|type|width|height|target|name|lang|dir|role)$/.test(n)) continue;
      const v = at.value;
      if (!v || v.length < 6 || v.length > 6000) continue;
      harvest(v, n, el, base, add);
    }
  }
}

function jsonPairs(html, base, add) {
  const s = unesc(html);
  const nameK = '(?:name|server|servidor|title|label|nombre)';
  const urlK = '(?:url|file|src|embed|iframe|link|code|video|player)';
  const re1 = new RegExp(`["']${nameK}["']\\s*:\\s*["']([^"']{2,30})["'][^{}]{0,250}?["']${urlK}["']\\s*:\\s*["']([^"']{6,2000})["']`, 'gi');
  const re2 = new RegExp(`["']${urlK}["']\\s*:\\s*["']([^"']{6,2000})["'][^{}]{0,250}?["']${nameK}["']\\s*:\\s*["']([^"']{2,30})["']`, 'gi');
  let m;
  while ((m = re1.exec(s))) add(m[2], GENERIC_LABEL.test(m[1]) ? '' : m[1], langOf(null, m[1]), base);
  while ((m = re2.exec(s))) add(m[1], GENERIC_LABEL.test(m[2]) ? '' : m[2], langOf(null, m[2]), base);
}

function unpackAll(html) {
  const out = [];
  const re = /\}\('((?:[^'\\]|\\.)*)',(\d+),(\d+),'((?:[^'\\]|\\.)*)'\.split\('\|'\)/g;
  let m;
  while ((m = re.exec(html))) {
    try {
      const p = m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
      const a = parseInt(m[2], 10);
      let c = parseInt(m[3], 10);
      const k = m[4].split('|');
      const enc = (n) => (n < a ? '' : enc(parseInt(n / a, 10))) + ((n = n % a) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
      const map = {};
      while (c--) map[enc(c)] = k[c] || enc(c);
      out.push(p.replace(/\b\w+\b/g, (w) => (map[w] !== undefined ? map[w] : w)));
    } catch (_) {}
  }
  return out.join('\n');
}

async function resolveEmbed(url, referer) {
  const html = await withTimeout(rawText(url, { headers: { Referer: referer } }), 12000);
  const body = unesc(html) + '\n' + unesc(unpackAll(html));
  let origin = '';
  try { origin = new URL(url).origin; } catch (_) {}
  const direct = [], nested = [], seen = new Set();
  const pushDirect = (raw) => {
    const u = cleanUrl(raw, url);
    if (!u || seen.has(u)) return;
    if (!/\.(?:m3u8|mp4|webm|mpd)(?:\?|#|$)/i.test(u) || JUNK_VIDEO.test(u)) return;
    seen.add(u);
    direct.push({ url: u, referer: origin + '/' });
  };
  for (const m of body.match(/["'(]([^"'()\s]+\.(?:m3u8|mp4|webm|mpd)(?:\?[^"'()\s]*)?)["')]/gi) || []) pushDirect(m.slice(1, -1));
  for (const u of urlsIn(body)) if (/\.(?:m3u8|mp4|webm|mpd)(?:\?|#|$)/i.test(u)) pushDirect(u);
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const f of Array.from(doc.querySelectorAll('iframe[src], iframe[data-src]'))) {
      const u = cleanUrl(attr(f, ['src', 'data-src']), url);
      if (u && hostOf(u) !== hostOf(url) && acceptable(u, url)) nested.push(u);
    }
  } catch (_) {}
  return { direct: direct.slice(0, 4), nested: nested.slice(0, 2) };
}

/* ------------------------------------------------------------------ */
/*  Módulo                                                             */
/* ------------------------------------------------------------------ */
return {
  id: 'mirahentai',
  name: 'MiraHentai',
  version: 4.2,
  baseUrl: BASE_URL,
  filters: FALLBACK_FILTERS,

  async getFilters() {
    if (liveFilters && Date.now() - liveFiltersAt < 30 * 60 * 1000) return liveFilters;
    // Varias páginas para que salgan todos los filtros (y todos los géneros del sidebar/footer)
    const merged = new Map();
    const paramsAll = {};
    for (const path of ['/animes', '/animes?order=created', '/', '/animes?status=emision']) {
      try {
        const { doc } = await getPage(abs(path), 30 * 60 * 1000);
        const { filters, params } = parseFiltersFromPage(doc);
        Object.assign(paramsAll, params);
        for (const f of filters) {
          const prev = merged.get(f.id);
          if (!prev) { merged.set(f.id, { ...f, options: f.options.slice() }); continue; }
          const seen = new Set(prev.options.map(o => o.v));
          for (const o of f.options) if (!seen.has(o.v)) { prev.options.push(o); seen.add(o.v); }
          if (f.multi) prev.multi = true;
        }
      } catch (e) {
        api.log('[mirahentai] filtros: ' + ((e && e.message) || e));
      }
    }
    const filters = Array.from(merged.values());
    const genre = filters.find((f) => /genre|genero/i.test(f.id));
    if (genre && genre.options.length >= 10) {
      if (!filters.some((f) => /order|orden|sort/i.test(f.id))) {
        filters.push({ id: 'order', label: 'Orden', multi: false, options: ORDER_OPTS });
        paramsAll.order = 'order';
      }
      if (!filters.some((f) => /year|anio|ano/i.test(f.id))) {
        filters.push({ id: 'year', label: 'Año', multi: false, options: yearOptions() });
        paramsAll.year = 'year';
      }
      if (!filters.some((f) => /status|estado/i.test(f.id))) {
        filters.push({ id: 'status', label: 'Estado', multi: false, options: STATUS_OPTS });
        paramsAll.status = 'status';
      }
      // Ordena géneros alfabéticamente (como suelen aparecer en la web)
      genre.options.sort((a, b) => a.t.localeCompare(b.t, 'es'));
      const rank = ['genre', 'status', 'type', 'category', 'lang', 'studio', 'year', 'order', 'letter'];
      filters.sort((a, b) => {
        const ia = rank.indexOf(a.id), ib = rank.indexOf(b.id);
        return (ia < 0 ? 50 : ia) - (ib < 0 ? 50 : ib);
      });
      filterParam = Object.assign({}, FALLBACK_PARAM, paramsAll);
      liveFilters = filters;
      liveFiltersAt = Date.now();
      api.log(`[mirahentai] filtros leídos: ${filters.map((f) => f.id + '(' + f.options.length + ')').join(', ')}`);
      return liveFilters;
    }
    filterParam = Object.assign({}, FALLBACK_PARAM);
    return FALLBACK_FILTERS;
  },

  async home(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    const paths = p > 1
      ? [`/animes?page=${p}&order=created`, `/animes?page=${p}`]
      : ['/animes?order=created', '/'];
    return listing('home', paths, p);
  },

  async latest(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    if (p > 1) return this.home(p);
    try {
      const { doc } = await getPage(abs('/'));
      const out = [];
      const groups = new Map(); // un anime = una tarjeta, aunque salgan varios episodios
      const normTitle = (t) => String(t || '').toLowerCase().normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
      for (const a of Array.from(doc.querySelectorAll('a[href*="/ver/"]'))) {
        if (a.closest('header, footer, nav')) continue;
        const epUrl = abs(attr(a, ['href']), BASE_URL);
        if (!epUrl) continue;

        let box = a;
        for (let i = 0; i < 4 && box.parentElement; i++) {
          const parent = box.parentElement;
          const others = Array.from(parent.querySelectorAll('a[href*="/ver/"]'))
            .map((x) => normUrl(abs(attr(x, ['href']), BASE_URL)))
            .filter((u) => u && u !== normUrl(epUrl));
          if (others.length) break;
          box = parent;
        }
        const serieA = box.querySelector('a[href*="/anime/"]:not([href*="/ver/"])');
        const serieUrl = serieA ? abs(attr(serieA, ['href']), BASE_URL) : '';

        const img = box.querySelector('img');
        let title = (
          text(box.querySelector('h2,h3,h4,.title,.name')) ||
          attr(img, ['alt']) || attr(a, ['title', 'aria-label']) || text(a)
        ).replace(/\s*[-–:]?\s*(?:episodio|ep\.?|cap[ií]tulo)\s*\d+.*$/i, '').trim();
        if (!title || title.length < 2) continue;

        const n = episodeNumber(epUrl, text(a));
        // Misma serie: por ID/URL de la ficha si la hay; si no, por el título sin "Episodio N"
        const gk = (serieUrl && animeIdOf(serieUrl)) ? 'id:' + animeIdOf(serieUrl) : 't:' + normTitle(title);
        const prev = groups.get(gk);
        if (prev) {
          prev.eps.add(n || epUrl);
          if (serieUrl && prev.url.includes('/ver/')) prev.url = serieUrl;
          // La tarjeta muestra el episodio más reciente (el de número más alto)
          if (n && n > prev.n) {
            prev.n = n;
            prev.epUrl = epUrl;
            prev.sub = prev.note = 'Episodio ' + n;
          }
          continue;
        }
        // La imagen de la tarjeta del episodio es un fotograma: no se usa. La portada se pide al catálogo/ficha.
        const item = {
          title,
          url: serieUrl || epUrl,
          cover: '',
          sub: n ? 'Episodio ' + n : undefined,
          note: n ? 'Episodio ' + n : undefined,
          epUrl,
          n: n || 0,
          eps: new Set([n || epUrl])
        };
        groups.set(gk, item);
        out.push(item);
      }

      // Las tarjetas que solo tenían el enlace del episodio pasan a apuntar a la ficha de la serie
      // (allí salen TODOS los episodios) y así comparten portada por ID.
      const sinSerie = out.filter((it) => it.url.includes('/ver/')).slice(0, 24);
      for (let i = 0; i < sinSerie.length; i += 4) {
        await Promise.all(sinSerie.slice(i, i + 4).map(async (it) => {
          try {
            const { doc: epDoc } = await getPage(it.epUrl);
            const sa = Array.from(epDoc.querySelectorAll('a[href*="/anime/"]'))
              .map((x) => abs(attr(x, ['href']), BASE_URL))
              .find((u) => u && !u.includes('/ver/') && animeIdOf(u));
            if (sa) it.url = sa;
          } catch (_) {}
        }));
      }
      // Dos tarjetas que acabaron en la misma ficha se fusionan en una
      const finales = [];
      const porUrl = new Map();
      for (const it of out) {
        const k = normUrl(it.url);
        const ya = porUrl.get(k);
        if (ya && !it.url.includes('/ver/')) {
          if (it.n > ya.n) { ya.n = it.n; ya.epUrl = it.epUrl; ya.sub = ya.note = it.sub; }
          continue;
        }
        porUrl.set(k, it);
        finales.push(it);
      }
      out.length = 0;
      finales.forEach((it) => { delete it.eps; delete it.n; out.push(it); });

      await fillCovers(out);

      if (out.length) return out;
    } catch (e) {
      api.log('[mirahentai] latest: ' + ((e && e.message) || e));
    }
    return this.home(1);
  },

  async search(query = '', page = 1, filters = {}) {
    const p = Math.max(1, Number(page) || 1);
    const q = String(query || '').trim();
    const f = filters && typeof filters === 'object' ? filters : {};

    if (!liveFilters || Date.now() - liveFiltersAt > 30 * 60 * 1000) {
      try { await this.getFilters(); } catch (_) {}
    }

    const params = new URLSearchParams();
    let used = 0;
    for (const id of Object.keys(f)) {
      const vals = allVals(f[id]);
      if (!vals.length) continue;
      const name = filterParam[id] || (id === 'genre' ? 'genre[]' : id);
      if (/\[\]$/.test(name)) vals.forEach((v) => params.append(name, v));
      else params.set(name, vals[0]);
      used++;
    }
    if (q) params.set('search', q);
    if (!params.has('order') && !firstVal(f.order)) params.set('order', 'created');
    params.set('page', String(p));

    const key = 'q:' + q + '|' + Array.from(params.keys()).filter((k) => k !== 'page').map((k) => k + '=' + params.getAll(k).join(',')).join('&');
    const paths = [`/animes?${params.toString()}`];
    if (q) paths.push(`/animes?search=${encodeURIComponent(q)}&page=${p}`);
    if (!q && !used) return this.home(p);
    return listing(key, paths, p);
  },

  async details(url) {
    let pageUrl = abs(url);

    if (/\/ver\//i.test(pageUrl)) {
      try {
        const { doc: epDoc } = await getPage(pageUrl);
        const a = epDoc.querySelector('a[href*="/anime/"]:not([href*="/ver/"])');
        const serie = a ? abs(attr(a, ['href']), pageUrl) : '';
        if (serie) pageUrl = serie;
      } catch (_) {}
    }

    const { html, doc } = await getPage(pageUrl);
    const title = firstText(doc, ['h1', '.entry-title', '.anime-title', 'main h1']) || 'MiraHentai';

    const cover = pickDetailCover(doc, pageUrl);
    const id = animeIdOf(pageUrl);
    if (id && cover) coverCache.set(id, cover);

    const info =
      doc.querySelector('.anime-info, .ficha, [class*="ficha"], .single, [class*="single"], article, main') ||
      doc.body || doc.documentElement;

    const description =
      firstText(info, ['.description', '.synopsis', '.summary', '.anime-description', 'article p', 'p']) ||
      attr(doc.querySelector('meta[property="og:description"], meta[name="description"]'), ['content']);

    let genreEls = Array.from(info.querySelectorAll('a[href*="genre"], a[href*="/genero/"], .genres a, .genre a'))
      .filter((el) => !el.closest('header, nav, footer, .menu, .navbar, .dropdown-menu, aside'));
    if (genreEls.length > 30) genreEls = [];
    const genres = genreEls.map(text).filter((g) => g && g.length <= 30);

    const meta = (info.textContent || '').replace(/\s+/g, ' ');
    const ym = meta.match(/(?:Emitido|Estreno|Fecha|Año|Lanzamiento)[^0-9]{0,30}(19\d{2}|20\d{2})/i) || meta.match(/\b(19\d{2}|20\d{2})\b/);
    let status;
    if (/en emisi[oó]n/i.test(meta)) status = 'En emisión';
    else if (/finalizado|completado|concluido/i.test(meta)) status = 'Finalizado';
    else if (/estreno|pr[oó]ximamente/i.test(meta)) status = 'Estreno';

    let episodes = parseEpisodes(doc, pageUrl, pageUrl);
    if (!episodes.length && html) {
      const entries = [];
      const re = /href=\\?["']([^"'\\]*\/ver\/[^"'\\]+)\\?["']/gi;
      let m;
      while ((m = re.exec(unesc(html)))) {
        const u = abs(m[1], pageUrl);
        entries.push({ url: u, label: '', n: episodeNumber(u, ''), outside: true });
      }
      // Respaldo extra: URLs sueltas de /ver/ dentro de JSON embebido
      if (!entries.length) {
        for (const u of urlsIn(html)) {
          if (/\/ver\//i.test(u)) {
            const abu = abs(u, pageUrl);
            if (abu) entries.push({ url: abu, label: '', n: episodeNumber(abu, ''), outside: true });
          }
        }
      }
      episodes = groupEpisodes(entries, slugOf(pageUrl));
    }

    api.log(`[mirahentai] details ${pageUrl}: ${episodes.length} episodios`);
    return {
      url: pageUrl,
      title,
      cover: cover || '',
      description,
      genres: [...new Set(genres)],
      year: ym ? Number(ym[1]) : undefined,
      status,
      episodes
    };
  },

  async videos(episodeUrl, ctx) {
    const pageUrl = abs(episodeUrl);
    const alts = (((ctx && ctx.episode && ctx.episode.alts) || []).slice(0, 4))
      .map(u => abs(u)).filter(u => u && normUrl(u) !== normUrl(pageUrl));
    const pages = [pageUrl, ...alts];

    const found = [];
    const seen = new Map();
    const makeAdd = (pg) => (raw, hint, lang, base) => {
      const url0 = cleanUrl(raw, base || pg);
      if (!url0) return;
      const url = fixKnown(url0);
      if (!acceptable(url, pg)) return;
      const key = url.replace(/#.*$/, '').replace(/\/+$/, '');
      const prev = seen.get(key);
      if (prev) { if (!prev.lang && lang) prev.lang = lang; if (!prev.hint && hint) prev.hint = hint; return; }
      const item = { url, hint: hint || '', lang: lang || '', page: pg };
      seen.set(key, item);
      found.push(item);
    };

    const htmls = await Promise.all(pages.map(p => rawText(p).catch(() => '')));
    pages.forEach((pg, i) => {
      const html = htmls[i];
      if (!html) return;
      const add = makeAdd(pg);
      try {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        domScan(doc, pg, add);
        for (const t of Array.from(doc.querySelectorAll('template'))) { try { domScan(t.content, pg, add); } catch (_) {} }
      } catch (_) {}
      try { jsonPairs(html, pg, add); } catch (_) {}
      try { for (const u of urlsIn(html)) add(u, '', '', pg); } catch (_) {}
    });
    api.log(`[mirahentai] videos ${pageUrl}: ${found.length} candidatos`);

    const results = [];
    const outSeen = new Set();
    const push = (url, label, type, lang, referer) => {
      const k = url.replace(/#.*$/, '').replace(/\/+$/, '');
      if (outSeen.has(k)) return;
      outSeen.add(k);
      const r = { label, url, type };
      if (lang) r.lang = lang;
      if (referer) r.referer = referer;
      results.push(r);
    };

    const embeds = [];
    for (const f of found) {
      const type = videoType(f.url);
      const label = nameFor(f.url, f.hint);
      if (type === 'embed') { embeds.push({ f, label }); push(f.url, label, 'embed', f.lang, f.page); }
      else push(f.url, label, type, f.lang, f.page);
    }

    const targets = embeds.slice(0, 8);
    const resolved = await Promise.all(targets.map(t =>
      resolveEmbed(t.f.url, t.f.page).catch(() => ({ direct: [], nested: [] }))));
    resolved.forEach((r, i) => {
      const { f, label } = targets[i];
      for (const d of r.direct) push(d.url, `${label} (directo)`, videoType(d.url), f.lang, d.referer);
      for (const n of r.nested) push(n, nameFor(n, ''), 'embed', f.lang, f.url);
    });

    const sorted = results
      .map((r, i) => ({ r, i }))
      .sort((a, b) => rankOf(a.r.label, a.r.type) - rankOf(b.r.label, b.r.type) || a.i - b.i)
      .map((x) => x.r);
    const counts = {};
    const langs = new Set(sorted.map((r) => r.lang).filter(Boolean));
    const out = sorted.map((r) => {
      counts[r.label] = (counts[r.label] || 0) + 1;
      let label = counts[r.label] > 1 ? `${r.label} ${counts[r.label]}` : r.label;
      if (langs.size > 1 && r.lang) label += ` · ${r.lang}`;
      return Object.assign({}, r, { label });
    });

    api.log(`[mirahentai] videos: ${out.length} servidores`);
    return out;
  }
};
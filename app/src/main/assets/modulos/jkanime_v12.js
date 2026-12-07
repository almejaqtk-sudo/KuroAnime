const BASE_URL = 'https://jkanime.net';

/* ---------- Anti-429: JKAnime limita las peticiones rápidas ----------
   Todas las peticiones del módulo pasan por getText(): van espaciadas (una cada ~400 ms)
   y, si el sitio responde 429/503 o la red falla, se espera y se reintenta antes de rendirse. */
const MIN_GAP_MS = 400;
let nextSlot = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getText(url, opt) {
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
      if ((st === 429 || st === 503) && attempt < 4) {
        await sleep(1500 * (attempt + 1)); // 1.5 s, 3 s, 4.5 s, 6 s
        nextSlot = Math.max(nextSlot, Date.now() + MIN_GAP_MS);
        continue;
      }
      // Fallo de red / timeout (sin código HTTP): un par de reintentos cortos
      if (!st && attempt < 2) {
        await sleep(800 * (attempt + 1));
        nextSlot = Math.max(nextSlot, Date.now() + MIN_GAP_MS);
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

/* ---------- Caché corta de GET ----------
   Evita descargar dos veces la portada (latest -> home) y repetir fichas al volver atrás.
   Guarda la promesa: dos pantallas que piden lo mismo a la vez comparten una sola petición. */
const cache = new Map(); // url -> { t, p }
function getCached(url, ttl = 120000) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = getText(url).catch((e) => {
    cache.delete(url);
    throw e;
  });
  cache.set(url, { t: Date.now(), p });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return p;
}

/* ---------- FILTROS (los mismos que tiene la web en /directorio) ---------- */
// /directorio?genero=accion&tipo=animes&estado=emision&fecha=2024&temporada=verano&p=2
const FILTER_PARAM = {
  genre: 'genero',
  type: 'tipo',
  status: 'estado',
  category: 'categoria',
  demography: 'demografia',
  year: 'fecha',
  season: 'temporada',
  letter: 'letra'
};

const slugify = (s) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[()]/g, '').trim().replace(/\s+/g, '-');

// Si algún género no devuelve resultados, corrige aquí su slug.
const GENRE_NAMES = [
  'Accion', 'Aventura', 'Autos', 'Comedia', 'Dementia', 'Demonios', 'Misterio', 'Drama', 'Ecchi',
  'Fantasia', 'Juegos', 'Hentai', 'Historico', 'Terror', 'Niños', 'Magia', 'Artes Marciales', 'Mecha',
  'Musica', 'Parodia', 'Samurai', 'Romance', 'Colegial', 'Sci-Fi', 'Shoujo', 'Shoujo Ai', 'Shounen',
  'Shounen Ai', 'Space', 'Deportes', 'Super Poderes', 'Vampiros', 'Yaoi', 'Yuri', 'Harem',
  'Cosas de la vida', 'Sobrenatural', 'Militar', 'Policial', 'Psicologico', 'Thriller', 'Seinen',
  'Josei', 'Isekai'
];

// El año máximo se calcula solo: no hay que tocar el módulo cada enero.
const YEARS = [];
const MAX_YEAR = new Date().getFullYear() + 1;
for (let y = MAX_YEAR; y >= 1981; y--) YEARS.push({ v: String(y), t: String(y) });

const LETTERS = ['0-9'].concat('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')).map((l) => ({ v: l, t: l }));

const FILTERS = [
  { id: 'genre', label: 'Género', multi: false, options: GENRE_NAMES.map((n) => ({ v: slugify(n), t: n })) },
  {
    id: 'type', label: 'Tipo', multi: false,
    options: [
      { v: 'animes', t: 'Animes' }, { v: 'peliculas', t: 'Peliculas' }, { v: 'especiales', t: 'Especiales' },
      { v: 'ovas', t: 'Ovas' }, { v: 'onas', t: 'Onas' }
    ]
  },
  {
    id: 'status', label: 'Estado', multi: false,
    options: [
      { v: 'emision', t: 'En emisión' }, { v: 'finalizados', t: 'Finalizado' }, { v: 'estrenos', t: 'Por Estrenar' }
    ]
  },
  {
    id: 'category', label: 'Categoría', multi: false,
    options: [{ v: 'donghua', t: 'Donghua' }, { v: 'latino', t: 'Latino' }]
  },
  {
    id: 'demography', label: 'Demografía', multi: false,
    options: [
      { v: 'ninos', t: 'Niños' }, { v: 'shoujo', t: 'Shoujo' }, { v: 'shounen', t: 'Shounen' },
      { v: 'seinen', t: 'Seinen' }, { v: 'josei', t: 'Josei' }
    ]
  },
  { id: 'year', label: 'Año', multi: false, options: YEARS },
  {
    id: 'season', label: 'Temporada', multi: false,
    options: [
      { v: 'invierno', t: 'Invierno' }, { v: 'primavera', t: 'Primavera' },
      { v: 'verano', t: 'Verano' }, { v: 'otono', t: 'Otoño' }
    ]
  },
  { id: 'letter', label: 'Letra', multi: false, options: LETTERS }
];

const isNotFound = (e) => !!e && (e.status === 404 || /\b404\b/.test(String(e.message || '')));

// Para detectar "fin de páginas" cuando la web repite la primera página
const firstSeen = new Map();

/* ---------- UTILIDADES ---------- */
function isStaticAsset(url) {
  return /\.(css|js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|map)(\?|$)/i.test(url);
}

function detectSourceType(url, hintLabel = '') {
  const combined = `${url} ${hintLabel}`;
  if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
  if (/\.mp4(\?|$)/i.test(url)) return 'mp4';
  if (/(mega\.nz|drive\.google\.com|mediafire\.com|1fichier\.com)/i.test(combined)) {
    return 'external';
  }
  return 'embed';
}

function isPreferredHost(url, label = '') {
  const combined = `${url} ${label}`;
  return /(streamwish|hglink|vidhide|filemoon|mp4upload|ok\.ru|okru|yourupload|streamtape|dood|mega\.nz|mediafire|drive\.google|1fichier|jkanime\.net\/jk\.php|jkanime\.net\/jkplayer|jkanime\.net\/jkfembed|jkanime\.net\/jkokru|jkanime\.net\/jkvmixdrop|jkanime\.net\/jkdesu|\.m3u8|\.mp4)/i.test(
    combined
  );
}

// Orden de servidores: primero los que mejor reproduce la app.
// Cambia el orden de la lista para adaptarlo a los extractores que tengas.
const SERVER_RANK = [
  /streamwish|hglink|vidhide|swdyu/i,
  /filemoon|moonplayer/i,
  /mp4upload/i,
  /yourupload/i,
  /ok\.ru|okru|jkokru/i,
  /streamtape/i,
  /dood/i,
  /mixdrop|jkvmixdrop/i
];

function rankOf(item) {
  if (item.type === 'hls' || item.type === 'mp4') return -1; // enlace directo: reproducción nativa
  const combined = `${item.url} ${item.label}`;
  for (let i = 0; i < SERVER_RANK.length; i++) {
    if (SERVER_RANK[i].test(combined)) return i;
  }
  return SERVER_RANK.length;
}

const B64_RE = /^[A-Za-z0-9+/=]{24,}$/;

function cleanUrlCandidate(raw, baseUrl) {
  if (!raw) return '';
  let s = String(raw).trim();
  if (!s) return '';

  // Token base64: solo vale si al descodificarlo sale una URL o una ruta.
  // Si no, se descarta (antes se convertía en https://jkanime.net/slug/1/TOKEN).
  if (B64_RE.test(s) && s.length % 4 === 0) {
    let decoded = '';
    try { decoded = atob(s); } catch (_) {}
    if (/^https?:\/\//i.test(decoded) || decoded.startsWith('/')) s = decoded.trim();
    else return '';
  }

  s = s
    .replace(/\\\//g, '/')
    .replace(/\\u0026/g, '&')
    .replace(/&amp;/g, '&')
    .replace(/^["']+|["']+$/g, '')
    .trim();

  if (!s || s.startsWith('javascript:') || s.startsWith('data:') || s.startsWith('blob:')) {
    return '';
  }

  // Segunda red: lo que no sea URL, ruta absoluta o ruta relativa creíble, fuera.
  if (!/^(?:https?:)?\/\//i.test(s) && !s.startsWith('/')) {
    if (!/^[A-Za-z0-9._~-]+(?:\/[^\s]*|\.(?:php|html?|m3u8|mp4)(?:[?#].*)?)$/.test(s)) return '';
  }

  try {
    const full = api.abs(s, baseUrl);
    if (!/^https?:\/\//i.test(full) || isStaticAsset(full)) return '';
    return full;
  } catch (_) {
    return '';
  }
}

// Acepta document o cualquier elemento (para acotar la búsqueda a la ficha)
function pickText(root, selectors) {
  for (const sel of selectors) {
    const el = root.querySelector(sel);
    if (el && el.textContent && el.textContent.trim()) {
      return el.textContent.replace(/\s+/g, ' ').trim();
    }
  }
  return '';
}

function pickAttr(root, selectors, attr) {
  for (const sel of selectors) {
    const el = root.querySelector(sel);
    const val = el ? el.getAttribute(attr) : '';
    if (val && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function isNavOrCategoryUrl(href) {
  return (
    /\/(?:genero|generos|categoria|categorias|category|tag|directorio|top|horario|estrenos|animes|peliculas|ova)\/?$/i.test(
      href
    ) ||
    href === '/' ||
    href === '/directorio/' ||
    href === '/animes/'
  );
}

function extractSubBadge(card, title) {
  const badges = Array.from(
    card.querySelectorAll('.badge, .type, .idioma, .audio, .quality, .calidad, .meta, .sub, span')
  )
    .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
    .filter((txt) => {
      if (!txt || txt === title || txt.length > 45) return false;
      return /(anime|pel[ií]cula|ova|latino|castellano|sub|hd|ep\.?\s*\d+|episodio\s*\d+|\d{4})/i.test(
        txt
      );
    });

  return badges.length > 0 ? [...new Set(badges)].join(' · ') : undefined;
}

const NAV_SLUGS = /^\/(?:directorio|genero|generos|horario|top|login|registro|buscar|animes|peliculas|ova|estrenos|cuenta|perfil|contacto|dmca|terminos|ayuda|foro|discord|app|apk)\/?$/i;

// loose = true: enlaces genéricos; solo URLs tipo /slug/ que parezcan una tarjeta (imagen o título)
function collectCards(cards, baseUrl, loose) {
  const seen = new Set();
  const items = [];

  for (const card of cards) {
    const link = card.matches('a') ? card : card.querySelector('a[href]');
    const href = link ? (link.getAttribute('href') || '').trim() : '';
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    const absUrl = api.abs(href, baseUrl);
    if (seen.has(absUrl)) continue;

    let path = '';
    try {
      const parsed = new URL(absUrl);
      if (parsed.hostname !== new URL(baseUrl).hostname) continue;
      path = parsed.pathname;
    } catch (_) {}
    if (isNavOrCategoryUrl(path)) continue;
    if (loose) {
      if (!/^\/[^/]+\/?$/.test(path) || NAV_SLUGS.test(path)) continue;
      if (!card.querySelector('img, [data-setbg], h2, h3, h4, h5')) continue;
    } else if (/^\/[^/]+\/\d+\/?$/.test(path) && !card.matches('.anime__item, article, .item')) {
      continue; // enlaces a episodios (/slug/1/)
    }

    const img = card.querySelector('img');
    const bg = card.querySelector('[data-setbg]');
    const coverRaw =
      img?.getAttribute('data-src') ||
      img?.getAttribute('data-lazy-src') ||
      img?.getAttribute('src') ||
      (bg ? bg.getAttribute('data-setbg') : '') ||
      '';
    const cover = coverRaw ? api.abs(coverRaw, baseUrl) : '';

    const title = (
      card.querySelector('h2, h3, h4, h5, .title, .entry-title, .name, .anime__item__text h5 a')?.textContent ||
      img?.getAttribute('alt') ||
      link?.getAttribute('title') ||
      link?.textContent ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (!title || /^cargando/i.test(title)) continue;
    if (!loose && !cover && !card.matches('.anime__item, article, .item, .anime-card')) continue;

    seen.add(absUrl);
    items.push({ title, cover, url: absUrl, sub: extractSubBadge(card, title) });
  }

  return items;
}

// Plan B: tarjetas cuyo título es un <h5><a> y la imagen está aparte (o como fondo CSS), sin depender de clases
function parseByHeadings(doc, baseUrl) {
  const items = [];
  const seen = new Set();
  let host = '';
  try { host = new URL(baseUrl).hostname; } catch (_) { return items; }
  const bgFromStyle = (el) => {
    const m = (el.getAttribute('style') || '').match(/url\((['"]?)(.*?)\1\)/i);
    return m ? m[2] : '';
  };

  for (const h of doc.querySelectorAll('h2, h3, h4, h5, h6')) {
    const a = h.querySelector('a[href]') || h.closest('a[href]');
    if (!a) continue;
    let url = '';
    let path = '';
    try {
      const u = new URL(api.abs((a.getAttribute('href') || '').trim(), baseUrl));
      if (u.hostname !== host) continue;
      url = u.href;
      path = u.pathname;
    } catch (_) { continue; }
    if (!/^\/[^/]+\/?$/.test(path) || NAV_SLUGS.test(path) || isNavOrCategoryUrl(path)) continue;
    if (seen.has(url)) continue;

    const title = (h.textContent || '').replace(/\s+/g, ' ').trim();
    if (!title || /^cargando/i.test(title)) continue;

    // Subir hasta un contenedor con imagen, sin llegar a abarcar otras tarjetas
    let box = h.parentElement;
    let scope = box;
    let cover = '';
    for (let i = 0; i < 4 && box; i++) {
      if (box.querySelectorAll('h2, h3, h4, h5, h6').length > 1) break;
      scope = box;
      const img = box.querySelector('img');
      const bg = box.querySelector('[data-setbg]');
      const st = box.querySelector('[style*="url("]');
      const raw =
        (img && (img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('src'))) ||
        (bg && bg.getAttribute('data-setbg')) ||
        (st && bgFromStyle(st)) ||
        '';
      if (raw) { cover = api.abs(raw, baseUrl); break; }
      box = box.parentElement;
    }

    const txt = ((scope && scope.textContent) || '').replace(/\s+/g, ' ');
    const m = txt.match(/\b(Serie|ONA|OVA|Pel[ií]cula|Especial)\b\s*(En emisi[oó]n|Concluido|Por estrenar)?/i);

    seen.add(url);
    items.push({ title, cover, url, sub: m ? m[0].trim() : undefined });
  }
  return items;
}

// Prueba cada selector y devuelve el primero que realmente produce tarjetas
function parseList(doc, baseUrl) {
  const selectors = ['.anime__item', '.anime-card', 'article', '.item', '.post', '.grid article', '.grid .item'];
  for (const sel of selectors) {
    const cards = Array.from(doc.querySelectorAll(sel));
    if (cards.length === 0) continue;
    const items = collectCards(cards, baseUrl, false);
    if (items.length > 0) return items;
  }
  const byHead = parseByHeadings(doc, baseUrl);
  if (byHead.length > 0) return byHead;
  return collectCards(Array.from(doc.querySelectorAll('a[href]')), baseUrl, true);
}

// Resumen de la página para diagnosticar cuando no se encuentran tarjetas
function diag(doc, u) {
  const links = Array.from(doc.querySelectorAll('a[href]'));
  const withImg = links
    .filter((a) => a.querySelector('img, [data-setbg]'))
    .slice(0, 3)
    .map((a) => (a.getAttribute('href') || '').slice(0, 50))
    .join(' | ');
  const body = doc.body ? (doc.body.textContent || '').replace(/\s+/g, ' ').trim() : '';
  const h5 = doc.querySelector('h5');
  const sample = h5 && h5.parentElement ? (h5.parentElement.outerHTML || '').replace(/\s+/g, ' ').slice(0, 220) : '-';
  return `${u} · título «${(doc.title || '').slice(0, 40)}» · enlaces ${links.length} · .anime__item ${doc.querySelectorAll('.anime__item').length} · img ${doc.querySelectorAll('img').length} · muestra: ${withImg || '-'} · h5 ${doc.querySelectorAll('h5').length} · html h5: ${sample} · texto: ${body.slice(0, 90)}`;
}

/* ---------- RESPALDO: el directorio carga sus tarjetas con JS ---------- */
const XHR_OPTS = { headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/html, */*' } };

// Busca en cualquier JSON objetos con título + enlace/slug y los convierte en tarjetas
function itemsFromJson(data, baseUrl) {
  const out = [];
  const seen = new Set();
  const walk = (node, depth) => {
    if (!node || depth > 7) return;
    if (Array.isArray(node)) { node.forEach((n) => walk(n, depth + 1)); return; }
    if (typeof node !== 'object') return;
    const slug = node.slug || node.url || node.href || node.link;
    const title = node.title || node.titulo || node.name || node.nombre;
    if (typeof slug === 'string' && slug && typeof title === 'string' && title.trim()) {
      const path = /^https?:|^\//.test(slug) ? slug : `/${slug}/`;
      const url = api.abs(path, baseUrl);
      if (!seen.has(url)) {
        seen.add(url);
        const coverRaw = node.image || node.imagen || node.poster || node.cover || node.thumbnail || node.img || '';
        const tipo = node.type || node.tipo;
        out.push({
          title: title.replace(/\s+/g, ' ').trim(),
          cover: typeof coverRaw === 'string' && coverRaw ? api.abs(coverRaw, baseUrl) : '',
          url,
          sub: typeof tipo === 'string' ? tipo : undefined
        });
      }
      return;
    }
    Object.values(node).forEach((v) => walk(v, depth + 1));
  };
  walk(data, 0);
  return out;
}

function htmlStringsFromJson(data) {
  const out = [];
  const walk = (n, d) => {
    if (d > 7 || n == null) return;
    if (typeof n === 'string') { if (n.length > 50 && n.includes('<')) out.push(n); return; }
    if (typeof n === 'object') Object.values(n).forEach((v) => walk(v, d + 1));
  };
  walk(data, 0);
  return out;
}

// Interpreta una respuesta que puede ser JSON, un fragmento HTML o una página completa
function parseAny(text, baseUrl) {
  const t = (text || '').trim();
  if (!t) return [];
  if (t[0] === '{' || t[0] === '[') {
    try {
      const j = JSON.parse(t);
      const direct = itemsFromJson(j, baseUrl);
      if (direct.length > 0) return direct;
      for (const frag of htmlStringsFromJson(j)) {
        const items = parseList(new DOMParser().parseFromString(frag, 'text/html'), baseUrl);
        if (items.length > 0) return items;
      }
      return [];
    } catch (_) {}
  }
  return parseList(new DOMParser().parseFromString(t, 'text/html'), baseUrl);
}

// Rutas de ajax / api que aparecen dentro de los scripts de la página
function findEndpoints(htmlText, pageUrl) {
  const found = [];
  const re = /["'`]((?:https?:\/\/(?:[a-z0-9-]+\.)?jkanime\.net)?\/[A-Za-z0-9_\-\/.]*(?:ajax|api|directorio|filtrar|filter)[A-Za-z0-9_\-\/.?=&%]*)["'`]/gi;
  let m;
  while ((m = re.exec(htmlText || ''))) {
    const raw = m[1];
    if (isStaticAsset(raw) || /login\.|google|auth|comentarios|ajax_search/i.test(raw)) continue;
    let full = '';
    try { full = api.abs(raw, pageUrl); } catch (_) { continue; }
    if (full.split('?')[0].replace(/\/+$/, '') === pageUrl.split('?')[0].replace(/\/+$/, '')) continue;
    if (!found.includes(full)) found.push(full);
    if (found.length >= 6) break;
  }
  return found;
}

async function tryDynamic(pageUrl, endpoints, params, page) {
  const qs = params.concat([`p=${page}`, `page=${page}`]).join('&');
  const candidates = [pageUrl].concat(
    endpoints.map((ep) => `${ep}${ep.includes('?') ? '&' : '?'}${qs}`)
  );
  for (const c of candidates) {
    try {
      const text = await getText(c, XHR_OPTS);
      const items = parseAny(text, c);
      if (items.length > 0) return items;
    } catch (_) {}
  }
  return [];
}

// La web numera los estados (en el título aparece "estado 2")
const STATUS_NUM = { emision: '1', finalizados: '2', estrenos: '3' };

function extractEpisodes(doc, htmlText, pageUrl) {
  const episodes = [];
  const seenUrls = new Set();
  const seenNumbers = new Set();

  const cleanBase = pageUrl.replace(/\/+$/, '');
  const slug = cleanBase.split('/').pop() || '';
  const slugRe = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const addEpisode = (number, title, epUrl) => {
    const num = Number(number);
    if (!Number.isFinite(num) || num <= 0) return;
    const fullUrl = epUrl ? api.abs(epUrl, pageUrl) : `${cleanBase}/${num}/`;
    if (seenUrls.has(fullUrl) && seenNumbers.has(num)) return;
    seenUrls.add(fullUrl);
    seenNumbers.add(num);
    episodes.push({
      number: num,
      title: (title || `Episodio ${num}`).replace(/\s+/g, ' ').trim(),
      url: fullUrl
    });
  };

  // 1. Enlaces típicos de JKAnime: https://jkanime.net/<slug>/<num>/
  const links = Array.from(doc.querySelectorAll('a[href]'));
  for (const a of links) {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    const absHref = api.abs(href, pageUrl);
    if (absHref.replace(/\/+$/, '') === cleanBase) continue;

    const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
    const aria = (a.getAttribute('aria-label') || a.getAttribute('title') || '').trim();
    const combined = `${text} ${aria}`.trim();

    const looksLikeEp =
      (slug && new RegExp(`/${slugRe}/\\d+(?:\\.\\d+)?/?`, 'i').test(absHref)) ||
      /\/(?:episodio|ep|cap|capitulo|ver|watch)[\/-]/i.test(absHref) ||
      /\b(?:episodio|ep\.?|cap\.?|capítulo|capitulo)\s*\d+/i.test(combined);

    if (!looksLikeEp) continue;

    const numMatch =
      (slug && absHref.match(new RegExp(`/${slugRe}/(\\d+(?:\\.\\d+)?)/?`, 'i'))) ||
      absHref.match(/(?:episodio|ep|cap|capitulo)[-_\/](\d+(?:\.\d+)?)/i) ||
      absHref.match(/\/(\d+(?:\.\d+)?)\/?(?:\?.*)?$/) ||
      combined.match(/(?:episodio|ep\.?|cap\.?|capítulo|capitulo)\s*(\d+(?:\.\d+)?)/i) ||
      combined.match(/\b(\d+(?:\.\d+)?)\b/);

    if (numMatch) {
      addEpisode(numMatch[1], text || aria || `Episodio ${numMatch[1]}`, absHref);
    }
  }

  // 2. Atributos data-*
  const dataEls = Array.from(
    doc.querySelectorAll('[data-episode], [data-ep], [data-cap], [data-href], [data-url], [data-slug]')
  );
  for (const el of dataEls) {
    const epAttr =
      el.getAttribute('data-episode') || el.getAttribute('data-ep') || el.getAttribute('data-cap') || '';
    const hrefAttr = el.getAttribute('data-href') || el.getAttribute('data-url') || '';
    const slugAttr = el.getAttribute('data-slug') || '';
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();

    const numMatch =
      epAttr.match(/(\d+(?:\.\d+)?)/) ||
      hrefAttr.match(/(?:episodio|ep|cap)[-_\/](\d+(?:\.\d+)?)/i) ||
      hrefAttr.match(/\/(\d+(?:\.\d+)?)\/?$/) ||
      slugAttr.match(/\/(\d+(?:\.\d+)?)$/) ||
      txt.match(/(?:episodio|ep\.?|cap\.?)\s*(\d+(?:\.\d+)?)/i);

    if (numMatch) {
      const targetUrl = hrefAttr
        ? api.abs(hrefAttr, pageUrl)
        : slugAttr
          ? api.abs(slugAttr.startsWith('/') ? slugAttr : `/${slugAttr}`, BASE_URL)
          : `${cleanBase}/${numMatch[1]}/`;
      addEpisode(numMatch[1], txt || `Episodio ${numMatch[1]}`, targetUrl);
    }
  }

  // 3. Fallback en HTML / scripts
  if (episodes.length === 0 && htmlText) {
    const unescaped = htmlText.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    const pattern = slug
      ? new RegExp(`https?:\\/\\/[^\\s"'<>]+\\/${slugRe}\\/\\d+(?:\\.\\d+)?\\/?`, 'gi')
      : /https?:\/\/[^\s"'<>]+(?:\/episodio\/|\/ver\/|ep-|cap-)[^\s"'<>]*/gi;
    const matches = unescaped.match(pattern) || [];
    for (const u of matches) {
      const m = u.match(/\/(\d+(?:\.\d+)?)\/?(?:\?.*)?$/);
      if (m) addEpisode(m[1], `Episodio ${m[1]}`, u);
    }
  }

  // 4. Si se abre directamente una URL de episodio (/slug/num/)
  if (episodes.length === 0 && /\/[^/]+\/\d+\/?$/.test(pageUrl)) {
    const m = pageUrl.match(/\/(\d+(?:\.\d+)?)\/?$/);
    const epNum = m ? m[1] : 1;
    addEpisode(epNum, pickText(doc, ['h1', 'title']) || `Episodio ${epNum}`, pageUrl);
  }

  episodes.sort((a, b) => a.number - b.number);
  return episodes;
}

/* ---------- TARJETAS DENTRO DE <script> (directorio y géneros) ---------- */
// La web mete la lista en un JSON: var animes = {"data":[{"slug":"...","title":"...","image":"..."}]}
const CDN_IMG = 'https://cdn.jkdesu.com/assets/images/animes/image/';

function sliceBalanced(str, start) {
  const open = str[start];
  const close = open === '[' ? ']' : '}';
  let depth = 0;
  let q = '';
  for (let i = start; i < str.length && i - start < 3000000; i++) {
    const ch = str[i];
    if (q) {
      if (ch === '\\') i++;
      else if (ch === q) q = '';
      continue;
    }
    if (ch === '"' || ch === "'") q = ch;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return str.slice(start, i + 1);
  }
  return '';
}

function fixCover(it) {
  // "naruto.jpg" suelto (quedó como jkanime.net/genero/accion/naruto.jpg): va al CDN de portadas
  if (it.cover && /^https?:\/\/(?:www\.)?jkanime\.net\//i.test(it.cover) && !/\/(?:assets|images?|img|uploads|storage)\//i.test(it.cover)) {
    const name = it.cover.split('/').pop();
    if (/\.(?:jpe?g|png|webp|gif)$/i.test(name)) it.cover = CDN_IMG + name;
  }
  return it;
}

function itemsFromScripts(htmlText, baseUrl) {
  const s = String(htmlText || '');
  const out = [];
  const seen = new Set();
  const take = (data) => {
    for (const it of itemsFromJson(data, baseUrl)) {
      let path = '';
      try { path = new URL(it.url).pathname; } catch (_) { continue; }
      if (!/^\/[^/]+\/?$/.test(path) || NAV_SLUGS.test(path) || isNavOrCategoryUrl(path)) continue;
      if (seen.has(it.url)) continue;
      seen.add(it.url);
      out.push(fixCover(it));
    }
  };
  // 1) var x = {...} / [...]
  const re = /(?:var|let|const)\s+\w+\s*=\s*([[{])/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const lit = sliceBalanced(s, m.index + m[0].length - 1);
    if (!lit || lit.length < 40 || !/"(?:slug|title)"/.test(lit)) continue;
    try { take(JSON.parse(lit)); } catch (_) {}
  }
  // 2) JSON.parse('...')
  const re2 = /JSON\.parse\(\s*'((?:[^'\\]|\\.)*)'\s*\)/g;
  while ((m = re2.exec(s)) !== null) {
    try { take(JSON.parse(m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\'))); } catch (_) {}
  }
  // 3) Vue/Alpine: :animes="[...]" o data-animes='...'
  const re3 = /(?:data-[\w-]+|:[\w-]+)\s*=\s*"(\[\s*\{[^"]{40,}|\{[^"]{40,})"/g;
  while ((m = re3.exec(s)) !== null) {
    try { take(JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'))); } catch (_) {}
  }
  return out;
}

// Lee una página de listado: primero el JSON de los scripts, después el HTML, luego rutas ajax
async function loadListPage(u, params, page, allowDynamic) {
  const text = await getCached(u);
  let list = itemsFromScripts(text, u);
  const doc = new DOMParser().parseFromString(text, 'text/html');
  if (list.length === 0) list = parseList(doc, u).map(fixCover);
  let eps = [];
  if (list.length === 0 && allowDynamic) {
    eps = findEndpoints(text, u);
    list = await tryDynamic(u, eps, params, page);
  }
  return { list, doc, eps };
}

/* ---------- EPISODIOS POR AJAX ---------- */
function findAnimeId(htmlText) {
  const pats = [
    /data-anime=["'](\d+)["']/i,
    /\/ajax\/(?:episodes|pagination_episodes|last_episode)\/(\d+)/i,
    /(?:anime_id|animeId|id_anime)["']?\s*[:=]\s*["']?(\d+)/i,
    /data-id=["'](\d+)["'][^>]*(?:guardar|favorit|seguir)/i
  ];
  for (const re of pats) {
    const m = String(htmlText || '').match(re);
    if (m) return m[1];
  }
  return '';
}

function findCsrf(doc, htmlText) {
  const meta = doc.querySelector('meta[name="csrf-token"], meta[name="_token"]');
  if (meta && meta.getAttribute('content')) return meta.getAttribute('content');
  const input = doc.querySelector('input[name="_token"]');
  if (input && input.getAttribute('value')) return input.getAttribute('value');
  const m = String(htmlText || '').match(/_token["']?\s*[:=]\s*["']([A-Za-z0-9]{20,})["']/);
  return m ? m[1] : '';
}

// Cuántos episodios dice tener la ficha: "Episodios: 24", rangos "13 - 24", "total": 24
function hintedEpisodeCount(doc, htmlText) {
  let best = 0;
  const take = (v) => {
    const n = Number(v);
    if (Number.isFinite(n) && n > best && n <= 3000) best = n;
  };
  const text = doc.body ? (doc.body.textContent || '').replace(/\s+/g, ' ') : '';
  let m = text.match(/Episodios\s*:?\s*(\d{1,4})\b/i);
  if (m) take(m[1]);
  doc.querySelectorAll('a.numbers, .anime__pagination a, [class*="pagination"] a, [class*="paginat"] a, option').forEach((el) => {
    const r = (el.textContent || '').trim().match(/^(\d{1,4})\s*[-–]\s*(\d{1,4})$/);
    if (r) take(r[2]);
  });
  m = String(htmlText || '').match(/"numberOfEpisodes"\s*:\s*"?(\d{1,4})/i);
  if (m) take(m[1]);
  return best;
}

function episodesFromAny(data, add) {
  const list = Array.isArray(data) ? data
    : Array.isArray(data && data.data) ? data.data
    : Array.isArray(data && data.episodes) ? data.episodes
    : [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const n = Number(e.number != null ? e.number : e.episode != null ? e.episode : e.numero != null ? e.numero : e.num);
    if (Number.isFinite(n) && n > 0) add(n, typeof e.title === 'string' ? e.title : '');
  }
  return {
    last: Number((data && (data.last_page || data.lastPage)) || 0),
    total: Number((data && data.total) || 0),
    count: list.length
  };
}

async function episodesFromAjax(doc, htmlText, pageUrl) {
  const found = new Map(); // número -> título
  let total = 0;
  const id = findAnimeId(htmlText);
  if (!id) return { found, total, id: '' };
  const token = findCsrf(doc, htmlText);
  const add = (n, t) => { if (!found.has(n)) found.set(n, t); };
  const headers = {
    'X-Requested-With': 'XMLHttpRequest',
    Accept: 'application/json, text/javascript, */*; q=0.01',
    Referer: pageUrl,
    ...(token ? { 'X-CSRF-TOKEN': token } : {})
  };

  const request = async (path, post) => {
    try {
      const txt = await getText(api.abs(path, BASE_URL), post
        ? {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: token ? `_token=${encodeURIComponent(token)}` : ''
          }
        : { headers });
      return JSON.parse(txt);
    } catch (_) {
      return null;
    }
  };

  // Forma actual: POST /ajax/episodes/{id}/{pagina} -> { data: [...], last_page, total }
  // Forma antigua: GET /ajax/pagination_episodes/{id}/{pagina}/ -> [ {number: 1}, ... ]
  const modes = [
    { path: (p) => `/ajax/episodes/${id}/${p}`, post: true },
    { path: (p) => `/ajax/episodes/${id}/${p}/`, post: false },
    { path: (p) => `/ajax/pagination_episodes/${id}/${p}/`, post: false }
  ];
  for (const mode of modes) {
    const first = await request(mode.path(1), mode.post);
    if (!first) continue;
    const info = episodesFromAny(first, add);
    if (!info.count) continue;
    total = Math.max(info.total, info.count);
    const last = info.last || 0;
    for (let p = 2; p <= Math.min(last || 200, 200); p++) {
      const data = await request(mode.path(p), mode.post);
      if (!data) break;
      const before = found.size;
      const r = episodesFromAny(data, add);
      if (!r.count || found.size === before) break;
    }
    break;
  }
  return { found, total, id };
}

// Solo cuenta como episodio si la página trae el reproductor de JKAnime
// (un <iframe> suelto puede ser publicidad en la página 404)
async function episodePageExists(url) {
  try {
    const html = await getText(url);
    return !!html && /video\s*\[\s*\d+\s*\]|var\s+servers|jkplayer|player_conte/i.test(html);
  } catch (_) {
    return false;
  }
}

// Último episodio por salto exponencial + bisección: ~18 peticiones para 500 episodios
async function probeLastEpisode(base) {
  const exists = (n) => episodePageExists(`${base}/${n}/`);
  if (!(await exists(1))) return 0;
  let lo = 1;
  let hi = 2;
  while (hi <= 4096 && (await exists(hi))) {
    lo = hi;
    hi *= 2;
  }
  if (hi > 4096) return lo;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (await exists(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/* ---------- ÚLTIMOS EPISODIOS (portada de la web) ---------- */
// La portada lista los episodios recién publicados con enlaces tipo /<anime>/<número>/.
// Se leen en el orden de la web y cada tarjeta abre la ficha del anime (/<anime>/).
const RECENT_TITLE = /(?:[uú]ltim|reciente|recien|nuevo|reci[eé]n|estren|agregad|a[nñ]adid|actualizad)/i;

function prettySlug(slug) {
  return decodeURIComponent(slug).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

function episodeLinkInfo(a, baseUrl) {
  const raw = (a.getAttribute('href') || '').trim();
  if (!raw || raw === '#' || raw.startsWith('javascript:')) return null;
  try {
    const u = new URL(api.abs(raw, baseUrl));
    if (u.hostname !== new URL(baseUrl).hostname) return null;
    const m = u.pathname.match(/^\/([^/]+)\/(\d+(?:\.\d+)?)\/?$/);
    if (!m || NAV_SLUGS.test('/' + m[1] + '/') || isNavOrCategoryUrl('/' + m[1] + '/')) return null;
    return { slug: m[1], ep: m[2], url: u.href };
  } catch (_) { return null; }
}

function parseLatestFromHome(doc, baseUrl) {
  // Recorre encabezados y enlaces en el orden de la página para saber en qué sección está cada episodio
  const nodes = Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6, a[href]'));
  const entries = [];
  let section = '';
  for (const n of nodes) {
    if (/^H[1-6]$/.test(n.tagName)) {
      if (n.closest('a[href]') || n.querySelector('a[href]')) continue; // título de una tarjeta, no de una sección
      const t = (n.textContent || '').replace(/\s+/g, ' ').trim();
      if (t && t.length <= 45) section = t;
      continue;
    }
    const info = episodeLinkInfo(n, baseUrl);
    if (info) entries.push({ a: n, info, section });
  }
  if (!entries.length) return [];

  // 1) la sección que se llama "Últimos/Recientes/Nuevos episodios..."; si no existe, 2) todo lo que haya
  const bySection = new Map();
  for (const e of entries) {
    if (!bySection.has(e.section)) bySection.set(e.section, []);
    bySection.get(e.section).push(e);
  }
  let chosen = null;
  for (const [name, list] of bySection) {
    if (RECENT_TITLE.test(name) && /episod|cap[ií]tul|anime/i.test(name) && list.length >= 3) { chosen = list; break; }
  }
  if (!chosen) for (const [name, list] of bySection) if (RECENT_TITLE.test(name) && list.length >= 3) { chosen = list; break; }
  if (!chosen) chosen = entries;

  const out = [];
  const seen = new Set();
  for (const { a, info } of chosen) {
    if (seen.has(info.slug)) continue;
    // Tarjeta: sube mientras el contenedor no incluya episodios de otro anime
    let box = a;
    for (let i = 0; i < 5 && box.parentElement; i++) {
      const parent = box.parentElement;
      const others = Array.from(parent.querySelectorAll('a[href]')).map((x) => episodeLinkInfo(x, baseUrl)).filter((x) => x && x.slug !== info.slug);
      if (others.length) break;
      box = parent;
    }
    const img = box.querySelector('img');
    const bg = box.querySelector('[data-setbg]');
    const coverRaw =
      (img && (img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('src'))) ||
      (bg && bg.getAttribute('data-setbg')) || '';
    let title = (
      box.querySelector('h1, h2, h3, h4, h5, h6, .title, .name')?.textContent ||
      (img && img.getAttribute('alt')) || a.getAttribute('title') || ''
    ).replace(/\s+/g, ' ').trim();
    title = title.replace(/\s*[-–:]?\s*(?:episodio|ep\.?|cap[ií]tulo)\s*\d+.*$/i, '').trim();
    if (!title || /^cargando/i.test(title)) title = prettySlug(info.slug);
    seen.add(info.slug);
    out.push(fixCover({
      title,
      cover: coverRaw ? api.abs(coverRaw, baseUrl) : '',
      url: api.abs('/' + info.slug + '/', baseUrl),
      sub: 'Episodio ' + info.ep
    }));
  }
  return out;
}

/* ---------- PORTADAS REALES para "Últimos episodios" ----------
   La portada de la web muestra una captura del episodio (a veces ni existe todavía y no carga).
   La app muestra la portada vertical del anime: la del directorio en emisión o la de su ficha (se guarda para no pedirla otra vez). */
const posterCache = new Map();
let emisionLoadedAt = 0; // última vez que se recorrió el directorio "En emisión"

function posterOfPage(doc) {
  const raw =
    pickAttr(doc, ['.anime__details__pic'], 'data-setbg') ||
    pickAttr(doc, ['meta[property="og:image"]'], 'content') ||
    pickAttr(doc, ['.anime__details__pic img', '.poster img', '.cover img'], 'src');
  if (!raw) return '';
  try { return fixCover({ cover: api.abs(raw, BASE_URL) }).cover; } catch (_) { return ''; }
}

async function fetchPoster(slug) {
  if (posterCache.has(slug)) return posterCache.get(slug);
  try {
    const html = await getCached(api.abs('/' + slug + '/', BASE_URL), 10 * 60 * 1000);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const p = posterOfPage(doc);
    if (p) { posterCache.set(slug, p); return p; }
  } catch (_) {}
  return '';
}

async function applyPosters(items, mod) {
  const slugOf = (u) => { try { return new URL(u).pathname.replace(/^\/|\/$/g, ''); } catch (_) { return ''; } };
  const missingNow = () => items.map((it) => slugOf(it.url)).filter((sl) => sl && !posterCache.has(sl));

  // 1) Directorio "En emisión": son las mismas portadas (vertical) del catálogo, y casi todo lo que sale
  //    en los últimos episodios está en emisión. Pocas peticiones cubren casi toda la lista.
  //    Solo se recorre una vez cada 30 minutos.
  if (missingNow().length && Date.now() - emisionLoadedAt > 30 * 60 * 1000) {
    for (let p = 1; p <= 5 && missingNow().length; p++) {
      try {
        const list = await mod.search('', p, { status: 'emision' });
        if (!list || !list.length) break;
        list.forEach((it) => {
          const sl = slugOf(it.url);
          if (sl && !sl.includes('/') && it.cover && !posterCache.has(sl)) posterCache.set(sl, it.cover);
        });
      } catch (_) { break; }
    }
    emisionLoadedAt = Date.now();
  }

  // 2) Los que aún falten: su propia ficha, de uno en uno y con límite de 6 s.
  //    Así no quedan peticiones encoladas que retrasen la ficha que abra el usuario.
  const deadline = Date.now() + 6000;
  for (const sl of missingNow().slice(0, 10)) {
    if (Date.now() > deadline) break;
    await fetchPoster(sl);
  }

  // 3) Si algo sigue sin portada se deja vacío; así la app no intenta una dirección inventada
  for (const it of items) {
    const sl = slugOf(it.url);
    it.cover = posterCache.get(sl) || '';
  }
  return items;
}

return {
  id: 'jkanime',
  name: 'JKAnime',
  version: 12,
  baseUrl: BASE_URL,

  filters: FILTERS,

  async home(page = 1) {
    const urlsToTry =
      page > 1
        ? [
            api.abs(`/directorio/${page}/`, BASE_URL),
            api.abs(`/animes/page/${page}/`, BASE_URL),
            api.abs(`/page/${page}/`, BASE_URL)
          ]
        : [api.abs('/', BASE_URL), api.abs('/directorio/', BASE_URL)];

    for (const u of urlsToTry) {
      try {
        const { list } = await loadListPage(u, [], page, false);
        if (list.length > 0) return list;
      } catch (_) {}
    }

    return [];
  },

  // Pantalla principal: los episodios que acaban de salir, igual que en la portada de la web
  async latest(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    if (p > 1) return this.home(p); // "Cargar más": se sigue con el catálogo
    try {
      const html = await getCached(api.abs('/', BASE_URL));
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const list = parseLatestFromHome(doc, BASE_URL);
      if (list.length) return await applyPosters(list.slice(0, 36), this);
    } catch (e) {
      api.log && api.log('JKAnime latest: ' + ((e && e.message) || e));
    }
    return this.home(1); // si la portada cambia de formato, la app sigue mostrando el catálogo (sale de la caché)
  },

  async search(query, page = 1, filters = {}) {
    const q = (query || '').trim();

    const sel = {};
    const params = [];
    for (const id of Object.keys(FILTER_PARAM)) {
      const v = filters && filters[id];
      const val = Array.isArray(v) ? v[0] : v;
      if (val) {
        sel[id] = val;
        params.push(`${FILTER_PARAM[id]}=${encodeURIComponent(val)}`);
      }
    }

    let key;
    let paths = [];
    if (q) {
      // Con texto se usa el buscador de la web (solo admite texto)
      const encQ = encodeURIComponent(q.replace(/\s+/g, '_'));
      key = `q:${q}`;
      paths =
        page > 1
          ? [`/buscar/${encQ}/${page}/`, `/?s=${encQ}&paged=${page}`]
          : [`/buscar/${encQ}/`, `/?s=${encQ}`];
    } else {
      key = `d:${params.join('&')}`;
      // Solo género: /genero/<slug>/ (página 1) y /genero/<slug>/<N>/ o ?p=N
      if (sel.genre && params.length === 1) {
        const g = encodeURIComponent(sel.genre);
        if (page === 1) paths.push(`/genero/${g}/`);
        else paths.push(`/genero/${g}/${page}/`);
        paths.push(`/genero/${g}/?p=${page}`, `/genero/${g}?p=${page}`);
      }
      // Con más filtros: directorio
      paths.push(`/directorio?${params.concat([`p=${page}`]).join('&')}`);
      // Formato antiguo del directorio: /directorio/<pagina>/<tipo|estado>/ (solo si hay un único filtro de tipo o estado)
      if (params.length === 1 && (sel.type || sel.status)) {
        paths.push(`/directorio/${page}/${encodeURIComponent(sel.type || sel.status)}/`);
      }
      // Variante con el estado numérico (1, 2, 3)
      if (sel.status && STATUS_NUM[sel.status]) {
        const alt = params.map((x) =>
          x.startsWith('estado=') ? `estado=${STATUS_NUM[sel.status]}` : x
        );
        paths.push(`/directorio?${alt.concat([`p=${page}`]).join('&')}`);
      }
    }

    let lastErr = null;
    let lastDiag = '';
    for (const path of paths) {
      try {
        const u = api.abs(path, BASE_URL);
        const { list, doc, eps } = await loadListPage(u, params, page, !q);
        if (list.length === 0) {
          lastDiag = `${diag(doc, u)} · rutas JS: ${eps.slice(0, 4).join(' | ') || '-'}`;
          continue;
        }

        if (page === 1) {
          firstSeen.set(key, list[0].url);
        } else if (firstSeen.get(key) === list[0].url) {
          return []; // la web repite la primera página: ya no hay más
        }
        return list;
      } catch (e) {
        if (page > 1 && isNotFound(e)) return [];
        lastErr = e;
      }
    }

    // Con filtros (sin texto): mostrar el motivo en vez de una lista vacía muda.
    // Con texto: una búsqueda sin resultados es normal, solo se avisa si falló la conexión.
    if (page === 1 && !q) {
      if (lastDiag) throw new Error(`Sin tarjetas · ${lastDiag}`);
      if (lastErr) throw new Error(`No se pudo cargar (${lastErr.message})`);
    }
    if (page === 1 && q && lastErr && !lastDiag) {
      throw new Error(`No se pudo cargar (${lastErr.message})`);
    }
    return [];
  },

  async details(url) {
    // Si llega un episodio (/slug/3/) se abre la ficha (/slug/)
    const absUrl = api.abs(url, BASE_URL).replace(/^(https?:\/\/[^/]+\/[^/]+)\/\d+(?:\.\d+)?\/?$/, '$1/');
    const htmlText = await getCached(absUrl);
    const doc = new DOMParser().parseFromString(htmlText, 'text/html');

    // Bloque de la ficha: géneros, año, estado y sinopsis se leen solo de aquí
    // (así no se cuelan el menú de géneros, el footer ni los recomendados)
    const info =
      doc.querySelector('.anime__details__content, .anime__details, .anime_info, .anime__details__widget') ||
      doc.querySelector('main') ||
      doc.body ||
      doc.documentElement;
    const infoText = (info.textContent || '').replace(/\s+/g, ' ');

    const title = pickText(doc, ['h1', '.anime__details__title h3', '.entry-title', '.title', 'header h1', 'main h1']);
    const coverRaw =
      pickAttr(doc, ['.anime__details__pic'], 'data-setbg') ||
      pickAttr(doc, ['meta[property="og:image"]'], 'content') ||
      pickAttr(doc, ['.anime__details__pic img', '.poster img', '.cover img', 'article img', 'main img'], 'src');
    const cover = coverRaw ? api.abs(coverRaw, absUrl) : '';

    const bannerRaw = pickAttr(doc, ['.banner img', '.backdrop img', '.bg img'], 'src');
    const banner = bannerRaw ? api.abs(bannerRaw, absUrl) : undefined;

    const description = pickText(info, [
      '.anime__details__text p',
      '.synopsis',
      '.description',
      '.entry-content p',
      '[class*="synopsis"]',
      '[class*="description"]',
      'p'
    ]);

    const GENRE_SEL = 'a[href*="/genero/"], a[href*="/generos/"], a[href*="/genre/"], a[href*="genre="], .genres a, .tags a';
    let genreEls = Array.from(info.querySelectorAll(GENRE_SEL));
    if (genreEls.length === 0) {
      // Respaldo: toda la página, pero sin cabecera, menú ni footer
      genreEls = Array.from(doc.querySelectorAll(GENRE_SEL)).filter(
        (el) => !el.closest('header, nav, footer, .header, .footer, .menu, .navbar, .dropdown-menu')
      );
    }
    const genres = genreEls.map((el) => (el.textContent || '').trim()).filter(Boolean);

    const yearMatch =
      infoText.match(/(?:Emitido|Estreno|Fecha|Año|Aired)[^0-9]{0,40}(19\d\d|20\d\d)/i) ||
      infoText.match(/\b(19\d\d|20\d\d)\b/);
    const year = yearMatch ? Number(yearMatch[1]) : undefined;

    let status;
    if (/en emisi[oó]n/i.test(infoText)) status = 'En emisión';
    else if (/finalizado|concluido|completado/i.test(infoText)) status = 'Finalizado';
    else if (/por estrenar/i.test(infoText)) status = 'Por estrenar';

    const seriesUrl = absUrl.replace(/\/\d+(?:\.\d+)?\/?$/, '/');
    const base = seriesUrl.replace(/\/+$/, '');
    const byNumber = new Map();
    for (const e of extractEpisodes(doc, htmlText, seriesUrl)) byNumber.set(e.number, e.url);

    // 1) La lista real se pide por ajax (la ficha solo trae un esqueleto)
    let ajaxTotal = 0;
    let ajaxCount = 0;
    try {
      const r = await episodesFromAjax(doc, htmlText, seriesUrl);
      ajaxCount = r.found.size;
      r.found.forEach((_, n) => { if (!byNumber.has(n)) byNumber.set(n, `${base}/${n}/`); });
      ajaxTotal = r.total;
    } catch (_) {}

    // 2) Episodios publicados según los datos reales (ajax + enlaces)
    const linkMax = byNumber.size ? Math.max(...byNumber.keys()) : 0;
    const known = Math.max(ajaxTotal, linkMax);

    // 3) "Episodios: 24" de la ficha: en emisión suele ser el total previsto, no los publicados.
    //    Solo se usa si no está en emisión o si no hay ningún dato real.
    const hinted = hintedEpisodeCount(doc, htmlText);
    let total = status === 'En emisión' && known > 0 ? known : Math.max(known, hinted);

    // 4) Sin ninguna pista: búsqueda binaria sobre /slug/N/
    let probed = 0;
    if (total === 0) {
      probed = await probeLastEpisode(base);
      total = probed;
    }

    const episodes = [];
    const hasZero = byNumber.has(0);
    for (let n = 1; n <= Math.min(total, 3000); n++) {
      episodes.push({ number: n, title: `Episodio ${n}`, url: byNumber.get(n) || `${base}/${n}/` });
    }
    // Episodios decimales (12.5) que vinieran en los enlaces
    byNumber.forEach((u, n) => { if (!Number.isInteger(n) && n > 0) episodes.push({ number: n, title: `Episodio ${n}`, url: u }); });
    episodes.sort((a, b) => a.number - b.number);
    if (episodes.length === 0 && !hasZero) {
      episodes.push({ number: 1, title: 'Episodio 1', url: `${base}/1/` });
    }
    try {
      api.log(`jkanime episodios ${base}: enlaces=${byNumber.size} ajax=${ajaxCount} pista=${hinted} sondeo=${probed} estado=${status || '-'} total=${episodes.length}`);
    } catch (_) {}

    return {
      url: seriesUrl,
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
    const html = await getText(absUrl); // sin caché: los enlaces de los servidores caducan
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const candidates = [];
    const seen = new Set();

    const add = (rawUrl, hintLabel = '', forceType = '') => {
      const full = cleanUrlCandidate(rawUrl, absUrl);
      if (!full || seen.has(full)) return;
      if (full.replace(/\/+$/, '') === absUrl.replace(/\/+$/, '')) return;
      seen.add(full);

      let hostLabel = '';
      try {
        hostLabel = new URL(full).hostname.replace(/^www\./i, '');
      } catch (_) {}

      const label = (hintLabel || hostLabel || `Servidor ${candidates.length + 1}`).trim();
      const type = forceType || detectSourceType(full, label);
      candidates.push({ label, url: full, type });
    };

    // 1. Iframes
    doc.querySelectorAll('iframe').forEach((iframe, idx) => {
      const src =
        iframe.getAttribute('src') || iframe.getAttribute('data-src') || iframe.getAttribute('data-lazy-src') || '';
      const label =
        iframe.getAttribute('data-server') ||
        iframe.getAttribute('data-label') ||
        iframe.getAttribute('title') ||
        `Iframe ${idx + 1}`;
      add(src, label, 'embed');
    });

    // 2. Video / Source
    doc.querySelectorAll('video, video source').forEach((el, idx) => {
      const src = el.getAttribute('src') || el.getAttribute('data-src') || '';
      const label = el.getAttribute('label') || `Video ${idx + 1}`;
      add(src, label);
    });

    // 3. Atributos data-*
    const dataAttrs = [
      'data-src', 'data-url', 'data-embed', 'data-player', 'data-link', 'data-video', 'data-file', 'data-iframe'
    ];
    doc.querySelectorAll('*').forEach((el) => {
      for (const attr of dataAttrs) {
        const val = el.getAttribute(attr);
        if (val) {
          const hint =
            el.getAttribute('data-server') ||
            el.getAttribute('data-name') ||
            el.getAttribute('title') ||
            (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40) ||
            '';
          add(val, hint);
        }
      }
    });

    // 4. Enlaces directos, embeds internos de JKAnime y base64
    const unescaped = html.replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');

    // var servers = [{"remote":"<base64>","server":"Streamwish","lang":1}, ...]
    // sliceBalanced respeta los strings: no se corta si un valor contiene "];"
    const sm = /var\s+servers\s*=\s*\[/.exec(unescaped);
    const srvJson = sm ? sliceBalanced(unescaped, sm.index + sm[0].length - 1) : '';
    if (srvJson) {
      try {
        for (const o of JSON.parse(srvJson)) {
          const remote = o && (o.remote || o.url || o.link);
          if (!remote) continue;
          const lang = String(o.lang) === '2' || /lat/i.test(String(o.lang)) ? ' · Latino' : '';
          add(remote, `${o.server || o.name || 'Servidor'}${lang}`);
        }
      } catch (_) {}
    }

    // video[1] = '<iframe src="...">' : el nombre del servidor está en las pestañas del reproductor
    const tabs = Array.from(doc.querySelectorAll('a[data-id], .bg-servers a, [id^="btn-show-"]')).map((a) => (a.textContent || '').trim());
    const vre = /video\[\s*(\d+)\s*\]\s*=\s*['"]<iframe[^>]+src=["']([^"']+)["']/gi;
    let vm;
    while ((vm = vre.exec(unescaped)) !== null) {
      const name = tabs[Number(vm[1]) - 1] || tabs[Number(vm[1])] || '';
      add(vm[2], name, 'embed');
    }

    const mediaRegex =
      /https?:\/\/[^\s"'<>`\\)]+(?:\.m3u8|\.mp4|\/embed\/|\/e\/|\/player\/|\/v\/|\/watch\?|\/jk\.php|\/jkplayer\/|\/jkfembed|\/jkokru|\/jkvmixdrop|\/jkdesu|mega\.nz\/|drive\.google\.com\/|mediafire\.com\/|1fichier\.com\/)[^\s"'<>`\\)]*/gi;
    const matched = unescaped.match(mediaRegex) || [];
    matched.forEach((u, idx) => add(u, `Fuente ${idx + 1}`));

    // Tokens base64: cleanUrlCandidate descarta los que no son una URL
    const b64Matches = unescaped.match(/["']([A-Za-z0-9+/=]{32,})["']/g) || [];
    for (const token of b64Matches) {
      add(token.slice(1, -1), 'Servidor codificado');
    }

    const preferred = candidates.filter((item) => isPreferredHost(item.url, item.label));
    const result = preferred.length > 0 ? preferred : candidates;
    // Orden estable por prioridad: enlaces directos, luego SERVER_RANK, luego el resto
    return result.sort((a, b) => rankOf(a) - rankOf(b));
  }
};
// Mundo Donghua — módulo estilo AnimeHub para KuroAnime
// v9: cola anti-403 + reintentos y caché compartida para todas las peticiones
// (páginas, videos, API de servidores y relacionados); año acotado a la ficha;
// numeración de episodios estable; HLS de Asura protegido.
const BASE_URL = 'https://www.mundodonghua.com';

const GENRES = [
  'Acción','Artes Marciales','Aventura','Ciencia Ficción','Comedia','Comida','Cultivación','Demonios',
  'Deportes','Drama','Ecchi','Escolar','Fantasía','Harem','Harem Inverso','Historico','Idols','Juegos',
  'Lucha','Magia','Mechas','Militar','Misterio','Mitología','Música','Parodia','Película','Por Definir',
  'Psicológico','Reencarnación','Romance','Seinen','Shojo','Shonen','Sobrenatural','Sucesos de la Vida',
  'Superpoderes','Suspenso','Terror','Vampiros','Venganza','Viaje a Otro Mundo','Videojuegos','Yaoi','Zombis'
].map(g => ({ v: g, t: g }));

const FILTERS = [
  { id: 'genre', label: 'Género', multi: false, options: GENRES },
  { id: 'status', label: 'Estado', multi: false, options: [
    { v: 'emision', t: 'En Emisión' }, { v: 'finalizadas', t: 'Finalizadas' }, { v: 'recopiladas', t: 'Recopiladas' }
  ] }
];

const HEADERS = { Referer: BASE_URL + '/' };
// .png/.jpg solo se bloquean con o sin query; se mantiene igual que la v8.
const BAD_URL = /(javascript:|data:|blob:|\/cdn-cgi\/|analytics|doubleclick|googlesyndication|googletagmanager|gstatic|googleapis|jquery|bootstrap|cloudflare\.com|facebook|twitter|disqus|fontawesome|\.css(?:\?|$)|\.js(?:\?|$)|\.woff|\.svg|\.png(?:\?|$)|\.jpe?g(?:\?|$)|\.gif(?:\?|$)|\.webp(?:\?|$)|\.ico(?:\?|$))/i;

// ---------- utilidades ----------
function abs(u, base = BASE_URL) { try { return api.abs(String(u || '').trim(), base); } catch (_) { try { return new URL(u, base).href; } catch (__) { return ''; } } }
function txt(e) { return (e?.textContent || '').replace(/\s+/g, ' ').trim(); }
function attr(e, names) { for (const n of names) { const v = e?.getAttribute?.(n); if (v && v.trim()) return v.trim(); } return ''; }
function first(doc, selectors) { for (const s of selectors) { const e = doc.querySelector(s); if (txt(e)) return txt(e); } return ''; }
function imgSrc(im, base) {
  if (!im) return '';
  const raw = attr(im, ['data-src', 'data-lazy-src', 'data-original', 'data-lazy']) ||
    (im.getAttribute('srcset') || '').split(/\s+/)[0] || attr(im, ['src']);
  return raw && !/^data:/i.test(raw) ? abs(raw, base) : '';
}
function cleanTitle(s) {
  return String(s || '').replace(/^(donghua|película|ova|especial)\s+/i, '')
    .replace(/\s*[-–:]?\s*episodio\s+[\d.]+.*$/i, '').replace(/\s+/g, ' ').trim();
}
function epNumberFromUrl(u) {
  const m = String(u || '').replace(/\/+$/, '').match(/\/ver\/[^/]+\/(\d+(?:\.\d+)?)$/i);
  return m ? Number(m[1]) : 0;
}
function seriesFromEpisode(u) {
  const m = String(u || '').match(/\/ver\/([^/?#]+)/i);
  return m ? abs('/donghua/' + m[1]) : '';
}
function slugOf(u) {
  const m = String(u || '').match(/\/(?:donghua|ver)\/([^/?#]+)/i);
  return m ? decodeURIComponent(m[1]) : '';
}

// ---------- red: cola anti-403 + reintentos + caché ----------
// El sitio responde 403 si la petición no parece de un navegador. Se prueba, en orden:
//  1) cabeceras de navegador + Referer,  2) User-Agent de escritorio sin Referer,  3) dominio sin "www".
// Todas las peticiones se espacian (~350 ms) y se reintentan en 403/429/503 y fallos de red.
// Si todo falla, el error dice QUÉ respondió el sitio (en vez de solo "HTTP 403").
const UA_DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const BROWSER = {
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'es-419,es;q=0.9,en;q=0.8',
  'Upgrade-Insecure-Requests': '1'
};

const MIN_GAP_MS = 350;
let nextSlot = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Una sola petición HTTP espaciada por la cola (sin reintentos; los pone quien llama)
async function queuedFetch(url, init) {
  const slot = Math.max(Date.now(), nextSlot);
  nextSlot = slot + MIN_GAP_MS;
  if (slot > Date.now()) await sleep(slot - Date.now());
  return fetch(url, init);
}

// Descarga HTML con los 3 intentos de cabeceras y reintentos en bloqueos
async function fetchPage(path, attemptsRetry = 2) {
  const url = abs(path);
  const attempts = [
    { url, headers: Object.assign({}, BROWSER, { Referer: BASE_URL + '/' }) },
    { url, headers: Object.assign({}, BROWSER, { 'User-Agent': UA_DESKTOP }) },
    { url: url.replace('://www.', '://'), headers: Object.assign({}, BROWSER, { 'User-Agent': UA_DESKTOP }) }
  ];
  let detail = '';
  for (let retry = 0; retry <= attemptsRetry; retry++) {
    for (const at of attempts) {
      try {
        const r = await queuedFetch(at.url, { headers: at.headers });
        const body = await r.text();
        if (r.ok) return body;
        const title = (body.match(/<title[^>]*>([^<]{1,80})/i) || [])[1] || '';
        detail = 'HTTP ' + r.status + (title ? ' – ' + title.trim() : '');
        api.log('[MundoDonghua] ' + at.url + ' -> ' + detail);
        // 403/429/503: merece esperar y reintentar todo el juego de cabeceras
        if ((r.status === 403 || r.status === 429 || r.status === 503) && retry < attemptsRetry) {
          await sleep(1200 * (retry + 1));
          break; // salir del for de cabeceras y reintentar desde la primera
        }
      } catch (e) {
        detail = (e && e.message) || String(e);
        api.log('[MundoDonghua] ' + at.url + ' -> ' + detail);
        if (retry < attemptsRetry) { await sleep(700 * (retry + 1)); break; }
      }
    }
  }
  throw new Error('Mundo Donghua no respondió (' + detail + ')');
}

// Caché corta de páginas GET. Guarda la promesa: dos pantallas que piden lo mismo comparten una petición.
const cache = new Map(); // url -> { t, p }
async function getText(path, ttl = 120000) {
  const url = abs(path);
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = fetchPage(path).catch((e) => { cache.delete(url); throw e; });
  cache.set(url, { t: Date.now(), p });
  if (cache.size > 150) cache.delete(cache.keys().next().value);
  return p;
}
async function get(path) { return new DOMParser().parseFromString(await getText(path), 'text/html'); }

// ---------- listados ----------
// Tarjetas actuales del sitio: div.md-card-grid > div.md-card > a (título .md-card-title, imagen .md-card-img img)
function parseCards(doc, base, episodes = false) {
  const out = [], seen = new Set();
  let anchors = Array.from(doc.querySelectorAll('div.md-card-grid div.md-card > a, div.md-card a[href]'));
  if (!anchors.length) anchors = Array.from(doc.querySelectorAll(episodes ? 'a[href*="/ver/"]' : 'a[href*="/donghua/"]'));
  for (const a of anchors) {
    let url = abs(attr(a, ['href']), base);
    if (!url || /\/donghua\/?$/i.test(url)) continue;
    let sub = '';
    if (/\/ver\//i.test(url)) {
      const n = epNumberFromUrl(url);
      url = seriesFromEpisode(url);
      if (n) sub = 'Episodio ' + n;
    }
    if (!/\/donghua\/[^/]+/i.test(url) || seen.has(url)) continue;
    const card = a.closest('.md-card') || a.closest('article, li, .item, [class*="card"]') || a;
    const img = a.querySelector('img') || card.querySelector('img');
    const title = cleanTitle(
      first(card, ['.md-card-title', 'h5', 'h4', 'h3', 'h2', '.title']) ||
      attr(a, ['title', 'aria-label']) || attr(img, ['alt', 'title']) || txt(a)
    );
    if (!title || title.length < 2) continue;
    seen.add(url);
    out.push({ title, url, cover: imgSrc(img, base), sub });
  }
  return out;
}

// Página N de un listado: usa el enlace real de la paginación (nav.md-pagination); si no existe, prueba /ruta/N
async function listPage(path, page, parser) {
  const doc1 = await get(path);
  const r1 = parser(doc1, BASE_URL);
  if (page <= 1) return r1;
  let href = '';
  for (const a of Array.from(doc1.querySelectorAll('nav.md-pagination a, .pagination a, a.page-link'))) {
    if (txt(a) === String(page)) { href = attr(a, ['href']); break; }
  }
  const candidates = href ? [href] : [path.replace(/\/+$/, '') + '/' + page];
  for (const c of candidates) {
    try {
      const r = parser(await get(c), BASE_URL);
      // Si el sitio ignora el número y devuelve lo mismo, no hay más páginas
      if (r.length && (!r1.length || r[0].url !== r1[0].url)) return r;
    } catch (_) {}
  }
  return [];
}

async function firstWorking(paths, page, parser) {
  let lastErr = null;
  for (const p of paths) {
    try { const r = await listPage(p, page, parser); if (r.length) return r; } catch (e) { lastErr = e; }
  }
  if (lastErr && page <= 1) throw lastErr;
  return [];
}

// ---------- relacionados ----------
// Las temporadas son fichas separadas ("Tales of Demons and Gods 9", "... 10", "Película"...).
// Se busca el nombre base en el propio sitio y se devuelven con su enlace para abrirlas directo.
function baseTitle(t) {
  let s = String(t || '').replace(/\s*\((?:19|20)\d{2}\)\s*$/, '').trim();
  for (let i = 0; i < 2; i++) {
    s = s.replace(/\s*[:\-–]?\s*(?:temporada|season|parte|part)\s*\d+\s*$/i, '')
      .replace(/\s*[:\-–]?\s*(?:\d{1,2}(?:st|nd|rd|th)?\s*season)\s*$/i, '')
      .replace(/\s+(?:\d{1,3}|[IVX]{1,4})\s*$/, '')
      .replace(/\s*[:\-–]\s*(?:película|movie|especial|ova|ona)\b.*$/i, '').trim();
  }
  return s;
}
function relationLabel(t, base) {
  const rest = String(t).slice(base.length).trim().replace(/^[:\-–\s]+/, '');
  if (!rest) return 'Temporada 1';
  if (/pel[ií]cula|movie/i.test(rest)) return 'Película';
  if (/especial|ova|ona/i.test(rest)) return 'Especial';
  const n = rest.match(/(?:temporada|season|parte|part)?\s*(\d{1,3}|[IVX]{1,4})\b/i);
  return n ? 'Temporada ' + n[1] : 'Relacionado';
}
async function relatedOf(title, pageUrl, doc) {
  const selfKey = pageUrl.replace(/\/+$/, '');
  const out = [], byUrl = new Map();
  const push = it => {
    const k = it.url.replace(/\/+$/, '');
    if (k === selfKey) return;
    const prev = byUrl.get(k);
    if (prev) {
      // Si el bloque del sitio lo marcó genérico, se mejora la etiqueta (Temporada N / Película...)
      if (prev.relation === 'Relacionado' && it.relation !== 'Relacionado') prev.relation = it.relation;
      if (!prev.cover && it.cover) prev.cover = it.cover;
      return;
    }
    byUrl.set(k, it); out.push(it);
  };
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

  // 1) Bloque propio de la ficha (si existe)
  for (const a of Array.from(doc.querySelectorAll('[class*="relacion"] a[href*="/donghua/"], [class*="related"] a[href*="/donghua/"]'))) {
    const img = a.querySelector('img');
    const t = cleanTitle(first(a, ['.md-card-title', 'h5', 'h4', 'h3']) || attr(img, ['alt']) || txt(a));
    if (t) push({ title: t, url: abs(attr(a, ['href']), pageUrl), cover: imgSrc(img, pageUrl), relation: 'Relacionado' });
  }

  // 2) Misma saga: se busca por varias consultas (la búsqueda del sitio falla con comas/puntuación
  //    o con títulos largos) y se filtra por nombre base normalizado o por el slug de la URL.
  const base = baseTitle(title);
  const nb = norm(base);
  const slug = slugOf(pageUrl);
  const baseSlug = slug.replace(/-(?:temporada-|season-)?\d{1,3}$/i, '').replace(/-(?:i{1,3}|iv|v|vi{0,3}|ix|x)$/i, '');
  const sameSaga = it => {
    const nt = norm(it.title);
    if (nb && (nt === nb || nt.startsWith(nb + ' '))) return true;
    const sl = slugOf(it.url);
    return !!baseSlug && baseSlug.length >= 4 && (sl === baseSlug || sl.startsWith(baseSlug + '-'));
  };
  const words = nb.split(' ').filter(Boolean);
  const queries = [];
  const addQ = q => { q = q.trim(); if (q.length >= 3 && !queries.includes(q)) queries.push(q); };
  addQ(nb);                                   // "please spare my life" (sin comas)
  if (words.length > 3) addQ(words.slice(0, 3).join(' '));
  if (words.length > 2) addQ(words.slice(0, 2).join(' '));
  addQ(words.slice().sort((x, y) => y.length - x.length)[0] || '');  // palabra más larga
  const triedSlugs = new Set(); // evita repetir trabajo sobre una misma saga ya resuelta
  for (const q of queries) {
    let found = [];
    try { found = parseCards(await get('/busquedas/' + encodeURIComponent(q)), BASE_URL); } catch (_) { continue; }
    let hits = 0;
    for (const it of found) {
      if (!sameSaga(it)) continue;
      const sl = slugOf(it.url);
      if (sl && triedSlugs.has(sl)) { hits++; continue; }
      if (sl) triedSlugs.add(sl);
      hits++;
      push({ title: it.title, url: it.url, cover: it.cover, relation: relationLabel(it.title, base) });
    }
    // Con una consulta que ya devolvió la saga basta; si no, se prueba la siguiente
    if (hits >= 2) break;
  }

  const num = r => { const m = r.relation.match(/Temporada (\d+)/); return m ? Number(m[1]) : r.relation === 'Película' ? 500 : 900; };
  return out.sort((a, b) => num(a) - num(b)).slice(0, 20);
}

// ---------- desempaquetador P.A.C.K.E.R. (sin ejecutar código del sitio) ----------
const ALPHA62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
function unbase(word, base) {
  if (base <= 36) return parseInt(word, base);
  let n = 0;
  for (const ch of word) { const i = ALPHA62.indexOf(ch); if (i < 0) return NaN; n = n * base + i; }
  return n;
}
function unpackOnce(source) {
  const out = [];
  const re = /\}\s*\(\s*(['"])((?:\\.|(?!\1)[\s\S])*?)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])((?:\\.|(?!\5)[\s\S])*?)\5\.split\(\s*['"]\|['"]\s*\)/g;
  let m;
  while ((m = re.exec(source))) {
    const payload = m[2].replace(/\\(['"\\])/g, '$1');
    const radix = Number(m[3]), count = Number(m[4]);
    const words = m[6].split('|');
    if (!radix || words.length < Math.min(count, 1)) continue;
    out.push(payload.replace(/\b\w+\b/g, w => {
      const i = unbase(w, radix);
      const r = Number.isFinite(i) ? words[i] : undefined;
      return r !== undefined && r !== '' ? r : w;
    }));
  }
  return out;
}
function unpackAll(source) {
  let pending = [String(source || '')], done = [];
  for (let depth = 0; depth < 4 && pending.length; depth++) {
    const next = [];
    for (const s of pending) for (const u of unpackOnce(s)) { done.push(u); if (/eval\(function\(p,a,c,k,e/.test(u)) next.push(u); }
    pending = next;
  }
  return done;
}

// ---------- servidores ----------
const TABS = [
  { mark: 'amagi_tab', label: 'VOE', test: () => true },
  { mark: 'fmoon_tab', label: 'Filemoon', test: () => true },
  { mark: 'vhide_tab', label: 'VidHide', test: u => /vidhide|vhide|filelions|dhtpre|smoothpre|peytonepre|earnvids/i.test(u) },
  { mark: 'swish_tab', label: 'StreamWish', test: u => /wish|swhoi|swdyu|strwish/i.test(u) },
  { mark: 'asura_tab', label: 'Asura', test: u => /redirector|m3u8/i.test(u), hls: true },
  { mark: 'protea_tab', label: 'Protea', test: () => true }
];
function hostLabel(u) {
  const s = u.toLowerCase();
  if (/voe|v-o-e/.test(s)) return 'VOE';
  if (/filemoon|moonplayer|fmoon/.test(s)) return 'Filemoon';
  if (/vidhide|filelions|dhtpre|smoothpre|earnvids/.test(s)) return 'VidHide';
  if (/wish|swhoi|swdyu/.test(s)) return 'StreamWish';
  if (/redirector|mdnemonicplayer|nemonicplayer/.test(s)) return 'Asura';
  if (/dood|d0000|ds2play/.test(s)) return 'Doodstream';
  if (/streamtape|strtape/.test(s)) return 'Streamtape';
  if (/mp4upload/.test(s)) return 'Mp4upload';
  if (/dailymotion/.test(s)) return 'Dailymotion';
  if (/ok\.ru/.test(s)) return 'Okru';
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return 'Servidor'; }
}
function typeOf(u) { return /\.m3u8(?:\?|$)/i.test(u) ? 'hls' : /\.mp4(?:\?|$)/i.test(u) ? 'mp4' : 'embed'; }

// mundodonghua.com sale de JUNK cuando la URL es el stream HLS propio (redirector / .m3u8),
// para no descartar el servidor Asura.
function isJunk(u) {
  if (/redirector|\.m3u8(?:\?|$)/i.test(u)) return false;
  return /(schema\.org|w3\.org|youtube\.com|youtu\.be|t\.me|discord|whatsapp|histats|clarity\.ms|yandex|gravatar|adsterra|popads|propeller|exoclick|mundodonghua\.com)/i.test(u);
}
function playerLike(u) {
  if (isJunk(u) || BAD_URL.test(u)) return false;
  if (/\.(?:m3u8|mp4)(?:\?|$)/i.test(u)) return true;
  if (/\/(?:e|embed|embed-[\w-]+|v|f|d|play|player|watch|stream|iframe|video|videos)\/[\w-]/i.test(u)) return true;
  return /voe|filemoon|moon|vidhide|vhide|wish|dood|streamtape|mp4upload|dailymotion|ok\.ru|earnvids|filelions|streamhg|vidguard|mixdrop|lulustream|vtube|krakenfiles/i.test(u);
}
const TAB_NAMES = { amagi: 'VOE', fmoon: 'Filemoon', vhide: 'VidHide', swish: 'StreamWish', asura: 'Asura', protea: 'Protea', dmpro: 'Dmpro' };
const niceTab = k => TAB_NAMES[k] || (k.charAt(0).toUpperCase() + k.slice(1));
// Enlaces del propio sitio que NO son reproductores
const INTERNAL_PAGE = /mundodonghua\.com\/(?:ver\/|donghua\/|genero\/|lista-|busquedas|assets|static|img|images|css|js|cdn-cgi|login|registro|contacto)/i;
const JUNK_EXT = /\.(?:css|js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf)(?:\?|$)/i;
const LINK_RE = /https?:\/\/[\w.-]+(?:\.[\w-]+)+(?:[\w.,@?^=%&:/~+#!-]*[\w@?^=%&/~+#-])?/gi;

return {
  id: 'mundodonghua',
  name: 'Mundo Donghua',
  version: 9,
  baseUrl: BASE_URL,
  filters: FILTERS,

  // Catálogo completo (página principal del módulo y "Cargar más")
  async home(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    return firstWorking(['/lista-donghuas', '/lista-donghuas/1'], p, parseCards);
  },

  // Últimos episodios publicados (cada uno abre su serie)
  async latest(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    return firstWorking(['/lista-episodios', '/lista-episodios/1'], p, (d, b) => parseCards(d, b, true));
  },

  async search(query = '', page = 1, filters = {}) {
    const q = String(query || '').trim(), p = Math.max(1, Number(page) || 1);
    const one = v => (Array.isArray(v) ? v[0] : v) || '';
    const genre = one(filters.genre), status = one(filters.status);
    if (q) {
      const e = encodeURIComponent(q);
      return firstWorking([`/busquedas/${e}`, `/busquedas?q=${e}`], p, parseCards);
    }
    if (genre) return firstWorking([`/genero/${encodeURIComponent(genre)}`], p, parseCards);
    if (status) {
      const path = status === 'emision' ? '/lista-donghuas-emision'
        : status === 'finalizadas' ? '/lista-donghuas-finalizadas' : '/lista-donghuas-recopiladas';
      return firstWorking([path], p, parseCards);
    }
    return this.home(p);
  },

  async details(url) {
    let pageUrl = abs(url);
    if (/\/ver\//i.test(pageUrl)) pageUrl = seriesFromEpisode(pageUrl) || pageUrl;
    const doc = await get(pageUrl);
    const title = first(doc, ['h1.md-detail-title', '.ls-title-serie', 'h1']) || 'Mundo Donghua';
    const cover = attr(doc.querySelector('meta[property="og:image"]'), ['content']) ||
      imgSrc(doc.querySelector('div.md-detail-poster img, .poster img, article img'), pageUrl);
    const description = first(doc, ['p.md-detail-synopsis', 'p.text-justify.fc-dark', '.sinopsis', '.synopsis', 'main p']);
    let genres = Array.from(doc.querySelectorAll('div.md-genres-block a.md-genre-tag, a.md-genre-tag')).map(txt);
    if (!genres.length) genres = Array.from(doc.querySelectorAll('a[href*="/genero/"]')).map(txt);
    const status = first(doc, ['span.md-emision-badge']);

    // Solo episodios de ESTA serie (la página también enlaza episodios de otras en barras laterales)
    const slug = slugOf(pageUrl);
    let links = Array.from(doc.querySelectorAll('ul.md-episode-list li.md-episode-item a.md-ep-link, ul.md-episode-list a[href*="/ver/"], ul.donghua-list a[href*="/ver/"]'));
    if (!links.length) links = Array.from(doc.querySelectorAll('a[href*="/ver/"]'));
    const map = new Map();
    let maxNum = 0;
    const noNum = [];
    for (const a of links) {
      const u = abs(attr(a, ['href']), pageUrl);
      if (!u || map.has(u)) continue;
      if (slug && slugOf(u) !== slug) continue;
      const n = epNumberFromUrl(u);
      if (n) { map.set(u, { number: n, title: `Episodio ${n}`, url: u }); if (n > maxNum) maxNum = n; }
      else noNum.push(u); // sin número en la URL: se numeran al final, sin pisar a los demás
    }
    for (const u of noNum) {
      if (map.has(u)) continue;
      maxNum += 1;
      map.set(u, { number: maxNum, title: `Episodio ${maxNum}`, url: u });
    }
    const episodes = Array.from(map.values()).sort((a, b) => a.number - b.number);

    // Año acotado al bloque de la ficha (sinopsis/detalle), no a todo el body (footer, recomendados)
    const info =
      doc.querySelector('.md-detail, .md-detail-info, .md-detail-synopsis, article, main') ||
      doc.body || doc.documentElement;
    const ym = (info.textContent || '').match(/\b(19[5-9]\d|20[0-4]\d)\b/);

    let related = [];
    try { related = await relatedOf(title, pageUrl, doc); } catch (_) {}
    return {
      title, cover: cover ? abs(cover, pageUrl) : '', description: description || '',
      genres: [...new Set(genres.filter(Boolean))], status, year: ym ? Number(ym[1]) : undefined, episodes, related
    };
  },

  async videos(episodeUrl) {
    const pageUrl = abs(episodeUrl);
    const raw = await fetchPage(pageUrl); // sin caché larga: los enlaces de los servidores caducan
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    const results = [], seen = new Set();
    const add = (url, label, extra = {}) => {
      url = String(url || '').replace(/\\\//g, '/').replace(/&amp;/g, '&').trim();
      if (url.startsWith('//')) url = 'https:' + url;
      if (!/^https?:\/\//i.test(url) || BAD_URL.test(url)) return;
      const key = url.replace(/\/$/, '').split('#')[0];
      if (seen.has(key) || key === pageUrl.replace(/\/$/, '')) return;
      seen.add(key);
      results.push(Object.assign({ label: label || hostLabel(url), url, type: typeOf(url), referer: BASE_URL + '/', headers: { Referer: BASE_URL + '/' } }, extra));
    };

    // 1) Los reproductores (VOE, Filemoon, VidHide, StreamWish, Asura...) están en scripts empaquetados
    //    o, en algunos episodios, en scripts normales / cadenas base64 (atob). Se revisan todos.
    const harvest = (codeRaw) => {
      const code = String(codeRaw || '').replace(/\\\//g, '/');
      const decoded = [];
      for (const m of code.matchAll(/atob\(\s*['"]([A-Za-z0-9+/=]{16,})['"]\s*\)/g)) {
        try { decoded.push(atob(m[1])); } catch (_) {}
      }
      const all = code + '\n' + decoded.join('\n');

      // Pestañas de servidor de este bloque (VOE, Filemoon, VidHide, Dmpro...) y en qué posición del código están
      const pos = [...all.matchAll(/\b([a-z0-9]+)_(?:tab|player|play)\b/gi)].map(m => ({ k: m[1].toLowerCase(), i: m.index })).filter(p => !['bg', 'toggle'].includes(p.k)); // bg_player.jpg y toggle_player no son servidores
      const markers = [...new Set(pos.map(p => p.k))];
      const tabs = TABS.filter(t => all.includes(t.mark));
      const unknown = markers.filter(k => !TABS.some(t => t.mark === k + '_tab'));
      const soloDesconocida = !tabs.length && unknown.length === 1 ? unknown[0] : '';
      // Con varias pestañas en el mismo bloque, cada enlace se asigna a la pestaña más cercana
      const cercana = (idx) => {
        let prev = null;
        for (const p of pos) if (p.i <= idx) prev = p;
        if (prev && idx - prev.i < 600) return prev.k;
        const next = pos.find(p => p.i > idx && p.i - idx < 300);
        return next ? next.k : '';
      };
      const utilizable = (u) => !BAD_URL.test(u) && !JUNK_EXT.test(u) && !isJunk(u.replace(/mundodonghua\.com/i, ''));

      for (const um of all.matchAll(LINK_RE)) {
        const u = um[0];
        if (/mundodonghua\.com/i.test(u) && !/redirector/i.test(u)) continue; // páginas del propio sitio
        const clave = pos.length > 1 ? cercana(um.index) : '';
        let tab, label;
        if (clave) {
          tab = TABS.find(t => t.mark === clave + '_tab') || null;
          label = niceTab(clave);
        } else {
          tab = tabs.length === 1 ? (tabs[0].test(u) ? tabs[0] : null) : tabs.find(t => t.mark !== 'amagi_tab' && t.mark !== 'fmoon_tab' && t.mark !== 'protea_tab' && t.test(u));
          label = tab ? tab.label : soloDesconocida ? niceTab(soloDesconocida) : hostLabel(u);
        }
        if (tab && tab.hls) add(u, label, { type: 'hls', headers: { Referer: BASE_URL + '/', Origin: BASE_URL } });
        else if (tab || playerLike(u) || ((clave || soloDesconocida) && utilizable(u))) add(u, label);
      }

      // Dailymotion: a veces el enlace se arma con el id suelto ("...video=" + "x8abc12")
      if (/dailymotion/i.test(all)) {
        for (const m of all.matchAll(/(?:video=|\/video\/)\s*['"]?\s*\+?\s*['"]?(x[a-z0-9]{5,8})\b/gi)) {
          const k = pos.length > 1 ? cercana(m.index) : soloDesconocida;
          add('https://www.dailymotion.com/embed/video/' + m[1], k ? niceTab(k) : 'Dailymotion');
        }
      }
      if (markers.length) api.log('[MundoDonghua] pestañas en el bloque: ' + markers.join(', '));
    };
    // Dmpro (y otros) no traen el enlace en la página: el script, al tocar el reproductor, pide
    //   GET /api_donghua.php?slug=<token>  ->  JSON  ->  iframe src = https://www.mundodonghua.com/player/ + json[i].url
    // Aquí se hace esa misma petición con el token que viene en el script de ESTE episodio.
    const dynamicServers = async (codes) => {
      for (const code of codes) {
        for (const m of code.matchAll(/\$\.ajax\(\{\s*url:\s*"([^"]+)"\s*,\s*data:\s*\{([^}]*)\}\s*,\s*type:\s*"(GET|POST)"/gi)) {
          try {
            const trozo = code.slice(m.index, m.index + 1200);
            const pares = [...m[2].matchAll(/"([^"]+)"\s*:\s*"([^"]*)"/g)].map(p => [p[1], p[2]]);
            const qs = pares.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
            const dest = trozo.match(/\.attr\(\s*"src"\s*,\s*"([^"]+)"\s*\+\s*\w+\[\w+\]\["([^"]+)"\]/);
            const prefijo = dest ? dest[1] : BASE_URL + '/player/';
            const campo = dest ? dest[2] : 'url';
            const quien = (code.match(/\$\("#([a-z0-9]+?)_?play"\)/i) || [])[1] || '';
            const etiqueta = quien ? niceTab(quien.toLowerCase()) : 'Servidor';
            const cab = {
              Referer: pageUrl,
              'X-Requested-With': 'XMLHttpRequest',
              Accept: 'application/json, text/javascript, */*; q=0.01',
              'Accept-Language': BROWSER['Accept-Language']
            };
            const apiUrl = abs(m[1], pageUrl);
            // Por la cola anti-rate-limit, para no disparar un 403 por ráfaga
            const r = m[3].toUpperCase() === 'POST'
              ? await queuedFetch(apiUrl, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, cab), body: qs })
              : await queuedFetch(apiUrl + (apiUrl.includes('?') ? '&' : '?') + qs, { headers: cab });
            const body = await r.text();
            if (!r.ok) { api.log('[MundoDonghua] ' + etiqueta + ': API respondió HTTP ' + r.status); continue; }
            let json;
            try { json = JSON.parse(body); } catch (_) { api.log('[MundoDonghua] ' + etiqueta + ': respuesta no es JSON: ' + body.slice(0, 80)); continue; }
            const items = Array.isArray(json) ? json : Object.values(json || {});
            for (const it of items) {
              const v = it && typeof it === 'object' ? it[campo] : it;
              if (!v) continue;
              add(/^https?:\/\//i.test(String(v)) ? String(v) : prefijo + String(v).replace(/^\/+/, ''), etiqueta);
            }
          } catch (e) {
            api.log('[MundoDonghua] servidor por API falló -> ' + ((e && e.message) || e));
          }
        }
      }
    };

    const codes = unpackAll(raw);
    for (const code of codes) harvest(code);
    await dynamicServers(codes);
    if (results.length < 3) harvest(raw); // respaldo: scripts sin empaquetar

    // 2) Respaldo: iframes / data-* visibles en la página
    if (!results.length) {
      for (const el of Array.from(doc.querySelectorAll('iframe[src], iframe[data-src], [data-src], [data-url], [data-embed], [data-player], [data-video]'))) {
        const hint = attr(el, ['data-server', 'data-name', 'title']) || '';
        for (const k of ['src', 'data-src', 'data-url', 'data-embed', 'data-player', 'data-video']) {
          const v = attr(el, [k]);
          if (v && /voe|filemoon|vidhide|wish|dood|streamtape|mp4upload|embed|player|\/e\//i.test(v)) add(abs(v, pageUrl), hint && hint.length < 30 ? hint : '');
        }
      }
    }

    if (!results.length) {
      api.log('[MundoDonghua] sin servidores en ' + pageUrl + ' (scripts empaquetados: ' + codes.length + ')');
      throw new Error('No se encontraron servidores para este episodio');
    }
    api.log('[MundoDonghua] ' + results.length + ' servidores: ' + results.map(r => r.label).join(', '));
    const order = ['Dmpro', 'VOE', 'Filemoon', 'StreamWish', 'VidHide', 'Asura'];
    results.sort((a, b) => {
      const ia = order.indexOf(a.label), ib = order.indexOf(b.label);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    return results;
  }
};
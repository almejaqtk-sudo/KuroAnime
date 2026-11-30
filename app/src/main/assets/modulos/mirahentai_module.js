const BASE_URL = 'https://www.mirahentai.net';
const SITE_HOST = 'mirahentai.net';

// Los identificadores de género siguen el orden del selector de /animes.
const GENRES = [
  'Accion','Ahegao','anal','BBW','BDSM','Bondage','Casadas','Castellano','Comedia',
  'Demonios','Drama','ecchi','Enfermeras','Escolar','Felacion','furry','Futanari',
  'Gals','Hardcore','Harem','Incesto','Jovencita','Juegos Sexuales','Latino','Maids',
  'Masturbacion','mil','Milfs','Monstruos','Netorare','Ninfomania','NTR','Orgias',
  'Psicológico','Romance','Sin censura','softcore','Succubus','Sumisión','Teacher',
  'Tentaculos','Terror','Tetonas','Tsundere','Vanila','Virgen','Waifus','Yaoi','Yuri'
].map((t, i) => ({ v: String(i + 1), t }));

const FILTERS = [
  { id: 'genre', label: 'Género', multi: false, options: GENRES },
  { id: 'status', label: 'Estado', multi: false, options: [
    { v: 'emision', t: 'En emisión' },
    { v: 'finalizado', t: 'Finalizado' },
    { v: 'estreno', t: 'Estreno' }
  ] },
  { id: 'year', label: 'Año', multi: false, options: Array.from({ length: 33 }, (_, i) => {
    const y = 2026 - i; return { v: String(y), t: String(y) };
  }) }
];

/* ------------------------------------------------------------------ */
/*  Utilidades generales                                               */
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
function imageOf(card, base) {
  const img = card.querySelector('img');
  const raw = attr(img, ['data-src','data-lazy-src','data-original','src']);
  return raw ? abs(raw, base) : '';
}
function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}
function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return ''; }
}
function hostIs(host, list) { return list.some(d => host === d || host.endsWith('.' + d)); }
// Misma URL aunque cambie www, la barra final, el #hash o el ?query (para comparar páginas)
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

/* ------------------------------------------------------------------ */
/*  Listados (home / búsqueda)                                         */
/* ------------------------------------------------------------------ */
function parseList(doc, base) {
  const links = Array.from(doc.querySelectorAll('a[href*="/anime/"]'));
  const out = [], seen = new Set();
  for (const a of links) {
    const href = attr(a, ['href']);
    if (!href || href.includes('/ver/')) continue;
    const url = abs(href, base);
    const key = normUrl(url);
    if (!url || seen.has(key)) continue;
    const card = a.closest('article, .item, .anime, .anime-item, .post, .card, li, .col') || a.parentElement;
    const img = card?.querySelector('img') || a.querySelector('img');
    const title = text(card?.querySelector('h2,h3,h4,.title,.name')) || attr(a, ['title','aria-label']) || attr(img, ['alt']) || text(a);
    if (!title || title.length < 2) continue;
    seen.add(key);
    out.push({ title, url, cover: imageOf(card || a, base), sub: text(card?.querySelector('.genre,.genres,.type,.meta,.year')) || undefined });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Episodios (sin repetidos y sin episodios de otros animes)          */
/* ------------------------------------------------------------------ */
function numberFrom(value) {
  const m = String(value || '').match(/(?:episodio|cap[ií]tulo|capitulo|cap|ep)[\s\-_]*(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) : 0;
}
// El número se toma primero de la URL (más fiable) y luego del texto del enlace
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
  const m = String(label || '').match(/^\s*(\d+(?:\.\d+)?)\s*$/);
  return m ? Number(m[1]) : 0;
}
function slugOf(url) {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    const i = parts.lastIndexOf('anime');
    return (i >= 0 ? parts[i + 1] : parts[parts.length - 1] || '').toLowerCase();
  } catch (_) { return ''; }
}
// Zonas de la página donde salen "últimos episodios" / "recomendados" de OTROS animes
const OTHER_AREAS = 'header, footer, nav, aside, .sidebar, .widget, .related, .recommended, .recomendados, .latest, .ultimos, .recent, .slider, .swiper, .carousel';

function groupEpisodes(entries, slug) {
  // entries: [{ url, label, n, outside }]
  let pool = entries.filter(x => x.outside);
  if (!pool.length) pool = entries;
  if (slug) {
    const same = pool.filter(x => x.url.toLowerCase().includes(slug));
    if (same.length) pool = same;
  }
  // Sin números en ningún enlace: se numeran por orden de aparición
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
    // Si hay varias URLs del mismo episodio (latino / castellano / sub), la primera es la principal
    // y las demás se guardan en "alts" para sumar sus servidores en videos().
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
    const label = text(a) || attr(a, ['title','aria-label']);
    entries.push({ url, label, n: episodeNumber(url, label), outside: !a.closest(OTHER_AREAS) });
  }
  return groupEpisodes(entries, slugOf(detailUrl));
}

/* ------------------------------------------------------------------ */
/*  Servidores de video                                                */
/* ------------------------------------------------------------------ */
const SKIP_DOMAINS = [
  'google.com','googletagmanager.com','google-analytics.com','googlesyndication.com','doubleclick.net',
  'facebook.com','twitter.com','x.com','instagram.com','t.me','telegram.me','telegram.org','discord.gg',
  'discord.com','whatsapp.com','youtube.com','youtu.be','histats.com','cloudflare.com','jquery.com',
  'bootstrapcdn.com','fontawesome.com','gstatic.com','googleapis.com','tsyndicate.com','exoclick.com',
  'juicyads.com','trafficjunky.com','adsterra.com','disqus.com','gravatar.com','w3.org','schema.org',
  'mediafire.com','mega.nz','mega.io','patreon.com','ko-fi.com','paypal.com','github.com'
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

// Pixeldrain /u/ID -> descarga directa; Google Drive /view -> /preview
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
  // Hosts desconocidos: solo si la ruta parece de reproductor
  return /\/(?:embed|player|reproductor|e|v|f|video|play)(?:[\/\-.]|$)/i.test(path);
}

// Texto crudo (atributo, script, JSON...) -> URL absoluta o ''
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

// Todas las URLs (y cadenas base64 que parecen URL) dentro de un texto
function urlsIn(str) {
  const s = unesc(str);
  const out = [];
  for (const m of s.match(/(?:https?:)?\/\/[^\s"'<>`\\)]+/gi) || []) out.push(m.replace(/[,;.]+$/, ''));
  for (const m of s.match(/(?:aHR0|PGlmcm|PElGUk)[A-Za-z0-9+/_-]{16,}={0,2}/g) || []) out.push(m);
  return out;
}

function hintOf(el) {
  if (!el) return '';
  const cands = [attr(el, ['data-server','data-name','data-title','data-label','aria-label','title'])];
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
      attr(n, ['data-lang','data-language','data-audio','data-tab','aria-controls']));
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

// Pares {nombre, url} dentro de scripts: "server":"Streamwish","url":"..."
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

// Desempaqueta el JS "p,a,c,k,e,d" que usan muchos reproductores (StreamWish, Filemoon, VidHide...)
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

// Abre la página del reproductor y busca el video directo (m3u8/mp4) y reproductores anidados
async function resolveEmbed(url, referer) {
  const html = await withTimeout(api.text(url, { headers: { Referer: referer } }), 12000);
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
  // iframes anidados de otro dominio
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
  version: 2,
  baseUrl: BASE_URL,
  filters: FILTERS,

  async home(page = 1) {
    const urls = page > 1
      ? [`/animes?page=${page}&order=created`, `/animes?page=${page}`]
      : ['/', '/animes?order=created'];
    for (const path of urls) {
      try { const doc = await api.html(abs(path)); const items = parseList(doc, BASE_URL); if (items.length) return items; } catch (_) {}
    }
    return [];
  },

  async search(query = '', page = 1, filters = {}) {
    const params = new URLSearchParams();
    const genre = Array.isArray(filters.genre) ? filters.genre[0] : filters.genre;
    const status = Array.isArray(filters.status) ? filters.status[0] : filters.status;
    const year = Array.isArray(filters.year) ? filters.year[0] : filters.year;
    if (genre) params.append('genre[]', String(genre));
    if (status) params.set('status', String(status));
    if (year) params.set('year', String(year));
    if (query && String(query).trim()) params.set('search', String(query).trim());
    params.set('order', 'created');
    params.set('page', String(page));
    const urls = [`/animes?${params.toString()}`, `/animes?search=${encodeURIComponent(query || '')}&page=${page}`];
    for (const path of urls) {
      try { const doc = await api.html(abs(path)); const items = parseList(doc, BASE_URL); if (items.length) return items; } catch (_) {}
    }
    return [];
  },

  async details(url) {
    const pageUrl = abs(url);
    // Una sola petición: se descarga el HTML y se parsea aquí mismo
    const html = await api.text(pageUrl);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const title = firstText(doc, ['h1','.entry-title','.anime-title','main h1']) || 'MiraHentai';
    const coverEl = doc.querySelector('meta[property="og:image"]');
    const coverRaw = attr(doc.querySelector('.poster img, .cover img, .anime-image img, main img, img'), ['data-src','src']) || attr(coverEl, ['content']);
    const description = firstText(doc, ['.description','.synopsis','.summary','.anime-description','article p','main p']) ||
      attr(doc.querySelector('meta[property="og:description"], meta[name="description"]'), ['content']);
    const genres = Array.from(doc.querySelectorAll('a[href*="genre"], a[href*="/genero/"], .genres a, .genre a'))
      .map(text).filter(Boolean);
    const meta = text(doc.body);
    const ym = meta.match(/\b(19\d{2}|20\d{2})\b/);
    let status;
    if (/en emisi[oó]n/i.test(meta)) status = 'En emisión';
    else if (/finalizado|completado/i.test(meta)) status = 'Finalizado';
    else if (/estreno/i.test(meta)) status = 'Estreno';

    let episodes = parseEpisodes(doc, pageUrl, pageUrl);
    // Respaldo para enlaces de capítulos serializados en el HTML (dentro de scripts)
    if (!episodes.length && html) {
      const entries = [];
      const re = /href=\\?["']([^"'\\]*\/ver\/[^"'\\]+)\\?["']/gi; let m;
      while ((m = re.exec(unesc(html)))) {
        const u = abs(m[1], pageUrl);
        entries.push({ url: u, label: '', n: episodeNumber(u, ''), outside: true });
      }
      episodes = groupEpisodes(entries, slugOf(pageUrl));
    }
    api.log(`[mirahentai] details ${pageUrl}: ${episodes.length} episodios`);
    return { title, cover: coverRaw ? abs(coverRaw, pageUrl) : '', description, genres: [...new Set(genres)], year: ym ? Number(ym[1]) : undefined, status, episodes };
  },

  async videos(episodeUrl, ctx) {
    const pageUrl = abs(episodeUrl);
    // Además de la página principal, se leen las URLs alternativas del mismo episodio
    // (latino / castellano / sub) para juntar todos sus servidores.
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

    const htmls = await Promise.all(pages.map(p => api.text(p).catch(() => '')));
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

    // Se abre cada reproductor (máx. 8) para sacar el video directo y reproductores anidados
    const targets = embeds.slice(0, 8);
    const resolved = await Promise.all(targets.map(t =>
      resolveEmbed(t.f.url, t.f.page).catch(() => ({ direct: [], nested: [] }))));
    resolved.forEach((r, i) => {
      const { f, label } = targets[i];
      for (const d of r.direct) push(d.url, `${label} (directo)`, videoType(d.url), f.lang, d.referer);
      for (const n of r.nested) push(n, nameFor(n, ''), 'embed', f.lang, f.url);
    });
    api.log(`[mirahentai] videos: ${results.length} servidores`);
    return results;
  }
};

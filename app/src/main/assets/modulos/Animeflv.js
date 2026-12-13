// AnimeFLV (animeflv.one) — módulo para KuroAnime
// v3: catálogo con filtros (género / tipo / estado), búsqueda, últimos episodios, ficha, episodios y servidores.
const MIRRORS = ['https://vww.animeflv.one', 'https://www.animeflv.one', 'https://animeflv.one'];
let BASE_URL = MIRRORS[0];

// ---------- filtros ----------
const GENRE_NAMES = [
  'Acción', 'Aenime', 'Anime Latino', 'Artes Marciales', 'Aventura', 'Aventuras', 'Blu-ray', 'Carreras', 'Castellano',
  'Ciencia Ficción', 'Comedia', 'Comida', 'Cyberpunk', 'Demencia', 'Dementia', 'Demonios', 'Deportes', 'Drama', 'Ecchi',
  'Escolares', 'Escuela', 'Espacial', 'Fantasía', 'Gore', 'Harem', 'Historia paralela', 'Historico', 'Horror', 'Infantil',
  'Josei', 'Juegos', 'Latino', 'Lucha', 'Magia', 'Mecha', 'Militar', 'Misterio', 'Monogatari', 'Música', 'Parodia',
  'Parodias', 'Policía', 'Psicológico', 'Recuentos de la vida', 'Recuerdos de la vida', 'Romance', 'Samurai', 'Seinen',
  'Shojo', 'Shonen', 'Shoujo', 'Shounen', 'Shounen Ai', 'Sobrenatural', 'Superpoderes', 'Suspenso', 'Terror', 'Vampiros',
  'Yaoi', 'Yuri'
];
function slugify(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
const FILTERS = [
  { id: 'genre', label: 'Género', multi: false, options: GENRE_NAMES.map((n) => ({ v: slugify(n), t: n })) },
  {
    id: 'type', label: 'Tipo', multi: false,
    options: [{ v: 'anime', t: 'Anime' }, { v: 'pelicula', t: 'Película' }, { v: 'especial', t: 'Especial' }, { v: 'ova', t: 'OVA' }]
  },
  {
    id: 'status', label: 'Estado', multi: false,
    options: [{ v: 'en-emision', t: 'En emisión' }, { v: 'finalizado', t: 'Finalizado' }, { v: 'proximamente', t: 'Próximamente' }]
  }
];

const BAD = /(javascript:|data:|blob:|\/cdn-cgi\/|doubleclick|googlesyndication|googletagmanager|google-analytics|analytics|facebook|twitter|disqus|imgur|somoskudasai|\.css(?:\?|$)|\.js(?:\?|$)|\.woff|\.svg|\.png(?:\?|$)|\.jpe?g(?:\?|$)|\.gif(?:\?|$)|\.webp(?:\?|$)|\.ico(?:\?|$)|\.mp3(?:\?|$))/i;
const VIDEO_HOSTS = /(filemoon|filemooon|moonplayer|moonmov|bysekoze|bysezejataos|bysesukior|bysejikuar|f51rm|files\.im|dood|d0000|d0o0d|ds2play|ds2video|dsvplay|streamtape|strtape|stape|shavetape|vidhide|streamhide|guccihide|smoothpre|dhtpre|peytonepre|earnvids|ryderjet|filelions|vidhidepro|minochinos|streamwish|wishembed|strwish|swhoi|swdyu|iplayerhls|hlswish|awish|dwish|mwish|embedwish|playerwish|mp4upload|mixdrop|mxdrop|m1xdrop|mdfx9dc8n|mdbekjwqa|uqload|wolfstream|voe\.sx|voe-|voe\d*\.|jilliandescribecompany|lauradaydo|walterprettytheir|sandratableother|donaldlineelse|yourupload|ok\.ru|netu|hqq|waaw|sendvid|fembed|feurl|femax20|vidmoly|upstream|streamlare|lulustream|luluvdo|sblona|sbfull|streamsb|burstcloud|pixeldrain|cloudvideo|streamvid|vtube|vidguard|vgfplay|listeamed|bigwarp|mega\.nz|megaup)/i;
const SERVER_TEMPLATES = {
  filemoon: (id) => 'https://filemoon.sx/e/' + id,
  uqload: (id) => 'https://uqload.io/embed-' + id + '.html',
  voe: (id) => 'https://voe.sx/e/' + id,
  mixdrop: (id) => 'https://mixdrop.ag/e/' + id,
  streamwish: (id) => 'https://streamwish.to/e/' + id,
  doodstream: (id) => 'https://dood.wf/e/' + id,
  streamtape: (id) => 'https://streamtape.com/e/' + id,
  mp4upload: (id) => 'https://www.mp4upload.com/embed-' + id + '.html',
  yourupload: (id) => 'https://www.yourupload.com/embed/' + id,
  okru: (id) => 'https://ok.ru/videoembed/' + id,
  vidhide: (id) => 'https://vidhidepro.com/v/' + id
};
const SERVER_ALIASES = [
  [/filemoon|moonplayer|files\.im/i, 'filemoon'], [/uqload/i, 'uqload'], [/\bvoe\b|voe\.sx/i, 'voe'],
  [/mixdrop|mxdrop/i, 'mixdrop'], [/streamwish|wishembed/i, 'streamwish'], [/dood/i, 'doodstream'],
  [/streamtape|strtape/i, 'streamtape'], [/mp4upload/i, 'mp4upload'], [/yourupload/i, 'yourupload'],
  [/\bok\.?ru\b|okru/i, 'okru'], [/vidhide/i, 'vidhide']
];
function serverKey(name) { const n = String(name || ''); for (const [re, k] of SERVER_ALIASES) if (re.test(n)) return k; return ''; }

// ---------- utilidades ----------
function abs(u, base = BASE_URL) {
  try { return api.abs(String(u || '').trim(), base); } catch (_) { try { return new URL(u, base).href; } catch (__) { return ''; } }
}
function txt(el) { return (el?.textContent || '').replace(/\s+/g, ' ').trim(); }
function attr(el, names) { for (const n of names) { const v = el?.getAttribute?.(n); if (v && v.trim()) return v.trim(); } return ''; }
function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function prettySlug(slug) {
  return decodeURIComponent(slug).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}
function onSite(u) { try { return new URL(u).hostname.endsWith('animeflv.one'); } catch (_) { return false; } }
function rebase(u) {
  try { const x = new URL(u, BASE_URL); if (x.hostname.endsWith('animeflv.one')) return BASE_URL + x.pathname + x.search; return x.href; } catch (_) { return u; }
}
// Portada de respaldo (la web usa /cdn/img/portada/)
function coverOf(slug) { return slug ? BASE_URL + '/cdn/img/portada/' + slug + '.webp?v=0.1' : ''; }
// Portada real de la tarjeta (lazy: data-src, srcset...) y, si no hay, la de respaldo
function imgOf(root, slug) {
  try {
    const img = root && root.querySelector ? root.querySelector('img') : null;
    const raw = attr(img, ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'src']);
    if (raw && !/^data:/i.test(raw)) return abs(raw);
    const ss = attr(img, ['data-srcset', 'srcset']);
    if (ss) { const f = ss.split(',')[0].trim().split(/\s+/)[0]; if (f && !/^data:/i.test(f)) return abs(f); }
  } catch (_) {}
  return coverOf(slug);
}
function slugFromUrl(u) {
  try {
    const p = new URL(abs(u)).pathname;
    let m = p.match(/^\/anime\/([^/?#]+)/);
    if (m) return m[1];
    m = p.match(/^\/ver\/([^/?#]+?)-(\d+(?:\.\d+)?)\/?$/);
    if (m) return m[1];
  } catch (_) {}
  return '';
}
function typeLabel(t) {
  const s = norm(t);
  if (/^pelicula/.test(s)) return 'Película';
  if (/^especial/.test(s)) return 'Especial';
  if (/^ova/.test(s)) return 'OVA';
  if (/^ona/.test(s)) return 'ONA';
  if (/^anime$/.test(s)) return 'Serie';
  return '';
}
function cleanTitle(s) {
  return String(s || '').replace(/^\s*ver\s+(?:anime\s+)?/i, '').replace(/\s+(?:online\s+gratis|sub\s+espa[nñ]ol.*|online)\s*$/i, '').replace(/\s+/g, ' ').trim();
}

async function getText(url, opt) { return api.text(url, opt); }
function parseHtml(raw) { return new DOMParser().parseFromString(String(raw || ''), 'text/html'); }

// Pide una página una sola vez y devuelve { doc, raw, url }. Si un espejo falla, prueba el siguiente.
let mirrorChecked = false;
async function page(path, opt) {
  if (/^https?:/i.test(path) && onSite(path)) { const x = new URL(path); path = x.pathname + x.search; }
  if (/^https?:/i.test(path)) { const raw = await getText(path, opt); return { doc: parseHtml(raw), raw, url: path }; }
  if (!mirrorChecked) {
    let lastErr = null;
    for (const m of MIRRORS) {
      try { const raw = await getText(m + path, opt); BASE_URL = m; mirrorChecked = true; return { doc: parseHtml(raw), raw, url: m + path }; }
      catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('No se pudo conectar con AnimeFLV');
  }
  const url = BASE_URL + path;
  const raw = await getText(url, opt);
  return { doc: parseHtml(raw), raw, url };
}
async function html(path) { return (await page(path)).doc; }

// ---------- listados ----------
function parseDirectory(doc) {
  const out = [], seen = new Set();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/anime/"]'))) {
    const slug = slugFromUrl(attr(a, ['href']));
    if (!slug || seen.has(slug)) continue;
    const inHeading = !!a.closest('h1,h2,h3,h4,h5,h6');
    const hasImg = !!a.querySelector('img');
    if (!inHeading && !hasImg) continue;
    const card = a.closest('article, li, .item, [class*="card"], [class*="anime"]') || a.parentElement || a;
    const h = card.querySelector('h1,h2,h3,h4,h5,h6');
    let title = txt(h) || cleanTitle(attr(a, ['title'])) || cleanTitle(attr(a.querySelector('img'), ['alt'])) || prettySlug(slug);
    title = cleanTitle(title);
    const tipo = typeLabel(txt(a).replace(title, '').trim() || txt(card.querySelector('span, em, small, b')));
    seen.add(slug);
    out.push({ title, url: BASE_URL + '/anime/' + slug, cover: imgOf(card, slug), sub: tipo });
  }
  return out;
}
function dirPath(params, pg) {
  const q = new URLSearchParams();
  Object.keys(params || {}).forEach((k) => { if (params[k]) q.set(k, params[k]); });
  if (pg > 1) q.set('pag', String(pg));
  const s = q.toString();
  return '/animes' + (s ? '?' + s : '');
}
async function listDir(params, pg) {
  try { return parseDirectory(await html(dirPath(params, pg))); }
  catch (e) { if (pg <= 1) throw e; return []; }
}
function parseLatest(doc) {
  const out = [], seen = new Set();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/ver/"]'))) {
    let m;
    try { m = new URL(abs(attr(a, ['href']))).pathname.match(/^\/ver\/([^/?#]+?)-(\d+(?:\.\d+)?)\/?$/); } catch (_) { continue; }
    if (!m) continue;
    const slug = m[1], n = m[2];
    if (seen.has(slug)) continue;
    let title = txt(a).replace(new RegExp('^\\s*Episodio\\s*' + esc(n) + '\\s*', 'i'), '').trim();
    if (!title || title.length < 2) title = cleanTitle(attr(a.querySelector('img'), ['alt']) || attr(a, ['title']));
    title = title.replace(new RegExp('\\s*episodio\\s*' + esc(n) + '\\s*$', 'i'), '').trim() || prettySlug(slug);
    const card = a.closest('article, li, .item, [class*="card"], [class*="anime"]') || a;
    seen.add(slug);
    // La imagen de la tarjeta de "últimos episodios" es una captura horizontal del capítulo: se usa la portada vertical del anime
    out.push({ title, url: BASE_URL + '/anime/' + slug, cover: coverOf(slug), sub: 'Episodio ' + n });
  }
  return out;
}
// Cambia la imagen de "últimos episodios" por la portada vertical real del anime, tomada del directorio
// (los animes nuevos pueden no tener portada en /cdn/img/portada/ y la web muestra un fotograma)
async function withPosters(list) {
  const posters = new Map();
  for (const pg of [1, 2, 3]) {
    try {
      const dir = await listDir({ estado: 'en-emision' }, pg);
      dir.forEach((it) => { const s = slugFromUrl(it.url); if (s && it.cover) posters.set(s, it.cover); });
      if (list.every((it) => posters.has(slugFromUrl(it.url)))) break;
    } catch (e) { api.log('[AnimeFLV] portadas ' + pg + ': ' + ((e && e.message) || e)); break; }
  }
  return list.map((it) => { const c = posters.get(slugFromUrl(it.url)); return c ? Object.assign({}, it, { cover: c }) : it; });
}
// ===== FIN PARTE 1 =====

// ---------- búsqueda ----------
let searchSpec = null;
async function discoverSearch() {
  if (searchSpec !== null) return searchSpec;
  searchSpec = false;
  try {
    const doc = await html('/');
    for (const form of Array.from(doc.querySelectorAll('form'))) {
      if (/post/i.test(form.getAttribute('method') || '')) continue;
      const input = form.querySelector('input[type="search"], input[name*="q" i], input[name*="busc" i], input[name*="search" i], input[name="s"], input[type="text"]');
      const name = attr(input, ['name']);
      if (!name) continue;
      const hidden = {};
      form.querySelectorAll('input[type="hidden"][name]').forEach((h) => { hidden[h.getAttribute('name')] = h.getAttribute('value') || ''; });
      let path = '/animes';
      try { path = new URL(abs(form.getAttribute('action') || '/animes')).pathname || '/animes'; } catch (_) {}
      searchSpec = { path, name, hidden };
      break;
    }
  } catch (_) {}
  return searchSpec;
}
// Todas las palabras buscadas deben aparecer en algún título
function relevant(list, q) {
  const tokens = norm(q).split(' ').filter((t) => t.length >= 2);
  if (!tokens.length) return true;
  return list.some((it) => tokens.every((t) => norm(it.title).includes(t)));
}
let goodField = '';
async function searchText(q, pg, extra) {
  const tries = [];
  const spec = await discoverSearch();
  if (spec) tries.push({ path: spec.path, name: spec.name, hidden: spec.hidden });
  [goodField, 'q', 'buscar', 'search', 's', 'nombre', 'query'].filter(Boolean).forEach((n) => {
    if (!tries.some((t) => t.name === n && t.path === '/animes')) tries.push({ path: '/animes', name: n, hidden: {} });
  });
  let lastList = [];
  for (const t of tries) {
    const qs = new URLSearchParams(Object.assign({}, t.hidden, extra));
    qs.set(t.name, q);
    if (pg > 1) qs.set('pag', String(pg));
    let list = [];
    try { list = parseDirectory(await html(t.path + '?' + qs.toString())); } catch (_) { continue; }
    if (!list.length) continue;
    if (pg > 1 || relevant(list, q)) { goodField = t.name; return list; }
    lastList = list;
  }
  return pg > 1 ? [] : (lastList.length && relevant(lastList, q) ? lastList : []);
}

// ---------- episodios ----------
async function episodeExists(slug, n) {
  try {
    const t = await getText(BASE_URL + '/ver/' + slug + '-' + n, { headers: { Referer: BASE_URL + '/' } });
    const title = (t.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    return new RegExp('episodio\\s*0*' + esc(String(n)) + '(?!\\d)', 'i').test(title);
  } catch (_) { return false; }
}
async function findLastEpisode(slug) {
  if (!(await episodeExists(slug, 1))) return 0;
  let lo = 1, hi = 2;
  while (hi <= 2048 && (await episodeExists(slug, hi))) { lo = hi; hi *= 2; }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (await episodeExists(slug, mid)) lo = mid; else hi = mid;
  }
  return lo;
}
async function collectEpisodes(doc, raw, slug) {
  const nums = new Map();
  const add = (n, url) => {
    n = Number(n);
    if (!Number.isFinite(n) || n < 0 || n > 5000 || nums.has(n)) return;
    nums.set(n, url || BASE_URL + '/ver/' + slug + '-' + n);
  };
  const clean = String(raw).replace(/\\\//g, '/').replace(/&amp;/g, '&');
  let m;
  // 1) enlaces /ver/<anime>-<n> en el HTML o en scripts
  const re = new RegExp('/ver/' + esc(slug) + '-(\\d+(?:\\.\\d+)?)(?![\\w.-])', 'g');
  while ((m = re.exec(clean))) add(m[1]);
  // 2) botones con data-episode / data-ep / data-number
  doc.querySelectorAll('[data-episode],[data-ep],[data-number]').forEach((el) => {
    const n = attr(el, ['data-episode', 'data-ep', 'data-number']);
    if (/^\d+(?:\.\d+)?$/.test(n)) add(n);
  });
  // 3) arrays [[1,"slug-1"],[2,"slug-2"]] (solo si el texto pertenece a este anime)
  const reNested = /\[\s*(\d+(?:\.\d+)?)\s*,\s*["']([^"']{3,200})["']\s*\]/g;
  while ((m = reNested.exec(clean))) {
    if (m[2].indexOf(slug) >= 0) add(m[1], m[2].indexOf('/ver/') >= 0 ? abs(m[2], BASE_URL) : '');
  }
  // 4) datos dentro de scripts
  const scripts = Array.from(doc.querySelectorAll('script:not([src])')).map((s) => s.textContent || '').join('\n');
  const reObj = /\{[^{}]*["'](?:number|episode|episodio|num|ep|numero)["']\s*:\s*["']?(\d+(?:\.\d+)?)["']?[^{}]*\}/gi;
  while ((m = reObj.exec(scripts))) add(m[1]);
  const reArr = /(?:episodes?|episodios|eps|caps?|capitulos)\w*\s*[:=]\s*\[([\d\s,."']+)\]/gi;
  while ((m = reArr.exec(scripts))) (m[1].match(/\d+(?:\.\d+)?/g) || []).forEach((x) => add(x));
  // 5) total declarado (scripts, JSON-LD o "Episodios: 24" visible)
  let count = 0;
  const reCount = /(?:total_?episod\w*|episod\w*_?total|episodes?_?count|num_?episod\w*|n_?episodios|eps_?total|numberOfEpisodes)["']?\s*[:=]\s*["']?(\d{1,4})/gi;
  while ((m = reCount.exec(clean))) count = Math.max(count, Number(m[1]));
  const vis = txt(doc.body).match(/(?:episodios|cap[ií]tulos)\s*:\s*(\d{1,4})(?!\d)/i);
  if (vis) count = Math.max(count, Number(vis[1]));
  if (count && count <= 3000) for (let n = 1; n <= count; n++) add(n);
  // 6) último recurso: comprobar en la web
  if (nums.size <= 1) {
    try { const last = await findLastEpisode(slug); for (let n = 1; n <= last; n++) add(n); }
    catch (e) { api.log('[AnimeFLV] búsqueda de episodios falló: ' + ((e && e.message) || e)); }
  }
  return Array.from(nums.entries()).sort((a, b) => a[0] - b[0]).map(([n, url]) => ({ number: n, title: 'Episodio ' + n, url }));
}

// ---------- helpers de animeflv.one ----------
function hex2a(hex) {
  let out = '';
  const h = String(hex || '').trim();
  if (!/^[0-9a-f]+$/i.test(h) || h.length % 2) return '';
  for (let i = 0; i < h.length; i += 2) out += String.fromCharCode(parseInt(h.substr(i, 2), 16));
  return out;
}
function dwnToEmbed(u) {
  try {
    const x = new URL(u);
    const h = x.hostname.replace(/^www\./, '');
    const parts = x.pathname.split('/').filter(Boolean);
    const id = parts[parts.length - 1];
    if (!id) return '';
    if (parts.includes('e') || parts.includes('embed') || /embed-/.test(id)) return u;
    if (/mp4upload/.test(h)) return 'https://www.mp4upload.com/embed-' + id + '.html';
    if (/uqload/.test(h)) return x.origin + '/embed-' + id + '.html';
    return x.origin + '/e/' + id;
  } catch (_) { return ''; }
}
async function postText(url, body, referer) {
  const headers = { Referer: referer, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' };
  const tries = [
    () => api.text(url, { method: 'POST', headers, body }),
    () => (typeof api.post === 'function' ? api.post(url, body, { headers }) : Promise.reject(new Error('sin api.post'))),
    () => (typeof api.postText === 'function' ? api.postText(url, body, { headers }) : Promise.reject(new Error('sin api.postText')))
  ];
  for (const t of tries) {
    try {
      const r = await t();
      const v = typeof r === 'string' ? r : (r && (r.text || r.body || r.data)) || '';
      if (v) return String(v);
    } catch (_) {}
  }
  return '';
}

// ---------- servidores ----------
function serverLabel(url, hint = '') {
  const s = (url + ' ' + hint).toLowerCase();
  if (/filemoon|filemooon|moonplayer|files\.im|bysesukior|bysekoze|bysezejataos|bysejikuar|f51rm/.test(s)) return 'Filemoon';
  if (/dood|d0000|d0o0d|ds2play|ds2video|dsvplay/.test(s)) return 'Doodstream';
  if (/streamtape|strtape|stape|shavetape/.test(s)) return 'Streamtape';
  if (/vidhide|streamhide|guccihide|smoothpre|dhtpre|peytonepre|earnvids|ryderjet|filelions|minochinos/.test(s)) return 'VidHide';
  if (/dhcplay|streamwish|wishembed|strwish|swhoi|swdyu|iplayerhls|hlswish|awish|dwish|mwish|embedwish|playerwish|wish/.test(s)) return 'StreamWish';
  if (/mp4upload/.test(s)) return 'Mp4upload';
  if (/mixdrop|mxdrop/.test(s)) return 'Mixdrop';
  if (/uqload/.test(s)) return 'Uqload';
  if (/wolfstream/.test(s)) return 'WolfStream';
  if (/\bvoe\b|voe\.sx|voe-/.test(s)) return 'VOE';
  if (/yourupload/.test(s)) return 'YourUpload';
  if (/ok\.ru/.test(s)) return 'Okru';
  if (/netu|hqq|waaw/.test(s)) return 'Netu';
  if (/sendvid/.test(s)) return 'Sendvid';
  if (/vidmoly/.test(s)) return 'Vidmoly';
  if (/mega\.nz|megaup/.test(s)) return 'Mega';
  if (hint && hint.length < 30) return hint;
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return 'Servidor'; }
}
function langOf(s) {
  const l = String(s || '').toUpperCase();
  if (/LAT/.test(l)) return 'LAT';
  if (/\bES\b|CAST|ESP/.test(l)) return 'ES';
  if (/SUB|JAP|VOSE/.test(l)) return 'SUB';
  return '';
}
function videoType(u) { return /\.m3u8(?:\?|$)/i.test(u) ? 'hls' : /\.mp4(?:\?|$)/i.test(u) ? 'mp4' : 'embed'; }
function b64dec(v) {
  try { let x = String(v).replace(/-/g, '+').replace(/_/g, '/'); while (x.length % 4) x += '='; return atob(x); } catch (_) { return ''; }
}
// Un host de video conocido se acepta siempre; el resto pasa por el filtro BAD
function cleanUrl(raw, base) {
  let s = String(raw || '').trim().replace(/\\\//g, '/').replace(/&amp;/g, '&').replace(/\\u0026/g, '&').replace(/\\u002F/gi, '/');
  if (/^https?%3A/i.test(s) || /^%2F%2F/i.test(s)) { try { s = decodeURIComponent(s); } catch (_) {} }
  if (/^[A-Za-z0-9+/_-]{24,}={0,2}$/.test(s) && !/^https?:/i.test(s)) { const d = b64dec(s); if (/^https?:\/\//i.test(d)) s = d; }
  if (s.startsWith('//')) s = 'https:' + s;
  const u = abs(s, base);
  if (!/^https?:\/\//i.test(u)) return '';
  if (VIDEO_HOSTS.test(u)) return u;
  return BAD.test(u) ? '' : u;
}
// Mismo servidor aunque cambie ?autoplay=1 u otros parámetros
function videoKey(u) {
  try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, ''); }
  catch (_) { return String(u || '').replace(/\/$/, '').split('#')[0].split('?')[0]; }
}
// ===== FIN PARTE 2 =====

// Enlaces de video dentro de HTML / JSON / scripts: iframes, URLs, objetos {server,url|code} y base64
function scanForVideos(text, base, add, depth = 0) {
  const t = String(text || '').replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&quot;|&#0?34;/g, '"').replace(/&amp;/g, '&');
  let m;
  const reIf = /<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/gi;
  while ((m = reIf.exec(t))) { const u = cleanUrl(m[1], base); if (u && !onSite(u)) add(u, 'iframe'); }
  const reUrl = /(?:https?:)?\/\/[A-Za-z0-9.-]+\.[a-z]{2,}[^\s"'<>\\)]*/gi;
  while ((m = reUrl.exec(t))) { const u = cleanUrl(m[0], base); if (u && !onSite(u) && VIDEO_HOSTS.test(u)) add(u, ''); }
  const reObj = /\{[^{}]{6,600}\}/g;
  let k = 0;
  while ((m = reObj.exec(t)) && k++ < 400) {
    const o = m[0];
    const nm = (o.match(/["'](?:server|servidor|name|nombre|title|titulo|provider|host|label|player)["']\s*:\s*["']([^"']{2,40})["']/i) || [])[1] || '';
    const key = serverKey(nm);
    if (!key) continue;
    const lang = (o.match(/["'](?:lang|language|idioma|audio|type|tipo)["']\s*:\s*["']([^"']{2,20})["']/i) || [])[1] || '';
    const link = (o.match(/["'](?:url|link|src|file|embed|iframe|video|href|player)["']\s*:\s*["']([^"']{6,2000})["']/i) || [])[1];
    const code = (o.match(/["'](?:code|id|vid|video_id|videoid|key|hash|file_code|filecode)["']\s*:\s*["']([A-Za-z0-9_-]{6,24})["']/i) || [])[1];
    let u = link ? cleanUrl(link, base) : '';
    if (u && onSite(u)) u = '';
    if (!u && code && SERVER_TEMPLATES[key]) u = SERVER_TEMPLATES[key](code);
    if (u) add(u, nm, lang);
  }
  const reB64 = /["'`]([A-Za-z0-9+/_-]{24,}={0,2})["'`]/g;
  let n = 0;
  while ((m = reB64.exec(t)) && n++ < 300) {
    const d = b64dec(m[1]);
    if (!d) continue;
    if (/^https?:\/\//i.test(d)) { const u = cleanUrl(d, base); if (u && !onSite(u) && (VIDEO_HOSTS.test(u) || depth)) add(u, ''); }
    else if (depth < 2 && /<iframe|https?:\/\//i.test(d)) scanForVideos(d, base, add, depth + 1);
  }
}

return {
  id: 'animeflv',
  name: 'AnimeFLV',
  version: 3,
  baseUrl: MIRRORS[0],
  filters: FILTERS,

  async home(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    return listDir({}, p);
  },

  // Últimos episodios: cada ruta se prueba por separado; si ninguna sirve, los animes en emisión
  async latest(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    if (p > 1) return this.home(p);
    for (const lp of ['/', '/ultimos-episodios', '/episodios']) {
      try { const list = parseLatest(await html(lp)); if (list.length) return await withPosters(list); }
      catch (e) { api.log('[AnimeFLV] latest ' + lp + ': ' + ((e && e.message) || e)); }
    }
    return listDir({ estado: 'en-emision' }, 1);
  },

  async search(query = '', page = 1, filters = {}) {
    const q = String(query || '').trim();
    const p = Math.max(1, Number(page) || 1);
    const one = (v) => (Array.isArray(v) ? v[0] : v) || '';
    const f = filters || {};
    const params = {};
    const g = one(f.genre), t = one(f.type), s = one(f.status);
    if (g) params.genero = g;
    if (t) params.tipo = t;
    if (s) params.estado = s;
    if (q) return searchText(q, p, params);
    if (!Object.keys(params).length) return this.home(p);
    return listDir(params, p);
  },

  // Ficha: se pide la página una sola vez
  async details(url) {
    const slug = slugFromUrl(url);
    if (!slug) throw new Error('Enlace de anime no válido');
    const { doc, raw } = await page('/anime/' + slug, { headers: { Referer: BASE_URL + '/' } });

    const h2 = doc.querySelector('h2 em, h2 i, h2 strong');
    const ogTitle = attr(doc.querySelector('meta[property="og:title"]'), ['content']);
    const title = txt(h2) || cleanTitle(ogTitle.replace(/\s*[✔|-].*$/, '')) || prettySlug(slug);

    let description = '';
    const head = Array.from(doc.querySelectorAll('h1,h2,h3,h4')).find((h) => /sinopsis/i.test(txt(h)));
    if (head) {
      let el = head.nextElementSibling;
      for (let i = 0; el && i < 10 && !description; i++, el = el.nextElementSibling) {
        if (/^(P|DIV)$/.test(el.tagName) && txt(el).length >= 30 && !el.querySelector('a[href*="genero="]')) description = txt(el);
      }
    }
    if (!description) description = attr(doc.querySelector('meta[name="description"]'), ['content']);

    const genres = Array.from(doc.querySelectorAll('a[href*="genero="]')).map(txt).filter(Boolean);
    const statusM = txt(doc.body).match(/estado\s*:?\s*(en emisi[oó]n|finalizado|pr[oó]ximamente)/i);
    const statusTxt = (statusM && statusM[1]) || Array.from(doc.querySelectorAll('span, p, div, small, b, em')).map(txt)
      .find((x) => /^(en emisi[oó]n|finalizado|pr[oó]ximamente)$/i.test(x)) || '';
    const typeTxt = typeLabel(txt(doc.querySelector('h2 strong, h2 b, h2 span')));

    const related = [];
    const relSeen = new Set([slug]);
    for (const a of Array.from(doc.querySelectorAll('li a[href*="/anime/"]'))) {
      const rs = slugFromUrl(attr(a, ['href']));
      const rel = ((a.nextSibling && a.nextSibling.textContent) || '').match(/\(([^)]+)\)/);
      if (!rs || relSeen.has(rs) || !rel) continue;
      relSeen.add(rs);
      related.push({ title: cleanTitle(txt(a) || attr(a, ['title'])) || prettySlug(rs), url: BASE_URL + '/anime/' + rs, cover: coverOf(rs), relation: rel[1].trim() });
    }

    let episodes = await collectEpisodes(doc, raw, slug);
    if (!episodes.length) episodes = [{ number: 1, title: typeTxt === 'Película' ? 'Película' : 'Episodio 1', url: BASE_URL + '/ver/' + slug + '-1' }];

    const ogImg = attr(doc.querySelector('meta[property="og:image"]'), ['content']);
    return {
      title,
      cover: (ogImg && /^https?:/i.test(ogImg)) ? ogImg : coverOf(slug),
      description,
      genres: [...new Set(genres)],
      status: statusTxt,
      type: typeTxt,
      related,
      episodes
    };
  },
  // ===== FIN PARTE 3 =====

  async videos(episodeUrl) {
    const pageUrl = rebase(abs(episodeUrl));
    const { doc, raw } = await page(pageUrl, { headers: { Referer: BASE_URL + '/' } });
    const results = [], seen = new Set();
    const add = (u, hint = '', lang = '') => {
      try { if (/\/(?:d|f)\/[A-Za-z0-9_-]+\/?$/.test(new URL(u).pathname)) u = dwnToEmbed(u) || u; } catch (_) {}
      if (!u || !/^https?:\/\//i.test(u)) return;
      const key = videoKey(u);
      if (seen.has(key)) return;
      seen.add(key);
      const name = serverLabel(u, hint === 'iframe' ? '' : hint);
      const L = langOf(lang || hint);
      const label = L ? name + ' · ' + (L === 'LAT' ? 'Latino' : L === 'ES' ? 'Castellano' : 'Sub') : name;
      results.push({ label, url: u, type: videoType(u), lang: L === 'LAT' || L === 'ES' ? 'dub' : L === 'SUB' ? 'sub' : '', referer: pageUrl });
    };

    const inner = new Set();
    const PLAYER_PATH = /\/(?:player|embed|reproductor|video|videos|servidor|servers?|descargar|download|dl|go|redirect|link|stream|e)\b/i;
    const noteInner = (u) => {
      try { if (u && onSite(u) && PLAYER_PATH.test(new URL(u).pathname) && !/\/ver\//.test(u) && inner.size < 10) inner.add(rebase(u)); } catch (_) {}
    };

    // 0) Lista oficial por POST (si /flv no responde se prueban otras rutas)
    const encId = attr(doc.querySelector('.opt[data-encrypt]'), ['data-encrypt']);
    if (encId) {
      let resp = '';
      for (const ep of ['/flv', '/ajax', '/api', '/server', '/servers']) {
        resp = await postText(BASE_URL + ep, 'acc=opt&i=' + encodeURIComponent(encId), pageUrl);
        if (resp && /encrypt/i.test(resp)) break;
        resp = '';
      }
      if (resp) {
        const frag = parseHtml('<ul>' + resp + '</ul>');
        const lis = Array.from(frag.querySelectorAll('li[encrypt]'));
        if (lis.length) {
          lis.forEach((li) => {
            const u = cleanUrl(hex2a(attr(li, ['encrypt'])), pageUrl);
            if (u) add(u, (txt(li.querySelector('span')) || txt(li)).slice(0, 25), txt(li.querySelector('i')) || attr(li, ['title']));
          });
        } else {
          const re = /encrypt=["']([0-9a-f]+)["']/gi; let mm;
          while ((mm = re.exec(resp))) { const u = cleanUrl(hex2a(mm[1]), pageUrl); if (u) add(u, ''); }
        }
      } else api.log('[AnimeFLV] la lista de servidores (POST) no respondió; se usan los enlaces de descarga');
    }

    // 1) Elementos de la página: iframes, botones y atributos data-*
    const DATA_ID = ['data-id', 'data-code', 'data-vid', 'data-video-id', 'data-key', 'data-hash', 'data-file'];
    const DATA_NAME = ['data-server', 'data-name', 'data-provider', 'data-host', 'data-player', 'data-title', 'title', 'aria-label', 'alt'];
    for (const el of Array.from(doc.querySelectorAll('*'))) {
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'META' || tag === 'LINK' || tag === 'IMG') continue;
      const hint = (txt(el).slice(0, 25) || attr(el, DATA_NAME)).replace(/^#$/, '');
      const lang = attr(el, ['data-lang', 'data-language', 'data-audio', 'lang', 'data-type']);
      const cands = [];
      for (const at of Array.from(el.attributes || [])) {
        const nm = at.name.toLowerCase();
        if (nm === 'class' || nm === 'style' || nm === 'id' || nm === 'alt' || nm === 'title' || nm === 'data-dwn') continue;
        if (at.value && at.value.length >= 6) cands.push(at.value);
      }
      if (tag === 'IFRAME') cands.push(attr(el, ['src', 'data-src']));
      const oc = attr(el, ['onclick']);
      if (oc) { const mm = oc.match(/['"]((?:https?:)?\/\/[^'"]+|[A-Za-z0-9+/_=-]{24,})['"]/); if (mm) cands.push(mm[1]); }
      let got = false;
      for (const c of cands) {
        const u = cleanUrl(c, pageUrl);
        if (!u) continue;
        if (onSite(u)) { noteInner(u); continue; }
        if (tag === 'IFRAME' || VIDEO_HOSTS.test(u)) { add(u, hint, lang); got = true; }
      }
      if (!got) {
        const key = serverKey(hint + ' ' + attr(el, DATA_NAME));
        const id = attr(el, DATA_ID);
        if (key && id && /^[A-Za-z0-9_-]{6,24}$/.test(id) && SERVER_TEMPLATES[key]) add(SERVER_TEMPLATES[key](id), hint, lang);
      }
    }

    // 2) Scripts y JSON de la página
    scanForVideos(String(raw).replace(/data-dwn=("[^"]*"|'[^']*')/gi, ''), pageUrl, (u, h, l) => add(u, h, l));

    // 2b) Botón "Descargar" (data-dwn)
    {
      const dwn = attr(doc.querySelector('[data-dwn]'), ['data-dwn']);
      let list = [];
      try { const pj = JSON.parse(dwn.replace(/&quot;/g, '"')); list = Array.isArray(pj) ? pj : (pj && typeof pj === 'object' ? Object.values(pj) : []); }
      catch (_) { const mm = String(dwn).replace(/\\\//g, '/').match(/https?:\/\/[^"'\s,\]]+/g); if (mm) list = mm; }
      const have = new Set(results.map((r) => r.label.split(' · ')[0]));
      for (const it of list) {
        const raw0 = it && typeof it === 'object' ? (it.url || it.link || it.src || it.file || '') : it;
        const u = cleanUrl(raw0, pageUrl);
        if (!u || onSite(u)) continue;
        const nm = serverLabel(u, '');
        if (have.has(nm)) continue;
        const emb = dwnToEmbed(u);
        if (emb) { add(emb, nm); have.add(nm); }
      }
    }

    // 3) Páginas internas del reproductor
    for (const link of inner) {
      try {
        const t = await getText(link, { headers: { Referer: pageUrl } });
        scanForVideos(t, link, (u, h, l) => add(u, h, l));
        parseHtml(t).querySelectorAll('a[href], [data-url], [data-src], [data-video]').forEach((e) => {
          const u = cleanUrl(attr(e, ['href', 'data-url', 'data-src', 'data-video']), link);
          if (u && !onSite(u) && VIDEO_HOSTS.test(u)) add(u, txt(e).slice(0, 25));
        });
      } catch (_) {}
    }

    // 4) Endpoints mencionados en los scripts
    if (results.length < 3) {
      const scripts = Array.from(doc.querySelectorAll('script:not([src])')).map((s) => s.textContent || '').join('\n');
      const eps = new Set();
      const reEp = /["'`](\/(?:api|ajax|player|servers?|embed|video|videos|ver)[^"'`\s<>]*)["'`]/gi;
      let m;
      while ((m = reEp.exec(scripts)) && eps.size < 4) {
        if (!/\.(js|css|png|jpe?g|webp|svg)(\?|$)/i.test(m[1])) eps.add(BASE_URL + m[1]);
      }
      for (const e of eps) {
        try {
          const t = await getText(e, { headers: { Referer: pageUrl, 'X-Requested-With': 'XMLHttpRequest' } });
          scanForVideos(t, pageUrl, (u, h, l) => add(u, h, l));
        } catch (_) {}
      }
    }

    if (!results.length) {
      throw new Error('No se encontraron servidores · iframes=' + doc.querySelectorAll('iframe').length +
        ' · opt=' + (encId ? 'sí' : 'no') + ' · data-dwn=' + (doc.querySelector('[data-dwn]') ? 'sí' : 'no') +
        ' · bytes=' + String(raw).length);
    }
    // Directos (mp4/hls) primero, luego Filemoon, Uqload, VOE y Mixdrop
    const pref = ['Filemoon', 'Uqload', 'VOE', 'Mixdrop'];
    const rank = (r) => {
      if (r.type === 'mp4' || r.type === 'hls') return -1;
      const i = pref.findIndex((x) => r.label.startsWith(x));
      return i < 0 ? 99 : i;
    };
    return results.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
  }
};
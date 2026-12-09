/*
 * AniKai - AnimeID (animeid.online)
 * Rutas reales del sitio:
 *   anime      /anime/<slug>/
 *   episodio   /<slug>-episodio-<N>/  ·  /<slug>-capitulo-<N>-latino/
 *   directorio /anime/?type=&status=&sub=&order=update&page=N   (respaldo: /animes, /lista)
 *   género     /genres/<slug>?order=update&page=N
 * Servidores: iframe del reproductor + servidores de la página + enlaces de descarga
 * (MediaFire se resuelve a un .mp4 directo, VOE se pasa a su embed).
 */
const BASE_URL = 'https://animeid.online';

/* ---------- red ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getText(url, opt) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      return await api.text(url, opt);
    } catch (e) {
      last = e;
      const st = e && e.status;
      if ((st === 429 || st === 503) && i < 2) { await sleep(1200 * (i + 1)); continue; }
      throw e;
    }
  }
  throw last;
}
async function getDoc(url, opt) {
  const html = await getText(url, opt);
  return { doc: new DOMParser().parseFromString(html, 'text/html'), html };
}

/* ---------- utilidades ---------- */
function clean(s) {
  return String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}
function abs(url, base = BASE_URL) {
  if (!url) return '';
  try { return new URL(String(url).replace(/\\\//g, '/'), base).href; } catch (_) { return ''; }
}
function text(el) { return el ? clean(el.textContent || '') : ''; }
function firstAttr(el, names) {
  if (!el) return '';
  for (const n of names) { const v = el.getAttribute(n); if (v && !/^data:image/i.test(v)) return v; }
  return '';
}
function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
function slugify(s) { return norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
function selected(v) { return Array.isArray(v) ? (v[0] || '') : (v || ''); }
function slugOf(u) {
  try { return decodeURIComponent((new URL(u, BASE_URL).pathname.match(/\/anime\/([^\/?#]+)/) || [])[1] || ''); } catch (_) { return ''; }
}
function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/* ---------- filtros ---------- */
// Géneros del directorio (el slug es el nombre sin tildes: /genres/accion/, /genres/adult-cast/...)
const GENRE_NAMES = [
  'Acción', 'Adult Cast', 'Artes Marciales', 'Aventura', 'Aventuras', 'Carreras', 'CGDCT',
  'Ciencia Ficción', 'Comedia', 'Demencia', 'Demonios', 'Deportes', 'Detective', 'Drama', 'Ecchi',
  'Escolar', 'Escolares', 'Escuela', 'Espacial', 'Fantasía', 'Gatos', 'Gore', 'Gourmet', 'Harem',
  'Historico', 'Horror', 'Infantil', 'Isekai', 'Josei', 'Juego de estrategia', 'Juegos', 'Magia',
  'Mahou Shoujo', 'Mecha', 'Militar', 'Misterio', 'Mitología', 'Música', 'Parodia', 'Policía',
  'Psicológico', 'Recuentos de la vida', 'Reencarnación', 'Romance', 'Samurai', 'Sci-Fi', 'Seinen',
  'Shonen', 'Shoujo', 'Shounen', 'Sobrenatural', 'Supernatural', 'Superpoderes', 'Survival',
  'Suspenso', 'Terror', 'Thriller', 'Urban Fantasy', 'Vampiros', 'Viaje en el Tiempo', 'Videojuego',
  'Yaoi', 'Yuri'
];
const STATIC_GENRES = GENRE_NAMES.map((t) => ({ v: slugify(t), t }));

// Enlaces del menú/pie que aparecen bajo /genres/ pero no son un género
const GENRE_JUNK = /^(todo|todos|all|g[eé]neros?|inicio|home|ver m[aá]s|m[aá]s)$/i;

let _genres = null;
// FIX 1: los géneros reales están en /genres/ como enlaces <a href="/genres/<slug>/">,
// no en selects del directorio (esos selectores no existen en esta web).
async function loadGenres() {
  if (_genres) return _genres;
  _genres = STATIC_GENRES;
  const sources = [BASE_URL + '/genres/', BASE_URL + '/anime/', BASE_URL + '/'];
  for (const src of sources) {
    try {
      const { doc } = await getDoc(src);
      const found = [], seen = new Set();
      // a) enlaces de género
      for (const a of Array.from(doc.querySelectorAll('a[href*="/genres/"]'))) {
        const m = (a.getAttribute('href') || '').match(/\/genres\/([^\/?#]+)/i);
        if (!m) continue;
        const v = decodeURIComponent(m[1]).replace(/\/+$/, '');
        const t = text(a).replace(/\s*\(\s*\d+\s*\)\s*$/, '').replace(/\s*\d+\s*(?:animes?|series?)\s*$/i, '').trim();
        if (!v || !t || t.length > 30 || GENRE_JUNK.test(t) || seen.has(v)) continue;
        if (/terabox|1080p/i.test(t)) continue;
        seen.add(v);
        found.push({ v, t });
      }
      // b) por si la página usa select/checkbox (algunas plantillas sí los traen)
      if (found.length < 10) {
        doc.querySelectorAll('select[name^="genre"] option, input[name^="genre"], [data-genre]').forEach((el) => {
          const v = el.getAttribute('value') || el.getAttribute('data-genre') || '';
          let t = text(el);
          if (!t && el.id) { const lb = doc.querySelector('label[for="' + el.id + '"]'); t = text(lb); }
          if (v && t && !GENRE_JUNK.test(t) && !seen.has(v) && !/terabox|1080p/i.test(t)) { seen.add(v); found.push({ v, t }); }
        });
      }
      if (found.length >= 10) {
        _genres = found.sort((a, b) => a.t.localeCompare(b.t, 'es'));
        return _genres;
      }
    } catch (_) {}
  }
  return _genres;
}

async function getFilters() {
  const genres = await loadGenres();
  return [
    { id: 'genre', label: 'Género', options: genres },
    { id: 'type', label: 'Tipo', options: [
      { v: 'TV', t: 'TV' }, { v: 'Movie', t: 'Película' }, { v: 'OVA', t: 'OVA' },
      { v: 'ONA', t: 'ONA' }, { v: 'Special', t: 'Especial' }
    ] },
    { id: 'status', label: 'Estado', options: [
      { v: 'ongoing', t: 'En emisión' }, { v: 'completed', t: 'Finalizado' }, { v: 'upcoming', t: 'Próximamente' }
    ] },
    { id: 'sub', label: 'Audio', options: [
      { v: 'sub', t: 'Subtitulado' }, { v: 'lat', t: 'Latino' }
    ] },
    { id: 'order', label: 'Orden', options: [
      { v: 'update', t: 'Última actualización' }, { v: 'latest', t: 'Más recientes' }, { v: 'title', t: 'A-Z' }
    ] }
  ];
}

/* ---------- listados ---------- */
const TYPE_RE = /\b(TV|Pel[ií]cula|OVA|ONA|Especial|Movie)\b/i;
const STATUS_RE = /(En emisi[oó]n|Finalizado|Pr[oó]ximamente|Sin especificar)/i;

function coverOf(a) {
  const img = a.querySelector ? a.querySelector('img') : null;
  let c = firstAttr(img, ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'src']);
  if (!c) {
    const srcset = img && (img.getAttribute('data-srcset') || img.getAttribute('srcset'));
    if (srcset) c = srcset.split(',')[0].trim().split(/\s+/)[0];
  }
  if (!c) {
    const bg = a.querySelector && a.querySelector('[data-bg],[data-background],[style*="background"]');
    if (bg) {
      c = bg.getAttribute('data-bg') || bg.getAttribute('data-background') || '';
      if (!c) { const m = (bg.getAttribute('style') || '').match(/url\(["']?([^"')]+)["']?\)/i); c = m ? m[1] : ''; }
    }
  }
  return c;
}

// FIX 2: ya no se exige [title]; basta con que el enlace lleve imagen o texto propio.
function parseCards(doc, pageUrl) {
  const out = [], seen = new Set();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/anime/"]'))) {
    if (a.closest && a.closest('h1,h2,h3,h4,h5,h6')) continue; // ranking / destacados
    const href = abs(a.getAttribute('href'), pageUrl);
    let path = '';
    try { path = new URL(href).pathname; } catch (_) { continue; }
    const m = path.match(/^\/anime\/([^\/?#]+)\/?$/);
    if (!m || seen.has(m[1])) continue;

    const raw = text(a);
    const img = a.querySelector ? a.querySelector('img') : null;
    const attrTitle = clean(a.getAttribute('title') || '');
    // sin title: sirve el alt de la portada, el encabezado de la tarjeta o el propio texto
    let title = attrTitle;
    if (!title && img) title = clean(img.getAttribute('alt') || '');
    if (!title) {
      const card = a.closest && a.closest('article, li, .card, [class*="card"], [class*="item"]');
      const h = card && card.querySelector('h1,h2,h3,h4,h5,h6,.title,[class*="title"]');
      title = text(h);
    }
    if (!title) title = raw.replace(TYPE_RE, '').replace(STATUS_RE, '').replace(/\b(SUB|LAT)\b/g, '').trim();
    title = title.replace(/\s*\(\s*\d+\s*\)\s*$/, '').trim();
    if (!title || title.length < 2) continue;
    // enlaces sueltos de navegación (sin imagen y sin texto útil) fuera
    if (!attrTitle && !img && !raw) continue;

    seen.add(m[1]);
    const tipo = (raw.match(TYPE_RE) || [])[1] || '';
    const estado = (raw.match(STATUS_RE) || [])[1] || '';
    const langs = [/\bSUB\b/.test(raw) ? 'SUB' : '', /\bLAT\b/.test(raw) ? 'LAT' : ''].filter(Boolean).join('/');
    out.push({
      title,
      url: BASE_URL + '/anime/' + m[1] + '/',
      cover: abs(coverOf(a), pageUrl),
      sub: [tipo, estado, langs].filter(Boolean).join(' · '),
      _tipo: tipo, _estado: estado, _raw: raw
    });
  }
  return out;
}

const TYPE_MAP = { TV: /^tv$/i, Movie: /^(pel[ií]cula|movie)$/i, OVA: /^ova$/i, ONA: /^ona$/i, Special: /^especial$/i };
const STATUS_MAP = { ongoing: /emisi/i, completed: /finalizado/i, upcoming: /pr[oó]ximamente/i };
// Si el sitio ignora un parámetro (valor desconocido), se filtra aquí con lo que muestra cada tarjeta
function postFilter(list, f) {
  return list.filter((x) => {
    if (f.type && TYPE_MAP[f.type] && x._tipo && !TYPE_MAP[f.type].test(x._tipo)) return false;
    if (f.status && STATUS_MAP[f.status] && x._estado && !STATUS_MAP[f.status].test(x._estado)) return false;
    if (f.sub === 'lat' && x._raw && /\b(SUB|LAT)\b/.test(x._raw) && !/\bLAT\b/.test(x._raw)) return false;
    if (f.sub === 'sub' && x._raw && /\b(SUB|LAT)\b/.test(x._raw) && !/\bSUB\b/.test(x._raw)) return false;
    return true;
  });
}
function strip(list) { return list.map(({ _tipo, _estado, _raw, ...r }) => r); }

// FIX 3: en /genres/<slug> la web ignora type/status/sub (devolvía el listado completo
// y luego postFilter lo vaciaba). Ahí solo se mandan order y page.
function listUrlOn(path, f, page, withFilters) {
  const u = new URL(path, BASE_URL);
  if (withFilters) {
    if (f.type) u.searchParams.set('type', f.type);
    if (f.status) u.searchParams.set('status', f.status);
    if (f.sub) u.searchParams.set('sub', f.sub);
  }
  u.searchParams.set('order', f.order || 'latest');
  if (page > 1) u.searchParams.set('page', String(page));
  return u.href;
}

function listUrl(f, page) {
  return f.genre
    ? listUrlOn('/genres/' + encodeURIComponent(f.genre) + '/', f, page, false)
    : listUrlOn('/anime/', f, page, true);
}

function pastLastPage(html, page) {
  const m = String(html).match(/(\d+)\s*\/\s*(\d+)\s*(?:Siguiente|Anterior|❮|❯)/);
  return !!(m && page > Number(m[2]));
}

// FIX 4: el corte real es "la página no trajo tarjetas"; pastLastPage queda como apoyo.
// FIX 5: rutas de respaldo del directorio (/animes, /lista) y del género por parámetro.
async function directory(f, page) {
  const p = Math.max(1, Number(page || 1));
  const tryUrls = [listUrl(f, p)];
  if (f.genre) {
    // sin barra final, por si la web no redirige
    tryUrls.push(listUrlOn('/genres/' + encodeURIComponent(f.genre), f, p, false));
    // el género también se puede pedir como parámetro del directorio
    tryUrls.push(listUrlOn('/anime/', f, p, true) + '&genre%5B%5D=' + encodeURIComponent(f.genre));
    tryUrls.push(listUrlOn('/anime/', f, p, true) + '&genre=' + encodeURIComponent(f.genre));
  } else {
    tryUrls.push(listUrlOn('/animes', f, p, true));
    tryUrls.push(listUrlOn('/lista', f, p, true));
  }

  let sinFiltrar = null;
  for (const u of tryUrls) {
    try {
      const { doc, html } = await getDoc(u);
      if (pastLastPage(html, p)) return [];
      const cards = parseCards(doc, u);
      if (!cards.length) continue;              // página vacía o selector sin coincidencias
      const list = postFilter(cards, f);
      if (list.length) return strip(list);
      // la ruta sí devolvió animes, pero el filtro local los descartó: se guarda por si
      // ninguna otra ruta responde (mejor mostrar algo que una pantalla vacía)
      if (!sinFiltrar) sinFiltrar = cards;
    } catch (_) {}
  }
  return sinFiltrar && !f.type && !f.status && !f.sub ? strip(sinFiltrar) : [];
}

/* ---------- servidores ---------- */
// FIX 6: se quitó "media" de la lista bloqueada (ahí puede estar el reproductor propio).
// Los archivos estáticos los sigue descartando isStaticAsset().
const NOISE_HOST = /googleusercontent\.com\/s2\/|\/favicons?\b|gstatic\.|googleapis\.|google-analytics|googletagmanager|doubleclick|googlesyndication|facebook\.|fbcdn|twitter\.com|x\.com\/|instagram\.|tiktok\.|disqus|gravatar|schema\.org|w3\.org|wp\.com|jsdelivr|unpkg|cdnjs|fonts\.|t\.me\/|telegram\.|discord\.|whatsapp\.|youtube\.com\/(?:channel|@|user|watch)|youtu\.be|ko-fi|patreon|paypal|animeid\.online\/(?:registro|login|calendario|random|anime|genres|site-assets|theme|wp-content|wp-includes|wp-json)/i;
const KNOWN_HOST_RE = /rumble\.com|bysebuho|byse[a-z]*\.|uqload|streamwish|wishembed|hglink|swhoi|swdyu|iplayerhls|strwish|vidhide|streamhide|guccihide|smoothpre|dhtpre|peytonepre|earnvids|ryderjet|filelions|filemoon|moonplayer|mp4upload|ok\.ru|yourupload|streamtape|strtape|dood|ds2play|mixdrop|mxdrop|voe\.sx|wolfstream|netu\.|hqq\.|waaw|mediafire|1fichier|pixeldrain|fembed|streamsb|sbembed|vidguard|vgfplay|luluvdo|lulustream|streamlare|upstream|vidmoly|burstcloud|streamhub/i;
const HOST_NAMES = [
  [/rumble\.com/i, 'Rumble'], [/bysebuho|byse[a-z]*\./i, 'Byse'], [/uqload/i, 'Uqload'],
  [/streamwish|wishembed|hglink|swhoi|swdyu|iplayerhls|strwish|awish/i, 'StreamWish'],
  [/vidhide|streamhide|guccihide|smoothpre|dhtpre|peytonepre|earnvids|ryderjet|filelions/i, 'VidHide'],
  [/filemoon|moonplayer/i, 'Filemoon'], [/mp4upload/i, 'Mp4upload'], [/ok\.ru/i, 'Okru'],
  [/yourupload/i, 'YourUpload'], [/streamtape|strtape/i, 'Streamtape'], [/dood|ds2play/i, 'Doodstream'],
  [/mixdrop|mxdrop/i, 'Mixdrop'], [/voe\.sx/i, 'VOE'], [/mediafire/i, 'MediaFire'], [/1fichier/i, '1fichier'],
  [/fembed/i, 'Fembed'], [/streamsb|sbembed/i, 'StreamSB'], [/netu\.|hqq\.|waaw/i, 'Netu'],
  [/vidguard|vgfplay/i, 'VidGuard'], [/vidmoly/i, 'Vidmoly'],
  [/animeid\.online/i, 'AnimeID']
];
function hostName(url) {
  for (const [re, n] of HOST_NAMES) if (re.test(url)) return n;
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return 'Servidor'; }
}
function isStaticAsset(u) { return /\.(css|js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|map)(\?|$)/i.test(u); }
function sourceType(u) {
  if (/\.m3u8(\?|$)/i.test(u)) return 'hls';
  if (/\.(mp4|webm)(\?|$)/i.test(u)) return 'mp4';
  return 'embed';
}
function tryDecode(raw) {
  let s = String(raw || '').trim();
  if (!s || /^(https?:)?\/\//i.test(s)) return s;
  if (/%[0-9A-F]{2}/i.test(s)) { try { s = decodeURIComponent(s); } catch (_) {} }
  if (/^[A-Za-z0-9+/_-]{12,}={0,2}$/.test(s)) {
    let b = s.replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    try { const d = atob(b).trim(); if (/^(https?:)?\/\//i.test(d)) return d; } catch (_) {}
  }
  return s;
}
function scanTokens(t, out) {
  t = String(t || '').replace(/\\\//g, '/').replace(/&amp;/g, '&').replace(/\\u0026/g, '&');
  let m;
  const reUrl = /https?:\/\/[^\s"'<>`\\)]+/gi;
  while ((m = reUrl.exec(t))) if (KNOWN_HOST_RE.test(m[0])) out.push(m[0]);
  const reTok = /["'`(=]\s*([A-Za-z0-9+\/_-]{20,}={0,2})\s*["'`)]/g;
  while ((m = reTok.exec(t))) {
    const d = tryDecode(m[1]);
    if (/^https?:\/\//i.test(d) && d !== m[1]) out.push(d);
  }
  return out;
}
function iframeSrc(s) {
  const m = String(s || '').match(/<iframe[^>]+src=["']([^"']+)["']/i);
  return m ? m[1] : s;
}

// MediaFire: la página trae el enlace directo al .mp4 (botón de descarga)
async function resolveMediafire(pageUrl) {
  try {
    const t = await getText(pageUrl, { headers: { Referer: BASE_URL + '/' } });
    let u = '';
    let m = t.match(/id=["']downloadButton["'][^>]*href=["']([^"']+)["']/i) ||
            t.match(/href=["']([^"']+)["'][^>]*id=["']downloadButton["']/i);
    if (m) u = m[1];
    if (!u || !/^https?:/i.test(u)) {
      const s = t.match(/data-scrambled-url=["']([^"']+)["']/i);
      if (s) { try { u = atob(s[1]); } catch (_) {} }
    }
    if (!u || !/^https?:/i.test(u)) {
      const d = t.match(/https?:\/\/download[0-9]*\.mediafire\.com\/[^"'\s<>]+/i);
      if (d) u = d[0];
    }
    u = String(u || '').replace(/&amp;/g, '&');
    return /^https?:\/\//i.test(u) && /mediafire\.com/i.test(u) ? u : '';
  } catch (_) {
    return '';
  }
}

function diagVideos(doc, html, pageUrl) {
  const attrs = new Set();
  try {
    doc.querySelectorAll('*').forEach((el) => {
      Array.from(el.attributes || []).forEach((a) => { if (/^data-/i.test(a.name)) attrs.add(a.name); });
    });
  } catch (_) {}
  let nIframes = 0;
  try { nIframes = doc.querySelectorAll('iframe').length; } catch (_) {}
  const names = [];
  const reN = /(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=/g;
  let m;
  while ((m = reN.exec(html)) && names.length < 8) names.push(m[1]);
  return `${pageUrl.replace(BASE_URL, '')} · iframes ${nIframes} · data-: ${Array.from(attrs).slice(0, 8).join(',') || '-'} · vars: ${names.join(',') || '-'} · ${html.length} bytes`;
}

async function extractServers(doc, html, target) {
  const un = String(html || '').replace(/\\\//g, '/').replace(/\\u002f/gi, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
  const out = [], seen = new Set();
  const add = (raw, label, lang, extra) => {
    let u = iframeSrc(String(raw || '')).replace(/\\\//g, '/').replace(/&amp;/g, '&').replace(/\\u0026/g, '&').trim();
    u = tryDecode(u);
    if (u.startsWith('//')) u = 'https:' + u;
    // VOE: el enlace de descarga (voe.sx/<id>) y su reproductor (voe.sx/e/<id>) son el mismo servidor
    u = u.replace(/^(https?:\/\/(?:www\.)?voe\.sx)\/(?!e\/)([A-Za-z0-9]{8,})\/?$/i, '$1/e/$2');
    if (!/^https?:\/\//i.test(u) || isStaticAsset(u) || NOISE_HOST.test(u)) return;
    if (u.replace(/[#/]+$/, '') === target.replace(/[#/]+$/, '')) return;
    if (/mega\.nz|mega\.io/i.test(u)) return;              // Mega no abre en la app
    if (/mediafire\.com\/file\//i.test(u)) return;         // es una página, no un video: se resuelve aparte
    if (seen.has(u)) return;
    seen.add(u);
    const lg = String(lang || '').toUpperCase();
    const base = hostName(u);
    out.push({
      label: base + (extra ? ` ${extra}` : '') + (lg ? ` (${lg})` : ''),
      url: u,
      type: sourceType(u),
      lang: lg === 'LAT' || lg === 'CAS' ? 'dub' : lg === 'SUB' ? 'sub' : '',
      referer: BASE_URL + '/'
    });
  };
  const langOf = (s) => (String(s || '').match(/\b(SUB|LAT|CAS|DUB)\b/i) || [])[1] || '';

  // A) reproductor principal y demás iframes de la página
  try {
    doc.querySelectorAll('iframe[src], iframe[data-src]').forEach((f) => add(f.getAttribute('src') || f.getAttribute('data-src'), f.getAttribute('title'), ''));
  } catch (_) {}

  // B) botones/opciones de servidor ("rumble - SUB", "voe - SUB"...): su URL puede estar en cualquier atributo
  try {
    doc.querySelectorAll('*').forEach((el) => {
      const tag = el.tagName;
      if (tag === 'IMG' || tag === 'LINK' || tag === 'SCRIPT' || tag === 'STYLE' || tag === 'META' || tag === 'IFRAME' || tag === 'HTML' || tag === 'BODY') return;
      const own = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const esOpcion = /^[a-z0-9.\- ]{2,24}\s*-\s*(SUB|LAT|CAS|DUB)$/i.test(own);
      for (const at of Array.from(el.attributes || [])) {
        if (/^(class|style|id|alt|aria-.*|role|type|lang|rel|target|title)$/i.test(at.name)) continue;
        const v = String(at.value || '').trim();
        if (v.length < 12 || v.length > 2000) continue;
        const found = [];
        const d = tryDecode(v);
        if (/^(https?:)?\/\//i.test(d) && (at.name !== 'href' || KNOWN_HOST_RE.test(d) || esOpcion)) found.push(d);
        if (/^on/i.test(at.name)) scanTokens(v, found);
        found.forEach((u) => add(u, own, esOpcion ? langOf(own) : ''));
      }
    });
    doc.querySelectorAll('script:not([src])').forEach((sc) => scanTokens(sc.textContent || '', []).forEach((u) => add(u, '', '')));
  } catch (_) {}

  // C) objetos JSON {"name":"voe","url":"https://...","lang":"SUB"} dentro de scripts
  const reObj = /\{[^{}]*"(?:url|embed|src|link|code|iframe|file)"\s*:\s*"[^"]+"[^{}]*\}/g;
  let m;
  while ((m = reObj.exec(un))) {
    try {
      const o = JSON.parse(m[0]);
      add(o.url || o.embed || o.src || o.link || o.code || o.iframe || o.file, o.name || o.server || o.title, o.lang || o.language || o.audio, '');
    } catch (_) {}
  }

  // C2) reproductor propio bajo /media/ (antes lo bloqueaba NOISE_HOST)
  try {
    const rePropio = /https?:\/\/(?:www\.)?animeid\.online\/media\/[^\s"'<>`\\)]+/gi;
    let mm;
    while ((mm = rePropio.exec(un))) if (!isStaticAsset(mm[0])) add(mm[0], 'AnimeID', '');
  } catch (_) {}

  // D) enlaces de descarga: VOE -> embed, MediaFire -> .mp4 directo (con su calidad)
  try {
    const bloques = [];
    doc.querySelectorAll('a[href]').forEach((a) => {
      const href = (a.getAttribute('href') || '').trim();
      if (!/^https?:\/\//i.test(href)) return;
      if (/voe\.sx\/[A-Za-z0-9]+\/?$/i.test(href)) {
        add(href, '', 'SUB', 'descarga');
      } else if (/mediafire\.com\/file/i.test(href)) {
        const i = un.lastIndexOf(href.replace(/&amp;/g, '&'));
        const antes = i > 0 ? un.slice(Math.max(0, i - 500), i) : '';
        const q = (antes.match(/(\d{3,4})p(?!.*\d{3,4}p)/g) || []).slice(-1)[0] || '';
        bloques.push({ href, q });
      } else if (KNOWN_HOST_RE.test(href)) {
        add(href, a.textContent, '');
      }
    });
    // MediaFire: máximo 2 enlaces (las dos calidades), se resuelven en paralelo
    const mf = bloques.slice(0, 2);
    const directos = await Promise.all(mf.map((b) => resolveMediafire(b.href)));
    directos.forEach((u, i) => {
      if (u && !seen.has(u)) {
        seen.add(u);
        out.push({
          label: 'MediaFire' + (mf[i].q ? ' ' + mf[i].q : ''),
          url: u,
          type: 'mp4',
          lang: '',
          referer: 'https://www.mediafire.com/'
        });
      }
    });
  } catch (_) {}

  // E) cualquier URL de un host conocido o ficha base64 que quede en el texto
  scanTokens(un, []).forEach((u) => add(u, '', ''));

  // Rumble / hosts directos primero; "descarga" al final
  const rank = (s) => (/mediafire/i.test(s.label) && s.type === 'mp4' ? 0 : /descarga/i.test(s.label) ? 3 : KNOWN_HOST_RE.test(s.url) ? 1 : 2);
  return out
    .map((s, i) => ({ s, i }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i)
    .map((x) => x.s);
}

/* ---------- detalle ---------- */
function infoValue(body, label, re) {
  const m = body.match(new RegExp(label + '\\s*(' + re + ')', 'i'));
  return m ? m[1].trim() : '';
}

// Los enlaces de episodio NO siguen un solo patrón: /<slug>-episodio-N/, /<slug>-capitulo-N/,
// /<slug>-capitulo-13-latino/... y el nombre ni siquiera coincide siempre con el del anime.
// Animes largos (Tokyo Revengers, etc.) pueden traer la lista paginada, cargada por script o solo
// con "Primer/Último episodio": por eso se recoge de varias fuentes y se completa lo que falte.
const EP_BLOCK = /^\/(registro|login|calendario|random|page|anime|genres|studio|season|cast|director|producer|site-assets|media|theme|wp-content|wp-json|wp-admin|comments?|directorio|buscar|search|tag|category|categoria|author|feed)(\/|$)/i;
const EP_ROW = /^(\d+(?:\.\d+)?)(?:\s*\/\s*\w+)?(?=\s|$)/;
const EP_LABEL = /^(?:episodio|capitulo|cap\.?|ep\.?)\s*(\d+(?:\.\d+)?)/i;
const EP_PATH = /(episodio|capitulo|cap|ep)-(\d+(?:\.\d+)?)((?:-[a-z]+)*\/?)$/i;
// FIX 7: AnimeID usa /<slug>-<N>/, /<slug>-<N>-2/ y también /<slug>-<N>-latino/.
// Antes el sufijo de idioma rompía el match y esos episodios se perdían.
const EP_TAIL = /-(\d+(?:\.\d+)?)(-(?:\d{1,2}|latino|lat|castellano|cast|espanol|español|esp|sub|subtitulado))?\/?$/i;
const EP_NUMONLY = /^\d+(?:\.\d+)?(?:\s*\/\s*\w+)?$/;

// Todos los enlaces/botones de la página que parezcan un episodio
function epCandidates(doc, pageUrl) {
  const out = [];
  const els = Array.from(doc.querySelectorAll('a[href],[data-href],[data-url],[data-link],[data-episode-url],[onclick]'));
  for (const el of els) {
    let raw = '';
    for (const at of ['href', 'data-href', 'data-url', 'data-link', 'data-episode-url']) {
      const v = (el.getAttribute(at) || '').trim();
      if (v && v !== '#' && !/^javascript:/i.test(v)) { raw = v; break; }
    }
    if (!raw) {
      const m = (el.getAttribute('onclick') || '').match(/['"]((?:https?:)?\/[^'"\s]+)['"]/);
      raw = m ? m[1] : '';
    }
    if (!raw) continue;
    let path = '';
    try { const x = new URL(abs(raw, pageUrl)); if (x.origin !== BASE_URL) continue; path = x.pathname; } catch (_) { continue; }
    const segs = path.split('/').filter(Boolean);
    if (!segs.length || segs.length > 3 || EP_BLOCK.test(path)) continue;
    const label = text(el);
    const last = segs[segs.length - 1];
    // El texto del <a> trae los <span> pegados ("24Tokyo Revengers 24SUB..."): el número se lee del primer hijo
    let n;
    try {
      const leaf = Array.from(el.querySelectorAll('*')).find((c) => !c.children.length && (c.textContent || '').trim());
      const lt = leaf ? (leaf.textContent || '').trim() : '';
      if (EP_NUMONLY.test(lt)) n = parseFloat(lt);
    } catch (_) {}
    if (n === undefined) n = (label.match(EP_ROW) || [])[1];
    const explicit = n !== undefined;
    if (n === undefined) n = (last.match(EP_PATH) || [])[2];
    if (n === undefined) n = (label.match(EP_LABEL) || [])[1];
    let key = segs.join('/').replace(EP_PATH, '$1-#$3');
    if (n === undefined && EP_TAIL.test(last)) {
      n = last.match(EP_TAIL)[1];
      key = segs.join('/').replace(EP_TAIL, '-#$2');
    }
    const url = BASE_URL + path.replace(/\/?$/, '/');
    out.push({ n: n === undefined ? null : Number(n), url, label, explicit, path, key });
  }
  return out;
}

// Solo "cabeceras" de lista: descarta episodios sueltos de otros animes (barras laterales)
function pickEpisodeLinks(cands) {
  const withN = cands.filter((c) => c.n !== null && Number.isFinite(c.n) && c.n >= 0 && c.n <= 5000);
  const groups = new Map();
  for (const c of withN) {
    const k = c.explicit ? '__row' : c.key;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  let keep = [];
  for (const [k, arr] of groups) if (k === '__row' || arr.length >= 2) keep = keep.concat(arr);
  return keep.length ? keep : withN;
}

// Enlaces de paginación de la lista de episodios (misma página del anime con ?page=N, ?ep_page=N...)
function epPageLinks(doc, target) {
  const base = new URL(target);
  const found = new Set();
  doc.querySelectorAll('a[href],link[rel="next"]').forEach((a) => {
    let u;
    try { u = new URL(abs(a.getAttribute('href'), target)); } catch (_) { return; }
    if (u.origin !== base.origin || u.pathname.replace(/\/$/, '') !== base.pathname.replace(/\/$/, '')) return;
    if (!/[?&](?:ep_?page|epage|episodes?_?page|pagina|paged|page|p)=\d+/i.test(u.search)) return;
    found.add(u.href);
  });
  return Array.from(found);
}

// Endpoints / JSON incrustado en scripts que traen la lista de episodios
async function epFromScripts(doc, html, target, add) {
  const scripts = Array.from(doc.querySelectorAll('script:not([src])')).map((s) => s.textContent || '').join('\n');
  const un = String(scripts + '\n' + html).replace(/\\\//g, '/');
  // 1) objetos {"number":5,"url":"..."} / {"episode":5,"slug":"..."}
  const reObj = /\{[^{}]*"(?:number|episode|episodio|num|ep)"\s*:\s*"?\d+(?:\.\d+)?"?[^{}]*\}/g;
  let m;
  while ((m = reObj.exec(un))) {
    try {
      const o = JSON.parse(m[0]);
      const n = o.number ?? o.episode ?? o.episodio ?? o.num ?? o.ep;
      let u = o.url || o.link || o.permalink || o.href || (o.slug ? '/' + String(o.slug).replace(/^\/+|\/+$/g, '') + '/' : '');
      if (u) add(n, abs(u, target));
    } catch (_) {}
  }
  // 2) endpoints AJAX/API que mencionan episodios
  const eps = new Set();
  const reUrl = /["'`]((?:https?:)?\/[^"'`\s<>]*(?:episod|capitul|admin-ajax|\/api\/)[^"'`\s<>]*)["'`]/gi;
  while ((m = reUrl.exec(scripts)) && eps.size < 3) {
    const u = abs(m[1], target);
    if (u && !isStaticAsset(u) && u.startsWith(BASE_URL) && !EP_BLOCK.test(new URL(u).pathname)) eps.add(u);
  }
  for (const u of eps) {
    try {
      const t = await getText(u, { headers: { Referer: target, 'X-Requested-With': 'XMLHttpRequest' } });
      let data = null;
      try { data = JSON.parse(t); } catch (_) {}
      if (data) {
        const walk = (x) => {
          if (Array.isArray(x)) return x.forEach(walk);
          if (x && typeof x === 'object') {
            const n = x.number ?? x.episode ?? x.episodio ?? x.num ?? x.ep;
            const l = x.url || x.link || x.permalink || x.href;
            if (n !== undefined && l) add(n, abs(l, target));
            Object.values(x).forEach(walk);
          }
        };
        walk(data);
      } else {
        const d2 = new DOMParser().parseFromString(t, 'text/html');
        pickEpisodeLinks(epCandidates(d2, target)).forEach((c) => add(c.n, c.url, c.label));
      }
    } catch (_) {}
  }
}

// ¿La página existe de verdad y es ese episodio? (hay sitios que devuelven 200 con la portada)
async function probeEpisode(url, n) {
  try {
    const t = await getText(url, { headers: { Referer: BASE_URL + '/' } });
    const head = (t.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    return new RegExp('(?:^|[^\\d.])' + esc(String(n)) + '(?!\\d)').test(clean(head));
  } catch (_) {
    return false;
  }
}

async function extractEpisodes(doc, html, target, body) {
  const nums = new Map();
  const add = (n, u, label) => {
    n = Number(n);
    if (Number.isFinite(n) && n >= 0 && n <= 5000 && u && !nums.has(n)) nums.set(n, { number: n, title: label === 'Película' ? label : ('Episodio ' + n), url: u });
  };
  const cands = epCandidates(doc, target);
  pickEpisodeLinks(cands).forEach((c) => add(c.n, c.url));

  // Películas / especiales: no hay numeración; el "Primer Episodio" es la propia película
  const seeds = cands.filter((c) => c.n === null && (/^(primer|nuevo|ultimo|último)\s+episodio|^pel[ií]cula|^especial/i.test(c.label) || /pel\./i.test(c.label)));
  if (nums.size === 0 && seeds.length) { add(1, seeds[0].url, 'Película'); return Array.from(nums.values()); }

  // A) lista paginada
  try {
    const seenPages = new Set([target]);
    let queue = epPageLinks(doc, target);
    for (let i = 0; queue.length && i < 25; i++) {
      const u = queue.shift();
      if (seenPages.has(u)) continue;
      seenPages.add(u);
      try {
        const { doc: d2 } = await getDoc(u);
        const before = nums.size;
        pickEpisodeLinks(epCandidates(d2, u)).forEach((c) => add(c.n, c.url));
        if (nums.size > before) queue = queue.concat(epPageLinks(d2, target).filter((x) => !seenPages.has(x)));
      } catch (_) {}
    }
  } catch (_) {}

  // B) lista cargada por script / API
  try { await epFromScripts(doc, html, target, add); } catch (_) {}

  // C) completar con el patrón de la URL cuando se sabe el total ("Último episodio", "Episodios: 24")
  const known = Array.from(nums.values());
  const tpl = known.map((e) => ({ e, p: new URL(e.url).pathname })).find((x) => EP_PATH.test(x.p) || EP_TAIL.test(x.p));
  const mk = (n) => {
    if (!tpl) return '';
    if (EP_PATH.test(tpl.p)) return BASE_URL + tpl.p.replace(EP_PATH, (_, w, __, suf) => w + '-' + n + suf);
    return BASE_URL + tpl.p.replace(EP_TAIL, (_, __, suf) => '-' + n + (suf || '') + '/').replace(/\/\/$/, '/');
  };
  // FIX 8: si la ficha declara el total, se rellena directo y NO se sondea episodio por episodio
  // (en series largas eso costaba minutos de peticiones).
  let declarado = false;
  if (tpl) {
    let total = known.reduce((a, e) => Math.max(a, e.number), 0);
    const tm = body.match(/(?:Episodios|Cap[ií]tulos)\s*:?\s*(\d{1,4})(?!\d)/i);
    if (tm) { total = Math.max(total, Number(tm[1])); declarado = true; }
    if (total > nums.size) for (let n = 1; n <= total; n++) if (!nums.has(n)) add(n, mk(n));
  }

  // D) último recurso: no hay total declarado, solo hay 1-2 episodios y es una serie
  //    -> se prueba N+1, N+2... hasta que no existan
  const tipo = infoValue(body, 'Tipo', 'TV|Pel[ií]cula|OVA|ONA|Especial|Movie');
  if (tpl && !declarado && nums.size <= 2 && (!tipo || /^tv$/i.test(tipo))) {
    let n = Math.max(...Array.from(nums.keys())) + 1, misses = 0;
    while (misses < 1 && n < 400) {
      const batch = Array.from({ length: 6 }, (_, i) => n + i);
      const res = await Promise.all(batch.map((x) => probeEpisode(mk(x), x)));
      let any = false;
      res.forEach((ok, i) => { if (ok) { add(batch[i], mk(batch[i])); any = true; } });
      if (!any) misses++;
      n += 6;
    }
  }
  return Array.from(nums.values()).sort((a, b) => a.number - b.number);
}

// FIX 9: las sinopsis cortas (películas, OVAs) se perdían por el mínimo de 40/80 caracteres
// y acababa devolviéndose un párrafo del ranking lateral.
function synopsisOf(doc) {
  const JUNK = /AnimeID|Copyright|Reg[ií]strate|Todos los videos|Cu[eé]ntanos|Reportar|comentarios/i;
  try {
    const h = Array.from(doc.querySelectorAll('h2,h3')).find((x) => /^sinopsis/i.test(text(x)));
    if (h) {
      // 1) hermanos siguientes del título; 2) hermanos del contenedor; 3) texto del contenedor sin el título
      let node = h;
      for (let nivel = 0; node && nivel < 3; nivel++, node = node.parentElement) {
        let n = node.nextElementSibling;
        for (let i = 0; n && i < 5; i++, n = n.nextElementSibling) {
          const t = text(n);
          if (t.length > 30 && t.length < 3000 && !JUNK.test(t.slice(0, 120)) && !/^h[1-6]$/i.test(n.tagName)) return t;
        }
      }
      const par = h.parentElement;
      if (par) {
        const t = text(par).replace(text(h), '').trim();
        if (t.length > 30 && t.length < 3000 && !JUNK.test(t.slice(0, 120))) return t;
      }
    }
    // 4) descripción declarada por la propia página
    const meta = firstAttr(doc.querySelector('meta[name="description"], meta[property="og:description"]'), ['content']);
    const metaTxt = clean(meta);
    if (metaTxt.length > 30 && !JUNK.test(metaTxt.slice(0, 120))) return metaTxt;
    // 5) el párrafo más largo de la página que parezca una sinopsis
    let best = '';
    doc.querySelectorAll('p').forEach((p) => {
      const t = text(p);
      if (t.length > best.length && t.length >= 80 && t.length < 3000 && !JUNK.test(t.slice(0, 120))) best = t;
    });
    return best;
  } catch (_) {
    return '';
  }
}

return {
  id: 'animeid_online',
  name: 'AnimeID',
  version: 5,
  baseUrl: BASE_URL,
  filters: getFilters,

  async home(page = 1) {
    return directory({ order: 'latest' }, page);
  },

  async search(query, page = 1, filters = {}) {
    const q = String(query || '').trim();
    const p = Math.max(1, Number(page || 1));
    const f = {
      genre: selected((filters || {}).genre), type: selected((filters || {}).type),
      status: selected((filters || {}).status), sub: selected((filters || {}).sub),
      order: selected((filters || {}).order)
    };
    if (!q) return directory(f, p);

    const enc = encodeURIComponent(q);
    const pg = p > 1 ? `&page=${p}` : '';
    const urls = [
      `/?s=${enc}${pg}`, `/buscar?q=${enc}${pg}`, `/search?q=${enc}${pg}`, `/anime/?s=${enc}${pg}`,
      `/anime/?search=${enc}${pg}`, `/anime/?q=${enc}${pg}`, `/animes?s=${enc}${pg}`,
      `/buscar/${enc}`, `/search/${enc}`
    ].map((x) => BASE_URL + x);
    const tokens = norm(q).split(/\s+/).filter(Boolean);
    for (const u of urls) {
      try {
        const { doc } = await getDoc(u);
        // Si la ruta ignora la búsqueda devolvería el listado entero: solo se queda lo que coincide
        const list = postFilter(parseCards(doc, u), f).filter((x) => tokens.every((t) => norm(x.title).includes(t)));
        if (list.length) return strip(list);
      } catch (_) {}
    }
    return [];
  },

  async details(url) {
    const target = abs(url, BASE_URL);
    const slug = slugOf(target);
    const { doc, html } = await getDoc(target);
    const body = text(doc.body);

    const title = text(doc.querySelector('h1')) ||
      clean(firstAttr(doc.querySelector('meta[property="og:title"]'), ['content']).replace(/\s*[—-]\s*AnimeID.*$/i, '')) || 'Anime';
    const cover = abs(
      firstAttr(doc.querySelector('img[alt^="Portada"]'), ['data-src', 'src']) ||
      firstAttr(doc.querySelector('meta[property="og:image"]'), ['content']), target);

    // Géneros: solo los de la ficha (los del ranking lateral aparecen después de la sinopsis)
    const sin = Array.from(doc.querySelectorAll('h2,h3')).find((x) => /^sinopsis/i.test(text(x)));
    let genreEls = Array.from(doc.querySelectorAll('a[href*="/genres/"]'));
    try {
      if (sin) genreEls = genreEls.filter((a) => sin.compareDocumentPosition(a) & 2); // 2 = aparece antes
    } catch (_) {}
    if (!genreEls.length) genreEls = Array.from(doc.querySelectorAll('a[href*="/genres/"]')).slice(0, 6);
    const genres = Array.from(new Set(genreEls.map(text).filter((t) => t && t.length <= 30)));

    const status = infoValue(body, 'Estado', 'En emisi[oó]n|Finalizado|Pr[oó]ximamente');
    const yearM = body.match(/Estreno\s*[A-Za-zñÑ]{3}\s+\d{1,2},\s*(\d{4})/) || body.match(/Estreno\s*:?\s*(\d{4})/);
    const episodes = await extractEpisodes(doc, html, target, body);

    return {
      url: target,
      title,
      cover,
      banner: cover,
      description: synopsisOf(doc),
      genres,
      status: status || undefined,
      year: yearM ? Number(yearM[1]) : undefined,
      episodes
    };
  },

  async videos(episodeUrl) {
    const target = abs(episodeUrl, BASE_URL);
    const { doc, html } = await getDoc(target, { headers: { Referer: BASE_URL + '/' } });
    const servers = await extractServers(doc, html, target);
    if (!servers.length) throw new Error('Sin servidores · ' + diagVideos(doc, html, target));
    return servers;
  }
};
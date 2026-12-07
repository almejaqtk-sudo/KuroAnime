const BASE_URL = 'https://pelisflix1.center';

const genrePaths = new Map();
let genresCache = null;
let genresCacheAt = 0;
let typeRootsCache = null;
let typeRootsCacheAt = 0;
const CACHE_TTL_FILTERS = 30 * 60 * 1000;

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/* ---------------- RED: cola anti-rate-limit + reintentos + caché ---------------- */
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

// Devuelve { doc, html } de una sola descarga
async function getPage(url, ttl) {
  const html = await cachedText(url, ttl);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return { doc, html };
}
async function getHtml(url, ttl) { return (await getPage(url, ttl)).doc; }
async function getJson(url) {
  const txt = await rawText(url, { headers: { Accept: 'application/json, */*' } });
  return JSON.parse(txt);
}

function firstVal(v) {
  if (Array.isArray(v)) {
    const x = v.find(Boolean);
    return x ? String(x) : '';
  }
  return v ? String(v) : '';
}

function fixUrl(raw) {
  const s = String(raw || '').trim();
  return s.startsWith('//') ? 'https:' + s : s;
}

function safeAbs(raw, base) {
  try {
    return api.abs(fixUrl(raw), base);
  } catch (_) {
    return '';
  }
}

function hostOf(u) {
  try {
    return new URL(u).hostname.replace(/^www\./i, '');
  } catch (_) {
    return '';
  }
}

function isStaticAsset(url) {
  return /\.(css|js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|map)(\?|$)/i.test(url);
}

function isJunkUrl(url) {
  if (!url || !/^https?:\/\//i.test(url)) return true;
  if (isStaticAsset(url)) return true;
  return /(?:googlesyndication|doubleclick|googletagmanager|google-analytics|facebook\.com|twitter\.com|x\.com|instagram\.com|youtube\.com|youtu\.be|tiktok\.com|discord\.com|t\.me|whatsapp\.com|addthis|sharethis|histats|cnzz|popads|popcash|exoclick|juicyads|trafficjunky|propellerads|adsterra|mgid|taboola|outbrain|pelisflix1\.center\/(?:wp-content|wp-includes|wp-json|category|genero|generos|genre|pelicula|peliculas|serie|series|estrenos|page|search))/i.test(
    url
  );
}

const PLAYER_HOSTS = /(streamwish|hglink|vidhide|filemoon|mp4upload|ok\.ru|yourupload|streamtape|dood|voe\.sx|voe|mixdrop|upstream|lulustream|uqload|streamlare|sbembed|streamsb|fembed|vidguard|vgfplay|embedwish|wishembed|filelions|vembed|netu|waaw|hqq|mega\.nz|mediafire\.com|drive\.google\.com|1fichier\.com)/i;

function isPlayerUrl(url) {
  if (!url || isJunkUrl(url)) return false;
  if (PLAYER_HOSTS.test(hostOf(url))) return true;
  return /\.(?:m3u8|mp4)(?:\?|$)|\/(?:embed|e|player|v|f|d|watch)(?:[\/?-]|$)|[?&](?:trembed|embed|player|source)=/i.test(
    url
  );
}

// Orden de servidores: primero los que mejor reproduce la app. Ajusta según tus extractores.
const SERVER_RANK = [
  /streamwish|hglink|embedwish|wishembed|vidhide|filelions/i,
  /filemoon/i,
  /voe/i,
  /mp4upload/i,
  /streamtape/i,
  /dood/i,
  /ok\.ru|yourupload/i,
  /mixdrop|upstream|uqload|lulustream/i
];
function rankOf(item) {
  if (item.type === 'hls' || item.type === 'mp4') return -1;
  const combined = `${item.url} ${item.label}`;
  for (let i = 0; i < SERVER_RANK.length; i++) if (SERVER_RANK[i].test(combined)) return i;
  return SERVER_RANK.length;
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

const B64_RE = /^[A-Za-z0-9+/=]{24,}$/;

function cleanUrlCandidate(raw, baseUrl) {
  if (!raw) return '';
  let s = String(raw).trim();
  if (!s) return '';

  // Token base64: solo vale si decodifica a una URL o ruta; si no, se descarta
  // (antes se convertía en una dirección basura y aparecía como "servidor codificado").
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

  const full = safeAbs(s, baseUrl);
  if (!/^https?:\/\//i.test(full) || isJunkUrl(full)) return '';
  return full;
}

function pickText(doc, selectors) {
  for (const sel of selectors) {
    const el = doc.querySelector(sel);
    if (el && el.textContent && el.textContent.trim()) {
      return el.textContent.replace(/\s+/g, ' ').trim();
    }
  }
  return '';
}

function pickAttr(doc, selectors, attr) {
  for (const sel of selectors) {
    const el = doc.querySelector(sel);
    const val = el ? el.getAttribute(attr) : '';
    if (val && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function cleanTitle(t) {
  return norm(t)
    .replace(/^(?:ver|serie)\s+(?=\S)/i, '')
    .replace(/\s+online(?:\s+gratis)?$/i, '')
    .trim();
}

function detectLanguageTag(contextText) {
  const sample = String(contextText || '');
  if (/\blatino\b/i.test(sample)) return 'Latino';
  if (/\b(?:castellano|espa[ñn]ol|espa[ñn]a)\b/i.test(sample)) return 'Español';
  if (/\bsub(?:titulado|s)?\b|subt[ií]tulos/i.test(sample)) return 'Subtitulado';
  return '';
}

function formatServerLabel(rawName, url, contextText, index) {
  const cleanName = norm(
    String(rawName || '')
      .replace(/\b(sub(?:titulado)?|español|espanol|latino|castellano)\b/gi, '')
      .replace(/[|·\-–—()[\]]+/g, ' ')
  );

  let base = cleanName;
  if (!base || base.length > 40 || /^(?:opci[oó]n|opt|servidor|server|fuente)?\s*\d*$/i.test(base)) {
    base = hostOf(url) || `Servidor ${index + 1}`;
  }

  const lang = detectLanguageTag(`${rawName || ''} ${contextText || ''}`);
  return lang ? `${base} · ${lang}` : base;
}

/* ---------------- LISTADOS ---------------- */

function isNavOrCategoryUrl(pathname) {
  const p = String(pathname || '');
  return (
    p === '/' ||
    /^\/(?:genero|generos|genre|genres|categoria|categorias|category|tag|anio|ano|año|page|search|estrenos|tendencias)(?:\/|$)/i.test(
      p
    ) ||
    /^\/(?:pelicula|peliculas|serie|series|tvshows|movies)\/?$/i.test(p)
  );
}

function looksLikeContentUrl(pathname) {
  return /\/(?:pelicula|peliculas|serie|series|tvshows|movies|ver|film)\/[^/]+/i.test(pathname);
}

function itemType(url) {
  let p = String(url || '');
  try {
    p = new URL(url).pathname;
  } catch (_) {}
  if (/\/(?:series?|tvshows?|tv-shows?|capitulos?|episodios?)\//i.test(p)) return 'series';
  if (/\/(?:pelicula|peliculas|movies?|film)\//i.test(p)) return 'peliculas';
  return '';
}

function extractSubBadge(card, title) {
  const badges = Array.from(
    card.querySelectorAll('.badge, .quality, .calidad, .idioma, .audio, .year, .label, .tag, .meta, span')
  )
    .map((el) => norm(el.textContent))
    .filter((txt) => {
      if (!txt || txt === title || txt.length > 45) return false;
      return /(hd|cam|ts|4k|1080p|720p|latino|español|espanol|castellano|sub|serie|pel[ií]cula|temp\.?\s*\d+|t\d+|\d{4})/i.test(
        txt
      );
    });

  return badges.length > 0 ? [...new Set(badges)].join(' · ') : undefined;
}

function isBadCoverUrl(url) {
  if (!url) return true;
  const s = String(url).trim();
  if (!s || s.startsWith('data:') || s.startsWith('blob:') || s.startsWith('javascript:')) {
    return true;
  }
  if (/\/wp-content\/themes\//i.test(s)) return true;
  return /(?:^|[\/_-])(?:blank|placeholder|no-?image|no_poster|default|avatar|logo|favicon|icon|sprite|loading|spinner|banner|pixel|tracking)[^\/]*\.(?:png|jpe?g|gif|webp|svg|ico)(?:\?|$)/i.test(
    s
  );
}

function extractSrcsetUrl(srcset) {
  if (!srcset) return '';
  const parts = String(srcset)
    .split(',')
    .map((s) => s.trim().split(/\s+/)[0])
    .filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    if (!isBadCoverUrl(parts[i])) return parts[i];
  }
  return parts[parts.length - 1] || '';
}

function extractBgUrl(el) {
  if (!el) return '';
  const style = el.getAttribute('style') || '';
  const match = style.match(/background(?:-image)?\s*:\s*url\(["']?([^"')]+)["']?\)/i);
  return match ? match[1].trim() : '';
}

function coverFromImg(img, baseUrl) {
  if (!img) return '';
  const attrs = [
    'data-src',
    'data-lazy-src',
    'data-original',
    'data-lazy',
    'data-poster',
    'data-img',
    'data-thumb',
    'data-wpfc-original-src',
    'data-litespeed-src'
  ];
  const cands = attrs.map((a) => img.getAttribute(a));
  cands.push(
    extractSrcsetUrl(img.getAttribute('data-srcset')),
    extractSrcsetUrl(img.getAttribute('srcset')),
    img.getAttribute('src'),
    extractBgUrl(img)
  );

  for (const raw of cands) {
    const c = fixUrl(String(raw || '').trim());
    if (!c || isBadCoverUrl(c)) continue;
    const abs = safeAbs(c, baseUrl);
    if (/^https?:\/\//i.test(abs) && !isBadCoverUrl(abs)) return abs;
  }
  return '';
}

function extractCoverUrl(card, link, baseUrl) {
  const imgs = Array.from(card.querySelectorAll('img'));
  if (link && !card.contains(link)) {
    link.querySelectorAll('img').forEach((i) => imgs.push(i));
  }
  const covers = imgs.map((i) => coverFromImg(i, baseUrl)).filter(Boolean);

  // El sitio sirve las portadas desde cnddim.xyz y image.tmdb.org: se prefieren esas.
  const good = covers.find((u) => /image\.tmdb\.org|cnddim\.xyz\/sys\/poster/i.test(u));
  if (good) return good;
  if (covers.length) return covers[0];

  const sourceEl = card.querySelector('picture source[srcset], source[srcset]');
  const extra = [
    extractSrcsetUrl(sourceEl?.getAttribute('srcset')),
    extractBgUrl(card),
    extractBgUrl(link),
    ...Array.from(card.querySelectorAll('[style*="url("]')).map((el) => extractBgUrl(el))
  ];
  for (const raw of extra) {
    const c = fixUrl(String(raw || '').trim());
    if (!c || isBadCoverUrl(c)) continue;
    const abs = safeAbs(c, baseUrl);
    if (/^https?:\/\//i.test(abs) && !isBadCoverUrl(abs)) return abs;
  }
  return '';
}

function parseCards(cards, baseUrl) {
  const seen = new Set();
  const items = [];

  for (const card of cards) {
    const link = card.matches('a')
      ? card
      : card.querySelector('a[href*="/pelicula/"], a[href*="/serie/"], a[href*="/series/"], a[href*="/ver/"]') ||
        card.querySelector('a[href]');
    const href = link ? (link.getAttribute('href') || '').trim() : '';
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    const absUrl = safeAbs(href, baseUrl);
    if (!absUrl || seen.has(absUrl)) continue;

    let pathname = '';
    try {
      pathname = new URL(absUrl).pathname;
    } catch (_) {
      continue;
    }
    if (isNavOrCategoryUrl(pathname)) continue;

    const img = card.querySelector('img') || link?.querySelector('img');
    const cover = extractCoverUrl(card, link, baseUrl);

    if (!looksLikeContentUrl(pathname) && !cover) continue;

    const title = cleanTitle(
      card.querySelector('h2, h3, h4, .title, .entry-title, .movie-title, .name')?.textContent ||
        link?.getAttribute('title') ||
        img?.getAttribute('alt') ||
        link?.textContent ||
        ''
    );

    if (!title || /^cargando/i.test(title)) continue;

    seen.add(absUrl);
    items.push({
      title,
      cover,
      url: absUrl,
      sub: extractSubBadge(card, title)
    });
  }

  return items;
}

function parseList(doc, baseUrl) {
  const selectors = [
    'article',
    '.movie-card',
    '.item',
    '.post',
    '.result-item',
    'li.TPostMv',
    '.TPostMv',
    '.card'
  ];

  let best = [];
  for (const sel of selectors) {
    const found = Array.from(doc.querySelectorAll(sel));
    if (!found.length) continue;
    const items = parseCards(found, baseUrl);
    if (items.length > best.length) best = items;
  }

  if (best.length < 3) {
    const anchors = Array.from(
      doc.querySelectorAll('a[href*="/pelicula/"], a[href*="/serie/"], a[href*="/series/"]')
    );
    const cards = anchors.map((a) => a.closest('article, li, .item, .post') || a);
    const items = parseCards(cards, baseUrl);
    if (items.length > best.length) best = items;
  }

  return best;
}

async function firstNonEmpty(paths) {
  for (const path of paths) {
    try {
      const u = safeAbs(path, BASE_URL);
      const doc = await getHtml(u);
      const list = parseList(doc, u);
      if (list.length > 0) return list;
    } catch (_) {}
  }
  return [];
}

function pagePath(root, p) {
  const r = String(root).replace(/\/*$/, '/');
  return p > 1 ? `${r}page/${p}/` : r;
}

function filterByType(list, type, strict = false) {
  if (!type) return list;
  if (!strict && !list.some((i) => itemType(i.url))) return list;
  return list.filter((i) => itemType(i.url) === type);
}

async function getTypeRoots() {
  if (typeRootsCache && Date.now() - typeRootsCacheAt < CACHE_TTL_FILTERS) return typeRootsCache;

  const roots = { series: [], peliculas: [] };
  const push = (k, path) => {
    const r = String(path).replace(/\/*$/, '/');
    if (!roots[k].includes(r)) roots[k].push(r);
  };

  try {
    const doc = await getHtml(BASE_URL);
    doc.querySelectorAll('a[href]').forEach((a) => {
      const href = (a.getAttribute('href') || '').trim();
      if (!href || href === '#' || href.startsWith('javascript:')) return;
      let path = '';
      try {
        path = new URL(safeAbs(href, BASE_URL)).pathname;
      } catch (_) {
        return;
      }
      const segs = path.split('/').filter(Boolean);
      if (segs.length === 0 || segs.length > 2) return;
      const text = norm(a.textContent).toLowerCase();
      const last = segs[segs.length - 1].toLowerCase();

      if (
        /^(?:series?|tv-?shows?|series-online|ver-series|series-tv|todas-las-series)$/.test(last) ||
        /^(?:todas las )?series?$/.test(text)
      ) {
        push('series', path);
      } else if (
        /^(?:peliculas?|movies|peliculas-online|ver-peliculas|todas-las-peliculas)$/.test(last) ||
        /^(?:todas las )?pel[ií]culas?$/.test(text)
      ) {
        push('peliculas', path);
      }
    });
  } catch (_) {}

  ['/series/', '/serie/', '/tvshows/', '/series-online/', '/ver-series/'].forEach((r) => push('series', r));
  ['/peliculas/', '/movies/', '/peliculas-online/', '/ver-peliculas/'].forEach((r) => push('peliculas', r));

  typeRootsCache = roots;
  typeRootsCacheAt = Date.now();
  return roots;
}

async function fetchType(type, p) {
  const roots = await getTypeRoots();
  const paths = (roots[type] || []).flatMap((r) =>
    p > 1 ? [pagePath(r, p), `${r}?paged=${p}`] : [pagePath(r, p)]
  );
  const res = await firstNonEmpty(paths);
  if (res.length) return res;

  // Último recurso: portada filtrada por tipo, pero solo si realmente hay algo de ese tipo
  const home = await firstNonEmpty([p > 1 ? `/page/${p}/` : '/']);
  const filtered = filterByType(home, type, true);
  return filtered.length ? filtered : [];
}

async function fetchGenre(slug, p) {
  const known = genrePaths.get(slug);
  const roots = known
    ? [known]
    : [`/genero/${slug}/`, `/generos/${slug}/`, `/genre/${slug}/`, `/categoria/${slug}/`];
  return firstNonEmpty(roots.map((r) => pagePath(r, p)));
}

async function fetchSearch(q, p) {
  const enc = encodeURIComponent(q);
  // Rutas verificadas en el sitio: /domain_url?s= y /?s= funcionan; las de page/ van de respaldo.
  const paths = p > 1
    ? [`/domain_url?s=${enc}&paged=${p}`, `/?s=${enc}&paged=${p}`, `/page/${p}/?s=${enc}`]
    : [`/?s=${enc}`, `/domain_url?s=${enc}`];
  return firstNonEmpty(paths);
}

async function homeList(p) {
  const paths = p > 1 ? [`/page/${p}/`, `/peliculas/page/${p}/`] : ['/', '/peliculas/'];
  return firstNonEmpty(paths);
}

/* ---------------- DETALLES / EPISODIOS ---------------- */

function inChrome(el) {
  return !!el.closest('nav, footer, aside, .menu, .sub-menu, .sidebar, [class*="menu"], [class*="navbar"]');
}

function pickCover(doc, pageUrl) {
  const scoped = [];
  const sels = ['.post-thumbnail img', '.poster img', '.cover img', '.Image img', 'figure img', 'article img', 'main img'];
  for (const sel of sels) {
    for (const img of Array.from(doc.querySelectorAll(sel)).slice(0, 8)) {
      if (img.closest('nav, footer, aside, .menu')) continue;
      const c = coverFromImg(img, pageUrl);
      if (c) scoped.push(c);
    }
  }

  const all = Array.from(doc.querySelectorAll('img'))
    .slice(0, 60)
    .map((i) => coverFromImg(i, pageUrl))
    .filter(Boolean);
  const good = [...scoped, ...all].find((u) => /image\.tmdb\.org|cnddim\.xyz\/sys\/poster/i.test(u));
  if (good) return good;
  if (scoped.length) return scoped[0];

  const og = pickAttr(doc, ['meta[property="og:image"]', 'meta[name="twitter:image"]'], 'content');
  const ogAbs = og ? safeAbs(og, pageUrl) : '';
  return ogAbs && !isBadCoverUrl(ogAbs) ? ogAbs : '';
}

function extractGenres(doc) {
  let links = Array.from(doc.querySelectorAll('.genres a, .Genre a, .Genres a, a[rel="category tag"]'));
  if (!links.length) {
    links = Array.from(
      doc.querySelectorAll(
        'a[href*="/genero/"], a[href*="/generos/"], a[href*="/genre/"], a[href*="/categoria/"]'
      )
    ).filter((a) => !inChrome(a));
  }
  return [
    ...new Set(
      links
        .map((a) => norm(a.textContent).replace(/[,;]+$/, '').trim())
        .filter((t) => t && t.length <= 40)
    )
  ];
}

function extractEpisodes(doc, pageUrl) {
  const episodes = [];
  const seenKeys = new Set();
  const cleanBase = pageUrl.replace(/\/+$/, '');

  const addEpisode = (season, number, title, epUrl) => {
    const epNum = Number(number);
    if (!Number.isFinite(epNum) || epNum <= 0) return;
    const sNum = season ? Number(season) : 1;
    const fullUrl = epUrl ? safeAbs(epUrl, pageUrl) : pageUrl;
    const key = `${sNum}x${epNum}:${fullUrl}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    const t = norm(title);
    const label = t && t.length <= 80 ? t : sNum > 1 ? `T${sNum} · Episodio ${epNum}` : `Episodio ${epNum}`;
    episodes.push({ number: epNum, season: sNum, title: label, url: fullUrl });
  };

  // Temas tipo Dooplay: <ul class="episodios"><li><div class="numerando">1 - 3</div>...
  doc.querySelectorAll('ul.episodios li, .episodios li').forEach((li) => {
    const a = li.querySelector('a[href]');
    if (!a) return;
    const m = norm(li.querySelector('.numerando')?.textContent).match(/(\d+)\s*[-x]\s*(\d+)/);
    if (m) addEpisode(m[1], m[2], li.querySelector('.episodiotitle a')?.textContent || a.textContent, a.getAttribute('href'));
  });

  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || href === '#' || href.startsWith('javascript:')) continue;
    if (inChrome(a)) continue;

    const absHref = safeAbs(href, pageUrl);
    if (!absHref || absHref.replace(/\/+$/, '') === cleanBase) continue;

    let path = absHref;
    try {
      path = new URL(absHref).pathname;
    } catch (_) {}

    const text = norm(a.textContent);
    const aria = norm(a.getAttribute('aria-label') || a.getAttribute('title') || '');
    const combined = `${text} ${aria}`.trim();

    const hasEpPath =
      /\/(?:episodio|episodios|episode|capitulo|capitulos|cap|ep)[\/-]/i.test(path) ||
      /[-\/]\d+x\d+(?:[-\/]|$)/i.test(path);
    const hasEpText =
      /\b(?:s\d+\s*e\d+|\d+x\d+|episodio\s*\d+|ep\.?\s*\d+|cap[ií]tulo\s*\d+|cap\.?\s*\d+)\b/i.test(combined);
    if (!hasEpPath && !hasEpText) continue;

    let m =
      path.match(/(\d+)x(\d+)/i) ||
      combined.match(/(\d+)\s*x\s*(\d+)/i) ||
      combined.match(/s(\d+)\s*[-_x ]?\s*e(\d+)/i) ||
      path.match(/temporada[-_]?(\d+).*?(?:episodio|ep|cap(?:itulo)?)[-_\s]?(\d+)/i);

    if (m) {
      addEpisode(m[1], m[2], text || aria, absHref);
      continue;
    }

    m =
      path.match(/(?:episodio|episode|capitulo|cap|ep)[-_\/](\d+)/i) ||
      combined.match(/(?:episodio|ep\.?|cap[ií]tulo|cap\.?)\s*(\d+)/i);
    if (m) addEpisode(1, m[1], text || aria, absHref);
  }

  if (episodes.length === 0) {
    const title = cleanTitle(pickText(doc, ['h1', '.entry-title', '.title', 'title'])) || 'Reproducir';
    episodes.push({ number: 1, title, url: pageUrl });
  }

  episodes.sort((a, b) => (a.season || 1) - (b.season || 1) || a.number - b.number);
  return episodes;
}

function collectOptionsFromLinks(doc, matchRegex, pathMap) {
  const map = new Map();

  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    const abs = safeAbs(href, BASE_URL);
    if (!abs) continue;

    let pathname = '';
    try {
      pathname = new URL(abs).pathname;
    } catch (_) {
      pathname = href;
    }

    if (!matchRegex.test(pathname)) continue;
    if (/\/page\/\d+\/?$/i.test(pathname)) continue;

    const label = norm((a.textContent || '').replace(/\(\d+\)/g, '')).replace(/[,;]+$/, '');
    if (!label || label.length > 50 || /^(ver todo|más|mas|inicio|home|all)$/i.test(label)) {
      continue;
    }

    const parts = pathname.replace(/^\/+|\/+$/g, '').split('/');
    const slug = decodeURIComponent(parts[parts.length - 1] || '').trim();
    if (!slug) continue;

    if (!map.has(slug)) {
      map.set(slug, { v: slug, t: label });
      if (pathMap) pathMap.set(slug, pathname.replace(/\/*$/, '/'));
    }
  }

  return Array.from(map.values());
}

return {
  id: 'pelisflix1',
  name: 'PelisFlix',
  version: 4,
  baseUrl: BASE_URL,

  async getFilters() {
    if (!genresCache || Date.now() - genresCacheAt > CACHE_TTL_FILTERS) {
      try {
        const doc = await getHtml(BASE_URL);
        const opts = collectOptionsFromLinks(
          doc,
          /\/(?:genero|generos|genre|genres|categoria|categorias)\/[^/?#]+\/?$/i,
          genrePaths
        );
        if (opts.length) { genresCache = opts; genresCacheAt = Date.now(); }
      } catch (_) {}
    }

    const filters = [];
    if (genresCache) {
      filters.push({ id: 'genre', label: 'Género', multi: false, options: genresCache });
    }
    filters.push({
      id: 'type',
      label: 'Tipo',
      multi: false,
      options: [
        { v: 'peliculas', t: 'Películas' },
        { v: 'series', t: 'Series' }
      ]
    });
    return filters;
  },

  async home(page = 1) {
    return homeList(Math.max(1, Number(page || 1)));
  },

  async search(query, page = 1, filters = {}) {
    const q = norm(query);
    const p = Math.max(1, Number(page || 1));
    const f = filters && typeof filters === 'object' ? filters : {};
    const genre = firstVal(f.genre).replace(/^\/+|\/+$/g, '');
    const type = firstVal(f.type);

    if (!q && !genre && !type) return homeList(p);

    try {
      let list = [];

      if (genre) {
        list = await fetchGenre(genre, p);
        list = filterByType(list, type);
        if (q) {
          const needle = q.toLowerCase();
          const byTitle = list.filter((i) => String(i.title || '').toLowerCase().includes(needle));
          if (byTitle.length) return byTitle;
          list = filterByType(await fetchSearch(q, p), type);
        }
      } else if (q) {
        list = filterByType(await fetchSearch(q, p), type);
      } else {
        list = await fetchType(type, p);
      }

      return list;
    } catch (_) {
      return [];
    }
  },

  async details(url) {
    const absUrl = api.abs(url, BASE_URL);
    const doc = await getHtml(absUrl);

    const title = cleanTitle(pickText(doc, ['h1', '.entry-title', '.title', 'header h1', 'main h1']));
    const cover = pickCover(doc, absUrl);

    const description =
      pickText(doc, ['.synopsis', '.description', '.Description p', '.entry-content p']) ||
      pickAttr(doc, ['meta[name="description"]', 'meta[property="og:description"]'], 'content');

    // Año: solo del bloque de la ficha (no de un título recomendado del body)
    const info =
      doc.querySelector('.entry-content, article, main, .single, [class*="single"]') ||
      doc.body || doc.documentElement;
    const yearText =
      pickText(info, ['.year', 'span.year', '.Date', '.date', '.release', '.entry-meta time']) ||
      (info.textContent || '');
    let yearMatch = yearText.match(/\b(19\d\d|20\d\d)\b/);
    if (!yearMatch) {
      const ogTitle = pickAttr(doc, ['meta[property="og:title"]'], 'content') || '';
      yearMatch = ogTitle.match(/\b(19\d\d|20\d\d)\b/);
    }
    const year = yearMatch ? Number(yearMatch[1]) : undefined;

    return {
      title,
      cover,
      description,
      genres: extractGenres(doc),
      year,
      episodes: extractEpisodes(doc, absUrl)
    };
  },

  async videos(episodeUrl, ctx) {
    const absUrl = api.abs(episodeUrl, BASE_URL);
    // Una sola descarga: el DOM se construye en memoria (una petición por episodio)
    const html = await cachedText(absUrl, 60000);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const siteHost = hostOf(absUrl);

    const candidates = [];
    const seen = new Set();
    const proxies = [];

    const add = (rawUrl, rawName = '', ctxText = '', trusted = false, pageUrl = absUrl) => {
      const full = cleanUrlCandidate(rawUrl, pageUrl);
      if (!full || seen.has(full)) return;
      if (!trusted && !isPlayerUrl(full)) return;
      if (full.replace(/\/+$/, '') === absUrl.replace(/\/+$/, '')) return;
      seen.add(full);

      // Enlaces del propio sitio (p. ej. ?trembed=0&trid=...): se abren para sacar el reproductor real
      if (hostOf(full) === siteHost && !/\.(?:m3u8|mp4)(?:\?|$)/i.test(full)) {
        if (proxies.length < 8) proxies.push({ url: full, name: rawName });
        return;
      }

      candidates.push({
        label: formatServerLabel(rawName, full, ctxText, candidates.length),
        url: full,
        type: detectSourceType(full, rawName)
      });
    };

    const scan = async (d, rawHtml, pageUrl, hint) => {
      // Nombres de opciones (Opt1, Opt2...) usados por varios temas
      const optNames = {};
      d.querySelectorAll('[data-tplayernv]').forEach((li) => {
        optNames[li.getAttribute('data-tplayernv')] = norm(li.textContent).slice(0, 60);
      });

      d.querySelectorAll('iframe').forEach((iframe) => {
        const src =
          iframe.getAttribute('src') ||
          iframe.getAttribute('data-src') ||
          iframe.getAttribute('data-lazy-src') ||
          iframe.getAttribute('data-litespeed-src') ||
          '';
        const holder = iframe.closest('[id^="Opt"]');
        const name =
          hint ||
          iframe.getAttribute('data-server') ||
          iframe.getAttribute('data-label') ||
          iframe.getAttribute('title') ||
          (holder ? optNames[holder.id] : '') ||
          '';
        add(src, name, name, true, pageUrl);
      });

      d.querySelectorAll('video, video source').forEach((el) => {
        const src = el.getAttribute('src') || el.getAttribute('data-src') || '';
        add(src, el.getAttribute('label') || hint || 'Video', '', false, pageUrl);
      });

      // Temas tipo Dooplay: el reproductor se pide a la API REST
      const posts = Array.from(d.querySelectorAll('[data-post][data-nume]')).slice(0, 10);
      for (const el of posts) {
        const post = el.getAttribute('data-post');
        const nume = el.getAttribute('data-nume');
        const type = el.getAttribute('data-type') || 'movie';
        if (!post || !nume || /^trailer$/i.test(nume)) continue;
        try {
          const res = await getJson(api.abs(`/wp-json/dooplayer/v2/${post}/${type}/${nume}`, BASE_URL));
          const emb = String((res && (res.embed_url || res.url)) || '');
          const m = emb.match(/src=["']([^"']+)["']/i);
          add(m ? m[1] : emb, norm(el.textContent).slice(0, 40), '', true, pageUrl);
        } catch (_) {}
      }

      const dataAttrs = [
        'data-src',
        'data-url',
        'data-embed',
        'data-player',
        'data-link',
        'data-video',
        'data-file',
        'data-iframe'
      ];
      d.querySelectorAll('*').forEach((el) => {
        if (el.tagName === 'IMG') return;
        for (const attr of dataAttrs) {
          const val = el.getAttribute(attr);
          if (!val) continue;
          const name =
            hint ||
            el.getAttribute('data-server') ||
            el.getAttribute('data-name') ||
            el.getAttribute('title') ||
            norm(el.textContent).slice(0, 40);
          add(val, name, '', false, pageUrl);
        }
      });

      const unescaped = String(rawHtml || '')
        .replace(/\\\//g, '/')
        .replace(/\\u0026/g, '&')
        .replace(/&amp;/g, '&');

      // Barrido genérico: solo URLs que parezcan un reproductor (host conocido o /embed/, .m3u8, .mp4)
      const urls = (unescaped.match(/https?:\/\/[^\s"'<>`\\)]+/gi) || []).slice(0, 120);
      for (const u of urls) {
        if (isPlayerUrl(u)) add(u, hint || `Fuente ${candidates.length + 1}`, '', true, pageUrl);
      }

      // Base64: solo si decodifica a una URL de reproductor (cleanUrlCandidate descarta el resto)
      const b64 = unescaped.match(/["']([A-Za-z0-9+/=]{32,})["']/g) || [];
      for (const token of b64.slice(0, 40)) {
        const raw = token.slice(1, -1);
        let decoded = '';
        try { decoded = atob(raw); } catch (_) { continue; }
        if (/^https?:\/\//i.test(decoded) && isPlayerUrl(decoded)) {
          add(decoded, hint || 'Servidor', '', true, pageUrl);
        }
      }
    };

    await scan(doc, html, absUrl, '');

    for (let i = 0; i < proxies.length && i < 8; i++) {
      const px = proxies[i];
      try {
        const { doc: pDoc, html: pHtml } = await getPage(px.url, 60000);
        await scan(pDoc, pHtml, px.url, px.name);
      } catch (_) {}
    }

    // Orden estable: enlaces directos, luego SERVER_RANK, luego el resto
    return candidates.sort((a, b) => rankOf(a) - rankOf(b));
  }
};
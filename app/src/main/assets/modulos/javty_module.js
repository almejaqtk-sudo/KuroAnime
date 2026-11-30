const BASE_URL = 'https://javty.com';
const HOME_URL = 'https://javty.com/';
// Las portadas llevan "#kref=<referer>" para que la app las pida con el Referer correcto (hotlink protection)
const COVER_REF = '#kref=' + encodeURIComponent(BASE_URL + '/');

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
  return /(streamwish|hglink|vidhide|filemoon|mp4upload|maxstream|ok\.ru|okru|yourupload|streamtape|dood|voe|mixdrop|upstream|lulustream|javtiful|mega\.nz|mediafire|drive\.google|1fichier|\.m3u8|\.mp4)/i.test(
    combined
  );
}

function cleanUrlCandidate(raw, baseUrl) {
  if (!raw) return '';
  let s = String(raw).trim();
  if (!s) return '';

  if (/^[A-Za-z0-9+/=]{24,}$/.test(s) && !s.startsWith('/') && s.length % 4 === 0) {
    let decoded = '';
    try { decoded = atob(s).trim(); } catch (_) {}
    if (/^https?:\/\//i.test(decoded) || decoded.startsWith('//')) s = decoded;
    else return ''; // texto base64 cualquiera: no es un enlace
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

  try {
    const full = api.abs(s, baseUrl);
    if (!/^https?:\/\//i.test(full) || isStaticAsset(full)) return '';
    return full;
  } catch (_) {
    return '';
  }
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

function detectLanguageTag(contextText, url) {
  const sample = `${contextText || ''} ${url || ''}`;
  if (/\b(?:español|espanol|latino|castellano|dub|es)\b/i.test(sample)) {
    return 'Español';
  }
  if (/\b(?:sub(?:titulado)?|subtítulos|subtitulos|eng\s*sub|sub)\b/i.test(sample)) {
    return 'Subtitulado';
  }
  return 'Subtitulado';
}

function formatServerLabel(rawName, url, contextText, index) {
  const cleanName = String(rawName || '')
    .replace(/\b(sub(?:titulado)?|español|espanol|latino|castellano)\b/gi, '')
    .replace(/[|·\-–—()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let base = cleanName;
  if (!base) {
    try {
      base = new URL(url).hostname.replace(/^www\./i, '');
    } catch (_) {
      base = `Servidor ${index + 1}`;
    }
  }

  const lang = detectLanguageTag(`${rawName || ''} ${contextText || ''}`, url);
  return lang ? `${base} · ${lang}` : base;
}

function isNavOrCategoryUrl(href) {
  return (
    /\/(?:categories|category|actresses|actress|jav|most-viewed|english-subtitle|uncensored|studios|labels|series|actors|search|page)\/?$/i.test(
      href
    ) || href === '/'
  );
}

function extractSubBadge(card, title) {
  const badges = Array.from(
    card.querySelectorAll('.badge, .duration, .quality, .calidad, .meta, .views, .rating, .sub, .time, span')
  )
    .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
    .filter((txt) => {
      if (!txt || txt === title || txt.length > 45) return false;
      return /(hd|4k|1080p|720p|sub|español|espanol|uncensored|censored|\d{1,2}:\d{2}(?::\d{2})?|\d{4})/i.test(
        txt
      );
    });

  return badges.length > 0 ? [...new Set(badges)].join(' · ') : undefined;
}

function isEmptyOrEndPage(doc, items) {
  return !doc || !Array.isArray(items) || items.length === 0;
}

function extractSrcsetUrl(srcset) {
  if (!srcset) return '';
  const parts = String(srcset)
    .split(',')
    .map((s) => s.trim().split(/\s+/)[0])
    .filter(Boolean);
  return parts[parts.length - 1] || '';
}

function extractBgUrl(el) {
  if (!el) return '';
  const style = el.getAttribute('style') || '';
  const match = style.match(/background(?:-image)?\s*:\s*url\(["']?([^"')]+)["']?\)/i);
  return match ? match[1].trim() : '';
}

// Marcadores de posición habituales (el icono gris de "play", imágenes vacías, carga diferida…)
function isPlaceholderImg(u) {
  const s = String(u || '').trim();
  if (!s) return true;
  if (/^(data|blob|javascript):/i.test(s)) return true;
  const file = s.split(/[?#]/)[0].split('/').pop().toLowerCase();
  if (/\.svg$/.test(file)) return true;
  // Solo cuenta el NOMBRE del archivo, no el resto de la ruta
  return /^(?:placeholder|blank|spacer|loading|loader|lazy(?:load)?|no[-_]?image|noimg|default|empty|pixel|transparent|1x1|play(?:[-_]?(?:icon|button))?)(?:[-_.\d]|$)/.test(file);
}

// Todas las URLs de imagen que aparecen en cualquier atributo de un elemento (data-*, srcset, style…)
function imageUrlsFromAttrs(el) {
  const out = [];
  if (!el || !el.attributes) return out;
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (name === 'alt' || name === 'title' || name === 'class' || name === 'id' || name === 'href') continue;
    const val = String(attr.value || '').trim();
    if (!val) continue;
    if (/srcset/.test(name)) {
      out.push(extractSrcsetUrl(val));
      continue;
    }
    if (/^style$/.test(name)) {
      out.push(extractBgUrl(el));
      continue;
    }
    if (/\.(?:jpe?g|png|webp|avif|gif)(?:[?#].*)?$/i.test(val) || /^(?:https?:)?\/\/.+\/(?:thumb|thumbs|cover|covers|image|images|img|poster|preview)\//i.test(val)) {
      out.push(val);
    }
  }
  return out;
}

function extractCoverUrl(card, link, baseUrl) {
  // Primero la <img> del propio enlace, luego las de la tarjeta (que ya es pequeña, ver findCard)
  const imgs = Array.from(new Set([
    ...(link ? Array.from(link.querySelectorAll('img')) : []),
    ...Array.from(card.querySelectorAll('img')).slice(0, 3)
  ]));
  const sourceEl = card.querySelector('picture source[srcset], source[srcset]');

  const lazyAttrs = [
    'data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'data-poster', 'data-bg',
    'data-img', 'data-image', 'data-thumb', 'data-thumbnail', 'data-preview', 'data-cover'
  ];

  const candidates = [];
  for (const img of imgs) {
    for (const a of lazyAttrs) candidates.push(img.getAttribute(a));
    candidates.push(extractSrcsetUrl(img.getAttribute('data-srcset')));
    candidates.push(extractSrcsetUrl(img.getAttribute('srcset')));
    candidates.push(img.getAttribute('src'));
    candidates.push(...imageUrlsFromAttrs(img));
    candidates.push(extractBgUrl(img));
  }
  candidates.push(extractSrcsetUrl(sourceEl?.getAttribute('srcset')));
  // A veces la imagen real está en el contenedor (background-image / data-*), solo en elementos de ESTA tarjeta
  const holders = [link, card, ...Array.from(card.querySelectorAll('[data-src], [data-bg], [data-thumb], [data-background], [style*="url("]')).slice(0, 6)];
  for (const h of holders) {
    if (!h) continue;
    for (const a of lazyAttrs) candidates.push(h.getAttribute?.(a));
    candidates.push(extractBgUrl(h));
    candidates.push(...imageUrlsFromAttrs(h));
  }

  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (isPlaceholderImg(clean)) continue;
    try {
      const full = api.abs(clean, baseUrl);
      if (!/^https?:\/\//i.test(full)) continue;
      return full.split('#')[0] + COVER_REF;
    } catch (_) {}
  }

  return '';
}

function cleanCardTitle(rawTitle) {
  return String(rawTitle || '')
    .replace(/^thumbnail\s+(?:for|of)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCardTitle(card, link, img) {
  const textCandidates = [
    card.querySelector('h2, h3, h4, .title, .video-title, .entry-title, .name, .caption')?.textContent,
    link?.getAttribute('title'),
    link?.textContent,
    img?.getAttribute('title'),
    img?.getAttribute('alt')
  ];

  for (const cand of textCandidates) {
    const cleaned = cleanCardTitle(cand);
    if (cleaned && !/^cargando/i.test(cleaned)) {
      return cleaned;
    }
  }

  return '';
}

// Busca la tarjeta MÁS PEQUEÑA que contiene la imagen de este enlace.
// (Antes subía hasta 6 niveles y acababa en el contenedor de toda la grilla: todas las
//  tarjetas terminaban con la portada de la primera, o con ninguna.)
function findCard(link) {
  if (link.querySelector('img')) return link;
  let node = link;
  for (let d = 0; d < 4 && node.parentElement; d++) {
    node = node.parentElement;
    if (node.querySelector('img')) {
      return node.querySelectorAll('img').length > 3 ? null : node;
    }
  }
  return null;
}

const RESERVED_PATH = /^\/(?:category|categories|actress|actresses|studio|studios|label|labels|series|actor|actors|page|search|tag|tags|genre|genres|login|register|signup|dmca|contact|privacy|terms|2257|about|faq|sitemap|feed|api|cdn-cgi|wp-[a-z]+)(?:\/|$)/i;

function parseList(doc, baseUrl) {
  const byUrl = new Map();

  for (const link of Array.from(doc.querySelectorAll('a[href]'))) {
    const href = (link.getAttribute('href') || '').trim();
    if (!href || href === '#' || /^(?:javascript|mailto|tel):/i.test(href)) continue;

    let absUrl = '';
    let pathname = '';
    try {
      const parsed = new URL(api.abs(href, baseUrl));
      if (parsed.hostname && !/(^|\.)javty\.com$/i.test(parsed.hostname)) continue;
      pathname = parsed.pathname.replace(/\/+$/, '') || '/';
      parsed.hash = '';
      absUrl = parsed.href.replace(/\/+$/, '');
    } catch (_) { continue; }

    if (pathname === '/' || isNavOrCategoryUrl(pathname) || RESERVED_PATH.test(pathname)) continue;
    if (isStaticAsset(absUrl)) continue;

    const card = findCard(link);
    if (!card) continue; // un enlace sin imagen cerca no es una tarjeta de video

    const img = link.querySelector('img') || card.querySelector('img');
    const titleCandidates = [
      link.getAttribute('title'), link.getAttribute('aria-label'),
      img?.getAttribute('alt'), img?.getAttribute('title'),
      link.querySelector('h1,h2,h3,h4,.title,.name')?.textContent,
      card.querySelector('h1,h2,h3,h4,.title,.name')?.textContent,
      link.textContent
    ];
    let title = '';
    for (const raw of titleCandidates) {
      const candidate = cleanCardTitle(raw);
      if (candidate && candidate.length >= 3 && candidate.length <= 350 &&
          !/^(?:home|jav|most viewed|english subtitle|uncensored|categories|actresses|studios|search|see all|read more)$/i.test(candidate)) {
        title = candidate;
        break;
      }
    }
    if (!title) continue;

    const cover = extractCoverUrl(card, link, baseUrl);
    const prev = byUrl.get(absUrl);
    if (prev) {
      // el mismo video suele tener dos enlaces (miniatura y título): se completa lo que falte
      if (!prev.cover && cover) prev.cover = cover;
      continue;
    }
    byUrl.set(absUrl, { title, cover, url: absUrl, sub: extractSubBadge(card, title) });
  }

  return Array.from(byUrl.values());
}

// ---------- Paginación ----------
// El sitio puede paginar con /page/2/, ?page=2, ?paged=2... En vez de adivinar, se leen los enlaces de
// paginación de la página 1, se recuerda el estilo que funciona y se comprueba que la página N traiga
// videos DISTINTOS a los de la página 1 (si el sitio repite la 1, la app creía que no había más).
let PAGE_STYLE = ''; // 'path' | 'query:page' | 'query:paged' ...

function setPage(url, p, style) {
  const u = new URL(url);
  if (style === 'path') {
    u.pathname = u.pathname.replace(/\/page\/\d+\/?$/i, '').replace(/\/+$/, '') + '/page/' + p + '/';
  } else if (style.startsWith('query:')) {
    u.searchParams.set(style.slice(6), String(p));
  }
  return u.href;
}

function detectStyles(doc) {
  const found = [];
  const push = (st) => { if (st && !found.includes(st)) found.push(st); };
  const scope = doc.querySelectorAll('.pagination a[href], .pager a[href], nav a[href], [class*="pagin"] a[href], a[rel="next"], link[rel="next"]');
  for (const el of Array.from(scope)) {
    const href = el.getAttribute('href') || '';
    const q = href.match(/[?&](page|paged|p|pg|pagina)=\d+/i);
    if (q) push('query:' + q[1].toLowerCase());
    if (/\/page\/\d+/i.test(href)) push('path');
  }
  return found;
}

async function listPage(url1, p) {
  if (p <= 1) {
    const doc = await api.html(url1);
    return parseList(doc, url1);
  }
  const doc1 = await api.html(url1); // casi siempre sale de la caché de la app
  const list1 = parseList(doc1, url1);
  const first = new Set(list1.map((x) => x.url));
  const styles = [PAGE_STYLE, ...detectStyles(doc1), 'path', 'query:page', 'query:paged']
    .filter((v, i, arr) => v && arr.indexOf(v) === i);
  for (const st of styles) {
    try {
      const target = setPage(url1, p, st);
      const doc = await api.html(target);
      const list = parseList(doc, target);
      if (!list.length) continue;
      if (list.every((x) => first.has(x.url))) continue; // el sitio devolvió la página 1 otra vez
      PAGE_STYLE = st;
      return list;
    } catch (e) {
      api.log('JavTY: paginación ' + st + ' falló -> ' + ((e && e.message) || e));
    }
  }
  return []; // no hay más páginas
}

// Prueba varias URLs base. Si NINGUNA responde en la página 1, lanza el error real (la app lo muestra);
// si responden pero no hay videos, devuelve [].
async function firstList(urls, p) {
  let lastErr = null, reached = false;
  for (const u of urls) {
    try {
      const list = await listPage(u, p);
      reached = true;
      if (list.length) return dedupeByTitle(list);
      api.log('JavTY: 0 videos en ' + u + ' (página ' + p + ')');
    } catch (e) {
      lastErr = e;
      api.log('JavTY: error en ' + u + ' -> ' + ((e && e.message) || e));
    }
  }
  if (!reached && lastErr && p <= 1) throw lastErr;
  return [];
}

function dedupeByTitle(list) {
  const seenT = new Set();
  return list.filter((x) => {
    const k = x.title.toLowerCase();
    if (seenT.has(k)) return false;
    seenT.add(k);
    return true;
  });
}

function withPageQuery(rawUrl, page) {
  const p = Math.max(1, Number(page || 1));
  if (p <= 1) return rawUrl;
  try {
    const u = new URL(rawUrl);
    u.searchParams.set('page', String(p));
    return u.toString();
  } catch (_) {
    return `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}page=${p}`;
  }
}

function collectOptionsFromLinks(doc, matchRegex) {
  const map = new Map();
  const anchors = Array.from(doc.querySelectorAll('a[href]'));

  for (const a of anchors) {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    let abs;
    try {
      abs = api.abs(href, BASE_URL);
    } catch (_) {
      continue;
    }

    let pathname = '';
    try {
      pathname = new URL(abs).pathname;
    } catch (_) {
      pathname = href;
    }

    if (!matchRegex.test(pathname)) continue;
    if (/\/page\/\d+\/?$/i.test(pathname)) continue;

    const clone = a.cloneNode(true);
    clone.querySelectorAll('.count, .badge, .total, small, sup, em').forEach((n) => n.remove());
    const label = (clone.textContent || '')
      .replace(/\(\d+\)/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/(?<=[^\d\s])\s*\d[\d.,]*$/, '') // contador pegado al final: "Mother2,753"
      .trim();
    if (!label || label.length > 50 || /^(ver todo|más|mas|inicio|home|all|categories|actresses)$/i.test(label)) {
      continue;
    }

    const parts = pathname.replace(/^\/+|\/+$/g, '').split('/');
    const slug = decodeURIComponent(parts[parts.length - 1] || '').trim();
    if (!slug) continue;

    if (!map.has(slug)) {
      map.set(slug, { v: slug, t: label });
    }
  }

  return Array.from(map.values());
}

return {
  id: 'javty',
  name: 'JavTY',
  version: 5,

  async getFilters() {
    const filters = [];
    const pages = [HOME_URL, api.abs('/categories', BASE_URL), api.abs('/actresses', BASE_URL)];
    const genres = new Map(), actresses = new Map();
    for (const target of pages) {
      try {
        const doc = await api.html(target);
        for (const opt of collectOptionsFromLinks(doc, /\/category\/[^/?#]+\/?$/i))
          if (!genres.has(opt.v)) genres.set(opt.v, opt);
        for (const opt of collectOptionsFromLinks(doc, /\/actress\/[^/?#]+\/?$/i))
          if (!actresses.has(opt.v)) actresses.set(opt.v, opt);
      } catch (_) {}
    }
    if (genres.size) filters.push({ id: 'genre', label: 'Categoría', multi: false, options: [...genres.values()] });
    filters.push({ id: 'type', label: 'Tipo', multi: false, options: [
      { v: 'english-subtitle', t: 'English Subtitle' },
      { v: 'uncensored', t: 'Uncensored' }
    ]});
    if (actresses.size) filters.push({ id: 'actress', label: 'Actriz', multi: false, options: [...actresses.values()].slice(0, 100) });
    return filters;
  },
  async home(page = 1, filters = {}) {
    // La app llama home(página, filtros) cuando una categoría se queda sin resultados:
    // devolver el inicio ahí mezclaba videos de otra cosa, así que con filtros no hay más.
    if (filters && typeof filters === 'object' && Object.values(filters).some(Boolean)) return [];
    const p = Math.max(1, Number(page || 1));
    return firstList([HOME_URL, api.abs('/jav', BASE_URL), api.abs('/new-releases', BASE_URL)], p);
  },
  async search(query, page = 1, filters = {}) {
    const q = String(query || '').trim();
    const p = Math.max(1, Number(page || 1));
    const f = filters && typeof filters === 'object' ? filters : {};
    const one = v => Array.isArray(v) ? v.filter(Boolean) : (v ? [v] : []);
    const genres = one(f.genre), types = one(f.type), actresses = one(f.actress);
    if (!q && !genres.length && !types.length && !actresses.length) return this.home(p);

    const urls = [];
    for (const g of genres) urls.push(api.abs(`/category/${encodeURIComponent(g)}`, BASE_URL));
    for (const a of actresses) urls.push(api.abs(`/actress/${encodeURIComponent(a)}`, BASE_URL));
    for (const t of types) urls.push(api.abs(`/${encodeURIComponent(t)}`, BASE_URL));
    if (q) {
      const enc = encodeURIComponent(q);
      urls.push(api.abs(`/?s=${enc}`, BASE_URL), api.abs(`/search/${enc}`, BASE_URL));
    }
    return firstList(urls, p);
  },
  async details(url) {
    const absUrl = api.abs(url, BASE_URL);
    const html = await api.text(absUrl);
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const title = cleanCardTitle(
      pickText(doc, ['h1', '.entry-title', '.video-title', '.title', 'title'])
    );
    const coverRaw = [
      pickAttr(doc, ['meta[property="og:image"]', 'meta[name="twitter:image"]'], 'content'),
      pickAttr(doc, ['.poster img', 'article img', 'img[alt]'], 'src'),
      pickAttr(doc, ['img[data-src]', 'img[data-lazy-src]'], 'data-src')
    ].find((u) => !isPlaceholderImg(u));
    const cover = coverRaw ? api.abs(coverRaw, absUrl).split('#')[0] + COVER_REF : '';
    const description =
      pickText(doc, ['.description', '.entry-content p', '.video-description', 'article p']) ||
      pickAttr(doc, ['meta[name="description"]', 'meta[property="og:description"]'], 'content');

    const genres = Array.from(doc.querySelectorAll(
      'a[href*="/category/"], a[href*="/categories/"], a[href*="/actress/"], a[href*="/studio/"], a[href*="/label/"]'
    )).map(el => (el.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean);

    const text = doc.body?.textContent || '';
    const dateMatch = text.match(/\b(19\d{2}|20\d{2})\b/);
    const year = dateMatch ? Number(dateMatch[1]) : undefined;

    return {
      title, cover, description, genres: [...new Set(genres)], year,
      episodes: [{ number: 1, title: title || 'Video', url: absUrl }]
    };
  },
  async videos(episodeUrl, ctx) {
    const absUrl = api.abs(episodeUrl, BASE_URL);
    const REFERER = BASE_URL + '/';
    const candidates = [];
    const seen = new Set();

    // Anuncios, redes sociales y recursos del propio sitio que NO son reproductores
    const JUNK = /(googletagmanager|google-analytics|doubleclick|googlesyndication|facebook\.com|twitter\.com|x\.com\/|t\.me|telegram|discord|histats|cloudflare\.com|fonts\.g|jquery|bootstrapcdn|gravatar|schema\.org|w3\.org|addthis|sharethis|whatsapp|pinterest|reddit\.com|disqus|youtube\.com\/(?!embed)|\/ads?\/|banner|adserver|popunder|exoclick|juicyads|trafficjunky)/i;

    const add = (rawUrl, rawName = '', contextText = '', forceType = '') => {
      const full = cleanUrlCandidate(rawUrl, absUrl);
      if (!full || seen.has(full) || JUNK.test(full)) return;
      if (full.replace(/\/+$/, '') === absUrl.replace(/\/+$/, '')) return;
      let host = '';
      try { host = new URL(full).hostname; } catch (_) { return; }
      // Enlaces internos de javty (categorías, actrices...) no son servidores,
      // salvo que vengan de un <iframe>/<video> o sean un archivo de video.
      if (/(^|\.)javty\.com$/i.test(host) && !forceType && !/\.(m3u8|mp4)(\?|$)/i.test(full)) return;
      seen.add(full);
      const label = formatServerLabel(rawName, full, contextText, candidates.length);
      const type = forceType || detectSourceType(full, label);
      candidates.push({ label, url: full, type, referer: REFERER });
    };

    const harvest = (root, tag) => {
      root.querySelectorAll('iframe').forEach((el) => {
        const src = el.getAttribute('src') || el.getAttribute('data-src') || el.getAttribute('data-lazy-src') || '';
        const name = el.getAttribute('data-server') || el.getAttribute('title') || tag;
        add(src, name, name, 'embed');
      });
      root.querySelectorAll('video, video source, source[src]').forEach((el) => {
        add(el.getAttribute('src') || el.getAttribute('data-src') || '', el.getAttribute('label') || tag, tag);
      });
      // Pestañas "Server 1..4": el enlace suele ir en data-* u onclick
      const attrs = ['data-src', 'data-url', 'data-embed', 'data-player', 'data-link', 'data-video', 'data-file', 'data-iframe', 'data-href', 'onclick'];
      root.querySelectorAll('button, [role="tab"], li, a, div, span, [onclick]').forEach((el) => {
        const label = (el.getAttribute('data-server') || el.getAttribute('data-name') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
        for (const attr of attrs) {
          const val = el.getAttribute(attr);
          if (!val) continue;
          if (attr === 'onclick') {
            const m = val.match(/https?:\/\/[^"'\s<>)]+|\/\/[^"'\s<>)]+/i);
            if (m) add(m[0], label || tag, label);
          } else {
            add(val, label || tag, label);
          }
        }
      });
    };

    const harvestText = (txt, tag) => {
      const un = String(txt || '').replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
      const re = /https?:\/\/[^\s"'<>`\\)]+?(?:\.m3u8|\.mp4|\/embed[-/]|\/e\/|\/player\/|\/v\/|\/f\/|\/d\/)[^\s"'<>`\\)]*/gi;
      for (const u of un.match(re) || []) add(u, '', tag);
    };

    // 1) Reproductores por API (JavTY los entrega por /api/player/{slug}). Puede venir JSON o HTML.
    try {
      const slug = new URL(absUrl).pathname.replace(/\/+$/, '').split('/').pop();
      if (slug) {
        const body = await api.text(api.abs('/api/player/' + encodeURIComponent(slug), BASE_URL), {
          headers: { Referer: absUrl, 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/html, */*' }
        });
        let parsed = null;
        try { parsed = JSON.parse(body); } catch (_) {}
        if (parsed) {
          const walk = (v, key) => {
            if (typeof v === 'string') {
              if (/[<>]/.test(v)) harvest(new DOMParser().parseFromString(v, 'text/html'), key || 'JavTY');
              else add(v, key || '', key || '');
            } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
            else if (v && typeof v === 'object') Object.keys(v).forEach((k) => walk(v[k], k));
          };
          walk(parsed, '');
        } else {
          harvest(new DOMParser().parseFromString(body, 'text/html'), 'JavTY Player');
          harvestText(body, 'JavTY Player');
        }
      }
    } catch (e) {
      api.log('JavTY videos: /api/player falló -> ' + ((e && e.message) || e));
    }

    // 2) La propia página del video
    try {
      const html = await api.text(absUrl);
      harvest(new DOMParser().parseFromString(html, 'text/html'), 'JavTY');
      harvestText(html, 'JavTY');
    } catch (e) {
      api.log('JavTY videos: página falló -> ' + ((e && e.message) || e));
      if (!candidates.length) throw e;
    }

    // Directos (m3u8/mp4) primero, luego hosts conocidos, luego el resto
    const rank = (c) => (c.type === 'hls' ? 0 : c.type === 'mp4' ? 1 : isPreferredHost(c.url, c.label) ? 2 : 3);
    candidates.sort((x, y) => rank(x) - rank(y));
    api.log('JavTY videos: ' + candidates.length + ' candidatos');
    return candidates;
  }
};

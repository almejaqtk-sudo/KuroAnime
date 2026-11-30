const BASE_URL = 'https://www.xvideos.com';
const HOME_URL = BASE_URL + '/';
// Las portadas llevan "#kref=<referer>" para que la app las pida con el Referer del sitio
const COVER_REF = '#kref=' + encodeURIComponent(HOME_URL);

function abs(raw, base) {
  if (!raw) return '';
  let s = String(raw).trim().replace(/&amp;/g, '&').replace(/\\\//g, '/').replace(/\\u0026/g, '&');
  if (!s || /^(javascript:|data:|blob:|#)/i.test(s)) return '';
  try { return api.abs(s, base || BASE_URL); } catch (_) { return ''; }
}
function text(el) { return (el?.textContent || '').replace(/\s+/g, ' ').trim(); }
function attr(el, names) {
  for (const n of names) { const v = el?.getAttribute?.(n); if (v && v.trim()) return v.trim(); }
  return '';
}
function first(doc, selectors, attribute) {
  for (const s of selectors) {
    const el = doc.querySelector(s);
    const v = attribute ? el?.getAttribute(attribute) : text(el);
    if (v) return v.trim();
  }
  return '';
}
function cleanLabel(raw) {
  return String(raw || '')
    .replace(/\(\d[\d.,]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?<=[^\d\s])\s*\d[\d.,]*$/, '') // contador pegado: "Anal2,753"
    .trim();
}
function goodImage(raw) {
  if (!raw || /^data:/i.test(raw)) return false;
  const file = String(raw).split(/[?#]/)[0].split('/').pop().toLowerCase();
  if (/\.svg$/.test(file)) return false;
  return !/^(?:blank|placeholder|spacer|pixel|loading|lazy(?:load)?|no[-_]?thumb|no[-_]?image|default|empty|1x1|transparent)(?:[-_.\d]|$)/.test(file);
}
function getImage(card, link, base) {
  const imgs = [...card.querySelectorAll('img')].slice(0, 2);
  const cands = [];
  for (const img of imgs) {
    for (const a of ['data-src', 'data-original', 'data-lazy-src', 'data-thumb_url', 'data-thumb', 'src']) cands.push(img.getAttribute(a));
  }
  cands.push(attr(link, ['data-src', 'data-thumb', 'data-poster']), attr(card, ['data-thumb', 'data-poster']));
  for (const raw of cands) {
    const r = String(raw || '').trim();
    if (!goodImage(r)) continue;
    const full = abs(r, base);
    if (/^https?:\/\//i.test(full)) return full.split('#')[0] + COVER_REF;
  }
  return '';
}

function isVideoPath(url) {
  try {
    const u = new URL(url);
    return u.hostname === new URL(BASE_URL).hostname && /^\/video[.\d]/i.test(u.pathname);
  } catch (_) { return false; }
}

function parseList(doc, base) {
  let cards = Array.from(doc.querySelectorAll('.thumb-block, div[id^="video_"]'));
  if (!cards.length) {
    cards = Array.from(doc.querySelectorAll('a[href*="/video"]')).map(a => a.closest('.thumb-block') || a.parentElement || a);
  }
  const out = [], seen = new Set();
  for (const card of cards) {
    const links = Array.from(card.querySelectorAll('a[href*="/video"]'));
    if (card.matches?.('a[href*="/video"]')) links.unshift(card);
    if (!links.length) continue;
    const link = links.find(a => isVideoPath(abs(a.getAttribute('href'), base)));
    if (!link) continue;
    const url = abs(link.getAttribute('href'), base).split('#')[0];
    if (seen.has(url)) continue;
    const titleLink = card.querySelector('.thumb-under .title a, p.title a, .title a') || link;
    const img = card.querySelector('img');
    const title = (attr(titleLink, ['title', 'aria-label']) || text(titleLink) ||
      attr(link, ['title', 'aria-label']) || attr(img, ['alt', 'title'])).replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3) continue;
    const duration = text(card.querySelector('.duration'));
    seen.add(url);
    out.push({ title, url, cover: getImage(card, link, base), duration, sub: duration });
  }
  return out;
}

// ---------- Paginación ----------
// XVideos numera de forma distinta según la sección (/new/1, /c/1/slug, ?p=1...) y suele empezar en 0.
// Se leen los números de la paginación de la página 1 para sacar el patrón exacto, y solo se
// aceptan páginas con videos distintos a los de la página 1 (si repite la 1, la app creía que no había más).
const IDX_PATTERNS = [/([?&]p=)(\d+)/, /(\/c\/)(\d+)(\/)/, /(\/)(\d+)(\/?)(?:[?#].*)?$/];

function derive(href, t, p) {
  for (const re of IDX_PATTERNS) {
    const m = href.match(re);
    if (!m) continue;
    const offset = parseInt(m[2], 10) - t;
    if (offset < -1 || offset > 1) continue; // 0-indexada o 1-indexada
    const idx = p + offset;
    if (idx < 0) continue;
    return href.replace(re, (_all, a, _n, c) => a + idx + (typeof c === 'string' ? c : ''));
  }
  return '';
}

function pageCandidates(doc1, url1, p) {
  const out = [];
  const push = (u) => { if (u && !out.includes(u)) out.push(u); };
  const links = Array.from(doc1.querySelectorAll('.pagination a[href], [class*="pagin"] a[href]'));
  const numeric = links.map(a => ({ t: parseInt(text(a), 10), href: abs(a.getAttribute('href'), url1) })).filter(x => x.t > 0 && x.href);
  const exact = numeric.find(x => x.t === p);
  if (exact) push(exact.href);
  if (p === 2) {
    const next = doc1.querySelector('a.next-page, a.next, a[rel="next"], link[rel="next"]');
    if (next) push(abs(next.getAttribute('href'), url1));
  }
  for (const x of numeric) push(derive(x.href, x.t, p));
  // Último recurso: formas conocidas, 0-indexadas primero
  try {
    const path = new URL(url1).pathname;
    const nums = [p - 1, p];
    const mc = path.match(/^\/c\/(?:\d+\/)?(.+)$/);
    if (mc) nums.forEach(n => push(BASE_URL + '/c/' + n + '/' + mc[1]));
    else if (/^\/new\/?/.test(path)) nums.forEach(n => push(BASE_URL + '/new/' + n));
    else if (/^\/tags\//.test(path)) nums.forEach(n => push(BASE_URL + path.replace(/\/\d+\/?$/, '').replace(/\/$/, '') + '/' + n));
    else nums.forEach(n => { const x = new URL(url1); x.searchParams.set('p', String(n)); push(x.href); });
  } catch (_) {}
  return out;
}

async function listPage(url1, p) {
  const doc1 = await api.html(url1);
  const list1 = parseList(doc1, url1);
  if (p <= 1) return list1;
  const firstSet = new Set(list1.map(x => x.url));
  for (const target of pageCandidates(doc1, url1, p)) {
    if (target === url1) continue;
    try {
      const doc = await api.html(target);
      const list = parseList(doc, target);
      if (!list.length) continue;
      if (list.every(x => firstSet.has(x.url))) continue; // el sitio devolvió la página 1 otra vez
      return list;
    } catch (e) {
      api.log('XVideos: página ' + p + ' falló en ' + target + ' -> ' + ((e && e.message) || e));
    }
  }
  return [];
}

// Prueba varias URLs base; si ninguna responde en la página 1, lanza el error real.
async function firstList(urls, p) {
  let lastErr = null, reached = false;
  for (const u of urls) {
    try {
      const list = await listPage(u, p);
      reached = true;
      if (list.length) return list;
    } catch (e) {
      lastErr = e;
      api.log('XVideos: error en ' + u + ' -> ' + ((e && e.message) || e));
    }
  }
  if (!reached && lastErr && p <= 1) throw lastErr;
  return [];
}

const JUNK = /(googletagmanager|google-analytics|doubleclick|googlesyndication|facebook\.com|twitter\.com|t\.me|telegram|histats|jquery|gravatar|schema\.org|w3\.org|exoclick|juicyads|trafficjunky|banner|adserver|popunder|\/preview|_pv\.|videopreview|\/thumbs?\/|lightbox)/i;

function serverType(url) {
  if (/\.m3u8(?:\?|$)/i.test(url)) return 'hls';
  if (/\.mp4(?:\?|$)/i.test(url)) return 'mp4';
  return 'embed';
}

return {
  id: 'xvideos',
  name: 'XVideos',
  version: 3,

  async getFilters() {
    const cats = new Map(), tags = new Map();
    const addLink = (href, label) => {
      const url = abs(href, HOME_URL);
      const name = cleanLabel(label);
      if (!url || !name || name.length > 55) return;
      let path = '';
      try { path = new URL(url).pathname; } catch (_) { return; }
      if (/^\/c\/(?:\d+\/)?[^/]+/.test(path)) { if (!cats.has(url)) cats.set(url, { v: url, t: name }); }
      else if (/^\/tags\/[^/]+\/?$/.test(path)) { if (!tags.has(url)) tags.set(url, { v: url, t: name }); }
    };
    for (const source of [HOME_URL, BASE_URL + '/tags/', BASE_URL + '/categories/']) {
      try {
        const doc = await api.html(source);
        doc.querySelectorAll('a[href]').forEach(a => {
          const href = a.getAttribute('href') || '';
          if (/\/(?:c|tags)\//i.test(href)) addLink(href, text(a) || attr(a, ['title', 'aria-label']));
        });
        doc.querySelectorAll('[data-href],[data-url]').forEach(el => {
          const href = attr(el, ['data-href', 'data-url']);
          if (/\/(?:c|tags)\//i.test(href)) addLink(href, text(el) || attr(el, ['title', 'aria-label']));
        });
      } catch (e) { api.log('XVideos filtros: ' + source + ' -> ' + ((e && e.message) || e)); }
      if (cats.size >= 20 && tags.size >= 20) break;
    }
    // Si el sitio no entregó etiquetas, se usan las más comunes (las páginas /tags/<palabra> existen siempre)
    if (!cats.size && !tags.size) {
      ['milf', 'amateur', 'anal', 'teen', 'lesbian', 'asian', 'latina', 'blonde', 'big-ass', 'pov', 'hentai', 'cosplay'].forEach(s => {
        const url = BASE_URL + '/tags/' + s;
        tags.set(url, { v: url, t: s.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()) });
      });
    }
    const filters = [];
    if (cats.size) filters.push({ id: 'category', label: 'Categoría', multi: false, options: [...cats.values()].slice(0, 150) });
    if (tags.size) filters.push({ id: 'tag', label: 'Etiqueta', multi: false, options: [...tags.values()].slice(0, 150) });
    return filters;
  },

  async home(page = 1, filters = {}) {
    // La app llama home(página, filtros) cuando una categoría se queda sin resultados:
    // devolver el inicio ahí mezclaba videos ajenos a la categoría.
    if (filters && typeof filters === 'object' && Object.values(filters).some(Boolean)) return [];
    const p = Math.max(1, Number(page || 1));
    return firstList([BASE_URL + '/new/', HOME_URL], p);
  },

  async search(query, page = 1, filters = {}) {
    const q = String(query || '').trim();
    const p = Math.max(1, Number(page || 1));
    const f = filters && typeof filters === 'object' ? filters : {};
    const pick = v => (Array.isArray(v) ? v[0] : v);
    const category = pick(f.category) || pick(f.genre);
    const tag = pick(f.tag);
    if (!q && !category && !tag) return this.home(p);
    const urls = [];
    if (category) urls.push(abs(category, HOME_URL));
    if (tag) urls.push(abs(tag, HOME_URL));
    if (q) {
      const u = new URL(HOME_URL);
      u.searchParams.set('k', q);
      urls.push(u.href);
    }
    return firstList(urls, p);
  },

  async details(url) {
    const pUrl = abs(url, HOME_URL);
    const html = await api.text(pUrl);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const title = first(doc, ['meta[property="og:title"]'], 'content') || first(doc, ['h2.page-title', 'h1.page-title', 'h1', 'title']);
    const coverRaw = first(doc, ['meta[property="og:image"]', 'meta[name="twitter:image"]'], 'content') ||
      first(doc, ['video[poster]'], 'poster') || first(doc, ['.thumb img', 'img#video-poster'], 'src');
    const cover = goodImage(coverRaw) ? abs(coverRaw, pUrl).split('#')[0] + COVER_REF : '';
    const description = first(doc, ['meta[property="og:description"]', 'meta[name="description"]'], 'content') ||
      first(doc, ['.video-metadata .description', '.video-description']);
    const tagsList = [...new Set(Array.from(doc.querySelectorAll('a[href*="/tags/"], a[href*="/c/"]')).map(a => cleanLabel(text(a))).filter(Boolean))].slice(0, 30);
    return { title: title || 'XVideos', cover, description, genres: tagsList, episodes: [{ number: 1, title: title || 'Video', url: pUrl }] };
  },

  async videos(episodeUrl) {
    const pUrl = abs(episodeUrl, HOME_URL);
    const html = await api.text(pUrl);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const candidates = [], seen = new Set();
    const ownHost = new URL(BASE_URL).hostname;
    const add = (raw, label) => {
      const url = abs(raw, pUrl);
      if (!url || seen.has(url) || url === pUrl || !/^https?:\/\//i.test(url)) return;
      if (/\.(?:jpg|jpeg|png|gif|webp|css|js|vtt|srt)(?:\?|$)/i.test(url) || JUNK.test(url)) return;
      let host = '';
      try { host = new URL(url).hostname; } catch (_) { return; }
      const type = serverType(url);
      if (host === ownHost && type === 'embed') return; // enlaces internos del sitio, no reproductores
      seen.add(url);
      let name = label;
      if (!name) { try { name = host.replace(/^www\./, ''); } catch (_) { name = 'Servidor ' + (candidates.length + 1); } }
      candidates.push({ label: name, url, type, referer: HOME_URL });
    };

    // El reproductor de XVideos declara las calidades en el script de la ficha
    const named = [
      [/setVideoHLS\(['"]([^'"]+)/g, 'XVideos HLS'],
      [/setVideoUrlHigh\(['"]([^'"]+)/g, 'XVideos MP4 Alta'],
      [/setVideoUrlLow\(['"]([^'"]+)/g, 'XVideos MP4 Baja']
    ];
    for (const [re, label] of named) {
      let m;
      while ((m = re.exec(html))) add(m[1], label);
    }
    doc.querySelectorAll('video source, video[src], iframe[src], iframe[data-src], source[src]').forEach(el => {
      add(attr(el, ['src', 'data-src', 'data-video-url', 'data-url']), '');
    });
    const unescaped = html.replace(/\\\//g, '/').replace(/&amp;/g, '&').replace(/\\u0026/g, '&');
    for (const u of unescaped.match(/https?:\/\/[^\s"'<>\\]+/g) || []) {
      if (/(\.mp4|\.m3u8|\/embed\/)/i.test(u)) add(u.replace(/[),;]+$/, ''), '');
    }
    const rank = c => (c.type === 'hls' ? 0 : c.type === 'mp4' ? 1 : 2);
    candidates.sort((a, b) => rank(a) - rank(b));
    api.log('XVideos videos: ' + candidates.length + ' candidatos');
    return candidates;
  }
};

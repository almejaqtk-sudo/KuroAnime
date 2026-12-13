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
    return u.hostname.replace(/^www\./, '') === new URL(BASE_URL).hostname.replace(/^www\./, '') && /^\/video/i.test(u.pathname) && !/^\/videos?\/?$/i.test(u.pathname);
  } catch (_) { return false; }
}

function parseList(doc, base) {
  let cards = Array.from(doc.querySelectorAll('.thumb-block, div[id^="video_"], .mozaique > div[data-id], .frame-block'));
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

// Respaldo: algunas páginas (etiquetas / categorías) traen los videos en scripts o con otro marcado.
// Se sacan los enlaces /video... directamente del HTML crudo.
function rawVideos(html, base) {
  const out = [], seen = new Set();
  const src = String(html || '').replace(/\\\//g, '/').replace(/&amp;/g, '&');
  const re = /(?:https?:\/\/[a-z0-9.-]*xvideos\.com)?(\/video[.\d][A-Za-z0-9]*\/[^"'\s<>\\]+)/gi;
  let m;
  while ((m = re.exec(src))) {
    const url = abs(m[1], base).split('#')[0];
    if (!url || seen.has(url) || !isVideoPath(url)) continue;
    // Título: lo que sigue al último "/" del enlace, o el atributo title cercano
    const near = src.slice(m.index, m.index + 600);
    const tm = near.match(/title=["']([^"']{3,200})["']/i);
    const slug = decodeURIComponent((url.split('?')[0].split('/').filter(Boolean).pop() || '')).replace(/[_-]+/g, ' ').trim();
    const title = (tm ? tm[1] : slug).replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3) continue;
    seen.add(url);
    out.push({ title, url, cover: '', duration: '', sub: '' });
  }
  return out;
}

// Resumen de lo que devolvió cada página sin videos (se muestra si todo falla, para poder ajustar el módulo)
let _diag = [];
function diagOf(url, raw) {
  const s = String(raw || '');
  const title = ((s.match(/<title[^>]*>([^<]{0,80})/i) || [])[1] || '').replace(/\s+/g, ' ').trim().slice(0, 18);
  let path = url; try { const u = new URL(url); path = u.pathname + u.search; } catch (_) {}
  const seg = (s.split(/class="[^"]*\bthumb-block\b[^"]*"/i)[1] || '').slice(0, 1500);
  const h = ((seg.match(/href=["']([^"']{1,40})/i) || [])[1] || '').slice(0, 26);
  return path.slice(0, 40) + ' [' + s.length + 'b th' + (s.match(/thumb-block/g) || []).length + ' v' + (s.match(/\/video[.\d]/g) || []).length + ' h:' + h + ']';
}

// Enlaces del sitio que NO son videos (categorías, perfiles, anuncios...)
const NOT_VIDEO = /^\/(?:c|tags?|profiles?|channels?|pornstars?|model-channels|amateur-channels|search|best|new|todays-selection|lang|favorite|favorites|account|upload|webmaster|support|prof-video-click|embedframe|premium|gold|rss|\?)(?:[\/?#]|$)/i;

// Respaldo 2: cada bloque "thumb-block" del HTML crudo; el primer enlace del sitio que no sea categoría/perfil es el video
function blockVideos(html, base) {
  const out = [], seen = new Set();
  const host = new URL(BASE_URL).hostname.replace(/^www\./, '');
  const parts = String(html || '').split(/class="[^"]*\bthumb-block\b[^"]*"/i).slice(1);
  for (const seg of parts) {
    const s = seg.slice(0, 3000);
    const re = /<a\b[^>]*?href=["']([^"'#]+)["'][^>]*>/gi;
    let m, picked = '';
    while ((m = re.exec(s))) {
      const u = abs(m[1], base);
      if (!u) continue;
      let pu; try { pu = new URL(u); } catch (_) { continue; }
      if (pu.hostname.replace(/^www\./, '') !== host || NOT_VIDEO.test(pu.pathname) || pu.pathname.length < 6) continue;
      picked = u.split('#')[0]; break;
    }
    if (!picked || seen.has(picked)) continue;
    const tm = s.match(/class=["']title["'][\s\S]{0,400}?title=["']([^"']{3,200})["']/i) || s.match(/\btitle=["']([^"']{3,200})["']/i) ||
      s.match(/\balt=["']([^"']{3,200})["']/i);
    const title = (tm ? tm[1] : decodeURIComponent(picked.split('?')[0].split('/').filter(Boolean).pop() || '').replace(/[_-]+/g, ' ')).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3) continue;
    const im = s.match(/\bdata-src=["']([^"']+)["']/i) || s.match(/\bsrc=["'](https?:[^"']+\.(?:jpe?g|png|webp)[^"']*)["']/i);
    const cover = im && goodImage(im[1]) ? abs(im[1], base).split('#')[0] + COVER_REF : '';
    const dm = s.match(/class=["'][^"']*duration[^"']*["'][^>]*>([^<]{1,20})</i);
    const duration = dm ? dm[1].replace(/\s+/g, ' ').trim() : '';
    seen.add(picked);
    out.push({ title, url: picked, cover, duration, sub: duration });
  }
  return out;
}

// Descarga una página y devuelve sus videos; si el marcado normal no rinde, usa el HTML crudo
async function getList(url) {
  const doc = await api.html(url);
  const list = parseList(doc, url);
  if (list.length) return { doc, list };
  try {
    const raw = await api.text(url);
    let alt = rawVideos(raw, url);
    if (!alt.length) alt = blockVideos(raw, url);
    api.log('XVideos: ' + url + ' sin tarjetas, respaldo crudo -> ' + alt.length);
    if (alt.length) return { doc, list: alt };
    _diag.push(diagOf(url, raw));
  } catch (e) { _diag.push(url + ' error: ' + ((e && e.message) || e)); api.log('XVideos: respaldo crudo falló en ' + url + ' -> ' + ((e && e.message) || e)); }
  return { doc, list: [] };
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
    const qs = new URL(url1).search; // se conserva ?durf=... al cambiar de página
    const nums = [p - 1, p];
    const mc = path.match(/^\/c\/(?:\d+\/)?(.+)$/);
    if (mc) nums.forEach(n => push(BASE_URL + '/c/' + n + '/' + mc[1] + qs));
    else if (/^\/new\/?/.test(path)) nums.forEach(n => push(BASE_URL + '/new/' + n + qs));
    else if (/^\/tags\//.test(path)) nums.forEach(n => push(BASE_URL + path.replace(/\/\d+\/?$/, '').replace(/\/$/, '') + '/' + n + qs));
    else nums.forEach(n => { const x = new URL(url1); x.searchParams.set('p', String(n)); push(x.href); });
  } catch (_) {}
  return out;
}

async function listPage(url1, p) {
  const { doc: doc1, list: list1 } = await getList(url1);
  if (p <= 1) return list1;
  const firstSet = new Set(list1.map(x => x.url));
  for (const target of pageCandidates(doc1, url1, p)) {
    if (target === url1) continue;
    try {
      const { list } = await getList(target);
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
      _diag.push(diagOf(u, '') .replace(/ \[.*$/, '') + ' → ' + ((e && e.message) || e));
      api.log('XVideos: error en ' + u + ' -> ' + ((e && e.message) || e));
    }
  }
  if (!reached && lastErr && p <= 1) throw lastErr;
  return [];
}

const JUNK = /(googletagmanager|google-analytics|doubleclick|googlesyndication|facebook\.com|twitter\.com|t\.me|telegram|histats|jquery|gravatar|schema\.org|w3\.org|exoclick|juicyads|trafficjunky|banner|adserver|popunder|\/preview|_pv\.|videopreview|\/thumbs?\/|lightbox)/i;


// ---------- Duración ----------
// Valores del parámetro ?durf= del sitio. Además se filtra aquí con la duración que muestra cada
// tarjeta, por si el sitio ignora el parámetro en alguna sección (categorías, etiquetas, inicio...).
const DURATIONS = [
  { v: '1-3min', t: '1 – 3 min', min: 60, max: 180 },
  { v: '3-10min', t: '3 – 10 min', min: 180, max: 600 },
  { v: '10-20min', t: '10 – 20 min', min: 600, max: 1200 },
  { v: '10min_more', t: 'Más de 10 min', min: 600, max: Infinity },
  { v: '20min_more', t: 'Más de 20 min', min: 1200, max: Infinity }
];

// "12 min", "1h 5min", "45 sec", "1:05:10", "12:30" -> segundos (0 si no se entiende)
function durationSeconds(raw) {
  const t = String(raw || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!t) return 0;
  let m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (m) return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]);
  const h = (t.match(/(\d+)\s*h/) || [])[1];
  const mi = (t.match(/(\d+)\s*min/) || [])[1];
  const se = (t.match(/(\d+)\s*sec?/) || [])[1];
  return Number(h || 0) * 3600 + Number(mi || 0) * 60 + Number(se || 0);
}

function durationRule(v) { return DURATIONS.find(d => d.v === v) || null; }

function withDuration(url, dur) {
  if (!dur || !durationRule(dur)) return url;
  try {
    const u = new URL(url);
    u.searchParams.set('durf', dur);
    return u.href;
  } catch (_) { return url; }
}

// Deja solo los videos dentro del rango; si una tarjeta no trae duración legible, se conserva
function filterByDuration(list, dur) {
  const r = durationRule(dur);
  if (!r) return list;
  return list.filter(x => {
    const s = durationSeconds(x.duration);
    return !s || (s >= r.min && s < r.max);
  });
}

// ---------- Categorías y etiquetas ----------
function prettify(slug) {
  return decodeURIComponent(slug).replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/(^|\s)\S/g, c => c.toUpperCase());
}
// /c/Anal-12, /c/3/Anal-12 y /c/Anal-12/2 son la misma categoría: se guarda una sola, en su página 1
function categoryKey(path) {
  const m = path.match(/^\/c\/(?:\d+\/)?([^/?#:]+)/);
  if (!m || /^\d+$/.test(m[1])) return null;
  return { slug: m[1], url: BASE_URL + '/c/' + m[1] };
}
function tagKey(path) {
  const m = path.match(/^\/tags\/([^/?#:]+)\/?$/);
  if (!m) return null;
  return { slug: m[1], url: BASE_URL + '/tags/' + m[1] };
}
function labelOk(name) {
  return name && name.length >= 2 && name.length <= 45 && !/^\d+$/.test(name) &&
    !/^(ver m[aá]s|more|tags?|categories|categor[ií]as|all|todo|todas?|see all)$/i.test(name);
}
function sortOptions(map, limit) {
  return [...map.values()]
    .sort((a, b) => a.t.localeCompare(b.t, 'es', { sensitivity: 'base' }))
    .slice(0, limit);
}
let _filtros = null;

function serverType(url) {
  if (/\.m3u8(?:\?|$)/i.test(url)) return 'hls';
  if (/\.mp4(?:\?|$)/i.test(url)) return 'mp4';
  return 'embed';
}

return {
  id: 'xvideos',
  name: 'XVideos',
  version: 9,

  async getFilters() {
    if (_filtros) return _filtros;
    const cats = new Map(), tags = new Map();
    const addLink = (href, label) => {
      const url = abs(href, HOME_URL);
      if (!url) return;
      let u;
      try { u = new URL(url); } catch (_) { return; }
      if (u.hostname !== new URL(BASE_URL).hostname) return;
      const name = cleanLabel(label);
      const c = categoryKey(u.pathname);
      if (c) {
        const t = labelOk(name) ? name : prettify(c.slug.replace(/-\d+$/, ''));
        const prev = cats.get(c.slug);
        if (!prev || (labelOk(name) && prev.t.length > t.length + 2)) cats.set(c.slug, { v: c.url, t });
        return;
      }
      const g = tagKey(u.pathname);
      if (g) {
        const t = labelOk(name) ? name : prettify(g.slug);
        if (!tags.has(g.slug)) tags.set(g.slug, { v: g.url, t });
      }
    };
    for (const source of [HOME_URL, BASE_URL + '/tags/', BASE_URL + '/tags', BASE_URL + '/categories/']) {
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
    }
    // Si el sitio no entregó etiquetas, se usan las más comunes (las páginas /tags/<palabra> existen siempre)
    if (tags.size < 10) {
      ['milf', 'amateur', 'anal', 'teen', 'lesbian', 'asian', 'latina', 'blonde', 'big-ass', 'pov', 'hentai', 'cosplay',
        'creampie', 'threesome', 'massage', 'big-tits', 'brunette', 'redhead', 'ebony', 'mature', 'squirt', 'public',
        'homemade', 'compilation', 'hardcore', 'blowjob', 'mom', 'stepsister', 'office', 'vintage']
        .forEach(s => { if (!tags.has(s)) tags.set(s, { v: BASE_URL + '/tags/' + s, t: prettify(s) }); });
    }
    const filters = [];
    if (cats.size) filters.push({ id: 'category', label: 'Categoría', multi: false, options: sortOptions(cats, 200) });
    if (tags.size) filters.push({ id: 'tag', label: 'Etiqueta', multi: false, options: sortOptions(tags, 300) });
    filters.push({ id: 'duration', label: 'Duración', multi: false, options: DURATIONS.map(d => ({ v: d.v, t: d.t })) });
    // Solo se guarda en caché si se obtuvo algo del sitio (así un fallo de red no deja la lista vacía)
    if (cats.size || tags.size >= 30) _filtros = filters;
    return filters;
  },

  async home(page = 1, filters = {}) {
    // La app llama home(página, filtros) cuando una categoría se queda sin resultados:
    // devolver el inicio ahí mezclaba videos ajenos a la categoría. Solo la duración sí se aplica.
    const f = filters && typeof filters === 'object' ? filters : {};
    const pick = v => (Array.isArray(v) ? v[0] : v);
    if (pick(f.category) || pick(f.genre) || pick(f.tag)) return [];
    const dur = pick(f.duration);
    const p = Math.max(1, Number(page || 1));
    const list = await firstList([withDuration(BASE_URL + '/new/', dur), withDuration(HOME_URL, dur)], p);
    return filterByDuration(list, dur);
  },

  async search(query, page = 1, filters = {}) {
    const q = String(query || '').trim();
    const p = Math.max(1, Number(page || 1));
    const f = filters && typeof filters === 'object' ? filters : {};
    const pick = v => (Array.isArray(v) ? v[0] : v);
    const category = pick(f.category) || pick(f.genre);
    const tag = pick(f.tag);
    const dur = pick(f.duration);
    if (!q && !category && !tag) return this.home(p, { duration: dur });

    const slugOf = (u, re) => { try { return (new URL(abs(u, HOME_URL)).pathname.match(re) || [])[1] || ''; } catch (_) { return ''; } };
    const urls = [];
    if (q) {
      // Con texto: se busca por nombre; si además hay etiqueta, se suma como palabra clave
      const tagWord = tag ? prettify(slugOf(tag, /^\/tags\/([^/?#]+)/)).toLowerCase() : '';
      const u = new URL(HOME_URL);
      u.searchParams.set('k', tagWord && !q.toLowerCase().includes(tagWord) ? q + ' ' + tagWord : q);
      urls.push(withDuration(u.href, dur));
    } else {
      // Cada filtro prueba su URL directa, variantes conocidas y, al final, la búsqueda por palabra
      // (la búsqueda ?k= siempre responde, aunque la página de la etiqueta/categoría cambie de formato)
      const kwUrl = (slug) => {
        const word = decodeURIComponent(String(slug || '')).replace(/-\d+$/, '').replace(/[-_+]+/g, ' ').trim();
        if (!word) return '';
        const u = new URL(HOME_URL); u.searchParams.set('k', word);
        return u.href;
      };
      if (category && !/[\/]/.test(String(category))) {
        urls.push(withDuration(kwUrl(String(category).trim().toLowerCase().replace(/\s+/g, '-')), dur));
      } else if (category) {
        const s = slugOf(category, /^\/c\/(?:\d+\/)?([^/?#]+)/);
        urls.push(withDuration(abs(category, HOME_URL), dur));
        if (s) { urls.push(withDuration(BASE_URL + '/c/0/' + s, dur)); urls.push(withDuration(kwUrl(s), dur)); }
      }
      if (tag && !/[\/]/.test(String(tag))) {
        urls.push(withDuration(kwUrl(String(tag).trim().toLowerCase().replace(/\s+/g, '-')), dur));
      } else if (tag) {
        const s = slugOf(tag, /^\/tags?\/([^/?#]+)/);
        urls.push(withDuration(abs(tag, HOME_URL), dur));
        if (s) { urls.push(withDuration(BASE_URL + '/tag/' + s, dur)); urls.push(withDuration(kwUrl(s), dur)); }
      }
    }
    _diag = [];
    let list = [];
    try { list = await firstList(urls.filter(Boolean), p); }
    catch (e) { if (p <= 1) throw new Error(((e && e.message) || String(e)).slice(0, 60) + ' v8'); throw e; }
    if (!list.length && p <= 1 && _diag.length) {
      throw new Error(_diag.map(d => d.replace(/^\S+ /, '')).slice(0, 2).join(' ') + ' v8');
    }
    return filterByDuration(list, dur);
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

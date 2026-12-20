// AniKai module: PorCore
// Safety note: the module hides entries whose visible title/tags indicate minors or age-ambiguous themes.
// This is a best-effort metadata filter, not a guarantee about the age of every depicted character.

const BASE_URL = 'https://porcore.com';
const BLOCKED = [
  /\bloli\b/i, /\bshota\b/i, /\bunderage\b/i, /\bminor(s)?\b/i,
  /\bteen(age)?\b/i, /\bschoolgirl(s)?\b/i, /\bschoolboy(s)?\b/i,
  /\bhigh.?school\b/i, /\bkindergarten\b/i, /\bchild(ren)?\b/i,
  /\bkid(s)?\b/i, /\byoung girl\b/i, /\byoung boy\b/i,
  /\bpre.?teen\b/i, /\bpetite teen\b/i
];

const textOf = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const attr = (el, names) => {
  if (!el) return '';
  for (const n of names) {
    const v = el.getAttribute?.(n);
    if (v && v.trim()) return v.trim();
  }
  return '';
};
const abs = (url, base = BASE_URL) => {
  try { return new URL(url, base).href; } catch (_) { return ''; }
};
const blockedText = (s) => BLOCKED.some((re) => re.test(String(s || '')));
const getTags = (root) => Array.from(root.querySelectorAll(
  'a[href*="/tag/"], a[href*="/tags/"], .tags a, .video-tags a, a[href*="tag="]'
)).map(textOf).filter(Boolean);

function cardTitle(card, link) {
  return textOf(card.querySelector('.title, .video-title, h2, h3, h5, .name')) ||
    attr(link, ['title']) || textOf(link);
}
function cardImage(card) {
  const img = card.querySelector('img');
  return attr(img, ['data-original', 'data-src', 'data-lazy-src', 'src']) ||
    attr(card.querySelector('[data-src]'), ['data-src']);
}
function parseCards(doc, pageUrl) {
  const map = new Map();
  const links = Array.from(doc.querySelectorAll(
    'a[href*="/video/"], a[href*="/videos/"], a[href*="/watch/"], .video a[href], .item a[href], .thumb a[href], a.video-link'
  ));
  for (const link of links) {
    const href = abs(attr(link, ['href']), pageUrl);
    if (!href || href === pageUrl || new URL(href).origin !== BASE_URL) continue;
    const card = link.closest('.onevideothumb, .video, .item, .thumb, .video-item, .thumb-block, article, li') || link;
    const title = cardTitle(card, link);
    const tags = getTags(card);
    const titleMeta = [attr(link, ['title']), attr(card.querySelector('h5'), ['title']), attr(card.querySelector('img'), ['alt'])];
    if (!title || blockedText([title, ...titleMeta, ...tags].join(' '))) continue;
    if (/\/(?:tag|category|categories|page|author|studio)\//i.test(new URL(href).pathname)) continue;
    const image = cardImage(card);
    const cover = image ? abs(image, pageUrl) : '';
    // PorCore suele mostrar la duración como texto plano dentro de la tarjeta
    // (por ejemplo 12:00 o 1:04:32), no siempre en una clase .duration.
    const cardText = textOf(card);
    const timePattern = /\b(?:\d{1,2}:[0-5]\d:\d{2}|\d{1,3}:\d{2})\b/;
    const clock = textOf(card.querySelector('.videoparams .floatlefttop, .duration, .time, .video-duration'));
    const duration = (clock.match(timePattern) || cardText.match(timePattern) || [])[0] || '';
    const item = { title, url: href, cover, sub: duration || 'PorCore' };
    if (!map.has(href)) map.set(href, item);
  }
  return Array.from(map.values());
}
function listingUrl(terms, page, sort) {
  const params = `p=${page}&sort=${encodeURIComponent(sort)}`;
  return terms
    ? `${BASE_URL}/show/${encodeURIComponent(terms)}?ajax&${params}`
    : `${BASE_URL}/&ajax&${params}`;
}

const CATEGORY_OPTIONS = [
  ['3d', '3D'], ['aliens', 'Aliens'], ['cartoons', 'Cartoons'],
  ['furry', 'Furry'], ['gay', 'Gays'], ['hd', 'HD Quality'],
  ['hentai', 'Hentai'], ['lesbians', 'Lesbians'], ['monsters', 'Monsters'],
  ['parodies', 'Parodies'], ['shemales', 'Shemales'], ['tentacles', 'Tentacles']
];
const CATEGORY_SLUGS = new Set(CATEGORY_OPTIONS.map(x => x[0]));

function showOptions(doc, pageUrl) {
  const map = new Map();
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = attr(a, ['href']);
    if (!href) continue;
    const label = textOf(a) || attr(a, ['title', 'aria-label']);
    if (!label) continue;
    let slug = '';
    try {
      const url = new URL(href, pageUrl);
      const match = /^\/show\/([^/]+)\/?$/i.exec(url.pathname);
      if (url.origin !== BASE_URL || !match || url.search || url.hash) continue;
      slug = decodeURIComponent(match[1]).toLowerCase();
    } catch (_) { continue; }
    if (!slug || CATEGORY_SLUGS.has(slug) || blockedText(label) || blockedText(slug.replace(/[-_+]/g, ' '))) continue;
    if (!map.has(slug)) map.set(slug, { v: `/show/${encodeURIComponent(slug)}`, t: label });
  }
  return Array.from(map.values()).sort((a, b) => a.t.localeCompare(b.t, 'es'));
}

const DURATION_OPTIONS = [
  { v: 'duration:micro', t: 'Menos de 10 min' },
  { v: 'duration:short', t: '5–20 min' },
  { v: 'duration:medium', t: '15–30 min' },
  { v: 'duration:long', t: '25–45 min' },
  { v: 'duration:movie', t: 'Más de 40 min' }
];
const SORT_OPTIONS = [
  { v: 'newest', t: 'Más recientes' }, { v: 'oldest', t: 'Más antiguos' },
  { v: 'longest', t: 'Mayor duración' }, { v: 'shortest', t: 'Menor duración' },
  { v: 'mostviewed', t: 'Más vistos' }, { v: 'toprated', t: 'Mejor valorados' },
  { v: 'relevancy', t: 'Relevancia' }
];

function selection(raw) {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return String(value?.v ?? value?.value ?? value ?? '').trim();
}

function showTerm(raw) {
  const value = selection(raw);
  if (!value) return '';
  try {
    if (/^(?:\/|https?:)/i.test(value)) {
      const url = new URL(value, BASE_URL);
      const match = /^\/show\/([^/]+)\/?$/i.exec(url.pathname);
      if (url.origin !== BASE_URL || !match) return '';
      return decodeURIComponent(match[1]);
    }
    return decodeURIComponent(value);
  } catch (_) { return ''; }
}

function logFailure(context, error) {
  if (typeof api.log === 'function') api.log(`PorCore ${context}: ${error?.message || error}`);
}

async function loadFilters() {
  const filters = [{ id: 'category', label: 'Categorías', multi: false,
    options: CATEGORY_OPTIONS.map(([slug, label]) => ({ v: `/show/${slug}`, t: label })) }];
  const tags = new Map();
  const pages = await Promise.all(['/', '/show/3d'].map(async path => {
    const url = abs(path);
    try { return showOptions(await api.html(url), url); }
    catch (error) { logFailure('filtros', error); return []; }
  }));
  for (const option of pages.flat()) if (!tags.has(option.v)) tags.set(option.v, option);
  if (tags.size) filters.push({ id: 'tag', label: 'Etiquetas', multi: false,
    options: Array.from(tags.values()).sort((a, b) => a.t.localeCompare(b.t, 'es')) });
  filters.push({ id: 'search_duration', label: 'Duración', multi: false, options: DURATION_OPTIONS });
  filters.push({ id: 'sort', label: 'Ordenar', multi: false, options: SORT_OPTIONS });
  return filters;
}

function extractMedia(doc, html, pageUrl) {
  // PorCore's working source is the HTML5 video source. Do not expose arbitrary
  // iframes or URLs found in scripts as selectable servers: they were false
  // positives in AniKai and generally did not play.
  const media = [];
  const seen = new Set();
  const addVideo = (raw) => {
    const url = abs(raw, pageUrl);
    if (!url || seen.has(url) || !/^https?:/i.test(url)) return;
    if (!/\.(?:mp4|m3u8)(?:[?#]|$)/i.test(url)) return;
    seen.add(url);
    media.push({ label: 'Video', url, type: /\.m3u8(?:[?#]|$)/i.test(url) ? 'hls' : 'mp4' });
  };

  for (const el of doc.querySelectorAll('video[src], video source[src]')) {
    addVideo(attr(el, ['src', 'data-src', 'data-video']));
  }

  // Some pages inject the HTML5 source through a player config in the page
  // source. Accept only direct MP4/HLS URLs, never generic iframe/embed links.
  if (!media.length) {
    const patterns = [
      /https?:\\?\/\\?\/[^"'\\\s<>]+?\.m3u8(?:\?[^"'\\\s<>]*)?/gi,
      /https?:\\?\/\\?\/[^"'\\\s<>]+?\.mp4(?:\?[^"'\\\s<>]*)?/gi
    ];
    for (const re of patterns) {
      let match;
      while ((match = re.exec(html || '')) !== null) addVideo(match[0]);
    }
  }
  // The app should show only the verified working Video option.
  return media.length ? [media[0]] : [];
}

async function loadListing(terms, page, sort) {
  const p = Math.max(1, Math.trunc(Number(page)) || 1);
  const url = p === 1 && !terms && sort === 'newest' ? `${BASE_URL}/` : listingUrl(terms, p, sort);
  try { return parseCards(await api.html(url), url); }
  catch (error) { logFailure('catálogo', error); return []; }
}

return {
  id: 'porcore',
  name: 'PorCore',
  version: 2,

  filters: loadFilters,
  getFilters: loadFilters,

  async home(page = 1) {
    return loadListing('', page, 'newest');
  },

  async search(query = '', page = 1, filters = {}) {
    const f = filters || {};
    const duration = selection(f.search_duration) || selection(f.duration);
    const requestedSort = selection(f.sort);
    const sort = SORT_OPTIONS.some(option => option.v === requestedSort) ? requestedSort : 'newest';
    const terms = [String(query || '').trim(), showTerm(f.category), showTerm(f.tag),
      DURATION_OPTIONS.some(option => option.v === duration) ? duration : ''].filter(Boolean);
    if (terms.some(term => blockedText(term.replace(/[-_+]/g, ' ')))) return [];
    return loadListing(Array.from(new Set(terms)).join(' '), page, sort);
  },

  async details(url) {
    const target = abs(url);
    const doc = await api.html(target);
    const html = await api.text(target).catch(() => '');
    const title = textOf(doc.querySelector('h1, .video-title, .entry-title')) ||
      textOf(doc.querySelector('meta[property="og:title"]')) || 'PorCore';
    const tags = getTags(doc);
    const description = textOf(doc.querySelector('.description, .video-description, .entry-content, .desc'));
    const safetyText = [title, description, tags.join(' ')].join(' ');
    if (blockedText(safetyText)) return null;
    const image = attr(doc.querySelector('meta[property="og:image"]'), ['content']) ||
      attr(doc.querySelector('.video-thumb img, .thumb img, article img'), ['data-src', 'src']);
    const episodes = [];
    const media = extractMedia(doc, html, target);
    if (media.length) episodes.push({ title: 'Reproducir', url: target });
    return {
      url: target,
      title,
      cover: abs(image, target),
      description,
      genres: tags.filter(t => !blockedText(t)),
      year: '',
      status: 'Disponible',
      episodes
    };
  },

  async videos(episodeUrl) {
    const target = abs(episodeUrl);
    const doc = await api.html(target);
    const html = await api.text(target).catch(() => '');
    const title = textOf(doc.querySelector('h1, .video-title'));
    const tags = getTags(doc);
    if (blockedText([title, tags.join(' ')].join(' '))) return [];
    return extractMedia(doc, html, target);
  }
};

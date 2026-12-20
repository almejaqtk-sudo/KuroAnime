// Módulo AnimeHub para KuroAnime. Fuente externa para adultos (+18).
// Instálalo en Módulos → Instalar desde archivo.
// Solo lee HTML público. No necesita credenciales ni ejecuta scripts de las fichas.
const BASE = 'https://www.naughtymachinima.com';
const SITE_HOSTS = new Set(['www.naughtymachinima.com', 'naughtymachinima.com']);
const MEDIA_HOSTS = new Set([...SITE_HOSTS, 'videos.naughtymachinima.com']);
const DURATIONS = [
  { id: '5-10', name: '5–10 minutos', min: 300, max: 599 },
  { id: '10-20', name: '10–20 minutos', min: 600, max: 1200 },
  { id: 'over-20', name: 'Más de 20 minutos', min: 1201, max: Infinity }
];
// La consulta del primer tramo se reutiliza al avanzar de página.
const durationStarts = new Map();
const START_TTL = 5 * 60 * 1000;

function clean(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function safeUrl(raw, base, hosts) {
  if (!clean(raw)) return null;
  try {
    const u = new URL(raw, base);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && hosts.has(u.hostname) ? u : null;
  } catch (_) {
    return null;
  }
}

function detailUrl(raw) {
  const u = safeUrl(raw, BASE, SITE_HOSTS);
  if (!u || !/^\/video\/\d+(?:\/[^/]+)?\/?$/.test(u.pathname)) return '';
  return BASE + u.pathname.replace(/\/$/, '');
}

function idFrom(url) {
  return /\/video\/(\d+)/.exec(url)[1];
}

function pageNumber(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 1 ? n : 1;
}

function attr(node, key) {
  return node ? clean(node.getAttribute(key)) : '';
}

function text(node) {
  return node ? clean(node.textContent) : '';
}

function meta(doc, name) {
  return attr(doc.querySelector('meta[property="' + name + '"]'), 'content');
}

function cards(doc, pageUrl) {
  const found = [];
  const seen = new Set();
  for (const a of doc.querySelectorAll('.content-row a[href]')) {
    const img = a.querySelector('img');
    const url = detailUrl(attr(a, 'href'));
    if (!img || !url) continue;
    const id = idFrom(url);
    if (seen.has(id)) continue;
    const title = text(a.parentElement.querySelector('.content-title')) ||
      attr(img, 'alt') || attr(img, 'title') || attr(a, 'title');
    if (!title) continue;
    const cover = safeUrl(attr(img, 'data-src'), pageUrl, MEDIA_HOSTS) ||
      safeUrl(attr(img, 'src'), pageUrl, MEDIA_HOSTS);
    found.push({ title, cover: cover ? cover.href : '', url, sub: text(a.querySelector('.duration')) });
    seen.add(id);
  }
  return found;
}

const CATEGORY_PATH = /^\/videos\/([a-z\d]+(?:-[a-z\d]+)*)\/?$/;

async function filters() {
  const duration = { key: 'duration', name: 'Duración', options: DURATIONS.map(({ id, name }) => ({ id, name })) };
  try {
    const doc = await api.html(BASE + '/categories');
    const seen = new Set();
    const options = [];
    for (const link of doc.querySelectorAll('.content-row a[href]')) {
      const url = safeUrl(attr(link, 'href'), BASE, SITE_HOSTS);
      const match = url && CATEGORY_PATH.exec(url.pathname);
      const name = text(link.querySelector('.category-title .title-truncate'));
      if (!match || !name || seen.has(match[1])) continue;
      seen.add(match[1]);
      options.push({ id: match[1], name });
    }
    if (options.length) return [{ key: 'genre', name: 'Categoría', options }, duration];
  } catch (error) {
    if (api.log) api.log('Naughty Machinima: no se cargaron las categorías: ' + error.message);
  }
  return [duration];
}

function durationSeconds(value) {
  const m = /(?:^|[^\d:])(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(clean(value));
  if (!m) return null;
  const n = m[3] === undefined ? (+m[1] * 60 + +m[2]) : (+m[1] * 3600 + +m[2] * 60 + +m[3]);
  return Number.isSafeInteger(n) ? n : null;
}

function decodedPath(url) {
  try { return decodeURIComponent(url.pathname.replace(/\+/g, ' ')).replace(/\/$/, ''); }
  catch (_) { return url.pathname; }
}

async function listing(path, page, longest) {
  const u = new URL(path, BASE);
  if (longest) u.searchParams.set('o', 'lg');
  if (page > 1) u.searchParams.set('page', page);
  const doc = await api.html(u.href);
  const current = text(doc.querySelector('.pagination .page-item.active'));
  // Si se pide una página fuera de rango, el sitio puede reenviar a la última.
  if ((/^\d+$/.test(current) && Number(current) !== page) || (page > 1 && !current && !doc.querySelector('.pagination'))) {
    return { items: [], farthest: page };
  }
  let farthest = page;
  const targetPath = decodedPath(u);
  for (const a of doc.querySelectorAll('.pagination a[href]')) {
    const link = safeUrl(attr(a, 'href'), u.href, SITE_HOSTS);
    if (link && decodedPath(link) === targetPath) {
      farthest = Math.max(farthest, pageNumber(link.searchParams.get('page')));
    }
  }
  return { items: cards(doc, u.href), farthest };
}

async function locateDurationStart(path, max) {
  const first = await listing(path, 1, true);
  const mightContainRange = data => data.items.some(item => {
    const seconds = durationSeconds(item.sub);
    return seconds !== null && seconds <= max;
  });
  if (!first.items.length || mightContainRange(first)) return { first: 1, data: first };
  if (first.farthest === 1) return { first: 2, data: { items: [] } };
  // “Más largos” ordena todo el listado. La última página visible en el
  // paginador puede ser solo un enlace cercano, no el final del catálogo.
  let low = 2;
  let high = first.farthest;
  let data = await listing(path, high, true);
  while (data.items.length && !mightContainRange(data)) {
    if (data.farthest === high) return { first: high + 1, data: { items: [] } };
    low = high + 1;
    high = Math.max(high * 2, data.farthest);
    data = await listing(path, high, true);
  }
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = await listing(path, mid, true);
    if (!candidate.items.length || mightContainRange(candidate)) {
      high = mid;
      data = candidate;
    } else {
      low = mid + 1;
    }
  }
  return { first: low, data };
}

function durationStart(path, max) {
  const key = path + '|' + max;
  const cached = durationStarts.get(key);
  if (cached && Date.now() < cached.expires) return cached.promise;
  if (durationStarts.size >= 24) durationStarts.delete(durationStarts.keys().next().value);
  const promise = locateDurationStart(path, max);
  const entry = { promise, expires: Date.now() + START_TTL };
  durationStarts.set(key, entry);
  promise.catch(() => { if (durationStarts.get(key) === entry) durationStarts.delete(key); });
  return promise;
}

async function list(path, page, selected) {
  const n = pageNumber(page);
  const range = DURATIONS.find(option => option.id === clean(selected && selected.duration));
  if (!range) return (await listing(path, n, false)).items;
  const start = range.max === Infinity ? null : await durationStart(path, range.max);
  const sourcePage = start ? start.first + n - 1 : n;
  if (start && !start.data.items.length) return [];
  const result = start && n === 1 ? start.data : await listing(path, sourcePage, true);
  return result.items.filter(item => {
    const seconds = durationSeconds(item.sub);
    return seconds !== null && seconds >= range.min && seconds <= range.max;
  });
}

async function home(page, selected) {
  const genre = clean(selected && selected.genre);
  if (genre && !CATEGORY_PATH.test('/videos/' + genre)) return [];
  return list('/videos' + (genre ? '/' + genre.replace(/\/$/, '') : ''), page, selected);
}

async function search(query, page, selected) {
  const title = clean(String(query || '').replace(/[\/\\]+/g, ' ')).normalize('NFC');
  if (!title) return home(page, selected);
  if (/^\.+$/.test(title)) return [];
  // El buscador de KuroAnime envía el texto sin filtros de catálogo.
  // La ruta nativa consulta el índice completo del sitio, con su propia paginación.
  return list('/search/videos/' + encodeURIComponent(title), page, selected);
}

async function details(raw) {
  const url = detailUrl(raw);
  if (!url) throw new Error('La ficha no pertenece al catálogo de Naughty Machinima.');
  const doc = await api.html(url);
  const canonical = detailUrl(meta(doc, 'og:url'));
  if (!doc.querySelector('#vjsplayer, #video_embed_code') &&
      (!canonical || idFrom(canonical) !== idFrom(url))) {
    throw new Error('No se encontró una ficha pública para este video.');
  }
  const title = meta(doc, 'og:title') || text(doc.querySelector('h1'));
  if (!title) throw new Error('La ficha no contiene un título.');
  const cover = safeUrl(meta(doc, 'og:image'), url, MEDIA_HOSTS);
  const description = meta(doc, 'og:description');
  return {
    id: url, url, title, cover: cover ? cover.href : '',
    description: description === title ? '' : description,
    episodes: [{ title: 'Ver video', url }]
  };
}

async function videos(raw) {
  const page = detailUrl(raw);
  if (!page) return [];
  const doc = await api.html(page);
  const links = [];
  const seen = new Set();
  const add = (u, type, label) => {
    if (!u) return;
    u.hash = '';
    if (seen.has(u.href)) return;
    seen.add(u.href);
    links.push({ url: u.href, type, label, headers: { Referer: page } });
  };
  for (const node of doc.querySelectorAll('video#vjsplayer[src], video#vjsplayer source[src]')) {
    const u = safeUrl(attr(node, 'src'), page, MEDIA_HOSTS);
    if (!u || !u.pathname.startsWith('/media/videos/')) continue;
    const type = /\.mp4$/i.test(u.pathname) ? 'mp4' : /\.m3u8$/i.test(u.pathname) ? 'hls' : '';
    if (!type) continue;
    const res = attr(node, 'res');
    const label = attr(node, 'label') || (/^\d{3,4}$/.test(res) ? res + 'p' : 'Directo');
    add(u, type, label);
  }
  // Respaldo: solo el reproductor compartido por el propio sitio, no iframes de publicidad.
  const share = text(doc.querySelector('#video_embed_code'));
  if (share) {
    // Solo interesa el valor de src: no parseamos el iframe como documento.
    const src = /<iframe\b[^>]*\ssrc\s*=\s*(["'])(.*?)\1/i.exec(share);
    const u = src ? safeUrl(src[2], page, SITE_HOSTS) : null;
    if (u && /^\/embed\/[a-z\d_-]+\/?$/i.test(u.pathname)) add(u, 'embed', 'Reproductor oficial');
  }
  return links;
}

return {
  id: 'naughtymachinima',
  name: 'Naughty Machinima (Adultos)',
  version: 3,
  filters, home, search, details, videos
};

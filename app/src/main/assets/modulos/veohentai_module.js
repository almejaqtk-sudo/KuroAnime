const BASE_URL = 'https://veohentai.com';

// Géneros con slug real de /genero/xxx/
const GENRES = [
  { v: 'tetonas', t: 'Tetonas' },
  { v: 'hentai-escolares', t: 'Escolares' },
  { v: 'virgenes', t: 'Vírgenes' },
  { v: 'violacion', t: 'Violación' },
  { v: 'romance', t: 'Romance' },
  { v: 'anal', t: 'Anal' },
  { v: 'harem', t: 'Harem' },
  { v: 'corridas', t: 'Corridas' },
  { v: 'oral', t: 'Oral' },
  { v: 'hentai-sin-censura', t: 'Sin Censura' },
  { v: 'censurado', t: 'Censurado' },
  { v: 'orgias', t: 'Orgías' },
  { v: 'milfs', t: 'Milfs' },
  { v: 'ahegao', t: 'Ahegao' },
  { v: 'ninfomania', t: 'Ninfomanía' },
  { v: 'incesto', t: 'Incesto' },
  { v: 'yuri', t: 'Yuri' },
  { v: 'juegos-sexuales', t: 'Juegos Sexuales' },
  { v: 'hardcore', t: 'Hardcore' },
  { v: 'bondage', t: 'Bondage' },
  { v: 'netorare', t: 'Netorare' },
  { v: 'vanilla', t: 'Vanilla' },
  { v: 'fantasia', t: 'Fantasía' },
  { v: 'tentaculos', t: 'Tentáculos' },
  { v: 'maids', t: 'Maids' },
  { v: 'teacher', t: 'Teacher' },
  { v: 'casadas', t: 'Casadas' },
  { v: 'enfermeras', t: 'Enfermeras' },
  { v: 'ecchi', t: 'Ecchi' },
  { v: 'futanari', t: 'Futanari' },
  { v: 'masturbacion', t: 'Masturbación' },
  { v: 'chikan', t: 'Chikan' },
  { v: 'gore', t: 'Gore' },
  { v: 'succubus', t: 'Succubus' },
  { v: 'yaoi', t: 'Yaoi' },
  { v: 'softcore', t: 'Softcore' },
  { v: '3d', t: '3D' }
];

const FILTERS = [
  { id: 'genre', label: 'Género', multi: false, options: GENRES }
];

const GOOD_HOSTS = [
  { re: /hentaiplayer/i, label: 'HentaiPlayer', type: 'embed', prio: 0 },
  { re: /mp4upload/i, label: 'Mp4upload', type: 'embed', prio: 1 },
  { re: /streamwish|wishembed|hglink|filelions|vidhide|hlswish/i, label: 'Streamwish', type: 'embed', prio: 2 },
  { re: /filemoon|moonplayer|kerapoxy/i, label: 'Filemoon', type: 'embed', prio: 3 },
  { re: /streamtape|strtape|strcloud/i, label: 'Streamtape', type: 'embed', prio: 4 },
  { re: /dood|ds2play|d0000d|do7go/i, label: 'Doodstream', type: 'embed', prio: 5 },
  { re: /ok\.ru|odnoklassniki/i, label: 'Okru', type: 'embed', prio: 6 },
  { re: /yourupload/i, label: 'YourUpload', type: 'embed', prio: 7 },
  { re: /mega\.nz|mega\.io/i, label: 'Mega', type: 'embed', prio: 30 }
];

const BAD_URL = /(javascript:|data:|blob:|#|\/cdn-cgi\/|cloudflare|beacon|analytics|doubleclick|googlesyndication|adservice|facebook|twitter|disqus|adtng|\.css(?:\?|\( )|\.js(?:\?| \))|\.woff|\.svg|\.png|\.jpe?g|\.gif|\.webp|\.ico)/i;

function abs(url, base = BASE_URL) {
  try { return api.abs(url, base); } catch (_) { return ''; }
}
function text(el) { return (el?.textContent || '').replace(/\s+/g, ' ').trim(); }
function firstText(doc, selectors) {
  for (const s of selectors) { const el = doc.querySelector(s); if (text(el)) return text(el); }
  return '';
}
function attr(el, names) {
  for (const n of names) { const v = el?.getAttribute(n); if (v && v.trim()) return v.trim(); }
  return '';
}

function videoType(url) {
  if (/\.m3u8(?:\?|$)/i.test(url)) return 'hls';
  if (/\.mp4(?:\?|$)/i.test(url)) return 'mp4';
  return 'embed';
}

function classifyServer(url, hint = '') {
  const u = String(url || '');
  for (const h of GOOD_HOSTS) {
    if (h.re.test(u) || h.re.test(hint)) {
      return { label: h.label, type: h.type || videoType(u), prio: h.prio };
    }
  }
  if (/\.m3u8(?:\?|$)/i.test(u)) return { label: 'HLS', type: 'hls', prio: 1 };
  if (/\.mp4(?:\?|$)/i.test(u) && !/(thumb|poster|preview|cover|sample)/i.test(u)) {
    return { label: 'MP4', type: 'mp4', prio: 0 };
  }
  const cleanHint = String(hint || '').replace(/\s+/g, ' ').trim();
  if (cleanHint && cleanHint.length < 40) {
    return { label: cleanHint, type: videoType(u), prio: 15 };
  }
  try {
    const host = new URL(u).hostname.replace(/^www\./, '');
    if (host && !/veohentai/i.test(host)) return { label: host, type: videoType(u), prio: 18 };
  } catch (_) {}
  return { label: 'Servidor', type: videoType(u), prio: 25 };
}

function decodeCandidate(raw, base) {
  if (!raw) return '';
  let s = String(raw).trim()
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .replace(/\\u0026/g, '&')
    .replace(/\\"/g, '"');
  if (BAD_URL.test(s) && !/\.m3u8|\.mp4|hentaiplayer/i.test(s)) return '';
  if (/^[A-Za-z0-9+/=]{28,}$/.test(s) && s.length % 4 === 0) {
    try { const d = atob(s); if (/^https?:\/\//i.test(d)) s = d; } catch (_) {}
  }
  if (s.startsWith('//')) s = 'https:' + s;
  const u = abs(s, base);
  if (!/^https?:\/\//i.test(u)) return '';
  if (BAD_URL.test(u) && !/\.m3u8|\.mp4|hentaiplayer/i.test(u)) return '';
  return u;
}

function numberFrom(value) {
  const s = String(value || '');
  const m = s.match(/episodio[_-]?(\d+(?:\.\d+)?)/i)
        || s.match(/(?:episodio|cap[ií]tulo|capitulo|cap|ep)[\s\-_:]*(\d+(?:\.\d+)?)/i)
        || s.match(/[?&](?:ep|episode|cap)=(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) : 0;
}

/** /ver/slug-episodio-1/ → /serie/slug/ */
function seriesUrlFromEpisode(epUrl) {
  try {
    const u = new URL(epUrl, BASE_URL);
    const path = u.pathname.replace(/\/+$/, '');
    const m = path.match(/\/ver\/(.+?)-episodio-\d+(?:\.\d+)?$/i);
    if (m) return abs(`/serie/${m[1]}/`);
  } catch (_) {}
  return '';
}

/** Título limpio sin "Episodio N" */
function seriesTitleFrom(title) {
  return String(title || '')
    .replace(/\s*Episodio\s*\d+(?:\.\d+)?\s*$/i, '')
    .replace(/\s*Ep\.?\s*\d+(?:\.\d+)?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function imageOf(el, base) {
  if (!el) return '';
  const img = el.querySelector ? el.querySelector('img') : null;
  const node = img || (el.tagName === 'IMG' ? el : null);
  if (!node) return '';
  const raw = attr(node, ['data-src', 'data-lazy-src', 'data-original', 'src'])
    || (node.getAttribute && (node.getAttribute('srcset') || '').split(/\s+/)[0]);
  if (!raw || /^data:/.test(raw)) return '';
  return abs(raw, base);
}

/**
 * Parsea tarjetas de episodios (/ver/...) y las agrupa en series únicas.
 * Usado en home, explorar y género.
 */
function parseEpisodeCardsAsSeries(doc, base) {
  const bySerie = new Map();
  const links = Array.from(doc.querySelectorAll('a[href*="/ver/"]'));

  for (const a of links) {
    const href = attr(a, ['href']);
    if (!href) continue;
    const epUrl = abs(href, base);
    if (!epUrl || !/\/ver\//i.test(epUrl)) continue;

    const serieUrl = seriesUrlFromEpisode(epUrl);
    if (!serieUrl) continue;
    if (bySerie.has(serieUrl)) continue;

    const card = a.closest('article, .card, li, [class*="card"], [class*="item"]') || a;
    let title = text(card.querySelector('h2, h3, h4, .title, [class*="title"]'))
      || attr(a, ['title', 'aria-label'])
      || text(a);
    title = seriesTitleFrom(title);
    if (!title || title.length < 2) continue;

    const cover = imageOf(card, base) || imageOf(a, base);
    bySerie.set(serieUrl, { title, url: serieUrl, cover, sub: undefined });
  }
  return Array.from(bySerie.values());
}

/** Lista de series del directorio alfabético */
function parseDirectory(doc, base) {
  const out = [], seen = new Set();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/serie/"]'))) {
    const href = attr(a, ['href']);
    if (!href) continue;
    const url = abs(href, base);
    if (!url || seen.has(url)) continue;
    let title = text(a).replace(/\(\d+\)\s*$/, '').trim();
    if (!title || title.length < 2) continue;
    seen.add(url);
    out.push({ title, url, cover: '', sub: undefined });
  }
  return out;
}

function parseEpisodes(doc, base) {
  const byNum = new Map();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/ver/"]'))) {
    const href = attr(a, ['href']);
    if (!href) continue;
    const url = abs(href, base);
    const label = text(a) || attr(a, ['title', 'aria-label']);
    const n = numberFrom(`${href} ${label}`);
    if (!n || !url) continue;
    if (!byNum.has(n)) {
      byNum.set(n, {
        number: n,
        title: label && /episodio/i.test(label) ? label : `Episodio ${n}`,
        url
      });
    }
  }
  return Array.from(byNum.values()).sort((a, b) => a.number - b.number);
}

async function fetchList(paths, parser) {
  for (const path of paths) {
    try {
      const doc = await api.html(abs(path));
      const items = parser(doc, BASE_URL);
      if (items.length) return items;
    } catch (_) {}
  }
  return [];
}

// ---------- Paginación ----------
// Antes el módulo pedía "/genero/slug/" y "/genero/slug/?page=N" EN ESE ORDEN: como la primera URL
// siempre responde, devolvía la página 1 para cualquier N, la app veía videos repetidos y paraba.
// Ahora se lee la paginación real de la página 1 y solo se acepta una página con series NUEVAS.
const PAGE_IDX = [/([?&]page=)(\d+)/, /(\/page\/)(\d+)(\/?)/, /(\/)(\d+)(\/?)(?:[?#].*)?$/];

function derivePage(href, t, p) {
  for (const re of PAGE_IDX) {
    const m = href.match(re);
    if (!m) continue;
    const offset = parseInt(m[2], 10) - t;
    if (offset < -1 || offset > 1) continue;
    const idx = p + offset;
    if (idx < 0) continue;
    return href.replace(re, (_all, a, _n, c) => a + idx + (typeof c === 'string' ? c : ''));
  }
  return '';
}

function pageCandidates(doc1, url1, p) {
  const out = [];
  const push = (u) => { if (u && !out.includes(u)) out.push(u); };
  const links = Array.from(doc1.querySelectorAll('.pagination a[href], [class*="pagin"] a[href], nav a[href], a[rel="next"]'));
  const numeric = links
    .map(a => ({ t: /^\d+$/.test(text(a)) ? parseInt(text(a), 10) : 0, href: abs(a.getAttribute('href'), url1) }))
    .filter(x => x.t > 0 && x.href);
  const exact = numeric.find(x => x.t === p);
  if (exact) push(exact.href);
  if (p === 2) {
    const next = doc1.querySelector('a[rel="next"], link[rel="next"], a.next, .next a, a[aria-label*="iguiente"], a[aria-label*="ext"]');
    if (next) push(abs(next.getAttribute('href'), url1));
  }
  for (const x of numeric) push(derivePage(x.href, x.t, p));
  try {
    const u = new URL(url1);
    u.searchParams.set('page', String(p));
    push(u.href);
    const v = new URL(url1);
    v.pathname = v.pathname.replace(/\/page\/\d+\/?$/i, '').replace(/\/+$/, '') + '/page/' + p + '/';
    push(v.href);
  } catch (_) {}
  return out;
}

function parseAny(doc, base) {
  let items = parseEpisodeCardsAsSeries(doc, base);
  if (items.length) return items;
  const out = [], seen = new Set();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/serie/"], a[href*="/ver/"]'))) {
    const href = attr(a, ['href']);
    if (!href) continue;
    let url = abs(href, base);
    if (/\/ver\//i.test(url)) url = seriesUrlFromEpisode(url) || url;
    if (!url || !/\/serie\//i.test(url) || seen.has(url)) continue;
    const title = seriesTitleFrom(text(a) || attr(a, ['title']) || '');
    if (!title) continue;
    seen.add(url);
    out.push({ title, url, cover: imageOf(a.closest('a, div, li') || a, base) });
  }
  return out;
}

async function listPage(url1, p) {
  const doc1 = await api.html(url1);
  const list1 = parseAny(doc1, url1);
  if (p <= 1) return list1;
  const firstSet = new Set(list1.map(x => x.url));
  for (const target of pageCandidates(doc1, url1, p)) {
    if (target === url1) continue;
    try {
      const doc = await api.html(target);
      const list = parseAny(doc, target);
      if (!list.length) continue;
      if (list.every(x => firstSet.has(x.url))) continue; // devolvió la página 1 otra vez
      return list;
    } catch (e) {
      api.log('VeoHentai: página ' + p + ' falló en ' + target + ' -> ' + ((e && e.message) || e));
    }
  }
  return [];
}

async function pagedList(paths, p) {
  for (const path of paths) {
    try {
      const list = await listPage(abs(path), p);
      if (list.length) return list;
    } catch (e) {
      api.log('VeoHentai: ' + path + ' -> ' + ((e && e.message) || e));
    }
  }
  return [];
}

return {
  id: 'veohentai',
  name: 'VeoHentai',
  version: 2,
  filters: FILTERS,

  async home(page = 1, filters = {}) {
    // Con filtros activos, la app llama home() solo cuando la categoría ya no tiene más: no mezclar.
    if (filters && typeof filters === 'object' && Object.values(filters).some(Boolean)) return [];
    const p = Math.max(1, Number(page || 1));
    if (p <= 1) {
      const recent = await fetchList(['/', '/explorar/', '/explorar/?orden=vistas'], parseEpisodeCardsAsSeries);
      if (recent.length) return recent;
      return fetchList(['/directorio-hentai/', '/directorio-hentai/?view=grid'], parseDirectory);
    }
    return pagedList(['/explorar/'], p);
  },

  async search(query = '', page = 1, filters = {}) {
    const q = String(query || '').trim();
    const p = Math.max(1, Number(page || 1));
    const f = filters && typeof filters === 'object' ? filters : {};
    const genre = Array.isArray(f.genre) ? f.genre[0] : f.genre;

    if (genre && !q) {
      return pagedList([`/genero/${encodeURIComponent(String(genre))}/`], p);
    }

    if (q) {
      const enc = encodeURIComponent(q);
      return pagedList([`/buscar/?q=${enc}`, `/explorar/?q=${enc}`], p);
    }

    return this.home(p);
  },

  async details(url) {
    let pageUrl = abs(url);

    if (/\/ver\//i.test(pageUrl)) {
      const serie = seriesUrlFromEpisode(pageUrl);
      if (serie) pageUrl = serie;
    }

    const doc = await api.html(pageUrl);
    const html = await api.text(pageUrl).catch(() => '');

    const title = firstText(doc, ['h1', '.entry-title', 'main h1']) || 'VeoHentai';
    const coverEl = doc.querySelector('meta[property="og:image"]');
    const coverRaw = attr(coverEl, ['content'])
      || attr(doc.querySelector('.poster img, [class*="poster"] img, main img, img'), ['data-src', 'src']);
    const description = firstText(doc, [
      '.description', '.synopsis', '.summary', '[class*="synopsis"]',
      '[class*="description"]', 'article p', 'main p'
    ]);
    const genres = Array.from(doc.querySelectorAll('a[href*="/genero/"]'))
      .map(el => text(el).replace(/\d+$/, '').trim())
      .filter(g => g && g.length > 1);
    const meta = text(doc.body);
    const ym = meta.match(/\b(19\d{2}|20\d{2})\b/);

    let episodes = parseEpisodes(doc, pageUrl);

    if (html) {
      const byNum = new Map(episodes.map(e => [e.number, e]));
      const re = /href=["']([^"']*\/ver\/[^"']+)["']/gi;
      let m;
      while ((m = re.exec(html))) {
        const u = abs(m[1], pageUrl);
        const n = numberFrom(u);
        if (!n || !u) continue;
        if (!byNum.has(n)) byNum.set(n, { number: n, title: `Episodio ${n}`, url: u });
      }
      episodes = Array.from(byNum.values()).sort((a, b) => a.number - b.number);
    }

    if (!episodes.length && /\/ver\//i.test(url)) {
      const n = numberFrom(url) || 1;
      episodes = [{ number: n, title: `Episodio ${n}`, url: abs(url) }];
    }

    return {
      title,
      cover: coverRaw ? abs(coverRaw, pageUrl) : '',
      description: description || '',
      genres: [...new Set(genres)],
      year: ym ? Number(ym[1]) : undefined,
      episodes
    };
  },

  async videos(episodeUrl) {
    const pageUrl = abs(episodeUrl);
    const doc = await api.html(pageUrl);
    const html = await api.text(pageUrl).catch(() => '');
    const results = [];
    const seen = new Set();

    const add = (raw, labelHint = '') => {
      const url = decodeCandidate(raw, pageUrl);
      if (!url) return;
      const clean = url.replace(/\/$/, '').split('?')[0];
      if (seen.has(url) || seen.has(clean)) return;
      if (clean === pageUrl.replace(/\/$/, '').split('?')[0]) return;
      seen.add(url);
      seen.add(clean);
      const info = classifyServer(url, labelHint);
      if (info.prio >= 30 && results.length > 0) return;
      results.push({ label: info.label, url, type: info.type, _prio: info.prio });
    };

    for (const el of Array.from(doc.querySelectorAll('iframe, video, video source, source'))) {
      add(
        attr(el, ['src', 'data-src', 'data-lazy-src', 'data-url']),
        attr(el, ['title', 'data-server', 'data-name', 'label']) || text(el)
      );
    }

    for (const el of Array.from(doc.querySelectorAll(
      '[data-src],[data-url],[data-embed],[data-player],[data-video],[data-iframe],[data-file]'
    ))) {
      add(
        attr(el, ['data-src', 'data-url', 'data-embed', 'data-player', 'data-video', 'data-iframe', 'data-file']),
        attr(el, ['data-server', 'data-name', 'title']) || text(el)
      );
    }

    for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
      const href = attr(a, ['href']);
      if (href && /hentaiplayer|mega\.nz|mp4upload|streamwish|filemoon|streamtape|dood|ok\.ru|embed|player|\/e\/|\/v\//i.test(href)) {
        add(href, text(a) || 'Servidor');
      }
    }

    const unescaped = String(html || '').replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/\\"/g, '"');
    const matches = unescaped.match(/https?:[^\s"'<>`\\]+/gi) || [];
    for (const u of matches) {
      if (/hentaiplayer|\.m3u8|\.mp4|\/embed\/|\/player\/|\/v\/|\/e\/|mp4upload|streamwish|filemoon|streamtape|dood|ok\.ru|mega\.nz/i.test(u)) {
        add(u, '');
      }
    }

    results.sort((a, b) => (a._prio ?? 99) - (b._prio ?? 99));
    return results.map(({ label, url, type }) => ({ label, url, type }));
  }
};

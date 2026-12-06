const BASE_URL = 'https://hentaila.com';

/* ---------- FILTROS (catálogo de la web: /catalogo?genre=slug&status=emision&page=2) ---------- */
// Géneros comprobados en la web (valor v = slug de la URL). Para añadir otro: { v: 'slug-de-la-web', t: 'Nombre' }
const GENRES = [
  { v: 'ahegao', t: 'Ahegao' },
  { v: 'anal', t: 'Anal' },
  { v: 'casadas', t: 'Casadas' },
  { v: 'elfas', t: 'Elfas' },
  { v: 'gal', t: 'Gal' },
  { v: 'hardcore', t: 'Hardcore' },
  { v: 'harem', t: 'Harem' },
  { v: 'juegos-sexuales', t: 'Juegos Sexuales' },
  { v: 'maids', t: 'Maids' },
  { v: 'milfs', t: 'Milfs' },
  { v: 'netorare', t: 'Netorare' },
  { v: 'ninfomania', t: 'Ninfomanía' },
  { v: 'orgias', t: 'Orgías' },
  { v: 'oyakodon', t: 'Oyakodon' },
  { v: 'paizuri', t: 'Paizuri' },
  { v: 'romance', t: 'Romance' },
  { v: 'succubus', t: 'Succubus' },
  { v: 'tetonas', t: 'Tetonas' },
  { v: 'threesome', t: 'Threesome' },
  { v: 'vanilla', t: 'Vanilla' },
  { v: 'virgenes', t: 'Vírgenes' },
  { v: 'yuri', t: 'Yuri' }
];

const FILTERS = [
  { id: 'genre', label: 'Género', multi: false, options: GENRES },
  {
    id: 'status', label: 'Estado', multi: false,
    options: [{ v: 'emision', t: 'En emisión' }, { v: 'finalizado', t: 'Finalizado' }]
  }
];
const FILTER_PARAM = { genre: 'genre', status: 'status' };

function isStaticAsset(url) {
  return /\.(css|js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|map)(\?|$)/i.test(url);
}

function detectSourceType(url, hintLabel = '') {
  const combined = `${url} ${hintLabel}`;
  if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
  if (/\.mp4(\?|$)/i.test(url)) return 'mp4';
  if (/(mega\.nz|drive\.google\.com|mediafire\.com|1fichier\.com)/i.test(combined)) return 'external';
  return 'embed';
}

function cleanUrlCandidate(raw, baseUrl) {
  if (!raw) return '';
  let s = String(raw).trim();
  if (!s) return '';

  if (/^[A-Za-z0-9+/=]{24,}$/.test(s) && s.length % 4 === 0) {
    try {
      const decoded = atob(s);
      if (/^https?:\/\//i.test(decoded) || decoded.startsWith('/')) {
        s = decoded.trim();
      }
    } catch (_) {}
  }

  s = s
    .replace(/\\\//g, '/')
    .replace(/\\u0026/g, '&')
    .replace(/&/g, '&')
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
      return el.textContent.trim();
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

function parseSeriesList(doc, baseUrl) {
  const cardSelectors = [
    'article',
    '.hentai-card',
    '.grid article',
    '.grid a[href*="/media/"]',
    '.grid a[href*="/hentai/"]',
    '.grid a[href*="/ver/"]',
    'a[href*="/media/"]',
    'a[href*="/hentai/"]',
    'a[href*="/ver/"]'
  ];

  let cards = [];
  for (const sel of cardSelectors) {
    const found = Array.from(doc.querySelectorAll(sel));
    if (found.length > 0) {
      cards = found;
      break;
    }
  }

  const seen = new Set();
  const items = [];

  for (const card of cards) {
    const link = card.matches('a')
      ? card
      : card.querySelector('a[href*="/media/"], a[href*="/hentai/"], a[href*="/ver/"], a');
    const href = link ? (link.getAttribute('href') || '').trim() : '';
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    const absUrl = api.abs(href, baseUrl);
    if (seen.has(absUrl)) continue;
    seen.add(absUrl);

    const img = card.querySelector('img');
    const coverRaw =
      img?.getAttribute('data-src') ||
      img?.getAttribute('data-lazy-src') ||
      img?.getAttribute('src') ||
      '';
    const cover = coverRaw ? api.abs(coverRaw, baseUrl) : '';

    const title = (
      card.querySelector('h2, h3, h4, .title, .entry-title')?.textContent ||
      img?.getAttribute('alt') ||
      link?.getAttribute('title') ||
      link?.textContent ||
      ''
    ).trim();

    if (!title) continue;

    const sub = (
      card.querySelector('.type, .badge, .meta, .sub, span')?.textContent || ''
    ).trim();

    items.push({
      title,
      cover,
      url: absUrl,
      sub: sub && sub !== title ? sub : undefined
    });
  }

  return items;
}

function extractEpisodes(doc, htmlText, pageUrl) {
  const episodes = [];
  const seenUrls = new Set();
  const seenNumbers = new Set();

  const cleanBase = pageUrl.replace(/\/+$/, '');
  const slug = cleanBase.split('/').pop() || '';

  const addEpisode = (number, title, epUrl) => {
    const num = Number(number);
    if (!Number.isFinite(num) || num <= 0) return;
    const fullUrl = epUrl ? api.abs(epUrl, pageUrl) : `${cleanBase}-${num}`;
    if (seenUrls.has(fullUrl) && seenNumbers.has(num)) return;
    seenUrls.add(fullUrl);
    seenNumbers.add(num);
    episodes.push({
      number: num,
      title: (title || `Episodio ${num}`).trim(),
      url: fullUrl
    });
  };

  // 1. Enlaces dentro de la ficha (incluye /media/<slug>-<num>, /ver/..., /episodio-..., etc.)
  const links = Array.from(doc.querySelectorAll('a[href]'));
  for (const a of links) {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    const absHref = api.abs(href, pageUrl);
    if (absHref.replace(/\/+$/, '') === cleanBase) continue;

    const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
    const aria = (a.getAttribute('aria-label') || a.getAttribute('title') || '').trim();
    const combined = `${text} ${aria}`.trim();

    const looksLikeEp =
      /\/(?:ver|episodio|ep|cap|capitulo|watch)[\/-]/i.test(absHref) ||
      /-(?:episodio|ep|cap|capitulo|parte)[-_]\d+/i.test(absHref) ||
      (slug && absHref.includes(`/media/${slug}-`) && /-\d+(?:\.\d+)?\/?$/.test(absHref)) ||
      (slug && absHref.includes(slug) && /[-/]\d+(?:\.\d+)?\/?(?:\?.*)?$/.test(absHref)) ||
      /\b(?:episodio|ep\.?|cap\.?|capítulo|capitulo|parte)\s*\d+/i.test(combined);

    if (!looksLikeEp) continue;

    const numMatch =
      absHref.match(/(?:episodio|ep|cap|capitulo|parte)[-_\/](\d+(?:\.\d+)?)/i) ||
      absHref.match(/-(\d+(?:\.\d+)?)\/?(?:\?.*)?$/) ||
      absHref.match(/\/(\d+(?:\.\d+)?)\/?(?:\?.*)?$/) ||
      combined.match(/(?:episodio|ep\.?|cap\.?|capítulo|capitulo|parte)\s*(\d+(?:\.\d+)?)/i) ||
      combined.match(/\b(\d+(?:\.\d+)?)\b/);

    if (numMatch) {
      addEpisode(numMatch[1], text || aria || `Episodio ${numMatch[1]}`, absHref);
    }
  }

  // 2. Elementos con atributos data-*
  const dataEls = Array.from(
    doc.querySelectorAll('[data-episode], [data-ep], [data-cap], [data-href], [data-url], [data-slug]')
  );
  for (const el of dataEls) {
    const epAttr = el.getAttribute('data-episode') || el.getAttribute('data-ep') || el.getAttribute('data-cap') || '';
    const hrefAttr = el.getAttribute('data-href') || el.getAttribute('data-url') || '';
    const slugAttr = el.getAttribute('data-slug') || '';
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();

    const numMatch =
      epAttr.match(/(\d+(?:\.\d+)?)/) ||
      hrefAttr.match(/(?:episodio|ep|cap|parte)[-_\/](\d+(?:\.\d+)?)/i) ||
      hrefAttr.match(/[-/](\d+(?:\.\d+)?)\/?$/) ||
      slugAttr.match(/[-/](\d+(?:\.\d+)?)$/) ||
      txt.match(/(?:episodio|ep\.?|cap\.?|parte)\s*(\d+(?:\.\d+)?)/i);

    if (numMatch) {
      const targetUrl = hrefAttr
        ? api.abs(hrefAttr, pageUrl)
        : slugAttr
          ? api.abs(slugAttr.startsWith('/') ? slugAttr : `/media/${slugAttr}`, BASE_URL)
          : `${cleanBase}-${numMatch[1]}`;
      addEpisode(numMatch[1], txt || `Episodio ${numMatch[1]}`, targetUrl);
    }
  }

  // 3. Rutas en HTML o JSON embebido
  if (episodes.length === 0 && htmlText) {
    const unescaped = htmlText.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    const pattern = slug
      ? new RegExp(`https?:\\/\\/[^\\s"'<>]+\\/media\\/${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d+(?:\\.\\d+)?[^\\s"'<>]*`, 'gi')
      : /https?:\/\/[^\s"'<>]+(?:\/media\/[^\s"'<>]+-\d+|\/ver\/[^\s"'<>]+|episodio|ep-|cap-)[^\s"'<>]*/gi;

    const matches = unescaped.match(pattern) || [];
    for (const u of matches) {
      const m =
        u.match(/(?:episodio|ep|cap|parte)[-_\/](\d+(?:\.\d+)?)/i) ||
        u.match(/-(\d+(?:\.\d+)?)\/?(?:\?.*)?$/);
      if (m) {
        addEpisode(m[1], `Episodio ${m[1]}`, u);
      }
    }
  }

  // 4. Si ya se abrió una URL directa de episodio con número al final
  if (episodes.length === 0 && /\/media\/[^/]+-\d+\/?$/i.test(pageUrl)) {
    const m = pageUrl.match(/-(\d+(?:\.\d+)?)\/?$/);
    addEpisode(m ? m[1] : 1, pickText(doc, ['h1', 'title']) || 'Episodio 1', pageUrl);
  }

  episodes.sort((a, b) => a.number - b.number);
  return episodes;
}

return {
  id: 'hentaila',
  name: 'HentaiLA',
  version: 4,
  baseUrl: BASE_URL,

  filters: FILTERS,

  async home(page = 1) {
    // El catálogo real pagina con /catalogo?page=N (hasta la última página)
    const urlsToTry = page > 1
      ? [
          api.abs(`/catalogo?page=${page}`, BASE_URL),
          api.abs(`/hub?page=${page}`, BASE_URL),
          api.abs(`/directorio?page=${page}`, BASE_URL),
          api.abs(`/page/${page}`, BASE_URL)
        ]
      : [
          api.abs('/catalogo?page=1', BASE_URL),
          api.abs('/hub', BASE_URL),
          api.abs('/', BASE_URL)
        ];

    for (const u of urlsToTry) {
      try {
        const doc = await api.html(u);
        const list = parseSeriesList(doc, BASE_URL);
        if (list.length > 0) return list;
      } catch (_) {}
    }

    return [];
  },

  async search(query, page = 1, filters = {}) {
    const q = (query || '').trim();

    // Filtros elegidos -> parámetros del catálogo (género, estado)
    const params = [];
    for (const id of Object.keys(FILTER_PARAM)) {
      const sel = filters && filters[id];
      const val = Array.isArray(sel) ? sel[0] : sel;
      if (val) params.push(`${FILTER_PARAM[id]}=${encodeURIComponent(val)}`);
    }

    if (params.length > 0) {
      const qs = params.slice();
      if (q) qs.push(`search=${encodeURIComponent(q)}`);
      qs.push(`page=${page}`);
      try {
        const doc = await api.html(api.abs(`/catalogo?${qs.join('&')}`, BASE_URL));
        return parseSeriesList(doc, BASE_URL);
      } catch (_) {
        return []; // sin más páginas / sin resultados
      }
    }

    const enc = encodeURIComponent(q);
    const urlsToTry = [
      api.abs(`/catalogo?search=${enc}&page=${page}`, BASE_URL),
      api.abs(`/hub?search=${enc}&page=${page}`, BASE_URL),
      api.abs(`/hub?q=${enc}&page=${page}`, BASE_URL),
      api.abs(`/directorio?q=${enc}&page=${page}`, BASE_URL),
      api.abs(`/?s=${enc}&paged=${page}`, BASE_URL)
    ];

    for (const u of urlsToTry) {
      try {
        const doc = await api.html(u);
        const list = parseSeriesList(doc, BASE_URL);
        if (list.length > 0) return list;
      } catch (_) {}
    }

    return [];
  },

  async details(url) {
    const absUrl = api.abs(url, BASE_URL);
    const htmlText = await api.text(absUrl);
    const doc = await api.html(absUrl);

    const title = pickText(doc, ['h1', '.entry-title', '.title', 'header h1', 'main h1']);
    const coverRaw = pickAttr(
      doc,
      ['.poster img', '.cover img', 'article img', 'main img', 'img'],
      'src'
    );
    const cover = coverRaw ? api.abs(coverRaw, absUrl) : '';

    const bannerRaw = pickAttr(
      doc,
      ['.banner img', '.backdrop img', '.bg img'],
      'src'
    );
    const banner = bannerRaw ? api.abs(bannerRaw, absUrl) : undefined;

    const description = pickText(doc, [
      '.synopsis',
      '.description',
      '.entry-content p',
      '[class*="synopsis"]',
      '[class*="description"]',
      'p'
    ]);

    const genres = Array.from(
      doc.querySelectorAll('a[href*="/genero/"], a[href*="genre="], .genres a, .tags a')
    )
      .map((el) => (el.textContent || '').trim())
      .filter(Boolean);

    const metaText = doc.body ? doc.body.textContent || '' : '';
    const yearMatch = metaText.match(/\b(19\d\d|20\d\d)\b/);
    const year = yearMatch ? Number(yearMatch[1]) : undefined;

    let status;
    if (/en emisión/i.test(metaText)) {
      status = 'En emisión';
    } else if (/finalizado|completado/i.test(metaText)) {
      status = 'Finalizado';
    }

    const episodes = extractEpisodes(doc, htmlText, absUrl);

    return {
      title,
      cover,
      banner,
      description,
      genres: [...new Set(genres)],
      year,
      status,
      episodes
    };
  },

  async videos(episodeUrl, ctx) {
    const absUrl = api.abs(episodeUrl, BASE_URL);
    const html = await api.text(absUrl);
    const doc = await api.html(absUrl);

    const results = [];
    const seen = new Set();

    const add = (rawUrl, hintLabel = '', forceType = '') => {
      const full = cleanUrlCandidate(rawUrl, absUrl);
      if (!full || seen.has(full)) return;
      if (full.replace(/\/+$/, '') === absUrl.replace(/\/+$/, '')) return;
      seen.add(full);

      let hostLabel = '';
      try {
        hostLabel = new URL(full).hostname.replace(/^www\./i, '');
      } catch (_) {}

      const label = (hintLabel || hostLabel || `Servidor ${results.length + 1}`).trim();
      const type = forceType || detectSourceType(full, label);
      results.push({ label, url: full, type });
    };

    doc.querySelectorAll('iframe').forEach((iframe, idx) => {
      const src =
        iframe.getAttribute('src') ||
        iframe.getAttribute('data-src') ||
        iframe.getAttribute('data-lazy-src') ||
        '';
      const label =
        iframe.getAttribute('data-server') ||
        iframe.getAttribute('data-label') ||
        iframe.getAttribute('title') ||
        `Iframe ${idx + 1}`;
      add(src, label, 'embed');
    });

    doc.querySelectorAll('video, video source').forEach((el, idx) => {
      const src = el.getAttribute('src') || el.getAttribute('data-src') || '';
      const label = el.getAttribute('label') || `Video ${idx + 1}`;
      add(src, label);
    });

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
    doc.querySelectorAll('*').forEach((el) => {
      for (const attr of dataAttrs) {
        const val = el.getAttribute(attr);
        if (val) {
          const hint =
            el.getAttribute('data-server') ||
            el.getAttribute('data-name') ||
            el.getAttribute('title') ||
            el.textContent?.trim() ||
            '';
          add(val, hint);
        }
      }
    });

    const unescaped = html
      .replace(/\\\//g, '/')
      .replace(/\\u0026/g, '&')
      .replace(/&/g, '&');

    const mediaRegex =
      /https?:\/\/[^\s"'<>`\\)]+(?:\.m3u8|\.mp4|\/embed\/|\/e\/|\/player\/|\/v\/|\/watch\?)[^\s"'<>`\\)]*/gi;
    const matched = unescaped.match(mediaRegex) || [];
    matched.forEach((u, idx) => add(u, `Fuente ${idx + 1}`));

    const b64Matches = unescaped.match(/["']([A-Za-z0-9+/=]{32,})["']/g) || [];
    for (const token of b64Matches) {
      add(token.slice(1, -1), 'Servidor codificado');
    }

    return results;
  }
};

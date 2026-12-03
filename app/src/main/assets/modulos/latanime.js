const BASE_URL = 'https://latanime.org';

/* ---------- FILTROS (los de la web: /genero/<slug>?p=2 y /emision?p=2) ---------- */
const slugify = (s) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, '-');

// Géneros tal como los lista la web en el Directorio. El valor (v) es el slug de /genero/<slug>
// Si alguno no devuelve resultados, corrige aquí su slug: { v: 'slug-real', t: 'Nombre' }
const GENRE_NAMES = [
  'Acción', 'Aventura', 'Carreras', 'Ciencia Ficción', 'Comedia', 'Cyberpunk', 'Deportes', 'Drama', 'Ecchi',
  'Escolares', 'Fantasía', 'Gore', 'Harem', 'Horror', 'Josei', 'Lucha', 'Magia', 'Mecha', 'Militar',
  'Misterio', 'Música', 'Parodias', 'Psicológico', 'Recuerdos de la vida', 'Seinen', 'Shojo', 'Shonen',
  'Sobrenatural', 'Vampiros', 'Yaoi', 'Yuri', 'Latino', 'Espacial', 'Histórico', 'Samurai', 'Artes Marciales',
  'Demonios', 'Romance', 'Dementia', 'Policía', 'Castellano', 'Historia paralela', 'Aenime', 'Donghua',
  'Blu-ray', 'Monogatari', 'Suspenso', 'Isekai'
];

const FILTERS = [
  { id: 'genre', label: 'Género', multi: false, options: GENRE_NAMES.map((n) => ({ v: slugify(n), t: n })) },
  // La web tiene una sección /emision con los animes que se están emitiendo ahora
  { id: 'status', label: 'Estado', multi: false, options: [{ v: 'emision', t: 'En emisión' }] }
];

const normText = (s) =>
  String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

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
  return /(streamwish|hglink|vidhide|filemoon|mp4upload|ok\.ru|okru|yourupload|streamtape|dood|mega\.nz|mediafire|drive\.google|1fichier|\.m3u8|\.mp4)/i.test(
    combined
  );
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

function isNavOrCategoryUrl(href) {
  return (
    /\/(?:genero|generos|categoria|categorias|category|tag|emision|estrenos|directorio|animes|peliculas|ova)\/?$/i.test(
      href
    ) ||
    href === '/' ||
    href === '/emision/' ||
    href === '/animes/'
  );
}

function extractSubBadge(card, title) {
  const badges = Array.from(
    card.querySelectorAll('.badge, .type, .idioma, .audio, .quality, .calidad, .meta, .sub, span')
  )
    .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
    .filter((txt) => {
      if (!txt || txt === title || txt.length > 45) return false;
      return /(anime|pel[ií]cula|ova|latino|castellano|sub|hd|ep\.?\s*\d+|episodio\s*\d+|\d{4})/i.test(
        txt
      );
    });

  return badges.length > 0 ? [...new Set(badges)].join(' · ') : undefined;
}

function parseList(doc, baseUrl) {
  const cardSelectors = [
    'article',
    '.anime-card',
    '.item',
    '.post',
    '.grid article',
    '.grid .item',
    'a[href*="/anime/"]',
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
      : card.querySelector('a[href*="/anime/"], a[href*="/ver/"], a');
    const href = link ? (link.getAttribute('href') || '').trim() : '';
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    const absUrl = api.abs(href, baseUrl);
    if (seen.has(absUrl)) continue;

    try {
      const parsed = new URL(absUrl);
      if (isNavOrCategoryUrl(parsed.pathname)) continue;
    } catch (_) {}

    seen.add(absUrl);

    const img = card.querySelector('img');
    const coverRaw =
      img?.getAttribute('data-src') ||
      img?.getAttribute('data-lazy-src') ||
      img?.getAttribute('src') ||
      '';
    const cover = coverRaw ? api.abs(coverRaw, baseUrl) : '';

    const title = (
      card.querySelector('h2, h3, h4, .title, .entry-title, .name')?.textContent ||
      img?.getAttribute('alt') ||
      link?.getAttribute('title') ||
      link?.textContent ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (!title || /^cargando/i.test(title)) continue;

    const sub = extractSubBadge(card, title);

    items.push({
      title,
      cover,
      url: absUrl,
      sub
    });
  }

  return items;
}

function extractEpisodes(doc, htmlText, pageUrl) {
  const episodes = [];
  const seenUrls = new Set();
  const seenNumbers = new Set();

  const cleanBase = pageUrl.replace(/\/+$/, '');
  const slugMatch = cleanBase.match(/\/anime\/([^/?#]+)/i);
  const slug = slugMatch ? slugMatch[1] : cleanBase.split('/').pop() || '';

  const addEpisode = (number, title, epUrl) => {
    const num = Number(number);
    if (!Number.isFinite(num) || num <= 0) return;
    const fullUrl = epUrl ? api.abs(epUrl, pageUrl) : `${cleanBase.replace('/anime/', '/ver/')}-${num}`;
    if (seenUrls.has(fullUrl) && seenNumbers.has(num)) return;
    seenUrls.add(fullUrl);
    seenNumbers.add(num);
    episodes.push({
      number: num,
      title: (title || `Episodio ${num}`).replace(/\s+/g, ' ').trim(),
      url: fullUrl
    });
  };

  // Enlaces típicos de LatAnime: /ver/<slug>-<num> o /episodio/...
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
      (slug && absHref.includes(`/ver/${slug}`) && /-\d+(?:\.\d+)?\/?(?:\?.*)?$/.test(absHref)) ||
      (slug && absHref.includes(slug) && /[-/]\d+(?:\.\d+)?\/?(?:\?.*)?$/.test(absHref)) ||
      /\b(?:episodio|ep\.?|cap\.?|capítulo|capitulo)\s*\d+/i.test(combined);

    if (!looksLikeEp) continue;

    const numMatch =
      absHref.match(/(?:episodio|ep|cap|capitulo)[-_\/](\d+(?:\.\d+)?)/i) ||
      absHref.match(/-(\d+(?:\.\d+)?)\/?(?:\?.*)?$/) ||
      absHref.match(/\/(\d+(?:\.\d+)?)\/?(?:\?.*)?$/) ||
      combined.match(/(?:episodio|ep\.?|cap\.?|capítulo|capitulo)\s*(\d+(?:\.\d+)?)/i) ||
      combined.match(/\b(\d+(?:\.\d+)?)\b/);

    if (numMatch) {
      addEpisode(numMatch[1], text || aria || `Episodio ${numMatch[1]}`, absHref);
    }
  }

  // Atributos data-*
  const dataEls = Array.from(
    doc.querySelectorAll('[data-episode], [data-ep], [data-cap], [data-href], [data-url], [data-slug]')
  );
  for (const el of dataEls) {
    const epAttr =
      el.getAttribute('data-episode') ||
      el.getAttribute('data-ep') ||
      el.getAttribute('data-cap') ||
      '';
    const hrefAttr = el.getAttribute('data-href') || el.getAttribute('data-url') || '';
    const slugAttr = el.getAttribute('data-slug') || '';
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();

    const numMatch =
      epAttr.match(/(\d+(?:\.\d+)?)/) ||
      hrefAttr.match(/(?:episodio|ep|cap)[-_\/](\d+(?:\.\d+)?)/i) ||
      hrefAttr.match(/-(\d+(?:\.\d+)?)\/?$/) ||
      slugAttr.match(/-(\d+(?:\.\d+)?)$/) ||
      txt.match(/(?:episodio|ep\.?|cap\.?)\s*(\d+(?:\.\d+)?)/i);

    if (numMatch) {
      const targetUrl = hrefAttr
        ? api.abs(hrefAttr, pageUrl)
        : slugAttr
          ? api.abs(slugAttr.startsWith('/') ? slugAttr : `/ver/${slugAttr}`, BASE_URL)
          : `${cleanBase.replace('/anime/', '/ver/')}-${numMatch[1]}`;
      addEpisode(numMatch[1], txt || `Episodio ${numMatch[1]}`, targetUrl);
    }
  }

  // Fallback en HTML o scripts
  if (episodes.length === 0 && htmlText) {
    const unescaped = htmlText.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    const matches =
      unescaped.match(/https?:\/\/[^\s"'<>]+(?:\/ver\/|\/episodio\/|ep-|cap-)[^\s"'<>]*/gi) || [];
    for (const u of matches) {
      const m =
        u.match(/(?:episodio|ep|cap)[-_\/](\d+(?:\.\d+)?)/i) ||
        u.match(/-(\d+(?:\.\d+)?)\/?(?:\?.*)?$/);
      if (m) {
        addEpisode(m[1], `Episodio ${m[1]}`, u);
      }
    }
  }

  // Si se abre directamente una URL de episodio (/ver/<slug>-<num>)
  if (episodes.length === 0 && /\/ver\//i.test(pageUrl)) {
    const m = pageUrl.match(/-(\d+(?:\.\d+)?)\/?$/);
    const epNum = m ? m[1] : 1;
    addEpisode(epNum, pickText(doc, ['h1', 'title']) || `Episodio ${epNum}`, pageUrl);
  }

  episodes.sort((a, b) => a.number - b.number);
  return episodes;
}

return {
  id: 'latanime',
  name: 'LatAnime',
  version: 2,
  baseUrl: BASE_URL,

  filters: FILTERS,

  async home(page = 1) {
    // El Directorio pagina con /animes?p=N (más de 100 páginas)
    const urlsToTry =
      page > 1
        ? [
            api.abs(`/animes?p=${page}`, BASE_URL),
            api.abs(`/animes/page/${page}/`, BASE_URL),
            api.abs(`/emision/page/${page}/`, BASE_URL),
            api.abs(`/page/${page}/`, BASE_URL)
          ]
        : [
            api.abs('/animes', BASE_URL),
            api.abs('/', BASE_URL),
            api.abs('/emision/', BASE_URL)
          ];

    for (const u of urlsToTry) {
      try {
        const doc = await api.html(u);
        const list = parseList(doc, u);
        if (list.length > 0) return list;
      } catch (_) {}
    }

    return [];
  },

  async search(query, page = 1, filters = {}) {
    const text = (query || '').trim();

    // Filtros -> páginas de la web: /genero/<slug>?p=N  o  /emision?p=N
    const pick = (id) => {
      const sel = filters && filters[id];
      return Array.isArray(sel) ? sel[0] : sel;
    };
    const genre = pick('genre');
    const status = pick('status');

    if (genre || status) {
      const path = genre ? `/genero/${encodeURIComponent(genre)}` : '/emision';
      try {
        const doc = await api.html(api.abs(`${path}?p=${page}`, BASE_URL));
        let list = parseList(doc, BASE_URL);
        // Si además escribió un nombre, se filtra por título dentro del listado
        if (text) {
          const needle = normText(text);
          list = list.filter((it) => normText(it.title).includes(needle));
        }
        return list;
      } catch (_) {
        return []; // sin más páginas / sin resultados
      }
    }

    const q = encodeURIComponent(text);
    const urlsToTry = [
      api.abs(`/buscar?q=${q}&p=${page}`, BASE_URL),
      api.abs(`/buscar?q=${q}&page=${page}`, BASE_URL),
      api.abs(`/animes?q=${q}&page=${page}`, BASE_URL),
      api.abs(`/?s=${q}&paged=${page}`, BASE_URL)
    ];

    for (const u of urlsToTry) {
      try {
        const doc = await api.html(u);
        const list = parseList(doc, u);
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
      doc.querySelectorAll(
        'a[href*="/genero/"], a[href*="/generos/"], a[href*="/genre/"], a[href*="genre="], .genres a, .tags a'
      )
    )
      .map((el) => (el.textContent || '').trim())
      .filter(Boolean);

    const metaText = doc.body ? doc.body.textContent || '' : '';
    const yearMatch = metaText.match(/\b(19\d\d|20\d\d)\b/);
    const year = yearMatch ? Number(yearMatch[1]) : undefined;

    let status;
    if (/en emisi[oó]n/i.test(metaText)) {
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

    const candidates = [];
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

      const label = (hintLabel || hostLabel || `Servidor ${candidates.length + 1}`).trim();
      const type = forceType || detectSourceType(full, label);
      candidates.push({ label, url: full, type });
    };

    // 1. Iframes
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

    // 2. Video / Source
    doc.querySelectorAll('video, video source').forEach((el, idx) => {
      const src = el.getAttribute('src') || el.getAttribute('data-src') || '';
      const label = el.getAttribute('label') || `Video ${idx + 1}`;
      add(src, label);
    });

    // 3. Atributos data-*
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

    // 4. Enlaces directos, embeds y codificados en base64
    const unescaped = html
      .replace(/\\\//g, '/')
      .replace(/\\u0026/g, '&')
      .replace(/&amp;/g, '&');

    const mediaRegex =
      /https?:\/\/[^\s"'<>`\\)]+(?:\.m3u8|\.mp4|\/embed\/|\/e\/|\/player\/|\/v\/|\/watch\?|mega\.nz\/|drive\.google\.com\/|mediafire\.com\/|1fichier\.com\/)[^\s"'<>`\\)]*/gi;
    const matched = unescaped.match(mediaRegex) || [];
    matched.forEach((u, idx) => add(u, `Fuente ${idx + 1}`));

    const b64Matches = unescaped.match(/["']([A-Za-z0-9+/=]{32,})["']/g) || [];
    for (const token of b64Matches) {
      add(token.slice(1, -1), 'Servidor codificado');
    }

    // Priorizar servidores conocidos/rápidos y evitar ruido genérico si ya hay opciones útiles
    const preferred = candidates.filter((item) => isPreferredHost(item.url, item.label));
    return preferred.length > 0 ? preferred : candidates;
  }
};

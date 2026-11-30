const BASE_URL = 'https://javtiful.com';
const HOME_URL = 'https://javtiful.com/main';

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
  return /(streamwish|hglink|vidhide|filemoon|mp4upload|ok\.ru|okru|yourupload|streamtape|dood|voe|mixdrop|upstream|lulustream|javtiful|mega\.nz|mediafire|drive\.google|1fichier|\.m3u8|\.mp4)/i.test(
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
    /\/(?:main|categories|category|actresses|actress|videos|shorts|premium-benefit|advertisement|search|tag|tags|page)\/?$/i.test(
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
  if (!doc || !Array.isArray(items) || items.length === 0) return true;
  const bodyText = (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
  if (
    /no se encontraron resultados|ningún resultado|no results found|nada encontrado|página no encontrada|page not found|nothing found/i.test(
      bodyText
    )
  ) {
    return true;
  }
  return false;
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
  return /(placeholder|blank|spacer|loading|lazy(?:load)?[._-]|no[-_]?image|noimg|default[-_.]|empty|pixel|transparent|1x1|play[-_]?(?:icon|button)?\.|\.svg(\?|$))/i.test(s);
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
  const imgs = Array.from(new Set([card.querySelector('img'), link?.querySelector('img')].filter(Boolean)));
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
    candidates.push(...imageUrlsFromAttrs(img));
    candidates.push(img.getAttribute('src'));
    candidates.push(extractBgUrl(img));
  }
  candidates.push(extractSrcsetUrl(sourceEl?.getAttribute('srcset')));
  // El valor real a veces está en el contenedor, no en la <img>
  const holders = [card, link, ...card.querySelectorAll('[data-src], [data-bg], [data-thumb], [data-background], [style*="url("]')];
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
      return api.abs(clean, baseUrl);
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

function parseList(doc, baseUrl) {
  const cardSelectors = [
    '.video-card',
    '.video-item',
    'article',
    '.item',
    '.post',
    '.thumb',
    '.grid .card',
    '.grid article',
    '.grid .item'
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
      : card.querySelector('a[href*="/video/"], a[href*="/watch/"], a[href]');
    const href = link ? (link.getAttribute('href') || '').trim() : '';
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    const absUrl = api.abs(href, baseUrl);
    if (seen.has(absUrl)) continue;

    try {
      const parsed = new URL(absUrl);
      if (isNavOrCategoryUrl(parsed.pathname)) continue;
      if (/\/(?:categories|category|actresses|actress|page)\/?$/i.test(parsed.pathname)) continue;
    } catch (_) {}

    seen.add(absUrl);

    const img = card.querySelector('img') || link?.querySelector('img');
    const cover = extractCoverUrl(card, link, baseUrl);
    const title = extractCardTitle(card, link, img);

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

    const label = (a.textContent || '')
      .replace(/\(\d+\)/g, '')
      .replace(/\s+/g, ' ')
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
  id: 'javtiful',
  name: 'Javtiful',
  version: 3,

  async getFilters() {
    const filters = [];
    const pagesToScan = [HOME_URL, api.abs('/categories', BASE_URL), api.abs('/actresses', BASE_URL)];

    const genreMap = new Map();
    const actressMap = new Map();

    for (const target of pagesToScan) {
      try {
        const doc = await api.html(target);
        for (const opt of collectOptionsFromLinks(doc, /\/(?:category|categories)\/[^/?#]+\/?$/i)) {
          if (!genreMap.has(opt.v)) genreMap.set(opt.v, opt);
        }
        for (const opt of collectOptionsFromLinks(doc, /\/actress\/[^/?#]+\/?$/i)) {
          if (!actressMap.has(opt.v)) actressMap.set(opt.v, opt);
        }
      } catch (_) {}
    }

    const genreOptions = Array.from(genreMap.values());
    if (genreOptions.length > 0) {
      filters.push({
        id: 'genre',
        label: 'Categoría',
        multi: false,
        options: genreOptions
      });
    }

    filters.push({
      id: 'type',
      label: 'Tipo',
      multi: false,
      options: [
        { v: 'uncensored', t: 'Uncensored' },
        { v: 'censored', t: 'Censored' }
      ]
    });

    const actressOptions = Array.from(actressMap.values());
    if (actressOptions.length > 0) {
      filters.push({
        id: 'actress',
        label: 'Actriz',
        multi: false,
        options: actressOptions.slice(0, 60)
      });
    }

    return filters;
  },

  async home(page = 1) {
    const p = Math.max(1, Number(page || 1));
    const urlsToTry = [
      withPageQuery(HOME_URL, p),
      withPageQuery(api.abs('/videos', BASE_URL), p),
      p > 1 ? api.abs(`/main/page/${p}/`, BASE_URL) : HOME_URL
    ];

    for (const u of urlsToTry) {
      try {
        const doc = await api.html(u);
        const list = parseList(doc, u);
        if (!isEmptyOrEndPage(doc, list)) return list;
      } catch (_) {}
    }

    return [];
  },

  async search(query, page = 1, filters = {}) {
    const cleanQuery = (query || '').trim();
    const p = Math.max(1, Number(page || 1));
    const f = filters && typeof filters === 'object' ? filters : {};

    const selectedGenres = Array.isArray(f.genre)
      ? f.genre.filter(Boolean)
      : f.genre
        ? [f.genre]
        : [];
    const selectedTypes = Array.isArray(f.type)
      ? f.type.filter(Boolean)
      : f.type
        ? [f.type]
        : [];
    const selectedActresses = Array.isArray(f.actress)
      ? f.actress.filter(Boolean)
      : f.actress
        ? [f.actress]
        : [];

    if (
      !cleanQuery &&
      selectedGenres.length === 0 &&
      selectedTypes.length === 0 &&
      selectedActresses.length === 0
    ) {
      return await this.home(p);
    }

    const candidateUrls = [];

    if (selectedActresses.length > 0) {
      for (const act of selectedActresses) {
        const slug = String(act).replace(/^\/+|\/+$/g, '');
        const baseAct = api.abs(`/actress/${slug}`, BASE_URL);
        if (selectedTypes.length > 0) {
          candidateUrls.push(
            withPageQuery(`${baseAct}?video_type=${encodeURIComponent(selectedTypes[0])}`, p)
          );
        }
        candidateUrls.push(withPageQuery(baseAct, p));
      }
    }

    if (selectedGenres.length > 0) {
      for (const g of selectedGenres) {
        const slug = String(g).replace(/^\/+|\/+$/g, '');
        candidateUrls.push(
          withPageQuery(api.abs(`/category/${slug}`, BASE_URL), p),
          withPageQuery(api.abs(`/categories/${slug}`, BASE_URL), p)
        );
      }
    }

    if (selectedTypes.length > 0 && selectedActresses.length === 0 && selectedGenres.length === 0) {
      for (const t of selectedTypes) {
        const slug = String(t).replace(/^\/+|\/+$/g, '');
        candidateUrls.push(
          withPageQuery(`${HOME_URL}?video_type=${encodeURIComponent(slug)}`, p),
          withPageQuery(api.abs(`/videos?video_type=${encodeURIComponent(slug)}`, BASE_URL), p)
        );
      }
    }

    if (cleanQuery) {
      const q = encodeURIComponent(cleanQuery);
      candidateUrls.push(
        withPageQuery(api.abs(`/videos?search=${q}`, BASE_URL), p),
        withPageQuery(`${HOME_URL}?search=${q}`, p),
        withPageQuery(api.abs(`/?s=${q}`, BASE_URL), p)
      );
    }

    for (const u of candidateUrls) {
      try {
        const doc = await api.html(u);
        const list = parseList(doc, u);
        if (isEmptyOrEndPage(doc, list)) continue;

        if (cleanQuery && (selectedGenres.length > 0 || selectedTypes.length > 0 || selectedActresses.length > 0)) {
          const needle = cleanQuery.toLowerCase();
          const filtered = list.filter((item) =>
            String(item.title || '').toLowerCase().includes(needle)
          );
          if (filtered.length > 0) return filtered;
        }
        return list;
      } catch (_) {}
    }

    return [];
  },

  async details(url) {
    const absUrl = api.abs(url, BASE_URL);
    const html = await api.text(absUrl);
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const title = cleanCardTitle(
      pickText(doc, ['h1', '.video-title', '.entry-title', '.title', 'title'])
    );
    const coverRaw = [
      pickAttr(doc, ['meta[property="og:image"]', 'meta[name="twitter:image"]'], 'content'),
      pickAttr(doc, ['video[poster]'], 'poster'),
      pickAttr(doc, ['.poster img', '.player img', 'article img', 'img'], 'src')
    ].find((u) => !isPlaceholderImg(u));
    const cover = coverRaw ? api.abs(coverRaw, absUrl) : '';

    const description =
      pickText(doc, ['.video-description', '.description', '.entry-content p', 'p']) ||
      pickAttr(doc, ['meta[name="description"]', 'meta[property="og:description"]'], 'content');

    const genres = Array.from(
      doc.querySelectorAll(
        'a[href*="/category/"], a[href*="/categories/"], a[href*="/actress/"], .tags a, .categories a'
      )
    )
      .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const metaText = doc.body ? doc.body.textContent || '' : '';
    const yearMatch = metaText.match(/\b(19\d\d|20\d\d)\b/);
    const year = yearMatch ? Number(yearMatch[1]) : undefined;

    return {
      title,
      cover,
      description,
      genres: [...new Set(genres)],
      year,
      episodes: [
        {
          number: 1,
          title: title || 'Video',
          url: absUrl
        }
      ]
    };
  },

  async videos(episodeUrl, ctx) {
    const absUrl = api.abs(episodeUrl, BASE_URL);
    const html = await api.text(absUrl);
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const candidates = [];
    const seen = new Set();

    const add = (rawUrl, rawName = '', contextText = '', forceType = '') => {
      const full = cleanUrlCandidate(rawUrl, absUrl);
      if (!full || seen.has(full)) return;
      if (full.replace(/\/+$/, '') === absUrl.replace(/\/+$/, '')) return;
      seen.add(full);

      const label = formatServerLabel(rawName, full, contextText, candidates.length);
      const type = forceType || detectSourceType(full, label);
      candidates.push({ label, url: full, type });
    };

    doc.querySelectorAll('iframe').forEach((iframe) => {
      const src =
        iframe.getAttribute('src') ||
        iframe.getAttribute('data-src') ||
        iframe.getAttribute('data-lazy-src') ||
        '';
      const parentText =
        iframe.closest('[data-lang], [data-idioma], .tab-pane, .player-box, .servers, div')
          ?.textContent || '';
      const rawName =
        iframe.getAttribute('data-server') ||
        iframe.getAttribute('data-label') ||
        iframe.getAttribute('title') ||
        '';
      add(src, rawName, `${rawName} ${parentText}`, 'embed');
    });

    doc.querySelectorAll('video, video source').forEach((el) => {
      const src = el.getAttribute('src') || el.getAttribute('data-src') || '';
      const parentText = el.closest('div')?.textContent || '';
      add(src, el.getAttribute('label') || 'Video', parentText);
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
          const rawName =
            el.getAttribute('data-server') ||
            el.getAttribute('data-name') ||
            el.getAttribute('title') ||
            el.textContent?.trim() ||
            '';
          add(val, rawName, el.parentElement?.textContent || '');
        }
      }
    });

    const unescaped = html
      .replace(/\\\//g, '/')
      .replace(/\\u0026/g, '&')
      .replace(/&amp;/g, '&');

    const mediaRegex =
      /https?:\/\/[^\s"'<>`\\)]+(?:\.m3u8|\.mp4|\/embed\/|\/e\/|\/player\/|\/v\/|\/watch\?|mega\.nz\/|drive\.google\.com\/|mediafire\.com\/|1fichier\.com\/)[^\s"'<>`\\)]*/gi;
    const matched = unescaped.match(mediaRegex) || [];
    for (const u of matched) {
      const idx = unescaped.indexOf(u);
      const snippet = idx >= 0 ? unescaped.slice(Math.max(0, idx - 160), idx + 160) : '';
      add(u, '', snippet);
    }

    const b64Matches = unescaped.match(/["']([A-Za-z0-9+/=]{32,})["']/g) || [];
    for (const token of b64Matches) {
      const rawB64 = token.slice(1, -1);
      const idx = unescaped.indexOf(rawB64);
      const snippet = idx >= 0 ? unescaped.slice(Math.max(0, idx - 140), idx + 140) : '';
      add(rawB64, 'Servidor codificado', snippet);
    }

    const preferred = candidates.filter((item) => isPreferredHost(item.url, item.label));
    return preferred.length > 0 ? preferred : candidates;
  }
};

// HentaiJK v5: una sola tarjeta por anime en la portada (episodios agrupados) y portadas reales (nunca fotogramas de episodio).
const BASE_URL = 'https://hentaijk.com';

const FALLBACK_GENRES = [
  { v: 'accion', t: 'Acción' },
  { v: 'ahegao', t: 'Ahegao' },
  { v: 'anal', t: 'Anal' },
  { v: 'bdsm', t: 'BDSM' },
  { v: 'comedia', t: 'Comedia' },
  { v: 'colegialas', t: 'Colegialas' },
  { v: 'cosplay', t: 'Cosplay' },
  { v: 'cumshot', t: 'Cumshot' },
  { v: 'drama', t: 'Drama' },
  { v: 'ecchi', t: 'Ecchi' },
  { v: 'enfermeras', t: 'Enfermeras' },
  { v: 'fantasia', t: 'Fantasía' },
  { v: 'femdom', t: 'Femdom' },
  { v: 'futanari', t: 'Futanari' },
  { v: 'harem', t: 'Harem' },
  { v: 'incesto', t: 'Incesto' },
  { v: 'infidelidad', t: 'Infidelidad' },
  { v: 'jovenes', t: 'Jóvenes' },
  { v: 'loli', t: 'Loli' },
  { v: 'maduras', t: 'Maduras' },
  { v: 'magia', t: 'Magia' },
  { v: 'maid', t: 'Maid' },
  { v: 'milf', t: 'MILF' },
  { v: 'monstruos', t: 'Monstruos' },
  { v: 'ntr', t: 'NTR' },
  { v: 'office', t: 'Oficina' },
  { v: 'orgia', t: 'Orgía' },
  { v: 'romance', t: 'Romance' },
  { v: 'shota', t: 'Shota' },
  { v: 'sin-censura', t: 'Sin Censura' },
  { v: 'tentaculos', t: 'Tentáculos' },
  { v: 'terror', t: 'Terror' },
  { v: 'trio', t: 'Trío' },
  { v: 'vanilla', t: 'Vanilla' },
  { v: 'virgenes', t: 'Vírgenes' },
  { v: 'yuri', t: 'Yuri' }
];

function isStaticAsset(url) {
  return /\.(css|js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|map)(\?|$)/i.test(url);
}

function isJunkUrl(url) {
  if (!url || !/^https?:\/\//i.test(url)) return true;
  if (isStaticAsset(url)) return true;
  return /(?:googlesyndication|doubleclick|googletagmanager|google-analytics|facebook\.com|twitter\.com|x\.com|instagram\.com|youtube\.com|tiktok\.com|discord\.com|t\.me|whatsapp\.com|addthis|sharethis|histats|cnzz|popads|popcash|exoclick|juicyads|trafficjunky|propellerads|adsterra|mgid|taboola|outbrain|hentaijk\.com\/(?:wp-content|wp-includes|wp-json|genero|generos|genre|genres|tag|tags|etiqueta|etiquetas|categoria|categorias|tipo|tipos|anio|ano|año|page|search|dmca|contacto|login|register|cdn-cgi))(?=[/?#]|$)/i.test(
    url
  );
}

function isDirectVideoOrPlayerUrl(url) {
  if (!url || isJunkUrl(url)) return false;
  if (/\.(?:m3u8|mp4|mpd|webm)(?:[?#]|$)/i.test(url)) return true;
  return /(?:\/embed[\/-]?|\/e\/|\/player[\/-]?|\/v\/|\/stream[\/-]?|\/d\/|\/f\/|\/w\/|\/jkplayer|\/um|\/c1|dood|ds2play|ds0|lulustream|lulu|gupload|savefiles|savefile|voe|firestream|byse|streamwish|hglink|vidhide|filemoon|mp4upload|ok\.ru|okru|yourupload|streamtape|mixdrop|upstream|uqload|streamlare|sbembed|streamsb|fembed|mega\.nz|mediafire\.com|drive\.google.com|1fichier\.com|desu|nozum|yu)/i.test(
    url
  );
}

function detectSourceType(url, hintLabel = '') {
  const combined = `${url} ${hintLabel}`;
  if (/\.m3u8(?:[?#]|$)/i.test(url)) return 'hls';
  if (/\.mp4(?:[?#]|$)/i.test(url)) return 'mp4';
  if (/\.mpd(?:[?#]|$)/i.test(url)) return 'dash';
  if (/\.webm(?:[?#]|$)/i.test(url)) return 'webm';
  if (/(mega\.nz|drive\.google\.com|mediafire\.com|1fichier\.com)/i.test(combined)) {
    return 'external';
  }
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
    .replace(/&amp;/g, '&')
    .replace(/^["']+|["']+$/g, '')
    .trim();

  if (!s || s.startsWith('javascript:') || s.startsWith('data:') || s.startsWith('blob:')) {
    return '';
  }

  try {
    const full = api.abs(s, baseUrl);
    if (!/^https?:\/\//i.test(full) || isJunkUrl(full)) return '';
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
  if (/\b(?:sin\s*censura|uncensored|uncen)\b/i.test(sample)) {
    return 'Sin Censura';
  }
  if (/\b(?:latino|español\s*latino|es-la|mx|ar|co)\b/i.test(sample)) {
    return 'Latino';
  }
  if (/\b(?:español|espanol|castellano|dub|es)\b/i.test(sample)) {
    return 'Español';
  }
  if (/\b(?:sub(?:titulado)?|subtítulos|subtitulos|sub|japon[eé]s)\b/i.test(sample)) {
    return 'Subtitulado';
  }
  return 'Subtitulado';
}

function formatServerLabel(rawName, url, contextText, index) {
  const cleanName = String(rawName || '')
    .replace(/\b(sub(?:titulado)?|español|espanol|latino|castellano|sin\s*censura|uncensored|japon[eé]s)\b/gi, '')
    .replace(/[|·\-–—()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let base = cleanName;
  if (!base || base.length > 50) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.replace(/^www\./i, '');
      const fullLower = url.toLowerCase();
      if (/desu/i.test(fullLower)) base = 'Desu';
      else if (/nozum/i.test(fullLower)) base = 'Nozomi';
      else if (/yu|yourupload/i.test(fullLower)) base = 'YourUpload';
      else if (/dood|ds2play|ds0/i.test(host)) base = 'DoodStream';
      else if (/lulu/i.test(host)) base = 'LuluStream';
      else if (/gupload/i.test(host)) base = 'Gupload';
      else if (/savefile/i.test(host)) base = 'SaveFiles';
      else if (/voe/i.test(host)) base = 'VOE';
      else if (/firestream/i.test(host)) base = 'FireStream';
      else if (/streamwish/i.test(host)) base = 'StreamWish';
      else if (/vidhide/i.test(host)) base = 'VidHide';
      else if (/filemoon/i.test(host)) base = 'Filemoon';
      else if (/mp4upload/i.test(host)) base = 'Mp4upload';
      else if (/ok\.ru|okru/i.test(host)) base = 'OK.ru';
      else if (/mega\.nz/i.test(host)) base = 'MEGA';
      else if (/mediafire/i.test(host)) base = 'MediaFire';
      else base = host;
    } catch (_) {
      base = `Servidor ${index + 1}`;
    }
  }

  const lang = detectLanguageTag(`${rawName || ''} ${contextText || ''}`, url);
  return lang && !/sub/i.test(base) ? `${base} · ${lang}` : base;
}

function isNavOrCategoryUrl(href) {
  return (
    /\/(?:genero|generos|genre|genres|tag|tags|etiqueta|etiquetas|categoria|categorias|tipo|tipos|hentai|anime|peliculas|pelicula|ovas|ova|censurado|sin-censura|directorio|lista|anio|ano|año|page|search|emision|finalizados|populares|letra)\/?$/i.test(
      href
    ) || href === '/'
  );
}

function isBadCoverUrl(url) {
  if (!url) return true;
  const s = String(url).trim();
  if (!s || s.startsWith('data:') || s.startsWith('blob:') || s.startsWith('javascript:')) {
    return true;
  }
  return /(?:blank|placeholder|no-?image|no_poster|default|avatar|logo|icon|sprite|loading|spinner|banner|pixel|tracking)\.(?:png|jpe?g|gif|webp|svg)/i.test(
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

function extractCoverUrl(card, link, baseUrl) {
  const img = card.querySelector('img') || link?.querySelector('img');
  const sourceEl = card.querySelector('picture source[srcset], source[srcset]');

  const candidates = [
    img?.getAttribute('data-src'),
    img?.getAttribute('data-lazy-src'),
    img?.getAttribute('data-original'),
    img?.getAttribute('data-poster'),
    img?.getAttribute('data-bg'),
    img?.getAttribute('data-img'),
    img?.getAttribute('data-thumb'),
    img?.getAttribute('data-wpfc-original-src'),
    img?.getAttribute('data-setbg'),
    extractSrcsetUrl(img?.getAttribute('srcset')),
    extractSrcsetUrl(sourceEl?.getAttribute('srcset')),
    img?.getAttribute('src'),
    extractBgUrl(img),
    extractBgUrl(card),
    extractBgUrl(link)
  ];

  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (!clean || isBadCoverUrl(clean)) continue;
    try {
      const abs = api.abs(clean, baseUrl);
      if (/^https?:\/\//i.test(abs) && !isBadCoverUrl(abs)) {
        return abs;
      }
    } catch (_) {}
  }

  return '';
}

function extractSubBadge(card, title) {
  const badges = Array.from(
    card.querySelectorAll('.badge, .tag, .label, .quality, .type, .meta, .ep, .episode, .cap, span, small')
  )
    .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
    .filter((txt) => {
      if (!txt || txt === title || txt.length > 45) return false;
      return /(?:ep\.?\s*\d+|episodio\s*\d+|cap\.?\s*\d+|ova|hd|1080p|720p|sin\s*censura|uncensored|sub|latino|español|espanol|\d{4})/i.test(
        txt
      );
    });

  return badges.length > 0 ? [...new Set(badges)].join(' · ') : undefined;
}

function isUtilityOrTagItem(title, pathname, absUrl) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return true;
  if (
    /^(?:tags?|etiquetas?|g[eé]neros?|categor[ií]as?|tipos?|buscar\s+tag:?.*|[uú]ltimas\s+series(?:\s+agregadas)?|[uú]ltimos\s+episodios|ver\s+m[aá]s|cargar\s+m[aá]s|inicio|home|directorio|emisi[oó]n|finalizados)$/i.test(
      cleanTitle
    )
  ) {
    return true;
  }
  if (/\/(?:tag|tags|etiqueta|etiquetas|genero|generos|genre|categoria|categorias|tipo|letra)(?:\/|$)/i.test(pathname)) {
    return true;
  }
  try {
    const u = new URL(absUrl);
    if (u.pathname === '/' && !u.search) return true;
  } catch (_) {}
  return false;
}

function getLinkRelevanceScore(link, card) {
  const href = (link?.getAttribute('href') || '').trim();
  const img = card.querySelector('img') || link?.querySelector('img');
  let score = 0;

  if (/\/(?:hentai|anime|ver|episodio|episode|ep|ova)[\/-]/i.test(href)) score += 30;
  if (/^https?:\/\/(?:www\.)?hentaijk\.com\/[^/?#]+\/?$/i.test(href)) score += 20;
  if (img) score += 20;
  if (card.querySelector('h1, h2, h3, h4, h5, .title, .entry-title, .name')) score += 10;
  if (/\/(?:genero|generos|tag|tags|categoria|categorias|tipo|page|letra)\b/i.test(href)) score -= 50;

  return score;
}

function pickBestCardLink(card) {
  if (card.matches('a[href]')) return card;

  const links = Array.from(card.querySelectorAll('a[href]')).filter((a) => {
    const h = (a.getAttribute('href') || '').trim();
    return h && h !== '#' && !h.startsWith('javascript:');
  });

  if (links.length === 0) return null;

  let best = links[0];
  let bestScore = getLinkRelevanceScore(best, card);

  for (let i = 1; i < links.length; i++) {
    const s = getLinkRelevanceScore(links[i], card);
    if (s > bestScore) {
      best = links[i];
      bestScore = s;
    }
  }

  return best;
}

function parseList(doc, baseUrl) {
  if (!doc) return [];

  const cardSelectors = [
    '.anime__item',
    '.listado .item',
    '.list-hentai .item',
    '.list-hentai article',
    'article',
    '.card',
    '.item',
    '.post',
    '.anime-card',
    '.hentai-card',
    '.video-card',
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

  if (cards.length === 0) {
    cards = Array.from(
      doc.querySelectorAll('a[href*="/hentai/"], a[href*="/anime/"], a[href*="/ver/"], a[href*="/episodio/"]')
    );
  }

  if (cards.length === 0) {
    const mainScope = doc.querySelector('main, .main, .content, #content, .container') || doc.body;
    if (mainScope) {
      cards = Array.from(mainScope.querySelectorAll('a[href]')).filter((a) => {
        const href = (a.getAttribute('href') || '').trim();
        if (!href || href === '#' || href.startsWith('javascript:')) return false;
        const hasImg = Boolean(a.querySelector('img') || a.parentElement?.querySelector('img'));
        if (!hasImg) return false;
        try {
          const u = new URL(api.abs(href, baseUrl));
          if (u.origin !== new URL(baseUrl).origin) return false;
          if (u.pathname === '/' || isNavOrCategoryUrl(u.pathname)) return false;
          return true;
        } catch (_) {
          return false;
        }
      });
    }
  }

  const seen = new Set();
  const items = [];

  for (const card of cards) {
    const link = pickBestCardLink(card);
    const href = link ? (link.getAttribute('href') || '').trim() : '';
    if (!href || href === '#' || href.startsWith('javascript:')) continue;

    let absUrl = '';
    try {
      absUrl = api.abs(href, baseUrl);
    } catch (_) {
      continue;
    }

    if (!absUrl || seen.has(absUrl)) continue;

    let pathname = '';
    try {
      const parsed = new URL(absUrl);
      pathname = parsed.pathname || '';
      if (isNavOrCategoryUrl(pathname)) continue;
      if (/\/(?:genero|generos|genre|tag|tags|etiqueta|categoria|categorias|tipo|page|letra)\/?$/i.test(pathname)) {
        continue;
      }
    } catch (_) {}

    const img = card.querySelector('img') || link?.querySelector('img');
    const cover = extractCoverUrl(card, link, baseUrl);

    const title = (
      card.querySelector('h1, h2, h3, h4, h5, .title, .entry-title, .name, .anime__item__text h5')?.textContent ||
      link?.getAttribute('title') ||
      img?.getAttribute('alt') ||
      link?.textContent ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (!title || /^cargando/i.test(title)) continue;
    if (isUtilityOrTagItem(title, pathname, absUrl)) continue;

    seen.add(absUrl);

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

// ---------- Episodios completos ----------

const MAX_EPISODES = 2000;

function sameHost(a, b) {
  const h = (u) => {
    try {
      return new URL(u).hostname.replace(/^www\./i, '').toLowerCase();
    } catch (_) {
      return '';
    }
  };
  return h(a) !== '' && h(a) === h(b);
}

function seriesBaseOf(url) {
  try {
    const u = new URL(url);
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch (_) {
    return String(url || '').replace(/\/+$/, '');
  }
}

function visibleText(doc) {
  if (!doc || !doc.body) return '';
  const parts = [];
  const walk = (node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) parts.push(child.nodeValue || '');
      else if (child.nodeType === 1 && !/^(?:script|style|noscript)$/i.test(child.tagName)) {
        parts.push(' ');
        walk(child);
        parts.push(' ');
      }
    }
  };
  walk(doc.body);
  return parts.join('').replace(/\s+/g, ' ');
}

// Números de episodio que aparecen como enlaces de ESTA serie: /slug/7/ o /ver/slug-episodio-7
function episodeNumbersFromLinks(doc, seriesUrl) {
  const base = seriesBaseOf(seriesUrl);
  const basePath = (() => {
    try {
      return new URL(base).pathname.replace(/\/+$/, '');
    } catch (_) {
      return '';
    }
  })();
  const slug = basePath.split('/').filter(Boolean).pop() || '';
  const nums = new Map();
  doc.querySelectorAll('a[href]').forEach((a) => {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || href === '#' || /^(?:javascript|mailto|tel):/i.test(href)) return;
    let u;
    try {
      u = new URL(api.abs(href, seriesUrl));
    } catch (_) {
      return;
    }
    if (!sameHost(u.href, base)) return;
    const path = u.pathname.replace(/\/+$/, '');
    let m = path.toLowerCase().startsWith(basePath.toLowerCase() + '/') ? path.slice(basePath.length).match(/^\/(\d{1,4})$/) : null;
    if (!m && slug) {
      m = path.match(new RegExp('/' + slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-(?:episodio|episode|ep|cap|capitulo)-(\\d{1,4})$', 'i'));
    }
    if (m) {
      const n = Number(m[1]);
      if (n >= 1 && n <= MAX_EPISODES && !nums.has(n)) nums.set(n, u.href);
    }
  });
  return nums;
}

// Cuántos episodios dice tener la ficha (texto, JSON-LD, rangos de paginación o scripts)
function hintedEpisodeCount(doc, htmlText) {
  let best = 0;
  const take = (v) => {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 1 && n <= MAX_EPISODES && n > best) best = n;
  };

  const text = visibleText(doc);
  let m = text.match(/Episodios\s*:\s*(\d{1,4})\b/i);
  if (m) take(m[1]);
  m = text.match(/\b(\d{1,4})\s*Episodios\b/i);
  if (m) take(m[1]);

  m = htmlText.match(/"numberOfEpisodes"\s*:\s*"?(\d{1,4})"?/i);
  if (m) take(m[1]);

  // Rangos de paginación de la lista de episodios: "1 - 12", "13 - 24", ...
  doc
    .querySelectorAll(
      '.anime__pagination a, .episodes-pagination a, [class*="pagination"] a, [class*="paginat"] a, a.numbers, [data-ep-range], [id*="episod"] a, [class*="episod"] a'
    )
    .forEach((el) => {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const r = t.match(/^(\d{1,4})\s*[-–—]\s*(\d{1,4})$/);
      if (r) take(r[2]);
    });

  m = htmlText.match(/(?:total_episodes|num_episodes|last_episode|ultimo_episodio|cant_episodios|episodes_total|totalEpisodes)\s*["']?\s*[:=]\s*["']?(\d{1,4})/i);
  if (m) take(m[1]);

  return best;
}

function findAnimeId(doc, htmlText) {
  const patterns = [
    /data-anime=["'](\d+)["']/i,
    /\/ajax\/episodes\/(\d+)/i,
    /(?:anime_id|animeId|animeid|id_anime)["']?\s*[:=]\s*["']?(\d+)/i,
    /id=["']guardar-anime["'][^>]*data-anime=["'](\d+)["']/i
  ];
  for (const re of patterns) {
    const m = htmlText.match(re);
    if (m) return m[1];
  }
  return '';
}

function findCsrf(doc) {
  const meta = doc.querySelector('meta[name="csrf-token"], meta[name="_token"]');
  if (meta && meta.getAttribute('content')) return meta.getAttribute('content');
  const input = doc.querySelector('input[name="_token"]');
  return input ? input.getAttribute('value') || '' : '';
}

// Intento 1: la lista de episodios que el sitio carga por AJAX (de 12 en 12). Si no responde, se sigue con lo demás.
async function episodesFromAjax(doc, htmlText, seriesUrl, expected) {
  const id = findAnimeId(doc, htmlText);
  if (!id) return new Map();
  const token = findCsrf(doc);
  const out = new Map();
  const pages = Math.min(60, Math.max(1, Math.ceil((expected || 12) / 12) + 1));
  for (let p = 1; p <= pages; p++) {
    let data;
    try {
      const body = token ? `_token=${encodeURIComponent(token)}` : '';
      const txt = await api.text(api.abs(`/ajax/episodes/${id}/${p}/`, BASE_URL), {
        method: 'POST',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json, text/javascript, */*; q=0.01',
          Referer: seriesUrl,
          ...(token ? { 'X-CSRF-TOKEN': token } : {})
        },
        body
      });
      data = JSON.parse(txt);
    } catch (_) {
      break;
    }
    const list = Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : Array.isArray(data && data.episodes) ? data.episodes : [];
    if (list.length === 0) break;
    let added = 0;
    for (const e of list) {
      const n = Number(e && (e.number != null ? e.number : e.episode != null ? e.episode : e.numero));
      if (Number.isFinite(n) && n >= 1 && n <= MAX_EPISODES && !out.has(n)) {
        out.set(n, '');
        added++;
      }
    }
    if (added === 0) break;
  }
  return out;
}

// Intento final: probar /slug/1/, /slug/2/... hasta que dejen de existir
async function probeEpisodes(seriesUrl) {
  const base = seriesBaseOf(seriesUrl);
  const exists = async (n) => {
    try {
      const html = await api.text(`${base}/${n}/`);
      return /video\s*\[\s*\d+\s*\]|<iframe|jkplayer|\bservers\s*=|player_conte/i.test(html);
    } catch (_) {
      return false;
    }
  };
  const found = [];
  const BATCH = 6;
  for (let start = 1; start <= 240; start += BATCH) {
    const nums = Array.from({ length: BATCH }, (_, i) => start + i);
    const res = await Promise.all(nums.map(exists));
    let last = -1;
    res.forEach((ok, i) => {
      if (ok) {
        found.push(nums[i]);
        last = i;
      }
    });
    if (last === -1) break; // un lote entero sin episodios: se acabó
  }
  return found;
}

async function collectEpisodes(doc, htmlText, seriesUrl) {
  const base = seriesBaseOf(seriesUrl);
  const byNumber = new Map(); // número -> url

  const fromLinks = episodeNumbersFromLinks(doc, seriesUrl);
  fromLinks.forEach((u, n) => byNumber.set(n, u));

  const hinted = hintedEpisodeCount(doc, htmlText);
  let total = Math.max(hinted, fromLinks.size ? Math.max(...fromLinks.keys()) : 0);

  // La página solo trae el primer bloque (12) y dice que hay más: se pide la lista completa
  if (hinted > fromLinks.size || (fromLinks.size > 0 && fromLinks.size % 12 === 0)) {
    try {
      const ajax = await episodesFromAjax(doc, htmlText, seriesUrl, hinted);
      ajax.forEach((_, n) => {
        if (!byNumber.has(n)) byNumber.set(n, '');
      });
      if (ajax.size) total = Math.max(total, Math.max(...ajax.keys()));
    } catch (_) {}
  }

  // Sin ninguna pista del total: probar uno por uno
  if (total === 0) {
    const probed = await probeEpisodes(seriesUrl);
    probed.forEach((n) => byNumber.set(n, ''));
    if (probed.length) total = Math.max(...probed);
  }

  // Si el sitio dice que hay N episodios, se crean del 1 al N (/slug/N/)
  const list = [];
  if (total > 0) {
    for (let n = 1; n <= Math.min(total, MAX_EPISODES); n++) {
      list.push({ number: n, season: 1, title: `Episodio ${n}`, url: byNumber.get(n) || `${base}/${n}/` });
    }
  }

  try {
    api.log(`hentaijk episodios ${base}: enlaces=${fromLinks.size} pista=${hinted} total=${total}`);
  } catch (_) {}

  if (list.length === 0) {
    const m = String(seriesUrl).match(/\/(\d{1,4})\/?$/);
    list.push({ number: m ? Number(m[1]) : 1, season: 1, title: `Episodio ${m ? m[1] : 1}`, url: seriesUrl });
  }
  return list;
}

function collectOptionsFromLinks(doc, matchRegex) {
  const map = new Map();
  const anchors = Array.from(doc.querySelectorAll('a[href], select option'));

  for (const el of anchors) {
    if (el.matches('option')) {
      const val = (el.getAttribute('value') || '').trim();
      const label = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!val || !label || label.length > 50) continue;
      const slug = val.replace(/^\/+|\/+$/g, '').split('/').pop();
      if (slug && !map.has(slug)) {
        map.set(slug, { v: slug, t: label });
      }
      continue;
    }

    const href = (el.getAttribute('href') || '').trim();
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

    const label = (el.textContent || '')
      .replace(/\(\d+\)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!label || label.length > 50 || /^(ver todo|más|mas|inicio|home|all)$/i.test(label)) {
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

function normalizeAnimeSeriesUrl(url, baseUrl) {
  const abs = api.abs(url, baseUrl);
  try {
    const parsed = new URL(abs);
    let path = parsed.pathname;

    // /ver/slug-episodio-3  ->  /slug/    y    /slug/3/  ->  /slug/
    path = path
      .replace(/^\/ver\/([^/?#]+?)-(?:episodio|episode|ep|cap|capitulo)-\d+\/?$/i, '/$1/')
      .replace(/^(\/[^/?#]+)\/\d{1,4}\/?$/, '$1/');

    if (!path.endsWith('/')) path += '/';
    parsed.pathname = path;
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch (_) {
    return abs;
  }
}

async function resolveSeriesContext(rawUrl) {
  const absUrl = api.abs(rawUrl, BASE_URL);
  const seriesUrl = normalizeAnimeSeriesUrl(absUrl, BASE_URL);
  const tryUrls = [seriesUrl, absUrl].filter((u, i, arr) => u && arr.indexOf(u) === i);
  let lastError = null;
  for (const targetUrl of tryUrls) {
    try {
      const htmlText = await api.text(targetUrl);
      const doc = new DOMParser().parseFromString(htmlText, 'text/html');
      return { seriesUrl: targetUrl, doc, htmlText };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError || new Error('No se pudo abrir la ficha');
}

function scoreCandidate(item) {
  let score = 0;
  if (item.type === 'hls' || item.type === 'mp4' || item.type === 'webm') score += 55;
  else if (item.type === 'embed') score += 35;
  else if (item.type === 'external') score += 10;

  if (/(?:desu|nozum|voe|lulustream|lulu|streamwish|vidhide|filemoon|mp4upload|yourupload|ok\.ru|okru|dood|ds2play|ds0|gupload|savefile|firestream|byse)/i.test(item.url)) {
    score += 20;
  }
  return score;
}

// ---------- Géneros y paginación detectados desde la propia web ----------

const GENRE_PATH = /^\/(?:genero|generos|genre|genres|categoria|categorias|category|tag|tags|etiqueta|etiquetas)\/([^/]+)\/?$/i;

function humanize(slug) {
  const s = decodeURIComponent(String(slug || '')).replace(/[-_+]+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function cleanGenreLabel(t) {
  return String(t || '')
    .replace(/\(\s*\d+\s*\)/g, '')
    .replace(/\s+\d+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Lee de una página todos los géneros: enlaces /genero/xxx, ?genero=xxx y <select name="genero">.
// El valor guardado es la RUTA real (así la app no tiene que adivinar cómo es la URL de cada género).
function discoverGenres(doc) {
  const out = new Map();
  const add = (path, label) => {
    const t = cleanGenreLabel(label);
    if (!t || t.length > 40 || /^(?:ver|ver todo|más|mas|todos|todo|inicio|home|g[eé]neros?|géneros|categor[ií]as?|tags?|etiquetas?|buscar)$/i.test(t)) return;
    const key = t.toLowerCase();
    if (!out.has(key)) out.set(key, { v: path, t });
  };

  doc.querySelectorAll('a[href]').forEach((a) => {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || href === '#' || /^(?:javascript|mailto|tel):/i.test(href)) return;
    let u;
    try {
      u = new URL(api.abs(href, BASE_URL));
    } catch (_) {
      return;
    }
    if (!sameHost(u.href, BASE_URL)) return;

    const m = u.pathname.match(GENRE_PATH);
    if (m && !/^page$/i.test(m[1]) && !/^\d+$/.test(m[1])) {
      add(u.pathname.replace(/\/*$/, '/'), a.textContent || humanize(m[1]));
      return;
    }
    for (const key of ['genero', 'genre', 'generos', 'categoria', 'tag']) {
      const val = u.searchParams.get(key);
      if (val) {
        add(`${u.pathname}?${key}=${encodeURIComponent(val)}`, a.textContent || humanize(val));
        return;
      }
    }
  });

  doc.querySelectorAll('select').forEach((sel) => {
    const name = sel.getAttribute('name') || sel.getAttribute('id') || '';
    if (!/gen|categ|tag/i.test(name)) return;
    const form = sel.closest('form');
    let action = '/directorio';
    try {
      action = new URL(api.abs((form && form.getAttribute('action')) || '/directorio', BASE_URL)).pathname;
    } catch (_) {}
    sel.querySelectorAll('option').forEach((o) => {
      const val = (o.getAttribute('value') || '').trim();
      if (!val || /^(?:all|todos|0|-1)$/i.test(val)) return;
      add(`${action}?${encodeURIComponent(name)}=${encodeURIComponent(val)}`, o.textContent || humanize(val));
    });
  });

  return Array.from(out.values())
    .sort((x, y) => x.t.localeCompare(y.t, 'es'))
    .slice(0, 120);
}

// Direcciones de la página 1 de un género. Si el valor ya es una ruta (/genero/ahegao/) se usa tal cual.
function genreBaseUrls(value) {
  const v = String(value || '').trim();
  if (!v) return [];
  if (v.startsWith('/') || /^https?:\/\//i.test(v)) return [api.abs(v, BASE_URL)];
  const slug = encodeURIComponent(v.replace(/^\/+|\/+$/g, ''));
  return [
    `/genero/${slug}/`,
    `/generos/${slug}/`,
    `/genre/${slug}/`,
    `/tag/${slug}/`,
    `/directorio?genero=${slug}`,
    `/directorio?genre=${slug}`
  ].map((p) => api.abs(p, BASE_URL));
}

// Direcciones posibles de la página p, mirando cómo enlaza la propia web su paginación
function pageUrlsFor(doc, curUrl, p) {
  const out = [];
  const push = (u) => {
    if (u && !out.includes(u)) out.push(u);
  };
  let cur;
  try {
    cur = new URL(curUrl);
  } catch (_) {
    return out;
  }
  const curPath = cur.pathname.replace(/\/+$/, '');

  doc.querySelectorAll('a[href]').forEach((a) => {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || href === '#') return;
    let u;
    try {
      u = new URL(api.abs(href, curUrl));
    } catch (_) {
      return;
    }
    if (!sameHost(u.href, curUrl)) return;

    // ?page=2  ?p=2  ?pagina=2
    for (const key of ['page', 'p', 'pagina', 'pg']) {
      const val = u.searchParams.get(key);
      if (val && /^\d+$/.test(val) && Number(val) >= 2) {
        const copy = new URL(u.href);
        copy.searchParams.set(key, String(p));
        push(copy.toString());
      }
    }
    // /page/2/
    if (/\/page\/\d+\/?$/i.test(u.pathname)) {
      const copy = new URL(u.href);
      copy.pathname = copy.pathname.replace(/\/page\/\d+\/?$/i, `/page/${p}/`);
      push(copy.toString());
    }
    // /genero/ahegao/2/
    const path = u.pathname.replace(/\/+$/, '');
    if (path.toLowerCase().startsWith(curPath.toLowerCase() + '/') && /^\/\d{1,4}$/.test(path.slice(curPath.length))) {
      const copy = new URL(u.href);
      copy.pathname = `${curPath}/${p}/`;
      copy.search = u.search;
      push(copy.toString());
    }
  });

  // Respaldo: formas habituales
  const sep = cur.search ? '&' : '?';
  push(`${cur.origin}${curPath}/${p}/${cur.search}`);
  push(`${cur.origin}${curPath}/page/${p}/${cur.search}`);
  push(`${cur.origin}${curPath}${cur.search}${sep}page=${p}`);
  push(`${cur.origin}${curPath}${cur.search}${sep}p=${p}`);
  return out;
}

// Carga la página p de un listado (p=1 es la URL base)
async function loadListing(baseUrl, p) {
  const first = await api.html(baseUrl);
  if (p <= 1) return parseList(first, baseUrl);
  const firstItems = parseList(first, baseUrl);
  const firstKey = firstItems.length ? firstItems[0].url : '';
  for (const u of pageUrlsFor(first, baseUrl, p).slice(0, 6)) {
    try {
      const doc = await api.html(u);
      const list = parseList(doc, u);
      // Si el sitio ignora el número de página devuelve la misma lista: se descarta
      if (list.length > 0 && list[0].url !== firstKey) return list;
    } catch (_) {}
  }
  return [];
}


/* ------------------------------------------------------------------ */
/*  Portadas reales + una sola tarjeta por anime (v5)                  */
/* ------------------------------------------------------------------ */
// En la portada del sitio, "Últimos episodios" trae tarjetas de EPISODIO (con un fotograma) y una tarjeta
// por cada episodio. Aquí se agrupan por serie, se muestra el episodio más reciente y la portada
// sale del catálogo o de la ficha de la serie, nunca del fotograma.
const NOT_SERIES_SLUG = /^(?:page|directorio|genero|generos|genre|tag|tags|buscar|search|hentai|anime|ver|ajax|letra|tipo)$/i;
const jkCover = new Map(); // serie -> portada real

function serieKey(u) {
  try { return seriesBaseOf(normalizeAnimeSeriesUrl(u, BASE_URL)).toLowerCase(); }
  catch (_) { return String(u || '').toLowerCase(); }
}

function episodeInfoOf(url) {
  try {
    const p = new URL(url).pathname;
    let m = p.match(/^\/ver\/([^/?#]+?)-(?:episodio|episode|ep|cap|capitulo)-(\d{1,4})\/?$/i);
    if (m) return { isEp: true, n: Number(m[2]) };
    m = p.match(/^\/([^/?#]+)\/(\d{1,4})\/?$/);
    if (m && !NOT_SERIES_SLUG.test(m[1])) return { isEp: true, n: Number(m[2]) };
  } catch (_) {}
  return { isEp: false, n: 0 };
}

async function coverFromSeries(seriesUrl) {
  const key = serieKey(seriesUrl);
  if (jkCover.has(key)) return jkCover.get(key);
  try {
    const doc = await api.html(seriesUrl);
    const og = pickAttr(doc, ['meta[property="og:image"]', 'meta[name="og:image"]'], 'content');
    let cover = og && !isBadCoverUrl(og) ? api.abs(og, seriesUrl) : '';
    if (!cover) {
      const box = doc.querySelector('.anime__details__pic, .poster, .cover, .anime__details, article, main') || doc.body;
      const bg = pickAttr(doc, ['.anime__details__pic'], 'data-setbg');
      cover = bg && !isBadCoverUrl(bg) ? api.abs(bg, seriesUrl) : (box ? extractCoverUrl(box, null, seriesUrl) : '');
    }
    if (cover) jkCover.set(key, cover);
    return cover;
  } catch (_) { return ''; }
}

async function fixListing(items) {
  if (!items || !items.length) return items || [];
  const groups = new Map();
  const out = [];
  // 1) portadas reales que ya traen las tarjetas de SERIE (no las de episodio)
  for (const it of items) {
    if (!episodeInfoOf(it.url).isEp && it.cover) {
      const k = serieKey(it.url);
      if (!jkCover.has(k)) jkCover.set(k, it.cover);
    }
  }
  // 2) agrupar por serie: una tarjeta por anime con su episodio más reciente
  for (const it of items) {
    const info = episodeInfoOf(it.url);
    const sUrl = normalizeAnimeSeriesUrl(it.url, BASE_URL);
    const key = serieKey(sUrl);
    const fromSub = String(it.sub || '').match(/(?:episodio|ep\.?|cap\.?)\s*(\d{1,4})/i);
    const n = info.n || (fromSub ? Number(fromSub[1]) : 0);
    const prev = groups.get(key);
    if (prev) {
      if (n > prev.n) { prev.n = n; prev.sub = prev.note = 'Episodio ' + n; }
      continue;
    }
    const g = Object.assign({}, it, { url: sUrl, cover: info.isEp ? '' : it.cover, n });
    if (info.isEp && n) { g.sub = 'Episodio ' + n; g.note = g.sub; }
    groups.set(key, g);
    out.push(g);
  }
  // 3) portada real: caché -> catálogo /directorio -> ficha de cada anime
  const apply = () => out.forEach((g) => { const c = jkCover.get(serieKey(g.url)); if (c) g.cover = c; });
  const missing = () => out.filter((g) => !jkCover.has(serieKey(g.url)));
  apply();
  if (missing().length) {
    for (const path of ['/directorio/', '/directorio/?page=2', '/hentai/']) {
      try {
        const lista = parseList(await api.html(api.abs(path, BASE_URL)), BASE_URL);
        for (const x of lista) {
          if (x.cover && !episodeInfoOf(x.url).isEp) {
            const k = serieKey(x.url);
            if (!jkCover.has(k)) jkCover.set(k, x.cover);
          }
        }
      } catch (_) {}
      apply();
      if (!missing().length) break;
    }
  }
  const pend = missing().slice(0, 24);
  for (let i = 0; i < pend.length; i += 4) {
    await Promise.all(pend.slice(i, i + 4).map(async (g) => {
      const c = await coverFromSeries(g.url);
      if (c) g.cover = c;
    }));
  }
  apply();
  out.forEach((g) => { delete g.n; });
  return out;
}

return {
  id: 'hentaijk',
  name: 'HentaiJK',
  version: 5,

  async getFilters() {
    let genreOptions = [];
    const pages = [BASE_URL + '/', BASE_URL + '/directorio', BASE_URL + '/directorio/'];
    const seen = new Set();
    for (const u of pages) {
      try {
        const doc = await api.html(u);
        for (const g of discoverGenres(doc)) {
          if (!seen.has(g.t.toLowerCase())) {
            seen.add(g.t.toLowerCase());
            genreOptions.push(g);
          }
        }
      } catch (_) {}
      if (genreOptions.length >= 10) break;
    }
    try {
      api.log(`hentaijk géneros detectados: ${genreOptions.length}`);
    } catch (_) {}

    // Si la web no deja ver sus géneros, se usa la lista de respaldo (la ruta se prueba al buscar)
    if (genreOptions.length < 3) genreOptions = FALLBACK_GENRES;

    return [
      {
        id: 'genre',
        label: 'Género',
        multi: false,
        options: genreOptions
      },
      {
        id: 'type',
        label: 'Tipo',
        multi: false,
        options: [
          { v: 'hentai', t: 'Hentai' },
          { v: 'sin-censura', t: 'Sin Censura' },
          { v: 'ovas', t: 'OVAs' },
          { v: 'peliculas', t: 'Películas' },
          { v: 'emision', t: 'En Emisión' }
        ]
      }
    ];
  },

  async home(page = 1) {
    const p = Math.max(1, Number(page || 1));
    const bases = [api.abs('/', BASE_URL), api.abs('/directorio/', BASE_URL), api.abs('/hentai/', BASE_URL)];
    for (const base of bases) {
      try {
        const list = await loadListing(base, p);
        if (list.length > 0) return await fixListing(list);
      } catch (_) {}
    }
    return [];
  },

  async search(query, page = 1, filters = {}) {
    const cleanQuery = (query || '').trim();
    const p = Math.max(1, Number(page || 1));
    const f = filters && typeof filters === 'object' ? filters : {};

    const first = (v) => (Array.isArray(v) ? v.filter(Boolean)[0] : v) || '';
    const genre = String(first(f.genre) || '');
    const type = String(first(f.type) || '');

    if (!cleanQuery && !genre && !type) {
      return await this.home(p);
    }

    const needle = cleanQuery.toLowerCase();
    const narrow = (list) => {
      if (!cleanQuery || !(genre || type)) return list;
      const filtered = list.filter((item) => String(item.title || '').toLowerCase().includes(needle));
      return filtered;
    };

    // 1) Género elegido (o tipo): se abre su listado y se sigue su paginación
    if (genre || type) {
      let bases = [];
      if (genre) bases = genreBaseUrls(genre);
      else {
        const slug = type.replace(/^\/+|\/+$/g, '');
        bases = [api.abs(`/${slug}/`, BASE_URL), api.abs(`/directorio?tipo=${encodeURIComponent(slug)}`, BASE_URL)];
      }
      for (const base of bases) {
        try {
          const list = await loadListing(base, p);
          if (list.length === 0) {
            if (p > 1) return []; // ya no hay más páginas
            continue;
          }
          return narrow(list);
        } catch (_) {}
      }
      return [];
    }

    // 2) Solo texto
    const q = encodeURIComponent(cleanQuery);
    const qSlug = encodeURIComponent(cleanQuery.replace(/\s+/g, '_'));
    const candidates = [`/buscar/${qSlug}/`, `/buscar/${q}/`, `/?s=${q}`, `/search/${q}/`, `/directorio?q=${q}`].map((x) =>
      api.abs(x, BASE_URL)
    );
    for (const base of candidates) {
      try {
        const list = await loadListing(base, p);
        if (list.length > 0) return list;
        if (p > 1) return [];
      } catch (_) {}
    }
    return [];
  },

  async details(url) {
    const { seriesUrl, doc, htmlText } = await resolveSeriesContext(url);
    const absUrl = seriesUrl;

    const title = pickText(doc, ['h1', '.entry-title', '.title', '.anime__details__title h3', 'header h1', 'main h1']);
    const coverRaw =
      pickAttr(doc, ['meta[property="og:image"]', '.poster img', '.cover img', '.anime__details__pic', 'article img'], 'content') ||
      pickAttr(doc, ['.poster img', '.cover img', 'article img', 'img'], 'src') ||
      pickAttr(doc, ['.anime__details__pic'], 'data-setbg');
    const cover =
      coverRaw && !isBadCoverUrl(coverRaw) ? api.abs(coverRaw, absUrl) : '';

    const description =
      pickText(doc, ['.synopsis', '.description', '.anime__details__text p', '.entry-content p', 'p']) ||
      pickAttr(doc, ['meta[name="description"]', 'meta[property="og:description"]'], 'content');

    const genres = Array.from(
      doc.querySelectorAll(
        'a[href*="/genero/"], a[href*="/generos/"], a[href*="/genre/"], a[href*="/categoria/"], .genres a, .tags a'
      )
    )
      .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const metaText = doc.body ? doc.body.textContent || '' : '';
    const yearMatch = metaText.match(/\b(19\d\d|20\d\d)\b/);
    const year = yearMatch ? Number(yearMatch[1]) : undefined;

    const episodes = await collectEpisodes(doc, htmlText, absUrl);

    return {
      url: absUrl,
      title,
      cover,
      description,
      genres: [...new Set(genres)],
      year,
      episodes
    };
  },

  async videos(episodeUrl, ctx) {
    const absUrl = api.abs(episodeUrl, BASE_URL);
    const html = await api.text(absUrl);
    const doc = await api.html(absUrl);

    const candidates = [];
    const seen = new Set();

    const add = (rawUrl, rawName = '', contextText = '', forceType = '') => {
      const full = cleanUrlCandidate(rawUrl, absUrl);
      if (!full || seen.has(full)) return;
      if (full.replace(/\/+$/, '') === absUrl.replace(/\/+$/, '')) return;

      const labelText = `${rawName || ''} ${contextText || ''}`.trim();
      const matchesServerName =
        /(?:desu|nozum|dood|lulustream|lulu|gupload|savefile|voe|firestream|byse|streamwish|vidhide|filemoon|mp4upload|yourupload|ok\.ru|1080p|720p|sub)/i.test(
          labelText
        );

      if (!isDirectVideoOrPlayerUrl(full) && !matchesServerName) return;
      if (isJunkUrl(full)) return;

      seen.add(full);
      const label = formatServerLabel(rawName, full, contextText, candidates.length);
      const type = forceType || detectSourceType(full, label);
      candidates.push({ label, url: full, type });
    };

    // 1. Iframes directos o con lazy-load
    doc.querySelectorAll('iframe').forEach((iframe) => {
      const src =
        iframe.getAttribute('src') ||
        iframe.getAttribute('data-src') ||
        iframe.getAttribute('data-lazy-src') ||
        iframe.getAttribute('data-url') ||
        '';
      const parentText =
        iframe.closest('[data-lang], [data-idioma], .tab-pane, .player-box, .servers, li, div')
          ?.textContent || '';
      const rawName =
        iframe.getAttribute('data-server') ||
        iframe.getAttribute('data-label') ||
        iframe.getAttribute('title') ||
        '';
      add(src, rawName, `${rawName} ${parentText}`, 'embed');
    });

    // 2. Etiquetas <video> y <source>
    doc.querySelectorAll('video, video source').forEach((el) => {
      const src = el.getAttribute('src') || el.getAttribute('data-src') || '';
      const parentText = el.closest('div')?.textContent || '';
      add(src, el.getAttribute('label') || 'Video', parentText);
    });

    // 3. Elementos interactivos / botones / pestañas / opciones de servidor con data-* o onclick
    const dataAttrs = [
      'data-src',
      'data-url',
      'data-embed',
      'data-player',
      'data-link',
      'data-video',
      'data-file',
      'data-iframe',
      'data-href',
      'data-server-url',
      'data-stream'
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

      const onclick = el.getAttribute('onclick') || '';
      if (onclick) {
        const urlMatch = onclick.match(/https?:\/\/[^\s"'<>`\\)]+/i);
        if (urlMatch) {
          add(urlMatch[0], el.textContent?.trim() || '', el.parentElement?.textContent || '');
        }
      }
    });

    // 4. Enlaces o botones que apunten a servidores conocidos en el DOM
    doc.querySelectorAll('a[href], button[data-href], [role="radio"], [role="button"], li').forEach((el) => {
      const href = el.getAttribute('href') || el.getAttribute('data-href') || '';
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (href) {
        try {
          const absHref = api.abs(href, absUrl);
          if (isDirectVideoOrPlayerUrl(absHref)) {
            add(absHref, text, el.parentElement?.textContent || '');
          }
        } catch (_) {}
      }
    });

    // 5. Arreglo/objeto de servidores en scripts tipo JK (var video = []; video[1] = '<iframe src="...">')
    const unescaped = html
      .replace(/\\\//g, '/')
      .replace(/\\u0026/g, '&')
      .replace(/&amp;/g, '&');

    const iframeStrRegex = /<iframe[^>]+src=["']([^"']+)["'][^>]*>/gi;
    let m;
    while ((m = iframeStrRegex.exec(unescaped)) !== null) {
      const idx = m.index;
      const snippet = unescaped.slice(Math.max(0, idx - 160), idx + 180);
      add(m[1], '', snippet, 'embed');
    }

    // 6. URLs de video/embed/servidores en scripts o HTML sin escapar
    const mediaRegex =
      /https?:\/\/[^\s"'<>`\\)]+(?:\.m3u8|\.mp4|\.mpd|\.webm|\/embed\/|\/e\/|\/player\/|\/v\/|\/stream\/|\/d\/|\/jkplayer|\/um|\/c1|desu|nozum|dood|ds2play|ds0|lulustream|lulu|gupload|savefile|voe|firestream|byse|streamwish|hglink|vidhide|filemoon|mp4upload|ok\.ru|okru|yourupload|streamtape|mixdrop|upstream|uqload)[^\s"'<>`\\)]*/gi;
    const matched = unescaped.match(mediaRegex) || [];
    for (const u of matched) {
      const idx = unescaped.indexOf(u);
      const snippet = idx >= 0 ? unescaped.slice(Math.max(0, idx - 180), idx + 180) : '';
      add(u, '', snippet);
    }

    // 7. Cadenas base64 que decodifiquen a URL válida de reproductor/video
    const b64Matches = unescaped.match(/["']([A-Za-z0-9+/=]{24,})["']/g) || [];
    for (const token of b64Matches) {
      const rawB64 = token.slice(1, -1);
      const idx = unescaped.indexOf(rawB64);
      const snippet = idx >= 0 ? unescaped.slice(Math.max(0, idx - 160), idx + 160) : '';
      add(rawB64, 'Servidor codificado', snippet);
    }

    const filtered = candidates
      .filter((c) => c && c.url && !isJunkUrl(c.url))
      .sort((a, b) => scoreCandidate(b) - scoreCandidate(a));

    return filtered;
  }
};

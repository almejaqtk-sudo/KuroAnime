const BASE_URL = 'https://www.veranime.ninja';
const HOME_URL = BASE_URL + '/';
const CATALOG_URL = BASE_URL + '/anime/';

function abs(raw, base = BASE_URL) {
  if (!raw) return '';
  const s = String(raw).trim().replace(/&amp;/g, '&').replace(/\\\//g, '/').replace(/\\u0026/g, '&');
  if (!s || /^(javascript:|data:|blob:|#)/i.test(s)) return '';
  try { return api.abs(s, base); } catch (_) { return ''; }
}
const txt = el => (el?.textContent || '').replace(/\s+/g, ' ').trim();
function attr(el, names) {
  for (const n of names) {
    const v = el?.getAttribute?.(n);
    if (v && String(v).trim()) return String(v).trim();
  }
  return '';
}
function first(root, selectors, attribute) {
  for (const s of selectors) {
    const el = root?.querySelector?.(s);
    const v = attribute ? el?.getAttribute(attribute) : txt(el);
    if (v) return String(v).trim();
  }
  return '';
}
function pageUrl(url, page) {
  const p = Math.max(1, Number(page || 1));
  try {
    const u = new URL(url, BASE_URL);
    if (p > 1) {
      if (/\/anime\/?$/i.test(u.pathname)) u.pathname = '/anime/page/' + p + '/';
      else if (/\/anime\/page\/\d+\/?$/i.test(u.pathname)) u.pathname = u.pathname.replace(/\/page\/\d+\/?$/i, '/page/' + p + '/');
      else u.searchParams.set('paged', String(p));
    }
    return u.href;
  } catch (_) { return url; }
}
function goodImage(raw) {
  if (!raw || /^data:/i.test(raw)) return false;
  return !/(?:placeholder|blank|loading|no[-_]?image|logo|avatar|pixel)/i.test(String(raw));
}
function imageOf(card, base) {
  const img = card?.querySelector?.('img');
  const raw = attr(img, ['data-src', 'data-lazy-src', 'data-original', 'data-thumb', 'src']) ||
    attr(card?.querySelector?.('[data-bg], [data-background]'), ['data-bg', 'data-background']);
  return goodImage(raw) ? abs(raw, base) : '';
}
function isOwn(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') === new URL(BASE_URL).hostname.replace(/^www\./, ''); }
  catch (_) { return false; }
}
function pathOf(url) { try { return new URL(url).pathname; } catch (_) { return ''; } }
function isAnimeUrl(url) {
  if (!isOwn(url)) return false;
  const p = pathOf(url);
  return /^\/(?:anime|serie|series|pelicula|peliculas|movie|movies)\/[^/]+\/?$/i.test(p) ||
    /^\/[^/]+\/?$/i.test(p) && !/^\/(?:anime|ver|episodios?|genero|categoria|tag|page|wp-|feed|contacto|buscar|search)\b/i.test(p);
}
function isEpisodeUrl(url) {
  if (!isOwn(url)) return false;
  return /^\/(?:ver|episodio|episodios|episode|capitulo|capitulos)\/[^/]+/i.test(pathOf(url)) ||
    /\/(?:ver|episodio|episode|capitulo)[-_]/i.test(pathOf(url));
}
function titleFrom(card, link) {
  const img = card?.querySelector?.('img');
  return (
    first(card, ['h1','h2','h3','h4','.title','.entry-title','.anime-title','.name']) ||
    attr(link, ['title','aria-label']) || attr(img, ['alt','title']) || txt(link)
  ).replace(/\s+/g, ' ').trim();
}
function parseAnimeCards(doc, base) {
  let cards = Array.from(doc.querySelectorAll(
    'article, .anime-item, .item, .poster, .anime-card, .film, .serie, .movie, .list-item, .entry'
  ));
  if (!cards.length) cards = Array.from(doc.querySelectorAll('a[href]')).filter(a => isAnimeUrl(abs(a.getAttribute('href'), base)));
  const out = [], seen = new Set();
  for (const card of cards) {
    const links = Array.from(card.querySelectorAll?.('a[href]') || []);
    if (card.matches?.('a[href]')) links.unshift(card);
    const link = links.find(a => isAnimeUrl(abs(a.getAttribute('href'), base)));
    if (!link) continue;
    const url = abs(link.getAttribute('href'), base).split('#')[0];
    if (!url || seen.has(url)) continue;
    const title = titleFrom(card, link);
    if (!title || title.length < 2) continue;
    const cover = imageOf(card, base) || attr(card.querySelector?.('img'), ['src']);
    const meta = txt(card.querySelector?.('.year, .type, .status, .meta, .quality, .badge'));
    seen.add(url);
    out.push({ title, url, cover, sub: meta && meta !== title ? meta : '' });
  }
  // Respaldo para temas que no usan tarjetas semánticas.
  if (!out.length) {
    for (const a of doc.querySelectorAll('a[href]')) {
      const url = abs(a.getAttribute('href'), base);
      if (!isAnimeUrl(url) || seen.has(url)) continue;
      const card = a.closest('article, li, .item, .poster, div') || a.parentElement;
      const title = titleFrom(card, a);
      if (!title || title.length < 2) continue;
      seen.add(url);
      out.push({ title, url, cover: imageOf(card, base), sub: '' });
    }
  }
  return out;
}
function parseGenres(doc, base) {
  const map = new Map();
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = abs(a.getAttribute('href'), base), label = txt(a);
    if (!href || !label || label.length > 50 || !isOwn(href)) continue;
    const p = pathOf(href);
    if (/\/(?:genero|generos|genre|genres|categoria|category|tag)\//i.test(p) ||
        /[?&](?:genre|genero|cat|categoria)=/i.test(href)) {
      if (!map.has(href)) map.set(href, { v: href, t: label });
    }
  }
  return Array.from(map.values());
}
function parseEpisodes(doc, base) {
  // Solo la lista de la serie (DooPlay), nunca "últimos episodios" ni la barra lateral.
  let links = Array.from(doc.querySelectorAll('#seasons ul.episodios li a[href], #serie_contenido ul.episodios li a[href], ul.episodios li a[href]'));
  if (!links.length) {
    // Respaldo: solo enlaces cuya dirección empieza con el nombre de este anime.
    const slug = pathOf(base).split('/').filter(Boolean).pop() || '';
    links = Array.from(doc.querySelectorAll('a[href]')).filter(a => {
      const last = pathOf(abs(a.getAttribute('href'), base)).split('/').filter(Boolean).pop() || '';
      return slug && last.startsWith(slug + '-') && /^(?:(?:cap|capitulo|episodio|ova)-?\d+|\d+x\d+|\d+)$/i.test(last.slice(slug.length + 1));
    });
  }
  const found = [], seen = new Set();
  for (const a of links) {
    const url = abs(a.getAttribute('href'), base);
    if (!url || !isEpisodeUrl(url) || seen.has(url)) continue;
    seen.add(url);
    const li = a.closest('li');
    const pos = txt(li && li.querySelector('.numerando')).match(/(\d+)\s*-\s*(\d+(?:\.\d+)?)/);
    const last = url.replace(/\/+$/, '').split('/').pop();
    const alt = last.match(/(\d+)x(\d+)$/i);
    const season = pos ? Number(pos[1]) : alt ? Number(alt[1]) : 1;
    const ep = pos ? Number(pos[2]) : alt ? Number(alt[2]) : Number((last.match(/(\d+)$/) || [])[1] || found.length + 1);
    found.push({ season, ep, url });
  }
  found.sort((a, b) => a.season - b.season || a.ep - b.ep);
  const many = new Set(found.map(e => e.season)).size > 1;
  // Con varias temporadas la numeración es corrida, para que no se repitan números.
  return found.map((e, i) => ({
    number: many ? i + 1 : e.ep,
    title: many ? 'T' + e.season + ' · Episodio ' + e.ep : 'Episodio ' + e.ep,
    url: e.url
  }));
}
function serverList(doc, base) {
  const out = [], seen = new Set();
  const add = (raw, label) => {
    if (typeof raw !== 'string') return false;
    const value = raw.trim();
    // Descarta IDs de botones, marcadores y configuraciones que no son URLs.
    if (!/^(?:https?:\/\/|\/|\.\.?\/)/i.test(value) &&
        !/^[^\s<>"'{}[\]]+\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(value)) return false;
    if (/[<>"'{}\s]/.test(value)) return false;
    const url = abs(value, base);
    if (!/^https?:\/\//i.test(url)) return false;
    let u;
    try { u = new URL(url); } catch (_) { return false; }
    const key = url.split('#')[0];
    if (key === base.split('#')[0] || u.username || u.password) return false;
    if (/\.(?:jpe?g|png|gif|webp|svg|ico|css|js|woff2?|vtt|srt)$/i.test(u.pathname)) return false;
    if (/(?:doubleclick|googlesyndication|adservice|popads)/i.test(u.hostname) ||
        /\/(?:ads?|banner|placeholder|blank)(?:[./_-]|$)/i.test(u.pathname)) return false;
    const type = /\.m3u8$/i.test(u.pathname) ? 'hls' : /\.mp4$/i.test(u.pathname) ? 'mp4' :
      /\.mpd$/i.test(u.pathname) ? 'dash' : 'embed';
    if (type === 'embed' && isOwn(url) && (isEpisodeUrl(url) || isAnimeUrl(url)) &&
        !/\/(?:embed|player|reproductor)(?:\/|-|$)/i.test(u.pathname)) return false;
    if (seen.has(key)) return true;
    seen.add(key);
    out.push({ label: label || u.hostname.replace(/^www\./, ''), url, type, referer: BASE_URL + '/' });
    return true;
  };
  const lazy = ['data-lazy-src','data-src','data-original-src','data-iframe','data-embed','data-player','data-video','data-url'];
  doc.querySelectorAll('iframe, video, video source, [data-iframe], [data-embed], [data-player], [data-video], [data-url]').forEach(el => {
    const media = el.matches('iframe, video, video source');
    const names = media ? [...lazy, 'src'] : lazy.slice(3);
    const label = attr(el, ['data-server','data-name','data-label','title','aria-label']) || (media ? '' : txt(el).slice(0, 48));
    for (const name of names) {
      const value = el.getAttribute(name);
      if (add(value, label)) break;
      // Algunos botones contienen el iframe entero, no solo el enlace.
      if (value && /^\s*<iframe\b/i.test(value)) {
        const frame = new DOMParser().parseFromString(value, 'text/html').querySelector('iframe');
        if (frame && [...lazy, 'src'].some(key => add(frame.getAttribute(key), label))) break;
      }
    }
  });
  // Lee los enlaces publicados en scripts sin ejecutar el JavaScript del sitio.
  const raw = Array.from(doc.querySelectorAll('script:not([src])'))
    .map(el => el.textContent || '').join('\n')
    .replace(/\\\//g, '/').replace(/&amp;/gi, '&').replace(/\\u0026/gi, '&')
    .replace(/\\u002f/gi, '/').replace(/\\u003a/gi, ':');
  const fields = /\b(?:file|src|source|url|embed(?:_url)?|iframe|player(?:_url)?|link)["']?\s*[:=]\s*["']([^"'\\\s<>]+)["']/gi;
  let m;
  while ((m = fields.exec(raw))) {
    const value = m[1];
    if (/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(value) ||
        /^(?:https?:)?\/\//i.test(value) || /\/(?:embed|player|reproductor)(?:\/|-|$)/i.test(value)) add(value, '');
  }
  const direct = /["']((?:https?:\/\/|\/\/|\/|\.\.?\/)[^"'\\\s<>]*?\.(?:m3u8|mp4|mpd)(?:[?#][^"'\\\s<>]*)?)["']/gi;
  while ((m = direct.exec(raw))) add(m[1], '');
  return out;
}

// Temas DooPlay: los servidores NO vienen en el HTML, se piden uno por uno al sitio.
async function dooplayServers(doc, pageHref) {
  const origin = new URL(pageHref).origin;
  const options = Array.from(doc.querySelectorAll('.dooplay_player_option, li[data-post][data-nume]'))
    .filter(el => el.getAttribute('data-nume') !== 'trailer');
  const out = [], seen = new Set();
  const add = (url, label) => {
    if (!/^https?:\/\//i.test(url) || seen.has(url)) return;
    seen.add(url);
    const type = /\.m3u8(\?|#|$)/i.test(url) ? 'hls' : /\.mp4(\?|#|$)/i.test(url) ? 'mp4' : 'embed';
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (_) {}
    out.push({ label: label || host, url, type, referer: origin + '/' });
  };

  for (const el of options) {
    const post = el.getAttribute('data-post');
    const nume = el.getAttribute('data-nume');
    const kind = el.getAttribute('data-type') || 'tv';
    const label = txt(el.querySelector('.title')) || 'Opción ' + nume;
    let answer = '';
    try {
      answer = await api.text(origin + '/wp-admin/admin-ajax.php', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: pageHref
        },
        body: 'action=doo_player_ajax&post=' + encodeURIComponent(post) +
          '&nume=' + encodeURIComponent(nume) + '&type=' + encodeURIComponent(kind)
      });
    } catch (e) { api.log('VerAnime ajax: ' + ((e && e.message) || e)); }
    let data = null;
    try { data = JSON.parse(answer); } catch (_) {}
    if (!data || !data.embed_url) {
      try {
        answer = await api.text(origin + '/wp-json/dooplayer/v2/' + post + '/' + kind + '/' + nume,
          { headers: { Referer: pageHref } });
        data = JSON.parse(answer);
      } catch (e) { api.log('VerAnime API: ' + ((e && e.message) || e)); }
    }
    if (!data || !data.embed_url) continue;

    // embed_url puede ser un enlace o un <iframe> completo
    const raw = String(data.embed_url);
    const src = (raw.match(/<iframe[^>]+src=["']([^"']+)["']/i) || [])[1] || raw;
    let url = abs(src, pageHref);
    if (!url) continue;
    const source = new URL(url).searchParams.get('source');
    if (isOwn(url) && source) url = abs(source, pageHref);

    // Algunas opciones abren una página con varios servidores: go_to_player('...')
    let found = 0;
    if (!/\.(m3u8|mp4)(\?|#|$)/i.test(url)) {
      try {
        const page = await api.text(url, { headers: { Referer: pageHref } });
        const re = /go_to_player(?:Vast)?\(\s*['"]([^'"]+)['"][\s\S]*?<span>([^<]*)<\/span>/gi;
        let m;
        while ((m = re.exec(String(page)))) {
          add(abs(m[1], url), label + ' · ' + m[2].trim());
          found++;
        }
      } catch (e) { api.log('VerAnime embed: ' + ((e && e.message) || e)); }
    }
    if (!found) add(url, label);
  }
  api.log('VerAnime: ' + options.length + ' opciones, ' + out.length + ' servidores');
  return out;
}

let _filtersCache = null;
return {
  id: 'veranime',
  name: 'VerAnime Ninja',
  version: 4,
  baseUrl: BASE_URL,

  async getFilters() {
    if (_filtersCache) return _filtersCache;
    const urls = [CATALOG_URL, HOME_URL];
    const map = new Map();
    for (const url of urls) {
      try {
        const doc = await api.html(url);
        parseGenres(doc, url).forEach(x => { if (!map.has(x.v)) map.set(x.v, x); });
      } catch (e) { api.log('VerAnime filtros: ' + ((e && e.message) || e)); }
    }
    _filtersCache = map.size ? [{ id: 'genre', label: 'Género', multi: false, options: Array.from(map.values()) }] : [];
    return _filtersCache;
  },

  async home(page = 1) {
    const url = pageUrl(CATALOG_URL, page);
    const doc = await api.html(url);
    let items = parseAnimeCards(doc, url);
    if (!items.length && Number(page) === 1) {
      const home = await api.html(HOME_URL);
      items = parseAnimeCards(home, HOME_URL);
    }
    return items;
  },

  async search(query, page = 1, filters = {}) {
    const q = String(query || '').trim();
    const f = filters || {};
    const genre0 = f.genre;
    const genre = Array.isArray(genre0) ? genre0[0] : genre0;
    let url;
    if (genre) {
      const raw = String(genre);
      if (/^https?:\/\//i.test(raw)) url = raw;
      else {
        const slug = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-');
        url = BASE_URL + '/genero/' + slug + '/';
      }
    } else {
      const u = new URL(CATALOG_URL);
      if (q) u.searchParams.set('s', q);
      if (Number(page) > 1) u.searchParams.set('paged', String(page));
      url = u.href;
    }
    url = pageUrl(url, page);
    let doc = await api.html(url);
    let items = parseAnimeCards(doc, url);
    if (!items.length && q) {
      const u = new URL(HOME_URL);
      u.searchParams.set('s', q);
      doc = await api.html(u.href);
      items = parseAnimeCards(doc, u.href);
    }
    return items;
  },

  async details(url) {
    const target = abs(url, BASE_URL);
    const html = await api.text(target);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const title = first(doc, ['meta[property="og:title"]'], 'content') ||
      first(doc, ['h1', '.anime-title', '.entry-title', 'h2']);
    const coverRaw = first(doc, ['meta[property="og:image"]', 'meta[name="twitter:image"]'], 'content') ||
      attr(doc.querySelector('.poster img, .cover img, article img, main img, img'), ['data-src','data-original','src']);
    const description = first(doc, ['meta[property="og:description"]', 'meta[name="description"]'], 'content') ||
      first(doc, ['.synopsis', '.description', '.entry-content', '.summary']);
    const info = doc.querySelector('.anime-info, .anime-details, .info, .entry-content, main, article') || doc.body;
    const genres = Array.from(info.querySelectorAll('a[href]')).filter(a =>
      /\/(?:genero|generos|genre|genres|categoria|category|tag)\//i.test(a.getAttribute('href') || '') ||
      /[?&](?:genre|genero|cat|categoria)=/i.test(a.getAttribute('href') || '')
    ).map(txt).filter(Boolean);
    const episodes = parseEpisodes(doc, target);
    return {
      title: title || 'VerAnime Ninja',
      cover: goodImage(coverRaw) ? abs(coverRaw, target) : '',
      description,
      genres: [...new Set(genres)],
      episodes
    };
  },

  async videos(episodeUrl, _episode, detailUrl) {
    const target = abs(episodeUrl, BASE_URL);
    if (!target || !isOwn(target)) throw new Error('VerAnime Ninja: URL de episodio inválida.');
    const ref = abs(detailUrl, BASE_URL);
    const html = await api.text(target, { headers: { Referer: ref && isOwn(ref) ? ref : HOME_URL } });
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    let servers = await dooplayServers(doc, target);
    if (!servers.length) servers = serverList(doc, target);
    api.log('VerAnime Ninja: ' + (servers.length ? servers.length + ' servidores detectados' :
      'no se encontraron enlaces reproducibles en el HTML del episodio'));
    return servers;
  }
};

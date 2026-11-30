// AnimeOnline Ninja — módulo estilo AnimeHub para KuroAnime
// v2: dominio actual (ww3), selectores del tema DooPlay, paginación correcta, géneros reales,
// servidores vía /wp-json/dooplayer y expansión del MultiServer (saidochesto).
// Nota: el sitio está detrás de Cloudflare; la app necesita el parche de Cloudflare (MotorHub.kt + Cloudflare.kt).
const MIRRORS = ['https://ww3.animeonline.ninja', 'https://ww4.animeonline.ninja', 'https://animeonline.ninja'];
let BASE_URL = MIRRORS[0];

const GENRES = [
  ['accion','Acción'],['artes-marciales','Artes marciales'],['aventura','Aventura'],['belica','Bélica'],
  ['ciencia-ficcion','Ciencia ficción'],['comedia','Comedia'],['deporte','Deporte'],['detective','Detective'],
  ['drama','Drama'],['ecchi','Ecchi'],['escolar','Escolar'],['fantasia','Fantasía'],['gore','Gore'],
  ['harem','Harem'],['isekai','Isekai'],['josei','Josei'],['magia','Magia'],['mecha','Mecha'],
  ['misterio','Misterio'],['musica','Música'],['parodia','Parodia'],['romance','Romance'],['samurai','Samurai'],
  ['seinen','Seinen'],['shojo','Shojo'],['shonen','Shonen'],['shoujo-ai','Shoujo ai'],
  ['slice-of-life','Slice of Life'],['sobrenatural','Sobrenatural'],['super-poderes','Super Poderes'],
  ['suspense','Suspense'],['terror','Terror'],['vampiros','Vampiros'],['viaje-en-el-tiempo','Viaje en el tiempo'],
  ['videojuego','Videojuego'],['yaoi','Yaoi'],['yuri','Yuri'],['zombies','Zombies'],
  ['sin-censura','Sin Censura'],['en-emision-1','En emisión'],['blu-ray-dvd-2','Blu-Ray/DVD'],
  ['proximamente','Próximamente'],['live-action','Live Action'],['audio-latino','Audio Latino'],
  ['anime-castellano','Audio Castellano']
].map(([v, t]) => ({ v, t }));
const LISTS = [
  { v: 'tendencias', t: 'Popular en la web' }, { v: 'ratings', t: 'Mejor valorados' }, { v: 'pelicula', t: 'Películas' }
];
const YEARS = [];
for (let y = new Date().getFullYear(); y >= 1980; y--) YEARS.push({ v: String(y), t: String(y) });
const FILTERS = [
  { id: 'genre', label: 'Categoría / Género', multi: false, options: GENRES },
  { id: 'list', label: 'Listas', multi: false, options: LISTS },
  { id: 'year', label: 'Año', multi: false, options: YEARS }
];

const BAD = /(javascript:|data:|blob:|\/cdn-cgi\/|doubleclick|googlesyndication|googletagmanager|analytics|facebook|twitter|disqus|\.css(?:\?|$)|\.js(?:\?|$)|\.woff|\.svg|\.png(?:\?|$)|\.jpe?g(?:\?|$)|\.gif(?:\?|$)|\.webp(?:\?|$)|\.ico(?:\?|$))/i;

// ---------- utilidades ----------
function abs(u, base = BASE_URL) {
  try { return api.abs(String(u || '').trim(), base); } catch (_) { try { return new URL(u, base).href; } catch (__) { return ''; } }
}
function txt(el) { return (el?.textContent || '').replace(/\s+/g, ' ').trim(); }
function attr(el, names) { for (const n of names) { const v = el?.getAttribute?.(n); if (v && v.trim()) return v.trim(); } return ''; }
function first(doc, selectors) { for (const s of selectors) { const e = doc.querySelector(s); if (txt(e)) return txt(e); } return ''; }
function imgSrc(img, base) {
  if (!img) return '';
  const cands = [
    attr(img, ['data-src']), attr(img, ['data-lazy-src']), attr(img, ['data-wpfc-original-src']), attr(img, ['data-original']),
    (img.getAttribute('data-srcset') || img.getAttribute('data-lazy-srcset') || '').split(/\s+/)[0],
    (img.getAttribute('srcset') || '').split(/\s+/)[0], attr(img, ['src'])
  ];
  const raw = cands.find(c => c && !/^data:/i.test(c));
  return raw ? abs(raw, base) : '';
}
function cleanTitle(s) {
  return String(s || '').replace(/^\s*(ver|ver online)\s+/i, '').replace(/\s+(online|cap\.?\s*\d+|episodio\s*\d+).*$/i, '').replace(/\s+/g, ' ').trim();
}
function onSite(u) { try { return new URL(u).hostname.endsWith('animeonline.ninja'); } catch (_) { return false; } }
// Siempre se usa el espejo que respondió (las URLs guardadas pueden ser de otro subdominio)
function rebase(u) {
  try { const x = new URL(u, BASE_URL); if (x.hostname.endsWith('animeonline.ninja')) return BASE_URL + x.pathname + x.search; return x.href; } catch (_) { return u; }
}

// Descarga HTML resolviendo el "One moment, please" (wsidchk) que a veces pone el sitio
async function getText(url, opt) {
  let t = await api.text(url, opt);
  if (/One moment, please/i.test(t) && /wsidchk/i.test(t)) {
    const west = (t.match(/west=([^,;]+)/) || [])[1], east = (t.match(/east=([^,;]+)/) || [])[1];
    const action = (t.match(/id=["']wsidchk-form["'][^>]*action=["']([^"']+)/i) || t.match(/action=["']([^"']+)["'][^>]*id=["']wsidchk-form/i) || [])[1];
    const safe = s => /^[\s\d+\-*/().]+$/.test(String(s || ''));
    if (west && east && action && safe(west) && safe(east)) {
      const val = Function('return (' + west + ')+(' + east + ')')();
      const u = new URL(url);
      t = await api.text(u.origin + action + (action.includes('?') ? '&' : '?') + 'wsidchk=' + val, opt);
    }
  }
  return t;
}
async function getDoc(url, opt) { return new DOMParser().parseFromString(await getText(url, opt), 'text/html'); }

// Busca el espejo que funciona (una sola vez por sesión)
let mirrorChecked = false;
async function html(path) {
  if (/^https?:/i.test(path) && onSite(path)) { const x = new URL(path); path = x.pathname + x.search; }
  if (!mirrorChecked) {
    let lastErr = null;
    for (const m of MIRRORS) {
      try { const d = await getDoc(m + path); BASE_URL = m; mirrorChecked = true; return d; }
      catch (e) { lastErr = e; if (e && e.status) { BASE_URL = m; mirrorChecked = true; throw e; } }
    }
    throw lastErr || new Error('No se pudo conectar con AnimeOnline Ninja');
  }
  return getDoc(/^https?:/i.test(path) ? rebase(path) : BASE_URL + path);
}

// ---------- listados (tema DooPlay) ----------
function parseCards(doc) {
  const out = [], seen = new Set();
  const push = (url, title, cover, sub = '') => {
    url = abs(url);
    if (!url || seen.has(url) || !/\/(online|pelicula|anime)\/[^/]+/i.test(url) || /\/(tag|genero|page)\//i.test(url)) return;
    title = cleanTitle(title);
    if (!title || title.length < 2) return;
    seen.add(url); out.push({ title, url, cover, sub });
  };
  // Grillas: article.item (tvshows / movies)
  for (const art of Array.from(doc.querySelectorAll('article.item, article.w_item_a, div.items article'))) {
    const a = art.querySelector('div.poster a[href], div.data h3 a[href], a[href]');
    const img = art.querySelector('div.poster img, img');
    const title = first(art, ['div.data h3', 'h3', 'h2', '.title']) || attr(img, ['alt', 'title']);
    const sub = /movies|pelicula/i.test(art.className) ? 'Película' : '';
    push(attr(a, ['href']), title, imgSrc(img), sub);
  }
  // Resultados de búsqueda: div.result-item
  for (const it of Array.from(doc.querySelectorAll('div.result-item'))) {
    const a = it.querySelector('div.details div.title a[href], div.image a[href]');
    const img = it.querySelector('div.image img, img');
    push(attr(a, ['href']), txt(it.querySelector('div.details div.title')) || attr(img, ['alt']), imgSrc(img));
  }
  if (out.length) return out;
  // Respaldo genérico
  for (const a of Array.from(doc.querySelectorAll('a[href*="/online/"], a[href*="/pelicula/"]'))) {
    const card = a.closest('article, li, .item, [class*="item"]') || a;
    const img = card.querySelector('img');
    push(attr(a, ['href']), first(card, ['h3', 'h2', 'h4', '.title']) || attr(a, ['title']) || attr(img, ['alt']) || txt(a), imgSrc(img));
  }
  return out;
}
async function list(path1, pathN, page) {
  const d = await html(page <= 1 ? path1 : pathN);
  return parseCards(d);
}
async function listOrEmpty(path1, pathN, page) {
  try { return await list(path1, pathN, page); }
  catch (e) { if (page <= 1) throw e; return []; } // página inexistente = fin de la lista
}

// ---------- servidores ----------
function serverLabel(url, hint = '') {
  const s = (url + ' ' + hint).toLowerCase();
  if (/saidochesto|multiserver/.test(s)) return 'MultiServer';
  if (/filemoon|moonplayer|files\.im/.test(s)) return 'Filemoon';
  if (/dood|d0000|ds2play|ds2video/.test(s)) return 'Doodstream';
  if (/streamtape|strtape|stape|shavetape/.test(s)) return 'Streamtape';
  if (/vidhide|streamhide|guccihide|smoothpre|dhtpre|peytonepre|earnvids|ryderjet|filelions/.test(s)) return 'VidHide';
  if (/streamwish|wishembed|strwish|swhoi|swdyu|iplayerhls|wish/.test(s)) return 'StreamWish';
  if (/mp4upload/.test(s)) return 'Mp4upload';
  if (/mixdrop/.test(s)) return 'Mixdrop';
  if (/uqload/.test(s)) return 'Uqload';
  if (/wolfstream/.test(s)) return 'WolfStream';
  if (/voe/.test(s)) return 'VOE';
  if (/yourupload/.test(s)) return 'YourUpload';
  if (/ok\.ru/.test(s)) return 'Okru';
  if (/netu|hqq/.test(s)) return 'Netu';
  if (hint && hint.length < 30) return hint;
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return 'Servidor'; }
}
function langOf(s) {
  const l = String(s || '').toUpperCase();
  if (/LAT/.test(l)) return 'LAT';
  if (/\bES\b|CAST|ESP/.test(l)) return 'ES';
  if (/SUB|JAP|VOSE/.test(l)) return 'SUB';
  return '';
}
function videoType(u) { return /\.m3u8(?:\?|$)/i.test(u) ? 'hls' : /\.mp4(?:\?|$)/i.test(u) ? 'mp4' : 'embed'; }
function cleanUrl(raw, base) {
  let s = String(raw || '').trim().replace(/\\\//g, '/').replace(/&amp;/g, '&').replace(/\\u0026/g, '&');
  if (/^[A-Za-z0-9+/=]{32,}$/.test(s) && s.length % 4 === 0) { try { const d = atob(s); if (/^https?:\/\//i.test(d)) s = d; } catch (_) {} }
  if (s.startsWith('//')) s = 'https:' + s;
  const u = abs(s, base);
  return /^https?:\/\//i.test(u) && !BAD.test(u) ? u : '';
}
// URL del reproductor de una opción de DooPlay (varias APIs según versión del tema)
async function playerEmbed(post, type, nume, referer) {
  const h = { Referer: referer, 'X-Requested-With': 'XMLHttpRequest' };
  const pick = t => {
    try { const j = JSON.parse(t); return j.embed_url || j.url || ''; } catch (_) {}
    const m = String(t).match(/"embed_url"\s*:\s*"([^"]+)"/); return m ? m[1].replace(/\\\//g, '/') : '';
  };
  const tries = [
    () => api.text(`${BASE_URL}/wp-json/dooplayer/v1/post/${post}?type=${type}&source=${nume}`, { headers: h }),
    () => api.text(`${BASE_URL}/wp-json/dooplayer/v2/${post}/${type}/${nume}`, { headers: h }),
    () => api.text(`${BASE_URL}/wp-admin/admin-ajax.php`, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, h),
      body: `action=doo_player_ajax&post=${encodeURIComponent(post)}&nume=${encodeURIComponent(nume)}&type=${encodeURIComponent(type)}`
    })
  ];
  for (const t of tries) {
    try {
      let e = pick(await t());
      if (!e) continue;
      // A veces devuelve un <iframe src="..."> en lugar de la URL
      const m = e.match(/src=["']([^"']+)["']/i); if (m) e = m[1];
      return e;
    } catch (_) {}
  }
  return '';
}
// MultiServer (saidochesto): lista de servidores por idioma en div.ODDIV div.OD_XX > li[onclick="go_to_player('URL')"]
async function expandMulti(url, referer) {
  const out = [];
  try {
    const d = await getDoc(url, { headers: { Referer: referer } });
    for (const li of Array.from(d.querySelectorAll('div.ODDIV li[onclick], li[onclick*="go_to_player"], [onclick*="go_to_player"]'))) {
      const oc = attr(li, ['onclick']);
      const m = oc.match(/\(\s*['"]([^'"]+)['"]/);
      if (!m) continue;
      const wrap = li.closest('[class*="OD_"]');
      const cls = wrap ? String(wrap.className) : '';
      const lang = (cls.match(/OD_([A-Z]+)/) || [])[1] || '';
      out.push({ url: m[1], hint: txt(li).slice(0, 25), lang });
    }
  } catch (e) { api.log('[AnimeOnline] MultiServer falló: ' + (e && e.message)); }
  return out;
}

return {
  id: 'animeonline_ninja',
  name: 'AnimeOnline Ninja',
  version: 3,
  baseUrl: MIRRORS[0],
  filters: FILTERS,

  // Catálogo: lo más popular
  async home(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    const r = await listOrEmpty('/tendencias/', `/tendencias/page/${p}/`, p);
    if (r.length || p > 1) return r;
    return listOrEmpty('/online/', '/online/', 1);
  },

  // Pantalla principal: animes en emisión
  async latest(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    return listOrEmpty('/genero/en-emision-1/', `/genero/en-emision-1/page/${p}/`, p);
  },

  async search(query = '', page = 1, filters = {}) {
    const q = String(query || '').trim();
    const p = Math.max(1, Number(page) || 1);
    const one = v => (Array.isArray(v) ? v[0] : v) || '';
    const g = one(filters.genre), l = one(filters.list), y = one(filters.year);
    if (q) {
      const e = encodeURIComponent(q);
      return listOrEmpty(`/?s=${e}`, `/page/${p}/?s=${e}`, p);
    }
    if (g) { const s = encodeURIComponent(g); return listOrEmpty(`/genero/${s}/`, `/genero/${s}/page/${p}/`, p); }
    if (l) { const s = encodeURIComponent(l); return listOrEmpty(`/${s}/`, `/${s}/page/${p}/`, p); }
    if (y) { const s = encodeURIComponent(y); return listOrEmpty(`/release/${s}/`, `/release/${s}/page/${p}/`, p); }
    return this.home(p);
  },

  async details(url) {
    let doc = await html(url);
    let pageUrl = rebase(abs(url));
    // Si es la página de un episodio, ir a la ficha del anime
    const menu = doc.querySelector('div.pag_episodes div.item a[href] i.icon-bars, div.pag_episodes div.item a[href] i.fa-bars');
    if (menu) { const a = menu.closest('a'); if (a) { pageUrl = rebase(abs(attr(a, ['href']))); doc = await html(pageUrl); } }

    const sheader = doc.querySelector('div.sheader') || doc;
    const title = first(sheader, ['div.data h1', 'h1']) || first(doc, ['h1']) || 'AnimeOnline Ninja';
    const cover = imgSrc(sheader.querySelector('div.poster img')) || attr(doc.querySelector('meta[property="og:image"]'), ['content']);
    const description = Array.from(doc.querySelectorAll('div#info div.wp-content p')).map(txt).filter(Boolean).join('\n') ||
      first(doc, ['div#info p', 'div.wp-content p', '.sinopsis']);
    const genres = Array.from(sheader.querySelectorAll('div.sgeneros a')).map(txt).filter(Boolean);
    const date = first(sheader, ['span.date', '.extra .date']);
    const ym = date.match(/\b(19\d{2}|20\d{2})\b/);

    // Temporadas: div#seasons > div (span.se-t = número), episodios ul.episodios > li
    const seasons = Array.from(doc.querySelectorAll('div#seasons > div'));
    const episodes = [];
    const multi = seasons.length > 1;
    for (const se of seasons) {
      const sNum = Number((txt(se.querySelector('span.se-t')).match(/\d+/) || [1])[0]);
      const items = [];
      for (const li of Array.from(se.querySelectorAll('ul.episodios > li'))) {
        const a = li.querySelector('div.episodiotitle a[href], a[href]');
        const href = attr(a, ['href']);
        if (!href) continue;
        const nTxt = txt(li.querySelector('div.numerando'));
        const n = Number((nTxt.match(/(\d+(?:\.\d+)?)\s*$/) || href.match(/(\d+(?:\.\d+)?)\/?$/) || [0, 0])[1]);
        items.push({ n, url: rebase(abs(href)), name: a ? (a.childNodes[0]?.textContent || '').trim() : '' });
      }
      items.sort((a, b) => a.n - b.n);
      for (const it of items) {
        episodes.push(multi
          ? { number: null, title: `T${sNum} · Episodio ${it.n}`, url: it.url }
          : { number: it.n || episodes.length + 1, title: `Episodio ${it.n || episodes.length + 1}`, url: it.url });
      }
    }
    // Película (o ficha sin temporadas): la propia página tiene el reproductor
    if (!episodes.length) episodes.push({ number: 0, title: 'Película', url: pageUrl });

    return { title, cover: cover ? abs(cover, pageUrl) : '', description: description || '', genres: [...new Set(genres)], year: ym ? Number(ym[1]) : undefined, episodes };
  },

  async videos(episodeUrl) {
    const pageUrl = rebase(abs(episodeUrl));
    const doc = await html(pageUrl);
    const results = [], seen = new Set();
    const add = (raw, hint = '', lang = '') => {
      const u = cleanUrl(raw, pageUrl);
      if (!u || onSite(u)) return;
      const key = u.replace(/\/$/, '').split('#')[0];
      if (seen.has(key)) return;
      seen.add(key);
      const name = serverLabel(u, hint);
      const L = langOf(lang || hint);
      const label = L ? `${name} · ${L === 'LAT' ? 'Latino' : L === 'ES' ? 'Castellano' : 'Sub'}` : name;
      results.push({ label, url: u, type: videoType(u), lang: L === 'LAT' || L === 'ES' ? 'dub' : L === 'SUB' ? 'sub' : '', referer: BASE_URL + '/', _multi: name === 'MultiServer' });
    };

    // 1) Opciones del reproductor DooPlay
    const opts = Array.from(doc.querySelectorAll('ul#playeroptionsul li[data-post], li.dooplay_player_option[data-post]'))
      .filter(li => attr(li, ['data-nume']) !== 'trailer');
    const embeds = await Promise.all(opts.map(async li => {
      const name = txt(li.querySelector('span.title')) || txt(li);
      const flag = attr(li.querySelector('span.flag img, img'), ['src', 'alt']);
      const e = await playerEmbed(attr(li, ['data-post']), attr(li, ['data-type']), attr(li, ['data-nume']), pageUrl);
      return { e, name, flag };
    }));
    for (const { e, name, flag } of embeds) {
      if (!e) continue;
      const u = cleanUrl(e, pageUrl);
      if (/saidochesto|multiserver/i.test(u + ' ' + name)) {
        for (const s of await expandMulti(u, pageUrl)) add(s.url, s.hint, s.lang);
      }
      add(u, name, langOf(name) || langOf(flag));
    }

    // 2) Respaldo: iframes ya presentes en la página
    if (!results.length) {
      for (const el of Array.from(doc.querySelectorAll('iframe[src], iframe[data-src], div.pframe iframe'))) {
        const u = cleanUrl(attr(el, ['src', 'data-src']), pageUrl);
        if (!u) continue;
        if (/saidochesto/i.test(u)) for (const s of await expandMulti(u, pageUrl)) add(s.url, s.hint, s.lang);
        add(u, attr(el, ['title']));
      }
    }

    if (!results.length) throw new Error('No se encontraron servidores (¿Cloudflare o episodio sin video?)');
    // El MultiServer queda al final como respaldo
    results.sort((a, b) => Number(a._multi) - Number(b._multi));
    return results.map(({ _multi, ...r }) => r);
  }
};

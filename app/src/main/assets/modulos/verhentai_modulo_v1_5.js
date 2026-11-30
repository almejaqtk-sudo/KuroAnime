// VerHentai.top - módulo para KuroAnime / MotorHub (v1.5: búsqueda por /search/)
// Compatible con api.html(), api.text() y api.abs() del hub.
const BASE_URL = 'https://www2.verhentai.top';

const GENRES = [
  ['3D/CGI','3d-cgi'],['Action Hentai','action-hentai'],['Ahegao','ahegao'],['Anal','anal'],['Anime xxx','anime-xxx'],
  ['ASMR','asmr'],['Audio Español','audio-espanol'],['Audio Latino','audio-latino'],['BBW/Chubby','bbw-chubby'],['Blackmail','blackmail'],
  ['Blu-Ray/DVD','blu-ray-dvd'],['Bondage','bondage'],['Bukake','bukake'],['Chikan','chikan'],['Comedia','comedia'],['Cosplay','cosplay'],
  ['Creampie','creampie'],['Demonios','demonios'],['Derpixon','derpixon'],['Domination','domination'],['Elfas','elfas'],['English','english'],
  ['Estrenos Hentai','estrenos-hentai'],['Fandub','fandub'],['Futanari','futanari'],['Gore','gore'],['Gyaru','gyaru'],['Harem','harem'],
  ['Hentai','hentai'],['Hentai 3D','hentai-3d'],['Hentai Lolicon','hentai-lolicon'],['Hypnosis','hypnosis'],['Incesto','incesto'],
  ['Isekai','isekai'],['JAV','jav'],['JAV Sub Español','jav-sub-espanol'],['Juegos Hentai','juegos-hentai'],['Konosuba','konosuba'],
  ['Lactation','lactation'],['Maid','maid'],['Maplestar','maplestar'],['Milf','milf'],['Mind Control','mind-control'],
  ['Nakadashi','nakadashi'],['Netorare','netorare'],['Nurse','nurse'],['Oppai','oppai'],['Oral','oral'],['Orgia','orgia'],
  ['Paizuri','paizuri'],['Pregnant','pregnant'],['Romance','romance'],['Rape','rape'],['School','school'],['Shota','shota'],
  ['Sin Censura','sin-censura'],['Small Breast','small-breast'],['Succubus','succubus'],['Tentacle','tentacle'],['Vanilla','vanilla'],
  ['Yuri','yuri']
];

// Géneros: se leen en vivo del menú del sitio (con su slug real) y, si falla, se usa la lista fija.
let _genres = null;
function norm(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
async function loadGenres() {
  if (_genres) return _genres;
  const knownNames = new Set(GENRES.map(([n]) => norm(n)));
  const knownSlugs = new Set(GENRES.map(([, id]) => id));
  const known = [], extra = [], seen = new Set();
  try {
    const doc = await api.html(BASE_URL + '/');
    for (const a of Array.from(doc.querySelectorAll('a[href*="/genero/"]'))) {
      const m = (a.getAttribute('href') || '').match(/\/genero\/([^\/?#]+)/);
      if (!m) continue;
      let slug = m[1]; try { slug = decodeURIComponent(slug); } catch (_) {}
      const name = clean(text(a).replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ''));
      if (!name || name.length > 30 || seen.has(slug)) continue;
      seen.add(slug);
      if (knownNames.has(norm(name)) || knownSlugs.has(slug)) { known.push([name, slug]); continue; }
      // descarta etiquetas de relleno: otros sitios, estudios y similares
      if (/^studio\b/i.test(name) || /\.(com|net|org|xyz|tv|top)$/i.test(name) || /^[a-z0-9]*hentai[a-z0-9]*$/i.test(name) && norm(name) !== 'hentai') continue;
      extra.push([name, slug]);
    }
  } catch (_) {}
  const live = known.concat(extra.slice(0, 60));
  _genres = live.length >= 5 ? live : GENRES.map(([name, id]) => [name, id]);
  return _genres;
}
async function filters() {
  const g = await loadGenres();
  return [{ key: 'genre', name: 'Género / Categoría', options: g.map(([name, id]) => ({ name, id })) }];
}
async function resolveGenre(id) {
  const raw = String(id || '').trim();
  if (/^https?:\/\//i.test(raw)) return [raw.replace(/\/+$/, '')];
  const slug = raw.replace(/^.*\/genero\//, '').replace(/\/+$/, '');
  const list = await loadGenres();
  const cands = [];
  if (list.some(([, s]) => s === slug)) cands.push(slug);
  const staticName = (GENRES.find(([, s]) => s === slug) || [])[0];
  if (staticName) { const hit = list.find(([n]) => norm(n) === norm(staticName)); if (hit) cands.push(hit[1]); }
  cands.push(slug, `hentai-${slug}`);
  return Array.from(new Set(cands)).map(s => `${BASE_URL}/genero/${encodeURIComponent(s)}`);
}

function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
function abs(u, base) {
  try { return api.abs(u, base || BASE_URL); } catch (_) {
    try { return new URL(u, base || BASE_URL).href; } catch (_) { return ''; }
  }
}
function text(el) { return clean(el && (el.textContent || el.innerText)); }
function attr(el, names) {
  for (const n of names) { const v = el && el.getAttribute && el.getAttribute(n); if (v) return v; }
  return '';
}
function bestImage(root) {
  if (!root) return '';
  const img = root.querySelector('img');
  if (img) return abs(attr(img, ['data-src','data-lazy-src','data-original','src','data-cfsrc']));
  const node = root.querySelector('[style*="background"]');
  const m = node && (node.getAttribute('style') || '').match(/url\(['"]?([^'"\)]+)['"]?\)/i);
  return m ? abs(m[1]) : '';
}
function inChrome(a) {
  return !!(a.closest && a.closest('header, nav, footer, aside, .sidebar, #sidebar, [class*="sidebar"], [class*="widget"], [class*="slider"], [class*="carousel"], [class*="trending"], [class*="popular"], [class*="menu"]'));
}
function parseCards(doc, skipChrome) {
  const out = [], seen = new Set();
  const links = Array.from(doc.querySelectorAll('a[href*="/online/"]'));
  for (const a of links) {
    const url = abs(attr(a,['href']));
    if (!url || seen.has(url) || !/\/online\/[^/?#]+/i.test(url)) continue;
    if (skipChrome && inChrome(a)) continue;
    const box = a.closest('article, .item, .poster, .movies-list, .items, .entry, .result-item, .anime-card, li') || a.parentElement || a;
    let title = clean(attr(a,['title','aria-label'])) || text(a.querySelector('h2,h3,h4,.title,.name')) || text(a) || text(box.querySelector('h2,h3,h4,.title,.name'));
    title = title.replace(/\b(Hentai)\s*$/i,'').trim();
    if (!title || title.length < 2) title = clean((url.split('/online/')[1] || '').replace(/\/$/,'').replace(/-/g,' '));
    const cover = bestImage(a) || bestImage(box);
    if (!cover && !title) continue;
    seen.add(url); out.push({ title, url, cover });
  }
  return out;
}
function getPageUrl(page) { return page > 1 ? `${BASE_URL}/page/${page}/` : `${BASE_URL}/`; }

async function home(page = 1) {
  const p = Math.max(1, Number(page) || 1);
  const urls = p === 1 ? [`${BASE_URL}/`] : [getPageUrl(p), `${BASE_URL}/?paged=${p}`];
  for (const url of urls) {
    try {
      const doc = await api.html(url);
      const items = parseCards(doc);
      if (items.length) return items;
    } catch (_) {}
  }
  return [];
}

function cardsOf(doc) {
  const strict = parseCards(doc, true);
  return strict.length ? strict : parseCards(doc, false);
}
function slugOf(u) { return ((String(u).split('/online/')[1] || '').replace(/\/.*$/, '')).replace(/-/g, ' '); }
function rank(cards, query) {
  const tokens = norm(query).split(' ').filter(t => t.length >= 2 && t !== 'hentai');
  if (!tokens.length) return cards;
  return cards
    .map((c, i) => ({ c, i, s: tokens.filter(t => norm(c.title + ' ' + slugOf(c.url)).includes(t)).length }))
    .filter(x => x.s > 0)
    .sort((x, y) => y.s - x.s || x.i - y.i)
    .map(x => x.c);
}

// Tarjetas que salen en CUALQUIER búsqueda (destacados, barra lateral): se restan de los resultados.
let _baseline = null;
async function baselineUrls() {
  if (_baseline) return _baseline;
  _baseline = new Set();
  for (const u of [`${BASE_URL}/search/zzqxjwv9k2/`, `${BASE_URL}/?s=zzqxjwv9k2`, `${BASE_URL}/`]) {
    try { parseCards(await api.html(u), false).forEach(c => _baseline.add(c.url)); } catch (_) {}
  }
  return _baseline;
}

// Respaldo: buscador interno de WordPress
async function searchRest(q, p) {
  try {
    const j = await api.json(`${BASE_URL}/wp-json/wp/v2/search?search=${encodeURIComponent(q)}&per_page=30&page=${p}`);
    if (!Array.isArray(j)) return [];
    return j.filter(x => x && x.url && /\/online\//i.test(x.url))
      .map(x => ({ title: clean(String(x.title || '').replace(/&#8211;|&#8217;|&amp;/g, m => ({ '&#8211;': '-', '&#8217;': "'", '&amp;': '&' }[m]))).replace(/\b(Hentai)\s*$/i, '').trim(), url: abs(x.url), cover: '' }));
  } catch (_) { return []; }
}

async function genreListing(sel, p, query) {
  for (const base of await resolveGenre(sel)) {
    const url = p > 1 ? `${base}/page/${p}/` : `${base}/`;
    try {
      let cards = cardsOf(await api.html(url));
      if (cards.length) return clean(query) ? (rank(cards, query).length ? rank(cards, query) : cards) : cards;
    } catch (_) {}
  }
  return [];
}

async function search(query, page = 1, f = {}) {
  const p = Math.max(1, Number(page) || 1);
  const selected = f && (f.genre || f.genero || f.category || f.categoria);
  if (selected) return genreListing(selected, p, query);

  const q = clean(query);
  if (!q) return home(p);
  const enc = encodeURIComponent(q);
  // /search/<texto>/ es la búsqueda real del sitio; /?s= solo devuelve la portada.
  const urls = p > 1
    ? [`${BASE_URL}/search/${enc}/page/${p}/`, `${BASE_URL}/page/${p}/?s=${enc}`]
    : [`${BASE_URL}/search/${enc}/`, `${BASE_URL}/?s=${enc}`];
  for (const url of urls) {
    try {
      const doc = await api.html(url);
      const all = parseCards(doc, false);
      if (!all.length) continue;
      let matched = rank(cardsOf(doc), q);
      if (!matched.length) matched = rank(all, q);
      if (matched.length) return matched;
      const base = await baselineUrls();
      const rest = all.filter(c => !base.has(c.url));
      if (rest.length) return rest;
    } catch (_) {}
  }
  return searchRest(q, p);
}

// ---------- Utilidades ----------
const EP_WORD = '(?:EPISODIO|EPISODE|EP|OVA|ONA|ESPECIAL|SPECIAL|CAP[IÍ]TULO|CAP)';
const EP_START = new RegExp('^' + EP_WORD + '\\.?\\s*\\d+', 'i');
const EP_ANY = new RegExp(EP_WORD + '\\.?\\s*\\d+', 'gi');
const EP_NUM = new RegExp(EP_WORD + '\\.?\\s*(\\d{1,3})(?!\\d)', 'i');
const HOSTS = /dood|d000d|d0000|ds2play|streamtape|strtape|voe\.|mp4upload|filemoon|moonplayer|streamwish|wishfast|awish|ok\.ru|uqload|mixdrop|yourupload|fembed|feurl|vidhide|vtube|streamhg|hgcloud|lulustream|upstream|vidguard|listeamed|netu|waaw|hqq|player|embed|\/e\/|\.m3u8|\.mp4/i;
const JUNK = /google|gstatic|facebook|twitter|doubleclick|analytics|gravatar|schema\.org|w\.org|wp-content|wp-includes|wp-json\/oembed|cloudflare|jquery|fonts\.|bootstrap|\/cdn-cgi\/|\.css(?:\?|$)|\.js(?:\?|$)|\.(?:jpg|jpeg|png|gif|webp|svg|ico|woff2?)(?:\?|$)/i;
const EMOJI = /[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu;

function sameSite(u) {
  try { return new URL(u).host.replace(/^www\d*\./, '') === new URL(BASE_URL).host.replace(/^www\d*\./, ''); } catch (_) { return false; }
}
function epNum(label) { const m = String(label || '').match(EP_NUM); return m ? Number(m[1]) : 0; }

// Opciones del reproductor estilo DooPlay: <li data-post data-nume> "EPISODIO 1 htop"
function findOptions(doc) {
  const out = [];
  const nodes = Array.from(doc.querySelectorAll('ul#playeroptionsul li[data-post], li.dooplay_player_option[data-post], li[data-post][data-nume]'));
  for (const el of nodes) {
    if (attr(el, ['data-nume']) === 'trailer') continue;
    const label = clean(text(el).replace(EMOJI, ''));
    out.push({ n: epNum(label), label, el });
  }
  return out;
}

// Respaldo genérico: busca "EPISODIO N" en cualquier tipo de elemento
function findTabs(doc) {
  const out = [], seen = new Set();
  const nodes = Array.from(doc.querySelectorAll('a,button,li,span,div,p,label,[role="tab"]'));
  for (const el of nodes) {
    const label = text(el);
    if (!label || label.length > 60 || !EP_START.test(label)) continue;
    const hits = label.match(EP_ANY) || [];
    if (hits.length !== 1) continue;
    const n = epNum(label);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push({ n, label: clean(hits[0]), el });
  }
  return out.sort((a, b) => a.n - b.n);
}

// Último recurso: los números "EPISODIO N" que aparecen justo después de "Fuentes de vídeo"
function textEpisodeNumbers(doc) {
  const body = text(doc.body || doc.documentElement);
  const i = body.search(/Fuentes de v[ií]deo/i);
  if (i < 0) return [];
  const region = body.slice(i, i + 1500);
  const re = new RegExp(EP_WORD + '\\.?\\s*(\\d{1,3})(?!\\d)', 'gi');
  const set = new Set(); let m;
  while ((m = re.exec(region)) && set.size < 100) set.add(Number(m[1]));
  return Array.from(set).sort((a, b) => a - b);
}

function selfAndDesc(el) {
  const list = [el];
  const up = el.closest && el.closest('li, a, button');
  if (up && up !== el) list.push(up);
  return list.concat(Array.from(el.querySelectorAll('*')));
}
function tabAttr(el, names) {
  for (const node of selfAndDesc(el)) { const v = attr(node, names); if (v) return v; }
  return '';
}

function decodeMaybe(s) {
  let v = String(s || '').trim().replace(/\\\//g, '/').replace(/&amp;/g, '&');
  try { if (/^https?%3A/i.test(v)) v = decodeURIComponent(v); } catch (_) {}
  try { if (/^[A-Za-z0-9+/]+=*$/.test(v) && v.length > 30) { const d = atob(v); if (/^https?:\/\//i.test(d)) v = d; } } catch (_) {}
  return v;
}
function classify(url, label) {
  const s = `${url} ${label}`.toLowerCase();
  if (/\.m3u8(?:\?|$)/i.test(url)) return 'hls';
  if (/\.mp4(?:\?|$)/i.test(url)) return 'mp4';
  if (/dood|d000d|d0000|ds2play/i.test(s)) return 'Doodstream';
  if (/streamtape|strtape/i.test(s)) return 'Streamtape';
  if (/voe\.|voe\.sx/i.test(s)) return 'VOE';
  if (/mp4upload/i.test(s)) return 'Mp4upload';
  if (/filemoon|moonplayer/i.test(s)) return 'Filemoon';
  if (/streamwish|wishfast|awish/i.test(s)) return 'Streamwish';
  if (/ok\.ru|odnoklassniki/i.test(s)) return 'OK.ru';
  if (/uqload/i.test(s)) return 'Uqload';
  if (/mixdrop/i.test(s)) return 'Mixdrop';
  if (/yourupload/i.test(s)) return 'YourUpload';
  if (/fembed|feurl/i.test(s)) return 'Fembed';
  if (/vidhide/i.test(s)) return 'Vidhide';
  if (/htop/i.test(s)) return 'HTop';
  return clean(String(label).replace(EP_ANY, '').replace(EMOJI, '')) || 'Servidor';
}

// ---------- Descripción: solo la sinopsis ----------
function getDescription(doc) {
  const meta = clean(attr(doc.querySelector('meta[property="og:description"]'), ['content'])) ||
               clean(attr(doc.querySelector('meta[name="description"]'), ['content']));
  const root = doc.querySelector('.entry-content, .description, .sinopsis, .wp-content, article, main');
  let best = '';
  if (root) {
    const c = root.cloneNode(true);
    c.querySelectorAll('script, style, iframe, nav, form, button, ul, a[rel~="tag"], a[href*="/tag/"], a[href*="/genero/"], a[href*="/estudio"], a[href*="/studio"], a[href*="/category/"], .tags, .tagcloud, .post-tags, .genres, .sgeneros, #playeroptions, .dooplay_player, .playex').forEach(n => n.remove());
    const parts = [];
    for (const p of Array.from(c.querySelectorAll('p'))) {
      const t = text(p);
      if (t.length < 30 || /Fuentes de v[ií]deo|\bVistas\b|EPISODIO\s*\d/i.test(t)) continue;
      const linkLen = Array.from(p.querySelectorAll('a')).reduce((s, a) => s + text(a).length, 0);
      if (linkLen / t.length > 0.5) continue;
      const commas = (t.match(/,/g) || []).length;
      if (commas > 12 && t.length / (commas + 1) < 25) continue;
      if (!parts.includes(t)) parts.push(t);
      if (parts.length >= 3) break;
    }
    best = parts.join('\n\n');
  }
  const out = (best || (meta && !/Fuentes de v[ií]deo/i.test(meta) ? meta : '')).trim();
  return out.slice(0, 1200);
}

// ---------- Géneros: pocos y de la ficha (no el menú del sitio) ----------
function getGenres(doc) {
  const known = new Set(GENRES.map(([n]) => n.toLowerCase()));
  const inChrome = a => !!(a.closest && a.closest('nav, header, footer, aside, .menu, .sidebar, .widget, .tagcloud, #menu, [class*="menu"]'));
  const pick = (links, onlyKnown) => {
    const out = [];
    for (const a of links) {
      const t = clean(text(a).replace(EMOJI, ''));
      if (!t || t.length > 25 || /^studio\b/i.test(t) || /\.(com|net|org|xyz|tv)$/i.test(t)) continue;
      if (onlyKnown && !known.has(t.toLowerCase())) continue;
      if (!out.includes(t)) out.push(t);
    }
    return out;
  };
  // 1) Contenedores típicos de géneros de la ficha
  let r = pick(Array.from(doc.querySelectorAll('.sgeneros a, .genres a, .genre a, .post-tags a, .tags-links a, .entry-meta a[href*="/genero/"]')).filter(a => !inChrome(a)), true);
  // 2) Enlaces /genero/ dentro del artículo, fuera de menús
  if (!r.length) r = pick(Array.from(doc.querySelectorAll('article a[href*="/genero/"], main a[href*="/genero/"], .entry-content a[href*="/genero/"]')).filter(a => !inChrome(a)), true);
  // Si salen demasiados, es un menú/nube de etiquetas: se descartan
  return r.length > 10 ? [] : r.slice(0, 8);
}

async function details(url) {
  const pageUrl = abs(url);
  const doc = await api.html(pageUrl);
  const title = text(doc.querySelector('h1')) || text(doc.querySelector('.entry-title')) || text(doc.querySelector('title')).split('|')[0];
  const cover = bestImage(doc.querySelector('.poster, .thumb, .thumbnail, .cover, article')) ||
                abs(attr(doc.querySelector('meta[property="og:image"]'), ['content'])) || bestImage(doc);
  const description = getDescription(doc);
  const genres = getGenres(doc);

  let nums = [];
  const opts = findOptions(doc);
  nums = Array.from(new Set(opts.map(o => o.n).filter(Boolean))).sort((a, b) => a - b);
  if (!nums.length) nums = findTabs(doc).map(t => t.n);
  if (!nums.length) nums = textEpisodeNumbers(doc);
  const episodes = nums.map(n => ({ number: n, title: `Episodio ${n}`, url: `${pageUrl}#episode-${n}` }));

  // Posts de un solo video (película / OVA sin numeración): un único episodio
  if (!episodes.length) {
    const hasPlayer = opts.length || doc.querySelector('iframe[src], iframe[data-src], video, video source');
    if (hasPlayer) episodes.push({ number: 1, title: 'Episodio 1', url: `${pageUrl}#episode-1` });
  }
  try { api.log(`[verhentai] details ${pageUrl} -> ${episodes.length} episodios (${opts.length} opciones)`); } catch (_) {}
  return { title: clean(title), cover, description, genres, episodes };
}

// ---------- Servidores ----------
function iframeSrc(html) {
  const m = String(html || '').match(/<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/i) || String(html || '').match(/src=["']([^"']+)["']/i);
  return m ? m[1] : String(html || '');
}
// Igual que AnimeOnline Ninja: varias APIs de DooPlay según la versión del tema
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
      const e = pick(await t());
      if (e) return iframeSrc(e);
    } catch (_) {}
  }
  return '';
}

const KNOWN = /dood|d000d|d0000|ds2play|streamtape|strtape|voe\.|mp4upload|filemoon|moonplayer|streamwish|wishfast|awish|ok\.ru|uqload|mixdrop|yourupload|fembed|feurl|vidhide|vtube|streamhg|hgcloud|lulustream|upstream|vidguard|listeamed|netu|waaw|hqq|\.m3u8|\.mp4/i;
// Algunos reproductores propios (como "htop") son una página con varios servidores dentro: se abren y se listan.
async function expandEmbed(url, referer) {
  const out = [];
  try {
    const t = await api.text(url, { headers: { Referer: referer } });
    const d = new DOMParser().parseFromString(t, 'text/html');
    for (const el of Array.from(d.querySelectorAll('[onclick*="go_to_player"], [onclick*="player("]'))) {
      const m = (attr(el, ['onclick']) || '').match(/\(\s*['"]([^'"]+)['"]/);
      if (m) out.push([m[1], text(el)]);
    }
    for (const el of Array.from(d.querySelectorAll('iframe, a[href], [data-src], [data-url], [data-video], [data-link], [data-embed]'))) {
      const u = attr(el, ['src', 'data-src', 'data-url', 'data-video', 'data-link', 'data-embed', 'href']);
      if (u && !u.startsWith('#') && KNOWN.test(u)) out.push([u, text(el) || attr(el, ['title', 'data-server'])]);
    }
    const flat = t.replace(/\\\//g, '/');
    const re = /https?:\/\/[^\s"'<>\\]+/g; let m;
    while ((m = re.exec(flat))) if (KNOWN.test(m[0]) && !JUNK.test(m[0])) out.push([m[0], '']);
  } catch (_) {}
  return out;
}

function findPane(doc, tab, idx, total) {
  for (const raw of [
    tabAttr(tab.el, ['data-target', 'data-bs-target', 'data-tab', 'aria-controls', 'data-pane', 'data-id', 'data-episode', 'data-ep', 'data-num']),
    tabAttr(tab.el, ['href'])
  ]) {
    const id = String(raw || '').replace(/^.*#/, '').trim();
    if (!id || /\s/.test(id)) continue;
    const byId = doc.getElementById(id);
    if (byId && !byId.contains(tab.el)) return byId;
    try {
      const sel = doc.querySelector(`[data-episode="${id}"], [data-ep="${id}"], [data-tab="${id}"]`);
      if (sel && sel !== tab.el && !sel.contains(tab.el) && !tab.el.contains(sel)) return sel;
    } catch (_) {}
  }
  const panes = Array.from(doc.querySelectorAll('.tab-pane, [role="tabpanel"], .tabcontent, .tab-content > div, .episode-content, .player-content, .source-box'))
    .filter(p => !p.contains(tab.el));
  if (panes.length === total && panes[idx]) return panes[idx];
  if (total === 1 && panes[0]) return panes[0];
  return null;
}

async function videos(episodeUrl, ctx = {}) {
  const raw = String(episodeUrl || '');
  const pageUrl = raw.split('#')[0] || (ctx.detail && ctx.detail.url) || BASE_URL;
  const wanted = Number((raw.match(/#episode-(\d+)/i) || [])[1] || 0);

  if (/^https?:\/\//i.test(raw) && !sameSite(raw) && HOSTS.test(raw)) {
    return [{ label: classify(raw, ''), url: raw, type: /\.m3u8/i.test(raw) ? 'hls' : /\.mp4/i.test(raw) ? 'mp4' : 'embed', referer: BASE_URL + '/' }];
  }

  const doc = await api.html(pageUrl);
  const found = [], seen = new Set();
  const add = (u, label) => {
    u = abs(decodeMaybe(u), pageUrl);
    if (!u || !/^https?:\/\//i.test(u) || JUNK.test(u)) return;
    const key = u.replace(/#.*$/, '');
    if (key === pageUrl) return;
    if (sameSite(u) && /\/(?:online|genero|tag|page|category|estudio|studio|wp-admin|wp-json)\b/i.test(u)) return;
    if (seen.has(key)) return;
    seen.add(key);
    const type = /\.m3u8(?:\?|$)/i.test(u) ? 'hls' : /\.mp4(?:\?|$)/i.test(u) ? 'mp4' : 'embed';
    found.push({ label: classify(u, label), url: u, type, referer: BASE_URL + '/' });
  };

  // 1) Opciones DooPlay del episodio pedido (varias = varios servidores)
  const opts = findOptions(doc);
  let sel = opts.filter(o => o.n === wanted);
  if (!sel.length && opts.length && opts.every(o => !o.n)) sel = opts;
  const embeds = await Promise.all(sel.map(async o => ({
    o, e: await playerEmbed(attr(o.el, ['data-post']), attr(o.el, ['data-type']) || 'movie', attr(o.el, ['data-nume']), pageUrl)
  })));
  for (const { o, e } of embeds) if (e) add(e, o.label);

  // 2) Pestañas / paneles genéricos
  const ATTRS = ['src', 'data-src', 'data-lazy-src', 'data-url', 'data-embed', 'data-iframe', 'data-player', 'data-file', 'data-link', 'href'];
  const collect = (root) => {
    if (!root) return;
    const nodes = [root].concat(Array.from(root.querySelectorAll('iframe, video, source, a[href], [data-src], [data-url], [data-embed], [data-iframe], [data-player], [data-file], [data-link]')));
    for (const el of nodes) {
      const u = attr(el, ATTRS);
      if (!u || u.startsWith('#') || /^javascript:/i.test(u)) continue;
      const tag = (el.tagName || '').toUpperCase();
      const label = text(el).replace(EP_ANY, '').trim() || attr(el, ['title', 'data-server', 'data-name', 'aria-label']);
      if (tag === 'A' && !(HOSTS.test(u) && !sameSite(u)) && !/\.(?:m3u8|mp4)(?:\?|$)/i.test(u)) continue;
      add(u, label);
    }
  };
  const scanScripts = (root, rx = HOSTS) => {
    for (const script of Array.from(root.querySelectorAll('script'))) {
      const s = String(script.textContent || '');
      const re = /(?:https?:)?\\?\/\\?\/[A-Za-z0-9._~:\/?#\[\]@!$&'()*+,;=%\\-]+/g;
      let m; while ((m = re.exec(s))) {
        const u = m[0].replace(/\\\//g, '/');
        if (rx.test(u)) add(u.startsWith('//') ? 'https:' + u : u, 'Servidor');
      }
      const quoted = s.match(/(?:src|file|url|embed|link|iframe)\s*[:=]\s*["']([^"']+)["']/gi) || [];
      for (const q of quoted) { const v = q.match(/["']([^"']+)["']/); if (v && rx.test(decodeMaybe(v[1]))) add(v[1], 'Servidor'); }
    }
  };
  const tabs = findTabs(doc);
  const tab = wanted ? tabs.find(t => t.n === wanted) : null;
  if (!found.length && tab) {
    const idx = tabs.indexOf(tab);
    collect(tab.el);
    const pane = findPane(doc, tab, idx, tabs.length);
    if (pane) { collect(pane); scanScripts(pane); }
    if (!found.length) {
      const ifr = Array.from(doc.querySelectorAll('iframe'));
      if (ifr.length === tabs.length && ifr[idx]) collect(ifr[idx]);
    }
  }
  // 3) Sin forma de aislar el episodio: todo el post
  if (!found.length) { collect(doc); scanScripts(doc); }

  // 4) Más servidores: enlaces conocidos del post (solo si la página es de un único episodio)
  const single = new Set(opts.map(o => o.n).filter(Boolean)).size <= 1 && tabs.length <= 1;
  if (single) {
    for (const el of Array.from(doc.querySelectorAll('iframe, a[href], [data-src], [data-url], [data-embed], [data-link], [data-video]'))) {
      const u = attr(el, ATTRS.concat(['data-video']));
      if (u && !u.startsWith('#') && KNOWN.test(u) && !sameSite(abs(u, pageUrl))) add(u, text(el) || attr(el, ['title', 'data-server']));
    }
    scanScripts(doc, KNOWN);
  }
  // 5) Reproductores propios con varios servidores dentro
  const toExpand = found.filter(f => f.type === 'embed' && !KNOWN.test(f.url)).slice(0, 3);
  const extra = await Promise.all(toExpand.map(f => expandEmbed(f.url, pageUrl)));
  extra.forEach((list, i) => list.forEach(([u, l]) => add(abs(u, toExpand[i].url), l)));

  try { api.log(`[verhentai] videos ${raw} -> ${found.length} servidores`); } catch (_) {}
  if (!found.length) {
    const sample = (sel[0] && sel[0].el) || (tab && tab.el) || null;
    const snip = sample ? String(sample.outerHTML || '').replace(/\s+/g, ' ').slice(0, 350) : '(sin elemento de episodio)';
    throw new Error(`No se encontraron servidores. opciones=${opts.length} pestañas=${tabs.length} iframes=${doc.querySelectorAll('iframe').length} html=${snip}`);
  }
  return found;
}

return { id: 'verhentai', name: 'VerHentai', version: '1.5.0', baseUrl: BASE_URL, home, search, details, videos, filters };

// HentaiLatino para AniKai — catálogo, filtros, fichas, episodios y servidores.
// Solo conserva títulos cuya ficha no presente indicadores de edad menor o ambigua.
const BASE_URL = 'https://hentailatino.org';
const ADULT_ONLY = true;

function abs(url, base = BASE_URL) {
  try { return api.abs(String(url || ''), base); }
  catch (_) { try { return new URL(url, base).href; } catch (_) { return ''; } }
}
function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
function attr(el, names) {
  for (const n of names) {
    const v = el && el.getAttribute(n);
    if (v && v.trim()) return v.trim();
  }
  return '';
}
function text(el) { return clean(el && el.textContent); }
function sameSite(u) {
  try { return new URL(u).hostname.replace(/^www\./i, '') === 'hentailatino.org'; }
  catch (_) { return false; }
}
function isStatic(u) { return /\.(?:css|js|png|jpe?g|gif|webp|svg|ico|woff2?)(?:[?#]|$)/i.test(u || ''); }
function adultSafe(sample) {
  if (!ADULT_ONLY) return true;
  // Bloqueo conservador de indicadores de personajes menores o de edad dudosa.
  return !/(?:\bloli(?:con)?\b|\bshota(?:con)?\b|\bshoujo\s*ramune\b|\bshoukoujo\b|\bjoshi\s*ochi\b|\bjunior\s*high\b|\bmiddle\s*school\b|\bschoolgirl\b|\bschool\s*girl\b|\bunderage\b|\bchild(?:ren)?\b|\bminor(?:es)?\b|\bmenor(?:es)?\b|\bniñ[ao]s?\b|\bniñas?\b|\bcolegial(?:a|as|es)?\b|\bestudiante(?:s)?\b|\bteen(?:age)?\b|\bshougakusei\b|\bchugakusei\b|\bseifuku\b)/i.test(String(sample || ''));
}
function coverOf(card, base) {
  // Busca la portada en la tarjeta y sus elementos picture/source, incluidos lazy-load.
  const nodes = [];
  let node = card;
  for (let i = 0; node && i < 4; i++, node = node.parentElement) nodes.push(node);

  for (const root of nodes) {
    const img = root.matches?.('img') ? root : root.querySelector?.('img');
    if (img) {
      let src = attr(img, [
        'data-src', 'data-lazy-src', 'data-original', 'data-image',
        'data-thumb', 'data-poster', 'data-cover', 'data-lazy',
        'data-img', 'data-bg', 'src'
      ]);
      const srcset = attr(img, ['data-srcset', 'srcset']) ||
        attr(root.querySelector?.('source[srcset], source[data-srcset]'), ['data-srcset', 'srcset']);
      if ((!src || /^(?:data:image|about:blank)/i.test(src)) && srcset) src = srcset;
      if (src && src.includes(',')) src = src.split(',')[0].trim().split(/\s+/)[0];
      const u = abs(src, base);
      if (u && /^https?:\/\//i.test(u) &&
          !/(?:placeholder|no-?image|default-cover|blank|loading|pixel)/i.test(u)) return u;
    }

    const bgNode = root.querySelector?.('[style*="background"], [data-bg], [data-background]') || root;
    let bg = attr(bgNode, ['data-background', 'data-bg', 'style']);
    const m = String(bg || '').match(/url\(["']?([^"')]+)["']?\)/i);
    if (m) {
      const u = abs(m[1], base);
      if (u && /^https?:\/\//i.test(u) &&
          !/(?:placeholder|no-?image|default-cover|blank|loading|pixel)/i.test(u)) return u;
    }
  }
  return '';
}
function seriesUrl(u) {
  const full = abs(u);
  try {
    const x = new URL(full);
    if (x.pathname.toLowerCase().endsWith('/ver.php')) {
      const e = x.searchParams.get('e') || '';
      const slug = e.split('/')[0];
      return abs('/serie.php?s=' + encodeURIComponent(slug));
    }
    return full;
  } catch (_) { return full; }
}
function parseCards(doc, base) {
  const anchors = Array.from(doc.querySelectorAll('a[href]'));
  const out = [], seen = new Set();

  for (const a of anchors) {
    const href = attr(a, ['href']);
    if (!href || href === '#' || /^(?:javascript|mailto):/i.test(href)) continue;
    const u = abs(href, base);
    if (!sameSite(u)) continue;

    let parsed;
    try { parsed = new URL(u); } catch (_) { continue; }
    if (!/\/serie\.php$/i.test(parsed.pathname) || !parsed.searchParams.get('s')) continue;
    if (seen.has(u)) continue;

    // Subir por el DOM hasta encontrar la tarjeta real, no el botón "Ver Ahora".
    let card = a;
    let bestTitle = '';
    for (let level = 0, cur = a; cur && level < 6; level++, cur = cur.parentElement) {
      const heading = cur.querySelector?.('h1,h2,h3,h4,h5,.title,.nombre,[class*="title"]');
      const image = cur.querySelector?.('img[alt]');
      const candidate = text(heading) || attr(a, ['data-title','title','aria-label']) ||
        attr(image, ['alt']);
      if (candidate && !/^(?:ver ahora|ver online|ver episodio|ver más|ver todo|play|reproducir)$/i.test(candidate)) {
        card = cur;
        bestTitle = candidate;
        if (image || heading) break;
      }
    }

    // El texto del CTA no es el nombre de la serie. Si no hay título identificable, omitir.
    const title = bestTitle || attr(a, ['data-title','title']);
    if (!title || /^(?:ver ahora|ver online|ver episodio|ver más|ver todo|play|reproducir)$/i.test(title)) continue;

    const sample = title + ' ' + text(card);
    if (!adultSafe(sample)) continue;

    const cover = coverOf(card, base);
    seen.add(u);
    out.push({ title, url: u, cover, sub: '' });
  }
  return out;
}
function getPageUrl(doc, current, page) {
  const u = new URL(current);
  const links = Array.from(doc.querySelectorAll('a[href]'));
  for (const a of links) {
    const href = attr(a, ['href']);
    if (!href) continue;
    const x = abs(href, current);
    try {
      const p = new URL(x);
      if (!sameSite(x)) continue;
      const n = Number(p.searchParams.get('page') || p.searchParams.get('p') || p.searchParams.get('pagina'));
      if (n === page) return p.href;
    } catch (_) {}
  }
  u.searchParams.set('page', String(page));
  return u.href;
}
async function loadList(url, page) {
  const doc = await api.html(url);
  if (page <= 1) return parseCards(doc, url);
  const next = getPageUrl(doc, url, page);
  if (next === url) return [];
  const nextDoc = await api.html(next);
  const items = parseCards(nextDoc, next);
  const first = parseCards(doc, url);
  return items.length && (!first.length || items[0].url !== first[0].url) ? items : [];
}
function optionsFromSelect(select) {
  return Array.from(select.querySelectorAll('option')).map(o => ({
    v: attr(o, ['value']),
    t: text(o)
  })).filter(o => o.v && !/^(?:0|all|todos|todas|-1)$/i.test(o.v) && o.t);
}
function readFilterControls(doc) {
  const result = [];
  for (const sel of Array.from(doc.querySelectorAll('select'))) {
    const name = attr(sel, ['name','id']);
    if (!name) continue;
    const label = text(sel.closest('label')) || text(sel.previousElementSibling) || name;
    const opts = optionsFromSelect(sel);
    if (opts.length) result.push({ id: name, label: /gen/i.test(name + label) ? 'Género' :
      /año|ano|year/i.test(name + label) ? 'Año' :
      /estado|status/i.test(name + label) ? 'Estado' : clean(label), multi: !!sel.multiple, options: opts });
  }
  return result;
}
function readFormParams(doc, selected) {
  const params = new URLSearchParams();
  const form = Array.from(doc.querySelectorAll('form')).find(f =>
    Array.from(f.querySelectorAll('select,input')).some(el => selected[attr(el,['name','id'])] !== undefined));
  if (form) {
    for (const el of Array.from(form.querySelectorAll('select,input'))) {
      const name = attr(el, ['name']);
      if (!name || el.disabled) continue;
      let value = selected[name];
      if (value === undefined) value = attr(el, ['value']);
      if (el.type === 'checkbox' && value === undefined) continue;
      if (Array.isArray(value)) value.forEach(v => params.append(name, v));
      else if (value !== undefined && value !== '') params.set(name, String(value));
    }
    const action = abs(attr(form,['action']) || '/catalogo.php');
    return action + (params.toString() ? (action.includes('?') ? '&' : '?') + params.toString() : '');
  }
  for (const [k,v] of Object.entries(selected)) {
    if (Array.isArray(v)) v.forEach(x => params.append(k,x));
    else if (v !== undefined && v !== '') params.set(k,String(v));
  }
  const target = abs('/catalogo.php');
  return target + (params.toString() ? '?' + params.toString() : '');
}
function extractEpisodeNumber(s) {
  const m = String(s || '').match(/(?:episodio|cap[ií]tulo|ep\.?)\s*(\d{1,4})/i);
  return m ? Number(m[1]) : 0;
}

return {
  id: 'hentailatino',
  name: 'HentaiLatino',
  version: 1,

  async getFilters() {
    try {
      const doc = await api.html(abs('/catalogo.php'));
      const filters = readFilterControls(doc);
      // La web puede variar el nombre de sus campos; se conservan los controles reales detectados.
      if (!filters.some(f => /sin\s*censura/i.test(f.label + ' ' + f.id))) {
        filters.push({ id: 'sin_censura', label: 'Sin Censura', multi: false,
          options: [{ v: '1', t: 'Sí' }] });
      }
      return filters;
    } catch (_) {
      return [{ id: 'sin_censura', label: 'Sin Censura', multi: false, options: [{v:'1',t:'Sí'}] }];
    }
  },

  async home(page = 1) {
    const p = Math.max(1, Number(page) || 1);
    const targets = ['/','/catalogo.php'];
    for (const path of targets) {
      try {
        const url = abs(path);
        const items = await loadList(url, p);
        if (items.length) return items;
      } catch (_) {}
    }
    return [];
  },

  async search(query, page = 1, filters = {}) {
    const p = Math.max(1, Number(page) || 1);
    const q = clean(query);
    const f = filters && typeof filters === 'object' ? filters : {};
    const selected = {};
    for (const [k,v] of Object.entries(f)) {
      if (v !== undefined && v !== null && v !== '') selected[k] = Array.isArray(v) ? v[0] : v;
    }
    let url;
    if (q) {
      const params = new URLSearchParams();
      params.set('q', q);
      params.set('buscar', q);
      url = abs('/catalogo.php?' + params.toString());
    } else {
      url = readFormParams(await api.html(abs('/catalogo.php')), selected);
    }
    if (p > 1) {
      const u = new URL(url);
      u.searchParams.set('page', String(p));
      url = u.href;
    }
    try {
      let items = await loadList(url, p);
      if (!items.length && q) {
        for (const key of ['s','search','buscar']) {
          const u = new URL(abs('/catalogo.php'));
          u.searchParams.set(key, q);
          if (p > 1) u.searchParams.set('page', String(p));
          try { items = await loadList(u.href, p); if (items.length) break; } catch (_) {}
        }
      }
      return items;
    } catch (_) { return []; }
  },

  async details(url) {
    const target = seriesUrl(url);
    const doc = await api.html(target);
    const title = text(doc.querySelector('h1')) || attr(doc.querySelector('meta[property="og:title"]'),['content']);
    const cover = abs(attr(doc.querySelector('meta[property="og:image"]'),['content']) ||
      attr(doc.querySelector('main img, article img, .poster img'),['src','data-src']), target);
    const description = text(doc.querySelector('.sinopsis,.descripcion,.description,.plot')) ||
      attr(doc.querySelector('meta[name="description"]'),['content']) ||
      attr(doc.querySelector('meta[property="og:description"]'),['content']);
    const genres = Array.from(doc.querySelectorAll('a[href*="genero"],a[href*="tag"],.generos a,.genres a'))
      .map(text).filter(Boolean);
    const yearText = text(doc.body);
    const ym = yearText.match(/\b(19\d{2}|20\d{2})\s*Año\b/i) || yearText.match(/\b(19\d{2}|20\d{2})\b/);
    const episodes = [];
    const seen = new Set();
    for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
      const href = attr(a,['href']);
      if (!href) continue;
      const epUrl = abs(href, target);
      let p;
      try { p = new URL(epUrl); } catch (_) { continue; }
      if (!sameSite(epUrl) || !/\/ver\.php$/i.test(p.pathname)) continue;
      const e = p.searchParams.get('e') || '';
      if (!e || seen.has(epUrl)) continue;
      const label = text(a) || ('Episodio ' + (episodes.length + 1));
      if (!adultSafe(title + ' ' + label + ' ' + text(a.parentElement))) continue;
      seen.add(epUrl);
      episodes.push({ title: label, url: epUrl, number: extractEpisodeNumber(label) || episodes.length + 1 });
    }
    episodes.sort((a,b) => a.number - b.number);
    return { url: target, title, cover, description, genres: [...new Set(genres)], year: ym ? Number(ym[1]) : undefined, episodes };
  },

  async videos(episodeUrl) {
    const url = abs(episodeUrl);
    const html = await api.text(url);
    const doc = await api.html(url);
    const found = new Map();
    const add = (raw, label = '') => {
      if (!raw) return;
      const u = abs(String(raw).replace(/&amp;/g,'&').replace(/\\\//g,'/'), url);
      if (!/^https?:\/\//i.test(u) || isStatic(u) || u === url) return;
      let host = '';
      try { host = new URL(u).hostname.toLowerCase(); } catch (_) { return; }
      if (host === 'hentailatino.org' || host.endsWith('.hentailatino.org')) return;
      if (!/(?:embed|player|stream|video|dood|voe|byse|filemoon|streamwish|vidhide|yourupload|mp4upload|uqload|streamtape|mixdrop|m3u8|mp4|ok\.ru)/i.test(u + ' ' + label)) return;
      if (!found.has(u)) {
        const server = clean(label) || host.replace(/^www\./,'');
        const type = /\.(?:m3u8|mp4|mpd|webm)(?:[?#]|$)/i.test(u) ? 'hls' : 'embed';
        found.set(u, { label: server, url: u, type });
      }
    };
    for (const el of Array.from(doc.querySelectorAll('iframe,video,source'))) {
      add(attr(el,['src','data-src','data-lazy-src','data-url']), attr(el,['title','data-server','label','data-name']));
    }
    for (const el of Array.from(doc.querySelectorAll('[data-src],[data-url],[data-embed],[data-player],[data-link],[data-video],[data-iframe],[data-server-url],a[href]'))) {
      add(attr(el,['data-src','data-url','data-embed','data-player','data-link','data-video','data-iframe','data-server-url','href']),
        attr(el,['data-server','data-name','title']) || text(el));
    }
    const source = String(html || '').replace(/\\\//g,'/').replace(/&amp;/g,'&').replace(/\\u0026/g,'&');
    const patterns = [
      /<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/gi,
      /(?:https?:)?\/\/[^\s"'<>\\]+(?:\.m3u8|\.mp4|\/embed\/|\/e\/|\/player\/|\/stream\/)[^\s"'<>\\]*/gi
    ];
    for (const re of patterns) {
      let m;
      while ((m = re.exec(source)) !== null) add(m[1] || m[0], '');
    }
    return Array.from(found.values());
  }
};

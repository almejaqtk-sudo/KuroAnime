// KuroAnime / MotorHub: fuente pública; sin servidor ni catálogo externo.
const BASE = 'https://www.3dhentai.tube/';
const MAX_SCAN = 8, PAGE_SIZE = 20;
const text = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const norm = v => text(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const excluded = v => /\b(?:loli\w*|shota\w*|teen\w*|young\w*|underage|minor(?:s)?|child(?:ren)?|kids?|school\w*|menor(?:es)?|nin[oa]s?|adolescentes?|colegial\w*)\b/.test(norm(v).replace(/[_-]/g, ' '));
function https(raw, base = BASE) {
  if (!text(raw)) return null;
  try { const u = new URL(raw, base); return u.protocol === 'https:' && !u.username && !u.password ? u : null; } catch (_) { return null; }
}
function local(raw) {
  const u = https(raw);
  return u && !u.port && ['www.3dhentai.tube','3dhentai.tube'].includes(u.hostname) ? u : null;
}
function post(raw) {
  const u = local(raw);
  if (!u || !/^\/[a-z\d%_-]+\/?$/i.test(u.pathname)) return '';
  try { if (excluded(decodeURIComponent(u.pathname))) return ''; } catch (_) { return ''; }
  return new URL(u.pathname.replace(/\/?$/, '/'), BASE).href;
}
const cache = new Map();
function html(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 90000) return hit.p;
  const c = { at: Date.now() };
  c.p = Promise.resolve().then(() => api.text(url)).then(s => new DOMParser().parseFromString(s, 'text/html')).catch(e => { if (cache.get(url) === c) cache.delete(url); throw e; });
  cache.set(url, c);
  if (cache.size > 48) cache.delete(cache.keys().next().value);
  return c.p;
}
const attrs = (el, a) => el?.getAttribute(a) || '';
const href = a => attrs(a, 'href');
const catOf = a => local(href(a))?.pathname.match(/^\/categories\/([a-z\d-]+)\/?$/i)?.[1] || '';
const catSelector = 'a[href*="/categories/"]';
const options = pairs => pairs.map(([v,t]) => ({v,t}));
const filters = [
  { id: 'duration', label: 'Duración', options: options([['short','Menos de 5 min'],['medium','De 5 a 20 min'],['long','Más de 20 min']]) },
  { id: 'order', label: 'Orden', options: options([['recent','Recientes'],['longest','Mayor duración'],['shortest','Menor duración']]) }
];
async function getFilters() {
  const cats = new Map();
  for (const a of (await html(BASE)).querySelectorAll(catSelector)) {
    const key = catOf(a), label = text(a.textContent);
    if (key && label && !excluded(key + ' ' + label)) cats.set(key,label);
  }
  return cats.size ? [{id:'category',label:'Categoría',options:options([...cats])},...filters] : filters;
}
function seconds(s) {
  if (!/^\d+(?::[0-5]?\d){1,2}$/.test(s)) return null;
  const n = s.split(':').reduce((a,b) => a * 60 + Number(b),0);
  return Number.isSafeInteger(n) ? n : null;
}
function cards(doc) {
  const results = [];
  for (const box of doc.querySelectorAll('.box')) {
    const h = box.querySelector('h2.in-title');
    const img = box.querySelector('img[data-original], img.lazy');
    const url = post(href(h?.querySelector('a[href]') || h?.closest('a[href]') || img?.closest('a[href]')));
    const title = text(h?.textContent), sub = text(box.querySelector('.time')?.textContent);
    if (!title || !url || excluded(box.textContent + ' ' + attrs(img,'alt'))) continue;
    results.push({title,url,sub,cover:https(attrs(img,'data-original') || attrs(img,'src'))?.href || '',sec:seconds(sub)});
  }
  return results;
}
const pick = raw => { const v = Array.isArray(raw) ? raw[0] : raw; return text(v?.v ?? v?.value ?? v); };
function fits(n,r) {
  if (!['short','medium','long'].includes(r)) return true;
  return n !== null && (r === 'short' ? n < 300 : r === 'medium' ? n >= 300 && n <= 1200 : n > 1200);
}
function listUrl(route,p,q) {
  const u = new URL(route + (p > 1 ? `page/${p}/` : ''), BASE);
  if (q) u.searchParams.set('s',q);
  return u.href;
}
async function search(q = '', page = 1, f = {}) {
  q = text(q).slice(0,180); f = f || {};
  const p = Math.max(1,Math.trunc(Number(page)) || 1);
  const cat = pick(f.category), range = pick(f.duration || f.search_duration), order = pick(f.order);
  if (p > 500 || excluded(q) || (cat && (!/^[a-z\d-]+$/i.test(cat) || excluded(cat)))) return [];
  const nativeLongest = !cat && !q && order === 'longest';
  const route = cat ? `categories/${cat}/` : nativeLongest ? 'longest/' : '';
  const terms = cat && q ? norm(q).split(' ') : [];
  const localSort = order === 'shortest' || (order === 'longest' && !nativeLongest);
  const scan = ['short','medium','long'].includes(range) || terms.length > 0 || localSort;
  const found = new Map();
  for (let n = scan ? 1 : p; n <= (scan ? MAX_SCAN : p); n++) {
    let d;
    try { d = await html(listUrl(route,n,cat ? '' : q)); }
    catch (e) { if (Number(e?.status) === 404) break; throw e; }
    for (const row of cards(d)) if (fits(row.sec,range) && terms.every(w => norm(row.title).includes(w)) && !found.has(row.url)) found.set(row.url,row);
    if (!d.querySelector('a.next[href], a[rel="next"]') || (scan && !localSort && found.size >= p * PAGE_SIZE)) break;
  }
  let rows = [...found.values()];
  if (localSort) rows.sort((a,b) => a.sec === null ? (b.sec === null ? 0 : 1) : b.sec === null ? -1 : order === 'longest' ? b.sec-a.sec : a.sec-b.sec);
  if (scan) rows = rows.slice((p-1)*PAGE_SIZE,p*PAGE_SIZE);
  return rows.map(({title,url,cover,sub}) => ({title,url,cover,sub}));
}
async function readPost(raw) {
  const url = post(raw);
  if (!url) throw Error('Ficha no válida o excluida');
  const doc = await html(url);
  const meta = k => text(attrs(doc.querySelector(`meta[itemprop="${k}"]`), 'content'));
  const title = text(doc.querySelector('h1')?.textContent) || meta('name'), description = meta('description');
  const tags = [...doc.querySelectorAll('.tag ' + catSelector)];
  const genres = [...new Set(tags.map(a => text(a.textContent)).filter(Boolean))];
  if (!title || excluded([title,description,meta('keywords'),...genres,...tags.map(catOf)].join(' '))) throw Error('Ficha excluida o sin datos');
  return {doc,url,title,description,genres,cover:https(meta('thumbnailUrl'),url)?.href || ''};
}
async function details(raw) {
  const {doc,...row} = await readPost(raw);
  return {...row,episodes:[{ number:0,title:'Reproducir',url:row.url }]};
}
async function videos(raw) {
  const {doc,url} = await readPost(raw), found = new Map();
  for (const el of doc.querySelectorAll('video[src], video source[src]')) {
    const u = https(attrs(el,'src'),url), mime = attrs(el,'type').toLowerCase();
    if (!u || excluded(u.pathname)) continue;
    const type = /\.m3u8$/i.test(u.pathname) || /mpegurl/.test(mime) ? 'hls' : /\.mp4$/i.test(u.pathname) || mime === 'video/mp4' ? 'mp4' : '';
    if (type) found.set(u.href,{type,label:type.toUpperCase(),url:u.href,referer:url});
  }
  if (!found.size) throw Error('No hay un enlace público MP4 o HLS en esta ficha');
  return [...found.values()];
}
return {id:'3dhentai-tube',name:'3D Hentai Tube',version:1,baseUrl:BASE,filters,getFilters,search,details,videos,
  home:(page=1,filters={}) => search('',page,filters),latest:(page=1) => search('',page)};

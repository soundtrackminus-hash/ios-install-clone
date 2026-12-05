import qrcode from 'qrcode-generator';

const CATALOG_BASE = 'https://soundtrackminus-hash.github.io/ios-install-clone/';
const CATALOG_URLS = [
  CATALOG_BASE + 'catalog.json',
  CATALOG_BASE + 'catalog-other.json',
  CATALOG_BASE + 'catalog-soundtrackminus.json',
  CATALOG_BASE + 'catalog-sharleen.json',
];
const CACHE_TTL = 60;
const LINK_TTL = 600;   // 10 минут, потом токен исчезает сам
const SLUG_RE = /^[a-z0-9-]{1,64}$/;
const TOKEN_RE = /^[a-f0-9]{32}$/;
const REPO = 'soundtrackminus-hash/ios-install-clone';
const KIND_RE = /^[a-z]{1,16}$/;
const AUTH_CACHE_TTL = 600;  // проверка токена живёт 10 минут
let catalogCache = { data: null, at: 0 };

// --- статистика: ключи в том же KV, но без TTL ---------------------------
// s:<slug>:<kind>            итог
// s:<slug>:<kind>:<YYYY-MM-DD>  по дням
function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

async function bump(env, slug, kind) {
  const day = todayUtc();
  const vals = await Promise.all([
    env.QR_TOKENS.get('s:' + slug + ':' + kind),
    env.QR_TOKENS.get('s:' + slug + ':' + kind + ':' + day),
  ]);
  const total = (parseInt(vals[0], 10) || 0) + 1;
  const perDay = (parseInt(vals[1], 10) || 0) + 1;
  await Promise.all([
    env.QR_TOKENS.put('s:' + slug + ':' + kind, String(total)),
    env.QR_TOKENS.put('s:' + slug + ':' + kind + ':' + day, String(perDay), { expirationTtl: 60 * 60 * 24 * 400 }),
  ]);
}

async function authAdmin(request, env) {
  const h = request.headers.get('Authorization') || '';
  const key = h.replace(/^Bearer\s+/i, '').trim();
  if (!key) return false;
  if (env.ADMIN_KEY && key === env.ADMIN_KEY) return true;
  const ck = 'auth:' + key.slice(-12);
  const cached = await env.QR_TOKENS.get(ck);
  if (cached === 'ok') return true;
  if (cached === 'no') return false;
  let ok = false;
  try {
    const r = await fetch('https://api.github.com/repos/' + REPO, {
      headers: { Authorization: 'Bearer ' + key, 'User-Agent': 'ios-install-admin',
                 Accept: 'application/vnd.github+json' },
    });
    if (r.ok) {
      const j = await r.json();
      ok = !!(j.permissions && j.permissions.push);
    }
  } catch (e) {
    return false;
  }
  await env.QR_TOKENS.put(ck, ok ? 'ok' : 'no', { expirationTtl: AUTH_CACHE_TTL });
  return ok;
}

async function stats(env, days) {
  const out = { generatedAt: new Date().toISOString(), apps: {}, days: {}, totals: {} };
  const dayKeys = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    dayKeys.push(d);
  }
  const daySet = new Set(dayKeys);
  let cursor;
  do {
    const page = await env.QR_TOKENS.list({ prefix: 's:', cursor });
    for (const k of page.keys) {
      const parts = k.name.slice(2).split(':');
      const slug = parts[0];
      const kind = parts[1];
      const day = parts[2];
      if (day && !daySet.has(day)) continue;
      const v = parseInt(await env.QR_TOKENS.get(k.name), 10) || 0;
      if (!out.apps[slug]) out.apps[slug] = {};
      if (day) {
        out.apps[slug][kind + '@' + day] = v;
        if (!out.days[day]) out.days[day] = {};
        out.days[day][kind] = (out.days[day][kind] || 0) + v;
      } else {
        out.apps[slug][kind] = v;
        out.totals[kind] = (out.totals[kind] || 0) + v;
      }
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out;
}

async function getCatalog() {
  const now = Date.now() / 1000;
  if (catalogCache.data && now - catalogCache.at < CACHE_TTL) return catalogCache.data;
  const parts = await Promise.all(CATALOG_URLS.map(async (u) => {
    try {
      const r = await fetch(u, { cf: { cacheTtl: CACHE_TTL, cacheEverything: true } });
      if (!r.ok) return [];
      const list = await r.json();
      return Array.isArray(list) ? list.map(flatten) : [];
    } catch (e) {
      return [];
    }
  }));
  const data = [].concat(...parts).filter(Boolean);
  if (!data.length) throw new Error('catalog unavailable');
  catalogCache = { data, at: now };
  return data;
}

// Вложенный формат (каталоги sharleen/soundtrackminus) -> плоский: {..., entry:{...}} => entry
function flatten(entry) {
  if (entry && entry.entry && typeof entry.entry === 'object' &&
      !Array.isArray(entry.entry)) {
    return Object.assign({}, entry.entry, {
      description: entry.description || entry.entry.description,
    });
  }
  return entry;
}

function randToken() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const svg = qr.createSvgTag(6, 3);
  return svg.replace('<svg ', '<svg style="width:100%;height:auto;" ');
}

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store',
  };
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, cors()),
  });
}

function page(title, bodyHtml) {
  return new Response('<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="robots" content="noindex">' +
    '<title>' + title + '</title>' +
    '<style>body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:440px;' +
    'margin:2rem auto;padding:0 1rem;color:#111}h1{font-size:1.3rem}' +
    '.card{background:#f6f7f9;border:1px solid #e0e2e6;border-radius:16px;padding:1rem;margin:1rem 0}' +
    'button{width:100%;background:#1c64f2;color:#fff;border:0;border-radius:12px;' +
    'padding:.9rem;font-size:1rem;cursor:pointer}.hint{color:#6b7280;font-size:.85rem;' +
    'margin-top:.8rem;line-height:1.4}</style></head><body>' + bodyHtml + '</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function absIcon(iconUrl) {
  if (!iconUrl) return '';
  return /^https?:\/\//.test(iconUrl) ? iconUrl : CATALOG_BASE + iconUrl;
}

function spentPage() {
  return page('Ссылка больше не работает',
    '<h1>Срок действия ссылки истёк.</h1>' +
    '<p style="color:#6b7280">Ссылки живут 10 минут, потом перестают открываться.</p>' +
    '<p>Откройте сайт <b>ios-install</b> и получите свежую.</p>');
}

function installPage(app) {
  const itms = 'itms-services://?action=download-manifest&url=' + encodeURIComponent(app.manifestUrl);
  return page('Установить ' + app.name,
    '<h1>Установка</h1><div class="card"><b>' + esc(app.name) + '</b>' +
    '<div style="color:#6b7280;font-size:.85rem;margin:.3rem 0">v' + esc(app.version) + ' · ' + esc(app.sizeFormatted) + '</div>' +
    '<div style="display:flex;align-items:center;gap:1rem;margin:.8rem 0">' +
    '<img src="' + esc(absIcon(app.iconUrl)) + '" alt="" style="width:64px;height:64px;border-radius:14px">' +
    '<div>Нажмите кнопку, чтобы начать установку прямо сейчас.</div></div>' +
    '<button onclick="tk(&#39;install&#39;);location.href=\'' + itms + '\'">Установить сейчас</button>' +
    '<div class="hint">Ссылка действует 10 минут с момента получения, потом перестаёт открываться. ' +
    'Если установка оборвалась — зайдите на сайт ios-install и получите новую.</div>' +
    '<div class="hint">После нажатия откройте «Настройки» → «Основные» → «VPN и управление устройством» ' +
    'и разрешите профиль разработчика, если iPhone попросит.</div></div>' +
    '<script>function tk(kind){try{fetch("/api/track",{method:"POST",headers:{"Content-Type":"application/json"},' +
    'body:JSON.stringify({slug:"' + esc(app.slug) + '",kind:kind}),keepalive:true}).catch(function(){})}catch(e){}}' +
    'tk("view");setTimeout(function(){location.href="' + itms + '";},700);</script>');
}

async function findApp(slug) {
  const catalog = await getCatalog();
  return catalog.find((a) => a.slug === slug) || null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = url.origin;

    if (request.method === 'OPTIONS') {
      return new Response('', { status: 204, headers: cors(request.headers.get('Origin')) });
    }

    if (url.pathname === '/health') {
      return json(200, { ok: true, ts: Date.now() });
    }

    // POST|GET /api/link/<slug> -> выпустить ссылку на 10 минут
    const linkMatch = url.pathname.match(/^\/api\/link\/([a-z0-9-]+)$/);
    if (linkMatch && (request.method === 'GET' || request.method === 'POST')) {
      const slug = linkMatch[1];
      if (!SLUG_RE.test(slug)) return json(400, { error: 'invalid slug' });
      let app;
      try { app = await findApp(slug); }
      catch (e) { return json(502, { error: 'catalog unavailable' }); }
      if (!app) return json(404, { error: 'slug not found' });
      const token = randToken();
      await env.QR_TOKENS.put(token, JSON.stringify({ s: slug }), { expirationTtl: LINK_TTL });
      return json(200, { url: origin + '/i/' + token, ttl: LINK_TTL });
    }

    // GET /api/qr/<slug>.svg?t=... -> QR на ссылку (10 минут)
    const qrMatch = url.pathname.match(/^\/api\/qr\/([a-z0-9-]+)\.svg$/);
    if (qrMatch && request.method === 'GET') {
      const slug = qrMatch[1];
      if (!SLUG_RE.test(slug)) return json(400, { error: 'invalid slug' });
      let app;
      try { app = await findApp(slug); }
      catch (e) { return json(502, { error: 'catalog unavailable' }); }
      if (!app) return json(404, { error: 'slug not found' });
      const token = randToken();
      await env.QR_TOKENS.put(token, JSON.stringify({ s: slug }), { expirationTtl: LINK_TTL });
      const svg = qrSvg(origin + '/i/' + token);
      return new Response(svg, {
        status: 200,
        headers: Object.assign({ 'Content-Type': 'image/svg+xml' }, cors(request.headers.get('Origin'))),
      });
    }

    // GET /i/<token> — работает, пока жив токен (KV TTL, 10 минут).
    // Токен НЕ удаляем: ссылку можно переоткрыть, пока она не истекла.
    const iMatch = url.pathname.match(/^\/i\/([a-f0-9]{32})$/);
    if (iMatch && request.method === 'GET') {
      const token = iMatch[1];
      let raw;
      try {
        raw = await env.QR_TOKENS.get(token);
      } catch (e) {
        return page('Ошибка', '<h1>Временная ошибка.</h1><p>Откройте ссылку ещё раз.</p>');
      }
      if (!raw) return spentPage();
      let p;
      try { p = JSON.parse(raw); } catch (e) { return spentPage(); }
      let app;
      try { app = await findApp(p.s); } catch (e) { app = null; }
      if (!app) return spentPage();
      return installPage(app);
    }

    // POST|GET /api/track — счётчик (install / view / click)
    if (url.pathname === '/api/track' && (request.method === 'POST' || request.method === 'GET')) {
      let slug = url.searchParams.get('slug');
      let kind = url.searchParams.get('kind') || 'install';
      if (request.method === 'POST') {
        try {
          const b = await request.json();
          slug = b.slug || slug;
          kind = b.kind || kind;
        } catch (e) { /* пустое тело — берём из query */ }
      }
      if (!slug || !SLUG_RE.test(slug) || !KIND_RE.test(kind)) {
        return json(400, { error: 'invalid payload' });
      }
      try { await bump(env, slug, kind); } catch (e) { return json(502, { error: 'kv unavailable' }); }
      return json(200, { ok: true });
    }

    // GET /api/stats?days=30 — только для владельца репо (GitHub-токен)
    if (url.pathname === '/api/stats' && request.method === 'GET') {
      if (!(await authAdmin(request, env))) return json(401, { error: 'unauthorized' });
      const days = Math.min(Math.max(parseInt(url.searchParams.get('days') || '30', 10) || 30, 1), 365);
      try { return json(200, await stats(env, days)); }
      catch (e) { return json(502, { error: 'stats unavailable' }); }
    }

    return json(404, { error: 'not found' });
  },
};

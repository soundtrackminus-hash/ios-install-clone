(function () {
  'use strict';

  var container = document.getElementById('apps-container');
  var GROUPS = [];
  var GROUPS_DEF = [];
  var GROUPS_BY_ID = {};
  var NEW_DAYS = 7;
  var RECENT_N = 5;

  var state = { q: '', sort: 'default', section: (location.hash === '#games' ? 'games' : 'apps'), open: {} };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function daysAgo(iso) {
    if (!iso) return 99999;
    var t = Date.parse(iso + 'T00:00:00Z');
    if (isNaN(t)) return 99999;
    return Math.floor((Date.now() - t) / 86400000);
  }

  /* ---------- ссылки и QR: считаем прямо в браузере, без внешних серверов ---------- */
  var TTL = 600;                    // ссылка живёт 10 минут
  var QR_LIB = 'vendor/qrcode.js';  // локальная копия qrcode-generator (MIT)

  // Корень сайта — там, где лежит сам app-store.js (он всегда в корне).
  // Раньше корень вычислялся из имени каталога; на страницах вида
  // soundtrackminus.html это давало «/soundtrackminus.html/i/?t=…» и все ссылки отдавали 404.
  var SITE_ROOT = (function () {
    var s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/[^\/]*$/, '') : (location.origin + '/');
  })();

  // Корень сайта — работает и на основном сайте, и на клоне.
  function siteBase() {
    var d = dirOf(window.CATALOG_URL || '');
    return d ? new URL(d, location.href).href.replace(/\/+$/, '') + '/' : SITE_ROOT;
  }

  function b64url(str) {
    return btoa(unescape(encodeURIComponent(str)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // В токене едет всё, что нужно странице установки: слаг, срок жизни, имя, версия,
  // размер и иконка. Каталог гостю читать незачем — он закрыт паролем.
  function makeToken(app, ttl) {
    return b64url(JSON.stringify({
      s: app.slug,
      e: Math.floor(Date.now() / 1000) + (ttl || TTL),
      n: app.name || '',
      v: app.version || '',
      z: app.sizeFormatted || '',
      i: app.iconUrl || ''
    }));
  }

  function buildLink(app) { return siteBase() + 'i/?t=' + encodeURIComponent(makeToken(app)); }

  // Группа каталога + выбранная версия -> объект для ссылки/QR.
  function asApp(g, v) {
    return {
      slug: v.slug,
      name: g.name,
      version: v.version,
      sizeFormatted: v.sizeFormatted,
      iconUrl: v.iconUrl
    };
  }

  function installHref(slug) {
    var manifest = siteBase() + 'apps/' + encodeURIComponent(slug) + '/manifest.plist';
    return 'itms-services://?action=download-manifest&url=' + encodeURIComponent(manifest);
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  // «Сбер Умный дом (Bulutuy)» -> «Сбер Умный дом»
  function normName(n) {
    return String(n == null ? '' : n).replace(/\s*\([^)]*\)\s*$/, '').trim();
  }

  // Сравнение версий: 8.30.1 > 2.2.13, 26.17.3 > 1.3
  function cmpVer(a, b) {
    var pa = String(a == null ? '' : a).split(/[.\-_+]/);
    var pb = String(b == null ? '' : b).split(/[.\-_+]/);
    var n = Math.max(pa.length, pb.length);
    for (var i = 0; i < n; i++) {
      var x = pa[i] || '0', y = pb[i] || '0';
      var nx = parseInt(x, 10), ny = parseInt(y, 10);
      if (!isNaN(nx) && !isNaN(ny)) {
        if (nx !== ny) return nx - ny;
      } else {
        var s = String(x).localeCompare(String(y));
        if (s) return s;
      }
    }
    return 0;
  }

  // Склеиваем одноимённые приложения в одну карточку с выбором версии.
  function buildGroups(list) {
    var map = {}, groups = [];
    list.forEach(function (a) {
      var nm = normName(a.name);
      // ключ не зависит от пробелов/дефисов: «Альфа Банк» = «Альфа-Банк»
      var key = nm.toLowerCase().replace(/[\s\-–—.,:;'"«»()\/]/g, '');
      if (!map[key]) { map[key] = { name: nm, key: key, versions: [], names: {} }; groups.push(map[key]); }
      map[key].versions.push(a);
      map[key].names[nm] = (map[key].names[nm] || 0) + 1;
    });
    groups.forEach(function (g, i) {
      g.id = i;
      // имя карточки: самое частое, при равенстве — с большим числом заглавных (RUTUBE > Rutube)
      var best = g.name, bestN = -1, bestUp = -1;
      Object.keys(g.names).forEach(function (nm) {
        var cnt = g.names[nm];
        var up = (nm.match(/[A-ZА-ЯЁ]/g) || []).length;
        if (cnt > bestN || (cnt === bestN && up > bestUp)) { best = nm; bestN = cnt; bestUp = up; }
      });
      g.name = best;
      delete g.names;
      g.versions.sort(function (a, b) {
        return cmpVer(b.version, a.version) ||
          String(b.addedAt || '').localeCompare(String(a.addedAt || ''));
      });
      // версия по умолчанию: флаг default:true в каталоге; иначе — самая новая
      var di = -1;
      g.versions.forEach(function (v, i) { if (v['default'] === true && di < 0) di = i; });
      // версия по умолчанию встаёт ПЕРВОЙ в списке версий (её иконка и номер — на карточке)
      if (di > 0) { g.versions.unshift(g.versions.splice(di, 1)[0]); di = 0; }
      g.defIdx = di;
      g.primary = g.versions[0];
      g.sel = di >= 0 ? di : 0;
      g.latest = g.versions.reduce(function (m, v) {
        var d = String(v.addedAt || '');
        return d > m ? d : m;
      }, '');
      g.maxSize = g.versions.reduce(function (m, v) { return Math.max(m, v.size || 0); }, 0);
      g.tags = g.versions.map(function (v) {
        return [v.name, v.searchTags, v.categoryTitle].join(' ');
      }).join(' ').toLowerCase();
    });
    return groups;
  }

  function verButtonHtml(g) {
    var v = g.versions[g.sel || 0];
    return 'v' + esc(v.version || '?') + ' · ' + esc(v.sizeFormatted || '') +
      '<span class="app-card__ver-arrow">\u25BE</span>';
  }

  function cardHtml(g) {
    var p = g.versions[g.sel || 0];
    var multi = g.versions.length > 1;
    var isNew = daysAgo(g.latest) <= NEW_DAYS;
    var ver = multi
      ? '<button type="button" class="app-card__ver" data-ver="' + g.id + '" aria-label="Выбрать версию">' +
          verButtonHtml(g) + '</button>'
      : '<div class="app-card__meta">v' + esc(p.version || '?') + ' · ' + esc(p.sizeFormatted || '') + '</div>';

    return '' +
      '<article class="app-card">' +
        (isNew ? '<span class="app-card__badge">Новое</span>' : '') +
        '<div class="app-card__head">' +
          '<span class="app-card__icon"><img src="' + esc(p.iconUrl) + '" alt="" loading="lazy"></span>' +
          '<div class="app-card__info">' +
            '<div class="app-card__name" title="' + esc(g.name) + '">' + esc(g.name) + '</div>' +
            ver +
          '</div>' +
        '</div>' +
        '<div class="app-card__actions">' +
          '<button class="btn btn-install" data-go="' + g.id + '">Скачать</button>' +
          '<button class="btn btn-ghost btn-mini" data-copy="' + g.id + '" title="Скопировать ссылку">Ссылка</button>' +
          '<button class="btn btn-ghost btn-mini" data-qr="' + g.id + '" title="QR-код">QR</button>' +
        '</div>' +
      '</article>';
  }

  // Какая версия выбрана в карточке
  function chosen(g) {
    return g.versions[g.sel || 0] || g.primary;
  }

  // Раздел карточки: игры — отдельно от приложений
  function secOf(g) {
    return (g.primary && g.primary.category === 'games') ? 'games' : 'apps';
  }

  function matches(g) {
    var q = state.q;
    if (!q) return true;
    return g.name.toLowerCase().indexOf(q) !== -1 || g.tags.indexOf(q) !== -1;
  }

  function sortList(list) {
    if (state.sort === 'recent5' || state.sort === 'new') {
      list.sort(function (a, b) {
        return String(b.latest).localeCompare(String(a.latest)) || a.name.localeCompare(b.name, 'ru');
      });
    } else if (state.sort === 'size-desc') {
      list.sort(function (a, b) { return b.maxSize - a.maxSize; });
    } else if (state.sort === 'size-asc') {
      list.sort(function (a, b) { return a.maxSize - b.maxSize; });
    } else {
      list.sort(function (a, b) { return a.name.localeCompare(b.name, 'ru'); });
    }
    if (state.sort === 'recent5') return list.slice(0, RECENT_N);
    return list;
  }

  /* ---------- группы (карточки внутри карточки) ---------- */
  function dirOf(url) { return String(url).replace(/[^\/]*$/, ''); }

  function groupOf(g) {
    return (g.groupIds || []).map(function (id) { return GROUPS_BY_ID[id]; }).filter(Boolean);
  }

  function membersOf(gd) {
    return GROUPS.filter(function (g) {
      return (g.groupIds || []).indexOf(gd.id) !== -1;
    });
  }

  function groupIcon(gd, members) {
    if (gd.icon) return '<img src="' + esc(gd.icon) + '" alt="" loading="lazy">';
    var ms = members.slice(0, 4);
    return '<span class="group-mosaic">' + ms.map(function (g) {
      var v = g.versions[g.sel || 0];
      return '<img src="' + esc(v.iconUrl) + '" alt="" loading="lazy">';
    }).join('') + '</span>';
  }

  function groupCardHtml(gd, members, open) {
    var body = open
      ? '<div class="group-body">' + members.map(cardHtml).join('') + '</div>'
      : '';
    var n = members.length;
    var meta = (gd.subtitle ? esc(gd.subtitle) + ' · ' : '') +
      n + ' ' + plural(n, 'приложение', 'приложения', 'приложений');
    return '<article class="app-card app-card--group' + (open ? ' is-open' : '') + '"' +
        ' data-group="' + esc(gd.id) + '">' +
      '<button type="button" class="group-head" data-group-toggle="' + esc(gd.id) + '"' +
        ' aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="app-card__icon group-icon">' + groupIcon(gd, members) + '</span>' +
        '<span class="app-card__info">' +
          '<span class="app-card__name">' + esc(gd.title) + '</span>' +
          '<span class="app-card__meta">' + meta + '</span>' +
        '</span>' +
        '<span class="group-arrow">\u25BE</span>' +
      '</button>' + body +
    '</article>';
  }

  // сколько карточек в разделе: группы считаются за одну + свободные карточки
  function nCount(sec) {
    var inGroup = {};
    GROUPS_DEF.forEach(function (gd) {
      gd.members.forEach(function (m) { inGroup[m.key] = true; });
    });
    var cards = GROUPS.filter(function (g) {
      return secOf(g) === sec && !inGroup[g.key] && !(g.groupIds && g.groupIds.length);
    }).length;
    var grs = GROUPS_DEF.filter(function (gd) {
      var ms = membersOf(gd);
      if (!ms.length) return false;
      return (gd.section || secOf(ms[0])) === sec;
    }).length;
    return cards + grs;
  }

  function render() {
    var sec = state.section;
    var q = state.q;

    // карточки, которые лежат внутри какой-нибудь группы
    var inGroup = {};
    GROUPS_DEF.forEach(function (gd) {
      gd.members.forEach(function (m) { inGroup[m.key] = true; });
    });

    var shownGroups = [], shownCards = 0, totalCards = 0, totalGroups = 0;

    GROUPS_DEF.forEach(function (gd) {
      var members = membersOf(gd);
      if (!members.length) return;
      var msec = gd.section || secOf(members[0]);
      if (msec !== sec) return;
      totalGroups++;
      var titleHit = q && gd.title.toLowerCase().indexOf(q) !== -1;
      var hit = q ? members.filter(matches) : members;
      if (q && !titleHit && !hit.length) return;
      var open = !!state.open[gd.id] || (!!q && !!(titleHit || hit.length));
      var show = (!q || titleHit) ? members : hit;
      shownGroups.push(groupCardHtml(gd, show, open));
      if (open) shownCards += show.length; else shownCards += 1;
      totalCards += 1;
    });

    var flatAll = GROUPS.filter(function (g) {
      return secOf(g) === sec && !inGroup[g.key] && !(g.groupIds && g.groupIds.length);
    });
    var list = sortList(flatAll.filter(matches));
    shownCards += list.length;
    totalCards += flatAll.length;

    var html = shownGroups.join('') +
      (list.length ? '<div class="apps">' + list.map(cardHtml).join('') + '</div>' : '');
    if (!html) html = '<div class="empty">Ничего не нашлось. Попробуй другой запрос.</div>';

    container.innerHTML = html;
    document.getElementById('shown-count').textContent = shownCards;
    document.getElementById('total-count').textContent = totalCards;

    document.getElementById('tab-n-apps').textContent = nCount('apps');
    document.getElementById('tab-n-games').textContent = nCount('games');

    document.querySelectorAll('#tabs .tab').forEach(function (t) {
      var on = t.getAttribute('data-sec') === state.section;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    var s = document.getElementById('search');
    s.placeholder = state.section === 'games' ? 'Поиск игры...' : 'Поиск приложения...';
    mount();
  }

  function mount() {
    container.querySelectorAll('[data-go]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var g = GROUPS[+btn.getAttribute('data-go')];
        var v = chosen(g);
        window.location.href = isIOS() ? installHref(v.slug) : buildLink(asApp(g, v));
      });
    });

    container.querySelectorAll('[data-copy]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        var g2 = GROUPS[+btn.getAttribute('data-copy')];
        copyText(buildLink(asApp(g2, chosen(g2))), btn, 'Ссылка');
      });
    });

    container.querySelectorAll('[data-qr]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var g = GROUPS[+btn.getAttribute('data-qr')];
        var v = chosen(g);
        var name = g.name + (g.versions.length > 1 ? ' v' + v.version : '');
        showQr(asApp(g, v), name);
      });
    });

    container.querySelectorAll('[data-ver]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openVerSheet(GROUPS[+btn.getAttribute('data-ver')]);
      });
    });

    container.querySelectorAll('[data-group-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-group-toggle');
        state.open[id] = !state.open[id];
        render();
      });
    });
  }

  /* ---------- окно выбора версии ---------- */
  function openVerSheet(g) {
    var modal = document.getElementById('ver-modal');
    var list = document.getElementById('ver-list');
    document.getElementById('ver-title').textContent = g.name;
    document.getElementById('ver-sub').textContent = g.versions.length + ' ' +
      plural(g.versions.length, 'версия', 'версии', 'версий');

    list.innerHTML = g.versions.map(function (v, i) {
      var active = (i === (g.sel || 0));
      var isDef = (i === g.defIdx);
      return '<button type="button" class="ver-item' + (active ? ' is-active' : '') + '" data-i="' + i + '">' +
        '<span class="ver-item__icon"><img src="' + esc(v.iconUrl) + '" alt="" loading="lazy"></span>' +
        '<span class="ver-item__body">' +
          '<span class="ver-item__name">' + esc(normName(v.name)) + ' <b>v' + esc(v.version || '?') + '</b>' +
            (isDef ? ' <span class="ver-item__def">по умолчанию</span>' : '') + '</span>' +
          '<span class="ver-item__meta">' + esc(v.sizeFormatted || '') +
            ' · добавлено ' + esc(formatDate(v.addedAt)) + '</span>' +
        '</span>' +
        '<span class="ver-item__check">' + (active ? '\u2713' : '') + '</span>' +
      '</button>';
    }).join('');

    list.querySelectorAll('[data-i]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        g.sel = parseInt(btn.getAttribute('data-i'), 10) || 0;
        closeVerSheet();
        updateVerButton(g);
      });
    });

    modal.classList.remove('hidden');
    document.body.classList.add('no-scroll');
    document.getElementById('ver-close').onclick = closeVerSheet;
    modal.onclick = function (e) { if (e.target === modal) closeVerSheet(); };
  }

  function closeVerSheet() {
    document.getElementById('ver-modal').classList.add('hidden');
    document.body.classList.remove('no-scroll');
  }

  function updateVerButton(g) {
    var btn = container.querySelector('[data-ver="' + g.id + '"]');
    if (btn) btn.innerHTML = verButtonHtml(g);
  }

  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
    return many;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    var p = String(iso).split('-');
    if (p.length !== 3) return iso;
    return p[2] + '.' + p[1] + '.' + p[0];
  }

  /* ---------- ссылки и QR ---------- */
  function copyText(url, btn, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        flash(btn, label);
      }).catch(function () { fallbackCopy(url, btn, label); });
    } else {
      fallbackCopy(url, btn, label);
    }
  }

  function fallbackCopy(url, btn, label) {
    var ta = document.createElement('textarea');
    ta.value = url;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    flash(btn, label);
  }

  function flash(btn, label) {
    btn.classList.add('copied');
    btn.textContent = '✓';
    setTimeout(function () { btn.classList.remove('copied'); btn.textContent = label; }, 1600);
  }

  // Библиотека QR подгружается один раз и только когда её действительно попросили.
  var qrPromise = null;
  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    if (qrPromise) return qrPromise;
    qrPromise = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = siteBase() + QR_LIB;
      s.onload = function () { res(window.qrcode); };
      s.onerror = function () { rej(new Error('qr lib')); };
      document.head.appendChild(s);
    });
    return qrPromise;
  }

  function showQr(app, name) {
    var modal = document.getElementById('qr-modal');
    document.getElementById('qr-title').textContent = name;
    var img = document.getElementById('qr-image');
    var hint = document.getElementById('qr-hint');
    var url = buildLink(app);

    img.removeAttribute('src');
    img.style.display = '';
    hint.textContent = 'Код действует 10 минут, потом перестаёт работать. Наведите камеру телефона, чтобы начать установку.';
    modal.classList.remove('hidden');
    document.getElementById('qr-close').onclick = function () { hideQr(); };
    modal.onclick = function (e) { if (e.target === modal) hideQr(); };

    loadQr().then(function (lib) {
      var q = lib(0, 'M');
      q.addData(url);
      q.make();
      img.src = 'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }));
    }).catch(function () {
      img.style.display = 'none';
      hint.textContent = 'Не удалось построить QR-код. Нажми «Скопировать ссылку» и отправь её на телефон.';
    });
  }

  function hideQr() {
    document.getElementById('qr-modal').classList.add('hidden');
  }

  document.getElementById('search').addEventListener('input', function (e) {
    state.q = (e.target.value || '').toLowerCase().trim();
    render();
  });
  document.querySelectorAll('#tabs .tab').forEach(function (t) {
    t.addEventListener('click', function () {
      var sec = t.getAttribute('data-sec');
      if (sec === state.section) return;
      state.section = sec;
      document.getElementById('search').value = '';
      state.q = '';
      if (history.replaceState) history.replaceState(null, '', sec === 'games' ? '#games' : location.pathname + location.search);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      render();
    });
  });
  document.getElementById('sort').addEventListener('change', function (e) {
    state.sort = e.target.value;
    render();
  });

  function loadGroups(cb) {
    var url = dirOf(window.CATALOG_URL || 'catalog.json') + 'groups.json';
    fetch(url, { cache: 'no-cache' }).then(function (r) {
      return r.ok ? r.json() : [];
    }).then(function (x) {
      cb(Array.isArray(x) ? x : ((x && x.groups) || []));
    }).catch(function () { cb([]); });
  }

  // Каталог отдаёт gate.js после входа (window.GATE_READY). Без пароля адреса нет.
  Promise.resolve(window.GATE_READY || window.CATALOG_URL || 'catalog.json')
    .then(function (u) { window.CATALOG_URL = u; return fetch(u, { cache: 'no-store' }); })
    .then(function (r) { return r.json(); }).then(function (list) {
    GROUPS = buildGroups((Array.isArray(list) ? list : []).filter(function (a) { return !a.hidden; }));
    GROUPS.forEach(function (g, i) { g.id = i; });
    var byKey = {};
    GROUPS.forEach(function (g) { if (!byKey[g.key]) byKey[g.key] = g; });

    loadGroups(function (list2) {
      GROUPS_DEF = list2.map(function (gd, i) {
        gd = Object.assign({}, gd);
        gd.id = gd.id || ('g' + i);
        gd.members = (gd.members || []).map(function (m) {
          return (typeof m === 'string') ? { key: m } : m;
        });
        return gd;
      }).filter(function (gd) { return gd.title; })
        .sort(function (a, b) { return (a.order || 0) - (b.order || 0); });

      GROUPS_BY_ID = {};
      GROUPS_DEF.forEach(function (gd) {
        GROUPS_BY_ID[gd.id] = gd;
        gd.members.forEach(function (m) {
          var g = byKey[m.key];
          if (!g) return;
          if (!g.groupIds) g.groupIds = [];
          g.groupIds.push(gd.id);
        });
      });
      render();
    });
  }).catch(function () {
    container.innerHTML = '<div class="empty">Не удалось загрузить каталог.</div>';
  });
})();
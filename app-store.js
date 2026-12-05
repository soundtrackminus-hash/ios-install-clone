(function () {
  'use strict';

  var container = document.getElementById('apps-container');
  var GROUPS = [];
  var NEW_DAYS = 7;
  var RECENT_N = 5;

  var state = { q: '', sort: 'default', section: (location.hash === '#games' ? 'games' : 'apps') };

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

  function workerBase() {
    var w = window.QR_WORKER || '';
    return (w && !/_REPLACE_/.test(w)) ? w.replace(/\/+$/, '') : '';
  }

  // Выпустить ссылку на 10 минут у воркера.
  function mintLink(slug) {
    var w = workerBase();
    if (!w) return Promise.reject(new Error('worker не настроен'));
    return fetch(w + '/api/link/' + encodeURIComponent(slug)).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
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
      if (!map[key]) { map[key] = { name: nm, versions: [], names: {} }; groups.push(map[key]); }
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
      g.primary = g.versions[0];          // последняя версия — по умолчанию
      g.sel = 0;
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

  function render() {
    var base = GROUPS.filter(function (g) { return secOf(g) === state.section; });
    var list = sortList(base.filter(matches));
    var html = list.length
      ? '<div class="apps">' + list.map(cardHtml).join('') + '</div>'
      : '<div class="empty">Ничего не нашлось. Попробуй другой запрос.</div>';

    container.innerHTML = html;
    document.getElementById('shown-count').textContent = list.length;
    document.getElementById('total-count').textContent = base.length;

    var nApps = GROUPS.filter(function (g) { return secOf(g) === 'apps'; }).length;
    var nGames = GROUPS.filter(function (g) { return secOf(g) === 'games'; }).length;
    document.getElementById('tab-n-apps').textContent = nApps;
    document.getElementById('tab-n-games').textContent = nGames;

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
        if (!workerBase()) { btn.textContent = 'Сервер не настроен'; return; }
        var old = btn.textContent;
        btn.textContent = 'Готовим...';
        btn.disabled = true;
        mintLink(v.slug).then(function (r) {
          window.location.href = r.url;
        }).catch(function (err) {
          btn.textContent = 'Ошибка: ' + err.message;
          btn.disabled = false;
          setTimeout(function () { btn.textContent = old; }, 2500);
        });
      });
    });

    container.querySelectorAll('[data-copy]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        var g = GROUPS[+btn.getAttribute('data-copy')];
        var v = chosen(g);
        var label = 'Ссылка';
        if (!workerBase()) { btn.textContent = 'Нет сервера'; return; }
        btn.textContent = '...';
        mintLink(v.slug).then(function (r) {
          copyText(r.url, btn, label);
        }).catch(function () {
          btn.textContent = 'Ошибка';
          setTimeout(function () { btn.textContent = label; }, 2500);
        });
      });
    });

    container.querySelectorAll('[data-qr]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var g = GROUPS[+btn.getAttribute('data-qr')];
        var v = chosen(g);
        var name = g.name + (g.versions.length > 1 ? ' v' + v.version : '');
        showQr(v.slug, name);
      });
    });

    container.querySelectorAll('[data-ver]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openVerSheet(GROUPS[+btn.getAttribute('data-ver')]);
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
      return '<button type="button" class="ver-item' + (active ? ' is-active' : '') + '" data-i="' + i + '">' +
        '<span class="ver-item__icon"><img src="' + esc(v.iconUrl) + '" alt="" loading="lazy"></span>' +
        '<span class="ver-item__body">' +
          '<span class="ver-item__name">' + esc(normName(v.name)) + ' <b>v' + esc(v.version || '?') + '</b></span>' +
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

  function showQr(slug, name) {
    var modal = document.getElementById('qr-modal');
    document.getElementById('qr-title').textContent = name;
    var img = document.getElementById('qr-image');
    var hint = document.getElementById('qr-hint');
    var worker = workerBase();
    if (!worker) {
      img.style.display = 'none';
      hint.textContent = 'Генерация QR-кода недоступна (сервер не настроен).';
      modal.classList.remove('hidden');
      document.getElementById('qr-close').onclick = hideQr;
      modal.onclick = function (e) { if (e.target === modal) hideQr(); };
      return;
    }
    img.style.display = '';
    hint.textContent = 'Код действует 10 минут, потом перестаёт работать. Наведите камеру телефона, чтобы начать установку.';
    img.src = worker + '/api/qr/' + encodeURIComponent(slug) + '.svg?t=' + Date.now();
    modal.classList.remove('hidden');
    document.getElementById('qr-close').onclick = hideQr;
    modal.onclick = function (e) { if (e.target === modal) hideQr(); };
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

  fetch(window.CATALOG_URL || 'catalog.json').then(function (r) { return r.json(); }).then(function (list) {
    GROUPS = buildGroups((Array.isArray(list) ? list : []).filter(function (a) { return !a.hidden; }));
    render();
  }).catch(function () {
    container.innerHTML = '<div class="empty">Не удалось загрузить каталог.</div>';
  });
})();
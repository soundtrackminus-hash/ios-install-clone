(function () {
  'use strict';

  var container = document.getElementById('apps-container');
  var chipsEl = document.getElementById('chips');
  var APPS = [];
  var RECENT_DAYS = 30;
  var NEW_DAYS = 7;

  var CATS = [
    ['banks', '\u{1F3E6}', 'Банки и финансы'],
    ['social', '\u{1F4AC}', 'Соцсети и мессенджеры'],
    ['video', '\u{1F3AC}', 'Кино и видео'],
    ['music', '\u{1F3B5}', 'Музыка и аудио'],
    ['shop', '\u{1F6D2}', 'Покупки и доставка'],
    ['auto', '\u{1F697}', 'Транспорт и авто'],
    ['games', '\u{1F3AE}', 'Игры'],
    ['vpn', '\u{1F6E1}', 'VPN и доступ'],
    ['edu', '\u{1F4DA}', 'Образование и книги'],
    ['health', '\u{1F9D8}', 'Здоровье и спорт'],
    ['tools', '\u{1F9F0}', 'Сервисы и утилиты']
  ];

  var state = { q: '', cat: 'all', sort: 'default' };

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

  function cardHtml(app) {
    var slug = encodeURIComponent(app.slug);
    var isNew = daysAgo(app.addedAt) <= NEW_DAYS;
    return '' +
      '<article class="app-card">' +
        (isNew ? '<span class="app-card__badge">Новое</span>' : '') +
        '<div class="app-card__head">' +
          '<span class="app-card__icon"><img src="' + esc(app.iconUrl) + '" alt="" loading="lazy"></span>' +
          '<div class="app-card__info">' +
            '<div class="app-card__name" title="' + esc(app.name) + '">' + esc(app.name) + '</div>' +
            '<div class="app-card__meta">v' + esc(app.version || '?') + ' · ' + esc(app.sizeFormatted || '') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="app-card__actions">' +
          '<button class="btn btn-install" data-go="' + slug + '">Скачать и установить</button>' +
          '<div class="btn-row">' +
            '<button class="btn btn-ghost" data-copy="' + slug + '" data-label="Скопировать ссылку">Скопировать ссылку</button>' +
            '<button class="btn btn-ghost" data-qr="' + slug + '" data-qrname="' + esc(app.name) + '">QR-код</button>' +
          '</div>' +
        '</div>' +
      '</article>';
  }

  function matches(a) {
    if (state.cat === 'recent' && daysAgo(a.addedAt) > RECENT_DAYS) return false;
    if (state.cat !== 'all' && state.cat !== 'recent' && a.category !== state.cat) return false;
    var q = state.q;
    if (!q) return true;
    return (a.name || '').toLowerCase().indexOf(q) !== -1 ||
           (a.searchTags || '').toLowerCase().indexOf(q) !== -1 ||
           (a.categoryTitle || '').toLowerCase().indexOf(q) !== -1;
  }

  function sortList(list) {
    if (state.sort === 'new') {
      list.sort(function (a, b) { return String(b.addedAt || '').localeCompare(String(a.addedAt || '')) ||
                                        (a.name || '').localeCompare(b.name || '', 'ru'); });
    } else if (state.sort === 'name-asc') {
      list.sort(function (a, b) { return (a.name || '').localeCompare(b.name || '', 'ru'); });
    } else if (state.sort === 'size-desc') {
      list.sort(function (a, b) { return (b.size || 0) - (a.size || 0); });
    } else if (state.sort === 'size-asc') {
      list.sort(function (a, b) { return (a.size || 0) - (b.size || 0); });
    }
    return list;
  }

  function renderChips() {
    var parts = [];
    parts.push('<button class="chip' + (state.cat === 'all' ? ' is-active' : '') + '" data-cat="all">Все' +
      '<span class="chip__count">' + APPS.length + '</span></button>');
    var recentCount = APPS.filter(function (a) { return daysAgo(a.addedAt) <= RECENT_DAYS; }).length;
    parts.push('<button class="chip' + (state.cat === 'recent' ? ' is-active' : '') + '" data-cat="recent">\u2728 Недавние' +
      '<span class="chip__count">' + recentCount + '</span></button>');
    CATS.forEach(function (c) {
      var n = APPS.filter(function (a) { return a.category === c[0]; }).length;
      if (!n) return;
      parts.push('<button class="chip' + (state.cat === c[0] ? ' is-active' : '') + '" data-cat="' + c[0] + '">' +
        c[1] + ' ' + esc(c[2]) + '<span class="chip__count">' + n + '</span></button>');
    });
    chipsEl.innerHTML = parts.join('');
    chipsEl.querySelectorAll('[data-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.cat = btn.getAttribute('data-cat');
        renderChips();
        render();
      });
    });
  }

  function render() {
    var list = sortList(APPS.filter(matches));
    var html = '';

    if (!list.length) {
      html = '<div class="empty">Ничего не нашлось. Попробуй другой запрос или раздел.</div>';
    } else if (state.cat === 'all' && !state.q && state.sort === 'default') {
      // сгруппировать по разделам
      var byCat = {};
      list.forEach(function (a) { (byCat[a.category] = byCat[a.category] || []).push(a); });
      CATS.forEach(function (c) {
        var group = byCat[c[0]];
        if (!group || !group.length) return;
        html += '<section class="section">' +
          '<h2 class="section__title"><span>' + c[1] + ' ' + esc(c[2]) + '</span>' +
          '<span class="section__count">' + group.length + '</span></h2>' +
          '<div class="apps">' + group.map(cardHtml).join('') + '</div></section>';
      });
    } else {
      html = '<div class="apps">' + list.map(cardHtml).join('') + '</div>';
    }

    container.innerHTML = html;
    document.getElementById('shown-count').textContent = list.length;
    document.getElementById('total-count').textContent = APPS.length;
    mount();
  }

  function mount() {
    container.querySelectorAll('[data-go]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var slug = decodeURIComponent(btn.getAttribute('data-go'));
        if (!workerBase()) { btn.textContent = 'Сервер не настроен'; return; }
        var old = btn.textContent;
        btn.textContent = 'Готовим ссылку...';
        btn.disabled = true;
        mintLink(slug).then(function (r) {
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
        var slug = decodeURIComponent(btn.getAttribute('data-copy'));
        var label = btn.getAttribute('data-label');
        if (!workerBase()) { btn.textContent = 'Сервер не настроен'; return; }
        btn.textContent = 'Готовим ссылку...';
        mintLink(slug).then(function (r) {
          copyText(r.url, btn, label);
        }).catch(function (err) {
          btn.textContent = 'Ошибка: ' + err.message;
          setTimeout(function () { btn.textContent = label; }, 2500);
        });
      });
    });

    container.querySelectorAll('[data-qr]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        showQr(btn.getAttribute('data-qr'), btn.getAttribute('data-qrname'));
      });
    });
  }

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
    btn.textContent = '✓ Скопировано';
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
  document.getElementById('sort').addEventListener('change', function (e) {
    state.sort = e.target.value;
    render();
  });

  fetch(window.CATALOG_URL || 'catalog.json').then(function (r) { return r.json(); }).then(function (list) {
    APPS = Array.isArray(list) ? list : [];
    renderChips();
    render();
  }).catch(function () {
    container.innerHTML = '<div class="empty">Не удалось загрузить каталог.</div>';
  });
})();
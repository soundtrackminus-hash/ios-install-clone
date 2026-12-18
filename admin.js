/* Админка клона ios-install: правки каталога коммитами в GitHub, статистика из воркера.
   Токен живёт только в этом браузере. Ничего не уходит, кроме api.github.com и воркера. */
(function () {
  'use strict';

  var DEFAULTS = {
    repo: 'soundtrackminus-hash/ios-install-clone',
    branch: 'main',
    pages: 'https://soundtrackminus-hash.github.io/ios-install-clone',
    worker: 'https://ios-install-qr.smoothe.workers.dev',
    catalog: 'catalog.json',
    main: 'https://soundtrackminus-hash.github.io/ios-install/catalog.json',
  };
  var CATS = ['catalog.json', 'catalog-other.json', 'catalog-soundtrackminus.json', 'catalog-sharleen.json'];
  var T_CAT = 'cloneAdminTok', T_SES = 'cloneAdminTokSession', T_CFG = 'cloneAdminCfg';
  var CFG = Object.assign({}, DEFAULTS, safeParse(localStorage.getItem(T_CFG)) || {});
  var TOKEN = localStorage.getItem(T_CAT) || sessionStorage.getItem(T_SES) || '';
  var USER = '';
  var CAT = null;          // текущий каталог (массив)
  // Имя файла каталога выводится из пароля (см. gate.js): без пароля файла в репозитории
  // не найти. Префикс кладёт gate.js в window.CATALOG_PREFIX после разблокировки.
  function catFile() {
    return (window.CATALOG_PREFIX ? window.CATALOG_PREFIX + '.' : '') + CFG.catalog;
  }
  var CAT_FILE = CFG.catalog;   // только для показа в настройках и экспорта
  var SHA = '';            // sha файла каталога
  var SELECTED = new Set();
  var MAIN_CAT = null;

  /* ---------- утилиты ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }
  function safeParse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtSize(n) {
    if (!n || isNaN(n)) return '—';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' КБ';
    return (n / 1048576).toFixed(1) + ' МБ';
  }
  function toast(msg, kind) {
    var host = $('#toast-host');
    var d = document.createElement('div');
    d.className = 'toast' + (kind ? ' ' + kind : '');
    d.textContent = msg;
    host.appendChild(d);
    setTimeout(function () { d.remove(); }, kind === 'err' ? 6500 : 3200);
  }
  function b64ToText(b64) {
    var bin = atob(String(b64).replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function textToB64(str) {
    var bytes = new TextEncoder().encode(str);
    var chunk = 0x8000, out = '';
    for (var i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(out);
  }
  function bytesToB64(bytes) {
    var chunk = 0x8000, out = '';
    for (var i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(out);
  }

  /* ---------- GitHub API ---------- */
  function gh(path, opts) {
    opts = opts || {};
    var url = /^https?:/.test(path) ? path : 'https://api.github.com' + path;
    var h = Object.assign({
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    }, opts.headers || {});
    if (TOKEN) h['Authorization'] = 'Bearer ' + TOKEN;
    if (opts.body && !h['Content-Type']) h['Content-Type'] = 'application/json';
    return fetch(url, Object.assign({}, opts, { headers: h }));
  }
  function ghJson(path, opts) {
    return gh(path, opts).then(function (r) {
      return r.text().then(function (t) {
        var j = safeParse(t);
        if (!r.ok) {
          var m = (j && j.message) ? j.message : ('HTTP ' + r.status);
          throw new Error(m);
        }
        return j;
      });
    });
  }
  function fileUrl(file) { return '/repos/' + CFG.repo + '/contents/' + file; }
  function getFile(file, ref) {
    return ghJson(fileUrl(file) + (ref ? '?ref=' + encodeURIComponent(ref) : '')).then(function (j) {
      if (Array.isArray(j)) throw new Error('это папка, а не файл');
      return { sha: j.sha, text: b64ToText(j.content) };
    });
  }
  function putFile(file, text, message, sha) {
    var body = { message: message, content: textToB64(text), branch: CFG.branch };
    if (sha) body.sha = sha;
    return ghJson(fileUrl(file), { method: 'PUT', body: JSON.stringify(body) });
  }
  function putBinary(file, bytes, message, sha) {
    var body = { message: message, content: bytesToB64(bytes), branch: CFG.branch };
    if (sha) body.sha = sha;
    return ghJson(fileUrl(file), { method: 'PUT', body: JSON.stringify(body) });
  }
  function delFile(file, message, sha) {
    return ghJson(fileUrl(file), { method: 'DELETE', body: JSON.stringify({ message: message, sha: sha, branch: CFG.branch }) });
  }

  /* ---------- вход ---------- */
  function updateWho() {
    $('#who').textContent = TOKEN ? ('вошла: ' + (USER || '…')) : 'не вошла';
    $('#who').className = 'pill' + (TOKEN ? ' ok' : '');
    $('#branch-pill').textContent = CFG.branch;
    $('#btn-logout').classList.toggle('hidden', !TOKEN);
  }
  function login(tok, remember) {
    TOKEN = tok;
    return ghJson('/repos/' + CFG.repo).then(function (j) {
      if (!(j.permissions && j.permissions.push)) throw new Error('у токена нет прав на запись в ' + CFG.repo);
      USER = (j.owner && j.owner.login) || 'ok';
      if (remember) { localStorage.setItem(T_CAT, tok); sessionStorage.removeItem(T_SES); }
      else { sessionStorage.setItem(T_SES, tok); localStorage.removeItem(T_CAT); }
      $('#login').classList.add('hidden');
      $('#panel').classList.remove('hidden');
      updateWho();
      loadCatalog();
    });
  }
  function logout() {
    TOKEN = ''; USER = ''; CAT = null;
    localStorage.removeItem(T_CAT); sessionStorage.removeItem(T_SES);
    $('#login').classList.remove('hidden');
    $('#panel').classList.add('hidden');
    updateWho();
  }

  /* ---------- загрузка каталога ---------- */
  // Ждём разблокировку экрана входа: только после неё известно имя файла каталога.
  function gateReady() {
    return Promise.resolve(window.GATE_READY).catch(function () {});
  }
  function loadCatalog() {
    return gateReady().then(function () {
      return getFile(catFile());
    }).then(function (f) {
      SHA = f.sha;
      CAT = safeParse(f.text);
      if (!Array.isArray(CAT)) throw new Error('каталог не массив');
      fillCatSelects();
      renderList();
    }).catch(function (e) { toast('Каталог: ' + e.message, 'err'); });
  }
  function saveCatalog(msg) {
    var text = JSON.stringify(CAT, null, 1) + '\n';
    return putFile(catFile(), text, msg, SHA).then(function (r) {
      SHA = (r.content && r.content.sha) || SHA;
      toast('Сохранено: ' + msg, 'ok');
    }).catch(function (e) {
      if (/does not match|conflict|422/i.test(e.message)) {
        return loadCatalog().then(function () { toast('Каталог изменился, обновите правку', 'err'); });
      }
      toast('Ошибка сохранения: ' + e.message, 'err');
      throw e;
    });
  }

  function catOf(e) { return e.categoryTitle || e.category || ''; }
  function fillCatSelects() {
    var seen = {};
    (CAT || []).forEach(function (e) { if (e.categoryTitle) seen[e.categoryTitle] = e.category; });
    [['#f-cat', 'все категории'], ['#bulk-cat', 'сменить категорию…']].forEach(function (p) {
      var sel = $(p[0]); if (!sel) return;
      var cur = sel.value;
      sel.innerHTML = '<option value="">' + p[1] + '</option>' + Object.keys(seen).sort().map(function (t) {
        return '<option value="' + esc(seen[t]) + '">' + esc(t) + '</option>';
      }).join('');
      sel.value = cur;
    });
    var ec = $('#e-cat');
    if (ec) {
      ec.innerHTML = Object.keys(seen).sort().map(function (t) {
        return '<option value="' + esc(seen[t]) + '">' + esc(t) + '</option>';
      }).join('');
    }
  }

  function filtered() {
    var q = $('#q').value.trim().toLowerCase();
    var c = $('#f-cat').value, fl = $('#f-flag').value;
    return (CAT || []).map(function (e, i) { return { e: e, i: i }; }).filter(function (o) {
      var e = o.e;
      if (c && e.category !== c) return false;
      if (fl === 'visible' && e.hidden) return false;
      if (fl === 'hidden' && !e.hidden) return false;
      if (!q) return true;
      return [e.name, e.slug, e.description, e.bundleId, (e.searchTags || '')].join(' ').toLowerCase().indexOf(q) !== -1;
    });
  }

  function renderList() {
    var rows = filtered();
    $('#cnt').textContent = rows.length + ' из ' + (CAT || []).length;
    $('#list').innerHTML = rows.map(function (o) {
      var e = o.e;
      return '<div class="app' + (e.hidden ? ' hid' : '') + (SELECTED.has(o.i) ? ' sel' : '') + '" data-row="' + o.i + '">' +
        '<input type="checkbox" class="gchk" data-sel="' + o.i + '"' + (SELECTED.has(o.i) ? ' checked' : '') + '>' +
        '<img loading="lazy" src="' + esc(iconAbs(e)) + '" alt="" onerror="this.style.visibility=\'hidden\'">' +
        '<div class="meta"><div class="nm">' + esc(e.name) + '</div>' +
        '<div class="sub">' + esc(e.slug) + ' · ' + esc(catOf(e) || 'без категории') + ' · ' + fmtSize(e.size || e.ipaSize) + '</div></div>' +
        (e.hidden ? '<span class="tag warn">скрыта</span>' : '') +
        '<button class="sm" data-link="' + o.i + '" title="ссылка и QR">🔗</button>' +
        '<button class="sm" data-edit="' + o.i + '">✎</button>' +
        '<button class="sm danger" data-del="' + o.i + '">✕</button>' +
        '</div>';
    }).join('') || '<div class="card muted">Ничего не нашлось.</div>';
    $('#bulk').style.display = SELECTED.size ? 'flex' : 'none';
    $('#bulk-n').textContent = SELECTED.size + ' выбрано';
  }
  function iconAbs(e) {
    var u = e.iconUrl || e.icon || '';
    if (!u) return '';
    if (/^https?:/.test(u)) return u;
    return CFG.pages.replace(/\/$/, '') + '/' + u.replace(/^\//, '');
  }

  /* ---------- модалка ---------- */
  function modal(title, bodyHtml, onOpen) {
    $('#overlay').classList.remove('hidden');
    var host = $('#modal-host');
    host.innerHTML = '<div class="modal"><div class="inner"><h2>' + esc(title) + '</h2>' + bodyHtml + '</div></div>';
    var close = function () { host.innerHTML = ''; $('#overlay').classList.add('hidden'); };
    $('#overlay').onclick = close;
    $$('[data-close]', host).forEach(function (b) { b.onclick = close; });
    if (onOpen) onOpen(host, close);
    return { close: close, host: host };
  }

  function editModal(idx) {
    var isNew = idx == null;
    var e = isNew ? { slug: '', name: '', description: '', category: '', categoryTitle: '', version: '', bundleId: '', size: '', iconUrl: '', downloadUrl: '', manifestUrl: '', searchTags: '', addedAt: new Date().toISOString().slice(0, 10) }
      : (CAT[idx] && Object.assign({}, CAT[idx])) || null;
    if (!e) return;
    var cats = {};
    (CAT || []).forEach(function (x) { if (x.categoryTitle) cats[x.categoryTitle] = x.category; });

    // все версии этого же приложения (по ключу карточки на сайте)
    var sib = [];
    if (!isNew && e.name) {
      var ek = appKey(e.name);
      (CAT || []).forEach(function (x, i) { if (appKey(x.name) === ek) sib.push({ i: i, e: x }); });
    }
    var defBlock = '';
    if (sib.length > 1) {
      var anyDef = sib.some(function (x) { return x.e['default'] === true; });
      defBlock = '<div class="field"><label>Версия по умолчанию на карточке сайта</label>' +
        '<div style="border:1px solid var(--line);border-radius:12px;padding:6px">' +
        sib.map(function (x) {
          return '<label class="row chk" style="gap:8px;padding:5px 6px;margin:0">' +
            '<input type="radio" name="e-def" value="' + x.i + '"' + (x.e['default'] === true ? ' checked' : '') + '>' +
            '<span style="color:var(--txt);font-size:14px">v' + esc(x.e.version || '?') + '</span>' +
            '<span class="muted" style="font-size:12px">' + esc(x.e.addedAt || '') + ' · ' + fmtSize(x.e.size || x.e.ipaSize) + '</span>' +
          '</label>';
        }).join('') +
        '<label class="row chk" style="gap:8px;padding:5px 6px;margin:0">' +
          '<input type="radio" name="e-def" value="-1"' + (anyDef ? '' : ' checked') + '>' +
          '<span style="color:var(--txt);font-size:14px">самая новая (авто)</span>' +
        '</label></div></div>';
    }
    var html =
      '<div class="grid2">' +
        '<div class="field"><label>Название (как на карточке)</label><input id="e-name" value="' + esc(e.name) + '"></div>' +
        '<div class="field"><label>Слаг (латиницей)</label><input id="e-slug" value="' + esc(e.slug) + '"' + (isNew ? '' : ' readonly') + '></div>' +
      '</div>' +
      '<div class="field"><label>Описание</label><textarea id="e-desc">' + esc(e.description || '') + '</textarea></div>' +
      '<div class="grid2">' +
        '<div class="field"><label>Категория</label><select id="e-cat">' + Object.keys(cats).sort().map(function (t) {
            return '<option value="' + esc(cats[t]) + '"' + (e.category === cats[t] ? ' selected' : '') + '>' + esc(t) + '</option>';
          }).join('') + '</select></div>' +
        '<div class="field"><label>Новая категория (заголовок)</label><input id="e-catt" value="' + esc(e.categoryTitle || '') + '" placeholder="напр. Банки и финансы"></div>' +
      '</div>' +
      defBlock +
      '<div class="grid2">' +
        '<div class="field"><label>Версия</label><input id="e-ver" value="' + esc(e.version || '') + '"></div>' +
        '<div class="field"><label>Bundle ID</label><input id="e-bid" value="' + esc(e.bundleId || '') + '"></div>' +
      '</div>' +
      '<div class="grid2">' +
        '<div class="field"><label>Размер, байт</label><input id="e-size" value="' + esc(e.size || e.ipaSize || '') + '"></div>' +
        '<div class="field"><label>Дата добавления</label><input id="e-ad" value="' + esc(e.addedAt || '') + '"></div>' +
      '</div>' +
      '<div class="field"><label>Ссылка на IPA</label><input id="e-dl" value="' + esc(e.downloadUrl || '') + '"></div>' +
      '<div class="field"><label>Иконка (путь или URL)</label><input id="e-icon" value="' + esc(e.iconUrl || e.icon || '') + '"></div>' +
      '<div class="field"><label>Манифест</label><input id="e-man" value="' + esc(e.manifestUrl || '') + '"></div>' +
      '<div class="field"><label>Теги поиска (через пробел)</label><input id="e-tags" value="' + esc(e.searchTags || '') + '"></div>' +
      '<label class="chk row" style="gap:6px"><input type="checkbox" id="e-hid"' + (e.hidden ? ' checked' : '') + '> ' + (sib.length > 1 ? 'скрыть эту версию с сайта (остальные версии останутся)' : 'скрыть карточку с сайта') + '</label>' +
      '<div class="field"><label>Видимость на сайте — быстро</label>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
          (sib.length > 1 ? '<button type="button" class="sm" id="e-only-ver">Только эта версия</button>' : '') +
          '<button type="button" class="sm" id="e-only-app">Только это приложение</button>' +
          '<button type="button" class="sm" id="e-show-all">Показать всё</button>' +
        '</div>' +
        '<p class="muted" style="font-size:12px;margin:6px 0 0">Применяется сразу и сохраняется в каталог. «Только это приложение» скрывает все остальные карточки — вернуть можно кнопкой «Показать всё».</p></div>' +
      '<div class="row" style="margin-top:12px">' +
        '<button class="primary" id="e-save">Сохранить</button>' +
        '<button data-close>Отмена</button>' +
        (isNew ? '' : '<span class="spacer"></span><button class="danger sm" id="e-del">Удалить</button>') +
      '</div>';

    modal(isNew ? 'Новая карточка' : ('Правка · ' + e.name), html, function (host, close) {
      function collect() {
        var o = Object.assign({}, e);
        o.name = $('#e-name', host).value.trim();
        o.slug = $('#e-slug', host).value.trim();
        o.description = $('#e-desc', host).value.trim();
        o.categoryTitle = $('#e-catt', host).value.trim();
        o.category = $('#e-cat', host).value || e.category || '';
        o.version = $('#e-ver', host).value.trim();
        o.bundleId = $('#e-bid', host).value.trim();
        var sz = parseInt($('#e-size', host).value, 10);
        if (!isNaN(sz)) o.size = sz;
        o.addedAt = $('#e-ad', host).value.trim();
        o.downloadUrl = $('#e-dl', host).value.trim();
        var ic = $('#e-icon', host).value.trim();
        if (ic) o.iconUrl = ic;
        o.manifestUrl = $('#e-man', host).value.trim();
        o.searchTags = $('#e-tags', host).value.trim();
        o.hidden = $('#e-hid', host).checked;
        return o;
      }
      $('#e-save', host).onclick = function () {
        var o = collect();
        if (!o.slug || !/^[a-z0-9-]{1,64}$/.test(o.slug)) return toast('Слаг: только латиница, цифры и дефис', 'err');
        if (!o.name) return toast('Нужно название', 'err');
        if (!o.categoryTitle) { o.categoryTitle = o.category || 'Прочее'; if (!o.category) o.category = 'other'; }
        if (!o.manifestUrl) o.manifestUrl = CFG.pages.replace(/\/$/, '') + '/apps/' + o.slug + '/manifest.plist';
        if (!o.iconUrl) o.iconUrl = 'icons/' + o.slug + '.png';
        if (isNew) {
          if ((CAT || []).some(function (x) { return x.slug === o.slug; })) return toast('Такой слаг уже есть', 'err');
          CAT.push(o);
        } else {
          CAT[idx] = o;
        }
        // версия по умолчанию: снимаем флаг со всех версий, ставим на выбранную
        var pick = $('input[name="e-def"]:checked', host);
        if (sib.length > 1) {
          var pi = pick ? +pick.value : -1;
          sib.forEach(function (x) { delete CAT[x.i]['default']; });
          if (pi >= 0) CAT[pi]['default'] = true;
        }
        var ensureManifest = isNew ? ensureManifestFor(o) : Promise.resolve();
        $('#e-save', host).disabled = true;
        ensureManifest.then(function () { return saveCatalog((isNew ? 'Добавлена карточка: ' : 'Правка карточки: ') + o.name); })
          .then(function () { renderList(); close(); })
          .catch(function () { $('#e-save', host).disabled = false; });
      };
      var d = $('#e-del', host);
      if (d) d.onclick = function () {
        if (!confirm('Удалить карточку «' + e.name + '» из каталога?')) return;
        CAT.splice(idx, 1);
        saveCatalog('Удалена карточка: ' + e.name).then(function () { renderList(); close(); });
      };
      // быстрая видимость: только эта версия / только это приложение / показать всё
      function quickVis(mutate, msg) {
        mutate();
        saveCatalog(msg).then(function () { renderList(); close(); });
      }
      var ov = $('#e-only-ver', host);
      if (ov) ov.onclick = function () {
        if (!confirm('Оставить на сайте только версию v' + (e.version || '?') + ' приложения «' + e.name + '»?\nОстальные его версии будут скрыты.')) return;
        quickVis(function () {
          sib.forEach(function (x) { CAT[x.i].hidden = (x.i !== idx); });
        }, 'Видимость: только версия ' + (e.version || '?') + ' — ' + e.name);
      };
      $('#e-only-app', host).onclick = function () {
        if (!confirm('Оставить на сайте только «' + e.name + '»?\nВсе остальные приложения будут скрыты (вернуть — кнопкой «Показать всё»).')) return;
        quickVis(function () {
          var ek = appKey(e.name);
          (CAT || []).forEach(function (x) { if (appKey(x.name) === ek) delete x.hidden; else x.hidden = true; });
        }, 'Видимость: только приложение ' + e.name);
      };
      $('#e-show-all', host).onclick = function () {
        if (!confirm('Показать на сайте все приложения и все версии?')) return;
        quickVis(function () { (CAT || []).forEach(function (x) { delete x.hidden; }); }, 'Видимость: показаны все приложения');
      };
    });
  }

  function ensureManifestFor(o) {
    var path = 'apps/' + o.slug + '/manifest.plist';
    var plist = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
      '<plist version="1.0"><dict>\n' +
      '  <key>items</key><array><dict>\n' +
      '    <key>assets</key><array><dict>\n' +
      '      <key>kind</key><string>software-package</string>\n' +
      '      <key>url</key><string>' + o.downloadUrl + '</string>\n' +
      '    </dict><dict>\n' +
      '      <key>kind</key><string>display-image</string>\n' +
      '      <key>needs-shine</key><false/>\n' +
      '      <key>url</key><string>' + CFG.pages.replace(/\/$/, '') + '/' + String(o.iconUrl).replace(/^\//, '') + '</string>\n' +
      '    </dict></array>\n' +
      '    <key>metadata</key><dict>\n' +
      '      <key>bundle-identifier</key><string>' + (o.bundleId || '') + '</string>\n' +
      '      <key>bundle-version</key><string>' + (o.version || '') + '</string>\n' +
      '      <key>kind</key><string>software</string>\n' +
      '      <key>title</key><string>' + esc(o.name) + '</string>\n' +
      '    </dict>\n' +
      '  </dict></array>\n' +
      '</dict></plist>\n';
    return getFile(path).then(function (f) {
      return putFile(path, plist, 'Манифест: ' + o.slug, f.sha);
    }, function () {
      return putFile(path, plist, 'Манифест: ' + o.slug, null);
    });
  }

  /* ---------- добавление из релиза / загрузка IPA ---------- */
  function importFromRelease(host, base) {
    var list = $('#rel-list', host);
    list.innerHTML = '<option>загружаю релизы…</option>';
    return ghJson('/repos/' + CFG.repo + '/releases?per_page=100').then(function (rels) {
      list.innerHTML = rels.map(function (r, i) {
        var a = (r.assets || [])[0] || {};
        return '<option value="' + i + '">' + esc(r.tag_name) + ' — ' + esc(a.name || 'без файла') + ' · ' + fmtSize(a.size) + '</option>';
      }).join('') || '<option>релизов нет</option>';
      host.__rels = rels;
    }).catch(function (e) { list.innerHTML = '<option>' + esc(e.message) + '</option>'; });
  }

  function addModal() {
    var html =
      '<p class="muted" style="font-size:13.5px;margin:0 0 10px">Проще всего: выбрать готовый релиз (проставит ссылку, размер, версию) — или загрузить новый IPA прямо отсюда.</p>' +
      '<div class="field"><label>Взять из релиза</label><div class="row"><select id="rel-list" style="flex:1"><option>…</option></select><button class="sm" id="rel-use">Заполнить</button></div></div>' +
      '<div class="drop" id="drop">Перетащите сюда IPA или <button class="sm" id="pick">выберите файл</button>' +
        '<input type="file" id="ipa" accept=".ipa" class="hidden">' +
        '<div class="muted" style="font-size:12.5px;margin-top:6px" id="up-msg">Файл уйдёт в GitHub-релиз клона; на моём хосте ничего не остаётся.</div></div>' +
      '<div class="row" style="margin-top:12px"><button class="primary" id="a-next" disabled>Далее: карточка</button><button data-close>Отмена</button></div>';
    modal('Добавить приложение', html, function (host, close) {
      importFromRelease(host, null);
      var picked = null;

      function metaFromRelease(r) {
        var a = (r.assets || [])[0] || {};
        picked = picked || {};
        picked.tag = r.tag_name;
        picked.name = r.name || r.tag_name;
        picked.version = String(r.tag_name).match(/(\d+(?:\.\d+)*)\s*$/);
        picked.version = picked.version ? picked.version[1] : '';
        picked.downloadUrl = a.browser_download_url || '';
        picked.size = a.size || '';
        return picked;
      }
      $('#rel-use', host).onclick = function () {
        var rels = host.__rels || [];
        var r = rels[+$('#rel-list', host).value];
        if (!r) return toast('Релиз не выбран', 'err');
        metaFromRelease(r);
        toast('Данные из релиза ' + r.tag_name, 'ok');
        $('#up-msg', host).textContent = 'Релиз: ' + r.tag_name;
      };

      $('#pick', host).onclick = function () { $('#ipa', host).click(); };
      var drop = $('#drop', host);
      ['dragenter', 'dragover'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
      });
      drop.addEventListener('drop', function (e) {
        var f = e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) uploadIpa(f, host);
      });
      $('#ipa', host).onchange = function () { if (this.files[0]) uploadIpa(this.files[0], host); if ($('#a-next', host)) $('#a-next', host).disabled = false; };

      function uploadIpa(file, host) {
        var msg = $('#up-msg', host);
        msg.textContent = 'Читаю ' + file.name + '…';
        var slug = (file.name.replace(/\.ipa$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')) || ('app-' + Date.now());
        readIpaMeta(file).catch(function (e) { toast('Метаданные: ' + e.message, 'err'); return {}; }).then(function (meta) {
          meta = meta || {};
          var tag = (meta.bundleId ? slug : slug) + (meta.version ? '-' + meta.version : '-' + Date.now());
          msg.textContent = 'Создаю релиз ' + tag + '…';
          return ghJson('/repos/' + CFG.repo + '/releases', {
            method: 'POST',
            body: JSON.stringify({ tag_name: tag, name: file.name.replace(/\.ipa$/i, ''), target_commitish: CFG.branch }),
          }).then(function (rel) {
            msg.textContent = 'Заливаю ' + fmtSize(file.size) + ' (не закрывайте страницу)…';
            var url = 'https://uploads.github.com/repos/' + CFG.repo + '/releases/' + rel.id + '/assets?name=' + encodeURIComponent(slug + '.ipa');
            return fetch(url, {
              method: 'POST',
              headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/octet-stream', 'Accept': 'application/vnd.github+json' },
              body: file,
            }).then(function (r) {
              if (!r.ok) return r.text().then(function (t) { throw new Error('заливка: ' + t.slice(0, 120)); });
              return r.json();
            }).then(function (a) {
              picked = {
                tag: tag,
                name: meta.name || file.name.replace(/\.ipa$/i, ''),
                version: meta.version || '',
                bundleId: meta.bundleId || '',
                size: a.size || file.size,
                downloadUrl: a.browser_download_url,
              };
              if (meta.iconPng) {
                msg.textContent = 'Сохраняю иконку…';
                return getFile('icons/' + slug + '.png').then(
                  function (f) { return putBinary('icons/' + slug + '.png', meta.iconPng, 'Иконка: ' + slug, f.sha); },
                  function () { return putBinary('icons/' + slug + '.png', meta.iconPng, 'Иконка: ' + slug, null); }
                ).then(function () { picked.iconUrl = 'icons/' + slug + '.png'; }).catch(function () { });
              }
            });
          });
        }).then(function () {
          if (!picked) return;
          msg.textContent = 'Готово: ' + picked.tag + ' · ' + fmtSize(picked.size);
          var b = $('#a-next', host); if (b) b.disabled = false;
          host.__picked = picked;
          toast('IPA залит в релиз ' + picked.tag, 'ok');
        }).catch(function (e) { msg.textContent = 'Ошибка: ' + e.message; toast('Ошибка: ' + e.message, 'err'); });
      }

      $('#a-next', host).onclick = function () {
        var p = picked || host.__picked;
        if (!p) return toast('Сначала выберите релиз или загрузите IPA', 'err');
        var slug = (p.downloadUrl || '').split('/').pop().replace(/\.ipa$/i, '').toLowerCase();
        if (!slug || !/^[a-z0-9-]{1,64}$/.test(slug)) slug = (p.name || 'app').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        var e = {
          slug: slug, name: p.name || slug, description: '', category: '', categoryTitle: '',
          version: p.version || '', bundleId: p.bundleId || '', size: p.size || '',
          iconUrl: p.iconUrl || ('icons/' + slug + '.png'),
          downloadUrl: p.downloadUrl || '',
          manifestUrl: CFG.pages.replace(/\/$/, '') + '/apps/' + slug + '/manifest.plist',
          searchTags: '', addedAt: new Date().toISOString().slice(0, 10),
        };
        if (!CAT.some(function (x) { return x.slug === e.slug; })) CAT.push(e);
        else return toast('Карточка с таким слагом уже есть', 'err');
        ensureManifestFor(e).then(function () { return saveCatalog('Добавлено: ' + e.name); })
          .then(function () { renderList(); close(); editModal(CAT.findIndex(function (x) { return x.slug === e.slug; })); });
      };
    });
  }

  /* ---------- чтение метаданных IPA в браузере ---------- */
  function readIpaMeta(file) {
    return file.arrayBuffer().then(function (buf) {
      var u8 = new Uint8Array(buf);
      var entries = zipEntries(u8);
      var plist = entries.find(function (e) { return /^Payload\/[^/]+\.app\/Info\.plist$/.test(e.name); });
      if (!plist) throw new Error('в IPA нет Info.plist');
      return zipRead(u8, plist).then(function (bytes) {
        var info = parsePlist(bytes);
        // иконка: самый крупный PNG в корне .app
        var pngs = entries.filter(function (e) { return /^Payload\/[^/]+\.app\/[^/]*\.png$/.test(e.name); });
        var best = null;
        return pngs.reduce(function (p, e) { return p.then(function (acc) {
          if (acc && acc.size >= 12000) return acc;
          if (e.size < 8000) return acc;
          return zipRead(u8, e).then(function (b) { return { name: e.name, size: b.length, bytes: b }; }).catch(function () { return acc; });
        }); }, Promise.resolve(null)).then(function (icon) {
          return {
            bundleId: info.CFBundleIdentifier || '',
            version: info.CFBundleShortVersionString || '',
            name: info.CFBundleDisplayName || info.CFBundleName || '',
            iconPng: icon ? icon.bytes : null,
          };
        });
      });
    });
  }
  function zipEntries(u8) {
    var out = [], i = u8.length - 22;
    for (; i >= 0 && !(u8[i] === 0x50 && u8[i + 1] === 0x4b && u8[i + 2] === 0x05 && u8[i + 3] === 0x06); i--) { }
    if (i < 0) throw new Error('не похоже на zip');
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var cnt = dv.getUint16(i + 10, true), off = dv.getUint32(i + 16, true);
    var p = off;
    for (var n = 0; n < cnt; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true);
      var usize = dv.getUint32(p + 24, true);
      var nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      var lho = dv.getUint32(p + 42, true);
      var name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
      out.push({ name: name, method: method, csize: csize, usize: usize, lho: lho, size: usize || csize });
      p += 46 + nlen + elen + clen;
    }
    return out;
  }
  function zipRead(u8, ent) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var p = ent.lho;
    if (dv.getUint32(p, true) !== 0x04034b50) return Promise.reject(new Error('плохая запись zip'));
    var nlen = dv.getUint16(p + 26, true), elen = dv.getUint16(p + 28, true);
    var start = p + 30 + nlen + elen;
    var data = u8.subarray(start, start + ent.csize);
    if (ent.method === 0) return Promise.resolve(data);
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('браузер не умеет распаковку'));
    var ds = new DecompressionStream('deflate-raw');
    var w = ds.writable.getWriter();
    w.write(data); w.close();
    return new Response(ds.readable).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function parsePlist(bytes) {
    var txt = new TextDecoder('utf-8').decode(bytes);
    if (txt.indexOf('<?xml') !== -1 || txt.indexOf('<plist') !== -1) {
      var doc = new DOMParser().parseFromString(txt, 'text/xml');
      var d = doc.querySelector('plist > dict');
      return d ? plistDict(d) : {};
    }
    return bplistParse(bytes);
  }
  function plistDict(dict) {
    var out = {}, kids = [].slice.call(dict.children);
    for (var i = 0; i < kids.length - 1; i += 2) {
      if (kids[i].tagName !== 'key') continue;
      var k = kids[i].textContent, v = kids[i + 1];
      out[k] = v.tagName === 'string' || v.tagName === 'integer' || v.tagName === 'real' ? v.textContent : (v.tagName === 'true' ? true : (v.tagName === 'false' ? false : ''));
    }
    return out;
  }
  function bplistParse(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var offSize = dv.getUint8(6), nObj = dv.getUint32(8, false), tableOff = dv.getUint32(13, false);
    var offTable = [];
    for (var i = 0; i < nObj; i++) offTable.push(dv.getUint32(tableOff + i * offSize, false));
    function readLen(p, hi) { return (hi & 0x0f) === 0x0f ? readInt(p) : { v: hi & 0x0f, p: p }; }
    function readInt(p) {
      var b = dv.getUint8(p), hi = b >> 4, n = 1 << (b & 0x0f);
      if (hi === 0x1) return { v: n === 2 ? dv.getUint16(p + 1, false) : dv.getUint32(p + 1, false), p: p + 1 + n };
      return { v: 0, p: p + 1 };
    }
    function obj(idx, depth) {
      if (depth > 12) return '';
      var p = offTable[idx], b = dv.getUint8(p), hi = b >> 4, lo = b & 0x0f;
      if (hi === 0x0) return null;
      if (hi === 0x1) { var r = lo === 3 ? dv.getInt32(p + 1, false) : (lo === 0 ? dv.getUint8(p + 1) : (lo === 1 ? dv.getUint16(p + 1, false) : dv.getUint32(p + 1, false))); return r; }
      if (hi === 0x2) return lo === 3 ? dv.getFloat64(p + 1, false) : 0;
      if (hi === 0x3) return lo === 0x8 ? false : true;
      if (hi === 0x5) { var r2 = readLen(p + 1, lo); var s = ''; for (var j = 0; j < r2.v; j++) s += String.fromCharCode(dv.getUint8(r2.p + j)); return s; }
      if (hi === 0x6) { var r3 = readLen(p + 1, lo); var s2 = new TextDecoder().decode(bytes.subarray(r3.p, r3.p + r3.v * 2)); return s2.replace(/\u0000/g, ''); }
      if (hi === 0x8 || hi === 0xa) { var r4 = readLen(p + 1, lo); var arr = []; for (var k = 0; k < r4.v; k++) arr.push(obj(dv.getUint8(r4.p + k), depth + 1)); return hi === 0xa ? arr : arr; }
      if (hi === 0xd) {
        var r5 = readLen(p + 1, lo), res = {}, keys = [], vals = [];
        for (var m = 0; m < r5.v; m++) keys.push(obj(dv.getUint8(r5.p + m), depth + 1));
        for (var m2 = 0; m2 < r5.v; m2++) vals.push(obj(dv.getUint8(r5.p + r5.v + m2), depth + 1));
        keys.forEach(function (k, ix) { res[k] = vals[ix]; });
        return res;
      }
      return '';
    }
    return obj(0, 0) || {};
  }

  /* ---------- ссылка и QR для карточки ---------- */
  // Ссылку считаем прямо в браузере: внутрь зашиты данные одного приложения,
  // поэтому гостю не нужны ни каталог, ни пароль, ни воркер. Живёт 10 минут.
  var TTL = 600;
  var qrPromise = null;

  function b64url(str) {
    return btoa(unescape(encodeURIComponent(str)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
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
  function siteRoot() {
    return /^https?:/i.test(location.protocol)
      ? location.origin + '/'
      : CFG.pages.replace(/\/+$/, '') + '/';
  }
  function linkFor(app) { return siteRoot() + 'i/?t=' + encodeURIComponent(makeToken(app)); }

  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    if (qrPromise) return qrPromise;
    qrPromise = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = 'vendor/qrcode.js';
      s.onload = function () { res(window.qrcode); };
      s.onerror = function () { rej(new Error('qr lib')); };
      document.head.appendChild(s);
    });
    return qrPromise;
  }

  function linkModal(e) {
    if (!e) return;
    var url = linkFor(e);
    var html =
      '<p class="muted" style="font-size:13.5px;margin:0 0 10px">Ссылка живёт 10 минут, потом перестаёт работать. ' +
        'Пароль гостю не нужен: в ссылке только это приложение.</p>' +
      '<div class="card" style="margin:0"><div class="row" style="gap:10px;align-items:flex-start">' +
      '<img id="lk-qr" alt="QR" style="width:148px;height:148px;background:#fff;border-radius:10px;padding:6px">' +
      '<div style="flex:1;min-width:150px"><div style="font-size:12.5px;word-break:break-all">' + esc(url) + '</div>' +
      '<label class="muted" style="margin-top:8px">истекает через ' + Math.round(TTL / 60) + ' мин</label>' +
      '<button class="sm" id="cp">Скопировать ссылку</button></div></div></div>' +
      '<div class="row" style="margin-top:12px"><button data-close>Закрыть</button></div>';
    modal('Ссылка на «' + e.name + '»', html, function (host) {
      loadQr().then(function (lib) {
        var q = lib(0, 'M');
        q.addData(url);
        q.make();
        $('#lk-qr', host).src = 'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }));
      }).catch(function () {
        var img = $('#lk-qr', host);
        if (img) img.style.display = 'none';
      });
      $('#cp', host).onclick = function () {
        (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
          .then(function () { toast('Ссылка скопирована', 'ok'); })
          .catch(function () { toast('Не скопировалось — выделите вручную', 'err'); });
      };
    });
  }

  /* ---------- статистика ---------- */
  function loadStats() {
    var days = $('#days').value;
    $('#stats-body').innerHTML = '<p class="muted">Считаю…</p>';
    fetch(CFG.worker + '/api/stats?days=' + days, { headers: { 'Authorization': 'Bearer ' + TOKEN } })
      .then(function (r) { if (r.status === 401) throw new Error('воркер не узнал токен'); return r.json(); })
      .then(renderStats).catch(function (e) { $('#stats-body').innerHTML = '<p class="muted">Не получилось: ' + esc(e.message) + '</p>'; });
  }
  function renderStats(d) {
    var t = d.totals || {}, apps = d.apps || {}, days = d.days || {};
    var bySlug = {};
    Object.keys(apps).forEach(function (s) {
      var o = apps[s];
      bySlug[s] = { view: 0, install: 0 };
      Object.keys(o).forEach(function (k) {
        if (k.indexOf('@') !== -1) return;
        if (bySlug[s][k] != null) bySlug[s][k] = o[k];
      });
    });
    var top = Object.keys(bySlug).map(function (s) {
      var e = (CAT || []).find(function (x) { return x.slug === s; });
      return { slug: s, name: (e && e.name) || s, install: bySlug[s].install || 0, view: bySlug[s].view || 0 };
    }).sort(function (a, b) { return b.install - a.install || b.view - a.view; });
    var maxI = Math.max.apply(null, [1].concat(top.map(function (x) { return x.install; })));
    var dayKeys = Object.keys(days).sort();
    var maxD = Math.max.apply(null, [1].concat(dayKeys.map(function (k) { return days[k].install || 0; })));
    var html = '<div class="card"><div class="stat">' +
      '<div class="b"><b>' + (t.install || 0) + '</b><span>установок (нажатий «Установить»)</span></div>' +
      '<div class="b"><b>' + (t.view || 0) + '</b><span>открытий страницы установки</span></div>' +
      '<div class="b"><b>' + top.length + '</b><span>приложений со статистикой</span></div>' +
      '<div class="b"><b>' + (t.install && t.view ? Math.round(100 * t.install / t.view) : 0) + '%</b><span>конверсия в установку</span></div>' +
      '</div></div>';
    html += '<div class="card"><h3 style="margin:0 0 8px;font-size:15px">Топ приложений</h3>' +
      (top.length ? top.slice(0, 25).map(function (x) {
        return '<div style="margin-bottom:8px"><div class="row" style="font-size:13.5px"><span>' + esc(x.name) + '</span><span class="spacer"></span>' +
          '<span class="muted">' + x.install + ' устан. / ' + x.view + ' откр.</span></div>' +
          '<div class="bar"><i style="width:' + Math.round(100 * x.install / maxI) + '%"></i></div></div>';
      }).join('') : '<p class="muted" style="margin:0">Пока пусто — статистика появится, когда кто-то начнёт ставить приложения через сайт.</p>') + '</div>';
    html += '<div class="card"><h3 style="margin:0 0 8px;font-size:15px">По дням</h3>' +
      (dayKeys.length ? dayKeys.map(function (k) {
        var v = days[k].install || 0;
        return '<div class="kv"><span>' + esc(k) + '</span><span>' + v + ' устан. · ' + (days[k].view || 0) + ' откр.</span></div>';
      }).join('') : '<p class="muted" style="margin:0">Нет данных.</p>') + '</div>';
    $('#stats-body').innerHTML = html;
    $('#stats-body').__top = top;
  }
  function statsCsv() {
    var top = ($('#stats-body').__top) || [];
    var rows = [['slug', 'name', 'installs', 'views']].concat(top.map(function (x) { return [x.slug, x.name, x.install, x.view]; }));
    var csv = '\ufeff' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\n');
    download('stats-' + new Date().toISOString().slice(0, 10) + '.csv', csv);
  }
  function download(name, text, mime) {
    var b = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  /* ---------- проверки ---------- */
  function runChecks() {
    var rows = (CAT || []).slice(0, 400);
    $('#checks-body').innerHTML = '<p class="muted">Проверяю 0/' + rows.length + '…</p>';
    var bad = [], cache = {}, done = 0;
    // HEAD работает только для своих файлов (иконки/манифесты на Pages);
    // файлы релизов проверяем через API GitHub, иначе мешает CORS.
    function releaseInfo(owner, repo, tag) {
      var k = owner + '/' + repo + '@' + tag;
      if (!cache[k]) {
        cache[k] = ghJson('/repos/' + owner + '/' + repo + '/releases/tags/' + encodeURIComponent(tag))
          .catch(function () { return null; });
      }
      return cache[k];
    }
    function step(i) {
      if (i >= rows.length) {
        var uniq = [];
        bad.forEach(function (b) {
          if (!uniq.some(function (u) { return u.name === b.name && u.what === b.what && u.res === b.res; })) uniq.push(b);
        });
        $('#checks-body').innerHTML = uniq.length
          ? '<div class="card">' + uniq.map(function (b) {
              return '<div class="kv"><span>' + esc(b.name) + '<br><span class="muted" style="font-size:12px">' + esc(b.what) + '</span></span><span class="tag err">' + esc(b.res) + '</span></div>';
            }).join('') + '</div>'
          : '<div class="card"><span class="tag ok">всё живо</span> Проверено ' + rows.length + ' карточек.</div>';
        $('#check-msg').textContent = '';
        return;
      }
      var e = rows[i];
      var jobs = [];
      ['иконка', 'манифест'].forEach(function (kind) {
        var u = kind === 'иконка' ? iconAbs(e) : (e.manifestUrl || (CFG.pages.replace(/\/$/, '') + '/apps/' + e.slug + '/manifest.plist'));
        if (!u) return;
        jobs.push(fetch(u, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
          return { what: kind, ok: r.ok, res: 'HTTP ' + r.status };
        }).catch(function () { return { what: kind, ok: false, res: 'нет ответа' }; }));
      });
      var m = String(e.downloadUrl || '').match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/download\/([^/]+)\/(.+)$/);
      if (m) {
        jobs.push(releaseInfo(m[1], m[2], decodeURIComponent(m[3])).then(function (rel) {
          if (!rel) return { what: 'IPA', ok: false, res: 'релиз ' + m[1] + '/' + m[2] + '@' + decodeURIComponent(m[3]) + ' не найден' };
          var file = decodeURIComponent(m[4]);
          var a = (rel.assets || []).filter(function (x) { return x.name === file; })[0] || (rel.assets || [])[0];
          if (!a) return { what: 'IPA', ok: false, res: 'в релизе нет файла' };
          if (e.size && a.size && Math.abs(a.size - e.size) > 1024) {
            return { what: 'IPA', ok: false, res: 'размер: на сайте ' + fmtSize(e.size) + ', в релизе ' + fmtSize(a.size) };
          }
          return { what: 'IPA', ok: true, res: 'ок, ' + fmtSize(a.size) };
        }));
      } else if (e.downloadUrl) {
        jobs.push(Promise.resolve({ what: 'IPA', ok: false, res: 'ссылка не на релиз — проверьте вручную' }));
      }
      Promise.all(jobs).then(function (res) {
        res.forEach(function (r) { if (!r.ok) bad.push({ name: e.name, what: r.what, res: r.res }); });
        done++;
        $('#checks-body').innerHTML = '<p class="muted">Проверяю ' + done + '/' + rows.length + '… найдено проблем: ' + bad.length + '</p>';
        step(i + 1);
      });
    }
    step(0);
  }

  /* ---------- история ---------- */
  function loadHistory() {
    $('#hist-body').innerHTML = '<p class="muted">Читаю историю…</p>';
    gateReady().then(function () {
    return ghJson('/repos/' + CFG.repo + '/commits?path=' + encodeURIComponent(catFile()) + '&per_page=30');
    }).then(function (cs) {
      $('#hist-body').innerHTML = '<div class="card">' + cs.map(function (c) {
        var d = new Date(c.commit.author.date);
        return '<div class="kv"><span>' + esc(c.commit.message.split('\n')[0]) +
          '<br><span class="muted" style="font-size:12px">' + d.toLocaleString('ru-RU') + ' · ' + esc(c.sha.slice(0, 7)) + '</span></span>' +
          '<button class="sm" data-restore="' + esc(c.sha) + '">Восстановить</button></div>';
      }).join('') + '</div>';
      $$('[data-restore]', $('#hist-body')).forEach(function (b) {
        b.onclick = function () {
          var sha = b.getAttribute('data-restore');
          if (!confirm('Вернуть каталог к состоянию ' + sha.slice(0, 7) + '? Текущее состояние останется в истории.')) return;
          getFile(catFile(), sha).then(function (f) {
            return putFile(catFile(), f.text, 'Откат каталога к ' + sha.slice(0, 7), SHA);
          }).then(function (r) {
            SHA = (r.content && r.content.sha) || SHA;
            toast('Каталог восстановлен', 'ok');
            loadCatalog();
          }).catch(function (e) { toast('Откат: ' + e.message, 'err'); });
        };
      });
    }).catch(function (e) { $('#hist-body').innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; });
  }

  /* ---------- сверка с основным сайтом ---------- */
  // Каталог основного сайта тоже спрятан под именем, выведенным из пароля.
  function mainCatalogUrl() {
    var base = CFG.main.replace(/\/[^\/]*\.json$/, '/');
    return base.replace(/\/+$/, '') + '/' +
      (window.CATALOG_PREFIX ? window.CATALOG_PREFIX + '.' : '') + CFG.catalog;
  }
  function syncMain() {
    gateReady().then(function () {
    return fetch(mainCatalogUrl() + '?t=' + Date.now());
    }).then(function (r) { return r.json(); }).then(function (main) {
      MAIN_CAT = main;
      var have = {};
      (CAT || []).forEach(function (e) { have[e.slug] = e; });
      var missing = main.filter(function (m) { return !have[m.slug]; });
      var diff = [];
      main.forEach(function (m) {
        var c = have[m.slug];
        if (c && c.name !== m.name && /\(.+\)\s*$/.test(m.name)) diff.push({ slug: m.slug, from: c.name, to: m.name, tags: m.searchTags });
      });
      var html = '<div class="card"><h3 style="margin:0 0 8px;font-size:15px">Чего нет на клоне (' + missing.length + ')</h3>' +
        (missing.length ? '<p class="muted" style="font-size:13.5px">' + missing.slice(0, 60).map(function (m) { return esc(m.name); }).join(' · ') + '</p>'
          : '<p class="muted" style="margin:0">Всё есть.</p>') + '</div>';
      html += '<div class="card"><h3 style="margin:0 0 8px;font-size:15px">Разъехались названия (' + diff.length + ')</h3>' +
        (diff.length ? '<button class="primary sm" id="btn-sync-names">Подтянуть все названия</button>' +
          diff.map(function (d) { return '<div class="kv"><span>' + esc(d.from) + ' → <b>' + esc(d.to) + '</b></span><span class="muted" style="font-size:12px">' + esc(d.slug) + '</span></div>'; }).join('')
          : '<p class="muted" style="margin:0">Названия совпадают.</p>') + '</div>';
      $('#checks-body').innerHTML = html;
      var b = $('#btn-sync-names');
      if (b) b.onclick = function () {
        diff.forEach(function (d) {
          var c = have[d.slug];
          c.name = d.to;
          if (d.tags) c.searchTags = d.tags;
        });
        saveCatalog('Названия подтянуты с основного сайта (' + diff.length + ')').then(renderList);
      };
    }).catch(function (e) { toast('Сверка: ' + e.message, 'err'); });
  }


  /* ---------- группы: карточка внутри карточки ---------- */
  var GRP_FILE = 'groups.json';
  var GRP = null, GRP_SHA = '';

  function normName(n) { return String(n || '').replace(/\s*\([^)]*\)\s*$/, '').trim(); }
  function appKey(n) { return normName(n).toLowerCase().replace(/[\s\-–—.,:;'"«»()\/]/g, ''); }

  // уникальные карточки текущего каталога (по ключу, как на сайте)
  function cardsOfCat() {
    var map = {}, list = [];
    (CAT || []).forEach(function (e) {
      var k = appKey(e.name);
      if (!map[k]) { map[k] = { key: k, name: normName(e.name), n: 0 }; list.push(map[k]); }
      map[k].n++;
    });
    return list.sort(function (a, b) { return a.name.localeCompare(b.name, 'ru'); });
  }

  function loadGroups() {
    return getFile(GRP_FILE).then(function (f) {
      GRP_SHA = f.sha;
      GRP = safeParse(f.text);
      if (!Array.isArray(GRP)) GRP = [];
      renderGroups();
    }).catch(function (e) {
      if (/Not Found|404/i.test(e.message)) { GRP = []; GRP_SHA = ''; renderGroups(); return; }
      toast('Группы: ' + e.message, 'err');
    });
  }
  function saveGroups(msg) {
    var text = JSON.stringify(GRP, null, 1) + '\n';
    return putFile(GRP_FILE, text, msg, GRP_SHA).then(function (r) {
      GRP_SHA = (r.content && r.content.sha) || GRP_SHA;
      toast('Сохранено: ' + msg, 'ok');
    }).catch(function (e) {
      if (/does not match|conflict|422/i.test(e.message)) {
        return loadGroups().then(function () { toast('groups.json изменился, обновите', 'err'); });
      }
      toast('Ошибка сохранения: ' + e.message, 'err');
      throw e;
    });
  }

  function renderGroups() {
    var host = $('#groups-body');
    if (!host) return;
    if (!GRP) { host.innerHTML = '<p class="muted">Загружаю…</p>'; return; }
    var cards = cardsOfCat(), byKey = {};
    cards.forEach(function (c) { byKey[c.key] = c; });

    var html = '<div class="card"><div class="row">' +
      '<button class="primary" id="grp-add">+ Новая группа</button>' +
      '<span class="spacer"></span>' +
      '<span class="muted" style="font-size:13px">groups.json · ' + GRP.length + '</span>' +
      '</div><p class="muted" style="font-size:12.5px;margin:9px 0 0">' +
      'Группа — это карточка на главной, внутри которой лежат другие приложения «карточками в карточке». ' +
      'Участники убираются из общего списка. «Порядок»: чем меньше число, тем выше группа.</p></div>';

    html += GRP.map(function (gd, i) {
      var mem = (gd.members || []).map(function (m) { return byKey[m.key] || { name: m.name || m.key, n: 0 }; });
      return '<div class="card">' +
        '<div class="row">' +
          '<b style="font-size:15px">' + esc(gd.title || '(без названия)') + '</b>' +
          '<span class="tag">' + mem.length + ' прилож.</span>' +
          (gd.section === 'games' ? '<span class="tag">Игры</span>' : '') +
          '<span class="spacer"></span>' +
          '<button class="sm" data-gup="' + i + '" title="выше">↑</button>' +
          '<button class="sm" data-gdown="' + i + '" title="ниже">↓</button>' +
          '<button class="sm" data-gedit="' + i + '">✎</button>' +
          '<button class="sm danger" data-gdel="' + i + '">✕</button>' +
        '</div>' +
        (gd.subtitle ? '<div class="muted" style="font-size:13px;margin-top:4px">' + esc(gd.subtitle) + '</div>' : '') +
        '<div class="muted" style="font-size:12.5px;margin-top:6px">' +
          (mem.length
            ? mem.map(function (m) { return esc(m.name) + (m.n > 1 ? ' (' + m.n + ' вер.)' : ''); }).join(' · ')
            : 'пусто — отметьте приложения в правке') +
        '</div>' +
      '</div>';
    }).join('');

    if (!GRP.length) html += '<div class="card muted">Групп пока нет. Нажми «+ Новая группа».</div>';
    host.innerHTML = html;

    $('#grp-add').onclick = function () { groupModal(-1); };
    $$('[data-gedit]', host).forEach(function (b) { b.onclick = function () { groupModal(+b.getAttribute('data-gedit')); }; });
    $$('[data-gup]', host).forEach(function (b) { b.onclick = function () { moveGroup(+b.getAttribute('data-gup'), -1); }; });
    $$('[data-gdown]', host).forEach(function (b) { b.onclick = function () { moveGroup(+b.getAttribute('data-gdown'), 1); }; });
    $$('[data-gdel]', host).forEach(function (b) {
      b.onclick = function () {
        var i = +b.getAttribute('data-gdel');
        if (!confirm('Удалить группу «' + (GRP[i].title || '') + '»? Приложения вернутся в общий список.')) return;
        var t = GRP[i].title;
        GRP.splice(i, 1);
        saveGroups('Удалена группа: ' + t).then(function () { renderGroups(); renderList(); });
      };
    });
  }

  function moveGroup(i, dir) {
    var j = i + dir;
    if (j < 0 || j >= GRP.length) return;
    var a = GRP[i], b = GRP[j];
    var oa = (a.order == null ? i + 1 : a.order), ob = (b.order == null ? j + 1 : b.order);
    a.order = ob; b.order = oa;
    if (a.order === b.order) GRP.forEach(function (g, k) { g.order = k + 1; });
    GRP.splice(j, 0, GRP.splice(i, 1)[0]);
    saveGroups('Порядок групп изменён').then(renderGroups);
  }

  function groupModal(i) {
    var isNew = i < 0;
    var gd = isNew
      ? { id: '', title: '', subtitle: '', icon: '', order: (GRP && GRP.length
          ? Math.max.apply(null, GRP.map(function (g) { return g.order || 0; })) + 10 : 10),
          section: 'apps', members: [] }
      : JSON.parse(JSON.stringify(GRP[i]));
    var have = {};
    (gd.members || []).forEach(function (m) { have[m.key] = true; });
    var cards = cardsOfCat();

    var html =
      '<div class="grid2">' +
        '<div class="field"><label>Название группы</label><input id="g-title" value="' + esc(gd.title || '') + '" placeholder="напр. Сбер"></div>' +
        '<div class="field"><label>Порядок (меньше — выше)</label><input id="g-order" value="' + esc(gd.order == null ? 10 : gd.order) + '"></div>' +
      '</div>' +
      '<div class="field"><label>Подпись под названием</label><input id="g-sub" value="' + esc(gd.subtitle || '') + '" placeholder="напр. Все продукты Сбера"></div>' +
      '<div class="grid2">' +
        '<div class="field"><label>Иконка (пусто = мозаика из иконок приложений)</label><input id="g-icon" value="' + esc(gd.icon || '') + '" placeholder="icons/group-sber.png"></div>' +
        '<div class="field"><label>Раздел</label><select id="g-sec">' +
          '<option value="apps"' + (gd.section !== 'games' ? ' selected' : '') + '>Приложения</option>' +
          '<option value="games"' + (gd.section === 'games' ? ' selected' : '') + '>Игры</option>' +
        '</select></div>' +
      '</div>' +
      '<div class="field"><label>Поиск приложения по названию</label><input id="g-q" placeholder="напр. сбер"></div>' +
      '<div id="g-list" style="max-height:280px;overflow:auto;border:1px solid var(--line);border-radius:12px;padding:6px"></div>' +
      '<div class="row" style="margin-top:12px">' +
        '<button class="primary" id="g-save">Сохранить</button>' +
        '<button data-close>Отмена</button>' +
        '<span class="muted" id="g-n" style="font-size:13px"></span>' +
      '</div>';

    modal(isNew ? 'Новая группа' : ('Группа · ' + (gd.title || '')), html, function (host, close) {
      function paint() {
        var q = $('#g-q', host).value.trim().toLowerCase();
        var list = cards.filter(function (c) { return !q || c.name.toLowerCase().indexOf(q) !== -1; }).slice(0, 400);
        $('#g-list', host).innerHTML = list.map(function (c) {
          return '<label class="row chk" style="gap:8px;padding:5px 6px;margin:0;border-radius:8px">' +
            '<input type="checkbox" class="gchk" data-gk="' + esc(c.key) + '"' + (have[c.key] ? ' checked' : '') + '>' +
            '<span style="color:var(--txt);font-size:14px">' + esc(c.name) + '</span>' +
            (c.n > 1 ? '<span class="muted" style="font-size:12px">' + c.n + ' вер.</span>' : '') +
          '</label>';
        }).join('') || '<p class="muted" style="margin:6px">Ничего не нашлось.</p>';
        $('#g-n', host).textContent = Object.keys(have).length + ' отмечено';
      }
      paint();
      $('#g-q', host).oninput = paint;
      $('#g-list', host).addEventListener('change', function (ev) {
        var cb = ev.target.closest('input[data-gk]');
        if (!cb) return;
        var k = cb.getAttribute('data-gk');
        if (cb.checked) have[k] = true; else delete have[k];
        paint();
      });
      $('#g-save', host).onclick = function () {
        var t = $('#g-title', host).value.trim();
        if (!t) return toast('Нужно название группы', 'err');
        gd.title = t;
        gd.subtitle = $('#g-sub', host).value.trim();
        gd.icon = $('#g-icon', host).value.trim();
        gd.section = $('#g-sec', host).value;
        var ord = parseInt($('#g-order', host).value, 10);
        gd.order = isNaN(ord) ? 10 : ord;
        gd.members = Object.keys(have).map(function (k) {
          var c = cards.filter(function (x) { return x.key === k; })[0];
          return { key: k, name: c ? c.name : k };
        });
        if (!gd.id) gd.id = 'g' + Date.now().toString(36);
        if (isNew) GRP.push(gd); else GRP[i] = gd;
        $('#g-save', host).disabled = true;
        saveGroups((isNew ? 'Новая группа: ' : 'Правка группы: ') + gd.title)
          .then(function () { renderGroups(); renderList(); close(); })
          .catch(function () { $('#g-save', host).disabled = false; });
      };
    });
  }

  /* ---------- события ---------- */
  function bind() {
    $('#self-url').textContent = location.href;

    $('#btn-login').onclick = function () {
      var t = $('#tok').value.trim();
      if (!t) return;
      $('#login-msg').textContent = 'Проверяю…';
      login(t, $('#remember').checked).then(function () { $('#login-msg').textContent = ''; })
        .catch(function (e) { $('#login-msg').textContent = e.message; });
    };
    $('#tok').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#btn-login').click(); });
    $('#btn-logout').onclick = logout;
    $('#btn-forget').onclick = logout;

    $$('.tabs button').forEach(function (b) {
      b.onclick = function () {
        $$('.tabs button').forEach(function (x) { x.classList.toggle('on', x === b); });
        ['apps', 'groups', 'stats', 'checks', 'hist', 'set'].forEach(function (t) {
          $('#tab-' + t).classList.toggle('hidden', t !== b.getAttribute('data-tab'));
        });
        if (b.getAttribute('data-tab') === 'stats' && !$('#stats-body').innerHTML.trim()) loadStats();
        if (b.getAttribute('data-tab') === 'hist') loadHistory();
        if (b.getAttribute('data-tab') === 'groups') { if (GRP === null) loadGroups(); else renderGroups(); }
      };
    });

    $('#q').oninput = renderList;
    $('#f-cat').onchange = renderList;
    $('#f-flag').onchange = renderList;
    $('#btn-add').onclick = addModal;
    $('#btn-group-new').onclick = function () {
      if (GRP === null) return loadGroups().then(function () { groupModal(-1); });
      groupModal(-1);
    };

    $('#list').addEventListener('click', function (ev) {
      var t = ev.target.closest('button');
      if (t && t.hasAttribute('data-link')) return linkModal(CAT[+t.getAttribute('data-link')]);
      if (t && t.hasAttribute('data-edit')) return editModal(+t.getAttribute('data-edit'));
      if (t && t.hasAttribute('data-del')) {
        var i = +t.getAttribute('data-del');
        if (confirm('Удалить «' + CAT[i].name + '» из каталога?')) {
          var nm = CAT[i].name;
          CAT.splice(i, 1);
          saveCatalog('Удалена карточка: ' + nm).then(renderList);
        }
        return;
      }
      // клик по строке (вне кнопок и галочки) — выделить/снять
      var row = ev.target.closest('.app[data-row]');
      if (row && !ev.target.closest('button') && !ev.target.closest('input') && !ev.target.closest('a')) {
        var ri = +row.getAttribute('data-row');
        if (SELECTED.has(ri)) SELECTED.delete(ri); else SELECTED.add(ri);
        renderList();
      }
    });
    $('#list').addEventListener('change', function (ev) {
      var cb = ev.target.closest('input[data-sel]');
      if (!cb) return;
      var i = +cb.getAttribute('data-sel');
      if (cb.checked) SELECTED.add(i); else SELECTED.delete(i);
      var rw = cb.closest('.app'); if (rw) rw.classList.toggle('sel', cb.checked);
      $('#bulk').style.display = SELECTED.size ? 'flex' : 'none';
      $('#bulk-n').textContent = SELECTED.size + ' выбрано';
    });
    $('#bulk-clear').onclick = function () { SELECTED.clear(); renderList(); };
    $('#bulk-group').onclick = function () {
      if (!SELECTED.size) return;
      if (GRP === null) return loadGroups().then(function () { $('#bulk-group').click(); });
      var keys = {};
      SELECTED.forEach(function (i) { keys[appKey(CAT[i].name)] = normName(CAT[i].name); });
      var html = '<p class="muted" style="font-size:13.5px">Отмечено приложений: ' + Object.keys(keys).length + '</p>' +
        (GRP.length ? GRP.map(function (gd, i) {
          return '<label class="row chk" style="gap:8px;padding:6px 4px;margin:0">' +
            '<input type="radio" name="bg-g" value="' + i + '">' +
            '<span style="color:var(--txt)">' + esc(gd.title) + '</span>' +
            '<span class="muted" style="font-size:12px">' + (gd.members || []).length + ' прилож.</span>' +
          '</label>';
        }).join('') : '<p class="muted">Групп пока нет — создайте их во вкладке «Группы».</p>') +
        '<div class="field" style="margin-top:12px"><label>Или новая группа из отмеченных приложений</label>' +
          '<div class="row"><input id="bg-new-title" placeholder="название группы, напр. Сбер" style="flex:1;min-width:150px">' +
          '<button class="sm primary" id="bg-new">+ Создать группу</button></div></div>' +
        '<div class="row" style="margin-top:12px">' +
          '<button class="primary" id="bg-save">Добавить в группу</button>' +
          '<button data-close>Отмена</button>' +
        '</div>';
      modal('Добавить в группу', html, function (host, close) {
        var b = $('#bg-save', host);
        if (!b) return;
        b.onclick = function () {
          var r = $('input[name="bg-g"]:checked', host);
          if (!r) return toast('Выберите группу', 'err');
          var gd = GRP[+r.value], have = {};
          (gd.members || []).forEach(function (m) { have[m.key] = true; });
          var added = 0;
          Object.keys(keys).forEach(function (k) {
            if (have[k]) return;
            gd.members.push({ key: k, name: keys[k] });
            added++;
          });
          if (!added) { close(); return toast('Эти приложения уже в группе «' + gd.title + '»'); }
          b.disabled = true;
          saveGroups('В группу «' + gd.title + '» добавлено: ' + added)
            .then(function () { SELECTED.clear(); renderGroups(); renderList(); close(); })
            .catch(function () { b.disabled = false; });
        };
        var bn = $('#bg-new', host);
        if (bn) bn.onclick = function () {
          var title = $('#bg-new-title', host).value.trim();
          if (!title) return toast('Введите название группы', 'err');
          var gd = { id: 'g' + Date.now().toString(36), title: title, subtitle: '', icon: '',
            order: GRP.length ? Math.max.apply(null, GRP.map(function (g) { return g.order || 0; })) + 10 : 10,
            section: 'apps',
            members: Object.keys(keys).map(function (k) { return { key: k, name: keys[k] }; }) };
          GRP.push(gd);
          bn.disabled = true;
          saveGroups('Новая группа: ' + title)
            .then(function () { SELECTED.clear(); renderGroups(); renderList(); close(); })
            .catch(function () { bn.disabled = false; });
        };
      });
    };
    $('#bulk-cat').onchange = function () {
      var c = this.value; if (!c || !SELECTED.size) return;
      var title = (CAT.find(function (x) { return x.category === c; }) || {}).categoryTitle || c;
      SELECTED.forEach(function (i) { CAT[i].category = c; CAT[i].categoryTitle = title; });
      var n = SELECTED.size; SELECTED.clear();
      saveCatalog('Категория изменена у ' + n + ' карточек').then(renderList);
    };
    $('#bulk-hide').onclick = function () {
      if (!SELECTED.size) return;
      SELECTED.forEach(function (i) { CAT[i].hidden = true; });
      var n = SELECTED.size; SELECTED.clear();
      saveCatalog('Скрыто карточек: ' + n).then(renderList);
    };
    $('#bulk-show').onclick = function () {
      if (!SELECTED.size) return;
      SELECTED.forEach(function (i) { delete CAT[i].hidden; });
      var n = SELECTED.size; SELECTED.clear();
      saveCatalog('Показано карточек: ' + n).then(renderList);
    };
    $('#bulk-del').onclick = function () {
      if (!SELECTED.size || !confirm('Удалить ' + SELECTED.size + ' карточек?')) return;
      var idx = [].slice.call(SELECTED).sort(function (a, b) { return b - a; });
      idx.forEach(function (i) { CAT.splice(i, 1); });
      var n = idx.length; SELECTED.clear();
      saveCatalog('Удалено карточек: ' + n).then(renderList);
    };

    $('#btn-reload-stats').onclick = loadStats;
    $('#days').onchange = loadStats;
    $('#btn-csv').onclick = statsCsv;
    $('#btn-check').onclick = runChecks;
    $('#btn-hist').onclick = loadHistory;
    $('#btn-sync').onclick = syncMain;

    $('#cfg-repo').value = CFG.repo;
    $('#cfg-branch').value = CFG.branch;
    $('#cfg-pages').value = CFG.pages;
    $('#cfg-worker').value = CFG.worker;
    $('#cfg-catalog').value = CFG.catalog;
    $('#cfg-main').value = CFG.main;
    $('#btn-save-cfg').onclick = function () {
      CFG = {
        repo: $('#cfg-repo').value.trim(), branch: $('#cfg-branch').value.trim(), pages: $('#cfg-pages').value.trim(),
        worker: $('#cfg-worker').value.trim(), catalog: $('#cfg-catalog').value.trim(), main: $('#cfg-main').value.trim(),
      };
      localStorage.setItem(T_CFG, JSON.stringify(CFG));
      toast('Настройки сохранены', 'ok');
      updateWho();
      loadCatalog();
    };
    $('#btn-export').onclick = function () { download(CAT_FILE, JSON.stringify(CAT, null, 1)); };
    $('#btn-import').onclick = function () { $('#file-import').click(); };
    $('#file-import').onchange = function () {
      var f = this.files[0]; if (!f) return;
      f.text().then(function (t) {
        var d = safeParse(t);
        if (!Array.isArray(d)) return toast('Это не массив карточек', 'err');
        CAT = d;
        saveCatalog('Импорт каталога (' + d.length + ' карточек)').then(renderList);
      });
    };
  }

  document.addEventListener('DOMContentLoaded', function () {
    bind();
    updateWho();
    if (TOKEN) {
      login(TOKEN, !!localStorage.getItem(T_CAT)).catch(function () {
        logout();
        $('#login-msg').textContent = 'Токен больше не подходит — войдите заново.';
      });
    }
  });
})();
/* auto-lang.js — sayfayı ziyaretçinin cihaz diline otomatik çevirir.
 * Kullanım: <script src="auto-lang.js" data-source="tr" data-skip="#ozel,.alan" defer></script>
 *  data-source : sayfanın yazıldığı dil (varsayılan tr)
 *  data-native : uygulamanın zaten kendisi desteklediği diller (bunlarda hiçbir şey yapılmaz)
 *  data-skip   : çevrilmeyecek alanlar (kullanıcı içeriği, dosya adları, yer adları…)
 * Test için adrese ?lang=de eklenebilir.
 */
(function () {
  'use strict';
  var me = document.currentScript || {};
  var ds = me.dataset || {};
  var SRC = (ds.source || 'tr').toLowerCase();
  var NATIVE = (ds.native || SRC).toLowerCase().split(',').map(function (s) { return s.trim(); });
  var SKIP = ['script', 'style', 'noscript', 'code', 'pre', 'textarea', 'svg', 'canvas', 'iframe', 'select[data-no-i18n]',
    '[translate="no"]', '.notranslate', '[contenteditable="true"]', '[contenteditable=""]']
    .concat(ds.skip ? ds.skip.split(',') : []).filter(Boolean).join(',');

  function pickLang() {
    var q = null;
    try { q = new URLSearchParams(location.search).get('lang'); } catch (e) {}
    var l = String(q || (navigator.languages && navigator.languages[0]) || navigator.language || SRC).toLowerCase();
    if (l.indexOf('zh') === 0) return /tw|hk|mo|hant/.test(l) ? 'zh-TW' : 'zh-CN';
    var b = l.split(/[-_]/)[0];
    return ({ nb: 'no', nn: 'no', fil: 'tl', iw: 'he', jw: 'jv', 'in': 'id' })[b] || b;
  }
  var TL = pickLang();
  if (NATIVE.indexOf(TL.toLowerCase()) >= 0 || NATIVE.indexOf(TL.split('-')[0]) >= 0) return;

  var KEY = 'autolang:' + SRC + ':' + TL;
  var cache = {};
  try { cache = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { cache = {}; }
  var hadCache = Object.keys(cache).length > 0;

  /* ilk çeviri bitene kadar sayfa bir an gizlenir (en fazla 2,5 sn) */
  var root = document.documentElement;
  if (!hadCache) {
    var st = document.createElement('style');
    st.textContent = 'html.autolang-wait body{opacity:0!important}html body{transition:opacity .25s}';
    (document.head || root).appendChild(st);
    root.classList.add('autolang-wait');
    setTimeout(reveal, 2500);
  }
  function reveal() { root.classList.remove('autolang-wait'); }

  var LETTER = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ֐-ۿऀ-ॿ぀-ヿ一-鿿가-힯]/;
  function wanted(s) {
    s = s.trim();
    if (s.length < 2 || s.length > 3000 || !LETTER.test(s)) return false;
    if (/^(https?:\/\/|www\.)\S+$/i.test(s) || /^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(s)) return false;
    return true;
  }
  function skipped(el) { return !el || (el.closest && el.closest(SKIP)); }

  var textRec = new WeakMap();   // metin düğümü -> {src, out}
  var attrRec = new WeakMap();   // eleman -> {attr: {src, out}}
  var pending = {};              // çevrilecek kaynak metinler
  var ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];

  function useText(node) {
    var cur = node.nodeValue, rec = textRec.get(node);
    if (rec && cur === rec.out) return;
    var key = cur.trim();
    if (!wanted(key)) return;
    var tr = cache[key];
    if (tr === undefined) { pending[key] = 1; return; }
    var out = cur.replace(key, tr);
    textRec.set(node, { src: cur, out: out });
    if (out !== cur) node.nodeValue = out;
  }
  function useAttr(el, a) {
    var cur = el.getAttribute(a);
    if (!cur) return;
    var m = attrRec.get(el);
    if (!m) { m = {}; attrRec.set(el, m); }
    if (m[a] && m[a].out === cur) return;
    var key = cur.trim();
    if (!wanted(key)) return;
    var tr = cache[key];
    if (tr === undefined) { pending[key] = 1; return; }
    m[a] = { src: cur, out: tr };
    if (tr !== cur) el.setAttribute(a, tr);
  }

  function scan() {
    var body = document.body;
    if (!body) return;
    var w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) { return skipped(n.parentElement) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; }
    });
    var n;
    while ((n = w.nextNode())) useText(n);
    var els = body.querySelectorAll('[placeholder],[title],[aria-label],[alt],input[type=button],input[type=submit],input[type=reset]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (skipped(el)) continue;
      for (var j = 0; j < ATTRS.length; j++) if (el.hasAttribute(ATTRS[j])) useAttr(el, ATTRS[j]);
      if (el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type)) useAttr(el, 'value');
    }
    var t = document.querySelector('title');
    if (t && t.firstChild) useText(t.firstChild);
    flush();
  }

  var busy = false, saveT = 0;
  function flush() {
    if (busy) return;
    var list = Object.keys(pending);
    if (!list.length) { reveal(); return; }
    var batch = [], size = 0;
    for (var i = 0; i < list.length && batch.length < 80; i++) {
      if (size + list[i].length > 4500 && batch.length) break;
      batch.push(list[i]); size += list[i].length;
    }
    busy = true;
    var body = new URLSearchParams();
    batch.forEach(function (s) { body.append('q', s); });
    fetch('https://translate.googleapis.com/translate_a/t?client=gtx&sl=' + encodeURIComponent(SRC) + '&tl=' + encodeURIComponent(TL) + '&format=text', { method: 'POST', body: body })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (res) {
        if (!Array.isArray(res)) res = [res];
        batch.forEach(function (s, k) {
          var v = res[k];
          if (Array.isArray(v)) v = v[0];
          cache[s] = (typeof v === 'string' && v) ? v : s;
          delete pending[s];
        });
        clearTimeout(saveT);
        saveT = setTimeout(function () { try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) {} }, 400);
        busy = false;
        scan();
      })
      .catch(function () {
        batch.forEach(function (s) { delete pending[s]; });
        busy = false;
        reveal();
      });
  }

  var schedT = 0;
  function schedule() { clearTimeout(schedT); schedT = setTimeout(scan, 120); }

  function start() {
    root.setAttribute('lang', TL);
    scan();
    new MutationObserver(schedule).observe(document.body, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ATTRS.concat(['value'])
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

// ZeitMit website: the phone menu, the hero's changing word, and the contact and waitlist forms.
(function () {
  'use strict';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Menu (phones and small windows)
  var menu = document.getElementById('menu');
  var opener = document.querySelector('[data-menu-open]');
  function setMenu(open) {
    if (!menu || !opener) return;
    menu.hidden = !open;
    opener.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.classList.toggle('z-menu-open', open);
    if (open) { var c = menu.querySelector('[data-menu-close]'); if (c) c.focus(); } else opener.focus();
  }
  if (opener) opener.addEventListener('click', function () { setMenu(true); });
  document.querySelectorAll('[data-menu-close]').forEach(function (b) { b.addEventListener('click', function () { setMenu(false); }); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu && !menu.hidden) setMenu(false); });
  // Back to a wide window: no open menu left behind
  window.addEventListener('resize', function () { if (menu && !menu.hidden && window.innerWidth > 1100) setMenu(false); });

  // "Rent a date." → a mate, a plus-one, a city guide…
  document.querySelectorAll('[data-words]').forEach(function (el) {
    var words; try { words = JSON.parse(el.getAttribute('data-words')); } catch (e) { return; }
    if (!words || words.length < 2 || reduce) return;
    var i = 0;
    setInterval(function () {
      i = (i + 1) % words.length;
      el.textContent = words[i];
      el.style.animation = 'none';
      void el.offsetWidth;
      el.style.animation = '';
    }, 2400);
  });

  // Contact topics: "Write to us below" picks that topic in the form; so does ?topic=… in the address (e.g. from the
  // account deletion page).
  var wanted = new URLSearchParams(location.search).get('topic');
  var topicSel = document.getElementById('c-topic');
  if (wanted && topicSel && topicSel.querySelector('option[value="' + wanted.replace(/[^a-z]/g, '') + '"]')) topicSel.value = wanted;
  document.querySelectorAll('[data-topic]').forEach(function (a) {
    a.addEventListener('click', function () { var sel = document.getElementById('c-topic'); if (sel) sel.value = a.getAttribute('data-topic'); });
  });

  // Forms: sent to the ZeitMit API, which emails the team
  var api = (document.body.getAttribute('data-api') || '').replace(/\/$/, '');
  var lang = document.body.getAttribute('data-lang') || 'de';
  document.querySelectorAll('form[data-form]').forEach(function (form) {
    var kind = form.getAttribute('data-form');
    var msg = form.querySelector('[data-form-msg]');
    var btn = form.querySelector('button[type="submit"]');
    function say(text, ok) {
      if (!msg) return;
      msg.textContent = text;
      msg.className = 'z-form-msg ' + (ok ? 'ok' : 'err');
      msg.hidden = false;
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var data = { lang: lang };
      new FormData(form).forEach(function (v, k) { data[k] = typeof v === 'string' ? v.trim() : v; });
      // Ticked or not, as true/false (a ticked box's own value would be just its value attribute)
      form.querySelectorAll('input[type="checkbox"]').forEach(function (cb) { if (cb.name) data[cb.name] = cb.checked; });
      var email = form.querySelector('[name="email"]');
      var bad = Array.prototype.find.call(form.querySelectorAll('[required]'), function (f) {
        return f.type === 'checkbox' ? !f.checked : !f.value.trim();
      });
      if (bad || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()))) {
        say(form.getAttribute('data-invalid'), false);
        (bad || email).focus();
        return;
      }
      if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
      fetch(api + '/site/' + kind, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) {
          if (r.ok) { form.reset(); say(form.getAttribute('data-ok'), true); return; }
          say(form.getAttribute(r.status === 429 ? 'data-many' : r.status === 400 ? 'data-invalid' : 'data-err'), false);
        })
        .catch(function () { say(form.getAttribute('data-err'), false); })
        .then(function () { if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); } });
    });
  });
})();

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
  function wire(form, url) {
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
      var link = form.querySelector('[name="link"]');
      var bad = Array.prototype.find.call(form.querySelectorAll('[required]'), function (f) {
        return f.type === 'checkbox' ? !f.checked : !f.value.trim() || (f.minLength > 0 && f.value.trim().length < f.minLength);
      });
      if (!bad && email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) bad = email;
      if (!bad && link && link.value.trim() && !/^https?:\/\/\S+\.\S+$/i.test(link.value.trim())) bad = link;
      if (bad) {
        say(form.getAttribute('data-invalid'), false);
        bad.focus();
        return;
      }
      if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) {
          if (r.ok) { form.reset(); say(form.getAttribute('data-ok'), true); return; }
          var key = r.status === 429 ? 'data-many' : r.status === 400 ? 'data-invalid' : r.status === 404 && form.hasAttribute('data-gone') ? 'data-gone' : 'data-err';
          say(form.getAttribute(key), false);
        })
        .catch(function () { say(form.getAttribute('data-err'), false); })
        .then(function () { if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); } });
    });
  }
  document.querySelectorAll('form[data-form]').forEach(function (form) { wire(form, api + '/site/' + form.getAttribute('data-form')); });

  // Careers: the open jobs, written in the admin panel. Until they load (or with none open) the page shows its own
  // "no open roles" note. Job texts are plain text: an empty line starts a paragraph, "- " starts a bullet point.
  var jobsBox = document.querySelector('[data-jobs]');
  var jobTpl = document.getElementById('job-card');
  function jobText(box, text) {
    String(text || '').split(/\n\s*\n/).forEach(function (block) {
      var lines = block.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      if (!lines.length) return;
      if (lines.every(function (l) { return /^[-•*]\s+/.test(l); })) {
        var ul = document.createElement('ul');
        lines.forEach(function (l) { var li = document.createElement('li'); li.textContent = l.replace(/^[-•*]\s+/, ''); ul.appendChild(li); });
        box.appendChild(ul);
      } else {
        var p = document.createElement('p');
        lines.forEach(function (l, i) { if (i) p.appendChild(document.createElement('br')); p.appendChild(document.createTextNode(l)); });
        box.appendChild(p);
      }
    });
  }
  if (jobsBox && jobTpl && api) {
    var kinds = {};
    try { kinds = JSON.parse(jobsBox.getAttribute('data-kinds') || '{}'); } catch (e) { kinds = {}; }
    fetch(api + '/site/jobs?lang=' + lang)
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (jobs) {
        if (!jobs || !jobs.length) return;
        var list = jobsBox.querySelector('[data-jobs-list]');
        jobs.forEach(function (j, n) {
          var node = jobTpl.content.cloneNode(true);
          var card = node.querySelector('.z-job');
          card.style.setProperty('--r', ['-0.4deg', '0.3deg', '-0.2deg'][n % 3]);
          node.querySelector('[data-job-title]').textContent = j.title;
          var kind = node.querySelector('[data-job-kind]');
          if (kinds[j.kind]) kind.textContent = kinds[j.kind]; else kind.remove();
          var place = node.querySelector('[data-job-place]');
          if (j.place) place.textContent = j.place; else place.remove();
          jobText(node.querySelector('[data-job-text]'), j.text);
          var form = node.querySelector('[data-job-form]');
          form.querySelectorAll('[data-for]').forEach(function (l) {
            var id = 'job-' + j.id + '-' + l.getAttribute('data-for');
            l.setAttribute('for', id);
            var f = form.querySelector('[name="' + l.getAttribute('data-for') + '"]');
            if (f) f.id = id;
          });
          var open = node.querySelector('[data-job-apply]');
          open.addEventListener('click', function () {
            var show = form.hidden;
            form.hidden = !show;
            open.setAttribute('aria-expanded', show ? 'true' : 'false');
            if (show) { var first = form.querySelector('input[name="name"]'); if (first) first.focus(); }
          });
          wire(form, api + '/site/jobs/' + encodeURIComponent(j.id) + '/apply');
          list.appendChild(node);
        });
        jobsBox.querySelector('[data-jobs-empty]').hidden = true;
        list.hidden = false;
      })
      .catch(function () { /* the "no open roles" note stays */ });
  }
})();

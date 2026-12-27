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
    // A marked field is fine again once it's changed: the mark and the error note go.
    function unmark(e) {
      var f = e.target;
      if (!f || !f.hasAttribute || !f.hasAttribute('aria-invalid')) return;
      f.removeAttribute('aria-invalid');
      f.classList.remove('is-err');
      if (msg && msg.classList.contains('err')) msg.hidden = true;
    }
    form.addEventListener('input', unmark);
    form.addEventListener('change', unmark);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      form.querySelectorAll('[aria-invalid]').forEach(function (f) { f.removeAttribute('aria-invalid'); f.classList.remove('is-err'); });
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
        // What's wrong with that field (its data-msg; %n: how many characters it has), or the form's general note
        var why = bad.getAttribute('data-msg');
        say(why ? why.replace('%n', String(bad.value.trim().length)) : form.getAttribute('data-invalid'), false);
        bad.setAttribute('aria-invalid', 'true');
        if (bad.classList.contains('z-in')) bad.classList.add('is-err');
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
    var bullet = /^[-•*]\s+/;
    var para = function (lines) {
      var p = document.createElement('p');
      lines.forEach(function (l, i) { if (i) p.appendChild(document.createElement('br')); p.appendChild(document.createTextNode(l)); });
      box.appendChild(p);
    };
    String(text || '').split(/\n\s*\n/).forEach(function (block) {
      var lines = block.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      // Runs of "- " lines become a list, other lines a paragraph. A short line just before a list ("What you'll do")
      // is the list's heading.
      for (var i = 0; i < lines.length;) {
        var isList = bullet.test(lines[i]);
        var j = i;
        while (j < lines.length && bullet.test(lines[j]) === isList) j++;
        var run = lines.slice(i, j);
        if (isList) {
          var ul = document.createElement('ul');
          run.forEach(function (l) { var li = document.createElement('li'); li.textContent = l.replace(bullet, ''); ul.appendChild(li); });
          box.appendChild(ul);
        } else {
          var last = run[run.length - 1];
          if (j < lines.length && last.length <= 60 && !/[.!?]$/.test(last)) {
            if (run.length > 1) para(run.slice(0, -1));
            var h = document.createElement('h2');
            h.className = 'z-h4 z-job-sub';
            h.textContent = last.replace(/:$/, '');
            box.appendChild(h);
          } else para(run);
        }
        i = j;
      }
    });
  }
  // The kind of job ("Full-time"…) and where, as chips; an empty one is left out.
  function jobChips(root, j, kinds) {
    var kind = root.querySelector('[data-job-kind]');
    if (kinds[j.kind]) kind.textContent = kinds[j.kind]; else kind.remove();
    var place = root.querySelector('[data-job-place]');
    if (j.place) place.textContent = j.place; else place.remove();
  }
  function kindsOf(el) {
    try { return JSON.parse(el.getAttribute('data-kinds') || '{}'); } catch (e) { return {}; }
  }
  // The first paragraph of a job text (not a list), cut at a word, for the list on the Careers page.
  function teaser(text) {
    var blocks = String(text || '').split(/\n\s*\n/).map(function (b) { return b.trim(); }).filter(Boolean);
    var first = blocks.filter(function (b) { return !/^[-•*]\s+/.test(b); })[0] || blocks[0] || '';
    first = first.replace(/^[-•*]\s+/gm, '').replace(/\s+/g, ' ');
    return first.length > 220 ? first.slice(0, 220).replace(/\s+\S*$/, '') + '…' : first;
  }

  // Careers: the open jobs as a list. Each links to its own page (its address to share), where the Apply form is.
  if (jobsBox && jobTpl && api) {
    var kinds = kindsOf(jobsBox);
    var jobUrl = jobsBox.getAttribute('data-job-url');
    fetch(api + '/site/jobs?lang=' + lang)
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (jobs) {
        if (!jobs || !jobs.length) return;
        var list = jobsBox.querySelector('[data-jobs-list]');
        jobs.forEach(function (j, n) {
          var node = jobTpl.content.cloneNode(true);
          var card = node.querySelector('.z-job');
          card.style.setProperty('--r', ['-0.4deg', '0.3deg', '-0.2deg'][n % 3]);
          var url = jobUrl + '?id=' + encodeURIComponent(j.id);
          node.querySelector('[data-job-title]').textContent = j.title;
          node.querySelectorAll('[data-job-more]').forEach(function (a) { a.setAttribute('href', url); });
          var more = node.querySelector('.z-btn[data-job-more]');
          more.setAttribute('aria-label', more.textContent + ': ' + j.title);
          var apply = node.querySelector('[data-job-apply]');
          apply.setAttribute('href', url + '#apply');
          apply.setAttribute('aria-label', apply.textContent + ': ' + j.title);
          jobChips(node, j, kinds);
          var t = teaser(j.text);
          if (t) node.querySelector('[data-job-teaser]').textContent = t; else node.querySelector('[data-job-teaser]').remove();
          list.appendChild(node);
        });
        jobsBox.querySelector('[data-jobs-empty]').hidden = true;
        list.hidden = false;
      })
      .catch(function () { /* the "no open roles" note stays */ });
  }

  // A job's own page (/karriere/stelle/?id=…): the whole text and the Apply form. ?id=open is the open application.
  var jobPage = document.querySelector('[data-job-page]');
  if (jobPage && api) {
    var wantedJob = new URLSearchParams(location.search).get('id') || '';
    var showPart = function (part) {
      ['loading', 'gone', 'error', 'view'].forEach(function (p) { var el = jobPage.querySelector('[data-job-' + p + ']'); if (el) el.hidden = p !== part; });
    };
    var showJob = function (j) {
      var view = jobPage.querySelector('[data-job-view]');
      view.querySelector('[data-job-title]').textContent = j.title;
      document.title = j.title + ' – ZeitMit';
      jobChips(view, j, kindsOf(jobPage));
      var chips = view.querySelector('[data-job-chips]');
      if (!chips.children.length) chips.remove();
      jobText(view.querySelector('[data-job-text]'), j.text);
      wire(view.querySelector('[data-job-form]'), api + '/site/jobs/' + encodeURIComponent(j.id) + '/apply');
      showPart('view');
      // From "Apply" on the Careers page: straight to the form, once it's there.
      if (location.hash === '#apply') {
        var box = document.getElementById('apply');
        box.scrollIntoView();
        var first = box.querySelector('input[name="name"]');
        if (first) first.focus({ preventScroll: true });
      }
    };
    // The language switch stays on this job.
    if (wantedJob) {
      document.querySelectorAll('a[hreflang]').forEach(function (a) {
        a.setAttribute('href', a.getAttribute('href').split(/[?#]/)[0] + '?id=' + encodeURIComponent(wantedJob));
      });
    }
    if (!wantedJob) {
      location.replace(jobPage.getAttribute('data-careers') + '#roles');
    } else if (wantedJob === 'open') {
      var heading = jobPage.querySelector('[data-apply-title]');
      heading.textContent = heading.getAttribute('data-open');
      jobPage.querySelector('[data-job-jump]').remove();
      showJob({ id: 'open', title: jobPage.getAttribute('data-open-title'), kind: '', place: '', text: jobPage.getAttribute('data-open-text') });
    } else {
      fetch(api + '/site/jobs?lang=' + lang)
        .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .then(function (jobs) {
          var j = (jobs || []).filter(function (x) { return x.id === wantedJob; })[0];
          if (j) showJob(j); else showPart('gone');
        })
        .catch(function () { showPart('error'); });
    }
  }
})();

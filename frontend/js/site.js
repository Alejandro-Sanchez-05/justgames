/* site.js: shared page behaviour (header sign-in area, gated pages, forms, user-created content).
   It only talks to the backend through api.js. */
(function () {
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function link(text, href, cls) { var a = el('a', cls, text); a.href = href; return a; }
  function ready(fn) { document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn(); }
  function go(url) { location.href = url; }

  var HANDLERS = {
    signin: function (v) { return API.auth.signIn(v).then(function () { go('Index.html'); }); },
    signup: function (v) { return API.auth.signUp(v).then(function () { go('Index.html'); }); },
    post:   function (v) { return API.posts.create(v).then(function (p) { go('Thread.html?post=' + p.id); }); },
    listing: function (v) { return API.products.create(v).then(function (p) { go('Product.html?item=' + p.id); }); }
  };

  function wire(form) {
    var msg = form.querySelector('.form-msg'), btn = form.querySelector('button[type=submit]');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = {};
      new FormData(form).forEach(function (val, k) { if (typeof val === 'string') v[k] = val; });
      msg.textContent = ''; btn.disabled = true;
      Promise.resolve().then(function () { return HANDLERS[form.dataset.form](v); })
        .catch(function (err) { msg.textContent = err.userMessage || 'Something went wrong. Please try again.'; btn.disabled = false; });
    });
  }

  function who(a, tag) { return a ? 'u/' + a : 'Anonymous' + (tag ? ' #' + tag : ''); }
  function postCard(p) {
    var c = el('section', 'card');
    c.appendChild(el('span', 'tag', p.category));
    c.appendChild(el('h3', '', p.title));
    c.appendChild(el('p', '', p.body.length > 140 ? p.body.slice(0, 140) + '\u2026' : p.body));
    var m = el('p', 'meta', 'by ' + who(p.author, p.tag) + ' \u00b7 '); m.appendChild(reportButton('post', p.id, p.id)); c.appendChild(m);
    c.appendChild(link('Join the discussion \u2192', 'Thread.html?post=' + p.id, 'card-link'));
    return c;
  }
  function listingCard(p) {
    var href = 'Product.html?item=' + p.id, c = el('section', 'card'), h = el('h3'), foot = el('div', 'card-foot');
    h.appendChild(link(p.title, href));
    foot.append(el('p', 'price', '$' + p.price.toFixed(2)), link('View listing \u2192', href, 'card-link'));
    c.append(el('span', 'tag', p.platform), el('div', 'video-placeholder', 'No photo yet'), h, el('p', '', p.notes), foot);
    return c;
  }
  function feed(main) {
    var kind = main.dataset.feed;
    var src = { posts: API.posts.listCreated, listings: API.products.listCreated }[kind];
    var make = { posts: postCard, listings: listingCard }[kind];
    if (!src) return;
    src().then(function (items) {
      var cards = items.map(make), pin = main.querySelector('.featured');
      if (!cards.length) return;
      if (pin) pin.after.apply(pin, cards); else main.prepend.apply(main, cards);
    });
  }

  function timeAgo(ts) {
    var m = Math.max(1, Math.round((Date.now() - ts) / 60000));
    if (m < 60) return m + 'm ago';
    var h = Math.round(m / 60); if (h < 24) return h + 'h ago';
    var d = Math.round(h / 24); return d < 30 ? d + 'd ago' : new Date(ts).toLocaleDateString();
  }
  var toastTimer;
  function toast(text, linkText, href) {
    var t = document.querySelector('.toast') || document.body.appendChild(el('div', 'toast'));
    t.replaceChildren(document.createTextNode(text + ' '));
    if (href) t.appendChild(link(linkText, href));
    t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 4000);
  }
  function voteBox(p, inline) {
    var box = el('div', 'votes' + (inline ? ' inline' : '')), up = el('button', 'up', '\u25B2'), dn = el('button', 'dn', '\u25BC'), sc = el('span', 'score');
    up.type = dn.type = 'button'; up.setAttribute('aria-label', 'Upvote'); dn.setAttribute('aria-label', 'Downvote');
    var cur = 0;   // this user's current vote, so clicking the same arrow again clears it
    function paint(x) {
      cur = x.myVote;
      sc.textContent = x.score; sc.className = 'score' + (x.myVote === 1 ? ' up' : x.myVote === -1 ? ' down' : '');
      up.classList.toggle('on', x.myVote === 1); dn.classList.toggle('on', x.myVote === -1);
      up.setAttribute('aria-pressed', x.myVote === 1); dn.setAttribute('aria-pressed', x.myVote === -1);
    }
    function cast(d) {
      return function () {
        if (!API.auth.user()) return toast('Sign in to vote.', 'Sign in', 'Sign In.html#signin');
        API.posts.vote(p.id, cur === d ? 0 : d).then(paint).catch(function (e) { toast(e.userMessage || 'Could not vote.'); });
      };
    }
    up.addEventListener('click', cast(1)); dn.addEventListener('click', cast(-1));
    box.append(up, sc, dn); paint(p); return box;
  }
  var REASONS = ['Spam', 'Harassment or bullying', 'Hate or abusive content', 'Illegal content', 'Something else'];
  function reportButton(type, postId, targetId) {
    var b = el('button', 'report-btn', '\u2691 Report'); b.type = 'button'; b.setAttribute('aria-label', 'Report this ' + type);
    b.addEventListener('click', function () { openReport(type, postId, targetId, b); });
    return b;
  }
  // The dialog is added to <body>, outside the bulge filter, so it stays sharp and clicks land where they look.
  function openReport(type, postId, targetId, opener) {
    var back = el('div', 'modal-backdrop'), box = el('div', 'modal card'), form = el('form', 'form'), fs = el('fieldset');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Report this ' + type);
    fs.appendChild(el('legend', '', 'Why are you reporting this ' + type + '?'));
    REASONS.forEach(function (r) { var l = el('label', 'radio'), i = el('input'); i.type = 'radio'; i.name = 'reason'; i.value = r; l.append(i, r); fs.appendChild(l); });
    var det = el('textarea'); det.name = 'details'; det.rows = 3; det.maxLength = 500; det.placeholder = 'Anything else the moderators should know? (optional)'; det.setAttribute('aria-label', 'Additional details');
    var msg = el('p', 'form-msg'); msg.setAttribute('role', 'alert');
    var row = el('div', 'actions'), cancel = el('button', 'btn ghost', 'Cancel'), send = el('button', 'btn', 'Send report');
    cancel.type = 'button'; send.type = 'submit'; row.append(cancel, send);
    form.append(fs, det, msg, row); box.append(el('h3', '', 'Report this ' + type), form); back.appendChild(box); document.body.appendChild(back);
    function onKey(e) { if (e.key === 'Escape') close(); }
    function close() { document.removeEventListener('keydown', onKey); back.remove(); if (opener) opener.focus(); }
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', function (e) { if (e.target === back) close(); });
    cancel.addEventListener('click', close);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var picked = form.querySelector('input[name=reason]:checked');
      if (!picked) { msg.textContent = 'Choose a reason for your report.'; return; }
      send.disabled = true; msg.textContent = '';
      API.reports.create({ type: type, postId: postId, targetId: targetId, reason: picked.value, details: det.value })
        .then(function () {
          var done = el('button', 'btn', 'Close'); done.type = 'button'; done.addEventListener('click', close);
          box.replaceChildren(el('h3', '', 'Thanks for letting us know'), el('p', '', 'Your report was sent to the moderators.'), done); done.focus();
        })
        .catch(function (err) { msg.textContent = err.userMessage || 'Something went wrong. Please try again.'; send.disabled = false; });
    });
    (form.querySelector('input') || cancel).focus();
  }
  // Small "Edit" / "Delete" buttons shown only when the server says this visitor may use them (canEdit / canDelete).
  function actionButtons(item, onEdit, onDelete) {
    var row = el('span', 'item-actions');
    if (item.canEdit && onEdit) { var e = el('button', 'linklike', 'Edit'); e.type = 'button'; e.addEventListener('click', onEdit); row.appendChild(e); }
    if (item.canDelete && onDelete) { var d = el('button', 'linklike danger', 'Delete'); d.type = 'button'; d.addEventListener('click', function () { if (window.confirm('Delete this? This cannot be undone.')) onDelete(); }); row.appendChild(d); }
    return row;
  }
  window.JG = { reportButton: reportButton, who: who, timeAgo: timeAgo, toast: toast, voteBox: voteBox, actionButtons: actionButtons };

  ready(function () { API.ready.then(init); });

  function init() {
    var user = API.auth.user(), main = document.querySelector('main');
    if (main) {
      main.id = 'content';
      var skip = link('Skip to content', '#content', 'skip-link');
      document.body.insertBefore(skip, document.body.firstChild);
    }

    var wrap = document.querySelector('.nav-wrap');
    if (wrap) {
      var box = el('div', 'auth');
      if (user) {
        var out = el('button', 'linklike', 'Sign out'); out.type = 'button';
        out.addEventListener('click', function () { out.disabled = true; API.auth.signOut().then(function () { location.reload(); }); });   // wait for the server to clear the cookie before reloading
        box.append(link('@' + user.username, 'Profile.html', 'user'), link('New post', 'New Post.html', 'btn sm'), out);
      } else {
        box.append(link('Sign in', 'Sign In.html#signin', 'btn sm ghost'), link('Create account', 'Sign In.html#signup', 'btn sm'));
      }
      wrap.appendChild(box);
    }

    document.querySelectorAll('[data-guest-only]').forEach(function (n) { n.hidden = !!user; });
    document.querySelectorAll('[data-user-only]').forEach(function (n) { n.hidden = !user; });

    var gate = document.querySelector('[data-requires-auth]');
    if (gate && !user) {
      var card = el('section', 'card');
      card.appendChild(el('h3', '', 'Sign in required'));
      card.appendChild(el('p', '', 'You need an account to ' + gate.dataset.requiresAuth + '.'));
      var row = el('div', 'hero-cta');
      row.append(link('Sign in', 'Sign In.html#signin', 'btn'), link('Create account', 'Sign In.html#signup', 'btn ghost'));
      card.appendChild(row);
      gate.replaceChildren(card);
    }

    document.querySelectorAll('form[data-form]').forEach(wire);

    var tabs = document.querySelector('.tabs');
    if (tabs) {
      var show = function () {
        var up = location.hash === '#signup';
        document.getElementById('signin-form').hidden = up;
        document.getElementById('signup-form').hidden = !up;
        document.getElementById('tab-signin').setAttribute('aria-current', up ? 'false' : 'page');
        document.getElementById('tab-signup').setAttribute('aria-current', up ? 'page' : 'false');
      };
      show(); window.addEventListener('hashchange', show);
    }

    var f = document.querySelector('main[data-feed]'); if (f) feed(f);
  }
})();

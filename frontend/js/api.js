/* api.js: the ONE place where the website talks to the backend (REST API under /api, JSON).
   Every function returns a Promise. Errors arrive as rejections with err.userMessage, a friendly sentence ready to show on the page.
   Authentication: the server sets an HttpOnly cookie holding a JWT, so this file never touches the token itself.
   The signed-in user is cached in localStorage only as a hint for the interface; the server decides what is allowed. */
(function () {
  var BASE = window.JG_API_BASE || '';   // '' = the same address that served this page
  var CACHE = 'jg:user';

  function cached() { try { return JSON.parse(localStorage.getItem(CACHE)); } catch (e) { return null; } }
  function remember(u) { try { u ? localStorage.setItem(CACHE, JSON.stringify(u)) : localStorage.removeItem(CACHE); } catch (e) { /* storage blocked: fine */ } return u; }

  function request(method, path, body) {
    var opts = { method: method, credentials: 'include', headers: { 'X-Requested-With': 'JG' } };   // the header is the server's CSRF check
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch(BASE + '/api' + path, opts).then(function (r) {
      return r.text().then(function (t) {
        var d = null; try { d = JSON.parse(t); } catch (e) { /* not JSON */ }
        if (!r.ok) { var err = new Error((d && d.error) || 'Something went wrong. Please try again.'); err.userMessage = err.message; err.status = r.status; throw err; }
        return d;
      });
    }, function () { var e = new Error('Could not reach the server. Check your connection and try again.'); e.userMessage = e.message; throw e; });
  }
  var enc = encodeURIComponent;
  function query(o) { var a = []; Object.keys(o || {}).forEach(function (k) { if (o[k]) a.push(enc(k) + '=' + enc(o[k])); }); return a.length ? '?' + a.join('&') : ''; }
  var notFoundToNull = function (e) { return e.status === 404 ? null : Promise.reject(e); };
  var isCreated = function (x) { return /^\d+$/.test(x.id); };   // sample content has a word as its id; content made by visitors has a number

  var auth = {
    user: function () { return cached(); },
    signUp: function (f) { return request('POST', '/auth/signup', { username: f.username, email: f.email, password: f.password }).then(function (d) { return remember(d.user); }); },
    signIn: function (f) { return request('POST', '/auth/signin', { email: f.email, password: f.password }).then(function (d) { return remember(d.user); }); },
    signOut: function () { remember(null); return request('POST', '/auth/signout', {}).catch(function () {}); }
  };

  var posts = {
    feed: function (o) { o = o || {}; return request('GET', '/posts' + query({ sort: o.sort, category: o.category, q: o.q })).then(function (d) { return d.posts; }); },
    get: function (id) { return request('GET', '/posts/' + enc(id)).catch(notFoundToNull); },
    create: function (f) { return request('POST', '/posts', { title: f.title, body: f.body, category: f.category }); },
    update: function (id, f) { return request('PUT', '/posts/' + enc(id), { title: f.title, body: f.body, category: f.category }); },
    remove: function (id) { return request('DELETE', '/posts/' + enc(id)); },
    reply: function (id, f) { return request('POST', '/posts/' + enc(id) + '/replies', { body: f.body }); },
    updateReply: function (cid, f) { return request('PUT', '/comments/' + enc(cid), { body: f.body }); },
    removeReply: function (cid) { return request('DELETE', '/comments/' + enc(cid)); },
    vote: function (id, dir) { return request('POST', '/posts/' + enc(id) + '/vote', { dir: dir > 0 ? 1 : dir < 0 ? -1 : 0 }); },
    listCreated: function () { return posts.feed({ sort: 'new' }).then(function (a) { return a.filter(isCreated); }); }
  };

  var products = {
    list: function (o) { o = o || {}; return request('GET', '/listings' + query({ q: o.q, platform: o.platform })).then(function (d) { return d.listings; }); },
    get: function (id) { return request('GET', '/listings/' + enc(id)).catch(notFoundToNull); },
    create: function (f) { return request('POST', '/listings', f); },
    update: function (id, f) { return request('PUT', '/listings/' + enc(id), f); },
    remove: function (id) { return request('DELETE', '/listings/' + enc(id)); },
    inquire: function (id, f) { return request('POST', '/listings/' + enc(id) + '/inquiries', { message: f.message }); },
    inquiries: function (id) { return request('GET', '/listings/' + enc(id) + '/inquiries').then(function (d) { return d.inquiries; }); },
    listCreated: function () { return products.list().then(function (a) { return a.filter(isCreated); }); }
  };

  var account = { overview: function () { return request('GET', '/me/overview'); } };
  var reports = { create: function (f) { return request('POST', '/reports', { type: f.type, postId: f.postId, targetId: f.targetId, reason: f.reason, details: f.details }); } };
  var mod = {
    reports: function (status) { return request('GET', '/mod/reports' + query({ status: status })).then(function (d) { return d.reports; }); },
    setStatus: function (id, status) { return request('PUT', '/mod/reports/' + enc(id), { status: status }); },
    ban: function (reportId, days, reason) { return request('POST', '/mod/bans', { reportId: reportId, days: days, reason: reason }); }
  };

  // Asks the server who is signed in (so a token that expired or was cleared is noticed) and refreshes the cached hint.
  var ready = request('GET', '/me').then(function (d) { remember(d.user); return d.user; }, function () { return cached(); });

  window.API = { auth: auth, posts: posts, products: products, account: account, reports: reports, mod: mod, ready: ready };
})();

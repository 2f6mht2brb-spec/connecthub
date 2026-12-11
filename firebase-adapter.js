/* ConnectHub – Firebase adapter.
   Gives the app the same services it had inside Claude (database, sign-in, photo storage, downloads)
   using Firebase (free Spark plan: Authentication + Cloud Firestore only — no billing needed).
   Photos and files are stored inside Firestore in small pieces, so Cloud Storage is not required. */
(function () {
  'use strict';
  var GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  var cfg = window.FIREBASE_CONFIG || {};
  var ready = !!(cfg.apiKey && !/PASTE/i.test(cfg.apiKey) && cfg.projectId);

  function el(html) { var d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; }
  function onReady(fn) { if (document.body) fn(); else document.addEventListener('DOMContentLoaded', fn); }

  if (!ready || !window.firebase) {
    window.claude = { use: function () { return Promise.resolve(null); } };
    onReady(function () {
      document.body.prepend(el('<div style="background:#fff4d6;color:#5a4300;padding:10px 16px;font:14px/1.4 system-ui,sans-serif">' +
        'ConnectHub is not connected to Firebase yet, so contacts are saved on this device only. ' +
        'Fill in <b>firebase-config.js</b> (see README) to sync and share.</div>'));
    });
    return;
  }

  firebase.initializeApp(cfg);
  var auth = firebase.auth(), fs = firebase.firestore();
  try { fs.enablePersistence({ synchronizeTabs: true }).catch(function () {}); } catch (e) {}

  // ---------- sign-in screen ----------
  var gate = null, who = null;
  function showLogin(msg) {
    onReady(function () {
      if (!gate) {
        gate = el('<div style="position:fixed;inset:0;z-index:100;background:#fff;color:#111;display:grid;place-items:center;padding:24px;font:16px/1.5 system-ui,sans-serif">' +
          '<div style="max-width:360px;text-align:center"><div style="font:800 30px/1.1 Archivo,system-ui,sans-serif">Sourcing ConnectHub</div>' +
          '<p style="color:#e4002b;font-weight:600;margin:6px 0 24px">Every partner, one tap away.</p>' +
          '<button id="gsign" style="font:600 16px system-ui;min-height:48px;padding:0 20px;border-radius:10px;border:0;background:#e4002b;color:#fff;cursor:pointer">Sign in with Google</button>' +
          '<p id="gmsg" style="color:#666;font-size:14px;margin-top:16px"></p></div></div>');
        document.body.appendChild(gate);
        gate.querySelector('#gsign').onclick = function () {
          var p = new firebase.auth.GoogleAuthProvider();
          p.setCustomParameters({ prompt: 'select_account' });
          // Popup first everywhere: on iPhone, redirect sign-in loses the result because Safari blocks
          // the firebaseapp.com storage it relies on (the page just comes back to this screen).
          var m = gate.querySelector('#gmsg'); m.textContent = 'Opening Google sign-in…';
          auth.signInWithPopup(p).catch(function (e) {
            var c = e.code || '';
            if (c === 'auth/popup-blocked' || c === 'auth/operation-not-supported-in-this-environment') return auth.signInWithRedirect(p);
            throw e;
          }).catch(function (e) {
            var c = e.code || '';
            m.textContent = c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request' ? 'Sign-in window was closed. Tap the button to try again.'
              : 'Sign-in failed: ' + (e.message || c);
          });
        };
      }
      gate.style.display = 'grid';
      if (msg) gate.querySelector('#gmsg').textContent = msg;
    });
  }
  function showWho(u) {
    onReady(function () {
      if (gate) gate.style.display = 'none';
      if (!who) {
        who = el('<div style="text-align:center;font:13px system-ui,sans-serif;color:#777;padding:18px 0 28px"></div>');
        document.body.appendChild(who);
      }
      who.innerHTML = '';
      who.append('Signed in as ' + (u.email || u.displayName || 'you') + ' · ');
      var b = document.createElement('a'); b.href = '#'; b.textContent = 'Sign out'; b.style.color = '#e4002b';
      b.onclick = function (e) { e.preventDefault(); auth.signOut().then(function () { location.reload(); }); };
      who.append(b);
    });
  }
  auth.getRedirectResult().catch(function (e) { showLogin('Sign-in failed: ' + (e.message || e.code)); });
  var userP = new Promise(function (resolve) {
    auth.onAuthStateChanged(function (u) { if (u) { showWho(u); resolve(u); } else showLogin(); });
  });

  // ---------- database (same shape the app expects) ----------
  function clean(d) { return JSON.parse(JSON.stringify(d)); }
  function wrapDoc(ref) {
    return {
      id: ref.id, path: ref.path,
      get: function () { return ref.get(); },
      set: function (d) { return ref.set(clean(d)); },
      update: function (d) { return ref.update(clean(d)); },
      delete: function () { return ref.delete(); },
      onSnapshot: function (n, e) { return ref.onSnapshot({ includeMetadataChanges: true }, n, e); },
      acquire: function () { return Promise.resolve({ acquired: false }); }
    };
  }
  function wrapQuery(q) {
    return {
      get: function () { return q.get(); },
      onSnapshot: function (n, e) { return q.onSnapshot({ includeMetadataChanges: true }, n, e); },
      where: function (a, b, c) { return wrapQuery(q.where(a, b, c)); },
      orderBy: function (a, b) { return wrapQuery(q.orderBy(a, b)); },
      limit: function (n) { return wrapQuery(q.limit(n)); }
    };
  }
  function wrapCol(ref) {
    var w = wrapQuery(ref);
    w.path = ref.path;
    w.doc = function (id) { return wrapDoc(id ? ref.doc(id) : ref.doc()); };
    w.add = function (d) { return ref.add(clean(d)).then(wrapDoc); };
    return w;
  }
  var db = { doc: function (p) { return wrapDoc(fs.doc(p)); }, collection: function (p) { return wrapCol(fs.collection(p)); } };
  var user = {
    id: function () { return userP.then(function (u) { return u.uid; }); },
    can: function () { return Promise.resolve(true); },
    canEdit: function () { return Promise.resolve(true); },
    isOwner: function () { return Promise.resolve(true); }
  };

  // ---------- photos & files stored in Firestore (chunks of ~700 KB) ----------
  var CH = 700000, cache = {}, loading = {};
  function toB64(blob) { return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1] || ''); }; r.onerror = no; r.readAsDataURL(blob); }); }
  function fromB64(s, type) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Blob([u], { type: type || 'application/octet-stream' }); }
  var assets = {
    upload: function (blob) {
      return userP.then(function () { return toB64(blob); }).then(function (b64) {
        if (b64.length > CH * 40) throw { code: 'too_large', message: 'File is larger than about 20 MB' };
        var id = 'fs:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), key = id.slice(3), n = Math.ceil(b64.length / CH) || 1, jobs = [];
        for (var i = 0; i < n; i++) jobs.push(fs.doc('assets/' + key + '_' + i).set({ d: b64.slice(i * CH, (i + 1) * CH) }));
        return Promise.all(jobs).then(function () {
          return fs.doc('assets/' + key).set({ type: blob.type || '', size: blob.size, chunks: n, at: Date.now() });
        }).then(function () { cache[id] = URL.createObjectURL(blob); return { id: id, url: cache[id], sizeBytes: blob.size, contentType: blob.type }; });
      });
    },
    delete: function (id) {
      if (!/^fs:/.test(id)) return Promise.resolve();
      var key = id.slice(3);
      return fs.doc('assets/' + key).get().then(function (s) {
        var n = (s.exists && s.data().chunks) || 0, jobs = [fs.doc('assets/' + key).delete()];
        for (var i = 0; i < n; i++) jobs.push(fs.doc('assets/' + key + '_' + i).delete());
        return Promise.all(jobs);
      });
    },
    list: function () { return Promise.resolve({ assets: [], usage: {} }); }
  };
  function loadBlob(id) {
    if (loading[id]) return loading[id];
    var key = id.slice(3);
    loading[id] = userP.then(function () { return fs.doc('assets/' + key).get(); }).then(function (s) {
      if (!s.exists) throw new Error('missing');
      var m = s.data(), jobs = [];
      for (var i = 0; i < m.chunks; i++) jobs.push(fs.doc('assets/' + key + '_' + i).get());
      return Promise.all(jobs).then(function (ps) { return fromB64(ps.map(function (p) { return p.data().d; }).join(''), m.type); });
    });
    loading[id].catch(function () { delete loading[id]; });
    return loading[id];
  }
  window.getAssetBlob = function (id) {
    if (!/^fs:/.test(String(id))) return fetch(id).then(function (r) { if (!r.ok) throw new Error('fetch ' + r.status); return r.blob(); });
    return loadBlob(id);
  };
  // Synchronous URL for <img src> / <a href>: a placeholder that is swapped for the real picture once loaded.
  window.blobUrl = function (id) {
    id = String(id || '');
    if (!/^fs:/.test(id)) return id;
    if (cache[id]) return cache[id];
    var ph = GIF + '#' + id;
    loadBlob(id).then(function (b) {
      cache[id] = URL.createObjectURL(b);
      document.querySelectorAll('img[src="' + ph + '"]').forEach(function (x) { x.src = cache[id]; });
      document.querySelectorAll('a[href="' + ph + '"]').forEach(function (x) { x.href = cache[id]; });
    }).catch(function () {});
    return ph;
  };
  // Images re-rendered later (list refresh) pick up the cache automatically; also patch any placeholder that appears.
  new MutationObserver(function () {
    document.querySelectorAll('img[src^="' + GIF + '#fs:"],a[href^="' + GIF + '#fs:"]').forEach(function (x) {
      var id = (x.getAttribute('src') || x.getAttribute('href')).split('#')[1];
      if (cache[id]) { if (x.tagName === 'A') x.href = cache[id]; else x.src = cache[id]; } else window.blobUrl(id);
    });
  }).observe(document.documentElement, { childList: true, subtree: true });

  // ---------- downloads ----------
  var downloads = {
    save: function (o) {
      var blob = o.data instanceof Blob ? o.data : new Blob([o.data]);
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = o.filename || 'download';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
      return Promise.resolve();
    }
  };

  // ---------- Smart reading: Google Gemini via Firebase AI Logic ----------
  // Same call shape the app used with Claude: sample(prompt, {images:[Blob], modelTier}) -> {text}.
  var GS = 'https://www.gstatic.com/firebasejs/' + (cfg.sdkVersion || '13.5.0') + '/';
  // Free (no-billing) Gemini models, tried in order: if one is busy (429/overloaded) the next is used.
  var MODELS = cfg.aiModels || ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
  var aiP = null, firstOK = 0;
  function getAI() {
    if (!aiP) {
      aiP = Promise.all([import(GS + 'firebase-app.js'), import(GS + 'firebase-ai.js'), import(GS + 'firebase-app-check.js')])
        .then(function (m) {
          var A = m[0], AI = m[1], AC = m[2];
          var app = A.initializeApp(cfg, 'gemini');
          if (cfg.recaptchaKey) {
            AC.initializeAppCheck(app, { provider: new AC.ReCaptchaEnterpriseProvider(cfg.recaptchaKey), isTokenAutoRefreshEnabled: true });
          }
          var ai = AI.getAI(app, { backend: new AI.GoogleAIBackend() });
          return MODELS.map(function (name) {
            return AI.getGenerativeModel(ai, { model: name, generationConfig: { temperature: 0, responseMimeType: 'application/json' } });
          });
        });
      aiP.catch(function () { aiP = null; });
    }
    return aiP;
  }
  function b64(blob) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).split(',')[1]); };
      r.onerror = rej; r.readAsDataURL(blob);
    });
  }
  function aiErr(e) {
    var msg = String((e && (e.message || e.code)) || e), x = new Error(msg);
    x.code = /429|RESOURCE_EXHAUSTED|quota/i.test(msg) ? 'rate_limited'
      : /503|UNAVAILABLE|overloaded|network|Failed to fetch/i.test(msg) ? 'unavailable'
      : /app.?check|PERMISSION_DENIED|403|API has not been used|disabled/i.test(msg) ? 'not_set_up' : 'ai_error';
    return x;
  }
  // Gemini is trained to give boxes as box_2d = [ymin, xmin, ymax, xmax] on a 0-1000 scale.
  // We ask for exactly that, then convert to the app's [x0, y0, x1, y1] fractions.
  var BOXNOTE = '\nBOX FORMAT (overrides any box format above): write every "box" as [ymin, xmin, ymax, xmax], integers 0-1000 of that image\'s height (y) and width (x).';
  function fixBoxes(o) {
    if (Array.isArray(o)) { o.forEach(fixBoxes); return o; }
    if (o && typeof o === 'object') {
      Object.keys(o).forEach(function (k) {
        var b = o[k];
        if (k === 'box' && Array.isArray(b) && b.length === 4 && b.every(function (n) { return typeof n === 'number'; })) {
          var s = Math.max.apply(null, b) > 1.5 ? 1000 : 1;
          var y0 = Math.min(b[0], b[2]) / s, x0 = Math.min(b[1], b[3]) / s, y1 = Math.max(b[0], b[2]) / s, x1 = Math.max(b[1], b[3]) / s;
          o[k] = [x0, y0, x1, y1].map(function (n) { return Math.max(0, Math.min(1, n)); });
        } else fixBoxes(b);
      });
    }
    return o;
  }
  function boxText(text) {
    var t = String(text || ''), a = t.search(/[\[{]/), z = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
    try { return JSON.stringify(fixBoxes(JSON.parse(a >= 0 && z > a ? t.slice(a, z + 1) : t))); } catch (e) { return t; }
  }
  function sample(prompt, opts) {
    opts = opts || {};
    var hasBox = /\bbox\b/.test(prompt);
    if (hasBox) prompt += BOXNOTE;
    return Promise.all([getAI(), Promise.all((opts.images || []).map(function (b) {
      return b64(b).then(function (d) { return { inlineData: { data: d, mimeType: b.type || 'image/jpeg' } }; });
    }))]).then(function (r) {
      var models = r[0], parts = [prompt].concat(r[1]), last = null;
      function attempt(k) {
        if (k >= models.length) throw last;
        var i = (firstOK + k) % models.length;
        return models[i].generateContent(parts).then(function (res) { firstOK = i; return res; }, function (e) {
          last = aiErr(e);
          if (last.code === 'rate_limited' || last.code === 'unavailable') return attempt(k + 1);
          throw last;
        });
      }
      return attempt(0);
    }).then(function (res) {
      var text = res.response.text();
      if (hasBox) text = boxText(text);
      if (opts.onText) { try { opts.onText({ text: text }); } catch (e) {} }
      return { text: text };
    }, function (e) { throw e && e.code ? e : aiErr(e); });
  }
  // One tiny test call per session so the app can fall back to the free reader quickly.
  var okP = null, okAt = 0;
  window.aiReady = function () {
    if (okP && (okAt === 0 || Date.now() - okAt < 60000)) return okP;
    okAt = 0;
    okP = userP.then(function () { return sample('Reply with {"ok":true}'); })
      .then(function () { return true; }, function (e) { console.warn('Gemini not available:', e.code, e.message); okAt = Date.now(); return false; });
    return okP;
  };

  window.claude = {
    use: function (name) {
      if (name === 'sample') return userP.then(function () { return sample; });
      if (name === 'db') return userP.then(function () { return db; });
      if (name === 'user') return userP.then(function () { return user; });
      if (name === 'assets') return userP.then(function () { return assets; });
      if (name === 'downloads') return Promise.resolve(downloads);
      return Promise.resolve(null); // no Google Drive connector
    }
  };
})();

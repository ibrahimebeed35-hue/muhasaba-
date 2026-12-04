/* بودكاست مؤثر — نسخة صوت مؤقتة (تتغير لفيديو لما توصل الملفات) */
(function () {
  var CACHE = 'mh-podcast-v1';
  var GROUPS = [
  {
    "name": "تدبر سورة الفاتحة",
    "who": "الشيخ أمجد سمير",
    "eps": [
      {
        "id": "fatiha-01",
        "t": "١- فاتحة الفاتحة",
        "f": "fatiha-01.m4a",
        "d": 5001.6,
        "sz": 21311409
      },
      {
        "id": "fatiha-02",
        "t": "٢- مقاصد الفاتحة",
        "f": "fatiha-02.m4a",
        "d": 4769.0,
        "sz": 19660925
      },
      {
        "id": "fatiha-03",
        "t": "٣- الشافية",
        "f": "fatiha-03.m4a",
        "d": 4775.3,
        "sz": 19686191
      },
      {
        "id": "fatiha-04",
        "t": "٤- الصلاة",
        "f": "fatiha-04.m4a",
        "d": 3725.3,
        "sz": 15356396
      },
      {
        "id": "fatiha-05",
        "t": "٥- الأساس",
        "f": "fatiha-05.m4a",
        "d": 3974.0,
        "sz": 16379603
      }
    ]
  },
  {
    "name": "الاستعداد لرمضان",
    "who": "الشيخ أمجد سمير",
    "eps": [
      {
        "id": "ramadan-01",
        "t": "١- الاستعداد لرمضان",
        "f": "ramadan-01.m4a",
        "d": 3967.2,
        "sz": 16358320
      },
      {
        "id": "ramadan-02",
        "t": "٢- منزلة اليقظة",
        "f": "ramadan-02.m4a",
        "d": 4362.5,
        "sz": 17986929
      },
      {
        "id": "ramadan-03",
        "t": "٣- شعبان اليقظة",
        "f": "ramadan-03.m4a",
        "d": 4011.5,
        "sz": 16537509
      },
      {
        "id": "ramadan-04",
        "t": "٤- رمضان الجوع",
        "f": "ramadan-04.m4a",
        "d": 4538.2,
        "sz": 18672369
      }
    ]
  },
  {
    "name": "السيرة النبوية",
    "who": "المهندس أحمد عامر",
    "eps": [
      {
        "id": "seerah-01",
        "t": "١- العالم قبل الإسلام",
        "f": "seerah-01.m4a",
        "d": 2782.1,
        "sz": 11471988
      },
      {
        "id": "seerah-02",
        "t": "٢- مولد النبي وبداية شبابه",
        "f": "seerah-02.m4a",
        "d": 2763.5,
        "sz": 11402210
      },
      {
        "id": "seerah-03",
        "t": "٣- وصف النبي وزواجه من السيدة خديجة (ج١)",
        "f": "seerah-03.m4a",
        "d": 1664.5,
        "sz": 6871061
      },
      {
        "id": "seerah-04",
        "t": "٤- وصف النبي وزواجه من السيدة خديجة (ج٢)",
        "f": "seerah-04.m4a",
        "d": 1473.8,
        "sz": 6080633
      },
      {
        "id": "seerah-05",
        "t": "٥- نزول الوحي والدعوة السرية بمكة",
        "f": "seerah-05.m4a",
        "d": 3932.0,
        "sz": 16174511
      }
    ]
  }
];
  var FLAT = [];
  GROUPS.forEach(function (g) { g.eps.forEach(function (e) { e.group = g.name; FLAT.push(e); }); });

  var host = null;
  var audio = null;
  var nowTitle = null;
  var playing = null;
  var objUrl = null;
  var queue = [];
  var qrunning = false;
  var qline = null;

  function abs(f) { return new URL('podcast/' + f, location.href).href; }
  function mk(tag, cls, txt) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (txt != null) d.textContent = txt;
    return d;
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDur(s) {
    s = Math.max(0, Math.round(s));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? h + ':' + pad(m) + ':' + pad(r) : m + ':' + pad(r);
  }
  function fmtMB(b) { return (b / 1048576).toFixed(1) + ' م.ب'; }
  function hasCache() { return typeof caches !== 'undefined' && !!caches.open; }

  function cached(f) {
    if (!hasCache()) return Promise.resolve(null);
    return caches.match(abs(f), { ignoreSearch: true }).then(function (r) { return r || null; }).catch(function () { return null; });
  }

  function setBtn(ep, txt, cls) {
    ep._btn.textContent = txt;
    ep._btn.className = 'mh-pod-btn' + (cls ? ' ' + cls : '');
  }

  function mark(ep, st) {
    ep._state = st;
    ep._row.classList.remove('mh-pod-on');
    if (st === 'cached') {
      ep._row.classList.add('mh-pod-saved');
      setBtn(ep, playing === ep.id ? 'شغّالة ♪' : 'تشغيل ▶', 'mh-pod-go');
    } else if (st === 'busy') {
      setBtn(ep, ep._pct || 'بنزّل…', 'mh-pod-busy');
    } else {
      ep._row.classList.remove('mh-pod-saved');
      setBtn(ep, 'تحميل', 'mh-pod-dl');
    }
  }

  function download(ep, thenPlay) {
    if (ep._state === 'busy') return Promise.resolve(false);
    if (!hasCache()) { ep._meta.textContent = 'التخزين مش متاح في المتصفح ده'; return Promise.resolve(false); }
    ep._pct = 'بنزّل…';
    mark(ep, 'busy');
    return new Promise(function (resolve) {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', abs(ep.f), true);
      xhr.responseType = 'blob';
      xhr.onprogress = function (ev) {
        if (ev.lengthComputable && ev.total) {
          ep._pct = 'بنزّل ' + Math.round(ev.loaded / ev.total * 100) + '٪';
          setBtn(ep, ep._pct, 'mh-pod-busy');
        }
      };
      xhr.onerror = function () {
        ep._meta.textContent = fmtDur(ep.d) + ' · ' + fmtMB(ep.sz) + ' · فشل التحميل، جرّبي تاني';
        mark(ep, 'none');
        resolve(false);
      };
      xhr.onload = function () {
        if (xhr.status !== 200) {
          ep._meta.textContent = 'فشل التحميل (' + xhr.status + ')';
          mark(ep, 'none');
          resolve(false);
          return;
        }
        var blob = xhr.response;
        caches.open(CACHE).then(function (c) {
          return c.put(abs(ep.f), new Response(blob, { headers: { 'Content-Type': 'audio/mp4' } }));
        }).then(function () {
          ep._meta.textContent = fmtDur(ep.d) + ' · ' + fmtMB(blob.size) + ' · محفوظة على جهازك ✓';
          mark(ep, 'cached');
          if (thenPlay) play(ep);
          resolve(true);
        }).catch(function () {
          ep._meta.textContent = 'مساحة التخزين مش كفاية';
          mark(ep, 'none');
          resolve(false);
        });
      };
      xhr.send();
    });
  }

  function play(ep) {
    if (playing === ep.id) {
      if (audio.paused) audio.play(); else audio.pause();
      return;
    }
    cached(ep.f).then(function (res) {
      if (!res) { download(ep, true); return; }
      return res.blob().then(function (b) {
        if (objUrl) URL.revokeObjectURL(objUrl);
        objUrl = URL.createObjectURL(b);
        if (playing) { var p = FLAT.filter(function (x) { return x.id === playing; })[0]; if (p) mark(p, 'cached'); }
        playing = ep.id;
        audio.src = objUrl;
        nowTitle.textContent = ep.group + ' · ' + ep.t;
        audio.play();
        mark(ep, 'cached');
      });
    });
  }

  function buildRow(ep) {
    var row = mk('div', 'mh-pod-row');
    var main = mk('div', 'mh-pod-main');
    var t = mk('div', 'mh-pod-t', ep.t);
    var meta = mk('div', 'mh-pod-m', fmtDur(ep.d) + ' · ' + fmtMB(ep.sz));
    main.appendChild(t);
    main.appendChild(meta);
    var btn = mk('button', 'mh-pod-btn mh-pod-dl', 'تحميل');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'تحميل ' + ep.t);
    ep._row = row;
    ep._btn = btn;
    ep._meta = meta;
    ep._state = 'none';
    btn.addEventListener('click', function () {
      if (ep._state === 'busy') return;
      if (ep._state === 'cached') play(ep);
      else download(ep, true);
    });
    row.appendChild(main);
    row.appendChild(btn);
    return row;
  }

  function refresh(ep) {
    return cached(ep.f).then(function (res) {
      if (res) { mark(ep, 'cached'); ep._meta.textContent = fmtDur(ep.d) + ' · ' + fmtMB(ep.sz) + ' · محفوظة على جهازك ✓'; }
      else mark(ep, 'none');
    });
  }

  function runQueue() {
    if (qrunning) return;
    qrunning = true;
    var step = function () {
      if (!queue.length) {
        qrunning = false;
        if (qline) qline.textContent = 'خلص التحميل ✓';
        return;
      }
      var ep = queue.shift();
      if (qline) qline.textContent = 'بنزّل: ' + ep.t + ' (فاضل ' + queue.length + ')';
      var go = ep._state === 'cached' ? Promise.resolve(true) : download(ep, false);
      go.then(function () { setTimeout(step, 150); });
    };
    step();
  }

  function build() {
    var wrap = mk('div', 'mh-pod');
    var note = mk('div', 'mh-pod-note');
    note.appendChild(mk('b', null, 'بودكاست مؤثر — صوت'));
    note.appendChild(mk('div', 'mh-pod-notep', 'دي نسخة صوت مؤقتة للحلقات. أول ما الفيديوهات توصل، هنستبدلها بفيديو في نفس المكان إن شاء الله.'));
    wrap.appendChild(note);

    var bar = mk('div', 'mh-pod-bar');
    nowTitle = mk('div', 'mh-pod-now', 'اختاري حلقة من تحت');
    audio = document.createElement('audio');
    audio.controls = true;
    audio.preload = 'none';
    audio.className = 'mh-pod-audio';
    audio.addEventListener('ended', function () {
      if (playing) { var p = FLAT.filter(function (x) { return x.id === playing; })[0]; if (p) mark(p, 'cached'); }
      playing = null;
    });
    audio.addEventListener('play', function () {
      if (playing) { var p = FLAT.filter(function (x) { return x.id === playing; })[0]; if (p) mark(p, 'cached'); }
    });
    audio.addEventListener('pause', function () {
      if (playing) { var p = FLAT.filter(function (x) { return x.id === playing; })[0]; if (p) mark(p, 'cached'); }
    });
    bar.appendChild(nowTitle);
    bar.appendChild(audio);
    wrap.appendChild(bar);

    var total = FLAT.reduce(function (a, e) { return a + e.sz; }, 0);
    var all = mk('div', 'mh-pod-all');
    var allBtn = mk('button', 'mh-pod-allbtn', 'نزّلي كل الحلقات (' + fmtMB(total) + ')');
    allBtn.type = 'button';
    qline = mk('div', 'mh-pod-qline', 'الحلقات بتنزل مرة واحدة وتشتغل بعد كده من غير نت.');
    allBtn.addEventListener('click', function () {
      queue = FLAT.filter(function (e) { return e._state !== 'cached'; });
      if (!queue.length) { qline.textContent = 'كل الحلقات محفوظة عندك ✓'; return; }
      runQueue();
    });
    all.appendChild(allBtn);
    all.appendChild(qline);
    wrap.appendChild(all);

    GROUPS.forEach(function (g) {
      var head = mk('div', 'mh-pod-grp');
      head.appendChild(mk('span', 'mh-pod-gname', g.name));
      head.appendChild(mk('span', 'mh-pod-gwho', g.who));
      wrap.appendChild(head);
      g.eps.forEach(function (ep) { wrap.appendChild(buildRow(ep)); });
    });

    host.appendChild(wrap);
    FLAT.forEach(refresh);
  }

  window.__mhPodcastMount = function (el) {
    if (host && host === el && el.firstChild) return;
    host = el;
    el.innerHTML = '';
    build();
  };
  window.__mhPodcastUnmount = function () {
    if (audio) { try { audio.pause(); } catch (e) {} }
    if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = null; }
    playing = null;
    queue = [];
    qrunning = false;
    host = null;
  };
})();

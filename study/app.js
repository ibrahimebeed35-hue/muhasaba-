/* مذاكرتي — تطبيق مذاكرة بسيط */
'use strict';

var STORE_KEY = 'mudakirati.v1';
var REVIEW_DAYS = 2;
var MAX_SUBJECTS_PER_DAY = 3;
var CARD_STEPS = [0, 1, 3, 7, 14, 30];

/* ---------------- helpers ---------------- */
var arNum = new Intl.NumberFormat('ar-EG');
function num(n) { return arNum.format(n); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function isoDate(d) {
  var date = d ? new Date(d) : new Date();
  var local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}
function addDays(iso, n) {
  var d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return isoDate(d);
}
function diffDays(a, b) {
  return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
}
function arDate(iso, opts) {
  return new Intl.DateTimeFormat('ar-EG', opts || { weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(iso + 'T12:00:00'));
}
var uidSeq = 0;
function uid(p) { uidSeq += 1; return p + Date.now().toString(36) + uidSeq.toString(36); }

/* ---------------- state ---------------- */
var DEFAULT_SUBJECTS = [
  ['فسيولوجي', 'شابتر', 10],
  ['تشريح', 'موضوع', 14],
  ['فندا', 'موضوع', 13],
  ['عملي فندا', 'إجراء', 12],
  ['مايكرو', 'شابتر', 10],
  ['كمبيوتر', 'موضوع', 4, ['تكنولوجيا المعلومات', 'مقدمة في الكمبيوتر', 'الإنترنت والويب', 'نظام التشغيل']],
  ['علم نفس', 'موضوع', 8],
  ['ترمو', 'شابتر', 11],
  ['علوم إنسانية', 'شابتر', 10]
];

function defaultState() {
  var exam = '2026-12-19';
  var subjects = DEFAULT_SUBJECTS.map(function (def) {
    var name = def[0], unit = def[1], count = def[2], names = def[3];
    var chapters = [];
    for (var i = 0; i < count; i++) {
      chapters.push({ id: uid('c'), name: names ? names[i] : unit + ' ' + num(i + 1), status: 'todo' });
    }
    return { id: uid('s'), name: name, exam: exam, chapters: chapters };
  });
  return {
    v: 1,
    subjects: subjects,
    cards: [],
    sessions: [],
    logs: {},
    settings: { studyTime: '18:00', examAlertDays: 3, lastReminder: '', lastExamReminder: '' },
    created: isoDate()
  };
}

function loadState() {
  try {
    var raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultState();
    var s = JSON.parse(raw);
    if (!s || !Array.isArray(s.subjects)) return defaultState();
    s.cards = s.cards || [];
    s.sessions = s.sessions || [];
    s.logs = s.logs || {};
    s.settings = Object.assign(
      { studyTime: '18:00', examAlertDays: 3, lastReminder: '', lastExamReminder: '' },
      s.settings || {}
    );
    return s;
  } catch (e) {
    return defaultState();
  }
}

var state = loadState();
var plan = { days: {} };
var activeTab = 'today';
var ui = { openSubject: null, cardShown: false };
var T = { running: false, endsAt: 0, totalMs: 25 * 60000, remainingMs: 25 * 60000, mode: 'focus', subjectId: null, tick: null };

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
}

/* ---------------- plan engine ---------------- */
function buildPlan(st) {
  var today = isoDate();
  var subjects = st.subjects || [];
  var out = { days: {} };
  if (!subjects.length) return out;

  var exams = subjects.map(function (s) { return s.exam; }).filter(Boolean).sort();
  var lastExam = exams.length ? exams[exams.length - 1] : addDays(today, 10);
  var horizon = Math.min(Math.max(diffDays(today, lastExam), 0), 60);

  var left = {};
  subjects.forEach(function (s) {
    left[s.id] = s.chapters.filter(function (c) { return c.status !== 'done'; }).map(function (c) { return c.id; });
  });

  var reserveFor = {};
  subjects.forEach(function (s) {
    if (!s.exam) { reserveFor[s.id] = 0; return; }
    var total = diffDays(today, s.exam);
    reserveFor[s.id] = total <= 0 ? 0 : Math.min(REVIEW_DAYS, Math.max(1, Math.floor(total / 3)));
  });

  for (var i = 0; i <= horizon; i++) {
    var day = addDays(today, i);
    var entries = [];
    var urgent = [];
    var normal = [];
    var review = [];

    subjects.forEach(function (s) {
      if (!s.exam) return;
      var gap = diffDays(day, s.exam);
      if (gap < 0) return;
      var reserve = reserveFor[s.id] || 0;
      var rem = left[s.id].length;
      if (rem === 0) {
        if (gap <= reserve && s.chapters.length) review.push({ s: s, gap: gap });
      } else if (gap <= reserve) {
        urgent.push({ s: s, gap: gap, rem: rem, reserve: reserve });
      } else {
        normal.push({ s: s, gap: gap, rem: rem, reserve: reserve });
      }
    });

    urgent.sort(function (a, b) {
      return (b.rem / Math.max(1, b.gap)) - (a.rem / Math.max(1, a.gap)) || a.gap - b.gap;
    });
    normal.sort(function (a, b) {
      var na = a.rem / Math.max(1, a.gap - a.reserve);
      var nb = b.rem / Math.max(1, b.gap - b.reserve);
      return nb - na || a.gap - b.gap;
    });
    review.sort(function (a, b) { return a.gap - b.gap; });

    var order = urgent.concat(normal);
    for (var k = 0; k < order.length && entries.length < MAX_SUBJECTS_PER_DAY; k++) {
      var c = order[k];
      var usable = Math.max(1, c.gap - c.reserve);
      var quota = Math.min(5, Math.max(1, Math.ceil(left[c.s.id].length / usable)));
      var take = left[c.s.id].splice(0, quota);
      if (take.length) entries.push({ subjectId: c.s.id, chapterIds: take, kind: 'study' });
    }

    for (var m = 0; m < review.length && entries.length < MAX_SUBJECTS_PER_DAY; m++) {
      entries.push({ subjectId: review[m].s.id, chapterIds: [], kind: 'review' });
    }

    if (entries.length) out.days[day] = entries;
  }
  return out;
}

function todayEntries() {
  var today = isoDate();
  var fromPlan = (plan.days[today] || []).slice();
  if (fromPlan.length) return fromPlan;
  return state.subjects
    .filter(function (s) { return s.chapters.some(function (c) { return c.status !== 'done'; }); })
    .sort(function (a, b) { return String(a.exam || '9999').localeCompare(String(b.exam || '9999')); })
    .slice(0, MAX_SUBJECTS_PER_DAY)
    .map(function (s) {
      return {
        subjectId: s.id,
        chapterIds: s.chapters.filter(function (c) { return c.status !== 'done'; }).slice(0, 2).map(function (c) { return c.id; }),
        kind: 'study'
      };
    });
}

/* ---------------- derived ---------------- */
function subjectById(id) {
  for (var i = 0; i < state.subjects.length; i++) if (state.subjects[i].id === id) return state.subjects[i];
  return null;
}
function progress(s) {
  var total = s.chapters.length;
  var done = s.chapters.filter(function (c) { return c.status === 'done'; }).length;
  return { done: done, total: total, pct: total ? Math.round((done / total) * 100) : 0 };
}
function sessionsOn(iso) {
  return state.sessions.filter(function (s) { return s.date === iso; });
}
function minutesOn(iso) {
  return sessionsOn(iso).reduce(function (a, s) { return a + (Number(s.minutes) || 0); }, 0);
}
function studyDay(iso) {
  var log = state.logs[iso] || {};
  return minutesOn(iso) > 0 || String(log.done || '').trim().length > 0;
}
function streakCount() {
  var d = isoDate();
  var n = 0;
  if (!studyDay(d)) d = addDays(d, -1);
  while (studyDay(d) && n < 400) { n += 1; d = addDays(d, -1); }
  return n;
}

/* ---------------- render ---------------- */
function view() { return document.getElementById('view'); }

function render() {
  plan = buildPlan(state);
  updateHeader();
  if (activeTab === 'today') renderToday();
  else if (activeTab === 'subjects') renderSubjects();
  else if (activeTab === 'cards') renderCards();
  else if (activeTab === 'plan') renderPlan();
  else renderStats();
  var tabs = document.querySelectorAll('.tabbar button');
  for (var i = 0; i < tabs.length; i++) {
    tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === activeTab);
  }
}

function updateHeader() {
  var today = isoDate();
  var el = document.getElementById('countdown');
  if (!el) return;
  var upcoming = state.subjects
    .filter(function (s) { return s.exam && diffDays(today, s.exam) >= 0; })
    .sort(function (a, b) { return a.exam.localeCompare(b.exam); })[0];
  if (!upcoming) { el.textContent = ''; return; }
  var d = diffDays(today, upcoming.exam);
  el.textContent = d === 0 ? 'امتحان النهاردة' : 'فاضل ' + num(d) + ' يوم على أول امتحان';
}

function streakHtml() {
  var today = isoDate();
  var out = '';
  for (var i = 20; i >= 0; i--) {
    var d = addDays(today, -i);
    out += '<i class="' + (studyDay(d) ? 'on ' : '') + (d === today ? 'today' : '') + '"></i>';
  }
  return out;
}

function renderToday() {
  var today = isoDate();
  var entries = todayEntries();
  var mins = minutesOn(today);
  var count = sessionsOn(today).length;
  var log = state.logs[today] || {};

  var cardsHtml = entries.map(function (e) {
    var s = subjectById(e.subjectId);
    if (!s) return '';
    var p = progress(s);
    var names = e.chapterIds.map(function (id) {
      var c = s.chapters.filter(function (x) { return x.id === id; })[0];
      return c ? c.name : '';
    }).filter(Boolean);
    var desc = e.kind === 'review'
      ? 'مراجعة قبل امتحان ' + (s.exam ? arDate(s.exam, { day: 'numeric', month: 'long' }) : '')
      : (names.length ? names.join(' • ') : 'كمّلي اللي ناقص');
    var gap = s.exam ? diffDays(today, s.exam) : null;
    return '' +
      '<article class="task">' +
        '<div class="task-top"><h3>' + esc(s.name) + '</h3>' +
          '<span class="tag ' + (e.kind === 'review' ? 'tag-review' : '') + '">' + (e.kind === 'review' ? 'مراجعة' : 'مذاكرة') + '</span></div>' +
        '<p class="task-desc">' + esc(desc) + '</p>' +
        '<div class="bar"><i style="width:' + p.pct + '%"></i></div>' +
        '<div class="task-foot muted">' + num(p.done) + ' من ' + num(p.total) +
          (gap !== null ? ' • الامتحان بعد ' + num(gap) + ' يوم' : '') + '</div>' +
        '<div class="row">' +
          '<button class="btn primary" data-act="start" data-subject="' + s.id + '">ابدأ</button>' +
          '<button class="btn ghost" data-act="done-task" data-subject="' + s.id + '">خلصت المهمة</button>' +
        '</div>' +
      '</article>';
  }).join('');

  view().innerHTML = '' +
    '<section class="hero">' +
      '<div class="hero-date">' + esc(arDate(today)) + '</div>' +
      '<div class="hero-line">' + num(entries.length) + ' مواد • ' + num(count) + ' فترة مذاكرة • ' + num(mins) + ' دقيقة</div>' +
    '</section>' +
    '<h2 class="section">مهام النهاردة</h2>' +
    (cardsHtml || '<p class="empty">مفيش مهام. روحي «الخطة» وحددي تواريخ الامتحانات.</p>') +
    '<h2 class="section">سجل اليوم</h2>' +
    '<label class="field"><span>اللي خلصته النهاردة</span><textarea id="logDone" rows="3" placeholder="اكتبي هنا">' + esc(log.done || '') + '</textarea></label>' +
    '<label class="field"><span>خطة بكرة</span><textarea id="logTomorrow" rows="3" placeholder="اكتبي هنا">' + esc(log.tomorrow || '') + '</textarea></label>' +
    '<h2 class="section">الاستمرارية</h2>' +
    '<div class="streak">' + streakHtml() + '</div>' +
    '<p class="muted center" style="margin-top:8px">' + num(streakCount()) + ' يوم ورا بعض</p>';
}

function renderSubjects() {
  var html = state.subjects.map(function (s) {
    var p = progress(s);
    var open = ui.openSubject === s.id;
    var rows = s.chapters.map(function (c) {
      return '<li class="chap ' + c.status + '">' +
        '<button class="chk" data-act="toggle-chap" data-subject="' + s.id + '" data-chap="' + c.id + '" aria-label="خلص">' + (c.status === 'done' ? '✓' : '') + '</button>' +
        '<span class="chap-name">' + esc(c.name) + '</span>' +
        '<button class="rev ' + (c.status === 'review' ? 'on' : '') + '" data-act="review-chap" data-subject="' + s.id + '" data-chap="' + c.id + '">مراجعة</button>' +
        '</li>';
    }).join('');
    return '<article class="subject">' +
      '<button class="subject-head" data-act="toggle-subject" data-subject="' + s.id + '">' +
        '<div><h3>' + esc(s.name) + '</h3>' +
        '<span class="muted">' + (s.exam ? 'امتحان ' + esc(arDate(s.exam, { day: 'numeric', month: 'long' })) : 'من غير تاريخ') + '</span></div>' +
        '<div class="pct">' + num(p.pct) + '٪</div>' +
      '</button>' +
      '<div class="bar"><i style="width:' + p.pct + '%"></i></div>' +
      (open ? '<ul class="chaps">' + rows + '</ul>' +
        '<div class="row"><button class="btn ghost small" data-act="edit-subject" data-subject="' + s.id + '">تعديل المادة</button></div>' : '') +
      '</article>';
  }).join('');

  view().innerHTML = '<h2 class="section">المواد (' + num(state.subjects.length) + ')</h2>' + html +
    '<div class="row"><button class="btn ghost" data-act="add-subject">+ مادة جديدة</button></div>';
}

function renderCards() {
  var today = isoDate();
  var due = state.cards.filter(function (c) { return !c.due || c.due <= today; });
  var opts = state.subjects.map(function (s) {
    return '<option value="' + s.id + '">' + esc(s.name) + '</option>';
  }).join('');
  var cardHtml = '';
  var card = due[0];
  if (card) {
    var s = subjectById(card.subjectId);
    cardHtml = '<button type="button" class="flash" data-act="flip-card">' +
      '<div class="flash-sub">' + esc(s ? s.name : '') + '</div>' +
      '<div class="flash-q">' + esc(card.q) + '</div>' +
      (ui.cardShown
        ? '<div class="flash-a">' + esc(card.a) + '</div>'
        : '<div class="flash-hint">دوسي على الكارت تشوفي الإجابة</div>') +
      '</button>' +
      (ui.cardShown
        ? '<div class="row"><button class="btn primary" data-act="card-good">عرفت</button>' +
          '<button class="btn ghost" data-act="card-hard">صعّب</button></div>'
        : '');
  }

  view().innerHTML = '' +
    '<h2 class="section">كروت المراجعة</h2>' +
    '<p class="muted">' + (due.length ? num(due.length) + ' كارت مستني المراجعة' : 'مفيش كروت مستحقة النهاردة') + '</p>' +
    cardHtml +
    '<h2 class="section">إضافة كارت</h2>' +
    '<div class="panel">' +
      '<label class="field"><span>المادة</span><select id="cardSubject">' + opts + '</select></label>' +
      '<label class="field"><span>السؤال</span><textarea id="cardQ" rows="2"></textarea></label>' +
      '<label class="field"><span>الإجابة</span><textarea id="cardA" rows="2"></textarea></label>' +
      '<button class="btn primary" data-act="add-card">أضف الكارت</button>' +
    '</div>' +
    '<p class="muted center" style="margin-top:14px">' + num(state.cards.length) + ' كارت في التطبيق</p>';
}

function renderPlan() {
  var today = isoDate();
  var days = Object.keys(plan.days).sort().slice(0, 14);
  var dayHtml = days.map(function (d) {
    var items = plan.days[d].map(function (e) {
      var s = subjectById(e.subjectId);
      if (!s) return '';
      var names = e.chapterIds.map(function (id) {
        var c = s.chapters.filter(function (x) { return x.id === id; })[0];
        return c ? c.name : '';
      }).filter(Boolean);
      return '<li><b>' + esc(s.name) + '</b> <span class="muted">' +
        (e.kind === 'review' ? 'مراجعة' : esc(names.join('، '))) + '</span></li>';
    }).join('');
    return '<article class="day ' + (d === today ? 'today' : '') + '">' +
      '<div class="day-head"><span>' + esc(arDate(d, { weekday: 'long', day: 'numeric', month: 'short' })) + '</span>' +
      (d === today ? '<span class="tag">النهاردة</span>' : '') + '</div>' +
      '<ul>' + items + '</ul></article>';
  }).join('');

  var examRows = state.subjects.map(function (s) {
    return '<li class="exam-row"><span>' + esc(s.name) + '</span>' +
      '<input type="date" value="' + (s.exam || '') + '" data-act="exam-date" data-subject="' + s.id + '"></li>';
  }).join('');

  view().innerHTML = '' +
    '<h2 class="section">تواريخ الامتحانات</h2>' +
    '<ul class="exams">' + examRows + '</ul>' +
    '<div class="row"><button class="btn primary" data-act="regen">اعملي خطة من الأول</button></div>' +
    '<h2 class="section">الخطة الجاية</h2>' +
    (dayHtml || '<p class="empty">حددي تواريخ الامتحانات الأول.</p>');
}

function renderStats() {
  var today = isoDate();
  var week = [];
  for (var i = 6; i >= 0; i--) {
    var d = addDays(today, -i);
    week.push({ d: d, m: minutesOn(d) });
  }
  var maxM = 60;
  week.forEach(function (w) { if (w.m > maxM) maxM = w.m; });
  var totalWeek = week.reduce(function (a, w) { return a + w.m; }, 0);

  var totalChapters = 0, doneChapters = 0;
  state.subjects.forEach(function (s) {
    totalChapters += s.chapters.length;
    doneChapters += s.chapters.filter(function (c) { return c.status === 'done'; }).length;
  });
  var pctAll = totalChapters ? Math.round((doneChapters / totalChapters) * 100) : 0;

  var bars = week.map(function (w) {
    return '<div class="barcol"><i style="height:' + Math.max(3, Math.round((w.m / maxM) * 100)) + '%"></i>' +
      '<span>' + esc(arDate(w.d, { weekday: 'narrow' })) + '</span></div>';
  }).join('');

  var per = state.subjects.map(function (s) {
    var p = progress(s);
    return '<li><span>' + esc(s.name) + '</span><div class="bar small"><i style="width:' + p.pct + '%"></i></div><b>' + num(p.pct) + '٪</b></li>';
  }).join('');

  var hours = num(Math.round((totalWeek / 60) * 10) / 10);

  view().innerHTML = '' +
    '<h2 class="section">إحصائيات</h2>' +
    '<div class="stat-grid">' +
      '<div class="stat"><b>' + hours + '</b><span>ساعة الأسبوع</span></div>' +
      '<div class="stat"><b>' + num(pctAll) + '٪</b><span>المنهج اللي خلص</span></div>' +
      '<div class="stat"><b>' + num(sessionsOn(today).length) + '</b><span>فترات النهاردة</span></div>' +
      '<div class="stat"><b>' + num(streakCount()) + '</b><span>يوم استمرارية</span></div>' +
    '</div>' +
    '<h2 class="section">مذاكرة آخر ٧ أيام</h2>' +
    '<div class="chart">' + bars + '</div>' +
    '<h2 class="section">نسبة كل مادة</h2>' +
    '<ul class="per">' + per + '</ul>' +
    '<h2 class="section">تذكيرات</h2>' +
    '<div class="panel">' +
      '<label class="field"><span>ميعاد تذكير المذاكرة</span><input type="time" id="studyTime" value="' + (state.settings.studyTime || '18:00') + '"></label>' +
      '<label class="field"><span>تنبيه قبل الامتحان بـ</span><select id="examAlertDays">' +
        [1, 2, 3, 5, 7].map(function (n) {
          return '<option value="' + n + '"' + (Number(state.settings.examAlertDays) === n ? ' selected' : '') + '>' + num(n) + ' يوم</option>';
        }).join('') +
      '</select></label>' +
      '<button class="btn ghost" data-act="notify">فعّل الإشعارات</button>' +
      '<p class="muted" style="margin:8px 0 0">الإشعار بيظهر والتطبيق مفتوح في الخلفية.</p>' +
    '</div>' +
    '<h2 class="section">نسخة احتياطية</h2>' +
    '<div class="row">' +
      '<button class="btn ghost small" data-act="export">نزّلي نسخة</button>' +
      '<button class="btn ghost small" data-act="import">استرجاع نسخة</button>' +
      '<button class="btn ghost small" data-act="reset">تصفير</button>' +
    '</div>' +
    '<input type="file" id="importFile" accept="application/json" class="hidden">' +
    '<p class="muted center" style="margin-top:18px">البيانات محفوظة على جهازك بس.</p>' +
    '<p class="muted center" style="margin-top:6px">عشان تحطي التطبيق على الشاشة الرئيسية: من قايمة كروم اختاري «إضافة إلى الشاشة الرئيسية».</p>';
}

/* ---------------- toast ---------------- */
var toastTimer = null;
function toast(msg) {
  var el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
}

/* ---------------- timer ---------------- */
function openTimer(subjectId) {
  T.subjectId = subjectId || null;
  T.mode = 'focus';
  T.totalMs = 25 * 60000;
  T.remainingMs = T.totalMs;
  T.running = false;
  if (T.tick) { clearInterval(T.tick); T.tick = null; }
  var s = subjectById(T.subjectId);
  document.getElementById('timerSubject').textContent = s ? s.name : 'مذاكرة';
  renderTimer();
  document.getElementById('timerSheet').classList.remove('hidden');
}

function closeTimer() {
  document.getElementById('timerSheet').classList.add('hidden');
}

function renderTimer() {
  var mins = Math.floor(T.remainingMs / 60000);
  var secs = Math.floor((T.remainingMs % 60000) / 1000);
  document.getElementById('timerTime').textContent = String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  document.getElementById('timerMode').textContent = T.mode === 'focus' ? 'وقت المذاكرة' : 'استراحة قصيرة';
  document.getElementById('timerToggle').textContent = T.running ? 'إيقاف مؤقت' : (T.remainingMs === T.totalMs ? 'ابدأ' : 'كمّلي');
  var C = 2 * Math.PI * 52;
  var ratio = T.totalMs ? T.remainingMs / T.totalMs : 0;
  var ring = document.getElementById('ringFg');
  ring.style.strokeDasharray = String(C);
  ring.style.strokeDashoffset = String(C * (1 - ratio));
  var chips = document.querySelectorAll('#timerChips button');
  for (var i = 0; i < chips.length; i++) {
    chips[i].classList.toggle('active', T.mode === 'focus' && Number(chips[i].getAttribute('data-min')) * 60000 === T.totalMs);
  }
  document.getElementById('timerCount').textContent = 'فترات النهاردة: ' + num(sessionsOn(isoDate()).length);
}

function toggleTimer() {
  if (T.running) {
    T.remainingMs = Math.max(0, T.endsAt - Date.now());
    T.running = false;
    if (T.tick) { clearInterval(T.tick); T.tick = null; }
  } else {
    T.endsAt = Date.now() + T.remainingMs;
    T.running = true;
    T.tick = setInterval(tickTimer, 250);
  }
  renderTimer();
}

function tickTimer() {
  var left = T.endsAt - Date.now();
  if (left <= 0) { finishPeriod(); return; }
  T.remainingMs = left;
  renderTimer();
}

function finishPeriod() {
  if (T.tick) { clearInterval(T.tick); T.tick = null; }
  T.running = false;
  chime();
  if (T.mode === 'focus') {
    state.sessions.push({ date: isoDate(), minutes: Math.round(T.totalMs / 60000), subjectId: T.subjectId });
    save();
    toast('خلصت فترة، برافو 👏');
    T.mode = 'break';
    T.totalMs = (T.totalMs >= 45 * 60000 ? 10 : 5) * 60000;
    T.remainingMs = T.totalMs;
  } else {
    toast('خلصت الاستراحة، يلا نكمل');
    T.mode = 'focus';
    T.totalMs = 25 * 60000;
    T.remainingMs = T.totalMs;
  }
  renderTimer();
  render();
}

function chime() {
  try {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    var ctx = new Ctx();
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = 660;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.7);
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.75);
  } catch (e) {}
  if (navigator.vibrate) { try { navigator.vibrate([120, 80, 120]); } catch (e) {} }
}

/* ---------------- editor sheet ---------------- */
function openEditor(subjectId) {
  var s = subjectById(subjectId);
  if (!s) return;
  var rows = s.chapters.map(function (c) {
    return '<li class="edit-row"><input value="' + esc(c.name) + '" data-chapname="' + c.id + '">' +
      '<button class="icon" data-act="del-chap" data-subject="' + s.id + '" data-chap="' + c.id + '">✕</button></li>';
  }).join('');
  var sheet = document.getElementById('editorSheet');
  sheet.innerHTML = '<div class="sheet-body">' +
    '<h3>تعديل المادة</h3>' +
    '<label class="field"><span>اسم المادة</span><input id="editName" value="' + esc(s.name) + '"></label>' +
    '<label class="field"><span>تاريخ الامتحان</span><input id="editExam" type="date" value="' + (s.exam || '') + '"></label>' +
    '<h4>الشباتر</h4>' +
    '<ul class="edit-list">' + rows + '</ul>' +
    '<div class="edit-row"><input id="newChap" placeholder="اسم شابتر جديد">' +
      '<button class="btn ghost small" data-act="add-chap" data-subject="' + s.id + '">أضف</button></div>' +
    '<div class="row"><button class="btn primary" data-act="save-subject" data-subject="' + s.id + '">حفظ</button>' +
      '<button class="btn ghost" data-act="close-sheet">إغلاق</button></div>' +
    '</div>';
  sheet.classList.remove('hidden');
}

function closeSheet() {
  var sheet = document.getElementById('editorSheet');
  sheet.classList.add('hidden');
  sheet.innerHTML = '';
}

/* ---------------- actions ---------------- */
function markTaskDone(subjectId) {
  var entry = todayEntries().filter(function (e) { return e.subjectId === subjectId; })[0];
  var s = subjectById(subjectId);
  if (!entry || !s) return;
  entry.chapterIds.forEach(function (id) {
    var c = s.chapters.filter(function (x) { return x.id === id; })[0];
    if (c) c.status = 'done';
  });
  save();
  toast('تمام، اتسجل ✓');
  render();
}

function addCard() {
  var subj = document.getElementById('cardSubject');
  var q = document.getElementById('cardQ');
  var a = document.getElementById('cardA');
  if (!q || !a) return;
  if (!q.value.trim() || !a.value.trim()) { toast('اكتبي السؤال والإجابة'); return; }
  state.cards.push({
    id: uid('k'),
    subjectId: subj ? subj.value : null,
    q: q.value.trim(),
    a: a.value.trim(),
    box: 0,
    due: isoDate(),
    reps: 0
  });
  save();
  ui.cardShown = false;
  toast('اتضاف الكارت');
  render();
}

function answerCard(known) {
  var today = isoDate();
  var due = state.cards.filter(function (c) { return !c.due || c.due <= today; });
  var card = due[0];
  if (!card) return;
  if (known) {
    card.box = Math.min((card.box || 0) + 1, CARD_STEPS.length - 1);
    card.due = addDays(today, CARD_STEPS[card.box]);
  } else {
    card.box = 0;
    card.due = today;
  }
  card.reps = (card.reps || 0) + 1;
  save();
  ui.cardShown = false;
  render();
}

function exportBackup() {
  try {
    var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'mudakirati-backup-' + isoDate() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast('اتنزلت النسخة');
  } catch (e) { toast('مقدرتش أعمل النسخة'); }
}

function importBackup(file) {
  var reader = new FileReader();
  reader.onload = function () {
    try {
      var data = JSON.parse(String(reader.result));
      if (!data || !Array.isArray(data.subjects)) throw new Error('bad');
      state = data;
      state.cards = state.cards || [];
      state.sessions = state.sessions || [];
      state.logs = state.logs || {};
      state.settings = Object.assign({ studyTime: '18:00', examAlertDays: 3 }, state.settings || {});
      save();
      toast('اترجعت النسخة');
      render();
    } catch (e) { toast('الملف مش صالح'); }
  };
  reader.readAsText(file);
}

/* ---------------- events ---------------- */
function bindEvents() {
  document.querySelector('.tabbar').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-tab]');
    if (!b) return;
    activeTab = b.getAttribute('data-tab');
    ui.cardShown = false;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.getElementById('timerChips').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-min]');
    if (!b) return;
    if (T.tick) { clearInterval(T.tick); T.tick = null; }
    T.running = false;
    T.mode = 'focus';
    T.totalMs = Number(b.getAttribute('data-min')) * 60000;
    T.remainingMs = T.totalMs;
    renderTimer();
  });

  document.getElementById('timerToggle').addEventListener('click', toggleTimer);
  document.getElementById('timerClose').addEventListener('click', closeTimer);

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    var sid = el.getAttribute('data-subject');
    var cid = el.getAttribute('data-chap');

    if (act === 'start') { openTimer(sid); return; }
    if (act === 'done-task') { markTaskDone(sid); return; }
    if (act === 'toggle-subject') {
      ui.openSubject = ui.openSubject === sid ? null : sid;
      render();
      return;
    }
    if (act === 'toggle-chap') {
      var s1 = subjectById(sid);
      var c1 = s1 && s1.chapters.filter(function (x) { return x.id === cid; })[0];
      if (c1) {
        c1.status = c1.status === 'done' ? 'todo' : 'done';
        save();
        render();
      }
      return;
    }
    if (act === 'review-chap') {
      var s2 = subjectById(sid);
      var c2 = s2 && s2.chapters.filter(function (x) { return x.id === cid; })[0];
      if (c2) {
        c2.status = c2.status === 'review' ? 'todo' : 'review';
        save();
        render();
      }
      return;
    }
    if (act === 'edit-subject') { openEditor(sid); return; }
    if (act === 'close-sheet') { closeSheet(); return; }
    if (act === 'add-subject') {
      var chapters = [];
      for (var i = 0; i < 4; i++) chapters.push({ id: uid('c'), name: 'شابتر ' + num(i + 1), status: 'todo' });
      var ns = { id: uid('s'), name: 'مادة جديدة', exam: '', chapters: chapters };
      state.subjects.push(ns);
      save();
      ui.openSubject = ns.id;
      render();
      openEditor(ns.id);
      return;
    }
    if (act === 'del-chap') {
      var s3 = subjectById(sid);
      if (s3) {
        s3.chapters = s3.chapters.filter(function (x) { return x.id !== cid; });
        save();
        openEditor(sid);
      }
      return;
    }
    if (act === 'add-chap') {
      var s4 = subjectById(sid);
      var inp = document.getElementById('newChap');
      if (s4 && inp && inp.value.trim()) {
        s4.chapters.push({ id: uid('c'), name: inp.value.trim(), status: 'todo' });
        save();
        openEditor(sid);
      }
      return;
    }
    if (act === 'save-subject') {
      var s5 = subjectById(sid);
      if (s5) {
        var nameEl = document.getElementById('editName');
        var examEl = document.getElementById('editExam');
        if (nameEl && nameEl.value.trim()) s5.name = nameEl.value.trim();
        if (examEl) s5.exam = examEl.value;
        var inputs = document.querySelectorAll('#editorSheet [data-chapname]');
        for (var j = 0; j < inputs.length; j++) {
          var id = inputs[j].getAttribute('data-chapname');
          var ch = s5.chapters.filter(function (x) { return x.id === id; })[0];
          if (ch && inputs[j].value.trim()) ch.name = inputs[j].value.trim();
        }
        save();
        closeSheet();
        render();
        toast('اتحفظ');
      }
      return;
    }
    if (act === 'flip-card') { ui.cardShown = true; render(); return; }
    if (act === 'card-good') { answerCard(true); return; }
    if (act === 'card-hard') { answerCard(false); return; }
    if (act === 'add-card') { addCard(); return; }
    if (act === 'regen') { plan = buildPlan(state); save(); render(); toast('اتعملت خطة جديدة'); return; }
    if (act === 'export') { exportBackup(); return; }
    if (act === 'import') {
      var f = document.getElementById('importFile');
      if (f) f.click();
      return;
    }
    if (act === 'reset') {
      if (window.confirm('هتمسح كل البيانات وترجعي للأساسي. متأكدة؟')) {
        state = defaultState();
        save();
        render();
        toast('اتصفّر');
      }
      return;
    }
    if (act === 'notify') {
      if (!('Notification' in window)) { toast('المتصفح مش بيدعم الإشعارات'); return; }
      Notification.requestPermission().then(function (p) {
        toast(p === 'granted' ? 'الإشعارات اتفعّلت' : 'الإشعارات متقفلين');
      });
      return;
    }
  });

  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t.id === 'logDone' || t.id === 'logTomorrow') {
      var today = isoDate();
      state.logs[today] = state.logs[today] || {};
      state.logs[today][t.id === 'logDone' ? 'done' : 'tomorrow'] = t.value;
      save();
    }
  });

  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.getAttribute && t.getAttribute('data-act') === 'exam-date') {
      var s = subjectById(t.getAttribute('data-subject'));
      if (s) {
        s.exam = t.value;
        save();
        render();
      }
      return;
    }
    if (t.id === 'studyTime') { state.settings.studyTime = t.value; save(); return; }
    if (t.id === 'examAlertDays') { state.settings.examAlertDays = Number(t.value); save(); return; }
    if (t.id === 'importFile' && t.files && t.files[0]) { importBackup(t.files[0]); return; }
    if (t.id === 'logDone' || t.id === 'logTomorrow') { render(); return; }
  });
}

/* ---------------- reminders ---------------- */
function checkReminders() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  var today = isoDate();
  var now = new Date();
  var hh = String(now.getHours()).padStart(2, '0');
  var mm = String(now.getMinutes()).padStart(2, '0');
  var hhmm = hh + ':' + mm;
  var st = state.settings;

  if (st.studyTime && hhmm >= st.studyTime && st.lastReminder !== today) {
    st.lastReminder = today;
    save();
    try { new Notification('وقت المذاكرة 📚', { body: 'تعالي نبدأ فترة ٢٥ دقيقة.' }); } catch (e) {}
  }

  var soon = state.subjects.filter(function (s) {
    return s.exam && diffDays(today, s.exam) === Number(st.examAlertDays);
  })[0];
  if (soon && st.lastExamReminder !== today) {
    st.lastExamReminder = today;
    save();
    try { new Notification('امتحان قريب', { body: soon.name + ' بعد ' + num(st.examAlertDays) + ' يوم' }); } catch (e) {}
  }
}

/* ---------------- init ---------------- */
function init() {
  bindEvents();
  render();
  renderTimer();
  setInterval(updateHeader, 60000);
  setInterval(checkReminders, 60000);
  checkReminders();
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('./sw.js').catch(function () {});
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}

import { SITE, firebaseConfig, OWNERS, ADMIN_ROLES } from './config.js';
import { gradeSubmission, clean, levelKey } from './grade.js';

const params = new URLSearchParams(location.search);
// The preview (demo data) runs only on this computer; the public site never ships the demo file.
const DEMO = (params.has('demo') && /^(localhost|127\.)/.test(location.hostname)) || firebaseConfig.apiKey === 'FILL_ME';
const S = await import(DEMO ? './store-demo.js' : './store-fb.js');

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
const isHeb = (s) => /[֐-׿]/.test(s || '');
const dir = (s) => (isHeb(s) ? 'rtl' : 'ltr');
// The page is RTL. Every piece of user text (names, titles, English options) is isolated,
// so an English word never flips the order of the Hebrew line around it.
const bd = (s) => `<bdi dir="${dir(s)}" lang="${isHeb(s) ? 'he' : 'en'}">${h(s)}</bdi>`;
const first = (n) => String(n || '').split(/[\s@]/)[0];
const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const pctClass = (p) => (p >= 85 ? 'good' : p >= 60 ? 'mid' : 'low');
const BLANK = /_{3,}/;
const uid8 = () => Math.random().toString(36).slice(2, 10);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const answered = (v) => v !== undefined && v !== null && v !== '';
const when = (t) => {
  if (!t) return '';
  const diff = (Date.now() - t) / 6e4;
  if (diff < 1) return 'עכשיו';
  if (diff < 60) return `לפני ${Math.round(diff)} דק׳`;
  if (diff < 1440) return `לפני ${Math.round(diff / 60)} שע׳`;
  return new Date(t).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
};
const LETTERS = 'אבגדהוזח';

// Two levels of tests. A test with no level is a regular one; a student with no record is on the regular level.
const LEVELS = { regular: 'רמה רגילה', easy: 'רמה קלה' };
const LEVELS_EN = { regular: 'Regular level', easy: 'Easier level' };
const levelOf = (t) => (t?.level === 'easy' ? 'easy' : 'regular');
// On the admin pages an easier test carries a small tag, so two tests with the same name can be told apart.
const lvlChip = (t) => (levelOf(t) === 'easy' ? ' <span class="chip lvl">רמה קלה</span>' : '');
const tName = (t) => `${t.title} ${t.subtitle || ''}`.trim() + (levelOf(t) === 'easy' ? ' (רמה קלה)' : '');
// A choice question whose text is a sentence with a gap: the student picks the missing word.
const isPick = (q) => q.type === 'mc' && BLANK.test(q.prompt || '');
// A plain word to translate (shown big), as opposed to a sentence.
const asWord = (q) => q.type === 'mc' && !isPick(q);
// The sentence in English, behind a help button. Never for a translation question: it would give the answer away.
const helpEn = (q) => (q.promptEn && (q.type === 'fill' || isPick(q)) ? q.promptEn : '');

let ME = null;
let studentView = false;
try { studentView = sessionStorage.getItem('ulpan.sv') === '1'; } catch {}
// Practice student (2026-12-10, Ariel): an admin takes the tests herself, exactly as a student, under her own account.
// Her answers are saved and show on the board as "תלמידה לדוגמה", so she can check and mark them like any student's;
// they never count in the class numbers. "Start over" deletes them all. She picks the level her practice student is on.
let svLevel = 'regular';
const MOCK = 'תלמידה לדוגמה';
const myLevel = () => (ME?.teacher ? svLevel : ME?.level === 'easy' ? 'easy' : 'regular');
function setStudentView(on) {
  studentView = on;
  try { sessionStorage.setItem('ulpan.sv', on ? '1' : '0'); } catch {}
  location.hash = '#/';
  route();
}

function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2800);
}

function modal(html, buttons = [{ label: 'אישור', value: true, cls: 'primary' }]) {
  return new Promise((resolve) => {
    const m = document.createElement('div');
    m.className = 'modal-back';
    m.innerHTML = `<div class="modal" role="dialog">${html}<div class="modal-btns">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${h(b.label)}</button>`).join('')}</div></div>`;
    const close = (v) => { m.remove(); resolve(v); };
    m.addEventListener('click', (e) => {
      if (e.target === m) close(undefined);
      const b = e.target.closest('[data-i]');
      if (b) close(buttons[+b.dataset.i].value);
    });
    document.body.append(m);
  });
}

// A small box that asks for one line of text. Gives back the text, or undefined if cancelled.
function askText(title, value = '', hint = '') {
  return new Promise((resolve) => {
    const m = document.createElement('div');
    m.className = 'modal-back';
    m.innerHTML = `<form class="modal" role="dialog"><h2>${h(title)}</h2><input dir="auto" value="${h(value)}" required>${hint ? `<p class="muted small">${h(hint)}</p>` : ''}<div class="modal-btns"><button type="button" class="btn" data-x>ביטול</button><button class="btn primary">שמירה</button></div></form>`;
    const close = (v) => { m.remove(); resolve(v); };
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-x]')) close(undefined); });
    $('form', m).addEventListener('submit', (e) => { e.preventDefault(); close($('input', m).value.trim().replace(/\s+/g, ' ')); });
    document.body.append(m);
    $('input', m).focus();
    $('input', m).select();
  });
}

function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function confetti(n = 90) {
  const c = document.createElement('canvas');
  c.className = 'confetti';
  document.body.append(c);
  const x = c.getContext('2d');
  const W = (c.width = innerWidth), H = (c.height = innerHeight);
  const cols = ['#d9744f', '#e9b44c', '#6f9a7f', '#5b7bb5', '#c86f9b', '#f2d0a4'];
  const ps = Array.from({ length: n }, () => ({ x: W / 2 + (Math.random() - 0.5) * W * 0.4, y: H * 0.35, vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 12 - 4, r: Math.random() * 6 + 4, c: pick(cols), a: Math.random() * 6, s: Math.random() * 0.3 - 0.15 }));
  let f = 0;
  (function tick() {
    x.clearRect(0, 0, W, H);
    for (const p of ps) {
      p.vy += 0.35; p.x += p.vx; p.y += p.vy; p.a += p.s;
      x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); x.restore();
    }
    if (++f < 140) requestAnimationFrame(tick); else c.remove();
  })();
}

const loading = () => (app.innerHTML = '<div class="loading"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>');

// ---------- shell ----------
function header() {
  const teacher = ME?.teacher && !studentView;
  const r = location.hash;
  const nav = teacher
    ? [['#/', 'ראשי', 'Home'], ['#/t/answers', 'כל התשובות', 'All Answers'], ['#/t/stats', 'סטטיסטיקה', 'Statistics'], ['#/t/settings', 'הגדרות', 'Settings'], ['#/t/help', '💬 עזרה', 'Help']]
    : [['#/', 'המבחנים שלי', 'My Tests']];
  // Every button on the top bar says what it is in Hebrew and, right under it, in English.
  const two = (he, en) => `<span class="he">${he}</span><small dir="ltr" lang="en">${en}</small>`;
  $('#top').innerHTML = `
    <a class="brand" href="#/"><span class="mark">א</span><span><b>${h(SITE.name)}</b><small>${h(SITE.tagline)}</small></span></a>
    ${ME ? `<nav>${nav.map(([href, he, en]) => `<a href="${href}" class="${(href === '#/' ? r === '' || r === '#/' : r.startsWith(href)) ? 'on' : ''}">${two(he, en)}</a>`).join('')}</nav>
    <div class="who">
      ${ME.teacher && !studentView ? `<button class="btn sm mock-btn two" id="swap">${two('🎒 כניסה כתלמידה לדוגמה', 'Practice student')}</button>` : ''}
      <span class="avatar" title="${h(ME.email)}">${ME.photo ? `<img src="${h(ME.photo)}" alt="" referrerpolicy="no-referrer">` : initials(ME.name)}</span>
      <button class="btn ghost sm two" id="out">${two('יציאה', 'Sign out')}</button>
    </div>` : ''}
`;
  $('.sv-banner')?.remove();
  if (ME?.teacher && studentView) {
    $('#top').insertAdjacentHTML('afterend', `<div class="sv-banner">
      <span class="sv-txt"><b>🎒 את במצב תלמידה לדוגמה</b><span>ככה התלמידים רואים את האתר. התשובות שלך נשמרות ומופיעות בלוח בשם "${MOCK}", כדי שתוכלי לבדוק ולסמן אותן כמו של כל תלמידה. הן לא נספרות בממוצעים.</span></span>
      <span class="sv-lvl"><span>באיזו רמה התלמידה לדוגמה:</span>${['regular', 'easy'].map((l) => `<button class="btn sm ${svLevel === l ? 'on' : ''}" data-svl="${l}" aria-pressed="${svLevel === l}">${LEVELS[l]}</button>`).join('')}</span>
      <span class="sv-act"><button class="btn sm" id="svreset">🔄 איפוס: להתחיל הכל מחדש</button><button class="btn sm primary" id="svback">חזרה ללוח המורה ←</button></span>
    </div>`);
    $('#svback').addEventListener('click', () => setStudentView(false));
    $$('[data-svl]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.svl === svLevel) return;
      svLevel = b.dataset.svl;
      try { await S.setMockLevel(svLevel); } catch (e) { toast('לא נשמר: ' + e.message, 'bad'); }
      toast(`התלמידה לדוגמה עכשיו ב${LEVELS[svLevel]}`);
      location.hash = '#/';
      route();
    }));
    $('#svreset').addEventListener('click', resetMock);
  }
  if (DEMO && !$('.demo-tag')) document.body.insertAdjacentHTML('beforeend', '<span class="demo-tag">תצוגה מקדימה</span>');
  $('#out')?.addEventListener('click', () => S.signOutUser());
  $('#swap')?.addEventListener('click', () => setStudentView(true));
}

// Start over: every answer of the practice student, and every mark Dalya gave them, is deleted. Real students are never touched.
async function resetMock() {
  if (!(await modal(`<h2>להתחיל הכל מחדש?</h2><p>כל התשובות של התלמידה לדוגמה, והסימונים שנתת להן, יימחקו. כל המבחנים יחזרו להיות חדשים, ואפשר לעשות אותם שוב מההתחלה.</p><p class="muted small">זה נוגע רק בתלמידה לדוגמה שלך. התלמידים האמיתיים לא מושפעים בכלל.</p>`,
    [{ label: 'ביטול', value: false }, { label: '🔄 כן, להתחיל מחדש', value: true, cls: 'primary' }]))) return;
  try { await S.resetMine(); toast('הכל נמחק. התלמידה לדוגמה מתחילה מההתחלה.'); }
  catch (e) { toast('לא נמחק: ' + e.message, 'bad'); }
  if (location.hash === '#/' || location.hash === '') route(); else location.hash = '#/';
}

function signInPage() {
  $('#top').innerHTML = '';
  app.innerHTML = `
    <section class="hero">
      <div class="paint p1"></div><div class="paint p2"></div><div class="paint p3"></div>
      <div class="hero-card">
        <span class="mark big">א</span>
        <h1>${h(SITE.name)}</h1>
        <p class="lead">${h(SITE.tagline)}</p>
        <p class="en" dir="ltr" lang="en">${h(SITE.taglineEn)}</p>
        ${DEMO ? `<form class="demo-in" id="demoin"><input type="email" id="demoemail" dir="ltr" placeholder="name@gmail.com" required autocomplete="email"><span class="fine">בתצוגה המקדימה מקלידים את כתובת ה-<bdi dir="ltr">Gmail</bdi>. <bdi dir="ltr">${h(OWNERS[0])}</bdi> נכנסת כמורה, כל כתובת אחרת כתלמיד/ה.</span></form>` : ''}
        <button class="btn google" id="signin">
          <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.8 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-2.9-.8-4.7s.3-3.3.8-4.7l-7.8-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.8l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.8 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
          <span>כניסה עם <bdi dir="ltr">Google</bdi></span>
        </button>
        <p class="fine">נכנסים עם חשבון ה-<bdi dir="ltr">Gmail</bdi>. המורה, ${h(SITE.teacher)}, רואה את התשובות.</p>
        <p class="fine en" dir="ltr" lang="en">Sign in with your Gmail account.</p>
      </div>
    </section>`;
  $('#signin').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    if (DEMO) { $('#demoemail').reportValidity(); if (!$('#demoemail').checkValidity()) return (b.disabled = false); }
    try { await S.signIn(DEMO ? $('#demoemail').value : undefined); } catch (err) { toast('הכניסה נכשלה: ' + err.message, 'bad'); }
    b.disabled = false;
  });
  $('#demoin')?.addEventListener('submit', (e) => { e.preventDefault(); $('#signin').click(); });
}

// ---------- router ----------
// keep = draw the same page again after a change, in place (no jump to the top, no loading dots).
let stopChat = null; // the live chat listener, while the help page is open
async function route(keep = false) {
  stopChat?.(); stopChat = null;
  if (!ME) return signInPage();
  header();
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const teacher = ME.teacher && !studentView;
  if (!keep) { window.scrollTo(0, 0); loading(); }
  try {
    if (!ME.teacher && !ME.fullName) return namePage();
    if (parts[0] === 'test') return await takeTest(parts[1]);
    if (parts[0] === 'result') return await resultPage(parts[1]);
    if (parts[0] === 't' && ME.teacher) {
      if (parts[1] === 'board') return await board(parts[2]);
      if (parts[1] === 'try') return await takeTest(parts[2], true);
      if (parts[1] === 'student') return await studentPage(parts[2]);
      if (parts[1] === 'answers') return await answersPage();
      if (parts[1] === 'stats') return await statsPage();
      if (parts[1] === 'edit') return await editor(parts[2]);
      if (parts[1] === 'import') return await importPage();
      if (parts[1] === 'settings') return await settingsPage();
      if (parts[1] === 'help') return helpPage();
    }
    return teacher ? await dashboard() : await studentHome();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="page"><div class="card empty"><h2>משהו השתבש</h2><p dir="auto">${h(e.message)}</p><a class="btn" href="#/">חזרה</a></div></div>`;
  }
}
window.addEventListener('hashchange', () => route());

// ---------- student ----------
// Asked once, at the first sign-in: Google names are often a nickname or a first name only.
function namePage() {
  app.innerHTML = `<div class="page narrow"><form class="card form name-card" id="nameform">
    <h1>ברוכים הבאים!</h1>
    <p>מה השם המלא שלך? שם פרטי ושם משפחה, כדי ש${h(SITE.teacher.split(' ')[0])} תדע מי ענה.</p>
    <p class="en muted" dir="ltr" lang="en">What is your full name? First name and last name.</p>
    <input id="fullname" required autocomplete="name" dir="auto" value="${h(ME.name.includes('@') ? '' : ME.name)}" placeholder="שם פרטי ושם משפחה">
    <button class="btn primary">המשך ←</button>
  </form></div>`;
  $('#fullname').focus();
  $('#nameform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('#fullname').value.trim().replace(/\s+/g, ' ');
    if (v.split(' ').length < 2) return toast('נא לכתוב שם פרטי וגם שם משפחה', 'bad');
    try { await S.setMyName(v); route(); } catch (err) { toast('לא נשמר: ' + err.message, 'bad'); }
  });
}

async function studentHome() {
  const [tests, subs] = await Promise.all([S.listTests(), S.listMySubmissions()]);
  const bySub = Object.fromEntries(subs.map((s) => [s.testId, s]));
  // Each student gets only the tests of her own level. An admin's practice student also gets the hidden ones (marked),
  // so Dalya can try a test before she releases it.
  const visible = tests.filter((t) => (t.published || ME.teacher) && !t.archived && levelOf(t) === myLevel());
  const doneCount = visible.filter((t) => bySub[t.id]?.submitted).length;
  app.innerHTML = `
    <div class="page">
      <div class="greet"><h1>שלום, ${bd(first(ME.name))} <span class="wave">👋</span></h1>
        <p class="muted">${!visible.length ? '' : doneCount === visible.length ? 'סיימת את כל המבחנים. כל הכבוד!' : doneCount ? `סיימת ${doneCount} מתוך ${visible.length} מבחנים. ממשיכים!` : `עונים על השאלות, ו${h(SITE.teacher.split(' ')[0])} בודקת את התשובות. בהצלחה!`}</p></div>
      <div class="grid tests">
        ${visible.map((t) => {
          const s = bySub[t.id];
          const state = !s ? 'new' : s.submitted ? 'done' : 'progress';
          const n = t.questions?.length || 0;
          const a = s ? Object.values(s.answers || {}).filter(answered).length : 0;
          return `<a class="card test-card ${state}" href="#/${state === 'done' ? 'result' : 'test'}/${encodeURIComponent(t.id)}">
            <div class="tc-top"><span class="chip ${state}">${state === 'new' ? 'חדש' : state === 'done' ? 'נשלח ✓' : `בתהליך · ${a}/${n}`}</span>${t.published ? '' : '<span class="chip hidden-t">🔒 מוסתר מהתלמידים. רק את רואה אותו</span>'}</div>
            <h3>${bd(t.title)}</h3><p class="muted">${bd(t.subtitle || '')}</p>
            ${state === 'progress' ? `<div class="bar thin"><i style="width:${(100 * a) / Math.max(1, n)}%"></i></div>` : ''}
            <div class="tc-foot"><span class="muted">${n} שאלות</span><span class="go">${state === 'new' ? 'מתחילים' : state === 'done' ? 'התשובות שלי' : 'ממשיכים'} ←</span></div>
          </a>`;
        }).join('') || '<div class="card empty"><h3>אין עדיין מבחנים</h3><p class="muted">כשהמורה תוסיף מבחן, הוא יופיע כאן.</p></div>'}
      </div>
    </div>`;
}

const qLabel = (q) => (isPick(q) ? 'בחרו את המילה החסרה' : q.type === 'mc' ? 'בחרו את התרגום הנכון' : 'כתבו את המילה החסרה');

function promptHtml(q, inputHtml = '') {
  const p = clean(q.prompt);
  if (asWord(q)) return `<div class="word">${bd(p)}</div>`;
  if (BLANK.test(p)) {
    const [a, ...rest] = p.split(BLANK);
    return `<p class="sentence" dir="rtl">${h(a)}${inputHtml || '<span class="gap">______</span>'}${h(rest.join('______'))}</p>`;
  }
  return `<p class="sentence">${bd(p)}</p>${inputHtml ? `<p class="sentence" dir="rtl">${inputHtml}</p>` : ''}`;
}

function answerText(q, v) {
  if (!answered(v)) return '<span class="muted">(אין תשובה)</span>';
  if (q.type === 'mc') return bd(q.options?.[v] ?? '?');
  return bd(clean(v));
}
function correctText(q, k) {
  if (!k) return '';
  if (q.type === 'mc') return k.correct != null ? bd(q.options?.[k.correct]) : '<span class="muted">לא הוגדרה</span>';
  return (k.accept || []).length ? `<bdi dir="rtl" lang="he">${h(k.accept[0])}</bdi>` : '<span class="muted">לא הוגדרה</span>';
}
// English text with Hebrew words inside: keep the line LTR and isolate each Hebrew run.
const enText = (s) => h(s).replace(/[֐-׿][֐-׿\s\-'"׳״]*[֐-׿]|[֐-׿]/g, (m) => `<bdi dir="rtl" lang="he">${m}</bdi>`);

// The strip a teacher sees while trying a test the way a student gets it.
// slim = while answering, so the question itself stays at the top of a small screen.
const tryBanner = (id, slim = false) => `<div class="try-banner ${slim ? 'slim' : ''}"><span><b>👀 ככה התלמידים רואים את המבחן</b>${slim ? '' : '<span>זה רק ניסיון שלך, כדי לראות ולהרגיש את המבחן. שום תשובה לא נשמרת ולא נספרת.</span>'}</span><a class="btn sm" href="#/t/board/${encodeURIComponent(id)}">${slim ? 'סיום ←' : 'סיום וחזרה לעמוד המבחן ←'}</a></div>`;

// preview = the teacher tries the test exactly as a student gets it (also a hidden test). Nothing is saved.
// Dalya checks every answer herself (2026-12-09): the student never sees right or wrong, she answers and moves on.
// Answers may be written in Hebrew or in English letters (not every student has a Hebrew keyboard).
async function takeTest(id, preview = false) {
  const test = await S.getTest(id);
  if (!test) throw new Error('המבחן לא נמצא.');
  const top = preview ? tryBanner(id) : '';
  let sub = preview ? null : await S.getMySubmission(id);
  if (sub?.submitted) { location.hash = `#/result/${encodeURIComponent(id)}`; return; }
  const qs = test.questions || [];
  const answers = { ...(sub?.answers || {}) };
  let i = qs.findIndex((q) => !answered(answers[q.id]));
  if (i < 0) i = qs.length;
  const teacher = h(SITE.teacher.split(' ')[0]);
  const hasFill = qs.some((q) => q.type === 'fill');

  if (!sub) {
    app.innerHTML = `
      <div class="page narrow">${top}
        ${preview ? '' : '<a href="#/" class="back">→ המבחנים שלי</a>'}
        <div class="card intro">
          <div class="paint p1"></div><div class="paint p2"></div>
          <h1>${bd(test.title)}</h1><p class="muted big">${bd(test.subtitle || '')}</p>
          ${test.instructions ? `<div class="instructions">${test.instructions.split('\n').map((l) => `<p>${bd(l)}</p>`).join('')}</div>` : ''}
          <ul class="howto"><li><b>${qs.length}</b> שאלות, אחת בכל פעם</li><li>עונים ועוברים לשאלה הבאה. ${teacher} בודקת את התשובות בעצמה ותגיד לך איך הלך</li><li>אפשר לחזור לשאלות קודמות ולשנות תשובה. בסוף רואים את כל התשובות, ורק אז שולחים. אחרי השליחה אי אפשר לשנות</li>${hasFill ? '<li>במילה החסרה אפשר לכתוב בעברית או באותיות באנגלית. הכתיב לא חשוב</li>' : ''}<li>כל תשובה נשמרת. אפשר לעצור ולהמשיך אחר כך</li></ul>
          <button class="en-btn" id="enbtn" aria-expanded="false" dir="ltr" lang="en">Don't understand the Hebrew? Read the instructions in English</button>
          <div class="en-fb" id="enfb" dir="ltr" lang="en" hidden>
            ${test.instructionsEn ? test.instructionsEn.split('\n').map((l) => `<p>${enText(l)}</p>`).join('') : ''}
            <ul><li><b>${qs.length}</b> questions, one at a time</li><li>Answer and go on to the next question. ${h(SITE.teacherEn || 'Your teacher')} checks the answers herself and will tell you how you did</li><li>You can go back to earlier questions and change an answer. At the end you see all your answers, and only then you send them. After you send, you can't change anything</li>${hasFill ? '<li>For the missing word you can write in Hebrew or in English letters. Spelling does not matter</li>' : ''}<li>Every answer is saved. You can stop and continue later</li></ul>
          </div>
          <button class="btn primary big" id="start">יאללה, מתחילים ←</button>
        </div>
      </div>`;
    $('#enbtn').addEventListener('click', () => { const en = $('#enfb'); en.hidden = !en.hidden; $('#enbtn').setAttribute('aria-expanded', String(!en.hidden)); });
    await new Promise((r) => $('#start').addEventListener('click', r));
    if (!preview) sub = await S.startSubmission(id);
    window.scrollTo(0, 0);
  }

  // Students may go back and change any answer until they send the test (2026-12-19, students asked, via Ariel).
  // i = the question on screen; i === qs.length = the check page, where they look over everything and send.
  // After sending the test is closed: only Dalya can give a second try.
  let chosen = null; // the option picked on a choice question, until they move on
  let checked = i >= qs.length; // they reached the check page once: every question then also offers the way back to it
  const store = (q, value) => {
    if (!answered(value) || String(value) === String(answers[q.id] ?? '')) return;
    answers[q.id] = value;
    if (preview) return;
    S.saveAnswer(id, q.id, value).catch((e) => {
      console.warn(e);
      setTimeout(() => { if (answers[q.id] === value) S.saveAnswer(id, q.id, value).catch(() => {}); }, 3000);
    });
  };
  const current = () => (qs[i].type === 'mc' ? chosen : clean($('#fill')?.value || ''));
  const keep = () => { if (i < qs.length) store(qs[i], current()); };
  const go = (to) => { keep(); i = Math.max(0, Math.min(to, qs.length)); draw(); window.scrollTo(0, 0); };
  const dotsHtml = () => `<div class="dots">${qs.map((qq, j) => `<button type="button" class="d ${answered(answers[qq.id]) ? 'a' : ''} ${j === i ? 'cur' : ''}" data-j="${j}" aria-label="שאלה ${j + 1}" title="שאלה ${j + 1}"></button>`).join('')}</div>`;
  const topHtml = (label) => `${preview ? tryBanner(id, true) : ''}
        <div class="play-top">${preview ? '<span></span>' : '<a href="#/" class="back" id="exit">→ יציאה (התשובות נשמרות)</a>'}<span class="qcount muted">${label}</span></div>
        ${dotsHtml()}`;
  const wireTop = () => {
    $$('.dots .d').forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.j))));
    $('#exit')?.addEventListener('click', keep);
  };

  const draw = () => {
    if (i >= qs.length) return checkPage();
    const q = qs[i];
    const had = answers[q.id];
    chosen = q.type === 'mc' && answered(had) ? Number(had) : null;
    const input = q.type === 'fill' ? `<input class="blank" id="fill" dir="auto" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="…" aria-label="המילה החסרה">` : '';
    const last = i === qs.length - 1;
    app.innerHTML = `
      <div class="page narrow play">${topHtml(`${i + 1} / ${qs.length}`)}
        <div class="card qcard" data-type="${q.type}">
          <div class="qmeta"><span>שאלה ${i + 1} מתוך ${qs.length}</span><span class="qlabel">${qLabel(q)}</span></div>
          ${promptHtml(q, input)}
          ${q.type === 'fill' ? '<p class="fill-hint muted small">אפשר לכתוב בעברית או באותיות באנגלית.</p><p class="fill-hint muted small" dir="ltr" lang="en">Hebrew or English letters are both fine.</p>' : ''}
          ${helpEn(q) ? `<button class="en-btn q-en" id="qenbtn" aria-expanded="false" dir="ltr" lang="en">Don't understand the sentence? Read it in English</button><div class="en-fb q-en-fb" id="qenfb" dir="ltr" lang="en" hidden><p>${enText(helpEn(q))}</p></div>` : ''}
          ${q.type === 'mc' ? `<div class="opts">${(q.options || []).map((o, oi) => `<button class="opt ${chosen === oi ? 'sel' : ''}" data-oi="${oi}" aria-pressed="${chosen === oi}"><span class="ol">${LETTERS[oi]}</span>${bd(o)}</button>`).join('')}</div>` : ''}
          <div class="check-row nav-row">
            ${i > 0 ? '<button class="btn" id="prev">→ לשאלה הקודמת</button>' : ''}
            <button class="btn primary" id="next" ${q.type === 'mc' && chosen == null ? 'disabled' : ''}>${last ? 'לבדיקה ושליחה ←' : 'לשאלה הבאה ←'}</button>
            ${checked && !last ? '<button class="btn ghost" id="tocheck">לבדיקה ושליחה ←</button>' : ''}
          </div>
          ${q.type === 'fill' ? '<p class="muted small enter-hint">אפשר גם ללחוץ Enter</p>' : ''}
          ${answered(had) ? '<p class="muted small change-hint">זו התשובה שבחרת. אפשר לשנות אותה עד השליחה.</p>' : ''}
        </div>
      </div>`;
    wireTop();
    $('#qenbtn')?.addEventListener('click', () => { const en = $('#qenfb'); en.hidden = !en.hidden; $('#qenbtn').setAttribute('aria-expanded', String(!en.hidden)); });
    if (q.type === 'mc') $$('.opt').forEach((b) => b.addEventListener('click', () => {
      chosen = Number(b.dataset.oi);
      $$('.opt').forEach((x) => { x.classList.toggle('sel', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      $('#next').disabled = false;
    }));
    else {
      const f = $('#fill');
      if (answered(had)) f.value = had;
      f.focus();
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); next(); } });
    }
    $('#prev')?.addEventListener('click', () => go(i - 1));
    $('#tocheck')?.addEventListener('click', () => go(qs.length));
    $('#next').addEventListener('click', next);
  };

  function next() {
    const q = qs[i];
    if (!answered(current()) && !answered(answers[q.id])) {
      if (q.type === 'fill') { $('#fill').classList.add('shake'); setTimeout(() => $('#fill')?.classList.remove('shake'), 500); $('#fill').focus(); }
      return;
    }
    go(i + 1);
  }

  // The last stop before sending: every answer, each one can be opened and changed. Then "send", and it is closed.
  function checkPage() {
    checked = true;
    const missing = qs.map((q, n) => (answered(answers[q.id]) ? null : n + 1)).filter(Boolean);
    app.innerHTML = `
      <div class="page narrow play">${topHtml('בדיקה לפני שליחה')}
        <div class="card check-head">
          <h1>כמעט סיימת! בדיקה לפני שליחה</h1>
          <p>אלה התשובות שלך. רוצה לשנות משהו? לוחצים על השאלה, משנים, וחוזרים לכאן.</p>
          <p><b>אחרי השליחה אי אפשר לשנות יותר.</b></p>
          <p class="muted" dir="ltr" lang="en">Almost done! These are your answers. To change one, tap the question, change it and come back here. After you send, you can't change anything.</p>
          ${missing.length ? `<p class="warn-line">⚠️ ${missing.length === 1 ? `לא ענית על שאלה ${missing[0]}` : `לא ענית על ${missing.length} שאלות: ${missing.join(', ')}`}</p>` : ''}
        </div>
        ${qs.map((q, n) => {
          const v = answers[q.id];
          return `
          <button type="button" class="card review sent pick ${answered(v) ? '' : 'missing'}" data-j="${n}">
            <span class="qnum">${n + 1}</span>
            <span class="qbody">
              ${asWord(q) ? `<span class="word sm">${bd(clean(q.prompt))}</span>` : `<span class="sentence sm" dir="rtl">${h(clean(q.prompt))}</span>`}
              <span class="ans"><span class="lbl">התשובה שלך</span> ${answered(v) ? answerText(q, v) : '<span class="miss">עוד לא ענית</span>'}</span>
            </span>
            <span class="change">${answered(v) ? 'לשנות ✎' : 'לענות ✎'}</span>
          </button>`;
        }).join('')}
        <div class="card send-box">
          <button class="btn primary big" id="send">שליחה ל${teacher} ←</button>
          <button class="btn" id="prev">→ חזרה לשאלה האחרונה</button>
        </div>
      </div>`;
    wireTop();
    $$('.review.pick').forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.j))));
    $('#prev').addEventListener('click', () => go(qs.length - 1));
    $('#send').addEventListener('click', async () => {
      const ok = await modal(`<h2>לשלוח את התשובות ל${teacher}?</h2>
        <p>אחרי השליחה אי אפשר לחזור ולשנות.</p>
        ${missing.length ? `<p class="warn-line">⚠️ ${missing.length === 1 ? 'שאלה אחת' : `${missing.length} שאלות`} בלי תשובה.</p>` : ''}
        <p class="muted" dir="ltr" lang="en">Send your answers to ${h(SITE.teacherEn || 'your teacher')}? After you send, you can't go back and change them.</p>`,
        [{ label: 'כן, לשלוח', value: true, cls: 'primary' }, { label: 'עוד לא, חזרה לבדיקה', value: false }]);
      if (ok) finish();
    });
  }

  let sending = false;
  async function finish() {
    if (sending) return;
    sending = true;
    if (preview) { window.scrollTo(0, 0); return resultPage(id, { test, sub: { id: '', answers, submitted: true, submittedAt: Date.now() } }); }
    loading();
    try { await S.submit(id, answers); } catch (e) { console.warn(e); }
    location.hash = `#/result/${encodeURIComponent(id)}`;
  }

  draw();
}

function ring(p, size = 132) {
  const r = 52, c = 2 * Math.PI * r;
  return `<svg class="ring ${pctClass(p)}" viewBox="0 0 120 120" width="${size}" height="${size}" aria-label="${p}%"><circle cx="60" cy="60" r="${r}" class="track"/><circle cx="60" cy="60" r="${r}" class="val" stroke-dasharray="${(c * p) / 100} ${c}"/><text x="60" y="68" text-anchor="middle" direction="ltr">${p}%</text></svg>`;
}

// The end of a test: a thank-you and the student's own answers, with no marks and no score.
// Dalya checks the answers and tells each student herself. A second try only when she gives one (on the student's page).
// pre = the end of a teacher's try-out: the answers come from memory, nothing was saved.
async function resultPage(id, pre) {
  const [test, sub] = pre ? [pre.test, pre.sub] : await Promise.all([S.getTest(id), S.getMySubmission(id)]);
  if (!test) throw new Error('המבחן לא נמצא.');
  if (!sub?.submitted) { location.hash = `#/test/${encodeURIComponent(id)}`; return; }
  const teacher = h(SITE.teacher.split(' ')[0]);
  const fresh = Date.now() - (sub.submittedAt || 0) < 15000;
  const qs = test.questions || [];
  app.innerHTML = `
    <div class="page narrow">${pre ? tryBanner(id) : '<a href="#/" class="back">→ המבחנים שלי</a>'}
      <div class="card result-head sent">
        <div class="paint p1"></div><div class="paint p3"></div>
        <span class="sent-ic" aria-hidden="true">✉️</span>
        <div><p class="muted">${bd(test.title)} · ${bd(test.subtitle || '')}</p><h1>תודה! התשובות נשלחו ל${teacher}</h1>
          <p class="big">${teacher} תבדוק את התשובות ותגיד לך איך הלך.</p>
          <p class="muted" dir="ltr" lang="en">Thank you! Your answers were sent to ${h(SITE.teacherEn || 'your teacher')}. She will check them and tell you how you did.</p></div>
      </div>
      <h2 class="section">התשובות ששלחת</h2>
      ${qs.map((q, n) => `
        <div class="card review sent">
          <span class="qnum">${n + 1}</span>
          <div class="qbody">
            ${asWord(q) ? `<div class="word sm">${bd(clean(q.prompt))}</div>` : `<p class="sentence sm" dir="rtl">${h(clean(q.prompt))}</p>`}
            <div class="ans"><span class="lbl">התשובה שלך</span> ${answerText(q, sub.answers?.[q.id])}</div>
          </div>
        </div>`).join('')}
      <div class="center">${pre ? `<a class="btn primary" href="#/t/board/${encodeURIComponent(id)}">סיום וחזרה לעמוד המבחן</a> <button class="btn" id="again">לנסות שוב</button>` : '<a class="btn primary" href="#/">חזרה למבחנים</a>'}</div>
      ${pre ? '<p class="center-t muted small">זה מה שהתלמידים רואים בסוף המבחן: בלי ציון ובלי נכון או טעות. התשובות שלך לא נשמרו.</p>' : ''}
    </div>`;
  $('#again')?.addEventListener('click', () => { window.scrollTo(0, 0); takeTest(id, true); });
  if (fresh) confetti(90);
}

// ---------- teacher ----------
async function teacherEmails() { return new Set(OWNERS); }

// A mark the teacher gave by hand belongs to the answer it was given for. If the student redoes the test
// and answers differently, the mark does not carry over. old = an earlier try: only an exact match counts.
function ovFor(grade, answers, old = false) {
  const out = {};
  for (const [qid, v] of Object.entries(grade?.overrides || {})) {
    const g = grade.given?.[qid];
    if (g == null ? !old : String(g) === String(answers?.[qid] ?? '')) out[qid] = v;
  }
  return out;
}
const gradeOf = (t, key, s, grade, old) => gradeSubmission(t, key, s, ovFor(grade, s?.answers, old));

async function loadAll() {
  const [tests, allSubs, grades, users, tEmails, roster, levels] = await Promise.all([S.listTests(), S.listSubmissions(), S.listGrades(), S.listUsers(), teacherEmails(), S.getConfig('students'), S.listLevels()]);
  const keys = Object.fromEntries(await Promise.all(tests.map(async (t) => [t.id, await S.getKey(t.id)])));
  // The teacher's own fixes per student (name, private note, removed from the list) live in one teacher-only record.
  // The name shown everywhere: the teacher's fix, else the full name the student typed, else the Google account name.
  for (const u of users) {
    const fix = roster[u.id] || {};
    u.googleName = u.name;
    u.typedName = u.fullName || '';
    u.name = fix.name || u.fullName || u.name;
    u.note = fix.note || '';
    u.hidden = !!fix.hidden;
    // The level comes from the list of easier-level addresses; everyone else is on the regular level.
    u.level = levels[levelKey(u.email)]?.level === 'easy' ? 'easy' : 'regular';
  }
  const names = Object.fromEntries(users.map((u) => [u.id, u.name]));
  const students = users.filter((u) => !tEmails.has(u.email));
  const gone = new Set(students.filter((u) => u.hidden).map((u) => u.id));
  // An admin's own answers belong to her practice student: listed like a student (mock), never in the class numbers.
  const adminSubs = allSubs.filter((s) => tEmails.has(s.email));
  const mocks = [...new Set(adminSubs.map((s) => s.uid))].map((id) => {
    const u = users.find((x) => x.id === id) || { email: adminSubs.find((s) => s.uid === id).email };
    const who = first(u.googleName || u.name || u.email);
    return { ...u, id, mock: true, name: `${MOCK} (${who})`, photo: '', note: '', hidden: false, level: u.mockLevel === 'easy' ? 'easy' : 'regular' };
  });
  const mockName = Object.fromEntries(mocks.map((u) => [u.id, u.name]));
  const subs = [
    ...allSubs.filter((s) => !tEmails.has(s.email) && !gone.has(s.uid)).map((s) => ({ ...s, name: names[s.uid] || s.name })),
    ...adminSubs.map((s) => ({ ...s, mock: true, name: mockName[s.uid] })),
  ];
  return { tests, subs, grades, users: [...students.filter((u) => !u.hidden), ...mocks], removed: students.filter((u) => u.hidden), keys, levels };
}

const millis = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : v || null);
// "50% ← 75% ← 92%": every grade a student got on one test, in order. Empty for a single try.
const triesText = (tries) => (tries.length > 1 ? tries.map((x) => `<bdi dir="ltr">${x.pct}%</bdi>`).join(' ← ') : '');
const triesLine = (x) => `${x.tries.length > 1 ? `<small class="tries">${x.tries.length} ניסיונות: ${triesText(x.tries)}</small>` : ''}${x.s.retrying ? '<small class="chip progress">עושה שוב עכשיו</small>' : ''}`;

const avgOf = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
const medianOf = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2); };
const names = (list, max = 3) => { const n = list.map((x) => bd(first(x))); return n.length <= max + 1 ? n.join(', ') : `${n.slice(0, max).join(', ')} ועוד ${n.length - max}`; };

// The word a question is about: the Hebrew word for translation questions, the missing word for fill-ins.
function qWord(q, k) {
  if (isPick(q)) return (k?.correct != null && q.options?.[k.correct]) || clean(q.prompt).replace(BLANK, '…').slice(0, 30);
  if (q.type === 'mc') return clean(q.prompt);
  return k?.accept?.[0] || clean(q.prompt).replace(BLANK, '…').slice(0, 30);
}

// Everything the teacher screens need, computed once.
function analyze({ tests, subs, grades, users, keys }) {
  // The regular tests first, then the easier ones; inside each level, the order the teacher set.
  const live = tests.filter((t) => !t.archived).sort((x, y) => (levelOf(x) === 'easy') - (levelOf(y) === 'easy'));
  const perTest = live.map((t) => {
    const key = keys[t.id];
    // The students this test is meant for: the ones on its level (a practice student is never counted).
    const pool = users.filter((u) => !u.mock && u.level === levelOf(t));
    const ts = subs.filter((s) => s.testId === t.id);
    const graded = ts.map((s) => {
      // Every finished try, oldest first. While a student redoes the test, the last finished try still counts.
      const gr = grades[s.id];
      const finished = (s.attempts || []).filter((a) => a.submittedAt);
      const tries = finished.map((a) => ({ pct: gradeOf(t, key, a, gr, true).pct, at: millis(a.submittedAt) }));
      const last = finished.at(-1);
      if (!s.submitted && last) {
        const prev = { ...s, answers: last.answers, submitted: true, submittedAt: millis(last.submittedAt), retrying: true };
        return { s: prev, g: gradeOf(t, key, prev, gr, true), tries };
      }
      const g = gradeOf(t, key, s, gr);
      if (s.submitted) tries.push({ pct: g.pct, at: s.submittedAt });
      return { s, g, tries };
    });
    // graded: everyone, practice student included (Dalya checks her answers like anyone's).
    // real: the class only. Every number (done, average, per-question %) comes from real.
    const real = graded.filter((x) => !x.s.mock);
    const done = real.filter((x) => x.s.submitted);
    const scores = done.map((x) => x.g.pct);
    const started = new Set(ts.map((s) => s.uid));
    // Per question, every answer counts once given (answers are final), including tests still in progress.
    const qs = (t.questions || []).map((q, i) => {
      const rows = real.map((x) => ({ s: x.s, r: x.g.rows[i] })).filter((x) => x.r.status !== 'blank');
      const right = rows.filter((x) => x.r.final).length;
      return { q, i, key: key?.answers?.[q.id], word: qWord(q, key?.answers?.[q.id]), n: rows.length, right, pct: rows.length ? Math.round((100 * right) / rows.length) : null, rows };
    });
    return { t, key, graded, done, scores, avg: avgOf(scores), median: medianOf(scores), inProgress: real.length - done.length, pool, notStarted: pool.filter((u) => !started.has(u.id)), qs };
  });
  return { live, perTest, archived: tests.filter((t) => t.archived) };
}

function insightsFor(a, users) {
  const out = [];
  const allQ = a.perTest.flatMap((p) => p.qs.filter((q) => q.n >= 2).map((q) => ({ ...q, t: p.t })));
  const hard = [...allQ].sort((x, y) => x.pct - y.pct).slice(0, 3).filter((q) => q.pct < 70);
  if (hard.length) out.push(['📌', `הכי קשה לכיתה: ${hard.map((q) => `<b>${bd(q.word)}</b> (<bdi dir="ltr">${q.pct}%</bdi>)`).join(', ')}. כדאי לחזור על ${hard.length > 1 ? 'המילים האלה' : 'המילה הזאת'} בשיעור.`]);
  const mc = allQ.filter((q) => q.q.type === 'mc'), fill = allQ.filter((q) => q.q.type === 'fill');
  const pc = (l) => { const n = l.reduce((x, q) => x + q.n, 0); return n ? Math.round((100 * l.reduce((x, q) => x + q.right, 0)) / n) : null; };
  const pm = pc(mc), pf = pc(fill);
  if (pm != null && pf != null && Math.abs(pm - pf) >= 12) out.push(['✍️', pf < pm ? `לכתוב את המילה בעברית קשה יותר מלזהות אותה: <bdi dir="ltr">${pf}%</bdi> הצלחה בהשלמה, מול <bdi dir="ltr">${pm}%</bdi> בתרגום.` : `בשאלות ההשלמה הכיתה מצליחה יותר (<bdi dir="ltr">${pf}%</bdi>) מאשר בתרגום (<bdi dir="ltr">${pm}%</bdi>).`]);
  for (const p of a.perTest) {
    if (p.t.published && p.pool.length && p.notStarted.length && p.notStarted.length < p.pool.length) out.push(['⏳', `עוד לא התחילו את <b>${bd(p.t.title)}</b>: ${names(p.notStarted.map((u) => u.name))}.`]);
    if (p.inProgress) out.push(['✏️', `<b>${bd(p.t.title)}</b>: ${p.inProgress === 1 ? 'תלמיד/ה אחד/ת באמצע' : `${p.inProgress} תלמידים באמצע`} המבחן.`]);
  }
  // Change between consecutive tests per student
  const byUser = {};
  for (const p of a.perTest) for (const x of p.done) (byUser[x.s.uid] ||= []).push({ order: p.t.order ?? 0, pct: x.g.pct, name: x.s.name });
  const ups = [], downs = [];
  for (const list of Object.values(byUser)) {
    if (list.length < 2) continue;
    list.sort((x, y) => x.order - y.order);
    const d = list.at(-1).pct - list.at(-2).pct;
    if (d >= 15) ups.push(list[0].name); else if (d <= -15) downs.push(list[0].name);
  }
  if (ups.length) out.push(['🌱', `השתפרו מאוד במבחן האחרון: ${names(ups)}. שווה לפרגן.`]);
  if (downs.length) out.push(['🔎', `ירדו במבחן האחרון: ${names(downs)}. אולי כדאי לבדוק איתם.`]);
  const top = a.perTest.flatMap((p) => p.done.filter((x) => x.g.pct === 100).map((x) => x.s.name));
  if (top.length) out.push(['⭐', `ציון מושלם: ${names([...new Set(top)])}.`]);
  return out;
}

const insightBox = (list) => (list.length ? `<div class="card insights"><h3>מה כדאי לדעת</h3><ul>${list.map(([i, t]) => `<li><span class="ii">${i}</span><span>${t}</span></li>`).join('')}</ul></div>` : '');

// Horizontal bar list, one hue; sorted by the caller.
function barList(rows, { onClick } = {}) {
  return `<div class="blist">${rows.map((r) => `
    <${onClick ? 'button' : 'div'} class="brow" ${r.attr || ''}>
      <span class="bl">${r.label}</span>
      <span class="bt"><i style="width:${r.pct ?? 0}%" class="${r.tone || ''}"></i></span>
      <span class="bv"><bdi dir="ltr">${r.pct == null ? '–' : r.pct + '%'}</bdi></span>
      ${r.note != null ? `<span class="bn muted">${r.note}</span>` : ''}
    </${onClick ? 'button' : 'div'}>`).join('')}</div>`;
}
const tone = (p) => (p == null ? '' : p < 60 ? 'low' : p < 85 ? 'mid' : 'good');

// Score spread: one column per 10%-band, one dot per student.
function spread(scores) {
  const bins = Array.from({ length: 11 }, () => 0);
  scores.forEach((p) => bins[Math.min(10, Math.floor(p / 10))]++);
  const max = Math.max(1, ...bins);
  return `<div class="spread">${bins.map((c, b) => `<div class="sb" title="${b * 10}${b < 10 ? `-${b * 10 + 9}` : ''}%: ${c}"><div class="sbar" style="height:${(100 * c) / max}%">${c ? `<span>${c}</span>` : ''}</div><small>${b * 10}</small></div>`).join('')}</div>`;
}

// One row per student: full name, every test's grade, the average. Used on the home page and the students page.
// level = only the students of that level, with the tests of that level.
function studentRows(data, a, level) {
  return data.users.filter((u) => u.level === level).map((u) => {
    const mine = a.perTest.filter((p) => levelOf(p.t) === level).map((p) => ({ p, x: p.graded.find((x) => x.s.uid === u.id) }));
    const pcts = mine.filter((m) => m.x?.s.submitted).map((m) => m.x.g.pct);
    return { u, mine, avg: avgOf(pcts) };
  }).sort((x, y) => (!!x.u.mock - !!y.u.mock) || String(x.u.name).localeCompare(String(y.u.name), 'he'));
}

function studentsTable(rows, tests) {
  if (!rows.length) return '<p class="muted">עוד אין תלמידים. כשתלמיד/ה ייכנס/תיכנס לאתר עם <bdi dir="ltr">Gmail</bdi>, השם יופיע כאן לבד.</p>';
  return `<div class="table-wrap"><table class="stable cards">
    <thead><tr><th class="name">שם</th>${tests.map((p) => `<th>${bd(p.t.title)}</th>`).join('')}<th>ממוצע</th><th>נכנס/ה לאחרונה</th><th></th></tr></thead>
    <tbody>${rows.map(({ u, mine, avg }) => `<tr class="go-row ${u.mock ? 'mock-row' : ''}" data-href="#/t/student/${encodeURIComponent(u.id)}">
      <td class="name"><a href="#/t/student/${encodeURIComponent(u.id)}"><span class="avatar sm">${u.photo ? `<img src="${h(u.photo)}" alt="" referrerpolicy="no-referrer">` : (u.mock ? '🎒' : initials(u.name))}</span><span><b>${bd(u.name)}</b><small>${u.mock ? 'לא נספרת בממוצעים' : `<bdi dir="ltr">${h(u.email)}</bdi>`}</small></span></a></td>
      ${mine.map(({ p, x }) => `<td data-l="${h(p.t.title)}">${!x ? '<span class="muted small">לא התחיל/ה</span>' : x.s.submitted ? `<span class="score ${pctClass(x.g.pct)}"><bdi dir="ltr">${x.g.score}/${x.g.total}</bdi></span>${x.tries.length > 1 ? `<small class="tries">${x.tries.length} ניסיונות</small>` : ''}${x.s.retrying ? '<small class="chip progress">עושה שוב</small>' : ''}` : '<span class="chip progress">באמצע</span>'}</td>`).join('')}
      <td data-l="ממוצע"><b><bdi dir="ltr">${avg != null ? avg + '%' : '–'}</bdi></b></td>
      <td data-l="נכנס/ה לאחרונה"><span class="muted small">${u.lastSeen ? when(u.lastSeen) : '–'}</span></td>
      <td class="act"><a class="btn sm" href="#/t/student/${encodeURIComponent(u.id)}">פרטים ותשובות ←</a></td></tr>`).join('')}</tbody>
  </table></div>`;
}
const rowLinks = () => $$('.go-row').forEach((r) => r.addEventListener('click', (e) => { if (!e.target.closest('a,button')) location.hash = r.dataset.href; }));

async function dashboard() {
  const data = await loadAll();
  const a = analyze(data);
  const { keys, removed } = data;
  // The class only; the practice student is listed in the tables but never counted.
  const users = data.users.filter((u) => !u.mock);
  const allScores = a.perTest.flatMap((p) => p.scores);
  const hard = a.perTest.flatMap((p) => p.qs.filter((q) => q.n >= 1).map((q) => ({ ...q, t: p.t }))).sort((x, y) => x.pct - y.pct).slice(0, 3);
  const shown = a.perTest.filter((p) => p.t.published).length;
  const answersN = a.perTest.reduce((n, p) => n + p.qs.reduce((m, q) => m + q.n, 0), 0);
  // Answers the site could not decide (English letters, close spelling) that Dalya has not marked yet.
  const toCheck = a.perTest.reduce((n, p) => n + p.graded.reduce((m, x) => m + x.g.toCheck, 0), 0);
  const howMany = (n) => (n === 1 ? 'תלמיד/ה אחד/ת' : `${n} תלמידים`);
  const levelHead = (l, n) => `<h3 class="lvl-h ${l}"><span>${LEVELS[l]}</span><small dir="ltr" lang="en">${LEVELS_EN[l]}</small><span class="muted lvl-n">${howMany(n)}</span></h3>`;
  // One line per test. The arrows move a test only among the tests of its own level.
  const sameLevel = (i, j) => !!a.perTest[j] && levelOf(a.perTest[j].t) === levelOf(a.perTest[i].t);
  const testLine = (p, i) => `
          <div class="tline">
            <label class="switch pub"><input type="checkbox" data-pub="${h(p.t.id)}" ${p.t.published ? 'checked' : ''}><i></i><span>${p.t.published ? 'גלוי לתלמידים' : 'מוסתר'}</span></label>
            <span class="tl-name"><b>${bd(p.t.title)}</b> <span class="muted">${bd(p.t.subtitle || '')}</span><small class="muted">${(p.t.questions || []).length} שאלות</small></span>
            <span class="tl-num muted">${p.done.length}${p.pool.length ? ` מתוך ${p.pool.length}` : ''} סיימו${p.avg != null ? ` · ממוצע <b><bdi dir="ltr">${p.avg}%</bdi></b>` : ''}${(() => { const n = p.graded.reduce((m, x) => m + x.g.toCheck, 0); return n ? ` · <b class="tocheck-t">${n} לבדיקה שלך</b>` : ''; })()}</span>
            <span class="tl-act"><a class="btn sm try-btn" href="#/t/try/${encodeURIComponent(p.t.id)}">👀 לראות את המבחן כמו תלמיד/ה</a><a class="btn sm" href="#/t/board/${encodeURIComponent(p.t.id)}">תוצאות ותשובות</a><a class="btn sm" href="#/t/edit/${encodeURIComponent(p.t.id)}">עריכת השאלות</a><span class="order"><small class="muted">סדר</small><button class="btn xs" data-move="-1" data-i="${i}" title="להזיז למעלה" aria-label="להזיז למעלה" ${sameLevel(i, i - 1) ? '' : 'disabled'}>↑</button><button class="btn xs" data-move="1" data-i="${i}" title="להזיז למטה" aria-label="להזיז למטה" ${sameLevel(i, i + 1) ? '' : 'disabled'}>↓</button></span></span>
          </div>`;
  const testGroup = (l) => {
    const rows = a.perTest.map((p, i) => [p, i]).filter(([p]) => levelOf(p.t) === l);
    return `${levelHead(l, users.filter((u) => u.level === l).length)}
        <div class="tests-list">${rows.map(([p, i]) => testLine(p, i)).join('') || '<p class="muted">אין עדיין מבחנים ברמה הזאת. כשיוצרים או עורכים מבחן, בוחרים לאיזו רמה הוא שייך.</p>'}</div>`;
  };
  // The students, one table per level: each table shows only the tests of that level.
  const studentsHtml = !data.users.length ? studentsTable([], []) : ['regular', 'easy'].map((l) => {
    const rows = studentRows(data, a, l);
    return `${levelHead(l, rows.filter((r) => !r.u.mock).length)}
        ${rows.length ? studentsTable(rows, a.perTest.filter((p) => levelOf(p.t) === l)) : `<p class="muted">${l === 'easy' ? 'עוד אין תלמידים ברמה הקלה. מוסיפים אותם כאן למטה, ב"מי ברמה הקלה".' : 'אין תלמידים ברמה הרגילה.'}</p>`}`;
  }).join('');
  // The easier-level list: every address on it, whether that student has signed in yet or not.
  const everyone = [...users, ...removed];
  const easyList = Object.entries(data.levels).filter(([, v]) => v?.level === 'easy')
    .map(([k, v]) => ({ email: v.email || k, u: everyone.find((u) => levelKey(u.email) === k) }))
    .sort((x, y) => String(x.u?.name || x.email).localeCompare(String(y.u?.name || y.email), 'he'));
  const regulars = users.filter((u) => u.level === 'regular' && u.email).sort((x, y) => String(x.name).localeCompare(String(y.name), 'he'));
  const levelsHtml = `
      <section class="card sect" id="levels">
        <div class="sect-h"><h2>מי ברמה הקלה</h2><span class="muted" dir="ltr" lang="en">Who gets the easier tests</span></div>
        <p class="muted small">כל מי שנכנס/ת לאתר מקבל/ת את המבחנים של הרמה הרגילה. מי שנמצא/ת ברשימה הזאת מקבל/ת במקומם את המבחנים של הרמה הקלה, אוטומטית, ברגע שנכנסים לאתר עם ה-<bdi dir="ltr">Gmail</bdi>. הקישור לאתר הוא אותו קישור לכולם. אפשר להוסיף כתובת גם לפני שהתלמיד/ה נכנס/ה לאתר בפעם הראשונה.</p>
        <div class="lvl-list">${easyList.map((e) => `<div class="rline">
          <span class="lvl-who">${e.u ? `<a href="#/t/student/${encodeURIComponent(e.u.id)}"><b>${bd(e.u.name)}</b></a>` : ''}<small><bdi dir="ltr">${h(e.u?.email || e.email)}</bdi></small>${e.u ? '' : '<span class="chip">עוד לא נכנס/ה לאתר</span>'}</span>
          <button class="btn sm" data-unlevel="${h(e.email)}">החזרה לרמה הרגילה</button></div>`).join('') || '<p class="muted">עוד אין אף אחד ברמה הקלה.</p>'}</div>
        <form class="lvl-add" id="lvl-form">
          <label for="lvl-emails"><b>להוסיף לרמה הקלה</b> <span class="muted">כותבים או מדביקים כאן את כתובות ה-<bdi dir="ltr">Gmail</bdi> של התלמידים. אפשר כמה כתובות יחד, כל אחת בשורה משלה.</span></label>
          <textarea id="lvl-emails" dir="ltr" rows="3" placeholder="name@gmail.com" autocapitalize="off" spellcheck="false"></textarea>
          ${regulars.length ? `<label class="lvl-pick">או לבחור תלמיד/ה שכבר נכנס/ה לאתר<select id="lvl-pick"><option value="">בחירה מהרשימה…</option>${regulars.map((u) => `<option value="${h(u.email)}">${h(u.name)}</option>`).join('')}</select></label>` : ''}
          <div class="row-l"><button class="btn primary" id="lvl-add">הוספה לרמה הקלה</button></div>
        </form>
      </section>`;
  app.innerHTML = `
    <div class="page">
      <div class="greet"><h1>שלום, ${bd(first(ME.name))}</h1><p class="muted">כל מה שיש באתר נמצא כאן: המבחנים, התלמידים וכל התשובות. כל דבר אפשר לפתוח, לראות ולשנות.</p></div>
      ${toCheck ? `<a class="card sect link-card tocheck-door" href="#/t/answers" id="go-look">
        <span><h2>📝 ${toCheck === 1 ? 'תשובה אחת מחכה' : `${toCheck} תשובות מחכות`} לבדיקה שלך</h2>
        <span class="muted">תשובות שנכתבו באותיות באנגלית או בכתיב קרוב. האתר לא יכול להחליט עליהן לבד. עד שמסמנים, הן נספרות כטעות.</span></span>
        <span class="go">לבדיקה ←</span>
      </a>` : ''}
      <div class="card help-door mock-door">
        <span class="hd-ic">🎒</span>
        <span class="hd-t"><b>תלמידה לדוגמה: לעשות את המבחנים בעצמך, בדיוק כמו תלמידה.</b><span class="muted small">התשובות שלך נשמרות ומופיעות כאן בלוח בשם "${MOCK}", ואפשר לבדוק ולסמן אותן כמו של כל תלמידה. הן לא נספרות בממוצעים. מבחן מוסתר אפשר לנסות לפני ששחררת אותו. כפתור "איפוס" מוחק הכל, ומתחילים מחדש.</span><small dir="ltr" lang="en">Take the tests yourself as a practice student. Reset any time.</small></span>
        <span class="mock-acts"><button class="btn primary" id="mock-in">🎒 כניסה כתלמידה לדוגמה ←</button>${data.users.some((u) => u.mock && u.id === ME.uid) ? '<button class="btn sm" id="mock-reset">🔄 איפוס</button>' : ''}</span>
      </div>
      <a class="card help-door" href="#/t/help">
        <span class="hd-ic">💬</span>
        <span class="hd-t"><b>יש שאלה? רוצה לשנות משהו באתר? כותבים לעוזר, והוא עונה ומטפל.</b><small dir="ltr" lang="en">A question, or something you want changed? Write to the assistant.</small></span>
        <span class="go">לדבר עם העוזר ←</span>
      </a>
      <div class="kpis">
        <div class="kpi"><span>תלמידים</span><b>${users.length}</b></div>
        <div class="kpi"><span>מבחנים שהתלמידים רואים</span><b>${shown}<small> מתוך ${a.perTest.length}</small></b></div>
        <div class="kpi"><span>מבחנים שהושלמו</span><b>${allScores.length}</b></div>
        <div class="kpi"><span>ממוצע הכיתה</span><b><bdi dir="ltr">${allScores.length ? avgOf(allScores) + '%' : '–'}</bdi></b></div>
      </div>

      <section class="card sect">
        <div class="sect-h"><h2>המבחנים</h2><span class="actions"><a class="btn sm primary" href="#/t/edit/new">+ מבחן חדש</a><a class="btn sm" href="#/t/import">ייבוא מ-<bdi dir="ltr">Google Forms</bdi></a></span></div>
        <p class="muted small"><b>יש שתי רמות: רגילה וקלה.</b> כל תלמיד/ה רואה רק את המבחנים של הרמה שלו/ה. מי ברמה הקלה קובעים בהמשך העמוד, ב"מי ברמה הקלה".</p>
        <p class="muted small">התלמידים רואים רק מבחן שהמתג שלו דלוק (ירוק). מדליקים כשרוצים לשחרר את המבחן לכיתה. החצים משנים את הסדר שבו המבחנים מופיעים.</p>
        <p class="muted small"><b>👀 לראות את המבחן כמו תלמיד/ה</b> פותח את המבחן בדיוק כמו שהתלמידים מקבלים אותו, שאלה אחרי שאלה. זה עובד גם במבחן מוסתר, ושום דבר לא נשמר.</p>
        ${['regular', 'easy'].map(testGroup).join('')}
        ${a.archived.length ? `<div class="removed"><h3>מבחנים שהוסרו</h3>${a.archived.map((t) => `<div class="rline"><span><b>${bd(t.title)}</b> <span class="muted">${bd(t.subtitle || '')}</span></span><button class="btn sm" data-restore="${h(t.id)}">החזרה</button></div>`).join('')}<p class="muted small">מבחן שמחזירים חוזר מוסתר. התוצאות שלו נשמרו.</p></div>` : ''}
      </section>

      <section class="card sect">
        <div class="sect-h"><h2>התלמידים</h2><span class="muted">${users.length ? 'לחיצה על שם פותחת את כל הפרטים והתשובות של התלמיד/ה. שם אפשר גם לשנות.' : ''}</span></div>
        ${studentsHtml}
        ${removed.length ? `<div class="removed"><h3>תלמידים שהוסרו מהרשימה</h3>${removed.map((u) => `<div class="rline"><span><b>${bd(u.name)}</b> <small class="muted"><bdi dir="ltr">${h(u.email)}</bdi></small></span><button class="btn sm" data-back="${h(u.id)}">החזרה לרשימה</button></div>`).join('')}</div>` : ''}
      </section>
${levelsHtml}

      <div class="doors">
        <a class="card sect link-card" href="#/t/answers">
          <span><h2>כל התשובות</h2>
          <span class="muted">${answersN ? `${answersN} תשובות, בטבלה אחת. אפשר לבחור תלמיד/ה או מבחן, ולתקן סימון של תשובה.` : 'כל תשובה של כל תלמיד/ה תופיע כאן, בטבלה אחת.'}</span></span>
          <span class="go">לכל התשובות ←</span>
        </a>
        <a class="card sect link-card" href="#/t/stats">
          <span><h2>סטטיסטיקה של הכיתה</h2>
          <span class="muted">${allScores.length ? `ממוצע הכיתה <b><bdi dir="ltr">${avgOf(allScores)}%</bdi></b>${hard.length ? ` · הכי קשה: ${hard.map((q) => bd(q.word)).join(', ')}` : ''}` : 'תופיע אחרי שתלמידים יסיימו מבחן.'}</span></span>
          <span class="go">לכל הסטטיסטיקה ←</span>
        </a>
      </div>
    </div>`;
  rowLinks();
  $('#mock-in').addEventListener('click', () => setStudentView(true));
  $('#mock-reset')?.addEventListener('click', resetMock);
  $('#go-look')?.addEventListener('click', () => { ansFilter.show = 'look'; ansFilter.student = ''; ansFilter.test = ''; });
  $$('[data-pub]').forEach((c) => c.addEventListener('change', async () => {
    const t = data.tests.find((x) => x.id === c.dataset.pub);
    c.disabled = true;
    try {
      await S.saveTest({ ...t, published: c.checked }, keys[t.id] || { answers: {} });
      t.published = c.checked;
      c.nextElementSibling.nextElementSibling.textContent = c.checked ? 'גלוי לתלמידים' : 'מוסתר';
      toast(c.checked ? `התלמידים רואים עכשיו את "${t.title}"` : `"${t.title}" הוסתר מהתלמידים`);
    } catch (e) { c.checked = !c.checked; toast('לא נשמר: ' + e.message, 'bad'); }
    c.disabled = false;
  }));
  $$('[data-move]').forEach((b) => b.addEventListener('click', async () => {
    const list = a.perTest.map((p) => p.t);
    const i = +b.dataset.i, j = i + +b.dataset.move;
    [list[i], list[j]] = [list[j], list[i]];
    $$('[data-move]').forEach((x) => (x.disabled = true));
    try {
      for (const [n, t] of list.entries()) if (t.order !== n + 1) await S.saveTest({ ...t, order: n + 1 }, keys[t.id] || { answers: {} });
      toast('הסדר נשמר');
    } catch (e) { toast('לא נשמר: ' + e.message, 'bad'); }
    refresh();
  }));
  $$('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
    const t = data.tests.find((x) => x.id === b.dataset.restore);
    b.disabled = true;
    try { await S.saveTest({ ...t, archived: false, published: false }, keys[t.id] || { answers: {} }); toast(`"${t.title}" חזר לרשימה, מוסתר מהתלמידים`); }
    catch (e) { toast('לא נשמר: ' + e.message, 'bad'); }
    refresh();
  }));
  $$('[data-back]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await S.setConfig('students', { [b.dataset.back]: { hidden: false } }); toast('חזר/ה לרשימה'); }
    catch (e) { toast('לא נשמר: ' + e.message, 'bad'); }
    refresh();
  }));
  // ---- the easier-level list ----
  $('#lvl-pick')?.addEventListener('change', (e) => {
    if (!e.target.value) return;
    const box = $('#lvl-emails');
    box.value = (box.value.trim() ? box.value.trim() + '\n' : '') + e.target.value;
    e.target.value = '';
  });
  $('#lvl-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    // Takes every address out of whatever was pasted (one per line, with commas, or with names around them).
    const found = [...new Set($('#lvl-emails').value.toLowerCase().match(/[^\s<>,;:()"']+@[^\s<>,;:()"'@]+\.[a-z]{2,}/g) || [])];
    const list = found.filter((x) => !OWNERS.includes(x));
    if (!list.length) return toast(found.length ? 'זו כתובת של מי שמנהל את האתר, לא של תלמיד/ה' : 'לא מצאתי כאן כתובת מייל', 'bad');
    const btn = $('#lvl-add');
    btn.disabled = true;
    try {
      for (const x of list) await S.setLevel(x, 'easy');
      toast(list.length === 1 ? 'כתובת אחת נוספה לרמה הקלה' : `${list.length} כתובות נוספו לרמה הקלה`);
    } catch (err) { toast('לא נשמר: ' + err.message, 'bad'); }
    refresh();
  });
  $$('[data-unlevel]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await S.setLevel(b.dataset.unlevel, 'regular'); toast('חזר/ה לרמה הרגילה'); }
    catch (e) { toast('לא נשמר: ' + e.message, 'bad'); }
    refresh();
  }));
}

function csvCell(v) { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }

// One question as Dalya reads it: the question, every option, the right answer marked in green.
function questionCell(q, k = {}) {
  if (q.type === 'mc') {
    return `<div class="qtext">${bd(clean(q.prompt))}</div><div class="qopts">${(q.options || []).map((o, oi) => `<span class="tag ${k.correct != null && Number(k.correct) === oi ? 'r' : 'plain'}">${k.correct != null && Number(k.correct) === oi ? '✓ ' : ''}${bd(o)}</span>`).join('')}${k.correct == null ? '<span class="tag warn">לא הוגדרה תשובה נכונה</span>' : ''}</div>`;
  }
  const acc = k.accept || [];
  return `<div class="qtext"><bdi dir="rtl" lang="he">${h(clean(q.prompt).replace(BLANK, '______'))}</bdi></div><div class="qopts"><span class="muted small">המילה החסרה:</span>${acc.map((x) => `<span class="tag r">✓ <bdi dir="rtl" lang="he">${h(x)}</bdi></span>`).join('') || '<span class="tag warn">לא הוגדרה תשובה נכונה</span>'}</div>`;
}

// What the class answered on one question: each different answer once, with how many gave it.
function givenTags(q) {
  const m = new Map();
  for (const x of q.rows) {
    const text = q.q.type === 'mc' ? q.q.options?.[x.r.given] ?? '?' : clean(x.r.given);
    const e = m.get(text) || { text, ok: x.r.final, look: x.r.toCheck, who: [] };
    e.who.push(x.s.name);
    m.set(text, e);
  }
  return [...m.values()].sort((x, y) => y.ok - x.ok || y.who.length - x.who.length)
    .map((e) => `<button class="tag ${e.ok ? 'r' : e.look ? 'warn' : 'w'}" data-who="${h(e.who.join(', '))}" data-what="${h(e.text)}">${bd(e.text)} <b>${e.who.length}</b></button>`).join('');
}

// Everything about one test, on one page: the questions with the right answers, then every student's answers.
async function board(id) {
  const data = await loadAll();
  const a = analyze(data);
  const p = a.perTest.find((x) => x.t.id === id) || (() => { const t = data.tests.find((x) => x.id === id); return t && analyze({ ...data, tests: [{ ...t, archived: false }] }).perTest[0]; })();
  if (!p) throw new Error('המבחן לא נמצא.');
  const { t: test, key, graded } = p;
  const users = data.users.filter((u) => !u.mock);
  const qs = test.questions || [];
  const rowsSorted = [...graded].sort((x, y) => (y.s.submitted - x.s.submitted) || y.g.score - x.g.score || String(x.s.name).localeCompare(String(y.s.name)));
  const ins = insightsFor({ perTest: [p] }, users);
  const sym = { right: '✓', wrong: '✗', near: '≈', latin: 'A', blank: '', check: '?' };
  const anyAnswers = p.qs.some((q) => q.n);
  const edit = `#/t/edit/${encodeURIComponent(id)}`;

  app.innerHTML = `
    <div class="page wide">
      <a href="#/" class="back">→ ראשי</a>
      <div class="greet row"><div><h1>${bd(test.title)} <span class="muted">${bd(test.subtitle || '')}</span>${lvlChip(test)}</h1>
        <p class="muted">${qs.length} שאלות${test.archived ? ' · <span class="chip">המבחן הוסר</span>' : ''}</p></div>
        <div class="actions">
          <label class="switch pub"><input type="checkbox" id="pub" ${test.published ? 'checked' : ''}><i></i><span>${test.published ? 'גלוי לתלמידים' : 'מוסתר'}</span></label>
          <a class="btn sm try-btn" href="#/t/try/${encodeURIComponent(id)}">👀 לראות את המבחן כמו תלמיד/ה</a>
          <a class="btn sm primary" href="${edit}">עריכת השאלות</a>
          <button class="btn sm" id="csv">ייצוא התוצאות לאקסל</button>
        </div></div>
      <div class="kpis">
        <div class="kpi"><span>סיימו</span><b>${p.done.length}${p.pool.length ? `<small> מתוך ${p.pool.length}</small>` : ''}</b></div>
        <div class="kpi"><span>באמצע המבחן</span><b>${p.inProgress}</b></div>
        <div class="kpi"><span>ממוצע</span><b><bdi dir="ltr">${p.avg == null ? '–' : p.avg + '%'}</bdi></b></div>
        <div class="kpi"><span>חציון</span><b><bdi dir="ltr">${p.median == null ? '–' : p.median + '%'}</bdi></b></div>
      </div>
      ${insightBox(ins)}

      <section class="card sect">
        <div class="sect-h"><h2>השאלות והתשובות הנכונות</h2><span class="muted">ככה המבחן בנוי. כדי לשנות שאלה, תשובה או הסבר: <a href="${edit}">עריכת השאלות</a></span></div>
        ${test.instructions ? `<p class="tins"><span class="muted small">הוראות לתלמידים:</span> ${test.instructions.split('\n').map((l) => bd(l)).join(' ')}</p>` : ''}
        ${qs.length ? `<div class="table-wrap"><table class="atable classq qfull cards">
          <thead><tr><th>#</th><th>השאלה והתשובה הנכונה</th><th>הסבר</th>${anyAnswers ? '<th>כמה צדקו</th><th>מה ענו</th>' : ''}</tr></thead>
          <tbody>${p.qs.map((q) => `<tr><td class="num muted" data-l="שאלה">${q.i + 1}</td>
            <td>${questionCell(q.q, q.key)}</td>
            <td class="expl" data-l="ההסבר">${q.key?.explain ? bd(q.key.explain) : '<span class="muted small">אין הסבר</span>'}</td>
            ${anyAnswers ? `<td class="qbar" data-l="כמה צדקו">${q.n ? `<span class="bt"><i class="${tone(q.pct)}" style="width:${q.pct ?? 0}%"></i></span><b><bdi dir="ltr">${q.pct}%</bdi></b> <small class="muted">${q.right}/${q.n}</small>` : '<span class="muted small">עוד לא ענו</span>'}</td>
            <td class="given" data-l="מה ענו">${givenTags(q)}</td>` : ''}</tr>`).join('')}</tbody></table></div>
          ${anyAnswers ? '<p class="muted small">ב"מה ענו": ירוק = תשובה נכונה, אדום = טעות, כתום = מחכה לבדיקה שלך, והמספר = כמה תלמידים ענו כך. לחיצה על תשובה מראה מי ענה אותה.</p>' : '<p class="muted small">עוד אף תלמיד/ה לא ענה/תה על המבחן הזה. כשיענו, יופיע כאן ליד כל שאלה כמה צדקו ומה ענו.</p>'}`
          : `<p class="muted">אין עדיין שאלות במבחן הזה. <a href="${edit}">הוספת שאלות</a></p>`}
      </section>

      <section class="card sect">
        <div class="sect-h"><h2>התלמידים במבחן הזה</h2><span class="muted">${rowsSorted.length ? 'כל שורה = תלמיד/ה, כל עמודה = שאלה' : ''}</span></div>
        ${rowsSorted.length ? `<p class="scroll-hint muted small">↔ הטבלה רחבה: גוררים אותה הצידה כדי לראות את כל השאלות.</p><div class="table-wrap">
          <table class="matrix">
            <thead><tr><th class="name">תלמיד/ה</th><th>ציון</th>${qs.map((q, n) => `<th title="${h(qWord(q, key?.answers?.[q.id]))}">${n + 1}</th>`).join('')}<th></th></tr></thead>
            <tbody>${rowsSorted.map(({ s, g, tries }) => `
              <tr class="${s.submitted ? '' : 'prog'}">
                <td class="name"><a href="#/t/student/${encodeURIComponent(s.uid)}"><span class="avatar sm">${initials(s.name)}</span>${bd(s.name)}</a>${s.submitted ? `<small>${when(s.submittedAt)}</small>` : '<small class="chip progress">באמצע</small>'}${triesLine({ s, tries })}${g.toCheck ? `<small class="chip tocheck">${g.toCheck} לבדיקה שלך</small>` : ''}</td>
                <td><span class="sc"><span class="meter sm"><i class="${pctClass(g.pct)}" style="width:${g.pct}%"></i></span><bdi dir="ltr">${g.score}/${g.total}</bdi></span></td>
                ${g.rows.map((r) => `<td><button class="cell ${r.final ? 'right' : r.status} ${r.overridden ? 'ov' : ''}" data-s="${h(s.id)}" data-q="${r.q.id}" ${r.status === 'blank' ? 'disabled' : ''} aria-label="${r.final ? 'נכון' : r.status}">${r.overridden ? (r.final ? '✓' : '✗') : sym[r.final ? 'right' : r.status]}</button></td>`).join('')}
                <td>${s.submitted && !s.retrying ? `<button class="btn ghost xs" data-reopen="${h(s.id)}" title="התשובות הקודמות נשמרות, והמבחן נפתח מההתחלה">ניסיון חוזר</button>` : ''}</td>
              </tr>`).join('')}</tbody>
          </table>
        </div>
        <p class="legend muted small"><span class="cell right">✓</span> נכון <span class="cell wrong">✗</span> טעות <span class="cell near">≈</span> כתיב קרוב <span class="cell latin">A</span> נכתב באותיות באנגלית. ≈ ו-A מחכים לבדיקה שלך (עד אז הם נספרים כטעות). לחיצה על משבצת מראה את התשובה, ושם אפשר לסמן אותה כנכונה או כטעות.</p>`
        : `<p class="muted">עוד אף תלמיד/ה לא התחיל/ה את המבחן הזה.${test.published ? '' : ' המבחן מוסתר: התלמידים יראו אותו רק אחרי שמדליקים את המתג למעלה.'}</p>`}
        ${rowsSorted.length && p.notStarted.length ? `<p class="small"><span class="muted">עוד לא התחילו:</span> ${p.notStarted.map((u) => bd(u.name)).join(', ')}</p>` : ''}
      </section>
    </div>`;

  $('#pub').addEventListener('change', async (e) => {
    const c = e.target;
    try {
      await S.saveTest({ ...test, published: c.checked }, key || { answers: {} });
      test.published = c.checked;
      c.nextElementSibling.nextElementSibling.textContent = c.checked ? 'גלוי לתלמידים' : 'מוסתר';
      toast(c.checked ? 'התלמידים רואים את המבחן' : 'המבחן הוסתר מהתלמידים');
    } catch (err) { c.checked = !c.checked; toast('לא נשמר: ' + err.message, 'bad'); }
  });
  $('#csv').addEventListener('click', () => {
    const head = ['תלמיד/ה', 'אימייל', 'מצב', 'הושלם', 'ציון', 'מתוך', 'כל הניסיונות', ...qs.map((q, n) => `שאלה ${n + 1}: ${clean(q.prompt)}`)];
    const rows = rowsSorted.filter((x) => !x.s.mock).map(({ s, g, tries }) => [s.name, s.email, s.submitted ? 'הושלם' : 'באמצע', s.submittedAt ? new Date(s.submittedAt).toLocaleString('he-IL') : '', g.score, g.total, tries.map((x) => x.pct + '%').join(' > '), ...g.rows.map((r) => (answered(r.given) ? `${r.final ? '✓' : '✗'} ${answerPlain(r.q, r.given)}` : ''))]);
    download(`${test.title} - תוצאות.csv`, '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv');
  });
  $$('[data-who]').forEach((b) => b.addEventListener('click', () => modal(`<h2>מי ענה ${bd(b.dataset.what)}</h2><p>${b.dataset.who.split(', ').map((n) => bd(n)).join('<br>')}</p>`, [{ label: 'סגירה', value: true, cls: 'primary' }])));
  $$('[data-reopen]').forEach((b) => b.addEventListener('click', () => giveRetry(b.dataset.reopen)));
  $$('.cell[data-s]').forEach((c) => c.addEventListener('click', async () => {
    const { s, g } = graded.find((x) => x.s.id === c.dataset.s);
    const r = g.rows.find((x) => x.q.id === c.dataset.q);
    const n = qs.indexOf(r.q) + 1;
    const v = await modal(`<h2>${bd(s.name)} · שאלה ${n}</h2>
      ${asWord(r.q) ? `<div class="word sm">${bd(clean(r.q.prompt))}</div>` : `<p class="sentence sm" dir="rtl">${h(clean(r.q.prompt))}</p>`}
      <div class="ans"><span class="lbl">תשובה</span> ${answerText(r.q, r.given)}</div>
      <div class="ans"><span class="lbl">התשובה הנכונה</span> ${correctText(r.q, r.key)}</div>
      <p class="muted small">${r.overridden ? `סימנת את זה כ${r.final ? 'נכון' : 'טעות'}.` : r.status === 'near' ? 'קרוב לכתיב הנכון. ההחלטה שלך.' : r.status === 'latin' ? 'נכתב באותיות באנגלית. ההחלטה שלך.' : r.status === 'check' ? 'למבחן אין כאן תשובה נכונה. ההחלטה שלך.' : 'נבדק אוטומטית.'}</p>`,
      [{ label: 'לסמן כטעות', value: false }, { label: 'לסמן כנכון', value: true, cls: 'primary' }, ...(r.overridden ? [{ label: 'חזרה לבדיקה אוטומטית', value: null }] : [])]);
    if (v === undefined) return;
    setMark(s.id, id, r, v);
  }));
}

async function giveRetry(subId) {
  if (!(await modal('<h2>לתת ניסיון חוזר?</h2><p>התשובות הקודמות נשמרות בהיסטוריה, והתלמיד/ה יוכל/תוכל לעשות את המבחן מההתחלה.</p>', [{ label: 'ביטול', value: false }, { label: 'ניסיון חוזר', value: true, cls: 'primary' }]))) return;
  try { await S.reopen(subId); toast('אפשר לעשות את המבחן מחדש'); } catch (e) { toast('לא נשמר: ' + e.message, 'bad'); }
  refresh();
}

// Every try of one student on one test, oldest first, each graded on its own.
function triesOf(raw, t, key, grade) {
  if (!raw) return [];
  const out = (raw.attempts || []).filter((x) => x.submittedAt).map((x) => ({ at: millis(x.submittedAt), g: gradeOf(t, key, x, grade, true) }));
  if (raw.submitted) out.push({ at: raw.submittedAt, g: gradeOf(t, key, raw, grade) });
  else if (Object.values(raw.answers || {}).some(answered)) out.push({ at: null, now: true, g: gradeOf(t, key, raw, grade) });
  // The try that counts for the grade is the last finished one. Only there can Dalya change a mark.
  const fin = out.filter((x) => !x.now).at(-1);
  if (fin) fin.counts = true;
  return out;
}

// ---- Dalya's own mark on one answer ----
// The rows shown on the current page, so a button only has to carry a short key.
const marks = new Map();
const markKey = (subId, r) => `${subId}|${r.q.id}`;
function markBtn(subId, testId, r) {
  if (!answered(r.given)) return '';
  marks.set(markKey(subId, r), { subId, testId, r });
  const btn = (to) => `<button class="btn xs mark-btn ${to === 'right' && r.toCheck ? 'primary' : ''}" data-mark="${to}" data-k="${h(markKey(subId, r))}">${to === 'auto' ? 'ביטול הסימון שלי' : to === 'wrong' ? 'לסמן כטעות' : 'לסמן כנכון'}</button>`;
  // Waiting for Dalya: both choices, side by side.
  if (r.toCheck) return btn('right') + ' ' + btn('wrong');
  const to = r.overridden ? 'auto' : r.final ? 'wrong' : 'right';
  return `<button class="btn xs mark-btn" data-mark="${to}" data-k="${h(markKey(subId, r))}">${to === 'auto' ? 'ביטול הסימון שלי' : to === 'wrong' ? 'לסמן כטעות' : 'לסמן כנכון'}</button>`;
}
const markText = (r) => {
  if (!answered(r.given)) return '<span class="muted small">לא ענה/תה</span>';
  const base = r.toCheck ? '<span class="mark-q">? לבדיקה שלך</span>' : r.final ? '<span class="mark-r">✓ נכון</span>' : '<span class="mark-w">✗ טעות</span>';
  return base + (r.overridden ? '<small class="by-me">סימון שלך</small>' : r.toCheck ? `<small class="near-hint">${r.status === 'latin' ? 'נכתב באותיות באנגלית' : r.status === 'near' ? 'כתיב קרוב לתשובה הנכונה' : 'אין במבחן תשובה נכונה לשאלה הזאת'}</small>` : '');
};
function bindMarks() {
  $$('[data-mark]').forEach((b) => b.addEventListener('click', () => {
    const m = marks.get(b.dataset.k);
    b.disabled = true;
    setMark(m.subId, m.testId, m.r, b.dataset.mark === 'auto' ? null : b.dataset.mark === 'right');
  }));
}
async function setMark(subId, testId, r, value) {
  try {
    await S.setOverride(subId, testId, r.q.id, value, value === null ? undefined : r.given);
    toast(value === null ? 'חזר לבדיקה האוטומטית' : value ? 'סומן כנכון. הציון התעדכן.' : 'סומן כטעות. הציון התעדכן.');
  } catch (e) { toast('לא נשמר: ' + e.message, 'bad'); }
  refresh();
}
// Draw the same page again after a change, without jumping back to the top.
async function refresh() {
  const y = window.scrollY;
  await route(true);
  window.scrollTo(0, y);
}

const qPlain = (q) => (q.type === 'mc' ? bd(clean(q.prompt)) : `<bdi dir="rtl" lang="he">${h(clean(q.prompt).replace(BLANK, '____'))}</bdi>`);
const answerPlain = (q, v) => (!answered(v) ? '' : q.type === 'mc' ? q.options?.[v] ?? '' : clean(v));
const correctPlain = (q, k) => (q.type === 'mc' ? (k?.correct != null ? q.options?.[k.correct] ?? '' : '') : k?.accept?.[0] || '');

// One try, answer by answer. With subId: each answer gets a button to change its mark.
function answersTable(g, subId, testId) {
  return `<div class="table-wrap"><table class="atable cards">
    <thead><tr><th>#</th><th>השאלה</th><th>מה ענה/תה</th><th>התשובה הנכונה</th><th>סימון</th>${subId ? '<th></th>' : ''}</tr></thead>
    <tbody>${g.rows.map((r, n) => {
      const st = !answered(r.given) ? 'blank' : r.final ? 'right' : 'wrong';
      return `<tr class="${st}"><td class="num muted" data-l="שאלה">${n + 1}</td>
        <td data-l="השאלה">${qPlain(r.q)}</td>
        <td data-l="מה ענה/תה"><b>${answerText(r.q, r.given)}</b></td>
        <td class="corr" data-l="התשובה הנכונה">${correctText(r.q, r.key)}</td>
        <td class="mk" data-l="סימון">${markText(r)}</td>
        ${subId ? `<td class="act">${markBtn(subId, testId, r)}</td>` : ''}</tr>`;
    }).join('')}</tbody></table></div>`;
}

const fullDate = (t) => (t ? new Date(t).toLocaleString('he-IL', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

// Everything about one student: details Dalya can change, and every answer of every try.
async function studentPage(uid) {
  const data = await loadAll();
  const a = analyze(data);
  marks.clear();
  const u = [...data.users, ...data.removed].find((x) => x.id === uid) || { id: uid, name: data.subs.find((s) => s.uid === uid)?.name || 'תלמיד/ה', email: '' };
  u.level ||= 'regular';
  const subOf = (p) => data.subs.find((s) => s.uid === uid && s.testId === p.t.id);
  const mine = a.perTest.map((p) => ({ p, sub: subOf(p), x: p.graded.find((x) => x.s.uid === uid), tries: triesOf(subOf(p), p.t, p.key, data.grades[subOf(p)?.id]) }))
    // The tests of the student's level, and any test of the other level she already answered.
    .filter((m) => levelOf(m.p.t) === u.level || m.sub);
  const pcts = mine.filter((m) => m.x?.s.submitted).map((m) => m.x.g.pct);
  const gotRight = mine.reduce((n, { x }) => n + (x ? x.g.rows.filter((r) => r.final).length : 0), 0);
  const answeredN = mine.reduce((n, { x }) => n + (x ? x.g.rows.filter((r) => answered(r.given)).length : 0), 0);
  const firstSeen = Math.min(...data.subs.filter((s) => s.uid === uid).flatMap((s) => [s.startedAt, ...(s.attempts || []).map((x) => millis(x.startedAt))]).filter(Boolean));
  const fact = (label, value, extra = '') => `<div class="fact"><span class="fl">${label}</span><span class="fv">${value}</span>${extra}</div>`;
  app.innerHTML = `<div class="page"><a href="#/" class="back">→ ראשי</a>
    <div class="greet row"><div class="row-l"><span class="avatar lg">${u.photo ? `<img src="${h(u.photo)}" alt="" referrerpolicy="no-referrer">` : initials(u.name)}</span><div><h1>${bd(u.name)}</h1><p class="muted"><bdi dir="ltr">${h(u.email)}</bdi></p></div></div></div>
    ${u.mock ? `<div class="note row mock-note"><span><b>🎒 זו תלמידה לדוגמה, לא תלמידה אמיתית.</b> ${u.id === ME.uid ? 'אלה התשובות שנתת בעצמך במצב תלמידה לדוגמה.' : 'אלה התשובות שמנהל/ת אחר/ת של האתר נתן/ה במצב תלמידה לדוגמה.'} אפשר לבדוק ולסמן אותן, ולתת ניסיון חוזר, בדיוק כמו לתלמידה אמיתית. הן לא נספרות בממוצעים ובסטטיסטיקה.</span>${u.id === ME.uid ? '<span class="row-l"><button class="btn sm" id="mock-in2">🎒 להמשיך כתלמידה לדוגמה</button><button class="btn sm" id="mock-reset2">🔄 איפוס: להתחיל מחדש</button></span>' : ''}</div>` : ''}
    ${u.hidden ? '<div class="note row"><span><b>התלמיד/ה הוסר/ה מהרשימה.</b> התשובות נשמרו, אבל לא נספרות בלוח ובסטטיסטיקה.</span><button class="btn sm primary" id="unhide">החזרה לרשימה</button></div>' : ''}

    ${u.mock ? '' : `<section class="card sect">
      <div class="sect-h"><h2>פרטים</h2></div>
      <div class="facts">
        ${fact('שם מלא', `<b>${bd(u.name)}</b>`, '<button class="btn sm" id="rename">שינוי השם</button>')}
        ${u.typedName && u.typedName !== u.name ? fact('השם שהתלמיד/ה כתב/ה', bd(u.typedName)) : ''}
        ${u.googleName && u.googleName !== u.name ? fact('השם בחשבון <bdi dir="ltr">Google</bdi>', bd(u.googleName)) : ''}
        ${u.email ? fact('רמה', `<b>${LEVELS[u.level]}</b> <span class="muted small">רואה רק את המבחנים של ה${LEVELS[u.level]}</span>`, `<button class="btn sm" id="setlevel">${u.level === 'easy' ? 'העברה לרמה הרגילה' : 'העברה לרמה הקלה'}</button>`) : ''}
        ${fact('אימייל', u.email ? `<a href="mailto:${h(u.email)}"><bdi dir="ltr">${h(u.email)}</bdi></a>` : '–')}
        ${fact('נכנס/ה לאתר לאחרונה', u.lastSeen ? `${fullDate(u.lastSeen)} <span class="muted">(${when(u.lastSeen)})</span>` : '–')}
        ${Number.isFinite(firstSeen) ? fact('התחיל/ה מבחן ראשון', fullDate(firstSeen)) : ''}
      </div>
      <label class="note-l"><span>הערה שלך על התלמיד/ה <span class="muted">(רק מי שמנהל את האתר רואה אותה)</span></span>
        <textarea id="note" rows="2" dir="auto" placeholder="למשל: צריכה חיזוק במילים של יחידה 2">${h(u.note || '')}</textarea></label>
      <div class="row-l"><button class="btn sm" id="savenote">שמירת ההערה</button></div>
    </section>`}

    <div class="kpis">
      <div class="kpi"><span>ממוצע</span><b><bdi dir="ltr">${pcts.length ? avgOf(pcts) + '%' : '–'}</bdi></b></div>
      <div class="kpi"><span>מבחנים שסיים/ה</span><b>${pcts.length}<small> מתוך ${mine.length}</small></b></div>
      <div class="kpi"><span>תשובות נכונות</span><b>${gotRight}<small> מתוך ${answeredN}</small></b></div>
    </div>

    ${mine.map(({ p, sub, x, tries }, ti) => {
      const open = Math.max(0, tries.findIndex((t) => t.counts));
      return `<section class="card sect">
      <div class="sect-h"><h2>${bd(p.t.title)} <span class="muted">${bd(p.t.subtitle || '')}</span>${lvlChip(p.t)}</h2>
        ${!x ? '<span class="chip">לא התחיל/ה</span>' : x.s.retrying ? `<span class="score big ${pctClass(x.g.pct)}"><bdi dir="ltr">${x.g.score}/${x.g.total} · ${x.g.pct}%</bdi></span>` : x.s.submitted ? `<span class="score big ${pctClass(x.g.pct)}"><bdi dir="ltr">${x.g.score}/${x.g.total} · ${x.g.pct}%</bdi></span>` : '<span class="chip progress">באמצע המבחן</span>'}</div>
      ${!tries.length ? '<p class="muted">עוד לא ענה/תה על אף שאלה במבחן הזה.</p>' : `
        ${tries.length > 1 ? `<p class="muted small">עשה/תה את המבחן ${tries.length} פעמים. הציון שנספר הוא של הניסיון האחרון שהסתיים. לחיצה על ניסיון מראה את התשובות שלו:</p>
          <div class="try-tabs" role="tablist">${tries.map((tr, i) => `<button class="${i === open ? 'on' : ''}" data-tt="${ti}" data-i="${i}">ניסיון ${i + 1} · ${tr.now ? 'באמצע עכשיו' : `<bdi dir="ltr">${tr.g.score}/${tr.g.total}</bdi>`}${tr.at ? ` <small>${when(tr.at)}</small>` : ''}</button>`).join('')}</div>` : tries[0].at ? `<p class="muted small">הוגש ${when(tries[0].at)}</p>` : ''}
        ${tries.map((tr, i) => `<div class="try" data-tp="${ti}" data-i="${i}" ${i === open ? '' : 'hidden'}>${answersTable(tr.g, tr.counts ? sub.id : null, p.t.id)}</div>`).join('')}
        ${sub?.submitted ? `<div class="row-l sect-foot"><button class="btn sm" data-reopen="${h(sub.id)}">לתת ניסיון חוזר</button><span class="muted small">המבחן נפתח לתלמיד/ה מההתחלה. התשובות של עכשיו נשמרות.</span></div>` : ''}`}
    </section>`;
    }).join('')}
    ${u.hidden || !u.email || u.mock ? '' : '<p class="danger-zone"><button class="btn ghost sm danger" id="hide">הסרת התלמיד/ה מהרשימה</button> <span class="muted small">למשל מי שנכנס/ה בטעות. שום דבר לא נמחק, ואפשר להחזיר.</span></p>'}
  </div>`;
  $$('.try-tabs button').forEach((b) => b.addEventListener('click', () => {
    $$(`.try-tabs button[data-tt="${b.dataset.tt}"]`).forEach((x) => x.classList.toggle('on', x === b));
    $$(`.try[data-tp="${b.dataset.tt}"]`).forEach((x) => (x.hidden = x.dataset.i !== b.dataset.i));
  }));
  bindMarks();
  $$('[data-reopen]').forEach((b) => b.addEventListener('click', () => giveRetry(b.dataset.reopen)));
  const save = async (patch, msg) => {
    try { await S.setConfig('students', { [uid]: patch }); toast(msg); return true; }
    catch (e) { toast('לא נשמר: ' + e.message, 'bad'); return false; }
  };
  $('#mock-in2')?.addEventListener('click', () => setStudentView(true));
  $('#mock-reset2')?.addEventListener('click', resetMock);
  $('#rename')?.addEventListener('click', async () => {
    const v = await askText('שינוי השם', u.name, 'השם הזה יופיע בלוח, בטבלאות ובקובצי האקסל.');
    if (!v || v === u.name) return;
    if (await save({ name: v }, 'השם נשמר')) refresh();
  });
  $('#setlevel')?.addEventListener('click', async (e) => {
    const to = u.level === 'easy' ? 'regular' : 'easy';
    e.currentTarget.disabled = true;
    try { await S.setLevel(u.email, to); toast(`עבר/ה ל${LEVELS[to]}. מהכניסה הבאה לאתר יופיעו המבחנים של הרמה הזאת.`); }
    catch (err) { toast('לא נשמר: ' + err.message, 'bad'); }
    refresh();
  });
  $('#savenote')?.addEventListener('click', () => save({ note: $('#note').value.trim() }, 'ההערה נשמרה'));
  $('#hide')?.addEventListener('click', async () => {
    if (!(await modal(`<h2>להסיר את ${bd(u.name)} מהרשימה?</h2><p>התלמיד/ה לא יופיע/תופיע בלוח ובסטטיסטיקה. שום דבר לא נמחק, ואפשר להחזיר מתי שרוצים מהעמוד הראשי.</p>`, [{ label: 'ביטול', value: false }, { label: 'הסרה מהרשימה', value: true, cls: 'danger' }]))) return;
    if (await save({ hidden: true }, 'הוסר/ה מהרשימה')) location.hash = '#/';
  });
  $('#unhide')?.addEventListener('click', async () => { if (await save({ hidden: false }, 'חזר/ה לרשימה')) refresh(); });
}

// ---------- every answer, in one table ----------
const ansFilter = { student: '', test: '', show: 'all' };

async function answersPage() {
  const data = await loadAll();
  const a = analyze(data);
  marks.clear();
  const all = [];
  for (const p of a.perTest) for (const x of p.graded) x.g.rows.forEach((r, n) => { if (answered(r.given)) all.push({ p, x, r, n }); });
  all.sort((x, y) => String(x.x.s.name).localeCompare(String(y.x.s.name), 'he') || a.perTest.indexOf(x.p) - a.perTest.indexOf(y.p) || x.n - y.n);
  const people = [...new Map(all.map((o) => [o.x.s.uid, o.x.s.name])).entries()];
  if (ansFilter.student && !people.some(([id]) => id === ansFilter.student)) ansFilter.student = '';
  if (ansFilter.test && !a.perTest.some((p) => p.t.id === ansFilter.test)) ansFilter.test = '';
  const rowsNow = () => all.filter((o) => (!ansFilter.student || o.x.s.uid === ansFilter.student) && (!ansFilter.test || o.p.t.id === ansFilter.test) && (ansFilter.show === 'all' || (ansFilter.show === 'look' ? o.r.toCheck : !o.r.final)));

  app.innerHTML = `<div class="page wide"><a href="#/" class="back">→ ראשי</a>
    <div class="greet"><h1>כל התשובות</h1><p class="muted">כל תשובה שכל תלמיד/ה נתן/ה, שורה אחרי שורה. כאן מופיע הניסיון שנספר לציון. ניסיונות קודמים נמצאים בעמוד של כל תלמיד/ה.</p></div>
    ${!all.length ? '<div class="card empty"><h3>עוד אין תשובות</h3><p class="muted">כשתלמידים יענו על מבחן, כל תשובה תופיע כאן.</p><a class="btn" href="#/">חזרה לראשי</a></div>' : `
    <div class="card filters">
      <label>איזה תלמיד/ה<select id="f-student"><option value="">כל התלמידים</option>${people.map(([id, n]) => `<option value="${h(id)}" ${id === ansFilter.student ? 'selected' : ''}>${h(n)}</option>`).join('')}</select></label>
      <label>איזה מבחן<select id="f-test"><option value="">כל המבחנים</option>${a.perTest.map((p) => `<option value="${h(p.t.id)}" ${p.t.id === ansFilter.test ? 'selected' : ''}>${h(tName(p.t))}</option>`).join('')}</select></label>
      <label>מה להראות<select id="f-show"><option value="all">את כל התשובות</option><option value="look" ${ansFilter.show === 'look' ? 'selected' : ''}>רק מה שמחכה לבדיקה שלך</option><option value="wrong" ${ansFilter.show === 'wrong' ? 'selected' : ''}>רק טעויות</option></select></label>
      <button class="btn" id="a-csv">הורדה לאקסל</button>
    </div>
    <p class="muted" id="a-count"></p>
    <div class="card table-wrap" id="a-table"></div>`}
  </div>`;
  if (!all.length) return;

  const draw = () => {
    const rows = rowsNow();
    marks.clear();
    $('#a-count').textContent = rows.length === all.length ? `${all.length} תשובות` : `מוצגות ${rows.length} תשובות מתוך ${all.length}`;
    $('#a-table').innerHTML = !rows.length ? '<p class="empty-row">אין תשובות שמתאימות לבחירה הזאת.</p>' : `<table class="atable cards">
      <thead><tr><th>תלמיד/ה</th><th>מבחן</th><th>#</th><th>השאלה</th><th>מה ענה/תה</th><th>התשובה הנכונה</th><th>סימון</th><th></th></tr></thead>
      <tbody>${rows.map(({ p, x, r, n }) => `<tr class="${r.final ? 'right' : r.toCheck ? 'look' : 'wrong'}">
        <td class="who" data-l="תלמיד/ה"><a href="#/t/student/${encodeURIComponent(x.s.uid)}">${bd(x.s.name)}</a></td>
        <td data-l="מבחן">${bd(p.t.title)}${lvlChip(p.t)}${x.s.submitted ? '' : ' <small class="chip progress">באמצע</small>'}</td>
        <td class="num muted" data-l="שאלה">${n + 1}</td>
        <td data-l="השאלה">${qPlain(r.q)}</td>
        <td data-l="מה ענה/תה"><b>${answerText(r.q, r.given)}</b></td>
        <td class="corr" data-l="התשובה הנכונה">${correctText(r.q, r.key)}</td>
        <td class="mk" data-l="סימון">${markText(r)}</td>
        <td class="act">${markBtn(x.s.id, p.t.id, r)}</td></tr>`).join('')}</tbody></table>`;
    bindMarks();
  };
  draw();
  for (const [sel, k] of [['#f-student', 'student'], ['#f-test', 'test'], ['#f-show', 'show']]) $(sel).addEventListener('change', (e) => { ansFilter[k] = e.target.value; draw(); });
  $('#a-csv').addEventListener('click', () => {
    const head = ['תלמיד/ה', 'אימייל', 'מבחן', 'שאלה', 'השאלה', 'מה ענה/תה', 'התשובה הנכונה', 'סימון'];
    const rows = rowsNow().map(({ p, x, r, n }) => [x.s.name, x.s.email, tName(p.t), n + 1, clean(r.q.prompt), answerPlain(r.q, r.given), correctPlain(r.q, r.key), r.toCheck ? 'לבדיקה' : r.final ? 'נכון' : 'טעות']);
    download(`כל התשובות ${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv');
  });
}

async function statsPage() {
  const data = await loadAll();
  const a = analyze(data);
  const users = data.users.filter((u) => !u.mock);
  const allScores = a.perTest.flatMap((p) => p.scores);
  const hardWords = a.perTest.flatMap((p) => p.qs.filter((q) => q.n >= 1).map((q) => ({ ...q, t: p.t }))).sort((x, y) => x.pct - y.pct).slice(0, 8);
  app.innerHTML = `<div class="page"><a href="#/" class="back">→ ראשי</a>
    <div class="greet"><h1>סטטיסטיקה של הכיתה</h1><p class="muted">איך כל הכיתה עשתה, בכל מבחן ובכל שאלה.</p></div>
    <div class="kpis">
      <div class="kpi"><span>ממוצע הכיתה</span><b><bdi dir="ltr">${allScores.length ? avgOf(allScores) + '%' : '–'}</bdi></b></div>
      <div class="kpi"><span>מבחנים שהושלמו</span><b>${allScores.length}</b></div>
      <div class="kpi"><span>באמצע מבחן</span><b>${a.perTest.reduce((x, p) => x + p.inProgress, 0)}</b></div>
      <div class="kpi"><span>תלמידים</span><b>${users.length}</b></div>
    </div>
    ${insightBox(insightsFor(a, users))}
    <section class="card sect"><div class="sect-h"><h2>מילים לחזרה</h2><span class="muted">המילים שהכי פחות הצליחו בהן, מכל המבחנים</span></div>
      ${hardWords.length ? barList(hardWords.map((q) => ({ label: bd(q.word), pct: q.pct, tone: tone(q.pct), note: `${q.right}/${q.n}` }))) : '<p class="muted">יופיע אחרי שתלמידים יענו.</p>'}</section>
    ${a.perTest.map((p) => `<section class="card sect">
      <div class="sect-h"><h2>${bd(p.t.title)} <span class="muted">${bd(p.t.subtitle || '')}</span>${lvlChip(p.t)}</h2><a class="btn sm" href="#/t/board/${encodeURIComponent(p.t.id)}">לכל הפרטים של המבחן ←</a></div>
      <p class="muted">${p.done.length}${p.pool.length ? ` מתוך ${p.pool.length}` : ''} סיימו${p.avg != null ? ` · ממוצע <b><bdi dir="ltr">${p.avg}%</bdi></b> · חציון <bdi dir="ltr">${p.median}%</bdi>` : ''}${p.t.published ? '' : ' · <span class="chip new">מוסתר מהתלמידים</span>'}</p>
      ${p.qs.some((q) => q.n) ? `<div class="table-wrap"><table class="atable classq cards">
        <thead><tr><th>#</th><th>השאלה</th><th>התשובה הנכונה</th><th>כמה צדקו</th><th>מי טעה</th></tr></thead>
        <tbody>${p.qs.map((q) => {
          const wrong = q.rows.filter((x) => !x.r.final).map((x) => x.s.name);
          return `<tr><td class="num muted" data-l="שאלה">${q.i + 1}</td><td data-l="השאלה">${qPlain(q.q)}</td><td data-l="התשובה הנכונה">${correctText(q.q, q.key)}</td>
          <td class="qbar" data-l="כמה צדקו"><span class="bt"><i class="${tone(q.pct)}" style="width:${q.pct ?? 0}%"></i></span><b><bdi dir="ltr">${q.pct == null ? '–' : q.pct + '%'}</bdi></b> <small class="muted">${q.right}/${q.n}</small></td>
          <td class="who-wrong" data-l="מי טעה">${wrong.length ? wrong.map((n) => `<span class="tag w">${bd(n)}</span>`).join('') : '<span class="muted small">אף אחד</span>'}</td></tr>`;
        }).join('')}</tbody></table></div>
        ${p.scores.length > 1 ? `<h3 class="sub-h">איך הציונים מתפזרים</h3><div class="spread-box">${spread(p.scores)}</div><p class="muted small center-t">כל עמודה = טווח ציונים (באחוזים). המספר מעליה = כמה תלמידים.</p>` : ''}` : '<p class="muted">עוד אף אחד לא ענה על המבחן הזה.</p>'}
    </section>`).join('')}
  </div>`;
}

// ---------- editor ----------
// pick = a choice question whose text is a sentence with a gap; the options are the words to choose from.
function blankQuestion(type) {
  if (type === 'pick') return { id: 'q' + uid8(), type: 'mc', prompt: '______', options: ['', '', ''] };
  return type === 'mc' ? { id: 'q' + uid8(), type: 'mc', prompt: '', options: ['', '', '', ''] } : { id: 'q' + uid8(), type: 'fill', prompt: '' };
}

let pendingImport = null;

async function editor(id) {
  const isNew = id === 'new';
  let test, key;
  if (isNew && pendingImport) { ({ test, key } = pendingImport); pendingImport = null; }
  else if (isNew) {
    test = { id: '', title: '', subtitle: '', instructions: 'שאלות בחירה: בחרו את התרגום הנכון.\nשאלות השלמה: כתבו את המילה החסרה בעברית.', published: false, questions: [blankQuestion('mc')] };
    key = { answers: {} };
  } else {
    [test, key] = await Promise.all([S.getTest(id), S.getKey(id)]);
    if (!test) throw new Error('המבחן לא נמצא.');
    key ||= { answers: {} };
  }
  key.answers ||= {};
  const tests = await S.listTests();
  const missingKey = (q) => { const k = key.answers[q.id] || {}; return q.type === 'mc' ? k.correct == null : !(k.accept || []).length; };

  const draw = () => {
    app.innerHTML = `
      <div class="page narrow editor">
        <a href="${isNew ? '#/' : `#/t/board/${encodeURIComponent(test.id)}`}" class="back">→ ${isNew ? 'ראשי' : 'חזרה למבחן, בלי לשמור'}</a>
        <div class="greet row"><h1>${isNew ? (test._assistant ? 'המבחן שהעוזר הכין' : test._imported ? 'בדיקת המבחן המיובא' : 'מבחן חדש') : 'עריכת מבחן'}</h1>
          <div class="actions"><button class="btn primary" id="save">שמירה</button></div></div>
        ${test._assistant ? `<div class="note"><b>העוזר הכין את המבחן הזה.</b> הוא עוד לא נשמר: עוברים עליו, מתקנים מה שצריך, ולוחצים שמירה. הוא יישמר מוסתר, עד שמדליקים את המתג שלו.${test._missing ? ` <b>${test._missing === 1 ? 'לשאלה אחת' : `ל-${test._missing} שאלות`} אין עדיין תשובה נכונה</b> (מסומנות בכתום).` : ''}</div>` : ''}
        ${test._imported ? `<div class="note">יובא מ-<bdi dir="ltr">Google Forms</bdi>. ${test._missing ? `<b>${test._missing === 1 ? 'לשאלה אחת' : `ל-${test._missing} שאלות`} אין עדיין תשובה נכונה</b> (מסומנות בכתום). הגדירו ושמרו.` : 'כל התשובות הנכונות עברו.'} אפשר להוסיף הסבר קצר לכל שאלה (לשימושך; התלמידים לא רואים נכון או טעות).</div>` : ''}
        <div class="card form">
          <label>שם המבחן<input id="t-title" dir="auto" value="${h(test.title)}" placeholder="Mini Assessment 4"></label>
          <label>כותרת משנה<input id="t-sub" dir="auto" value="${h(test.subtitle || '')}" placeholder="Units 10-12"></label>
          <label>לאיזו רמה המבחן שייך<select id="t-level"><option value="regular">רמה רגילה</option><option value="easy" ${levelOf(test) === 'easy' ? 'selected' : ''}>רמה קלה</option></select><span class="muted small">תלמידים ברמה הקלה רואים רק מבחנים של הרמה הקלה. כל השאר רואים רק מבחנים של הרמה הרגילה.</span></label>
          <label>הוראות לתלמידים<textarea id="t-ins" dir="rtl" rows="2" placeholder="לא חובה">${h(test.instructions || '')}</textarea></label>
          <label>הוראות באנגלית (מופיעות רק בלחיצה על הכפתור)<textarea id="t-ins-en" dir="ltr" rows="2" placeholder="Questions 1-6: choose the correct translation.">${h(test.instructionsEn || '')}</textarea></label>
          <label class="switch"><input type="checkbox" id="t-pub" ${test.published ? 'checked' : ''}><i></i>פורסם (התלמידים רואים אותו)</label>
        </div>
        <div id="eqs">${test.questions.map((q, n) => {
          const k = key.answers[q.id] || {};
          return `<div class="card eq ${missingKey(q) ? 'missing' : ''}" data-i="${n}">
            <div class="eq-head"><span class="qnum">${n + 1}</span>
              <select data-f="type"><option value="mc" ${asWord(q) ? 'selected' : ''}>בחירה מרובה (תרגום)</option><option value="pick" ${isPick(q) ? 'selected' : ''}>בחירת המילה החסרה במשפט</option><option value="fill" ${q.type === 'fill' ? 'selected' : ''}>כתיבת המילה החסרה</option></select>
              <span class="grow"></span>
              <button class="btn ghost xs" data-act="up" ${n ? '' : 'disabled'} title="למעלה">↑</button><button class="btn ghost xs" data-act="down" ${n < test.questions.length - 1 ? '' : 'disabled'} title="למטה">↓</button><button class="btn ghost xs danger" data-act="del">מחיקה</button>
            </div>
            ${q.type === 'mc' ? `
              ${isPick(q) ? `<label>משפט (______ במקום המילה החסרה). התלמידים בוחרים את המילה מתוך האפשרויות<input data-f="prompt" dir="rtl" value="${h(clean(q.prompt))}" placeholder="אנחנו נפגשים פעם בשבוע. זו ה______."></label>` : `<label>מילה או שאלה<input data-f="prompt" dir="auto" value="${h(clean(q.prompt))}" placeholder="מרחב בטוח"></label>`}
              <div class="eopts">${(q.options || []).map((o, oi) => `<div class="eopt"><input type="radio" name="c${n}" data-f="correct" value="${oi}" ${k.correct != null && Number(k.correct) === oi ? 'checked' : ''} title="התשובה הנכונה"><input data-f="opt" data-oi="${oi}" dir="auto" value="${h(o)}" placeholder="אפשרות ${LETTERS[oi]}"><button class="btn ghost xs" data-act="delopt" data-oi="${oi}" title="מחיקת אפשרות">×</button></div>`).join('')}
                <div class="row-l"><button class="btn ghost xs" data-act="addopt">+ אפשרות</button><span class="muted small">העיגול המסומן = התשובה הנכונה.</span></div></div>` : `
              <label>משפט (______ במקום המילה החסרה)<input data-f="prompt" dir="rtl" value="${h(clean(q.prompt))}" placeholder="המפגשים מתקיימים פעם בשבוע. זו ה______ של הטיפול."></label>
              <label>תשובות שמתקבלות (מופרדות בפסיק)<input data-f="accept" dir="rtl" value="${h((k.accept || []).join(', '))}" placeholder="תדירות"></label>`}
            ${q.type === 'fill' || isPick(q) ? `<label>המשפט באנגלית (לא חובה. מופיע לפני התשובה, רק אם התלמיד/ה לוחץ/ת על כפתור העזרה)<input data-f="promptEn" dir="ltr" value="${h(q.promptEn || '')}" placeholder="We meet once a week. This is the ______."></label>` : ''}
            <label>הסבר (לשימושך. התלמידים לא רואים אותו)<textarea data-f="explain" dir="rtl" rows="2" placeholder="תדירות = frequency: כמה פעמים נפגשים.">${h(k.explain || '')}</textarea></label>
            <label>הסבר באנגלית (לשימושך)<textarea data-f="explainEn" dir="ltr" rows="2" placeholder="The answer is תדירות = frequency: how often you meet.">${h(k.explainEn || '')}</textarea></label>
          </div>`;
        }).join('')}</div>
        <div class="add-row"><button class="btn" data-add="mc">+ בחירה מרובה (תרגום)</button><button class="btn" data-add="pick">+ בחירת המילה החסרה</button><button class="btn" data-add="fill">+ כתיבת המילה החסרה</button></div>
        <div class="save-row"><button class="btn primary big" id="save2">שמירה</button><span class="muted small">שום שינוי לא נשמר עד שלוחצים שמירה.</span></div>
        ${!isNew ? `<div class="danger-zone">
          <p><button class="btn sm" id="dup">שכפול המבחן</button> <span class="muted small">יוצר עותק מוסתר של המבחן. אפשר לשנות אותו בלי לגעת במקורי.</span></p>
          <p><button class="btn ghost sm danger" id="archive">הסרת המבחן</button> <span class="muted small">מסתיר אותו מכולם. התוצאות נשמרות, ואפשר להחזיר אותו מהעמוד הראשי.</span></p></div>` : ''}
      </div>`;
    bind();
  };

  const sync = () => {
    test.title = $('#t-title').value.trim();
    test.subtitle = $('#t-sub').value.trim();
    test.instructions = $('#t-ins').value.trim();
    test.instructionsEn = $('#t-ins-en').value.trim();
    test.published = $('#t-pub').checked;
    if ($('#t-level').value === 'easy') test.level = 'easy'; else delete test.level;
    $$('.eq').forEach((el) => {
      const q = test.questions[+el.dataset.i];
      const k = (key.answers[q.id] ||= {});
      q.prompt = $('[data-f="prompt"]', el).value.trim();
      k.explain = $('[data-f="explain"]', el).value.trim();
      k.explainEn = $('[data-f="explainEn"]', el).value.trim();
      const pe = $('[data-f="promptEn"]', el);
      if (pe) { if (pe.value.trim()) q.promptEn = pe.value.trim(); else delete q.promptEn; }
      if (q.type === 'mc') {
        q.options = $$('[data-f="opt"]', el).map((x) => x.value.trim());
        const c = $('[data-f="correct"]:checked', el);
        k.correct = c ? +c.value : null;
        delete k.accept;
      } else {
        k.accept = $('[data-f="accept"]', el).value.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
        delete k.correct;
      }
    });
  };

  const bind = () => {
    $$('.eq select[data-f="type"]').forEach((s) => s.addEventListener('change', () => {
      sync();
      const n = +s.closest('.eq').dataset.i;
      const old = test.questions[n];
      const was = key.answers[old.id] || {};
      const next = { ...blankQuestion(s.value), id: old.id, prompt: old.prompt };
      const k = { explain: was.explain || '', explainEn: was.explainEn || '' };
      if (old.promptEn) next.promptEn = old.promptEn;
      if (s.value === 'pick') {
        // The sentence keeps its gap; the word that was the right answer becomes the first option, already marked.
        if (!BLANK.test(next.prompt)) next.prompt = `${next.prompt} ______`.trim();
        const word = old.type === 'fill' ? was.accept?.[0] : '';
        if (word) { next.options[0] = word; k.correct = 0; }
      } else if (s.value === 'fill' && isPick(old) && was.correct != null && old.options?.[was.correct]) {
        k.accept = [old.options[was.correct]];
      } else if (s.value === 'mc') next.prompt = next.prompt.replace(BLANK, '').replace(/\s+/g, ' ').trim();
      test.questions[n] = next;
      key.answers[old.id] = k;
      draw();
    }));
    $$('[data-act]').forEach((b) => b.addEventListener('click', () => {
      sync();
      const n = +b.closest('.eq').dataset.i;
      const qs = test.questions;
      const act = b.dataset.act;
      if (act === 'up') [qs[n - 1], qs[n]] = [qs[n], qs[n - 1]];
      if (act === 'down') [qs[n + 1], qs[n]] = [qs[n], qs[n + 1]];
      if (act === 'del') qs.splice(n, 1);
      if (act === 'addopt') qs[n].options.push('');
      if (act === 'delopt') {
        const oi = +b.dataset.oi;
        qs[n].options.splice(oi, 1);
        const k = key.answers[qs[n].id];
        if (k.correct === oi) k.correct = null; else if (k.correct > oi) k.correct--;
      }
      draw();
    }));
    $$('[data-add]').forEach((b) => b.addEventListener('click', () => { sync(); test.questions.push(blankQuestion(b.dataset.add)); draw(); $$('.eq').pop()?.scrollIntoView({ behavior: 'smooth' }); }));
    $('#archive')?.addEventListener('click', async () => {
      if (!(await modal('<h2>להסיר את המבחן?</h2><p>התלמידים לא יראו אותו יותר. כל התוצאות נשמרות ואפשר להחזיר אותו.</p>', [{ label: 'ביטול', value: false }, { label: 'הסרה', value: true, cls: 'danger' }]))) return;
      await S.deleteTest(test.id); toast('המבחן הוסר'); location.hash = '#/';
    });
    $('#dup')?.addEventListener('click', async () => {
      sync();
      let slug = `${test.id}-copy`, n = 2;
      while (tests.some((t) => t.id === slug)) slug = `${test.id}-copy-${n++}`;
      const { _imported, _missing, _assistant, ...rest } = test;
      const copy = { ...structuredClone(rest), id: slug, title: `${test.title} (עותק)`, published: false, archived: false, order: Math.max(0, ...tests.map((t) => t.order || 0)) + 1, createdAt: Date.now() };
      $('#dup').disabled = true;
      try { await S.saveTest(copy, structuredClone(key)); toast('נוצר עותק. עכשיו עורכים את העותק.'); location.hash = `#/t/edit/${encodeURIComponent(slug)}`; }
      catch (e) { toast('השכפול נכשל: ' + e.message, 'bad'); $('#dup').disabled = false; }
    });
    $('#save2').addEventListener('click', () => $('#save').click());
    $('#save').addEventListener('click', async () => {
      sync();
      if (!test.title) return toast('חסר שם למבחן', 'bad');
      if (!test.questions.length) return toast('צריך לפחות שאלה אחת', 'bad');
      const empty = test.questions.findIndex((q) => !q.prompt);
      if (empty >= 0) return toast(`שאלה ${empty + 1} ריקה`, 'bad');
      const noKey = test.questions.filter(missingKey).length;
      if (noKey && !(await modal(`<h2>${noKey === 1 ? 'לשאלה אחת' : `ל-${noKey} שאלות`} אין תשובה נכונה</h2><p>בלי תשובה נכונה האתר לא יכול לבדוק אותן. לשמור בכל זאת?</p>`, [{ label: 'חזרה', value: false }, { label: 'לשמור בכל זאת', value: true, cls: 'primary' }]))) return;
      if (isNew) {
        const base = test.title.toLowerCase().replace(/[^a-z0-9֐-׿]+/g, '-').replace(/^-|-$/g, '') || 'test';
        let slug = base, n = 2;
        while (tests.some((t) => t.id === slug)) slug = `${base}-${n++}`;
        test.id = slug;
        test.order = Math.max(0, ...tests.map((t) => t.order || 0)) + 1;
        test.createdAt = Date.now();
      }
      const { _imported, _missing, _assistant, ...out } = test;
      for (const k of Object.keys(key.answers)) if (!test.questions.some((q) => q.id === k)) delete key.answers[k];
      $('#save').disabled = true;
      try { await S.saveTest(out, key); toast('נשמר'); location.hash = `#/t/board/${encodeURIComponent(test.id)}`; }
      catch (e) { toast('השמירה נכשלה: ' + e.message, 'bad'); $('#save').disabled = false; }
    });
  };
  draw();
}

// ---------- Google Forms import ----------
function formToTest(form) {
  const questions = [];
  const answers = {};
  let missing = 0;
  for (const it of form.items || []) {
    const q = it.questionItem?.question;
    if (!q) continue;
    const title = clean(it.title || '').replace(/^\s*\d+\s*[.)]\s*/, '');
    if (q.textQuestion && /full name|^name$|שם/i.test(title) && !q.grading) continue;
    const id = 'q' + uid8();
    const correct = (q.grading?.correctAnswers?.answers || []).map((a) => clean(a.value));
    const fb = q.grading?.generalFeedback?.text || q.grading?.whenWrong?.text || q.grading?.whenRight?.text || '';
    if (q.choiceQuestion) {
      const options = (q.choiceQuestion.options || []).filter((o) => !o.isOther).map((o) => clean(o.value));
      const ci = options.findIndex((o) => correct.includes(o));
      questions.push({ id, type: 'mc', prompt: title, options });
      answers[id] = { correct: ci >= 0 ? ci : null, explain: clean(fb) };
      if (ci < 0) missing++;
    } else if (q.textQuestion) {
      questions.push({ id, type: 'fill', prompt: title });
      answers[id] = { accept: correct, explain: clean(fb) };
      if (!correct.length) missing++;
    }
  }
  const t = clean(form.info?.title || form.info?.documentTitle || 'מבחן מיובא');
  const m = t.match(/^(.*?)\s*[·|:\-–]\s*(.+)$/);
  return {
    test: { id: '', title: m ? m[1] : t, subtitle: m ? m[2] : '', instructions: clean(form.info?.description || ''), published: false, questions, _imported: true, _missing: missing },
    key: { answers },
  };
}

async function importPage() {
  app.innerHTML = `
    <div class="page narrow">
      <a href="#/" class="back">→ ראשי</a>
      <div class="greet"><h1>הוספת מבחן</h1><p class="muted">הופכים טופס <bdi dir="ltr">Google</bdi> למבחן באתר, או בונים מבחן כאן.</p></div>
      <div class="card form">
        <h3>מטופס <bdi dir="ltr">Google</bdi></h3>
        <ol class="steps"><li>פותחים את הטופס ב-<bdi dir="ltr">Google Forms</bdi> (מסך העריכה).</li><li>מעתיקים את הכתובת משורת הכתובת של הדפדפן.</li><li>מדביקים כאן ולוחצים ייבוא.</li></ol>
        <label>קישור לטופס<input id="flink" dir="ltr" placeholder="https://docs.google.com/forms/d/…/edit"></label>
        <div class="row-l"><button class="btn primary" id="go">ייבוא</button><span class="muted small">אם הטופס מוגדר כבוחן עם מפתח תשובות, התשובות הנכונות עוברות איתו. בפעם הראשונה <bdi dir="ltr">Google</bdi> יבקש אישור לקרוא את הטפסים.</span></div>
      </div>
      <div class="card form"><h3>מבחן חדש</h3><p class="muted">כותבים את השאלות כאן: בחירה מרובה או השלמת מילה חסרה.</p><a class="btn" href="#/t/edit/new">מבחן ריק חדש</a></div>
    </div>`;
  $('#go').addEventListener('click', async () => {
    const link = $('#flink').value.trim();
    const m = link.match(/\/forms\/d\/(e\/)?([\w-]{20,})/);
    if (!m) return toast('זה לא נראה כמו קישור לטופס Google', 'bad');
    if (m[1]) return modal('<h2>צריך את קישור העריכה</h2><p>זה הקישור שהתלמידים ממלאים. פתחו את הטופס במצב עריכה והעתיקו את הכתובת משם. היא נגמרת ב-<bdi dir="ltr"><b>/edit</b></bdi>.</p>');
    const b = $('#go');
    b.disabled = true;
    b.textContent = 'מייבא…';
    try {
      const form = await S.fetchGoogleForm(m[2]);
      pendingImport = formToTest(form);
      if (!pendingImport.test.questions.length) throw new Error('לא נמצאו שאלות בטופס.');
      location.hash = '#/t/edit/new';
    } catch (e) {
      toast(e.message, 'bad');
      b.disabled = false;
      b.textContent = 'ייבוא';
    }
  });
}

// ---------- chat with the site assistant ----------
// The assistant writes plain text. Show it safely: each line on its own, **bold** kept.
const rich = (t) => String(t || '').split('\n').map((l) => (l.trim() ? `<p dir="auto">${h(l).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>` : '<p class="gap-p"></p>')).join('');

// A test the assistant prepared travels inside its message. Turn it into the shape the editor works with.
function draftToImport(raw) {
  const d = JSON.parse(raw);
  const answers = {};
  let missing = 0;
  const questions = (d.test?.questions || []).map((q) => {
    const id = 'q' + uid8();
    const k = d.key?.answers?.[q.id] || {};
    const type = q.type === 'fill' ? 'fill' : 'mc';
    if (type === 'mc') {
      const options = (q.options || []).map(String);
      const correct = Number.isInteger(k.correct) && k.correct >= 0 && k.correct < options.length ? k.correct : null;
      if (correct == null) missing++;
      answers[id] = { correct, explain: String(k.explain || ''), explainEn: String(k.explainEn || '') };
      return { id, type, prompt: String(q.prompt || ''), options, ...(q.promptEn ? { promptEn: String(q.promptEn) } : {}) };
    }
    const accept = (k.accept || []).map(String).filter(Boolean);
    if (!accept.length) missing++;
    answers[id] = { accept, explain: String(k.explain || ''), explainEn: String(k.explainEn || '') };
    return { id, type, prompt: String(q.prompt || ''), ...(q.promptEn ? { promptEn: String(q.promptEn) } : {}) };
  });
  if (!questions.length) throw new Error('אין שאלות במבחן שהעוזר הכין.');
  return {
    test: { id: '', title: String(d.test.title || ''), subtitle: String(d.test.subtitle || ''), instructions: String(d.test.instructions || ''), instructionsEn: String(d.test.instructionsEn || ''), ...(d.test.level === 'easy' ? { level: 'easy' } : {}), published: false, questions, _assistant: true, _missing: missing },
    key: { answers },
  };
}

// Loads the site again with its newest files (after the assistant changed something, the device may still hold the old ones).
async function freshReload(btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'טוען…'; }
  const mine = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(location.origin));
  await Promise.allSettled([...new Set([location.pathname, ...mine])].map((u) => fetch(u, { cache: 'reload' })));
  location.reload();
}

function helpPage() {
  const examples = ['איך מוסיפים מבחן חדש?', 'איך אני רואה מה כל תלמיד ענה?', 'תכין לי מבחן חדש מהמילים האלה: ', 'הייתי רוצה לשנות באתר את הדבר הבא: '];
  app.innerHTML = `<div class="page narrow chat-page">
    <a href="#/" class="back">→ ראשי</a>
    <div class="greet"><h1>לדבר עם העוזר</h1><p class="en muted" dir="ltr" lang="en">Talk to the site assistant</p>
      <p class="muted">כאן כותבים כל שאלה או בקשה על האתר, בעברית או באנגלית: איך עושים משהו, מה לא ברור, או מה היית רוצה שיהיה אחרת. העוזר עונה כאן, בדרך כלל תוך דקה או שתיים, בכל שעה. הוא יכול גם להכין מבחן חדש, וגם לשנות דברים באתר עצמו.</p></div>
    <div class="card chat">
      <div id="chat-list" class="chat-list" aria-live="polite"><p class="muted center-t">טוען את השיחה…</p></div>
      <div id="chat-busy" class="chat-busy" hidden></div>
      <form id="chat-form" class="chat-form">
        <label for="chat-text">ההודעה שלך <span class="muted" dir="ltr" lang="en">· Your message</span></label>
        <textarea id="chat-text" rows="3" dir="auto" maxlength="5000" placeholder="כותבים כאן…"></textarea>
        <div class="row-l"><button class="btn primary big" id="chat-send">שליחה · Send</button><span class="muted small" id="chat-hint"></span></div>
      </form>
      <div class="chat-ex"><span class="muted small">אפשר להתחיל מאחת מאלה:</span>${examples.map((e) => `<button type="button" class="tag plain" data-ex="${h(e)}">${h(e.trim().replace(/:$/, '…'))}</button>`).join('')}</div>
    </div>
    <p class="muted small">השיחה נשמרת כאן, ואפשר לחזור אליה מתי שרוצים. רק ${OWNERS.length === 2 ? 'דליה ואריאל רואים' : 'מנהלי האתר רואים'} אותה. כשהעוזר משנה משהו באתר, הוא בודק קודם שהכול עובד, ואריאל מקבל על זה הודעה.</p>
  </div>`;
  const list = $('#chat-list'), busy = $('#chat-busy'), box = $('#chat-text');
  let msgs = [];
  const draw = (all, err) => {
    if (err || !all) { list.innerHTML = `<p class="muted center-t">השיחה לא נטענה. ${h(err?.message || '')}</p>`; return; }
    msgs = all;
    list.innerHTML = all.length ? all.map((m) => `<div class="msg ${m.from === 'assistant' ? 'bot' : 'me'}">
        <div class="msg-who">${m.from === 'assistant' ? '🤖 העוזר' : bd(first(m.name || m.by))} <small>${when(m.at)}</small></div>
        <div class="msg-text">${rich(m.text)}</div>
        ${m.draft ? `<button class="btn primary sm" data-draft="${h(m.id)}">לפתוח את המבחן שהעוזר הכין, לבדוק ולשמור ←</button>` : ''}
        ${m.published ? '<div class="msg-note">✓ השינוי כבר באתר. כדי לראות אותו צריך לטעון את האתר מחדש. <button type="button" class="btn xs" data-reload>לטעון מחדש עכשיו</button></div>' : ''}
      </div>`).join('') : '<p class="muted center-t">עוד אין הודעות. כותבים למטה, והעוזר עונה כאן.</p>';
    // Still waiting for an answer to the last thing an admin wrote?
    const last = all.at(-1);
    const waiting = last && last.from !== 'assistant' && (last.status === 'new' || last.status === 'working');
    busy.hidden = !waiting;
    if (waiting) {
      const late = last.status === 'new' && Date.now() - (last.at || Date.now()) > 150000;
      busy.innerHTML = late ? 'העוזר עוד לא התפנה. ההודעה שמורה, והוא יענה כאן ברגע שיוכל. אפשר לסגור את העמוד ולחזור אחר כך.'
        : `<span class="dots3"><i></i><i></i><i></i></span> ${last.status === 'working' ? 'העוזר עובד על זה. זה יכול לקחת דקה או שתיים, ואם הוא משנה משהו באתר, קצת יותר.' : 'ההודעה נשלחה. העוזר קורא אותה…'} אפשר להישאר כאן או לחזור אחר כך: התשובה תחכה.`;
    }
    list.scrollTop = list.scrollHeight;
  };
  stopChat = S.watchChat(draw);
  list.addEventListener('click', (e) => {
    if (e.target.closest('[data-reload]')) return freshReload(e.target.closest('[data-reload]'));
    const b = e.target.closest('[data-draft]');
    if (!b) return;
    try { pendingImport = draftToImport(msgs.find((m) => m.id === b.dataset.draft).draft); location.hash = '#/t/edit/new'; }
    catch (err) { toast('המבחן לא נפתח: ' + err.message, 'bad'); }
  });
  $$('[data-ex]').forEach((b) => b.addEventListener('click', () => { box.value = b.dataset.ex; box.focus(); box.setSelectionRange(box.value.length, box.value.length); }));
  $('#chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = box.value.trim();
    if (!text) { box.classList.add('shake'); setTimeout(() => box.classList.remove('shake'), 500); return; }
    const btn = $('#chat-send');
    btn.disabled = true;
    try { await S.sendChat(text); box.value = ''; }
    catch (err) { toast('ההודעה לא נשלחה: ' + err.message, 'bad'); }
    btn.disabled = false;
  });
}

// ---------- settings & backup ----------
async function settingsPage() {
  app.innerHTML = `
    <div class="page narrow">
      <div class="greet"><h1>הגדרות וגיבוי</h1></div>
      <div class="card form"><h3>קישור לאתר בשביל התלמידים</h3><div class="row-l"><input readonly id="link" dir="ltr" value="${h(location.origin + location.pathname)}"><button class="btn" id="copy">העתקה</button></div></div>
      <div class="card form">
        <h3>גיבוי</h3>
        <p class="muted small">כל תשובה נשמרת ברגע שהתלמיד/ה עונה. בנוסף, כל לילה נשמר עותק מלא אוטומטית. אפשר גם להוריד עותק בכל רגע:</p>
        <div class="row-l"><button class="btn" id="bjson">הורדת גיבוי מלא</button><button class="btn" id="bcsv">הורדת כל התוצאות (אקסל)</button></div>
      </div>
      <div class="card form">
        <h3>מי רואה את לוח הניהול</h3>
        <p class="muted small">רק שני החשבונות האלה רואים את לוח הניהול ואת התשובות של כולם. כל מי שנכנס/ת עם חשבון אחר הוא תלמיד/ה, ורואה רק את המבחנים ואת התשובות של עצמו/ה.</p>
        <div class="list">${OWNERS.map((e) => `<div class="li"><bdi class="grow" dir="ltr">${h(e)}</bdi><span class="chip soft">${ADMIN_ROLES[e] || 'ניהול'}</span></div>`).join('')}</div>
      </div>
    </div>`;
  $('#copy').addEventListener('click', () => { navigator.clipboard.writeText($('#link').value); toast('הקישור הועתק'); });
  $('#bjson').addEventListener('click', async () => {
    const all = await S.exportAll();
    download(`ulpan-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(all, null, 1));
  });
  $('#bcsv').addEventListener('click', async () => {
    const { tests, subs, grades, keys } = await loadAll();
    const head = ['מבחן', 'תלמיד/ה', 'אימייל', 'מצב', 'הושלם', 'ציון', 'מתוך', 'אחוז'];
    const rows = subs.filter((s) => !s.mock).map((s) => {
      const t = tests.find((x) => x.id === s.testId);
      const g = t ? gradeOf(t, keys[t.id], s, grades[s.id]) : { score: '', total: '', pct: '' };
      return [t ? tName(t) : s.testId, s.name, s.email, s.submitted ? 'הושלם' : 'בתהליך', s.submittedAt ? new Date(s.submittedAt).toLocaleString('he-IL') : '', g.score, g.total, g.pct];
    });
    download(`ulpan-results-${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv');
  });
}

// ---------- start ----------
S.onUser((u) => {
  ME = u;
  if (u && !u.teacher) studentView = false;
  if (u?.teacher) svLevel = u.mockLevel === 'easy' ? 'easy' : 'regular';
  route();
});

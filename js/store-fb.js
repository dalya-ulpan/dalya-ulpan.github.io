// Firebase data layer. Every function here is what app.js calls; store-demo.js mirrors it.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  reauthenticateWithPopup, signOut, onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, getDocs, setDoc,
  updateDoc, collection, query, where, serverTimestamp, writeBatch, deleteField, arrayUnion,
  onSnapshot, orderBy, limit, addDoc, deleteDoc,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig, OWNERS } from './config.js';
import { levelKey } from './grade.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Answers are cached on the device first, so nothing is lost if the connection drops mid-test.
const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

const FORMS_SCOPE = 'https://www.googleapis.com/auth/forms.body.readonly';
let me = null;

const sid = (uid, testId) => `${uid}__${testId}`;
const data = (snap) => ({ id: snap.id, ...snap.data() });
const ts = (v) => (v?.toMillis ? v.toMillis() : v || null);
const fixTimes = (o) => {
  for (const k of ['startedAt', 'updatedAt', 'submittedAt', 'lastSeen', 'createdAt', 'at', 'statusAt']) if (o[k]) o[k] = ts(o[k]);
  return o;
};

export const mode = 'live';

export function onUser(cb) {
  getRedirectResult(auth).catch(() => {});
  onAuthStateChanged(auth, async (u) => {
    if (!u) { me = null; return cb(null); }
    me = { uid: u.uid, email: (u.email || '').toLowerCase(), name: u.displayName || u.email, photo: u.photoURL || '' };
    me.teacher = OWNERS.includes(me.email);
    // The full name the student typed once; Google's name is often a nickname or a first name only.
    let mine = {};
    try { mine = (await getDoc(doc(db, 'users', me.uid))).data() || {}; } catch {}
    me.fullName = mine.fullName || '';
    // An admin's practice student: which level she is on (the admin picks it in the practice-student bar).
    me.mockLevel = mine.mockLevel === 'easy' ? 'easy' : 'regular';
    if (me.fullName) me.name = me.fullName;
    // Which set of tests this student gets. Only students the teacher put on the easier list have a record.
    me.level = 'regular';
    if (!me.teacher) try { if ((await getDoc(doc(db, 'levels', levelKey(me.email)))).data()?.level === 'easy') me.level = 'easy'; } catch {}
    setDoc(doc(db, 'users', me.uid), { email: me.email, name: u.displayName || u.email, photo: me.photo, lastSeen: serverTimestamp() }, { merge: true }).catch(() => {});
    cb(me);
  });
}

export async function signIn() {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, p); }
  catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-environment'].includes(e.code)) return signInWithRedirect(auth, p);
    if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') throw e;
  }
}
export const signOutUser = () => signOut(auth);
export async function setMyName(fullName) {
  await setDoc(doc(db, 'users', me.uid), { fullName }, { merge: true });
  me.fullName = me.name = fullName;
}

// ---- tests ----
export async function listTests() {
  const q = me.teacher ? collection(db, 'tests') : query(collection(db, 'tests'), where('published', '==', true));
  return (await getDocs(q)).docs.map(data).map(fixTimes).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}
export async function getTest(id) {
  const s = await getDoc(doc(db, 'tests', id));
  return s.exists() ? data(s) : null;
}
export async function getKey(id) {
  try { const s = await getDoc(doc(db, 'keys', id)); return s.exists() ? s.data() : null; }
  catch { return null; } // students can read keys of published tests only
}
export async function saveTest(test, key) {
  const b = writeBatch(db);
  const { id, ...rest } = test;
  b.set(doc(db, 'tests', id), { ...rest, updatedAt: serverTimestamp(), updatedBy: me.email });
  b.set(doc(db, 'keys', id), { ...key, updatedAt: serverTimestamp() });
  await b.commit();
}
export async function deleteTest(id) {
  // Results stay in the database; the test is only hidden.
  await setDoc(doc(db, 'tests', id), { published: false, archived: true }, { merge: true });
}

// ---- student submissions ----
export async function getMySubmission(testId) {
  const s = await getDoc(doc(db, 'submissions', sid(me.uid, testId)));
  return s.exists() ? fixTimes(data(s)) : null;
}
export async function listMySubmissions() {
  const q = query(collection(db, 'submissions'), where('uid', '==', me.uid));
  return (await getDocs(q)).docs.map(data).map(fixTimes);
}
export async function startSubmission(testId) {
  const ref = doc(db, 'submissions', sid(me.uid, testId));
  const s = await getDoc(ref);
  if (s.exists()) return fixTimes(data(s));
  const sub = { testId, uid: me.uid, email: me.email, name: me.name, photo: me.photo, answers: {}, submitted: false, startedAt: serverTimestamp(), updatedAt: serverTimestamp() };
  await setDoc(ref, sub);
  return { id: ref.id, ...sub, startedAt: Date.now() };
}
export function saveAnswer(testId, qid, value) {
  // Resolves when the server has it; the local cache has it immediately.
  return updateDoc(doc(db, 'submissions', sid(me.uid, testId)), { [`answers.${qid}`]: value, updatedAt: serverTimestamp() });
}
export async function submit(testId, answers) {
  await updateDoc(doc(db, 'submissions', sid(me.uid, testId)), { answers, submitted: true, submittedAt: serverTimestamp(), updatedAt: serverTimestamp() });
}
export async function getMyGrade(testId) {
  try { const s = await getDoc(doc(db, 'grades', sid(me.uid, testId))); return s.exists() ? s.data() : null; }
  catch { return null; }
}

// ---- teacher ----
export async function listSubmissions(testId) {
  const q = testId ? query(collection(db, 'submissions'), where('testId', '==', testId)) : collection(db, 'submissions');
  return (await getDocs(q)).docs.map(data).map(fixTimes);
}
export async function listGrades(testId) {
  const q = testId ? query(collection(db, 'grades'), where('testId', '==', testId)) : collection(db, 'grades');
  const out = {};
  (await getDocs(q)).docs.forEach((d) => (out[d.id] = d.data()));
  return out;
}
// The teacher's own mark on one answer. given = the answer it was given for, so it never sticks to a later, different answer.
export async function setOverride(subId, testId, qid, value, given) {
  const ref = doc(db, 'grades', subId);
  if (value === null) await setDoc(ref, { testId, overrides: { [qid]: deleteField() }, given: { [qid]: deleteField() } }, { merge: true });
  else await setDoc(ref, { testId, overrides: { [qid]: value }, given: { [qid]: given ?? null }, by: me.email }, { merge: true });
}
// Teacher-only records (config/students: the teacher's own name fixes, notes, and who is removed from the list).
export async function getConfig(id) {
  const s = await getDoc(doc(db, 'config', id));
  return s.exists() ? s.data() : {};
}
export async function setConfig(id, patch) {
  await setDoc(doc(db, 'config', id), patch, { merge: true });
}
// A retry: the old answers move into the attempts history, never deleted.
export async function reopen(subId) {
  const ref = doc(db, 'submissions', subId);
  const s = (await getDoc(ref)).data();
  await updateDoc(ref, {
    attempts: arrayUnion({ answers: s.answers || {}, startedAt: s.startedAt || null, submittedAt: s.submittedAt || null }),
    answers: {}, submitted: false, submittedAt: null, startedAt: serverTimestamp(),
  });
}
// ---- an admin's practice student (2026-12-10) ----
// The admin takes the tests as a student under her own account; the board shows her as a practice student.
export async function setMockLevel(level) {
  await setDoc(doc(db, 'users', me.uid), { mockLevel: level }, { merge: true });
  me.mockLevel = level;
}
// Start over: deletes the practice student's answers and Dalya's marks on them. Only the admin's own records
// (firestore.rules lets an admin delete only submissions under her own account), never a real student's.
export async function resetMine() {
  if (!me.teacher) throw new Error('only for the admins');
  const mine = (await getDocs(query(collection(db, 'submissions'), where('uid', '==', me.uid)))).docs;
  for (const d of mine) {
    await deleteDoc(doc(db, 'grades', d.id));
    await deleteDoc(d.ref);
  }
  return mine.length;
}

// Who is on the easier level: { key: { level, email } }. A student with no record is on the regular level.
export async function listLevels() {
  const out = {};
  (await getDocs(collection(db, 'levels'))).docs.forEach((d) => (out[d.id] = d.data()));
  return out;
}
export async function setLevel(email, level) {
  const ref = doc(db, 'levels', levelKey(email));
  if (level === 'easy') await setDoc(ref, { level: 'easy', email: String(email).trim().toLowerCase(), by: me.email, at: serverTimestamp() });
  else await deleteDoc(ref);
}
export async function listUsers() {
  return (await getDocs(collection(db, 'users'))).docs.map(data).map(fixTimes);
}
export async function exportAll() {
  const out = { exportedAt: new Date().toISOString() };
  for (const c of ['tests', 'keys', 'submissions', 'grades', 'users', 'config', 'levels'])
    out[c] = (await getDocs(collection(db, c))).docs.map((d) => ({ id: d.id, ...JSON.parse(JSON.stringify(d.data())) }));
  return out;
}

// ---- chat with the site assistant (admins only; the assistant runs on Ariel's server and answers here) ----
// Calls cb with the latest messages, oldest first, now and on every change. Returns a function that stops it.
export function watchChat(cb) {
  const q = query(collection(db, 'support'), orderBy('at', 'desc'), limit(150));
  return onSnapshot(q,
    (snap) => cb(snap.docs.map((d) => fixTimes({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).reverse()),
    (e) => cb(null, e));
}
export async function sendChat(text) {
  await addDoc(collection(db, 'support'), { from: 'admin', by: me.email, name: me.name, text, status: 'new', at: serverTimestamp() });
}

// ---- Google Forms import (teacher grants read-only Forms access once) ----
export async function fetchGoogleForm(formId) {
  const p = new GoogleAuthProvider();
  p.addScope(FORMS_SCOPE);
  p.setCustomParameters({ login_hint: me.email });
  const r = await reauthenticateWithPopup(auth.currentUser, p);
  const token = GoogleAuthProvider.credentialFromResult(r)?.accessToken;
  const res = await fetch(`https://forms.googleapis.com/v1/forms/${encodeURIComponent(formId)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Google Forms said ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

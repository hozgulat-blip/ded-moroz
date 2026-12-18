```js
// Всё общение с Firebase: вход и база данных.
import { initializeApp } from "firebase/app";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut as fbSignOut,
} from "firebase/auth";
import {
  initializeFirestore, collection, doc, onSnapshot, query, where,
  getDoc, getDocs, getDocFromServer, setDoc as fsSet, addDoc as fsAdd,
  updateDoc as fsUpdate, deleteDoc as fsDelete, deleteField,
  runTransaction, writeBatch, serverTimestamp,
} from "firebase/firestore";
import { firebaseConfig } from "../config.js";
import { HINT_COST, PENALTY } from "../ui.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });

const ref = (col, id) => doc(db, col, id);
const list = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

// ---------- Вход ----------
export function onAuth(cb) { return onAuthStateChanged(auth, cb); }
export function signIn(email, password) { return signInWithEmailAndPassword(auth, email, password); }
export function signOut() { return fbSignOut(auth); }

// ---------- Базовые операции ----------
export function watch(col, filters, cb, onError) {
  const cons = (filters || []).map((f) => where(f[0], f[1], f[2]));
  const q = cons.length ? query(collection(db, col), ...cons) : collection(db, col);
  return onSnapshot(q, (s) => cb(list(s)), (e) => { console.warn(col, e); onError && onError(e); });
}
export function watchDoc(col, id, cb, onError) {
  return onSnapshot(ref(col, id), (s) => cb(s.exists() ? { id: s.id, ...s.data() } : null),
    (e) => { console.warn(col, e); onError && onError(e); });
}
export async function getOne(col, id) {
  const s = await getDoc(ref(col, id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}
export async function getAll(col, filters) {
  const cons = (filters || []).map((f) => where(f[0], f[1], f[2]));
  const q = cons.length ? query(collection(db, col), ...cons) : collection(db, col);
  return list(await getDocs(q));
}
export const setDoc = (col, id, data) => fsSet(ref(col, id), data);
export const mergeDoc = (col, id, data) => fsSet(ref(col, id), data, { merge: true });
export const updateDoc = (col, id, data) => fsUpdate(ref(col, id), data);
export const deleteDoc = (col, id) => fsDelete(ref(col, id));
export const removeField = (col, id, field) => fsUpdate(ref(col, id), { [field]: deleteField() });
export async function addDoc(col, data) { return (await fsAdd(collection(db, col), data)).id; }

// ---------- Серверное время ----------
export async function syncClock(uid) {
  const r = ref("clock", uid);
  const t0 = Date.now();
  await fsSet(r, { t: serverTimestamp() });
  const s = await getDocFromServer(r);
  const t1 = Date.now();
  return s.data().t.toMillis() - (t0 + t1) / 2;
}

// ---------- Баланс ----------
export async function adjustBalance(userId, delta) {
  await runTransaction(db, async (tx) => {
    const r = ref("users", userId);
    const s = await tx.get(r);
    const b = s.exists() ? s.data().balance || 0 : 0;
    tx.set(r, { balance: Math.max(0, b + delta) }, { merge: true });
  });
}

// ---------- Подарки ----------
export async function saveGift(g) {
  const id = g.id || doc(collection(db, "gifts")).id;
  const b = writeBatch(db);
  b.set(ref("gifts", id), { price: g.price, name: deleteField(), emoji: deleteField() }, { merge: true });
  b.set(ref("giftSecrets", id), { name: g.name, emoji: g.emoji || "🎁" }, { merge: true });
  await b.commit();
}
export async function deleteGift(id) {
  const b = writeBatch(db);
  b.delete(ref("gifts", id));
  b.delete(ref("giftSecrets", id));
  await b.commit();
}
export async function approveIdea(idea, price) {
  const b = writeBatch(db);
  const gr = doc(collection(db, "gifts"));
  b.set(gr, { price, forUserId: idea.userId, ideaId: idea.id, createdAt: Date.now() });
  b.set(ref("giftSecrets", gr.id), {
    name: idea.name || idea.title || "Подарок", emoji: "🎁", forUserId: idea.userId,
  });
  b.update(ref("ideas", idea.id), { status: "ok", price, giftId: gr.id });
  await b.commit();
}
export const rejectIdea = (id) => fsUpdate(ref("ideas", id), { status: "no" });

export async function placeOrder(userId, gift, giftName) {
  const orderRef = doc(collection(db, "orders"));
  await runTransaction(db, async (tx) => {
    const ur = ref("users", userId);
    const us = await tx.get(ur);
    const b = us.data().balance || 0;
    if (b < gift.price) throw new Error("not-enough");
    tx.update(ur, { balance: b - gift.price, refOrder: orderRef.id });
    tx.set(orderRef, {
      userId, giftId: gift.id, giftName, price: gift.price, status: "new", createdAt: Date.now(),
    });
  });
}
export async function refundOrder(order) {
  await runTransaction(db, async (tx) => {
    const or = ref("orders", order.id);
    const os = await tx.get(or);
    if (!os.exists() || os.data().status !== "new") return;
    const ur = ref("users", order.userId);
    const us = await tx.get(ur);
    tx.set(ur, { balance: (us.exists() ? us.data().balance || 0 : 0) + (order.price || 0) }, { merge: true });
    tx.update(or, { status: "refunded" });
  });
}

// ---------- Постоянные дела ----------
export async function approveTask(task) {
  await runTransaction(db, async (tx) => {
    const ur = ref("users", task.doneBy);
    const us = await tx.get(ur);
    tx.set(ur, { balance: (us.exists() ? us.data().balance || 0 : 0) + (task.reward || 0) }, { merge: true });
    tx.update(ref("tasks", task.id), { status: "open", doneBy: deleteField() });
  });
}
export const rejectTask = (id) => fsUpdate(ref("tasks", id), { status: "open", doneBy: deleteField() });

// ---------- Задания дня: создание и удаление ----------
export async function createItems(entries) {
  const b = writeBatch(db);
  entries.forEach(({ item, hint }) => {
    const r = doc(collection(db, "items"));
    b.set(r, item);
    if (hint) b.set(ref("hints", r.id), { text: hint, userId: item.userId });
  });
  await b.commit();
}
export async function deleteItemFull(item) {
  const photos = await getAll("photos", [["itemId", "==", item.id]]);
  const b = writeBatch(db);
  photos.forEach((p) => b.delete(ref("photos", p.id)));
  b.delete(ref("hints", item.id));
  b.delete(ref("items", item.id));
  await b.commit();
}

// ---------- Действия сестры ----------
export function startBlock(userId, day, kind, opensAt, closesAt) {
  return fsSet(ref("blocks", userId + "_" + day + "_" + kind), {
    userId, day, kind, opensAt, closesAt, startedAt: Date.now(),
  });
}
export function answerTest(itemId, text, t) {
  return fsUpdate(ref("items", itemId), { answer: text, answeredAt: t, status: "wait" });
}
export async function buyHint(itemId) {
  await runTransaction(db, async (tx) => {
    const ir = ref("items", itemId);
    const is = await tx.get(ir);
    const it = is.data();
    if (it.hintBought) throw new Error("already");
    const ur = ref("users", it.userId);
    const us = await tx.get(ur);
    const b = us.data().balance || 0;
    if (b < HINT_COST) throw new Error("not-enough");
    tx.update(ir, { hintBought: true });
    tx.update(ur, { balance: b - HINT_COST, refItem: itemId });
  });
}
export async function answerQuiz(itemId, chosen, t) {
  let ok = false;
  await runTransaction(db, async (tx) => {
    const ir = ref("items", itemId);
    const is = await tx.get(ir);
    const it = is.data();
    if (it.chosen != null) throw new Error("already");
    ok = chosen === it.correct;
    const ur = ref("users", it.userId);
    const us = await tx.get(ur);
    tx.update(ir, { chosen, ok, status: ok ? "ok" : "no", answeredAt: t });
    if (ok) tx.update(ur, { balance: (us.data().balance || 0) + it.reward, refItem: itemId });
  });
  return ok;
}
export async function submitTask(item, photos, t) {
  const b = writeBatch(db);
  photos.forEach((data) => {
    b.set(doc(collection(db, "photos")), { itemId: item.id, userId: item.userId, data, createdAt: t });
  });
  b.update(ref("items", item.id), { status: "wait", photoCount: photos.length, submittedAt: t });
  await b.commit();
}

// ---------- Проверка Дедом Морозом (тесты и задания) ----------
export async function reviewItem(id, ok, reward) {
  await runTransaction(db, async (tx) => {
    const ir = ref("items", id);
    const is = await tx.get(ir);
    if (!is.exists() || is.data().status !== "wait") return;
    const it = is.data();
    const r = reward == null ? it.reward || 0 : reward;
    let ur = null;
    let us = null;
    if (ok && r > 0) {
      ur = ref("users", it.userId);
      us = await tx.get(ur);
    }
    tx.update(ir, { status: ok ? "ok" : "no", reward: r, reviewedAt: Date.now() });
    if (ur) tx.set(ur, { balance: (us.exists() ? us.data().balance || 0 : 0) + r }, { merge: true });
  });
}

// ---------- Штраф (один раз на блок) ----------
export async function applyPenalty(userId, day, kind) {
  const id = `${userId}_${day}_${kind}`;
  const pr = ref("penalties", id);
  await runTransaction(db, async (tx) => {
    const ps = await tx.get(pr);
    if (ps.exists()) return;
    const ur = ref("users", userId);
    const us = await tx.get(ur);
    const b = us.exists() ? us.data().balance || 0 : 0;
    const take = Math.min(b, PENALTY);
    tx.set(ur, { balance: b - take, refPen: id }, { merge: true });
    tx.set(pr, { userId, day, kind, amount: take, seen: false, createdAt: Date.now() });
  });
}
```

---

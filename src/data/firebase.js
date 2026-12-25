// Работа с Firebase: вход и база данных (Firestore).
import { initializeApp } from "firebase/app";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
} from "firebase/auth";
import {
  initializeFirestore,
  doc,
  collection,
  query,
  where,
  onSnapshot,
  getDoc,
  getDocs,
  getDocFromServer,
  setDoc as fsSet,
  updateDoc as fsUpdate,
  deleteDoc as fsDelete,
  addDoc as fsAdd,
  writeBatch,
  runTransaction,
  serverTimestamp,
  deleteField,
} from "firebase/firestore";
import { firebaseConfig } from "../config.js";
import { HINT_COST, PENALTY, now, choreStatus, nextMskMidnight } from "../ui.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });

function ref(col, id) {
  return doc(db, col, id);
}
function newId(col) {
  return doc(collection(db, col)).id;
}
function withId(d) {
  return Object.assign({ id: d.id }, d.data());
}
function makeQuery(col, filters) {
  let q = collection(db, col);
  if (filters && filters.length) {
    const cs = filters.map(function (f) {
      return where(f[0], f[1], f[2]);
    });
    q = query.apply(null, [q].concat(cs));
  }
  return q;
}

// ---------- Вход ----------
export function onAuth(cb) {
  return onAuthStateChanged(auth, cb);
}
export function signIn(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}
export function signOut() {
  return fbSignOut(auth);
}

// ---------- Основные операции ----------
// filters: список вида [["userId", "==", "dasha"]]
export function watch(col, filters, cb, onError) {
  return onSnapshot(
    makeQuery(col, filters),
    function (snap) {
      cb(snap.docs.map(withId));
    },
    function (err) {
      if (onError) onError(err);
      else console.warn(col, err);
    }
  );
}
export function watchDoc(col, id, cb, onError) {
  return onSnapshot(
    ref(col, id),
    function (snap) {
      cb(snap.exists() ? withId(snap) : null);
    },
    function (err) {
      if (onError) onError(err);
      else console.warn(col, id, err);
    }
  );
}
export async function getOne(col, id) {
  const s = await getDoc(ref(col, id));
  return s.exists() ? withId(s) : null;
}
export async function getAll(col, filters) {
  const s = await getDocs(makeQuery(col, filters));
  return s.docs.map(withId);
}
export function setDoc(col, id, data) {
  return fsSet(ref(col, id), data);
}
export function mergeDoc(col, id, data) {
  return fsSet(ref(col, id), data, { merge: true });
}
export function updateDoc(col, id, data) {
  return fsUpdate(ref(col, id), data);
}
export function deleteDoc(col, id) {
  return fsDelete(ref(col, id));
}
export function removeField(col, id, field) {
  const patch = {};
  patch[field] = deleteField();
  return fsUpdate(ref(col, id), patch);
}
export async function addDoc(col, data) {
  const r = await fsAdd(collection(db, col), data);
  return r.id;
}

// ---------- Время сервера ----------
// Возвращает разницу (сервер минус телефон) в миллисекундах
export async function syncClock(uid) {
  const r = ref("clock", uid);
  const before = Date.now();
  await fsSet(r, { t: serverTimestamp() });
  const snap = await getDocFromServer(r);
  const after = Date.now();
  const t = snap.data().t.toMillis();
  return t - Math.round((before + after) / 2);
}

// ---------- Баланс ----------
// Баланс не может стать меньше нуля
export function adjustBalance(userId, delta) {
  return runTransaction(db, async function (tx) {
    const r = ref("users", userId);
    const s = await tx.get(r);
    const cur = s.exists() ? Number(s.data().balance) || 0 : 0;
    tx.set(r, { balance: Math.max(0, cur + Number(delta)) }, { merge: true });
  });
}

// ---------- Бонус за серию (выдаёт только Дед Мороз, один раз за день) ----------
export function giveStreakBonus(userId, day, amount) {
  return runTransaction(db, async function (tx) {
    const r = ref("users", userId);
    const s = await tx.get(r);
    const data = s.exists() ? s.data() : {};
    const bonuses = Object.assign({}, data.bonuses);
    if (bonuses[day] !== undefined) throw new Error("already");
    bonuses[day] = amount;
    tx.set(r, { balance: (Number(data.balance) || 0) + amount, bonuses: bonuses }, { merge: true });
  });
}

// ---------- Подарки и идеи ----------
export async function saveGift(g) {
  const id = g.id || newId("gifts");
  const b = writeBatch(db);
  b.set(ref("gifts", id), { emoji: g.emoji, price: g.price }, { merge: true });
  b.set(ref("giftSecrets", id), { name: g.name }, { merge: true });
  await b.commit();
  return id;
}
export async function deleteGift(id) {
  const b = writeBatch(db);
  b.delete(ref("gifts", id));
  b.delete(ref("giftSecrets", id));
  await b.commit();
}
// Одобренная идея становится подарком в магазине
export async function approveIdea(idea, price) {
  const gid = newId("gifts");
  const b = writeBatch(db);
  b.set(ref("gifts", gid), { emoji: "🎁", price: price, fromIdea: idea.id });
  b.set(ref("giftSecrets", gid), { name: idea.name });
  b.update(ref("ideas", idea.id), { status: "ok", price: price, giftId: gid });
  await b.commit();
}
export function rejectIdea(id) {
  return fsUpdate(ref("ideas", id), { status: "no" });
}

// ---------- Заказы ----------
// Сестра заказывает подарок: списываем цену, создаём заказ
export function placeOrder(userId, giftId, giftName) {
  return runTransaction(db, async function (tx) {
    const uRef = ref("users", userId);
    const gRef = ref("gifts", giftId);
    const u = await tx.get(uRef);
    const g = await tx.get(gRef);
    if (!g.exists()) throw new Error("Подарок не найден");
    const price = Number(g.data().price);
    const bal = u.exists() ? Number(u.data().balance) || 0 : 0;
    if (bal < price) throw new Error("not-enough");
    const oid = newId("orders");
    tx.set(ref("orders", oid), {
      userId: userId,
      giftId: giftId,
      name: giftName || "",
      price: price,
      status: "new",
      createdAt: now(),
    });
    tx.update(uRef, { balance: bal - price, refOrder: oid });
  });
}
// Дед Мороз возвращает снежинки за заказ
export function refundOrder(order) {
  return runTransaction(db, async function (tx) {
    const oRef = ref("orders", order.id);
    const uRef = ref("users", order.userId);
    const o = await tx.get(oRef);
    const u = await tx.get(uRef);
    if (!o.exists() || o.data().status === "refunded") throw new Error("already");
    const bal = u.exists() ? Number(u.data().balance) || 0 : 0;
    tx.update(oRef, { status: "refunded" });
    tx.set(uRef, { balance: bal + Number(o.data().price) }, { merge: true });
  });
}

// ---------- Постоянные дела ----------
function choreRun(t, data, phase) {
  return { taskId: t.id, userId: t.userId, runId: t.runId, title: t.title, phase: phase, data: data, createdAt: now() };
}
// Фото "до": дело занимает тот, кто успел первым
export function claimTask(taskId, userId, photo) {
  return runTransaction(db, async function (tx) {
    const tRef = ref("tasks", taskId);
    const s = await tx.get(tRef);
    if (!s.exists() || choreStatus(s.data(), now()) !== "new") throw new Error("taken");
    const runId = now();
    tx.update(tRef, { status: "doing", doneBy: userId, startedAt: runId, freeAt: nextMskMidnight(runId) });
    tx.set(ref("photos", newId("photos")), choreRun({ id: taskId, userId: userId, runId: runId, title: s.data().title || "" }, photo, "before"));
  });
}
// Фото "после": отправка на проверку
export function finishTask(task, userId, photo) {
  const b = writeBatch(db);
  b.set(ref("photos", newId("photos")), choreRun({ id: task.id, userId: userId, runId: task.startedAt, title: task.title || "" }, photo, "after"));
  b.update(ref("tasks", task.id), { status: "wait" });
  return b.commit();
}
export function approveTask(task) {
  return runTransaction(db, async function (tx) {
    const tRef = ref("tasks", task.id);
    const t = await tx.get(tRef);
    if (!t.exists() || t.data().status !== "wait") throw new Error("already");
    const uid = t.data().doneBy;
    const uRef = ref("users", uid);
    const u = await tx.get(uRef);
    const bal = u.exists() ? Number(u.data().balance) || 0 : 0;
    tx.set(uRef, { balance: bal + Number(t.data().reward || 0) }, { merge: true });
    // сделано сегодня: занято до 00:00 МСК; за прошлый день: сразу свободно
    if ((t.data().freeAt || 0) > now()) tx.update(tRef, { status: "ok" });
    else tx.update(tRef, { status: "new", doneBy: null });
  });
}
export function rejectTask(task) {
  return fsUpdate(ref("tasks", task.id), { status: "new", doneBy: null });
}

// Фото старше недели удаляются
export async function cleanPhotos() {
  const old = await getDocs(makeQuery("photos", [["createdAt", "<", now() - 7 * 86400000]]));
  for (const p of old.docs) await fsDelete(p.ref);
}

// ---------- Тесты, задания, викторины ----------
// entries: [{ item: {...}, hint: "текст или пусто" }]
export async function createItems(entries) {
  const b = writeBatch(db);
  const ids = [];
  entries.forEach(function (e) {
    const id = newId("items");
    ids.push(id);
    const item = Object.assign({ status: "new", createdAt: now() }, e.item);
    if (item.kind === "test") {
      item.hasHint = !!e.hint;
      item.hintBought = false;
    }
    b.set(ref("items", id), item);
    if (item.kind === "test" && e.hint) {
      b.set(ref("hints", id), { text: e.hint, userId: item.userId });
    }
  });
  await b.commit();
  return ids;
}

export async function deleteItemFull(id) {
  const photos = await getDocs(makeQuery("photos", [["itemId", "==", id]]));
  const b = writeBatch(db);
  photos.docs.forEach(function (p) {
    b.delete(p.ref);
  });
  b.delete(ref("hints", id));
  b.delete(ref("items", id));
  await b.commit();
}

// Сестра нажала "Начать"
export function startBlock(userId, day, kind, opensAt, closesAt) {
  return fsSet(ref("blocks", userId + "_" + day + "_" + kind), {
    userId: userId,
    day: day,
    kind: kind,
    opensAt: opensAt,
    closesAt: closesAt,
    startedAt: now(),
  });
}

// Ответ на тест (после отправки не меняется)
export function answerTest(itemId, text, t) {
  return fsUpdate(ref("items", itemId), {
    answer: text,
    answeredAt: t,
    status: "wait",
  });
}

// Платная подсказка: минус HINT_COST, один раз на вопрос
export function buyHint(itemId) {
  return runTransaction(db, async function (tx) {
    const iRef = ref("items", itemId);
    const i = await tx.get(iRef);
    if (!i.exists()) throw new Error("Вопрос не найден");
    const item = i.data();
    if (!item.hasHint || item.hintBought) throw new Error("already");
    const uRef = ref("users", item.userId);
    const u = await tx.get(uRef);
    const bal = u.exists() ? Number(u.data().balance) || 0 : 0;
    if (bal < HINT_COST) throw new Error("not-enough");
    tx.update(iRef, { hintBought: true });
    tx.update(uRef, { balance: bal - HINT_COST, refItem: itemId });
  });
}

// Ответ на викторину: проверка сразу, награда сразу. Возвращает true/false
export function answerQuiz(itemId, chosen, t) {
  return runTransaction(db, async function (tx) {
    const iRef = ref("items", itemId);
    const i = await tx.get(iRef);
    if (!i.exists()) throw new Error("Вопрос не найден");
    const item = i.data();
    if (item.chosen !== undefined && item.chosen !== null) throw new Error("already");
    const ok = Number(chosen) === Number(item.correct);
    const uRef = ref("users", item.userId);
    const u = await tx.get(uRef);
    const bal = u.exists() ? Number(u.data().balance) || 0 : 0;
    tx.update(iRef, {
      chosen: Number(chosen),
      ok: ok,
      status: ok ? "ok" : "no",
      answeredAt: t,
    });
    if (ok) {
      tx.update(uRef, { balance: bal + Number(item.reward), refItem: itemId });
    }
    return ok;
  });
}

// Отправка задания с фото
export async function submitTask(item, photos, t) {
  const b = writeBatch(db);
  photos.forEach(function (data) {
    b.set(ref("photos", newId("photos")), {
      itemId: item.id,
      userId: item.userId,
      data: data,
      createdAt: now(),
    });
  });
  b.update(ref("items", item.id), {
    photoCount: photos.length,
    submittedAt: t,
    status: "wait",
  });
  await b.commit();
}

// Дед Мороз проверил тест или задание
export function reviewItem(id, ok, reward) {
  return runTransaction(db, async function (tx) {
    const iRef = ref("items", id);
    const i = await tx.get(iRef);
    if (!i.exists()) throw new Error("Не найдено");
    const item = i.data();
    if (item.status !== "wait") throw new Error("already");
    const uRef = ref("users", item.userId);
    const u = await tx.get(uRef);
    const bal = u.exists() ? Number(u.data().balance) || 0 : 0;
    const pay = Number(reward) > 0 ? Number(reward) : Number(item.reward);
    tx.update(iRef, { status: ok ? "ok" : "no", reward: pay });
    if (ok) {
      tx.set(uRef, { balance: bal + pay }, { merge: true });
    }
  });
}

// Штраф за блок, который не начали. Повторно не списывается
export function applyPenalty(userId, day, kind) {
  const id = userId + "_" + day + "_" + kind;
  return runTransaction(db, async function (tx) {
    const pRef = ref("penalties", id);
    const p = await tx.get(pRef);
    if (p.exists()) return false;
    const bl = await tx.get(ref("blocks", id));
    if (bl.exists()) return false;
    const uRef = ref("users", userId);
    const u = await tx.get(uRef);
    const bal = u.exists() ? Number(u.data().balance) || 0 : 0;
    const amount = Math.min(bal, PENALTY);
    tx.update(uRef, { balance: bal - amount, refPen: id });
    tx.set(pRef, {
      userId: userId,
      day: day,
      kind: kind,
      amount: amount,
      seen: false,
      createdAt: now(),
    });
    return true;
  });
}

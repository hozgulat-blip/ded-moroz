// Работа с Firebase: вход, чтение и запись данных.
import { initializeApp } from "firebase/app";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
} from "firebase/auth";
import {
  getFirestore,
  collection,
  doc,
  onSnapshot,
  query,
  where,
  getDoc,
  getDocs,
  setDoc as fsSetDoc,
  updateDoc as fsUpdateDoc,
  addDoc as fsAddDoc,
  deleteDoc as fsDeleteDoc,
  deleteField,
  writeBatch,
  runTransaction,
} from "firebase/firestore";
import { firebaseConfig } from "../config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- Вход ----------

// Следит за входом. cb получает пользователя Firebase или null.
export function onAuth(cb) {
  return onAuthStateChanged(auth, cb);
}

export function signIn(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

export function signOut() {
  return fbSignOut(auth);
}

// ---------- Чтение ----------

// Подписка на коллекцию. filters: [["поле", "==", значение], ...]
// Возвращает функцию отписки.
export function watch(col, filters, cb, onError) {
  const list = filters || [];
  const ref = collection(db, col);
  const q = list.length
    ? query(ref, ...list.map(([f, op, v]) => where(f, op, v)))
    : ref;
  return onSnapshot(
    q,
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => {
      if (onError) onError(err);
    }
  );
}

// Подписка на один документ. cb получает объект или null.
export function watchDoc(col, id, cb, onError) {
  return onSnapshot(
    doc(db, col, id),
    (snap) => cb(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    (err) => {
      if (onError) onError(err);
    }
  );
}

// Разовое чтение документа
export async function getOne(col, id) {
  const snap = await getDoc(doc(db, col, id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// Разовое чтение всей коллекции
export async function getAll(col) {
  const snap = await getDocs(collection(db, col));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ---------- Простая запись ----------

export function setDoc(col, id, data) {
  return fsSetDoc(doc(db, col, id), data);
}

export function mergeDoc(col, id, data) {
  return fsSetDoc(doc(db, col, id), data, { merge: true });
}

export async function addDoc(col, data) {
  const ref = await fsAddDoc(collection(db, col), data);
  return ref.id;
}

export function updateDoc(col, id, data) {
  return fsUpdateDoc(doc(db, col, id), data);
}

export function deleteDoc(col, id) {
  return fsDeleteDoc(doc(db, col, id));
}

export function removeField(col, id, field) {
  return fsUpdateDoc(doc(db, col, id), { [field]: deleteField() });
}

// ---------- Подарки ----------
// Публичная часть (gifts): только цена. Видна сёстрам всегда.
// Секретная часть (giftSecrets): название, картинка, описание.
// Сёстры видят её только после открытия магазина.
// Подарки-идеи (ownerId = id сестры) лежат только в giftSecrets.

export async function saveGift(g) {
  const id = g.id || doc(collection(db, "gifts")).id;
  const ownerId = g.ownerId || "all";
  const price = Number(g.price) || 0;
  const secret = {
    title: g.title || "",
    description: g.description || "",
    emoji: g.emoji || "🎁",
    price,
    ownerId,
  };
  if (g.ideaId) secret.ideaId = g.ideaId;

  const batch = writeBatch(db);
  batch.set(doc(db, "giftSecrets", id), secret);
  if (ownerId === "all") {
    batch.set(doc(db, "gifts", id), { price, ownerId: "all" });
  } else {
    batch.delete(doc(db, "gifts", id));
  }
  await batch.commit();
  return id;
}

export async function deleteGift(id) {
  const batch = writeBatch(db);
  batch.delete(doc(db, "gifts", id));
  batch.delete(doc(db, "giftSecrets", id));
  await batch.commit();
}

// Переносит подарок из старого формата (всё в gifts) в новый.
export async function migrateGift(g) {
  const price = Number(g.price) || 0;
  const batch = writeBatch(db);
  batch.set(doc(db, "giftSecrets", g.id), {
    title: g.title || "",
    description: g.description || "",
    emoji: g.emoji || "🎁",
    price,
    ownerId: "all",
  });
  batch.set(doc(db, "gifts", g.id), { price, ownerId: "all" });
  await batch.commit();
}

// Дед Мороз одобряет идею и назначает цену.
export async function approveIdea(idea, price) {
  const p = Number(price) || 0;
  const giftId = "idea_" + idea.id;
  const batch = writeBatch(db);
  batch.update(doc(db, "ideas", idea.id), { status: "approved", price: p });
  batch.set(doc(db, "giftSecrets", giftId), {
    title: idea.title || "",
    description: idea.description || "",
    emoji: "💡",
    price: p,
    ownerId: idea.userId,
    ideaId: idea.id,
  });
  await batch.commit();
}

// Дед Мороз отклоняет идею (если она была одобрена, подарок удаляется).
export async function rejectIdea(idea) {
  const batch = writeBatch(db);
  batch.update(doc(db, "ideas", idea.id), { status: "rejected" });
  batch.delete(doc(db, "giftSecrets", "idea_" + idea.id));
  await batch.commit();
}

// ---------- Операции с балансом (транзакции) ----------

// Дед Мороз принимает выполненное задание и начисляет награду.
export async function approveTask(task, reward) {
  const r = Number(reward) || 0;
  await runTransaction(db, async (tx) => {
    const tRef = doc(db, "tasks", task.id);
    const uRef = doc(db, "users", task.userId);
    const t = await tx.get(tRef);
    const u = await tx.get(uRef);
    if (!t.exists() || t.data().status !== "pending") {
      throw new Error("Это задание уже обработано");
    }
    tx.update(tRef, { status: "done", reward: r, doneAt: Date.now() });
    tx.update(uRef, { balance: (u.data().balance || 0) + r });
  });
}

// Сестра заказывает подарок: списывается цена и создаётся заказ.
export async function placeOrder(userId, gift) {
  const price = Number(gift.price) || 0;
  const oRef = doc(collection(db, "orders"));
  await runTransaction(db, async (tx) => {
    const uRef = doc(db, "users", userId);
    const u = await tx.get(uRef);
    const balance = u.exists() ? u.data().balance || 0 : 0;
    if (balance < price) throw new Error("Не хватает снежинок");
    tx.update(uRef, { balance: balance - price });
    tx.set(oRef, {
      userId,
      giftId: gift.id,
      title: gift.title || "",
      emoji: gift.emoji || "🎁",
      price,
      status: "new",
      createdAt: Date.now(),
    });
  });
}

// Отмена заказа с возвратом снежинок.
export async function refundOrder(order) {
  await runTransaction(db, async (tx) => {
    const oRef = doc(db, "orders", order.id);
    const uRef = doc(db, "users", order.userId);
    const o = await tx.get(oRef);
    const u = await tx.get(uRef);
    if (!o.exists()) throw new Error("Заказ не найден");
    const st = o.data().status;
    if (st !== "new" && st !== "ready") {
      throw new Error("Этот заказ уже нельзя отменить");
    }
    tx.update(oRef, { status: "cancelled" });
    tx.update(uRef, { balance: (u.data().balance || 0) + (o.data().price || 0) });
  });
}

// Дед Мороз добавляет или убирает снежинки. Ниже нуля баланс не опускается.
export async function adjustBalance(userId, delta) {
  const d = Number(delta) || 0;
  await runTransaction(db, async (tx) => {
    const uRef = doc(db, "users", userId);
    const u = await tx.get(uRef);
    const now = u.exists() ? u.data().balance || 0 : 0;
    tx.set(uRef, { balance: Math.max(0, now + d) }, { merge: true });
  });
}

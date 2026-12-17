// Рабочий режим: общая облачная база Firebase Firestore.
import { initializeApp } from "firebase/app";
import { getAuth, signInAnonymously } from "firebase/auth";
import {
  initializeFirestore, persistentLocalCache, collection, doc, onSnapshot,
  setDoc, addDoc, updateDoc, deleteDoc, runTransaction, increment,
} from "firebase/firestore";
import { firebaseConfig } from "../config.js";

let db;

export const backend = {
  name: "firebase",
  async init() {
    const app = initializeApp(firebaseConfig);
    // Кэш на устройстве: приложение открывается и без интернета,
    // а данные не теряются после выхода из приложения.
    db = initializeFirestore(app, {
      localCache: persistentLocalCache(),
      experimentalAutoDetectLongPolling: true,
    });
    await signInAnonymously(getAuth(app));
  },
  watch(col, cb, onError) {
    return onSnapshot(
      collection(db, col),
      (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => onError && onError(err),
    );
  },
  async setDoc(col, id, data) { await setDoc(doc(db, col, id), data); },
  async addDoc(col, data) { return (await addDoc(collection(db, col), data)).id; },
  async updateDoc(col, id, patch) { await updateDoc(doc(db, col, id), patch); },
  async deleteDoc(col, id) { await deleteDoc(doc(db, col, id)); },

  // Деньги меняются только внутри транзакций, чтобы баланс не «разъехался».
  async approveTask(id) {
    await runTransaction(db, async (tx) => {
      const tref = doc(db, "tasks", id);
      const snap = await tx.get(tref);
      if (!snap.exists() || snap.data().status !== "pending") throw new Error("STATE");
      const t = snap.data();
      tx.update(tref, { status: "done", doneAt: Date.now() });
      tx.update(doc(db, "users", t.userId), { balance: increment(t.reward) });
    });
  },
  async placeOrder(userId, gift) {
    await runTransaction(db, async (tx) => {
      const uref = doc(db, "users", userId);
      const u = await tx.get(uref);
      if (!u.exists() || u.data().balance < gift.price) throw new Error("NO_FUNDS");
      tx.update(uref, { balance: increment(-gift.price) });
      tx.set(doc(collection(db, "orders")), {
        userId, title: gift.title, emoji: gift.emoji, price: gift.price,
        status: "new", createdAt: Date.now(),
      });
    });
  },
  async refundOrder(id) {
    await runTransaction(db, async (tx) => {
      const oref = doc(db, "orders", id);
      const snap = await tx.get(oref);
      if (!snap.exists()) throw new Error("STATE");
      const o = snap.data();
      if (o.status !== "new" && o.status !== "ready") throw new Error("STATE");
      tx.update(oref, { status: "cancelled" });
      tx.update(doc(db, "users", o.userId), { balance: increment(o.price) });
    });
  },
  async adjustBalance(userId, delta) {
    await runTransaction(db, async (tx) => {
      const uref = doc(db, "users", userId);
      const u = await tx.get(uref);
      if (!u.exists()) throw new Error("NOT_FOUND");
      const next = Math.max(0, u.data().balance + delta);
      tx.update(uref, { balance: next });
    });
  },
};

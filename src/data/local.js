// Демо-режим: «база данных» в localStorage. Нужен для проверки без Firebase.
const KEY = "dm_demo_db_v1";
const COLS = ["config", "users", "tasks", "gifts", "orders"];
const listeners = new Map(COLS.map((c) => [c, new Set()]));

const load = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
};
const save = (db) => localStorage.setItem(KEY, JSON.stringify(db));
const rows = (db, col) => Object.entries(db[col] || {}).map(([id, d]) => ({ id, ...d }));
const notify = () => {
  const db = load();
  for (const col of COLS) listeners.get(col).forEach((cb) => cb(rows(db, col)));
};
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

// Выполнить изменение целиком: если fn бросит ошибку, ничего не сохранится.
function mutate(fn) {
  const db = load();
  for (const c of COLS) db[c] ||= {};
  const result = fn(db);
  save(db);
  notify();
  return result;
}

window.addEventListener("storage", (e) => { if (e.key === KEY) notify(); });

export const backend = {
  name: "local",
  async init() {},
  watch(col, cb) {
    listeners.get(col).add(cb);
    queueMicrotask(() => cb(rows(load(), col)));
    return () => listeners.get(col).delete(cb);
  },
  async setDoc(col, id, data) { mutate((db) => { db[col][id] = data; }); },
  async addDoc(col, data) { return mutate((db) => { const id = uid(); db[col][id] = data; return id; }); },
  async updateDoc(col, id, patch) {
    mutate((db) => {
      if (!db[col][id]) throw new Error("NOT_FOUND");
      db[col][id] = { ...db[col][id], ...patch };
    });
  },
  async deleteDoc(col, id) { mutate((db) => { delete db[col][id]; }); },

  async approveTask(id) {
    mutate((db) => {
      const t = db.tasks[id];
      if (!t || t.status !== "pending") throw new Error("STATE");
      db.tasks[id] = { ...t, status: "done", doneAt: Date.now() };
      db.users[t.userId].balance += t.reward;
    });
  },
  async placeOrder(userId, gift) {
    mutate((db) => {
      const u = db.users[userId];
      if (!u || u.balance < gift.price) throw new Error("NO_FUNDS");
      u.balance -= gift.price;
      db.orders[uid()] = {
        userId, title: gift.title, emoji: gift.emoji, price: gift.price,
        status: "new", createdAt: Date.now(),
      };
    });
  },
  async refundOrder(id) {
    mutate((db) => {
      const o = db.orders[id];
      if (!o || (o.status !== "new" && o.status !== "ready")) throw new Error("STATE");
      db.orders[id] = { ...o, status: "cancelled" };
      db.users[o.userId].balance += o.price;
    });
  },
  async adjustBalance(userId, delta) {
    mutate((db) => {
      const u = db.users[userId];
      if (!u) throw new Error("NOT_FOUND");
      u.balance = Math.max(0, u.balance + delta);
    });
  },
};

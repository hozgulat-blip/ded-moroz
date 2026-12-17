// Общее состояние приложения: одно место, где хранятся все данные.
// Когда данные меняются, экран перерисовывается.

export const state = {
  ready: false,      // закончилась ли проверка входа
  user: null,        // { role: "santa" | "sister", id, name, email }
  tab: null,         // текущая вкладка
  shop: { open: false, opensAt: null, openedAt: null },
  users: [],         // сёстры и их баланс
  tasks: [],
  gifts: [],         // публичные данные подарков (цена)
  giftSecrets: [],   // названия и картинки подарков (видны после открытия магазина)
  orders: [],
  ideas: [],
  modal: null,       // открытое окно
  error: "",
};

const listeners = new Set();

// Подписаться на изменения. Возвращает функцию отписки.
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Изменить состояние и уведомить всех подписчиков.
export function setState(patch) {
  Object.assign(state, patch);
  listeners.forEach((fn) => fn(state));
}

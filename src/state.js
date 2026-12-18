// Общее состояние приложения и подписка на его изменения.
//
// Модель данных (Firestore):
//  items/{id}      тест, задание или викторина на конкретный день
//                  kind: test | task | quiz, userId, day "ГГГГ-ММ-ДД",
//                  title, description, reward, opensAt, closesAt, createdAt,
//                  status: new | wait | ok | no
//                  тест:     hasHint, hintBought, answer, answeredAt
//                  задание:  photoCount, submittedAt
//                  викторина: options, correct, chosen, ok
//  hints/{itemId}  { text, userId }  подсказка к вопросу теста
//  photos/{id}     { itemId, userId, data, createdAt }
//  blocks/{userId_day_kind}     сестра нажала «Начать»
//  penalties/{userId_day_kind}  { userId, day, kind, amount, seen, createdAt }
//  clock/{uid}     служебный документ для сверки времени с сервером

export const state = {
  ready: false,     // закончилась ли проверка входа
  user: null,       // { role: "santa" | "sister", id, name, email }
  tab: null,        // текущая вкладка
  shop: { open: false, opensAt: null, openedAt: null },
  shopOpen: false,
  users: [],        // сёстры и их баланс
  tasks: [],        // постоянные дела (без времени)
  gifts: [],        // публичные данные подарков (цена)
  giftSecrets: [],  // названия подарков (видны после открытия магазина)
  orders: [],
  ideas: [],
  items: [],        // тесты, задания и викторины по дням
  blocks: [],       // начатые блоки
  penalties: [],    // штрафы
  hints: {},        // подсказки: { id вопроса: текст }
  drafts: {},       // выбранные, но ещё не отправленные фото: { id задания: [jpeg...] }
  clockOk: false,   // сверились ли с серверным временем
  modal: null,      // открытое окно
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

```js
// Общее состояние приложения: одно место, где хранятся все данные.
// Когда данные меняются, экран перерисовывается.
//
// Модель данных (Firestore):
//  items/{id}      вопросы теста, задания и вопросы викторины на конкретный день
//                  kind: "test" | "task" | "quiz"; userId; day "ГГГГ-ММ-ДД" (Челябинск);
//                  title; description; reward; opensAt и closesAt (мс, окно блока);
//                  createdAt; status: new | wait | ok | no
//                  тест: hasHint, hintBought, answer, answeredAt
//                  задание: photoCount, submittedAt
//                  викторина: options, correct, chosen, ok
//  hints/{itemId}  текст подсказки (сестра читает только после покупки)
//  photos/{id}     фото к заданию: itemId, userId, data (сжатый JPEG), createdAt
//  blocks/{userId_day_kind}     «Начать» нажато
//  penalties/{userId_day_kind}  штрафы (чтобы не списать дважды)
//  clock/{uid}     служебный документ для сверки с серверным временем

export const state = {
  ready: false,      // закончилась ли проверка входа
  user: null,        // { role: "santa" | "sister", id, name, email }
  tab: null,         // текущая вкладка
  shop: { open: false, opensAt: null, openedAt: null },
  shopOpen: false,
  users: [],         // сёстры и их баланс
  tasks: [],         // постоянные дела (без времени)
  gifts: [],         // публичные данные подарков (цена)
  giftSecrets: [],   // названия подарков (видны после открытия магазина)
  orders: [],
  ideas: [],
  items: [],         // тесты, задания и викторины по дням
  blocks: [],        // начатые блоки
  penalties: [],     // штрафы
  hints: {},         // подсказки: { id вопроса: текст }
  drafts: {},        // выбранные, но ещё не отправленные фото: { id задания: [jpeg...] }
  clockOk: false,    // сверились ли с серверным временем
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
```

---

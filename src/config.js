// ─────────────────────────────────────────────────────────────
//  НАСТРОЙКИ FIREBASE
//  Пока поля пустые, приложение работает в ДЕМО-режиме:
//  данные хранятся только на этом устройстве и сёстрам не видны.
//  Как заполнить — см. README.md, шаг 1.
// ─────────────────────────────────────────────────────────────
export const firebaseConfig = {
  apiKey: "AIzaSyCXYO8ti5iLFTU7UDoHh9oSk4c94gaAocA",
  authDomain: "ded-moroz-ec556.firebaseapp.com",
  projectId: "ded-moroz-ec556",
  storageBucket: "ded-moroz-ec556.firebasestorage.app",
  messagingSenderId: "17026560373",
  appId: "1:17026560373:web:039e06616620848e39633c",
};

// Сёстры (id нельзя менять после запуска, имя — можно в любой момент)
export const SISTERS = [
  { id: "dasha", name: "Даша", emoji: "❄️" },
  { id: "veronika", name: "Вероника", emoji: "⭐" },
];

// Примеры, которые создаются при первом запуске Деда Мороза.
// Потом всё это можно менять и удалять прямо в приложении.
export const EXAMPLE_TASKS = [
  { title: "Помыть посуду", reward: 5 },
  { title: "Убраться в комнате", reward: 10 },
  { title: "Вынести мусор", reward: 3 },
];
export const EXAMPLE_GIFTS = [
  { emoji: "🍫", title: "Шоколадка", price: 10 },
  { emoji: "🍿", title: "Вечер кино с попкорном", price: 25 },
  { emoji: "🍕", title: "Выбор ужина", price: 30 },
  { emoji: "☕", title: "Поход в кафе", price: 50 },
];

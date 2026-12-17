// Настройки приложения «Дед Мороз»

export const firebaseConfig = {
  apiKey: "AIzaSyCXYO8ti5iLFTU7UDoHh9oSk4c94gaAocA",
  authDomain: "ded-moroz-ec556.firebaseapp.com",
  projectId: "ded-moroz-ec556",
  storageBucket: "ded-moroz-ec556.firebasestorage.app",
  messagingSenderId: "17026560373",
  appId: "1:17026560373:web:039e06616620848e39633c",
};

// Все времена в приложении считаются по Челябинску (UTC+5)
export const TZ = "Asia/Yekaterinburg";

// Аккаунт Деда Мороза
export const SANTA = {
  email: "ded@dedmoroz.app",
  name: "Дед Мороз",
};

// Сёстры
export const SISTERS = [
  { id: "dasha", name: "Даша", email: "dasha@dedmoroz.app" },
  { id: "veronika", name: "Вероника", email: "veronika@dedmoroz.app" },
];

// Примеры заданий (создаются один раз при первом входе Деда Мороза)
export const EXAMPLE_TASKS = [
  { title: "Помыть посуду", description: "Вымыть всю посуду после ужина", reward: 5, emoji: "🍽️" },
  { title: "Убраться в комнате", description: "Пыль, пол, порядок на столе", reward: 10, emoji: "🧹" },
  { title: "Вынести мусор", description: "Вынести все пакеты с мусором", reward: 3, emoji: "🗑️" },
];

// Примеры подарков (создаются один раз при первом входе Деда Мороза)
export const EXAMPLE_GIFTS = [
  { title: "Шоколадка", description: "Любимая плитка шоколада", price: 20, emoji: "🍫" },
  { title: "Поход в кино", description: "Билеты в кино на двоих", price: 100, emoji: "🎬" },
];

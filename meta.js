'use strict';
const ACHIEVEMENTS = [
  ['first', 'Первая партия', 'Сыграйте с живым соперником', 5, u => u.games >= 1],
  ['win1', 'Первая победа', 'Не останьтесь дураком', 5, u => u.wins >= 1],
  ['win10', 'Опытный игрок', '10 побед', 10, u => u.wins >= 10],
  ['win50', 'Мастер', '50 побед', 30, u => u.wins >= 50],
  ['win100', 'Легенда', '100 побед', 50, u => u.wins >= 100],
  ['games25', 'Завсегдатай', '25 партий', 10, u => u.games >= 25],
  ['rich', 'Богач', 'Накопите 10 000', 20, u => u.money >= 10000],
  ['friend', 'Душа компании', 'Добавьте друга', 5, u => u.friends.length >= 1],
  ['level5', 'Пятый уровень', 'Достигните 5 уровня', 15, u => level(u.xp) >= 5],
];
const ITEMS = [
  { id: 'back-green', name: 'Рубашка «Классика»', price: 0 },
  { id: 'back-red', name: 'Рубашка «Рубин»', price: 20 },
  { id: 'back-blue', name: 'Рубашка «Сапфир»', price: 20 },
  { id: 'back-gold', name: 'Рубашка «Золото»', price: 60 },
  { id: 'table-blue', name: 'Синий стол', price: 0 },
  { id: 'table-green', name: 'Зелёное сукно', price: 30 },
  { id: 'table-night', name: 'Ночной стол', price: 30 },
];
const level = xp => 1 + Math.floor(Math.sqrt(xp / 50));

function checkAchievements(u) {
  const got = [];
  for (const [id, title, , gold, ok] of ACHIEVEMENTS) {
    if (!u.ach.includes(id) && ok(u)) { u.ach.push(id); u.gold += gold; got.push(title); }
  }
  return got;
}
function profile(u) {
  const today = new Date().toISOString().slice(0, 10);
  const { name, money, gold, xp, games, wins, losses, draws, history, friends, items, back, felt, ach } = u;
  const lv = level(xp);
  return {
    name, money, gold, xp, games, wins, losses, draws, history, friends, items, back, felt,
    level: lv, xpFrom: 50 * (lv - 1) ** 2, xpTo: 50 * lv ** 2, daily: u.daily !== today,
    achievements: ACHIEVEMENTS.map(([id, title, text, reward]) => ({ id, title, text, reward, done: ach.includes(id) })),
    shop: ITEMS,
  };
}
module.exports = { ITEMS, level, checkAchievements, profile };

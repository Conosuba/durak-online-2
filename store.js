'use strict';
// Хранение профилей: JSON-файл с атомарной записью; пароли — только в виде scrypt-хеша.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const file = path.join(dir, 'db.json');
fs.mkdirSync(dir, { recursive: true });
let db = { users: {} };
if (fs.existsSync(file)) db = JSON.parse(fs.readFileSync(file, 'utf8'));

let timer = null;
function flush() {
  clearTimeout(timer); timer = null;
  fs.writeFileSync(file + '.tmp', JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}
const save = () => { timer ||= setTimeout(flush, 500); };

const hash = (pass, salt) => crypto.scryptSync(pass, salt, 32).toString('hex');
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const key = name => 'u:' + name.trim().toLowerCase();
const get = name => db.users[key(name)];
const all = () => Object.values(db.users);

function newToken(u) {
  const t = crypto.randomBytes(24).toString('hex');
  u.tokens = [...(u.tokens || []).slice(-4), sha(t)];
  save();
  return t;
}
function register(name, pass) {
  name = String(name || '').trim();
  if (!/^[\p{L}\p{N}_\- ]{2,16}$/u.test(name)) return { error: 'Ник: 2–16 букв или цифр' };
  if (String(pass || '').length < 4) return { error: 'Пароль: минимум 4 символа' };
  if (get(name)) return { error: 'Такой ник уже занят' };
  const salt = crypto.randomBytes(16).toString('hex');
  const u = db.users[key(name)] = {
    name, salt, pass: hash(String(pass), salt), money: 1000, gold: 25, xp: 0,
    games: 0, wins: 0, losses: 0, draws: 0, history: [], ach: [], friends: [],
    items: ['back-green', 'table-blue'], back: 'back-green', felt: 'table-blue', daily: '',
  };
  return { user: u, token: newToken(u) };
}
function login(name, pass) {
  const u = get(String(name || ''));
  if (!u || !crypto.timingSafeEqual(Buffer.from(u.pass, 'hex'), Buffer.from(hash(String(pass || ''), u.salt), 'hex'))) return { error: 'Неверный ник или пароль' };
  return { user: u, token: newToken(u) };
}
function resume(token) {
  const h = sha(String(token || ''));
  const u = all().find(x => x.tokens?.includes(h));
  return u ? { user: u, token } : { error: 'expired' };
}
module.exports = { register, login, resume, get, all, save, flush };

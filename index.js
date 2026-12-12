'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');
const { Game, maxPlayers, botAction } = require('./engine');
const store = require('./store');
const { ITEMS, level, checkAchievements, profile } = require('./meta');

const PORT = process.env.PORT || 3000;
const root = path.join(__dirname, '..');
const TURN = { normal: 45000, fast: 20000 };
const BOT_DELAY = Number(process.env.BOT_DELAY || 900);
const GO_DELAY = Number(process.env.GO_DELAY || 3000);
const CONFIRM_DELAY = Number(process.env.CONFIRM_DELAY || 30000);
const rooms = new Map();
const online = new Map(); // имя -> сокет

// ---------- статика ----------
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const server = http.createServer((req, res) => {
  let url = req.url.split('?')[0];
  if (url === '/') url = '/index.html';
  const [base, rel] = url.startsWith('/fonts/')
    ? [path.join(root, 'node_modules/@fontsource/lobster/files'), url.slice(7)]
    : [path.join(root, 'public'), url.slice(1)];
  const file = path.join(base, path.normalize('/' + rel));
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': (types[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
});

// ---------- общие помощники ----------
const send = (ws, msg) => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); };
const toast = (ws, text) => send(ws, { t: 'toast', text });
const sendMe = u => send(online.get(u.name), { t: 'me', me: profile(u) });
const roomOf = name => [...rooms.values()].find(r => r.seats.some(s => s.name === name && !s.left));

function roomInfo(r) {
  return { id: r.id, opts: r.opts, private: !!r.password, playing: !!r.game, names: r.seats.map(s => s.name) };
}
const roomList = () => [...rooms.values()].map(roomInfo);
let listTimer = null;
function broadcastList() {
  listTimer ||= setTimeout(() => {
    listTimer = null;
    const rooms_ = roomList();
    for (const ws of online.values()) send(ws, { t: 'rooms', rooms: rooms_, online: online.size });
  }, 100);
}

function sendRoom(r) {
  checkStart(r);
  for (const s of r.seats) {
    if (s.bot || s.left) continue;
    send(online.get(s.name), {
      t: 'room', id: r.id, opts: r.opts, you: s.name, private: !!r.password, friendly: r.friendly,
      seats: r.seats.map(x => {
        const u = !x.bot && store.get(x.name);
        return { name: x.name, bot: x.bot, ready: x.ready, online: x.bot || online.has(x.name), left: x.left, level: u ? level(u.xp) : 1 };
      }),
      game: r.game ? r.game.view(s.name) : null,
      left: r.deadline ? Math.max(0, r.deadline - Date.now()) : 0,
      turn: TURN[r.opts.speed],
      result: r.result,
      start: r.startKind ? { kind: r.startKind, left: Math.max(0, r.startAt - Date.now()) } : null,
    });
  }
}

// ---------- комнаты и партии ----------
function parseOpts(o = {}) {
  const deck = [24, 36, 52].includes(o.deck) ? o.deck : 36;
  const jokers = !!o.jokers;
  const players = Math.max(2, Math.min(maxPlayers(deck, jokers), o.players | 0 || 2));
  return {
    deck, jokers, players,
    stake: Math.max(100, Math.min(10_000_000, Math.round(Number(o.stake) || 100))),
    speed: o.speed === 'fast' ? 'fast' : 'normal',
    transfer: !!o.transfer,
    throwIn: ['all', 'neighbors', 'none'].includes(o.throwIn) ? o.throwIn : 'all',
    draw: !!o.draw,
  };
}
const seat = name => ({ name, bot: false, ready: false, left: false });

function createRoom(u, opts, password) {
  const r = { id: crypto.randomBytes(4).toString('hex'), opts: parseOpts(opts), password: String(password || '').slice(0, 20), seats: [seat(u.name)], game: null, timers: [], friendly: false, result: null };
  rooms.set(r.id, r);
  return r;
}
function join(ws, u, r, password, invited) {
  if (!r) return toast(ws, 'Комната уже закрыта');
  if (roomOf(u.name)) return toast(ws, 'Вы уже за столом');
  if (r.game || r.seats.length >= r.opts.players) return toast(ws, 'Свободных мест нет');
  if (r.password && !invited && password !== r.password) return send(ws, { t: 'password', id: r.id, wrong: !!password });
  if (!r.friendly && u.money < r.opts.stake) return toast(ws, 'Не хватает денег на ставку');
  r.seats.push(seat(u.name));
  r.result = null;
  sendRoom(r); broadcastList();
}
function leave(name) {
  const r = roomOf(name);
  if (!r) return;
  const s = r.seats.find(x => x.name === name);
  if (r.game) { s.left = true; schedule(r); }
  else r.seats.splice(r.seats.indexOf(s), 1);
  send(online.get(name), { t: 'left' });
  if (!r.seats.some(x => !x.bot && !x.left)) { clearTimers(r); stopStart(r); settleAbandoned(r); rooms.delete(r.id); }
  else sendRoom(r);
  broadcastList();
}
// Все люди ушли посреди партии: ставки возвращаются.
function settleAbandoned(r) {
  for (const [name, stake] of Object.entries(r.paid || {})) { const u = store.get(name); u.money += stake; sendMe(u); }
  r.paid = {}; store.save();
}

function stopStart(r) { clearTimeout(r.startTimer); r.startKind = null; }
// Полный стол: 30 секунд на «Готов»; все готовы — отсчёт 3 секунды и раздача.
function checkStart(r) {
  const full = !r.game && rooms.get(r.id) === r && r.seats.length === r.opts.players;
  const kind = !full ? null : r.seats.every(s => s.ready) ? 'go' : r.seats.filter(s => !s.bot).length > 1 ? 'confirm' : null;
  if (kind === (r.startKind || null)) return;
  stopStart(r);
  if (!kind) return;
  const delay = kind === 'go' ? GO_DELAY : CONFIRM_DELAY;
  r.startKind = kind; r.startAt = Date.now() + delay;
  r.startTimer = setTimeout(() => {
    r.startKind = null;
    if (kind === 'go') { tryStart(r); if (rooms.has(r.id)) sendRoom(r); return; }
    for (const s of r.seats.filter(x => !x.bot && !x.ready)) {
      toast(online.get(s.name), 'Вы не подтвердили готовность и покинули стол');
      leave(s.name);
    }
  }, delay);
}

function tryStart(r) {
  if (r.game || r.seats.length !== r.opts.players || !r.seats.every(s => s.ready)) return;
  const stake = r.friendly ? 0 : r.opts.stake;
  const poor = r.seats.filter(s => !s.bot && store.get(s.name).money < stake);
  if (poor.length) { poor.forEach(s => { s.ready = false; toast(online.get(s.name), 'Не хватает денег на ставку'); }); return; }
  r.paid = {};
  for (const s of r.seats) if (!s.bot && stake) { const u = store.get(s.name); u.money -= stake; r.paid[s.name] = stake; sendMe(u); }
  stopStart(r);
  r.game = new Game({ ...r.opts, players: r.seats.map(s => s.name) });
  r.result = null;
  store.save();
  schedule(r); broadcastList();
}

function clearTimers(r) { r.timers.forEach(clearTimeout); r.timers = []; r.deadline = 0; }

/** После каждого изменения: новый таймер хода и ходы ботов/ушедших. */
function schedule(r) {
  clearTimers(r);
  const g = r.game;
  if (!g) return;
  if (g.finished) return finish(r);
  const actors = g.actors();
  r.deadline = Date.now() + TURN[r.opts.speed];
  r.timers.push(setTimeout(() => {
    for (const p of actors) g.autoMove(p);
    schedule(r); sendRoom(r);
  }, TURN[r.opts.speed]));
  const auto = actors.find(p => { const s = r.seats.find(x => x.name === p); return s.bot || s.left; });
  if (auto) r.timers.push(setTimeout(() => {
    const a = botAction(g, auto);
    if (!(a && g.act(auto, a))) g.autoMove(auto);
    schedule(r); sendRoom(r);
  }, BOT_DELAY));
}

function finish(r) {
  const g = r.game;
  const humans = r.seats.filter(s => !s.bot);
  const pot = Object.values(r.paid || {}).reduce((a, b) => a + b, 0);
  const winners = r.seats.filter(s => s.name !== g.fool);
  const share = pot && g.fool ? Math.floor(pot / winners.length) : 0;
  const prize = {};
  for (const s of humans) {
    const u = store.get(s.name);
    const res = !g.fool ? 'draw' : g.fool === s.name ? 'loss' : 'win';
    let money = -(r.paid?.[s.name] || 0);
    if (pot) {
      if (!g.fool) { u.money += r.paid[s.name]; money = 0; }
      else if (res === 'win' && !s.left) { u.money += share; money += share; }
    }
    prize[s.name] = money;
    if (!r.friendly) { u.games++; u[{ win: 'wins', loss: 'losses', draw: 'draws' }[res]]++; }
    u.xp += r.friendly ? 5 : res === 'win' ? 25 : 8;
    u.history.unshift({ at: Date.now(), res, money, friendly: r.friendly, with: r.seats.filter(x => x !== s).map(x => x.name) });
    u.history.length = Math.min(u.history.length, 15);
    const got = checkAchievements(u);
    if (got.length) toast(online.get(u.name), 'Достижение: ' + got.join(', '));
    sendMe(u);
  }
  r.result = { fool: g.fool, prize };
  r.paid = {};
  r.game = null;
  r.seats = r.seats.filter(s => !s.left && (s.bot || online.has(s.name)));
  r.seats.forEach(s => { s.ready = s.bot; });
  if (!r.seats.some(s => !s.bot)) rooms.delete(r.id);
  store.save(); broadcastList();
}

// ---------- сообщения ----------
function onAuth(ws, res) {
  if (res.error) return send(ws, { t: 'authError', error: res.error });
  const u = res.user;
  const old = online.get(u.name);
  if (old && old !== ws) { old.user = null; send(old, { t: 'kicked' }); old.close(); }
  ws.user = u.name;
  online.set(u.name, ws);
  send(ws, { t: 'auth', token: res.token });
  sendMe(u);
  send(ws, { t: 'rooms', rooms: roomList(), online: online.size });
  const r = roomOf(u.name);
  if (r) sendRoom(r); else send(ws, { t: 'left' });
  broadcastList();
}

const handlers = {
  create(ws, u, m) {
    if (roomOf(u.name)) return toast(ws, 'Вы уже за столом');
    if (parseOpts(m.opts).stake > u.money) return toast(ws, 'Не хватает денег на ставку');
    const r = createRoom(u, m.opts, m.password);
    sendRoom(r); broadcastList();
  },
  join: (ws, u, m) => join(ws, u, rooms.get(m.id), String(m.password || '')),
  quick(ws, u) {
    if (roomOf(u.name)) return sendRoom(roomOf(u.name));
    const r = [...rooms.values()].find(x => !x.password && !x.game && !x.friendly && x.seats.length < x.opts.players && x.opts.stake <= u.money);
    if (r) return join(ws, u, r);
    handlers.create(ws, u, { opts: { stake: 100, players: 2, deck: 36, draw: true } });
  },
  train(ws, u, m) {
    if (roomOf(u.name)) return;
    const r = createRoom(u, m.opts || { players: 3, deck: 36 }, crypto.randomUUID().slice(0, 20));
    while (r.seats.length < r.opts.players) handlers.addBot(ws, u);
  },
  addBot(ws, u) {
    const r = roomOf(u.name);
    if (!r || r.game || r.seats[0].name !== u.name || r.seats.length >= r.opts.players) return;
    let n = 1;
    while (r.seats.some(s => s.name === 'Бот ' + n)) n++;
    r.friendly = true; // за столом с ботами ставки не списываются
    r.result = null;
    r.seats.push({ name: 'Бот ' + n, bot: true, ready: true, left: false });
    sendRoom(r); broadcastList();
  },
  ready(ws, u) {
    const r = roomOf(u.name);
    if (!r || r.game) return;
    const s = r.seats.find(x => x.name === u.name);
    s.ready = !s.ready; r.result = null;
    sendRoom(r);
  },
  leave: (ws, u) => leave(u.name),
  act(ws, u, m) {
    const r = roomOf(u.name);
    if (!r?.game || !m.a) return;
    if (!r.game.act(u.name, { type: m.a.type, card: m.a.card, target: m.a.target })) { toast(ws, 'Так ходить нельзя'); return sendRoom(r); }
    schedule(r); sendRoom(r);
  },
  chat(ws, u, m) {
    const r = roomOf(u.name);
    const text = String(m.text || '').trim().slice(0, 120);
    if (!r || !text || Date.now() - (ws.lastChat || 0) < 700) return;
    ws.lastChat = Date.now();
    for (const s of r.seats) if (!s.bot && !s.left) send(online.get(s.name), { t: 'chat', from: u.name, text });
  },
  friendAdd(ws, u, m) {
    const f = store.get(String(m.name || ''));
    if (!f || f === u) return toast(ws, 'Игрок не найден');
    if (!u.friends.includes(f.name) && u.friends.length < 100) u.friends.push(f.name);
    checkAchievements(u); store.save(); sendMe(u); handlers.friends(ws, u);
  },
  friendDel(ws, u, m) { u.friends = u.friends.filter(n => n !== m.name); store.save(); sendMe(u); handlers.friends(ws, u); },
  friends(ws, u) { send(ws, { t: 'friends', list: u.friends.map(name => ({ name, online: online.has(name), level: level(store.get(name)?.xp || 0) })) }); },
  invite(ws, u, m) {
    const r = roomOf(u.name);
    if (!r) return toast(ws, 'Сначала сядьте за стол');
    if (!u.friends.includes(m.name) || !online.has(m.name)) return toast(ws, 'Друг не в сети');
    r.invited = (r.invited || new Set()).add(m.name);
    send(online.get(m.name), { t: 'invite', from: u.name, id: r.id, stake: r.friendly ? 0 : r.opts.stake });
    toast(ws, 'Приглашение отправлено');
  },
  accept(ws, u, m) { const r = rooms.get(m.id); join(ws, u, r, '', r?.invited?.has(u.name)); },
  top(ws) {
    const list = store.all().sort((a, b) => b.wins - a.wins || b.xp - a.xp).slice(0, 50).map(x => ({ name: x.name, wins: x.wins, games: x.games, level: level(x.xp) }));
    send(ws, { t: 'top', list });
  },
  daily(ws, u) {
    const today = new Date().toISOString().slice(0, 10);
    if (u.daily === today) return toast(ws, 'Бонус уже получен');
    u.daily = today; u.money += 200; u.gold += 5;
    store.save(); sendMe(u); toast(ws, 'Бонус: +200 денег и +5 монет');
  },
  item(ws, u, m) {
    const it = ITEMS.find(x => x.id === m.id);
    if (!it) return;
    if (!u.items.includes(it.id)) {
      if (u.gold < it.price) return toast(ws, 'Не хватает монет');
      u.gold -= it.price; u.items.push(it.id);
    }
    u[it.id.startsWith('back-') ? 'back' : 'felt'] = it.id;
    store.save(); sendMe(u);
  },
};

const wss = new WebSocketServer({ server, maxPayload: 4096 });
wss.on('connection', ws => {
  ws.alive = true; ws.budget = 40; ws.tries = 0;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('message', raw => {
    if (--ws.budget < 0) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    try {
      if (['register', 'login', 'resume'].includes(m.t)) {
        if (++ws.tries > 10) return ws.close();
        return onAuth(ws, m.t === 'resume' ? store.resume(m.token) : store[m.t](m.name, m.password));
      }
      const u = ws.user && store.get(ws.user);
      if (u && Object.hasOwn(handlers, m.t)) handlers[m.t](ws, u, m);
    } catch (e) { console.error(e); }
  });
  ws.on('close', () => {
    const name = ws.user;
    if (!name || online.get(name) !== ws) return;
    online.delete(name);
    const r = roomOf(name);
    if (r) {
      sendRoom(r);
      // В партии место держится (ходит таймер); в ожидании освобождается через 30 секунд.
      setTimeout(() => { if (!online.has(name) && roomOf(name) && !roomOf(name).game) leave(name); }, 30000).unref();
    }
    broadcastList();
  });
});
setInterval(() => { for (const ws of wss.clients) ws.budget = 40; }, 2000).unref();
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping(); } } }, 15000).unref();
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
  for (const r of rooms.values()) settleAbandoned(r);
  store.flush(); process.exit(0);
});
server.listen(PORT, () => console.log(`Дурак Онлайн: http://localhost:${PORT}`));

'use strict';
const $ = s => document.querySelector(s);

// ---------- бренд ----------
const GAME_ASSETS = { logo: '/assets/images/durak-logo.webp' };
const GameLogo = (className = '') => `<img src="${GAME_ASSETS.logo}" alt="Дурак Онлайн" class="game-logo ${className}" draggable="false">`;
const app = $('#app');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ls = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('durak.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('durak.' + k, JSON.stringify(v)); } catch {} },
};
const cfg = ls.get('cfg', { sound: true, anim: true, dark: false, chat: true });
let ws, me, rooms = [], online = 0, room = null, page = 'menu', friends = [], top50 = [], authError = '';
const filter = { stake: 0, players: 0, mode: 'any' };
const form = ls.get('form', { stake: 100, players: 3, deck: 36, speed: 'normal', transfer: false, throwIn: 'neighbors', draw: false, jokers: false, private: false });

// ---------- сеть ----------
const send = (t, data = {}) => ws?.readyState === 1 && ws.send(JSON.stringify({ t, ...data }));
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => { const token = ls.get('token'); if (token) send('resume', { token }); else render(); };
  ws.onmessage = e => { const m = JSON.parse(e.data); on[m.t]?.(m); };
  ws.onclose = () => { if (ws.dead) return; toast('Нет связи, переподключаемся…'); setTimeout(connect, 1500); };
}
const on = {
  auth: m => { ls.set('token', m.token); authError = ''; },
  authError: m => { ls.set('token', null); me = null; authError = m.error === 'expired' ? '' : m.error; render(); },
  kicked: () => { ws.dead = true; me = null; room = null; authError = 'Вы вошли с другого устройства'; render(); },
  me: m => {
    const first = !me; me = m.me;
    document.body.className = `${me.back} ${me.felt} ${cfg.dark ? 'dark' : ''}`;
    if (first || (!room && !['create', 'rules', 'auth'].includes(page))) render();
  },
  rooms: m => { rooms = m.rooms; online = m.online; if (!room && ['open', 'private'].includes(page)) render(); },
  room: m => {
    const prev = room;
    if (!m.game && prev?.game && m.result) showResult(m.result, m.you);
    if (!prev || prev.id !== m.id) { app.innerHTML = ''; closeModal(); seen = new Set(); }
    else if (!m.game && m.seats.length > prev.seats.length) sfx('turn');
    room = m; room.end = Date.now() + m.left;
    room.startEnd = m.start ? Date.now() + m.start.left : 0;
    if (m.game && (!prev?.game || prev.game.bouts !== m.game.bouts || prev.game.table.length !== m.game.table.length)) sfx('card');
    if (m.game && m.game.actors.includes(m.you) && !prev?.game?.actors.includes(m.you)) sfx('turn');
    renderTable();
  },
  left: () => { if (!room) return; room = null; sel = null; page = 'menu'; app.innerHTML = ''; render(); },
  toast: m => toast(m.text),
  friends: m => { friends = m.list; if (page === 'friends' && !room) render(); else if (room) inviteModal(); },
  top: m => { top50 = m.list; if (page === 'top') render(); },
  chat: m => { if (cfg.chat) { say[m.from] = { text: m.text, until: Date.now() + 4000 }; sfx('turn'); renderTable(); setTimeout(renderTable, 4100); } },
  password: m => modal(`<h2>Пароль комнаты</h2>${m.wrong ? '<p>Неверный пароль</p>' : ''}<form data-form="pass" data-id="${esc(m.id)}"><input class="field" name="password" type="password" autofocus><p><br><button class="btn">Войти</button></p></form><button data-do="close">Отмена</button>`),
  invite: m => modal(`<h2>${esc(m.from)} зовёт за стол</h2><p>Ставка: ${m.stake ? fmt(m.stake) : 'без ставки'}</p><button class="btn" data-do="accept" data-id="${esc(m.id)}">Играть</button><button data-do="close">Отказаться</button>`),
};

// ---------- звуки ----------
let ac;
function sfx(kind) {
  if (!cfg.sound) return;
  try {
    ac ||= new AudioContext();
    const t = ac.currentTime, gain = ac.createGain(); gain.connect(ac.destination);
    if (kind === 'card') {
      const buf = ac.createBuffer(1, ac.sampleRate * .09, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
      const src = ac.createBufferSource(); src.buffer = buf; gain.gain.value = .35; src.connect(gain); src.start();
    } else {
      (kind === 'win' ? [523, 659, 784, 1047] : [660, 880]).forEach((f, i) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = f; o.connect(g); g.connect(ac.destination);
        g.gain.setValueAtTime(.12, t + i * .12); g.gain.exponentialRampToValueAtTime(.001, t + i * .12 + .25);
        o.start(t + i * .12); o.stop(t + i * .12 + .26);
      });
    }
  } catch {}
}

// ---------- помощники интерфейса ----------
const fmt = n => n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? +(n / 1e3).toFixed(1) + 'K' : String(n).replace(/\B(?=(\d{3})+$)/g, ' ');
let toastT;
function toast(text) { const el = $('#toast'); el.textContent = text; el.className = 'show'; clearTimeout(toastT); toastT = setTimeout(() => el.className = '', 2600); }
const modal = html => { $('#modal').innerHTML = `<div class="box">${html}</div>`; };
const closeModal = () => { $('#modal').innerHTML = ''; };
const avatar = (name, lv) => {
  const h = [...name].reduce((a, c) => a * 31 + c.codePointAt(0), 7) % 360;
  return `<div class="ava" style="background:linear-gradient(135deg,hsl(${h} 60% 55%),hsl(${(h + 60) % 360} 55% 35%))">${name.startsWith('Бот ') ? '🤖' : esc([...name][0].toUpperCase())}${lv ? `<small>${lv}</small>` : ''}</div>`;
};
const modeIcons = o => `<span class="icons"><span title="Колода">${o.deck}</span><span title="${o.transfer ? 'переводной' : 'подкидной'}">${o.transfer ? '↻' : '➜'}</span><span title="подкидывают">${{ all: '✳', neighbors: '⇆', none: '⊘' }[o.throwIn]}</span><span title="${o.draw ? 'ничья' : 'классика'}">${o.draw ? '⁚' : '♟'}</span>${o.jokers ? '<span title="джокеры">★</span>' : ''}${o.speed === 'fast' ? '<span title="быстрая">»</span>' : ''}</span>`;
const head = (title, back) => `<header>${back ? '<button class="back" data-go="menu" aria-label="Назад">‹</button>' : ''}${title}</header>`;
const nav = () => `<nav>${[['menu', '♣', '', 'Профиль'], ['open', '♥', 'r', 'Открытые'], ['private', '♠', '', 'Приватные'], ['create', '♦', 'r', 'Создать игру']]
  .map(([p, s, r, label]) => `<button data-go="${p}" class="${page === p ? 'on' : ''}"><i class="${r}">${s}<b>${{ menu: '☺', open: '⌕', private: '🔒', create: '+' }[p]}</b></i>${label}</button>`).join('')}</nav>`;
const seg = (key, options) => `<div class="seg">${options.map(([v, label, off]) => `<button data-set="${key}" data-v='${JSON.stringify(v)}' class="${form[key] === v ? 'on' : ''}" ${off ? 'disabled' : ''}>${label}</button>`).join('')}</div>`;
const STAKES = [100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, 2500000, 5000000, 10000000];

// ---------- экраны ----------
const screens = {
  menu: () => `<header class="script">${esc(me.name)}</header><div class="hero"><button data-go="profile">${avatar(me.name, me.level)}</button>
    <div style="flex:1">Уровень ${me.level}<div class="bar" style="background:#8883"><i style="width:${100 * (me.xp - me.xpFrom) / (me.xpTo - me.xpFrom)}%"></i></div><small>${me.xp} / ${me.xpTo} опыта</small></div>
    <div class="money">${fmt(me.gold)} 🪙<br>${fmt(me.money)} 💵</div></div>
    <div class="body">${GameLogo('menu-logo')}<div class="menu script"><button class="wide" data-do="quick"><em>▶</em>Быстрая игра</button>
    ${[['train', '🤖', 'Игра с ботами'], ['daily', '🎁', me.daily ? 'Бонус дня!' : 'Бонус получен'], ['tour', '⚑', 'Турниры'], ['news', 'ℹ', 'Новости'], ['friends', '👥', 'Друзья'], ['items', '◉', 'Предметы'], ['top', '♛', 'Доска почёта'], ['ach', '✪', `Достижения <small>${me.achievements.filter(a => a.done).length}/${me.achievements.length}</small>`], ['settings', '⚙', 'Настройки'], ['rules', '?', 'Правила']]
      .map(([p, i, l]) => `<button ${['train', 'daily'].includes(p) ? 'data-do' : 'data-go'}="${p}"><em>${i}</em><span>${l}</span></button>`).join('')}</div></div>${nav()}`,
  open: () => list(false),
  private: () => list(true),
  create: () => {
    const max = Math.min(6, Math.floor((form.deck + (form.jokers ? 2 : 0)) / 6));
    form.players = Math.min(form.players, max);
    const mode = (key, a, b) => `<div>${[a, b].map(([v, i, l]) => `<button data-set="${key}" data-v='${JSON.stringify(v)}' class="${form[key] === v ? 'on' : ''}"><b>${i}</b>${l}</button>`).join('')}</div>`;
    return `${head('Создать игру')}<div class="body"><div class="pad">
    <h2>Ваша ставка: <span id="stakev">${fmt(form.stake)}</span> 💵</h2><input type="range" min="0" max="${STAKES.length - 1}" value="${STAKES.indexOf(form.stake)}" data-stake aria-label="Ставка">
    <h2>Игроки</h2>${seg('players', [2, 3, 4, 5, 6].map(n => [n, n, n > max]))}
    <div style="display:flex;gap:10px"><div style="flex:3"><h2>Колода</h2>${seg('deck', [[24, 24], [36, 36], [52, 52]])}</div><div style="flex:2"><h2>Скорость</h2>${seg('speed', [['normal', '▶'], ['fast', '▶▶']])}</div></div>
    <h2>Режимы игры</h2><div class="modes">${mode('transfer', [false, '➜', 'подкидной'], [true, '↻', 'переводной'])}${mode('throwIn', ['neighbors', '⇆', 'соседи'], ['all', '✳', 'все'])}${mode('jokers', [false, '♠', 'без джокеров'], [true, '★', 'джокеры'])}${mode('draw', [false, '♟', 'классика'], [true, '⁚', 'ничья'])}</div>
    <button class="chip ${form.throwIn === 'none' ? 'on' : ''}" data-set="throwIn" data-v='"none"'>⊘ Запретить подкидывание</button>
    <button class="chip ${form.private ? 'on' : ''}" data-set="private" data-v="${!form.private}">🔒 Приватная игра</button>
    ${form.private ? '<input class="field" id="roompass" placeholder="Пароль комнаты" maxlength="20">' : ''}
    <p>🤝 Честная игра: все ходы проверяет сервер</p>
    <button class="btn script" data-do="create">Создать ▶</button></div></div>${nav()}`;
  },
  profile: () => `${head('Профиль', 1)}<div class="body"><div class="pad"><div style="margin:auto">${avatar(me.name, me.level)}</div><h2>${esc(me.name)}</h2>
    <div class="stats">${[['Уровень', me.level], ['Опыт', me.xp], ['Баланс', fmt(me.money)], ['Партий', me.games], ['Побед', me.wins], ['Поражений', me.losses], ['Ничьих', me.draws], ['% побед', me.games ? Math.round(100 * me.wins / me.games) : 0], ['Монет', me.gold]].map(([l, v]) => `<div><b>${v}</b>${l}</div>`).join('')}</div>
    <button class="btn ghost" data-go="ach">Достижения</button><h2>Последние игры</h2>
    ${me.history.map(h => `<div class="card-row"><div>${{ win: '🏆 Победа', loss: '🃏 Дурак', draw: '🤝 Ничья' }[h.res]}<small>${esc(h.with.join(', '))}${h.friendly ? ' · без ставок' : ''}</small></div><b>${h.money > 0 ? '+' : ''}${fmt(h.money)}</b></div>`).join('') || '<p>Пока нет партий</p>'}
    <button class="btn ghost" data-do="logout">Выйти из аккаунта</button></div></div>`,
  friends: () => `${head('Друзья', 1)}<div class="body"><div class="pad"><form data-form="friend"><input class="field" name="name" placeholder="Ник друга" maxlength="16"><p><br><button class="btn">Добавить</button></p></form>
    ${friends.map(f => `<div class="card-row">${avatar(f.name, f.level)}<div>${esc(f.name)}<small>${f.online ? '🟢 в сети' : '⚪ не в сети'}</small></div><button data-do="friendDel" data-name="${esc(f.name)}">✕</button></div>`).join('')}<p>Пригласить друга можно из-за стола кнопкой 👥.</p></div></div>`,
  items: () => `${head('Предметы', 1)}<div class="body"><div class="pad"><h2>${me.gold} 🪙</h2>${me.shop.map(i => {
    const used = me.back === i.id || me.felt === i.id, has = me.items.includes(i.id);
    return `<div class="card-row"><div>${i.name}<small>${has ? 'куплено' : i.price + ' 🪙'}</small></div><button class="btn" data-do="item" data-id="${i.id}" ${used ? 'disabled' : ''}>${used ? '✓' : has ? 'Выбрать' : 'Купить'}</button></div>`;
  }).join('')}</div></div>`,
  top: () => `${head('Доска почёта', 1)}<div class="body"><div class="pad">${top50.map((u, i) => `<div class="card-row"><b>${i + 1}</b>${avatar(u.name, u.level)}<div>${esc(u.name)}<small>${u.games} партий</small></div><b>${u.wins} 🏆</b></div>`).join('')}</div></div>`,
  ach: () => `${head('Достижения', 1)}<div class="body"><div class="pad">${me.achievements.map(a => `<div class="card-row" style="opacity:${a.done ? 1 : .55}"><b>${a.done ? '🏅' : '🔒'}</b><div>${a.title}<small>${a.text}</small></div>+${a.reward} 🪙</div>`).join('')}</div></div>`,
  tour: () => `${head('Турниры', 1)}<div class="body"><div class="pad"><div class="trophy">⚑</div><h2>Турниры в разработке</h2><p>В этой версии их ещё нет.</p></div></div>`,
  news: () => `${head('Новости', 1)}<div class="body"><div class="pad"><div class="card-row"><div>Версия 1.0<small>Открытые и приватные столы, переводной дурак, джокеры, друзья и достижения.</small></div></div></div></div>`,
  settings: () => `${head('Настройки', 1)}<div class="body"><div class="pad">${[['sound', 'Звук'], ['anim', 'Анимации'], ['dark', 'Тёмные панели'], ['chat', 'Чат за столом']].map(([k, l]) => `<button class="card-row" data-do="cfg" data-k="${k}"><div>${l}</div>${cfg[k] ? 'Вкл ✓' : 'Выкл'}</button>`).join('')}<button class="btn ghost" data-do="share">Поделиться игрой</button><p><small>Карты: колода «Атласные» — эскизы А. Шарлеманя (1862), векторные версии Д. Фомина и V. Bermel, <a style="color:#fff" href="cards/SOURCE.txt">LGPL 3.0</a></small></p></div></div>`,
  rules: () => `${head('Правила', 1)}<div class="body"><div class="pad" style="text-align:left;line-height:1.5">${[
    ['Цель', 'Избавиться от всех карт. Последний с картами — дурак.'],
    ['Раздача', 'По 6 карт. Нижняя карта колоды задаёт козырь. Первым ходит владелец младшего козыря.'],
    ['Бой', 'Карту бьют старшей той же масти или козырем. Подкидывать можно только достоинства, уже лежащие на столе, не больше 6 карт и не больше, чем осталось у защищающегося.'],
    ['Бито и взять', 'Если всё отбито и никто не подкидывает — «Бито». Если защищающийся берёт, он пропускает ход.'],
    ['Переводной', 'Пока ничего не отбито, можно положить карту того же достоинства и перевести атаку на следующего.'],
    ['Соседи / все', 'Подкидывают только соседи защищающегося или все игроки.'],
    ['Классика / ничья', 'Если атакующий и защищающийся одновременно остались без карт: в «ничьей» дурака нет, в «классике» дурак — защищавшийся.'],
    ['Джокеры', 'Красный джокер бьёт любую красную карту, чёрный — любую чёрную, даже козырь. Самого джокера побить нельзя.'],
    ['Таймер', 'Не успели: защищающийся берёт, атакующий ходит младшей картой.'],
  ].map(([h, t]) => `<div><h2>${h}</h2>${t}</div>`).join('')}</div></div>`,
};
function list(priv) {
  const shown = rooms.filter(r => r.private === priv && !r.playing && (!filter.stake || r.opts.stake <= filter.stake) && (!filter.players || r.opts.players === filter.players)
    && (filter.mode === 'any' || r.opts.transfer === (filter.mode === 'transfer')));
  const chips = (k, opts) => opts.map(([v, l]) => `<button class="chip ${filter[k] === v ? 'on' : ''}" data-filter="${k}" data-v='${JSON.stringify(v)}'>${l}</button>`).join('');
  return `${head(priv ? 'Приватные игры' : 'Открытые игры')}<div class="filters">${chips('stake', [[0, 'Любая ставка'], [500, '≤500'], [5000, '≤5K']])}${chips('players', [[0, 'Все столы'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']])}${chips('mode', [['any', 'Любой режим'], ['podkid', 'Подкидной'], ['transfer', 'Переводной']])}</div>
  <div class="body">${shown.map(r => `<button class="room" data-do="join" data-id="${r.id}"><h3>${priv ? '🔒 ' : ''}Стол: ${esc(r.names.join(', '))}</h3><div><span>${fmt(r.opts.stake)} 💵 ${r.names.length}/${r.opts.players} 👤</span>${modeIcons(r.opts)}<span>›</span></div></button>`).join('')
    || '<div class="pad"><p>Свободных столов нет</p><button class="btn" data-go="create">Создать свой</button></div>'}<p style="text-align:center;padding:8px;opacity:.7">В сети: ${online}</p></div>${nav()}`;
}
function render() {
  if (room) return;
  if (!me) {
    app.innerHTML = `<div class="body"><div class="pad" style="padding-top:4vh"><h1>${GameLogo('auth')}</h1>
    <form data-form="auth" class="pad"><input class="field" name="name" placeholder="Никнейм" maxlength="16" autocomplete="username" required><input class="field" name="password" type="password" placeholder="Пароль" autocomplete="current-password" required>
    <p>${esc(authError)}</p><button class="btn" value="login">Войти</button><button class="btn ghost" value="register">Создать аккаунт</button></form></div></div>`;
    return;
  }
  app.innerHTML = screens[page]();
}
function go(p) {
  page = p;
  if (p === 'friends') send('friends');
  if (p === 'top') send('top');
  render();
}

// ---------- игровой стол ----------
let sel = null;
let seen = new Set(); // кто уже за столом: анимируем только новичков
const say = {};
const ICON = {
  wait: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9"/></svg>',
  invite: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M18 6v7M14.500 9.5h7"/></svg>',
};
const cards = new Map(); // ключ -> элемент: карта «переезжает», а не пересоздаётся
const SUIT = { S: '♠', C: '♣', D: '♦', H: '♥' };
const RANK = { T: '10', J: 'В', Q: 'Д', K: 'К', A: 'Т' };
const isRed = c => c[1] === 'D' || c[1] === 'H' || c === 'XR';
// Лица карт — колода «Атласные» (см. cards/SOURCE.txt).
const face = c => `<img src="cards/${c}.webp" alt="${c[0] === 'X' ? 'Джокер' : (RANK[c[0]] || c[0]) + SUIT[c[1]]}" draggable="false">`;
function place(key, code, x, y, rot, z, from, cls = '') {
  let el = cards.get(key);
  const felt = $('#felt');
  const tf = `translate(${x}px,${y}px) rotate(${rot}deg)`;
  if (!el || el.parentNode !== felt) {
    el = document.createElement('div'); el.dataset.key = key;
    cards.set(key, el);
    el.className = 'c'; el.style.transform = from ? `translate(${from[0]}px,${from[1]}px)` : tf;
    felt.append(el); el.getBoundingClientRect();
  }
  if (el.dataset.code !== code) { el.dataset.code = code; el.innerHTML = code === '?' ? '' : face(code); }
  el.dataset.live = '1';
  el.className = `c ${code === '?' ? 'back' : isRed(code) ? 'red' : ''} ${cls}`;
  el.style.transform = tf; el.style.zIndex = z; el.style.opacity = 1;
  return el;
}
function renderTable() {
  if (!room) return;
  if (!$('#felt')) app.innerHTML = '<div id="felt"></div><div class="panel" id="panel"></div>';
  app.classList.toggle('noanim', !cfg.anim);
  const felt = $('#felt'), g = room.game, you = room.you;
  const W = felt.clientWidth, H = felt.clientHeight;
  const cw = Math.max(44, Math.min(92, W / 5, H / 6.2)), ch = cw * 1.45;
  felt.style.setProperty('--cw', cw + 'px');
  felt.querySelectorAll('.pl,.deckn,.hint,.top,.invite,.seatno').forEach(e => e.remove());
  cards.forEach(el => el.dataset.live = '');
  const add = html => felt.insertAdjacentHTML('beforeend', html);
  add(`<div class="top"><button data-do="leave" aria-label="Выйти">✕</button><div class="modes-top">${modeIcons(room.opts)}<small>${room.friendly ? 'без ставки' : 'ставка ' + fmt(room.opts.stake)}</small></div><span class="balance">${fmt(me.money)} 💵</span></div>`);

  // соперники по дуге, в порядке хода
  const meAt = room.seats.findIndex(s => s.name === you);
  const others = room.seats.slice(meAt + 1).concat(room.seats.slice(0, meAt));
  const slots = Math.max(room.opts.players - 1, others.length);
  const pos = {};
  const pct = Math.max(0, Math.min(100, 100 * (room.end - Date.now()) / room.turn));
  const badge = (s, x, y) => {
    const turn = g?.actors.includes(s.name);
    const tag = !g ? '' : g.fool === s.name ? 'дурак' : g.out.includes(s.name) ? 'вышел' : g.defender === s.name ? (g.taking ? 'берёт' : '🛡 отбивается') : g.attacker === s.name ? '⚔ ходит' : g.passed.includes(s.name) ? 'пас' : '';
    const bubble = say[s.name]?.until > Date.now() ? `<div class="say">${esc(say[s.name].text)}</div>` : '';
    const fresh = !seen.has(s.name); seen.add(s.name);
    return `<div class="pl ${turn ? 'turn' : ''} ${fresh ? 'enter' : ''} ${!g && s.ready ? 'ready' : ''}" style="left:${x}px;top:${y}px;--p:${pct};--c:${s.name === you ? 'var(--green)' : 'var(--red)'}">${tag && s.name !== you ? `<span class="tag">${tag}</span>` : ''}<span class="frame">${avatar(s.name, s.level)}</span>${!g && s.ready ? '<b class="check" title="Готов">✓</b>' : ''}<p>${s.online ? '' : '📵 '}${esc(s.name)}</p>${bubble}</div>`;
  };
  seen.forEach(n => { if (!room.seats.some(s => s.name === n)) seen.delete(n); });
  for (let i = 0; i < slots; i++) {
    const x = W * (i + .5) / slots, y = 68 + (slots > 2 ? Math.abs(i - (slots - 1) / 2) * 12 : 0);
    const s = others[i];
    if (!g) add(`<div class="seatno script" style="left:${x}px;top:${y + 90}px">${i + 2}</div>`);
    if (!s) { add(`<div class="pl empty" style="left:${x}px;top:${y}px" aria-label="Место ${i + 2} свободно"><span class="frame"><div class="wait">${ICON.wait}</div></span></div>`); continue; }
    pos[s.name] = [x - cw * .3, y];
    add(badge(s, x, y));
    const n = g?.counts[s.name] || 0;
    const sc = Math.min(n, 12);
    for (let k = 0; k < sc; k++) {
      const el = place(`o:${s.name}:${k}`, '?', x - cw * .3 + (k - (sc - 1) / 2) * Math.min(9, 60 / sc), y + 60, (k - (sc - 1) / 2) * 7, 2 + k, [10, H * .42]);
      el.style.transform += ' scale(.6)';
    }
    if (n) add(`<div class="hint" style="left:${x - 40}px;right:auto;width:80px;top:${y + 60 + ch * .8}px">${n}</div>`);
  }

  const panel = $('#panel');
  const mine = room.seats[meAt];
  let acts = '';
  if (!g) {
    sel = null;
    const free = room.opts.players - room.seats.length;
    acts = `<button class="btn" data-do="ready" ${free ? 'disabled' : ''}>${mine.ready ? 'Отменить' : 'Готов'}</button>${free && room.seats[0].name === you ? '<button class="btn" data-do="addBot">+ Бот</button>' : ''}`;
    // колода ждёт раздачи
    const total = room.opts.deck + (room.opts.jokers ? 2 : 0);
    place('deck', '?', -cw * .55, H * .45, 8, 3);
    add(`<div class="deckn" style="top:${H * .45 - 44}px">${total}</div>`);
    add(`<div class="hint status" id="startinfo" style="top:${H * .56}px">${startText()}</div>`);
    if (free) add(`<button class="invite script" data-do="inviteOpen">Пригласить друзей ${ICON.invite}</button>`);
    if (free && room.seats[0].name === you) add('<div class="hint" style="bottom:12px">С ботом игра пойдёт без ставки</div>');
  } else {
    // колода и козырь
    const dy = H * .45;
    if (g.deck) {
      place('c:' + g.trumpCard, g.trumpCard, -cw * .05, dy, 90, 1, null);
      if (g.deck > 1) place('deck', '?', -cw * .55, dy, 8, 3);
      add(`<div class="deckn" style="top:${dy - 44}px">${g.deck}</div>`);
    } else add(`<div class="deckn" style="top:${dy}px;color:${'DH'.includes(g.trump) ? '#ff8d94' : '#fff'}">${SUIT[g.trump]}</div>`);

    // стол
    const n = g.table.length, cols = Math.min(3, Math.max(1, n)), stepX = Math.min(cw * 1.45, (W - cw * .8) / cols);
    const targets = sel ? g.moves.defend[sel] || [] : [];
    g.table.forEach((t, i) => {
      const row = Math.floor(i / 3), inRow = Math.min(cols, n - row * 3);
      const x = W / 2 + cw * .25 + (i % 3 - (inRow - 1) / 2) * stepX - cw / 2, y = Math.max(96 + ch * 1.8, H * .43 - (n > 3 ? ch * .5 : 0)) + row * (ch + 18);
      const from = pos[g.attacker] || [W / 2, H];
      const a = place('c:' + t.a, t.a, x, y, -5, 5 + i * 2, from, targets.includes(i) ? 'target' : '');
      a.dataset.target = i;
      if (t.d) place('c:' + t.d, t.d, x + cw * .28, y + ch * .2, 10, 6 + i * 2, pos[g.defender] || [W / 2, H]);
    });

    // моя рука
    const order = c => (c[0] === 'X' ? 900 : (c[1] === g.trump ? 500 : 'SDCH'.indexOf(c[1]) * 20) + '23456789TJQKA'.indexOf(c[0]));
    const hand = g.hand.slice().sort((a, b) => order(a) - order(b));
    if (!hand.includes(sel)) sel = null;
    const rows = hand.length > 14 ? 2 : 1, per = Math.ceil(hand.length / rows);
    hand.forEach((c, i) => {
      const r = Math.floor(i / per), count = Math.min(per, hand.length - r * per), k = i % per - (count - 1) / 2;
      const step = Math.min(cw * .82, (W - cw - 8) / Math.max(1, count - 1));
      const can = g.moves.attack.includes(c) || g.moves.defend[c] || g.moves.transfer.includes(c);
      const turn = g.actors.includes(you);
      place('c:' + c, c, W / 2 - cw / 2 + k * step, H - ch * (rows - r) * .93 - 6 + Math.abs(k) * Math.min(4, 24 / count) - (c === sel ? 22 : can ? 10 : 0), k * Math.min(4, 26 / count), 40 + i, [10, H * .4], can ? (c === sel ? 'sel can' : 'can') : turn ? 'dim' : '').dataset.hand = c;
    });

    const m = g.moves;
    if (sel) {
      if (m.attack.includes(sel)) acts += `<button class="btn" data-do="play" data-type="attack">${g.table.length ? 'Подкинуть' : 'Ходить'}</button>`;
      if (m.transfer.includes(sel)) acts += '<button class="btn" data-do="play" data-type="transfer">Перевести</button>';
    }
    if (m.take) acts += '<button class="btn" data-do="take">Взять</button>';
    if (m.pass) acts += `<button class="btn" data-do="pass">${g.taking ? 'Пусть берёт' : 'Бито'}</button>`;
    const text = sel && targets.length ? 'Нажмите карту, которую бьёте' : g.out.includes(you) ? 'Вы вышли из игры!' : !g.actors.includes(you) ? 'Ждём соперника…' : g.defender === you ? 'Отбивайтесь' : g.table.length ? 'Подкиньте или скажите «Бито»' : 'Ваш ход';
    add(`<div class="hint" style="top:${H - ch * rows - 48}px">${text}</div>`);
  }
  cards.forEach((el, key) => {
    if (el.dataset.live) return;
    cards.delete(key);
    if (key.startsWith('o:') || !g) return el.remove();
    // бито уезжает за край, взятые карты — к тому, кто взял
    const to = g.taking === false && g.counts[g.attacker] !== undefined ? [W + 40, H * .4] : [W / 2, -ch];
    el.style.transform = `translate(${to[0]}px,${to[1]}px) rotate(40deg)`; el.style.opacity = 0;
    setTimeout(() => el.remove(), 400);
  });
  panel.innerHTML = `<div class="acts">${acts}</div>${badge(mine, 0, 0)}<div><button data-do="chatOpen" style="font-size:28px;padding:6px" aria-label="Чат" ${cfg.chat ? '' : 'disabled'}>💬</button><br><button data-do="inviteOpen" style="font-size:28px;padding:6px" aria-label="Пригласить">👥</button></div>`;
}
function startText() {
  const sec = Math.ceil(Math.max(0, room.startEnd - Date.now()) / 1000);
  if (room.start?.kind === 'go') return `Начинаем через <b>${sec}</b>`;
  if (room.start?.kind === 'confirm') return `Стол собран. Нажмите «Готов»: <b>${sec}</b> с`;
  const free = room.opts.players - room.seats.length;
  return free ? `Ждём игроков: ещё ${free}` : 'Нажмите «Готов»';
}
setInterval(() => {
  if (room && !room.game && $('#startinfo')) $('#startinfo').innerHTML = startText();
  if (!room?.game) return;
  const p = Math.max(0, 100 * (room.end - Date.now()) / room.turn);
  document.querySelectorAll('.pl.turn').forEach(e => e.style.setProperty('--p', p));
}, 250);
function showResult(r, you) {
  const lost = r.fool === you, money = r.prize[you] || 0;
  if (!lost) sfx('win');
  modal(`<div class="trophy">${!r.fool ? '🤝' : lost ? '🃏' : '🏆'}</div><h2 class="script">${!r.fool ? 'Ничья' : lost ? 'Вы остались в дураках' : 'Победа!'}</h2>
  ${r.fool && !lost ? `<p>Дурак: ${esc(r.fool)}</p>` : ''}<p>${money > 0 ? '+' : ''}${fmt(money)} 💵</p><button class="btn" data-do="close">Дальше</button>`);
}
function inviteModal() {
  const seated = new Set(room.seats.map(s => s.name));
  const list = friends.slice().sort((a, b) => b.online - a.online);
  modal(`<h2 class="script">Пригласить друзей</h2>${list.map(f => `<div class="card-row">${avatar(f.name, f.level)}<div>${esc(f.name)}<small>${seated.has(f.name) ? 'уже за столом' : f.online ? '🟢 в сети' : '⚪ не в сети'}</small></div><button class="btn gold" data-do="invite" data-name="${esc(f.name)}" ${f.online && !seated.has(f.name) ? '' : 'disabled'}>Позвать</button></div>`).join('') || '<p>Список друзей пуст. Добавьте друга по нику.</p>'}
  <form data-form="friend"><input class="field" name="name" placeholder="Добавить друга по нику" maxlength="16"></form><button data-do="close">Закрыть</button>`);
}

// ---------- управление ----------
const act = a => { sel = null; send('act', { a }); };
function tapCard(c, dropTarget, dropped) {
  const m = room.game.moves;
  const attack = m.attack.includes(c), transfer = m.transfer.includes(c), def = m.defend[c] || [];
  if (dropped) {
    if (def.includes(dropTarget)) return act({ type: 'defend', card: c, target: dropTarget });
    if (transfer) return act({ type: 'transfer', card: c });
    if (attack) return act({ type: 'attack', card: c });
    if (def.length === 1) return act({ type: 'defend', card: c, target: def[0] });
  }
  if (!attack && !transfer && !def.length) return;
  if (attack && !transfer) return act({ type: 'attack', card: c });
  if (def.length === 1 && !transfer) return act({ type: 'defend', card: c, target: def[0] });
  sel = sel === c ? null : c;
  renderTable();
}
let drag = null;
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('.c.can[data-hand]');
  if (el) drag = { el, x: e.clientX, y: e.clientY, tf: el.style.transform, moved: false };
});
document.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 12) drag.moved = true;
  if (drag.moved) { drag.el.classList.add('drag'); drag.el.style.zIndex = 99; drag.el.style.transform = `translate(${dx}px,${dy}px) ${drag.tf}`; }
});
function drop(e) {
  if (!drag) return;
  const { el, moved, y } = drag; drag = null;
  el.classList.remove('drag');
  if (!room?.game) return;
  if (!moved) return tapCard(el.dataset.hand);
  const under = document.elementsFromPoint(e.clientX, e.clientY).find(x => x !== el && x.dataset.target !== undefined);
  const card = el.dataset.hand;
  renderTable();
  if (y - e.clientY > 60) tapCard(card, under ? Number(under.dataset.target) : -1, true);
}
document.addEventListener('pointerup', drop);
document.addEventListener('pointercancel', () => { drag = null; renderTable(); });

document.addEventListener('click', e => {
  const t = e.target.closest('[data-go],[data-do],[data-set],[data-filter],[data-target]');
  if (!t) return;
  const d = t.dataset;
  if (d.target !== undefined && sel && room?.game?.moves.defend[sel]?.includes(+d.target)) return act({ type: 'defend', card: sel, target: +d.target });
  if (d.go) return go(d.go);
  if (d.set) { form[d.set] = JSON.parse(d.v); ls.set('form', form); const y = $('.body').scrollTop; render(); $('.body').scrollTop = y; return; }
  if (d.filter) { filter[d.filter] = JSON.parse(d.v); return render(); }
  switch (d.do) {
    case 'quick': case 'daily': case 'ready': case 'addBot': return send(d.do);
    case 'train': return send('train', { opts: { ...form, players: Math.max(2, form.players) } });
    case 'create': {
      const password = form.private ? $('#roompass').value : '';
      if (form.private && !password) return toast('Введите пароль');
      return send('create', { opts: form, password });
    }
    case 'join': return send('join', { id: d.id });
    case 'accept': if (room?.game && !confirm('Выйти из текущей партии? Ставка будет потеряна.')) return; closeModal(); if (room) send('leave'); return send('accept', { id: d.id });
    case 'close': return closeModal();
    case 'leave':
      if (room.game && !confirm('Выйти из партии? Ставка будет потеряна.')) return;
      return send('leave');
    case 'take': return act({ type: 'take' });
    case 'pass': return act({ type: 'pass' });
    case 'play': return act({ type: d.type, card: sel });
    case 'chatOpen': return modal(`<h2>Чат</h2><div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center">${['Привет!', 'Хорошая игра', 'Спасибо', 'Думаю…', '😄', '😢', '🔥'].map(x => `<button class="chip" data-do="say" data-text="${x}">${x}</button>`).join('')}</div><form data-form="chat"><input class="field" name="text" maxlength="120" placeholder="Сообщение"></form><button data-do="close">Закрыть</button>`);
    case 'say': closeModal(); return send('chat', { text: d.text });
    case 'inviteOpen': return send('friends');
    case 'invite': t.disabled = true; t.textContent = 'Позвали ✓'; return send('invite', { name: d.name });
    case 'friendDel': return send('friendDel', { name: d.name });
    case 'item': return send('item', { id: d.id });
    case 'cfg':
      cfg[d.k] = !cfg[d.k]; ls.set('cfg', cfg);
      app.classList.toggle('noanim', !cfg.anim); document.body.classList.toggle('dark', cfg.dark);
      return render();
    case 'share': return navigator.share ? navigator.share({ url: location.href }).catch(() => {}) : navigator.clipboard?.writeText(location.href).then(() => toast('Ссылка скопирована'));
    case 'logout': ls.set('token', null); return location.reload();
  }
});
document.addEventListener('input', e => {
  if (e.target.dataset.stake === undefined) return;
  form.stake = STAKES[e.target.value]; ls.set('form', form); $('#stakev').textContent = fmt(form.stake);
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f));
  switch (f.dataset.form) {
    case 'auth': return send(e.submitter?.value || 'login', v);
    case 'pass': closeModal(); return send('join', { id: f.dataset.id, password: v.password });
    case 'friend': f.reset(); return send('friendAdd', v);
    case 'chat': closeModal(); return send('chat', v);
  }
});
addEventListener('resize', renderTable);

connect();

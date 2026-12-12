'use strict';
// Авторитетная игровая логика «Дурака». Карта: ранг+масть ("6S","TH"), джокеры "XR" и "XB".
const { randomInt } = require('node:crypto');

const RANKS = '23456789TJQKA';
const SUITS = 'SCDH';
const FIRST = { 24: '9', 36: '6', 52: '2' };
const rank = c => c[0];
const suit = c => c[1];
const isJoker = c => c[0] === 'X';
const isRed = c => (isJoker(c) ? c[1] === 'R' : c[1] === 'D' || c[1] === 'H');
const value = c => (isJoker(c) ? 100 : RANKS.indexOf(c[0]));

function makeDeck(size, jokers) {
  const d = [];
  for (const s of SUITS) for (const r of RANKS.slice(RANKS.indexOf(FIRST[size]))) d.push(r + s);
  if (jokers) d.push('XR', 'XB');
  return d;
}
function shuffle(d) {
  for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}
// Джокер бьёт любую карту своего цвета (включая козыри); самого джокера побить нельзя.
function beats(def, att, trump) {
  if (isJoker(att)) return false;
  if (isJoker(def)) return isRed(def) === isRed(att);
  if (suit(def) === suit(att)) return value(def) > value(att);
  return suit(def) === trump;
}
const pick = list => list[randomInt(list.length)];
function maxPlayers(size, jokers) { return Math.min(6, Math.floor((size + (jokers ? 2 : 0)) / 6)); }

class Game {
  /** opts: {players:[id], deck:24|36|52, jokers, transfer, throwIn:'all'|'neighbors'|'none', draw, cards?} */
  constructor(opts) {
    this.o = { deck: 36, jokers: false, transfer: false, throwIn: 'all', draw: true, ...opts };
    const n = this.o.players.length;
    if (n < 2 || n > maxPlayers(this.o.deck, this.o.jokers)) throw new Error('Недопустимое число игроков для этой колоды');
    if (this.o.cards) this.deck = this.o.cards.slice();
    else {
      // В остатке колоды не должны оказаться одни джокеры: иначе не из чего взять козырь.
      let rest;
      do { this.deck = shuffle(makeDeck(this.o.deck, this.o.jokers)); rest = this.deck.slice(n * 6); } while (rest.length && rest.every(isJoker));
    }
    this.hands = {};
    for (const p of this.o.players) this.hands[p] = this.deck.splice(0, 6);
    // Козырь — нижняя карта колоды; джокер козырем быть не может.
    const all = this.deck.length ? this.deck : this.o.players.flatMap(p => this.hands[p]);
    if (this.deck.length) {
      while (isJoker(this.deck[this.deck.length - 1]) && this.deck.some(c => !isJoker(c))) this.deck.unshift(this.deck.pop());
    }
    this.trumpCard = [...all].reverse().find(c => !isJoker(c));
    this.trump = suit(this.trumpCard);
    this.table = [];
    this.out = [];
    this.discard = 0;
    this.finished = false;
    this.fool = null;
    this.taking = false;
    this.passed = new Set();
    this.bouts = 0;
    this.attacker = this._firstAttacker();
    this.defender = this._next(this.attacker);
  }

  _has(p) { return this.hands[p].length > 0; }
  _next(p) {
    const ps = this.o.players;
    let i = ps.indexOf(p);
    for (let k = 0; k < ps.length; k++) { i = (i + 1) % ps.length; if (this._has(ps[i]) && ps[i] !== p) return ps[i]; }
    return null;
  }
  _prev(p) {
    const ps = this.o.players;
    let i = ps.indexOf(p);
    for (let k = 0; k < ps.length; k++) { i = (i - 1 + ps.length) % ps.length; if (this._has(ps[i]) && ps[i] !== p) return ps[i]; }
    return null;
  }
  _firstAttacker() {
    let best = null, bv = 999;
    for (const p of this.o.players) for (const c of this.hands[p]) {
      if (!isJoker(c) && suit(c) === this.trump && value(c) < bv) { best = p; bv = value(c); }
    }
    return best ?? this.o.players[randomInt(this.o.players.length)];
  }
  _unbeaten() { return this.table.filter(t => !t.d); }
  _tableRanks() { return new Set(this.table.flatMap(t => (t.d ? [rank(t.a), rank(t.d)] : [rank(t.a)]))); }
  _canThrowRole(p) {
    if (p === this.defender || !this._has(p)) return false;
    if (p === this.attacker) return true;
    if (this.o.throwIn === 'none') return false;
    if (this.o.throwIn === 'neighbors') return p === this._next(this.defender) || p === this._prev(this.defender);
    return true;
  }
  _room() {
    if (this.o.throwIn === 'none') return this.table.length ? 0 : 1;
    return Math.min(6 - this.table.length, this.hands[this.defender].length - this._unbeaten().length);
  }

  /** Все допустимые ходы игрока — единственный источник истины для проверки. */
  moves(p) {
    const m = { attack: [], defend: {}, transfer: [], take: false, pass: false };
    if (this.finished || !this.hands[p]) return m;
    const hand = this.hands[p];
    if (p === this.defender) {
      if (this.taking || !this._unbeaten().length) return m;
      m.take = true;
      this.table.forEach((t, i) => {
        if (t.d) return;
        for (const c of hand) if (beats(c, t.a, this.trump)) (m.defend[c] ||= []).push(i);
      });
      if (this.o.transfer && this.table.every(t => !t.d)) {
        const nx = this._next(p);
        if (nx && this.table.length < 6 && this.hands[nx].length >= this.table.length + 1) {
          const r = rank(this.table[0].a);
          if (this.table.every(t => rank(t.a) === r)) m.transfer = hand.filter(c => rank(c) === r);
        }
      }
      return m;
    }
    if (!this.table.length) {
      if (p === this.attacker) m.attack = hand.slice();
      return m;
    }
    if (!this._canThrowRole(p)) return m;
    if (this._room() > 0) {
      const ranks = this._tableRanks();
      m.attack = hand.filter(c => ranks.has(rank(c)));
    }
    if ((this.taking || !this._unbeaten().length) && !this.passed.has(p) && m.attack.length) m.pass = true;
    return m;
  }

  /** a: {type:'attack'|'defend'|'transfer'|'take'|'pass', card, target} */
  act(p, a) {
    const m = this.moves(p);
    const hand = this.hands[p];
    const remove = c => hand.splice(hand.indexOf(c), 1);
    switch (a.type) {
      case 'attack':
        if (!m.attack.includes(a.card)) return false;
        remove(a.card); this.table.push({ a: a.card, d: null }); this.passed.clear();
        break;
      case 'defend':
        if (!m.defend[a.card]?.includes(a.target)) return false;
        remove(a.card); this.table[a.target].d = a.card; this.passed.clear();
        break;
      case 'transfer': {
        if (!m.transfer.includes(a.card)) return false;
        const nx = this._next(p);
        remove(a.card); this.table.push({ a: a.card, d: null }); this.passed.clear();
        this.attacker = p; this.defender = nx;
        // Перевёл последней картой при пустой колоде — вышел из игры.
        if (!hand.length && !this.deck.length) { this.out.push(p); this.attacker = this._prev(nx) || p; }
        break;
      }
      case 'take':
        if (!m.take) return false;
        this.taking = true; this.passed.clear();
        break;
      case 'pass':
        if (!m.pass) return false;
        this.passed.add(p);
        break;
      default: return false;
    }
    this._advance();
    return true;
  }

  _advance() {
    if (!this.deck.length) for (const p of this.o.players) if (!this._has(p) && !this.out.includes(p)) this.out.push(p);
    if (!this.table.length) return;
    const allBeaten = !this._unbeaten().length;
    if (!this.taking && !allBeaten) return;
    // Раздача заканчивается, когда все, кто может подкинуть, спасовали (или им нечего).
    const waiting = this.o.players.some(p => {
      if (!this._canThrowRole(p) || this.passed.has(p)) return false;
      return this.moves(p).attack.length > 0;
    });
    if (!waiting) this._endBout();
  }

  _endBout() {
    const took = this.taking;
    const def = this.defender;
    const cards = this.table.flatMap(t => (t.d ? [t.a, t.d] : [t.a]));
    if (took) this.hands[def].push(...cards); else this.discard += cards.length;
    this.lastBout = { took, defender: def };
    this.table = []; this.taking = false; this.passed.clear(); this.bouts++;

    // Добор: атакующий, затем остальные по кругу, защищающийся — последним.
    const ps = this.o.players;
    const start = ps.indexOf(this.attacker);
    const order = ps.map((_, i) => ps[(start + i) % ps.length]).filter(p => p !== def);
    order.push(def);
    for (const p of order) {
      if (this.out.includes(p)) continue;
      while (this.hands[p].length < 6 && this.deck.length) this.hands[p].push(this.deck.shift());
    }
    if (!this.deck.length) for (const p of ps) if (!this._has(p) && !this.out.includes(p)) this.out.push(p);

    const left = ps.filter(p => this._has(p));
    if (left.length <= 1) {
      this.finished = true;
      if (left.length === 1) this.fool = left[0];
      // Режим «классика»: ничьей нет — отбивший последней картой считается дураком.
      else this.fool = this.o.draw ? null : def;
      return;
    }
    const fromDef = p => (this._has(p) ? p : this._next(p));
    this.attacker = took ? this._next(def) : fromDef(def);
    this.defender = this._next(this.attacker);
  }

  /** Автоход по истечении времени (или за отключившегося). */
  autoMove(p) {
    const m = this.moves(p);
    const low = list => list.slice().sort((a, b) => (suit(a) === this.trump) - (suit(b) === this.trump) || value(a) - value(b))[0];
    if (m.take) return this.act(p, { type: 'take' });
    if (m.pass) return this.act(p, { type: 'pass' });
    if (!this.table.length && m.attack.length) return this.act(p, { type: 'attack', card: this.deck.length ? low(m.attack) : pick(m.attack) });
    return false;
  }

  /** Кто сейчас должен действовать. */
  actors() {
    if (this.finished) return [];
    if (!this.table.length) return [this.attacker];
    if (!this.taking && this._unbeaten().length) return [this.defender];
    return this.o.players.filter(p => { const m = this.moves(p); return m.pass; });
  }

  /** Состояние глазами игрока: чужие карты и колода не передаются. */
  view(p) {
    return {
      trump: this.trump, trumpCard: this.trumpCard, deck: this.deck.length, discard: this.discard,
      table: this.table, attacker: this.attacker, defender: this.defender, taking: this.taking,
      hand: this.hands[p] || [], moves: this.moves(p), actors: this.actors(),
      counts: Object.fromEntries(this.o.players.map(x => [x, this.hands[x].length])),
      passed: [...this.passed], out: this.out, finished: this.finished, fool: this.fool, bouts: this.bouts,
    };
  }
}

// Ход бота: самые дешёвые карты, козыри бережёт.
function botAction(g, p) {
  const m = g.moves(p);
  if (g.bouts > 60) {
    const all = [
      ...m.attack.map(card => ({ type: 'attack', card })), ...m.transfer.map(card => ({ type: 'transfer', card })),
      ...Object.entries(m.defend).flatMap(([card, t]) => t.map(target => ({ type: 'defend', card, target }))),
      ...(m.take ? [{ type: 'take' }] : []), ...(m.pass ? [{ type: 'pass' }] : []),
    ];
    return all.length ? pick(all) : null;
  }
  const cost = c => (isJoker(c) ? 200 : value(c) + (suit(c) === g.trump ? 20 : 0));
  const low = l => l.slice().sort((a, b) => cost(a) - cost(b))[0];
  if (m.take) {
    if (m.transfer.length && cost(low(m.transfer)) < 20) return { type: 'transfer', card: low(m.transfer) };
    const options = Object.keys(m.defend);
    const target = g.table.findIndex(t => !t.d);
    const c = low(options.filter(x => m.defend[x].includes(target)));
    if (c && (cost(c) < 28 || g.deck.length < 6)) return { type: 'defend', card: c, target };
    return { type: 'take' };
  }
  if (m.attack.length) {
    const c = !g.table.length && !g.deck.length ? pick(m.attack) : low(m.attack);
    if (!g.table.length || cost(c) < 18) return { type: 'attack', card: c };
  }
  if (m.pass) return { type: 'pass' };
  return null;
}

module.exports = { Game, beats, makeDeck, maxPlayers, botAction };

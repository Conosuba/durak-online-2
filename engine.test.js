const test = require('node:test');
const assert = require('node:assert');
const { Game, beats, makeDeck, maxPlayers, botAction } = require('../server/engine');

test('колоды', () => {
  assert.equal(makeDeck(24).length, 24);
  assert.equal(makeDeck(36).length, 36);
  assert.equal(makeDeck(52, true).length, 54);
  assert.equal(maxPlayers(24, false), 4);
});
test('старшинство, козыри, джокеры', () => {
  assert.ok(beats('7S', '6S', 'H'));
  assert.ok(!beats('6S', '7S', 'H'));
  assert.ok(beats('6H', 'AS', 'H'));
  assert.ok(!beats('AD', '6S', 'H'));
  assert.ok(beats('XR', 'AH', 'H'));
  assert.ok(!beats('XR', '6S', 'H'));
  assert.ok(!beats('AH', 'XB', 'H'));
});
const stacked = (a, b, rest) => [...a, ...b, ...rest];
test('нечестный ход отклоняется', () => {
  const g = new Game({ players: ['a', 'b'] });
  const d = g.defender;
  assert.equal(g.act(d, { type: 'attack', card: g.hands[d][0] }), false);
  assert.equal(g.act(g.attacker, { type: 'attack', card: g.hands[d][0] }), false);
  assert.equal(g.act(g.attacker, { type: 'hack' }), false);
});
test('перевод меняет защищающегося', () => {
  const cards = stacked(['6H', '7S', '8S', '9S', 'TS', 'JS'], ['7C', '8C', '9C', 'TC', 'JC', 'QC'], ['6S', '6D', '7D', '8D', '9D', 'TD', 'AH']);
  const g = new Game({ players: ['a', 'b', 'c'], cards: stacked(cards.slice(0, 6), cards.slice(6, 12), cards.slice(12)), transfer: true });
  assert.equal(g.attacker, 'a');
  assert.ok(g.act('a', { type: 'attack', card: '7S' }));
  assert.ok(g.act('b', { type: 'transfer', card: '7C' }));
  assert.equal(g.defender, 'c');
  assert.equal(g.table.length, 2);
});
test('«соседи» и «без подкидывания»', () => {
  const g = new Game({ players: ['a', 'b', 'c', 'd', 'e'], throwIn: 'neighbors' });
  g.table = [{ a: '6S', d: null }];
  const att = g.attacker, def = g.defender;
  for (const p of g.o.players) assert.equal(g._canThrowRole(p), p !== def && (p === att || p === g._next(def)));
  g.o.throwIn = 'none';
  assert.equal(g._room(), 0);
});
for (const draw of [true, false]) test(`последняя карта, ничья=${draw}`, () => {
  const g = new Game({ players: ['a', 'b'], draw });
  g.deck = []; g.trump = 'H'; g.attacker = 'a'; g.defender = 'b';
  g.hands = { a: ['6S'], b: ['7S'] };
  g.act('a', { type: 'attack', card: '6S' });
  g.act('b', { type: 'defend', card: '7S', target: 0 });
  assert.ok(g.finished);
  assert.equal(g.fool, draw ? null : 'b');
});
test('тысячи случайных партий всех режимов доигрываются, карты не теряются', () => {
  let n = 0;
  for (const deck of [24, 36, 52]) for (const jokers of [false, true]) for (const transfer of [false, true])
    for (const throwIn of ['all', 'neighbors', 'none']) for (let players = 2; players <= maxPlayers(deck, jokers); players++)
      for (let i = 0; i < 8; i++) {
        const g = new Game({ players: [...'abcdef'].slice(0, players), deck, jokers, transfer, throwIn });
        let steps = 0;
        while (!g.finished) {
          const p = g.actors()[0];
          assert.ok(p, 'тупик');
          const a = botAction(g, p);
          assert.ok(a ? g.act(p, a) : g.autoMove(p), 'нет хода');
          const total = g.deck.length + g.discard + g.table.reduce((s, t) => s + (t.d ? 2 : 1), 0) + Object.values(g.hands).flat().length;
          assert.equal(total, deck + (jokers ? 2 : 0));
          assert.ok(++steps < 6000, 'бесконечная партия');
        }
        n++;
      }
  assert.ok(n > 1000);
});
test('с джокерами партия всегда стартует с козырем', () => {
  for (let i = 0; i < 5000; i++) assert.ok('SCDH'.includes(new Game({ players: [...'abcd'], deck: 24, jokers: true }).trump));
});

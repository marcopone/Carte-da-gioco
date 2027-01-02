// Texas Hold'em Napoletano: motore, bot e stanze, separato dagli altri giochi.
const SUITS = ["b", "s", "c", "d"]; // dal seme più basso al più alto
const FILES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const NAMES = ["Carta alta", "Coppia", "Doppia coppia", "Tris", "Scala", "Colore", "Full", "Poker", "Scala colore", "Scala reale"];
const val = (c) => (c.n === 1 ? 11 : c.n); // Asso alto; 8 Fante, 9 Cavallo, 10 Re

function score5(cards) {
  const count = {};
  cards.forEach((c) => (count[val(c)] = (count[val(c)] || 0) + 1));
  const sorted = [...cards].sort((a, b) => count[val(b)] - count[val(a)] || val(b) - val(a) || SUITS.indexOf(b.s) - SUITS.indexOf(a.s));
  let ranks = sorted.map(val);
  const flush = cards.every((c) => c.s === cards[0].s);
  const distinct = Object.keys(count).length === 5;
  const wheel = distinct && ranks.join() === "11,5,4,3,2";
  if (wheel) { sorted.push(sorted.shift()); ranks = [5, 4, 3, 2, 1]; }
  // A-R-C-F-7 è la scala più alta: nel mazzo da 40 i valori 7..11 sono consecutivi.
  const straight = wheel || (distinct && ranks[0] - ranks[4] === 4);
  const g = Object.values(count).sort((a, b) => b - a);
  const cat = straight && flush ? (ranks[0] === 11 ? 9 : 8) : g[0] === 4 ? 7 : g[0] === 3 && g[1] === 2 ? 6 : flush ? 5 : straight ? 4
    : g[0] === 3 ? 3 : g[0] === 2 && g[1] === 2 ? 2 : g[0] === 2 ? 1 : 0;
  // Prima categoria e valori; i semi contano solo a valori identici.
  return { cat, name: NAMES[cat], cards: sorted, key: [cat, ...ranks, ...sorted.map((c) => SUITS.indexOf(c.s))] };
}
function compare(a, b) {
  for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
  return 0;
}
function best(cards) {
  let top = null;
  const pick = (start, chosen) => {
    if (chosen.length === 5) { const s = score5(chosen); if (!top || compare(s, top) > 0) top = s; return; }
    for (let i = start; i <= cards.length - (5 - chosen.length); i++) pick(i + 1, [...chosen, cards[i]]);
  };
  pick(0, []);
  return top;
}
function newDeck(rnd = Math.random) {
  const d = SUITS.flatMap((s) => FILES.map((n) => ({ n, s })));
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}
// Piatti principale e laterali a partire da quanto ha investito ciascuno.
function sidePots(players) {
  const levels = [...new Set(players.map((p) => p.total).filter((t) => t > 0))].sort((a, b) => a - b);
  const pots = [];
  let prev = 0, dead = 0;
  for (const level of levels) {
    const amount = players.reduce((s, p) => s + Math.max(0, Math.min(p.total, level) - prev), 0) + dead;
    const eligible = players.filter((p) => !p.folded && p.total >= level);
    prev = level;
    if (!eligible.length) { dead = amount; continue; }
    dead = 0;
    const last = pots[pots.length - 1];
    if (last && last.eligible.length === eligible.length) last.amount += amount;
    else pots.push({ amount, eligible });
  }
  if (dead && pots.length) pots[pots.length - 1].amount += dead;
  return pots;
}

/* ---------- Mano ---------- */
const seated = (r) => r.players.filter((p) => !p.out);
const live = (r) => r.players.filter((p) => !p.out && !p.folded);
function nextIndex(r, from, ok) {
  for (let k = 1; k <= r.players.length; k++) { const i = (from + k) % r.players.length; if (ok(r.players[i])) return i; }
  return -1;
}
function pay(r, p, amount) {
  const x = Math.min(amount, p.stack);
  p.stack -= x; p.bet += x; p.total += x;
  if (!p.stack) p.allIn = true;
  return x;
}
function startHand(r) {
  r.players.forEach((p) => {
    if (p.stack <= 0) p.out = true;
    Object.assign(p, { hole: [], bet: 0, total: 0, folded: p.out, allIn: false, acted: false, said: "" });
  });
  const inGame = (p) => !p.out;
  r.hand++; r.deck = newDeck(); r.board = []; r.burned = 0; r.street = "preflop"; r.result = null;
  r.dealer = nextIndex(r, r.dealer, inGame);
  for (let k = 0; k < 2; k++) seated(r).forEach((p) => p.hole.push(r.deck.pop()));
  r.current = 0; r.minRaise = 1; r.blindStep = 0; r.sbi = r.bbi = -1;
  if (r.sb) {
    r.sbi = seated(r).length === 2 ? r.dealer : nextIndex(r, r.dealer, inGame);
    r.bbi = nextIndex(r, r.sbi, inGame);
    r.blindStep = 1; r.turn = r.sbi; r.pending = false;
    return;
  }
  advance(r, r.dealer);
}
const blindNeed = (r) => (r.blindStep === 1 ? 1 : r.current * 2 - r.players[r.turn].bet);
// Dà il turno al prossimo che deve parlare; se non c'è nessuno chiude il giro.
function advance(r, from) {
  if (live(r).length === 1) return finish(r);
  const able = live(r).filter((p) => !p.allIn);
  const alone = able.length === 1 && able[0].bet >= r.current;
  const i = alone ? -1 : nextIndex(r, from, (p) => !p.out && !p.folded && !p.allIn && (!p.acted || p.bet < r.current));
  r.turn = i;
  if (i < 0) r.pending = true; // il chiamante distribuisce la strada successiva
}
function dealStreet(r) {
  r.pending = false;
  if (r.board.length === 5) return finish(r);
  r.deck.pop(); r.burned++; // carta bruciata
  const n = r.board.length ? 1 : 3;
  for (let k = 0; k < n; k++) r.board.push(r.deck.pop());
  r.street = ["", "", "", "flop", "turn", "river"][r.board.length];
  r.players.forEach((p) => { p.bet = 0; p.acted = false; if (!p.allIn && !p.folded) p.said = ""; });
  r.current = 0; r.minRaise = 1;
  advance(r, r.dealer);
}
// amount = fiches aggiunte adesso.
function act(r, i, type, amount = 0) {
  const p = r.players[i];
  if (r.turn !== i || r.result) return false;
  if (r.blindStep) {
    const x = type === "allin" ? p.stack : Math.floor(Number(amount));
    if (!["raise", "allin"].includes(type) || !(x > 0) || x > p.stack || (x < blindNeed(r) && x < p.stack)) return false;
    pay(r, p, x);
    r.current = Math.max(r.current, p.bet);
    p.said = `${r.blindStep === 1 ? "Piccolo" : "Grande"} buio ${x}`;
    if (r.blindStep === 1) { r.blindStep = 2; r.turn = r.bbi; }
    else { r.blindStep = 0; r.minRaise = r.current; advance(r, i); }
    return true;
  }
  const toCall = r.current - p.bet;
  if (type === "fold") { p.folded = true; p.said = "Lascia"; }
  else if (type === "check") { if (toCall > 0) return false; p.said = "Check"; }
  else {
    let x = type === "allin" ? p.stack : type === "call" ? Math.min(toCall, p.stack) : Math.floor(Number(amount));
    if (!(x > 0) || x > p.stack) return false;
    const raise = p.bet + x - r.current;
    if (raise < 0 && x < p.stack) return false;
    if (raise > 0) {
      if (p.acted) return false; // un all-in incompleto non riapre i rilanci
      if (raise < r.minRaise && x < p.stack) return false;
      if (raise >= r.minRaise) { r.minRaise = raise; r.players.forEach((o) => (o.acted = false)); }
    }
    pay(r, p, x);
    p.said = p.allIn ? "ALL IN" : raise > 0 ? (r.current ? `Rilancia ${p.bet + x}` : `Punta ${x}`) : `Vedo ${x}`;
    r.current = Math.max(r.current, p.bet);
  }
  p.acted = true;
  advance(r, i);
  return true;
}
function finish(r) {
  r.turn = -1; r.pending = false;
  const showdown = live(r).length > 1;
  const hands = new Map();
  if (showdown) live(r).forEach((p) => hands.set(p, best([...p.hole, ...r.board])));
  const order = (p) => (r.players.indexOf(p) - r.dealer - 1 + r.players.length) % r.players.length;
  const pots = sidePots(r.players).map((pot, k) => {
    let winners = pot.eligible;
    if (showdown && winners.length > 1) {
      const top = winners.reduce((a, b) => (compare(hands.get(b), hands.get(a)) > 0 ? b : a));
      winners = winners.filter((p) => compare(hands.get(p), hands.get(top)) === 0);
    }
    winners = [...winners].sort((a, b) => order(a) - order(b));
    const share = Math.floor(pot.amount / winners.length);
    const shares = winners.map((p, j) => ({ id: p.id, amount: share + (j < pot.amount % winners.length ? 1 : 0) }));
    shares.forEach((s) => (r.players.find((p) => p.id === s.id).stack += s.amount));
    return { label: k ? `Piatto laterale ${k}` : "Piatto principale", amount: pot.amount, shares };
  });
  r.result = { showdown, pots, hands: r.players.filter((p) => hands.has(p)).map((p) => ({ id: p.id, name: hands.get(p).name, cards: hands.get(p).cards })) };
  const champ = seated(r).filter((p) => p.stack >= r.target).sort((a, b) => b.stack - a.stack)[0];
  const alive = seated(r).filter((p) => p.stack > 0);
  r.winner = champ ? champ.id : alive.length === 1 ? alive[0].id : null;
}

/* ---------- Bot: usano solo le proprie carte e quelle sul tavolo ---------- */
function equity(hole, board, opponents, runs = 160) {
  const known = [...hole, ...board];
  let score = 0;
  for (let k = 0; k < runs; k++) {
    const d = newDeck().filter((c) => !known.some((x) => x.n === c.n && x.s === c.s));
    const table = [...board];
    while (table.length < 5) table.push(d.pop());
    const mine = best([...hole, ...table]);
    let win = true;
    for (let o = 0; o < opponents && win; o++) if (compare(best([d.pop(), d.pop(), ...table]), mine) > 0) win = false;
    if (win) score++;
  }
  return score / runs;
}
function botDecision(r, i) {
  const p = r.players[i], opp = live(r).length - 1;
  if (r.blindStep) return ["raise", Math.min(p.stack, r.blindStep === 1 ? Math.max(1, Math.ceil((r.chips || 100) / 100)) : blindNeed(r))];
  const toCall = Math.min(r.current - p.bet, p.stack);
  const pot = r.players.reduce((s, o) => s + o.total, 0);
  // Chi punta forte di solito ha di più: la stima scende con il costo della chiamata.
  const pressure = toCall / (pot + 1);
  const e = equity(p.hole, r.board, opp) - pressure * 0.12 + (Math.random() - 0.5) * p.style.noise;
  const strength = e * (opp + 1); // 1 = mano media
  const size = Math.max(r.minRaise, Math.round(pot * (0.4 + Math.random() * 0.6)));
  const want = strength > 1.75 - p.style.aggr * 0.4 || (Math.random() < p.style.bluff && toCall === 0);
  if (want && !p.acted && p.stack > toCall) {
    const x = toCall + size;
    if (x >= p.stack * 0.8) return strength > 1.8 ? ["allin"] : toCall ? ["call"] : ["check"];
    return ["raise", x];
  }
  if (!toCall) return ["check"];
  const odds = toCall / (pot + toCall);
  const risk = toCall / p.stack > 0.5 ? 0.12 : 0;
  return e >= odds * p.style.tight + risk ? ["call"] : ["fold"];
}

/* ---------- Stanze ---------- */
const BOT_NAMES = ["Gennaro", "Nunzia", "Totò", "Assunta", "Ciro", "Carmela", "Peppe"];
function attach(io) {
  const rooms = new Map();
  const int = (x, lo, hi, d) => Math.min(hi, Math.max(lo, Math.floor(Number(x)) || d));
  const player = (id, name, bot) => ({ id, name, bot, stack: 0, hole: [], out: false, folded: false, style: { aggr: Math.random(), noise: 0.06 + Math.random() * 0.1, bluff: Math.random() * 0.1, tight: 0.8 + Math.random() * 0.5 } });
  function view(r, id) {
    const show = r.result?.showdown;
    return {
      code: r.code, you: id, sbi: r.sbi, bbi: r.bbi, need: r.blindStep && r.turn >= 0 ? blindNeed(r) : 0, cfg: { bots: r.players.filter((p) => p.bot).length, chips: r.chips, pct: r.pct, blinds: Boolean(r.sb), timer: Boolean(r.timerSec), sec: r.timerSec || 30 }, left: r.deadline ? r.deadline - Date.now() : 0, host: r.host, started: r.started, hand: r.hand, street: r.street, board: r.board, burned: r.burned,
      dealer: r.dealer, turn: r.turn, current: r.current, minRaise: r.minRaise, sb: r.sb, pct: r.pct, target: r.target, winner: r.winner, result: r.result,
      players: r.players.map((p) => ({ bot: p.bot, id: p.id, name: p.name, stack: p.stack, bet: p.bet, total: p.total, folded: p.folded, allIn: p.allIn, acted: p.acted, out: p.out, said: p.said, cards: p.hole?.length || 0,
        hole: p.id === id || (show && !p.folded) ? p.hole : null }))
    };
  }
  const send = (r) => r.players.forEach((p) => !p.bot && io.to(p.id).emit("tx:state", view(r, p.id)));
  function loop(r) {
    clearTimeout(r.timer);
    r.deadline = 0;
    if (r.started && !r.winner && !r.result && !r.pending && r.timerSec && !r.players[r.turn].bot) r.deadline = Date.now() + r.timerSec * 1000;
    send(r);
    if (!r.started || r.winner) return;
    const later = (ms, fn) => (r.timer = setTimeout(() => { fn(); loop(r); }, ms));
    if (r.result) later(r.players.some((p) => !p.bot && p.stack > 0) ? 12000 : 4000, () => startHand(r));
    else if (r.pending) later(1700, () => dealStreet(r));
    else if (r.deadline) later(r.timerSec * 1000, () => (r.blindStep ? act(r, r.turn, "raise", Math.min(r.players[r.turn].stack, blindNeed(r))) : act(r, r.turn, r.current > r.players[r.turn].bet ? "fold" : "check")));
    else if (r.players[r.turn].bot) later(2300, () => {
      const [type, x] = botDecision(r, r.turn);
      if (!act(r, r.turn, type, x)) act(r, r.turn, r.current > r.players[r.turn].bet ? "call" : "check");
    });
  }
  io.on("connection", (socket) => {
    const mine = () => rooms.get(socket.data.tx);
    const leave = () => {
      const r = mine();
      if (!r) return;
      socket.data.tx = null;
      const p = r.players.find((x) => x.id === socket.id);
      if (!p) return;
      if (r.started) { p.bot = true; p.name += " (bot)"; } else r.players.splice(r.players.indexOf(p), 1);
      const human = r.players.find((x) => !x.bot);
      if (!human) { clearTimeout(r.timer); rooms.delete(r.code); return; }
      if (r.host === socket.id) r.host = human.id;
      loop(r);
    };
    socket.on("tx:create", (o = {}) => {
      leave();
      let code;
      do code = Math.random().toString(36).slice(2, 6).toUpperCase(); while (rooms.has(code));
      const bots = int(o.bots, 0, 7, 0);
      const r = { code, timerSec: o.timer ? int(o.sec, 5, 180, 30) : 0, host: socket.id, chips: int(o.chips, 1, 100000, 100), pct: o.lastMan ? 100 : int(o.pct, 5, 100, 90), sb: o.blinds ? 1 : 0, hand: 0, board: [], burned: 0, dealer: -1, turn: -1, started: false, result: null, winner: null,
        players: [player(socket.id, String(o.name || "Giocatore").slice(0, 16), false), ...BOT_NAMES.slice(0, bots).map((n, i) => player("bot" + i, n, true))] };
      rooms.set(code, r); socket.data.tx = code; send(r);
    });
    socket.on("tx:join", ({ code, name } = {}) => {
      const r = rooms.get(String(code || "").toUpperCase());
      if (!r || r.started || r.players.length >= 8) return socket.emit("tx:error", "Partita non trovata, piena o già iniziata.");
      leave(); r.players.push(player(socket.id, String(name || "Giocatore").slice(0, 16), false)); socket.data.tx = r.code; send(r);
    });
    socket.on("tx:edit", (o = {}) => {
      const r = mine();
      if (!r || r.host !== socket.id || r.started) return;
      Object.assign(r, { chips: int(o.chips, 1, 100000, 100), pct: o.lastMan ? 100 : int(o.pct, 5, 100, 80), sb: o.blinds ? 1 : 0, timerSec: o.timer ? int(o.sec, 5, 180, 30) : 0 });
      const humans = r.players.filter((p) => !p.bot), bots = Math.min(8 - humans.length, int(o.bots, 0, 7, 0));
      r.players = [...humans, ...BOT_NAMES.slice(0, bots).map((n, i) => player("bot" + i, n, true))];
      send(r);
    });
    socket.on("tx:host", (id) => {
      const r = mine();
      if (r && r.host === socket.id && r.players.some((p) => p.id === id && !p.bot)) { r.host = id; send(r); }
    });
    socket.on("tx:start", () => {
      const r = mine();
      if (!r || r.host !== socket.id || (r.started && !r.winner) || r.players.length < 2) return;
      r.players.forEach((p) => { p.stack = r.chips; p.out = false; });
      r.target = Math.ceil((r.chips * r.players.length * r.pct) / 100);
      r.started = true; r.winner = null; r.hand = 0; r.dealer = -1;
      startHand(r); loop(r);
    });
    socket.on("tx:act", ({ type, amount } = {}) => {
      const r = mine();
      if (r?.started && act(r, r.players.findIndex((p) => p.id === socket.id), type, amount)) loop(r);
    });
    socket.on("tx:next", () => { const r = mine(); if (r?.result && !r.winner && r.host === socket.id) { startHand(r); loop(r); } });
    socket.on("tx:leave", leave);
    socket.on("disconnect", leave);
  });
}
module.exports = { attach, best, compare, score5, sidePots, startHand, act, dealStreet, newDeck, botDecision };

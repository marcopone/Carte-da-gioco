const path = require("path");
const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
app.use(express.static(path.join(__dirname, "public")));

const SUITS_31 = ["Denari", "Coppe", "Spade", "Bastoni"];
const SUIT_RANK_SCOMMESSA = { Bastoni: 1, Spade: 2, Coppe: 3, Denari: 4 };
const RANKS = [
  { label: "A", value: 11, num: 1, fileCode: "1" },
  { label: "2", value: 2, num: 2, fileCode: "2" },
  { label: "3", value: 3, num: 3, fileCode: "3" },
  { label: "4", value: 4, num: 4, fileCode: "4" },
  { label: "5", value: 5, num: 5, fileCode: "5" },
  { label: "6", value: 6, num: 6, fileCode: "6" },
  { label: "7", value: 7, num: 7, fileCode: "7" },
  { label: "F", value: 10, num: 8, fileCode: "8" },
  { label: "C", value: 10, num: 9, fileCode: "9" },
  { label: "R", value: 10, num: 10, fileCode: "10" }
];

const BOT_NAMES = [
  "Pippo", "Lillo", "Tobia", "Micio", "Briciola", "Gino", "Nino", "Rocco", "Cleo", "Zoe",
  "Mimmo", "Poldo", "Bubi", "Lola", "Tito", "Fufi", "Golia", "Brisco", "Artù", "Otto",
  "Birba", "Ciro", "Dante", "Elvis", "Fido", "Geppo", "Hugo", "Iago", "Jolly", "Kira",
  "Leo", "Moka", "Nala", "Oscar", "Paco", "Quark", "Rudy", "Sissi", "Theo", "Ugo",
  "Vito", "Wally", "Xena", "Yogi", "Zorro", "Biscotto", "Cannolo", "Tartufo", "Pistacchio", "Nocciola",
  "Brontolo", "Pallino", "Ciccio", "Spillo", "Lampo", "Nuvola", "Raggio", "Sasso", "Piuma", "Chicco",
  "Fagiolo", "Polpetta", "Muffin", "Brioche", "Tiramisù", "Gelato", "Cappuccino", "Espresso", "Caramello", "Marshmallow",
  "Scintilla", "Baccello", "Ghianda", "Castagna", "Mandorla", "Limone", "Mela", "Pera", "Fico", "Uva",
  "GattoMatto", "AssoDiCuori", "ReDiCoppe", "FanteVeloce", "Barone", "Duca", "Contino", "Marchese", "Mago", "Genio"
];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createDeck() {
  const deck = [];
  for (const suit of SUITS_31) {
    for (const rank of RANKS) {
      deck.push({ suit, label: rank.label, value: rank.value, num: rank.num, fileCode: rank.fileCode });
    }
  }
  return shuffle(deck);
}

function handScore31(hand) {
  const totals = { Denari: 0, Coppe: 0, Spade: 0, Bastoni: 0 };
  for (const c of hand) totals[c.suit] += Number(c.value) || 0;
  return Math.max(...Object.values(totals));
}

function bestSuitPotential31(cards) {
  let best = 0;
  for (const suit of SUITS_31) {
    const same = cards.filter((c) => c.suit === suit);
    const sum = same.reduce((acc, c) => acc + (Number(c.value) || 0), 0);
    const bonus = same.length === 2 ? 3 : same.length >= 3 ? 6 : 0;
    best = Math.max(best, sum + bonus);
  }
  return best;
}

const rooms = new Map();
const lobbyRelinks = new Map(); // `${game}:${oldCode}` -> { code, previousHostName, expiresAt }

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 5; i++) out += chars[crypto.randomInt(0, chars.length)];
  return out;
}

function maxPlayersForGame(game) {
  return game === "scommessa" ? 6 : 8;
}

function normalizeSpecialCard(val) {
  return val === "asso" ? "asso" : "re";
}

function normalizeLadderMode(val, legacyBounce = false) {
  if (val === "bounce" || val === "restart" || val === "one") return val;
  return legacyBounce ? "bounce" : "one";
}

function clearRoomTimers(room) {
  if (room.timerInterval) {
    clearInterval(room.timerInterval);
    room.timerInterval = null;
  }
  if (room.botTimeout) {
    clearTimeout(room.botTimeout);
    room.botTimeout = null;
  }
  if (room.roundReadyInterval) {
    clearInterval(room.roundReadyInterval);
    room.roundReadyInterval = null;
  }
  room.roundReadyDeadline = null;
  room.roundReadyIds = [];
  room.turnRemaining = 0;
}

function activePlayers(room) {
  return room.players.filter((p) => p.lives > 0);
}

function roundReadyCount(room) {
  return activePlayers(room).filter((p) => p.isBot || (room.roundReadyIds || []).includes(p.id)).length;
}

function advanceRoundIfReady(room) {
  if (!room || room.phase !== "round_over") return false;
  const alive = activePlayers(room);
  if (!alive.length) return false;
  const allReady = alive.every((p) => p.isBot || (room.roundReadyIds || []).includes(p.id));
  if (!allReady) return false;
  if (room.roundReadyInterval) {
    clearInterval(room.roundReadyInterval);
    room.roundReadyInterval = null;
  }
  room.roundReadyDeadline = null;
  if (room.game === "scommessa") startHandScommessa(room);
  else startHand31(room);
  return true;
}

function beginRoundReady(room) {
  if (room.roundReadyInterval) clearInterval(room.roundReadyInterval);
  room.roundReadyIds = activePlayers(room).filter((p) => p.isBot).map((p) => p.id);
  room.roundReadyDeadline = Date.now() + 20000;

  // I bot sono considerati automaticamente pronti: non possono bloccare la partita.
  if (advanceRoundIfReady(room)) return;

  room.roundReadyInterval = setInterval(() => {
    if (!room || room.phase !== "round_over") {
      if (room?.roundReadyInterval) clearInterval(room.roundReadyInterval);
      if (room) room.roundReadyInterval = null;
      return;
    }
    if (Date.now() >= room.roundReadyDeadline) {
      if (room.roundReadyInterval) clearInterval(room.roundReadyInterval);
      room.roundReadyInterval = null;
      room.roundReadyDeadline = null;
      if (room.game === "scommessa") startHandScommessa(room);
      else startHand31(room);
      return;
    }
    broadcastRoom(room);
  }, 1000);
  broadcastRoom(room);
}

function pickBotNames(count, usedNames = new Set()) {
  const available = shuffle(BOT_NAMES.filter((n) => !usedNames.has(n)));
  const out = [];
  for (let i = 0; i < count; i++) {
    if (available[i]) {
      out.push(available[i]);
      usedNames.add(available[i]);
    } else {
      out.push(`Automa ${i + 1}`);
    }
  }
  return out;
}

function syncBotsToCapacity(room, desiredBots) {
  const maxP = maxPlayersForGame(room.game);
  const humans = room.players.filter((p) => !p.isBot);
  const clamped = Math.max(0, Math.min(maxP - humans.length, Number(desiredBots) || 0));
  room.botCountSetting = clamped;

  const existingBots = room.players.filter((p) => p.isBot);
  const usedNames = new Set(humans.map((h) => h.name));
  const keptBots = existingBots.slice(0, clamped).map((b) => {
    usedNames.add(b.name);
    return { ...b, lives: room.livesSetting };
  });

  const missingCount = Math.max(0, clamped - keptBots.length);
  const newNames = pickBotNames(missingCount, usedNames);
  const addedBots = newNames.map((name, i) => ({
    id: `bot_${Date.now()}_${keptBots.length + i + 1}`,
    name,
    isBot: true,
    lives: room.livesSetting,
    hand: [],
    bid: null,
    tricks: 0,
    headChoice: null
  }));

  room.players = [...humans, ...keptBots, ...addedBots];
}

function isSpecialCard(card, specialCard) {
  if (!card || card.suit !== "Denari") return false;
  return specialCard === "asso" ? card.num === 1 : card.num === 10;
}

function cardPower(card, specialCard, mode = "max", isHeadRound = false) {
  if (!isHeadRound && isSpecialCard(card, specialCard)) {
    return mode === "min" ? -100 : 1000;
  }
  return (SUIT_RANK_SCOMMESSA[card.suit] || 0) * 20 + (card.num || 0);
}

function compareTrickPlays(a, b, specialCard, isHeadRound) {
  return cardPower(a.card, specialCard, a.mode, isHeadRound) - cardPower(b.card, specialCard, b.mode, isHeadRound);
}

function reshuffleDiscard31(room, keepTopAsDiscard = true) {
  if (room.discard.length === 0) return false;
  if (keepTopAsDiscard) {
    if (room.discard.length <= 1) return false;
    const top = room.discard.pop();
    room.deck = shuffle(room.discard);
    room.discard = [top];
  } else {
    const sh = shuffle(room.discard);
    room.discard = [sh.pop()];
    room.deck = sh;
  }
  room.lastSoundCue = "reshuffle";
  return true;
}

function ensureDeck31(room) {
  if (room.deck.length > 0) return true;
  if (reshuffleDiscard31(room, true)) room.lastEvent = "Mazzo esaurito: scarti rimescolati.";
  return room.deck.length > 0;
}

function nextAliveIndex(room, fromIndex) {
  let next = (fromIndex + 1) % room.players.length;
  let guard = 0;
  while (room.players[next].lives <= 0 && guard < room.players.length) {
    next = (next + 1) % room.players.length;
    guard++;
  }
  return next;
}

function publicRoomState(room) {
  const alive = activePlayers(room);
  const winner = room.phase === "finished" && alive.length === 1 ? alive[0] : null;
  const showAll31 = room.game === "31" && (room.phase === "round_over" || room.phase === "finished");
  const headRevealed = room.game === "scommessa" && room.cardsPerHand === 1 && (room.phase === "round_over" || room.phase === "finished");

  return {
    code: room.code,
    game: room.game,
    hostId: room.hostId,
    previousHostName: room.previousHostName || null,
    phase: room.phase,
    roundReadyCount: room.phase === "round_over" ? roundReadyCount(room) : 0,
    roundReadyRequired: room.phase === "round_over" ? activePlayers(room).length : 0,
    roundReadyRemaining: room.phase === "round_over" && room.roundReadyDeadline
      ? Math.max(0, Math.ceil((room.roundReadyDeadline - Date.now()) / 1000)) : 0,
    handNumber: room.handNumber,
    turnCountInHand: room.turnCountInHand,
    livesSetting: room.livesSetting,
    noMercy31: Boolean(room.noMercy31),
    botCountSetting: room.botCountSetting,
    timerEnabled: room.timerEnabled,
    turnTimerSetting: room.turnTimerSetting,
    turnRemaining: room.turnRemaining,
    turnIndex: room.turnIndex,
    lastEvent: room.lastEvent,
    lastSoundCue: room.lastSoundCue,
    lastAction31: room.lastAction31 || null,
    lastTrickWinnerId: room.lastTrickWinnerId || null,
    trickSeq: room.trickSeq || 0,
    thirtyOneEvent: room.thirtyOneEvent,
    winnerId: winner ? winner.id : null,
    winnerName: winner ? winner.name : null,
    knockerId: room.knockerId,
    remainingTurnsAfterKnock: room.remainingTurnsAfterKnock,
    deckCount: room.deck.length,
    discardTop: room.discard[room.discard.length - 1] || null,
    revealedHands: showAll31
      ? room.players.filter((p) => p.hand.length > 0).map((p) => ({
          id: p.id, name: p.name, isBot: p.isBot, lives: p.lives,
          score: handScore31(p.hand), lostLife: (room.lastLoserIds || []).includes(p.id), cards: p.hand
        }))
      : null,
    scommessaSettings: room.scommessaSettings,
    cardsPerHand: room.cardsPerHand,
    isHeadRound: room.cardsPerHand === 1,
    headRevealed,
    trickPlays: room.trickPlays || [],
    trickNumber: room.trickNumber || 0,
    scommessaSummary: room.scommessaSummary || null,
    players: room.players.map((p) => ({
      id: p.id,
      playerId: p.playerId || null,
      name: p.name,
      isBot: p.isBot,
      connected: p.connected !== false,
      lives: p.lives,
      eliminated: p.lives <= 0,
      bid: p.bid,
      tricks: p.tricks,
      headChoice: p.headChoice,
      headCard: room.game === "scommessa" && room.cardsPerHand === 1 && p.lives > 0
        ? (room.phase === "head_decision" ? p.hand[0] : (headRevealed ? p.hand[0] : null))
        : null
    }))
  };
}

function broadcastRoom(room) {
  for (const p of room.players) {
    if (p.isBot) continue;
    const state = publicRoomState(room);
    if (room.game === "scommessa" && room.phase === "head_decision" && p.lives > 0) {
      state.players = state.players.map((sp) => (sp.id === p.id ? { ...sp, headCard: null } : sp));
      state.yourHand = [];
      state.yourHeadCard = null;
    } else if (room.game === "scommessa" && room.cardsPerHand === 1 && p.lives > 0) {
      state.yourHand = [];
      state.yourHeadCard = p.hand[0] || null;
    } else {
      state.yourHand = p.hand;
      state.yourHeadCard = null;
    }

    const lostMap = room.lastLostByPlayer || {};
    state.yourLostLives = lostMap[p.id] || 0;
    state.yourReady = (room.roundReadyIds || []).includes(p.id) || p.isBot;

    const pendSpec = room.pendingSpecial && room.pendingSpecial.playerId === p.id ? room.pendingSpecial : null;
    io.to(p.id).emit("room:state", {
      ...state,
      yourId: p.id,
      drawnCard: room.pendingDraw && room.pendingDraw.playerId === p.id ? room.pendingDraw.card : null,
      drawnSource: room.pendingDraw && room.pendingDraw.playerId === p.id ? room.pendingDraw.source : null,
      pendingSpecial: pendSpec ? { index: pendSpec.index, card: pendSpec.card } : null
    });
  }
  room.lastSoundCue = null;
}

function startTurnTimer(room) {
  if (room.timerInterval) {
    clearInterval(room.timerInterval);
    room.timerInterval = null;
  }
  const activePhase = room.game === "31"
    ? room.phase === "playing"
    : ["bidding", "playing", "head_decision"].includes(room.phase);
  const currentPlayer = room.players[room.turnIndex];
  const disconnectedTurn = Boolean(currentPlayer && !currentPlayer.isBot && currentPlayer.connected === false);
  if (!activePhase || ((!room.timerEnabled || room.turnTimerSetting <= 0) && !disconnectedTurn)) {
    room.turnRemaining = 0;
    io.to(room.code).emit("timer:tick", { active: false, seconds: 0 });
    return;
  }
  let remaining = disconnectedTurn && (!room.timerEnabled || room.turnTimerSetting <= 0)
    ? 30
    : room.turnTimerSetting;
  room.turnRemaining = remaining;
  io.to(room.code).emit("timer:tick", { active: true, seconds: remaining });
  room.timerInterval = setInterval(() => {
    remaining -= 1;
    room.turnRemaining = Math.max(0, remaining);
    io.to(room.code).emit("timer:tick", { active: true, seconds: room.turnRemaining });
    if (remaining <= 0) {
      clearInterval(room.timerInterval);
      room.timerInterval = null;
      handleTimeout(room);
    }
  }, 1000);
}

function handleTimeout(room) {
  if (room.game === "31") {
    const current = room.players[room.turnIndex];
    if (!current || (current.isBot && current.connected !== false) || room.phase !== "playing") return;
    if (room.pendingDraw && room.pendingDraw.playerId === current.id) {
      room.discard.push(room.pendingDraw.card);
      room.pendingDraw = null;
    } else if (ensureDeck31(room)) {
      room.discard.push(room.deck.pop());
    }
    advanceTurn31(room);
    return;
  }
  const current = room.players[room.turnIndex];
  if (!current || (current.isBot && current.connected !== false)) return;
  if (room.phase === "bidding") submitBidScommessa(room, current.id, 0);
  else if (room.phase === "playing") {
    const idx = room.pendingSpecial && room.pendingSpecial.playerId === current.id ? room.pendingSpecial.index : 0;
    room.pendingSpecial = null;
    playCardScommessa(room, current.id, idx, "max");
  } else if (room.phase === "head_decision") submitHeadChoice(room, current.id, "no");
}

function removePlayerFromRoom(socket, permanent = false) {
  const code = socket.data.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  socket.leave(code);
  socket.data.roomCode = null;
  if (!room) return;

  const departing = room.players.find((p) => p.id === socket.id);
  if (!permanent && departing && !departing.isBot) {
    departing.connected = false;
    departing.disconnectedAt = Date.now();
    // Keep the player, cards and complete game state for at least 60 seconds.
    if (room.disconnectCleanupTimer) clearTimeout(room.disconnectCleanupTimer);
    const scheduleRoomCleanup = () => {
      room.disconnectCleanupTimer = setTimeout(() => {
        room.disconnectCleanupTimer = null;
        const humans = room.players.filter((p) => !p.isBot);
        const allDisconnected = humans.length > 0 && humans.every((p) => p.connected === false);
        if (!allDisconnected || rooms.get(room.code) !== room) return;
        const remainingGrace = Math.max(0, ...humans.map((p) => 60_000 - (Date.now() - (p.disconnectedAt || Date.now()))));
        if (remainingGrace > 0) {
          room.disconnectCleanupTimer = setTimeout(() => {
            room.disconnectCleanupTimer = null;
            const stillAllDisconnected = room.players.filter((p) => !p.isBot).every((p) => p.connected === false);
            if (stillAllDisconnected && rooms.get(room.code) === room) {
              clearRoomTimers(room);
              rooms.delete(room.code);
            }
          }, remainingGrace);
          if (room.disconnectCleanupTimer.unref) room.disconnectCleanupTimer.unref();
          return;
        }
        clearRoomTimers(room);
        rooms.delete(room.code);
      }, 60_000);
    };
    scheduleRoomCleanup();
    if (room.disconnectCleanupTimer.unref) room.disconnectCleanupTimer.unref();
    broadcastRoom(room);
    if (room.players[room.turnIndex]?.id === socket.id && room.phase !== "lobby" && room.phase !== "round_over" && room.phase !== "finished") {
      startTurnTimer(room);
    }
    return;
  }
  if (room.disconnectCleanupTimer) {
    clearTimeout(room.disconnectCleanupTimer);
    room.disconnectCleanupTimer = null;
  }
  room.players = room.players.filter((p) => p.id !== socket.id);
  const humans = room.players.filter((p) => !p.isBot);
  if (humans.length === 0) {
    clearRoomTimers(room);
    rooms.delete(code);
    return;
  }
  if (room.hostId === socket.id) room.hostId = humans[0].id;
  if (room.phase === "lobby") {
    syncBotsToCapacity(room, room.botCountSetting);
    broadcastRoom(room);
  } else {
    clearRoomTimers(room);
    room.phase = "lobby";
    room.pendingDraw = null;
    room.pendingSpecial = null;
    room.trickPlays = [];
    room.scommessaSummary = null;
    room.revealedHands = null;
    room.lastAction31 = null;
    for (const p of room.players) { p.hand = []; p.lives = room.livesSetting; p.bid = null; p.tricks = 0; p.headChoice = null; }
    io.to(room.code).emit("timer:tick", { active: false, seconds: 0 });
    broadcastRoom(room);
  }
}

/* ==================== LOGICA 31 ==================== */
function startHand31(room) {
  clearRoomTimers(room);
  const alive = activePlayers(room);
  if (alive.length <= 1) {
    room.phase = "finished";
    room.lastEvent = alive[0] ? `Vince ${alive[0].name}.` : "Partita terminata.";
    broadcastRoom(room);
    return;
  }
  room.handNumber += 1;
  room.turnCountInHand = 1;
  room.lastLoserIds = [];
  room.lastLostByPlayer = {};
  room.thirtyOneEvent = null;
  room.lastAction31 = null;
  room.deck = createDeck();
  room.discard = [];
  room.pendingDraw = null;
  room.knockerId = null;
  room.remainingTurnsAfterKnock = null;
  room.phase = "playing";
  room.lastSoundCue = "deal";
  for (const p of room.players) p.hand = p.lives > 0 ? [room.deck.pop(), room.deck.pop(), room.deck.pop()] : [];
  if (room.deck.length === 0) reshuffleDiscard31(room, false);
  if (room.deck.length > 0) room.discard.push(room.deck.pop());

  if (room.handNumber === 1) {
    room.starterIndex31 = room.players.findIndex((p) => p.lives > 0);
  } else {
    room.starterIndex31 = nextAliveIndex(room, room.starterIndex31 ?? 0);
  }
  room.turnIndex = room.starterIndex31;
  room.lastEvent = `Mano ${room.handNumber} · Primo turno: ${room.players[room.turnIndex].name}.`;
  const thirtyOnes = alive.filter((p) => handScore31(p.hand) === 31);
  if (thirtyOnes.length > 0) return resolveThirtyOne31(room, thirtyOnes);
  broadcastRoom(room);
  startTurnTimer(room);
  scheduleBot31(room);
}

function resolveThirtyOne31(room, winners) {
  clearRoomTimers(room);
  const names = winners.map((w) => w.name).join(", ");
  const verb = winners.length === 1 ? "ha fatto 31" : "hanno fatto 31";
  const losers = [];
  const lostMap = {};
  for (const p of room.players) {
    if (p.lives > 0 && !winners.some((w) => w.id === p.id)) {
      p.lives -= 1;
      losers.push(p.id);
      lostMap[p.id] = 1;
    }
  }
  room.lastLoserIds = losers;
  room.lastLostByPlayer = lostMap;
  room.thirtyOneEvent = { id: `${Date.now()}-${crypto.randomInt(1e5)}`, winnerIds: winners.map((w) => w.id) };
  room.phase = activePlayers(room).length <= 1 ? "finished" : "round_over";
  room.lastEvent = `${names} ${verb}.`;
  room.lastSoundCue = "round_end";
  if (room.phase === "round_over") beginRoundReady(room);
  if (room.phase !== "round_over") broadcastRoom(room);
}

function resolveKnock31(room) {
  clearRoomTimers(room);
  const alive = activePlayers(room);
  const scores = alive.map((p) => ({ p, score: handScore31(p.hand) }));

  let losers;
  if (room.noMercy31) {
    const maxScore = Math.max(...scores.map((s) => s.score));
    losers = scores.filter((s) => s.score < maxScore).map((s) => s.p);
  } else {
    const minScore = Math.min(...scores.map((s) => s.score));
    losers = scores.filter((s) => s.score === minScore).map((s) => s.p);
  }

  const lostMap = {};
  for (const l of losers) { l.lives -= 1; lostMap[l.id] = 1; }
  room.lastLoserIds = losers.map((l) => l.id);
  room.lastLostByPlayer = lostMap;
  room.phase = activePlayers(room).length <= 1 ? "finished" : "round_over";
  room.lastEvent = losers.length
    ? `Fine mano · Perde una vita ${losers.map((l) => l.name).join(", ")}.`
    : "Fine mano · Tutti a pari merito sul punteggio massimo.";
  room.lastSoundCue = "round_end";
  if (room.phase === "round_over") beginRoundReady(room);
  if (room.phase !== "round_over") broadcastRoom(room);
}

function advanceTurn31(room) {
  if (room.knockerId) {
    if (room.remainingTurnsAfterKnock <= 0) return resolveKnock31(room);
    room.remainingTurnsAfterKnock -= 1;
  }
  room.turnIndex = nextAliveIndex(room, room.turnIndex);
  room.turnCountInHand += 1;
  broadcastRoom(room);
  startTurnTimer(room);
  scheduleBot31(room);
}

function scheduleBot31(room) {
  if (room.phase !== "playing") return;
  const p = room.players[room.turnIndex];
  if (!p || !p.isBot || p.lives <= 0) return;
  room.botTimeout = setTimeout(() => {
    if (room.phase !== "playing") return;
    const cur = room.players[room.turnIndex];
    if (!cur || cur.id !== p.id) return;
    const score = handScore31(cur.hand);
    if (score === 31) return resolveThirtyOne31(room, [cur]);
    if (!room.knockerId && room.turnCountInHand > activePlayers(room).length && score >= 24) {
      room.knockerId = cur.id;
      room.remainingTurnsAfterKnock = Math.max(0, activePlayers(room).length - 1);
      room.lastEvent = `${cur.name} ha bussato.`;
      room.lastSoundCue = "knock";
      return advanceTurn31(room);
    }
    const topDiscard = room.discard[room.discard.length - 1];
    let drawn;
    let source = "deck";
    if (topDiscard && bestSuitPotential31([...cur.hand, topDiscard]) > bestSuitPotential31(cur.hand) + 4) {
      drawn = room.discard.pop();
      source = "discard";
      room.lastEvent = `${cur.name} ha pescato dagli scarti.`;
    } else {
      if (!ensureDeck31(room)) return advanceTurn31(room);
      drawn = room.deck.pop();
      room.lastEvent = `${cur.name} ha pescato dal mazzo.`;
    }
    const pool = [...cur.hand, drawn];
    let bestIdx = 0;
    let bestVal = -1;
    for (let i = 0; i < pool.length; i++) {
      const rem = pool.filter((_, idx) => idx !== i);
      const val = handScore31(rem) * 2 + bestSuitPotential31(rem) * 0.35;
      if (val > bestVal) { bestVal = val; bestIdx = i; }
    }
    const discarded = pool.splice(bestIdx, 1)[0];
    room.discard.push(discarded);
    cur.hand = pool;
    room.lastAction31 = {
      seq: (room.lastAction31?.seq || 0) + 1,
      playerId: cur.id,
      playerName: cur.name,
      source,
      drawnCard: drawn,
      discardedCard: discarded,
      replacedSlot: bestIdx === pool.length ? null : bestIdx
    };
    if (handScore31(cur.hand) === 31) return resolveThirtyOne31(room, [cur]);
    advanceTurn31(room);
  }, 1700);
}

/* ==================== LOGICA SCOMMESSA ==================== */
function startHandScommessa(room) {
  clearRoomTimers(room);
  const alive = activePlayers(room);
  if (alive.length <= 1) {
    room.phase = "finished";
    room.lastEvent = alive[0] ? `Vince ${alive[0].name}.` : "Partita terminata.";
    broadcastRoom(room);
    return;
  }

  room.handNumber += 1;
  room.scommessaSummary = null;
  room.lastLostByPlayer = {};
  room.lastTrickWinnerId = null;
  room.trickPlays = [];
  room.trickNumber = 0;
  room.pendingSpecial = null;
  room.lastSoundCue = "deal";

  const initialN = alive.length;
  const ladderMode = normalizeLadderMode(room.scommessaSettings.ladderMode, room.scommessaSettings.ladderBounce);
  if (!room.cardsPerHand) {
    room.cardsPerHand = initialN;
    room.scaleDir = -1;
    room.dealerIndex = room.players.findIndex((p) => p.lives > 0);
  } else {
    room.dealerIndex = nextAliveIndex(room, room.dealerIndex ?? 0);
    if (ladderMode === "bounce") {
      if (room.scaleDir === -1) {
        room.cardsPerHand = room.cardsPerHand > 1 ? room.cardsPerHand - 1 : 2;
        if (room.prevCards === 1) room.scaleDir = 1;
      } else {
        room.cardsPerHand += 1;
        if (room.cardsPerHand >= initialN) {
          room.cardsPerHand = initialN;
          room.scaleDir = -1;
        }
      }
    } else if (ladderMode === "restart") {
      room.cardsPerHand = room.cardsPerHand > 1 ? room.cardsPerHand - 1 : initialN;
    } else {
      room.cardsPerHand = room.cardsPerHand > 1 ? room.cardsPerHand - 1 : 1;
    }
  }
  room.prevCards = room.cardsPerHand;
  room.handLeadIndex = room.dealerIndex;
  room.trickLeadIndex = room.handLeadIndex;

  const deck = createDeck();
  for (const p of room.players) {
    p.bid = null;
    p.tricks = 0;
    p.headChoice = null;
    p.hand = p.lives > 0 ? deck.splice(0, room.cardsPerHand) : [];
  }

  if (room.cardsPerHand === 1) {
    room.phase = "head_decision";
    room.turnIndex = room.handLeadIndex;
    room.lastEvent = `Mano ${room.handNumber} · Carta in testa`;
    broadcastRoom(room);
    startTurnTimer(room);
    scheduleBotHeadDecisions(room);
  } else {
    room.phase = "bidding";
    room.bidOrder = [];
    let idx = room.handLeadIndex;
    for (let i = 0; i < alive.length; i++) {
      room.bidOrder.push(room.players[idx].id);
      idx = nextAliveIndex(room, idx);
    }
    room.bidStep = 0;
    room.turnIndex = room.players.findIndex((p) => p.id === room.bidOrder[0]);
    room.lastEvent = `Mano ${room.handNumber} · Scommesse`;
    broadcastRoom(room);
    startTurnTimer(room);
    scheduleBotScommessa(room);
  }
}

function submitBidScommessa(room, playerId, bid) {
  if (room.phase !== "bidding") return;
  const expectedId = room.bidOrder[room.bidStep];
  if (expectedId !== playerId) return;
  const p = room.players.find((pl) => pl.id === playerId);
  if (!p) return;

  const val = Math.max(0, Math.min(room.cardsPerHand, Number(bid)));
  const isLastBidder = room.bidStep === room.bidOrder.length - 1;
  const sumSoFar = room.bidOrder.slice(0, -1).reduce((acc, id) => {
    const pl = room.players.find((x) => x.id === id);
    return acc + (pl && pl.bid != null ? pl.bid : 0);
  }, 0);

  if (isLastBidder && sumSoFar + val === room.cardsPerHand) {
    if (!p.isBot) return io.to(playerId).emit("error:msg", "Il totale non può essere uguale alle carte in mano.");
    const options = [];
    for (let n = 0; n <= room.cardsPerHand; n++) {
      if (sumSoFar + n !== room.cardsPerHand) options.push(n);
    }
    p.bid = options.includes(val) ? val : (options[crypto.randomInt(0, options.length)] ?? 0);
  } else {
    p.bid = val;
  }

  room.bidStep += 1;
  if (room.bidStep >= room.bidOrder.length) {
    room.phase = "playing";
    room.trickNumber = 1;
    room.trickLeadIndex = room.handLeadIndex;
    room.trickPlays = [];
    room.turnIndex = room.trickLeadIndex;
    room.lastEvent = `Presa 1/${room.cardsPerHand}`;
    broadcastRoom(room);
    startTurnTimer(room);
    scheduleBotScommessa(room);
  } else {
    room.turnIndex = room.players.findIndex((pl) => pl.id === room.bidOrder[room.bidStep]);
    broadcastRoom(room);
    startTurnTimer(room);
    scheduleBotScommessa(room);
  }
}

function playCardScommessa(room, playerId, index, mode = "max") {
  if (room.phase !== "playing") return;
  const current = room.players[room.turnIndex];
  if (!current || current.id !== playerId) return;
  const card = current.hand[index];
  if (!card) return;

  if (isSpecialCard(card, room.scommessaSettings.specialCard) && !current.isBot && !room.pendingSpecial) {
    room.pendingSpecial = { playerId, index, card };
    return broadcastRoom(room);
  }

  current.hand.splice(index, 1);
  room.trickPlays.push({ playerId, playerName: current.name, card, mode });
  room.lastSoundCue = "play_card";

  const aliveCount = activePlayers(room).length;
  if (room.trickPlays.length < aliveCount) {
    room.turnIndex = nextAliveIndex(room, room.turnIndex);
    broadcastRoom(room);
    startTurnTimer(room);
    scheduleBotScommessa(room);
    return;
  }

  let winner = room.trickPlays[0];
  for (let i = 1; i < room.trickPlays.length; i++) {
    if (compareTrickPlays(room.trickPlays[i], winner, room.scommessaSettings.specialCard, false) > 0) {
      winner = room.trickPlays[i];
    }
  }
  const winIdx = room.players.findIndex((pl) => pl.id === winner.playerId);
  if (winIdx >= 0) room.players[winIdx].tricks += 1;
  room.lastTrickWinnerId = winner.playerId;
  room.trickSeq = (room.trickSeq || 0) + 1;
  room.lastSoundCue = "trick_win";

  clearRoomTimers(room);
  if (room.trickNumber < room.cardsPerHand) {
    room.lastEvent = `Presa a ${winner.playerName}`;
    broadcastRoom(room);
    room.botTimeout = setTimeout(() => {
      room.trickPlays = [];
      room.trickNumber += 1;
      room.trickLeadIndex = room.scommessaSettings.leaderFollowsTrick && winIdx >= 0
        ? winIdx
        : nextAliveIndex(room, room.trickLeadIndex);
      room.turnIndex = room.trickLeadIndex;
      room.phase = "playing";
      room.lastEvent = `Presa ${room.trickNumber}/${room.cardsPerHand}`;
      broadcastRoom(room);
      startTurnTimer(room);
      scheduleBotScommessa(room);
    }, 1700);
  } else {
    const rows = [];
    const lostMap = {};
    for (const p of room.players) {
      if (p.lives <= 0) continue;
      const diff = Math.abs((p.tricks || 0) - (p.bid || 0));
      p.lives = Math.max(0, p.lives - diff);
      lostMap[p.id] = diff;
      rows.push({ id: p.id, name: p.name, bid: p.bid, tricks: p.tricks, lost: diff, lives: p.lives });
    }
    room.lastLostByPlayer = lostMap;
    room.scommessaSummary = { mode: "ladder", rows };
    room.phase = activePlayers(room).length <= 1 ? "finished" : "round_over";
    room.lastEvent = "Fine mano";
    room.lastSoundCue = "round_end";
    if (room.phase === "round_over") beginRoundReady(room);
    if (room.phase !== "round_over") broadcastRoom(room);
  }
}

function submitHeadChoice(room, playerId, choice) {
  if (room.phase !== "head_decision") return;
  const p = room.players.find((pl) => pl.id === playerId);
  if (!p || p.lives <= 0 || p.headChoice) return;
  p.headChoice = choice === "yes" ? "yes" : "no";

  const alive = activePlayers(room);
  if (!alive.every((pl) => pl.headChoice)) return broadcastRoom(room);

  clearRoomTimers(room);
  let highest = alive[0];
  for (let i = 1; i < alive.length; i++) {
    if (compareTrickPlays({ card: alive[i].hand[0] }, { card: highest.hand[0] }, room.scommessaSettings.specialCard, true) > 0) {
      highest = alive[i];
    }
  }

  const rows = [];
  const lostMap = {};
  for (const pl of alive) {
    const isHighest = pl.id === highest.id;
    const lost = (pl.headChoice === "yes" && !isHighest) || (pl.headChoice === "no" && isHighest) ? 1 : 0;
    pl.lives = Math.max(0, pl.lives - lost);
    lostMap[pl.id] = lost;
    rows.push({ id: pl.id, name: pl.name, choice: pl.headChoice, card: pl.hand[0], isHighest, lost, lives: pl.lives });
  }
  room.lastLostByPlayer = lostMap;
  room.scommessaSummary = { mode: "head", rows };
  room.phase = activePlayers(room).length <= 1 ? "finished" : "round_over";
  room.lastEvent = `Carta più alta: ${highest.name}`;
  room.lastSoundCue = "reveal_end";
  if (room.phase === "round_over") beginRoundReady(room);
  if (room.phase !== "round_over") broadcastRoom(room);
}

function botEstimateBid(room, bot) {
  const aliveCount = activePlayers(room).length;
  const special = room.scommessaSettings.specialCard;
  let strength = 0;
  for (const c of bot.hand) {
    if (isSpecialCard(c, special)) strength += 1.25;
    else if (c.suit === "Denari" && c.num >= 7) strength += 1.05;
    else if (c.suit === "Coppe" && c.num >= 8) strength += 0.85;
    else if (c.num >= 9) strength += 0.7;
    else if (c.num >= 7) strength += 0.45;
    else strength += 0.12;
  }
  let raw = Math.round(strength * (aliveCount <= 3 ? 0.9 : 0.78));
  raw = Math.max(0, Math.min(room.cardsPerHand, raw));

  const isLast = room.bidStep === room.bidOrder.length - 1;
  if (isLast) {
    const sumSoFar = room.bidOrder.slice(0, -1).reduce((acc, id) => {
      const pl = room.players.find((x) => x.id === id);
      return acc + (pl && pl.bid != null ? pl.bid : 0);
    }, 0);
    if (sumSoFar + raw === room.cardsPerHand) {
      raw = raw > 0 ? raw - 1 : 1;
    }
  }
  return Math.max(0, Math.min(room.cardsPerHand, raw));
}

function botChooseCardPlay(room, bot) {
  const special = room.scommessaSettings.specialCard;
  const needTricks = (bot.bid ?? 0) - (bot.tricks || 0);
  const remainingTricks = bot.hand.length;

  let currentBestPower = -Infinity;
  for (const tp of room.trickPlays || []) {
    currentBestPower = Math.max(currentBestPower, cardPower(tp.card, special, tp.mode, false));
  }

  let chosenIdx = 0;
  let chosenMode = "max";

  if (needTricks <= 0) {
    let bestScore = Infinity;
    bot.hand.forEach((c, idx) => {
      const isSpec = isSpecialCard(c, special);
      const mode = isSpec ? "min" : "max";
      const pwr = cardPower(c, special, mode, false);
      if (pwr < bestScore) { bestScore = pwr; chosenIdx = idx; chosenMode = mode; }
    });
  } else if (needTricks >= remainingTricks) {
    let bestScore = -Infinity;
    bot.hand.forEach((c, idx) => {
      const pwr = cardPower(c, special, "max", false);
      if (pwr > bestScore) { bestScore = pwr; chosenIdx = idx; chosenMode = "max"; }
    });
  } else {
    const winners = bot.hand
      .map((c, idx) => ({ c, idx, pwr: cardPower(c, special, "max", false) }))
      .filter((x) => x.pwr > currentBestPower)
      .sort((a, b) => a.pwr - b.pwr);
    if (winners.length > 0) {
      chosenIdx = winners[0].idx;
      chosenMode = "max";
    } else {
      let bestScore = Infinity;
      bot.hand.forEach((c, idx) => {
        const isSpec = isSpecialCard(c, special);
        const mode = isSpec ? "min" : "max";
        const pwr = cardPower(c, special, mode, false);
        if (pwr < bestScore) { bestScore = pwr; chosenIdx = idx; chosenMode = mode; }
      });
    }
  }
  return { index: chosenIdx, mode: chosenMode };
}

function scheduleBotScommessa(room) {
  if (room.phase !== "bidding" && room.phase !== "playing") return;
  const p = room.players[room.turnIndex];
  if (!p || !p.isBot || p.lives <= 0) return;

  room.botTimeout = setTimeout(() => {
    if (room.phase === "bidding") {
      submitBidScommessa(room, p.id, botEstimateBid(room, p));
    } else if (room.phase === "playing") {
      const move = botChooseCardPlay(room, p);
      playCardScommessa(room, p.id, move.index, move.mode);
    }
  }, 1400);
}

function scheduleBotHeadDecisions(room) {
  if (room.phase !== "head_decision") return;
  const special = room.scommessaSettings.specialCard;
  for (const p of room.players) {
    if (!p.isBot || p.lives <= 0 || p.headChoice) continue;
    const others = activePlayers(room).filter((o) => o.id !== p.id);
    const maxOtherPower = others.reduce(
      (m, o) => Math.max(m, cardPower(o.hand[0], special, "max", true)),
      -Infinity
    );
    const choice = maxOtherPower < 68 ? "yes" : "no";
    submitHeadChoice(room, p.id, choice);
  }
}

function resumePlayerSocket(socket, playerId, roomId) {
  if (!playerId) return false;
  const room = roomId ? rooms.get(String(roomId).toUpperCase()) : [...rooms.values()].find((r) => r.players.some((p) => !p.isBot && p.playerId === playerId));
  if (!room) return false;
  const player = room.players.find((p) => !p.isBot && p.playerId === playerId);
  if (!player) return false;
  if (room.disconnectCleanupTimer) {
    clearTimeout(room.disconnectCleanupTimer);
    room.disconnectCleanupTimer = null;
  }
  const previousId = player.id;
  player.id = socket.id;
  player.connected = true;
  player.disconnectedAt = null;
  if (room.hostId === previousId) room.hostId = socket.id;
  socket.join(room.code);
  socket.data.roomCode = room.code;
  broadcastRoom(room);
  return true;
}

io.on("connection", (socket) => {
  const authPlayerId = socket.handshake.auth?.playerId;
  const authRoomId = socket.handshake.auth?.roomId;
  if (authPlayerId) resumePlayerSocket(socket, authPlayerId, authRoomId);

  socket.on("room:resume", ({ playerId, roomId }) => {
    if (!resumePlayerSocket(socket, playerId, roomId)) {
      socket.emit("room:resume_failed", { message: "La partita non è più disponibile. Potrebbe essere scaduto il tempo di riconnessione." });
    }
  });

  socket.on("room:create", ({ name, playerId, resumeToken, game = "31", lives, noMercy31 = false, botCount = 0, timerEnabled = false, turnTimer = 30, scommessaSettings = {} }) => {
    if (socket.data.roomCode) removePlayerFromRoom(socket, true);
    const cleanGame = game === "scommessa" ? "scommessa" : "31";
    const defaultLives = cleanGame === "scommessa" ? 2 : 3;
    const code = makeCode();
    const ladderMode = normalizeLadderMode(scommessaSettings.ladderMode, scommessaSettings.ladderBounce);
    const cleanName = String(name || "").trim().slice(0, 16);
    if (!cleanName) return socket.emit("error:msg", "Inserisci il tuo nome per continuare.");
    const room = {
      code,
      game: cleanGame,
      hostId: socket.id,
      previousHostName: cleanName,
      phase: "lobby",
      handNumber: 0,
      starterIndex31: 0,
      turnCountInHand: 0,
      livesSetting: Math.max(1, Math.min(10, Number(lives) || defaultLives)),
      noMercy31: cleanGame === "31" ? Boolean(noMercy31) : false,
      botCountSetting: 0,
      timerEnabled: Boolean(timerEnabled),
      turnTimerSetting: Math.max(5, Math.min(180, Number(turnTimer) || 30)),
      turnRemaining: 0,
      timerInterval: null,
      botTimeout: null,
      roundReadyInterval: null,
      roundReadyDeadline: null,
      roundReadyIds: [],
      lastLoserIds: [],
      lastLostByPlayer: {},
      lastTrickWinnerId: null,
      trickSeq: 0,
      thirtyOneEvent: null,
      lastSoundCue: null,
      lastAction31: null,
      deck: [],
      discard: [],
      cardsPerHand: null,
      dealerIndex: 0,
      handLeadIndex: 0,
      trickLeadIndex: 0,
      scaleDir: -1,
      trickPlays: [],
      trickNumber: 0,
      scommessaSettings: {
        specialCard: normalizeSpecialCard(scommessaSettings.specialCard),
        ladderMode,
        ladderBounce: ladderMode === "bounce",
        leaderFollowsTrick: Boolean(scommessaSettings.leaderFollowsTrick)
      },
      players: [{
        id: socket.id,
        name: cleanName,
        isBot: false,
        playerId: playerId || resumeToken || crypto.randomUUID(),
        resumeToken: resumeToken || playerId || null,
        connected: true,
        lives: Math.max(1, Math.min(10, Number(lives) || defaultLives)),
        hand: [], bid: null, tricks: 0, headChoice: null
      }],
      turnIndex: 0,
      knockerId: null,
      remainingTurnsAfterKnock: null,
      pendingDraw: null,
      pendingSpecial: null,
      lastEvent: "Sala d'attesa."
    };
    syncBotsToCapacity(room, botCount);
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    broadcastRoom(room);
  });

  socket.on("room:join", ({ code, name, playerId, resumeToken }) => {
    const cleanCode = (code || "").trim().toUpperCase();
    const cleanName = String(name || "").trim().slice(0, 16);
    if (!cleanName) return socket.emit("error:msg", "Inserisci il tuo nome per continuare.");
    let room = rooms.get(cleanCode);

    // Se la stanza precedente è stata chiusa ma esiste un relink di lobby, riaggancia lì
    if (!room) {
      for (const [k, rel] of lobbyRelinks.entries()) {
        if (rel.expiresAt < Date.now()) { lobbyRelinks.delete(k); continue; }
        if (k.endsWith(`:${cleanCode}`) && rooms.has(rel.code)) {
          room = rooms.get(rel.code);
          break;
        }
      }
    }

    if (!room) return socket.emit("error:msg", "Codice stanza non valido.");
    if (socket.data.roomCode && socket.data.roomCode !== room.code) removePlayerFromRoom(socket, true);
    if (room.phase !== "lobby") return socket.emit("error:msg", "La partita è già iniziata.");
    const humans = room.players.filter((p) => !p.isBot);
    if (humans.length >= maxPlayersForGame(room.game)) return socket.emit("error:msg", "La lobby è piena.");
    const botsCount = room.players.filter((p) => p.isBot).length;
    const nextBots = Math.min(botsCount, maxPlayersForGame(room.game) - humans.length - 1);
    room.players = [...humans, {
      id: socket.id,
      name: cleanName,
      isBot: false, playerId: playerId || resumeToken || crypto.randomUUID(), resumeToken: resumeToken || playerId || null, connected: true,
      lives: room.livesSetting, hand: [], bid: null, tricks: 0, headChoice: null
    }];
    syncBotsToCapacity(room, nextBots);

    // Se chi si unisce era l'host precedente, riprende l'host in automatico
    if (room.previousHostName && cleanName.toLowerCase() === room.previousHostName.toLowerCase()) {
      room.hostId = socket.id;
    }

    socket.join(room.code);
    socket.data.roomCode = room.code;
    broadcastRoom(room);
  });

  socket.on("room:leave", () => {
    removePlayerFromRoom(socket, true);
    socket.emit("room:left");
  });

  socket.on("disconnect", () => {
    removePlayerFromRoom(socket);
  });

  socket.on("room:transfer_host", ({ targetId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.phase !== "lobby" || room.hostId !== socket.id) return;
    const target = room.players.find((p) => p.id === targetId && !p.isBot);
    if (!target) return;
    room.hostId = target.id;
    room.previousHostName = target.name;
    broadcastRoom(room);
  });

  socket.on("room:settings", ({ lives, noMercy31, botCount, timerEnabled, turnTimer, scommessaSettings }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.phase !== "lobby") return;
    room.livesSetting = Math.max(1, Math.min(10, Number(lives) || room.livesSetting));
    if (room.game === "31" && typeof noMercy31 === "boolean") {
      room.noMercy31 = noMercy31;
    }
    room.timerEnabled = Boolean(timerEnabled);
    room.turnTimerSetting = Math.max(5, Math.min(180, Number(turnTimer) || 30));
    if (scommessaSettings && room.game === "scommessa") {
      const ladderMode = normalizeLadderMode(scommessaSettings.ladderMode, scommessaSettings.ladderBounce);
      room.scommessaSettings = {
        specialCard: normalizeSpecialCard(scommessaSettings.specialCard),
        ladderMode,
        ladderBounce: ladderMode === "bounce",
        leaderFollowsTrick: Boolean(scommessaSettings.leaderFollowsTrick)
      };
    }
    syncBotsToCapacity(room, botCount);
    for (const p of room.players) p.lives = room.livesSetting;
    broadcastRoom(room);
  });

  socket.on("game:start", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;
    if (room.players.length < 2) return socket.emit("error:msg", "Per iniziare servono almeno 2 giocatori, contando anche i bot.");
    room.handNumber = 0;
    room.starterIndex31 = 0;
    room.cardsPerHand = null;
    room.dealerIndex = 0;
    for (const p of room.players) p.lives = room.livesSetting;
    room.players = shuffle(room.players);
    if (room.game === "scommessa") startHandScommessa(room);
    else startHand31(room);
  });

  socket.on("game:next_round", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.phase !== "round_over") return;
    const player = room.players.find((p) => p.id === socket.id);
    if (!player || player.isBot || player.lives <= 0) return;
    room.roundReadyIds = room.roundReadyIds || [];
    if (!room.roundReadyIds.includes(player.id)) room.roundReadyIds.push(player.id);
    if (!advanceRoundIfReady(room)) broadcastRoom(room);
  });

  socket.on("game:new_lobby", ({ name } = {}) => {
    const oldCode = socket.data.roomCode;
    const room = oldCode ? rooms.get(oldCode) : null;
    const currentPlayer = room?.players.find((p) => p.id === socket.id);
    const clickerName = (name || currentPlayer?.name || "Giocatore").trim().slice(0, 16);
    const playerId = currentPlayer?.playerId || currentPlayer?.resumeToken || crypto.randomUUID();
    const resumeToken = playerId;
    if (currentPlayer) currentPlayer.resumeToken = null;

    if (!room) {
      return socket.emit("error:msg", "Stanza non trovata.");
    }
    clearRoomTimers(room);

    const relinkKey = `${room.game}:${room.code}`;
    const existingRelink = lobbyRelinks.get(relinkKey);
    let targetRoom = existingRelink && existingRelink.expiresAt > Date.now() ? rooms.get(existingRelink.code) : null;

    if (!targetRoom) {
      const prevHost = room.players.find((p) => p.id === room.hostId);
      const prevHostName = prevHost?.name || room.previousHostName || null;
      const newCode = makeCode();
      const newRoom = {
        code: newCode,
        game: room.game,
        hostId: socket.id,
        previousHostName: prevHostName,
        phase: "lobby",
        handNumber: 0,
        starterIndex31: 0,
        turnCountInHand: 0,
        livesSetting: room.livesSetting,
        noMercy31: Boolean(room.noMercy31),
        botCountSetting: 0,
        timerEnabled: room.timerEnabled,
        turnTimerSetting: room.turnTimerSetting,
        turnRemaining: 0,
        timerInterval: null,
        botTimeout: null,
        lastLoserIds: [],
        lastLostByPlayer: {},
        lastTrickWinnerId: null,
        trickSeq: 0,
        thirtyOneEvent: null,
        lastSoundCue: null,
        lastAction31: null,
        deck: [],
        discard: [],
        cardsPerHand: null,
        dealerIndex: 0,
        handLeadIndex: 0,
        trickLeadIndex: 0,
        scaleDir: -1,
        trickPlays: [],
        trickNumber: 0,
        scommessaSettings: { ...room.scommessaSettings },
        players: [{
          id: socket.id,
          name: clickerName,
          isBot: false,
          playerId,
          resumeToken,
          connected: true,
          lives: room.livesSetting,
          hand: [], bid: null, tricks: 0, headChoice: null
        }],
        turnIndex: 0,
        knockerId: null,
        remainingTurnsAfterKnock: null,
        pendingDraw: null,
        pendingSpecial: null,
        lastEvent: "Nuova lobby pronta."
      };
      syncBotsToCapacity(newRoom, room.botCountSetting);
      if (prevHostName && clickerName.toLowerCase() === prevHostName.toLowerCase()) {
        newRoom.hostId = socket.id;
      }
      rooms.set(newCode, newRoom);
      lobbyRelinks.set(relinkKey, { code: newCode, previousHostName: prevHostName, expiresAt: Date.now() + 10 * 60 * 1000 });
      targetRoom = newRoom;
    } else if (targetRoom.phase === "lobby") {
      const humans = targetRoom.players.filter((p) => !p.isBot);
      const already = humans.find((h) => h.id === socket.id);
      if (!already && humans.length < maxPlayersForGame(targetRoom.game)) {
        const botsCount = targetRoom.players.filter((p) => p.isBot).length;
        const nextBots = Math.min(botsCount, maxPlayersForGame(targetRoom.game) - humans.length - 1);
        targetRoom.players = [...humans, {
          id: socket.id,
          name: clickerName,
          isBot: false, playerId, resumeToken, connected: true,
          lives: targetRoom.livesSetting, hand: [], bid: null, tricks: 0, headChoice: null
        }];
        syncBotsToCapacity(targetRoom, nextBots);
      }
      if (targetRoom.previousHostName && clickerName.toLowerCase() === targetRoom.previousHostName.toLowerCase()) {
        targetRoom.hostId = socket.id;
      }
    }

    socket.leave(oldCode);
    socket.join(targetRoom.code);
    socket.data.roomCode = targetRoom.code;
    broadcastRoom(targetRoom);
  });

  socket.on("game:end", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;
    clearRoomTimers(room);
    room.phase = "lobby";
    room.pendingDraw = null;
    room.pendingSpecial = null;
    room.trickPlays = [];
    room.scommessaSummary = null;
    room.revealedHands = null;
    room.lastAction31 = null;
    for (const p of room.players) { p.hand = []; p.lives = room.livesSetting; p.bid = null; p.tricks = 0; p.headChoice = null; }
    io.to(room.code).emit("timer:tick", { active: false, seconds: 0 });
    broadcastRoom(room);
  });

  socket.on("turn:knock", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.game !== "31" || room.phase !== "playing" || room.pendingDraw) return;
    const cur = room.players[room.turnIndex];
    if (!cur || cur.id !== socket.id || room.knockerId) return;
    const aliveCount = activePlayers(room).length;
    room.knockerId = cur.id;
    room.remainingTurnsAfterKnock = Math.max(0, aliveCount - 1);
    room.lastEvent = `${cur.name} ha bussato.`;
    room.lastSoundCue = "knock";
    advanceTurn31(room);
  });
  socket.on("turn:draw", ({ source }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.game !== "31" || room.phase !== "playing" || room.pendingDraw) return;
    const cur = room.players[room.turnIndex];
    if (!cur || cur.id !== socket.id) return;
    const cleanSource = source === "discard" ? "discard" : "deck";
    const card = cleanSource === "discard" ? room.discard.pop() : (ensureDeck31(room) ? room.deck.pop() : null);
    if (!card) return;
    room.pendingDraw = { playerId: socket.id, card, source: cleanSource };
    room.lastAction31 = {
      seq: (room.lastAction31?.seq || 0) + 1,
      playerId: cur.id,
      playerName: cur.name,
      source: cleanSource,
      drawnCard: card,
      discardedCard: null,
      replacedSlot: null
    };
    room.lastSoundCue = "draw";
    broadcastRoom(room);
  });
  socket.on("turn:discard", ({ index }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.game !== "31" || room.phase !== "playing" || !room.pendingDraw) return;
    const cur = room.players[room.turnIndex];
    if (!cur || cur.id !== socket.id) return;
    const drawnCard = room.pendingDraw.card;
    const drawSource = room.pendingDraw.source || "deck";
    if (index === "drawn") {
      room.discard.push(drawnCard);
      room.lastAction31 = {
        seq: (room.lastAction31?.seq || 0) + 1,
        playerId: cur.id,
        playerName: cur.name,
        source: drawSource,
        drawnCard,
        discardedCard: drawnCard,
        replacedSlot: null
      };
    } else {
      const slot = Math.max(0, Math.min(cur.hand.length - 1, Number(index)));
      const discarded = cur.hand[slot];
      cur.hand[slot] = drawnCard;
      room.discard.push(discarded);
      room.lastAction31 = {
        seq: (room.lastAction31?.seq || 0) + 1,
        playerId: cur.id,
        playerName: cur.name,
        source: drawSource,
        drawnCard,
        discardedCard: discarded,
        replacedSlot: slot
      };
    }
    room.pendingDraw = null;
    if (handScore31(cur.hand) === 31) return resolveThirtyOne31(room, [cur]);
    advanceTurn31(room);
  });
  socket.on("turn:call31", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.game !== "31" || room.phase !== "playing") return;
    const cur = room.players[room.turnIndex];
    if (cur && cur.id === socket.id && handScore31(cur.hand) === 31) resolveThirtyOne31(room, [cur]);
  });

  socket.on("scommessa:bid", ({ bid }) => {
    const room = rooms.get(socket.data.roomCode);
    if (room && room.game === "scommessa") submitBidScommessa(room, socket.id, bid);
  });
  socket.on("scommessa:play", ({ index, mode }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.game !== "scommessa") return;
    if (mode === "cancel") {
      if (room.pendingSpecial && room.pendingSpecial.playerId === socket.id) {
        room.pendingSpecial = null;
        broadcastRoom(room);
      }
      return;
    }
    if (room.pendingSpecial && room.pendingSpecial.playerId === socket.id) {
      const idx = room.pendingSpecial.index;
      room.pendingSpecial = null;
      return playCardScommessa(room, socket.id, idx, mode === "min" ? "min" : "max");
    }
    playCardScommessa(room, socket.id, index, mode || "max");
  });
  socket.on("scommessa:head", ({ choice }) => {
    const room = rooms.get(socket.data.roomCode);
    if (room && room.game === "scommessa") submitHeadChoice(room, socket.id, choice);
  });
});

server.listen(PORT, () => console.log(`Hub attivo su porta ${PORT}`));

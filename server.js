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
  for (const c of hand) totals[c.suit] = (totals[c.suit] || 0) + (Number(c.value) || 0);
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

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let attempt = 0; attempt < 25; attempt++) {
    code = "";
    for (let i = 0; i < 5; i++) code += chars[crypto.randomInt(0, chars.length)];
    if (!rooms.has(code)) return code;
  }
  return `${code.slice(0, 3)}${crypto.randomInt(10, 99)}`;
}

function maxPlayersForGame(game) {
  return game === "scommessa" ? 6 : 8;
}

function normalizeSpecialCard(val) {
  return val === "asso" ? "asso" : "re";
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
  room.turnRemaining = 0;
}

function activePlayers(room) {
  return room.players.filter((p) => p.lives > 0);
}

function syncBotsToCapacity(room, desiredBots) {
  const maxP = maxPlayersForGame(room.game);
  const humans = room.players.filter((p) => !p.isBot);
  const clamped = Math.max(0, Math.min(Math.max(0, maxP - humans.length), Number(desiredBots) || 0));
  room.botCountSetting = clamped;
  const bots = [];
  for (let i = 0; i < clamped; i++) {
    bots.push({
      id: `bot_${i + 1}`,
      name: `Bot ${i + 1}`,
      isBot: true,
      lives: room.livesSetting,
      hand: [],
      bid: null,
      tricks: 0,
      headChoice: null
    });
  }
  room.players = [...humans, ...bots];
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
    phase: room.phase,
    handNumber: room.handNumber,
    turnCountInHand: room.turnCountInHand,
    livesSetting: room.livesSetting,
    botCountSetting: room.botCountSetting,
    timerEnabled: room.timerEnabled,
    turnTimerSetting: room.turnTimerSetting,
    turnRemaining: room.turnRemaining,
    turnIndex: room.turnIndex,
    lastEvent: room.lastEvent,
    lastSoundCue: room.lastSoundCue,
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
      name: p.name,
      isBot: p.isBot,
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

    const pendSpec = room.pending

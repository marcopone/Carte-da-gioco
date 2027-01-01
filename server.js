const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 8;
app.use(express.static(path.join(__dirname, "public")));

const SUITS = ["Denari", "Coppe", "Spade", "Bastoni"];
const RANKS = [
  { label: "A", value: 11, fileCode: "1" },
  { label: "2", value: 2, fileCode: "2" },
  { label: "3", value: 3, fileCode: "3" },
  { label: "4", value: 4, fileCode: "4" },
  { label: "5", value: 5, fileCode: "5" },
  { label: "6", value: 6, fileCode: "6" },
  { label: "7", value: 7, fileCode: "7" },
  { label: "F", value: 10, fileCode: "8" },
  { label: "C", value: 10, fileCode: "9" },
  { label: "R", value: 10, fileCode: "10" }
];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit, label: rank.label, value: rank.value, fileCode: rank.fileCode });
    }
  }
  return shuffle(deck);
}

function handScore(hand) {
  const totals = { Denari: 0, Coppe: 0, Spade: 0, Bastoni: 0 };
  for (const c of hand) totals[c.suit] += Number(c.value) || 0;
  return Math.max(...Object.values(totals));
}

function bestSuitPotential(cards) {
  let best = 0;
  for (const suit of SUITS) {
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
  let out = "";
  for (let i = 0; i < 5; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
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

function reshuffleFromDiscard(room, keepTopAsDiscard = true) {
  if (room.discard.length === 0) return false;
  let newDeck;
  if (keepTopAsDiscard) {
    if (room.discard.length <= 1) return false;
    const top = room.discard.pop();
    newDeck = shuffle(room.discard);
    room.discard = [top];
  } else {
    newDeck = shuffle(room.discard);
    room.discard = [newDeck.pop()];
  }
  room.deck = newDeck;
  return true;
}

function ensureDeckHasCard(room) {
  if (room.deck.length > 0) return true;
  const ok = reshuffleFromDiscard(room, true);
  if (ok) room.lastEvent = "Mazzo esaurito: scarti rimescolati.";
  return room.deck.length > 0;
}

function activePlayers(room) {
  return room.players.filter((p) => p.lives > 0);
}

function syncBotsToCapacity(room, desiredBots) {
  const humans = room.players.filter((p) => !p.isBot);
  const maxAllowedBots = Math.max(0, MAX_PLAYERS - humans.length);
  const clamped = Math.max(0, Math.min(maxAllowedBots, Number(desiredBots) || 0));
  room.botCountSetting = clamped;

  const bots = [];
  for (let i = 0; i < clamped; i++) {
    bots.push({
      id: `bot_${i + 1}`,
      name: `Bot ${i + 1}`,
      isBot: true,
      lives: room.livesSetting,
      hand: []
    });
  }
  room.players = [...humans, ...bots];
}

function publicRoomState(room) {
  const showAllHands = room.phase === "round_over" || room.phase === "finished";
  const alive = activePlayers(room);
  const winnerId = room.phase === "finished" && alive.length === 1 ? alive[0].id : null;

  return {
    code: room.code,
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
    knockerId: room.knockerId,
    remainingTurnsAfterKnock: room.remainingTurnsAfterKnock,
    deckCount: room.deck.length,
    discardTop: room.discard[room.discard.length - 1] || null,
    lastEvent: room.lastEvent,
    lastSoundCue: room.lastSoundCue,
    thirtyOneEvent: room.thirtyOneEvent,
    winnerId,
    lastLoserIds: room.lastLoserIds || [],
    revealedHands: showAllHands
      ? room.players
          .filter((p) => p.hand.length > 0)
          .map((p) => ({
            id: p.id,
            name: p.name,
            isBot: p.isBot,
            lives: p.lives,
            eliminated: p.lives <= 0,
            score: handScore(p.hand),
            lostLife: (room.lastLoserIds || []).includes(p.id),
            cards: p.hand
          }))
      : null,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      isBot: p.isBot,
      lives: p.lives,
      eliminated: p.lives <= 0,
      cardCount: p.hand.length
    }))
  };
}

function broadcastRoom(room) {
  for (const p of room.players) {
    if (p.isBot) continue;
    io.to(p.id).emit("room:state", {
      ...publicRoomState(room),
      yourId: p.id,
      yourHand: p.hand,
      drawnCard: room.pendingDraw && room.pendingDraw.playerId === p.id ? room.pendingDraw.card : null
    });
  }
  room.lastSoundCue = null;
}

function startTurnTimer(room) {
  if (room.timerInterval) {
    clearInterval(room.timerInterval);
    room.timerInterval = null;
  }
  if (room.phase !== "playing" || !room.timerEnabled || room.turnTimerSetting <= 0) {
    room.turnRemaining = 0;
    io.to(room.code).emit("timer:tick", { active: false, seconds: 0 });
    return;
  }

  let remaining = room.turnTimerSetting;
  room.turnRemaining = remaining;
  io.to(room.code).emit("timer:tick", { active: true, seconds: remaining });

  room.timerInterval = setInterval(() => {
    if (room.phase !== "playing") {
      clearInterval(room.timerInterval);
      room.timerInterval = null;
      return;
    }
    remaining -= 1;
    room.turnRemaining = Math.max(0, remaining);
    io.to(room.code).emit("timer:tick", { active: true, seconds: room.turnRemaining });

    if (remaining <= 0) {
      clearInterval(room.timerInterval);
      room.timerInterval = null;
      handleTurnTimeout(room);
    }
  }, 1000);
}

function handleTurnTimeout(room) {
  if (room.phase !== "playing") return;
  const current = room.players[room.turnIndex];
  if (!current || current.isBot) return;

  if (room.pendingDraw && room.pendingDraw.playerId === current.id) {
    const discarded = room.pendingDraw.card;
    room.pendingDraw = null;
    room.discard.push(discarded);
    room.lastEvent = `Tempo scaduto: ${current.name} ha scartato la carta pescata.`;
  } else if (ensureDeckHasCard(room)) {
    const drawn = room.deck.pop();
    room.discard.push(drawn);
    room.lastEvent = `Tempo scaduto: ${current.name} passa il turno.`;
  }

  if (handScore(current.hand) === 31) {
    resolveThirtyOne(room, [current]);
    return;
  }
  advanceTurn(room);
}

function startHand(room) {
  clearRoomTimers(room);
  const alive = activePlayers(room);
  if (alive.length <= 1) {
    room.phase = "finished";
    room.thirtyOneEvent = null;
    room.lastEvent = alive[0] ? `Vince ${alive[0].name}.` : "Partita terminata.";
    broadcastRoom(room);
    return;
  }

  room.handNumber = (room.handNumber || 0) + 1;
  room.turnCountInHand = 1;
  room.lastLoserIds = [];
  room.thirtyOneEvent = null;
  room.lastSoundCue = "deal";
  room.deck = createDeck();
  room.discard = [];
  room.pendingDraw = null;
  room.knockerId = null;
  room.remainingTurnsAfterKnock = null;
  room.phase = "playing";

  for (const p of room.players) {
    p.hand = p.lives > 0 ? [room.deck.pop(), room.deck.pop(), room.deck.pop()] : [];
  }

  if (room.deck.length === 0) reshuffleFromDiscard(room, false);
  if (room.deck.length > 0) room.discard.push(room.deck.pop());

  const firstAliveIdx = room.players.findIndex((p) => p.lives > 0);
  room.turnIndex = firstAliveIdx;
  const firstPlayer = room.players[firstAliveIdx];
  room.lastEvent = `Mano ${room.handNumber} · Primo turno: ${firstPlayer ? firstPlayer.name : ""}.`;

  const thirtyOnes = alive.filter((p) => handScore(p.hand) === 31);
  if (thirtyOnes.length > 0) {
    resolveThirtyOne(room, thirtyOnes);
    return;
  }
  broadcastRoom(room);
  startTurnTimer(room);
  scheduleBotTurnIfNeeded(room);
}

function resolveThirtyOne(room, winners) {
  clearRoomTimers(room);
  const names = winners.map((w) => w.name).join(", ");
  const verb = winners.length === 1 ? "ha fatto 31" : "hanno fatto 31";
  const losers = [];
  for (const p of room.players) {
    if (p.lives > 0 && !winners.some((w) => w.id === p.id)) {
      p.lives -= 1;
      losers.push(p.id);
    }
  }
  room.lastLoserIds = losers;
  room.lastSoundCue = "thirtyone";
  room.thirtyOneEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    winnerIds: winners.map((w) => w.id)
  };

  const aliveAfter = activePlayers(room);
  if (aliveAfter.length <= 1) {
    room.phase = "finished";
    room.lastEvent = `${names} ${verb} e vince la partita.`;
  } else {
    room.phase = "round_over";
    room.lastEvent = `${names} ${verb}. Gli altri perdono una vita.`;
  }
  broadcastRoom(room);
}

function resolveKnock(room) {
  clearRoomTimers(room);
  const alive = activePlayers(room);
  const scores = alive.map((p) => ({ p, score: handScore(p.hand) }));
  const minScore = Math.min(...scores.map((s) => s.score));
  const losers = scores.filter((s) => s.score === minScore).map((s) => s.p);
  for (const l of losers) l.lives -= 1;
  room.lastLoserIds = losers.map((l) => l.id);
  room.thirtyOneEvent = null;
  room.lastSoundCue = "round_end";

  const aliveAfter = activePlayers(room);
  if (aliveAfter.length <= 1) {
    room.phase = "finished";
    room.lastEvent = `Fine mano · Vince ${aliveAfter[0] ? aliveAfter[0].name : "nessuno"}.`;
  } else {
    room.phase = "round_over";
    room.lastEvent = `Fine mano · Punteggio minimo ${minScore}: perde una vita ${losers.map((l) => l.name).join(", ")}.`;
  }
  broadcastRoom(room);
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

function advanceTurn(room) {
  if (room.knockerId) {
    room.remainingTurnsAfterKnock -= 1;
    if (room.remainingTurnsAfterKnock <= 0) {
      resolveKnock(room);
      return;
    }
  }
  room.turnIndex = nextAliveIndex(room, room.turnIndex);
  room.turnCountInHand += 1;
  broadcastRoom(room);
  startTurnTimer(room);
  scheduleBotTurnIfNeeded(room);
}

function chooseBestDiscardIndex(pool, addHumanNoise = true) {
  let bestIdx = 0;
  let bestValue = -Infinity;
  for (let i = 0; i < pool.length; i++) {
    const remaining = pool.filter((_, idx) => idx !== i);
    const score = handScore(remaining);
    const potential = bestSuitPotential(remaining);
    const noise = addHumanNoise ? (Math.random() - 0.5) * 2.2 : 0;
    const total = score * 2 + potential * 0.35 + noise;
    if (total > bestValue) {
      bestValue = total;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function scheduleBotTurnIfNeeded(room) {
  if (room.phase !== "playing") return;
  const p = room.players[room.turnIndex];
  if (!p || !p.isBot || p.lives <= 0) return;

  room.botTimeout = setTimeout(() => {
    if (room.phase !== "playing") return;
    const current = room.players[room.turnIndex];
    if (!current || current.id !== p.id) return;

    const score = handScore(current.hand);
    if (score === 31) {
      resolveThirtyOne(room, [current]);
      return;
    }

    const knockThreshold = 24 + (Math.random() < 0.25 ? 2 : 0);
    if (!room.knockerId && room.turnCountInHand > activePlayers(room).length && score >= knockThreshold) {
      room.knockerId = current.id;
      room.remainingTurnsAfterKnock = Math.max(0, activePlayers(room).length - 1);
      room.lastEvent = `${current.name} ha bussato.`;
      room.lastSoundCue = "knock";
      advanceTurn(room);
      return;
    }

    const topDiscard = room.discard[room.discard.length - 1];
    let drawn;
    let shouldTakeDiscard = false;
    if (topDiscard) {
      const currentPotential = bestSuitPotential(current.hand);
      const testPool = [...current.hand, topDiscard];
      const bestIdx = chooseBestDiscardIndex(testPool, false);
      const afterDiscard = testPool.filter((_, idx) => idx !== bestIdx);
      const gain = (handScore(afterDiscard) - score) * 2 + (bestSuitPotential(afterDiscard) - currentPotential) * 0.35;
      shouldTakeDiscard = gain >= 3.5 && Math.random() < 0.85;
    }

    if (shouldTakeDiscard) {
      drawn = room.discard.pop();
      room.lastEvent = `${current.name} ha pescato dagli scarti.`;
    } else {
      if (!ensureDeckHasCard(room)) {
        advanceTurn(room);
        return;
      }
      drawn = room.deck.pop();
      room.lastEvent = `${current.name} ha pescato dal mazzo.`;
    }

    const pool = [...current.hand, drawn];
    const discardIdx = chooseBestDiscardIndex(pool, true);
    const [discarded] = pool.splice(discardIdx, 1);
    current.hand = pool;
    room.discard.push(discarded);

    if (handScore(current.hand) === 31) {
      resolveThirtyOne(room, [current]);
      return;
    }
    advanceTurn(room);
  }, 950);
}

io.on("connection", (socket) => {
  socket.on("room:create", ({ name, lives = 3, botCount = 2, timerEnabled = false, turnTimer = 30 }) => {
    const code = makeCode();
    const livesClamped = Math.max(1, Math.min(10, Number(lives) || 3));
    const timerSec = Math.max(5, Math.min(180, Number(turnTimer) || 30));

    const room = {
      code,
      hostId: socket.id,
      phase: "lobby",
      handNumber: 0,
      turnCountInHand: 0,
      livesSetting: livesClamped,
      botCountSetting: 0,
      timerEnabled: Boolean(timerEnabled),
      turnTimerSetting: timerSec,
      turnRemaining: 0,
      timerInterval: null,
      botTimeout: null,
      lastLoserIds: [],
      thirtyOneEvent: null,
      lastSoundCue: null,
      players: [
        {
          id: socket.id,
          name: (name || "Giocatore 1").trim().slice(0, 16),
          isBot: false,
          lives: livesClamped,
          hand: []
        }
      ],
      deck: [],
      discard: [],
      turnIndex: 0,
      knockerId: null,
      remainingTurnsAfterKnock: null,
      pendingDraw: null,
      lastEvent: "In attesa di avviare la partita."
    };
    syncBotsToCapacity(room, botCount);
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    broadcastRoom(room);
  });

  socket.on("room:join", ({ code, name }) => {
    const cleanCode = (code || "").trim().toUpperCase();
    const room = rooms.get(cleanCode);
    if (!room) return socket.emit("error:msg", "Codice stanza non valido.");
    if (room.phase !== "lobby") return socket.emit("error:msg", "La partita è già iniziata.");

    const humans = room.players.filter((p) => !p.isBot);
    if (humans.length >= MAX_PLAYERS) {
      return socket.emit("error:msg", "La lobby è piena.");
    }

    const cleanName = (name || "Giocatore").trim().slice(0, 16);
    const currentBots = room.players.filter((p) => p.isBot).length;
    const targetBots = Math.min(currentBots, MAX_PLAYERS - humans.length - 1);

    room.players = [
      ...humans,
      {
        id: socket.id,
        name: cleanName,
        isBot: false,
        lives: room.livesSetting,
        hand: []
      }
    ];
    syncBotsToCapacity(room, targetBots);

    socket.join(cleanCode);
    socket.data.roomCode = cleanCode;
    room.lastEvent = `${cleanName} è entrato nella lobby.`;
    broadcastRoom(room);
  });

  socket.on("room:settings", ({ lives, botCount, timerEnabled, turnTimer }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.phase !== "lobby") return;
    room.livesSetting = Math.max(1, Math.min(10, Number(lives) || 3));
    room.timerEnabled = Boolean(timerEnabled);
    room.turnTimerSetting = Math.max(5, Math.min(180, Number(turnTimer) || 30));
    syncBotsToCapacity(room, botCount);
    for (const p of room.players) p.lives = room.livesSetting;
    broadcastRoom(room);
  });

  socket.on("game:start", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;
    room.handNumber = 0;
    for (const p of room.players) p.lives = room.livesSetting;
    room.players = shuffle(room.players);
    startHand(room);
  });

  socket.on("game:end", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;
    clearRoomTimers(room);
    room.phase = "lobby";
    room.pendingDraw = null;
    room.knockerId = null;
    room.remainingTurnsAfterKnock = null;
    room.lastLoserIds = [];
    room.thirtyOneEvent = null;
    room.deck = [];
    room.discard = [];
    for (const p of room.players) {
      p.hand = [];
      p.lives = room.livesSetting;
    }
    room.lastEvent = "Partita terminata dall'host.";
    io.to(room.code).emit("timer:tick", { active: false, seconds: 0 });
    broadcastRoom(room);
  });

  socket.on("game:next_round", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.phase !== "round_over") return;
    startHand(room);
  });

  socket.on("turn:knock", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.phase !== "playing" || room.pendingDraw) return;
    const current = room.players[room.turnIndex];
    if (!current || current.id !== socket.id || room.knockerId) return;
    room.knockerId = current.id;
    room.remainingTurnsAfterKnock = Math.max(0, activePlayers(room).length - 1);
    room.lastEvent = `${current.name} ha bussato.`;
    room.lastSoundCue = "knock";
    advanceTurn(room);
  });

  socket.on("turn:draw", ({ source }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.phase !== "playing" || room.pendingDraw) return;
    const current = room.players[room.turnIndex];
    if (!current || current.id !== socket.id) return;

    let card;
    if (source === "discard") {
      if (room.discard.length === 0) return;
      card = room.discard.pop();
      room.lastEvent = `${current.name} ha pescato dagli scarti.`;
    } else {
      if (!ensureDeckHasCard(room)) return;
      card = room.deck.pop();
      room.lastEvent = `${current.name} ha pescato dal mazzo.`;
    }
    room.pendingDraw = { playerId: socket.id, card };
    room.lastSoundCue = "draw";
    broadcastRoom(room);
  });

  socket.on("turn:discard", ({ index }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.phase !== "playing" || !room.pendingDraw) return;
    if (room.pendingDraw.playerId !== socket.id) return;
    const current = room.players[room.turnIndex];
    if (!current || current.id !== socket.id) return;

    const pool = [...current.hand, room.pendingDraw.card];
    const discardIdx = index === "drawn" ? pool.length - 1 : Number(index);
    if (discardIdx < 0 || discardIdx >= pool.length) return;

    const [discarded] = pool.splice(discardIdx, 1);
    current.hand = pool;
    room.discard.push(discarded);
    room.pendingDraw = null;

    if (handScore(current.hand) === 31) {
      resolveThirtyOne(room, [current]);
      return;
    }
    advanceTurn(room);
  });

  socket.on("turn:call31", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.phase !== "playing") return;
    const current = room.players[room.turnIndex];
    if (!current || current.id !== socket.id) return;
    if (handScore(current.hand) === 31) {
      resolveThirtyOne(room, [current]);
    }
  });
});

server.listen(PORT, () => console.log(`Trentuno attivo su porta ${PORT}`));

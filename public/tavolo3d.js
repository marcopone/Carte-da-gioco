(() => {
  if (!window.THREE) return;
  const T = THREE, $ = (id) => document.getElementById(id);
  let renderer;
  try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true }); } catch (e) { return; }
  document.addEventListener("fullscreenchange", () => document.fullscreenElement && screen.orientation?.lock?.("landscape").catch(() => {}));
  document.head.insertAdjacentHTML("beforeend", `<style>
  #stage3d{position:relative;height:clamp(380px,62vh,600px);margin:0 -10px;display:none}
  @media (orientation:landscape) and (max-height:560px){#stage3d{height:86vh}}
  #stage3d canvas,#stage3d .labels{position:absolute;inset:0;width:100%;height:100%}
  .labels{pointer-events:none;z-index:2}.labels>div{position:absolute;transform:translate(-50%,-100%);zoom:.62;white-space:nowrap}
  .labels .p-card{background:rgba(5,18,16,.9);padding:8px 12px}
  body.t3d #gamePlayers{display:none}
  #stage3d>.felt{position:absolute;inset:0;z-index:3;pointer-events:none;background:none!important;box-shadow:none!important;border:0;margin:0;padding:0;min-height:0;animation:none}
  #stage3d>.felt::before{display:none}
  #deck31Wrap,#discard31Wrap{position:absolute;transform:translate(-50%,-50%)}
  #stage3d #deck31Wrap,#stage3d #discard31Wrap{opacity:.01;pointer-events:auto}#stage3d .muted{display:none}
  #stage3d #knock31Btn{position:absolute;right:8px;bottom:8px;pointer-events:auto}
  #stage3d>#feltScommessa>div{opacity:0}</style>`);
  const stage = document.createElement("div"); stage.id = "stage3d";
  const labels = document.createElement("div"); labels.className = "labels";
  stage.append(renderer.domElement, labels);
  $("gamePlayers").before(stage);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, 0.1, 100);
  scene.add(new T.HemisphereLight(0xfff4dd, 0x10221c, 0.75));
  const sun = new T.DirectionalLight(0xffe6b0, 0.75);
  sun.position.set(-4, 10, 3); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 });
  sun.shadow.mapSize.set(1024, 1024); scene.add(sun);
  const mat = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: 0.7, ...o });
  function mesh(geo, m, parent, x = 0, y = 0, z = 0) {
    const o = new T.Mesh(geo, m); o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true; parent.add(o); return o;
  }
  const cyl = (a, b, h) => new T.CylinderGeometry(a, b, h, 64);
  const lamp = new T.PointLight(0xffd9a0, 0.6, 16); lamp.position.set(0, 4, 0); scene.add(lamp);
  const table = new T.Group(), figures = new T.Group(); scene.add(table, figures);
  let rx = 3, rz = 4;
  function buildTable() {
    table.clear();
    mesh(cyl(1, 0.93, 0.55), mat(0x3d170d, { roughness: 0.4 }), table, 0, -0.3).scale.set(rx + 0.35, 1, rz + 0.35);
    mesh(cyl(1, 1, 0.08), mat(0x0f6b49, { roughness: 1 }), table, 0, -0.02).scale.set(rx, 1, rz);
    for (const [grow, tube, color, o] of [[0.18, 0.07, 0x4a1c10, { roughness: 0.3 }], [-0.05, 0.012, 0xe3bd6a, { metalness: 0.7, roughness: 0.3 }]]) {
      const r = mesh(new T.TorusGeometry(1, tube, 16, 96), mat(color, o), table, 0, 0.07);
      r.rotation.x = Math.PI / 2; r.scale.set(rx + grow, rz + grow, 2.5);
    }
    mesh(cyl(0.6, 1.3, 2.4), mat(0x2a100a), table, 0, -1.7);
    const line = mesh(new T.TorusGeometry(1, 0.006, 8, 96), mat(0xe3bd6a, { metalness: 0.6 }), table, 0, 0.025);
    line.rotation.x = Math.PI / 2; line.scale.set(rx * 0.62, rz * 0.62, 1);
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      mesh(new T.SphereGeometry(0.035, 8, 8), mat(0xe3bd6a, { metalness: 0.8, roughness: 0.25 }), table, Math.cos(a) * (rx + 0.34), -0.12, Math.sin(a) * (rz + 0.34));
    }
    mesh(cyl(1, 1, 0.05), mat(0x3a0d18, { roughness: 1 }), table, 0, -2.9).scale.set(rx + 3, 1, rz + 3);
  }
  const loader = new T.TextureLoader(), cache = {};
  const face = (url) => cache[url] || (cache[url] = mat(0xffffff, { map: loader.load(url) }));
  const cream = mat(0xeadfc0), cardGeo = new T.BoxGeometry(0.85, 0.014, 1.36);
  const url = (c) => c ? `/carte/${c.fileCode || c.num}${SUIT_FILE[c.suit] || "d"}.jpg` : "/carte/bg.jpg";
  const V = (x, y, z) => new T.Vector3(x, y, z), deckAt = V(-0.65, 0.05, 0), discardAt = V(0.65, 0.05, 0);
  // Ogni carta è un unico oggetto: si sposta da dove si trova a dove deve arrivare.
  const all = new Set(), movers = new Set(), fans = new Map(), trick = new Map(), taken = new Set(), busy = new Set();
  let pile = [], counts = {}, prevDeck = null, mixing = false, holdUntil = 0, heldGoal = null, heldLook = null, flying = 0, prevFrame = performance.now(), stackM = [], layout = {}, handKey = "", seen31, seenUn, seenTrick, drawnFor = null, clickRect = null, drawnRect = null;
  const TH = 0.015;
  const Q = (x, y, z) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z, "YXZ"));
  const pose = (p, q = Q(0, 0, 0), s = 0.98) => ({ p, q, s });
  const deckPose = () => pose(deckAt.clone().setY(0.6)), discPose = (i = pile.length) => pose(V(state?.game === "uomo_nero" ? 0 : 0.65, 0.04 + i * TH, 0), Q(0, state?.game === "uomo_nero" ? ((i * 37) % 11 - 5) * 0.07 : 0.06, 0));
  function setFace(m, c) { m.userData.face = url(c); m.material = [cream, cream, face(url(c)), face("/carte/bg.jpg"), cream, cream]; }
  function card(c, at) {
    const m = mesh(cardGeo, cream, scene); setFace(m, c);
    m.position.copy(at.p); m.quaternion.copy(at.q); m.scale.setScalar(at.s); all.add(m); return m;
  }
  function drop(m) { if (!m) return; scene.remove(m); all.delete(m); movers.delete(m); }
  function move(m, to, done, v = 0.026) {
    Object.assign(m.userData, { a: { p: m.position.clone(), q: m.quaternion.clone(), s: m.scale.x }, to, t: 0, v, done }); movers.add(m);
  }
  const heading = (m, to) => {
    const t = m.userData.to;
    return movers.has(m) && t && t.p && t.p.distanceTo(to.p) < 0.05 && Math.abs(t.s - to.s) < 0.05 && t.q.angleTo(to.q) < 0.08;
  };
  const fan = (id) => fans.get(id) || fans.set(id, []).get(id);
  // Traduce il posto di una carta sullo schermo (la tua mano) in un punto della scena.
  function domPose(r) {
    const box = stage.getBoundingClientRect();
    const dir = V(((r.left + r.width / 2 - box.left) / box.width) * 2 - 1, 1 - ((r.top + r.height / 2 - box.top) / box.height) * 2, 0.5).unproject(cam).sub(cam.position).normalize();
    const depth = 5 * dir.dot(cam.getWorldDirection(V(0, 0, 0))), o = new T.Object3D();
    o.position.copy(cam.position).addScaledVector(dir, 5); o.lookAt(cam.position); o.rotateX(Math.PI / 2);
    return pose(o.position, o.quaternion, (2 * depth * 0.364 * (r.height / box.height)) / 1.36);
  }
  const handRect = () => { const b = stage.getBoundingClientRect(); return { left: b.left + b.width / 2 - 30, top: b.bottom - 110, width: 60, height: 100 }; };
  function toDom(m, sel, i, done) {
    const e = document.querySelectorAll(sel + " .card-img")[i];
    if (!e) { drop(m); return null; }
    const r = e.getBoundingClientRect(); e.style.visibility = "hidden";
    move(m, () => domPose(r), () => { drop(m); e.style.visibility = ""; done?.(); });
    return r;
  }
  document.addEventListener("pointerdown", (ev) => {
    const slot = ev.target.closest?.("#hand31 .card-img, #drawn31 .card-img, #handScommessa .card-img, #handScommessa .card-slot, #unHandCards .card-img");
    if (slot) clickRect = slot.getBoundingClientRect();
  }, true);
  renderer.domElement.addEventListener("click", (ev) => {
    if (!stage.classList.contains("drawing")) return;
    const b = stage.getBoundingClientRect(), ray = new T.Raycaster(), f = fan(state.uomoNeroTargetId);
    ray.setFromCamera({ x: ((ev.clientX - b.left) / b.width) * 2 - 1, y: 1 - ((ev.clientY - b.top) / b.height) * 2 }, cam);
    const hit = ray.intersectObjects(f, false)[0];
    if (!hit) return;
    stage.classList.remove("drawing"); beep();
    socket.emit("uomonero:draw", { index: f.indexOf(hit.object) });
  });
  let seats = [], last = null, felt = null, home = null, sizeKey = "";
  function mount(game) {
    const want = $(game === "31" ? "felt31" : game === "uomo_nero" ? "feltUomoNero" : "feltScommessa");
    if (want === felt) return;
    if (felt) home.prepend(felt);
    felt = want; home = felt.parentNode; stage.append(felt);
  }
  const lathe = new T.LatheGeometry([[0, 0], [0.42, 0], [0.4, 0.35], [0.52, 0.8], [0.46, 0.98], [0.16, 1.08], [0, 1.08]].map((q) => new T.Vector2(q[0], q[1])), 32);
  const ball = (r) => new T.SphereGeometry(r, 32, 24), skins = [0xe8b996, 0xc68e6a, 0xf0c8a8, 0x9a6a4a], hairs = [0x241711, 0x6b3f1f, 0xb9903f, 0x8d8d8d];
  function figure(x, z, color, out, i) {
    const g = new T.Group(); g.position.set(x, -0.45, z); g.lookAt(0, -0.45, 0); figures.add(g);
    const suit = mat(out ? 0x444444 : color, { roughness: 0.55 }), skin = mat(out ? 0x777777 : skins[i % 4], { roughness: 0.6 });
    mesh(lathe, suit, g).scale.z = 0.65;
    mesh(new T.ConeGeometry(0.17, 0.5, 3), mat(0xf4f1ea), g, 0, 0.82, 0.3).rotation.x = Math.PI;
    mesh(new T.BoxGeometry(0.06, 0.36, 0.04), mat(0x8c1c2c), g, 0, 0.8, 0.39);
    mesh(cyl(0.11, 0.13, 0.2), skin, g, 0, 1.15);
    mesh(ball(0.3), skin, g, 0, 1.47).scale.y = 1.12;
    mesh(new T.SphereGeometry(0.325, 32, 16, 0, Math.PI * 2, 0, 1.35), mat(hairs[(i + 1) % 4]), g, 0, 1.52, -0.03).rotation.x = -0.3;
    for (const side of [-1, 1]) {
      mesh(ball(0.035), mat(0x14100e), g, side * 0.1, 1.5, 0.28);
      const arm = mesh(cyl(0.1, 0.13, 0.75), suit, g, side * 0.47, 0.65, 0.25); arm.rotation.set(-1.05, 0, side * 0.12);
      mesh(ball(0.11), skin, g, side * 0.42, 0.52, 0.65);
    }
    const leather = mat(0x4a0f1c, { roughness: 0.35 }), gold = mat(0xe3bd6a, { metalness: 0.7, roughness: 0.3 });
    mesh(new T.BoxGeometry(1.25, 1.4, 0.18), leather, g, 0, 0.4, -0.48);
    mesh(cyl(0.625, 0.625, 0.18), leather, g, 0, 1.1, -0.48).rotation.x = Math.PI / 2;
    mesh(new T.TorusGeometry(0.625, 0.035, 8, 40, Math.PI), gold, g, 0, 1.1, -0.39);
    for (const side of [-1, 1]) {
      mesh(ball(0.2), suit, g, side * 0.42, 0.9, 0).scale.z = 0.8;
      mesh(ball(0.07), skin, g, side * 0.3, 1.46, 0);
      mesh(new T.BoxGeometry(0.11, 0.025, 0.03), mat(0x241711), g, side * 0.1, 1.58, 0.29);
      if (i % 3 === 0) mesh(new T.TorusGeometry(0.075, 0.012, 8, 24), gold, g, side * 0.1, 1.5, 0.31);
    }
    mesh(new T.TorusGeometry(0.08, 0.018, 8, 16, Math.PI), mat(0x7a2e2e), g, 0, 1.36, 0.28).rotation.z = Math.PI;
    if (out) greyOut(g);
  }
  function greyOut(g) {
    g.traverse((o) => {
      if (!o.material) return;
      const c = o.material.color, l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
      o.material = mat(new T.Color(l, l, l), { roughness: 0.85 });
    });
  }
  let tags = [], goal = null, look = null;
  const aim = V0(0, -0.2, 0.2);
  function V0(x, y, z) { return new T.Vector3(x, y, z); }
  const beep = () => { if (typeof playSound === "function") playSound("draw31", () => {}); };
  let zoomAfter = 0, revealAt = 0;
  const shown = () => revealAt > 0 && performance.now() >= revealAt;
  function frame(m, color) {
    let f = m.userData.frame;
    if (!f) { if (color == null) return; f = m.userData.frame = new T.Mesh(new T.BoxGeometry(1.06, 0.02, 1.56), new T.MeshBasicMaterial()); f.position.y = -0.012; m.add(f); }
    f.visible = color != null; if (color != null) f.material.color.setHex(color);
  }
  // Mazzo finito: la carta in cima resta da parte, il resto si capovolge e torna mazzo.
  function remix(s) {
    const top = pile.pop(), rest = pile.splice(0);
    if (!top || !rest.length) { if (top) pile.push(top); return; }
    mixing = true;
    if (s.lastSoundCue !== "reshuffle" && typeof playSound === "function") playSound("reshuffle", () => {});
    move(top, pose(V(1.9, 0.06, 0)), undefined, 0.04);
    setTimeout(() => rest.forEach((m, i) => move(m, pose(V(-0.65, 0.04 + i * TH, 0), Q(0, 0, Math.PI)), undefined, 0.014)), 400);
    setTimeout(() => move(top, discPose(0), () => { rest.forEach(drop); pile.unshift(top); mixing = false; last = null; }, 0.03), 1900);
  }
  // Uomo Nero: coppie e Assi scartati volano dalla mano alla pila centrale, girandosi.
  function pairs(s) {
    const d = s.uomoNeroLastDraw, fresh = d && d.seq !== counts.seq, cards = s.discardPile || [];
    let next = counts.total ?? cards.length, at = 0;
    for (const p of s.players) {
      if (counts[p.id] === undefined) continue;
      let lost = counts[p.id] - p.cardCount + (fresh && d.drawerId === p.id ? 1 : 0) - (fresh && d.targetId === p.id ? 1 : 0);
      for (; lost > 0 && next < cards.length; lost--, next++, at++) {
        const c = cards[next], mine = p.id === s.yourId, f = fan(p.id);
        let i = f.length - 1; while (i >= 0 && movers.has(f[i])) i--;
        const m = !mine && i >= 0 ? f.splice(i, 1)[0] : card(c, mine ? domPose(clickRect || handRect()) : deckPose());
        setFace(m, c); if (!mine) m.quaternion.multiply(Q(0, 0, Math.PI));
        const slot = next; flying++; beep();
        setTimeout(() => move(m, discPose(slot), () => { pile.push(m); flying--; last = null; }, 0.018), at * 180);
      }
    }
    counts = { seq: d?.seq, total: cards.length };
    s.players.forEach((p) => { counts[p.id] = p.cardCount; });
  }
  function events(s) {
    const me = s.yourId, seatAt = (id) => id === me ? V(0, 0.6, rz - 0.2) : seats[s.players.findIndex((p) => p.id === id)];
    const a = s.lastAction31;
    if (s.game === "31" && a?.drawnCard && a.seq !== seen31) {
      seen31 = a.seq;
      const pid = a.playerId, mine = pid === me, fromPile = a.source === "discard";
      const discard = () => {
        let m;
        if (mine) {
          const slot = a.replacedSlot;
          m = card(a.discardedCard, domPose((slot == null ? drawnRect : clickRect) || handRect()));
          if (slot != null && drawnRect) toDom(card(a.drawnCard, domPose(drawnRect)), "#hand31", slot);
        } else {
          const f = fan(pid), i = a.replacedSlot == null ? f.length - 1 : Math.min(a.replacedSlot, f.length - 1);
          m = f.splice(i, 1)[0] || card(null, deckPose()); setFace(m, a.discardedCard); busy.add(pid);
        }
        drawnFor = null;
        move(m, discPose(), () => { pile.push(m); flying--; busy.delete(pid); last = null; });
      };
      const draw = (then) => {
        let m = fromPile ? pile.pop() : null;
        if (m) setFace(m, a.drawnCard); else m = card(fromPile ? a.drawnCard : null, fromPile ? discPose() : deckPose());
        drawnFor = pid;
        if (mine) { setFace(m, a.drawnCard); drawnRect = toDom(m, "#drawn31", 0); return; }
        const f = fan(pid); f.push(m); beep(); if (then) busy.add(pid);
        move(m, layout[pid].pose(f.length - 1, f.length), then);
      };
      // Finché uno scarto è in volo, la pila non si ridisegna.
      if (a.discardedCard) flying++;
      if (!a.discardedCard) draw(); else if (drawnFor === pid) discard(); else draw(discard);
    }
    const d = s.uomoNeroLastDraw;
    if (s.game === "uomo_nero" && d && d.seq !== seenUn) {
      seenUn = d.seq;
      const from = d.targetId, to = d.drawerId;
      let m = from === me ? card(d.card, domPose(handRect())) : fan(from).splice(d.targetIndex, 1)[0];
      m = m || card(null, deckPose());
      if (from === me) {
        frame(m, 0xef4444); fan(to).push(m); busy.add(to); beep();
        zoomAfter = performance.now() + 3000; setTimeout(() => { last = null; }, 3050);
        const b = stage.getBoundingClientRect();
        move(m, domPose({ left: b.left + b.width / 2 - 45, top: b.top + b.height * 0.28, width: 90, height: 141 }),
          () => setTimeout(() => move(m, layout[to].pose(fan(to).length - 1, fan(to).length), () => { frame(m, null); setFace(m, null); busy.delete(to); last = null; }, 0.018), 800), 0.025);
      } else if (to === me) {
        setFace(m, d.card); m.quaternion.multiply(Q(0, 0, Math.PI));
        const b = stage.getBoundingClientRect(), slot = document.querySelectorAll("#unHandCards .card-img")[d.destIndex];
        if (slot) slot.style.visibility = "hidden";
        const front = { left: b.left + b.width / 2 - 50, top: b.top + b.height * 0.2, width: 100, height: 157 };
        holdUntil = performance.now() + 2000; setTimeout(() => { last = null; }, 2050);
        move(m, () => domPose(front), () => setTimeout(() => toDom(m, "#unHandCards", d.destIndex), 1200), 0.025);
      }
      else {
        const f = fan(to); f.push(m); busy.add(to); beep();
        move(m, layout[to].pose(f.length - 1, f.length), () => { setFace(m, null); busy.delete(to); last = null; }, 0.018);
      }
    }
    if (s.game !== "scommessa") return;
    (s.trickPlays || []).forEach((tp, i) => {
      const key = url(tp.card), seat = seats[s.players.findIndex((p) => p.id === tp.playerId)];
      if (!seat || trick.has(key) || taken.has(key)) return;
      const m = tp.playerId === me ? card(tp.card, domPose(clickRect || handRect())) : fan(tp.playerId).pop() || card(tp.card, pose(seat));
      setFace(m, tp.card); trick.set(key, m);
      move(m, pose(V(seat.x * 0.42, 0.06 + i * 0.017, seat.z * 0.26 - 0.1), Q(0, (i - 1.5) * 0.09, 0)));
    });
    if (s.trickSeq !== seenTrick) {
      seenTrick = s.trickSeq;
      const to = seatAt(s.lastTrickWinnerId);
      if (to) setTimeout(() => {
        trick.forEach((m, key) => { taken.add(key); move(m, pose(to, Q(Math.PI, 0, 0), 0.6), () => drop(m)); });
        trick.clear();
      }, 1100);
    }
  }
  const call = document.createElement("div"); call.id = "turnCall"; call.textContent = "Tocca a te"; document.body.append(call);
  let lastTurn = "";
  let sceneryKey = "", sizeDone = "";
  const shownNow = () => (shown() ? 1 : 0);
  function sync(s) {
    mount(s.game);
    const n = s.players.length, me = Math.max(0, s.players.findIndex((p) => p.id === s.yourId));
    const wide = true;
    rx = wide ? 4.5 : 3; rz = 2.6;
    const w = stage.clientWidth, h = stage.clientHeight;
    if (sizeDone !== w + "x" + h) { renderer.setSize(w, h, false); sizeDone = w + "x" + h; } cam.aspect = w / h;
    const d = Math.max((rx + 1.1) / (0.364 * cam.aspect), (rz + 1) * 2.5);
    goal = V(0, d * 0.8, d * 0.62); look = V(0, -0.2, -0.6);
    if (performance.now() < holdUntil && heldGoal) { goal = heldGoal; look = heldLook; } cam.updateProjectionMatrix(); tags = [];
    const scenery = [rx, rz, me, s.handNumber, s.scommessaSummary ? 1 : 0, shownNow(), ...s.players.map((p) => p.id + (p.eliminated ? 0 : 1))].join();
    const redraw = scenery !== sceneryKey; sceneryKey = scenery;
    if (redraw) { buildTable(); figures.clear(); } seats = [];
    const hk = `${s.code}-${s.game}-${s.handNumber}`;
    if (hk !== handKey) {
      handKey = hk; [...all].forEach(drop); fans.clear(); trick.clear(); taken.clear(); busy.clear();
      pile = []; flying = 0; mixing = false; prevDeck = null; counts = {}; stackM = []; drawnFor = null;
      seen31 = s.lastAction31?.seq; seenUn = s.uomoNeroLastDraw?.seq; seenTrick = s.trickSeq;
    }
    const headDone = s.game === "scommessa" && s.scommessaSummary?.mode === "head";
    if (!headDone) revealAt = 0;
    else if (!revealAt) { revealAt = performance.now() + 1500; setTimeout(() => { last = null; }, 1550); }
    document.body.classList.toggle("revealed", headDone);
    layout = {};
    const grid = $("gamePlayers").children, colors = [0x1f4e8c, 0x8c2f39, 0x6b4c9a, 0x2f7d4f, 0xa86a1d, 0x2b6f77, 0x7a3b69, 0x50607a];
    labels.innerHTML = "";
    s.players.forEach((p, i) => {
      const a = Math.PI / 2 + ((i - me) * 2 * Math.PI) / n, cx = Math.cos(a), cz = Math.sin(a), mine = i === me;
      const seat = V(cx * (rx + 0.5), 0.4, cz * (rz + 0.5)); seats[i] = seat;
      if (!mine && redraw) figure(cx * (rx + 0.75), cz * (rz + 0.75), colors[i % 8], p.eliminated && !(s.cardsPerHand === 1 && s.scommessaSummary?.mode === "head" && !shown()), i);
      const tag = document.createElement("div"); tag.innerHTML = grid[i] ? grid[i].outerHTML : p.name; labels.append(tag);
      const card = tag.firstElementChild;
      const rank = s.game === "uomo_nero" ? (s.uomoNeroRankings || []).indexOf(p.id) : -1;
      if (card && rank >= 0) card.insertAdjacentHTML("beforeend", p.id === s.uomoNeroLoserId ? `<div class="score lost">Asso</div>` : `<div class="score">${rank + 1}°</div>`);
      const result = s.game === "31" && s.revealedHands?.find((r) => r.id === p.id);
      if (card && result) card.insertAdjacentHTML("beforeend", `<div class="score ${result.lostLife ? "lost" : ""}">${Number(result.score)} pt</div>`);
      const headRow = s.game === "scommessa" && s.cardsPerHand === 1 && s.scommessaSummary?.mode === "head" ? s.scommessaSummary.rows.find((r) => r.id === p.id) : null;
      if (card && s.game === "scommessa" && s.cardsPerHand === 1 && (!p.eliminated || headRow)) {
        const row = shown() && headRow;
        const out = row && p.eliminated ? `<div class="score lost">Eliminato</div>` : "";
        // Prima di girare la carta le vite restano quelle di prima, per non svelare l'esito.
        const lives = headRow?.lost && !shown() ? p.lives + 1 : p.lives;
        card.classList.remove("eliminated");
        card.classList.add("bet");
        card.innerHTML = `<div class="who"></div>${row ? `<div class="say ${row.lost ? "over" : "ok"}">${["no", false].includes(row.choice) ? "Non prendo" : "Prendo"}</div>` : ""}${out}<div class="hp">♥ ${lives}</div>`;
        card.querySelector(".who").textContent = p.name;
      }
      if (card && s.game === "scommessa" && s.cardsPerHand > 1 && !p.eliminated) {
        const done = p.tricks || 0, state3 = p.bid == null ? "" : done > p.bid ? "over" : done === p.bid ? "ok" : "";
        card.classList.add("bet");
        card.innerHTML = `<div class="who"></div><div class="num ${state3}">${p.bid == null ? "<small>deve scommettere</small>" : `<small>prese</small> ${done} <small>su</small> ${p.bid}`}</div><div class="hp">♥ ${p.lives}</div>`;
        card.querySelector(".who").textContent = p.name;
      }
      if (mine) tag.className = "me"; else tags.push([tag, V(seat.x, 1.9, seat.z)]);
      const open = s.revealedHands?.find((r) => r.id === p.id);
      const mineRow = s.game === "scommessa" && s.cardsPerHand === 1 && s.scommessaSummary?.mode === "head" ? s.scommessaSummary.rows.find((r) => r.id === p.id) : null;
      const head = s.game === "scommessa" && s.cardsPerHand === 1 && (p.lives > 0 || Boolean(mineRow));
      const cards = head ? [p.id === s.yourId && s.phase === "head_decision" ? null : p.headCard || mineRow?.card || null] : open ? open.cards : mine ? [] : Array(p.cardCount).fill(null);
      const spread = s.game === "uomo_nero" && s.uomoNeroSubPhase === "draw" && s.players[s.turnIndex]?.id === s.yourId && s.uomoNeroTargetId === p.id;
      layout[p.id] = { cards, pose: (k, n) => {
        if (spread && performance.now() >= zoomAfter) {
          const cols = Math.min(n, Math.ceil(Math.sqrt(n * 2.5))), rows = Math.ceil(n / cols), row = Math.floor(k / cols);
          const along = (k % cols - ((row === rows - 1 ? n - row * cols : cols) - 1) / 2) * 0.95, depth = (row - (rows - 1) / 2) * 1.42;
          return pose(V(cx * (rx - 1.6 + depth) - cz * along, 0.3, cz * (rz - 1.3 + depth) + cx * along), Q(0, Math.atan2(cx, cz), 0), 0.95);
        }
        const off = (k - (n - 1) / 2) * (open ? 0.6 : Math.min(0.3, 1.6 / n));
        const inR = head ? 1.1 : 0.55;
        return pose(V(cx * (rx - inR) - cz * off, 0.05 + k * 0.017, cz * (rz - inR * 0.8) + cx * off), Q(0, head ? 0 : Math.atan2(cx, cz), 0), head ? 1.15 : 0.6);
      } };
    });
    if (s.game === "31" && prevDeck !== null && s.deckCount > prevDeck) remix(s);
    prevDeck = s.deckCount;
    events(s);
    if (s.game === "uomo_nero") pairs(s);
    document.body.classList.toggle("reveal31", s.game === "31" && Boolean(s.revealedHands));
    const is31 = s.game === "31", over = Boolean(is31 ? s.revealedHands : s.game === "scommessa" && s.scommessaSummary);
    document.body.classList.toggle("g31", is31);
    document.body.classList.toggle("gsc", s.game === "scommessa");
    document.body.classList.toggle("gun", s.game === "uomo_nero");
    handsBtn.style.display = over ? "" : "none";
    if (!over) document.body.classList.remove("show-hands");
    handsBtn.textContent = document.body.classList.contains("show-hands") ? "Chiudi" : is31 ? "Vedi mani" : "Vedi resoconto";
    const turn = s.phase === "head_decision" ? !s.players[me]?.headChoice && s.players[me]?.lives > 0
      : ["playing", "bidding"].includes(s.phase) && s.players[s.turnIndex]?.id === s.yourId;
    document.body.classList.toggle("myturn", Boolean(turn));
    const turnId = turn ? `${s.code}-${s.handNumber}-${s.phase}-${s.trickNumber}-${s.turnCountInHand}-${s.turnIndex}` : "";
    if (turnId && turnId !== lastTurn) { call.classList.remove("go"); void call.offsetWidth; call.classList.add("go"); }
    if (!turn) call.classList.remove("go");
    lastTurn = turnId;
    if (drawnFor && !busy.size && s.players[s.turnIndex]?.id !== drawnFor) drawnFor = null;
    for (const [id, f] of fans) if (!layout[id]) { f.forEach(drop); fans.delete(id); }
    for (const p of s.players) {
      if (busy.has(p.id)) continue;
      const { cards, pose: at } = layout[p.id], f = fan(p.id);
      const n = cards.length + (drawnFor === p.id && p.id !== s.yourId ? 1 : 0);
      while (f.length > n) drop(f.pop());
      while (f.length < n) {
        const own = s.game === "31" && p.id === s.yourId && document.querySelectorAll("#hand31 .card-img")[f.length];
        f.push(card(cards[f.length], own ? domPose(own.getBoundingClientRect()) : deckPose()));
      }
      f.forEach((m, k) => {
        const to = at(k, n), turnUp = k < cards.length && m.userData.face !== url(cards[k]);
        if (turnUp) {
          const hidden = m.userData.face === url(null);
          setFace(m, cards[k]);
          if (hidden && s.game === "scommessa" && s.cardsPerHand === 1) { m.quaternion.multiply(Q(0, 0, Math.PI)); move(m, to, undefined, 0.016); return; }
        }
        const row = s.game === "scommessa" && shown() && s.scommessaSummary.rows.find((r) => r.id === p.id);
        frame(m, row ? (row.lost ? 0xef4444 : 0x22c55e) : null);
        if (!heading(m, to) && (m.position.distanceTo(to.p) > 0.02 || m.quaternion.angleTo(to.q) > 0.05 || Math.abs(m.scale.x - to.s) > 0.02)) move(m, to);
      });
    }
    const deckN = s.game === "31" && !mixing ? s.deckCount : s.game === "31" ? stackM.length : 0;
    while (stackM.length > deckN) drop(stackM.pop());
    while (stackM.length < deckN) stackM.push(card(null, pose(V(-0.65, 0.04 + stackM.length * TH, 0))));
    if (!flying && !mixing && s.game !== "scommessa") {
      const want = s.discardTop ? s.discardCount : 0;
      while (pile.length > want) drop(pile.shift());
      while (pile.length < want) pile.unshift(card(s.discardTop, discPose(0)));
      pile.forEach((m, i) => {
        const c = s.discardPile ? s.discardPile[i] : i === want - 1 ? s.discardTop : null;
        if (c && m.userData.face !== url(c)) setFace(m, c);
        const to = discPose(i);
        if (!movers.has(m) && m.position.distanceTo(to.p) > 0.02) { m.position.copy(to.p); m.quaternion.copy(to.q); m.scale.setScalar(to.s); }
      });
    }
    const ti = s.players.findIndex((p) => p.id === s.uomoNeroTargetId);
    const drawing = s.game === "uomo_nero" && s.phase === "playing" && s.uomoNeroSubPhase === "draw" && s.players[s.turnIndex]?.id === s.yourId && seats[ti];
    const zoom = Boolean(drawing) && performance.now() >= zoomAfter;
    stage.classList.toggle("drawing", zoom);
    if (zoom) {
      const a = Math.PI / 2 + ((ti - me) * 2 * Math.PI) / n, t = V(Math.cos(a) * (rx - 1.6), 0, Math.sin(a) * (rz - 1.3));
      look = t; goal = t.clone().addScaledVector(t.clone().normalize(), -2.4).setY(6);
      heldGoal = goal; heldLook = look;
    }
  }
  const jolly = document.createElement("div"); jolly.id = "jolly3d"; jolly.style.display = "none"; stage.append(jolly);
  function loop() {
    requestAnimationFrame(loop);
    const s = typeof state !== "undefined" ? state : null;
    const on = Boolean(s && ["31", "scommessa", "uomo_nero"].includes(s.game) && $("gameScreen").style.display !== "none");
    stage.style.display = on ? "block" : "none";
    document.body.classList.toggle("t3d", on);
    if (!on) { $("summaryBox").style.display = ""; last = null; lastTurn = ""; call.classList.remove("go"); document.body.classList.remove("myturn"); return; }
    const key = stage.clientWidth + "x" + stage.clientHeight;
    if (s !== last || key !== sizeKey) { last = s; sizeKey = key; sync(s); }
    const step = 1 - Math.pow(0.93, Math.min(6, (performance.now() - prevFrame) / 16.7)); cam.position.lerp(goal, step); aim.lerp(look, step); cam.lookAt(aim); cam.updateMatrixWorld();
    // Le zone toccabili seguono la visuale a ogni fotogramma, anche mentre si muove.
    for (const [id, at] of [["deck31Wrap", deckAt], ["discard31Wrap", discardAt]]) {
      const v = at.clone().project(cam), box = $(id);
      box.style.left = (v.x + 1) * 50 + "%"; box.style.top = (1 - v.y) * 50 + "%";
    }
    const jp = s.game === "scommessa" && (s.trickPlays || []).find((t) => t.isJolly), jm = jp && trick.get(url(jp.card));
    jolly.style.display = jm ? "" : "none";
    if (jm) {
      const v = jm.position.clone().project(cam);
      jolly.style.left = (v.x + 1) * 50 + "%"; jolly.style.top = (1 - v.y) * 50 + "%";
      jolly.className = jp.mode === "min" ? "min" : "";
      jolly.textContent = jp.mode === "min" ? "▼ Jolly MINIMO" : "▲ Jolly MASSIMO";
    }
    // Il resoconto si apre solo a richiesta (a Uomo Nero resta il tasto Nuova partita).
    const keep = document.body.classList.contains("show-hands") || (s.game === "uomo_nero" && $("unNewGameBtn"));
    $("summaryBox").style.display = keep ? "" : "none";
    for (const [tag, at] of tags) {
      const v = at.clone().project(cam);
      const y = (1 - v.y) * 50, m = y < 30 ? 27 : 9;
      tag.style.left = Math.max(m, Math.min(100 - m, (v.x + 1) * 50)) + "%";
      tag.classList.toggle("far", y < 30); tag.style.top = y < 30 ? "4px" : y + "%";
    }
    const now = performance.now(), frames = Math.min(6, (now - prevFrame) / 16.7); prevFrame = now;
    movers.forEach((m) => {
      const u = m.userData;
      u.t = Math.min(1, u.t + u.v * frames);
      const to = typeof u.to === "function" ? u.to() : u.to, e = u.t < 0.5 ? 4 * u.t ** 3 : 1 - (-2 * u.t + 2) ** 3 / 2;
      m.position.lerpVectors(u.a.p, to.p, e);
      m.position.y += Math.sin(Math.PI * e) * Math.min(0.8, u.a.p.distanceTo(to.p) * 0.2);
      m.quaternion.copy(u.a.q).slerp(to.q, e);
      m.scale.setScalar(u.a.s + (to.s - u.a.s) * e);
      if (u.t === 1) { movers.delete(m); const done = u.done; u.done = null; done?.(); }
    });
    renderer.render(scene, cam);
  }
  const handsBtn = document.createElement("button");
  handsBtn.type = "button"; handsBtn.id = "handsBtn"; handsBtn.textContent = "Vedi mani"; handsBtn.style.display = "none";
  handsBtn.onclick = () => { handsBtn.textContent = document.body.classList.toggle("show-hands") ? "Chiudi" : document.body.classList.contains("g31") ? "Vedi mani" : "Vedi resoconto"; };
  document.querySelector("#gameScreen > .row").append(handsBtn);
  document.body.insertAdjacentHTML("beforeend", '<div id="rot"><p>Ruota il telefono in orizzontale per giocare</p><button type="button">Gioca a schermo intero</button></div>');
  document.querySelector("#rot button").onclick = async () => {
    try { await document.documentElement.requestFullscreen(); await screen.orientation.lock("landscape"); }
    catch (e) { document.querySelector("#rot p").textContent = "Attiva la rotazione automatica e gira il telefono."; }
  };
  // Lampo rosso e suono della vita persa aspettano che la carta si sia girata.
  if (typeof triggerLifeFlash === "function") {
    const flash = triggerLifeFlash;
    triggerLifeFlash = () => {
      if (state?.game === "scommessa" && state.cardsPerHand === 1) setTimeout(flash, 1500); else flash();
    };
  }
  loop();
})();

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
  }
  const loader = new T.TextureLoader(), cache = {};
  const face = (url) => cache[url] || (cache[url] = mat(0xffffff, { map: loader.load(url) }));
  const cream = mat(0xeadfc0), cardGeo = new T.BoxGeometry(0.85, 0.035, 1.36);
  const url = (c) => c ? `/carte/${c.fileCode || c.num}${SUIT_FILE[c.suit] || "d"}.jpg` : "/carte/bg.jpg";
  const live = new Map();
  // Ogni carta vola dal punto di partenza alla sua destinazione, con un arco.
  function place(key, card, pos, rot, from, seen) {
    seen.add(key);
    let m = live.get(key);
    if (!m) {
      const u = url(card);
      m = mesh(cardGeo, [cream, cream, face(u), face("/carte/bg.jpg"), cream, cream], scene);
      m.position.copy(from); if (key[0] === "h") m.scale.setScalar(0.72); live.set(key, m);
    }
    m.userData = { pos, rot, t: 0, start: m.position.clone(), r0: m.rotation.clone() };
  }
  const V = (x, y, z) => new T.Vector3(x, y, z), deckAt = V(-0.65, 0.05, 0), discardAt = V(0.65, 0.05, 0);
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
    mesh(new T.BoxGeometry(1.25, 1.7, 0.16), mat(0x42101a, { roughness: 0.4 }), g, 0, 0.5, -0.45);
  }
  let tags = [], goal = null, look = null;
  const aim = V0(0, -0.2, 0.2);
  function V0(x, y, z) { return new T.Vector3(x, y, z); }
  function sync(s) {
    mount(s.game);
    const n = s.players.length, me = Math.max(0, s.players.findIndex((p) => p.id === s.yourId));
    const wide = true;
    rx = wide ? 5 : 3; rz = 2.9;
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false); cam.aspect = w / h;
    const d = Math.max((rx + 1.1) / (0.364 * cam.aspect), (rz + 1) * 2.4);
    goal = V(0, d * 0.76, d * 0.66); look = V(0, -0.2, 0.3); cam.updateProjectionMatrix(); tags = [];
    buildTable(); figures.clear(); seats = [];
    const seen = new Set(), grid = $("gamePlayers").children, colors = [0x1f4e8c, 0x8c2f39, 0x6b4c9a, 0x2f7d4f, 0xa86a1d, 0x2b6f77, 0x7a3b69, 0x50607a];
    labels.innerHTML = "";
    s.players.forEach((p, i) => {
      const a = Math.PI / 2 + ((i - me) * 2 * Math.PI) / n, cx = Math.cos(a), cz = Math.sin(a), mine = i === me;
      const seat = V(cx * (rx + 0.5), 0.4, cz * (rz + 0.5)); seats[i] = seat;
      if (!mine) figure(cx * (rx + 0.75), cz * (rz + 0.75), colors[i % 8], p.eliminated, i);
      const tag = document.createElement("div"); tag.innerHTML = grid[i] ? grid[i].outerHTML : p.name; labels.append(tag);
      if (mine) tag.style.display = "none"; else tags.push([tag, V(seat.x, 1.9, seat.z)]);
      const open = s.revealedHands?.find((r) => r.id === p.id);
      const head = s.game === "scommessa" && s.cardsPerHand === 1 && p.lives > 0 && s.phase !== "lobby";
      if (head) {
        const at = V(cx * (rx - 0.9), 0.08, cz * (rz - 0.9));
        place(`e${s.handNumber}-${p.id}-${p.headCard ? url(p.headCard) : "back"}`, p.headCard, at, new T.Euler(), deckAt, seen);
      } else if (open || !mine) {
        const count = open ? open.cards.length : p.cardCount;
        for (let k = 0; k < count; k++) {
          const off = (k - (count - 1) / 2) * (open ? 0.6 : Math.min(0.3, 1.6 / count));
          const at = V(cx * (rx - 0.85) - cz * off, 0.05 + k * 0.012, cz * (rz - 0.75) + cx * off);
          place(`h${s.handNumber}-${p.id}-${k}-${open ? url(open.cards[k]) : "back"}`, open?.cards[k], at,
            new T.Euler(0, open ? 0 : Math.atan2(cx, cz), 0), deckAt, seen);
        }
      }
    });
    const stack = s.game === "31" ? Math.ceil(s.deckCount / 2) : s.game === "uomo_nero" ? 0 : 8;
    for (let i = 0; i < stack; i++) place("d" + i, null, V(s.game === "31" ? -0.65 : 0, 0.04 + i * 0.038, s.game === "31" ? 0 : -1.4), new T.Euler(), deckAt, seen);
    if (s.game === "31" && s.discardTop) place("s" + url(s.discardTop), s.discardTop, V(0.65, 0.08, 0), new T.Euler(0, 0.12, 0), seats[s.turnIndex] || deckAt, seen);
    (s.trickPlays || []).forEach((tp, i) => {
      const seat = seats[s.players.findIndex((p) => p.id === tp.playerId)];
      if (seat) place(`t${s.handNumber}-${url(tp.card)}`, tp.card, V(seat.x * 0.34, 0.06 + i * 0.01, seat.z * 0.34 + 0.2), new T.Euler(0, (i - 1.5) * 0.09, 0), seat, seen);
    });
    const winner = seats[s.players.findIndex((p) => p.id === s.lastTrickWinnerId)];
    live.forEach((m, key) => {
      if (seen.has(key)) return;
      if (key[0] === "t" && winner) { live.delete(key); const gone = `x${key}`; live.set(gone, m); m.userData = { pos: winner, rot: new T.Euler(Math.PI, 0, 0), t: 0, start: m.position.clone(), r0: m.rotation.clone(), die: true }; }
      else if (!m.userData.die) { scene.remove(m); live.delete(key); }
    });
    const ti = s.players.findIndex((p) => p.id === s.uomoNeroTargetId);
    const drawing = s.game === "uomo_nero" && s.phase === "playing" && s.uomoNeroSubPhase === "draw" && s.players[s.turnIndex]?.id === s.yourId && seats[ti];
    stage.classList.toggle("drawing", Boolean(drawing));
    if (drawing) {
      const t = seats[ti].clone().multiplyScalar(0.7), dir = t.clone().setY(0).normalize();
      look = t; goal = t.clone().addScaledVector(dir, -2.2).setY(5);
    }
    for (const [id, at] of [["deck31Wrap", deckAt], ["discard31Wrap", discardAt]]) {
      const v = at.clone().project(cam), el = $(id);
      el.style.left = (v.x + 1) * 50 + "%"; el.style.top = (1 - v.y) * 50 + "%";
    }
  }
  function loop() {
    requestAnimationFrame(loop);
    const s = typeof state !== "undefined" ? state : null;
    const on = Boolean(s && ["31", "scommessa", "uomo_nero"].includes(s.game) && $("gameScreen").style.display !== "none");
    stage.style.display = on ? "block" : "none";
    document.body.classList.toggle("t3d", on);
    if (!on) { last = null; return; }
    const key = stage.clientWidth + "x" + stage.clientHeight;
    if (s !== last || key !== sizeKey) { last = s; sizeKey = key; sync(s); }
    cam.position.lerp(goal, 0.07); aim.lerp(look, 0.07); cam.lookAt(aim); cam.updateMatrixWorld();
    for (const [tag, at] of tags) {
      const v = at.clone().project(cam);
      tag.style.left = Math.max(8, Math.min(92, (v.x + 1) * 50)) + "%"; tag.style.top = Math.max(13, (1 - v.y) * 50) + "%";
    }
    live.forEach((m, k) => {
      const u = m.userData;
      u.t = Math.min(1, u.t + 0.035);
      const e = 1 - Math.pow(1 - u.t, 3);
      m.position.lerpVectors(u.start, u.pos, e);
      m.position.y += Math.sin(Math.PI * e) * Math.min(1.4, u.start.distanceTo(u.pos) * 0.35);
      for (const ax of ["x", "y", "z"]) m.rotation[ax] = u.r0[ax] + (u.rot[ax] - u.r0[ax]) * e;
      m.rotation.order = u.rot.order;
      if (u.die && u.t === 1) { scene.remove(m); live.delete(k); }
    });
    renderer.render(scene, cam);
  }
  loop();
})();

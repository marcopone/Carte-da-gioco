(() => {
  if (!window.THREE) return;
  const T = THREE;
  let renderer;
  try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true }); } catch (e) { return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true;
  const cv = renderer.domElement; cv.style.cssText = "position:fixed;left:0;top:0;pointer-events:none";
  document.body.prepend(cv);
  document.head.insertAdjacentHTML("beforeend", "<style>#table,#mid{visibility:hidden}.seat .cards{display:none}#top,.seat,.bet,#bar{z-index:5}#game>.box{z-index:20}</style>");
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

  const V = (x, y, z) => new T.Vector3(x, y, z), loader = new T.TextureLoader(), cache = {};
  const tex = (u, dim) => cache[u + dim] || (cache[u + dim] = mat(dim ? 0x777777 : 0xffffff, { map: loader.load(u) }));
  const cream = mat(0xeadfc0), geo = new T.BoxGeometry(0.85, 0.014, 1.36), cards = new Map();
  const url = (c) => `/carte/${c ? c.n + c.s : "bg"}.jpg`, deckAt = V(-0.8, 0.05, -1.05);
  let sizeKey = "", scenery = "", handKey = "", prevFrame = performance.now();
  function setup() {
    const w = innerWidth, h = innerHeight, tall = h > w, key = w + "x" + h;
    if (key === sizeKey) return;
    sizeKey = key; scenery = ""; rx = tall ? 2.9 : 4.8; rz = tall ? 4 : 2.9;
    renderer.setSize(w, h); cam.aspect = w / h;
    const d = Math.max((rx + 1.1) / (0.364 * cam.aspect), (rz + 1) * 2.5);
    cam.position.set(0, d * 0.8, d * 0.62); cam.lookAt(0, -0.2, -0.4); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  }
  const angle = (i) => Math.PI / 2 + ((i - Math.max(0, s.players.findIndex((p) => p.id === s.you))) * 2 * Math.PI) / s.players.length;
  const project = (v) => { const p = v.project(cam); return { x: (p.x + 1) * 50, y: (1 - p.y) * 50 }; };
  // Le targhette e le fiches della pagina seguono i posti della scena 3D.
  spot = (i, k = 1) => {
    setup();
    const a = angle(i), cx = Math.cos(a), cz = Math.sin(a), me = s.players[i].id === s.you;
    const q = project(k < 1 ? V(cx * rx * 0.57, 0.1, cz * rz * 0.57) : V(cx * (rx + 0.6), 1.9, cz * (rz + 0.6)));
    if (me && k === 1) return { x: 14, y: 87, dy: -1 };
    if (me) q.y = Math.min(q.y, 60);
    return { x: Math.max(9, Math.min(91, q.x)), y: Math.max(12, q.y), dy: -cz };
  };
  // Ogni carta è un oggetto unico che si muove dal mazzo al suo posto, girandosi se serve.
  function want(key, face, pos, yaw, scale, delay, dim, keep) {
    let m = cards.get(key);
    const u = url(face), look = u + Boolean(dim);
    if (!m) {
      m = mesh(geo, cream, scene); m.position.set(deckAt.x, 0.32, deckAt.z); m.userData = { delay }; cards.set(key, m);
    }
    const d = m.userData;
    keep.add(key);
    if (d.look !== look) {
      if (d.face && d.face !== u && face) { m.rotateZ(Math.PI); d.sig = ""; }
      d.look = look; d.face = u; m.material = [cream, cream, tex(u, dim), tex("/carte/bg.jpg", dim), cream, cream];
    }
    const sig = [pos.x, pos.y, pos.z, yaw, scale].join();
    if (d.sig === sig) return;
    Object.assign(d, { sig, t: 0, wait: performance.now() + (d.delay || 0), delay: 0, p0: m.position.clone(), q0: m.quaternion.clone(), s0: m.scale.x,
      p1: pos, q1: new T.Quaternion().setFromEuler(new T.Euler(0, yaw, 0)), s1: scale });
  }
  // Fiches 3D: bianca a destra delle carte (quello che resta), dorata appena oltre (quello che hai puntato).
  const disc = new T.CylinderGeometry(0.3, 0.3, 0.1, 40), faces = {};
  function face(n, gold) {
    const key = n + "-" + gold;
    if (faces[key]) return faces[key];
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), dot = (r, color) => { g.fillStyle = color; g.beginPath(); g.arc(64, 64, r, 0, 7); g.fill(); };
    dot(64, gold ? "#8a6414" : "#8f9aa3"); g.strokeStyle = gold ? "#fff3c4" : "#1f4e8c"; g.lineWidth = 12; g.setLineDash([16, 17]); g.beginPath(); g.arc(64, 64, 55, 0, 7); g.stroke();
    dot(45, gold ? "#f0c14b" : "#fff"); g.fillStyle = "#111"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `900 ${String(n).length > 3 ? 32 : 46}px system-ui`; g.fillText(n, 64, 67);
    const side = mat(gold ? 0xc9963f : 0xe8e8e8, { metalness: gold ? 0.5 : 0 });
    return (faces[key] = [side, new T.MeshBasicMaterial({ map: new T.CanvasTexture(c) }), side]);
  }
  function chip(key, n, gold, pos, start, delay, keep) {
    let m = cards.get(key);
    if (!m) { m = mesh(disc, face(n, gold), scene); m.rotation.y = Math.PI / 2; m.position.copy(start || pos); m.userData = { temp: !keep }; cards.set(key, m); }
    m.material = face(n, gold); keep?.add(key);
    const d = m.userData, sig = [pos.x, pos.y, pos.z].join();
    if (d.sig !== sig) Object.assign(d, { sig, t: 0, wait: performance.now() + delay, p0: m.position.clone(), p1: pos, q0: m.quaternion.clone(), q1: m.quaternion.clone(), s0: 1, s1: 1 });
    return m;
  }
  function places(i) {
    const a = angle(i), cx = Math.cos(a), cz = Math.sin(a), me = s.players[i].id === s.you;
    const on = (ang, f) => V(Math.cos(ang) * rx * f, 0.06, Math.sin(ang) * rz * f);
    const card = me ? V(0, 0.06, rz - 0.72) : on(a, 0.78);
    const white = me ? V(1.5, 0.06, rz - 0.72) : on(a + 0.23, 0.79);
    const gold = me ? V(0, 0.06, 1.02) : on(a, 0.54);
    return { cx, cz, me, card, white, gold };
  }
  let paid = {}, paidHand = "", settled = 0;
  function chips(keep) {
    if (paidHand !== handKey) { paidHand = handKey; paid = {}; settled = 0; }
    if (s.result && !settled) {
      settled = performance.now() + 1900;
      const won = {};
      s.result.pots.forEach((q) => q.shares.forEach((w) => (won[w.id] = (won[w.id] || 0) + w.amount)));
      // Le puntate si uniscono al centro e poi vanno al vincitore.
      Object.entries(won).forEach(([id, n], k) => setTimeout(() => {
        const i = s.players.findIndex((p) => p.id === id); if (i < 0) return;
        const key = "w" + handKey + i, m = chip(key, n, true, places(i).white, V(0, 0.2, 0.9), 0);
        if (typeof play === "function") play("collect");
        setTimeout(() => { scene.remove(m); cards.delete(key); render(); }, 900);
      }, 900 + k * 250));
    }
    s.players.forEach((p, i) => {
      if (p.out) return;
      const at = places(i), pending = s.result && performance.now() < settled - 100;
      const won = s.result ? s.result.pots.reduce((t, q) => t + q.shares.reduce((u, w) => u + (w.id === p.id ? w.amount : 0), 0), 0) : 0;
      chip("w" + i + "s", p.stack - (pending ? won : 0), false, at.white, null, 0, keep);
      const before = paid[i] || 0;
      if (s.result) { if (p.total && pending) chip("g" + i, p.total, true, V(i * 0.02, 0.06 + i * 0.03, 0.9), at.gold, 0, keep); }
      else if (p.total) {
        if (!before) chip("g" + i, p.total, true, at.gold, at.white, 0, keep);
        else {
          if (p.total > before) { const key = "a" + i + "-" + p.total, m = chip(key, p.total - before, true, at.gold.clone().setY(0.18), at.white, 0); setTimeout(() => { scene.remove(m); cards.delete(key); }, 800); }
          chip("g" + i, p.total, true, at.gold, null, 0, keep);
        }
        paid[i] = p.total;
      }
    });
  }
  function sync() {
    setup();
    cv.style.display = s?.started ? "" : "none";
    const players = s?.started ? s.players : [];
    const sig = [sizeKey, s?.you, ...players.map((p) => p.id + p.out)].join();
    if (sig !== scenery) {
      scenery = sig; buildTable(); figures.clear();
      const colors = [0x1f4e8c, 0x8c2f39, 0x6b4c9a, 0x2f7d4f, 0xa86a1d, 0x2b6f77, 0x7a3b69, 0x50607a];
      players.forEach((p, i) => { if (p.id !== s.you) figure(Math.cos(angle(i)) * (rx + 0.75), Math.sin(angle(i)) * (rz + 0.75), colors[i % 8], p.out, i); });
    }
    const hk = players.length ? s.code + s.hand : "";
    if (hk !== handKey) { handKey = hk; cards.forEach((m) => scene.remove(m)); cards.clear(); }
    const keep = new Set();
    if (players.length) {
      for (let k = 0; k < 20; k++) want("d" + k, null, V(deckAt.x, 0.02 + k * 0.012, deckAt.z), 0, 0.6, 0, false, keep);
      for (let k = 0; k < s.burned; k++) want("x" + k, null, V(0.7 + k * 0.1, 0.03 + k * 0.016, -1.05), -0.2 + k * 0.15, 0.6, 0, false, keep);
      s.board.forEach((c, k) => want("b" + k, c, V((k - 2) * 0.7, 0.05, -0.05), 0, 0.74, 500 + (k % 3) * 220, false, keep));
      chips(keep);
      players.forEach((p, i) => {
        if (p.out || !p.cards) return;
        if (p.id === s.you) {
          const at = places(i).card;
          (p.hole || []).forEach((c, k) => want(`h${i}-${k}`, c, V(at.x + (k - 0.5) * 1.15, 0.06 + k * 0.017, at.z + (p.folded ? -0.35 : 0)), p.folded ? (k ? -0.4 : 0.25) : 0, 1.08, k * 120, p.folded, keep));
          return;
        }
        const a = angle(i), cx = Math.cos(a), cz = Math.sin(a), yaw = Math.atan2(cx, cz), show = p.hole && s.result;
        for (let k = 0; k < 2; k++) {
          const inR = p.folded ? 1.5 : 0.75, off = (k - 0.5) * (p.folded ? 0.3 : show ? 0.75 : 0.5);
          want(`h${i}-${k}`, show ? p.hole[k] : null, V(cx * (rx - inR) - cz * off, 0.05 + k * 0.017, cz * (rz - inR * 0.8) + cx * off),
            yaw + (p.folded ? (k ? -0.55 : 0.35) : 0), show ? 0.72 : 0.6, (k * players.length + i) * 70, p.folded, keep);
        }
      });
    }
    cards.forEach((m, key) => { if (!keep.has(key) && !m.userData.temp) { scene.remove(m); cards.delete(key); } });
  }
  function loop() {
    requestAnimationFrame(loop);
    const now = performance.now(), frames = Math.min(6, (now - prevFrame) / 16.7); prevFrame = now;
    cards.forEach((m) => {
      const d = m.userData;
      if (d.t >= 1 || now < d.wait) return;
      d.t = Math.min(1, d.t + (m.geometry === disc ? 0.02 : 0.032) * frames);
      const e = d.t < 0.5 ? 4 * d.t ** 3 : 1 - (-2 * d.t + 2) ** 3 / 2;
      m.position.lerpVectors(d.p0, d.p1, e); m.position.y += Math.sin(Math.PI * e) * Math.min(0.9, d.p0.distanceTo(d.p1) * 0.25);
      m.quaternion.copy(d.q0).slerp(d.q1, e); m.scale.setScalar(d.s0 + (d.s1 - d.s0) * e);
    });
    renderer.render(scene, cam);
  }
  const base = render;
  render = () => { setup(); base(); sync(); };
  addEventListener("resize", () => s?.started && render());
  render(); loop();
})();

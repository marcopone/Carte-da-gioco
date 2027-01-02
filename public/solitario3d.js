(() => {
  const scr = document.getElementById("solitaireScreen");
  if (!window.THREE || !scr) return;
  const T = THREE, r = new T.WebGLRenderer({ antialias: true }), cv = r.domElement;
  cv.id = "sol3d"; document.body.append(cv);
  r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, 0.1, 100);
  scene.background = new T.Color(0x071916);
  scene.add(new T.HemisphereLight(0xfff4dd, 0x10221c, 0.8));
  const sun = new T.DirectionalLight(0xffe6b0, 0.7); sun.position.set(-5, 12, 4); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 }); sun.shadow.mapSize.set(1024, 1024); scene.add(sun);
  const mat = (color, o) => new T.MeshStandardMaterial({ color, roughness: 0.7, ...o });
  function box(w, h, d, m, x, y, z) { const o = new T.Mesh(new T.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; scene.add(o); return o; }
  const wood = mat(0x4a1f14, { roughness: 0.35 }), gold = mat(0xe3bd6a, { metalness: 0.7, roughness: 0.3 });
  const X = (col) => (col - 4.5) * 1.05, Z = (row) => -3.4 + row * 1.5, RX = (i) => (i - 1.5) * 1.3, RZ = 2.95;
  box(11.6, 0.5, 9.4, wood, 0, -0.35, -0.65); box(11, 0.1, 8.8, mat(0x0f6b49, { roughness: 1 }), 0, -0.08, -0.65);
  for (const sx of [-5.3, 5.3]) for (const sz of [-4.9, 3.6]) box(0.5, 2.6, 0.5, wood, sx, -1.8, sz);
  // Contorno dei quattro spazi per le carte iniziali.
  for (const [w, d, x, z] of [[5.6, 0.07, 0, RZ - 0.82], [5.6, 0.07, 0, RZ + 0.82], [0.07, 1.64, -2.8, RZ], [0.07, 1.64, 2.8, RZ]]) box(w, 0.04, d, gold, x, 0, z);
  const slots = [];
  for (let row = 0; row < 4; row++) for (let col = 0; col < 10; col++) { const p = box(0.9, 0.01, 1.38, mat(0x0b5238), X(col), -0.02, Z(row)); p.userData.id = row * 10 + col; slots.push(p); }
  for (let i = 0; i < 4; i++) { const p = box(0.9, 0.01, 1.38, mat(0x0b5238), RX(i), -0.02, RZ); p.userData.reserve = i; slots.push(p); }
  const loader = new T.TextureLoader(), cache = {};
  const face = (u) => cache[u] || (cache[u] = mat(0xffffff, { map: loader.load(u) }));
  const url = (c) => `/carte/${c.fileCode || c.num}${SUIT_FILE[c.suit] || "d"}.jpg`;
  const cream = mat(0xeadfc0), geo = new T.BoxGeometry(0.88, 0.0125, 1.36), cards = new Map();
  let game = null, active = 0;
  function want(c, x, y, z, up, ring) {
    const key = url(c);
    let m = cards.get(key);
    if (!m) {
      m = new T.Mesh(geo, [cream, cream, face(key), face("/carte/bg.jpg"), cream, cream]); m.castShadow = true;
      m.position.set(x, y, z); m.rotation.z = up ? 0 : Math.PI;
      const f = new T.Mesh(new T.BoxGeometry(1.02, 0.02, 1.5), new T.MeshBasicMaterial()); m.add(f); m.userData.f = f;
      scene.add(m); cards.set(key, m);
    }
    const u = m.userData, sig = `${x},${y},${z},${up}`;
    u.f.visible = Boolean(ring); if (ring) u.f.material.color.setHex(ring);
    if (u.sig !== sig) Object.assign(u, { sig, t: 0, from: m.position.clone(), q: m.quaternion.clone(), to: new T.Vector3(x, y, z), qt: new T.Quaternion().setFromEuler(new T.Euler(0, 0, up ? 0 : Math.PI)) });
  }
  function update() {
    const s = solitaire;
    if (s.slots !== game) { game = s.slots; cards.forEach((m) => scene.remove(m)); cards.clear(); }
    const pairs = new Set((s.pairs || []).flat()), done = s.phase === "finished";
    s.slots.forEach((c, id) => {
      if (!c) return;
      const row = Math.floor(id / 10), col = id % 10, sel = s.selected === id;
      const ring = done ? (solIsCorrect(c, row, col) ? 0x22c55e : 0xef4444) : s.phase === "reveal" && pairs.has(id) ? 0xffd23f : 0;
      want(c, X(col), sel ? 0.6 : 0.04, Z(row), !s.hidden.has(id), ring);
    });
    (s.reserve || []).forEach((c, i) => {
      if (!c) return;
      if (!s.reserveUsed[i]) want(c, RX(i), 0.04, RZ, false);
      else if (s.current === c) { active = i; want(c, RX(i), 0.3, RZ, true, 0xffd23f); }
    });
    // Una carta scoperta torna nello spazio che si sta usando.
    if (s.current && !(s.reserve || []).includes(s.current)) want(s.current, RX(active), 0.3, RZ, true, 0xffd23f);
  }
  cv.addEventListener("click", (e) => {
    const b = cv.getBoundingClientRect(), ray = new T.Raycaster();
    ray.setFromCamera({ x: ((e.clientX - b.left) / b.width) * 2 - 1, y: 1 - ((e.clientY - b.top) / b.height) * 2 }, cam);
    const hit = ray.intersectObjects([...slots, ...cards.values()], false)[0];
    if (!hit || !solitaire) return;
    // Conta il punto toccato sul tavolo, così vale sia per la carta sia per lo spazio vuoto.
    const p = hit.point, col = Math.round(p.x / 1.05 + 4.5), row = Math.round((p.z + 3.4) / 1.5);
    if (p.z > 2.1) { const i = Math.round(p.x / 1.3 + 1.5); if (i >= 0 && i < 4) solChooseInitial(i); return; }
    if (col < 0 || col > 9 || row < 0 || row > 3) return;
    const id = row * 10 + col;
    if (solitaire.phase === "chain") solPlaceAt(id);
    else if (solitaire.phase === "reveal") { if (solitaire.hidden.has(id)) solReveal(id); else solSelect(id); }
  });
  // Comandi e punteggio sopra il tavolo; usano i tasti già presenti nel gioco.
  const hud = document.createElement("div"); hud.id = "solHud";
  hud.innerHTML = '<div class="bar"><b></b><span></span><button data-do="full" aria-label="Schermo intero">⛶</button><button data-do="score">Punteggio</button><button data-do="new">Nuova</button><button data-do="exit">Esci</button></div><button data-do="end">Calcola punteggio</button><div class="end"><strong></strong><p></p><button data-do="new">Nuova partita</button><button data-do="exit">Esci</button><button data-do="close">Guarda il tavolo</button></div>';
  document.body.append(hud);
  const $ = (id) => document.getElementById(id), q = (s) => hud.querySelector(s);
  hud.addEventListener("click", (e) => {
    const what = e.target.dataset.do;
    if (what === "close" || what === "score") { closed = what === "close"; return; }
    if (what) $({ new: "solitaireAgainBtn", exit: "solitaireHomeBtn", end: "solitaireFinishBtn", full: "fsBtn" }[what]).click();
  });
  const put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  let w = 0, h = 0, closed = false;
  function loop() {
    requestAnimationFrame(loop);
    const on = scr.style.display !== "none" && typeof solitaire !== "undefined" && Boolean(solitaire);
    cv.style.display = on ? "block" : "none"; document.body.classList.toggle("sol", on);
    hud.style.display = on ? "block" : "none";
    if (!on) return;
    put(q("b"), $("solitaireMoves").textContent); put(q("span"), $("solitaireStatus").textContent);
    q('[data-do="end"]').style.display = solitaire.phase !== "finished" && $("solitaireFinishBtn").style.display !== "none" ? "" : "none";
    if (solitaire.phase !== "finished") closed = false;
    q(".end").style.display = solitaire.phase === "finished" && !closed ? "flex" : "none";
    q('[data-do="score"]').style.display = closed ? "" : "none";
    put(q(".end strong"), $("solitaireScore").textContent); put(q(".end p"), $("solitaireResultText").textContent);
    if (w !== innerWidth || h !== innerHeight) {
      w = innerWidth; h = innerHeight; r.setSize(w, h); cam.aspect = w / h;
      const d = Math.max(11.8, 6.2 / (0.364 * cam.aspect));
      cam.position.set(0, d * 0.83, d * 0.56 - 0.2); cam.lookAt(0, 0, -0.25); cam.updateProjectionMatrix();
    }
    update();
    cards.forEach((m) => {
      const u = m.userData; if (u.t >= 1) return;
      u.t = Math.min(1, u.t + 0.028);
      const e = u.t < 0.5 ? 4 * u.t ** 3 : 1 - (-2 * u.t + 2) ** 3 / 2;
      m.position.lerpVectors(u.from, u.to, e); m.position.y += Math.sin(Math.PI * e) * 1.1;
      m.quaternion.copy(u.q).slerp(u.qt, e);
    });
    r.render(scene, cam);
  }
  loop();
})();

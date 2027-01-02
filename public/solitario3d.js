(() => {
  const $ = (id) => document.getElementById(id), screen_ = $("solitaireScreen");
  if (!screen_ || typeof solRender !== "function") return;
  const src = (c) => c ? `/carte/${c.fileCode || c.num}${SUIT_FILE[c.suit] || "d"}.jpg` : "/carte/bg.jpg";
  const rect = (e) => e?.getBoundingClientRect();
  const reserveImg = (i) => $("solitaireReserve").children[i]?.querySelector("img");
  const boardImg = (id) => $("solitaireBoard").querySelector(`[data-slot-id="${id}"] img`);
  // Carta che vola da un posto all'altro; con "turn" si gira a metà strada.
  function fly(from, to, start, end, target) {
    if (!from || !to) return;
    const img = document.createElement("img");
    img.src = start; img.className = "sol-fly";
    Object.assign(img.style, { left: from.left + "px", top: from.top + "px", width: from.width + "px", height: from.height + "px" });
    document.body.append(img);
    if (target) target.style.visibility = "hidden";
    const dx = to.left - from.left, dy = to.top - from.top, turn = start !== end;
    img.animate([{ transform: "none" }, { transform: `translate(${dx / 2}px,${dy / 2 - 30}px) scale(${turn ? 0.04 : 1.25},1.25)`, offset: 0.5 }, { transform: `translate(${dx}px,${dy}px)` }], { duration: 650, easing: "ease-in-out", fill: "forwards" })
      .onfinish = () => { img.remove(); if (target) target.style.visibility = ""; };
    if (turn) setTimeout(() => { img.src = end; }, 325);
  }
  function decorate() {
    if (!solitaire) return;
    [...$("solitaireReserve").children].forEach((box, i) => {
      const active = i === solitaire.active && solitaire.current, used = solitaire.reserveUsed[i];
      box.innerHTML = `<img alt="Carta" src="${active ? src(solitaire.current) : "/carte/bg.jpg"}">`;
      box.classList.toggle("empty", Boolean(used && !active));
      box.classList.toggle("active", Boolean(active));
    });
  }
  const render = solRender, choose = solChooseInitial, placeAt = solPlaceAt;
  solRender = function () { render(); decorate(); };
  solChooseInitial = function (i) {
    if (!solitaire || solitaire.phase !== "choose" || solitaire.reserveUsed[i]) return;
    solitaire.active = i; choose(i);
    reserveImg(i)?.animate([{ transform: "scaleX(.04)" }, { transform: "scaleX(1)" }], { duration: 300 });
  };
  solPlaceAt = function (id) {
    if (!solitaire?.current) return;
    const card = solitaire.current, old = solitaire.slots[id], i = solitaire.active;
    const slot = $("solitaireBoard").querySelector(`[data-slot-id="${id}"]`);
    const from = rect(reserveImg(i)), to = rect(boardImg(id) || slot);
    placeAt(id);
    if (solitaire.slots[id] !== card) return;
    fly(from, to, src(card), src(card), boardImg(id));
    // La carta che era lì si gira e torna nello spazio in uso.
    if (old) fly(to, from, "/carte/bg.jpg", src(old), solitaire.current ? reserveImg(i) : null);
  };
  const sync = () => document.body.classList.toggle("sol", screen_.style.display !== "none");
  new MutationObserver(sync).observe(screen_, { attributes: true, attributeFilter: ["style"] });
  sync(); if (solitaire) solRender();
})();

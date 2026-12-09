(function () {
  var chat = document.getElementById("chat");
  var handle = document.getElementById("chatResizeHandle");
  if (!chat || !handle) return;

  var panel = chat.parentElement;
  var KEY = "chatHeight";
  var MIN = 120;
  var GAP = 30;
  var MIN_SCALE = 0.55;
  // below this scale the controls stop shrinking and lay out in one row instead
  // (was 0.62: the stacked layout got quite small before it switched)
  var ROW_AT = 0.8;
  var startY = 0;
  var startH = 0;
  var currentH = 0;

  var shrinkable = [
    panel.querySelector(".diods-row"),
    panel.querySelector(".player-controls")
  ].filter(Boolean);

  var controls = panel.querySelector(".player-controls");

  function setRow(on) {
    if (controls) controls.classList.toggle("controls-row", !!on);
  }

  function outer(el) {
    var st = getComputedStyle(el);
    return el.offsetHeight + parseFloat(st.marginTop) + parseFloat(st.marginBottom);
  }

  // layout numbers measured with the player block at full size
  function measure(row) {
    setRow(row);
    shrinkable.forEach(function (el) { el.style.zoom = ""; });
    var cs = getComputedStyle(panel);
    var inner = panel.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    var total = 0;
    Array.prototype.forEach.call(panel.children, function (el) {
      if (el === chat || getComputedStyle(el).display === "none") return;
      var pos = getComputedStyle(el).position;
      if (pos === "absolute" || pos === "fixed") return;
      total += outer(el);
    });
    var natural = 0;
    shrinkable.forEach(function (el) { natural += outer(el); });
    var fixed = GAP + total - natural;
    var availW = panel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return { inner: inner, fixed: fixed, natural: natural, availW: availW, rowW: row && controls ? controls.scrollWidth : 0 };
  }

  function apply(h) {
    var m = measure(false);
    var scale = m.natural ? (m.inner - m.fixed - h) / m.natural : 1;
    var row = scale < ROW_AT;
    if (row) {
      // too little room for the stacked layout: put the controls in one row
      m = measure(true);
      h = Math.min(Math.max(h, MIN), Math.max(MIN, m.inner - m.fixed - m.natural * MIN_SCALE));
      scale = m.natural ? (m.inner - m.fixed - h) / m.natural : 1;
      if (m.rowW > m.availW) scale = Math.min(scale, m.availW / m.rowW);
    } else {
      h = Math.max(h, MIN);
    }
    // size via a CSS variable + body class instead of #chat's inline style,
    // because the collapse code in chat.js reacts to every style change on #chat
    document.documentElement.style.setProperty("--chat-h", h + "px");
    document.body.classList.add("chat-sized");
    currentH = h;

    scale = Math.min(1, Math.max(MIN_SCALE, scale));
    shrinkable.forEach(function (el) { el.style.zoom = scale < 1 ? scale : ""; });
    // the row layout reads this to keep the pause button on the cover a sensible size (see design.css)
    if (controls) controls.style.setProperty("--ctl-scale", scale);
  }

  function reset() {
    document.body.classList.remove("chat-sized");
    if (controls) controls.style.removeProperty("--ctl-scale");
    setRow(false);
    shrinkable.forEach(function (el) { el.style.zoom = ""; });
  }

  function onMove(e) {
    apply(startH + (startY - e.clientY));
  }

  function onUp() {
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onUp);
    document.body.classList.remove("chat-resizing");
    try { localStorage.setItem(KEY, Math.round(currentH)); } catch (e) {}
  }

  handle.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    startY = e.clientY;
    startH = chat.getBoundingClientRect().height;
    document.body.classList.add("chat-resizing");
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
  });

  function restore() {
    if (window.innerWidth <= 1024) { reset(); return; }
    if (chat.style.display === "none") return;
    var saved = currentH;
    if (!saved) {
      try { saved = parseInt(localStorage.getItem(KEY), 10); } catch (e) {}
    }
    if (saved) apply(saved);
  }

  // collapsing the console hides #chat; give the player block its full size back
  var lastDisplay = chat.style.display;
  new MutationObserver(function () {
    if (chat.style.display === lastDisplay) return;
    lastDisplay = chat.style.display;
    if (lastDisplay === "none") {
      if (controls) controls.style.removeProperty("--ctl-scale");
      setRow(false);
      shrinkable.forEach(function (el) { el.style.zoom = ""; });
    } else {
      // the player block's margins animate (0.3s) while the console reopens, so
      // measure again once things have settled
      restore();
      requestAnimationFrame(restore);
      setTimeout(restore, 350);
    }
  }).observe(chat, { attributes: true, attributeFilter: ["style"] });

  restore();
  window.addEventListener("resize", restore);

  // The player block changes height on its own (the equalizer bars appear when a
  // track starts, the graphic equalizer enlarges them), and the fit above was
  // measured before that: re-fit so the controls never run into the console.
  if (window.ResizeObserver) {
    var fitRaf = 0;
    var ro = new ResizeObserver(function () {
      if (fitRaf) return;
      fitRaf = requestAnimationFrame(function () {
        fitRaf = 0;
        if (!currentH || chat.style.display === "none" || window.innerWidth <= 1024) return;
        apply(currentH);
      });
    });
    shrinkable.forEach(function (el) { ro.observe(el); });
  }
})();

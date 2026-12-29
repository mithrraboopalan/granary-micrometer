(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const btnDialLeft = document.getElementById("btnDialLeft");
  const btnDialRight = document.getElementById("btnDialRight");
  const btnNextDial = document.getElementById("btnNextDial");
  const btnRelease = document.getElementById("btnRelease");
  const btnPause = document.getElementById("btnPause");
  const btnMute = document.getElementById("btnMute");
  const btnRestart = document.getElementById("btnRestart");
  const btnMenu = document.getElementById("btnMenu");

  const W = canvas.width;   // 960
  const H = canvas.height;  // 540
  const PANEL_Y = Math.round(H * (2 / 3)); // 360 — bottom third reserved for dial panels
  const TAU = Math.PI * 2;
  const MARBLE_R = 11;
  const GRAVITY = 420;
  const ROLL_SPEED = 148;

  const PHASE_ORDER = ["red", "amber", "cyan"];
  const PHASE_COLORS = {
    red: { lit: "#ef4444", dim: "rgba(239, 68, 68, 0.22)", glow: "rgba(239, 68, 68, 0.9)" },
    amber: { lit: "#f59e0b", dim: "rgba(245, 158, 11, 0.22)", glow: "rgba(245, 158, 11, 0.9)" },
    cyan: { lit: "#06b6d4", dim: "rgba(6, 182, 212, 0.22)", glow: "rgba(6, 182, 212, 0.9)" }
  };
  const PHASE_DURATION = 1.85; // seconds per lit light

  // --- Level Data ---
  // Each level defines: name, platforms, bridges (start/target), barriers, hoppers, tolerance, start, exit
  const LEVELS = [
    {
      name: "Silo Bay 01",
      tolerance: 0.70,
      start: { x: 86, y: 236 },
      exit: { x: 874, y: 236, r: 22 },
      platforms: [
        { x: 40, y: 252, w: 190, h: 16 },
        { x: 380, y: 252, w: 190, h: 16 },
        { x: 720, y: 252, w: 200, h: 16 }
      ],
      bridges: [
        { id: 1, x: 230, y: 252, w: 150, start: 2.20, target: 5.00, value: 2.20, label: "BRIDGE A" },
        { id: 2, x: 570, y: 252, w: 150, start: 7.80, target: 5.00, value: 7.80, label: "BRIDGE B" }
      ],
      barriers: [
        { x: 475, y: 170, h: 82, color: "cyan" }
      ],
      hoppers: [],
      augers: []
    },
    {
      name: "Transit Gate 02",
      tolerance: 0.60,
      start: { x: 76, y: 248 },
      exit: { x: 882, y: 248, r: 22 },
      platforms: [
        { x: 36, y: 264, w: 140, h: 16 },
        { x: 310, y: 264, w: 140, h: 16 },
        { x: 584, y: 264, w: 140, h: 16 },
        { x: 814, y: 264, w: 110, h: 16 }
      ],
      bridges: [
        { id: 1, x: 176, y: 264, w: 134, start: 1.80, target: 6.20, value: 1.80, label: "BRIDGE A" },
        { id: 2, x: 450, y: 264, w: 134, start: 8.40, target: 3.60, value: 8.40, label: "BRIDGE B" },
        { id: 3, x: 724, y: 264, w: 90, start: 1.50, target: 5.00, value: 1.50, label: "BRIDGE C" }
      ],
      barriers: [
        { x: 380, y: 180, h: 84, color: "amber" }
      ],
      hoppers: [
        { x: 650, y: 244, minX: 598, maxX: 708, speed: 68, r: 11, dir: 1, bobPhase: 0.0 }
      ],
      augers: []
    },
    {
      name: "Granary Crown 03",
      tolerance: 0.50,
      start: { x: 72, y: 256 },
      exit: { x: 888, y: 256, r: 22 },
      platforms: [
        { x: 32, y: 272, w: 116, h: 16 },
        { x: 258, y: 272, w: 112, h: 16 },
        { x: 482, y: 272, w: 112, h: 16 },
        { x: 706, y: 272, w: 100, h: 16 },
        { x: 846, y: 272, w: 82, h: 16 }
      ],
      bridges: [
        { id: 1, x: 148, y: 272, w: 110, start: 8.20, target: 2.80, value: 8.20, label: "DIAL 1" },
        { id: 2, x: 370, y: 272, w: 112, start: 1.20, target: 6.40, value: 1.20, label: "DIAL 2" },
        { id: 3, x: 594, y: 272, w: 112, start: 8.80, target: 4.20, value: 8.80, label: "DIAL 3" },
        { id: 4, x: 806, y: 272, w: 40, start: 1.60, target: 7.40, value: 1.60, label: "DIAL 4" }
      ],
      barriers: [
        { x: 314, y: 188, h: 84, color: "red" },
        { x: 756, y: 188, h: 84, color: "cyan" }
      ],
      hoppers: [
        { x: 536, y: 252, minX: 496, maxX: 578, speed: 78, r: 11, dir: 1, bobPhase: 1.2 }
      ],
      augers: []
    }
  ];

  // --- Audio (Web Audio API, no external assets) ---
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (muted) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = "sine", gainPeak = 0.07, endFreq = null) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playTick() {
    playTone(520, 0.022, "triangle", 0.028, 360);
  }

  function playRelease() {
    playTone(360, 0.14, "sine", 0.08, 620);
  }

  function playComplete() {
    playTone(523, 0.16, "sine", 0.08, 659);
    setTimeout(() => playTone(784, 0.24, "triangle", 0.07, 1046), 110);
  }

  function playFail() {
    playTone(190, 0.24, "sawtooth", 0.07, 90);
  }

  // --- Starfield & Silo Columns ---
  const stars = Array.from({ length: 110 }, (_, i) => ({
    x: (i * 197.3) % W,
    y: (i * 73.1) % (PANEL_Y - 12),
    r: 0.55 + (i % 3) * 0.45,
    a: 0.22 + (i % 5) * 0.14,
    phase: i * 0.8
  }));

  const silos = [
    { x: 64, w: 68, top: 68, rings: 5 },
    { x: 152, w: 54, top: 118, rings: 4 },
    { x: 746, w: 56, top: 112, rings: 4 },
    { x: 826, w: 72, top: 76, rings: 5 }
  ];

  // --- State Machine ---
  // States: "menu" | "ready" | "rolling" | "paused" | "complete" | "failed"
  let state = "menu";
  let prevState = "ready";
  let levelIndex = 0;
  let activeLevel = null;
  let selectedDial = 0;
  let time = 0;
  let runTime = 0;
  let activePhase = "red";
  let failReason = "";
  let dialRects = []; // hit-test rects for bottom dial panels
  const BEST_KEY = "granary_micrometer_best_times_v1";

  function loadBestTimes() {
    try {
      return JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function saveBestTime(idx, secs) {
    try {
      const map = loadBestTimes();
      const prev = map[idx];
      if (prev === undefined || secs < prev) {
        map[idx] = Number(secs.toFixed(2));
        localStorage.setItem(BEST_KEY, JSON.stringify(map));
      }
    } catch {
      // ignore storage errors
    }
  }

  // Marble physics & short fading trail
  const marble = { x: 0, y: 0, vx: 0, vy: 0, grounded: false, rot: 0 };
  let marbleTrail = [];

  // Input flags
  const keys = { left: false, right: false, shift: false };
  const btnHold = { left: false, right: false };
  let draggingDial = false;
  let dragLastX = 0;
  let dragLastTime = 0;
  let dragPointerType = "mouse";
  let lastTickVal = -1;

  function cloneLevel(index) {
    const src = LEVELS[index];
    return {
      name: src.name,
      tolerance: src.tolerance,
      start: { ...src.start },
      exit: { ...src.exit },
      platforms: src.platforms.map((p) => ({ ...p })),
      bridges: src.bridges.map((b) => ({ ...b, value: b.start })),
      barriers: src.barriers.map((br) => ({ ...br, open: true })),
      hoppers: src.hoppers.map((h) => ({ ...h })),
      augers: (src.augers || []).map((a) => ({ ...a, angle: a.angle || 0 }))
    };
  }

  function resetMarble() {
    marble.x = activeLevel.start.x;
    marble.y = activeLevel.start.y;
    marble.vx = 0;
    marble.vy = 0;
    marble.grounded = false;
    marble.rot = 0;
    marbleTrail = [];
    runTime = 0;
  }

  function loadLevel(index, nextState = "ready") {
    levelIndex = (index + LEVELS.length) % LEVELS.length;
    activeLevel = cloneLevel(levelIndex);
    selectedDial = 0;
    failReason = "";
    resetMarble();
    state = nextState;
    syncButtons();
  }

  function syncButtons() {
    if (state === "menu") {
      btnRelease.textContent = "Play";
      btnPause.textContent = "Pause";
    } else if (state === "paused") {
      btnRelease.textContent = "Release marble";
      btnPause.textContent = "Resume";
    } else if (state === "complete") {
      btnRelease.textContent = levelIndex < LEVELS.length - 1 ? "Next Level" : "Play Again";
      btnPause.textContent = "Pause";
    } else {
      btnRelease.textContent = "Release marble";
      btnPause.textContent = "Pause";
    }
  }

  function isBridgeCalibrated(b) {
    return Math.abs(b.value - b.target) <= activeLevel.tolerance;
  }

  function allBridgesCalibrated() {
    return activeLevel.bridges.every(isBridgeCalibrated);
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function adjustSelectedDial(delta) {
    if (!activeLevel || (state !== "ready" && state !== "rolling")) return;
    const b = activeLevel.bridges[selectedDial];
    if (!b) return;
    b.value = clamp(b.value + delta, 0, 10);
    const step = Math.round(b.value * 2.5);
    if (step !== lastTickVal) {
      lastTickVal = step;
      playTick();
    }
  }

  function handlePrimaryAction() {
    ensureAudio();
    if (state === "menu") {
      loadLevel(0, "ready");
    } else if (state === "ready") {
      state = "rolling";
      marble.vx = ROLL_SPEED;
      playRelease();
      syncButtons();
    } else if (state === "paused") {
      state = prevState;
      syncButtons();
    } else if (state === "failed") {
      loadLevel(levelIndex, "ready");
    } else if (state === "complete") {
      if (levelIndex < LEVELS.length - 1) loadLevel(levelIndex + 1, "ready");
      else loadLevel(0, "ready");
    }
  }

  function togglePause() {
    if (state === "ready" || state === "rolling") {
      prevState = state;
      state = "paused";
      syncButtons();
    } else if (state === "paused") {
      state = prevState;
      syncButtons();
    }
  }

  // --- Controls ---
  btnRelease.addEventListener("click", handlePrimaryAction);
  btnPause.addEventListener("click", togglePause);
  btnRestart.addEventListener("click", () => {
    ensureAudio();
    loadLevel(levelIndex, "ready");
  });
  btnMenu.addEventListener("click", () => {
    ensureAudio();
    loadLevel(levelIndex, "menu");
  });
  btnNextDial.addEventListener("click", () => {
    ensureAudio();
    if (!activeLevel) return;
    selectedDial = (selectedDial + 1) % activeLevel.bridges.length;
    playTick();
  });
  btnMute.addEventListener("click", () => {
    muted = !muted;
    btnMute.textContent = muted ? "Sound: Off" : "Sound: On";
    btnMute.setAttribute("aria-pressed", String(muted));
  });

  function bindHold(el, dir) {
    const sign = dir === "left" ? -1 : 1;
    const down = (e) => {
      e.preventDefault();
      ensureAudio();
      adjustSelectedDial(sign * (keys.shift ? 0.01 : 0.10));
      btnHold[dir] = true;
    };
    const up = () => { btnHold[dir] = false; };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointerleave", up);
    el.addEventListener("pointercancel", up);
  }
  bindHold(btnDialLeft, "left");
  bindHold(btnDialRight, "right");

  window.addEventListener("keydown", (e) => {
    if (e.key === "Shift") keys.shift = true;
    if (e.code === "ArrowLeft" || e.code === "KeyA") {
      if (!e.repeat) adjustSelectedDial(e.shiftKey ? -0.01 : -0.10);
      keys.left = true;
      e.preventDefault();
    } else if (e.code === "ArrowRight" || e.code === "KeyD") {
      if (!e.repeat) adjustSelectedDial(e.shiftKey ? 0.01 : 0.10);
      keys.right = true;
      e.preventDefault();
    } else if (e.code === "Tab") {
      if (activeLevel) {
        const dir = e.shiftKey ? -1 : 1;
        selectedDial = (selectedDial + dir + activeLevel.bridges.length) % activeLevel.bridges.length;
        playTick();
      }
      e.preventDefault();
    } else if (e.code === "ArrowUp") {
      if (activeLevel) {
        selectedDial = (selectedDial - 1 + activeLevel.bridges.length) % activeLevel.bridges.length;
        playTick();
      }
      e.preventDefault();
    } else if (e.code === "ArrowDown") {
      if (activeLevel) {
        selectedDial = (selectedDial + 1) % activeLevel.bridges.length;
        playTick();
      }
      e.preventDefault();
    } else if (/^Digit[1-5]$/.test(e.code)) {
      const idx = Number(e.code.slice(5)) - 1;
      if (activeLevel && idx < activeLevel.bridges.length) {
        selectedDial = idx;
        playTick();
      }
    } else if (e.code === "Space" || e.code === "Enter") {
      e.preventDefault();
      handlePrimaryAction();
    } else if (e.code === "KeyP") {
      togglePause();
    } else if (e.code === "KeyM") {
      btnMute.click();
    } else if (e.code === "KeyR") {
      loadLevel(levelIndex, "ready");
    } else if (e.code === "Escape") {
      loadLevel(levelIndex, "menu");
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === "Shift") keys.shift = false;
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
    if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
  });

  function pointerPos(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * W,
      y: ((e.clientY - r.top) / r.height) * H
    };
  }

  canvas.addEventListener("pointerdown", (e) => {
    ensureAudio();
    const pt = pointerPos(e);

    if (state === "menu" || state === "complete" || state === "failed") {
      handlePrimaryAction();
      return;
    }

    // Tap a dial panel to select & drag it
    for (let i = 0; i < dialRects.length; i++) {
      const d = dialRects[i];
      if (pt.x >= d.x && pt.x <= d.x + d.w && pt.y >= d.y && pt.y <= d.y + d.h) {
        selectedDial = i;
        draggingDial = true;
        dragLastX = pt.x;
        dragLastTime = performance.now();
        dragPointerType = e.pointerType || "mouse";
        canvas.setPointerCapture?.(e.pointerId);
        playTick();
        return;
      }
    }

    // Drag anywhere on the upper canvas to fine-tune the selected dial
    draggingDial = true;
    dragLastX = pt.x;
    dragLastTime = performance.now();
    dragPointerType = e.pointerType || "mouse";
    canvas.setPointerCapture?.(e.pointerId);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!draggingDial) return;
    const pt = pointerPos(e);
    const now = performance.now();
    const dx = pt.x - dragLastX;
    const dtMs = Math.max(8, now - dragLastTime);
    dragLastX = pt.x;
    dragLastTime = now;

    let scale = keys.shift || e.shiftKey ? 0.008 : 0.036;
    if (dragPointerType === "touch") {
      // Slow touch drag enables fine adjustment automatically
      const speedPxPerSec = Math.abs(dx) / (dtMs / 1000);
      if (speedPxPerSec < 85) {
        scale = 0.008;
      } else if (speedPxPerSec < 180) {
        scale = 0.018;
      }
    }
    adjustSelectedDial(dx * scale);
  });

  canvas.addEventListener("pointerup", () => { draggingDial = false; });
  canvas.addEventListener("pointercancel", () => { draggingDial = false; });

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const step = keys.shift || e.shiftKey ? 0.01 : 0.10;
      adjustSelectedDial(Math.sign(e.deltaY) * -step);
    },
    { passive: false }
  );

  // --- Update (delta-time loop) ---
  function update(dt) {
    time += dt;

    if (!activeLevel) return;

    // Dial turning via keys / hold buttons
    if (state === "ready" || state === "rolling") {
      const rate = keys.shift ? 1.4 : 4.6;
      if (keys.left || btnHold.left) adjustSelectedDial(-rate * dt);
      if (keys.right || btnHold.right) adjustSelectedDial(rate * dt);
    }

    if (state === "paused") return;

    // Update global phase light (red -> amber -> cyan, one lit at a time)
    activePhase = PHASE_ORDER[Math.floor(time / PHASE_DURATION) % PHASE_ORDER.length];
    for (const br of activeLevel.barriers) {
      br.open = br.color === activePhase;
    }

    // Update hoppers
    for (const h of activeLevel.hoppers) {
      h.x += h.speed * h.dir * dt;
      if (h.x > h.maxX) { h.x = h.maxX; h.dir = -1; }
      if (h.x < h.minX) { h.x = h.minX; h.dir = 1; }
    }

    if (state !== "rolling") return;

    runTime += dt;

    // Marble movement (stopped by any barrier whose colour doesn't match the lit phase)
    let targetVx = ROLL_SPEED;
    for (const br of activeLevel.barriers) {
      if (!br.open) {
        const stopX = br.x - MARBLE_R - 4;
        if (marble.x <= br.x && marble.x + ROLL_SPEED * dt >= stopX && marble.y >= br.y && marble.y <= br.y + br.h + 12) {
          marble.x = stopX;
          targetVx = 0;
        }
      }
    }

    marble.vx = targetVx;
    marble.x += marble.vx * dt;
    marble.rot += (marble.vx / MARBLE_R) * dt;
    marble.vy += GRAVITY * dt;
    marble.y += marble.vy * dt;
    marble.grounded = false;

    // Record short fading trail
    if (marble.vx > 0 || Math.abs(marble.vy) > 4) {
      marbleTrail.push({ x: marble.x, y: marble.y });
      if (marbleTrail.length > 16) marbleTrail.shift();
    }

    // Collide with solid platforms
    for (const p of activeLevel.platforms) {
      if (
        marble.x >= p.x - 4 &&
        marble.x <= p.x + p.w + 4 &&
        marble.vy >= 0 &&
        marble.y + MARBLE_R >= p.y &&
        marble.y + MARBLE_R <= p.y + 22
      ) {
        marble.y = p.y - MARBLE_R;
        marble.vy = 0;
        marble.grounded = true;
      }
    }

    // Collide with bridges only if calibrated within tolerance
    for (const b of activeLevel.bridges) {
      if (!isBridgeCalibrated(b)) continue;
      if (
        marble.x >= b.x - 2 &&
        marble.x <= b.x + b.w + 2 &&
        marble.vy >= 0 &&
        marble.y + MARBLE_R >= b.y &&
        marble.y + MARBLE_R <= b.y + 22
      ) {
        marble.y = b.y - MARBLE_R;
        marble.vy = 0;
        marble.grounded = true;
      }
    }

    // Update clogged auger hoppers (rotating screw)
    for (const a of activeLevel.augers) {
      a.angle = (a.angle + (a.rotSpeed || 4.2) * dt) % TAU;
    }

    // Check hoppers
    for (const h of activeLevel.hoppers) {
      const bobY = h.y - Math.abs(Math.sin(time * 4.5 + h.bobPhase)) * 18;
      if (Math.hypot(marble.x - h.x, marble.y - bobY) < MARBLE_R + h.r - 2) {
        fail("HIT A HOPPER");
        return;
      }
    }

    // Check clogged auger hoppers
    for (const a of activeLevel.augers) {
      if (
        marble.x >= a.x &&
        marble.x <= a.x + a.w &&
        marble.y + MARBLE_R >= a.y &&
        marble.y - MARBLE_R <= a.y + a.h
      ) {
        fail("AUGER HOPPER CLOGGED");
        return;
      }
    }

    // Fell off an uncalibrated bridge
    if (marble.y - MARBLE_R > PANEL_Y + 6) {
      fail("BRIDGE UNCALIBRATED");
      return;
    }

    // Reached exit
    const ex = activeLevel.exit;
    if (Math.hypot(marble.x - ex.x, marble.y - ex.y) <= ex.r + MARBLE_R * 0.5) {
      saveBestTime(levelIndex, runTime);
      state = "complete";
      playComplete();
      syncButtons();
    }
  }

  function fail(reason) {
    failReason = reason;
    state = "failed";
    playFail();
    syncButtons();
  }

  // --- Rendering ---
  function drawBackground() {
    // Deep indigo sky (upper 2/3)
    const sky = ctx.createLinearGradient(0, 0, 0, PANEL_Y);
    sky.addColorStop(0, "#0b1030");
    sky.addColorStop(0.55, "#15194a");
    sky.addColorStop(1, "#221b54");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, PANEL_Y);

    // Small stars
    for (const s of stars) {
      const twinkle = 0.7 + 0.3 * Math.sin(time * 1.4 + s.phase);
      ctx.globalAlpha = s.a * twinkle;
      ctx.fillStyle = "#e8e6ff";
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Dim orange planet at top right
    const px = W - 138;
    const py = 74;
    const pr = 40;
    const halo = ctx.createRadialGradient(px, py, pr * 0.5, px, py, pr * 2.2);
    halo.addColorStop(0, "rgba(214, 122, 62, 0.22)");
    halo.addColorStop(1, "rgba(214, 122, 62, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(px, py, pr * 2.2, 0, TAU);
    ctx.fill();

    const pGrad = ctx.createRadialGradient(px - 12, py - 12, 6, px, py, pr);
    pGrad.addColorStop(0, "#c8743c");
    pGrad.addColorStop(0.55, "#8d4927");
    pGrad.addColorStop(1, "#3c1f1f");
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-0.24);
    ctx.strokeStyle = "rgba(224, 152, 92, 0.26)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 0, pr * 1.55, pr * 0.28, 0, 0.15, Math.PI - 0.15);
    ctx.stroke();
    ctx.restore();

    // Tall dark ringed silo columns
    for (const col of silos) {
      const h = PANEL_Y - col.top;
      const bodyGrad = ctx.createLinearGradient(col.x, 0, col.x + col.w, 0);
      bodyGrad.addColorStop(0, "#090b1d");
      bodyGrad.addColorStop(0.45, "#191c3a");
      bodyGrad.addColorStop(1, "#080a18");
      ctx.fillStyle = bodyGrad;
      ctx.fillRect(col.x, col.top, col.w, h);

      ctx.fillStyle = "#121530";
      ctx.beginPath();
      ctx.ellipse(col.x + col.w / 2, col.top, col.w / 2, 11, 0, Math.PI, TAU);
      ctx.fill();

      ctx.strokeStyle = "rgba(130, 120, 210, 0.18)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(col.x + 0.5, col.top, col.w - 1, h);

      for (let r = 1; r <= col.rings; r++) {
        const ry = col.top + (h / (col.rings + 1)) * r;
        ctx.fillStyle = "#0a0d22";
        ctx.fillRect(col.x - 4, ry - 4, col.w + 8, 8);
        ctx.fillStyle = "rgba(245, 185, 66, 0.22)";
        ctx.fillRect(col.x - 4, ry - 1, col.w + 8, 2);
      }

      ctx.fillStyle = "rgba(255, 168, 92, 0.75)";
      ctx.beginPath();
      ctx.arc(col.x + col.w / 2, col.top - 11, 2.2, 0, TAU);
      ctx.fill();
    }

    // Horizon divider above dial panels
    ctx.fillStyle = "#090c1f";
    ctx.fillRect(0, PANEL_Y - 2, W, 4);
    ctx.fillStyle = "rgba(168, 139, 250, 0.35)";
    ctx.fillRect(0, PANEL_Y - 1, W, 1.5);
  }

  function drawWorld() {
    if (!activeLevel) return;

    // Stepped steel platforms
    for (const p of activeLevel.platforms) {
      const steel = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
      steel.addColorStop(0, "#94a3b8");
      steel.addColorStop(0.28, "#475569");
      steel.addColorStop(1, "#1e293b");
      ctx.fillStyle = steel;
      ctx.strokeStyle = "rgba(226, 232, 240, 0.35)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(p.x, p.y, p.w, p.h, 4);
      ctx.fill();
      ctx.stroke();
    }

    // Bridges: thin silver bridge with red end cap, dashed amber line below, label B1/B2/...
    // Length follows dial value so at target it exactly spans the gap (b.w).
    activeLevel.bridges.forEach((b, i) => {
      const ok = isBridgeCalibrated(b);
      const selected = i === selectedDial;
      const ratio = Math.max(0, b.value / Math.max(0.01, b.target));
      const drawnLen = clamp(b.w * ratio, 6, b.w * 1.45);
      const cx = b.x + b.w / 2;

      // Dashed amber guide line below the gap
      ctx.save();
      ctx.strokeStyle = ok ? "rgba(74, 222, 128, 0.7)" : "rgba(245, 185, 66, 0.72)";
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y + 12);
      ctx.lineTo(b.x + b.w, b.y + 12);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Thin silver bridge extending from left edge of the gap
      const silver = ctx.createLinearGradient(0, b.y, 0, b.y + 6);
      silver.addColorStop(0, "#f1f5f9");
      silver.addColorStop(0.5, "#cbd5e1");
      silver.addColorStop(1, "#64748b");
      ctx.fillStyle = silver;
      ctx.fillRect(b.x, b.y, drawnLen, 6);

      if (selected) {
        ctx.strokeStyle = "rgba(255, 207, 102, 0.85)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(b.x - 1, b.y - 1, drawnLen + 2, 8);
      }

      // Red end cap at the tip
      const capX = b.x + drawnLen;
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(capX - 3, b.y - 2, 6, 10);

      // Label B1, B2, ...
      ctx.fillStyle = ok ? "#4ade80" : selected ? "#ffcf66" : "#b8b0d8";
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(`B${i + 1}`, cx, b.y + 20);
    });

    // Phase Barriers: thin upright post with a small square cap in its own colour
    for (const br of activeLevel.barriers) {
      const palette = PHASE_COLORS[br.color] || PHASE_COLORS.cyan;
      ctx.save();
      if (br.open) {
        // Matching phase: semi-transparent so the marble visibly passes through
        ctx.globalAlpha = 0.35;
      } else {
        ctx.shadowColor = palette.glow;
        ctx.shadowBlur = 10;
      }
      // Thin upright post standing on the platform
      ctx.fillStyle = palette.lit;
      ctx.fillRect(br.x - 2.5, br.y, 5, br.h);
      // Small square cap
      ctx.fillRect(br.x - 7, br.y - 8, 14, 10);
      ctx.restore();
    }

    // Optional clogged auger hoppers (rotating helical screw)
    for (const a of activeLevel.augers) {
      ctx.save();
      // Funnel casing
      ctx.fillStyle = "#1e1b2e";
      ctx.strokeStyle = "rgba(245, 158, 11, 0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + a.w, a.y);
      ctx.lineTo(a.x + a.w * 0.78, a.y + a.h);
      ctx.lineTo(a.x + a.w * 0.22, a.y + a.h);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Rotating screw flights inside the funnel
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2.5;
      const cx = a.x + a.w / 2;
      ctx.beginPath();
      ctx.moveTo(cx, a.y + 4);
      ctx.lineTo(cx, a.y + a.h - 4);
      ctx.stroke();

      const blades = 5;
      const offset = (a.angle / TAU) * 10;
      ctx.strokeStyle = "#cbd5e1";
      for (let i = 0; i < blades; i++) {
        const y = a.y + 6 + ((i * (a.h - 12)) / blades + offset) % (a.h - 12);
        const half = (a.w * 0.34) * (1 - (y - a.y) / (a.h * 1.6));
        ctx.beginPath();
        ctx.moveTo(cx - half, y - 3);
        ctx.lineTo(cx + half, y + 3);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Hoppers
    for (const h of activeLevel.hoppers) {
      const bobY = h.y - Math.abs(Math.sin(time * 4.5 + h.bobPhase)) * 18;
      ctx.fillStyle = "#ff6b81";
      ctx.shadowColor = "rgba(255,107,129,0.65)";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(h.x, bobY, h.r, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#161028";
      ctx.beginPath();
      ctx.arc(h.x - 3, bobY - 2, 2, 0, TAU);
      ctx.arc(h.x + 3, bobY - 2, 2, 0, TAU);
      ctx.fill();
    }

    // Glowing green exit post
    const ex = activeLevel.exit;
    ctx.save();
    // Vertical steel post
    ctx.fillStyle = "#334155";
    ctx.fillRect(ex.x - 4, ex.y - 34, 8, 50);
    ctx.strokeStyle = "rgba(134, 239, 172, 0.45)";
    ctx.lineWidth = 1;
    ctx.strokeRect(ex.x - 4, ex.y - 34, 8, 50);

    // Glowing green beacon orb
    ctx.fillStyle = "#22c55e";
    ctx.shadowColor = "rgba(34, 197, 94, 0.95)";
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(ex.x, ex.y - 38, 10, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = "#dcfce7";
    ctx.beginPath();
    ctx.arc(ex.x - 3, ex.y - 41, 3, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "#86efac";
    ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("EXIT", ex.x, ex.y - 52);
    ctx.restore();

    // Short fading trail behind the marble
    for (let i = 0; i < marbleTrail.length; i++) {
      const t = marbleTrail[i];
      const alpha = ((i + 1) / marbleTrail.length) * 0.45;
      const rad = MARBLE_R * (0.3 + 0.6 * ((i + 1) / marbleTrail.length));
      ctx.fillStyle = `rgba(45, 212, 191, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(t.x, t.y, rad, 0, TAU);
      ctx.fill();
    }

    // Glowing teal marble
    ctx.save();
    ctx.translate(marble.x, marble.y);
    ctx.rotate(marble.rot);
    ctx.shadowColor = "rgba(45, 212, 191, 0.9)";
    ctx.shadowBlur = 16;
    const mGrad = ctx.createRadialGradient(-3, -3, 2, 0, 0, MARBLE_R);
    mGrad.addColorStop(0, "#ccfbf1");
    mGrad.addColorStop(0.5, "#2dd4bf");
    mGrad.addColorStop(1, "#0f766e");
    ctx.fillStyle = mGrad;
    ctx.beginPath();
    ctx.arc(0, 0, MARBLE_R, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-4.5, 0);
    ctx.lineTo(4.5, 0);
    ctx.stroke();
    ctx.restore();

    // Top-center phase light housing: red, amber, cyan (one lit at a time)
    const boxW = 112;
    const boxH = 34;
    const boxX = W / 2 - boxW / 2;
    const boxY = 14;
    ctx.fillStyle = "rgba(15, 18, 42, 0.88)";
    ctx.strokeStyle = "rgba(168, 139, 250, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 17);
    ctx.fill();
    ctx.stroke();

    PHASE_ORDER.forEach((name, idx) => {
      const palette = PHASE_COLORS[name];
      const lx = boxX + 24 + idx * 32;
      const ly = boxY + boxH / 2;
      const lit = name === activePhase;
      ctx.save();
      ctx.fillStyle = lit ? palette.lit : palette.dim;
      if (lit) {
        ctx.shadowColor = palette.glow;
        ctx.shadowBlur = 14;
      }
      ctx.beginPath();
      ctx.arc(lx, ly, lit ? 9 : 7.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    });

    // Top-left HUD: LEVEL, progress bar, BRIDGES x/y, SELECTED DIAL, ACCEPTABLE RANGE
    const calCount = activeLevel.bridges.filter(isBridgeCalibrated).length;
    const totalBridges = activeLevel.bridges.length;
    const sel = activeLevel.bridges[selectedDial] || activeLevel.bridges[0];
    const err = sel ? Math.abs(sel.value - sel.target) : 0;
    const rangeLow = sel ? Math.max(0, sel.target - activeLevel.tolerance) : 0;
    const rangeHigh = sel ? Math.min(10, sel.target + activeLevel.tolerance) : 0;

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#ffffff";
    ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`LEVEL ${levelIndex + 1}/${LEVELS.length} - ${activeLevel.name}`, 18, 12);

    // Progress bar + BRIDGES x/y
    const barX = 18;
    const barY = 32;
    const barW = 132;
    const barH = 7;
    const frac = totalBridges > 0 ? calCount / totalBridges : 1;
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 4);
    ctx.fill();
    ctx.fillStyle = frac >= 1 ? "#22c55e" : "#f5b942";
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW * frac, barH, 4);
    ctx.fill();

    ctx.fillStyle = frac >= 1 ? "#86efac" : "#d9d2f5";
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`BRIDGES ${calCount}/${totalBridges}`, barX + barW + 10, 30);

    // Gold line: SELECTED DIAL n  TARGET  ERROR
    if (sel) {
      ctx.fillStyle = "#ffcf66";
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(
        `SELECTED DIAL ${selectedDial + 1}  TARGET ${sel.target.toFixed(2)}  ERROR ${err.toFixed(2)}`,
        18,
        47
      );
      // White line: ACCEPTABLE RANGE a-b | TOLERANCE +/- t
      ctx.fillStyle = "#ffffff";
      ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(
        `ACCEPTABLE RANGE ${rangeLow.toFixed(2)}-${rangeHigh.toFixed(2)} | TOLERANCE ±${activeLevel.tolerance.toFixed(2)}`,
        18,
        63
      );
    }

    // Top-right HUD: TIME, BEST, DISTANCE TO EXIT in cyan-green
    const bestMap = loadBestTimes();
    const bestVal = bestMap[levelIndex];
    const distToExit = Math.max(0, Math.round(activeLevel.exit.x - marble.x));

    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#ffffff";
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`TIME ${runTime.toFixed(1)}s`, W - 18, 12);
    ctx.fillStyle = "#d9d2f5";
    ctx.fillText(bestVal !== undefined ? `BEST ${bestVal.toFixed(1)}s` : "BEST --", W - 18, 30);
    ctx.fillStyle = "#2dd4bf";
    ctx.font = '700 11.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`DISTANCE TO EXIT: ${distToExit} units`, W - 18, 49);

    // Center gold prompt before release
    if (state === "ready") {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffcf66";
      ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("Calibrate every bridge, then press SPACE to release the marble", W / 2, 108);
    }
  }

  function drawDialPanels() {
    const panelH = H - PANEL_Y;
    const deckGrad = ctx.createLinearGradient(0, PANEL_Y, 0, H);
    deckGrad.addColorStop(0, "#141132");
    deckGrad.addColorStop(1, "#0b091e");
    ctx.fillStyle = deckGrad;
    ctx.fillRect(0, PANEL_Y, W, panelH);

    dialRects = [];
    if (!activeLevel) return;

    const count = activeLevel.bridges.length;
    const gap = 14;
    const padX = 22;
    const padY = 16;
    const cardW = (W - padX * 2 - gap * (count - 1)) / count;
    const cardH = panelH - padY * 2;

    activeLevel.bridges.forEach((b, i) => {
      const x = padX + i * (cardW + gap);
      const y = PANEL_Y + padY;
      dialRects.push({ x, y, w: cardW, h: cardH });

      const selected = i === selectedDial;
      const ok = isBridgeCalibrated(b);

      // Panel card with glowing gold border when selected
      ctx.save();
      if (selected) {
        ctx.shadowColor = "rgba(255, 207, 102, 0.72)";
        ctx.shadowBlur = 16;
      }
      ctx.fillStyle = selected ? "rgba(38, 30, 82, 0.96)" : "rgba(20, 17, 48, 0.9)";
      ctx.strokeStyle = selected ? "#ffcf66" : "rgba(168, 139, 250, 0.28)";
      ctx.lineWidth = selected ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 12);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Top left: 'DIAL n'
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = selected ? "#ffdf85" : "#d9d2f5";
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(`DIAL ${i + 1}`, x + 12, y + 17);

      // Top right: 'TARGET x.xx' + red or green lamp
      const lampX = x + cardW - 15;
      const lampY = y + 17;
      ctx.textAlign = "right";
      ctx.fillStyle = ok ? "#86efac" : "#fda4af";
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(`TARGET ${b.target.toFixed(2)}`, lampX - 11, lampY);

      ctx.save();
      ctx.fillStyle = ok ? "#22c55e" : "#ef4444";
      ctx.shadowColor = ok ? "rgba(34, 197, 94, 0.9)" : "rgba(239, 68, 68, 0.9)";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(lampX, lampY, 4.8, 0, TAU);
      ctx.fill();
      ctx.restore();

      // Round brass-rimmed dial
      const kx = x + cardW / 2;
      const ky = y + 66;
      const kr = Math.min(34, cardH * 0.23, cardW * 0.24);
      const startA = Math.PI * 0.75;
      const sweep = Math.PI * 1.5;
      const valA = startA + (b.value / 10) * sweep;

      // Brass rim gradient
      const brass = ctx.createLinearGradient(kx - kr, ky - kr, kx + kr, ky + kr);
      brass.addColorStop(0, "#f5d78a");
      brass.addColorStop(0.5, "#b7832f");
      brass.addColorStop(1, "#6b4815");

      // Outer brass bezel
      ctx.fillStyle = brass;
      ctx.beginPath();
      ctx.arc(kx, ky, kr + 5, 0, TAU);
      ctx.fill();

      // Dark dial face
      ctx.fillStyle = "#100d26";
      ctx.beginPath();
      ctx.arc(kx, ky, kr, 0, TAU);
      ctx.fill();

      // Tick marks around the dial
      const tickCount = 24;
      for (let t = 0; t <= tickCount; t++) {
        const a = startA + (t / tickCount) * sweep;
        const major = t % 4 === 0;
        const rIn = major ? kr - 10 : kr - 6;
        ctx.strokeStyle = major ? "rgba(245, 215, 138, 0.92)" : "rgba(200, 192, 232, 0.45)";
        ctx.lineWidth = major ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(kx + Math.cos(a) * rIn, ky + Math.sin(a) * rIn);
        ctx.lineTo(kx + Math.cos(a) * (kr - 1.5), ky + Math.sin(a) * (kr - 1.5));
        ctx.stroke();
      }

      // Red pointer needle
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(kx, ky);
      ctx.lineTo(kx + Math.cos(valA) * (kr - 10), ky + Math.sin(valA) * (kr - 10));
      ctx.stroke();

      // Center cap with current value
      ctx.fillStyle = "#1b1640";
      ctx.strokeStyle = "rgba(245, 215, 138, 0.5)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(kx, ky, Math.max(15, kr * 0.42), 0, TAU);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(b.value.toFixed(2), kx, ky + 0.5);

      // 0.00 to 10.00 track below dial
      const trackX = x + 14;
      const trackW = cardW - 28;
      const trackY = y + cardH - 36;
      const trackH = 7;

      // Track base
      ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
      ctx.beginPath();
      ctx.roundRect(trackX, trackY, trackW, trackH, 4);
      ctx.fill();

      // Green tolerance zone
      const tolMin = Math.max(0, b.target - activeLevel.tolerance);
      const tolMax = Math.min(10, b.target + activeLevel.tolerance);
      const zoneX = trackX + (tolMin / 10) * trackW;
      const zoneW = ((tolMax - tolMin) / 10) * trackW;
      ctx.fillStyle = "rgba(34, 197, 94, 0.55)";
      ctx.beginPath();
      ctx.roundRect(zoneX, trackY, zoneW, trackH, 4);
      ctx.fill();

      // White target mark
      const tgtX = trackX + (b.target / 10) * trackW;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(tgtX - 1.5, trackY - 3, 3, trackH + 6);

      // Red dot at current value
      const curX = trackX + (b.value / 10) * trackW;
      ctx.fillStyle = "#ef4444";
      ctx.beginPath();
      ctx.arc(curX, trackY + trackH / 2, 5.2, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      ctx.stroke();

      // Status text under track
      const offBy = Math.abs(b.value - b.target);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      if (ok) {
        ctx.fillStyle = "#4ade80";
        ctx.fillText("CALIBRATED", kx, y + cardH - 14);
      } else {
        ctx.fillStyle = "#f87171";
        ctx.fillText(`OFF BY ${offBy.toFixed(2)}`, kx, y + cardH - 14);
      }
    });
  }

  function drawOverlay() {
    if (state === "ready" || state === "rolling") return;

    ctx.fillStyle = "rgba(8, 10, 28, 0.58)";
    ctx.fillRect(0, 0, W, PANEL_Y);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cy = PANEL_Y / 2;

    if (state === "menu") {
      ctx.fillStyle = "#ffffff";
      ctx.font = '700 38px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("Granary Micrometer", W / 2, cy - 30);
      ctx.fillStyle = "#b8b0d8";
      ctx.font = '600 15px system-ui, -apple-system, sans-serif';
      ctx.fillText("Calibrate every bridge dial, then release the marble", W / 2, cy + 12);
      ctx.fillStyle = "#f5b942";
      ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("[ PRESS PLAY ]", W / 2, cy + 52);
    } else if (state === "paused") {
      ctx.fillStyle = "#ffffff";
      ctx.font = '700 34px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("PAUSED", W / 2, cy - 12);
      ctx.fillStyle = "#b8b0d8";
      ctx.font = '600 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("Press P or Resume to continue", W / 2, cy + 24);
    } else if (state === "complete") {
      ctx.fillStyle = "#5ce1e6";
      ctx.font = '700 32px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(`${activeLevel.name} COMPLETE`, W / 2, cy - 18);
      ctx.fillStyle = "#f5b942";
      ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(
        levelIndex < LEVELS.length - 1 ? "[ PRESS SPACE FOR NEXT LEVEL ]" : "[ ALL LEVELS CLEARED · PLAY AGAIN ]",
        W / 2,
        cy + 24
      );
    } else if (state === "failed") {
      ctx.fillStyle = "#ff6b81";
      ctx.font = '700 32px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(failReason || "RUN FAILED", W / 2, cy - 18);
      ctx.fillStyle = "#f5b942";
      ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("[ PRESS SPACE OR RESTART ]", W / 2, cy + 24);
    }
  }

  function render() {
    drawBackground();
    drawWorld();
    drawDialPanels();
    drawOverlay();
  }

  // --- Delta-time Game Loop ---
  let lastTs = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  loadLevel(0, "menu");
  requestAnimationFrame(frame);
})();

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
  const PANEL_Y = Math.round(H * (2 / 3)); // 360 — reserve bottom third for dial panels
  const CX = W / 2;
  const CY = Math.round(PANEL_Y / 2) + 8;  // 188 — centered in upper 2/3 bay
  const OUTER_R = 148;
  const RING_R = 98;
  const CORE_R = 36;
  const TAU = Math.PI * 2;
  const STORAGE_KEY = "granary_micrometer_best_v1";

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

  function playTone(freq, duration, type = "sine", gainPeak = 0.08, endFreq = null) {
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
    playTone(540, 0.025, "triangle", 0.03, 380);
  }

  function playHit(perfect) {
    playTone(perfect ? 660 : 480, 0.14, "sine", 0.09, perfect ? 990 : 620);
    if (perfect) {
      playTone(880, 0.18, "triangle", 0.06, 1320);
    }
  }

  function playMiss() {
    playTone(180, 0.22, "sawtooth", 0.07, 92);
  }

  // --- Helpers ---
  function normAngle(a) {
    a %= TAU;
    if (a < 0) a += TAU;
    return a;
  }

  function angleDiff(a, b) {
    let d = (a - b + Math.PI) % TAU;
    if (d < 0) d += TAU;
    return d - Math.PI;
  }

  function loadBest() {
    try {
      return Number(localStorage.getItem(STORAGE_KEY)) || 0;
    } catch {
      return 0;
    }
  }

  function saveBest(val) {
    try {
      localStorage.setItem(STORAGE_KEY, String(val));
    } catch {
      // ignore storage errors
    }
  }

  // --- Starfield ---
  const stars = Array.from({ length: 110 }, (_, i) => ({
    x: (i * 197.3) % W,
    y: (i * 73.1) % (PANEL_Y - 12),
    r: 0.55 + (i % 3) * 0.45,
    a: 0.22 + (i % 5) * 0.14,
    phase: i * 0.8
  }));

  // --- Silo columns backdrop ---
  const silos = [
    { x: 64, w: 68, top: 68, rings: 5 },
    { x: 152, w: 54, top: 118, rings: 4 },
    { x: 746, w: 56, top: 112, rings: 4 },
    { x: 826, w: 72, top: 76, rings: 5 }
  ];

  // --- Game State ---
  let mode = "title"; // "title" | "playing" | "paused" | "gameover"
  let dialAngle = -Math.PI / 2;
  let dialTarget = -Math.PI / 2;
  let lastTickSector = Math.floor(dialAngle / (TAU / 24));

  let score = 0;
  let bestScore = loadBest();
  let lives = 3;
  let combo = 0;
  let maxCombo = 0;
  let hits = 0;
  let attempts = 0;
  let wave = 1;
  let harvested = 0;

  let pods = [];
  let particles = [];
  let popups = [];
  let spawnTimer = 0.8;
  let pulseWave = 0;     // 0..1 visual pulse ring
  let shake = 0;
  let time = 0;

  // Input flags
  const keys = { left: false, right: false, shift: false };
  const btnHold = { left: false, right: false };
  let dragging = false;
  let dragLastAngle = 0;
  let activeDial = 1; // 1..5 micrometer selection

  function updateStartLabel() {
    if (mode === "title") {
      btnRelease.textContent = "Play";
      btnPause.textContent = "Pause";
    } else if (mode === "paused") {
      btnRelease.textContent = "Release marble";
      btnPause.textContent = "Resume";
    } else {
      btnRelease.textContent = "Release marble";
      btnPause.textContent = "Pause";
    }
  }

  function resetState(startImmediately = false) {
    score = 0;
    lives = 3;
    combo = 0;
    maxCombo = 0;
    hits = 0;
    attempts = 0;
    wave = 1;
    harvested = 0;
    pods = [];
    particles = [];
    popups = [];
    spawnTimer = 0.65;
    pulseWave = 0;
    shake = 0;
    dialAngle = -Math.PI / 2;
    dialTarget = -Math.PI / 2;
    mode = startImmediately ? "playing" : "title";
    updateStartLabel();
  }

  function startOrTogglePause() {
    ensureAudio();
    if (mode === "title" || mode === "gameover") {
      resetState(true);
    } else if (mode === "playing") {
      mode = "paused";
    } else if (mode === "paused") {
      mode = "playing";
    }
    updateStartLabel();
  }

  function spawnPod() {
    const angle = Math.random() * TAU;
    const isChaff = wave >= 2 && Math.random() < Math.min(0.24, 0.1 + wave * 0.025);
    const isGolden = !isChaff && Math.random() < 0.16;
    const baseSpeed = 42 + wave * 5.5;
    const speed = isGolden ? baseSpeed * 1.15 : isChaff ? baseSpeed * 0.92 : baseSpeed;
    pods.push({
      angle,
      dist: OUTER_R + 34,
      speed,
      type: isChaff ? "chaff" : isGolden ? "golden" : "grain",
      size: isGolden ? 10 : isChaff ? 9 : 8.5,
      wobble: Math.random() * TAU
    });
  }

  function spawnSparks(x, y, color, count = 14) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const spd = 45 + Math.random() * 145;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        r: 1.8 + Math.random() * 2.4,
        color
      });
    }
  }

  function addPopup(text, x, y, color) {
    popups.push({ text, x, y, color, life: 0.85, maxLife: 0.85 });
  }

  function damage(reason, x = CX, y = CY) {
    lives -= 1;
    combo = 0;
    shake = 10;
    playMiss();
    addPopup(reason, x, y - 16, "#ff6b81");
    spawnSparks(x, y, "#ff6b81", 16);
    if (lives <= 0) {
      lives = 0;
      mode = "gameover";
      if (score > bestScore) {
        bestScore = score;
        saveBest(bestScore);
      }
      updateStartLabel();
    }
  }

  function triggerPulse() {
    ensureAudio();
    if (mode !== "playing") {
      if (mode === "title" || mode === "gameover") {
        resetState(true);
      }
      return;
    }

    pulseWave = 1;
    attempts += 1;

    const beamTol = 0.27; // radians (~15.5 deg)
    let bestIdx = -1;
    let bestScoreDist = Infinity;

    for (let i = 0; i < pods.length; i++) {
      const p = pods[i];
      if (p.dist > OUTER_R + 18) continue;
      const ad = Math.abs(angleDiff(p.angle, dialAngle));
      if (ad <= beamTol) {
        // Prefer closest to inner measurement ring
        const rank = Math.abs(p.dist - RING_R) + ad * 90;
        if (rank < bestScoreDist) {
          bestScoreDist = rank;
          bestIdx = i;
        }
      }
    }

    if (bestIdx === -1) {
      combo = 0;
      playTick();
      addPopup("EMPTY", CX + Math.cos(dialAngle) * RING_R, CY + Math.sin(dialAngle) * RING_R, "#b8b0d8");
      return;
    }

    const pod = pods[bestIdx];
    const px = CX + Math.cos(pod.angle) * pod.dist;
    const py = CY + Math.sin(pod.angle) * pod.dist;
    pods.splice(bestIdx, 1);

    if (pod.type === "chaff") {
      damage("CHAFF!", px, py);
      return;
    }

    hits += 1;
    harvested += 1;
    combo += 1;
    if (combo > maxCombo) maxCombo = combo;

    const ad = Math.abs(angleDiff(pod.angle, dialAngle));
    const ringBonus = Math.abs(pod.dist - RING_R) < 28;
    const perfect = ad < 0.11 && ringBonus;
    const basePts = pod.type === "golden" ? 200 : 100;
    const mult = Math.min(5, 1 + Math.floor((combo - 1) / 3));
    const gained = Math.round(basePts * (perfect ? 1.5 : 1) * mult);
    score += gained;
    if (score > bestScore) {
      bestScore = score;
      saveBest(bestScore);
    }

    const newWave = 1 + Math.floor(harvested / 7);
    if (newWave > wave) {
      wave = newWave;
      addPopup(`WAVE ${wave}`, CX, CY - RING_R - 26, "#5ce1e6");
    }

    playHit(perfect);
    spawnSparks(px, py, pod.type === "golden" ? "#ffe07d" : "#f5b942", perfect ? 20 : 12);
    addPopup(
      perfect ? `+${gained} PERFECT` : `+${gained}`,
      px,
      py - 10,
      perfect ? "#5ce1e6" : "#ffcf66"
    );
  }

  // --- Controls ---
  btnRelease.addEventListener("click", triggerPulse);
  btnPause.addEventListener("click", () => {
    if (mode === "playing" || mode === "paused") startOrTogglePause();
  });
  btnNextDial.addEventListener("click", () => {
    ensureAudio();
    activeDial = (activeDial % 5) + 1;
    playTick();
    addPopup(`DIAL ${activeDial}`, CX, CY - RING_R - 18, "#5ce1e6");
  });
  btnRestart.addEventListener("click", () => {
    ensureAudio();
    resetState(true);
  });
  btnMenu.addEventListener("click", () => {
    ensureAudio();
    resetState(false);
  });

  btnMute.addEventListener("click", () => {
    muted = !muted;
    btnMute.textContent = muted ? "Sound: Off" : "Sound: On";
    btnMute.setAttribute("aria-pressed", String(muted));
  });

  function bindHoldButton(el, dir) {
    const on = (e) => {
      e.preventDefault();
      ensureAudio();
      btnHold[dir] = true;
    };
    const off = () => {
      btnHold[dir] = false;
    };
    el.addEventListener("pointerdown", on);
    el.addEventListener("pointerup", off);
    el.addEventListener("pointerleave", off);
    el.addEventListener("pointercancel", off);
  }
  bindHoldButton(btnDialLeft, "left");
  bindHoldButton(btnDialRight, "right");

  window.addEventListener("keydown", (e) => {
    if (e.key === "Shift") keys.shift = true;
    if (e.code === "ArrowLeft" || e.code === "KeyA") {
      keys.left = true;
      e.preventDefault();
    } else if (e.code === "ArrowRight" || e.code === "KeyD") {
      keys.right = true;
      e.preventDefault();
    } else if (e.code === "ArrowUp") {
      activeDial = activeDial === 1 ? 5 : activeDial - 1;
      playTick();
      e.preventDefault();
    } else if (e.code === "ArrowDown") {
      activeDial = (activeDial % 5) + 1;
      playTick();
      e.preventDefault();
    } else if (/^Digit[1-5]$/.test(e.code)) {
      activeDial = Number(e.code.slice(5));
      playTick();
    } else if (e.code === "Space" || e.code === "Enter") {
      e.preventDefault();
      if (mode === "paused") {
        mode = "playing";
        updateStartLabel();
      } else {
        triggerPulse();
      }
    } else if (e.code === "KeyP") {
      if (mode === "playing" || mode === "paused") startOrTogglePause();
    } else if (e.code === "KeyM") {
      btnMute.click();
    } else if (e.code === "KeyR") {
      resetState(true);
    } else if (e.code === "Escape") {
      resetState(false);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === "Shift") keys.shift = false;
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
    if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
  });

  function pointerToCanvas(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H
    };
  }

  canvas.addEventListener("pointerdown", (e) => {
    ensureAudio();
    const pt = pointerToCanvas(e);
    const dx = pt.x - CX;
    const dy = pt.y - CY;
    const dist = Math.hypot(dx, dy);

    if (mode === "title" || mode === "gameover") {
      resetState(true);
      return;
    }

    if (dist <= CORE_R + 10) {
      triggerPulse();
      return;
    }

    dragging = true;
    dragLastAngle = Math.atan2(dy, dx);
    canvas.setPointerCapture?.(e.pointerId);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const pt = pointerToCanvas(e);
    const a = Math.atan2(pt.y - CY, pt.x - CX);
    const delta = angleDiff(a, dragLastAngle);
    dragLastAngle = a;
    dialTarget += delta;
  });

  canvas.addEventListener("pointerup", () => {
    dragging = false;
  });
  canvas.addEventListener("pointercancel", () => {
    dragging = false;
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      dialTarget += Math.sign(e.deltaY) * 0.16;
    },
    { passive: false }
  );

  // --- Update Loop ---
  function update(dt) {
    time += dt;

    // Dial rotation (Shift = Fine)
    const turnSpeed = keys.shift ? 0.95 : 2.85;
    if (keys.left || btnHold.left) dialTarget -= turnSpeed * dt;
    if (keys.right || btnHold.right) dialTarget += turnSpeed * dt;

    // Subtle idle sweep on title screen
    if (mode === "title") {
      dialTarget += 0.28 * dt;
    }

    dialAngle += (dialTarget - dialAngle) * Math.min(1, dt * 16);

    const tickSector = Math.floor(dialAngle / (TAU / 24));
    if (tickSector !== lastTickSector) {
      lastTickSector = tickSector;
      if (mode === "playing") playTick();
    }

    if (pulseWave > 0) pulseWave = Math.max(0, pulseWave - dt * 2.8);
    if (shake > 0) shake = Math.max(0, shake - dt * 32);

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
    }

    // Popups
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.life -= dt;
      pop.y -= 28 * dt;
      if (pop.life <= 0) popups.splice(i, 1);
    }

    if (mode !== "playing") return;

    // Spawn pods
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnPod();
      spawnTimer = Math.max(0.75, 1.85 - wave * 0.11) + Math.random() * 0.35;
    }

    // Update pods
    for (let i = pods.length - 1; i >= 0; i--) {
      const pod = pods[i];
      pod.dist -= pod.speed * dt;
      if (pod.dist <= CORE_R + 4) {
        const px = CX + Math.cos(pod.angle) * CORE_R;
        const py = CY + Math.sin(pod.angle) * CORE_R;
        pods.splice(i, 1);
        if (pod.type === "chaff") {
          // Safely letting chaff pass gives a tiny bonus
          score += 20;
          addPopup("AVOIDED +20", px, py - 12, "#5ce1e6");
        } else {
          damage("MISSED", px, py);
        }
      }
    }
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

    // Subtle planet ring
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

      // Rounded dome cap
      ctx.fillStyle = "#121530";
      ctx.beginPath();
      ctx.ellipse(col.x + col.w / 2, col.top, col.w / 2, 11, 0, Math.PI, TAU);
      ctx.fill();

      // Side contour lines
      ctx.strokeStyle = "rgba(130, 120, 210, 0.18)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(col.x + 0.5, col.top, col.w - 1, h);

      // Structural rings around silo column
      for (let r = 1; r <= col.rings; r++) {
        const ry = col.top + (h / (col.rings + 1)) * r;
        ctx.fillStyle = "#0a0d22";
        ctx.fillRect(col.x - 4, ry - 4, col.w + 8, 8);
        ctx.fillStyle = "rgba(245, 185, 66, 0.22)";
        ctx.fillRect(col.x - 4, ry - 1, col.w + 8, 2);
      }

      // Small top beacon light
      ctx.fillStyle = "rgba(255, 168, 92, 0.75)";
      ctx.beginPath();
      ctx.arc(col.x + col.w / 2, col.top - 11, 2.2, 0, TAU);
      ctx.fill();
    }

    // Horizon divider line above bottom dial panel
    ctx.fillStyle = "#090c1f";
    ctx.fillRect(0, PANEL_Y - 2, W, 4);
    ctx.fillStyle = "rgba(168, 139, 250, 0.35)";
    ctx.fillRect(0, PANEL_Y - 1, W, 1.5);
  }

  function drawDialPanels() {
    const panelH = H - PANEL_Y;
    const deckGrad = ctx.createLinearGradient(0, PANEL_Y, 0, H);
    deckGrad.addColorStop(0, "#141132");
    deckGrad.addColorStop(1, "#0b091e");
    ctx.fillStyle = deckGrad;
    ctx.fillRect(0, PANEL_Y, W, panelH);

    const gap = 16;
    const padX = 24;
    const padY = 16;
    const panelW = (W - padX * 2 - gap * 2) / 3;
    const h = panelH - padY * 2;
    const deg = Math.round(((normAngle(dialAngle + Math.PI / 2)) * 180) / Math.PI) % 360;
    const acc = attempts > 0 ? Math.round((hits / attempts) * 100) : 100;

    // Helper for rounded panel card
    function drawCard(x, y, w, ch, title) {
      ctx.fillStyle = "rgba(22, 18, 52, 0.88)";
      ctx.strokeStyle = "rgba(168, 139, 250, 0.28)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, w, ch, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#b8b0d8";
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(title, x + 14, y + 12);
    }

    // Left panel: Azimuth / Dial readout bar
    const x1 = padX;
    drawCard(x1, PANEL_Y + padY, panelW, h, "AZIMUTH DIAL");
    ctx.fillStyle = "#ffcf66";
    ctx.font = '700 30px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`${String(deg).padStart(3, "0")}°`, x1 + 14, PANEL_Y + padY + 34);

    // Linear scale bar
    const barX = x1 + 14;
    const barY = PANEL_Y + padY + h - 38;
    const barW = panelW - 28;
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(barX, barY, barW, 8);
    const markerX = barX + (deg / 360) * barW;
    ctx.fillStyle = "#f5b942";
    ctx.fillRect(markerX - 3, barY - 4, 6, 16);

    ctx.fillStyle = "#8f88b8";
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText("0°", barX, barY + 16);
    ctx.textAlign = "right";
    ctx.fillText("360°", barX + barW, barY + 16);

    // Center panel: Mini calibrated rotary dial mirror
    const x2 = padX + panelW + gap;
    drawCard(x2, PANEL_Y + padY, panelW, h, "MICROMETER KNOB");
    const kx = x2 + panelW / 2;
    const ky = PANEL_Y + padY + h / 2 + 8;
    const kr = Math.min(44, h * 0.32);

    ctx.fillStyle = "#1c1642";
    ctx.strokeStyle = "rgba(245, 185, 66, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(kx, ky, kr, 0, TAU);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      ctx.strokeStyle = i % 4 === 0 ? "rgba(245,185,66,0.75)" : "rgba(184,176,216,0.35)";
      ctx.lineWidth = i % 4 === 0 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(kx + Math.cos(a) * (kr - 7), ky + Math.sin(a) * (kr - 7));
      ctx.lineTo(kx + Math.cos(a) * kr, ky + Math.sin(a) * kr);
      ctx.stroke();
    }

    ctx.strokeStyle = "#5ce1e6";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(kx, ky);
    ctx.lineTo(kx + Math.cos(dialAngle) * (kr - 8), ky + Math.sin(dialAngle) * (kr - 8));
    ctx.stroke();

    // Right panel: Telemetry / Status
    const x3 = padX + (panelW + gap) * 2;
    drawCard(x3, PANEL_Y + padY, panelW, h, "TELEMETRY");
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`ACC  ${acc}%`, x3 + 14, PANEL_Y + padY + 38);
    ctx.fillStyle = "#5ce1e6";
    ctx.fillText(`WAVE ${wave}`, x3 + 14, PANEL_Y + padY + 66);
    ctx.fillStyle = combo >= 2 ? "#ffcf66" : "#b8b0d8";
    ctx.fillText(`COMBO ${combo}x`, x3 + 14, PANEL_Y + padY + 94);
  }

  function drawMicrometer() {
    // Outer ring glow
    ctx.save();
    ctx.translate(CX, CY);

    // Measurement aperture cone
    const coneHalf = 0.27;
    const coneGrad = ctx.createRadialGradient(0, 0, CORE_R, 0, 0, OUTER_R);
    coneGrad.addColorStop(0, "rgba(245, 185, 66, 0.22)");
    coneGrad.addColorStop(0.65, "rgba(245, 185, 66, 0.09)");
    coneGrad.addColorStop(1, "rgba(245, 185, 66, 0)");
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, OUTER_R + 12, dialAngle - coneHalf, dialAngle + coneHalf);
    ctx.closePath();
    ctx.fill();

    // Inner & outer concentric rings
    ctx.strokeStyle = "rgba(168, 139, 250, 0.28)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, OUTER_R, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = "rgba(92, 225, 230, 0.35)";
    ctx.setLineDash([6, 8]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, RING_R, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    // Vernier dial ticks (72 fine, 24 medium, 12 major)
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * TAU;
      const major = i % 6 === 0;
      const med = i % 3 === 0;
      const r0 = major ? OUTER_R - 18 : med ? OUTER_R - 12 : OUTER_R - 7;
      ctx.strokeStyle = major
        ? "rgba(245, 185, 66, 0.72)"
        : med
          ? "rgba(196, 175, 255, 0.4)"
          : "rgba(196, 175, 255, 0.2)";
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * OUTER_R, Math.sin(a) * OUTER_R);
      ctx.stroke();
    }

    // Active reticle arc on RING_R
    ctx.strokeStyle = "#f5b942";
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, RING_R, dialAngle - coneHalf, dialAngle + coneHalf);
    ctx.stroke();

    // Pointer needle on outer dial
    ctx.strokeStyle = "#ffcf66";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(dialAngle) * (OUTER_R - 26), Math.sin(dialAngle) * (OUTER_R - 26));
    ctx.lineTo(Math.cos(dialAngle) * (OUTER_R + 10), Math.sin(dialAngle) * (OUTER_R + 10));
    ctx.stroke();

    // Pulse shockwave
    if (pulseWave > 0) {
      const pr = CORE_R + (1 - pulseWave) * (OUTER_R - CORE_R + 12);
      ctx.strokeStyle = `rgba(92, 225, 230, ${pulseWave * 0.75})`;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, pr, dialAngle - coneHalf - 0.1, dialAngle + coneHalf + 0.1);
      ctx.stroke();
    }

    // Core dial hub
    const coreGrad = ctx.createRadialGradient(-10, -10, 4, 0, 0, CORE_R);
    coreGrad.addColorStop(0, "#3a2e78");
    coreGrad.addColorStop(1, "#161133");
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, CORE_R, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(245, 185, 66, 0.75)";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Degree readout inside hub
    const deg = Math.round(((normAngle(dialAngle + Math.PI / 2)) * 180) / Math.PI) % 360;
    ctx.fillStyle = "#ffffff";
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${String(deg).padStart(3, "0")}°`, 0, -2);
    ctx.fillStyle = "#b8b0d8";
    ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText("PULSE", 0, 14);

    ctx.restore();
  }

  function drawPods() {
    for (const p of pods) {
      const x = CX + Math.cos(p.angle) * p.dist;
      const y = CY + Math.sin(p.angle) * p.dist;
      const aligned = Math.abs(angleDiff(p.angle, dialAngle)) <= 0.27;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p.angle);

      if (p.type === "chaff") {
        ctx.fillStyle = "#ff6b81";
        ctx.shadowColor = "rgba(255, 107, 129, 0.65)";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(p.size + 2, 0);
        ctx.lineTo(-p.size, -p.size * 0.75);
        ctx.lineTo(-p.size * 0.4, 0);
        ctx.lineTo(-p.size, p.size * 0.75);
        ctx.closePath();
        ctx.fill();
      } else {
        const isGolden = p.type === "golden";
        ctx.fillStyle = isGolden ? "#ffe47a" : "#f5b942";
        ctx.shadowColor = aligned
          ? "rgba(92, 225, 230, 0.9)"
          : isGolden
            ? "rgba(255, 224, 125, 0.85)"
            : "rgba(245, 185, 66, 0.6)";
        ctx.shadowBlur = aligned ? 18 : 10;

        // Grain pod oval
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 1.25, p.size * 0.72, 0, 0, TAU);
        ctx.fill();

        if (aligned) {
          ctx.shadowBlur = 0;
          ctx.strokeStyle = "#5ce1e6";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, p.size + 6, 0, TAU);
          ctx.stroke();
        }
      }

      ctx.restore();
    }
  }

  function drawParticlesAndPopups() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    for (const pop of popups) {
      ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawHUD() {
    ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = "top";

    // Left: Score & Best
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`SCORE ${score}`, 22, 18);
    ctx.fillStyle = "#b8b0d8";
    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`BEST ${bestScore}  ·  WAVE ${wave}`, 22, 40);

    // Right: Integrity pips & Combo
    ctx.textAlign = "right";
    ctx.fillStyle = "#b8b0d8";
    ctx.fillText("INTEGRITY", W - 22, 18);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < lives ? "#f5b942" : "rgba(255,255,255,0.16)";
      ctx.beginPath();
      ctx.arc(W - 28 - i * 20, 46, 6.5, 0, TAU);
      ctx.fill();
    }

    if (combo >= 2 && mode === "playing") {
      ctx.fillStyle = "#5ce1e6";
      ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(`${combo}x COMBO`, W - 22, 66);
    }
  }

  function drawOverlay() {
    if (mode === "playing") return;

    ctx.fillStyle = "rgba(8, 10, 28, 0.62)";
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (mode === "title") {
      ctx.fillStyle = "#ffffff";
      ctx.font = '700 40px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("Granary Micrometer", CX, CY - 34);

      ctx.fillStyle = "#b8b0d8";
      ctx.font = '600 16px system-ui, -apple-system, sans-serif';
      ctx.fillText("Align the dial · Pulse to harvest grain pods", CX, CY + 10);

      ctx.fillStyle = "#f5b942";
      ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("[ TAP CANVAS OR PRESS START ]", CX, CY + 54);
    } else if (mode === "paused") {
      ctx.fillStyle = "#ffffff";
      ctx.font = '700 36px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("PAUSED", CX, CY - 14);
      ctx.fillStyle = "#b8b0d8";
      ctx.font = '600 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("Press Space or Resume to continue", CX, CY + 24);
    } else if (mode === "gameover") {
      const acc = attempts > 0 ? Math.round((hits / attempts) * 100) : 0;
      ctx.fillStyle = "#ff6b81";
      ctx.font = '700 34px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("CALIBRATION LOST", CX, CY - 58);

      ctx.fillStyle = "#ffffff";
      ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(`SCORE ${score}   ·   BEST ${bestScore}`, CX, CY - 12);

      ctx.fillStyle = "#b8b0d8";
      ctx.font = '600 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(`ACCURACY ${acc}%   ·   MAX COMBO ${maxCombo}x   ·   WAVE ${wave}`, CX, CY + 24);

      ctx.fillStyle = "#f5b942";
      ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText("[ TAP CANVAS OR PRESS RESTART ]", CX, CY + 66);
    }
  }

  function render() {
    ctx.save();
    if (shake > 0) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }
    drawBackground();
    drawMicrometer();
    drawPods();
    drawParticlesAndPopups();
    drawDialPanels();
    drawHUD();
    drawOverlay();
    ctx.restore();
  }

  // --- Main Loop ---
  let lastTs = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  updateStartLabel();
  requestAnimationFrame(frame);
})();

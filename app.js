(() => {
  const data = window.PORTRAIT_DATA;
  if (!data) return;

  const canvas = document.getElementById("portrait-canvas");
  const ctx = canvas.getContext("2d");
  const statusEl = document.getElementById("decode-status");
  const replayBtn = document.getElementById("replay-btn");
  const modeWarmBtn = document.getElementById("mode-warm");
  const modePureBtn = document.getElementById("mode-pure");
  const downloadBtn = document.getElementById("download-btn");

  const { cols, rows, lum, bits } = data;
  const totalCells = cols * rows;

  // Parse hex luminance (0..15) -> 0..1
  const lumNorm = new Float32Array(totalCells);
  for (let y = 0; y < rows; y++) {
    const row = lum[y];
    for (let x = 0; x < cols; x++) {
      lumNorm[y * cols + x] = parseInt(row[x], 16) / 15;
    }
  }

  // Compute Floyd-Steinberg 1-bit dithered mask for Pure 0/1 mode
  const ditherMask = new Uint8Array(totalCells);
  {
    const buf = new Float32Array(lumNorm);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const oldVal = buf[i];
        const newVal = oldVal >= 0.48 ? 1 : 0;
        ditherMask[i] = newVal;
        const err = oldVal - newVal;
        if (x + 1 < cols) buf[i + 1] += err * (7 / 16);
        if (y + 1 < rows) {
          if (x > 0) buf[i + cols - 1] += err * (3 / 16);
          buf[i + cols] += err * (5 / 16);
          if (x + 1 < cols) buf[i + cols + 1] += err * (1 / 16);
        }
      }
    }
  }

  // Per-cell decode delay (center-top locks slightly earlier for dramatic reveal)
  const lockAt = new Float32Array(totalCells);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const dx = (x / cols - 0.5) * 1.1;
      const dy = (y / rows - 0.42) * 1.1;
      const dist = Math.hypot(dx, dy);
      lockAt[y * cols + x] = Math.min(1, dist * 0.65 + (y / rows) * 0.25 + Math.random() * 0.22);
    }
  }

  let mode = "warm"; // "warm" | "pure"
  let decodeStart = performance.now();
  const DECODE_DURATION = 2200; // ms
  let pointer = { x: -999, y: -999, active: false };

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(300, Math.round(rect.width * dpr));
    canvas.height = Math.max(420, Math.round(rect.height * dpr));
  }

  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);

  function updatePointer(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * cols;
    pointer.y = ((clientY - rect.top) / rect.height) * rows;
    pointer.active = true;
  }

  canvas.addEventListener("mousemove", (e) => updatePointer(e.clientX, e.clientY));
  canvas.addEventListener("mouseleave", () => {
    pointer.active = false;
  });
  canvas.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches[0]) updatePointer(e.touches[0].clientX, e.touches[0].clientY);
    },
    { passive: true }
  );
  canvas.addEventListener("touchend", () => {
    pointer.active = false;
  });

  function renderPortrait(now) {
    const w = canvas.width;
    const h = canvas.height;
    const cellW = w / cols;
    const cellH = h / rows;

    ctx.fillStyle = "#080609";
    ctx.fillRect(0, 0, w, h);

    const fontSize = Math.max(6, Math.floor(cellH * 0.92));
    ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const elapsed = now - decodeStart;
    const progress = Math.min(1, elapsed / DECODE_DURATION);

    if (progress >= 1 && statusEl.style.opacity !== "0") {
      statusEl.textContent = `Decoded — ${totalCells.toLocaleString()} bits`;
      setTimeout(() => {
        statusEl.style.opacity = "0";
      }, 1400);
    }

    for (let y = 0; y < rows; y++) {
      const bitRow = bits[y];
      const py = (y + 0.5) * cellH;
      for (let x = 0; x < cols; x++) {
        const idx = y * cols + x;
        const locked = progress >= lockAt[idx];
        const l = lumNorm[idx];

        let ch = bitRow[x];
        if (!locked) {
          // Scramble bit while decoding
          if (progress < lockAt[idx] * 0.35) continue;
          ch = ((Math.floor(now / 70) + idx) & 1) ? "1" : "0";
        }

        // Pointer proximity shimmer
        let boost = 0;
        if (pointer.active) {
          const dist = Math.hypot(x - pointer.x, y - pointer.y);
          if (dist < 11) {
            boost = (1 - dist / 11) * 0.45;
            if (dist < 4 && ((Math.floor(now / 90) + idx) % 5 === 0)) {
              ch = ch === "1" ? "0" : "1";
            }
          }
        }

        if (mode === "pure") {
          const on = ditherMask[idx] === 1;
          if (!locked) {
            ctx.fillStyle = "rgba(244, 184, 193, 0.35)";
          } else if (on) {
            const alpha = Math.min(1, 0.85 + boost);
            ctx.fillStyle = `rgba(247, 237, 226, ${alpha})`;
          } else {
            const alpha = Math.min(0.65, 0.14 + boost * 0.6);
            ctx.fillStyle = `rgba(217, 124, 140, ${alpha})`;
          }
        } else {
          if (!locked) {
            ctx.fillStyle = `rgba(244, 184, 193, ${0.25 + l * 0.4})`;
          } else {
            // Warm champagne highlights, rose-gold midtones, deep plum shadows
            const v = Math.min(1, l + boost);
            const r = Math.round(140 + v * 112);
            const g = Math.round(78 + v * 156);
            const b = Math.round(92 + v * 130);
            const alpha = 0.22 + v * 0.78;
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
          }
        }

        ctx.fillText(ch, (x + 0.5) * cellW, py);
      }
    }

    requestAnimationFrame(renderPortrait);
  }

  requestAnimationFrame(renderPortrait);

  function triggerReplay() {
    decodeStart = performance.now();
    statusEl.textContent = "Decoding 0s & 1s...";
    statusEl.style.opacity = "1";
  }

  replayBtn.addEventListener("click", triggerReplay);

  modeWarmBtn.addEventListener("click", () => {
    mode = "warm";
    modeWarmBtn.classList.add("active");
    modePureBtn.classList.remove("active");
  });

  modePureBtn.addEventListener("click", () => {
    mode = "pure";
    modePureBtn.classList.add("active");
    modeWarmBtn.classList.remove("active");
  });

  downloadBtn.addEventListener("click", () => {
    const link = document.createElement("a");
    link.download = "you-in-bits.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
  });

  // --- CONFESSION CARDS ---
  const cards = document.querySelectorAll(".confession-card");
  const counterEl = document.getElementById("ack-counter");

  function updateCounter() {
    const opened = document.querySelectorAll(".confession-card.revealed").length;
    counterEl.textContent = `${opened} of ${cards.length} opened`;
  }

  cards.forEach((card) => {
    const toggle = () => {
      const isRevealed = card.classList.toggle("revealed");
      card.setAttribute("aria-expanded", String(isRevealed));
      updateCounter();
    };
    card.addEventListener("click", toggle);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });
  });

  // --- RESPONSE SECTION ---
  const respBtns = document.querySelectorAll(".response-btn");
  const feedbackBox = document.getElementById("response-feedback");
  const feedbackMsg = document.getElementById("feedback-message");
  const customNote = document.getElementById("custom-note");
  const sendBtn = document.getElementById("send-reply-btn");
  const copyBtn = document.getElementById("copy-reply-btn");
  const copyStatus = document.getElementById("copy-status");
  let selectedChoice = "";

  async function submitReply(choice, note) {
    try {
      const res = await fetch("/api/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          choice,
          note: note || "",
          timestamp: new Date().toISOString(),
        }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  respBtns.forEach((btn) => {
    btn.addEventListener("click", async () => {
      respBtns.forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
      selectedChoice = btn.dataset.choice;
      feedbackBox.hidden = false;

      if (selectedChoice === "talk") {
        feedbackMsg.textContent =
          "Thank you for giving me a chance to talk. Whenever you're ready, I'm listening.";
      } else {
        feedbackMsg.textContent =
          "Thank you for even reading this. Take all the space you need — I'm not going anywhere.";
      }
      copyStatus.textContent = "";

      // Record her selection immediately even if she doesn't write a note
      const ok = await submitReply(selectedChoice, "");
      if (ok) {
        copyStatus.textContent = "Your choice was sent to him.";
      }
    });
  });

  sendBtn.addEventListener("click", async () => {
    if (!selectedChoice) return;
    const note = customNote.value.trim();
    sendBtn.disabled = true;
    sendBtn.textContent = "Sending...";
    const ok = await submitReply(selectedChoice, note);
    sendBtn.disabled = false;
    sendBtn.textContent = ok ? "Sent ✓" : "Send response";
    copyStatus.textContent = ok
      ? "Sent! He will see your response."
      : "Could not reach server — tap 'Copy message' to send directly.";
  });

  copyBtn.addEventListener("click", async () => {
    const base =
      selectedChoice === "talk"
        ? "I read what you sent. I'm ready to talk."
        : "I read what you sent. I need a little more time right now.";
    const note = customNote.value.trim();
    const fullText = note ? `${base}\n\n${note}` : base;

    try {
      await navigator.clipboard.writeText(fullText);
      copyStatus.textContent = "Copied! You can paste and send it whenever you want.";
    } catch {
      copyStatus.textContent = "Couldn't auto-copy — you can select your message above.";
    }
  });

  // --- SUBTLE AMBIENT PARTICLES ---
  const bgCanvas = document.getElementById("ambient-bg");
  const bgCtx = bgCanvas.getContext("2d");
  const particles = Array.from({ length: 38 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 0.8 + Math.random() * 1.8,
    vy: 0.00018 + Math.random() * 0.00035,
    a: 0.08 + Math.random() * 0.22,
  }));

  function resizeBg() {
    bgCanvas.width = window.innerWidth;
    bgCanvas.height = window.innerHeight;
  }
  resizeBg();
  window.addEventListener("resize", resizeBg);

  function renderBg() {
    bgCtx.clearRect(0, 0, bgCanvas.width, bgCanvas.height);
    for (const p of particles) {
      p.y -= p.vy;
      if (p.y < -0.02) {
        p.y = 1.02;
        p.x = Math.random();
      }
      bgCtx.beginPath();
      bgCtx.arc(p.x * bgCanvas.width, p.y * bgCanvas.height, p.r, 0, Math.PI * 2);
      bgCtx.fillStyle = `rgba(244, 184, 193, ${p.a})`;
      bgCtx.fill();
    }
    requestAnimationFrame(renderBg);
  }
  requestAnimationFrame(renderBg);
})();

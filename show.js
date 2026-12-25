(() => {
  const $ = id => document.getElementById(id), C = window.CHRISTMAS || {}, stage = $("stage"), line = $("line");
  // The scenes, in order, and the film files each one is made of. The ones marked 1 keep moving while the story waits for you.
  const FILMS = [["bell", ["1-bell-waits"], 1], ["ring", ["2a-the-bell-rings", "2b-over-the-earth"]], ["hold", ["3-santa-waits"], 1], ["fly", ["4a-santa-flies", "4b-over-the-town", "4c-the-star"]], ["gift", ["5-gift-waits"], 1], ["open", ["6-gift-opens"]], ["end", ["7-ever-after"], 1]];
  const NEXT = { ring: "hold", fly: "gift", open: "end" };
  // Seconds into each film: [from, to, words]
  const WORDS = {
    ring: [[6.0, 8.5, C.afterBell], [9.2, 12.6, C.overEarth], [13.6, 16.1, C.inTheNorth]],
    fly: [[5.0, 9.4, C.flight], [10.8, 15.6, C.windows], [19.5, 22.9, C.arrival], [27.1, 29.1, C.star]],
  };
  const STRIKE = 5.19, WISH = 2.7;                          // the bell sounds; the wish appears
  const AT = { bell: [.697, .575, .17], gift: [.49, .64, .24], light: [.325, .505] };   // where things are in the picture (0-1)
  const FLY_LOOP = [46.54, 86.54];                          // the part of the second tune that repeats
  const HOLD = 1900;                                        // how long to hold, in milliseconds

  $("title").textContent = C.title || ""; $("wish").textContent = C.wish || ""; $("from").textContent = C.from ? "– " + C.from : "";
  const to = new URLSearchParams(location.search).get("to");      // add ?to=Name to greet someone
  $("to").textContent = to ? "Dear " + to.slice(0, 40) + "," : "";
  const tag = (id, t) => { $(id).querySelector(".tag").textContent = t || ""; };
  tag("bell", C.bellButton); tag("hold", C.holdButton); tag("gift", C.giftButton);

  // Films are fetched whole, one after another in story order, so nothing stutters halfway. READY[k] settles when scene k can play.
  const V = {}, READY = {}; let part = 0, line_ = Promise.resolve();
  for (const [k, files, loop] of FILMS) {
    V[k] = files.map((f, i) => {
      const v = document.createElement("video"); Object.assign(v, { muted: true, playsInline: true, loop: !!loop, preload: "auto", tabIndex: -1 });
      if (k === "bell") v.poster = "first.jpg";
      $("films").append(v); return v;
    });
    READY[k] = line_ = line_.then(() => Promise.all(files.map(async (f, i) => {
      const url = `${f}.mp4`, v = V[k][i];
      try { const res = await fetch(url); if (!res.ok) throw 0; v.src = URL.createObjectURL(await res.blob()); } catch { v.src = url; }
      await new Promise(ok => { if (v.readyState >= 2) return ok(); v.addEventListener("loadeddata", ok, { once: true }); v.addEventListener("error", ok, { once: true }); setTimeout(ok, 20000); });
    })));
  }
  const now_ = () => V[state][Math.min(part, V[state].length - 1)], clock = () => V[state].slice(0, part).reduce((a, v) => a + (v.duration || 0), 0) + now_().currentTime;

  const LOOPS = new Set(FILMS.filter(f => f[2]).map(f => f[0]));
  let state = "bell", busy = false, turn = 0, sound = true, said = "";
  const say = t => { if (t === said) return; said = t; if (t) { line.textContent = t; line.classList.add("on"); } else line.classList.remove("on"); };

  // ---- sound
  let ctx, out, tunes = {}, done = {}; const playing = new Set();
  const files = {}, grab = n => files[n] = files[n] || fetch(`${n}.mp3`).then(r => r.arrayBuffer()).catch(() => null);
  ["bell", "music-a", "music-b", "charge", "gift"].forEach(grab);
  const ready = {}, decode = n => ready[n] = ready[n] || grab(n).then(d => d && ctx.decodeAudioData(d.slice(0))).then(b => ready[n + "!"] = b).catch(() => null);
  function wake() {
    if (ctx) return ctx.resume();
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); out = ctx.createGain(); out.gain.value = sound ? 1 : 0; out.connect(ctx.destination); ctx.resume(); ["bell", "music-a", "music-b", "charge", "gift"].forEach(decode); } catch {}
  }
  function start(n, vol, o = {}) {
    const b = ready[n + "!"]; if (!ctx || !b) return null;
    const s = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime; s.buffer = b;
    if (o.loop) { s.loop = true; if (o.loop.length) [s.loopStart, s.loopEnd] = o.loop; }
    g.gain.setValueAtTime(o.fade ? 0 : vol, t); o.fade && g.gain.linearRampToValueAtTime(vol, t + o.fade);
    s.connect(g).connect(out); s.start(t, Math.max(0, o.from || 0)); const x = { s, g }; playing.add(x); s.onended = () => playing.delete(x); return x;
  }
  function stop(x, sec) { if (!x || !ctx) return; const t = ctx.currentTime; x.g.gain.cancelScheduledValues(t); x.g.gain.setValueAtTime(x.g.gain.value, t); x.g.gain.linearRampToValueAtTime(0, t + sec); x.s.stop(t + sec + .05); }
  // every tune that is started is remembered here, so nothing can be left playing behind
  function hush() { for (const x of playing) stop(x, 1); playing.clear(); tunes = {}; }
  function swell(x, vol, sec) { if (!x) return; const t = ctx.currentTime; x.g.gain.cancelScheduledValues(t); x.g.gain.setValueAtTime(x.g.gain.value, t); x.g.gain.linearRampToValueAtTime(vol, t + sec); }

  // ---- moving from one film to the next
  // A waiting scene is a loop. Before leaving it, let the loop run to its end (a little faster if it has far to go),
  // because the next film begins with exactly the picture that follows. So the change can be a clean cut: no fading, nothing doubled.
  const painted = v => new Promise(r => v.requestVideoFrameCallback ? v.requestVideoFrameCallback(() => r()) : setTimeout(r, 60));
  async function finish(next) {
    const v = now_(); stage.dataset.busy = 1; busy = true; await READY[next];
    return new Promise(done => {
      const left = v.duration - v.currentTime; v.loop = false; v.playbackRate = Math.min(2.4, Math.max(1, left / 1.5));
      const end = () => { clearTimeout(late); v.removeEventListener("ended", end); done(); }, late = setTimeout(end, 4500);
      v.addEventListener("ended", end); if (v.ended || !(left > .02)) end();
    });
  }
  async function show(v, me) {      // start a film and wait until its first picture is really there
    v.playbackRate = 1; v.currentTime = 0; const first = painted(v);
    try { await v.play(); await Promise.race([first, new Promise(r => setTimeout(r, 400))]); } catch { if (me !== turn) return false; }
    if (me !== turn) { v.pause(); return false; } return true;
  }
  const all = () => Object.values(V).flat();
  function swap(v, cut) { $("films").classList.toggle("cut", !!cut); for (const o of all()) o.classList.toggle("on", o === v); setTimeout(() => { for (const o of all()) if (o !== now_()) o.pause(); }, cut ? 50 : 800); }
  async function go(k, cut) {
    const me = ++turn; await READY[k]; if (me !== turn) return; const v = V[k][0]; v.loop = LOOPS.has(k); if (!await show(v, me)) return;
    if (k === "bell") stop(done.bell, .5);
    done = {}; state = stage.dataset.state = k; part = 0; busy = false; delete stage.dataset.busy; swap(v, cut);
    if (k === "bell") say(C.opening); else if (k === "gift") say(C.gift); else say("");
    $("card").classList.toggle("on", k === "end");
    if (k === "gift") swell(tunes.b, .5, 2);
    if (k === "fly") { stop(hum, .5); hum = null; }
    if (k === "open") { start("gift", .8); swell(tunes.b, .62, 1.5); }
    if (k === "hold") { charge = 0; tag("hold", C.holdButton); }
  }
  const CUTS = new Set(["hold", "end"]);
  for (const k in NEXT) V[k].forEach((v, i) => v.addEventListener("ended", async () => {
    if (state !== k || part !== i) return;
    if (i === V[k].length - 1) return go(NEXT[k], CUTS.has(NEXT[k]));
    const n = V[k][i + 1], me = turn; if (await show(n, me)) { part = i + 1; swap(n, true); }
  }));

  function tick() {
    requestAnimationFrame(tick); const t = clock();
    if (WORDS[state]) say((WORDS[state].find(w => t >= w[0] && t < w[1]) || [])[2] || "");
    if (state === "ring" && t >= STRIKE && t < STRIKE + 1.5 && !done.bell) { done.bell = start("bell", .75, { from: t - STRIKE }); if (done.bell) tunes.a = start("music-a", .62, { loop: true, from: t - STRIKE }); }
    if (state === "fly" && !done.music && ready["music-b!"]) { done.music = 1; tunes.b = start("music-b", .85, { from: t, loop: FLY_LOOP }); stop(tunes.a, 1.4); tunes.a = null; }
    if (state === "open" && t > WISH) $("card").classList.add("on");
    sparks();
  }

  // ---- hold the button, let go
  let charge = 0, held = false, last = 0, hum;
  const press = e => { if (state !== "hold" || held || busy) return; if (e.type === "keydown") { if (e.repeat || !(e.key === " " || e.key === "Enter")) return; e.preventDefault(); } else { try { $("hold").setPointerCapture(e.pointerId); } catch {} } wake(); held = true; last = performance.now(); hum = start("charge", .8, { from: charge * 2, fade: .1 }); };
  const release = e => { if (!held || (e.type === "keyup" && !(e.key === " " || e.key === "Enter"))) return; held = false; if (charge >= 1 && state === "hold") { burst(AT.light, 90); finish("fly").then(() => go("fly", 1)); } else { stop(hum, .4); hum = null; if (state === "hold") tag("hold", C.holdMore); } };
  $("hold").addEventListener("pointerdown", press); $("hold").addEventListener("keydown", press);
  for (const e of ["pointerup", "pointercancel"]) $("hold").addEventListener(e, release);
  $("hold").addEventListener("keyup", release); $("hold").addEventListener("blur", e => held && release(e)); $("hold").addEventListener("contextmenu", e => e.preventDefault());

  const cv = $("sparks"), cx = cv.getContext("2d"); let P = [], Q = [], glow = 0;
  // a puff of golden sparkles the moment something is touched
  function burst(at, n) { const [x, y] = place(at), h = innerHeight; for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = (.04 + .22 * Math.random() ** 1.6) * h; Q.push({ x: x + Math.cos(a) * h * .02, y: y + Math.sin(a) * h * .02, vx: Math.cos(a) * v, vy: Math.sin(a) * v - .03 * h, t: 0, d: 900 + Math.random() * 1100, z: (.7 + Math.random() * 1.9) * h / 900, f: Math.random() * 6.3 }); } }
  function sparks() {
    const now = performance.now(), dt = Math.min(50, now - last); last = now;
    if (state === "hold") { if (!busy) charge = Math.min(1, Math.max(0, charge + (held ? dt / HOLD : -dt / 900))); if (held) tag("hold", charge >= 1 ? C.letGo : C.holdButton); $("hold").style.setProperty("--c", charge.toFixed(3)); }
    const live = state === "hold"; glow += ((live ? charge : 0) - glow) * Math.min(1, dt / (live ? 120 : 260));
    if (!P.length && !Q.length && glow < .004) { if (cv.dirty) { cx.clearRect(0, 0, cv.width, cv.height); cv.dirty = 0; } return; }
    const w = innerWidth, h = innerHeight; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    cx.clearRect(0, 0, w, h); cv.dirty = 1; cx.globalCompositeOperation = "lighter"; const [x, y, s] = place(AT.light);
    if (held && state === "hold") for (let i = 0; i < 1 + charge * 4; i++) { const a = Math.random() * 6.283, r = (.16 + .30 * Math.random()) * h; P.push({ a, r, r0: r, v: .5 + Math.random() * .7, z: (.8 + Math.random() * 2.2) * h / 900 }); }
    P = P.filter(p => { p.r -= p.r0 * p.v * dt / 900; p.a += dt * .0016 * (1.6 - p.r / p.r0); if (p.r < 4) return false; const k = 1 - p.r / p.r0, X = x + Math.cos(p.a) * p.r, Y = y + Math.sin(p.a) * p.r * .62; cx.fillStyle = `rgba(255,${190 + 50 * k | 0},${90 + 90 * k | 0},${Math.min(1, k * 2.2) * .9})`; cx.beginPath(); cx.arc(X, Y, p.z * (.5 + .8 * k), 0, 7); cx.fill(); return true; });
    Q = Q.filter(p => { p.t += dt; const u = p.t / p.d; if (u >= 1) return false; const e = Math.exp(-dt / 700); p.vx *= e; p.vy = p.vy * e + .00006 * h * dt; p.x += p.vx * dt / 1000; p.y += p.vy * dt / 1000; const b = Math.sin(Math.PI * Math.min(1, u * 1.15 + .12)) * (.65 + .35 * Math.sin(p.t / 60 + p.f)), g = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.z * 4.5); g.addColorStop(0, `rgba(255,240,200,${b})`); g.addColorStop(.25, `rgba(255,205,120,${b * .7})`); g.addColorStop(1, "rgba(255,170,70,0)"); cx.fillStyle = g; cx.fillRect(p.x - p.z * 4.5, p.y - p.z * 4.5, p.z * 9, p.z * 9); return true; });
    if (glow > .004) { const R = h * (.03 + .40 * glow) * (1 + .03 * Math.sin(now / 90)), g = cx.createRadialGradient(x, y, 0, x, y, R); g.addColorStop(0, `rgba(255,236,190,${.85 * glow})`); g.addColorStop(.18, `rgba(255,200,110,${.45 * glow})`); g.addColorStop(1, "rgba(255,160,60,0)"); cx.fillStyle = g; cx.fillRect(x - R, y - R, 2 * R, 2 * R); }
    cx.globalCompositeOperation = "source-over";
  }

  // ---- keep the buttons on top of the things in the picture, whatever the window's shape
  function place([x, y, r = 0]) { const s = Math.max(innerWidth / 16, innerHeight / 9); return [innerWidth / 2 + (x - .5) * 16 * s, innerHeight / 2 + (y - .5) * 9 * s, r * 16 * s]; }
  function layout() { for (const k of ["bell", "gift"]) { const [x, y, d] = place(AT[k]), b = $(k); b.style.width = b.style.height = Math.max(110, d) + "px"; b.style.left = Math.min(innerWidth - 80, Math.max(80, x)) + "px"; b.style.top = Math.min(innerHeight - d / 2 - 60, y) + "px"; } }
  addEventListener("resize", layout); layout();

  $("bell").addEventListener("click", () => { if (state !== "bell" || busy) return; wake(); say(""); burst(AT.bell, 80); finish("ring").then(() => go("ring", 1)); });
  $("gift").addEventListener("click", () => { if (state !== "gift" || busy) return; wake(); say(""); burst(AT.gift, 110); finish("open").then(() => go("open", 1)); });
  $("again").addEventListener("click", () => { if (state !== "end") return; hush(); go("bell"); });
  $("sound").addEventListener("click", () => { sound = !sound; if (ctx) out.gain.linearRampToValueAtTime(sound ? 1 : 0, ctx.currentTime + .3); $("sound").textContent = sound ? "Mute" : "Unmute"; });
  document.addEventListener("visibilitychange", () => { const v = now_(); if (document.hidden) { held = false; ctx && ctx.suspend(); v && v.pause(); } else { ctx && ctx.resume(); v && !v.ended && v.play().catch(() => {}); } });

  V.bell[0].classList.add("on"); go("bell"); setTimeout(() => state === "bell" && say(C.opening), 60); tick();
})();

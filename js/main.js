(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const GROUND = H - 70;
  const FLOOR_H = 40;
  const GRAV = 2400;

  const keys = {};
  let audioCtx = null;

  function audioInit() {
    if (!audioCtx) {
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      } catch (e) {
        audioCtx = null;
      }
    }
  }

  function sfx(f0, f1, dur, type, vol) {
    if (!audioCtx) return;
    try {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(f0, audioCtx.currentTime);
      o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), audioCtx.currentTime + dur);
      g.gain.setValueAtTime(vol || 0.08, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start();
      o.stop(audioCtx.currentTime + dur);
    } catch (e) {
      audioCtx = null;
    }
  }

  const SFX = {
    punch: () => sfx(180, 60, 0.08, 'square', 0.1),
    crack: () => sfx(120, 40, 0.2, 'sawtooth', 0.12),
    boom: () => sfx(140, 30, 0.4, 'triangle', 0.2),
    eat: () => sfx(400, 700, 0.12, 'square', 0.1),
    hurt: () => sfx(300, 90, 0.25, 'sawtooth', 0.12),
    shoot: () => sfx(700, 350, 0.06, 'square', 0.04),
    climb: () => sfx(220, 330, 0.08, 'triangle', 0.06),
    fall: () => sfx(90, 40, 0.25, 'sawtooth', 0.12),
    jump: () => sfx(200, 520, 0.15, 'triangle', 0.08),
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rand(a, b) { return a + Math.random() * (b - a); }

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  let state = 'menu';
  let paused = false;
  let level = 1, score = 0, lives = 3, best = 0;
  let monster = null;
  let buildings = [], enemies = [], civs = [], shots = [], parts = [], texts = [], rubble = [];
  let camX = 0, WORLD_W = 2000, spawnT = 3, time = 0, clearT = 0;
  let shakeT = 0, shakeMag = 0, flashT = 0;
  let stars = [], sky1 = [], sky2 = [];

  const PALETTE = [
    ['#a2543e', '#7d3c2c'],
    ['#4f6d8f', '#3a506b'],
    ['#6b7d4f', '#4f5d3a'],
    ['#8f7f4f', '#6b5e3a'],
    ['#7d5a8f', '#5c436b'],
  ];

  function makeBuilding(x, nFloors) {
    const pal = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    const b = { x, w: 112, floors: [], state: 'idle', colT: 0, shake: 0, col: pal[0], colDark: pal[1] };
    for (let i = 0; i < nFloors; i++) {
      b.floors.push({ hp: 100, win: [Math.random() < 0.6, Math.random() < 0.6, Math.random() < 0.6] });
    }
    return b;
  }

  function makeCiv(x) {
    return {
      x, y: GROUND, dir: Math.random() < 0.5 ? -1 : 1,
      v: rand(20, 70), panicT: rand(0.5, 2),
      col: 'hsl(' + Math.floor(Math.random() * 360) + ',60%,55%)',
    };
  }

  function resetMonster(x) {
    monster = {
      x, y: GROUND, vx: 0, vy: 0, w: 64, h: 76, dir: 1,
      onGround: true, climbing: null, floorIndex: 0, climbCd: 0,
      hp: 100, maxhp: 100, inv: 0, punch: 0, punchCd: 0, fallFrom: GROUND, chew: 0, upper: false,
    };
  }

  function genScenery() {
    const r = rng(level * 7919 + 13);
    stars = [];
    for (let i = 0; i < 90; i++) {
      stars.push({ x: r() * W, y: r() * (GROUND - 150), s: r() * 1.6 + 0.4, tw: r() * 6 });
    }
    sky1 = [];
    let x = -50;
    while (x < WORLD_W * 0.65 + W) {
      const bw = 40 + r() * 70, bh = 60 + r() * 140;
      sky1.push({ x, w: bw, h: bh });
      x += bw + r() * 30;
    }
    sky2 = [];
    x = -80;
    while (x < WORLD_W * 0.7 + W) {
      const bw = 50 + r() * 90, bh = 100 + r() * 200;
      sky2.push({ x, w: bw, h: bh });
      x += bw + r() * 40;
    }
  }

  function startLevel(n) {
    buildings = []; enemies = []; civs = []; shots = []; parts = []; texts = []; rubble = [];
    const count = Math.min(4 + n, 9);
    let x = 220;
    for (let i = 0; i < count; i++) {
      const fl = Math.min(5 + Math.floor(Math.random() * 3) + Math.floor(n / 2), 9);
      buildings.push(makeBuilding(x, fl));
      x += 230 + rand(0, 130);
    }
    WORLD_W = x + 260;
    for (let i = 0; i < 4 + n; i++) {
      civs.push(makeCiv(rand(140, WORLD_W - 140)));
    }
    if (n >= 2) {
      enemies.push({ type: 'heli', x: WORLD_W / 2, y: 200, w: 64, h: 30, hp: 1, dir: 1, cd: 2, bob: 0, score: 800 });
    }
    resetMonster(120);
    camX = 0;
    spawnT = 3;
    genScenery();
  }

  function shake(t, mag) {
    shakeT = Math.max(shakeT, t);
    shakeMag = mag;
  }

  function addText(x, y, s, col) {
    texts.push({ x, y, s, col, t: 1 });
  }

  function debris(x, y, n, col) {
    for (let i = 0; i < n; i++) {
      parts.push({ x, y, vx: rand(-130, 130), vy: rand(-240, -40), t: rand(0.4, 0.9), col, size: rand(2, 5) });
    }
  }

  function boom(x, y, col) {
    for (let i = 0; i < 18; i++) {
      parts.push({ x, y, vx: rand(-220, 220), vy: rand(-300, 60), t: rand(0.4, 1), col: i % 3 ? col : '#ff5e5e', size: rand(2, 6) });
    }
    shake(0.25, 4);
    SFX.boom();
  }

  function tryClimb() {
    const m = monster;
    if (m.climbCd > 0) return false;
    const cx = m.x + m.w / 2;
    for (const b of buildings) {
      if (b.state !== 'idle' || b.floors.length === 0) continue;
      if (cx > b.x - 36 && cx < b.x + b.w + 36) {
        m.climbing = b;
        m.floorIndex = 0;
        m.vx = 0;
        m.vy = 0;
        m.climbCd = 0.25;
        SFX.climb();
        return true;
      }
    }
    return false;
  }

  function detachClimb(push) {
    const m = monster;
    m.climbing = null;
    m.onGround = false;
    m.vy = push ? -60 : 0;
    m.vx = push ? m.dir * 160 : 0;
    m.fallFrom = m.y;
    m.climbCd = 0.35;
  }

  function buildingBeside() {
    const m = monster;
    for (const b of buildings) {
      if (b.state !== 'idle' || b.floors.length === 0) continue;
      const leftGap = b.x - (m.x + m.w);
      const rightGap = m.x - (b.x + b.w);
      if ((leftGap > -10 && leftGap < 48) || (rightGap > -10 && rightGap < 48)) return b;
    }
    return null;
  }

  function collapseBuilding(b) {
    if (b.state !== 'idle') return;
    b.state = 'collapsing';
    b.colT = 0.9;
    score += 1000;
    addText(b.x + b.w / 2, GROUND - b.floors.length * FLOOR_H - 24, 'ОБВАЛ! +1000', '#ff9e5e');
    for (let i = 0; i < b.floors.length * 2; i++) {
      debris(b.x + rand(0, b.w), GROUND - rand(0, b.floors.length * FLOOR_H), 1, b.col);
    }
    if (monster.climbing === b) detachClimb(false);
    SFX.boom();
    shake(0.5, 7);
  }

  function hitFloor(b, idx) {
    const f = b.floors[idx];
    if (!f || b.state !== 'idle') return;
    f.hp -= 50;
    b.shake = 0.15;
    debris(b.x + b.w / 2, GROUND - (idx + 1) * FLOOR_H + FLOOR_H / 2, 6, b.col);
    if (f.hp <= 0) {
      SFX.crack();
      b.floors.splice(idx, 1);
      score += 100;
      addText(b.x + b.w / 2, GROUND - (idx + 1) * FLOOR_H, '+100', '#ffd76e');
      const m = monster;
      if (m.climbing === b) {
        if (idx < m.floorIndex) m.floorIndex--;
        else if (idx === m.floorIndex) detachClimb(false);
      }
      if (idx === 0 || b.floors.length === 0) collapseBuilding(b);
    }
  }

  function damageMonster(d, silent) {
    const m = monster;
    if (m.inv > 0 && !silent) return;
    m.hp -= d;
    m.inv = Math.max(m.inv, 0.8);
    flashT = 0.12;
    addText(m.x + m.w / 2, m.y - m.h - 6, '-' + d, '#ff6b5e');
    if (!silent) SFX.hurt();
  }

  function fire(e, tx, ty, sp, dmg) {
    const ox = e.x;
    const oy = e.y - e.h * 0.8;
    const d = Math.hypot(tx - ox, ty - oy) || 1;
    shots.push({ x: ox, y: oy, vx: (tx - ox) / d * sp, vy: (ty - oy) / d * sp, dmg, t: 5 });
    SFX.shoot();
  }

  function doPunch() {
    const m = monster;
    SFX.punch();
    const upper = keys['ArrowUp'] || keys['KeyW'];
    m.upper = upper;
    const px = m.x + m.w / 2 + m.dir * (upper ? 20 : 42);
    const py = upper ? m.y - m.h - 30 : m.y - m.h * 0.6;
    const reachX = upper ? 52 : 58;
    const reachY = upper ? 95 : 62;

    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (Math.abs(px - e.x) < reachX && Math.abs(py - (e.y - e.h / 2)) < reachY) {
        e.hp--;
        e.flash = 0.15;
        e.x += m.dir * 16;
        if (e.hp <= 0) {
          boom(e.x, e.y - e.h / 2, '#ffb347');
          score += e.score;
          addText(e.x, e.y - e.h - 10, '+' + e.score, '#ffd76e');
          enemies.splice(i, 1);
        }
      }
    }

    if (m.climbing) {
      hitFloor(m.climbing, m.floorIndex);
    } else {
      const b = buildingBeside();
      if (b) hitFloor(b, 0);
    }
  }

  function trySpawn() {
    const ground = enemies.filter((e) => e.type !== 'heli').length;
    const helis = enemies.filter((e) => e.type === 'heli').length;
    const r = Math.random();
    if (r < 0.55 && ground < 2 + level) {
      let x = Math.random() < 0.5 ? camX - 70 : camX + W + 70;
      x = clamp(x, -80, WORLD_W + 80);
      if (Math.random() < 0.45) {
        enemies.push({ type: 'tank', x, y: GROUND, w: 72, h: 40, hp: 3, dir: 1, cd: rand(1, 2), score: 500 });
      } else {
        enemies.push({ type: 'soldier', x, y: GROUND, w: 16, h: 36, hp: 1, dir: 1, cd: rand(0.8, 1.6), score: 250 });
      }
    } else if (r >= 0.55 && helis < 1 + Math.floor(level / 2) && time > 6) {
      const x = Math.random() < 0.5 ? camX - 80 : camX + W + 80;
      enemies.push({ type: 'heli', x, y: rand(140, 260), w: 64, h: 30, hp: 1, dir: 1, cd: rand(1.2, 2), bob: rand(0, 6), score: 800 });
    }
  }

  function updateEnemies(dt) {
    const m = monster;
    const mcx = m.x + m.w / 2;
    const mcy = m.y - m.h / 2;
    for (const e of enemies) {
      e.flash = Math.max(0, (e.flash || 0) - dt);
      const dx = mcx - e.x;
      const dist = Math.abs(dx);
      e.dir = dx > 0 ? 1 : -1;
      if (e.type === 'tank') {
        if (dist > 330) e.x += e.dir * 65 * dt;
        else if (dist < 190) e.x -= e.dir * 45 * dt;
        e.cd -= dt;
        if (e.cd <= 0 && dist < 640) { e.cd = rand(1.6, 2.6); fire(e, mcx, mcy, 300, 10); }
      } else if (e.type === 'soldier') {
        if (dist > 280) e.x += e.dir * 115 * dt;
        else if (dist < 150) e.x -= e.dir * 80 * dt;
        e.cd -= dt;
        if (e.cd <= 0 && dist < 480) { e.cd = rand(1.1, 2); fire(e, mcx, mcy, 330, 5); }
      } else if (e.type === 'heli') {
        e.bob += dt * 3;
        const tx = mcx + Math.sin(time * 0.6) * 170;
        e.x += clamp(tx - e.x, -95 * dt, 95 * dt);
        const ty = clamp(mcy - 140 + Math.sin(e.bob) * 70, 60, GROUND - 130);
        e.y += clamp(ty - e.y, -70 * dt, 70 * dt);
        e.cd -= dt;
        if (e.cd <= 0) { e.cd = rand(1.6, 2.4); fire(e, mcx, mcy, 270, 8); }
      }
    }
  }

  function updateCivs(dt) {
    const m = monster;
    const mcx = m.x + m.w / 2;
    for (const c of civs) {
      const dx = c.x - mcx;
      if (Math.abs(dx) < 160) {
        c.dir = dx > 0 ? 1 : -1;
        c.x += c.dir * 150 * dt;
      } else {
        c.panicT -= dt;
        if (c.panicT <= 0) {
          c.panicT = rand(1, 3);
          c.dir = Math.random() < 0.5 ? -1 : 1;
          c.v = Math.random() < 0.3 ? 0 : rand(30, 80);
        }
        c.x += c.dir * c.v * dt;
      }
      c.x = clamp(c.x, 10, WORLD_W - 10);
    }
  }

  function updateShots(dt) {
    const m = monster;
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.t -= dt;
      let dead = s.t <= 0 || s.y > H + 40 || s.x < camX - 80 || s.x > camX + W + 80;
      if (!dead && m.inv <= 0 && s.x > m.x && s.x < m.x + m.w && s.y > m.y - m.h && s.y < m.y) {
        damageMonster(s.dmg);
        dead = true;
      }
      if (!dead) {
        for (const b of buildings) {
          const top = GROUND - b.floors.length * FLOOR_H;
          if (b.state === 'idle' && s.x > b.x && s.x < b.x + b.w && s.y > top && s.y < GROUND) {
            debris(s.x, s.y, 3, '#999');
            dead = true;
            break;
          }
        }
      }
      if (!dead && s.y >= GROUND) {
        debris(s.x, GROUND, 3, '#999');
        dead = true;
      }
      if (dead) shots.splice(i, 1);
    }
  }

  function updatePlay(dt) {
    const m = monster;
    m.punchCd = Math.max(0, m.punchCd - dt);
    m.inv = Math.max(0, m.inv - dt);
    m.climbCd = Math.max(0, m.climbCd - dt);
    if (m.punch > 0) m.punch -= dt;
    if (m.chew > 0) m.chew -= dt;

    const L = keys['ArrowLeft'] || keys['KeyA'];
    const R = keys['ArrowRight'] || keys['KeyD'];
    const U = keys['ArrowUp'] || keys['KeyW'];
    const D = keys['ArrowDown'] || keys['KeyS'];

    if (m.climbing) {
      const b = m.climbing;
      m.x = b.x + b.w / 2 - m.w / 2;
      m.vx = 0;
      if (U && m.climbCd <= 0 && m.floorIndex < b.floors.length - 1) {
        m.floorIndex++;
        m.climbCd = 0.16;
        SFX.climb();
      } else if (D && m.climbCd <= 0) {
        if (m.floorIndex > 0) {
          m.floorIndex--;
          m.climbCd = 0.16;
        } else {
          detachClimb(false);
        }
      }
      if (m.climbing && (L || R)) detachClimb(true);
      if (m.climbing) m.y = GROUND - (m.floorIndex + 1) * FLOOR_H;
    }

    if (!m.climbing) {
      if (m.onGround) {
        const chewSlow = m.chew > 0 ? 0.35 : 1;
        m.vx = ((R ? 200 : 0) - (L ? 200 : 0)) * chewSlow;
        if (R) m.dir = 1;
        if (L) m.dir = -1;
        if (U && m.climbCd <= 0) {
          if (!tryClimb()) {
            m.vy = -950;
            m.onGround = false;
            m.fallFrom = m.y;
            m.climbCd = 0.3;
            SFX.jump();
          }
        }
      }
      m.x += m.vx * dt;
      if (!m.onGround) {
        m.vy += GRAV * dt;
        m.y += m.vy * dt;
        if (m.y >= GROUND) {
          const fall = m.y - m.fallFrom;
          m.y = GROUND;
          m.vy = 0;
          m.onGround = true;
          if (fall > 3 * FLOOR_H) {
            damageMonster(Math.round((fall - 3 * FLOOR_H) / FLOOR_H * 6) + 5, true);
            SFX.fall();
            shake(0.25, 5);
          }
        }
      }
      m.x = clamp(m.x, 10, WORLD_W - m.w - 10);
    }

    if (m.chew <= 0 && m.y > GROUND - 100) {
      for (let i = civs.length - 1; i >= 0; i--) {
        const c = civs[i];
        if (c.x > m.x - 8 && c.x < m.x + m.w + 8) {
          civs.splice(i, 1);
          m.chew = 0.6;
          m.hp = Math.min(m.maxhp, m.hp + 15);
          score += 200;
          addText(c.x, GROUND - 50, 'ХРУМ! +200', '#8ef58e');
          SFX.eat();
        }
      }
    }

    if ((keys['Space'] || keys['KeyJ'] || keys['KeyX']) && m.punchCd <= 0) {
      m.punchCd = 0.38;
      m.punch = 0.22;
      doPunch();
    }

    for (let i = buildings.length - 1; i >= 0; i--) {
      const b = buildings[i];
      if (b.state === 'collapsing') {
        b.colT -= dt;
        if (b.colT <= 0) {
          rubble.push({ x: b.x, w: b.w, t: 9, col: b.colDark });
          buildings.splice(i, 1);
        }
      }
    }

    updateEnemies(dt);
    updateCivs(dt);
    updateShots(dt);

    spawnT -= dt;
    if (spawnT <= 0) {
      spawnT = 3.5;
      trySpawn();
    }

    const target = clamp(m.x + m.w / 2 - W * 0.45, 0, Math.max(0, WORLD_W - W));
    camX += (target - camX) * Math.min(1, dt * 6);

    if (m.hp <= 0) {
      lives--;
      if (lives < 0) {
        state = 'over';
        best = Math.max(best, score);
      } else {
        m.hp = m.maxhp;
        m.inv = 2.5;
        shots = [];
        addText(m.x + m.w / 2, m.y - m.h - 12, 'ЖИЗНЬ ПОТЕРЯНА', '#ff6b5e');
      }
    }

    if (buildings.length === 0) {
      state = 'clear';
      clearT = 3;
      score += 1000 * level;
    }
  }

  function updateFx(dt) {
    for (const p of parts) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += GRAV * 0.5 * dt;
      p.t -= dt;
    }
    parts = parts.filter((p) => p.t > 0);
    for (const t of texts) {
      t.y -= 30 * dt;
      t.t -= dt;
    }
    texts = texts.filter((t) => t.t > 0);
    for (const r of rubble) r.t -= dt;
    rubble = rubble.filter((r) => r.t > 0);
    for (const b of buildings) b.shake = Math.max(0, b.shake - dt);
    shakeT = Math.max(0, shakeT - dt);
    flashT = Math.max(0, flashT - dt);
  }

  function update(dt) {
    time += dt;
    if (state === 'play') updatePlay(dt);
    if (state === 'clear') {
      clearT -= dt;
      if (clearT <= 0) {
        level++;
        startLevel(level);
        state = 'play';
      }
    }
    updateFx(dt);
  }

  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawMonster() {
    const m = monster;
    const cx = m.x + m.w / 2;
    const walking = m.onGround && Math.abs(m.vx) > 10;
    const bob = walking ? Math.abs(Math.sin(time * 13)) * 4 : Math.sin(time * 2) * 1.5;
    const s = m.dir;
    const c1 = '#96602c', c2 = '#7a4a20', c3 = '#c98d4e';
    ctx.save();
    if (m.inv > 0 && Math.floor(time * 16) % 2 === 0) ctx.globalAlpha = 0.45;
    ctx.translate(cx, m.y);

    ctx.fillStyle = c2;
    const lg = walking ? Math.sin(time * 13) * 5 : 0;
    ctx.fillRect(-20 + lg, -30, 15, 30);
    ctx.fillRect(5 - lg, -30, 15, 30);
    ctx.fillRect(-24 + lg, -6, 20, 6);
    ctx.fillRect(4 - lg, -6, 20, 6);

    ctx.fillStyle = c1;
    rr(-24, -74 - bob, 48, 48, 14);
    ctx.fill();
    ctx.fillStyle = c3;
    rr(-12, -60 - bob, 22, 26, 8);
    ctx.fill();

    ctx.fillStyle = c2;
    ctx.fillRect(-s * 30 - 6, -66 - bob, 10, 30);

    ctx.fillStyle = c1;
    ctx.beginPath();
    ctx.arc(s * 8, -84 - bob, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(s * 8 - 15, -92 - bob, 5, 0, Math.PI * 2);
    ctx.arc(s * 8 + 15, -92 - bob, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = c3;
    ctx.beginPath();
    ctx.ellipse(s * 12, -80 - bob, 9, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    if (m.chew > 0) {
      ctx.fillStyle = '#5b2f16';
      ctx.beginPath();
      ctx.ellipse(s * 12, -78 - bob, 7, 3 + 3 * Math.abs(Math.sin(time * 24)), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(s * 4 - 4, -88 - bob, 4, 0, Math.PI * 2);
    ctx.arc(s * 4 + 6, -88 - bob, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(s * 5 - 3, -88 - bob, 2, 0, Math.PI * 2);
    ctx.arc(s * 5 + 7, -88 - bob, 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = c2;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-6, -96 - bob);
    ctx.lineTo(2, -93 - bob);
    ctx.moveTo(14, -93 - bob);
    ctx.lineTo(22, -96 - bob);
    ctx.stroke();

    const p = m.punch > 0 ? 1 - m.punch / 0.22 : 0;
    const ext = p * 34;
    ctx.strokeStyle = c1;
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    if (m.upper && m.punch > 0) {
      ctx.beginPath();
      ctx.moveTo(s * 12, -62 - bob);
      ctx.lineTo(s * (16 + ext * 0.4), -84 - bob - ext);
      ctx.stroke();
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(s * (18 + ext * 0.4), -88 - bob - ext, 9, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(s * 12, -62 - bob);
      ctx.lineTo(s * (28 + ext), -56 - bob + (1 - p) * 6);
      ctx.stroke();
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(s * (30 + ext), -56 - bob, 9, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawBuilding(b) {
    ctx.save();
    if (b.state === 'collapsing') {
      const p = 1 - b.colT / 0.9;
      ctx.globalAlpha = 1 - p;
      ctx.translate((Math.random() - 0.5) * 8, p * p * 60);
    } else if (b.shake > 0) {
      ctx.translate((Math.random() - 0.5) * 5, 0);
    }
    for (let i = 0; i < b.floors.length; i++) {
      const f = b.floors[i];
      const y = GROUND - (i + 1) * FLOOR_H;
      ctx.fillStyle = f.hp < 50 ? b.colDark : b.col;
      ctx.fillRect(b.x, y, b.w, FLOOR_H - 2);
      if (f.hp < 100) {
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(b.x + 10, y + 6);
        ctx.lineTo(b.x + b.w / 2, y + FLOOR_H / 2);
        ctx.lineTo(b.x + b.w - 14, y + FLOOR_H - 8);
        ctx.stroke();
      }
      if (f.win) {
        for (let k = 0; k < 3; k++) {
          if (!f.win[k]) continue;
          ctx.fillStyle = 'rgba(255,220,130,0.85)';
          ctx.fillRect(b.x + 14 + k * 32, y + 10, 14, 18);
          ctx.fillStyle = 'rgba(0,0,0,0.25)';
          ctx.fillRect(b.x + 20 + k * 32, y + 10, 2, 18);
        }
      }
    }
    if (b.floors.length) {
      ctx.fillStyle = b.colDark;
      ctx.fillRect(b.x - 4, GROUND - b.floors.length * FLOOR_H - 6, b.w + 8, 6);
    }
    ctx.restore();
  }

  function drawTank(e) {
    ctx.save();
    ctx.translate(e.x, e.y);
    if (e.dir < 0) ctx.scale(-1, 1);
    ctx.fillStyle = '#2b3138';
    ctx.fillRect(-34, -12, 68, 12);
    ctx.fillStyle = '#454e58';
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(-26 + i * 13, -6, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#5c6b5a';
    ctx.fillRect(-28, -26, 56, 15);
    ctx.fillStyle = '#4a574a';
    ctx.fillRect(-10, -32, 22, 8);
    ctx.strokeStyle = '#4a574a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, -28);
    ctx.lineTo(30, -28);
    ctx.stroke();
    if (e.flash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(-34, -32, 68, 32);
    }
    ctx.restore();
  }

  function drawHeli(e) {
    ctx.save();
    ctx.translate(e.x, e.y - 14);
    if (e.dir < 0) ctx.scale(-1, 1);
    ctx.fillStyle = '#3f5a3f';
    ctx.beginPath();
    ctx.ellipse(0, 0, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-38, -4, 24, 6);
    ctx.fillStyle = '#87ceeb';
    ctx.beginPath();
    ctx.arc(10, -3, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#233023';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const ra = time * 30;
    ctx.moveTo(Math.cos(ra) * 34, -16);
    ctx.lineTo(-Math.cos(ra) * 34, -16);
    ctx.stroke();
    ctx.fillStyle = '#233023';
    ctx.fillRect(-4, 10, 8, 4);
    if (e.flash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPerson(x, y, col, walking, panic) {
    ctx.save();
    ctx.translate(x, y);
    const lg = walking ? Math.sin(time * 16) * 3 : 0;
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-3, -12);
    ctx.lineTo(-3 + lg, 0);
    ctx.moveTo(3, -12);
    ctx.lineTo(3 - lg, 0);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(-5, -24, 10, 13);
    ctx.fillStyle = '#e8b98c';
    ctx.beginPath();
    ctx.arc(0, -29, 5, 0, Math.PI * 2);
    ctx.fill();
    if (panic) {
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-7, -36);
      ctx.lineTo(-2, -32);
      ctx.moveTo(7, -36);
      ctx.lineTo(2, -32);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSoldier(e) {
    ctx.save();
    ctx.translate(e.x, e.y);
    if (e.dir < 0) ctx.scale(-1, 1);
    ctx.strokeStyle = '#2b3a2b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-3, -12);
    ctx.lineTo(-4, 0);
    ctx.moveTo(3, -12);
    ctx.lineTo(4, 0);
    ctx.stroke();
    ctx.fillStyle = '#3f5a3f';
    ctx.fillRect(-5, -26, 10, 15);
    ctx.fillStyle = '#e8b98c';
    ctx.beginPath();
    ctx.arc(1, -31, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2b3a2b';
    ctx.fillRect(-2, -36, 8, 4);
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(14, -20);
    ctx.stroke();
    if (e.flash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(-6, -36, 22, 36);
    }
    ctx.restore();
  }

  function drawWorld() {
    ctx.fillStyle = '#20242e';
    ctx.fillRect(0, GROUND, WORLD_W, H - GROUND);
    ctx.fillStyle = '#3a4152';
    for (let x = 20; x < WORLD_W; x += 64) {
      ctx.fillRect(x, GROUND + 34, 34, 4);
    }
    ctx.fillStyle = '#14171f';
    ctx.fillRect(0, GROUND, WORLD_W, 4);

    for (const r of rubble) {
      ctx.globalAlpha = Math.min(1, r.t / 2);
      ctx.fillStyle = r.col;
      ctx.beginPath();
      ctx.ellipse(r.x + r.w / 2, GROUND, r.w * 0.62, 26, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    for (const b of buildings) drawBuilding(b);

    for (const c of civs) {
      drawPerson(c.x, c.y, c.col, true, Math.abs(c.x - (monster.x + monster.w / 2)) < 160);
    }
    for (const e of enemies) {
      if (e.type === 'tank') drawTank(e);
      else if (e.type === 'heli') drawHeli(e);
      else drawSoldier(e);
    }

    if (monster) drawMonster();

    for (const s of shots) {
      ctx.fillStyle = '#ff9e5e';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,158,94,0.35)';
      ctx.beginPath();
      ctx.arc(s.x - s.vx * 0.012, s.y - s.vy * 0.012, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const p of parts) {
      ctx.globalAlpha = Math.min(1, p.t * 2);
      ctx.fillStyle = p.col;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      ctx.globalAlpha = 1;
    }

    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    for (const t of texts) {
      ctx.globalAlpha = Math.min(1, t.t * 2);
      ctx.fillStyle = t.col;
      ctx.fillText(t.s, t.x, t.y);
      ctx.globalAlpha = 1;
    }
  }

  function drawHUD() {
    if (state === 'menu') return;
    const m = monster;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    rr(12, 12, 286, 48, 8);
    ctx.fill();
    ctx.fillStyle = '#3a1414';
    rr(20, 20, 200, 14, 4);
    ctx.fill();
    const hpc = m.hp / m.maxhp;
    if (hpc > 0) {
      ctx.fillStyle = hpc > 0.5 ? '#5ede6a' : hpc > 0.25 ? '#ffce54' : '#ff5e5e';
      rr(20, 20, Math.max(6, 200 * hpc), 14, 4);
      ctx.fill();
    }
    ctx.fillStyle = '#cfd8ff';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('ЗДОРОВЬЕ', 22, 50);
    for (let i = 0; i < lives; i++) {
      ctx.fillStyle = '#96602c';
      ctx.beginPath();
      ctx.arc(236 + i * 16, 33, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.textAlign = 'right';
    ctx.font = 'bold 20px monospace';
    ctx.fillStyle = '#ffd76e';
    ctx.fillText('СЧЁТ ' + score, W - 16, 36);
    ctx.font = 'bold 14px monospace';
    ctx.fillStyle = '#9fb4ff';
    ctx.fillText('УРОВЕНЬ ' + level + ' · ЗДАНИЯ: ' + buildings.length, W - 16, 58);
  }

  function dim(a) {
    ctx.fillStyle = 'rgba(5,8,18,' + a + ')';
    ctx.fillRect(0, 0, W, H);
  }

  function centerText(s, y, size, col) {
    ctx.font = 'bold ' + size + 'px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = col;
    ctx.fillText(s, W / 2, y);
  }

  function drawOverlay() {
    if (state === 'menu') {
      dim(0.55);
      centerText('R A M P', H / 2 - 80, 52, '#ffd76e');
      centerText('Гигантский монстр против города', H / 2 - 36, 20, '#9fb4ff');
      centerText('Ходьба: ← → или A D · Прыжок/лезть на здание: ↑ · Кулак: ПРОБЕЛ · Апперкот: ↑ + ПРОБЕЛ', H / 2 + 6, 15, '#cfd8ff');
      centerText('Рушите этажи и здания, жуйте зевак при касании, сбивайте вертолёты одним ударом', H / 2 + 32, 14, '#8892b8');
      centerText('Сносите все здания уровня, чтобы перейти дальше', H / 2 + 54, 14, '#8892b8');
      if (Math.floor(time * 2) % 2 === 0) centerText('Нажмите ENTER или ПРОБЕЛ', H / 2 + 104, 18, '#8ef58e');
    } else if (state === 'over') {
      dim(0.6);
      centerText('ГОРОД ПОБЕДИЛ', H / 2 - 60, 40, '#ff6b5e');
      centerText('СЧЁТ: ' + score, H / 2 - 10, 24, '#ffd76e');
      centerText('РЕКОРД: ' + best, H / 2 + 22, 18, '#9fb4ff');
      if (Math.floor(time * 2) % 2 === 0) centerText('ENTER — заново', H / 2 + 80, 18, '#8ef58e');
    } else if (state === 'clear') {
      centerText('ГОРОД РАЗРУШЕН! БОНУС +' + 1000 * level, H / 2 - 40, 30, '#8ef58e');
    }
    if (paused && state === 'play') {
      dim(0.5);
      centerText('ПАУЗА', H / 2 - 10, 34, '#cfd8ff');
      centerText('P — продолжить', H / 2 + 30, 16, '#8892b8');
    }
  }

  function draw() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b1026');
    g.addColorStop(0.6, '#1a2447');
    g.addColorStop(1, '#2c3a63');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    for (const s of stars) {
      ctx.globalAlpha = 0.35 + 0.4 * Math.sin(time * 2 + s.tw);
      ctx.fillStyle = '#cfd8ff';
      ctx.fillRect(s.x, s.y, s.s, s.s);
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#e8e3c8';
    ctx.beginPath();
    ctx.arc(W - 150, 95, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.1)';
    ctx.beginPath();
    ctx.arc(W - 162, 86, 7, 0, Math.PI * 2);
    ctx.arc(W - 140, 104, 5, 0, Math.PI * 2);
    ctx.arc(W - 146, 92, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#141b30';
    for (const b of sky1) {
      const sx = b.x - camX * 0.35;
      if (sx + b.w < 0 || sx > W) continue;
      ctx.fillRect(sx, GROUND - b.h, b.w, b.h);
    }
    ctx.fillStyle = '#1b2338';
    for (const b of sky2) {
      const sx = b.x - camX * 0.7;
      if (sx + b.w < 0 || sx > W) continue;
      ctx.fillRect(sx, GROUND - b.h, b.w, b.h);
      ctx.fillStyle = 'rgba(255,220,130,0.25)';
      for (let wy = GROUND - b.h + 12; wy < GROUND - 10; wy += 18) {
        for (let wx = sx + 6; wx < sx + b.w - 6; wx += 14) {
          if ((Math.floor(wx) * 31 + Math.floor(wy) * 17) % 7 < 2) ctx.fillRect(wx, wy, 5, 8);
        }
      }
      ctx.fillStyle = '#1b2338';
    }

    const shx = shakeT > 0 ? (Math.random() - 0.5) * 2 * shakeMag : 0;
    const shy = shakeT > 0 ? (Math.random() - 0.5) * 2 * shakeMag : 0;

    ctx.save();
    ctx.translate(-camX + shx, shy);
    drawWorld();
    ctx.restore();

    drawHUD();
    drawOverlay();

    if (flashT > 0) {
      ctx.fillStyle = 'rgba(255,60,40,' + Math.min(0.5, flashT * 2) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  function onAction() {
    if (state === 'menu' || state === 'over') {
      score = 0;
      level = 1;
      lives = 3;
      paused = false;
      startLevel(1);
      state = 'play';
    }
  }

  addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
    keys[e.code] = true;
    if (e.code === 'Enter' || e.code === 'Space') onAction();
    if ((e.code === 'KeyP' || e.code === 'Escape') && state === 'play') paused = !paused;
    audioInit();
  });
  addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  WORLD_W = W + 400;
  genScenery();

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if (!paused) update(dt);
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

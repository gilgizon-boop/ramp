(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const GROUND = H - 70;
  const FLOOR_H = 40;
  const GRAV = 2400;

  // --- Единая палитра Sepia Cartoon / Vintage Ink ---
  const INK = '#1d130b';
  const DARK = '#312114';
  const MID_DARK = '#543b24';
  const MID = '#7a5938';
  const MID_LIGHT = '#a98456';
  const LIGHT = '#d7ba89';
  const CREAM = '#f2e1bc';
  const PAPER = '#fff3d4';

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

  // --- Звук: синтез в Web Audio (без файлов). Каждый звук — несколько слоёв: шум + тон + огибающая ---
  let outNode = null, noiseBuf = null;

  function audioGraph() {
    if (!audioCtx) return null;
    if (!outNode) {
      const comp = audioCtx.createDynamicsCompressor();   // защита от перегруза при нескольких звуках сразу
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      outNode = audioCtx.createGain();
      outNode.gain.value = 2.2;
      outNode.connect(comp);
      comp.connect(audioCtx.destination);
      noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return outNode;
  }

  // Стерео: звук слева или справа в зависимости от места на экране
  function panTarget(x) {
    const out = audioGraph();
    if (x === undefined || !audioCtx.createStereoPanner) return out;
    const p = audioCtx.createStereoPanner();
    p.pan.value = clamp((x - camX - W / 2) / (W / 2) * 0.8, -1, 1);
    p.connect(out);
    return p;
  }

  // Тон с изменением высоты и огибающей (быстрая атака, плавное затухание)
  function tone(dst, f0, f1, dur, type, vol, when = 0) {
    const t = audioCtx.currentTime + when;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dst);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // Шум через фильтр: удары, скрежет, шипение, шум воздуха
  function noise(dst, dur, vol, ftype, f0, f1, q = 1, when = 0) {
    const t = audioCtx.currentTime + when;
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = audioCtx.createBiquadFilter();
    flt.type = ftype;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) flt.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(dst);
    src.start(t, Math.random() * 0.5, dur + 0.05);
    src.stop(t + dur + 0.05);
  }

  // Общая обёртка: выключенный звук и ошибки аудио не должны ломать игру
  function play(fn, x) {
    if (muted || !audioCtx) return;
    try {
      fn(panTarget(x));
    } catch (e) { /* звук необязателен */ }
  }

  const SFX = {
    // удар кулаком: глухой низкий удар с хвостом
    punch: (x) => play((d) => {
      noise(d, 0.13, 0.7, 'lowpass', 1100, 180);
      tone(d, 150, 45, 0.14, 'sine', 0.55);
    }, x),
    // апперкот: свист вверх и тяжёлый удар
    uppercut: (x) => play((d) => {
      tone(d, 180, 700, 0.18, 'triangle', 0.22);
      noise(d, 0.2, 0.5, 'bandpass', 500, 2200, 1.2);
      noise(d, 0.15, 0.6, 'lowpass', 900, 160, 1, 0.1);
      tone(d, 140, 40, 0.16, 'sine', 0.5, 0.1);
    }, x),
    // треск этажа: сухой щелчок с осколками
    crack: (x) => play((d) => {
      noise(d, 0.22, 0.6, 'bandpass', 2000, 500, 2.5);
      tone(d, 320, 90, 0.16, 'square', 0.1);
      noise(d, 0.16, 0.5, 'lowpass', 700, 120, 1, 0.05);
    }, x),
    // кирпичи сыплются: несколько коротких сухих щелчков
    brick: (x) => play((d) => {
      for (let i = 0; i < 4; i++) {
        noise(d, 0.05, 0.8 + Math.random() * 0.4, 'bandpass', 2400 + rand(-500, 900), 1200, 6, i * 0.045 + rand(0, 0.01));
      }
    }, x),
    // обвал здания: низкий раскат и шум
    boom: (x) => play((d) => {
      noise(d, 1.2, 0.95, 'lowpass', 700, 50, 0.7);
      tone(d, 95, 28, 0.9, 'sine', 0.7);
      noise(d, 0.35, 0.45, 'highpass', 2500, 900, 0.5, 0.02);
    }, x),
    // поедание зеваки: весёлая трель
    eat: (x) => play((d) => {
      [660, 880, 1320].forEach((f, i) => tone(d, f, f * 1.02, 0.09, 'sine', 0.2, i * 0.05));
      noise(d, 0.06, 0.1, 'highpass', 3000, 5000, 1, 0.1);
    }, x),
    // кайдзю получил урон: вскрик и глухой удар
    hurt: () => play((d) => {
      tone(d, 420, 110, 0.3, 'sawtooth', 0.14);
      noise(d, 0.16, 0.5, 'lowpass', 1400, 200);
    }),
    // выстрел врага: короткий «пиу» с шипением
    shoot: (x) => play((d) => {
      tone(d, 950, 260, 0.09, 'square', 0.2);
      noise(d, 0.06, 0.6, 'bandpass', 3200, 1600, 3);
    }, x),
    dash: (x) => play((d) => {
      noise(d, 0.18, 0.55, 'bandpass', 500, 2400, 1.4);
      tone(d, 130, 420, 0.16, 'sawtooth', 0.16);
    }, x),
    rocket: (x) => play((d) => {
      noise(d, 0.28, 0.65, 'bandpass', 900, 2800, 1.2);
      tone(d, 180, 720, 0.24, 'square', 0.12);
    }, x),
    // давка солдата: сочный сплющивающий звук и отскок
    stomp: (x) => play((d) => {
      noise(d, 0.18, 0.8, 'lowpass', 800, 150);
      tone(d, 320, 80, 0.2, 'sine', 0.45);
      tone(d, 540, 260, 0.1, 'triangle', 0.12, 0.08);
    }, x),
    // скрежет когтей по стене
    climb: (x) => play((d) => {
      noise(d, 0.2, 0.8, 'bandpass', 1400, 700, 5);
      tone(d, 230, 340, 0.1, 'triangle', 0.2);
    }, x),
    // прыжок: вверх по тону и короткий свист воздуха
    jump: () => play((d) => {
      tone(d, 170, 640, 0.2, 'sine', 0.22);
      noise(d, 0.18, 0.2, 'bandpass', 700, 2600, 1.5);
    }),
    // приземление: мягкий низкий удар
    land: () => play((d) => {
      noise(d, 0.12, 0.45, 'lowpass', 380, 110);
      tone(d, 110, 55, 0.14, 'sine', 0.35);
    }),
    // падение с высоты: нарастающий свист и тяжёлый удар
    fall: () => play((d) => {
      tone(d, 520, 70, 0.45, 'sawtooth', 0.1);
      noise(d, 0.3, 0.5, 'lowpass', 1200, 90);
    }),
    // шаг: сухой приглушённый топот
    step: (x) => play((d) => {
      noise(d, 0.07, 0.6, 'lowpass', 420, 140);
      tone(d, 110, 70, 0.07, 'sine', 0.3);
    }, x),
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

  // --- Оффскрин-текстура плёночного зерна (быстрая, без просадки FPS) ---
  const grainCanvas = document.createElement('canvas');
  grainCanvas.width = 240;
  grainCanvas.height = 180;
  const gCtx = grainCanvas.getContext('2d');
  (function buildGrain() {
    const img = gCtx.createImageData(grainCanvas.width, grainCanvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.random() < 0.5 ? 24 : 235;
      d[i] = v;
      d[i + 1] = Math.max(0, v - 18);
      d[i + 2] = Math.max(0, v - 42);
      d[i + 3] = Math.floor(Math.random() * 34);
    }
    gCtx.putImageData(img, 0, 0);
  })();

  let state = 'menu';
  let paused = false;
  let level = 1, score = 0, lives = 3, best = 0;

  // --- Настройки и рекорд хранятся в localStorage (на GitHub Pages работает) ---
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem('ramp.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; }
    },
    set(k, v) {
      try { localStorage.setItem('ramp.' + k, JSON.stringify(v)); } catch (e) { /* режим без хранилища */ }
    },
  };
  let muted = store.get('muted', false);     // звук выключен
  let calm = store.get('calm', false);       // меньше эффектов: тряска, вспышки, мерцание
  best = store.get('best', 0);

  // --- Бонусы, перки и ачивки ---
  // Бонусы текущей игры (сбрасываются): ХП растёт за тредчан, жизни — за пехоту
  let runMaxHp = 100;
  let run = { fans: 0, soldiers: 0, tanks: 0, heliAir: 0 };
  // Статистика за всё время (хранится в localStorage): открывает ачивки и перки
  let totals = store.get('totals', { bld: 0, hate: 0, fans: 0, tanks: 0, heliAir: 0, soldiers: 0 });
  let achieved = store.get('ach', []);
  let toasts = [];
  let shotSeq = 0;                          // номер выстрела хейтеров (для «Грозы неба»)

  const ACH = [
    { id: 'bld0', key: 'bld', need: 10, title: 'Прораб-любитель', text: 'Разрушить 10 зданий' },
    { id: 'bld1', key: 'bld', need: 50, title: 'Снос-мастер', text: 'Разрушить 50 зданий' },
    { id: 'bld2', key: 'bld', need: 150, title: 'Архитектор хаоса', text: 'Разрушить 150 зданий' },
    { id: 'hate0', key: 'hate', need: 50, title: 'Гроза хейтеров', text: 'Уничтожить 50 хейтеров' },
    { id: 'hate1', key: 'hate', need: 200, title: 'Истребитель', text: 'Уничтожить 200 хейтеров' },
    { id: 'hate2', key: 'hate', need: 500, title: 'Конец света для хейтеров', text: 'Уничтожить 500 хейтеров' },
    { id: 'fans0', key: 'fans', need: 50, title: 'Любимец тредчан', text: 'Съесть 50 тредчан' },
    { id: 'fans1', key: 'fans', need: 200, title: 'Тредчан-фанат', text: 'Съесть 200 тредчан' },
    { id: 'fans2', key: 'fans', need: 500, title: 'Пожиратель тредчан', text: 'Съесть 500 тредчан' },
    { id: 'camp0', key: 'campaigns', need: 1, title: 'Полный город', text: 'Пройти все 20 районов' },
  ];
  const PERKS = {
    tankshock: { title: 'Танкошмар', key: 'tanks', need: 20, text: 'танки гибнут с двух ударов (после 20 танков)' },
    storm: { title: 'Гроза неба', key: 'heliAir', need: 20, text: '1 из 3 выстрелов хейтеров без урона (после 20 вертолётов в прыжке)' },
  };
  const perkOn = (id) => (totals[PERKS[id].key] || 0) >= PERKS[id].need;
  const tankMaxHp = () => (perkOn('tankshock') ? 2 : 3);
  const skyStorm = () => perkOn('storm');

  function toast(text) {
    toasts.push({ text, t: 3 });
    if (toasts.length > 3) toasts.shift();
  }
  function updateToasts(dt) {
    for (const t of toasts) t.t -= dt;
    toasts = toasts.filter((t) => t.t > 0);
  }

  function gainTotal(key, n = 1) {
    const before = totals[key] || 0;
    totals[key] = before + n;
    for (const a of ACH) {
      if (a.key === key && before < a.need && totals[key] >= a.need) toast('АЧИВКА: ' + a.title);
    }
    for (const id of Object.keys(PERKS)) {
      const p = PERKS[id];
      if (p.key === key && before < p.need && totals[key] >= p.need) toast('ПЕРК: ' + p.title);
    }
    store.set('totals', totals);
    store.set('ach', achieved);
    for (const a of ACH) {
      if (totals[a.key] >= a.need && !achieved.includes(a.id)) achieved.push(a.id);
    }
    store.set('ach', achieved);
    updateAchPanel();
  }

  // Хейтер уничтожен: учитываем тип и (для вертолётов) был ли кайдзю в прыжке
  function onEnemyKilled(e, airborne) {
    if (e.type === 'soldier') {
      run.soldiers++;
      gainTotal('soldiers');
      if (run.soldiers % 30 === 0) {
        lives = Math.min(5, lives + 1);
        toast('+1 ЖИЗНЬ');
      }
    } else if (e.type === 'tank') {
      gainTotal('tanks');
      run.tanks = (run.tanks || 0) + 1;
      if (run.tanks === PERKS.tankshock.need) { score += 500; toast('ПЕРК ЗАРАБОТАН В ИГРЕ: Танкошмар (+500)'); }
    } else if (e.type === 'heli' && airborne) {
      gainTotal('heliAir');
      run.heliAir = (run.heliAir || 0) + 1;
      if (run.heliAir === PERKS.storm.need) { score += 500; toast('ПЕРК ЗАРАБОТАН В ИГРЕ: Гроза неба (+500)'); }
    }
    gainTotal('hate');
  }

  // Съеден тредчан: каждые 20 — +20 ХП, максимум 200
  function onFanEaten() {
    run.fans++;
    gainTotal('fans');
    if (run.fans % 20 === 0) {
      runMaxHp = Math.min(200, runMaxHp + 20);
      monster.maxhp = runMaxHp;
      monster.hp = Math.min(monster.maxhp, monster.hp + 20);
      toast('+20 ХП');
    }
  }

  // Список ачивок и перков в интерфейсе
  function updateAchPanel() {
    const list = document.getElementById('ach-list');
    if (!list) return;
    const rows = ACH.map((a) => {
      const got = achieved.includes(a.id);
      const have = Math.min(totals[a.key] || 0, a.need);
      return '<li class="' + (got ? 'got' : '') + '"><b>' + a.title + '</b> — ' + a.text + ' <span>' + have + '/' + a.need + '</span></li>';
    });
    for (const id of Object.keys(PERKS)) {
      const p = PERKS[id];
      const have = Math.min(totals[p.key] || 0, p.need);
      rows.push('<li class="' + (perkOn(id) ? 'got' : '') + '"><b>Перк «' + p.title + '»</b> — ' + p.text + ' <span>' + have + '/' + p.need + '</span></li>');
    }
    rows.push('<li>За одну игру: каждые 20 тредчан +20 ХП (до 200), каждые 30 пехотинцев +1 жизнь (до 5).</li>');
    list.innerHTML = rows.join('');
  }
  function applySettings() {
    document.body.classList.toggle('calm', calm);
    const mb = document.getElementById('btn-mute');
    const cb = document.getElementById('btn-calm');
    if (mb) mb.textContent = 'Звук: ' + (muted ? 'выкл' : 'вкл');
    if (cb) cb.textContent = 'Эффекты: ' + (calm ? 'меньше' : 'полные');
  }
  function toggleMute() { muted = !muted; store.set('muted', muted); applySettings(); }
  function toggleCalm() { calm = !calm; store.set('calm', calm); applySettings(); }
  function saveBest() { best = Math.max(best, score); store.set('best', best); }
  let monster = null;
  let buildings = [], enemies = [], civs = [], shots = [], rockets = [], parts = [], texts = [];
  let bricks = [];           // кирпичи и куски стен: летят, падают и складываются в руины
  let lastBrickSfx = -1;     // защита от лавины звуков при обвале
  let exitT = 2;             // таймер выхода мирных жителей из зданий
  let camX = 0, WORLD_W = 2000, spawnT = 3, time = 0, clearT = 0;
  let shakeT = 0, shakeMag = 0, flashT = 0;
  let stars = [], sky1 = [], sky2 = [];

  // Сепия-палитра для зданий (светлая стена, тёмная тень)
  const PALETTE = [
    ['#9e7b52', '#694d30'],
    ['#876a49', '#574129'],
    ['#b39264', '#755b38'],
    ['#786147', '#4b3b29'],
    ['#a68458', '#6b5132'],
  ];

  const SIGNS = ['BANK', 'CAFE', 'HOTEL', 'FILM', 'NEWS', 'JAZZ', 'CLUB'];

  function makeBuilding(x, nFloors) {
    const pal = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    const b = {
      x, w: 112, floors: [], state: 'idle', colT: 0, shake: 0,
      col: pal[0], colDark: pal[1],
      roofType: Math.floor(Math.random() * 3),
      sign: SIGNS[Math.floor(Math.random() * SIGNS.length)],
    };
    for (let i = 0; i < nFloors; i++) {
      b.floors.push({ hp: 100, win: [Math.random() < 0.6, Math.random() < 0.6, Math.random() < 0.6] });
    }
    return b;
  }

  function makeCiv(x) {
    const shades = ['#c9a977', '#8f6b45', '#d9c093', '#6b4f32', '#b59363'];
    return {
      x, y: GROUND, dir: Math.random() < 0.5 ? -1 : 1,
      v: rand(20, 70), panicT: rand(0.5, 2),
      col: shades[Math.floor(Math.random() * shades.length)],
      hat: Math.random() < 0.65,
      shoutT: rand(1, 4),
    };
  }

  function resetMonster(x) {
    monster = {
      x, y: GROUND, vx: 0, vy: 0, w: 64, h: 76, dir: 1,
      onGround: true, climbing: null, floorIndex: 0, climbCd: 0,
      hp: runMaxHp, maxhp: runMaxHp, inv: 0, punch: 0, punchCd: 0, fallFrom: GROUND, chew: 0, upper: false,
      dash: 0, dashCd: 0, dashHits: [], rocketCd: 0,
    };
  }

  function genScenery() {
    const r = rng(level * 7919 + 13);
    stars = [];
    for (let i = 0; i < 65; i++) {
      stars.push({ x: r() * W, y: r() * (GROUND - 150), s: r() * 1.4 + 0.5, tw: r() * 6 });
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

  // --- Районы: 20 уровней кампании с названиями, тоном неба и растущей сложностью ---
  const CAMPAIGN_LEVELS = 20;
  const DISTRICTS = [
    ['Центр', null], ['Окраина', null], ['Порт', 'dusk'], ['Заводы', 'smoke'], ['Рынок', null],
    ['Набережная', 'dusk'], ['Парк', 'dawn'], ['Вокзал', 'smoke'], ['Старый город', null], ['Кварталы', 'dawn'],
    ['Стадион', null], ['Аэропорт', 'dusk'], ['Больница', 'dawn'], ['Университет', null], ['Офисы', 'smoke'],
    ['Ночной район', 'night'], ['Новостройки', null], ['Промзона', 'smoke'], ['Небоскрёбы', 'dusk'], ['Столица', 'night'],
  ];
  const TINTS = {
    dusk: 'rgba(150, 60, 20, 0.22)',
    dawn: 'rgba(200, 170, 90, 0.16)',
    smoke: 'rgba(60, 50, 40, 0.28)',
    night: 'rgba(12, 10, 30, 0.45)',
  };
  // Параметры района: здания, этажи, враги, вертолёты, танки, зеваки.
  // После 20-го района сложность растёт медленнее: в основном за счёт врагов.
  function levelCfg(n) {
    const k = Math.min(n, CAMPAIGN_LEVELS);
    const extra = Math.max(0, n - CAMPAIGN_LEVELS);
    const d = DISTRICTS[(n - 1) % DISTRICTS.length];
    return {
      name: n <= DISTRICTS.length ? d[0] : 'Район ' + n,
      tint: d[1],
      count: Math.min(4 + Math.floor(k * 0.5), 12),
      floors: [Math.min(3 + Math.floor(k / 3), 7), Math.min(5 + Math.floor(k / 2), 9)],
      ground: Math.min(2 + Math.floor(k * 0.5) + Math.floor(extra / 2), 14),
      heli: Math.min(1 + Math.floor(k / 4) + Math.floor(extra / 3), 6),
      tank: Math.min(0.25 + k * 0.025, 0.7),
      civs: 4 + Math.floor(k * 0.5),
    };
  }
  let cfg = levelCfg(1);

  function startLevel(n) {
    cfg = levelCfg(n);
    buildings = []; enemies = []; civs = []; shots = []; rockets = []; parts = []; texts = []; shouts = [];
    bricks = []; exitT = 2;
    let x = 220;
    for (let i = 0; i < cfg.count; i++) {
      const fl = cfg.floors[0] + Math.floor(Math.random() * (cfg.floors[1] - cfg.floors[0] + 1));
      buildings.push(makeBuilding(x, fl));
      x += 230 + rand(0, 130);
    }
    WORLD_W = x + 260;
    for (let i = 0; i < cfg.civs; i++) {
      civs.push(makeCiv(rand(140, WORLD_W - 140)));
    }
    if (n >= 2) {
      enemies.push({ type: 'heli', x: WORLD_W / 2, y: 200, w: 64, h: 30, hp: 1, dir: 1, cd: 2, bob: 0, score: 800 });
    }
    resetMonster(120);
    camX = 0;
    spawnT = 3;
    genScenery();
    toast('РАЙОН ' + n + ': ' + cfg.name);
  }

  function shake(t, mag) {
    if (calm) mag *= 0.25;
    shakeT = Math.max(shakeT, t);
    shakeMag = mag;
  }

  function addText(x, y, s, col) {
    texts.push({ x, y, s, col: col || PAPER, t: 1 });
  }

  // Выкрики хейтеров (танки, солдаты, вертолёты) и мирных жителей
  // Хейтеры: танки, солдаты, вертолёты — стреляют и орут
  const HATER_LINES = [
    'Мочи макаку', 'за Твит', 'за ВэКэ', 'Вернись в зоопарк!', 'Бананов не будет!',
    'Слезай с небоскрёба!', 'Тут тебе не джунгли!', 'Фу, какой лохматый!',
    'Пиши в Твиттер, макака!', 'Сдавайся, мохнатый!', 'ТЕБЯ РАССТРЕЛЯЮ БЕЗ ЗАПИСИ МАКАКА',
  ];
  // Тредчане: мирные граждане — орут всякую милую ерунду
  const CIV_LINES = [
    'Это бабуин', 'Нет, это павиан', 'я тебя люлю', 'мы тебя любим!', 'Ты лучший!',
    'Дай лапу!', 'Ты самый мохнатый!', 'Автограф, пожалуйста!', 'Давай ещё поломай!',
    'Сфоткай нас!', 'Бананчик тебе!', 'Ты наш мохнатый герой!',
  ];
  let shouts = [];
  const pickLine = (arr) => arr[Math.floor(Math.random() * arr.length)];

  function say(x, y, s, hater) {
    if (shouts.length >= 5) shouts.shift();                 // не больше пяти пузырей одновременно
    shouts.push({ x, y, s, hater, t: 1.9, max: 1.9 });
  }

  function updateShouts(dt) {
    const mcx = monster.x + monster.w / 2;
    for (const e of enemies) {
      if (e.shoutT === undefined) e.shoutT = rand(0.4, 2);
      e.shoutT -= dt;
      if (e.shoutT <= 0) {
        e.shoutT = rand(2.5, 5);
        const busy = shouts.some((o) => Math.abs(o.x - e.x) < 150 && o.t > 0.6);
        if (Math.abs(e.x - mcx) < 440 && !busy) say(e.x, e.y - e.h - 14, pickLine(HATER_LINES), true);
      }
    }
    for (const c of civs) {
      c.shoutT -= dt;
      if (c.shoutT <= 0) {
        c.shoutT = rand(4, 8);
        const busyC = shouts.some((o) => Math.abs(o.x - c.x) < 150 && o.t > 0.6);
        if (Math.abs(c.x - mcx) < 380 && !busyC) say(c.x, GROUND - 58, pickLine(CIV_LINES), false);
      }
    }
    for (const s of shouts) s.t -= dt;
    shouts = shouts.filter((s) => s.t > 0);
  }

  // Речевой пузырь с хвостиком; у хейтеров тёмный, у мирных светлый
  function drawShouts() {
    ctx.save();
    ctx.font = 'bold 14px Georgia, serif';
    ctx.textAlign = 'center';
    for (const s of shouts) {
      const alpha = Math.min(1, s.t * 2.5);
      const rise = (s.max - s.t) * 6;
      const w = ctx.measureText(s.s).width + 18;
      const h = 24;
      const x = s.x - w / 2;
      const y = s.y - h - rise;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(s.x - 6, y + h - 3);
      ctx.lineTo(s.x, y + h + 9);
      ctx.lineTo(s.x + 6, y + h - 3);
      ctx.closePath();
      ctx.fillStyle = s.hater ? DARK : PAPER;
      ctx.fill();
      rr(x, y, w, h, 8);
      ctx.fillStyle = s.hater ? DARK : PAPER;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s.x - 6, y + h - 3);
      ctx.lineTo(s.x, y + h + 9);
      ctx.lineTo(s.x + 6, y + h - 3);
      ctx.closePath();
      ctx.fillStyle = s.hater ? DARK : PAPER;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(s.x - 6, y + h - 3);
      ctx.lineTo(s.x, y + h + 9);
      ctx.lineTo(s.x + 6, y + h - 3);
      ctx.stroke();
      ctx.fillStyle = s.hater ? CREAM : INK;
      ctx.fillText(s.s, s.x, y + 17);
    }
    ctx.restore();
  }

  function debris(x, y, n, col) {
    for (let i = 0; i < n; i++) {
      parts.push({ x, y, vx: rand(-140, 140), vy: rand(-260, -40), t: rand(0.4, 0.95), col, size: rand(3, 7), puff: Math.random() < 0.35 });
    }
  }

  function meatBurst(x, y, dir = 0, n = 12) {
    const count = calm ? Math.max(4, Math.round(n * 0.5)) : n;
    const colors = ['#8f3f32', '#b85c45', '#d58a68', '#6b2d28'];
    for (let i = 0; i < count; i++) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(110, 340);
      parts.push({
        x: x + rand(-8, 8), y: y + rand(-8, 8),
        vx: Math.cos(angle) * speed + dir * 90,
        vy: Math.sin(angle) * speed - 120,
        t: rand(0.65, 1.25), col: i % 6 === 0 ? CREAM : colors[i % colors.length],
        size: rand(5, 12), puff: false, meat: true,
        rot: rand(0, Math.PI * 2), vr: rand(-14, 14),
      });
    }
  }

  function boom(x, y, col) {
    for (let i = 0; i < 20; i++) {
      parts.push({
        x, y, vx: rand(-230, 230), vy: rand(-300, 60),
        t: rand(0.45, 1.0),
        col: i % 3 === 0 ? PAPER : (i % 2 === 0 ? LIGHT : col),
        size: rand(3, 10),
        puff: i % 2 === 0,
      });
    }
    shake(0.26, 4.5);
    SFX.boom();
  }

  function tryClimb() {
    const m = monster;
    if (m.climbCd > 0) return false;
    const cx = m.x + m.w / 2;
    for (const b of buildings) {
      if (b.state !== 'idle' || b.floors.length === 0) continue;
      // цепляемся только за края здания (левый или правый), в середине не лезем
      const onLeftEdge = cx > b.x - 36 && cx < b.x + 16;
      const onRightEdge = cx > b.x + b.w - 16 && cx < b.x + b.w + 36;
      if (onLeftEdge || onRightEdge) {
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
    gainTotal('bld');
    score += 1000;
    addText(b.x + b.w / 2, GROUND - b.floors.length * FLOOR_H - 24, 'ОБВАЛ! +1000', PAPER);
    for (let i = 0; i < b.floors.length * 2; i++) {
      debris(b.x + rand(0, b.w), GROUND - rand(0, b.floors.length * FLOOR_H), 1, b.col);
    }
    spawnBricks(b, 70, GROUND - b.floors.length * FLOOR_H);
    if (monster.climbing === b) detachClimb(false);
    SFX.boom(b.x + b.w / 2);
    shake(0.5, 7);
  }

  // Кирпичи и куски стен: падают с отскоком, складываются на земле
  const BRICK_CAP = 260;
  function spawnBricks(b, n, yTop) {
    for (let i = 0; i < n; i++) {
      bricks.push({
        kind: 'brick', x: b.x + rand(0, b.w), y: yTop - rand(0, 30),
        vx: rand(-130, 130), vy: rand(-260, -60),
        w: rand(14, 21), h: rand(8, 11), rot: rand(-0.6, 0.6), vr: rand(-7, 7),
        col: Math.random() < 0.5 ? b.col : b.colDark, s: false,
      });
    }
    if (bricks.length > BRICK_CAP) bricks.splice(0, bricks.length - BRICK_CAP);
  }

  function spawnChunk(b, idx) {
    bricks.push({
      kind: 'chunk', x: b.x + b.w / 2, y: GROUND - (idx + 1) * FLOOR_H + FLOOR_H / 2,
      vx: rand(-40, 40), vy: -60, w: b.w - 6, h: FLOOR_H - 6,
      rot: 0, vr: rand(-1.4, 1.4), col: b.col, s: false,
    });
  }

  function updateBricks(dt) {
    for (const k of bricks) {
      if (k.s) continue;
      k.vy += 980 * dt;
      k.x += k.vx * dt;
      k.y += k.vy * dt;
      k.rot += k.vr * dt;
      const floorY = GROUND - k.h / 2;
      if (k.y >= floorY) {
        k.y = floorY;
        k.vy = -k.vy * 0.28;
        k.vx *= 0.6;
        k.vr *= 0.4;
        if (Math.abs(k.vy) < 60) {
          k.vy = 0;
          k.s = true;
          if (k.kind === 'chunk' && time - lastBrickSfx > 0.2) { lastBrickSfx = time; SFX.brick(k.x); }
          k.rot *= 0.3;
        }
      }
    }
  }

  function drawBricks() {
    for (const k of bricks) {
      ctx.save();
      ctx.translate(k.x, k.y);
      ctx.rotate(k.rot);
      ctx.fillStyle = k.col;
      ctx.strokeStyle = INK;
      if (k.kind === 'chunk') {
        rr(-k.w / 2, -k.h / 2, k.w, k.h, 2);
        ctx.fill();
        ctx.lineWidth = 2.6;
        ctx.stroke();
        // кладка: горизонтальные швы и сдвинутые вертикальные
        ctx.strokeStyle = MID_DARK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let r = 0; r < 3; r++) {
          const y0 = -k.h / 2 + (k.h * r) / 3, y1 = y0 + k.h / 3;
          if (r > 0) { ctx.moveTo(-k.w / 2, y0); ctx.lineTo(k.w / 2, y0); }
          for (let xx = -k.w / 2 + (r % 2) * k.w * 0.25 + k.w * 0.5; xx < k.w / 2 - 2; xx += k.w * 0.5) {
            ctx.moveTo(xx, y0);
            ctx.lineTo(xx, y1);
          }
        }
        ctx.stroke();
      } else {
        rr(-k.w / 2, -k.h / 2, k.w, k.h, 1.5);
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.strokeStyle = MID_DARK;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -k.h / 2 + 1);
        ctx.lineTo(0, k.h / 2 - 1);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Мирные жители выходят из дверей зданий, даже когда всех уже съели
  function updateExits(dt) {
    exitT -= dt;
    if (exitT > 0) return;
    exitT = rand(2.5, 5);
    const pool = buildings.filter((b) => b.state === 'idle' && b.floors.length > 0);
    if (pool.length === 0) return;
    const n = Math.random() < 0.3 ? 2 : 1;
    for (let k = 0; k < n && civs.length < 18; k++) {
      const b = pool[Math.floor(Math.random() * pool.length)];
      const c = makeCiv(b.x + b.w / 2 + rand(-8, 8));
      c.dir = Math.random() < 0.5 ? -1 : 1;
      c.v = rand(60, 110);
      c.panicT = rand(1, 2.5);
      civs.push(c);
      debris(c.x, GROUND - 4, 4, LIGHT);   // пыль из дверей
    }
  }

  function hitFloor(b, idx) {
    const f = b.floors[idx];
    if (!f || b.state !== 'idle') return;
    f.hp -= 34;                      // три удара на этаж: три стадии разрушения
    b.shake = 0.16;
    debris(b.x + b.w / 2, GROUND - (idx + 1) * FLOOR_H + FLOOR_H / 2, 7, b.col);
    if (f.hp <= 0) {
      SFX.crack(b.x + b.w / 2);
      b.floors.splice(idx, 1);
      b.sagIdx = idx;                 // этажи выше плавно проседают на место удалённого
      b.sag = FLOOR_H;
      spawnChunk(b, idx);             // кусок стены падает
      spawnBricks(b, 8, GROUND - (idx + 1) * FLOOR_H + FLOOR_H / 2);
      score += 100;
      addText(b.x + b.w / 2, GROUND - (idx + 1) * FLOOR_H, '+100', CREAM);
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
    flashT = calm ? 0 : 0.12;
    addText(m.x + m.w / 2, m.y - m.h - 6, '-' + d, CREAM);
    if (!silent) SFX.hurt();
  }

  function fire(e, tx, ty, sp, dmg) {
    const ox = e.x;
    const oy = e.y - e.h * 0.8;
    const d = Math.hypot(tx - ox, ty - oy) || 1;
    shots.push({ x: ox, y: oy, vx: (tx - ox) / d * sp, vy: (ty - oy) / d * sp, dmg, t: 5, no: ++shotSeq });
    SFX.shoot(ox);
  }

  function fireRocket() {
    const m = monster;
    const ox = m.x + m.w / 2 + m.dir * 34;
    const oy = m.y - m.h * 0.65;
    let target = null, best = Infinity;
    for (const e of enemies) {
      const dx = e.x - ox;
      if (dx * m.dir < -60) continue;
      const dy = e.y - e.h / 2 - oy;
      const d = Math.hypot(dx, dy);
      if (d < best) { best = d; target = e; }
    }
    const tx = target ? target.x : ox + m.dir * 650;
    const ty = target ? target.y - target.h / 2 : oy + 180;
    const d = Math.hypot(tx - ox, ty - oy) || 1;
    rockets.push({
      x: ox, y: oy,
      vx: (tx - ox) / d * 560 || m.dir * 560,
      vy: (ty - oy) / d * 560,
      t: 3,
    });
    SFX.rocket(ox);
  }

  function explodeRocket(r) {
    boom(r.x, r.y, MID_LIGHT);
    const m = monster;
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      const dx = e.x - r.x, dy = e.y - e.h / 2 - r.y;
      if (Math.hypot(dx, dy) > 125) continue;
      e.hp -= 3;
      e.flash = 0.2;
      const dir = dx < 0 ? -1 : 1;
      if (e.hp <= 0) killEnemy(e, i, !m.onGround, dir, false);
      else meatBurst(e.x, e.y - e.h / 2, dir, 5);
    }
  }

  function updateRockets(dt) {
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.t -= dt;
      let hit = false;
      for (const e of enemies) {
        const ey = e.y - e.h / 2;
        if (Math.abs(r.x - e.x) < e.w / 2 + 12 && Math.abs(r.y - ey) < e.h / 2 + 12) {
          hit = true;
          break;
        }
      }
      if (hit || r.y >= GROUND || r.t <= 0) {
        explodeRocket(r);
        rockets.splice(i, 1);
      } else if (r.x < camX - 100 || r.x > camX + W + 100 || r.y < -80) {
        rockets.splice(i, 1);
      }
    }
  }

  function killEnemy(e, idx, airborne, dir = 0, withBoom = true) {
    const x = e.x, y = e.y - e.h / 2;
    if (withBoom) boom(x, y, MID_LIGHT);
    meatBurst(x, y, dir, e.type === 'tank' ? 18 : 12);
    score += e.score;
    addText(x, e.y - e.h - 10, '+' + e.score, PAPER);
    onEnemyKilled(e, airborne);
    enemies.splice(idx, 1);
  }

  function stompSoldier(e, idx) {
    killEnemy(e, idx, true);
    SFX.stomp(e.x);
    pose.landT = 0.12;                  // мультяшное сплющивание при приземлении
    shake(0.1, 3);
  }

  function doPunch() {
    const m = monster;
    if (m.upper) SFX.uppercut(); else SFX.punch();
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
        if (e.hp <= 0) killEnemy(e, i, !m.onGround, m.dir);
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
    if (r < 0.55 && ground < cfg.ground) {
      let x = Math.random() < 0.5 ? camX - 70 : camX + W + 70;
      x = clamp(x, -80, WORLD_W + 80);
      if (Math.random() < cfg.tank) {
        enemies.push({ type: 'tank', x, y: GROUND, w: 72, h: 40, hp: tankMaxHp(), dir: 1, cd: rand(1, 2), score: 500 });
      } else {
        enemies.push({ type: 'soldier', x, y: GROUND, w: 16, h: 36, hp: 1, dir: 1, cd: rand(0.8, 1.6), score: 250 });
      }
    } else if (r >= 0.55 && helis < cfg.heli && time > 6) {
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
      if (!dead && state === 'play' && m.inv <= 0 && s.x > m.x && s.x < m.x + m.w && s.y > m.y - m.h && s.y < m.y) {
        if (skyStorm() && s.no % 3 === 0) {          // «Гроза неба»: каждый третий выстрел без урона
          addText(m.x + m.w / 2, m.y - m.h - 6, 'БЕЗ УРОНА', PAPER);
        } else {
          damageMonster(s.dmg);
        }
        dead = true;
      }
      // пули летят сквозь здания: проверяем только кайдзю и землю
      if (!dead && s.y >= GROUND) {
        debris(s.x, GROUND, 3, LIGHT);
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
    m.dashCd = Math.max(0, m.dashCd - dt);
    m.rocketCd = Math.max(0, m.rocketCd - dt);
    if (m.punch > 0) m.punch -= dt;
    if (m.chew > 0) m.chew -= dt;

    const L = keys['ArrowLeft'] || keys['KeyA'];
    const R = keys['ArrowRight'] || keys['KeyD'];
    const U = keys['ArrowUp'] || keys['KeyW'];
    const D = keys['ArrowDown'] || keys['KeyS'];

    if ((keys['ShiftLeft'] || keys['ShiftRight'] || keys['KeyK']) && m.dashCd <= 0 && m.onGround && !m.climbing) {
      const dir = L ? -1 : R ? 1 : m.dir;
      m.dir = dir;
      m.dash = 0.22;
      m.dashCd = 0.8;
      m.dashHits = [];
      m.vx = dir * 760;
      m.inv = Math.max(m.inv, 0.25);
      SFX.dash(m.x + m.w / 2);
    }
    if (keys['KeyR'] && m.rocketCd <= 0 && !m.climbing) {
      m.rocketCd = 0.9;
      fireRocket();
    }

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
      if (m.dash > 0) {
        m.dash -= dt;
        m.vx = m.dir * 760;
        m.x += m.vx * dt;
        const mcx = m.x + m.w / 2, mcy = m.y - m.h / 2;
        for (let i = enemies.length - 1; i >= 0; i--) {
          const e = enemies[i];
          if (m.dashHits.includes(e)) continue;
          const ey = e.y - e.h / 2;
          if (Math.abs(mcx - e.x) >= m.w / 2 + e.w / 2 + 18 || Math.abs(mcy - ey) >= m.h / 2 + e.h / 2 + 12) continue;
          m.dashHits.push(e);
          e.hp -= 2;
          e.flash = 0.15;
          e.x += m.dir * 24;
          if (e.hp <= 0) killEnemy(e, i, !m.onGround, m.dir);
          else meatBurst(e.x, e.y - e.h / 2, m.dir, 6);
        }
      } else {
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
      if (!m.onGround) {
        // Управление в воздухе: горизонталь плавно следует за нажатием
        const target = (R ? 200 : 0) - (L ? 200 : 0);
        m.vx += (target - m.vx) * Math.min(1, dt * 6);
      }
      m.x += m.vx * dt;
      if (!m.onGround) {
        // Тяжёлое падение: при спуске гравитация сильнее, ↓ ускоряет приземление
        const falling = m.vy > 0;
        const g = GRAV * (falling ? (D ? 3.4 : 1.8) : 1.25);   // подъём чуть резче: меньше парения
        // Короткий прыжок: если отпустили ↑ на взлёте, подъём обрывается
        if (!U && !falling && m.vy < -380) m.vy = -380;
        m.vy += g * dt;
        m.prevY = m.y;
        m.y += m.vy * dt;

        // Давим солдат: ноги пересекли их макушку сверху
        if (m.vy > 0) {
          const mcx = m.x + m.w / 2;
          for (let i = enemies.length - 1; i >= 0; i--) {
            const e = enemies[i];
            if (e.type !== 'soldier') continue;
            const top = e.y - e.h;
            if (Math.abs(mcx - e.x) < 30 && m.prevY <= top && m.y >= top) {
              stompSoldier(e, i);
              m.y = top;
              m.vy = -520;              // отскок после приземления на солдата
              m.fallFrom = top;         // без урона от падения
              break;
            }
          }
        }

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
          addText(c.x, GROUND - 50, 'ХРУМ! +200', PAPER);
          SFX.eat();
          onFanEaten();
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
          buildings.splice(i, 1);
        }
      }
    }

    updateEnemies(dt);
    updateCivs(dt);
    updateExits(dt);
    updateShouts(dt);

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
        saveBest();
      } else {
        m.hp = m.maxhp;
        m.inv = 2.5;
        shots = [];
        rockets = [];
        addText(m.x + m.w / 2, m.y - m.h - 12, 'ЖИЗНЬ ПОТЕРЯНА', PAPER);
      }
    }

    if (buildings.length === 0) {
      state = 'clear';
      clearT = 3;
      score += 1000 * level;
      saveBest();
      if (level === CAMPAIGN_LEVELS) {
        toast('КАМПАНИЯ ПРОЙДЕНА! ВСЕ 20 РАЙОНОВ');
        gainTotal('campaigns');
      }
    }
  }

  function updateFx(dt) {
    for (const p of parts) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += GRAV * (p.puff ? 0.08 : 0.5) * dt;
      if (p.meat) p.rot += p.vr * dt;
      p.t -= dt;
    }
    parts = parts.filter((p) => p.t > 0);
    for (const t of texts) {
      t.y -= 32 * dt;
      t.t -= dt;
    }
    texts = texts.filter((t) => t.t > 0);
    for (const b of buildings) {
      b.shake = Math.max(0, b.shake - dt);
      if (b.sag) b.sag = Math.max(0, b.sag - dt * 240);
    }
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
    if (state === 'play' || state === 'clear') {
      updateBricks(dt);
      updateShots(dt);
      updateRockets(dt);
    }
    updateFx(dt);
    updateToasts(dt);
  }

  // --- Утилиты мультяшной графики (тушевой контур, штрихи, пыль) ---
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function grad(x1, y1, x2, y2, stops) {
    const g = ctx.createLinearGradient(x1, y1, x2, y2);
    for (const [p, c] of stops) g.addColorStop(p, c);
    return g;
  }

  function cloud(x, y, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(242, 225, 188, 0.85)';
    ctx.strokeStyle = MID_DARK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 4, 18, Math.PI * 0.75, Math.PI * 1.9);
    ctx.arc(20, -6, 24, Math.PI * 1.05, Math.PI * 1.95);
    ctx.arc(43, 5, 17, Math.PI * 1.15, Math.PI * 0.25);
    ctx.lineTo(-10, 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // --- Кайдзю в стиле мультфильмов 1930-х: «резиновый шланг», squash & stretch, покадровость «на двойках» ---
  const pose = {
    init: false, px: 0, lastT: 0, lastGround: true, lastHp: 100,
    sx: 1, sy: 1, landT: 0, hurtT: 0, stride: 0, lastStep: -1,
  };

  function easeOut(t) { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t) * (1 - t); }

  // Резиновая конечность: толстая трубка без суставов с обводкой и круглыми концами
  function limb(x1, y1, kx, ky, x2, y2, w, col) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(kx, ky, x2, y2);
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = w + 3.4;
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.stroke();
  }

  // Большой ботинок-овал, как у персонажей 30-х
  function shoe(x, y) {
    ctx.beginPath();
    ctx.ellipse(x + 6, y - 3, 14, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = DARK;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.stroke();
  }

  // Белая «перчаточная» кисть с двумя пальцами
  function glove(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.beginPath();
    for (const dx of [-r * 0.35, r * 0.15]) {
      ctx.moveTo(x + dx, y + r * 0.15);
      ctx.lineTo(x + dx, y + r * 0.85);
    }
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Состояние позы: сглаженный squash & stretch, удар по лицу, длительность «дрожи»
  function updatePose(m) {
    if (!pose.init) {
      pose.init = true;
      pose.px = m.x; pose.lastT = time; pose.lastHp = m.hp; pose.lastGround = m.onGround;
    }
    const dtp = clamp(time - pose.lastT, 0, 0.1);
    pose.lastT = time;
    const grounded = m.onGround && !m.climbing;

    if (grounded && !pose.lastGround) { pose.landT = 0.14; SFX.land(); }                        // приземление: сплющивание
    if (!grounded && pose.lastGround && !m.climbing) { pose.sx = 0.8; pose.sy = 1.25; } // взлёт: вытягивание
    if (m.hp < pose.lastHp) pose.hurtT = 0.35;                                  // получил урон
    pose.lastHp = m.hp;
    pose.lastGround = grounded;
    pose.landT = Math.max(0, pose.landT - dtp);
    pose.hurtT = Math.max(0, pose.hurtT - dtp);

    let tx = 1, ty = 1;
    if (pose.landT > 0) { tx = 1.3; ty = 0.7; }
    else if (m.climbing) { tx = 0.96; ty = 1.04; }
    else if (!grounded) { const sp = clamp(Math.abs(m.vy) / 900, 0, 1); tx = 1 - 0.1 * sp; ty = 1 + 0.2 * sp; }
    const f = 1 - Math.exp(-dtp * 14);
    pose.sx += (tx - pose.sx) * f;
    pose.sy += (ty - pose.sy) * f;
  }

  // Покадровый спрайт-лист бабуина: 4 колонки x 2 строки.
  // 0 idle, 1-2 walk, 3 jump, 4 climb, 5 punch, 6 heavy punch, 7 roar.
  const baboonSheet = new Image();
  baboonSheet.src = 'assets/baboon-spritesheet.webp';
  const BABOON_FRAME_W = 336;
  const BABOON_FRAME_H = 378;

  // Ходьба: отдельный лист из 8 кадров цикла шага (сетка 4×2, те же размеры кадра).
  // Кадры проигрываются по пройденному пути, поэтому темп зависит от скорости.
  const walkSheet = new Image();
  walkSheet.src = 'assets/baboon-walk-sheet.webp';
  // Лист действий: приседание, прыжок, лазание, удары, рывок с когтями (сетка 4×2)
  const actionSheet = new Image();
  actionSheet.src = 'assets/baboon-action-sheet.webp';
  const WALK_FRAMES = 8;
  const walkDust = [];

  function drawMonster() {
    const m = monster, cx = m.x + m.w / 2, dir = m.dir;
    updatePose(m);

    if (baboonSheet.complete && baboonSheet.naturalWidth > 0) {
      const grounded = m.onGround && !m.climbing;
      const moving = grounded && Math.abs(m.vx) > 10;
      const airborne = !grounded && !m.climbing;
      const hurt = pose.hurtT > 0 ? pose.hurtT / 0.35 : 0;
      const punch = m.punch > 0 ? clamp(1 - m.punch / 0.22, 0, 1) : 0;
      const punchSnap = punch > 0 ? Math.sin(punch * Math.PI) : 0;

      // Фаза шага копится по пройденному пути: темп ходьбы зависит от скорости
      const dxp = Math.min(10, Math.abs(m.x - pose.px));
      pose.px = m.x;
      if (moving) pose.stride += dxp * 0.03;
      const cyc = pose.stride / (Math.PI * 2);
      const stepT = cyc - Math.floor(cyc);
      const contact = Math.abs(Math.cos(Math.PI * 2 * stepT));   // 1 — нога касается земли
      const stepIdx = Math.floor(pose.stride / Math.PI);
      if (moving && stepIdx !== pose.lastStep) {
        pose.lastStep = stepIdx;
        walkDust.push({ x: cx - dir * 14, t0: time });            // пыль на каждом шаге
        SFX.step(cx);
      }

      // Выбор позы: каждое состояние берёт свой кадр из нужного листа
      const isReady = (img) => img.complete && img.naturalWidth > 0;
      const actionOk = isReady(actionSheet), walkOk = isReady(walkSheet);
      let sheet = walkOk ? walkSheet : baboonSheet, idx = 0;
      const act = (i) => { if (actionOk) { sheet = actionSheet; idx = i; } };
      if (hurt > 0.12) act(7);                                   // получил урон: рывок с когтями
      else if (m.punch > 0) act(m.upper ? 4 : (punch < 0.3 ? 6 : 5)); // апперкот / замах / выброс
      else if (m.climbing) act(3);                               // лазание по зданию
      else if (airborne) act(m.vy < 0 ? 1 : 2);                  // взлёт / полёт
      else if (pose.landT > 0) act(0);                           // приземление: приседание
      else if (moving) {
        sheet = walkOk ? walkSheet : baboonSheet;
        idx = walkOk ? Math.floor(stepT * WALK_FRAMES) % WALK_FRAMES : 1;  // цикл шага
      }

      // Плавная микродинамика поверх нарисованных кадров.
      const breathe = Math.sin(time * 3.0);
      const idleSway = grounded && !moving ? Math.sin(time * 1.7) : 0;
      const walkBob = moving ? (1 - contact) * 5 : 0;
      const jumpFactor = airborne ? clamp(Math.abs(m.vy) / 850, 0, 1) : 0;
      const landFactor = pose.landT > 0 ? pose.landT / 0.14 : 0;
      const lunge = punchSnap * 7;
      const verticalBob = moving ? walkBob : (grounded ? breathe * 1.1 : 0);
      const jumpLift = airborne ? clamp(Math.abs(m.vy) / 900, 0, 1) * 3 : 0;
      const rotation = hurt > 0
        ? Math.sin(time * 48) * 0.065 * hurt
        : (m.climbing ? Math.sin(time * 8) * 0.035
          : (moving ? Math.sin(Math.PI * 2 * stepT) * 0.028 : idleSway * 0.014)) +
            (airborne ? clamp(m.vy / 1200, -0.055, 0.055) : 0) - punchSnap * 0.035;

      // Тень сохраняет привязку к земле и сжимается во время прыжка.
      if (!m.climbing) {
        const shadowScale = clamp(1 - (GROUND - m.y) / 320, 0.35, 1);
        ctx.save();
        ctx.fillStyle = 'rgba(22, 13, 8, 0.34)';
        ctx.beginPath();
        ctx.ellipse(cx, GROUND - 1, (43 - jumpFactor * 13) * shadowScale,
          (9 - jumpFactor * 2.5) * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Пыль из-под ног
      for (let i = walkDust.length - 1; i >= 0; i--) {
        const d = walkDust[i], age = time - d.t0;
        if (age > 0.35) { walkDust.splice(i, 1); continue; }
        ctx.fillStyle = 'rgba(120, 92, 62, ' + ((1 - age / 0.35) * 0.35).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(d.x, GROUND - 3 - age * 10, 5 + age * 40, 0, Math.PI * 2);
        ctx.fill();
      }

      const drawW = 174;
      const drawH = drawW * (BABOON_FRAME_H / BABOON_FRAME_W);
      const squashX = landFactor > 0 ? 1 + landFactor * 0.10 : 1;
      const squashY = landFactor > 0 ? 1 - landFactor * 0.12 : 1;
      const breatheX = 1 + breathe * 0.004;
      const breatheY = 1 + breathe * 0.008;

      ctx.save();
      if (m.inv > 0 && Math.floor(time * 16) % 2 === 0) ctx.globalAlpha = 0.52;
      ctx.translate(cx + dir * lunge, m.y - verticalBob - jumpLift);
      ctx.rotate(rotation);
      const footSquash = moving ? Math.pow(contact, 6) : 0;
      ctx.scale(dir * pose.sx * breatheX * squashX * (1 + footSquash * 0.025),
        pose.sy * breatheY * squashY * (1 - footSquash * 0.03));
      ctx.drawImage(sheet,
        (idx % 4) * BABOON_FRAME_W, Math.floor(idx / 4) * BABOON_FRAME_H,
        BABOON_FRAME_W, BABOON_FRAME_H,
        -drawW * 0.5, -drawH + 5, drawW, drawH);

      // Жевание поверх спрайта: открытая пасть в зоне морды
      if (m.chew > 0 && m.punch <= 0 && !m.climbing) {
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.ellipse(7, -143, 10, 3.5 + 3 * Math.abs(Math.sin(time * 24)), 0.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PAPER;
        ctx.fillRect(1, -147, 12, 2);
      }

      // Комиксный акцент в момент контакта удара.
      if (punchSnap > 0.72) {
        ctx.save();
        ctx.globalAlpha = (punchSnap - 0.72) * 1.7;
        ctx.strokeStyle = '#fff0cf';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(dir * 49, -drawH * 0.60, 17 + punchSnap * 8, -0.9, 0.9);
        ctx.stroke();
        ctx.restore();
      }
      if (hurt > 0) {
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = `rgba(255, 238, 220, ${0.18 * hurt})`;
        ctx.fillRect(-drawW, -drawH, drawW * 2, drawH);
      }
      ctx.restore();
      return;
    }

    const grounded = m.onGround && !m.climbing;
    const air = !grounded && !m.climbing;
    const moving = grounded && Math.abs(m.vx) > 10;

    // Фаза шага копится по пройденному пути, поэтому ноги не «плывут» при остановке
    const dx = Math.min(10, Math.abs(m.x - pose.px));
    pose.px = m.x;
    if (moving) pose.stride += dx * 0.16;

    const tq = Math.floor(time * 12) / 12;                        // 12 кадров/с: «на двойках»
    const bob = moving ? Math.abs(Math.sin(pose.stride)) * 5 : Math.sin(tq * 2.4) * 2;
    const hipY = -36 - bob * 0.4;
    const sw = moving ? Math.sin(pose.stride) * 0.55 : 0;
    const liftL = moving ? Math.max(0, Math.cos(pose.stride)) * 6 : 0;
    const liftR = moving ? Math.max(0, -Math.cos(pose.stride)) * 6 : 0;

    let aL = sw, aR = -sw, lL = liftL, lR = liftR;
    if (air) { aL = -0.3; aR = 0.3; lL = lR = 8; }                // поджатые ноги в прыжке
    if (m.climbing) { aL = Math.sin(time * 9) * 0.4; aR = -aL; lL = lR = 0; } // перебирает по стене

    const hipL = { x: -9, y: hipY }, hipR = { x: 9, y: hipY };
    const ankL = { x: hipL.x + Math.sin(aL) * 30, y: hipL.y + Math.cos(aL) * 30 - lL };
    const ankR = { x: hipR.x + Math.sin(aR) * 30, y: hipR.y + Math.cos(aR) * 30 - lR };
    const kneeL = { x: (hipL.x + ankL.x) / 2 + 6, y: (hipL.y + ankL.y) / 2 };
    const kneeR = { x: (hipR.x + ankR.x) / 2 + 6, y: (hipR.y + ankR.y) / 2 };

    ctx.save();
    if (m.inv > 0 && Math.floor(time * 16) % 2 === 0) ctx.globalAlpha = 0.48;

    // Тень на земле: уменьшается, когда монстр в воздухе
    if (!m.climbing) {
      const s = clamp(1 - (GROUND - m.y) / 320, 0.45, 1);
      ctx.fillStyle = 'rgba(29, 19, 11, 0.34)';
      ctx.beginPath();
      ctx.ellipse(cx, GROUND - 1, 38 * s, 9 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.translate(cx, m.y);
    if (pose.hurtT > 0) ctx.rotate(Math.sin(time * 40) * 0.12 * (pose.hurtT / 0.35));
    ctx.scale(dir * pose.sx, pose.sy);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Ноги-«шланги» с ботинками
    limb(hipR.x, hipR.y, kneeR.x, kneeR.y, ankR.x, ankR.y, 12, MID_DARK);
    shoe(ankR.x, ankR.y);
    limb(hipL.x, hipL.y, kneeL.x, kneeL.y, ankL.x, ankL.y, 12, MID);
    shoe(ankL.x, ankL.y);

    // Короткий хвост, загнутый вверх (как у бабуина)
    limb(-18, -44 - bob, -34, -38, -40, -60 - bob * 0.5, 7, MID_DARK);

    // Дальняя рука (за торсом)
    const shL = { x: -15, y: -68 - bob * 0.6 };
    const aBack = moving ? -sw * 1.3 : (air ? -0.9 : 0.25);
    const handBack = { x: shL.x + Math.sin(aBack) * 28, y: shL.y + Math.cos(aBack) * 28 };
    limb(shL.x, shL.y, (shL.x + handBack.x) / 2, (shL.y + handBack.y) / 2 + 5, handBack.x, handBack.y, 10, MID_DARK);
    glove(handBack.x, handBack.y, 9);

    // Сутулый торс: бабуин ходит слегка сгорбившись
    ctx.beginPath();
    ctx.ellipse(4, -56 - bob, 24, 25, 0.12, 0, Math.PI * 2);
    ctx.fillStyle = grad(-20, -80 - bob, 26, -30 - bob, [[0, LIGHT], [0.5, MID_LIGHT], [1, MID_DARK]]);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(8, -52 - bob, 12, 13, 0.12, 0, Math.PI * 2);
    ctx.fillStyle = CREAM;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = MID_DARK;
    ctx.stroke();

    // Грива: зубчатый мохнатый воротник вокруг головы и плеч
    const hcx = 4, hcy = -96 - bob;
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = 31 + 4.5 * Math.abs(Math.cos(a * 6));
      const px = hcx + Math.cos(a) * r * 0.95, py = hcy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = MID_DARK;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Маленькие круглые уши сбоку
    for (const [ex, ey] of [[-10, -110], [20, -116]]) {
      ctx.beginPath();
      ctx.arc(ex, ey - bob, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = MID;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Голова-шар
    ctx.beginPath();
    ctx.arc(hcx, hcy, 22, 0, Math.PI * 2);
    ctx.fillStyle = grad(-14, -120 - bob, 20, -74 - bob, [[0, CREAM], [0.6, MID_LIGHT], [1, MID]]);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Длинная морда с крупной чёрной ноздрёй, как у бабуина
    ctx.beginPath();
    ctx.ellipse(24, -86 - bob, 17, 11, -0.1, 0, Math.PI * 2);
    ctx.fillStyle = LIGHT;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(37, -94 - bob, 7, 5, 0.2, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(35, -96 - bob, 1.6, 0, Math.PI * 2);
    ctx.fillStyle = PAPER;
    ctx.fill();

    // Глаза-пирожки глубоко посажены; при ударе — крестики, на миг — моргание
    const blink = time % 3.4 < 0.1;
    const ey = -96 - bob;
    for (const ex of [0, 13]) {
      ctx.strokeStyle = INK;
      if (pose.hurtT > 0) {
        ctx.beginPath();
        ctx.moveTo(ex - 5, ey - 5); ctx.lineTo(ex + 5, ey + 5);
        ctx.moveTo(ex + 5, ey - 5); ctx.lineTo(ex - 5, ey + 5);
        ctx.lineWidth = 2.6;
        ctx.stroke();
        continue;
      }
      if (blink) {
        ctx.beginPath();
        ctx.moveTo(ex - 6, ey); ctx.lineTo(ex + 6, ey);
        ctx.lineWidth = 2.6;
        ctx.stroke();
        continue;
      }
      ctx.beginPath();
      ctx.ellipse(ex, ey, 6, 7.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = PAPER;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ex + 1.5, ey + 0.5);
      ctx.arc(ex + 1.5, ey + 0.5, 3.8, 0.35, Math.PI * 1.95);
      ctx.closePath();
      ctx.fillStyle = INK;
      ctx.fill();
    }

    // Тяжёлый надбровный валик, нахмуренный «V» как на фото
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(-9, -107 - bob); ctx.lineTo(5, -100 - bob);
    ctx.moveTo(11, -100 - bob); ctx.lineTo(23, -106 - bob);
    ctx.stroke();

    // Оскал: открытая пасть с двумя рядами зубов
    const mouthOpen = m.chew > 0 ? 5 + 3 * Math.abs(Math.sin(time * 24)) : (pose.hurtT > 0 ? 6 : 3.2);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(22, -78 - bob, 11, mouthOpen, 0.05, 0, Math.PI * 2);
    ctx.fill();
    if (mouthOpen > 2.5) {
      ctx.fillStyle = PAPER;
      ctx.fillRect(14, -82 - bob, 16, 4);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const tx of [18, 22, 26]) { ctx.moveTo(tx, -82 - bob); ctx.lineTo(tx, -78 - bob); }
      ctx.stroke();
    }

    // Ближняя рука: обычная поза, шаг, прыжок или удар с замахом и вытягиванием
    const shR = { x: 15, y: -68 - bob * 0.6 };
    const punching = m.punch > 0;
    const pp = punching ? 1 - m.punch / 0.22 : 0;
    let hand, gr = 10;
    if (punching) {
      // замах назад → резкий выброс → плавный возврат
      const k = pp < 0.3 ? -0.25 * (pp / 0.3)
        : (pp < 0.55 ? easeOut((pp - 0.3) / 0.25) : 1 - 0.2 * ((pp - 0.55) / 0.45));
      const reach = 28 + 32 * k;
      gr = 10 + 2 * Math.max(0, k);
      hand = m.upper
        ? { x: shR.x + reach * 0.35, y: shR.y - reach * 0.95 }
        : { x: shR.x + reach, y: shR.y + 4 };
    } else {
      const aFront = moving ? sw * 1.3 : (air ? 1.0 : 0.15);
      hand = { x: shR.x + Math.sin(aFront) * 28, y: shR.y + Math.cos(aFront) * 28 };
    }
    const droop = punching ? 0 : 6;
    limb(shR.x, shR.y, (shR.x + hand.x) / 2, (shR.y + hand.y) / 2 + droop, hand.x, hand.y, 11, MID_LIGHT);
    glove(hand.x, hand.y, gr);

    // Комиксные «искры» в момент попадания
    if (punching && pp > 0.45 && pp < 0.9) {
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 6; i++) {
        const a = i * (Math.PI / 3) + time * 12;
        ctx.beginPath();
        ctx.moveTo(hand.x + Math.cos(a) * (gr + 4), hand.y + Math.sin(a) * (gr + 4));
        ctx.lineTo(hand.x + Math.cos(a) * (gr + 14), hand.y + Math.sin(a) * (gr + 14));
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  // --- Детализированные здания в стиле ретро-комикса ---
  function drawBuilding(b) {
    ctx.save();
    if (b.state === 'collapsing') {
      const p = 1 - b.colT / 0.9;
      ctx.globalAlpha = 1 - p;
      ctx.translate(Math.sin(time * 55) * 4, p * p * 65);
    } else if (b.shake > 0) {
      ctx.translate(Math.sin(time * 80) * 3.5, 0);
    }

    ctx.lineJoin = 'round';
    for (let i = 0; i < b.floors.length; i++) {
      const f = b.floors[i];
      const y = GROUND - (i + 1) * FLOOR_H - (b.sag && i >= b.sagIdx ? b.sag : 0);
      const stage = f.hp >= 100 ? 0 : f.hp > 40 ? 1 : 2;   // 0 — цел, 1 — трещины, 2 — пролом
      const damaged = stage > 0;

      // Падающая тень блока
      ctx.fillStyle = DARK;
      rr(b.x - 4, y + 3, b.w + 8, FLOOR_H, 3);
      ctx.fill();

      // Основная стена
      ctx.fillStyle = b.col;
      rr(b.x, y, b.w, FLOOR_H - 3, 2);
      ctx.fill();
      if (stage > 0) {                 // постепенное потемнение стены по стадиям
        ctx.fillStyle = stage === 1 ? 'rgba(29, 19, 11, 0.28)' : 'rgba(29, 19, 11, 0.52)';
        rr(b.x, y, b.w, FLOOR_H - 3, 2);
        ctx.fill();
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      // Горизонтальная лепнина и пилястры
      ctx.fillStyle = 'rgba(242, 225, 188, 0.22)';
      ctx.fillRect(b.x + 3, y + 3, b.w - 6, 4);
      ctx.fillStyle = 'rgba(29, 19, 11, 0.22)';
      ctx.fillRect(b.x + 3, y + FLOOR_H - 9, b.w - 6, 4);

      // Окна с рамами и диагональными бликами
      for (let k = 0; k < 3; k++) {
        const wx = b.x + 11 + k * 35;
        ctx.fillStyle = INK;
        rr(wx - 2.5, y + 5, 25, 27, 2);
        ctx.fill();
        const lit = f.win[k] && stage < 2;                // на стадии 2 окна выбиты
        ctx.fillStyle = lit ? ((i + k) % 3 === 0 ? PAPER : LIGHT) : DARK;
        rr(wx, y + 7.5, 20, 21, 1.5);
        ctx.fill();

        if (lit) {
          ctx.fillStyle = 'rgba(255, 248, 220, 0.5)';
          ctx.beginPath();
          ctx.moveTo(wx + 2, y + 8);
          ctx.lineTo(wx + 10, y + 8);
          ctx.lineTo(wx + 2, y + 21);
          ctx.closePath();
          ctx.fill();
        }
        ctx.strokeStyle = MID_DARK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(wx + 10, y + 7.5); ctx.lineTo(wx + 10, y + 28.5);
        ctx.moveTo(wx, y + 18.5); ctx.lineTo(wx + 20, y + 18.5);
        ctx.stroke();
        ctx.fillStyle = CREAM;
        ctx.fillRect(wx - 2, y + 29, 24, 3);
      }

      // Кирпичная штриховка и трещины при повреждении
      ctx.strokeStyle = 'rgba(29, 19, 11, 0.28)';
      ctx.lineWidth = 1.2;
      for (let q = 0; q < 4; q++) {
        ctx.beginPath();
        ctx.moveTo(b.x + 6 + q * 27, y + 34);
        ctx.lineTo(b.x + 16 + q * 27, y + 34);
        ctx.stroke();
      }
      if (stage >= 1) {
        // Стадия 1: трещины и скол угла, тёмная выбоина
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(b.x + 6, y + 4); ctx.lineTo(b.x + 24, y + 18); ctx.lineTo(b.x + 16, y + 33);
        ctx.moveTo(b.x + 76, y + 5); ctx.lineTo(b.x + 64, y + 19); ctx.lineTo(b.x + 73, y + 30);
        ctx.stroke();
        ctx.fillStyle = DARK;
        ctx.beginPath();
        ctx.moveTo(b.x + b.w - 18, y + 1); ctx.lineTo(b.x + b.w - 1, y + 1);
        ctx.lineTo(b.x + b.w - 1, y + 14); ctx.lineTo(b.x + b.w - 9, y + 6);
        ctx.closePath();
        ctx.fill();
      }
      if (stage >= 2) {
        // Стадия 2: большой пролом с кирпичным кантом, арматура, дым
        const hx = b.x + 26, hy = y + 5, hw = 62, hh = 30;
        const pts = [[hx + 4, hy + 4], [hx + 14, hy], [hx + 30, hy + 6], [hx + hw, hy + 1],
          [hx + hw - 5, hy + 16], [hx + hw - 1, hy + hh], [hx + 20, hy + hh - 2],
          [hx + 3, hy + hh - 7], [hx + 6, hy + 14]];
        ctx.beginPath();
        pts.forEach(([px, py], j) => (j ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.closePath();
        ctx.fillStyle = INK;
        ctx.fill();
        ctx.strokeStyle = MID_DARK;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        // торчащая арматура
        ctx.strokeStyle = MID_DARK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(hx + 22, hy + hh - 2); ctx.lineTo(hx + 26, hy + hh + 5);
        ctx.moveTo(hx + 40, hy + hh - 1); ctx.lineTo(hx + 36, hy + hh + 4);
        ctx.stroke();
        // дополнительные трещины по стене
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(b.x + 4, y + 26); ctx.lineTo(b.x + 18, y + 21); ctx.lineTo(b.x + 12, y + 14);
        ctx.moveTo(b.x + b.w - 6, y + 22); ctx.lineTo(b.x + b.w - 18, y + 28);
        ctx.stroke();
        // дым из пролома
        for (let s = 0; s < 3; s++) {
          const t = (time * 0.9 + s * 0.33 + b.x * 0.01) % 1;
          ctx.fillStyle = 'rgba(60, 44, 30, ' + (0.35 * (1 - t)).toFixed(3) + ')';
          ctx.beginPath();
          ctx.arc(hx + hw * 0.5 + Math.sin(time * 2 + s) * 6, hy - t * 28, 6 + t * 8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Обломки у основания, когда нижний этаж почти разрушен
    const f0 = b.floors[0];
    if (f0 && f0.hp <= 40) {
      for (let j = 0; j < 8; j++) {
        const rx = b.x - 4 + j * 15 + ((j * 37) % 7);
        const rw = 6 + ((j * 13) % 6);
        ctx.fillStyle = j % 3 === 0 ? LIGHT : (j % 3 === 1 ? b.colDark : DARK);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        rr(rx, GROUND - 6 - (j % 2) * 4, rw, 6 + (j % 2) * 3, 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    if (b.floors.length) {
      const top = GROUND - b.floors.length * FLOOR_H;
      // Карниз
      ctx.fillStyle = CREAM;
      rr(b.x - 8, top - 10, b.w + 16, 10, 3);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Винтажные детали на крыше
      if (b.roofType === 0) {
        // Водонапорная башня
        ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(b.x + 18, top - 10); ctx.lineTo(b.x + 22, top - 24);
        ctx.moveTo(b.x + 36, top - 10); ctx.lineTo(b.x + 32, top - 24);
        ctx.stroke();
        ctx.fillStyle = MID;
        rr(b.x + 15, top - 40, 24, 17, 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = DARK;
        ctx.beginPath(); ctx.moveTo(b.x + 12, top - 40); ctx.lineTo(b.x + 27, top - 50); ctx.lineTo(b.x + 42, top - 40); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (b.roofType === 1) {
        // Ретро-вывеска
        ctx.fillStyle = DARK;
        rr(b.x + 16, top - 30, 80, 18, 3); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.4; ctx.stroke();
        ctx.fillStyle = PAPER;
        ctx.font = 'bold 11px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText(b.sign, b.x + 56, top - 17);
      } else {
        // Надстройка и антенна
        ctx.fillStyle = MID_DARK;
        rr(b.x + 70, top - 29, 28, 19, 3); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.4; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(b.x + 84, top - 29); ctx.lineTo(b.x + 84, top - 48); ctx.stroke();
        ctx.fillStyle = PAPER; ctx.beginPath(); ctx.arc(b.x + 84, top - 48, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawTank(e) {
    ctx.save();
    ctx.translate(e.x, e.y);
    if (e.dir < 0) ctx.scale(-1, 1);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;

    // Гусеницы
    ctx.fillStyle = DARK;
    rr(-40, -19, 80, 19, 9);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = MID_LIGHT;
      ctx.beginPath(); ctx.arc(-28 + i * 11, -9.5, 5, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 1.6; ctx.stroke();
    }

    // Корпус
    ctx.fillStyle = MID;
    rr(-32, -34, 64, 20, 6);
    ctx.fill(); ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = LIGHT;
    ctx.fillRect(-24, -31, 46, 5);

    // Башня и ствол
    ctx.fillStyle = MID_DARK;
    rr(-13, -45, 31, 16, 6);
    ctx.fill(); ctx.stroke();
    ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.strokeStyle = INK;
    ctx.beginPath(); ctx.moveTo(9, -38); ctx.lineTo(39, -38); ctx.stroke();
    ctx.lineWidth = 4; ctx.strokeStyle = LIGHT;
    ctx.beginPath(); ctx.moveTo(10, -38); ctx.lineTo(37, -38); ctx.stroke();

    // Заклёпки
    ctx.fillStyle = CREAM;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.arc(-22 + i * 11, -24, 1.8, 0, Math.PI * 2); ctx.fill();
    }

    if (e.flash > 0) {
      ctx.fillStyle = 'rgba(255, 243, 212, 0.72)';
      rr(-40, -47, 82, 48, 8);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHeli(e) {
    ctx.save();
    ctx.translate(e.x, e.y - 14);
    if (e.dir < 0) ctx.scale(-1, 1);
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';

    // Хвост
    ctx.fillStyle = MID_DARK;
    rr(-40, -5, 26, 9, 4); ctx.fill(); ctx.lineWidth = 2.6; ctx.stroke();
    // Фюзеляж
    ctx.fillStyle = MID_LIGHT;
    ctx.beginPath(); ctx.ellipse(0, 0, 26, 15, -0.06, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // Стекло кабины
    ctx.fillStyle = CREAM;
    ctx.beginPath(); ctx.ellipse(13, -4, 10, 9, -0.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // Полозья
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-12, 14); ctx.lineTo(-20, 22);
    ctx.moveTo(12, 14); ctx.lineTo(20, 22);
    ctx.moveTo(-26, 22); ctx.lineTo(26, 22);
    ctx.stroke();

    // Основной винт
    ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(0, -22); ctx.stroke();
    const ra = time * 32;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ra) * 44, -22);
    ctx.lineTo(-Math.cos(ra) * 44, -22);
    ctx.stroke();

    // Хвостовой винт
    ctx.save();
    ctx.translate(-39, 0);
    ctx.rotate(time * 20);
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(8, 0); ctx.moveTo(0, -8); ctx.lineTo(0, 8); ctx.stroke();
    ctx.restore();

    if (e.flash > 0) {
      ctx.fillStyle = 'rgba(255, 243, 212, 0.72)';
      ctx.beginPath(); ctx.ellipse(0, 0, 27, 16, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawPerson(x, y, col, walking, panic) {
    ctx.save();
    ctx.translate(x, y);
    const step = walking ? Math.sin(time * 16) * 3.5 : 0;
    ctx.fillStyle = 'rgba(29, 19, 11, 0.25)';
    ctx.beginPath(); ctx.ellipse(0, -1, 8, 3, 0, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-3, -12); ctx.lineTo(-4 + step, 0);
    ctx.moveTo(3, -12); ctx.lineTo(4 - step, 0);
    ctx.stroke();

    ctx.fillStyle = col;
    rr(-7, -26, 14, 15, 4); ctx.fill(); ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = CREAM;
    ctx.beginPath(); ctx.arc(0, -31, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = DARK;
    ctx.beginPath(); ctx.arc(0, -34, 6.2, Math.PI, Math.PI * 2); ctx.fill();
    if (panic) {
      ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-7, -42); ctx.lineTo(-3, -37);
      ctx.moveTo(7, -42); ctx.lineTo(3, -37);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSoldier(e) {
    ctx.save();
    ctx.translate(e.x, e.y);
    if (e.dir < 0) ctx.scale(-1, 1);
    ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-3, -13); ctx.lineTo(-5, 0); ctx.moveTo(3, -13); ctx.lineTo(5, 0); ctx.stroke();

    ctx.fillStyle = MID;
    rr(-7, -29, 14, 19, 4); ctx.fill(); ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = CREAM;
    ctx.beginPath(); ctx.arc(1, -34, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = DARK;
    ctx.beginPath(); ctx.arc(0, -37, 7.5, Math.PI, Math.PI * 2); ctx.fill(); ctx.fillRect(-8, -37, 16, 3.5);
    ctx.fillStyle = INK;
    rr(3, -23, 17, 4.5, 2); ctx.fill();

    if (e.flash > 0) {
      ctx.fillStyle = 'rgba(255, 243, 212, 0.72)';
      rr(-8, -42, 28, 43, 5);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawWorld() {
    // Земля и винтажная мостовая
    ctx.fillStyle = grad(0, GROUND, 0, H, [[0, '#785a3a'], [0.22, '#563e26'], [1, '#2b1d12']]);
    ctx.fillRect(0, GROUND, WORLD_W, H - GROUND);
    ctx.fillStyle = LIGHT; ctx.fillRect(0, GROUND + 3, WORLD_W, 10);
    ctx.fillStyle = INK; ctx.fillRect(0, GROUND + 13, WORLD_W, 3);
    ctx.fillStyle = DARK; ctx.fillRect(0, GROUND + 16, WORLD_W, H - GROUND - 16);
    for (let x = 18; x < WORLD_W; x += 110) {
      if (x < camX - 60 || x > camX + W + 60) continue;
      ctx.fillStyle = CREAM;
      rr(x, GROUND + 44, 48, 4, 2);
      ctx.fill();
    }

    for (const b of buildings) drawBuilding(b);
    drawBricks();

    // Старые уличные фонари
    for (let x = 80; x < WORLD_W; x += 310) {
      if (x < camX - 60 || x > camX + W + 60) continue;
      ctx.fillStyle = DARK; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      rr(x, GROUND - 14, 5, 15, 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = PAPER;
      ctx.beginPath(); ctx.arc(x + 2.5, GROUND - 16, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    for (const c of civs) drawPerson(c.x, c.y, c.col, true, Math.abs(c.x - (monster.x + monster.w / 2)) < 160);
    for (const e of enemies) {
      if (e.type === 'tank') drawTank(e);
      else if (e.type === 'heli') drawHeli(e);
      else drawSoldier(e);
    }
    if (monster) drawMonster();

    for (const r of rockets) {
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.rotate(Math.atan2(r.vy, r.vx));
      ctx.fillStyle = MID_DARK;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      rr(-14, -5, 28, 10, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = LIGHT;
      rr(-8, -3, 12, 6, 3); ctx.fill();
      ctx.fillStyle = PAPER;
      ctx.beginPath(); ctx.moveTo(-14, -4); ctx.lineTo(-25, 0); ctx.lineTo(-14, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    // Выстрелы
    for (const s of shots) {
      ctx.fillStyle = PAPER;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(s.x, s.y, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(242, 225, 188, 0.65)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(s.x - s.vx * 0.035, s.y - s.vy * 0.035); ctx.lineTo(s.x, s.y); ctx.stroke();
    }

    // Частицы и мультяшные облачка пыли
    for (const p of parts) {
      ctx.globalAlpha = Math.min(1, p.t * 2);
      ctx.fillStyle = p.col;
      ctx.save();
      ctx.translate(p.x, p.y);
      if (p.meat) {
        ctx.rotate(p.rot);
        ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-p.size * 0.55, -p.size * 0.25);
        ctx.lineTo(-p.size * 0.15, -p.size * 0.55);
        ctx.lineTo(p.size * 0.5, -p.size * 0.3);
        ctx.lineTo(p.size * 0.6, p.size * 0.25);
        ctx.lineTo(p.size * 0.1, p.size * 0.55);
        ctx.lineTo(-p.size * 0.5, p.size * 0.3);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (p.puff) {
        ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else {
        ctx.rotate(time * 5 + p.size);
        rr(-p.size / 2, -p.size / 2, p.size, p.size, 1); ctx.fill();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    ctx.font = 'bold 17px Georgia, serif';
    ctx.textAlign = 'center';
    for (const t of texts) {
      ctx.globalAlpha = Math.min(1, t.t * 2);
      ctx.lineWidth = 4; ctx.strokeStyle = INK;
      ctx.strokeText(t.s, t.x, t.y);
      ctx.fillStyle = t.col;
      ctx.fillText(t.s, t.x, t.y);
      ctx.globalAlpha = 1;
    }
    drawShouts();
  }

  function drawHUD() {
    if (state === 'menu') return;
    const m = monster;
    ctx.save();
    ctx.fillStyle = 'rgba(29, 19, 11, 0.88)';
    rr(14, 13, 304, 62, 10); ctx.fill();
    ctx.strokeStyle = LIGHT; ctx.lineWidth = 2.4; ctx.stroke();

    ctx.fillStyle = CREAM; ctx.font = 'bold 11px Georgia, serif'; ctx.textAlign = 'left';
    ctx.fillText('ПАВИАН · ЗАПАС СИЛ', 26, 31);

    ctx.fillStyle = DARK; rr(25, 38, 205, 17, 6); ctx.fill();
    const hpc = Math.max(0, m.hp / m.maxhp);
    ctx.fillStyle = hpc > 0.4 ? grad(0, 38, 0, 55, [[0, PAPER], [1, MID_LIGHT]]) : LIGHT;
    rr(25, 38, Math.max(4, 205 * hpc), 17, 6); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();

    ctx.fillStyle = PAPER; ctx.font = 'bold 11px Georgia, serif';
    ctx.fillText(Math.ceil(m.hp) + ' / ' + m.maxhp, 238, 51);

    for (let i = 0; i < lives; i++) {
      const x = 28 + i * 20;
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      ctx.moveTo(x, 67);
      ctx.bezierCurveTo(x - 10, 59, x - 7, 52, x, 58);
      ctx.bezierCurveTo(x + 7, 52, x + 10, 59, x, 67);
      ctx.fill();
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = PAPER; ctx.font = '900 24px Georgia, serif';
    ctx.fillText(score.toLocaleString('ru-RU'), W - 22, 37);

    ctx.fillStyle = 'rgba(29, 19, 11, 0.88)';
    rr(W - 222, 46, 200, 27, 7); ctx.fill();
    ctx.strokeStyle = LIGHT; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = CREAM; ctx.font = 'bold 12px Georgia, serif';
    ctx.fillText('РАЙОН ' + (level <= CAMPAIGN_LEVELS ? level + '/' + CAMPAIGN_LEVELS : level) + ' · ЦЕЛЕЙ ' + buildings.length, W - 31, 64);

    // Активные перки под панелью здоровья
    const perksOn = Object.keys(PERKS).map((id) => {
      const p = PERKS[id];
      const runHave = id === 'tankshock' ? (run.tanks || 0) : (run.heliAir || 0);
      return p.title.toUpperCase() + (perkOn(id) ? '' : ' ' + runHave + '/' + p.need);
    });
    if (perksOn.length) {
      const label = 'ПЕРКИ: ' + perksOn.join(' · ');
      ctx.font = 'bold 11px Georgia, serif';
      const pw = ctx.measureText(label).width + 20;
      ctx.fillStyle = 'rgba(29, 19, 11, 0.88)';
      rr(14, 82, pw, 20, 7); ctx.fill();
      ctx.strokeStyle = LIGHT; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillStyle = CREAM;
      ctx.fillText(label, 24, 96);
    }

    // Всплывающие сообщения: ачивки, перки, бонусы
    toasts.forEach((t, i) => {
      ctx.globalAlpha = Math.min(1, t.t * 2);
      ctx.font = 'bold 15px Georgia, serif';
      ctx.textAlign = 'center';
      const w = ctx.measureText(t.text).width + 30;
      const y = 120 + i * 36;
      ctx.fillStyle = 'rgba(29, 19, 11, 0.92)';
      rr(W / 2 - w / 2, y - 20, w, 28, 10);
      ctx.fill();
      ctx.strokeStyle = CREAM; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = PAPER;
      ctx.fillText(t.text, W / 2, y);
      ctx.globalAlpha = 1;
    });
    ctx.restore();
  }

  function dim(a) {
    ctx.fillStyle = 'rgba(20, 13, 8, ' + a + ')';
    ctx.fillRect(0, 0, W, H);
  }

  function centerText(s, y, size, col) {
    ctx.font = 'bold ' + size + 'px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = INK;
    ctx.strokeText(s, W / 2, y);
    ctx.fillStyle = col;
    ctx.fillText(s, W / 2, y);
  }

  function drawOverlay() {
    if (state === 'menu') {
      dim(0.32);
      ctx.save();
      ctx.fillStyle = 'rgba(29, 19, 11, 0.86)';
      rr(100, H / 2 - 145, W - 200, 286, 18); ctx.fill();
      ctx.strokeStyle = CREAM; ctx.lineWidth = 3; ctx.stroke();
      ctx.restore();
      centerText('R A M P', H / 2 - 78, 64, PAPER);
      centerText('Гигантский монстр против города', H / 2 - 36, 20, LIGHT);
      centerText('Ходьба: ← → / A D · Прыжок/лезть: ↑ · Кулак: ПРОБЕЛ · Апперкот: ↑ + ПРОБЕЛ', H / 2 + 6, 14, CREAM);
      centerText('Рушите домики, жуйте фанатов, отбивайтесь от хейтеров', H / 2 + 32, 13, MID_LIGHT);
      centerText('Сносите все здания района — их 20, каждый сложнее предыдущего', H / 2 + 54, 13, MID_LIGHT);
      if (best > 0) centerText('РЕКОРД: ' + best + ' · АЧИВКИ: ' + achieved.length + '/' + ACH.length, H / 2 + 128, 14, LIGHT);
      if (Math.floor(time * 2) % 2 === 0) centerText('Нажмите ENTER или ПРОБЕЛ · на экране — касанием', H / 2 + 104, 17, PAPER);
    } else if (state === 'over') {
      dim(0.62);
      centerText('ГОРОД ПОБЕДИЛ', H / 2 - 58, 42, PAPER);
      centerText('СЧЁТ: ' + score, H / 2 - 10, 24, CREAM);
      centerText('РЕКОРД: ' + best, H / 2 + 24, 18, LIGHT);
      if (Math.floor(time * 2) % 2 === 0) centerText('ENTER — заново', H / 2 + 80, 19, PAPER);
    } else if (state === 'clear') {
      centerText('ГОРОД РАЗРУШЕН! +' + 1000 * level, H / 2 - 40, 32, PAPER);
    }
    if (paused && state === 'play') {
      dim(0.5);
      centerText('ПАУЗА', H / 2 - 10, 36, PAPER);
      centerText('P — продолжить', H / 2 + 30, 16, CREAM);
    }
  }

  // --- Плёночное зерно и случайные вертикальные царапины ---
  function drawFilmGrain() {
    ctx.save();
    ctx.globalAlpha = calm ? 0.25 : 0.55;
    const ox = -Math.floor(Math.random() * grainCanvas.width);
    const oy = -Math.floor(Math.random() * grainCanvas.height);
    for (let x = ox; x < W; x += grainCanvas.width) {
      for (let y = oy; y < H; y += grainCanvas.height) {
        ctx.drawImage(grainCanvas, x, y);
      }
    }
    // Редкие тонкие царапины кинохроники
    if (!calm && Math.random() < 0.28) {
      const sx = Math.random() * W;
      ctx.strokeStyle = 'rgba(255, 243, 212, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx + rand(-3, 3), H); ctx.stroke();
    }
    ctx.restore();
  }

  function draw() {
    // Тёплое винтажное сепия-небо с мягким солнцем
    ctx.fillStyle = grad(0, 0, 0, H, [[0, '#5a432b'], [0.42, '#9e7f54'], [0.78, '#d9be8d'], [1, '#f0d8a8']]);
    ctx.fillRect(0, 0, W, H);
    if (cfg.tint) {                              // тон района: закат, рассвет, дым или ночь
      ctx.fillStyle = TINTS[cfg.tint];
      ctx.fillRect(0, 0, W, H);
    }

    const sunX = W - 145, sunY = 105;
    const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 150);
    glow.addColorStop(0, 'rgba(255, 243, 212, 0.85)');
    glow.addColorStop(1, 'rgba(255, 243, 212, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 155, sunY - 155, 310, 310);

    ctx.fillStyle = PAPER;
    ctx.strokeStyle = MID_DARK;
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    cloud(130, 105, 0.9); cloud(420, 72, 0.65); cloud(710, 140, 0.8); cloud(850, 205, 0.55); cloud(300, 190, 0.45);

    // Дальние холмы
    ctx.fillStyle = '#8b6d46';
    ctx.beginPath(); ctx.moveTo(0, GROUND - 35);
    for (let x = 0; x <= W; x += 80) {
      ctx.quadraticCurveTo(x + 40, GROUND - 95 + Math.sin(x * 0.012) * 12, x + 80, GROUND - 38);
    }
    ctx.lineTo(W, GROUND); ctx.lineTo(0, GROUND); ctx.fill();

    // Параллакс-горизонт
    for (const b of sky1) {
      const sx = b.x - camX * 0.22;
      if (sx + b.w < 0 || sx > W) continue;
      ctx.fillStyle = '#7b5f3c';
      rr(sx, GROUND - b.h, b.w, b.h, 3); ctx.fill();
    }
    for (const b of sky2) {
      const sx = b.x - camX * 0.48;
      if (sx + b.w < 0 || sx > W) continue;
      ctx.fillStyle = '#5c4328';
      rr(sx, GROUND - b.h, b.w, b.h, 3); ctx.fill();
      let iy = 0;
      for (let wy = GROUND - b.h + 17; wy < GROUND - 12; wy += 22, iy++) {
        let ix = 0;
        for (let wx = sx + 9; wx < sx + b.w - 8; wx += 18, ix++) {
          ctx.fillStyle = (((ix * 7 + iy * 13 + Math.floor(b.x)) % 5) < 2) ? 'rgba(255, 243, 212, 0.45)' : 'rgba(217, 190, 141, 0.22)';
          rr(wx, wy, 7, 10, 1); ctx.fill();
        }
      }
    }

    // Дымка у земли
    ctx.fillStyle = 'rgba(242, 225, 188, 0.2)';
    ctx.fillRect(0, GROUND - 32, W, 32);

    const shx = shakeT > 0 ? (Math.random() - 0.5) * 2 * shakeMag : 0;
    const shy = shakeT > 0 ? (Math.random() - 0.5) * 2 * shakeMag : 0;
    ctx.save();
    ctx.translate(-camX + shx, shy);
    drawWorld();
    ctx.restore();

    drawHUD();
    drawOverlay();
    drawFilmGrain();

    if (flashT > 0) {
      ctx.fillStyle = 'rgba(255, 243, 212, ' + Math.min(0.4, flashT * 1.8) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  function onAction() {
    if (state === 'menu' || state === 'over') {
      score = 0;
      level = 1;
      lives = 3;
      runMaxHp = 100;
      run = { fans: 0, soldiers: 0, tanks: 0, heliAir: 0 };
      paused = false;
      startLevel(1);
      state = 'play';
      // Перки заработаны по общей статистике за всё время и остаются активными в новой игре
      const perksOn = Object.keys(PERKS).filter((id) => perkOn(id)).map((id) => PERKS[id].title);
      if (perksOn.length) toast('ПЕРКИ АКТИВНЫ: ' + perksOn.join(' · '));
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

  // Пауза, когда окно теряет фокус или вкладка скрыта
  addEventListener('blur', () => { if (state === 'play') paused = true; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') paused = true; });

  // Клавиши M и C — звук и эффекты
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyM') toggleMute();
    if (e.code === 'KeyC') toggleCalm();
  });

  // Сенсорные кнопки: удерживаемые флаги клавиш (та же логика, что у клавиатуры)
  // Кнопка паузы на телефоне: разовое нажатие P
  document.querySelectorAll('[data-action="pause"]').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' }));
    });
  });
  document.querySelectorAll('[data-key]').forEach((btn) => {
    const code = btn.dataset.key;
    const on = (e) => {
      e.preventDefault();
      keys[code] = true;
      btn.classList.add('on');
      audioInit();
      if (state !== 'play') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
    };
    const off = (e) => { e.preventDefault(); keys[code] = false; btn.classList.remove('on'); };
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointerleave', off);
    btn.addEventListener('pointercancel', off);
  });
  // Касание по экрану в меню и на экране «игра окончена» запускает игру
  document.getElementById('game').addEventListener('pointerdown', () => {
    audioInit();
    if (state !== 'play') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
  });

  // --- Джойстик: аналоговое движение (влево/вправо/вверх/вниз) ---
  const joy = document.getElementById('joy');
  if (joy) {
    const knob = joy.querySelector('.knob');
    let joyId = null;
    const dead = 14;
    const setKeys = (dx, dy) => {
      keys['ArrowLeft'] = dx < -dead;
      keys['ArrowRight'] = dx > dead;
      keys['ArrowUp'] = dy < -dead * 1.4;
      keys['ArrowDown'] = dy > dead * 1.4;
      if (knob) knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    };
    const move = (e) => {
      const r = joy.getBoundingClientRect();
      let dx = e.clientX - (r.left + r.width / 2);
      let dy = e.clientY - (r.top + r.height / 2);
      const max = r.width / 2 - 12;
      const dist = Math.hypot(dx, dy);
      if (dist > max) { dx = dx / dist * max; dy = dy / dist * max; }
      setKeys(dx, dy);
    };
    const end = (e) => {
      joyId = null;
      setKeys(0, 0);
      if (knob) knob.style.transform = '';
      try { joy.releasePointerCapture(e.pointerId); } catch (err) {}
    };
    joy.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      joyId = e.pointerId;
      try { joy.setPointerCapture(e.pointerId); } catch (err) {}
      audioInit();
      if (state !== 'play') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
      move(e);
    });
    joy.addEventListener('pointermove', (e) => { if (joyId === e.pointerId) move(e); });
    joy.addEventListener('pointerup', end);
    joy.addEventListener('pointercancel', end);
  }

  // --- Полный экран и горизонтальный режим ---
  const btnFs = document.getElementById('btn-fs');
  const toggleFullscreen = () => {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (!fsEl) {
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) {
        const p = req.call(el);
        if (p && p.catch) p.catch(() => { document.body.classList.toggle('fs', !document.body.classList.contains('fs')); });
      } else {
        document.body.classList.toggle('fs');
      }
      document.body.classList.add('fs');
      try {
        const so = screen.orientation;
        if (so && so.lock) so.lock('landscape').catch(() => {});
      } catch (err) {}
      audioInit();
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) exit.call(document);
      document.body.classList.remove('fs');
    }
  };
  if (btnFs) btnFs.addEventListener('click', toggleFullscreen);
  document.querySelectorAll('[data-fs]').forEach((b) => b.addEventListener('click', toggleFullscreen));
  document.addEventListener('fullscreenchange', () => {
    document.body.classList.toggle('fs', !!document.fullscreenElement);
  });
  document.addEventListener('webkitfullscreenchange', () => {
    document.body.classList.toggle('fs', !!document.webkitFullscreenElement);
  });

  // Кнопки звука и эффектов
  document.getElementById('btn-mute').addEventListener('click', toggleMute);
  document.getElementById('btn-calm').addEventListener('click', toggleCalm);
  applySettings();
  updateAchPanel();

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
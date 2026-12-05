/* Dynasty Draft: online 1v1.
   NET  = the connection (Firebase Realtime Database, or a same-browser stand-in for testing with ?net=local).
   ONL  = the game rules both phones run. Every change is a transaction on one shared room object, so the two
          phones can never disagree: each action checks the room is in the state it expects, or does nothing.
   The room lives at rooms/<CODE>. Players are "a" (created the room) and "b" (joined). */
(function (root) {
  "use strict";

  /* ---------------- connection ---------------- */
  const clean = x => JSON.parse(JSON.stringify(x));          // Firebase rejects undefined values
  function localBackend() {
    // Two tabs of the same browser share localStorage; the "storage" event tells the other tab about changes.
    const key = c => "dd-room:" + c, subs = {};
    const read = c => { try { return JSON.parse(localStorage.getItem(key(c))); } catch (e) { return null; } };
    addEventListener("storage", e => {
      if (!e.key || !e.key.startsWith("dd-room:")) return;
      const c = e.key.slice(8); (subs[c] || []).forEach(f => f(read(c)));
    });
    return {
      name: "local",
      async init() { return "u" + Math.random().toString(36).slice(2, 10); },
      now: () => Date.now(),
      async get(c) { return read(c); },
      async txn(c, fn) {
        const cur = read(c), nx = fn(cur);
        if (nx === undefined) return { ok: false, room: cur };
        localStorage.setItem(key(c), JSON.stringify(clean(nx)));
        (subs[c] || []).forEach(f => f(read(c)));
        return { ok: true, room: read(c) };
      },
      watch(c, f) { (subs[c] = subs[c] || []).push(f); setTimeout(() => f(read(c)), 0); return () => { subs[c] = subs[c].filter(x => x !== f); }; }
    };
  }
  function loadScript(src) {
    return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("Couldn't load " + src)); document.head.appendChild(s); });
  }
  function firebaseBackend(cfg) {
    let db = null, offset = 0;
    const V = "10.12.5", base = `https://www.gstatic.com/firebasejs/${V}/`;
    return {
      name: "firebase",
      async init() {
        if (!root.firebase || !root.firebase.database) {
          await loadScript(base + "firebase-app-compat.js");
          await loadScript(base + "firebase-auth-compat.js");
          await loadScript(base + "firebase-database-compat.js");
        }
        const app = root.firebase.apps.length ? root.firebase.app() : root.firebase.initializeApp(cfg);
        const cred = await app.auth().signInAnonymously();
        db = app.database();
        db.ref(".info/serverTimeOffset").on("value", s => { offset = s.val() || 0; });
        return cred.user.uid;
      },
      now: () => Date.now() + offset,
      async get(c) { const s = await db.ref("rooms/" + c).get(); return s.val(); },
      async txn(c, fn) {
        // Firebase may call fn first with a cached (possibly empty) copy and again with the server's; fn is pure, so that's fine
        // A null first call can just mean "not cached yet": answering null makes Firebase retry with the real room
        const res = await db.ref("rooms/" + c).transaction(cur => { const nx = fn(cur); if (nx === undefined) return cur === null ? null : undefined; return clean(nx); }, undefined, true);      // true: show the change on this phone at once, confirm in the background
        return { ok: res.committed, room: res.snapshot.val() };
      },
      watch(c, f) { const ref = db.ref("rooms/" + c), h = s => f(s.val()); ref.on("value", h); return () => ref.off("value", h); }
    };
  }
  const NET = {
    backend: null, uid: null,
    available() { return !!(root.FIREBASE_CONFIG || /[?&]net=local/.test(location.search)); },
    async connect() {
      if (this.backend) return this.uid;
      this.backend = /[?&]net=local/.test(location.search) || !root.FIREBASE_CONFIG ? localBackend() : firebaseBackend(root.FIREBASE_CONFIG);
      this.uid = await this.backend.init();
      return this.uid;
    },
    now() { return this.backend ? this.backend.now() : Date.now(); }
  };

  /* ---------------- rules ---------------- */
  const T = { spinWait: 15000, anim: 2600, reAnim: 1800, pick: 10000, firstPlan: 45000, plan: 20000, grace: 5000, stale: 4000, reveal: 10000, tip: 3500 };
  const FAST = typeof location !== "undefined" && /[?&]fast=1/.test(location.search);
  if (FAST) for (const k in T) T[k] = Math.round(T[k] / 5);   // test mode only
  // Timers the host can choose in the lobby (seconds; the first value of each is not the default, see DEFAULTS)
  const TIMER_CHOICES = { pick: [10, 15, 20, 30, 45, 60], first: [30, 45, 60, 90], plan: [15, 20, 30, 45, 60] };
  const TIMER_DEFAULTS = { pick: 20, first: 60, plan: 30 };
  const sec = (R, k) => {                                     // the room's choice in ms (falls back to the default)
    const v = R && R.cfg && TIMER_CHOICES[k].includes(R.cfg[k]) ? R.cfg[k] : TIMER_DEFAULTS[k];
    return Math.round(v * 1000 / (FAST ? 5 : 1));
  };
  const tPick = R => sec(R, "pick"), tSpin = R => Math.max(T.spinWait, sec(R, "pick"));   // time to press Spin: 15 s, or the pick time if longer
  const tFirst = R => sec(R, "first"), tPlan = R => sec(R, "plan");
  const SLOTS = ["PG", "SG", "SF", "PF", "C", "6TH"];
  const other = w => (w === "a" ? "b" : "a");
  const snake = first => { const s = other(first), o = []; for (const pair of [[first, s], [s, first], [first, s], [s, first], [first, s], [s, first]]) o.push(...pair); return o; };
  const CODE_CHARS = "0123456789";                            // 4-digit codes, easy to read out and type
  const newCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");

  // Firebase drops empty objects and arrays, so every read is normalised back to the full shape
  function norm(R) {
    if (!R) return R;
    R.players = R.players || {}; R.L = R.L || {}; R.L.a = R.L.a || {}; R.L.b = R.L.b || {};
    R.re = R.re || { a: { team: 3, era: 3 }, b: { team: 3, era: 3 } };
    R.pu = R.pu || {}; for (const w of ["a", "b"]) R.pu[w] = Object.assign({ double: 0, trade: 0, prime: 0, block: 0 }, R.pu[w] || {});
    R.seq = R.seq || []; R.log = R.log || []; R.cfg = Object.assign({ coach: true }, TIMER_DEFAULTS, R.cfg || {}); R.tally = Object.assign({ a: 0, b: 0 }, R.tally || {});
    if (R.series) {
      const z = R.series; z.st = z.st || {}; z.st.games = z.st.games || []; z.st.events = z.st.events || [];
      z.st.w = z.st.w || 0; z.st.l = z.st.l || 0; z.st.myPress = z.st.myPress || 0; z.st.opPress = z.st.opPress || 0;
      z.plans = z.plans || {}; z.ready = z.ready || {}; z.scout = z.scout || {}; z.seen = z.seen || {};
      for (const w of ["a", "b"]) if (z.plans[w]) { z.plans[w].assign = z.plans[w].assign || {}; z.plans[w].match = z.plans[w].match || {}; z.plans[w].ids = z.plans[w].ids || {}; }
    }
    return R;
  }
  const lineupOf = (P, ids) => { const L = {}; for (const s of SLOTS) if (ids && ids[s] != null && P[ids[s]]) L[s] = P[ids[s]]; return L; };
  const takenPids = (P, R) => { const t = new Set(); for (const w of ["a", "b"]) for (const s in R.L[w]) { const p = P[R.L[w][s]]; if (p) t.add(p.pid); } return t; };
  // Players still available to draft (nobody can take a player already on either team)
  let AV = { key: null, list: null };
  function avail(P, R) {                                         // cached: the same list object keeps the engine's index warm
    const t = takenPids(P, R), key = [...t].sort().join();
    if (AV.key !== key || AV.n !== P.length) AV = { key, n: P.length, list: P.filter(p => !p.isPrime && !t.has(p.pid)) };
    return AV.list;
  }
  function spinFor(DD, P, R, who, rand) {
    const pool = avail(P, R), L = lineupOf(P, R.L[who]);
    for (let i = 0; i < 60; i++) { const s = DD.spin(pool, L, rand); if (s && DD.pool(pool, L, s.team, s.era).length) return s; }
    return DD.spin(pool, L, rand);
  }
  function respinFor(DD, P, R, who, kind, rand) {
    const pool = avail(P, R), L = lineupOf(P, R.L[who]), cur = R.turn.spin, seen = R.turn.seen || [cur.team + "|" + cur.era];
    return kind === "team" ? DD.respinTeam(pool, L, cur, rand, seen) : DD.respinEra(pool, L, cur, rand, seen);
  }
  function mixSeed(str) {                                       // FNV-1a hash + avalanche: similar strings, unrelated seeds
    let h = 2166136261;
    for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return (h >>> 0) % 2147483646 + 1;
  }
  const say = (R, t) => { R.log = [t].concat(R.log || []).slice(0, 8); };

  const ONL = {
    T, SLOTS, other, newCode, norm, lineupOf, avail, takenPids,
    // ver = the app version (APP_VERSION). Both phones must run the same one: different versions can simulate the
    // same game differently, so start() refuses until they match (v1.8.2). Rooms from older apps have no ver.
    create(code, uid, name, ver) {
      // a code can be reused once its old game has finished or gone stale (6 hours)
      return R => R && !(R.phase === "done" || R.phase === "left" || Date.now() - (R.at || 0) > 6 * 3600e3) ? undefined : { v: 1, code, at: Date.now(), phase: "lobby", players: { a: { uid, name, ver: ver || null } }, L: { a: {}, b: {} },
        re: { a: { team: 3, era: 3 }, b: { team: 3, era: 3 } }, pu: {}, seq: [], log: [], cfg: { coach: true } };
    },
    join(uid, name, ver) {
      return R => {
        R = norm(R); if (!R) return undefined;
        if (R.players.a && R.players.a.uid === uid) return undefined;          // already the host
        if (R.players.b && R.players.b.uid !== uid) return undefined;          // room full
        if (R.players.b && R.players.b.uid === uid) return undefined;          // already joined
        R.players.b = { uid, name, ver: ver || null }; say(R, `${name} joined`); return R;
      };
    },
    // A player who refreshed onto a newer version updates the version shown in the lobby
    setVer(who, ver) { return R => { R = norm(R); if (!R || R.phase !== "lobby" || !R.players[who] || R.players[who].ver === ver) return undefined; R.players[who].ver = ver; return R; }; },
    sameVer(R) { return !!(R && R.players.a && R.players.b && R.players.a.ver && R.players.a.ver === R.players.b.ver); },
    // Host's choice in the lobby: coach every game, or let the teams play it out on Coach's pick
    setCoach(on) { return R => { R = norm(R); if (!R || R.phase !== "lobby") return undefined; R.cfg.coach = !!on; return R; }; },
    // Host's choice in the lobby: pick time, plan time before game 1, plan time between games (seconds, from the presets)
    setTimer(k, v) { return R => { R = norm(R); v = +v; if (!R || R.phase !== "lobby" || !TIMER_CHOICES[k] || !TIMER_CHOICES[k].includes(v)) return undefined; R.cfg[k] = v; return R; }; },
    start(now, rand) {
      return R => {
        R = norm(R); if (!R || R.phase !== "lobby" || !R.players.b || !ONL.sameVer(R)) return undefined;
        R.first = rand() < 0.5 ? "a" : "b"; R.seq = snake(R.first); R.phase = "draft"; R.pickNo = 0;
        R.turn = { who: R.seq[0], spin: null, n: 0, left: 1, deadline: now + tSpin(R) };
        say(R, `${R.players[R.first].name} picks first`); return R;
      };
    },
    spin(DD, P, who, now, rand) {
      return R => {
        R = norm(R); if (!R || R.phase !== "draft" || R.turn.who !== who || R.turn.spin) return undefined;
        R.turn.spin = spinFor(DD, P, R, who, rand); R.turn.seen = [R.turn.spin.team + "|" + R.turn.spin.era]; R.turn.n++; R.turn.deadline = now + T.anim + tPick(R); R.turn.blocked = R.turn.blocked || 0;
        return R;
      };
    },
    respin(DD, P, who, kind, now, rand) {
      return R => {
        R = norm(R); if (!R || R.phase !== "draft" || R.turn.who !== who || !R.turn.spin || !(R.re[who][kind] > 0)) return undefined;
        const s = respinFor(DD, P, R, who, kind, rand); if (!s) return undefined;
        R.turn.seen = (R.turn.seen || [R.turn.spin.team + "|" + R.turn.spin.era]).concat(s.team + "|" + s.era);
        R.re[who][kind]--; R.turn.spin = s; R.turn.n++; R.turn.kind = kind; R.turn.deadline = now + T.reAnim + tPick(R);
        return R;
      };
    },
    // Block: force the opponent's spin to a new team (it costs them nothing, once per draft)
    block(DD, P, by, now, rand) {
      return R => {
        R = norm(R); const who = other(by);
        if (!R || R.phase !== "draft" || R.turn.who !== who || !R.turn.spin || R.pu[by].block || R.turn.blocked) return undefined;
        const s = respinFor(DD, P, R, who, "team", rand); if (!s) return undefined;
        R.turn.seen = (R.turn.seen || [R.turn.spin.team + "|" + R.turn.spin.era]).concat(s.team + "|" + s.era);
        R.pu[by].block = 1; R.turn.blocked = 1; R.turn.spin = s; R.turn.n++; R.turn.kind = "team"; R.turn.deadline = now + T.reAnim + tPick(R);
        say(R, `${R.players[by].name} blocked the spin`); return R;
      };
    },
    // Double pick: two picks from this spin; your next turn is used up so both finish with six
    double(DD, P, who, now) {
      return R => {
        R = norm(R); if (!R || R.phase !== "draft" || R.turn.who !== who || R.pu[who].double || R.turn.left !== 1) return undefined;
        if (DD.open(lineupOf(P, R.L[who])).length < 2) return undefined;
        const i = R.seq.indexOf(who, 1); if (i < 0) return undefined;
        R.seq.splice(i, 1); R.pu[who].double = 1; R.turn.left = 2; R.turn.dbl = 1;
        if (R.turn.spin && now) R.turn.deadline = now + tPick(R);     // a fresh pick clock for the two picks
        return R;
      };
    },
    trade(P, who, slot, now) {
      return R => {
        R = norm(R); if (!R || R.phase !== "draft" || R.turn.who !== who || R.pu[who].trade || R.L[who][slot] == null) return undefined;
        const p = P[R.L[who][slot]]; delete R.L[who][slot]; R.pu[who].trade = 1; R.seq.push(who);   // one extra turn to refill
        if (R.turn.spin && now) R.turn.deadline = now + tPick(R);     // fresh clock after clearing the spot
        say(R, `${R.players[who].name} traded ${p ? p.name : "a player"}`); return R;
      };
    },
    move(DD, P, who, from, to) {
      return R => {
        R = norm(R); if (!R || R.phase !== "draft") return undefined;
        const L = R.L[who], a = P[L[from]], o = L[to] != null ? P[L[to]] : null;
        if (!a || !DD.fits(a, to) || (o && !DD.fits(o, from))) return undefined;
        const t = L[to]; L[to] = L[from]; if (t != null) L[from] = t; else delete L[from]; return R;
      };
    },
    place(DD, P, who, id, slot, now) {
      return R => {
        R = norm(R); if (!R || R.phase !== "draft" || R.turn.who !== who || !R.turn.spin) return undefined;
        const p = P[id], sp = R.turn.spin; if (!p || R.L[who][slot] != null || !DD.fits(p, slot)) return undefined;
        const base = p.isPrime ? P.find(q => !q.isPrime && q.pid === p.pid && q.team === sp.team && q.era === sp.era) : p;
        if (!base || base.team !== sp.team || base.era !== sp.era || takenPids(P, R).has(p.pid)) return undefined;
        if (p.isPrime) { if (R.pu[who].prime) return undefined; R.pu[who].prime = 1; }
        R.L[who][slot] = id; R.turn.left--;
        say(R, `${R.players[who].name} took ${p.name}${p.isPrime ? " (prime)" : ""}`);
        return ONL._after(DD, P, R, who, now);
      };
    },
    _after(DD, P, R, who, now) {
      const L = lineupOf(P, R.L[who]);
      if (R.turn.left > 0 && DD.open(L).length && DD.pool(avail(P, R), L, R.turn.spin.team, R.turn.spin.era).length) {
        R.turn.deadline = now + tPick(R); return R;                  // second pick of a double, fresh clock
      }
      if (R.turn.left > 0 && DD.open(L).length) { R.turn.spin = null; R.turn.deadline = now + tSpin(R); return R; }   // nobody left here: spin again
      R.seq.shift(); R.pickNo++;
      while (R.seq.length && !DD.open(lineupOf(P, R.L[R.seq[0]])).length) R.seq.shift();
      if (!R.seq.length) return ONL._toSeries(DD, P, R, now);
      R.turn = { who: R.seq[0], spin: null, n: (R.turn.n || 0) + 1, left: 1, deadline: now + tSpin(R) };
      return R;
    },
    // Out of time: spin for them if they haven't, otherwise take the best player who fits
    timeout(DD, P, who, now, rand) {
      return R => {
        R = norm(R); if (!R || R.phase !== "draft" || R.turn.who !== who || now < R.turn.deadline) return undefined;
        if (!R.turn.spin) { R.turn.spin = spinFor(DD, P, R, who, rand); R.turn.seen = [R.turn.spin.team + "|" + R.turn.spin.era]; R.turn.n++; R.turn.deadline = now + T.anim + tPick(R); return R; }
        const L = lineupOf(P, R.L[who]), open = DD.open(L);
        const best = DD.pool(avail(P, R), L, R.turn.spin.team, R.turn.spin.era).sort((x, y) => y.ovr - x.ovr)[0];
        if (!best) { R.turn.spin = null; R.turn.deadline = now + tSpin(R); return R; }
        // his own position if one is open, else wherever he's worth most after the out-of-position cost
        const slot = open.filter(s => s !== "6TH").find(s => DD.native(best, s))
          || open.map(s => [s, s === "6TH" ? 0.4 * best.ovr : best.ovr + DD.slotCost(best, s).v]).sort((x, y) => y[1] - x[1])[0][0];
        R.L[who][slot] = best.id; R.turn.left--; say(R, `${R.players[who].name} ran out of time: ${best.name}`);
        return ONL._after(DD, P, R, who, now);
      };
    },

    /* ---------- the series ---------- */
    power(DD, L) { return DD.rate(L).power + DD.outOfPosition(L).v; },
    sideLineup(P, R, w) { const z = R.series, ids = z && z.plans[w] && Object.keys(z.plans[w].ids).length ? z.plans[w].ids : R.L[w]; return lineupOf(P, ids); },
    _toSeries(DD, P, R, now) {
      R.phase = "series";
      const La = lineupOf(P, R.L.a), Lb = lineupOf(P, R.L.b);
      const pa = DD.coachPlan(La, Lb), pb = DD.coachPlan(Lb, La);
      pa.ids = { ...R.L.a }; pb.ids = { ...R.L.b };
      const home = other(R.first);                                 // the second picker gets home court
      const coach = R.cfg.coach !== false;
      R.series = { gameNo: 0, plans: { a: pa, b: pb }, ready: coach ? { a: 0, b: 0 } : { a: 1, b: 1 }, scout: { a: 0, b: 0 }, home,
        deadline: now + (coach ? tFirst(R) : T.tip), revealUntil: 0,
        st: { games: [], w: 0, l: 0, home: home === "a", myPress: 0, opPress: 0, events: [] } };
      say(R, coach ? "Draft complete. Set your game plan for game 1." : "Draft complete. Tip-off!");
      return R;
    },
    submit(who, plan, ready) {
      return R => {
        R = norm(R); if (!R || R.phase !== "series") return undefined;
        R.series.plans[who] = plan; if (ready) R.series.ready[who] = 1; return R;
      };
    },
    // "OK" on the result screen: once both players have tapped it, skip the rest of the wait
    dismiss(who, gameNo, now) {
      return R => {
        R = norm(R); if (!R || R.phase !== "series") return undefined;
        const z = R.series; if (z.gameNo !== gameNo || z.seen[who] || now >= (z.revealUntil || 0)) return undefined;
        z.seen[who] = 1;
        if (z.seen.a && z.seen.b) { const cut = z.revealUntil - now; z.revealUntil = now; z.deadline -= cut; }
        return R;
      };
    },
    TIMER_CHOICES, TIMER_DEFAULTS,
    scout(who) {
      return R => { R = norm(R); if (!R || R.phase !== "series" || R.series.scout[who]) return undefined;
        const z = R.series, op = other(who);
        z.scout[who] = { after: z.st.games.length, locked: z.ready[op] ? 1 : 0, plan: JSON.parse(JSON.stringify(z.plans[op] || {})) };   // their plan at THIS moment
        say(R, `${R.players[who].name} used Scout`); return R; };
    },
    // Play the next game when both are locked in, or when the clock has run out (with a short grace for late submits)
    play(DD, P, now, gameNo) {
      return R => {
        R = norm(R); if (!R || R.phase !== "series") return undefined;
        const z = R.series; if (z.gameNo !== gameNo) return undefined;
        const coach = R.cfg.coach !== false;
        if (now < (z.revealUntil || 0)) return undefined;                                   // still showing the last result
        if (!(coach && z.ready.a && z.ready.b) && now < z.deadline + (coach ? T.grace : 0)) return undefined;   // 5 s extra to lock in
        const La = ONL.sideLineup(P, R, "a"), Lb = ONL.sideLineup(P, R, "b");
        const A = { L: La, base: ONL.power(DD, La), plan: z.plans.a }, B = { L: Lb, base: ONL.power(DD, Lb), plan: z.plans.b };
        // Each game needs its own unrelated random numbers. The engine's generator gives nearly the same first number
        // for neighbouring seeds, so the seed is scrambled first (otherwise game 1's winner tends to sweep).
        const r = DD.rng(mixSeed(R.code + "#" + (R.round || 1) + "#" + gameNo)); r(); r(); r();
        DD.playDuel(z.st, A, B, r);
        // v1.9.1: with coaching off, the team that just lost has its coach adjust for the next game (own random numbers)
        if (!coach && z.st.w < 4 && z.st.l < 4 && DD.adjustAfterLoss) {
          const ra = DD.rng(mixSeed(R.code + "#" + (R.round || 1) + "#" + gameNo + "#adj")); ra(); ra(); ra();
          const adj = DD.adjustAfterLoss(z.st, A, B, ra);
          z.plans.a = A.plan; z.plans.b = B.plan;
          if (adj) z.st.events.push({ after: z.st.games.length, side: adj.side, changes: adj.changes });
        }
        z.gameNo++; z.revealUntil = now + T.reveal; z.seen = { a: 0, b: 0 }; z.ready = coach ? { a: 0, b: 0 } : { a: 1, b: 1 };
        if (z.st.w === 4 || z.st.l === 4) { R.phase = "done"; R.winner = z.st.w === 4 ? "a" : "b"; R.tally[R.winner]++; say(R, `${R.players[R.winner].name} wins the series ${Math.max(z.st.w, z.st.l)}-${Math.min(z.st.w, z.st.l)}`); }
        else z.deadline = z.revealUntil + (coach ? tPlan(R) : 0);   // the result is shown first, then the between-games time to adjust
        return R;
      };
    },
    rematch() {
      return R => {
        R = norm(R); if (!R || R.phase !== "done") return undefined;
        R.phase = "lobby"; R.L = { a: {}, b: {} }; R.re = { a: { team: 3, era: 3 }, b: { team: 3, era: 3 } }; R.pu = {};
        R.seq = []; delete R.series; delete R.turn; delete R.winner; delete R.resigned; R.round = (R.round || 1) + 1; say(R, "Rematch! Waiting for the host to start."); return R;
      };
    },
    // Resign: the other side wins on the spot (draft or series)
    resign(who) {
      return R => {
        R = norm(R); if (!R || !(R.phase === "draft" || R.phase === "series")) return undefined;
        R.phase = "done"; R.winner = other(who); R.resigned = who; R.tally[R.winner]++;
        say(R, `${R.players[who].name} resigned. ${R.players[R.winner].name} wins.`); return R;
      };
    },
    leave(who) { return R => { R = norm(R); if (!R || R.phase === "done" || R.phase === "left") return undefined; R.phase = "left"; R.leaver = who; return R; }; }
  };

  root.NET = NET; root.ONL = ONL;
})(typeof window !== "undefined" ? window : globalThis);

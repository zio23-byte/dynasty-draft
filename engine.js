/* Dynasty Draft engine: scoring, chemistry, spins and season simulation.
   Pure functions; works in the browser (window.DD) and in Node (module.exports). */
(function (root) {
  const CONFIG = {
    respins: { team: 3, era: 3 },      // free respins for the whole draft
    slots: ["PG", "SG", "SF", "PF", "C", "6TH"],
    statScale: 0.55, statBase: 9,       // compresses the stat gap so role players and intangibles matter
    softCap: 20, softRate: 0.35,        // diminishing returns: box value above 20 counts at 35%
    impactWeight: 0.6,                  // weight of advanced impact (BPM + WS/48)
    benchWeight: 0.4,                   // 6th man counts at 40%
    pedigreeWeight: 0.6,
    chemModel: 2,                       // 2 = role coverage graded against real NBA rosters (see chemistry())
    league: { mean: 97, sd: 5, k: 22, kLow: 10, cap: 0.99 } // fitted to 13 real teams from the 72-win Bulls to the 11-win 92-93 Mavericks (avg error ~5 wins)
  };
  const ERAS = [1960, 1970, 1980, 1990, 2000, 2010, 2020];
  // Reference only: decade pace averages. Real per-season pace is applied in tools/build_players.py.

  const PACE = { 1960: 124, 1970: 108, 1980: 101.1, 1990: 93.3, 2000: 91.3, 2010: 95.3, 2020: 98.8 };
  const PACE_STD = 100; // every stat line is rescaled to a 100-possession game
  const W = { pts: 0.344, reb: 0.63, ast: 0.617, stl: 1.139, blk: 1.252 };
  const ROLE = { A: "Alpha scorer", P: "Playmaker", S: "Shooter", R: "Rim protector", D: "Stopper",
                 B: "Rebounder", G: "Glue guy", C: "Clutch", L: "Leader" };

  // Row format is written by tools/build_players.py (see the header of players.js).
  function build(rows) {
    return rows.map((r, i) => {
      const pos = r[3].split("/");
      const big = pos.includes("C") || pos.includes("PF");
      const pf = r[29] || 1;
      const est = r[7] == null || r[8] == null;
      const p = {
        id: i, pid: r[30] || r[0], name: r[0], team: r[1], era: r[2], pos,
        pts: r[4], reb: r[5], ast: r[6],
        stl: r[7] == null ? 1.0 : r[7], blk: r[8] == null ? (big ? 1.2 : 0.35) : r[8],
        adj: { pts: r[9], reb: r[10], ast: r[11],
               stl: r[12] == null ? 1.0 * pf : r[12], blk: r[13] == null ? (big ? 1.2 : 0.35) * pf : r[13] },
        est, pace: pf, hof: !!r[14], as: r[15], rings: r[16], mvp: r[17], dpoy: r[18],
        roles: (r[19] || "").split("").filter(Boolean),
        ws48: r[20], bpmEst: r[21] == null, fmvp: r[22], an1: r[23], an2: r[24], an3: r[25], ad1: r[26], ad2: r[27], g: r[28], dbpm: r[31] == null ? null : r[31], mask: r[32] || 0, season: r[33] || null
      };
      p.bpm = r[21] == null ? Math.round(50 * (p.ws48 - 0.10) * 10) / 10 : r[21];
      p.raw = W.pts * p.adj.pts + W.reb * p.adj.reb + W.ast * p.adj.ast + W.stl * p.adj.stl + W.blk * p.adj.blk;
      p.soft = p.raw <= CONFIG.softCap ? p.raw : CONFIG.softCap + CONFIG.softRate * (p.raw - CONFIG.softCap);
      p.box = CONFIG.statBase + CONFIG.statScale * p.soft;
      p.impact = 0.5 * p.bpm + 30 * (p.ws48 - 0.10);
      p.talent = p.box + CONFIG.impactWeight * p.impact;
      // Rings are credited by stature (All-Star and All-NBA selections): stars get full credit, role players 10%.
      p.stature = Math.max(0.1, Math.min(1, p.as / 8 + p.an1 / 10 + p.an2 / 15));
      const allNBA = Math.min(1.8, 0.15 * p.an1 + 0.10 * p.an2 + 0.05 * p.an3);
      const allDef = Math.min(1.0, 0.10 * p.ad1 + 0.05 * p.ad2);
      // Accolades are those earned during this stint only (Hall of Fame is career-long, so it is not counted).
      p.pedigree = Math.min(p.as, 15) * 0.15 + Math.min(p.mvp, 3) * 0.7 + Math.min(p.dpoy, 2) * 0.4 +
                   Math.min(p.fmvp, 3) * 0.4 + allNBA + allDef + Math.min(p.rings, 5) * 0.35 * p.stature;
      p.ovr = p.talent + CONFIG.pedigreeWeight * p.pedigree;
      return p;
    });
  }

  const has = (p, r) => p.roles.includes(r);
  const who = (ps) => ps.map(p => p.name.split(" ").slice(-1)[0]).join(", ");

  function chemistry(lineup) {
    const st = CONFIG.slots.slice(0, 5).map(s => lineup[s]).filter(Boolean);
    const all = CONFIG.slots.map(s => lineup[s]).filter(Boolean);
    const six = lineup["6TH"];
    const notes = [];
    const add = (v, label, keep) => { if (v || keep) notes.push({ v, label }); };
    const f = r => st.filter(p => has(p, r));

    // Role coverage is graded against real NBA rosters (1961-2026): almost every real team has a decent passer,
    // a shot-blocker and a rebounder, so only lineups thinner than ~90-98% of real teams are penalised,
    // and the bonus for having an elite one is modest (tested: these matter far less than talent).
    // A sixth man covers part of what the starters lack.
    const sh = f("S"), rp = f("R"), sd = f("D"), rb = f("B");
    const best = (k, ps) => ps.reduce((m, p) => Math.max(m, k(p)), 0);
    const nm = (k, ps) => ps.length ? ps.reduce((a, p) => (k(p) > k(a) ? p : a)).name.split(" ").slice(-1)[0] : "";
    const passK = p => p.adj.ast, rimK = p => (p.est && has(p, "R") ? Math.max(p.adj.blk, 2.2) : p.adj.blk), rebK = p => p.adj.reb;
    const grade = (key, val, sixVal, steps, labels, who_) => {
      // steps: [elite, good, thin, none] thresholds (per 100 possessions); labels: [elite, good, thin, none]
      const [e, gd, th, no] = steps;
      let v = val >= e ? 2 : val >= gd ? 1 : val >= th ? 0 : val >= no ? -1 : -4, label = v > 0 ? labels[v === 2 ? 0 : 1] : v < 0 ? labels[v === -1 ? 2 : 3] : null;
      if (v < 0 && six && sixVal > val) {
        const cov = sixVal >= gd ? 0.75 : sixVal >= th ? 0.5 : sixVal >= no && v === -4 ? 0.25 : 0;
        if (cov) { v = Math.round(v * (1 - cov) * 2) / 2; label += ` (${six.name.split(" ").slice(-1)[0]} helps off the bench)`; }
      }
      if (label) add(v, v > 0 ? `${label}: ${who_}` : label);
      else if (labels[4]) add(0, `${labels[4]}: ${who_}`, true);
    };
    if (CONFIG.chemModel === 2) {
      grade("pass", best(passK, st), six ? passK(six) : 0, [9, 6.5, 4, 3], ["Elite floor general", "Floor general", "Thin playmaking", "No one can run the offence", "Adequate playmaking"], nm(passK, st));
      grade("rim", best(rimK, st), six ? rimK(six) : 0, [2.5, 1.6, 0.8, 0.5], ["Elite rim protection", "Rim protection", "Soft at the rim", "Nobody protects the rim", "Adequate rim protection"], nm(rimK, st));
    } else {
      const pg = f("P");
      add(pg.length ? 3 : -4, pg.length ? `Floor general: ${who(pg)}` : "No playmaker to run the offence");
    }
    if (sh.length >= 4 && !rp.length && !rb.length) {
      const big6 = CONFIG.chemModel === 2 && six && (has(six, "R") || has(six, "B"));
      add(big6 ? -1 : -2.5, `All jump shots, nobody inside: ${who(sh)}` + (big6 ? ` (${six.name.split(" ").slice(-1)[0]} helps off the bench)` : ""));
    }
    else if (CONFIG.chemModel === 2) {
      let v = sh.length >= 3 ? 2 : sh.length === 2 ? 1 : sh.length === 1 ? 0 : -2;
      let label = sh.length >= 2 ? `Spacing: ${who(sh)}` : sh.length === 1 ? null : "No shooters, the paint is clogged";
      if (v < 0 && six && has(six, "S")) { v = -1; label += ` (${six.name.split(" ").slice(-1)[0]} helps off the bench)`; }
      if (label) add(v, label);
    }
    else add(sh.length >= 3 ? 3 : sh.length === 2 ? 2 : sh.length === 1 ? -1 : -4,
      sh.length >= 2 ? `Spacing: ${who(sh)}` : sh.length === 1 ? `Thin spacing: only ${who(sh)} can shoot` : "No shooters, the paint is clogged");
    if (CONFIG.chemModel !== 2) add(rp.length ? 3 : -4, rp.length ? `Rim protection: ${who(rp)}` : "Nobody protects the rim");
    // Perimeter defence is graded: lockdown stoppers earn a bonus; otherwise the guards' and wings' defensive
    // box plus/minus decides whether the D is fine, leaky or a real problem (eras without the stat count as average).
    const per = st.filter(p => p.pos.some(x => x === "PG" || x === "SG" || x === "SF"));
    const dv = per.map(p => p.dbpm == null ? 0 : p.dbpm);
    const avgD = dv.length ? dv.reduce((a, b) => a + b, 0) / dv.length : 0;
    let perimOK = sd.length > 0;
    if (sd.length) add(sd.length >= 2 ? 3 : 2, `Perimeter defence: ${who(sd)}`);
    else if (avgD >= -0.75) { perimOK = true; add(0, `Solid perimeter defence, no lockdown stopper (avg DBPM ${avgD >= 0 ? "+" : ""}${avgD.toFixed(1)})`, true); }
    else if (avgD >= -1.75) add(-1, `Leaky perimeter defence (avg DBPM ${avgD.toFixed(1)})`);
    else add(-3, `Nobody can guard the perimeter (avg DBPM ${avgD.toFixed(1)})`);
    const rimOK = CONFIG.chemModel === 2 ? best(rimK, all) >= 0.8 : rp.length > 0;
    if (!rimOK && !perimOK) add(-2, "Can't get stops inside or outside");
    if (CONFIG.chemModel === 2) {
      const rv = best(rebK, st), sv = six ? rebK(six) : 0;
      if (rv >= 13) add(1.5, `Owns the glass: ${nm(rebK, st)}`);
      else if (rv < 6.5) { const helped = sv >= 9; add(helped ? -0.5 : rv < 5.5 ? -2.5 : -1, "Loses the rebounding battle" + (helped ? ` (${six.name.split(" ").slice(-1)[0]} helps off the bench)` : "")); }
    } else add(rb.length ? 1.5 : -1.5, rb.length ? `Owns the glass: ${who(rb)}` : "Loses the rebounding battle");
    // Stars coexist when they can play off the ball; the clash comes from ball-dominant scorers who can't shoot
    const glue = all.filter(p => has(p, "G"));
    const alphas = st.filter(p => has(p, "A")), stoppers = alphas.filter(p => !has(p, "S") && !has(p, "R"));   // post bigs aren't perimeter ball-stoppers
    let pen = 0; const why = [];
    if (alphas.length >= 4) { pen += alphas.length - 3; why.push(`${alphas.length} alphas sharing one ball`); }
    if (stoppers.length >= 3) { pen += 2 * (stoppers.length - 2); why.push(`ball-dominant non-shooters: ${who(stoppers)}`); }
    if (pen) { const off = Math.min(pen, glue.length); add(-(pen - off), `Fit: ${why.join("; ")}${off ? " (glue guys help)" : ""}`); }
    if (glue.length) add(Math.min(4.5, 1.5 * glue.length), `Glue guys: ${who(glue)}`);
    const ld = all.filter(p => has(p, "L"));
    if (ld.length) add(ld.length > 1 ? 2.5 : 1.5, `Leadership: ${who(ld)}`);
    const cl = all.filter(p => has(p, "C"));
    if (cl.length) add(1.5, `Closer: ${who(cl.slice(0, 2))}`);
    // Real teammates: same franchise, same decade, and at least one season actually together
    const pairs = [];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++)
      if (all[i].team === all[j].team && all[i].era === all[j].era && (!all[i].mask || !all[j].mask || (all[i].mask & all[j].mask))) pairs.push([all[i], all[j]]);
    if (pairs.length) add(Math.min(6, 2 * pairs.length),
      `Real teammates: ${pairs.slice(0, 3).map(p => who(p).replace(", ", " & ")).join("; ")}`);
    const rings = all.reduce((s, p) => s + p.rings, 0);
    if (rings >= 10) add(1.5, `Championship DNA (${rings} rings)`);
    if (six && six.raw >= 18) add(1, `Strong bench: ${six.name}`);
    const total = notes.reduce((s, n) => s + n.v, 0);
    return { total, notes };
  }

  function rate(lineup) {
    let talent = 0, ped = 0;
    for (const s of CONFIG.slots) {
      const p = lineup[s]; if (!p) continue;
      const w = s === "6TH" ? CONFIG.benchWeight : 1;
      talent += w * p.talent; ped += w * p.pedigree;
    }
    const pedigree = CONFIG.pedigreeWeight * ped;
    const chem = chemistry(lineup);
    return { talent, pedigree, chem: chem.total, notes: chem.notes, power: talent + pedigree + chem.total };
  }

  function rng(seed) { let s = (seed >>> 0) || 1; return () => (s = s * 16807 % 2147483647) / 2147483647; }
  function gauss(r) { let u = 0, v = 0; while (!u) u = r(); v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  const L = CONFIG.league;
  const pWin = (power, opp) => { const d = power - opp; return Math.min(L.cap, 1 / (1 + Math.exp(-d / (d < 0 ? L.kLow : L.k)))); };

  function expectedWins(power) {
    let e = 0; for (let i = -40; i <= 40; i++) { const z = i / 10; const w = Math.exp(-z * z / 2);
      e += w * pWin(power, L.mean + z * L.sd); }
    let n = 0; for (let i = -40; i <= 40; i++) n += Math.exp(-((i / 10) ** 2) / 2);
    return 82 * e / n;
  }

  function season(power, r) {
    const games = [];
    for (let g = 0; g < 82; g++) games.push(r() < pWin(power, L.mean + gauss(r) * L.sd) ? 1 : 0);
    const wins = games.reduce((a, b) => a + b, 0);
    let playoffs = null;
    if (wins >= 42) {
      const rounds = ["First round", "Conference semis", "Conference finals", "NBA Finals"];
      playoffs = { rounds: [], champion: false };
      for (let i = 0; i < 4; i++) {
        const opp = L.mean + 6 + 4 * i + gauss(r) * 3;
        let w = 0, l = 0;
        while (w < 4 && l < 4) (r() < pWin(power, opp) ? w++ : l++);
        playoffs.rounds.push({ name: rounds[i], w, l });
        if (l === 4) break;
        if (i === 3) playoffs.champion = true;
      }
    }
    return { games, wins, losses: 82 - wins, playoffs };
  }

  function grade(w) {
    if (w === 82) return { g: "S", label: "Perfect" };
    if (w >= 70) return { g: "A+", label: "Dynasty" };
    if (w >= 62) return { g: "A", label: "Title favourite" };
    if (w >= 55) return { g: "B", label: "Contender" };
    if (w >= 48) return { g: "C", label: "Playoff team" };
    if (w >= 41) return { g: "D", label: "Bubble" };
    return { g: "F", label: "Lottery" };
  }

  // ----- Draft spins -----
  function open(lineup) { return CONFIG.slots.filter(s => !lineup[s]); }
  function fits(p, slot) { return slot === "6TH" || p.pos.includes(slot); }
  const IDX = new WeakMap();   // team|era -> players, built once per player list
  function index(players) {
    let m = IDX.get(players);
    if (!m) { m = new Map(); for (const p of players) { if (p.isPrime) continue; const k = p.team + "|" + p.era; if (!m.has(k)) m.set(k, []); m.get(k).push(p); } IDX.set(players, m); }
    return m;
  }
  function pool(players, lineup, team, era) {
    const taken = new Set(CONFIG.slots.map(s => lineup[s] && lineup[s].pid).filter(Boolean));
    const os = open(lineup);
    return (index(players).get(team + "|" + era) || []).filter(p => !taken.has(p.pid) && os.some(s => fits(p, s)));
  }
  function combos(players, lineup) {
    return [...index(players).keys()].map(k => { const [t, e] = k.split("|"); return [t, +e]; })
      .filter(([t, e]) => pool(players, lineup, t, e).length);
  }
  const pick = (arr, r) => arr[Math.floor(r() * arr.length)];
  function spin(players, lineup, r) { const c = pick(combos(players, lineup), r); return { team: c[0], era: c[1] }; }
  function respinTeam(players, lineup, cur, r) {
    const ts = [...new Set(combos(players, lineup).filter(c => c[1] === cur.era && c[0] !== cur.team).map(c => c[0]))];
    return ts.length ? { team: pick(ts, r), era: cur.era } : null;
  }
  function respinEra(players, lineup, cur, r) {
    const es = combos(players, lineup).filter(c => c[0] === cur.team && c[1] !== cur.era).map(c => c[1]);
    return es.length ? { team: cur.team, era: pick(es, r) } : null;
  }

  const api = { CONFIG, ERAS, PACE, ROLE, W, build, chemistry, rate, rng, season, expectedWins, grade,
                open, fits, pool, combos, spin, respinTeam, respinEra };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.DD = api;
})(typeof window !== "undefined" ? window : globalThis);

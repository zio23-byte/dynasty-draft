/* Dynasty Draft engine: scoring, chemistry, spins and season simulation.
   Pure functions; works in the browser (window.DD) and in Node (module.exports). */
(function (root) {
  // v1.9.1: home court is worth 8 power a game (was 2): an even matchup's home team wins 59% (was 52%). Fitted on every
  // real playoff game 1961-2026 with each team's six rated by this engine: at the game's curve (k 22) the best home
  // value is about 8. Real home teams won 64% of playoff games and 58.5% of 2016-26 games between playoff teams.
  const HOME_EDGE = 8;
  const CONFIG = {
    respins: { team: 3, era: 3 },      // free respins for the whole draft
    slots: ["PG", "SG", "SF", "PF", "C", "6TH"],
    statScale: 0.55, statBase: 9,       // compresses the stat gap so role players and intangibles matter
    softCap: 20, softRate: 0.35,        // diminishing returns: box value above 20 counts at 35%
    impactWeight: 0.6,                  // weight of advanced impact (BPM + WS/48)
    benchWeight: 0.4,                   // 6th man counts at 40%
    pedigreeWeight: 0.6,
    chemModel: 2,                       // 2 = role coverage graded against real NBA rosters (see chemistry())
    league: { mean: 98.4, sd: 5, k: 22, kLow: 10, cap: 0.99 } // fitted to 13 real teams from the 72-win Bulls to the 11-win 92-93 Mavericks (avg error ~5 wins); 97 -> 97.4 in v1.8.1 (accolade weights) -> 98.4 in v1.8.2 (peak-weighted cards, height in size checks)
  };
  const ERAS = [1960, 1970, 1980, 1990, 2000, 2010, 2020];
  // Reference only: decade pace averages. Real per-season pace is applied in tools/build_players.py.

  const PACE = { 1960: 124, 1970: 108, 1980: 101.1, 1990: 93.3, 2000: 91.3, 2010: 95.3, 2020: 98.8 };
  const PACE_STD = 100; // every stat line is rescaled to a 100-possession game
  const W = { pts: 0.344, reb: 0.63, ast: 0.617, stl: 1.139, blk: 1.252 };
  const ROLE = { A: "Alpha scorer", P: "Playmaker", S: "Shooter", R: "Rim protector", D: "Stopper",
                 B: "Rebounder", G: "Glue guy", C: "Clutch", L: "Leader" };

  // Row format is written by tools/build_players.py (see the header of players.js).
  const POS_ORDER = ["PG", "SG", "SF", "PF", "C"];
  function build(rows) {
    return rows.map((r, i) => {
      const posShow = r[3].split("/");                                   // main position first (for display)
      const pos = [...posShow].sort((a, b) => POS_ORDER.indexOf(a) - POS_ORDER.indexOf(b));   // PG-C order
      const big = pos.includes("C") || pos.includes("PF");
      const pf = r[29] || 1;
      const est = r[33] != null ? !!r[33] : (r[7] == null || r[8] == null);   // pre-1973-74 estimates
      const p = {
        id: i, pid: r[30] || r[0], name: r[0], team: r[1], era: r[2], pos, posShow, main: posShow[0],
        pts: r[4], reb: r[5], ast: r[6],
        stl: r[7] == null ? 1.0 : r[7], blk: r[8] == null ? (big ? 1.2 : 0.35) : r[8],
        adj: { pts: r[9], reb: r[10], ast: r[11],
               stl: r[12] == null ? 1.0 * pf : r[12], blk: r[13] == null ? (big ? 1.2 : 0.35) * pf : r[13] },
        est, pace: pf, hof: !!r[14], as: r[15], rings: r[16], mvp: r[17], dpoy: r[18],
        roles: (r[19] || "").split("").filter(Boolean),
        ws48: r[20], bpmEst: r[21] == null, fmvp: r[22], an1: r[23], an2: r[24], an3: r[25], ad1: r[26], ad2: r[27], g: r[28], dbpm: r[31] == null ? null : r[31], mask: r[32] || 0, ht: r[34] || null, wt: r[35] || null, season: r[36] || null
      };
      p.bpm = r[21] == null ? Math.round(50 * (p.ws48 - 0.10) * 10) / 10 : r[21];
      p.raw = W.pts * p.adj.pts + W.reb * p.adj.reb + W.ast * p.adj.ast + W.stl * p.adj.stl + W.blk * p.adj.blk;
      p.soft = p.raw <= CONFIG.softCap ? p.raw : CONFIG.softCap + CONFIG.softRate * (p.raw - CONFIG.softCap);
      p.box = CONFIG.statBase + CONFIG.statScale * p.soft;
      p.impact = 0.5 * p.bpm + 30 * (p.ws48 - 0.10);
      p.talent = p.box + CONFIG.impactWeight * p.impact;
      // Rings are credited by stature (All-Star and All-NBA selections): stars get full credit, role players 10%.
      p.stature = Math.max(0.1, Math.min(1, p.as / 8 + p.an1 / 10 + p.an2 / 15));
      // v1.8.1: caps MVP 5, Finals MVP 6, rings 6 (were 3, 3, 5, which flattened the very top: 90s Jordan's 4 MVPs and
      // 6 Finals MVPs counted as 3 and 3). All-NBA weights from data (1974-2026): how much better than an All-Star
      // (value over replacement +3.3 / +1.6 / +1.1) on the All-Star scale (0.15) -> 0.21 / 0.11 / 0.08 (were 0.15 / 0.10 /
      // 0.05). All-Defense 2nd 0.07 (was 0.05): 2nd-teamers defend nearly as well as 1st-teamers.
      const allNBA = Math.min(3, 0.21 * p.an1 + 0.11 * p.an2 + 0.08 * p.an3);
      const allDef = Math.min(1.0, 0.10 * p.ad1 + 0.07 * p.ad2);
      // Accolades are those earned during this stint only (Hall of Fame is career-long, so it is not counted).
      p.pedigree = Math.min(p.as, 15) * 0.15 + Math.min(p.mvp, 5) * 0.7 + Math.min(p.dpoy, 2) * 0.4 +
                   Math.min(p.fmvp, 6) * 0.4 + allNBA + allDef + Math.min(p.rings, 6) * 0.35 * p.stature;
      p.ovr = p.talent + CONFIG.pedigreeWeight * p.pedigree;
      const ACC = ["as", "mvp", "dpoy", "fmvp", "rings", "an1", "an2", "an3", "ad1", "ad2"];
      if (p.season == null) {
        CARDS.set(p.pid + "|" + p.team + "|" + p.era, { pid: p.pid, L: has(p, "L"), as: p.as, fmvp: p.fmvp, rings: p.rings, mvp: p.mvp,
          ped: p.pedigree, acc: Object.fromEntries(ACC.map(k => [k, p[k]])) }); CAREER.clear();
      } else {
        // A Prime is his best season's stats with his best resume: the accolades of whichever of his cards has the
        // most pedigree (Prime Jordan = 1987-88 with the 90s Bulls' rings, MVPs and Finals MVPs)
        let top = null; for (const c of CARDS.values()) if (c.pid === p.pid && (!top || c.ped > top.ped)) top = c;
        if (top && top.ped > p.pedigree) {
          Object.assign(p, top.acc);
          p.stature = Math.max(0.1, Math.min(1, p.as / 8 + p.an1 / 10 + p.an2 / 15));
          p.pedigree = top.ped; p.ovr = p.talent + CONFIG.pedigreeWeight * p.pedigree;
        }
      }
      return p;
    });
  }

  const has = (p, r) => p.roles.includes(r);
  const who = (ps) => ps.map(p => p.name.split(" ").slice(-1)[0]).join(", ");

  // v1.10.0: two corrections fitted on real results (every playoff game 1961-2026 and 19,521 regular-season games
  // between playoff teams, each team rated by this engine). Beyond everything else in power, real teams with better
  // average defensive BPM won more (about +4 to +5 power per point) and teams of high-volume scorers/rebounders won
  // less (about -0.7 to -1.8 per point of points+rebounds per starter). We use the cautious end (+2.5 and -0.6), capped
  // at ±3 each, centred on a normal drafted team (DBPM 0.77, 31.7 points+rebounds per starter) so the average draft
  // doesn't move. Holdout check (fit on odd seasons, test on even): better in playoffs and regular season.
  const TWO_WAY = { def: 2.5, defMean: 0.77, vol: 0.6, volMean: 31.7, cap: 3 };
  function twoWay(st, add) {
    if (st.length < 5) return;
    const db = st.reduce((a, p) => a + (p.dbpm || 0), 0) / st.length;
    const vol = st.reduce((a, p) => a + p.adj.pts + p.adj.reb, 0) / st.length;
    const T = TWO_WAY, r1 = x => Math.round(10 * Math.max(-T.cap, Math.min(T.cap, x))) / 10;
    const d = r1(T.def * (db - T.defMean)), v = r1(-T.vol * (vol - T.volMean));
    const dbS = `${db >= 0 ? "+" : ""}${db.toFixed(1)}`;
    if (d) add(d, d > 0 ? `Team defence (avg DBPM ${dbS})` : `Weak team defence (avg DBPM ${dbS})`);
    if (v) add(v, v < 0 ? "Diminishing returns: too many high-volume stat-stuffers" : "Low-usage lineup: everyone's shots are good ones");
  }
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
    const passK = p => p.adj.ast, rimK = p => p.adj.blk, rebK = p => p.adj.reb;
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
    twoWay(st, add);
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

  /* ---------- Gauntlet: opponents and best-of-7 series ---------- */
  const USA = {
    "1992 Dream Team": [["Magic Johnson","LAL",1990],["Michael Jordan","CHI",1990],["Larry Bird","BOS",1990],["Charles Barkley","PHI",1990],
      ["Karl Malone","UTA",1990],["Patrick Ewing","NYK",1990],["David Robinson","SAS",1990],["Scottie Pippen","CHI",1990],
      ["Clyde Drexler","POR",1990],["John Stockton","UTA",1990],["Chris Mullin","GSW",1990],["Christian Laettner","MIN",1990]],
    "2004 Team USA": [["Allen Iverson","PHI",2000],["Tim Duncan","SAS",2000],["Stephon Marbury","NYK",2000],["LeBron James","CLE",2000],
      ["Dwyane Wade","MIA",2000],["Carmelo Anthony","DEN",2000],["Lamar Odom","MIA",2000],["Amar'e Stoudemire","PHX",2000],
      ["Shawn Marion","PHX",2000],["Carlos Boozer","UTA",2000],["Richard Jefferson","BKN",2000],["Emeka Okafor","CHA",2000]],
    "2008 Redeem Team": [["Jason Kidd","BKN",2000],["Kobe Bryant","LAL",2000],["LeBron James","CLE",2000],["Dwyane Wade","MIA",2000],
      ["Chris Paul","NOP",2000],["Carmelo Anthony","DEN",2000],["Dwight Howard","ORL",2000],["Chris Bosh","TOR",2000],
      ["Deron Williams","UTA",2000],["Michael Redd","MIL",2000],["Tayshaun Prince","DET",2000],["Carlos Boozer","UTA",2000]],
    "2012 Team USA": [["LeBron James","MIA",2010],["Kevin Durant","OKC",2010],["Kobe Bryant","LAL",2010],["Chris Paul","LAC",2010],
      ["Carmelo Anthony","NYK",2010],["Russell Westbrook","OKC",2010],["James Harden","OKC",2010],["Tyson Chandler","NYK",2010],
      ["Kevin Love","MIN",2010],["Deron Williams","BKN",2010],["Andre Iguodala","PHI",2010],["Anthony Davis","NOP",2010]]
  };
  // Best lineup from a group: top players by value, filled into PG-C where they can play, best of the rest as 6th man
  function bestLineup(cands) {
    const srt = [...cands].sort((a, b) => b.ovr - a.ovr), slots = CONFIG.slots.slice(0, 5);
    const top = [...new Set([...srt.slice(0, 9), ...slots.flatMap(s => srt.filter(p => p.pos.includes(s)).slice(0, 2))])];
    // Shortlist the strongest lineups by player value, then keep the one with the best chemistry-included power
    const found = [], used = new Set(), cur = {};
    (function go(i, v) {
      if (i === 5) { found.push([v, { ...cur }]); return; }
      for (const p of top) if (!used.has(p.pid) && p.pos.includes(slots[i])) {
        used.add(p.pid); cur[slots[i]] = p; go(i + 1, v + p.ovr); used.delete(p.pid); delete cur[slots[i]];
      }
    })(0, 0);
    if (!found.length) return null;
    found.sort((a, b) => b[0] - a[0]);
    let best = null, bestP = -Infinity; const seen = new Set();
    for (const [, L] of found) {
      const key = slots.map(s => L[s].pid).sort().join();
      if (seen.has(key) && seen.size >= 1) continue;     // same five in another arrangement: chemistry barely changes
      seen.add(key); if (seen.size > 25) break;
      const taken = new Set(slots.map(s => L[s].pid));
      const six = srt.find(p => !taken.has(p.pid)); if (six) L["6TH"] = six;
      const pw = rate(L).power; if (pw > bestP) { bestP = pw; best = L; }
    }
    return best;
  }
  // v1.8.2: franchise All-Time teams are hand-picked from the usual fan consensus (PG, SG, SF, PF, C, sixth man), each
  // player's best card with that franchise. The value formula is great for single cards but sometimes built lineups no
  // fan would (Giddey over Rose, Grant over Rodman). Franchises include their earlier cities (Sonics in OKC, Buffalo
  // Braves in LAC, ABA Nets in BKN...). Any missing name falls back to the formula lineup.
  const ALLTIME = {
    ATL: ["Trae Young", "Lou Hudson", "Dominique Wilkins", "Bob Pettit", "Dikembe Mutombo", "Al Horford"],
    BKN: ["Jason Kidd", "Vince Carter", "Julius Erving", "Buck Williams", "Brook Lopez", "Derrick Coleman"],
    BOS: ["Jo Jo White", "John Havlicek", "Larry Bird", "Kevin McHale", "Bill Russell", "Paul Pierce"],
    CHA: ["Kemba Walker", "LaMelo Ball", "Glen Rice", "Larry Johnson", "Alonzo Mourning", "Dell Curry"],
    CHI: ["Derrick Rose", "Michael Jordan", "Scottie Pippen", "Dennis Rodman", "Artis Gilmore", "Joakim Noah"],
    CLE: ["Kyrie Irving", "Donovan Mitchell", "LeBron James", "Larry Nance", "Brad Daugherty", "Mark Price"],
    DAL: ["Jason Kidd", "Luka Dončić", "Mark Aguirre", "Dirk Nowitzki", "Tyson Chandler", "Jason Terry"],
    DEN: ["Jamal Murray", "David Thompson", "Alex English", "Carmelo Anthony", "Nikola Jokić", "Dan Issel"],
    DET: ["Isiah Thomas", "Joe Dumars", "Grant Hill", "Ben Wallace", "Bob Lanier", "Chauncey Billups"],
    GSW: ["Stephen Curry", "Klay Thompson", "Rick Barry", "Draymond Green", "Wilt Chamberlain", "Kevin Durant"],
    HOU: ["James Harden", "Clyde Drexler", "Tracy McGrady", "Moses Malone", "Hakeem Olajuwon", "Yao Ming"],
    IND: ["Tyrese Haliburton", "Reggie Miller", "Paul George", "George McGinnis", "Mel Daniels", "Jermaine O'Neal"],
    LAC: ["Chris Paul", "World B. Free", "Kawhi Leonard", "Blake Griffin", "Bob McAdoo", "Elton Brand"],
    LAL: ["Magic Johnson", "Kobe Bryant", "Elgin Baylor", "Kareem Abdul-Jabbar", "Shaquille O'Neal", "Jerry West"],
    MEM: ["Mike Conley", "Ja Morant", "Shareef Abdur-Rahim", "Zach Randolph", "Marc Gasol", "Pau Gasol"],
    MIA: ["Tim Hardaway", "Dwyane Wade", "LeBron James", "Chris Bosh", "Alonzo Mourning", "Jimmy Butler"],
    MIL: ["Oscar Robertson", "Sidney Moncrief", "Marques Johnson", "Giannis Antetokounmpo", "Kareem Abdul-Jabbar", "Ray Allen"],
    MIN: ["Terrell Brandon", "Anthony Edwards", "Tom Gugliotta", "Kevin Garnett", "Karl-Anthony Towns", "Kevin Love"],
    NOP: ["Chris Paul", "Jrue Holiday", "Brandon Ingram", "David West", "Anthony Davis", "Zion Williamson"],
    NYK: ["Walt Frazier", "Earl Monroe", "Carmelo Anthony", "Willis Reed", "Patrick Ewing", "Jalen Brunson"],
    OKC: ["Gary Payton", "Shai Gilgeous-Alexander", "Kevin Durant", "Shawn Kemp", "Jack Sikma", "Russell Westbrook"],
    ORL: ["Anfernee Hardaway", "Tracy McGrady", "Hedo Türkoğlu", "Rashard Lewis", "Shaquille O'Neal", "Dwight Howard"],
    PHI: ["Allen Iverson", "Hal Greer", "Julius Erving", "Charles Barkley", "Wilt Chamberlain", "Moses Malone"],
    PHX: ["Steve Nash", "Devin Booker", "Shawn Marion", "Charles Barkley", "Amar'e Stoudemire", "Kevin Johnson"],
    POR: ["Damian Lillard", "Clyde Drexler", "Brandon Roy", "LaMarcus Aldridge", "Bill Walton", "Terry Porter"],
    SAC: ["Oscar Robertson", "Mitch Richmond", "Peja Stojaković", "Chris Webber", "Jerry Lucas", "Tiny Archibald"],
    SAS: ["Tony Parker", "George Gervin", "Kawhi Leonard", "Tim Duncan", "David Robinson", "Manu Ginóbili"],
    TOR: ["Kyle Lowry", "Vince Carter", "Kawhi Leonard", "Pascal Siakam", "Chris Bosh", "DeMar DeRozan"],
    UTA: ["John Stockton", "Donovan Mitchell", "Adrian Dantley", "Karl Malone", "Rudy Gobert", "Pete Maravich"],
    WAS: ["John Wall", "Gilbert Arenas", "Antawn Jamison", "Elvin Hayes", "Wes Unseld", "Walt Bellamy"]
  };
  function allTimeLineup(team, ps) {
    const names = ALLTIME[team]; if (!names) return null;
    const L = {};
    for (let i = 0; i < 6; i++) {
      let b = null; for (const p of ps) if (p.name === names[i] && (!b || p.ovr > b.ovr)) b = p;
      if (!b) return null; L[CONFIG.slots[i]] = b;
    }
    return L;
  }
  // One card per player (his best) so an all-time team can't field two Jordans
  const uniq = ps => { const m = new Map(); for (const p of ps) if (!p.isPrime && (!m.has(p.pid) || m.get(p.pid).ovr < p.ovr)) m.set(p.pid, p); return [...m.values()]; };
  let OPP = null;
  function opponents(players) {
    if (OPP) return OPP;
    const out = [], byTE = new Map(), byT = new Map(), byE = new Map();
    for (const p of players) { if (p.isPrime) continue;
      const k = p.team + "|" + p.era;
      (byTE.get(k) || byTE.set(k, []).get(k)).push(p);
      (byT.get(p.team) || byT.set(p.team, []).get(p.team)).push(p);
      (byE.get(p.era) || byE.set(p.era, []).get(p.era)).push(p); }
    const push = (o, ps) => { const L = bestLineup(ps); if (L && Object.keys(L).length === 6) out.push({ ...o, L, power: rate(L).power }); };
    for (const [k, ps] of byTE) { const [t, e] = k.split("|"); push({ id: "fd:" + k, kind: "team-decade", team: t, era: +e }, ps); }
    for (const [t, ps] of byT) { const o = { id: "fa:" + t, kind: "all-time", team: t }, L = allTimeLineup(t, ps);
      if (L) out.push({ ...o, L, power: rate(L).power }); else push(o, uniq(ps)); }
    for (const [e, ps] of byE) push({ id: "da:" + e, kind: "decade", era: e }, uniq(ps));
    const find = (n, t, e) => players.find(p => !p.isPrime && p.name === n && p.team === t && p.era === e);
    for (const [name, list] of Object.entries(USA)) push({ id: "usa:" + name, kind: "usa", name }, list.map(x => find(...x)).filter(Boolean));
    out.sort((a, b) => a.power - b.power);
    return (OPP = out);
  }
  const big = o => o.filter(x => x.kind !== "team-decade");          // all-time, decade All-Star and Team USA sides
  const GAUNTLET = [
    { name: "First round", pick: o => o.filter(x => x.kind === "team-decade").slice(-180, -100) },
    // v1.10.0: team defence / usage made real team-decades ~2 power stronger, so rounds 1-2 widened (was -160..-80 and
    // top 80) to keep the chance of reaching the Conference finals the same (51.9% vs 51.8%); every top team still appears
    { name: "Second round", pick: o => o.filter(x => x.kind === "team-decade").slice(-100) },
    // v1.8.2: the hand-picked All-Time teams are ~4.5 power weaker on average than the formula's, so the Conference
    // finals now start 12 teams up (was 6) to keep the same difficulty (avg power 144.0 vs 145.2 before; Finals 156.8 vs 157.3)
    { name: "Conference finals", pick: o => big(o).slice(12, 24) },
    { name: "Finals", pick: o => big(o).slice(24, -5) },
    { name: "Legends", pick: o => big(o).slice(-5) }
  ];
  function gauntletPool(players, rung) { return GAUNTLET[rung].pick(opponents(players)); }
  // Best of seven. The stronger team has home court (2-2-1-1-1), worth HOME_EDGE power points a game.
  function series(power, opp, r) {
    const games = []; let w = 0, l = 0, g = 0; const home = power >= opp, HOME = [1, 1, 0, 0, 1, 0, 1];
    while (w < 4 && l < 4) {
      const atHome = HOME[g] === (home ? 1 : 0), d = power - opp + (atHome ? HOME_EDGE : -HOME_EDGE);
      const won = r() < 1 / (1 + Math.exp(-d / L.k));
      const base = Math.round(104 + 6 * gauss(r)), m = Math.max(1, Math.round(Math.abs(4 + 0.3 * Math.abs(d) + 8 * gauss(r))));
      games.push({ won, home: atHome, us: won ? base + m : base, them: won ? base : base + m });
      won ? w++ : l++; g++;
    }
    return { games, w, l, won: w === 4 };
  }

  /* ---------- Coaching ----------
     Roles you assign (both modes) and a game plan (Gauntlet): defence scheme, one key matchup, pace.
     These sit on top of the data roles (A, P, S, ...) and never change them. Every choice helps against some
     opponents and hurts against others; the total is capped so coaching tilts a series rather than decides it. */
  const S5 = ["PG", "SG", "SF", "PF", "C"], PIX = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
  const ROLES = [
    { k: "scorer", name: "Primary scorer", w: 3.0, use: 1.25, side: "off" },
    { k: "second", name: "Second option", w: 1.5, use: 1.1, side: "off" },
    { k: "fg", name: "Floor general", w: 2.5, use: 0.9, side: "off" },
    { k: "anchor", name: "Defensive anchor", w: 2.0, use: 1.0, side: "def" },
    { k: "glue", name: "Glue guy / spacer", w: 1.0, use: 0.85, side: "off" },
    { k: "spark", name: "Sixth-man spark", w: 1.5, use: 1.25, bench: true, auto: true },   // always whoever is sixth man
    { k: "leader", name: "Leader", w: 2.0, use: 1.0, stack: true }   // stacks with anything
  ];
  // A player can hold one offensive role, one defensive role and Leader. Floor general is the one offensive role that
  // can sit on top of another: with primary scorer (Luka, LeBron, Jokic: a heavy load unless he's great at both),
  // with second option (Pippen, early Magic: lighter) or with glue guy (Draymond, Iguodala: free).
  // Primary scorer, second option and glue guy never combine with each other.
  const COMBO = (a, b) => a !== b && (a === "fg" || b === "fg");
  function canHold(assign, k, slot) {
    const R = ROLES.find(x => x.k === k);
    if (R.stack || R.auto) return true;
    return !ROLES.some(x => x.k !== k && x.side === R.side && assign[x.k] === slot && !COMBO(k, x.k));
  }
  const SCHEMES = { man: "Man-to-man", zone: "Zone", press: "Full-court press", switch: "Switch everything" };
  const PACES = { push: "Push the pace", half: "Half-court" };
  const COACH = 1.8;                       // weight of the game plan (scheme, matchup, pace) in power points
  const cl = (x, a, b) => Math.max(a, Math.min(b, x)), c01 = x => cl(x, 0, 1);
  const lastName = p => { const w = p.name.split(" "), sfx = /^(Jr\.?|Sr\.?|II|III|IV)$/; return w.length > 1 && sfx.test(w[w.length - 1]) ? w[w.length - 2] : w[w.length - 1]; };
  const dsc = p => (p.dbpm == null ? 0 : p.dbpm) + 0.6 * (p.adj.stl - 1) + 0.4 * (p.adj.blk - 0.8) + (has(p, "D") ? 0.8 : 0);
  const CARDS = new Map(), CAREER = new Map();          // card key -> accolades; pid -> career totals (cached)
  function career(p) {
    let c = CAREER.get(p.pid); if (c) return c;
    c = { L: 0, as: 0, fmvp: 0, rings: 0, mvp: 0 };
    for (const x of CARDS.values()) if (x.pid === p.pid) { c.as += x.as; c.fmvp += x.fmvp; c.rings += x.rings; c.mvp += x.mvp; if (x.L) c.L = 1; }
    if (!c.as && !c.L && !CARDS.size) c = { L: has(p, "L"), as: p.as, fmvp: p.fmvp, rings: p.rings, mvp: p.mvp };
    CAREER.set(p.pid, c); return c;
  }
  function roleFit(k, p) {
    if (!p) return 0;
    switch (k) {
      case "scorer": return c01((p.adj.pts - 15) / 13 + (has(p, "A") ? 0.15 : 0));
      case "second": return c01((p.adj.pts - 11) / 11 + (has(p, "S") ? 0.1 : 0));
      case "fg": return c01((p.adj.ast - 3.5) / 6 + (has(p, "P") ? 0.15 : 0));
      case "anchor": {
        // The defence's centrepiece. Recognition first (DPOY, All-Defense), then whichever he is: a rim protector
        // (blocks are a strong signal on their own) or a perimeter stopper (capped: steals alone don't make an
        // anchor, so a guard needs All-Defense or DPOY to be a great fit). Defensive BPM counts a little: it
        // flatters big men who rebound and get steals (Jokic). Before 1968-69 there was no All-Defense team, so a
        // data-tagged rim protector (Russell, Wilt) gets that credit instead.
        const rim = (p.adj.blk - 0.6) / 2 + (has(p, "R") ? 0.2 : 0) + (has(p, "B") ? 0.05 : 0);
        const per = Math.min(0.35, (has(p, "D") ? 0.2 : 0) + Math.max(0, p.adj.stl - 1.2) / 3);
        const rep = p.era < 1970 ? (has(p, "R") ? 0.3 : 0) : Math.min(0.6, 0.35 * Math.min(p.dpoy, 2) + 0.12 * p.ad1 + 0.07 * p.ad2);
        return c01(Math.max(rim, per) + cl(p.dbpm || 0, -2, 3) / 15 + rep);
      }
      case "glue": return c01((has(p, "G") ? 0.5 : 0) + (has(p, "S") ? 0.3 : 0) + (p.adj.pts < 16 ? 0.15 : 0) + (has(p, "D") ? 0.15 : 0));
      case "spark": return c01((p.adj.pts - 9) / 10 + (p.talent - 14) / 20);
      case "leader": {
        // Half this card's own accolades, half his career's (every card of his): leadership travels with the
        // player, so 80s Jordan or Lakers LeBron lead like who they are, while a first title still adds to it.
        const sc = x => (x.L ? 0.35 : 0) + Math.min(x.as, 10) / 25 + Math.min(x.fmvp, 3) * 0.1 + Math.min(x.rings, 5) * 0.04 + Math.min(x.mvp, 3) * 0.05;
        return c01(0.5 * sc({ L: has(p, "L"), as: p.as, fmvp: p.fmvp, rings: p.rings, mvp: p.mvp }) + 0.5 * sc(career(p)));
      }
    }
    return 0;
  }
  const fitLabel = f => f >= 0.7 ? "Great fit" : f >= 0.45 ? "Good fit" : f >= 0.25 ? "Stretch" : "Poor fit";
  // Role effect in power points. Unfilled roles are neutral; a clear pecking order eases a ball-dominance clash.
  const withAuto = (L, assign) => { const a = { ...(assign || {}) }; if (L["6TH"]) a.spark = "6TH"; else delete a.spark; return a; };
  function roleEffect(L, assign) {
    const notes = []; let v = 0; assign = withAuto(L, assign);
    for (const R of ROLES) {
      const s = assign && assign[R.k]; if (!s || !L[s]) continue;
      const f = roleFit(R.k, L[s]), x = R.w * (f - 0.4) * 0.5;
      v += x; notes.push({ v: Math.round(x * 10) / 10, label: `${R.name}: ${lastName(L[s])} (${fitLabel(f).toLowerCase()})` });
    }
    if (assign.scorer && assign.scorer === assign.fg && L[assign.scorer]) {
      const p = L[assign.scorer], both = Math.min(roleFit("scorer", p), roleFit("fg", p));
      if (both < 0.7) { const x = -Math.round((0.7 - both) * 30) / 10 - 0.5; v += x; notes.push({ v: x, label: `Heavy load: ${lastName(p)} is scoring and running the offence` }); }
      else notes.push({ v: 0, label: `${lastName(p)} carries the offence as scorer and playmaker` });
    }
    if (assign.second && assign.second === assign.fg && L[assign.second]) {
      const p = L[assign.second], both = Math.min(roleFit("second", p), roleFit("fg", p));
      if (both < 0.6) { const x = -Math.round((0.6 - both) * 20) / 10 - 0.2; v += x; notes.push({ v: x, label: `Stretched: ${lastName(p)} is second option and running the offence` }); }
      else notes.push({ v: 0, label: `${lastName(p)} runs the offence as the second option` });
    }
    if (assign.glue && assign.glue === assign.fg && L[assign.glue]) notes.push({ v: 0, label: `${lastName(L[assign.glue])} is the connector: glue guy who makes the plays` });
    const st = S5.map(s => L[s]).filter(Boolean);
    const alphas = st.filter(p => has(p, "A")), stoppers = alphas.filter(p => !has(p, "S") && !has(p, "R"));
    const pen = (alphas.length >= 4 ? alphas.length - 3 : 0) + (stoppers.length >= 3 ? 2 * (stoppers.length - 2) : 0);
    if (pen && assign && assign.scorer && assign.second && roleFit("scorer", L[assign.scorer]) >= 0.45 && roleFit("second", L[assign.second]) >= 0.45) {
      const back = Math.min(2, pen / 2); v += back; notes.push({ v: back, label: "Clear pecking order eases the ball-dominance clash" });
    }
    v = cl(v, -4, 4);
    return { v: Math.round(v * 10) / 10, notes };
  }
  function coachRoles(L) {                         // best-fit player for each role, within the one-offence/one-defence rule
    const a = {};
    for (const k of ["scorer", "second", "fg", "anchor", "glue"]) {
      let best = null, bf = 0.45;
      for (const s of S5) {
        if (!L[s] || !canHold(a, k, s)) continue;
        if (k === "fg" && a.scorer === s && !(roleFit("scorer", L[s]) >= 0.7 && roleFit("fg", L[s]) >= 0.7)) continue;
        if (k === "fg" && a.second === s && !(roleFit("second", L[s]) >= 0.6 && roleFit("fg", L[s]) >= 0.6)) continue;
        const held = Object.values(a).filter(x => x === s).length;
        const f = roleFit(k, L[s]) - (k === "fg" && (a.scorer === s || a.second === s) ? 0.15 : 0) - 0.08 * held;   // spread jobs out when fits are close
        if (f > bf) { bf = f; best = s; }
      }
      if (best) a[k] = best;
    }
    let ls = null, lf = 0.45; for (const s of CONFIG.slots) if (L[s]) { const f = roleFit("leader", L[s]); if (f > lf) { lf = f; ls = s; } }
    if (ls) a.leader = ls;
    return a;
  }
  function profile(L) {
    const st = S5.map(s => L[s]).filter(Boolean), six = L["6TH"];
    const per = st.filter(p => p.pos.some(x => x === "PG" || x === "SG" || x === "SF"));
    const top = st.reduce((a, p) => (p.adj.pts > a.adj.pts ? p : a));
    const bigs = st.filter(p => p.pos.includes("PF") || p.pos.includes("C"));
    const avgD = st.reduce((a, p) => a + dsc(p), 0) / st.length;
    return {
      st, six, top, avgD,
      shooters: st.filter(p => has(p, "S")).length,
      handle: Math.max(...st.map(p => p.adj.ast)),
      post: bigs.length ? Math.max(...bigs.map(p => p.adj.pts)) : 0,
      hide: per.length ? per.reduce((a, p) => a + dsc(p), 0) / per.length - Math.min(...st.map(dsc)) : 0,
      steal: per.length ? per.reduce((a, p) => a + p.adj.stl, 0) / per.length : 1,
      stoppers: st.filter(p => has(p, "D")).length,
      rebound: st.some(p => has(p, "B")),
      vers: st.reduce((a, p) => a + p.pos.length, 0) / st.length,
      trans: st.reduce((a, p) => a + p.adj.stl + 0.25 * p.adj.ast, 0) + (six ? six.talent / 12 : 0),
      halfc: st.filter(p => has(p, "S")).length + (bigs.length ? Math.max(...bigs.map(p => p.adj.pts)) : 0) / 8 + Math.max(...st.map(p => p.adj.ast)) / 6
    };
  }
  const PROF = new WeakMap();
  const prof = L => { let p = PROF.get(L); if (!p) { p = profile(L); PROF.set(L, p); } return p; };
  // Anyone can play anywhere, at a cost. The cost grows with distance (1.5 / 3.5 / 6 / 8.5 for one to four spots over)
  // and shrinks by up to 75% if he has what that spot asks for. Which skills count depends on the direction:
  //  - moving UP to a bigger spot needs size: rebounding, blocks, rim protection (Steph at C has none of it)
  //  - moving DOWN to a smaller spot needs guard skills: passing, shooting, scoring, perimeter defence (Jokic at PG)
  const GAP_COST = [0, 1.5, 3.5, 6, 8.5];
  const blkOf = p => (p.adj.blk == null ? (p.adj.reb >= 12 ? 2 : 0.8) : p.adj.blk);
  function slotDir(p, s) {
    const lo = Math.min(...p.pos.map(x => PIX[x])), hi = Math.max(...p.pos.map(x => PIX[x])), k = PIX[s];
    return k > hi ? { dir: "up", gap: k - hi } : k < lo ? { dir: "down", gap: lo - k } : { dir: "", gap: 0 };
  }
  function posSkill(p, s, dir) {
    if (!dir) dir = slotDir(p, s).dir;
    const S = has(p, "S") ? 1 : 0, D = has(p, "D") ? 1 : 0, a = p.adj;
    const bigSkill = has(p, "B") || has(p, "R") ? 1 : 0;
    if (dir === "up") {                                 // size
      let k = 0;
      switch (s) {
        case "SG": k = c01(0.5 * S + (a.pts - 14) / 12 + 0.2 * D); break;
        case "SF": k = c01((a.reb - 4) / 3 + 0.25 * D); break;
        case "PF": k = c01((a.reb - 5.5) / 3.5 + 0.3 * bigSkill); break;
        case "C": k = c01(0.5 * (a.reb - 7.5) / 3 + 0.5 * (blkOf(p) - 0.8) / 1.2 + 0.3 * (has(p, "R") ? 1 : 0)); break;
      }
      // v1.8.2: real height counts as half of the size check (never lowers it). Typical heights SG 6'5", SF 6'7",
      // PF 6'9", C 6'11"; credit starts 4 inches under that and is full 2 inches over. Magic (6'9") at C: -3.5 -> -3.1.
      if (p.ht) { const typ = { SG: 77, SF: 79, PF: 81, C: 83 }[s]; if (typ) k = Math.max(k, 0.5 * k + 0.5 * c01((p.ht - typ + 4) / 6)); }
      return k;
    } else switch (s) {                                 // guard skills
      case "PG": return c01((a.ast - 4.5) / 3.5 + (has(p, "P") ? 0.2 : 0));
      case "SG": return c01(0.4 * S + (a.pts - 14) / 16 + 0.2 * D + (a.ast - 3) / 6);
      case "SF": return c01(0.5 * Math.max(S, D) + (a.ast - 2) / 8 + 0.25 * c01((a.pts - 16) / 10));
      case "PF": return c01(0.3 * S + (a.pts - 12) / 16 + (a.ast - 2) / 6 + (a.reb - 8) / 8);
    }
    return 0;
  }
  // Cost of putting p at slot s (0 if it's one of his positions or the 6th man spot)
  function slotCost(p, s) {
    if (!p || s === "6TH" || p.pos.includes(s)) return { v: 0, gap: 0, sk: 1, dir: "" };
    const { dir, gap } = slotDir(p, s), sk = posSkill(p, s, dir);
    return { v: -Math.round(GAP_COST[gap] * (1 - 0.75 * sk) * 10) / 10, gap, sk, dir };
  }
  const COVERS = { up: { SG: "scoring", SF: "size", PF: "rebounding", C: "size and rim protection" },
                   down: { PG: "passing", SG: "shooting", SF: "skill on the wing", PF: "touch and passing" } };
  // Half of each cost is offence, half defence. In the game plan the defensive half can change (see planEffect).
  function outOfPosition(L) {
    const notes = []; let v = 0;
    for (const s of S5) { const p = L[s], c = slotCost(p, s); if (!c.v) continue;
      v += c.v; notes.push({ v: c.v, def: c.v / 2, slot: s, gap: c.gap,
        label: `${lastName(p)} out of position at ${s}${c.sk >= 0.5 ? ` (his ${COVERS[c.dir][s]} covers some of it)` : ""}` }); }
    return { v: Math.round(v * 10) / 10, notes };
  }
  // Defensive half of the out-of-position cost under a game plan, relative to what's already counted in power:
  //  man/press: refunded if you have him guard someone his size (half refunded one spot off)
  //  zone: the spot is the area he covers, so it stays; switch: mismatches get hunted, so it grows by half
  function oopDefence(L, plan, oppL) {
    let v = 0;
    for (const n of outOfPosition(L).notes) {
      if (plan.def === "switch") v += 0.5 * n.def;
      else if ((plan.def === "man" || plan.def === "press") && plan.match) {
        const t = plan.match[n.slot], T = oppL[t]; if (!T) continue;
        const p = L[n.slot], g = Math.min(...p.pos.map(x => Math.abs(PIX[x] - PIX[t])));
        v -= n.def * (g === 0 ? 1 : g === 1 ? 0.5 : 0);
      }
    }
    return Math.round(v * 10) / 10;
  }
  function posGap(a, b) { let m = 9; for (const x of a.pos) for (const y of b.pos) m = Math.min(m, Math.abs(PIX[x] - PIX[y])); return m; }
  // Size mismatch for a defender D on attacker A (v1.8.0): half position gap, half real height gap.
  // Positions say what a player does; height says how big he is (Magic is a 6'9" point guard; a 6'6" 60s power
  // forward is not a mismatch for a 6'6" shooting guard). Height gaps under 3 inches don't count (listings vary
  // by era). Shorter defenders get posted up; taller ones get beaten off the dribble, half as much if they're
  // versatile (Stopper tag or 3+ positions). Scale: 0 (none) to 1.2 (a guard on a centre).
  // v1.9.1: what a size mismatch costs in a matchup. Bigger height gaps cost more (up to 2 instead of 1.2), and the
  // whole thing scales with how dangerous the scorer is, so a 6'1" guard on Shaq hurts far more than a 6'10" centre
  // who can't defend (was the other way round), while a mismatch on a role player stays cheap.
  // Bledsoe on Shaq -2.3 -> about -5 power, Bledsoe on Kobe -0.5 -> -1.5; same-size matchups unchanged.
  function sizeCost(D, A, threat) {
    const g = posGap(D, A), pp = g >= 2 ? 1.2 : g === 1 ? 0.25 : 0, scale = 0.6 + 0.9 * threat;
    if (!D.ht || !A.ht) return pp * scale;
    const d = A.ht - D.ht;
    const hp = d >= 3 ? Math.min(2.0, 0.2 * (d - 2))
             : d <= -3 ? Math.min(0.9, 0.09 * (-d - 2)) * (has(D, "D") || D.pos.length >= 3 ? 0.5 : 1) : 0;
    return (0.5 * pp + 0.5 * hp) * scale;
  }
  function sizePen(D, A) {
    const g = posGap(D, A), pp = g >= 2 ? 1.2 : g === 1 ? 0.25 : 0;
    if (!D.ht || !A.ht) return pp;
    const d = A.ht - D.ht;
    const hp = d >= 3 ? Math.min(1.2, 0.14 * (d - 2))
             : d <= -3 ? Math.min(0.9, 0.09 * (-d - 2)) * (has(D, "D") || D.pos.length >= 3 ? 0.5 : 1) : 0;
    return 0.5 * pp + 0.5 * hp;
  }
  /* ---------- Offence style and help defence (v1.9.0) ----------
     Offence: Balanced, Iso, Paint, Shooting, Motion. Each style's fit comes from the five starters, with the primary
     scorer and second option counting double (assigned roles, else the two top scorers). Help defence: Balanced,
     Pack the paint, Run off the line, Double their star. Each help focus takes one thing away and gives another:
     packing the paint stops Paint but leaves shooters open; running them off the line stops Shooting but opens the
     paint; doubling the star stops Iso but the ball finds the open man in Motion. Against a Balanced offence, a
     help focus is judged against what that team is actually good at. */
  const OFFENCES = { bal: "Balanced", iso: "Iso", paint: "Paint", shoot: "Shooting", motion: "Motion" };
  const HELPS = { bal: "Balanced", paint: "Pack the paint", line: "Run off the line", double: "Double their star" };
  const HELP_TAKES = { paint: "paint", line: "shoot", double: "iso" }, HELP_GIVES = { paint: "shoot", line: "paint", double: "motion" };
  const STYLE_SKILL = {
    iso: p => c01((p.adj.pts - 16) / 14 + (has(p, "A") ? 0.1 : 0) + (has(p, "C") ? 0.05 : 0)),
    paint: p => c01(0.35 * c01(((p.ht || 79) - 75) / 9) + 0.35 * c01((p.adj.reb - 4) / 9) + 0.3 * c01((p.adj.pts - 8) / 22) + (has(p, "B") ? 0.1 : 0)),
    shoot: p => has(p, "S") ? c01(0.55 + (p.adj.pts - 12) / 30) : c01((p.adj.pts - 16) / 50),
    motion: p => c01((p.adj.ast - 2) / 7 + (has(p, "P") ? 0.15 : 0) + (has(p, "G") ? 0.2 : 0))
  };
  function styleRaw(L, assign) {
    const st = S5.filter(s => L[s]);
    let first = assign && L[assign.scorer] ? assign.scorer : null, second = assign && L[assign.second] ? assign.second : null;
    const byPts = st.slice().sort((a, b) => L[b].adj.pts - L[a].adj.pts);
    if (!first) first = byPts.find(s => s !== second); if (!second) second = byPts.find(s => s !== first);
    // Each style mixes: the primary scorer (and a bit of the second option), the team's two best at that style
    // (Paint with Shaq works even if Kobe is the primary scorer) and the whole lineup (Shooting needs spacing
    // everywhere, Motion needs passers everywhere; Iso is mostly about the go-to scorer).
    const MIX = { iso: [0.8, 0, 0.2], paint: [0.15, 0.55, 0.3], shoot: [0, 0.35, 0.65], motion: [0, 0.45, 0.55] };
    const out = {};
    for (const k of Object.keys(STYLE_SKILL)) {
      if (!st.length) { out[k] = 0; continue; }
      const sk = st.map(s => STYLE_SKILL[k](L[s])), all = sk.reduce((a, b) => a + b, 0) / sk.length;
      const top2 = sk.slice().sort((a, b) => b - a).slice(0, 2), best = top2.reduce((a, b) => a + b, 0) / top2.length;
      const lead = 0.75 * STYLE_SKILL[k](L[first]) + 0.25 * STYLE_SKILL[k](L[second || first]), [a, b, c] = MIX[k];
      out[k] = a * lead + b * best + c * all;
    }
    out.first = first; out.second = second;
    return out;
  }
  // Raw fits spread differently per style (Paint is high for almost everyone, Shooting varies a lot), so each is
  // rescaled from 1,500 bot drafts + all Gauntlet opponents (weighted equally): median -> 0.45, the top ~10% -> Great fit (0.7+).
  const STYLE_NORM = { iso: [0.75, 0.35], paint: [0.67, 0.305], shoot: [0.49, 0.615], motion: [0.578, 0.395] };
  function styleFits(L, assign) {
    const raw = styleRaw(L, assign), f = { first: raw.first, second: raw.second };
    for (const k in STYLE_NORM) { const [m, sp] = STYLE_NORM[k]; f[k] = c01(0.45 + 0.6 * (raw[k] - m) / sp); }
    return f;
  }
  // What the other team's roster does to each style (visible to everyone: no secret choices involved)
  function styleRoster(k, oppL) {
    const st = S5.map(s => oppL[s]).filter(Boolean);
    if (k === "paint") { const rim = c01((Math.max(...st.map(p => p.adj.blk + (has(p, "R") ? 0.4 : 0))) - 0.8) / 2.4); return -0.9 * (rim - 0.5); }
    if (k === "shoot") { const per = st.filter(p => p.pos.some(x => x === "PG" || x === "SG" || x === "SF"));
      return per.length ? -0.3 * (per.reduce((a, p) => a + dsc(p), 0) / per.length - 1.08) : 0; }
    if (k === "iso") return -0.25 * (Math.max(...st.map(dsc)) - 3.3);
    return 0;
  }
  // One side's offence effect (coach units, like scheme/pace): its style's fit, what their roster does to it, and
  // how their help focus meets it. Balanced offence + Balanced help = 0.
  function offEffect(L, plan, oppL, oppPlan) {
    const off = (plan && plan.off) || "bal", h = (oppPlan && oppPlan.help) || "bal", F = styleFits(L, plan && plan.assign);
    let e = 0;
    if (off !== "bal") e += 2.2 * (F[off] - 0.45) + styleRoster(off, oppL);
    if (h !== "bal") {
      const t = HELP_TAKES[h], g = HELP_GIVES[h];
      if (off === "bal") e += 1.4 * (F[g] - F[t]);          // they took away one of your strengths, or left one open
      else if (off === t) e -= 1.1;
      else if (off === g) e += 0.8;
    }
    return cl(e, -1.5, 1.3);
  }
  // Coach's pick: the best-fitting style if it's clearly worth it; help on their best-fitting style if it stands out
  function coachStyle(L, assign, oppL, oppAssign) {
    let off = "bal", best = 0.25;
    for (const k of Object.keys(STYLE_NORM)) { const e = offEffect(L, { off: k, assign }, oppL, null); if (e > best) { best = e; off = k; } }
    const T = styleFits(oppL, oppAssign); let help = "bal", top = 0.6;
    for (const h of Object.keys(HELP_TAKES)) if (T[HELP_TAKES[h]] > top) { top = T[HELP_TAKES[h]]; help = h; }
    return { off, help };
  }
  // Plan effect for one side: its defence against the other side's offence, its key matchup, its pace, its roles.
  // press = consecutive games already pressed (fatigue builds after two).
  // v1.9.3 (display): how well defender D guards their player A, the same per-matchup number planEffect adds up
  function matchupScore(myL, D, A) {
    if (!D || !A) return 0;
    const threat = cl((A.adj.pts - 12) / 14, 0.2, 1.3);
    return 0.5 * (dsc(D) - prof(myL).avgD) * threat - sizeCost(D, A, threat);
  }
  function planEffect(myL, plan, oppL, press, oppAssign, oppPlan) {
    const me = prof(myL), op = prof(oppL), parts = {};
    let sc = 0;
    if (plan.def === "zone") sc = 0.6 + cl(0.6 * me.hide, 0, 1.8) - 1.7 * (op.shooters - 1.5) - (op.rebound ? 0.8 : 0);
    else if (plan.def === "press") sc = 1.0 * me.stoppers + 3 * (me.steal - 1.15) - 0.6 * (op.handle - 6) - 0.8 - 1.1 * Math.max(0, press - 2);
    else if (plan.def === "switch") sc = 3 * (me.vers - 1.6) - 0.6 * Math.max(0, (op.post - 19) / 4) - (op.top.adj.pts >= 27 ? 0.6 : 0);
    parts.scheme = cl(sc, -5, 4);
    // Five matchups (man and press only; a zone or a switching defence has no fixed assignments)
    let mu = 0;
    const mult = { man: 1, press: 0.7 }[plan.def] || 0;
    if (mult && plan.match) for (const s of S5) {
      const D = myL[s], A = oppL[plan.match[s]]; if (!D || !A) continue;
      const threat = cl((A.adj.pts - 12) / 14, 0.2, 1.3);
      let x = 0.5 * (dsc(D) - me.avgD) * threat - sizeCost(D, A, threat);
      if (oppAssign && oppAssign.scorer === plan.match[s]) x *= 1.25;      // keying on their primary scorer
      mu += mult * x;
    }
    parts.match = cl(mu, -3, 2.5);
    parts.pace = cl(plan.pace === "push" ? 0.35 * (me.trans - op.trans) : 0.4 * (me.halfc - op.halfc), -2, 2);
    parts.style = offEffect(myL, plan, oppL, oppPlan);
    parts.roles = roleEffect(myL, plan.assign).v;
    parts.oop = oopDefence(myL, plan, oppL);
    const v = cl(COACH * (parts.scheme + parts.match + parts.pace + parts.style) + parts.roles, -8, 8) + parts.oop;
    return { v, parts };
  }
  const defaultMatch = () => { const m = {}; for (const s of S5) m[s] = s; return m; };     // your PG guards their PG, and so on
  // Put defender (my slot) on their player (their slot); whoever had him takes the defender's old man
  function putOn(match, mine, theirs) {
    const m = { ...match }, other = S5.find(s => m[s] === theirs), old = m[mine];
    if (other && other !== mine) m[other] = old; m[mine] = theirs; return m;
  }
  // Coach's pick: best-fit roles, sensible matchup and pace, man-to-man. The safe default, not the optimum.
  function coachPlan(L, oppL, prev) {
    const me = prof(L), op = prof(oppL);
    const target = S5.find(s => oppL[s] === op.top);
    const plan = { assign: prev && prev.assign ? { ...prev.assign } : coachRoles(L), def: prev ? prev.def : "man", match: null, pace: "half" };
    plan.match = defaultMatch(L, oppL);
    // Out-of-position players guard someone their own size when possible (Jokic runs point but guards their centre)
    for (const s of S5) { const p = L[s]; if (!p || p.pos.includes(s)) continue;
      const t = S5.find(x => p.pos.includes(x) && oppL[x]); if (t) plan.match = putOn(plan.match, s, t); }
    const T = oppL[target], fitsSize = s => !T || sizePen(L[s], T) <= 0.45;
    const cands = S5.filter(s => L[s] && fitsSize(s)), pool = cands.length ? cands : S5.filter(s => L[s]);
    plan.match = putOn(plan.match, pool.reduce((a, s) => (dsc(L[s]) > dsc(L[a]) ? s : a), pool[0]), target);
    plan.pace = prev ? prev.pace : "half";
    const cs = coachStyle(L, plan.assign, oppL, null);
    plan.off = prev && prev.off ? prev.off : cs.off; plan.help = prev && prev.help ? prev.help : cs.help;
    return plan;
  }
  // One game: returns the result, scores, box score lines and a one-line reason
  function playGame(st, me, op, r, quick) {
    const g = st.games.length, HOME = [1, 1, 0, 0, 1, 0, 1], atHome = HOME[g] === (st.home ? 1 : 0);
    const em = planEffect(me.L, me.plan, op.L, me.plan.def === "press" ? st.myPress : 0, op.plan.assign, op.plan);
    const eo = planEffect(op.L, op.plan, me.L, op.plan.def === "press" ? st.opPress : 0, me.plan.assign, me.plan);
    const d = me.base + em.v - op.base - eo.v + (atHome ? HOME_EDGE : -HOME_EDGE);
    const won = r() < 1 / (1 + Math.exp(-d / L.k));
    st.myPress = me.plan.def === "press" ? st.myPress + 1 : 0; st.opPress = op.plan.def === "press" ? st.opPress + 1 : 0;
    const game = { won, home: atHome, d: Math.round(d * 10) / 10 };
    if (!quick) {
      const base = Math.round(104 + 6 * gauss(r)), m = Math.max(1, Math.round(Math.abs(4 + 0.3 * Math.abs(d) + 8 * gauss(r))));
      game.us = won ? base + m : base; game.them = won ? base : base + m;
      game.box = boxScore(me.L, me.plan, op.plan, op.L, game.us, r);
      game.obox = boxScore(op.L, op.plan, me.plan, me.L, game.them, r);
      game.why = reason(game, me, op, em, eo);
      game.mine = em.parts; game.theirs = eo.parts;
      const rd = rng(boxSeed(g, game.us, game.them));            // steals/blocks: own random numbers, same on both phones
      addDefence(me.L, game.box, rd); addDefence(op.L, game.obox, rd);
    }
    if (won) st.w++; else st.l++;
    st.games.push(game);
    return game;
  }
  // Steals and blocks for a box score (display only). Drawn from their OWN random numbers, never the game's, so
  // adding them changes no result: Poisson draws around his pace-adjusted per-game numbers (bench 60%).
  function poisson(lam, r) { let k = 0, t = Math.exp(-lam), p = r(); while (p > t && k < 30) { k++; p *= r(); } return k; }
  function addDefence(L, box, r) {
    for (const x of box) { const p = L[x.s]; if (!p) continue; const f = x.s === "6TH" ? 0.6 : 1;
      x.stl = poisson(Math.max(0, p.adj.stl) * f, r); x.blk = poisson(Math.max(0, p.adj.blk) * f, r); }
    return box;
  }
  const boxSeed = (g, us, them) => ((Math.imul(g + 1, 73856093) ^ Math.imul(us, 19349663) ^ Math.imul(them, 83492791)) >>> 0) || 1;
  function boxScore(myL, plan, oppPlan, oppL, pts, r) {
    const asg = withAuto(myL, plan.assign), roleOf = {};
    for (const R of ROLES) if (asg[R.k] && !R.stack) (roleOf[asg[R.k]] = roleOf[asg[R.k]] || []).push(R);
    const useOf = s => (roleOf[s] || []).reduce((m, R) => m * R.use, 1), isR = (s, k) => (roleOf[s] || []).some(R => R.k === k);
    const lines = [], my = prof(myL), guard = {};
    const mm = { man: 1, press: 0.7 }[oppPlan.def] || 0;
    const star = asg.scorer && myL[asg.scorer] ? asg.scorer : S5.filter(x => myL[x]).sort((a, b) => myL[b].adj.pts - myL[a].adj.pts)[0];
    if (mm && oppPlan.match) for (const s of S5) if (oppL[s]) guard[oppPlan.match[s]] = oppL[s];
    for (const s of CONFIG.slots) {
      const p = myL[s]; if (!p) continue;
      const R = roleOf[s], bench = s === "6TH";
      let w = Math.max(2, p.adj.pts) * useOf(s) * (bench ? 0.55 : 1) * Math.exp(0.28 * gauss(r));
      // v1.9.9 (display only): a good defender takes a bit more off his man (0.07 per defence point, was 0.05), and the
      // other side's help defence now shows: doubling the star cuts his share by 12% (his teammates score more), packing
      // the paint trims the bigs, running shooters off the line trims the shooters. Team points don't change, and
      // the game-to-game spread stays, so a star still has big nights against a stopper and a double team.
      const D = guard[s]; if (D) w *= cl(1 - mm * (0.07 * dsc(D) - 0.1 * sizePen(D, p)), 0.72, 1.18);
      const help = oppPlan.help;
      if (help === "double" && s === star) w *= 0.88;
      else if (help === "paint" && !bench && (s === "C" || s === "PF")) w *= 0.93;
      else if (help === "line" && has(p, "S")) w *= 0.93;
      if (oppPlan.def === "zone") w *= has(p, "S") ? (my.shooters >= 3 ? 1.1 : 1.04) : (p.pos.includes("C") ? 0.9 : 1);
      lines.push({ s, p, w });
    }
    const tw = lines.reduce((a, x) => a + x.w, 0);
    return lines.map(({ s, p, w }) => {
      const bench = s === "6TH";
      return { s, name: p.name, pts: Math.round(pts * w / tw),
        reb: Math.max(0, Math.round(p.adj.reb * (bench ? 0.6 : 1) * Math.exp(0.3 * gauss(r)))),
        ast: Math.max(0, Math.round(p.adj.ast * (bench ? 0.6 : 1) * (isR(s, "fg") ? 1.25 : isR(s, "scorer") ? 0.9 : 1) * Math.exp(0.3 * gauss(r)))) };
    }).sort((a, b) => b.pts - a.pts);
  }
  // Player averages for a Classic season that has ALREADY been played (flavour only). Each game keeps the result
  // season() gave it; this only invents a score with that winner and splits it with the same box score model the
  // Gauntlet uses. It has its own random numbers (seed), so nothing else in the game changes.
  function seasonStats(Lu, assign, sea, power, seed) {
    const r = rng(seed), plan = { assign: assign || coachRoles(Lu), def: "man", match: null }, none = { def: "none" };
    const r1 = v => Math.round(v * 10) / 10;
    const run = list => {                                      // list of [won, power edge]
      const m = {}; let pf = 0, pa = 0;
      for (const [won, d] of list) {
        const base = Math.round(104 + 6 * gauss(r)), mg = Math.max(1, Math.round(Math.abs(4 + 0.3 * Math.abs(d) + 8 * gauss(r))));
        const us = won ? base + mg : base; pf += us; pa += won ? base : base + mg;
        for (const x of addDefence(Lu, boxScore(Lu, plan, none, {}, us, r), r)) {
          const a = m[x.s] || (m[x.s] = { name: x.name, gp: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 });
          a.gp++; a.pts += x.pts; a.reb += x.reb; a.ast += x.ast; a.stl += x.stl; a.blk += x.blk;
        }
      }
      return { gp: list.length, pf: r1(pf / list.length), pa: r1(pa / list.length),
        players: CONFIG.slots.filter(s => m[s]).map(s => { const a = m[s];
          return { s, name: a.name, pts: r1(a.pts / a.gp), reb: r1(a.reb / a.gp), ast: r1(a.ast / a.gp), stl: r1(a.stl / a.gp), blk: r1(a.blk / a.gp) }; }) };
    };
    const reg = run(sea.games.map(w => [!!w, power - L.mean]));
    let po = null;
    if (sea.playoffs && sea.playoffs.rounds.length) {
      const list = [];
      sea.playoffs.rounds.forEach((x, i) => { const d = power - (L.mean + 6 + 4 * i);   // same opponents season() used
        for (let k = 0; k < x.w; k++) list.push([true, d]); for (let k = 0; k < x.l; k++) list.push([false, d]); });
      po = run(list);
    }
    return { reg, po };
  }
  function reason(game, me, op, em, eo) {
    const ours = game.box[0], theirs = game.obox[0], cand = [];
    const exp = (L, n) => { const p = Object.values(L).find(x => x.name === n); return p ? p.adj.pts : 15; };
    const oHot = theirs.pts / exp(op.L, theirs.name), mHot = ours.pts / exp(me.L, ours.name);
    // the matchup that went best (win) or worst (loss) for you
    let duel = null;
    if ({ man: 1, press: 1 }[me.plan.def] && me.plan.match) for (const s of S5) {
      const D = me.L[s], A = op.L[me.plan.match[s]]; if (!D || !A) continue;
      const line = game.obox.find(x => x.name === A.name); if (!line) continue;
      const ratio = line.pts / Math.max(4, A.adj.pts);
      if (!duel || (game.won ? ratio < duel.ratio : ratio > duel.ratio)) duel = { D, A, pts: line.pts, ratio };
    }
    const SCH = { zone: ["Your zone clogged the paint", "Their shooters punished your zone"], press: ["Your press sped them into mistakes", "Your legs were gone from pressing"],
      switch: ["Switching kept everyone in front", "Their bigs feasted on your switches"], man: ["", ""] };
    if (game.won) {
      if (em.parts.scheme >= 1) cand.push([em.parts.scheme, SCH[me.plan.def][0] + "."]);
      if (duel && duel.ratio <= 0.7 && duel.A.adj.pts >= 15) cand.push([1.6 - duel.ratio, `${lastName(duel.D)} held ${lastName(duel.A)} to ${duel.pts}.`]);
      if (mHot >= 1.3) cand.push([mHot, `${lastName({ name: ours.name })} took over with ${ours.pts}.`]);
      if (em.parts.pace >= 0.8) cand.push([em.parts.pace, me.plan.pace === "push" ? "You ran them off the floor." : "You controlled the tempo in the half-court."]);
      if (em.parts.style >= 0.6) cand.push([1.1 * em.parts.style, styleWhy(me, op, true)]);
      cand.push([0.5, game.us - game.them <= 4 ? "Closed out a tight one." : `${lastName({ name: ours.name })} led the way with ${ours.pts}.`]);
    } else {
      if (em.parts.scheme <= -1) cand.push([-em.parts.scheme, SCH[me.plan.def][1] + "."]);
      if (duel && duel.ratio >= 1.3) cand.push([duel.ratio + 0.1, `${lastName(duel.A)} torched ${lastName(duel.D)} for ${duel.pts}.`]);
      if (eo.parts.scheme >= 1) cand.push([eo.parts.scheme, `Their ${SCHEMES[op.plan.def].toLowerCase()} gave you problems.`]);
      if (oHot >= 1.3) cand.push([oHot, `${lastName({ name: theirs.name })} scored ${theirs.pts}.${me.plan.def === "zone" && op.L && Object.values(op.L).some(p => p.name === theirs.name && has(p, "S")) ? " The zone left him open." : ""}`]);
      if (em.parts.pace <= -0.8) cand.push([-em.parts.pace, me.plan.pace === "push" ? "Running with them played into their hands." : "The slow half-court game suited them."]);
      if (em.parts.style <= -0.6) cand.push([-1.1 * em.parts.style, styleWhy(me, op, false)]);
      if (eo.parts.style >= 0.8) cand.push([eo.parts.style, styleWhy(op, me, true, true)]);
      const worst = outOfPosition(me.L).notes.sort((a, b) => a.v - b.v)[0];
      if (worst && worst.v <= -2.5) {
        const p = me.L[worst.slot], t = me.plan.match && me.plan.match[worst.slot];
        const hidden = (me.plan.def === "man" || me.plan.def === "press") && t && p.pos.includes(t);
        if (!hidden) cand.push([1.2 - worst.v / 6, me.plan.def === "switch" ? `They hunted ${lastName(p)} on every switch.`
          : me.plan.def === "zone" ? `${lastName(p)} couldn't hold up at ${worst.slot} in the zone.` : `${lastName(p)} was out of his depth at ${worst.slot}.`]);
      }
      cand.push([0.5, game.them - game.us <= 4 ? "Lost a close one." : `${lastName({ name: theirs.name })} led them with ${theirs.pts}.`]);
    }
    cand.sort((a, b) => b[0] - a[0]);
    return cand[0][1];
  }
  // One line on how an offence style went (v1.9.0). side = the attacking team; theirs = it's the opponent's attack.
  function styleWhy(side, other, good, theirs) {
    const off = side.plan.off || "bal", h = (other.plan && other.plan.help) || "bal", F = styleFits(side.L, side.plan.assign);
    const star = side.L[F.first] ? lastName(side.L[F.first]) : "your star";
    const st = S5.map(s => other.L[s]).filter(Boolean);
    const rim = st.reduce((a, p) => (p.adj.blk > a.adj.blk ? p : a)), stop = st.reduce((a, p) => (dsc(p) > dsc(a) ? p : a));
    if (theirs) return { iso: `${star}'s isolations hurt you.`, paint: "They pounded the paint.", shoot: "Their shooting buried you.", motion: "Their ball movement carved you up.", bal: "Your help defence left the wrong man open." }[off];
    if (good) return { iso: `Iso ball through ${star} worked.`, paint: "You owned the paint.", shoot: "The shooting carried you.", motion: "The ball movement carved them up.", bal: "Their help defence left your best weapon open." }[off];
    if (off === "bal") return "Their help defence took away what you do best.";
    if (off === HELP_TAKES[h]) return { iso: `They doubled ${star} and nobody else stepped up.`, paint: "They packed the paint and dared you to shoot.", shoot: "They ran your shooters off the line." }[off];
    return { iso: `${lastName(stop)} smothered ${star} one-on-one.`, paint: `${lastName(rim)} shut down the paint.`, shoot: "The threes didn't fall against their perimeter D.", motion: "Not enough passers to make the motion offence work." }[off];
  }
  // After losing a game, the opponent looks for a better answer to your plan (most of the time it finds a good one)
  function counter(st, me, op, r) {
    const last = st.games[st.games.length - 1];
    const hot = last && last.box ? S5.find(s => me.L[s] && me.L[s].name === last.box[0].name) : null;
    const opts = [];
    const targets = [...new Set([hot, me.plan.assign && me.plan.assign.scorer, S5.find(s => me.L[s] === prof(me.L).top)].filter(s => s && S5.includes(s)))];
    const sets = [op.plan.match || defaultMatch()];
    for (const t of targets) for (const d of S5) if (op.L[d]) sets.push(putOn(op.plan.match || defaultMatch(), d, t));
    for (const def of Object.keys(SCHEMES)) for (const pace of Object.keys(PACES)) for (const match of sets) {
      const plan = { ...op.plan, def, pace, match };
      opts.push([planEffect(op.L, plan, me.L, def === "press" ? st.opPress : 0, me.plan.assign, me.plan).v, plan]);
    }
    opts.sort((a, b) => b[0] - a[0]);
    const pick = { ...(r() < 0.7 ? opts[0][1] : opts[Math.min(opts.length - 1, 1 + Math.floor(r() * 3))][1]) };
    // v1.9.0: their offence style against your help, and their help against your offence style. They find the best
    // answer only a quarter of the time: more often made the Gauntlet harder for anyone who never touches the styles
    // (series won 67.3% with no style counters, 65.7% at 50%).
    if (r() < 0.25) {
      let bo = pick.off || "bal", be = -9; for (const k of Object.keys(OFFENCES)) { const e = offEffect(op.L, { ...pick, off: k }, me.L, me.plan); if (e > be + 1e-9) { be = e; bo = k; } }
      let bh = pick.help || "bal", bm = 9; for (const h of Object.keys(HELPS)) { const e = offEffect(me.L, me.plan, op.L, { help: h }); if (e < bm - 1e-9) { bm = e; bh = h; } }
      pick.off = bo; pick.help = bh;
    }
    const old = op.plan, ch = [];
    if (pick.def !== old.def) ch.push(`switch to ${SCHEMES[pick.def].toLowerCase()}`);
    if ({ man: 1, press: 1 }[pick.def]) {
      const moved = S5.filter(d => op.L[d] && (old.match || {})[d] !== pick.match[d] && pick.match[d] === hot)[0] || S5.filter(d => op.L[d] && (old.match || {})[d] !== pick.match[d])[0];
      if (moved) ch.push(`put ${lastName(op.L[moved])} on ${lastName(me.L[pick.match[moved]])}`);
    }
    if (pick.pace !== old.pace) ch.push(pick.pace === "push" ? "push the pace" : "slow it down");
    if ((pick.off || "bal") !== (old.off || "bal")) ch.push(pick.off === "bal" ? "go back to a balanced attack" : `go ${OFFENCES[pick.off].toLowerCase()} on offence`);
    if ((pick.help || "bal") !== (old.help || "bal")) ch.push(pick.help === "bal" ? "stop overhelping" : HELPS[pick.help].toLowerCase());
    op.plan = pick;
    return ch.length ? ch : null;
  }
  // v1.9.1 (online 1v1 with coaching off): the side that lost the last game adjusts its plan, with the same logic the
  // Gauntlet opponent uses. st is from A's side. Returns { side: "a" | "b", changes } or null. Uses its own random
  // numbers (r), so it never changes a game's result except through the new plan.
  function adjustAfterLoss(st, A, B, r) {
    const last = st.games[st.games.length - 1]; if (!last) return null;
    if (last.won) { const ch = counter(st, A, B, r); return ch ? { side: "b", changes: ch } : null; }
    const m = { games: st.games.map(g => ({ ...g, box: g.obox, obox: g.box })), myPress: st.opPress, opPress: st.myPress };
    const ch = counter(m, B, A, r); return ch ? { side: "a", changes: ch } : null;
  }
  function playDuel(st, A, B, r) {
    const game = playGame(st, A, B, r);
    const ea = planEffect(A.L, A.plan, B.L, A.plan.def === "press" ? Math.max(0, st.myPress - 1) : 0, B.plan.assign, B.plan);
    const eb = planEffect(B.L, B.plan, A.L, B.plan.def === "press" ? Math.max(0, st.opPress - 1) : 0, A.plan.assign, A.plan);
    game.whyB = reason({ won: !game.won, us: game.them, them: game.us, box: game.obox, obox: game.box }, B, A, eb, ea);
    return game;
  }
  function newSeries(me, op) { return { games: [], w: 0, l: 0, home: me.base >= op.base, myPress: 0, opPress: 0, events: [] }; }
  const over = st => st.w === 4 || st.l === 4;
  // Odds of winning the series with these plans, no adjustments (fixed seed so the number is stable)
  function coachOdds(me, op, n, from) {
    const rr = rng(4242); let w = 0; n = n || 400;
    for (let i = 0; i < n; i++) {
      const st = from ? { ...from, games: from.games.slice() } : newSeries(me, op);
      while (!over(st)) playGame(st, me, op, rr, true); if (st.w === 4) w++;
    }
    return Math.round(100 * w / n);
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
  function native(p, slot) { return slot === "6TH" || p.pos.includes(slot); }   // one of his positions
  function fits() { return true; }                                                // anyone can go anywhere (at a cost)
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
  // v1.9.2: seen = every "team|era" already landed on during this pick; a respin never goes back to one of them
  // (before, only the current one was skipped, so a second era respin went straight back about 1 time in 5)
  const notSeen = (cur, seen) => c => c[0] + "|" + c[1] !== cur.team + "|" + cur.era && !(seen && seen.includes(c[0] + "|" + c[1]));
  function respinTeam(players, lineup, cur, r, seen) {
    const ok = notSeen(cur, seen);
    const ts = [...new Set(combos(players, lineup).filter(c => c[1] === cur.era && c[0] !== cur.team && ok(c)).map(c => c[0]))];
    return ts.length ? { team: pick(ts, r), era: cur.era } : null;
  }
  function respinEra(players, lineup, cur, r, seen) {
    const ok = notSeen(cur, seen);
    const es = combos(players, lineup).filter(c => c[0] === cur.team && c[1] !== cur.era && ok(c)).map(c => c[1]);
    return es.length ? { team: cur.team, era: pick(es, r) } : null;
  }

  const api = { CONFIG, ERAS, PACE, ROLE, W, build, chemistry, rate, rng, season, expectedWins, grade,
                open, fits, pool, combos, spin, respinTeam, respinEra, opponents, gauntletPool, series, bestLineup, GAUNTLET,
                ROLES, SCHEMES, PACES, OFFENCES, HELPS, styleRaw, styleFits, offEffect, coachStyle, canHold, playDuel, adjustAfterLoss, matchupScore, seasonStats, outOfPosition, posSkill, slotCost, sizePen, oopDefence, native, putOn, defaultMatch, roleFit, fitLabel, roleEffect, coachRoles, coachPlan, planEffect, playGame, counter, newSeries, coachOdds, profile };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.DD = api;
})(typeof window !== "undefined" ? window : globalThis);

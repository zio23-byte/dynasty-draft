"""Build players.js for Dynasty Draft from the Kaggle "NBA Stats (1947-present)" dataset
(https://www.kaggle.com/datasets/sumitrodatta/nba-aba-baa-stats, scraped from Basketball-Reference).

Usage:  python3 tools/build_players.py path/to/csv_folder players.js

One entry per player per franchise per decade (e.g. Jordan / Bulls / 1990s), with:
  - per-game stats, and the same stats pace-adjusted to 100 possessions using each season's league pace
  - minutes-weighted WS/48 and BPM
  - All-Star, All-NBA (1st/2nd/3rd), All-Defense (1st/2nd), MVP, DPOY, Finals MVP and rings earned during that
    stint only (a season counts for the franchise he played most games for; rings need 10+ games for the champion)
  - Hall of Fame flag (career honour; kept in the data but not used for scoring)
  - roles derived from the numbers, plus a few hand tags (glue, clutch, leader) for well-known players
Update FINALS below each June, then rerun.
"""
import sys, json, re
import pandas as pd
import numpy as np

SRC = sys.argv[1] if len(sys.argv) > 1 else "."
OUT = sys.argv[2] if len(sys.argv) > 2 else "players.js"
FIRST, LAST = 1961, 2026          # seasons by end year: 1960-61 .. 2025-26 (the current, unfinished season is left out)
MIN_MP, MIN_G = 2000, 60           # a stint needs this many minutes and games to make the pool
                                   # (scaled down when the franchise only existed for 1-2 seasons of that decade)

# Historical team codes -> current franchise
FR = {"ATL":"ATL","STL":"ATL","BOS":"BOS","NJN":"BKN","NYN":"BKN","NYA":"BKN","NJA":"BKN","BRK":"BKN",
      "CHH":"CHA","CHA":"CHA","CHO":"CHA","CHI":"CHI","CHP":"WAS","CHZ":"WAS","BAL":"WAS","CAP":"WAS","WSB":"WAS","WAS":"WAS",
      "CLE":"CLE","DAL":"DAL","DEN":"DEN","DNA":"DEN","DNR":"DEN","DET":"DET","PHW":"GSW","SFW":"GSW","GSW":"GSW",
      "SDR":"HOU","HOU":"HOU","INA":"IND","IND":"IND","BUF":"LAC","SDC":"LAC","LAC":"LAC","LAL":"LAL","VAN":"MEM","MEM":"MEM",
      "MIA":"MIA","MIL":"MIL","MIN":"MIN","NOH":"NOP","NOK":"NOP","NOP":"NOP","NYK":"NYK","SEA":"OKC","OKC":"OKC","ORL":"ORL",
      "SYR":"PHI","PHI":"PHI","PHO":"PHX","POR":"POR","CIN":"SAC","KCO":"SAC","KCK":"SAC","SAC":"SAC",
      "DLC":"SAS","TEX":"SAS","SAA":"SAS","SAS":"SAS","TOR":"TOR","NOJ":"UTA","UTA":"UTA"}
ABA_KEEP = {"NJA","NYA","NYN","DNR","DNA","INA","DLC","TEX","SAA"}   # ABA clubs that joined the NBA

# Champions by season end year (NBA, plus ABA titles of franchises that joined the NBA)
CHAMPS = {1961:"BOS",1962:"BOS",1963:"BOS",1964:"BOS",1965:"BOS",1966:"BOS",1967:"PHI",1968:"BOS",1969:"BOS",1970:"NYK",
 1971:"MIL",1972:"LAL",1973:"NYK",1974:"BOS",1975:"GSW",1976:"BOS",1977:"POR",1978:"WAS",1979:"OKC",1980:"LAL",1981:"BOS",
 1982:"LAL",1983:"PHI",1984:"BOS",1985:"LAL",1986:"BOS",1987:"LAL",1988:"LAL",1989:"DET",1990:"DET",1991:"CHI",1992:"CHI",
 1993:"CHI",1994:"HOU",1995:"HOU",1996:"CHI",1997:"CHI",1998:"CHI",1999:"SAS",2000:"LAL",2001:"LAL",2002:"LAL",2003:"SAS",
 2004:"DET",2005:"SAS",2006:"MIA",2007:"SAS",2008:"BOS",2009:"LAL",2010:"LAL",2011:"DAL",2012:"MIA",2013:"MIA",2014:"SAS",
 2015:"GSW",2016:"CLE",2017:"GSW",2018:"GSW",2019:"TOR",2020:"LAL",2021:"MIL",2022:"GSW",2023:"DEN",2024:"BOS",2025:"OKC",
 2026:"NYK"}
ABA_CHAMPS = {1970:"IND",1972:"IND",1973:"IND",1974:"BKN",1976:"BKN"}
FINALS = {1969:"Jerry West",1970:"Willis Reed",1971:"Kareem Abdul-Jabbar",1972:"Wilt Chamberlain",1973:"Willis Reed",
 1974:"John Havlicek",1975:"Rick Barry",1976:"Jo Jo White",1977:"Bill Walton",1978:"Wes Unseld",1979:"Dennis Johnson",
 1980:"Magic Johnson",1981:"Cedric Maxwell",1982:"Magic Johnson",1983:"Moses Malone",1984:"Larry Bird",1985:"Kareem Abdul-Jabbar",
 1986:"Larry Bird",1987:"Magic Johnson",1988:"James Worthy",1989:"Joe Dumars",1990:"Isiah Thomas",1991:"Michael Jordan",
 1992:"Michael Jordan",1993:"Michael Jordan",1994:"Hakeem Olajuwon",1995:"Hakeem Olajuwon",1996:"Michael Jordan",
 1997:"Michael Jordan",1998:"Michael Jordan",1999:"Tim Duncan",2000:"Shaquille O'Neal",2001:"Shaquille O'Neal",
 2002:"Shaquille O'Neal",2003:"Tim Duncan",2004:"Chauncey Billups",2005:"Tim Duncan",2006:"Dwyane Wade",2007:"Tony Parker",
 2008:"Paul Pierce",2009:"Kobe Bryant",2010:"Kobe Bryant",2011:"Dirk Nowitzki",2012:"LeBron James",2013:"LeBron James",
 2014:"Kawhi Leonard",2015:"Andre Iguodala",2016:"LeBron James",2017:"Kevin Durant",2018:"Kevin Durant",2019:"Kawhi Leonard",
 2020:"LeBron James",2021:"Giannis Antetokounmpo",2022:"Stephen Curry",2023:"Nikola Jokić",2024:"Jaylen Brown",
 2025:"Shai Gilgeous-Alexander",2026:"Jalen Brunson"}
# Hand tags the numbers can't see: G glue guy, C clutch, L leader
HAND = {}
try:
    import os
    hp = os.path.join(os.path.dirname(__file__), "hand_tags.json")
    HAND = json.load(open(hp))
except Exception:
    pass

def rd(name): return pd.read_csv(f"{SRC}/{name}.csv")
tot = rd("Player Totals"); adv = rd("Advanced"); ts = rd("Team Summaries")
pace = ts[ts.team == "League Average"].set_index(["season", "lg"])["pace"].to_dict()
# What each franchise was called in each decade (Thunder 2000s -> SEA SuperSonics), and how many seasons it played
tt = ts[(ts.team != "League Average") & ts.abbreviation.isin(FR.keys()) & ts.season.between(FIRST, LAST)].copy()
tt = tt[(tt.lg == "NBA") | ((tt.lg == "ABA") & tt.abbreviation.isin(ABA_KEEP))]
tt["fr"], tt["era"] = tt.abbreviation.map(FR), ((tt.season - 1) // 10) * 10
SHOW = {"PHO": "PHX", "BRK": "BKN", "CHO": "CHA"}                 # modern spellings of Basketball-Reference codes
TEAM_ERA, SEASONS = {}, {}
for (fr, era), g in tt.groupby(["fr", "era"]):
    top = g.groupby("abbreviation").season.nunique().sort_values(ascending=False).index[0]
    name = g[g.abbreviation == top].sort_values("season").team.iloc[-1].replace("*", "").strip()
    TEAM_ERA[f"{fr}|{int(era)}"] = [SHOW.get(top, top), name]
    SEASONS[(fr, int(era))] = g.season.nunique()

key = ["season", "lg", "player_id", "team"]
df = tot.merge(adv[key + ["ws", "bpm", "dbpm", "usg_percent", "ast_percent", "trb_percent", "blk_percent", "stl_percent"]],
               on=key, how="left")
pbp = rd("Player Play By Play")[key + ["pg_percent", "sg_percent", "sf_percent", "pf_percent", "c_percent",
                                       "net_plus_minus_per_100_poss"]].rename(columns={"net_plus_minus_per_100_poss": "onoff"})
df = df.merge(pbp, on=key, how="left")
df = df[df.season.between(FIRST, LAST)]
df = df[(df.lg == "NBA") | ((df.lg == "ABA") & df.team.isin(ABA_KEEP))]
df = df[df.team.isin(FR.keys())].copy()
df["fr"] = df.team.map(FR)
# A few seasons have no listed position: use the player's most common one
mode_pos = df.dropna(subset=["pos"]).groupby("player_id").pos.agg(lambda v: v.mode().iloc[0])
df["pos"] = df.pos.fillna(df.player_id.map(mode_pos)).fillna("SF")
df["era"] = ((df.season - 1) // 10) * 10
df = df.rename(columns={"pf": "fouls"})                        # personal fouls ("pf" below is the pace factor)
df["pf"] = [100.0 / pace.get((s, l), pace.get((s, "NBA"), 100.0)) for s, l in zip(df.season, df.lg)]

# ---------------------------------------------------------------------------------------------------------------
# Steals and blocks before 1973-74 (never officially recorded). Three layers, best evidence wins:
#  1. A model trained on 1974-1990 seasons (when they were recorded) predicts each missing season from what WAS
#     recorded: rebounds, assists, points, shots, free throws, fouls, minutes, height, weight, position. Counting
#     stats are compared with that season's league average (1960s rebounds are inflated by missed shots) and the
#     targets are per 100 possessions, so the model works across eras. Checked on 1991-95 seasons it never saw.
#  2. Players who were still playing in 1973-74 calibrate their own estimates: the ratio of their first real
#     seasons to what the model says for those seasons is applied to their earlier, unrecorded ones (shrunk
#     toward 1 when the real sample is small). That carries Thurmond's, West's or Frazier's real level back.
#  3. Two hand anchors from documented unofficial counts (Sports Reference blog, Mar/Apr 2026):
#     - Wilt: 446 blocks in 1972-73, a full-season tally kept by the Lakers (Long Beach Independent, 1 Apr 1973).
#       Every season of his uses that per-minute, pace-adjusted rate.
#     - Russell: no full-season tally exists. In the 13 games where both were tracked, Russell averaged 5.5
#       blocks to Wilt's 6.2, so his career blocks are set to 5.5/6.2 of Wilt's.
#     Unofficial steals tallies are not used: they ran far above real ones (West 7.4 a game vs 2.6 in 1973-74).
# Estimated numbers keep the "~" in the app.
def _estimate_stl_blk(df):
    import os
    from sklearn.ensemble import HistGradientBoostingRegressor
    ci_ = rd("Player Career Info")[["player_id", "ht_in_in", "wt"]]
    d = df.merge(ci_, on="player_id", how="left")
    d.index = df.index
    POSN = {"PG": 1, "SG": 2, "SF": 3, "PF": 4, "C": 5}
    d["posn"] = d.pos.astype(str).str.split("-").str[0].map(POSN).fillna(3)
    feats = ["trb", "ast", "pts", "fga", "fta", "fouls"]
    ok = d.mp > 0
    for k in feats + ["stl", "blk"]:
        d[k + "36"] = np.where(ok, d[k] / d.mp.where(ok, 1) * 36, np.nan)
    # league per-36 average of each counting stat, per season and league
    lgm = {}
    for (s, l), g in d[d.mp > 0].groupby(["season", "lg"]):
        lgm[(s, l)] = {k: g[k].sum() / g.mp.sum() * 36 for k in feats}
    TR = d[(d.lg == "NBA") & d.season.between(1974, 1990)]
    ref = {k: np.mean([lgm[(s, "NBA")][k] for s in range(1974, 1991)]) for k in feats}
    for k in feats:
        d[k + "_r"] = [v / lgm[(s, l)][k] * ref[k] if lgm[(s, l)][k] > 0 else np.nan
                       for v, s, l in zip(d[k + "36"], d.season, d.lg)]
    d["mpg"] = d.mp / d.g.clip(lower=1)
    X = [k + "_r" for k in feats] + ["ht_in_in", "wt", "mpg", "posn"]
    tr = d.loc[TR.index][(TR.mp >= 500)].dropna(subset=X + ["stl36", "blk36"])
    med = tr[X].median()
    pred = {}
    for k in ["stl", "blk"]:
        m = HistGradientBoostingRegressor(loss="poisson", max_iter=300, learning_rate=0.05,
                                          early_stopping=False, random_state=0)
        m.fit(tr[X], tr[k + "36"] * tr.pf)
        per100 = m.predict(d[X].fillna(med))
        pred[k] = per100 / d.pf * d.mp / 36                      # back to this season's raw total
    d["p_stl"], d["p_blk"] = pred["stl"], pred["blk"]
    # 2. own first real seasons (up to two, 500+ minutes, within 3 seasons of his last unrecorded one)
    ratio = {}
    miss = d[d.stl.isna() | d.blk.isna()]
    for pid, gm in miss.groupby("player_id"):
        last = gm.season.max()
        real = d[(d.player_id == pid) & d.stl.notna() & d.blk.notna() & (d.mp >= 500)
                 & d.season.between(last + 1, last + 3)].sort_values("season").head(2)
        if not len(real): continue
        n = real.mp.sum() / 1500                                   # ~ one full season = weight 1
        for k in ["stl", "blk"]:
            r = real[k].sum() / max(real["p_" + k].sum(), 1e-6)
            ratio[(pid, k)] = min(1.8, max(0.6, 1 + (r - 1) * n / (n + 1)))
    for k in ["stl", "blk"]:
        f = d.player_id.map(lambda p: ratio.get((p, k), 1.0))
        est = d[k].isna()
        df.loc[est, k] = (d.loc[est, "p_" + k] * f[est]).round(1)
        df["est_" + k] = est
    # 3. documented anchors. Wilt blocks at his 1972-73 rate in every season (per minute, pace-adjusted): more
    #    minutes and faster 1960s games mean more blocks per game. Conservative: his peak was likely higher.
    wm = (df.player_id == "chambwi01") & df.est_blk
    w73 = df[wm & (df.season == 1973)]
    if len(w73):
        rate = 446 / w73.mp.sum() * float(w73.pf.iloc[0])
        df.loc[wm, "blk"] = (rate * df.loc[wm, "mp"] / df.loc[wm, "pf"]).round(1)
    if os.environ.get("DD_ESTDUMP"):
        dd = df.assign(p_stl=d.p_stl, p_blk=d.p_blk)
        dd[df.est_blk][["player", "season", "team", "g", "mp", "stl", "blk", "p_stl", "p_blk"]].to_csv(os.environ["DD_ESTDUMP"])
    wilt = df[(df.player_id == "chambwi01") & df.est_blk]
    russ = df[(df.player_id == "russebi01") & df.est_blk]
    if len(wilt) and len(russ):
        target = 5.5 / 6.2 * wilt.blk.sum() / wilt.g.sum()
        df.loc[russ.index, "blk"] = (russ.blk * target / (russ.blk.sum() / russ.g.sum())).round(1)
    return df
df = _estimate_stl_blk(df)
df["ring"] = [(CHAMPS.get(s) == f and l == "NBA") or (ABA_CHAMPS.get(s) == f and l == "ABA")
              for s, f, l in zip(df.season, df.fr, df.lg)]
df["ring"] = df.ring & (df.g >= 10)

# Accolades are credited to the stint (franchise + decade) where they were earned.
# A season belongs to the franchise the player played the most games for that year.
prim = df.sort_values("g").groupby(["player_id", "season"]).tail(1)
SEASON_KEY = {(p, s): (p, f, e) for p, s, f, e in zip(prim.player_id, prim.season, prim.fr, prim.era)}
def tally(frame, weight=None):
    out = {}
    for i, (p, s) in enumerate(zip(frame.player_id, frame.season)):
        k = SEASON_KEY.get((p, s))
        if k: out[k] = out.get(k, 0) + (1 if weight is None else weight[i])
    return out
ast = rd("All-Star Selections"); ast = ast[ast.lg.isin(["NBA", "ABA"])]
AS = tally(ast)
et = rd("End of Season Teams"); et = et[et.lg == "NBA"]
def team(t, n): return tally(et[(et.type == t) & (et.number_tm == n)])
AN1, AN2, AN3 = team("All-NBA", "1st"), team("All-NBA", "2nd"), team("All-NBA", "3rd")
AD1, AD2 = team("All-Defense", "1st"), team("All-Defense", "2nd")
aw = rd("Player Award Shares"); win = aw[aw.winner == True]
MVP = tally(win[win.award == "nba mvp"]); ABAMVP = tally(win[win.award == "aba mvp"]); DPOY = tally(win[win.award == "nba dpoy"])
ci = rd("Player Career Info"); HOF = dict(zip(ci.player_id, ci.hof))
# Listed height (inches) and weight (lb), one career value per player (Basketball-Reference)
HT = {k: int(v) for k, v in zip(ci.player_id, ci.ht_in_in) if pd.notna(v)}
WT = {k: int(v) for k, v in zip(ci.player_id, ci.wt) if pd.notna(v)}
LABEL = dict(zip(ci.player_id, ci.pos.fillna("")))
LABEL_POS = {"G": ["PG", "SG"], "F": ["SF", "PF"], "C": ["C"], "G-F": ["SG", "SF"], "F-G": ["SG", "SF"],
             "F-C": ["PF", "C"], "C-F": ["PF", "C"]}
# Career position(s): the listed position with the most career minutes, plus a second one at 40%+ (Duncan PF/C).
# Every card of a player includes these, so every KD can play SF and every KG can play PF.
_cp = df.assign(p1=df.pos.str.split("-").str[0]).groupby(["player_id", "p1"]).mp.sum().reset_index()
_cp["sh"] = _cp.mp / _cp.groupby("player_id").mp.transform("sum")
CAREER = {}
for _pid, _g in _cp.sort_values("mp", ascending=False).groupby("player_id"):
    CAREER[_pid] = [r.p1 for i, r in enumerate(_g.itertuples()) if (i == 0 or r.sh >= 0.4) and r.p1 in ("PG", "SG", "SF", "PF", "C")]
RINGS = df[df.ring].groupby(["player_id", "fr", "era"]).season.nunique().to_dict()
names = df.groupby("player_id").player.first().to_dict()
ids_by_name = {}
for i, nm in names.items(): ids_by_name.setdefault(nm, i)
fm = pd.DataFrame([(ids_by_name[n], s) for s, n in FINALS.items() if n in ids_by_name], columns=["player_id", "season"])
FMVP = tally(fm)
CLUTCH = tally(win[win.award == "nba clutch_poy"])
# Team record each season, for the derived Leader tag (franchise, season) -> win %
TG = {(f, int(x)): int(w + l) for f, x, w, l in zip(tt.fr, tt.season, tt.w, tt.l) if pd.notna(w)}   # team games played
REC = {(f, int(x)): w / (w + l) for f, x, w, l in zip(tt.fr, tt.season, tt.w, tt.l) if pd.notna(w) and w + l > 0}

def wavg(v, w):
    m = v.notna() & w.notna() & (w > 0)
    return float((v[m] * w[m]).sum() / w[m].sum()) if m.any() and w[m].sum() > 0 else None

import os
PEAK = os.environ.get("DD_PEAK", "1") == "1"
GLUE_ONOFF = float(os.environ.get("DD_GLUE", "4"))
LEAD_AS, LEAD_WIN = int(os.environ.get("DD_LEAD_AS", "2")), float(os.environ.get("DD_LEAD_WIN", "0.6"))
# Weights by season rank within a stint (best first); seasons beyond the list count PEAK_REST. v1.8.2: best 3 full,
# 4th half, the rest a quarter (was best 4 full, rest 0.35: one bad 4th season dragged short peaks like Derrick Rose's
# 2010s Bulls card below Josh Giddey's). Override with DD_PEAK_W / DD_PEAK_REST.
PEAK_REST = float(os.environ.get("DD_PEAK_REST", "0.25"))
PEAK_W = [float(x) for x in os.environ.get("DD_PEAK_W", "1,1,1,0.5").split(",")]
PEAK_FULL = sum(1 for x in PEAK_W if x >= 1)

# Hand fixes for the main position (display only), where a one-season card's listing hides how a player is known:
# Magic's and Bird's 1979-80 rookie cards are listed SG and PF that season.
MAIN_FIX = {("johnsma02", "LAL", 1970): "PG", ("birdla01", "BOS", 1970): "SF"}

def make_row(pid, fr, era, g):
    """One entry from a group of season rows: a whole stint, or a single season (for Prime)."""
    G_real, g0 = g.g.sum(), g
    if PEAK and len(g) > PEAK_FULL:
        # Peak-weighted: a decade average buries a player's best years under his rookie, injury and
        # decline seasons. Seasons are ranked by value; rank i counts PEAK_W[i], the rest PEAK_REST.
        tal = [season_talent(x) for x in g.itertuples()]
        rank = {j: r for r, j in enumerate(sorted(range(len(g)), key=lambda i: -tal[i]))}
        w = pd.Series([PEAK_W[rank[i]] if rank[i] < len(PEAK_W) else PEAK_REST for i in range(len(g))], index=g.index)
        g = g.copy()
        for c in ["g", "mp", "pts", "trb", "ast", "stl", "blk", "ws", "x3p", "x3pa", "ft", "fta"]:
            g[c] = g[c] * w
    G, MP = g.g.sum(), g.mp.sum()
    out = {}
    for k in ["pts", "trb", "ast"]:
        out[k] = g[k].sum() / G
        out["a" + k] = (g[k] * g.pf).sum() / G
    for k in ["stl", "blk"]:                    # pre-1973-74 seasons are estimated (see _estimate_stl_blk)
        out[k] = g[k].sum() / G; out["a" + k] = (g[k] * g.pf).sum() / G
    est_share = float(g[g.est_stl | g.est_blk].g.sum() / G)   # shown with "~" when mostly estimated
    pfac = float((g.g * g.pf).sum() / G)
    ws48 = float(g.ws.sum() * 48 / MP)
    bh = g[g.bpm.notna()]
    bpm = wavg(bh.bpm, bh.mp) if bh.mp.sum() >= 0.3 * MP else None
    dbpm = wavg(bh.dbpm, bh.mp) if bh.mp.sum() >= 0.3 * MP else None
    usg, astp, trbp = wavg(g.usg_percent, g.mp), wavg(g.ast_percent, g.mp), wavg(g.trb_percent, g.mp)
    blkp, stlp = wavg(g.blk_percent, g.mp), wavg(g.stl_percent, g.mp)
    x3pa = g.x3pa.sum() / G if g.x3pa.notna().any() else 0
    x3p = g.x3p.sum() / g.x3pa.sum() if g.x3pa.sum() > 0 else 0
    ftp = g.ft.sum() / g.fta.sum() if g.fta.sum() > 0 else 0
    posm = g.groupby("pos").mp.sum().sort_values(ascending=False)
    order = ["PG", "SG", "SF", "PF", "C"]
    pos = [p for p in posm.index if posm[p] >= 0.2 * MP and p in order] or [posm.index[0]]
    # Positions come from data first:
    #  - every position he was listed at for 20%+ of the stint's minutes (Basketball-Reference, one per season)
    #  - his career position label (G, F, C, G-F, F-C), in every era. From 1996-97 on, play-by-play can veto it:
    #    a label position only counts if he played 5%+ of his minutes there (10%+ for C), so Jokic (C-F) stays
    #    C only and Steph (G) stays PG only, but Kobe (G-F) gets SF and Wade (G) gets PG
    #  - 1996-97 on: every position he played 15%+ of his minutes at (25%+ for C; lower C bars pick up
    #    'tallest man on the floor' minutes, e.g. KD as a C)
    #  - always his career position(s); one position is fine (Russell, Shaq, Jokic are C only)
    pos = set(pos)
    pb = g[g.pg_percent.notna()]
    pbp_cols = ["pg_percent", "sg_percent", "sf_percent", "pf_percent", "c_percent"]
    pbp = None
    if pb.mp.sum() >= 0.3 * MP:
        pbp = {pz: float((pb[col] * pb.mp).sum() / pb.mp.sum()) for col, pz in zip(pbp_cols, order)}
        for pz, v in pbp.items():
            if v >= (25 if pz == "C" else 15): pos.add(pz)
        for pz in LABEL_POS.get(LABEL.get(pid, ""), []):
            if pbp[pz] >= (10 if pz == "C" else 5): pos.add(pz)
    else:
        pos.update(LABEL_POS.get(LABEL.get(pid, ""), []))
    pos.update(CAREER.get(pid, []))
    pos = sorted(pos, key=order.index)
    lo, hi = order.index(pos[0]), order.index(pos[-1])
    prim = order.index(posm.index[0]) if posm.index[0] in order else lo
    pos = order[lo:hi + 1]                       # a continuous range (PG/SF -> PG/SG/SF)
    while len(pos) > 4:                          # drop whichever end is farthest from his main position
        pos = pos[1:] if prim - order.index(pos[0]) > order.index(pos[-1]) - prim else pos[:-1]
    # Main position (shown first): the position Basketball-Reference LISTED him at for the most real minutes in this
    # stint (unweighted: peak weighting is for stats, not for what he was). Play-by-play estimates are not used here:
    # they often disagree with how a player is known (Iverson PHI 2000s: PBP says PG 52/46, listed SG 63/37).
    # Close splits go to his career position: if it's within 15 points of the top listed one, it wins
    # (LeBron MIA 48/52 -> SF, Iverson PHI 1997-2000 PG 56/44 -> SG). Then play-by-play, then the smaller spot.
    M0 = g0.mp.sum(); lm0 = g0.groupby("pos").mp.sum()
    lst0 = {p: float(lm0.get(p, 0) / M0) for p in order}
    q0 = g0[g0.pg_percent.notna()]
    pbp0 = {pz: float((q0[c] * q0.mp).sum() / q0.mp.sum()) for c, pz in zip(pbp_cols, order)} if q0.mp.sum() > 0 else {}
    car = CAREER.get(pid, [])
    main = max(pos, key=lambda p: (round(lst0[p], 4), round(pbp0.get(p, 0), 4), p in car[:1], -order.index(p)))
    if car and car[0] in pos and car[0] != main and lst0[car[0]] >= lst0[main] - 0.15: main = car[0]
    if MAIN_FIX.get(K0 := (pid, fr, int(era))) in pos: main = MAIN_FIX[K0]
    shown = [main] + [p for p in pos if p != main]          # e.g. "SF/SG/PF"; the engine sorts it back to PG-C order
    name = names[pid]
    K = (pid, fr, era)
    # Roles from the numbers
    r = set()
    if (usg or 0) >= 28 or out["apts"] >= 23: r.add("A")
    if (astp or 0) >= 28 or out["aast"] >= 7: r.add("P")
    # Shooters, judged against their era: the three-point line arrived in 1979-80 and volume grew slowly
    if era >= 2000:
        if (x3pa >= 5 and x3p >= .345) or (x3pa >= 3 and x3p >= .36) or (x3pa >= 1.5 and x3p >= .40): r.add("S")
    elif era >= 1980:
        if (x3pa >= 1 and x3p >= .35) or (x3pa >= 2.5 and x3p >= .33): r.add("S")
    if "S" not in r and ftp >= .85 and out["pts"] >= 15: r.add("S")   # pure shooters of any era (mid-range)
    if (blkp or 0) >= 3.5 or out["ablk"] >= 1.8: r.add("R")
    if est_share >= 0.5 and "C" in pos and out["atrb"] >= 12: r.add("R")   # the pre-1974 rule still applies
    wing = any(p in ("PG", "SG", "SF") for p in pos)            # perimeter stoppers must guard the perimeter
    if wing and (AD1.get(K, 0) + AD2.get(K, 0) >= 1 or (dbpm or 0) >= 1.5 or (stlp or 0) >= 2.5): r.add("D")
    if (trbp or 0) >= 16 or out["atrb"] >= 11: r.add("B")
    if usg is not None and usg <= 19 and ws48 >= .12 and MP / G >= 24: r.add("G")
    if FMVP.get(K): r.add("C")
    # Intangibles derived from data (hand tags only fill gaps):
    #  Glue   - low-usage starter whose team was much better with him on the floor (on/off, 1997+)
    #  Leader - multiple-time All-Star on a team that won 60%+ of its games with him
    #  Clutch - Finals MVP or the league's Clutch Player of the Year in this stint
    pb2 = g0[g0.onoff.notna() & (g0.mp >= 500)]
    if pb2.mp.sum() >= 0.5 * g0.mp.sum() and (usg or 99) <= 21 and MP / G >= 22 and ws48 >= .09 \
            and wavg(pb2.onoff, pb2.mp) >= GLUE_ONOFF: r.add("G")
    recs = [(REC.get((fr, int(x)), None), gg) for x, gg in zip(g0.season, g0.g)]
    recs = [(w_, gg) for w_, gg in recs if w_ is not None]
    winp = sum(w_ * gg for w_, gg in recs) / sum(gg for _, gg in recs) if recs else 0
    if AS.get(K, 0) >= LEAD_AS and winp >= LEAD_WIN: r.add("L")
    if CLUTCH.get(K): r.add("C")
    for t in HAND.get(name, ""):                 # clutch/leader only in stints where he was already a star
        if t == "G" or AS.get(K, 0) or FMVP.get(K): r.add(t)
    roles = "".join(t for t in "APSRDBGCL" if t in r)
    f1 = lambda v: None if v is None else round(v, 1)
    return [name, fr, int(era), "/".join(shown),
            f1(out["pts"]), f1(out["trb"]), f1(out["ast"]), f1(out["stl"]), f1(out["blk"]),
            f1(out["apts"]), f1(out["atrb"]), f1(out["aast"]), f1(out["astl"]), f1(out["ablk"]),
            int(bool(HOF.get(pid, False))), AS.get(K, 0), RINGS.get(K, 0),
            MVP.get(K, 0) + 0.5 * ABAMVP.get(K, 0), DPOY.get(K, 0), roles,
            round(ws48, 3), f1(bpm), FMVP.get(K, 0),
            AN1.get(K, 0), AN2.get(K, 0), AN3.get(K, 0), AD1.get(K, 0), AD2.get(K, 0),
            int(round(G_real)), round(pfac, 3), pid, f1(dbpm),
            sum(1 << ((int(x) - 1) % 10) for x in set(g0.season)),   # seasons played in this stint, as bits of the decade
            1 if est_share >= 0.5 else 0,                             # steals/blocks mostly estimated (pre-1973-74)
            HT.get(pid), WT.get(pid)]                                 # listed height (in) and weight (lb)

def season_talent(x):
    """Stats-only value of one season, same formula as engine.js (box value + impact)."""
    big = x.pos in ("C", "PF")
    stl = x.stl * x.pf if pd.notna(x.stl) else 1.0 * x.pf
    blk = x.blk * x.pf if pd.notna(x.blk) else (1.2 if big else 0.35) * x.pf
    raw = (0.344 * x.pts + 0.63 * x.trb + 0.617 * x.ast) * x.pf / x.g + 1.139 * stl / (x.g if pd.notna(x.stl) else 1) \
          + 1.252 * blk / (x.g if pd.notna(x.blk) else 1)
    soft = raw if raw <= 20 else 20 + 0.35 * (raw - 20)
    ws48 = x.ws * 48 / x.mp
    bpm = x.bpm if pd.notna(x.bpm) else 50 * (ws48 - 0.10)
    return 9 + 0.55 * soft + 0.6 * (0.5 * bpm + 30 * (ws48 - 0.10))

rows = []
for (pid, fr, era), g in df.groupby(["player_id", "fr", "era"]):
    share = min(1.0, SEASONS.get((fr, int(era)), 10) / 3)      # e.g. 1989-90 Magic: one season -> a third of the cutoff
    # Shortened seasons (1998-99 lockout, 2011-12, 2019-20 COVID, 2020-21): the games bar is 70% of the games his
    # team actually played in his seasons there, and the minutes bar shrinks with season length, if that's lower.
    tg = sum(TG.get((fr, int(x)), 82) for x in set(g.season))
    if g.g.sum() < min(MIN_G * share, 0.7 * tg) or g.mp.sum() < min(MIN_MP * share, MIN_MP * tg / 82): continue
    rows.append(make_row(pid, fr, era, g))

# Prime: each kept player's best single season (40+ games, 1,200+ minutes for one team),
# with that season's stats and the accolades of the stint (franchise + decade) it belongs to.
kept = {r[30] for r in rows}
cand = df[df.player_id.isin(kept) & (df.g >= 40) & (df.mp >= 1200)].copy()
cand["tal"] = [season_talent(x) for x in cand.itertuples()]
best = cand.sort_values("tal").groupby("player_id").tail(1)
# Hand-picked Prime seasons (iconic seasons over the value formula): Wilt's 50.4 ppg 1961-62
PRIME_FIX = {"chambwi01": 1962}
for pid_, yr in PRIME_FIX.items():
    pick = cand[(cand.player_id == pid_) & (cand.season == yr)]
    if len(pick): best = pd.concat([best[best.player_id != pid_], pick.head(1)])
primes = []
for x in best.itertuples():
    row = make_row(x.player_id, x.fr, x.era, df.loc[[x.Index]])
    primes.append(row + [int(x.season)])
# A Prime can play every position any version of him played: one season often shows only one position, but at
# his peak he could play all of his career's spots (Prime Paul George: SF and SG; Prime LeBron: all of his).
# Union of the Prime's own positions and every card of his, gaps filled; his main position stays first.
card_pos = {}
for r in rows:
    card_pos.setdefault(r[30], set()).update(r[3].split("/"))
POS_ORDER = ["PG", "SG", "SF", "PF", "C"]
for pr in primes:
    shown = pr[3].split("/")
    allp = set(shown) | card_pos.get(pr[30], set())
    idx = sorted(POS_ORDER.index(p) for p in allp)
    full = POS_ORDER[idx[0]:idx[-1] + 1]
    pr[3] = "/".join([shown[0]] + [p for p in full if p != shown[0]])
primes.sort(key=lambda x: x[30])
rows.sort(key=lambda x: (x[1], x[2], x[0]))
TEAMS = {"ATL":"Hawks","BOS":"Celtics","BKN":"Nets","CHA":"Hornets","CHI":"Bulls","CLE":"Cavaliers","DAL":"Mavericks",
 "DEN":"Nuggets","DET":"Pistons","GSW":"Warriors","HOU":"Rockets","IND":"Pacers","LAC":"Clippers","LAL":"Lakers",
 "MEM":"Grizzlies","MIA":"Heat","MIL":"Bucks","MIN":"Timberwolves","NOP":"Pelicans","NYK":"Knicks","OKC":"Thunder/Sonics",
 "ORL":"Magic","PHI":"76ers","PHX":"Suns","POR":"Trail Blazers","SAC":"Kings/Royals","SAS":"Spurs","TOR":"Raptors",
 "UTA":"Jazz","WAS":"Wizards/Bullets"}
with open(OUT, "w", encoding="utf-8") as f:
    f.write("/* Generated by tools/build_players.py from Basketball-Reference data (Kaggle: sumitrodatta/nba-aba-baa-stats).\n"
            "   Row: [name, team, decade, positions (main one first), PTS, REB, AST, STL, BLK, adjPTS, adjREB, adjAST, adjSTL, adjBLK,\n"
            "         HOF (career), then for this stint only: All-Star, rings, MVP, DPOY, roles, WS/48, BPM, Finals MVP, All-NBA 1st, 2nd, 3rd,\n"
            "         All-Defense 1st, 2nd, games, pace factor, player id, defensive BPM, seasons-in-decade bitmask,\n"
            "         steals/blocks estimated (1 = pre-1973-74 estimate), height (in), weight (lb)]\n"
            "   adj* = per game rescaled to 100 possessions with each season's league pace. Do not edit by hand: rerun the script. */\n")
    f.write("window.TEAMS = " + json.dumps(TEAMS) + ";\n")
    f.write("/* What each franchise was called in each decade: [code, full name] */\n")
    f.write("window.TEAM_ERA = " + json.dumps(TEAM_ERA, ensure_ascii=False) + ";\n")
    f.write("window.PLAYERS = [\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n];\n")
    f.write("/* Prime seasons: same row layout for one season, plus the season's end year at the end. */\n")
    f.write("window.PRIMES = [\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in primes) + "\n];\n")
print(len(primes), "prime seasons,", len(rows), "entries,", df.player_id.nunique(), "players in range,", len({r[30] for r in rows}), "players kept")

# Optional test dump (DD_DUMP=path): every real team-season with its record and its top players by minutes,
# used by the accuracy tests to check projected strength against real results.
if os.environ.get("DD_DUMP"):
    rec = {(f, int(s)): (int(w), int(l)) for f, s, w, l in zip(tt.fr, tt.season, tt.w, tt.l) if pd.notna(w)}
    out = []
    for (fr, s), g in df.groupby(["fr", "season"]):
        if (fr, int(s)) not in rec: continue
        g = g.sort_values("mp", ascending=False).head(8)
        out.append([fr, int(s), *rec[(fr, int(s))], [[p, int(m)] for p, m in zip(g.player_id, g.mp)]])
    json.dump(out, open(os.environ["DD_DUMP"], "w"))

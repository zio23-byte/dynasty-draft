# Dynasty Draft

Draft an all-time basketball team one spin at a time. Unlike a pure-stats draft game, your season is decided by three things:

- **Stats**: points, rebounds, assists, steals and blocks, pace-adjusted to a 100-possession game so fast 1960s stat lines don't dominate, with diminishing returns on huge stat lines (blocks and steals are weighted heavily, like the 82-0 game). Steals and blocks weren't recorded before 1973-74; those seasons are estimated (marked ~): a model trained on 1974-1990 seasons predicts them from height, weight, rebounds, assists, scoring, shots, fouls, minutes and position (era-adjusted); players still active in 1973-74 calibrate their earlier seasons with their own first recorded ones; Wilt uses the Lakers' unofficial 446 blocks in 1972-73 (5.4 a game) at the same pace-adjusted rate for every season, and Russell is set to 5.5/6.2 of Wilt's career rate (their head-to-head unofficial counts). Building players.js now needs scikit-learn. Cards also show each player's listed height (and weight in the detailed view).
- **Impact**: Win Shares per 48 minutes and Box Plus/Minus for each player's stint (era-neutral advanced stats).
- **Pedigree**: Hall of Fame, All-Star, All-NBA (all three teams) and All-Defense selections, MVPs, Finals MVPs, DPOYs and rings. Rings are weighted by the player's stature, so role players with rings don't outrank ringless stars. All-NBA counts 0.21 / 0.11 / 0.08 for 1st / 2nd / 3rd team (set from how much better than an All-Star those players actually were, 1974-2026; an All-Star is 0.15); All-Defense 0.10 / 0.07. Up to 5 MVPs, 6 Finals MVPs and 6 rings count per card.
- **Chemistry**: fit, not star count, checked against every real NBA season since 1961. Playmaking, rim protection and rebounding are graded against real rosters (only lineups thinner than almost any real team are penalised); spacing, perimeter defence (defensive BPM), a sixth man who covers what the starters lack; glue guys, leaders and closers derived from data (on/off, All-Stars on winning teams, Finals MVP / Clutch Player of the Year); real teammates only if they actually shared a season.

Each round you **spin** for a franchise and a decade, with **3 team respins and 3 era respins for the whole draft**. Tap a player, then tap his spot on the court; tap a player already on the court to move him or swap him with a teammate. Positions come from data: his career position (every version of KD can play SF, every KG can play PF), the positions he was listed at with that team in that decade, real time-at-position from play-by-play (1996-97 on, 15%+ of minutes, 25%+ at C), and his career position label (G, F, C, G-F, F-C), which play-by-play can veto from 1996-97 on if he barely played there. Some players have one position (Russell, Shaq, Jokic: C only; Steph, CP3: PG only). His main position is shown first: the position Basketball-Reference listed him at for the most minutes with that team in that decade, with close splits going to his usual career position.

**Out of position**: anyone can go in any spot, at a cost you see on the court before you place him: −1.5 / −3.5 / −6 / −8.5 for one to four spots over, up to 75% less if he has what the spot needs. Moving up to a bigger spot needs size (rebounding, blocks, rim protection); moving down needs guard skills (passing, shooting, perimeter defence). Jokic at PG costs about −2, Steph at C the full −8.5. In a coached game, half the cost is defence: in man or press you skip it if you have him guard someone his size; in a zone it always counts; switching makes it 50% worse. Draft PG, SG, SF, PF, C and a sixth man, then play an 82-game season and the playoffs.

**Modes**: the app opens on a main menu. *Classic* is draft, then an 82-game season and playoffs. *Gauntlet* is draft, then straight into five best-of-seven series. Tap the logo any time to get back to the menu; a game in progress can be continued from there.

**Coaching**: after a Classic draft, pick *Quick play* (Coach's pick, straight to the season) or *Coach it* (set roles and swap your lineup); settings has *Always quick play*. The lineup sits at the top of every coaching screen as a small version of the draft court: tap one player, then another, to swap them (the chips show what each swap costs or saves). The sixth-man spark is automatically whoever is sixth man. Each player can hold one offensive role (primary scorer, second option, floor general, glue guy), one defensive role (defensive anchor) and Leader; primary scorer plus floor general is allowed but is a heavy load unless he's a great fit for both. Out of position costs power (1.5 one spot over, 3.5 further), cut by up to 75% if he has that position's skills. In the Gauntlet, each series offers *Quick play* or *Coach it*, and after a loss *Keep going* or *Adjust the plan*. In the Gauntlet, each series has a game plan: assignments, lineup (swap anyone, sixth man included; out of position costs power), defence scheme, who guards who (five matchups, position against position by default, used in man and press); a matchup's size mismatch is half position gap and half real height gap (3+ inches; shorter defenders get posted up, taller ones beaten off the dribble, half as much if versatile) and pace, based on a scouting report. Every game shows a short box score and why it went that way, in a pop-up after each game (turn it off in settings to see them all in the list instead); adjust after a loss, and watch the opponent adjust after theirs. When a series ends you always get the series stats: both teams' averages, a series MVP, an X-factor, the best game and why it went the way it did. Series odds can be shown in settings (off by default). After a Classic season, the results screen shows each player's regular-season and playoff averages (points, rebounds, assists, steals and blocks), sixth man included. They come from box scores built around the season's already-decided results, so they never change the record; they're also kept with Hall of Fame teams. Role fits come from real data: a defensive anchor needs DPOY or All-Defense recognition, or real rim protection (blocks), so Jokic is a stretch and Kawhi, Payton and Gobert are great fits; leadership is half that card's accolades, half the player's whole career. A Prime card can play every position any version of that player played. *Replay the season* lets you run it back with the same six: Quick play again or Coach it (your last plan is kept).

**Hall of Fame**: on the results screen, tap *Save to Hall of Fame* to keep a team you want to remember (up to 60, stored on your device). Open them from the trophy button: name a team, see its lineup and chemistry, or send it back through the Gauntlet.

**The Gauntlet**: after a draft, spin for an opponent and play a best-of-seven series. Five rounds, each harder than the last: the best lineups of real franchise-decades (round 1 and 2), franchise All-Time teams and Team USA (1992 Dream Team, 2004, 2008 Redeem Team, 2012), and finally the decade All-Star teams. Lose once and the run is over.

**Power-ups** (each once per game, and they stack: use two or all three in the same round; Prime goes to the next player you pick): **Double pick** (two players from one spin), **Trade** (send a player on the court away to reopen his spot) and **Prime** (upgrade a player to his best single season, picked by all-round value, with his best résumé: the accolades of whichever of his team-and-decade cards has the most, plus a Hall of Fame badge if he's in. Wilt's Prime is hand-picked: his 50.4 ppg 1961-62 season). Open **Settings** (the gear) for sound, **advanced stats on/off**, the scoring guide and a new draft. Advanced stats switch between just PPG/RPG/APG/SPG/BPG and the full view with value, WS/48, BPM, accolades and roles.

## Play it on your phone like an app

1. Create a new public repository on GitHub (for example `dynasty-draft`) and upload every file in this folder, keeping the `icons` folder.
2. In the repository go to **Settings → Pages**, set **Source** to *Deploy from a branch*, choose `main` and `/ (root)`, and save.
3. After a minute your game is live at `https://<your-username>.github.io/dynasty-draft/`.
4. **iPhone**: open that link in Safari → Share → **Add to Home Screen**. **Android**: open it in Chrome → menu → **Install app** (or Add to Home screen).

It opens full screen with its own icon and keeps working offline after the first visit.

## Customise

- `players.js`: generated, don't edit by hand. It holds every player with 2,000+ minutes (scaled down for shortened seasons) for a franchise in a decade from 1960-61 to 2025-26 (about 4,500 entries).
- `tools/build_players.py`: rebuilds `players.js` from the Kaggle dataset [NBA Stats (1947-present)](https://www.kaggle.com/datasets/sumitrodatta/nba-aba-baa-stats) (scraped from Basketball-Reference). Download it, unzip, then run
  `python3 tools/build_players.py path/to/unzipped_folder players.js` (needs `pandas`). Each June, add the new champion and Finals MVP to the `CHAMPS` and `FINALS` lists at the top of the script, and move `LAST` forward a season.
- `tools/hand_tags.json`: extra glue guy, clutch and leader tags on top of the ones derived from data. Add names here, then rebuild.
- `engine.js`: `CONFIG` at the top holds the respin counts, sixth-man weight, pedigree weight, diminishing returns and how strong the league is. Raise `league.mean` to make winning harder.
- After changing files, bump `VERSION` in `sw.js` so installed copies pick up the update.

Roles (alpha scorer, playmaker, shooter, rim protector, stopper, rebounder) are worked out from each stint's usage, assist, rebound, block and steal rates and three-point shooting. This is an unofficial fan project, not affiliated with the NBA or the 82-0 game.

## Online 1v1

Play a friend: **Online 1v1** on the main menu, enter your name, **Create a game**, then share the link or the 4-digit code. Your friend opens the link (or types the code under *Join game*).

- **Draft:** snake order (A, B, B, A, A, B…), 12 picks, a spin for every pick. You get **10 seconds once the reels stop** (the host can set 10 s to 1 min in the lobby), and the clock resets on every respin. When your opponent's reels stop, your screen shows their options so you can decide whether to Block. Run out of time and you get the best player available, put in his best spot. A player drafted by one side is gone for the other.
- **Power-ups:** Double pick (uses up your next turn), Trade (your own players only), Prime, plus **Block** (once per draft: force your opponent's spin onto a new team).
- **Series:** best of seven. After every game a result screen shows the score, the series and who starred for 10 seconds; tap OK to skip it, and once you both have, the next phase starts early. Before every game you both set a secret game plan: **45 seconds before game 1, 20 seconds between games, plus 5 seconds of extra time to lock in** (the host can change these in the lobby: 30 s to 1 min 30 s before game 1, 15 s to 1 min between games). **Scout** (once per series) shows their plan in a pop-up, frozen at the moment you scouted it ("before game 1", "after game 3"), and whether it was locked in; tap *Their plan* to see it again. The host can turn **coaching off** in the lobby, so both teams just play on Coach's pick, game after game. Plans are revealed when the game is played. **Scout** (once per series) shows your opponent's plan. The second picker gets home court.
- If a phone drops out, the game keeps going on the clock, and reopening the app puts you back in. Either player can **Resign** (tap twice) during the draft or the series; the other wins.
- **Session scoreboard:** rematches in the same room keep a running tally of series won by each player.
- **Series stats:** at the end of a series, tap *Series stats* for both teams' per-game averages, the series MVP, the X-factor (who beat his usual scoring by the most), the best single game, and why the winner won.
- During your opponent's turn you stay on your own court (rearrange your lineup); tap *See their options* to view their list and use Block.

### Switching it on (Firebase, free)
1. console.firebase.google.com → **Create a project** (Analytics off).
2. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable**.
3. **Build → Realtime Database → Create database** (Singapore), locked mode. **Rules** tab:
```
{ "rules": { "rooms": { "$code": { ".read": "auth != null", ".write": "auth != null", ".validate": "$code.matches(/^[A-Z0-9]{4,6}$/)" } } } }
```
4. Project settings → Your apps → **Web `</>`** → register → copy the `firebaseConfig` values into `firebase-config.js` as `window.FIREBASE_CONFIG = { ... };`.

To test without Firebase, open two tabs of the same browser with `?net=local` added to the address.


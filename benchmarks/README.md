# Benchmarks

How Pastille compares with the free clipboard managers for macOS, measured on one machine with the
same 1,000 copies. **Pastille's own author wrote and ran this benchmark**: read it with that in mind,
run it yourself, and open an issue if a competitor deserves a better setting.

## What is measured

| Metric | How |
|---|---|
| Startup | `timing.swift startup`: from launch to the app's menu bar item existing (through accessibility: macOS 26 draws menu bar items itself), 10 runs |
| Palette opening | `timing.swift palette`: from the shortcut to a window of the app on screen, 20 runs |
| Memory | physical footprint (`footprint`, as Activity Monitor counts it), all of the app's processes, idle after 30 s, then after the palette was opened 20 times |
| CPU at rest | CPU seconds used over 60 s, idle |
| Disk | the app's data folder, with the 1,000 copies |
| Network | open connections while idle (`lsof -i`) |
| Privacy | `privacy.sh`: is a copy found in clear in the data folder; is a copy marked concealed (as password managers mark theirs) kept |

Times are reported as median (p50) and p95, never as a mean: what people live with is the tail.

## The rules

- **Same copies, same path.** `corpus.mjs` writes copies from a fixed seed (text of every length,
  links, code, e-mails, colours, JSON, and one 800×600 image every 100 copies); no personal data. The
  run published here used its first 1,000. `copier.swift` puts them on the real pasteboard, with every
  app running: each app captures them as it would capture a person's copies. Maccy, Clipy and CopyQ
  then held 1,001, 1,001 and 997 copies (CopyQ missed four while its default timer tolerance was on).
- **Each app in its best documented setting.** History limits raised where the default is lower
  (Maccy 200 → `historySize` 10,000; Clipy 30 → `kCPYPrefMaxHistorySizeKey` 10,000; CopyQ 200 →
  `config maxitems 10000`). CopyQ checks the clipboard every 500 ms with a 5 s timer tolerance and missed
  one copy in five at 0.6 s apart: it ran with `COPYQ_CLIPBOARD_MONITOR_TOLERANCE_MS=0` while copies
  were made. CopyQ's official build ships with a broken signature on macOS (Homebrew disabled its cask):
  it was re-signed ad hoc locally. Everything else at its default. CopyQ gets a global shortcut (⌃⌥V) to show
  its history, since it has none by default.
- **One app at a time** for timings, memory and CPU: the others quit.
- **Everything published**: the scripts here, the raw `results.tsv` and `privacy.tsv`.

## Limits

- One machine (below). Your Mac will differ in absolute numbers, less in the order.
- "Window on screen" is when macOS shows the window, not when every pixel is drawn.
- Search speed is not measured yet: timing it through accessibility proved unreliable (CopyQ does not
  expose its filtered list to accessibility at all).
- Startup could not be timed for Clipy and CopyQ (their menu bar item is not exposed the same way):
  marked "not measured", never estimated.
- Three figures were taken again right after the run, each app alone as in the run: Pastille's and
  Clipy's palette (a window was still open when the first 20 runs began; `measure.sh` now presses Escape
  first), with Clipy's memory after use, and CopyQ's disk (the first run read the wrong folder,
  `~/.config/copyq`, instead of `~/Library/Application Support/copyq`).
- Raycast is free but is a launcher that does far more than a clipboard history, and the paid apps
  (Paste, Pastebot, Alfred's Powerpack) are left out: the comparison is between free clipboard managers.

## Budgets checked at every change

Pastille 1.0's budgets are tests: a change that breaks one fails the Check workflow. They hold on the
reference machine, a MacBook Air M1 (16 GB, macOS 26). Each budget test first times a fixed piece of
work (`calibration.js`: 60 ms in JavaScriptCore, 16 ms in Node on the M1) and gives a slower machine,
such as a CI runner, as much more time as that work takes it there; a faster machine gets no less.

| Budget | Where | Measured on the M1 |
|---|---|---|
| Search 10,000 copies ≤ 50 ms at p95, typos included | `app/test/performance.test.ts` | 1 to 10 ms |
| Build the rows on screen of 10,000 copies ≤ 5 ms | `app/test/performance.test.ts` | under 1 ms |
| Open the palette ≤ 75 ms at p95, warm and cold, 10,000 copies | `macos/Tests/PastilleTests/PaletteBudgetTests.swift` | 6 to 20 ms |
| Type a key ≤ 50 ms at p95, the first after an opening included | same | 36 to 40 ms at worst |
| No code reaches the network but the update check people agree to | `app/test/no-network.test.ts` | — |
| Nothing the tests run reaches another machine, on macOS and on GNOME | `macos/scripts/no-network.sb`, `linux/test/run.sh` | — |
| No dependency sends telemetry, analytics or crash reports, npm or Swift | `app/test/no-telemetry.test.ts` | — |
| No copy is lost: a relaunch, a refused keychain, a damaged file | `StoreTests.swift`, `linux/test/unit.test.js` | — |
| The history of the benchmark's 1,000 copies ≤ 80 KB on disk | `RestBudgetTests.swift`, `linux/test/unit.test.js` | 61 KB on macOS (LZFSE), 47 KB on GNOME (zlib) |
| A clipboard check at rest ≤ 0.05 % of the CPU (macOS checks every 0.4 s) | `RestBudgetTests.swift` | 0.8 µs a check |
| At rest, nothing wakes the palette more than once a minute | `linux/test/engine.test.js` | one timer, every 5 minutes |
| Scroll 10,000 copies, a screenshot every 15: every row in sight drawn, its image decoded ≤ 64 px, ≤ 10 MB added after the first tenth | `macos/Tests/PastilleTests/ScrollBench.swift`, `linux/test/unit.test.js` | GNOME: 56 px, 0.01 MB added |

The numbers of the resource budgets live in [`budgets.json`](budgets.json), read by these tests and by
`pastille.sh`, which fails when the released app goes over one: memory at rest (22 MB) and after use
(40 MB), CPU at rest (0.05 %), disk for 1,000 copies with their images (3.5 MB). Those four need the app
itself running for minutes, so they are checked by hand with `pastille.sh`, not at every change.
The scroll's two (`rowThumbnailPixels`, `scrollMemoryGrowthMB`) are checked at every change, in tests.

Memory is measured in the app itself, not in a test process (which keeps what the app gives back):
at rest under 22 MB with 10,000 copies (19 MB on the M1), and a palette let go gives its memory back
(31 MB after use with 9,900 copies, 42 MB before).

GNOME has the same opening measure, run by hand: `BENCH=1 npm run linux:check:shell` opens the
palette 20 times on 10,000 copies in a headless GNOME Shell (Ubuntu 24.04 in Docker) and times it
from `open()` to the palette painted. On the M1 (1 December 2026): warm 13 / 20 ms, cold 23 / 31 ms
(p50 / p95). The Mac's in-process bench (`PASTILLE_BENCH=1 swift test --filter PaletteOpenBench`)
gave 2.6 / 2.6 ms warm and 15 / 32 ms cold the same day. Neither is the time to a window on screen,
which only `pastille.sh` measures, with 1,000 copies. A history takes 1,000 copies at most as they
are made (`core/src/model.js`, favourites aside): 10,000 come from a saved history.

## Run it

```bash
node benchmarks/corpus.mjs > benchmarks/out/corpus.jsonl
swiftc -O -o benchmarks/out/copier benchmarks/copier.swift
# quit every other clipboard manager, start the ones measured, then (about 15 minutes, keep the Mac awake):
head -1000 benchmarks/out/corpus.jsonl > benchmarks/out/corpus-1000.jsonl
caffeinate -dimsu benchmarks/out/copier benchmarks/out/corpus-1000.jsonl 0.6
benchmarks/privacy.sh
benchmarks/measure.sh
```

Your terminal needs the Accessibility permission (the scripts press the apps' shortcuts). While the
copier runs, do not copy anything yourself.

## Results — 1 December 2026

Same MacBook Air M1, the same 1,000 copies. Pastille built from `main` after the performance work
(production build, signed, with its update checker); Maccy 2.8.0, Clipy 1.4.2, CopyQ 17.0.0 kept the
histories of the first run. Only what was missing or had changed was measured. Raw data:
[`results/2026-12-01-macbook-air-m1.tsv`](results/2026-12-01-macbook-air-m1.tsv).

| p50 / p95 | Pastille | Maccy | Clipy | CopyQ |
|---|---|---|---|---|
| Startup (menu bar item through accessibility) | 220 / 388 ms | 741 / 912 ms | 903 / 1,047 ms | not measured ¹ |
| Palette opening | 90 / 106 ms | (81 / 89 ms on 30 Nov) | (104 / 122 ms) | (155 / 166 ms) |
| Search "185", "350", "571" (from the screen) | 86, 61, 93 ms | 497, 517, 529 ms | no search field | 37, 46, 36 ms |
| Memory after 20 openings and the searches | 36 MB | (99 MB) | (40 MB) | (85 MB) |
| CPU at rest · network | 0.02 % · none | | | |
| Disk · app | 2.4 MB · 5.7 MB | | | |

¹ CopyQ runs a helper process of the same name; the run asked it, and it never answers. The tool now
asks every process of the name, and startup becomes "the app's event loop answers" for every app.

Pastille's memory at rest in this run (35 MB) is left out: Pastille shows its palette at launch and the
run measured it open. In a development build with the palette closed it takes 15 MB with 1,000 copies
and 19 MB with 9,900; `measure.sh` now closes every window first. Pastille alone is now measured with
`pastille.sh`, on the same Mac as the others, beside the installed app (see the README's comparison).

The search times end when the list under the search field stops changing on screen, captured about
every 9 ms: they include drawing, and Pastille's 61–93 ms against its 2–10 ms of searching in the
script point at its drawing, being looked into.

## Results — 30 November 2026

MacBook Air M1, 16 GB, macOS 26.5, on mains power. Pastille 0.6.1, Maccy 2.8.0, Clipy 1.4.2, CopyQ 17.0.0.
Raw data: [`results/`](results/).

| | Pastille | Maccy | Clipy | CopyQ |
|---|---|---|---|---|
| Startup, p50 / p95 | 328 / 367 ms | 655 / 696 ms | not measured | not measured |
| Palette opening, p50 / p95 | 117 / 123 ms | 81 / 89 ms | 104 / 122 ms | 155 / 166 ms |
| Memory at rest | 35 MB | 48 MB | 23 MB | 65 MB |
| Memory after 20 openings | 33 MB | 99 MB | 40 MB | 85 MB |
| CPU at rest | 0.03 % | 0.03 % | 0.02 % | 0.03 % |
| Disk, 1,000 copies | 2.4 MB | 6.0 MB | 8.1 MB | 3.3 MB |
| App size | 5.6 MB | 11 MB | 37 MB | 92 MB |
| Network connections at rest | 0 | 0 | 0 | 0 |
| A copy found in clear in the data folder | no | yes | yes | yes |
| A copy marked concealed found in clear | no¹ | no | yes | yes |

¹ Pastille's history is encrypted, so this check cannot see inside it; Pastille does not keep concealed
copies by design (see the README, *Private by design*).

Maccy opens its window fastest, Clipy next; Clipy uses the least memory at rest; Pastille starts fastest, takes the
least disk and is the only one of the four whose history is not readable on disk.

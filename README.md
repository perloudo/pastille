<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.svg">
    <img src="docs/media/hero-light.svg" width="100%" alt="Pastille, your clipboard with a memory: press ⇧⌘V, type two letters, press ↵, and the copy is pasted where you were. For macOS 12 or later and GNOME 46 or later, MIT licensed.">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/getpastille/pastille/releases/latest"><strong>Download for Mac</strong></a> ·
  <a href="#linux-ubuntu-gnome">Install on GNOME</a> ·
  <a href="https://getpastille.pages.dev">Website</a>
  <br><br>
  <a href="https://github.com/getpastille/pastille/releases/latest"><img src="https://img.shields.io/github/v/release/getpastille/pastille?label=download&color=4f46e5" alt="Latest release"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/demo-dark.gif">
    <img src="docs/media/demo-light.gif" width="440" alt="The Pastille palette: the history, then typing lyo finds the favorite address before a train ticket in the history, then ⌘T adds a reply pasted three times to the favorites">
  </picture>
</p>

You copy a link, then a line of code, and the link is gone. Pastille keeps everything you copy:
press <kbd>⇧</kbd><kbd>⌘</kbd><kbd>V</kbd>, type two letters, hit <kbd>↵</kbd>, and it is pasted
where you were. Free, open source, and your copies stay on your computer.

## Why Pastille

- **The keyboard does everything.** One shortcut opens it, <kbd>⌘</kbd><kbd>K</kbd> lists every
  other action with its key written next to it, and the mouse is optional.
- **It finds things the way you remember them.** `app:mail yesterday` works, accents and typos are
  forgiven, and a word also finds the text inside screenshots, the app, the page title or the link a
  copy came from. The words found are in bold in the rows and the preview, typos included.
- **It pastes clean.** Tracking parameters come off links, PDF text comes back as paragraphs, and
  answers copied from ChatGPT or Claude lose their "Sure! Here it is:".
- **It keeps secrets out of sight.** Copies from 1Password, API keys, IBANs, card numbers and
  one-time codes are hidden, then forgotten.
- **It stays on your Mac.** The history is encrypted on disk, there is no account, and the only
  network request is the daily update check you agree to.

## Find anything you copied

Text, links, code, colours, images and files from the Finder all land in the history, the latest on
top. Type a few words to search, or narrow it down with a filter: each one turns into a small
pastille under the field, and a click takes it away.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/filter-dark.png">
    <img src="docs/media/filter-light.png" width="440" alt="The filter app:terminal shown as a pastille under the search field, with two copies from Terminal">
  </picture>
</p>

<details>
<summary>Every filter</summary>

| Type | To keep |
|---|---|
| `app:safari` | what came from Safari |
| `type:link`, `type:image`, `type:code`, `type:file`, `type:colour` (or `lien`, `fichier`, `couleur`…) | one kind of copy |
| `today`, `yesterday`, `monday`… (or `aujourd'hui`, `hier`, `lundi`…) | what you copied that day |
| `date:2026-11-28`, `week`, `week:2026-11-23`, `month`, `month:2026-11` (or `semaine`, `mois`) | what you copied that day, week (from Monday) or month; <kbd>⌥←</kbd> <kbd>⌥→</kbd> step to the one before or after |
| `pasted` (or `collé`) | what you pasted, the latest pasted first, even if you copied more since |
| `"hier soir"` | the words themselves, quotes and all |

</details>

Each row says what it is at a glance: a colour shows its swatch, a link its site, a file its name.
A long copy gets a title, such as the subject of a mail, a heading, the function some code defines
or the error a trace ends with; otherwise it shows its first words. <kbd>⌘</kbd><kbd>K</kbd> → *Rename…*
names it yourself. Pastille also remembers where you copied from, the web
page or the window, and <kbd>⌘</kbd><kbd>O</kbd> takes you back there.

## Paste it clean

What you paste is what you meant to copy.

| You copied | Pastille pastes |
|---|---|
| `https://shop.example/item?id=42&utm_source=news&fbclid=…` | `https://shop.example/item?id=42` |
| A paragraph from a PDF, broken at every line | The paragraph, in one piece |
| "Sure! Here it is: …" and "Let me know if…" around an AI answer | The answer, with its Markdown turned into bold, lists and tables in Mail or Slack |
| Rich text | Rich text, or plain text with <kbd>⌥</kbd><kbd>↵</kbd> |
| Files from the Finder | The files |

<details>
<summary>Paste several copies at once, or one by one</summary>

Need several things at once? Select them with <kbd>⇧</kbd><kbd>↓</kbd> or <kbd>⌘</kbd>-click, and
<kbd>↵</kbd> pastes them as one block, one per line. Into a Markdown editor or a terminal, Markdown
stays as it is.

Filling a form from a mail? Select the name, the email and the address, and <kbd>⇧</kbd><kbd>↵</kbd>
pastes them one by one: the first goes at once, then each <kbd>⌘</kbd><kbd>V</kbd>, in any app,
pastes the next. A range comes out in the order you copied it, copies picked with
<kbd>⌘</kbd>-click in the order you picked them. The menu bar icon shows how far you are (`2/3`).
There is nothing to stop: it ends after the last copy, as soon as you copy something else, or after
two minutes without pasting.

</details>

## Keep at hand what comes back

Most of the time you paste what you just copied, so the latest copy is always on top. Your address,
an email, a reply you send every week come back again and again: <kbd>⌘</kbd><kbd>T</kbd> keeps a
copy in Favorites for good. Type a few letters later, and a matching copy from your boards shows up
before the history. A copy you have pasted three times gets a nudge in the status line, and Settings → *List the history
by number of pastes* puts the copies you paste most on top (the history stays by day otherwise).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/search-dark.png">
    <img src="docs/media/search-light.png" width="440" alt="Typing lyo: the favorite address in Lyon comes first, then a train ticket to Lyon from the history">
  </picture>
</p>

Favorites is your first board; make others for a project or a client (<kbd>⌘</kbd><kbd>K</kbd> →
*Pin to a board…*). Snippets on a board can carry `{{date}}`, `{{time}}`, `{{datetime}}` and
`{{clipboard}}`. Any search can become a board too: save `app:figma type:colour` and every colour you
copy in Figma shows up there by itself, for as long as it stays in the history.

A board can leave Pastille: <kbd>⌘</kbd><kbd>K</kbd> → *Export the board…* writes a folder where you
pick, with `board.md` to read it anywhere, `board.json` and its images beside them, unencrypted.
*Import a board…* brings such a folder back as a new board. On GNOME the folder is picked in a
small GTK window of its own, since GNOME Shell cannot show one itself.

To move to another computer, or keep a copy aside: <kbd>⌘</kbd><kbd>K</kbd> → *Back up the
history…* asks for a password twice (8 characters at least) and writes one `.pastille` file with the
history, the boards, the settings and the images, encrypted with ChaCha20-Poly1305 under a key that
scrypt draws from the password (N = 2<sup>17</sup>, r = 8, p = 1, a random salt). *Restore a
backup…* asks for the file, then its password, and replaces the history with it. A wrong password or
a damaged file is refused, and the current history stays as it was. A forgotten password cannot be
recovered.

## Private by design

- Copies that password managers mark as concealed or transient (the
  [nspasteboard.org](http://nspasteboard.org) types used by 1Password, KeePassXC and others) never
  reach the history. Password apps are left out from the start, and you can exclude any other app.
- Keys and tokens (OpenAI, Anthropic, Stripe, GitHub, GitLab, Slack, AWS, Google, npm, PyPI,
  Hugging Face and more, JWTs, private keys), alone or set in a `.env` line, links that carry a
  password, two-factor secrets, IBANs, card numbers and French social security numbers, each checked
  by its check digits, are masked in the list and forgotten after an hour. A six-digit one-time code
  goes as soon as you paste it.
- On a Mac, the palette can lock once left unused for a while (Settings → Lock with Touch ID): it
  shows nothing until Touch ID or your password opens it, and switching the lock off asks first.
- A command copied in a browser that would download and run a script, run hidden text or lift a
  download's quarantine asks before it lands in a terminal: the "paste this to prove you are human"
  scam stops there.
- The history and its images are encrypted on disk with a key kept in your keychain. If the keychain
  refuses the key, nothing is written: your copies stay in memory until you quit, Pastille says so,
  and the encrypted history waits untouched for the next launch.

<details>
<summary>More: what the encryption protects against, invisible characters, retention, pause</summary>

- What the encryption protects against, and what it does not: a stolen disk or a backup made without
  your keychain reveals nothing. A program running under your own account is another matter. On
  macOS the hardened runtime keeps it from loading code into Pastille to read the key; on Linux the
  GNOME keyring hands the key to any program of your session that asks for it. While Pastille runs,
  the history is in memory in clear, as in every clipboard manager; a deletion stays there only as
  long as <kbd>⌘</kbd><kbd>Z</kbd> can bring it back, a quarter of an hour at most.
- Characters nobody sees (Unicode tags, zero-width spaces, direction controls) are counted in the
  row, what they spell is shown in the preview (<kbd>⌘</kbd><kbd>Y</kbd>), and they are left out of
  the paste. Emoji and scripts keep the joins they need.
- Choose how long copies stay: a day, a week, a month, three months or forever. What you pin to a
  board stays until you remove it.
- Pause for an hour from <kbd>⌘</kbd><kbd>K</kbd> or the menu bar, or type *pause* in
  <kbd>⌘</kbd><kbd>K</kbd> for 5 minutes or until tomorrow. Recording picks up again by itself.
- The only network request is the update check, once a day, if you said yes when Pastille asked.
  It reads the latest release's `appcast.xml` on GitHub and sends nothing about you or your copies.
- No telemetry, no analytics, no crash reports. Every check of a change fails if a dependency known
  to send them enters the Mac app or the GNOME extension (`app/test/no-telemetry.test.ts`).

</details>

## How it compares

With the other free clipboard managers for macOS, as documented by each project and checked on
30 November 2026. "Tested" rows come from [our benchmark](benchmarks/), which you can run yourself.

| | Pastille | [Maccy](https://github.com/p0deje/Maccy) | [Clipy](https://github.com/Clipy/Clipy) | [CopyQ](https://github.com/hluk/CopyQ) | [Raycast](https://www.raycast.com/) (free plan) |
|---|---|---|---|---|---|
| Free | ✓ | ✓ (Homebrew; paid on the App Store) | ✓ | ✓ | ✓ (history kept up to 3 months) |
| Open source | ✓ MIT | ✓ MIT | ✓ MIT | ✓ GPL-3.0 | ✗ |
| Linux | ✓ GNOME | ✗ | ✗ | ✓ (and Windows) | ✗ (Windows) |
| Images, text in images searchable | ✓ | ✓ | ✓ | images only | ✓ (option) |
| Paste several copies one by one | ✓ | ✓ | ✗ | through scripts | not checked |
| Boards or tabs to keep copies at hand | ✓ | pins | ✗ (snippets) | ✓ tabs | pins |
| History encrypted on disk (tested) | ✓ | ✗ | ✗ | ✗ | said so, not tested |
| Copies from password managers left out (tested) | ✓ | ✓ | ✗ | ✗ | not tested |
| No network at rest (tested) | ✓ | ✓ | ✓ (analytics on by default, per its privacy policy) | ✓ | not tested |

Measured on a MacBook Air M1, each app holding the same 1,000 copies (p50; details, dates and limits in
[benchmarks/](benchmarks/)):

| | Pastille | Maccy | Clipy | CopyQ |
|---|---|---|---|---|
| Startup | **111 ms** | 741 ms | 903 ms | not measured |
| Palette opening | **78 ms** | 81 ms | 104 ms | 155 ms |
| Search "185", until the list settles on screen | 79 ms | 706 ms | no search field | **55 ms** |
| Memory at rest · after use | **17 · 30 MB** | 48 · 99 MB | 23 · 40 MB | 65 · 85 MB |
| CPU at rest | 0.03 % | 0.03 % | 0.02 % | 0.03 % |
| Disk for 1,000 copies | **3.1 MB** | 6.0 MB | 8.1 MB | 3.3 MB |
| App size | **5.7 MB** | 11 MB | 37 MB | 92 MB |

<details>
<summary>How these numbers were measured</summary>

Pastille's column comes from the released app (`benchmarks/pastille.sh`); its disk from the same
history saved by the current code (compressed history, opaque images without their alpha channel).
The three searches were measured one after the other, typed with the keys of the keyboard in use, and
each checked on a captured frame showing the copy found. CPU differences under 0.02 % are below what
the measure can tell.

</details>

Pastille starts fastest, opens a little faster than Maccy, takes the least memory and disk, and is the
only one whose history cannot be read from the disk. CopyQ shows a search's results faster; Maccy is
the most mature, CopyQ by far the most scriptable. Pastille's author ran this comparison: if a cell is
wrong, please open an issue.

## Install

Download `Pastille_<version>_universal.dmg` from the
[latest release](https://github.com/getpastille/pastille/releases/latest) (Apple silicon and Intel,
macOS 12 or later), open it and drag Pastille to Applications.
It lives in the menu bar, as a small badge: a clip holding a round pastille.

> [!IMPORTANT]
> The build is not notarised, so the first time macOS refuses to open it. Open System Settings →
> Privacy & Security and click **Open Anyway**, or run
> `xattr -dr com.apple.quarantine /Applications/Pastille.app`.

Pastille pastes by pressing <kbd>⌘</kbd><kbd>V</kbd> in the app you were using, which needs the
Accessibility permission: on the first paste it explains why and opens the right setting. Every
release is signed with the same certificate, so macOS asks for the keychain (choose *Always Allow*)
and for Accessibility once, and keeps both across updates. Pastille then updates itself; an update
is installed only if it carries the project's EdDSA signature.

### Linux (Ubuntu, GNOME)

On Linux, Pastille is a GNOME Shell extension (GNOME 46 or later: Ubuntu 24.04 and later, Fedora
40 and later), installed from source for your user only, with Node.js 22:

```bash
sudo apt install tesseract-ocr tesseract-ocr-fra   # optional: lets search read images
git clone https://github.com/getpastille/pastille && cd pastille
scripts/install-linux.sh             # scripts/install-linux.sh --uninstall removes it
```

Log out and back in: GNOME Shell loads extensions at login. Open the palette with
<kbd>Ctrl</kbd><kbd>P</kbd> (in its settings, click the shortcut and type another) or from its icon in
the top bar; it drops down under that icon. In the palette <kbd>Ctrl</kbd> and <kbd>Alt</kbd> play
the parts of <kbd>⌘</kbd> and <kbd>⌥</kbd>. The history's key stays in the GNOME keyring.

Running inside GNOME Shell, Pastille sees every copy and pastes for you in every app, Wayland or
not, with no permission to ask. A Pastille installed before as a separate app is stopped and
removed by the script; its history, settings and key carry over.

<details>
<summary>Build from source</summary>

With Node.js 22 and the Xcode command line tools:

```bash
git clone https://github.com/getpastille/pastille && cd pastille
npm ci
APPLE_SIGNING_IDENTITY="<your code-signing identity>" macos/scripts/install.sh
```

The script builds the native `Pastille.app`, replaces any installed Pastille, and registers a
LaunchAgent: Pastille opens at login, restarts if it stops abnormally, and stays closed after you quit
it from the menu bar.

macOS ties the keychain answer and the Accessibility permission to the app's code signature, so the
script refuses to build Pastille without `APPLE_SIGNING_IDENTITY`: a build signed ad hoc would count as
a new app after every rebuild. Any stable identity works, including a self-signed code-signing
certificate in your login keychain. `macos/scripts/build-app.sh --dev` builds Pastille Dev instead,
signed ad hoc, with its own history and its key in a file. After you change identity,
remove the old entry once:

```bash
tccutil reset Accessibility io.github.perloudo.pastille
```

</details>

## Every shortcut

Open the palette with <kbd>⇧</kbd><kbd>⌘</kbd><kbd>V</kbd> (or <kbd>⌘</kbd><kbd>P</kbd>,
<kbd>⌥</kbd><kbd>⌘</kbd><kbd>V</kbd>, <kbd>⌃</kbd><kbd>⌘</kbd><kbd>V</kbd> in the settings), or click
the menu bar icon. You never need to learn this table: <kbd>⌘</kbd><kbd>K</kbd> lists every action
with its key, the most used first, and <kbd>⌘</kbd><kbd>K</kbd> → *Help* walks through each feature
with an example.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/actions-dark.png">
    <img src="docs/media/actions-light.png" width="440" alt="⌘K: the list of actions, each with its shortcut">
  </picture>
</p>

<details>
<summary>The full table, and opening Pastille from a script</summary>

| Key | Action |
|---|---|
| <kbd>↵</kbd> · <kbd>⌘</kbd><kbd>1</kbd>…<kbd>9</kbd> | Paste the focused or numbered copy; several selected paste as one block |
| <kbd>⇧</kbd><kbd>↵</kbd> | Paste the selected copies one by one: the first now, the next at each <kbd>⌘</kbd><kbd>V</kbd> |
| <kbd>⌥</kbd><kbd>↵</kbd> | Paste the original, without formatting or tidying |
| <kbd>⌘</kbd><kbd>T</kbd> | Add to Favorites |
| <kbd>⌘</kbd><kbd>K</kbd> | Every action, with its shortcut; *Help* explains each feature |
| <kbd>⌘</kbd><kbd>Y</kbd> · <kbd>⌘</kbd><kbd>E</kbd> | Show the copy in full · edit it (<kbd>⌘</kbd><kbd>↵</kbd> saves and pastes) |
| <kbd>⌘</kbd><kbd>O</kbd> | Open the page or the app the copy came from |
| <kbd>⌘</kbd><kbd>C</kbd> | Copy without pasting |
| <kbd>⌘</kbd><kbd>A</kbd> · <kbd>⇧</kbd><kbd>↑</kbd><kbd>↓</kbd> · <kbd>⌘</kbd>-click | Select all, extend the selection, pick copies one by one |
| <kbd>⌫</kbd> · <kbd>⌘</kbd><kbd>Z</kbd> · <kbd>⇧</kbd><kbd>⌘</kbd><kbd>Z</kbd> | Delete the selection · undo a deletion, an edit or a pin, as many times as needed · redo |
| <kbd>↑</kbd> in an empty search | Bring back the searches you used lately, the latest first (kept in memory only, cleared with the history) |
| <kbd>Tab</kbd> | Switch between History and Boards |
| <kbd>←</kbd> <kbd>→</kbd> | On Boards, go to the previous or next board |
| <kbd>⌥</kbd><kbd>↑</kbd> <kbd>↓</kbd> · <kbd>⌥</kbd><kbd>←</kbd> <kbd>→</kbd> | On Boards, move the focused copy up or down · move the board itself; <kbd>⌘</kbd><kbd>K</kbd> also creates and renames boards |
| <kbd>⌘</kbd><kbd>,</kbd> | Settings |
| <kbd>Esc</kbd> | Close a sheet, then clear the selection, then close the palette |

Shortcuts, Alfred or a shell script can open the palette too:

```bash
open "pastille://open"
open "pastille://search?q=invoice"
```

The interface speaks English or French (Settings → Language).

</details>

## What Pastille does not do

- It does not sync between computers. Your history never leaves the one it was copied on.
- It runs on macOS 12 or later, and on Linux with GNOME 46 or later (not KDE or other desktops).
- On Linux, a paste is plain text: the formatting (HTML) of a copy is kept in the history but not
  written back, since GNOME Shell offers one format per paste to an extension.
- It keeps text, links, code, colours, files, images (as PNG) and the formatting (HTML, RTF) of a
  copy. It does not keep a PDF as a document (the Mac keeps an image of it), more than the first of
  several texts or images copied at once, or the private formats of an app. On Linux it reads images
  in PNG only and no RTF.
- On Linux, a copy remembers its app and its window's title but not the address of a page:
  <kbd>Ctrl</kbd><kbd>O</kbd> opens the app, not the page.
- It is not notarised by Apple yet (see [Install](#install)).

## Questions

<details>
<summary>What leaves my Mac?</summary>

Nothing you copied. The one request Pastille makes is the daily update check, if you allowed it,
which reads `appcast.xml` from the latest GitHub release.

</details>

<details>
<summary>Where are my copies, and how do I remove everything?</summary>

| Path | Content |
|---|---|
| `~/Library/Application Support/io.github.perloudo.pastille/state.json` | History and boards, encrypted with ChaCha20-Poly1305 |
| `~/Library/Application Support/io.github.perloudo.pastille/images/` | Copied images, encrypted with the same key |
| `~/Library/Application Support/io.github.perloudo.pastille/settings.json` | Settings |
| Login keychain, service `io.github.perloudo.pastille` | The 32-byte history key |
| `~/Library/LaunchAgents/io.github.perloudo.pastille.plist` | Open at login, restart after a crash |

To remove Pastille, quit it from the menu bar, delete the app, then these files. If the key no longer
opens the history, Pastille moves it to `state.json.unreadable` and starts an empty one.

On Linux the same files are in `~/.local/share/io.github.perloudo.pastille/`, the key in the GNOME
keyring (service `io.github.perloudo.pastille`, account `history-key`), and the extension in
`~/.local/share/gnome-shell/extensions/pastille@perloudo.github.io/`.

</details>

<details>
<summary>Why does it ask for Accessibility?</summary>

To press <kbd>⌘</kbd><kbd>V</kbd> for you in the app you were using. Without it, Pastille can still
copy a choice to the clipboard for you to paste.

</details>

## For developers

<details>
<summary>Architecture, tests and the README pictures</summary>

`core/` holds the history model, classification, search, templates, paste tidying and retention, as
plain JavaScript tested once. The palette's code in `app/src` runs on it, with no screen
(`host.ts`) and one way to the system it runs on (`native.ts`: commands and events). Each native
app runs that code in its own JavaScript engine, answers its commands and draws what it describes
with its own widgets:

- `macos/`: AppKit, the palette run by JavaScriptCore;
- `linux/`: a GNOME Shell extension, the palette run by the shell's GJS in a scope of its own (its
  globals never reach the shell's), drawn with St; the clipboard read and written from inside the
  compositor, the paste key pressed on a virtual keyboard.

`engine/build.sh` bundles the palette for each (`jsc`, `gjs`). The DOM palette in `app/src` is the
end-to-end tests' bench.

```
core/     platform-independent logic (ES modules + .d.ts)
app/      the palette's code in TypeScript, and its end-to-end tests in Chromium (Playwright)
engine/   the palette bundled for JavaScriptCore (macOS) and GJS (GNOME Shell)
macos/    the native macOS app: AppKit, the palette run by JavaScriptCore
linux/    the GNOME Shell extension: GJS and St, its tests (plain GJS, and a headless GNOME Shell)
scripts/  install (macOS, Linux), signature check, README pictures
.github/  workflows: checks on every pull request; the universal .dmg, built on each version tag
```

```bash
npm ci
npm test               # core and palette unit tests (node --test)
npm run lint           # Biome, the linter
npm run deadcode       # knip: unused files, exports and dependencies
npm run e2e            # the palette in Chromium, the native side faked (Playwright)
npm run macos:test     # the native app's tests
npm run linux:test     # the extension's logic and the palette's bundle, in GJS
npm run linux:test:shell  # and the whole extension in a throwaway headless GNOME Shell
npm run linux:check    # the same two, from a Mac (or any machine with Docker), in Ubuntu 24.04
npm run linux:check:shell
scripts/readme-media.sh  # redraws docs/media from the real palette, in memory, never on screen
```

</details>

## License

MIT, see [LICENSE](LICENSE).

<p align="center">
  <a href="https://github.com/getpastille/pastille/releases/latest"><strong>Download Pastille for macOS</strong></a> ·
  <a href="https://getpastille.pages.dev">getpastille.pages.dev</a>
</p>

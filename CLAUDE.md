# movie-app

Offline desktop movie library and player for a local collection at `D:/Movies`
(86 films and 1 show, ~172 GB). Electron + React + TypeScript. No cloud, no
account, no telemetry — the only network call is TMDB metadata enrichment, and
everything it returns is cached to disk so the app runs with the network off.

## Commands

```bash
npm run dev          # electron-vite dev, HMR on the renderer
npm start            # run the production build
npm run build        # tsc --build && electron-vite build
npm test             # 347 tests, node:test via tsx
npm run typecheck    # tsc --build — see below, --noEmit checks nothing here
npm run preflight    # pre-push gate: every check below, one table, exit 1 = don't push
npm run scan:report  # print the parse table for every folder, no network
npm run dist         # NSIS installer into release/ (~118 MB)
npm run release      # same, published to GitHub Releases
```

Only one instance can run at a time (`requestSingleInstanceLock`). Launching a
second focuses the first — it will look like nothing happened. Editing anything
under `src/main/` or `src/preload/` restarts the app; renderer edits hot-reload.
That restart is the `--watch` on `dev`, and for a long time the script did not
have it: electron-vite then builds main and preload once at launch and never
again, while the renderer keeps hot-reloading — so a new IPC call shows up in
the UI and fails silently against a main process that has no handler for it.
"Show in folder" did exactly that.

## Layout

```
src/main/          Electron main. Scanner, TMDB provider, matcher, stores.
                   All 347 tests live here or in shared.
src/preload/       The entire renderer API surface (contextBridge).
src/renderer/      React UI. No Node access.
src/shared/        Types, constants, and pure logic both processes need.
scripts/           Dev tools.
```

`src/shared/constants.ts` exists because the renderer cannot import from main.
Anything both sides need goes there — several values were previously duplicated
by hand and drifted.

## Packaging and releases

`electron-builder`, NSIS, `perMachine: false` (installs per-user, no UAC).
Output is `release/movie-app-<version>-setup.exe` plus `latest.yml`, the feed
`electron-updater` polls.

**The data directory is pinned in `main/index.ts`; do not remove that line.**

```ts
app.setPath('userData', join(app.getPath('appData'), 'movie-app'));
```

Electron derives `userData` from `app.getName()`, which returns `productName`
when set. `productName` is `Fabi+` — a display name — so without the pin the
data directory would follow it to `%APPDATA%/Fabi+`, orphaning the catalog,
profiles and image cache in one release. Watch history is not regenerable.

That also closes a dev/production split: unpackaged runs took the name from
`package.json` (`movie-app`) and packaged ones from `build.productName`, so the
two diverged the moment those differed. The literal `movie-app` is now the only
thing that decides, and **renaming the app is safe** as long as the pin stays.

`artifactName` is deliberately the literal `movie-app-${version}-setup.${ext}`
rather than `${productName}-…`. It keeps the installer filename ASCII — a `+`
in a release asset URL is a hazard for `electron-updater` — and keeps the name
stable across renames, so an existing update feed keeps resolving.

Updates are **manual only**, from Settings. Everything else works offline and a
background updater phoning home each launch would break that. Windows cannot
replace a running executable, so the installer downloads to temp and applies on
quit. Unsigned, so SmartScreen warns on first run.

### Cutting a release

Nothing publishes on its own. `.github/workflows/release.yml` runs on a pushed
`v*` tag and nothing else. The order below is not interchangeable — each step
exists because skipping it has gone wrong at least once.

**1. Audit and clean.** Everything must be green *before* the version moves,
because `npm version` refuses to run on a dirty tree and a bump commit that also
carries fixes is a bad thing to bisect later.

```bash
npm run preflight
```

That is `scripts/preflight.mjs`: working tree, typecheck, tests (retried once,
so a flaky test is named rather than hidden), production build and bundle
budgets, the native binaries npm does not unpack (Electron, ffmpeg), `npm
audit`, CSS module classes that do not exist, whole-store subscriptions, and a
secret scan that compares this machine's real TMDB key
against every tracked file and every commit — in memory, never printed. Exit 1
means do not push. The `preflight` project skill in `.claude/skills/` says what
each line means and what to do about it.

**Fixing a failing audit needs the app closed.** `npm audit fix` replaces
`node_modules/electron/dist/electron.exe`, which Windows will not do while
`npm run dev` or the installed app holds it; an interrupted extract can leave
Electron half-installed. Close everything first, never use `--force`, rerun
the gate, and commit the lockfile on its own. Electron is a devDependency but it
is the runtime every user receives.

**npm 11 runs a dependency's install script only if `package.json` approves
it.** The `allowScripts` block approves `ffmpeg-static` and `esbuild`, pinned to
exact versions, and declines `electron-winstaller` (Squirrel only; this app
builds NSIS). `ffmpeg-static`'s script is what downloads `ffmpeg.exe`, so when
it changes version the approval lapses, a fresh install comes without ffmpeg,
and `npm run dist` ships an installer that cannot convert audio — with no error
until a film fails to play. The gate's Native binaries line fails on exactly
that; re-approve with `npm approve-scripts ffmpeg-static`.

Worth a sweep at the same time: exports nothing imports, CSS module classes
nothing references, dependencies nothing pulls in. Note the two standing false
positives — `IconButton`'s size classes are reached as `styles[size]`, and
`--chip-shift` / `--chip-scroll-ms` are set inline from React rather than
declared in CSS.

**2. Bump.** `patch` for fixes, `minor` for features. This edits
`package.json`, commits it, and creates the tag in one step — a hand-written
`git tag` skips the first two and the build then fails the guard in step 5.

```bash
npm version patch
```

**3. Build the local installer.** The version has to be bumped first; the
filename comes from `package.json`.

```bash
npm run dist
```

**4. Replace the previous installer.** Check `release/latest.yml` names the new
version *before* deleting anything — that file is the update feed, and removing
an installer it still points at leaves a feed advertising a file that is gone.

```bash
grep -E "^version|^path" release/latest.yml
```

Then delete the superseded `movie-app-<old>-setup.exe` and its `.blockmap`.
`release/` is gitignored build output, so nothing there is recoverable from git
— but it is all regenerable by rerunning step 3.

**5. Push, which is what starts CI.**

```bash
git push --follow-tags
```

The workflow's first real step compares the tag against `package.json` and
refuses to build when they disagree, since that produces assets named for one
version and a feed advertising another. `npm ci`, `npm test` and `npm run dist`
follow, then a single `gh release create --draft` uploads all three assets.

**CI builds with `--publish never` and uploads by hand, deliberately.** It used
to run `npm run release` and let electron-builder publish. Its uploads run
concurrently and each does a find-or-create for "the release at this tag" — but
a draft has no real git tag until it is published, so GitHub allows several
sharing a name and neither uploader finds the other's. Every release from 0.3.0
to 0.3.5 came out as **two** drafts with the assets split across them, and the
one holding the blockmap was always the one deleted by hand. That is why no
release before this change ever shipped a blockmap, and why differential updates
have never actually worked: `electron-updater` looks for `<installer>.blockmap`
beside the installer, does not find it, and falls back to the full ~119 MB
download every time. One `gh` call with all three files has nothing to race.

**6. Publish the draft.** The workflow uploads the installer, `latest.yml` and
the blockmap to a **draft** release — one draft, all three. Drafts are invisible
to `electron-updater`, so nothing reaches Settings → Check for updates until it
is published. That step stays manual on purpose.

```bash
gh release edit v<version> --draft=false
```

**7. Install locally.** Quit the app first — Windows cannot replace a running
executable. `%APPDATA%/movie-app/` is untouched by an upgrade, so the catalog,
profiles and watch history carry over.

`npm run release` still exists for publishing from this machine instead, but
needs `GH_TOKEN` set to a personal access token with `repo` scope — and it
carries the duplicate-draft behaviour described above, so prefer the tag. Inside
Actions the built-in `GITHUB_TOKEN` covers the upload.

`build.publish` in `package.json` names `owner`/`repo` explicitly rather than
reading the git remote, so it does **not** follow a repository rename. It said
`movie-app` for a while after the rename to `fabiplus` and only kept working on
GitHub's redirect.

**Anything pinned to `main` only updates once pushed.** `APP_ICON_URL` is the
live example: Discord fetches `assets/icon.png` from the public repo, so a
changed icon keeps serving the old one until step 5 lands.

### Versioning

`package.json` `version` drives the installer name, the update comparison and
`app.getVersion()`. SemVer, staying on `0.x` for now.

Separately — and this is the contract that actually matters — each stored file
carries its own `schemaVersion`, independent of the app version. A feature
release may not touch any schema; a patch release might bump one.

## Where the data lives

`%APPDATA%/movie-app/` (`C:\Users\<user>\AppData\Roaming\movie-app`)

| File | Contents | Regenerable? |
|---|---|---|
| `library.json` | Catalog + scraped metadata | Yes — rescan + refetch |
| `library.backup.json` | Snapshot after each enrichment | — |
| `profiles.json` | Profile list (max 5) | **No** |
| `profiles/<id>.json` | Watch progress, poster picks | **No** |
| `config.json` | Roots, TMDB key, prefs | Yes |
| `cache/images/` | Posters, backdrops, episode stills | Yes |
| `cache/avatars/` | Profile pictures, copied in | **No** |

**Read from a Claude tool, these files may not be what the app sees.** The
Claude desktop app is an MSIX package, and Windows serves its processes a
private copy of anything they ever wrote under `%APPDATA%` — see "Solved:
there was never a revert" at the end of this file before trusting any of it.

The split is deliberate: a corrupt catalog or a full rescan must never be able
to touch watch history. Every write goes through `writeJsonAtomic` (temp file +
rename). Never write profile data in place.

`cache/avatars/` sits outside `cache/images/` for the same reason: the artwork
cache is disposable and can be cleared to reclaim disk, and an avatar is a copy
of a file the user chose that nothing can refetch.

## Decisions worth not relitigating

- **TMDB, not Letterboxd.** Letterboxd has no open API and sources its artwork
  from TMDB anyway. Sits behind a `MetadataProvider` interface if that changes.
- **Electron over Tauri.** WebView2 cannot decode the library's `.mkv` and
  10-bit HEVC files; a bundled player is needed either way, and Electron makes
  that far easier.
- **JSON, not SQLite.** 87 items. Swap `library.json` alone if it ever passes a
  few thousand.
- **CSS Modules, no framework.** The UI is built to a specific Figma; utility
  classes fight that, and things like intersected `mask-image` or
  `::-webkit-media-text-track-container` aren't expressible as utilities.
  Design values are CSS custom properties in `styles/tokens.css`.
- **Poppins is bundled** (`assets/fonts`, latin subset, 44 KB). It is not
  installed system-wide, and the CSP forbids remote stylesheets — naming it
  without bundling silently falls back to Segoe UI.

## Traps — each of these cost real time

**Filename parser.** Release tokens have strength tiers. Only unambiguous
markers (`1080p`, `x265`, `BluRay`, `YTS.*`, a year) may terminate a title.
Words that appear in real titles (`uncut`, `to`, `web`, `cam`) are weak and only
count once the title has ended. Without this, `Uncut Gems` parses to an empty
string and `A Walk to Remember` truncates to `A Walk`.

**`Episode.overview` is provider-only, so `mergeSeasons` has to carry it.** The
provider always returned an episode synopsis; enrichment simply dropped it until
the drawer and the sidebar accordion needed it. It is the standing example of the
rule below: anything added to `Episode` that the provider supplies has to be
listed in `mergeSeasons` or the next rescan discards it silently, with no way
back short of a full refetch. TMDB sends `''` rather than omitting the field for
an episode it has no synopsis for, which is why it is normalised to null —
an empty string renders a toggle that opens onto nothing.

**A show's cast is not in `credits`.** `/tv/{id}?append_to_response=credits`
returns series-level billing only — for Sherlock that is two people, and the
sidebar showed exactly those two. The rest live in `aggregate_credits`, which
rolls up every episode and puts the character under `roles[]` because one actor
can play several parts across a run; the role with the most episodes is the one
worth naming. That endpoint is TV-only, so films still ask for `credits` alone.
It also returns *everyone* who ever appeared, which is why series cast is capped
at `MAX_SERIES_CAST` (10) rather than the films' 30.

**Backdrops are cached at two sizes, and only one of them is the big one.** A
film caches twenty backdrops but only ever *shows* one, so
`CachedImage.localPath` holds a w500 preview sized for the picker grid and
`fullPath` holds the original — fetched at enrichment for `backdrops[0]` and on
demand, through `library:backdrop-full`, the first time a profile picks any of
the others.
Caching twenty originals to display one cost about seven times the disk for
pixels nothing drew: ~12MB a film against ~2MB.

Three things follow. `backdropFor` returns `fullPath ?? localPath`, so a
freshly picked backdrop is briefly soft rather than missing, and a catalog
written before the split still resolves. `withBackdropFull` must move the legacy
`metadata.backdrop` scalar too when index 0 is upgraded, because that scalar
*is* `backdrops[0]`. And the upgrade is fire-and-forget — it must never block
the dialog or flag the library busy, since the chosen backdrop is already on
screen.

**Displaying a backdrop is what triggers the upgrade, not picking one.**
`useFullBackdrop` runs in `BackdropLayer` and the Continue Watching stage.
Firing it from the picker alone was not enough and shipped visibly broken: a
choice made in an earlier session never passes through the picker again, so
every profile with saved picks — nine of them here — kept showing 28KB previews
where a 629KB original existed one fetch away.

**The artwork cache is keyed by URL, not by the provider path.** TMDB puts the
size in the URL, so the path alone does not identify what was fetched. Keying on
it meant raising `BACKDROP_SIZE` found the old w780 file already on disk and
kept serving it — the larger image would never arrive, no matter how many times
the user ran Refetch all, and nothing anywhere would report a problem. Changing
any size constant now simply produces new entries; the superseded ones are
orphans in a cache that is disposable by design.

**`KindFilter` is not a `MediaKind`.** The library view can show `all`, but no
`LibraryItem` is ever `all` and the provider has one endpoint per kind with
nothing to search for "both". Widening `MediaKind` would put `all` in reach of
`searchProvider` and `fetchDetails`, where it means nothing — so the view type
lives beside `SortKey` and `matchesKind` is the only thing that reads it.

**Avatars are re-encoded on the way in, and a GIF must not be.** A phone photo
is 4000px and several MB, all of which was decoded to paint a 32px chip and the
row tint; `compressedAvatar` shrinks it once to a 512px JPEG. GIF is excluded on
purpose — `nativeImage` returns the first frame only, so re-encoding silently
turns an animated avatar into a still. PNG stays PNG for its alpha. Anything the
decoder cannot read comes back empty and is copied untouched, which is also what
happens to a re-encode that came out no smaller.

**`STILL_SIZE` is `original`, and the comment that once said w300 was stale.**
That reasoning sized stills for the sidebar row — a little over 100px, the only
place they appeared. The player's episode drawer draws the same image up to
460 CSS px, doubled again on a HiDPI panel, so w300 was upscaled roughly
threefold and read as soft. TMDB offers stills at w92, w185, w300 and original
only; there is no intermediate rendition, so the drawer decides it. Affordable
because a still is one image per episode, not twenty per title. If a very long
season ever makes the sidebar list heavy, the fix is the tiered split backdrops
use — not a smaller size here.

**TMDB artwork.** Do not send `include_image_language`. Restricting to `en,null`
starves non-English films — Solanin had exactly one usable poster because the
rest are tagged `ja`. Fetch every language, rank client-side in `rankImages`.
Posters rank English-first (title art reads better at thumbnail size);
backdrops prefer textless plates.

**Downloading a subtitle is the only thing that writes into the library.**
Everything else in the app reads `movieRoots` and never touches them, which
is a promise the README makes out loud. A downloaded `.srt` goes beside its
video because that is what makes it work in every other player too, and what
lets the existing scanner find it: `subtitleFileName` leads with the video’s
stem so `shareStem` matches it, and ends with the language as a *word* so
`subtitleLabel` reads it back as the track name. Neither needed changing.

The destination is derived from the video’s own directory and re-checked with
`isInside` after the filename is composed — the language comes off a scraped
page, so it is stripped of anything that could climb out of the folder.

**SubtitleCat is scraped, and that is a deliberate second choice.**
OpenSubtitles has a real API and was tried first: it refuses every request
without a registered key and caps downloads per day, which does not suit an
app that otherwise needs no account. Scraping is brittle by nature, so the
parsing lives in `subtitlecat-parse.ts` — pure, and pinned by tests against
captured markup — apart from the fetching in `subtitlecat.ts`. A language the
site offers to machine-translate has no `.srt` link, and that absence is what
filters it out; nothing is offered that cannot actually be downloaded.

Releases are ranked by `scoreHit` against the *file’s* name, not the film’s
title. Subtitle timing follows the cut, so an extended edition drifts out of
sync — the entry closest to what is on disk is the one worth taking.

**MP4 cannot hold SubRip, and `-c:s copy` fails the whole conversion.** The
audio remux carried `-c:s copy`, so any file needing converted audio *and*
holding embedded subtitles — 10 of the 11 such files in this library, and most
of any modern WEB-DL — died on "Could not find tag for codec subrip" and was
simply unplayable. It is `-sn` now: subtitles are read from the *original*
file by `embedded-subs.ts`, never from the converted copy, so dropping forty
tracks costs nothing and is faster besides. Never reintroduce a subtitle codec
here without checking it against the MP4 container.

**The episode drawer rises by displacing the controls, not by animating them.**
It is a sibling of the control row *inside* `.controls`, which is anchored to
`bottom: 0`, so growing the drawer is what pushes the scrub bar and buttons up.
One height animation drives the whole gesture, which is why the two cannot drift
out of step. It also holds the chrome open — `chromeHidden` excludes
`episodesOpen` — because a list to read is not a control to press, and the bar
otherwise faded out from under the pointer after 2.6s and took the drawer with it.

**React attaches wheel listeners as passive, so `preventDefault` is a no-op
there.** The drawer is a horizontal scroller and a mouse reports its wheel as
`deltaY`, which an `overflow-x` element ignores entirely — it sat still unless
you held Shift. Translating that to `scrollLeft` needs a native listener
registered with `{ passive: false }`; an `onWheel` prop logs a console warning
and does nothing. A trackpad's own sideways gesture arrives as `deltaX` and is
deliberately left alone, or it would be applied twice.

**Irreversible actions are held, not confirmed.** Remove key, Clear watch
history and the top bar's quick check go through `ui/HoldButton`: two seconds
held, the fill growing from the centre, any early release cancelling. It
replaced a click-then-"Clear" confirm, which is the same motion an accidental
double click is made of. Three things about it are easy to break:

- **The fill is a CSS transition, not a frame loop.** The timer and the
  transition start in the same event so they end together, and a transition
  reversed mid-flight drains from wherever it reached with no bookkeeping. It
  is a `clip-path: circle()` from 0% to 71% because 71% of a circle's reference
  length is half the box's diagonal whatever its proportions — one shape ends
  exactly at the corners of the square icon button and the full-width bar.
- **Every way of letting go must cancel.** Pointer up, sliding off, blur, and
  the window losing focus: alt-tab mid-hold never delivers a pointerup, so
  without the window `blur` listener the timer runs out and fires an action the
  user walked away from.
- **React's `onPointerLeave` is synthesised from `pointerout`, not native
  `pointerleave`.** A test that dispatches `pointerleave` to simulate sliding
  off reports a hold that failed to cancel. Dispatch `pointerout` with a
  `relatedTarget`, which is what a real mouse produces.

**Library work reports to one card, at the app root.** `LibraryProgress`
replaced the settings dialog's progress footer, which held the window behind a
modal for the length of a refetch. It renders at the root rather than in the
content column because `.body` is its own stacking context at z-index 10 —
nothing inside it can rise above the settings scrim, and a task started from
Settings has to show while the dialog is open. So it sits at 120: above the
scrim (100), below the player (200), so it never covers a film. It clears the
sidebar by animating `right`, not a transform, because motion owns the
transform for the enter and exit.

The store drives it through `task` and `outcome`, set only by `begin` and
`finish` in `useLibrary`, so the card cannot show a finished task or miss a
started one. Task failures go to `outcome` — kept up until dismissed, because
auto-clearing an error nobody saw is how failures go unnoticed — and **not** to
`error`, which is now only load and re-match failures. Re-match is deliberately
not a task: one lookup, made from inside its own dialog.

**Select store fields; never subscribe to a whole store that changes often.**
`useLibrary()` with no selector re-renders its component on every change to
the store, and enrichment changes it once per title. `App.tsx` did exactly
that — and being the root, it redrew the whole window, grid and sidebar and
cast included, on every progress event: 132 component renders per event,
counted with a React commit hook, to update a card that was the only thing
showing the change. Selecting field by field brought it to 5. It went unnoticed
while a refetch held the window behind a modal; once the card left the app
usable during one, it was the frame you scroll. `npm run preflight` flags any
bare `useLibrary()`.

**"/" is ignored whenever a dialog or the player is up.** Both sit over the
search field, and focusing it would send keystrokes into a box the user cannot
see. The gate is a `[role="dialog"]` query rather than a list of open flags
because the poster and backdrop pickers and the lightbox are owned by the
sidebar's local state, not `useUi` — a flag list would have missed them.
Escape now leaves the field and keeps the query; it used to clear it.

**Electron 43.8 has no install script, and electron-vite does not know.** The
binary and `node_modules/electron/path.txt` now arrive only when something
first calls `require('electron')`, which downloads them. electron-vite reads
`path.txt` itself and throws `Error: Electron uninstall` when it is absent, so
it never triggers that download. The `npm audit fix` that took Electron from
43.2 to 43.8.4 left `npm run dev` unable to start, and the blocked-scripts
warning printed beside it pointed at other packages entirely. `predev` and
`prestart` run `scripts/ensure-electron.mjs`, which requires the package once
— instant when the binary is there, Electron's own download when it is not.

**`net.fetch(file://)` ignores Range headers.** Video seeking requires 206
partial responses, so `media-server.ts` parses Range and streams byte ranges by
hand. Do not "simplify" this back to `net.fetch`.

**Volume past 100% is Web Audio, and Web Audio needs CORS.** A media
element's `volume` stops at 1, so the wheel's boost (to 200%) routes the
`<video>` through a gain node and a limiter. Three things hold it up, and
removing any one makes it fail in a different way:

- **The video carries `crossOrigin="anonymous"`.** The page is file:// (or
  localhost in dev) and movie:// is another origin; Chromium feeds a
  `MediaElementAudioSourceNode` *silence* for cross-origin media without CORS.
  Measured in a bare Electron: peak 0.000 without, the full signal with.
- **The scheme is `corsEnabled` and `serveFile` sends
  `Access-Control-Allow-Origin`.** With `crossOrigin` set and either missing,
  the film does not play quietly — it does not load at all. Both the 200 and
  the 206 responses carry it, and `media-server.test.ts` holds that.
- **The element's own volume is applied before the graph.** So once the graph
  exists the element sits at 1 and the gain carries the whole level, muting
  included; leave the element at 0.6 and the gain multiplies against it.

The graph is built the first time boost is asked for, never before — routing
adds output latency, and a film nobody boosts plays exactly as it always did.
An element can only ever have one source node, so it then stays until the
player unmounts. Keys and the slider stop at 100%; only the wheel goes past,
and scrolling up pauses at 100% for `BOOST_DETENT_MS` so a long flick does not
land in boost. The wheel leaves alone anything that scrolls itself — the
episode strip, the details panel, the settings menu.

**A frame nearly the window's shape fills it; nothing else is cropped.**
A 16:9 file in a maximised window — wider than 16:9 once the taskbar takes its
height — fitted whole left a thin black bar down each side, which fullscreen
does not have. `useFillWhenClose` switches the video to `object-fit: cover`
when that trims no more than 6% of the frame (here 2.5% off the top and
bottom), and leaves anything further from the window's shape fitted whole.
It is deliberately **not** detection of baked-in black bars: Project Hail Mary
is a 3840×2160 file that cuts between a 2.39 picture with 276px of black above
and below and full-frame IMAX scenes, so a crop learned from one scene cuts the
top and bottom off the next, or undoes itself mid-film and the picture jumps.
That was built and measured against the file before being thrown away.

**"No subtitles" and "subtitles off" are different answers.** Subtitles have
their own button and menu, apart from Settings. Embedded tracks are pulled out
by ffmpeg after the player opens, so for a moment an empty list means *not
yet*: `subtitleState` is `looking` until both the embedded scan and the track
loading have finished, then `none` or `found`. The button, its menu and the
`V` key each say which — the menu used to offer a lone ticked "Off" for a
file that had nothing to switch on.

**`<track>` rejects SubRip.** `shared/subtitles.ts` converts. A UTF-8 BOM before
`WEBVTT` kills the entire file; hours are mandatory; SRT's `X1:` coordinates are
not valid VTT settings.

**Video darker than VLC.** Files can be mistagged as HDR10 (PQ/BT.2020) when
graded SDR — several YTS `HYBRID` releases are. Chromium honours the tag and
tone-maps; VLC does not. `video-colour.ts` reads the `colr` box and the player
applies an SVG gamma filter (`HDR_GAMMA`) to tagged files. CSS `filter` has no
gamma function, hence SVG. `force-color-profile=srgb` is set in main and handles
the separate display-ICC half of the problem.

**`tsc --noEmit` type-checks nothing in this repo.** The root `tsconfig.json` is
a solution file — `"files": []` plus references to the node and web projects —
and `--noEmit` does not traverse project references, so it exits 0 having read
no source at all. It must be `tsc --build`. This was wrong for a long time and
hid fifteen real errors, including a test asserting against a field that had
been renamed. Relatedly, the web project must **exclude** `*.test.ts`: tests are
node programs, and compiled under the renderer's `types` every `node:` import
fails.

**Catalog merge logic lives in `library-merge.ts`, not `library.ts`.** The
latter reaches `config.ts` for file paths, which imports `electron` — so
anything importing it dies under `node:test` with "does not provide an export
named 'app'". `mergeScan` and `wouldDestroyMetadata` are the code that can
destroy an enriched catalog, so they sit in a module a test can actually load.
`library.ts` re-exports them; callers are unaffected.

**The app icon lives in `assets/`, not `build/`.** electron-builder's default
`buildResources` location is `build/`, which `.gitignore` excludes as build
output — an icon put there is never committed and every clean checkout silently
falls back to the Electron logo. `win.icon`, `nsis.installerIcon` and
`nsis.uninstallerIcon` therefore point at `assets/icon.ico` explicitly. It is
the photo-portfolio mark, rasterised from that project's `favicon.svg`, and it
must carry a 256×256 entry or electron-builder refuses it.

**`movieRoots` defaults to empty, deliberately.** It was `['D:/Movies']`, which
scanned nothing on any other machine and showed a blank grid with no
explanation. The folder picker (`config:pick-folder`) and the first-run empty
state in `App.tsx` are what replace it. Relatedly, `wouldDestroyMetadata` takes
the roots and returns false when there are none: removing the last folder is a
deliberate act, and without that the catalog refuses to empty and the films stay
on screen.

**`readJsonSafe` vs `readJsonOrFail`.** Only a *missing* file may fall back to
empty. Treating an unreadable file as empty lets a caller conclude "nothing here
yet" and write fresh data over a good catalog. Read paths that write back must
use `readJsonOrFail`.

**Profile schema changes must migrate, never reset.** `profiles.ts` used to
return an empty state on any `schemaVersion` mismatch, which would have wiped
every user's watch history the first time the schema was bumped after a release.
`profile-migration.ts` now migrates forward through a `STEPS` registry and
*throws* on data newer than the build understands. Adding a version means adding
one entry to `STEPS` — do not edit the loader. It is at 3: 2 added selectable
backdrops, 3 changed artwork picks from indices to provider paths.

**Watch progress is keyed by `Episode.id` for a show, not the show's id.** So
`continueWatching` resolves each entry against a map of *both* item ids and
episode ids, and `ContinueEntry` carries the episode alongside the show. A
straightforward `new Map(items.map(i => [i.id, i]))` looks equivalent and
silently drops every part-watched episode from the deck — which is exactly how
it behaved before. The card has to name the episode too, or a show with forty of
them says nothing about which one it is offering.

**A show's play button names an episode.** The grid's and the sidebar's poster
buttons go through `playTarget`, which for a show asks `episodeToPlay`: the most
recently watched episode if it is unfinished, otherwise the one after it,
otherwise the first. Until 0.3.7 the grid passed the show's own id; the player
fell back to `LibraryItem.video` — the first episode, standing in for the show —
and played it as a film, with no episode drawer, no next-episode, and progress
filed under the show. `normaliseShowProgress` moves any such entry onto the
stand-in episode, matched by path, the first time a profile loads, and
`continueWatching` resolves an unmoved one the same way so its card opens the
series player. Anything new that starts playback must go through `playTarget`
or pass an episode itself.

**The last profile cannot be deleted, and the store is what enforces it.**
`deleteProfile` throws `LastProfileError`; the hidden button in `ProfileMenu` is
a convenience, not the guard. An empty `profiles.json` is not merely odd —
`ensureProfile` mints a replacement on the next launch and every
`profiles/<id>.json` beside it becomes an orphan nothing references. The rule
lives in `profile-rules.ts` (`wouldEmptyProfiles`) rather than `profiles.ts` for
the usual reason: the latter reaches `config.ts`, which imports `electron`, so
no test can load it. Same split as `library-merge.ts`.

**React StrictMode double-invokes effects.** `ensureProfile` is serialised
behind a shared promise because two concurrent calls both saw an empty list,
both created a profile, and the second write orphaned the first — taking its
poster choices with it.

**`@shared/*` is a build-time alias.** Type-only imports are erased so they work
anywhere; **value** imports need runtime resolution, which is why `npm test`
passes `--tsconfig tsconfig.node.json`.

**Every glyph is Lucide, through `ui/Icon`.** The set was hand-drawn paths
with a few Lucide ones mixed in, and the two families sat side by side at
visibly different weights. `Icon` maps a name to a `lucide-react` component, so
call sites never import from the package and a glyph changes in one place. It
renders inline SVG — no font, nothing fetched, so the CSP is untouched. Stroke
is 1.8, not Lucide's 2, to sit with 13px text; play and pause are filled,
because an outlined play triangle reads as a chevron at small sizes.

**Right-click menus hug their longest item.** `width: max-content` in the
stylesheet, and `usePointerMenu` measures the result before paint to keep it
on-screen. Each menu used to carry a `MENU_WIDTH` kept in step with its CSS by
hand. Labels are kept short for the same reason: the longest one is the width.

**A Continue Watching poster click opens the sidebar; the arrows do not.**
Clicking a poster stages it and *reveals* it — `useUi.revealItem`, which
selects, then has the grid centre the card and flag it once the scroll has
settled: a short lift, and a ripple across the app's dot field from the
poster. A sidebar opening says nothing about where in a long grid the film
sits. The pager only moves the stage — paging through the deck should not
keep replacing the sidebar under you. A click in the grid itself reveals too,
with `centre` off, so it only scrolls as far as it must.

**The dot field is one canvas behind the content** (`Ripple/RippleField`,
z-index 5: above the sidebar's backdrop plate, below `.body`), so the rings
light the page background and the gaps between posters and never draw over
artwork or text. It is dark and requests no frames until `rippleFrom(el)`
starts one; ripples are a listener set in `lib/ripple.ts`, not store state,
because a ripple is an event and the store would re-render the app root for
pixels React never draws. The origin is measured after the reflow and the
scroll, from where the card ends up, not where it was clicked. Its lift has
no 0% or 100% keyframe, so a card clicked while hovered rises from its hover
position instead of snapping down first. Absent under reduced motion.

Each ripple's rings wobble — four low harmonics with random phases — so no
two are the same shape and none is a perfect circle. Everything about a dot
that does not change over a ripple's life (distance, each ring's wobble in
that direction, glint, falloff) is computed once into typed arrays when it
starts. Recomputing the angle and sines per dot per frame cost about 15ms a
frame at this density, the whole budget; precomputed it is about half a
millisecond. Anything added per dot belongs in `makeWave`, not `intensity`.

The flag waits for the scroll by watching scroll events go quiet, not for
`scrollend`, which never fires when nothing needed scrolling. `handledReveal`
starts from whatever is already in the store, so remounting the grid does not
replay an old flag.

**The sidebar opens by its slot's width, not by moving the panel.**
`Sidebar` animates a wrapper from 0 to `auto` and pins the panel to its right
edge, so the panel slides in from the right while the grid narrows in step;
translating the panel would leave the grid to jump to its new width in one
frame. `auto` because `--sidebar-width` is a `clamp()` motion cannot
interpolate. The grid waits `SIDEBAR_SLIDE_MS` before scrolling a card into
view when the sidebar is opening, because the cards reflow until the slide
lands. Choosing another film crossfades the panel with a timer and CSS
transitions, not `AnimatePresence mode="wait"` — that mode holds the old film
on screen for good if an exit never reports finishing. In the hidden preview
pane, motion's opacity animations never finish at all (they run on the
browser's frozen animation clock), so an `AnimatePresence` exit that animates
opacity never unmounts there; width runs in JavaScript and does.

**The stage is a two-column grid, text then posters.** They were two
absolutely positioned layers with nothing between them, so on a narrow window
or with the sidebar open a long title ran underneath the queue. The posters
keep their size; the *title* gives way. Its font is a share of the text
column's own width (`9cqi`, the column being an inline-size container), so it
shrinks when the sidebar or a small window narrows that column. An earlier
pass shrank the posters with the stage instead, and the queue lost too much.

**Off-screen, the deck moves to the top bar.** An `IntersectionObserver` on the
stage sets `useUi.continueHidden` once less than a tenth of it shows, and
`TopBar/ContinueDrawer` grows a "Continue" button beside the kind selector
that drops down the whole deck — click a row to resume, right-click for the
stage's own menu (`ContinueWatching/ContinueMenu`, shared so the two cannot
drift) plus "Show details". It was an info button per row, which left the
rows lopsided. Every row's text is fixed at the progress bar's width, so the panel is
one size whatever the deck holds; a title or episode line too long for it
fades at the edge and scrolls across on hover (`ui/ScrollText`, the cast
chips' pace, triggered by any `data-scroll-host` ancestor). It exists only while the stage is out of view. Its panel hangs below
a drag region, so it sets `no-drag` itself or pressing its padding would drag
the window; the menu does the same. The menu renders beside the panel, never
inside it: the panel is transformed while it animates, and a transformed
ancestor becomes the box a fixed element is positioned against. While the menu
is up the drawer ignores outside presses and Escape, so each steps back one
layer.

**The sidebar's accent is the poster's, and the app's is ash.** Experimental.
`lib/poster-accent.ts` samples the poster at 64×96 and picks the most
*striking* hue, not the most common colour: each pixel counts by its chroma
cubed, so a vivid red title outweighs a face of muted skin many times its
size, and greys, blacks and whites fall out on their own. The sample is that
large because at 32×48 a thin title averaged into the black around it. About
eight vivid pixels are enough — Godzilla Minus One is grey bar one small
orange glow, and the glow is the answer. The hue is then set to one fixed
lightness, so the Letterboxd button and the tab underline are equally legible
for every film. A poster with no vivid pixel returns null and the panel keeps
the global accent, which is a
neutral ash so it never argues with a film's red. It is set as `--accent` on
the panel, so anything inside that reads the token follows; the pickers render
outside it and stay ash. Both tokens are registered with `@property` so the
panel can transition between films. Reading the pixels needs movie://'s CORS
header — the same one the volume boost depends on.

**Icon-only buttons go through `ui/IconButton`.** There were five hand-rolled
versions — three sizes, two shapes, and three of them changed only the glyph
colour on hover, which is nearly invisible on a dark surface and read as a dead
control. Worse, the modal header used a rounded square while the row-level
button beside it used a circle, with both on screen at once. Call sites pass a
`className` for **placement only**; anything affecting how it looks on hover
belongs in the component or the divergence starts again.

### CSS traps

- **Settings rows share one stylesheet.** `ui/SettingRow.module.css` holds a
  row's padding, gap and text metrics; `Toggle` applies those classes beside its
  own, which carry only what makes the row a button. Every section — folders
  aside — is now a `SettingRow` or a `Toggle`, so a switch and a button line up
  exactly. Restating any of those numbers in another stylesheet starts the drift
  this exists to prevent.
- **Scrollbars are defined once**, in `tokens.css`, as `*::-webkit-scrollbar`.
  Four components had grown near-copies of the same rules at three widths and
  four thumb alphas, and every scroller nobody had thought to style — the
  player's settings menu among them — fell back to Chromium's light bar. A
  component that wants no bar opts out with a class selector, which beats the
  universal one; `FilterRow`'s chip track is the only one that does.
- **`scrollbar-width` makes Chromium ignore every `::-webkit-scrollbar` rule**
  and fall back to a solid light bar. It is absent everywhere but that opt-out,
  where `none` is the whole point.
- **`scrollbar-gutter: stable`** on the sidebar. Without it the content box
  narrows by the scrollbar width when a tab overflows, and the poster —
  percentage-sized — visibly changes size between tabs.
- **Two-stop linear gradients show a band edge** where they terminate. The
  backdrop masks use 6–11 stops to approximate an ease-out falloff.
- **Layers that overlap must share one ramp.** `--backdrop-ramp` is consumed by
  both the artwork and its tint; when only the image carried it, the tint kept a
  hard left edge and drew a line down the join.
- **A flex child needs `min-height: 0` to scroll.** Without it the child refuses
  to shrink and pushes the dialog past `max-height`; combined with centring, the
  overflow goes both ways and the header lands off-screen.
- **`titleBarOverlay` paints an opaque strip.** The backdrop runs to `top: 0`
  but its mask *fades in*, so the strip behind the window buttons is bare page
  background and matches the painted colour.
- **A drag region swallows its whole band, whatever is painted above it.**
  The player sets `-webkit-app-region: no-drag` on `.root` and `.chrome`
  because the shell’s strip was eating the back button. But the player also
  covers that strip, so a playing window could not be dragged to another
  monitor at all. `.dragBand` puts a 30px band back, and it has to be the
  **last child of `.root`**: Chromium walks the tree in order, unioning
  `drag` and subtracting `no-drag`, so `.chrome` — no-drag over `inset: 0` —
  erases any band declared before it. Declared earlier the band existed and
  did nothing, at any z-index. It also *stops* where the header’s content
  begins rather than sitting behind it, both heights coming from
  `--drag-band` so they cannot drift back into overlapping.
- **motion owns `transform`.** Never also put a CSS `transition` on transform
  for an animated element — they fight and the movement stutters. Nor a static
  CSS `transform` on one: motion's inline transform replaces it outright. The
  Continue Watching text block was centred with `translateY(-50%)` that never
  applied, so it started at the middle and a three-line title ran the Resume
  button off the card. It is anchored with `bottom` now.
- **Absolutely-positioned motion cards need explicit z-index awareness.** The
  carousel arrows were unclickable because the cards had z-indexes and the
  arrows did not.

## Discord Rich Presence

Opt-in, off by default — a single toggle in Settings, nothing to configure.
`discord-presence.ts` speaks the IPC protocol directly
— four opcodes and a length-prefixed JSON frame — rather than depending on
`discord-rpc`, which is unmaintained and pulls in an OAuth stack this needs none
of. Nothing contacts Discord's servers; it writes to the local client's named
pipe. If Discord is not running, connection fails and presence stays off.

`timestamps.end` is what produces the countdown. Frame length is measured in
**bytes**, not characters — a title like `ソラニン` desyncs the stream otherwise.

Artwork sends the TMDB poster URL, which newer clients resolve directly.
Confirmed working: Discord rewrites the URL to `mp:external/…` and serves it, so
per-film posters need no uploaded assets.

**Nothing sends a bare asset key, and nothing should.** `FALLBACK_ART` used to be
the literal `'poster'` — a key that only resolves if someone uploaded an asset by
that name under Rich Presence → Art Assets, and nobody ever had. Discord could
not resolve it and drew its own broken-image placeholder, which is what the idle
card showed from the very first launch until a film was picked. It is now
`APP_ICON_URL`, the app icon served from the public repo over https, so the
artwork is self-sufficient in every state. A URL is the only kind of value that
does not depend on the developer portal, and `presence.test.ts` holds the line
with a test that every state's `largeImage` starts with `https://`.

That URL is pinned to `main`, so `assets/icon.png` has to be pushed before it
resolves — it is extracted from the 256×256 entry of `assets/icon.ico`, which is
already PNG-encoded, and the `.ico` itself is no use here because GitHub serves
it as `image/vnd.microsoft.icon`.

It follows the profile's poster pick, so the presence shows the same artwork the
library does. Note this sends `remotePath`, **not** the cached `localPath` the UI
renders — Discord fetches the image from its own servers and a path on this disk
is meaningless to it. An out-of-range pick falls back to the first poster, since
a choice outlives a refetch that returns fewer posters.

The **application ID is bundled** as `DISCORD_APP_ID` in `shared/constants.ts`,
not asked for in Settings. It is a public identifier, not a credential: it is
already broadcast in every presence payload to anyone who can see the profile,
and grants nothing on its own — the client secret and bot token are the secrets,
and neither is used, since Rich Presence over the local socket is unauthenticated.
Requiring every user to register their own application was setup friction for no
benefit; all the ID decides is whose application *name* appears on the first line
while browsing.

`config.discordAppId` survives as an override so an install that already stored
one keeps it (`config.discordAppId ?? DISCORD_APP_ID`). Nothing writes it now.

### What it publishes

`shared/presence.ts` maps app state to one of four activities, and is pure so
the branching is tested without a socket:

Discord renders `details` prominently and `state` as grey subtext, which is why
the year and genre sit in `state`:

| State | First line | Prominent | Subtext | Timer |
|---|---|---|---|---|
| Playing | `Watching <title>` | — | `<app> · 2013 · Horror` | countdown |
| Paused | `Watching <title>` | `Paused` | `<app> · 2013 · Horror` | none |
| Film selected | app name | `Farming My Letterboxd` | that film's title | none |
| Idle | app name | `Farming My Letterboxd` | `87 films` | none |

While playing, the prominent line is deliberately empty — the countdown takes it.

**There is a fourth line, and it is the artwork's tooltip.** `largeText` is its
own field on `DiscordActivity`, not something derived from the others — it used
to be `name ?? details`, which meant the only way to change what the artwork
said was to change what the card said. It is where the selected film is named in
full (`Browsing: <title>`), leaving the three visible lines as they were. Every
state must set it; an empty `large_text` renders as a bare grey box.

The **app name in the subtext is learned from Discord, never configured.** It
lives in the developer portal, so the app cannot know it up front; Discord fills
`name` in on any activity that does not override it, and the browsing activity
— always the first published — does exactly that. `presence.appName` caches it,
the IPC call returns it, and the hook re-publishes once with it. Do not add a
settings field for this: it would duplicate the portal and drift from it.

The local RPC honours both `type` (3 = Watching) and a **`name` that overrides
the application name** — verified against the desktop client, which echoes both
back. That is what puts the film itself on the first line instead of the app.
`DiscordActivity` therefore uses Discord's own field names: `name` is line one,
`details` line two, `state` line three. Guessing that mapping wrong is invisible
until you look at a profile.

A film takes the first line; browsing deliberately does not, because the app
name is the only thing identifying the app when no film is open. A client that
ignored either field would just show "Playing &lt;app name&gt;", so this degrades
quietly rather than breaking.

**Never send `null` while the app is open.** Clearing the Rich Presence does not
leave the profile blank — Discord falls back to its own detected-app line, which
is the app name and an elapsed timer with no title or artwork. That fallback is
exactly what looks like "presence is broken". The presence is only cleared when
the process exits and the socket closes.

The countdown is dropped when paused because `timestamps.end` is an absolute
wall-clock instant: leaving it set counts down a film that is not moving.

`useDiscordPresence` at the app shell is the **only** writer. It used to live in
the player, which could not describe the library view and cleared the presence on
unmount. Playback is mirrored into `useUi.playback` on play/pause and about once
a minute — not per `timeupdate`, which would re-render the shell several times a
second. The hook compares the built activity by value before sending, because the
shell re-renders on every keystroke in the search box; `presenceEpoch` exists to
force a publish when the Discord settings change, which the value check would
otherwise swallow.

Three traps cost real debugging time here, all silent:

- **Frames sent before `READY` are discarded.** Discord dispatches `READY` after
  the handshake; anything written earlier vanishes, which showed up as a presence
  with the app name and a default elapsed timer but no title or artwork.
- **`connect()` must be safe under concurrency.** Two calls in the same tick each
  opened a socket and each overwrote a single `#onReady` slot, orphaning the
  first. The orphan timed out four seconds later and called `disconnect()`,
  tearing down the *live* connection its successor was using — presence appeared,
  then vanished after ~2s. The player triggers this every time: its effect and
  cleanup both fire, and StrictMode double-invokes on mount. In-flight attempts
  are now shared and a generation counter stops a superseded attempt from
  disconnecting its successor. `discord-presence.test.ts` runs a stub Discord
  over a real named pipe to hold this.

`scripts/discord-probe.ts <appId>` connects, handshakes and sends one activity,
logging every frame — the fastest way to tell a protocol fault from an app one.

## Security posture

The repo is public. Nothing secret has ever been committed — the TMDB key lives
in `%APPDATA%/movie-app/config.json`, which is outside the repo, and the only
key-shaped string in history is a deliberately fake JWT in `tmdb.test.ts`.

The renderer is treated as untrusted. That is not paranoia about the user; it is
what keeps a bug in a subtitle file, a filename, or a TMDB response from
becoming file-system access.

- `contextIsolation: true`, `nodeIntegration: false`. The preload is the entire
  API surface.
- `sandbox: false` is **forced by the ESM preload** — Electron only loads
  sandboxed preloads as CommonJS, and electron-vite emits `index.mjs`. The pair
  above plus the CSP is what carries the weight instead. Do not "fix" this
  without also converting the preload.
- CSP in `index.html`: no `unsafe-eval`, `script-src 'self'`. `style-src` needs
  `'unsafe-inline'` for motion's inline transforms.
- `hardenWebContents()` denies renderer-opened windows, navigation and webview
  attachment. A renderer-opened window inherits the preload and with it
  `window.api`; the CSP governs what a document may *load*, never where the top
  frame may *go*. Nothing navigates the top frame, so a flat deny is correct.
- **The one outward link goes through main, and takes an id rather than a URL.**
  `app:open-letterboxd` receives a TMDB id and builds the address itself, so a
  bug in the renderer cannot hand `shell.openExternal` an arbitrary target —
  that call will pass anything to the OS. The worst a caller can do is open the
  wrong film. Any future external link should be shaped the same way.
- **"Show in folder" is shaped the same way.** `library:reveal-in-folder`
  takes an item id — and, from the player, an episode id — and looks the path
  up in the catalog, so Explorer can only
  ever be pointed at a file the library already holds — never at a path the
  renderer composed.
- Every path from the renderer goes through `resolveAllowedPath` — `movie://`,
  `subtitleLoad` and `videoColour` alike. It calls `realpath` **before**
  `isInside`, so a symlink inside the library cannot point out of it.
- `isInside` lives in `path-containment.ts`, apart from `index.ts`, purely so it
  can be tested — it is the actual traversal boundary and `index.ts` imports
  `electron`, which no test can load. Its separator check is what stops
  `D:/Movies-private` passing as inside `D:/Movies`.
- **movie:// answers with `Access-Control-Allow-Origin: *`**, for the volume
  boost above. `*` because the page's origin is `null` under file://; it
  widens nothing, since only this app's own windows can reach the scheme and
  every path is still gated by `resolveAllowedPath`.
- Cache filenames are SHA-1 digests, so a hostile `remotePath` cannot escape the
  cache directory.
- **A profile id becomes a filename, so it is validated as one.**
  `profileStatePath` builds `profiles/<id>.json`, and the id arrives from the
  renderer on every profile call — it was the one renderer string in the app
  that became a path without a containment check, which made "load this profile"
  an arbitrary JSON read, "save" an arbitrary write, and "delete" an arbitrary
  unlink. `isSafeProfileId` in `profile-rules.ts` is an allowlist rather than a
  traversal check, because an id is a single filename component: anything that is
  not one is wrong wherever it would land. The guard sits inside
  `profileStatePath` rather than at its three call sites, because a check any
  caller could forget is one that eventually gets forgotten.
- **Config reaches the renderer without the TMDB key.** Every IPC handler that
  returns config passes it through `toRendererConfig`, which replaces
  `tmdbApiKey` with `hasTmdbKey: boolean`. The renderer only ever asked
  whether a key was set, yet it was receiving the key itself on every
  `config:get`; a secret it never uses is one it can only leak. The field does
  not exist on `RendererConfig`, so renderer code cannot come to depend on it.
  A new handler that returns config must go through it too.

`npm audit` is clean; keep it that way before tagging a release.

## Conventions

- **Commits**: conventional prefix, lowercase, terse (2–5 words), subject only,
  no body, no trailers. `feat: stage carousel`, `fix: sidebar scrollbar gutter`.
- Comments explain *why*, especially where the obvious approach was wrong.
  Several exist purely to stop a trap above being reintroduced.
- Tests use real data from the library — the misspelled folders (`American
  Psyco`, `The Day After Tomarrow`, `Soranin`) are permanent fixtures.

## Next up

Everything the previous list carried has shipped — the backdrop picker, mark as
watched, profile rename and image avatars, episodes in Continue Watching,
next-episode autoplay and episode stills. What is genuinely left is in `State`
below. Three things are worth knowing before adding to any of it.

**The scan owns files; the stored catalog owns everything else — at both
levels.** `mergeScan` preserves an item's `metadata` and `match` across a
rescan, and `mergeSeasons` does the same one layer down for episode titles,
runtimes and stills. Before that existed, `seasons` came straight off the scan
and every enriched episode field was silently discarded the next time anyone
scanned, with no way back short of a full refetch. **Anything added to `Episode`
that the provider supplies has to be listed in `mergeSeasons` or it will not
survive a rescan.** Episodes match by id, which is a hash of the file path, so a
renamed file correctly loses its enrichment rather than inheriting a stranger's.

**A new cache directory has to be added to `allowedRoots`.** `movie://` refuses
anything outside it, so `cache/avatars/` had to be listed there before an avatar
would render at all — and `media-server.ts` had to learn `.gif` and `.avif`,
because a file it cannot type is served as `application/octet-stream` and
Chromium declines to draw it. The avatar cache is deliberately *not* under
`cache/images/`: that one is disposable and gets cleared, and an avatar has
nothing to refetch it from.

**An artwork pick is a path, never a position.** `posterChoice` used to store an
index, and an index is not a reference to an image — it is a reference to a slot.
A refetch rebuilds `metadata.posters` and re-ranks it by language then by TMDB's
live `vote_average`, so one uploaded poster, one deletion, or one vote shifting
the order silently repointed the choice at a different picture. Nothing could
detect it: the index was still in range. That is why "my poster changed after a
refetch" went unexplained for so long.

`ArtworkPick` is therefore `string | number`: a string is the image's own
`remotePath` and is what every pick written since schema 3 stores; a number is
legacy and still resolves the old way. `pickedIndex` in `shared/artwork-pick.ts`
resolves either, and is the only thing that should — never index the array with a
stored pick directly.

**Converting a legacy pick needs the catalog, which a migration never sees.** So
`normalisePicks` runs in the `profileStateGet` handler, the one place a profile
and the catalog are both in hand, and writes back only when something changed.
Three guards matter and all protect data that cannot be regenerated: an empty
catalog is a no-op (before a first scan every pick would resolve to nothing, and
writing that back erases good choices), a film missing from the catalog keeps its
pick untouched (usually an unplugged drive, not a deletion), and an unchanged
profile is never rewritten.

**Read artwork through the selectors, never off `Metadata` directly.**
`posterFor` and `backdropFor` apply the pick and absorb a stale one — a choice
outlives a refetch that dropped the image it named. `backdropFor` checks the
`backdrops` list *first* and only falls back to the legacy `metadata.backdrop`
scalar when it is empty; doing it the other way round pins every profile to
`backdrops[0]` and silently ignores the pick, because the scalar is that same
image.

## State

**Working:** scan of both films and shows, TMDB enrichment with fuzzy matching
and manual re-match, profiles (create, switch, rename, image avatar, delete),
poster and backdrop pickers whose picks survive a refetch, Continue Watching for
films and episodes alike with a right-click to mark watched or remove the entry,
the series episode list with stills, per-episode resume and a per-episode
synopsis accordion, a show's poster play button that resumes the right episode,
next-episode autoplay, the player (seek, external and
embedded subtitles with `V` cycling and a subtitles button of their own, hover scrub preview, ±10s, speed,
brightness, on-demand audio conversion, subtitle search and download), the
player's cast and crew panel and episode drawer, the film's sidebar open on the way back from the player, Continue Watching in a top-bar drawer
once the stage scrolls away, a quick check for new films in the top bar, library progress in a corner card that leaves the app usable, hold-to-
confirm on the irreversible actions, "/" to search, acrylic translucency.

**Known gaps:**

- **AC-3, E-AC-3, DTS and TrueHD audio must be converted before it plays.**
  Measured on a real 50-minute DDP5.1 episode: about 200 seconds, not the
  "ten seconds" this file claimed for a long time. The video stream is copied
  bit-for-bit; the AAC encode is the cost. `-aac_coder fast` is worth 2.4x on
  the encoder in isolation, though end-to-end the mux and the `+faststart`
  pass dominate. The player pre-converts the *next* episode while one plays,
  so only the first file of a session ever waits. The container and the video
  codec are *not* the problem; Matroska and HEVC were both measured playing
  natively, and `audio-support.ts` is where that is recorded.
- **`lib/selectors.ts` has no tests** despite load-bearing null handling, and
  `backdropFor` has now joined `posterFor` there. The pick *resolution* those two
  depend on is covered — `pickedIndex` lives in `shared/artwork-pick.ts` precisely
  so it could be — but the selectors' own null handling is not. The test runner
  only reaches `src/main`, `src/shared` and `scripts`; a renderer test would need
  `tsconfig.node.json` to include it, since `tsconfig.web.json` now excludes
  `*.test.ts`.
- **Roughly thirty symbols are exported but used only inside their own module** —
  `scoreCandidate`, `pruneCache`, `toSearchTitle` and the rest. Harmless surplus
  API surface rather than dead code, and some of it is deliberate room for tests,
  but it is what a sweep for "exports nothing imports" will keep reporting.
- **The grid is not virtualized.** Fine at 87; not at thousands.
- **An animated avatar is stored uncompressed.** `avatarEncoding` returns
  `copy` for a GIF because a decoder hands back only its first frame, so a
  30 MB animation is kept whole where a still would be shrunk to a few tens of
  KB. Same for any format `nativeImage` cannot decode.

**Solved: there was never a revert.** From August to November this file
recorded `library.json` and `profiles.json` "reverting" to August copies after
the app had written them: a backup newer than the catalog it was copied from, a
profile missing from the list while its watch history kept growing. None of it
happened to the app. Every one of those observations was made through Claude
Code's tools, and the Claude desktop app is an MSIX package. Windows redirects
writes that a packaged app — and every process it starts — makes under
`%APPDATA%` into `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\`,
and from then on serves that private copy back to those processes in place of
the real file. In early August something run from inside Claude wrote
`library.json`, `profiles.json` and a few more, so every later read from a
Claude tool saw those August copies, while files it had never written — the
backup, the per-profile state, the image cache — read through to the real,
current ones. Disabling the tool sandbox changes nothing; it is the package,
not the sandbox. The earlier theories — OneDrive, copied timestamps, something
restoring whole files — were all wrong.

What follows:

- **Do not diagnose this app's data from a Claude tool.** Anything a Claude
  session reads under `%APPDATA%\movie-app` may be a stale private copy, and
  anything it writes there lands in that copy, not where the app looks. Check
  data in the app itself, or from a terminal opened outside Claude.
- **Do not run the app from Claude's terminal panel.** That Electron is a child
  of the package too, so it reads and writes the private copy — a second
  library and profile list that silently diverge from the real ones.
- **Nothing "restored" from a Claude session ever reached the real folder.**
  The August catalog restore changed only the private copy.

`saveLibrary` still reads back what it wrote and throws on a mismatch. It was
added to catch the phantom revert and never fired; it costs one read and stays
as a guard against a real one.

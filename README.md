# 星河 · 深空图谱 | Xinghe Deep Space Atlas (v1)

**Live:** https://coochg.github.io/xinghe-atlas/ (the custom domain `xinghespace.cn` is unbound until its DNS review finishes; see [Custom domain](#custom-domain-xinghespacecn))

A static website (Chinese UI) showing currently operating deep-space and lunar probes in an interactive 3D solar system. Positions are **quasi-real-time**: they are pulled from JPL Horizons when you run a sync, and the page shows a "数据截至 <date>" stamp. The page itself never live-updates and has no backend.

![Overview](docs/screenshots/redesign-overview.png)

With ambient motion and WebP assets: [desktop](docs/screenshots/motion-desktop.png), [412 × 915 phone](docs/screenshots/motion-phone.png).

Phone layout fills the visible screen and labels stay steady while the view rotates: [412 × 915 Android](docs/screenshots/fix-phone.png). In a normal browser tab the top safe-area inset is ignored (the URL bar is above the page) and the bottom inset is capped at 34 px on iPhone and 24 px elsewhere, because some Android browsers report insets for space their own toolbars already cover. Installed or fullscreen web apps use the insets as reported. See `fitViewport()` in `src/main.js`.

Compare the previous and current layouts on [390 × 844 phones](docs/screenshots/redesign-phone.png), [412 × 915 phones](docs/screenshots/redesign-phone-412.png), and [desktop](docs/screenshots/redesign-desktop.png).

## Run

```bash
npm install          # once (Node 18+; installed here via Homebrew)
npm run build        # builds the static site into dist/
npm run serve        # serves dist/ on http://localhost:4173 and the LAN (PORT=xxxx to change)
npm run dev          # optional: Vite dev server with hot reload on :5173
```

`dist/` is self-contained and uses relative paths. To share it, zip the folder or copy it to any static host. Browsers block `fetch()` from `file://`, so open it through a web server rather than by double-clicking `index.html`.

**On the Mac mini** a launchd agent keeps `npm run serve` running on port 4173. It restarts after a crash and after login.

```bash
launchctl print gui/$(id -u)/com.deepspace.atlas | grep state                         # status
launchctl kickstart -k gui/$(id -u)/com.deepspace.atlas                               # restart
launchctl bootout gui/$(id -u)/com.deepspace.atlas                                    # stop / uninstall
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.deepspace.atlas.plist     # start again
```

Log: `/tmp/deep-space-atlas.log`. The server reads `dist/` on every request, so after a sync or rebuild the new data is live without restarting.

## Publish (GitHub Pages)

The public site is served by GitHub Pages from the **`gh-pages`** branch, which holds only the built `dist/` files. Pushing `main` does **not** deploy. Deploy with **`npm run deploy`**:

```bash
npm run sync      # monthly: refresh positions from JPL Horizons (rebuilds dist/)
npm run deploy    # build dist/ and publish it to gh-pages, live in about 1 minute
git add -A && git commit -m "Update data" && git push    # keep the source on main in step
```

`npm run deploy` runs `vite build` and then `scripts/deploy.mjs`. The script copies `dist/` to a temp directory, adds `.nojekyll`, and force-pushes it as a single commit to `gh-pages`. Pages (Settings → Pages: *Deploy from a branch*, `gh-pages` `/`) then republishes. Check the status with `gh api repos/coochg/xinghe-atlas/pages/builds/latest --jq .status`. `dist/` is not committed on `main`, and the local launchd server keeps serving the local `dist/`.

Vite uses `base: './'` and the app fetches `./data/…`, so the same build works at `https://coochg.github.io/xinghe-atlas/` and, later, at `https://xinghespace.cn/`.

### Custom domain (`xinghespace.cn`)

The custom domain is **temporarily unbound** so the `github.io` share link works while `xinghespace.cn` is in registry review. `npm run deploy` adds a `CNAME` file to `gh-pages` **only** if the committed file `deploy-cname.txt` contains a domain. It is empty now, so no CNAME is published and Pages has no custom domain (`gh api repos/coochg/xinghe-atlas/pages --jq .cname` → `null`). There is no `public/CNAME`.

When the DNS records below resolve:

```bash
echo xinghespace.cn > deploy-cname.txt
git add deploy-cname.txt && git commit -m "Bind xinghespace.cn" && git push
npm run deploy                                                     # gh-pages now carries CNAME
gh api -X PUT repos/coochg/xinghe-atlas/pages -f cname=xinghespace.cn  # set the Pages custom domain
gh api repos/coochg/xinghe-atlas/pages --jq '.cname, .status'       # check
```

From then on, `https://coochg.github.io/xinghe-atlas/` redirects to `https://xinghespace.cn/`. To unbind again, empty `deploy-cname.txt`, deploy, and run `gh api -X PUT repos/coochg/xinghe-atlas/pages -F cname=null`.

### DNS (Tencent Cloud DNSPod, zone `xinghespace.cn`)

| 主机记录 Host | 记录类型 Type | 记录值 Value | TTL |
|---|---|---|---|
| `@` | A | `185.199.108.153` | 600 |
| `@` | A | `185.199.109.153` | 600 |
| `@` | A | `185.199.110.153` | 600 |
| `@` | A | `185.199.111.153` | 600 |
| `@` | AAAA | `2606:50c0:8000::153` | 600 |
| `@` | AAAA | `2606:50c0:8001::153` | 600 |
| `@` | AAAA | `2606:50c0:8002::153` | 600 |
| `@` | AAAA | `2606:50c0:8003::153` | 600 |
| `www` | CNAME | `coochg.github.io` | 600 |

Use the 默认 line for every record, and remove any conflicting `@`/`www` records first (for example a default parking A record). Once the domain passes registry review and real-name verification and these records resolve, GitHub issues the HTTPS certificate automatically. Then tick **Enforce HTTPS** under Settings → Pages. `www.xinghespace.cn` redirects to the apex. Check with `dig +short xinghespace.cn` and `dig +short www.xinghespace.cn`.

## Sync positions (JPL Horizons)

```bash
npm run sync                         # fetch positions for today (UTC) and rebuild dist/
node scripts/sync.mjs --date 2026-12-20 && npm run build    # positions for a specific date
```

For every mission with a `horizons_id`, `scripts/sync.mjs` asks the [Horizons API](https://ssd-api.jpl.nasa.gov/doc/horizons.html) for:

- the heliocentric ecliptic J2000 position;
- a trajectory trail (heliocentric), or for Sun–Earth L1/L2 missions a 180-day geocentric trail;
- for lunar missions, the Moon-relative position and altitude.

It also fetches the planets, the Moon's orbit and the small-body targets (Kamoʻoalewa, Didymos, Apophis, Arrokoth, Psyche, 1998 KY26, Ceres, and Lucy's next Trojan target Eurybates, which stands in for the Jupiter Trojans card). It then merges the body cards from `data/bodies.json` with JPL SBDB values (see [Body info cards](#body-info-cards-天体资料卡)). It then computes the distance from the Sun and from Earth and the one-way light time, and writes everything to **`public/data/spacecraft.json`** along with `asOf`, the date shown on the page. A full sync takes about 40 s.

If Horizons has no current ephemeris for a mission (no `horizons_id`, or the request fails), the script uses the mission's `estimate` block. Examples: Tianwen-1/2, Chang'e-4, Queqiao, Perseverance and Spektr-RG. The estimate anchors the probe to a body (e.g. Mars, the Moon's far side, asteroid Kamoʻoalewa, Sun–Earth L2). The UI marks these probes **估算位置** with a dashed marker and shows the reason.

## Body info cards (天体资料卡)

Tapping a planet, the Sun, the Moon, a small-body marker or one of their labels opens that body's card in the detail panel. On phones it is the same full-screen sheet, closed with ✕, a swipe down or Android back. Deep link: `#body=<id>`, e.g. `#body=mars`. A cluster chip such as 火星 7 still zooms to its probes, and also shows a 火星 资料卡 › pill above the bottom bar for about 9 s. The L1/L2 chips in the 地月系统 view do the same. The list search also finds cards. A probe's 目标 links to its card and shows a one-line summary.

**Finding the moons on the map:** in the 太阳系 view, the moons that have cards (Phobos, Europa, Ganymede, Callisto, Titan, and the Moon next to Earth) appear as small labelled markers once you zoom toward their planet. Tapping a chip such as 木星 1 is enough, or opening the planet's card, or pinching in. Each moon sits in its true direction from the planet (planet-relative Horizons vectors, stored as `moons` in `spacecraft.json`, projected onto the ecliptic). Its distance is schematic: the moons sit on their own ring just outside the probe ring (outside the rings for Saturn), innermost first. Without these vectors, offline, fixed angles are used. The list sheet has a 探测器 / 天体资料 switch, and 天体资料 lists every card in four groups: 太阳与行星, 卫星, 小天体, 区域. Search works in both tabs. Screenshots: [Jupiter's moons](docs/screenshots/body-moons-jupiter-phone.png) · [Titan](docs/screenshots/body-moons-saturn-phone.png) · [天体资料 list](docs/screenshots/body-list-phone.png).

Each card has key stats (with Earth comparisons), 大气, 环境特点, an expandable 更多参数, the probes working there, and numbered sources. Every value carries a small `[n]` pointing at its source.

Screenshots: [Mars, phone](docs/screenshots/body-mars-phone.png) · [Mars, desktop](docs/screenshots/body-mars-desktop.png) · [Sun](docs/screenshots/body-sun-desktop.png) · [Apophis](docs/screenshots/body-apophis-phone.png) · [Sun–Earth L1](docs/screenshots/body-l1-phone.png) · [chip pill](docs/screenshots/body-pill-phone.png) · [probe 目标 link](docs/screenshots/body-probe-target-phone.png).

- **`data/bodies.json`** is hand-edited and the sync never writes to it. It has one entry per card: `id`, names, `type` (`star` · `planet` · `dwarf` · `moon` · `asteroid` · `binary` · `tno` · `group` · `region`), `stats` (stat grid), `more` (更多参数), `atmosphere`, `environment`, optional `sections` / `targets` / `what_zh` / `why_zh` / `moon_cards` (ids of moon cards shown as tappable chips under 有资料卡的卫星) / `history` (sourced 探测历史 entries, shown in place of an empty probe list), and `sources`. There are 29 cards. Moons with cards: Moon, Phobos, Europa, Ganymede, Callisto and Titan. Dwarf planets: Pluto and Ceres. Every stat and sentence has `src` = the `id` of one of that card's `sources`, so each value can be audited against one page.
- **`target_body`** in `data/missions.json` links each probe to one card id or an array of them, main target first. The sync warns if an id has no card.
- **SBDB sync:** small-body cards have `sbdb: { sstr, auto, fallback }`. `npm run sync` fetches the [JPL SBDB API](https://ssd-api.jpl.nasa.gov/doc/sbdb.html) and replaces the fields listed in `auto` (`a`, `e`, `i`, `per`, `diameter`, `rot`, `neo`, `pha`). The diameters of the Lucy Trojan targets are fetched the same way. `npm run sync:offline` keeps the last fetched values; `fallback` is used only if SBDB was never reached. These values carry an `SBDB` tag on the card. Sizes that SBDB lacks or has outdated (Didymos/Dimorphos from ESA Hera, Kamoʻoalewa, Arrokoth) are hand-entered.
- The merged result is `bodyInfo` in `public/data/spacecraft.json`.

## Edit statuses and other facts

Everything entered by hand lives in **`data/missions.json`**, and the sync script never writes to it. Edit a mission there, then run:

```bash
npm run sync:offline   # re-merge your edits but keep the current positions (no network)
# or: npm run sync     # also refresh positions
```

Fields you'll usually touch:

| field | meaning |
|---|---|
| `status` | `active` (运行中) · `extended` (扩展任务) · `uncertain` (状态存疑) |
| `status_note_zh` | why the status is uncertain / recent events (shown as a note) |
| `phase_zh` | current mission phase (one line) |
| `timeline` | `[{ "date": "YYYY-MM-DD", "zh": "…" }]`; dates after `asOf` render as 计划 (planned). Dates are UTC, except CNSA/CAS missions, which use the official Beijing-time date; the detail view labels this (日期为 UTC / 日期为北京时间) |
| `sources` | `[{ "title", "url" }]` links shown in the detail view |
| `horizons_id` | Horizons spacecraft ID (e.g. `"-31"`); `null` → use `estimate` |
| `estimate` | `{ "body": "mars" \| "moon" \| "L1" \| "L2" \| "kamooalewa" …, "side": "farside" \| "orbit" \| "L2", "altitude_km", "note_zh" }` |
| `system` | `"earth"` (L1/L2) or `"moon"` → shown in the 地月系统 view |
| `group` | filter group: 太阳 / 水星 / 日地L1 / 日地L2 / 月球 / 火星 / 木星系 / 小天体 / 外太阳系 |
| `wiki` | English Wikipedia title used by `npm run images` |
| `target_body` | body card id(s) in `data/bodies.json`, e.g. `"mars"` or `["phobos", "mars"]` |

To **add** a mission, copy an existing entry, give it a unique `id`, and run `npm run sync`. To **retire** one, move it from `missions` to the `excluded` list with a reason and a source, so the decision stays visible.

`rosterReviewedAt` records when the roster was last checked by hand. The roster was verified against news and agency pages on 2026-12-13. `excluded` lists missions deliberately left out (MAVEN, Mars Odyssey, Gaia, Chang'e-7 not launched, …).

## Images

`npm run images` takes each mission's lead image from Wikipedia/Wikimedia Commons. It keeps an image only if the Commons licence is Public Domain, CC0, CC BY or CC BY-SA, and stores the credit and licence in `public/data/images.json`. Missions without a freely licensed image get a styled placeholder. Wikimedia rate-limits requests, so if some fail, run it again. Images already fetched are cached.

Originals are saved to `assets/img-src/`, which is **not** part of the build. `scripts/webp.mjs` (run by `npm run images`, or on its own with `npm run webp`) makes the files the site loads. It needs `cwebp` (`brew install webp`):

- `public/img/thumb/<id>.webp`: about 160 px wide. These are list thumbnails, lazy-loaded and requested only after the planet textures.
- `public/img/md/<id>.webp`: about 900 px wide, for the detail-view image.
- `public/textures/*.webp`: WebP copies of the maps in `assets/textures-src/`.

The generated WebP files are committed, so `npm run build` works without `cwebp`. The whole `dist/` is about 3.8 MB.

The Sun, planet, Moon and Milky Way maps (`assets/textures-src/`, shipped as WebP in `public/textures/`) come from [Solar System Scope](https://www.solarsystemscope.com/textures/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The local files are resized and colours are adjusted by the scene shaders. Pluto uses a lunar texture as a visual stand-in. The star points and asteroid belt are illustrative. Tap the info icon beside the map legend to see the scale and attribution. **The full per-image credit and licence list is in [CREDITS.md](CREDITS.md).**

## Layout

```
data/missions.json          hand-edited roster (status, phase, timeline, sources…)
data/bodies.json            hand-edited body info cards (天体资料卡), merged with JPL SBDB by sync
public/data/spacecraft.json generated: positions + merged roster + asOf  (the site loads this)
public/data/images.json     generated: image licence/credit + thumb/md paths
assets/img-src/, assets/textures-src/   original images and maps (not shipped)
public/img/, public/textures/           generated WebP files the site loads
deploy-cname.txt            custom domain for gh-pages (empty = none)
scripts/sync.mjs            Horizons sync          scripts/images.mjs  image fetcher
scripts/webp.mjs            WebP thumbnails/maps   scripts/deploy.mjs  gh-pages publisher
scripts/serve.mjs           tiny static server     src/                Three.js scene + UI
```

## Notes on the 3D view

- **太阳系 (heliocentric):** planets and probes are placed in their true ecliptic directions, but radial distance is compressed as √r so that Mercury and Voyager 1 (~173 AU) fit in one scene. Planet orbits come from JPL's approximate Keplerian elements, and planet positions from Horizons. Nearby probes are spread around planets on small rings. At crowded locations the glyphs can shift by up to 20 screen pixels for easier picking. Mission distances and light times use the stored data. Zoom out for distant missions such as Voyager, or use the searchable list.
- **地月系统 (geocentric):** Moon, Sun direction and L1/L2 probes with √r distances. The L1/L2 trails are rotated into the Sun–Earth rotating frame, so the halo orbits appear as loops. Lunar orbiters are spread around an enlarged Moon in their true direction from the Moon.
- Deep links: `#probe=<id>` opens a probe's detail view, `#body=<id>` a body card, and `#view=earth` the Earth–Moon view.
- Labels are decluttered: when two labels would overlap, the more important one stays (selected > planet / group chip > probe > small bodies > distance rings). Zoom in to reveal the rest. Planets with probes nearby show a group chip such as 火星 7 in place of the plain name; tap it to zoom to that group.
- **Ambient motion:** the camera slowly orbits on its own (about one turn per 2.5 min). Any drag, zoom, tap or selection pauses it at once, and it eases back in after 8 s idle. The 自动旋转 toggle turns it off entirely. Stars twinkle, the Sun's corona breathes and probe markers pulse softly. **Planets and probes never move along their orbits**: every position stays at the data date. With the OS *reduce motion* setting, all of this is off.
- **Loading:** planets show a flat base colour straight away and the texture map fades in as it arrives. A small 载入星图贴图 n/12 pill shows progress, and list thumbnails wait until the maps are in.
- Taps use screen-space picking with a ~28 px touch radius, so a marker doesn't have to be hit exactly.

## Phone

**Compact phone layout (≤ 820 px).** Browsers such as Edge on Android, with the address bar on top and a nav bar below, leave only about 412 × 760 CSS px.
- **Header:** one 50 px row. The title sits on the left with the data date underneath, and the 太阳系 / 地月系统 toggle is on the right. If the row would overflow, on a narrow screen or with enlarged browser text, `fitHeader()` in `src/main.js` drops the toggle icons, then the logo, then shortens 地月系统 to 地月.
- **Bottom:** a 44 px list bar, and above it a single row with the info button, the card pill and the locate button. The map legend lives in the info popover. On touch screens the +/- buttons are hidden because pinch zooms.
- **Planet chips:** tapping a chip such as 火星 7 zooms in and docks a 火星 资料卡 › pill in that bottom row. Tapping the chip again opens the card.
- **Texture loading:** shown as a 2 px bar under the header. It fades out when the textures are done or after 10 s, whichever comes first. Phones load half-size maps from `public/textures/sm/` (about 160 KB instead of 640 KB), built by `npm run webp`.
- **Labels:** labels that would sit under the header, the pill or the controls are hidden by the declutter pass.

The map gets 76–80 % of the visible height, up from 46–54 %. Before and after, at 412 × 760 and at 360 × 640 with 130 % text: [before](docs/screenshots/declutter-before-412x760-default.png) / [after](docs/screenshots/declutter-after-412x760-default.png) · [chip, before](docs/screenshots/declutter-before-412x760-chip.png) / [after](docs/screenshots/declutter-after-412x760-chip.png) · [360 × 640, 130 % text, before](docs/screenshots/declutter-before-360x640-text130-chip.png) / [after](docs/screenshots/declutter-after-360x640-text130-chip.png).

- Tap 探测器 · 天体 to open the list. Search by name, ID, agency, or destination and combine the three filter menus. The sliders button controls trails, labels and automatic rotation. The buttons along the right edge zoom and reset the view.
- The detail view opens full screen. Close it with ✕, by swiping the image down, or with the Android back button. Back also closes the list sheet.
- Pinch zooms toward the pinch point, two-finger drag pans, and one finger rotates. Portrait screens start with an inclined view framed on the inner solar system.

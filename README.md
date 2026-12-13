# 星河 · 深空图谱 | Xinghe Deep Space Atlas (v1)

**Live:** https://xinghespace.cn/ (mirror: https://coochg.github.io/xinghe-atlas/ until DNS is live)

A static website (Chinese UI) showing currently operating deep-space and lunar probes in an interactive 3D solar system. Positions are **quasi-real-time**: they are pulled from JPL Horizons when you run a sync, and the page shows a "数据截至 <date>" stamp. The page itself never live-updates and has no backend.

![Overview](docs/screenshots/redesign-overview.png)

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

`public/CNAME` (`xinghespace.cn`) is copied into every build, so the custom domain survives deploys. Vite uses `base: './'` and the app fetches `./data/…`, so the same build works at `https://xinghespace.cn/` and at `https://coochg.github.io/xinghe-atlas/`.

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

It also fetches the planets, the Moon's orbit and the small-body targets (Kamoʻoalewa, Didymos, Apophis, Arrokoth). It then computes the distance from the Sun and from Earth and the one-way light time, and writes everything to **`public/data/spacecraft.json`** along with `asOf`, the date shown on the page. A full sync takes about 40 s.

If Horizons has no current ephemeris for a mission (no `horizons_id`, or the request fails), the script uses the mission's `estimate` block. Examples: Tianwen-1/2, Chang'e-4, Queqiao, Perseverance and Spektr-RG. The estimate anchors the probe to a body (e.g. Mars, the Moon's far side, asteroid Kamoʻoalewa, Sun–Earth L2). The UI marks these probes **估算位置** with a dashed marker and shows the reason.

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
| `timeline` | `[{ "date": "YYYY-MM-DD", "zh": "…" }]`; dates after `asOf` render as 计划 (planned) |
| `sources` | `[{ "title", "url" }]` links shown in the detail view |
| `horizons_id` | Horizons spacecraft ID (e.g. `"-31"`); `null` → use `estimate` |
| `estimate` | `{ "body": "mars" \| "moon" \| "L1" \| "L2" \| "kamooalewa" …, "side": "farside" \| "orbit" \| "L2", "altitude_km", "note_zh" }` |
| `system` | `"earth"` (L1/L2) or `"moon"` → shown in the 地月系统 view |
| `group` | filter group: 太阳 / 水星 / 日地L1 / 日地L2 / 月球 / 火星 / 木星系 / 小天体 / 外太阳系 |
| `wiki` | English Wikipedia title used by `npm run images` |

To **add** a mission, copy an existing entry, give it a unique `id`, and run `npm run sync`. To **retire** one, move it from `missions` to the `excluded` list with a reason and a source, so the decision stays visible.

`rosterReviewedAt` records when the roster was last checked by hand. The roster was verified against news and agency pages on 2026-12-13. `excluded` lists missions deliberately left out (MAVEN, Mars Odyssey, Gaia, Chang'e-7 not launched, …).

## Images

`npm run images` takes each mission's lead image from Wikipedia/Wikimedia Commons. It keeps an image only if the Commons licence is Public Domain, CC0, CC BY or CC BY-SA, and stores the credit and licence in `public/data/images.json`. Missions without a freely licensed image get a styled placeholder. Wikimedia rate-limits requests, so if some fail, run it again. Images already fetched are cached.

The Sun, planet, Moon and Milky Way maps in `public/textures/` come from [Solar System Scope](https://www.solarsystemscope.com/textures/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The local files are resized and colours are adjusted by the scene shaders. Pluto uses a lunar texture as a visual stand-in. The star points and asteroid belt are illustrative. Tap the info icon beside the map legend to see the scale and attribution. **The full per-image credit and licence list is in [CREDITS.md](CREDITS.md).**

## Layout

```
data/missions.json          hand-edited roster (status, phase, timeline, sources…)
public/data/spacecraft.json generated: positions + merged roster + asOf  (the site loads this)
public/data/images.json     generated: image licence/credit
scripts/sync.mjs            Horizons sync          scripts/images.mjs  image fetcher
scripts/serve.mjs           tiny static server     src/                Three.js scene + UI
```

## Notes on the 3D view

- **太阳系 (heliocentric):** planets and probes are placed in their true ecliptic directions, but radial distance is compressed as √r so that Mercury and Voyager 1 (~173 AU) fit in one scene. Planet orbits come from JPL's approximate Keplerian elements, and planet positions from Horizons. Nearby probes are spread around planets on small rings. At crowded locations the glyphs can shift by up to 20 screen pixels for easier picking. Mission distances and light times use the stored data. Zoom out for distant missions such as Voyager, or use the searchable list.
- **地月系统 (geocentric):** Moon, Sun direction and L1/L2 probes with √r distances. The L1/L2 trails are rotated into the Sun–Earth rotating frame, so the halo orbits appear as loops. Lunar orbiters are spread around an enlarged Moon in their true direction from the Moon.
- Deep links: `#probe=<id>` opens a probe's detail view; `#view=earth` opens the Earth–Moon view.
- Labels are decluttered: when two labels would overlap, the more important one stays (selected > planet / group chip > probe > small bodies > distance rings). Zoom in to reveal the rest. Planets with probes nearby show a group chip such as 火星 7 in place of the plain name; tap it to zoom to that group.
- Taps use screen-space picking with a ~28 px touch radius, so a marker doesn't have to be hit exactly.

## Phone

- Tap 探测器列表 to open the mission list. Search by name, ID, agency, or destination and combine the three filter menus. The sliders button controls trails, labels and automatic rotation. The buttons along the right edge zoom and reset the view.
- The detail view opens full screen. Close it with ✕, by swiping the image down, or with the Android back button. Back also closes the list sheet.
- Pinch zooms toward the pinch point, two-finger drag pans, and one finger rotates. Portrait screens start with an inclined view framed on the inner solar system.

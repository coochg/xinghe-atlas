import { SpaceScene } from './scene.js';
import { onTextureProgress, texturesReady } from './materials.js';
import { AGENCIES, STATUS, agencyColor, fmtDist, fmtDistSub, fmtLight, fmtMass, esc } from './format.js';

const GROUP_ORDER = ['太阳', '水星', '金星', '日地L1', '日地L2', '月球', '火星', '木星系', '小天体', '外太阳系'];
const $ = (s) => document.querySelector(s);
const isMobile = () => innerWidth <= 820;
const state = { q: '', group: null, agency: null, status: null, selected: null };
let data, images = {}, scene, byId;
// Planet/sky maps go first: list thumbnails only start loading once they are in (or after 6 s at most).
let thumbsOn = false;
Promise.race([texturesReady, new Promise((r) => setTimeout(r, 6000))]).then(() => {
  thumbsOn = true;
  document.querySelectorAll('#probeList img[data-src]').forEach((im) => { im.src = im.dataset.src; im.removeAttribute('data-src'); });
});
onTextureProgress(({ loaded, total }) => {
  const el = $('#texProgress');
  if (!el) return;
  el.querySelector('i').style.width = `${(100 * loaded) / total}%`;
  el.querySelector('.txt').textContent = `载入星图贴图 ${loaded}/${total}`;
  el.classList.toggle('done', loaded >= total);
});

// Fit the app to the visible viewport. With viewport-fit=cover, some Android browsers (seen on
// Edge / OriginOS) report safe-area insets for space their own URL bar and toolbar already
// cover, which left an empty band above the header and below the bottom bar. In a normal
// browser tab the URL bar sits above the page, so the top inset is ignored; the bottom inset
// is capped at the largest genuine value (iPhone home indicator 34 px, Android gesture bar
// ~24 px). Installed / fullscreen web apps use the insets as reported.
const envProbe = document.createElement('div');
envProbe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)';
document.body.append(envProbe);
const appMode = matchMedia('(display-mode: standalone), (display-mode: fullscreen)');
function fitViewport() {
  const cs = getComputedStyle(envProbe), top = parseFloat(cs.paddingTop) || 0, bottom = parseFloat(cs.paddingBottom) || 0;
  const app = appMode.matches || navigator.standalone === true;
  const cap = /iPhone|iPad|iPod/.test(navigator.userAgent) ? 34 : 24;
  const r = document.documentElement.style;
  r.setProperty('--sat', `${app ? top : 0}px`);
  r.setProperty('--sab', `${app ? bottom : Math.min(bottom, cap)}px`);
  r.setProperty('--app-h', `${innerHeight}px`);
}
fitViewport();
addEventListener('resize', fitViewport);
addEventListener('orientationchange', () => setTimeout(fitViewport, 300));
window.visualViewport?.addEventListener('resize', fitViewport);
appMode.addEventListener?.('change', fitViewport);

async function boot() {
  data = await (await fetch('./data/spacecraft.json', { cache: 'no-cache' })).json();
  try { images = await (await fetch('./data/images.json', { cache: 'no-cache' })).json(); } catch { images = {}; }
  byId = new Map(data.missions.map((m) => [m.id, m]));

  const nEst = data.missions.filter((m) => m.position.method !== 'horizons').length;
  $('#stamp').innerHTML = `数据截至 <b>${esc(data.asOf)}</b> <span>UTC</span>`;
  $('#coverage').textContent = `共 ${data.missions.length} 个任务，其中 ${data.missions.length - nEst} 个采用 JPL 星历，${nEst} 个采用估算位置。`;
  $('#stamp').title = `位置同步时间 ${data.positionsFetchedAt}\n任务状态人工核对：${data.rosterReviewedAt}\n来源：${data.source}`;

  scene = new SpaceScene($('#stage'), $('#labels'), data, {
    onSelect: (id) => select(id),
    onView: (v, fromSelect) => { if (!fromSelect) select(null); setView(v, fromSelect); },
    onHover: (id, px) => showTooltip(id, px),
    onInteract: () => toggleMore(false),
    onAutoRotate: (on) => { $('#tRotate').checked = on; },
  });
  $('#tRotate').checked = scene.autoRotateWanted;
  updateInsets();
  window.atlas = { scene, data }; // debug / automated checks
  buildFilters();
  renderList();
  bindUI();
  routeFromHash();
  setTimeout(() => $('#loader').classList.add('gone'), 300);
}

function buildFilters() {
  const groups = GROUP_ORDER.filter((g) => data.missions.some((m) => m.group === g));
  const agencies = [...new Set(data.missions.flatMap((m) => m.agency))].sort((a, b) => count('agency', b) - count('agency', a));
  filterMenu('#fTarget', groups.map((g) => [g, g]), 'group');
  filterMenu('#fAgency', agencies.map((a) => [a, a]), 'agency');
  filterMenu('#fStatus', [['active', '运行中'], ['extended', '扩展任务'], ['uncertain', '状态存疑'], ['estimated', '估算位置']], 'status');
}
function count(k, v) { return data.missions.filter((m) => m[k].includes(v)).length; }
function filterMenu(sel, items, key) {
  const el = $(sel);
  const all = '全部' + el.getAttribute('aria-label');
  el.add(new Option(all, ''));
  for (const [value, label] of items) el.add(new Option(label, value));
  el.addEventListener('change', () => {
    state[key] = el.value || null;
    el.classList.toggle('on', !!el.value);
    renderList();
  });
}

function matches(m) {
  if (state.group && m.group !== state.group) return false;
  if (state.agency && !m.agency.includes(state.agency)) return false;
  if (state.status === 'estimated' && m.position.method === 'horizons') return false;
  if (state.status && state.status !== 'estimated' && m.status !== state.status) return false;
  if (state.q) {
    const hay = [m.id, m.name_zh, m.name_en, m.agency.join(' '), m.target_zh, m.group, m.phase_zh].join(' ').toLowerCase();
    if (!hay.includes(state.q.toLowerCase())) return false;
  }
  return true;
}

function statusBadges(m) {
  const s = STATUS[m.status] ?? STATUS.uncertain;
  let h = `<span class="badge ${s.cls}">${s.zh}</span>`;
  if (m.position.method !== 'horizons') h += ` <span class="badge b-est">估算位置</span>`;
  return h;
}

function renderList() {
  const list = data.missions.filter(matches);
  const groups = GROUP_ORDER.filter((g) => list.some((m) => m.group === g));
  let html = '';
  for (const g of groups) {
    const items = list.filter((m) => m.group === g).sort((a, b) => a.position.dist_earth_km - b.position.dist_earth_km);
    html += `<li class="group-h">${esc(g)} <span>${items.length}</span></li>`;
    for (const m of items) {
      const img = images[m.id];
      const src = img ? `./${esc(img.thumb)}` : '';
      const thumb = '<svg><use href="#sat"/></svg>' + (img ? `<img ${thumbsOn ? 'src' : 'data-src'}="${src}" loading="lazy" decoding="async" width="48" height="48" alt=""/>` : '');
      html += `<li data-id="${m.id}" class="${m.id === state.selected ? 'sel' : ''}" role="button" tabindex="0" title="${esc(m.name_en)} · ${esc(m.target_zh)}">
        <span class="thumb">${thumb}</span>
        <span class="nm">${esc(m.name_zh)}</span>
        <span class="dist" title="距地球">${fmtDist(m.position.dist_earth_km)}</span>
        <span class="meta">${esc(m.agency.join(' / '))}</span>
        <span class="badges">${statusBadges(m)}</span>
      </li>`;
    }
  }
  $('#probeList').innerHTML = html || '<li class="empty">没有匹配的探测器</li>';
  $('#probeList').scrollTop = 0;
  $('#count').textContent = list.length === data.missions.length ? list.length : `${list.length} / ${data.missions.length}`;
  $('#mobileListBtn b').textContent = list.length;
}

function placeholderSVG(m) {
  const c = agencyColor(m.agency[0]);
  return `<div class="placeholder"><svg viewBox="0 0 160 160">
    <defs><radialGradient id="pg"><stop offset="0" stop-color="${c}" stop-opacity=".9"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs>
    <circle cx="80" cy="80" r="26" fill="url(#pg)"/>
    <ellipse cx="80" cy="80" rx="70" ry="26" fill="none" stroke="${c}" stroke-opacity=".5" transform="rotate(-20 80 80)"/>
    <ellipse cx="80" cy="80" rx="52" ry="52" fill="none" stroke="#48e5ff" stroke-opacity=".25" stroke-dasharray="3 5"/>
    <g transform="translate(128 52) rotate(45)"><rect x="-5" y="-5" width="10" height="10" fill="none" stroke="#fff" stroke-width="2"/></g>
    <text x="80" y="85" text-anchor="middle" fill="#fff" font-size="14" font-family="monospace" letter-spacing="2">${esc(m.agency[0])}</text>
  </svg><div class="ph-txt">暂无任务图片</div></div>`;
}

// "3.63 吨" with the exact kg and any qualifier (含推进剂 / 合计 / 约) underneath; unknown -> 未公开.
function massStat(m) {
  const kg = m.launch_mass_kg, note = m.launch_mass_note_zh;
  if (kg == null) return `<div class="v">未公开</div>${note ? `<div class="u">${esc(note)}</div>` : ''}`;
  const sub = [kg >= 1000 ? `${Math.round(kg).toLocaleString('en-US')} kg` : '', note ?? ''].filter(Boolean).join(' · ');
  return `<div class="v mono">${fmtMass(kg)}</div>${sub ? `<div class="u">${esc(sub)}</div>` : ''}`;
}

function renderDetail(m) {
  const p = m.position, img = images[m.id];
  const hero = img
    ? `<img class="${img.model ? 'model' : ''}" src="./${esc(img.md)}" decoding="async" alt="${esc(m.name_zh)}"/>`
    : placeholderSVG(m);
  const today = data.asOf;
  const tl = (m.timeline ?? []).map((e) => `<li class="${e.date > today ? 'future' : ''}"><time>${esc(e.date)}${e.date > today ? ' · 计划' : ''}</time>${esc(e.zh)}</li>`).join('');
  const est = p.method !== 'horizons';
  const posSrc = est ? '估算（无公开星历）' : `JPL Horizons ${esc(p.horizons_id)}`;
  $('#detailBody').innerHTML = `
    <div class="hero"><div class="d-grip" aria-hidden="true"><span></span></div>${hero}</div>
    <div class="d-head">
      <h2>${esc(m.name_zh)}</h2>
      <div class="en">${esc(m.name_en)}</div>
      <div class="badges">${statusBadges(m)} ${m.agency.map((a) => `<span class="badge agency">${esc(AGENCIES[a]?.zh ?? a)}</span>`).join(' ')}</div>
    </div>
    <div class="d-sec">
      <h3>位置与距离 <small>${esc(data.asOf)} UTC</small></h3>
      <div class="big-stats">
        <div class="stat"><div class="k">距地球</div><div class="v">${fmtDist(p.dist_earth_km)}</div><div class="u">${fmtDistSub(p.dist_earth_km)}</div></div>
        <div class="stat"><div class="k">距太阳</div><div class="v">${fmtDist(p.dist_sun_km)}</div><div class="u">${fmtDistSub(p.dist_sun_km)}</div></div>
        <div class="stat"><div class="k">单程光行时</div><div class="v">${fmtLight(p.light_time_s)}</div><div class="u">信号到达地球</div></div>
      </div>
      ${p.altitude_km != null && m.system === 'moon' ? `<div class="stat wide" style="margin-bottom:8px"><div class="k">距月面高度${est ? '（估算）' : ''}</div><div class="v mono">${p.altitude_km.toLocaleString('en-US')} km</div></div>` : ''}
      ${est ? `<div class="note est">⚠ 位置为估算值：${esc(p.note_zh ?? '')}</div>` : `<div class="u" style="font-size:12px;color:var(--dim)">位置来源：${posSrc}<br>星历时刻：${esc(p.epoch ?? '')} TDB</div>`}
    </div>
    <div class="d-sec">
      <h3>任务概况</h3>
      <div class="stats">
        <div class="stat"><div class="k">机构</div><div class="v">${esc(m.agency_full_zh ?? m.agency.join(' / '))}</div></div>
        <div class="stat"><div class="k">发射日期</div><div class="v mono">${esc(m.launch_date)}</div></div>
        <div class="stat"><div class="k">目标</div><div class="v">${esc(m.target_zh)}</div></div>
        <div class="stat"><div class="k">发射质量</div>${massStat(m)}</div>
        <div class="stat wide"><div class="k">位置来源</div><div class="v">${posSrc}</div></div>
        <div class="stat wide"><div class="k">当前阶段</div><div class="v">${esc(m.phase_zh)}</div></div>
      </div>
      ${m.status_note_zh ? `<div class="note" style="margin-top:10px">状态说明：${esc(m.status_note_zh)}</div>` : ''}
    </div>
    <div class="d-sec"><h3>任务简介</h3><p>${esc(m.description_zh)}</p></div>
    <div class="d-sec"><h3>轨道与轨迹</h3><p>${esc(m.orbit_zh)}</p></div>
    <div class="d-sec"><h3>主要载荷</h3><div class="inst">${(m.instruments ?? []).map((i) => `<span>${esc(i)}</span>`).join('')}</div></div>
    <div class="d-sec"><h3>任务时间线</h3><ul class="timeline">${tl}</ul></div>
    <div class="d-sec sources"><h3>资料来源</h3>
      ${(m.sources ?? []).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">↗ ${esc(s.title)}</a>`).join('')}
      ${p.method === 'horizons' ? `<a href="https://ssd.jpl.nasa.gov/horizons/app.html#/" target="_blank" rel="noopener">↗ JPL Horizons（目标 ID ${esc(p.horizons_id)}）</a>` : ''}
      ${img ? `<div class="credit">图片来源 · ${esc(img.credit)} · <a href="${esc(img.source)}" target="_blank" rel="noopener">${esc(img.license)}</a></div>` : ''}
    </div>`;
  $('#detailBody').scrollTop = 0;
}

function select(id, fromHistory = false) {
  const m = byId.get(id);
  if (!m && !fromHistory && history.state?.detail) { history.back(); return; } // popstate closes it
  const wasOpen = !!state.selected;
  state.selected = m ? id : null;
  document.querySelectorAll('#probeList li[data-id]').forEach((li) => li.classList.toggle('sel', li.dataset.id === id));
  $('#detail').inert = !m;
  if (!m) {
    $('#detail').classList.remove('open'); $('#detail').setAttribute('aria-hidden', 'true');
    scene.select(null); updateInsets();
    if (!fromHistory) {
      history.replaceState(history.state, '', location.pathname + `#view=${scene.view}`);
    }
    return;
  }
  scene.setHover(null);
  renderDetail(m);
  $('#detail').classList.add('open');
  $('#detail').setAttribute('aria-hidden', 'false');
  showSheet(false, true);
  toggleMore(false);
  scene.select(id);
  updateInsets();
  if (!fromHistory) {
    if (wasOpen && history.state?.detail) history.replaceState({ detail: true }, '', `#probe=${id}`);
    else history.pushState({ detail: true }, '', `#probe=${id}`);
  }
  document.querySelector(`#probeList li[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// Desktop: keep the 3D scene centred in the area left free by the panels.
function updateInsets() {
  if (!scene) return;
  if (isMobile()) { scene.setInsets(0, 0); return; }
  const right = $('#detail').classList.contains('open') ? $('#detail').offsetWidth + 40 : 0;
  scene.setInsets($('#listPanel').offsetWidth + 40, right);
  $('.map-ui').style.setProperty('--right', right + 'px');
}

// Phone: probe list as a bottom sheet with its own history entry (back button closes it).
function showSheet(open, fromHistory = false) {
  const p = $('#listPanel');
  if (p.classList.contains('open') === open) return;
  if (!open && !fromHistory && history.state?.sheet) { history.back(); return; } // popstate closes it
  p.classList.toggle('open', open);
  $('#scrim').classList.toggle('show', open);
  $('#mobileListBtn').setAttribute('aria-expanded', open);
  if (fromHistory) return;
  if (open && isMobile()) history.pushState({ sheet: true }, '', location.href);
}
function toggleMore(open = !$('.hud-bottom').classList.contains('open')) {
  toggleInfo(false);
  $('.hud-bottom').classList.toggle('open', open);
  $('#mMoreBtn').setAttribute('aria-expanded', open);
}

function toggleInfo(open = $('.map-note').hidden) {
  if (open) {
    $('.hud-bottom').classList.remove('open');
    $('#mMoreBtn').setAttribute('aria-expanded', 'false');
  }
  $('.map-note').hidden = !open;
  $('#mapInfo').setAttribute('aria-expanded', open);
}

// Swipe a sheet down to close it.
function dragToClose(panel, isHandle, onClose) {
  let y0 = null, dy = 0;
  panel.addEventListener('touchstart', (e) => {
    if (!isMobile() || !isHandle(e.target) || e.touches.length > 1) return;
    y0 = e.touches[0].clientY; dy = 0; panel.style.transition = 'none';
  }, { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    panel.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  const end = () => {
    if (y0 == null) return;
    y0 = null; panel.style.transition = ''; panel.style.transform = '';
    if (dy > 80) onClose();
  };
  panel.addEventListener('touchend', end); panel.addEventListener('touchcancel', end);
}

function setView(v, fromSelect = false) {
  toggleMore(false);
  document.querySelectorAll('.view-switch button').forEach((b) => {
    b.classList.toggle('on', b.dataset.view === v);
    b.setAttribute('aria-pressed', b.dataset.view === v);
  });
  if (scene.view !== v || !fromSelect) scene.setView(v, !fromSelect);
  $('#scaleNote').textContent = v === 'solar'
    ? '日心黄道视图。距离按 √r 压缩，天体按示意大小显示。行星附近的探测器沿圆环展开，密集标记略作偏移。小行星带为示意。'
    : '地心视图（黄道坐标）· 方向真实，距离按 √r 压缩 · L1/L2 轨迹为日地旋转坐标系 · 环月探测器放大展开显示';
  if (!fromSelect && !state.selected) history.replaceState(history.state, '', `#view=${v}`);
}

function showTooltip(id, px) {
  const tt = $('#tooltip');
  const m = id && byId.get(id);
  if (!m || !px || isMobile()) { tt.style.opacity = 0; return; }
  tt.innerHTML = `<b>${esc(m.name_zh)}</b> <span style="color:var(--dim)">${esc(m.name_en)}</span><div class="t2">${esc(m.agency.join(' / '))} · ${esc(m.target_zh)} · 距地球 ${fmtDist(m.position.dist_earth_km)}${m.launch_mass_kg != null ? ` · 发射质量 ${fmtMass(m.launch_mass_kg)}` : ''}</div><div class="t2">${esc(m.phase_zh)}</div>`;
  tt.style.left = Math.min(px[0] + 16, innerWidth - 280) + 'px';
  tt.style.top = Math.min(px[1] + 14, innerHeight - tt.offsetHeight - 12) + 'px';
  tt.style.opacity = 1;
}

function bindUI() {
  $('#search').addEventListener('input', (e) => { state.q = e.target.value.trim(); renderList(); });
  // Thumbnails fade in over the satellite glyph once decoded; a broken one just leaves the glyph.
  $('#probeList').addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('ok'); }, true);
  $('#probeList').addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
  $('#probeList').addEventListener('click', (e) => { const li = e.target.closest('li[data-id]'); if (li) select(li.dataset.id); });
  $('#probeList').addEventListener('mouseover', (e) => { if (isMobile()) return; const li = e.target.closest('li[data-id]'); scene.hovered = li ? li.dataset.id : null; });
  $('#probeList').addEventListener('mouseleave', () => { scene.hovered = null; });
  $('#closeDetail').addEventListener('click', () => select(null));
  document.querySelectorAll('.view-switch button').forEach((b) => b.addEventListener('click', () => { select(null); setView(b.dataset.view); }));
  $('#tTrails').addEventListener('change', (e) => scene.setTrails(e.target.checked));
  $('#tLabels').addEventListener('change', (e) => scene.setLabels(e.target.checked));
  $('#tRotate').addEventListener('change', (e) => scene.setAutoRotate(e.target.checked));
  $('#resetView').addEventListener('click', () => { toggleMore(false); scene.resetView(); });
  $('#mobileListBtn').addEventListener('click', () => { toggleMore(false); showSheet(!$('#listPanel').classList.contains('open')); });
  $('#closeSheet').addEventListener('click', () => showSheet(false));
  $('#scrim').addEventListener('click', () => showSheet(false));
  $('#mMoreBtn').addEventListener('click', () => toggleMore());
  $('#mapInfo').addEventListener('click', () => toggleInfo());
  $('#zoomIn').addEventListener('click', () => scene.zoomBy(0.72));
  $('#zoomOut').addEventListener('click', () => scene.zoomBy(1 / 0.72));
  $('#probeList').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.click(); }
  });
  dragToClose($('#listPanel'), (t) => !!t.closest('.sheet-head'), () => showSheet(false));
  dragToClose($('#detail'), (t) => !!t.closest('.hero') && $('#detailBody').scrollTop <= 0, () => select(null));
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { toggleMore(false); if ($('#listPanel').classList.contains('open') && isMobile()) showSheet(false); else select(null); } });
  addEventListener('popstate', () => {
    toggleMore(false);
    const sheetWasOpen = $('#listPanel').classList.contains('open');
    showSheet(!!history.state?.sheet, true);
    const h = new URLSearchParams(location.hash.slice(1)), id = h.get('probe');
    if (id && byId.has(id)) { if (id !== state.selected) select(id, true); return; }
    if (state.selected || (sheetWasOpen && !history.state?.sheet)) { if (state.selected) select(null, true); history.replaceState(history.state, '', `#view=${scene.view}`); return; }
    const v = h.get('view');
    if (v && v !== scene.view) setView(v, true);
  });
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(updateInsets, 100); });
}

function routeFromHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const id = h.get('probe');
  if (id && byId.has(id)) { if (id !== state.selected) select(id, true); return; }
  const view = h.get('view') === 'earth' ? 'earth' : 'solar';
  scene.setView(view, false);
  setView(view, true);
  history.replaceState(history.state, '', `#view=${view}`);
}

boot().catch((e) => { console.error(e); $('#loader').innerHTML = `<div style="color:#ff8080">数据加载失败：${esc(e.message)}<br>请先运行 npm run sync</div>`; });

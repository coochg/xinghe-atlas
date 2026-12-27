import { createFilter, resetFilters } from './filters.js';
import { searchAtlas } from './search.js';
import { SpaceScene } from './scene.js';
import { onTextureProgress, startTextures, textureUrl } from './materials.js';
import { AGENCIES, STATUS, agencyColor, fmtDistSub, fmtMass, esc } from './format.js';
import { earthDistance, missionDistance, missionLight, positionSource, referenceFor } from './precision.js';

const GROUP_ORDER = ['太阳', '水星', '金星', '日地L1', '日地L2', '月球', '火星', '木星系', '小天体', '外太阳系'];
const $ = (s) => document.querySelector(s);
const phone = matchMedia('(max-width: 820px)');
const isMobile = () => phone.matches;
const state = { q: '', group: null, agency: null, status: null, selected: null, tab: 'probes' };
// 天体 tab of the list sheet: every body card, grouped by kind.
const BODY_GROUPS = [
  ['太阳与行星', (t) => t === 'star' || t === 'planet' || t === 'dwarf'],
  ['卫星', (t) => t === 'moon'],
  ['小天体', (t) => t === 'asteroid' || t === 'binary' || t === 'tno' || t === 'group'],
  ['区域', (t) => t === 'region'],
];
const images = __ATLAS_IMAGES__;
let data, scene, byId, bodyById = new Map();
const loader = window.atlasLoader;
let detailsState = 'pending';
let thumbs;
function observeThumbnails() {
  thumbs?.disconnect();
  if (isMobile() && !$('#listPanel').classList.contains('open')) return;
  const list = $('#probeList');
  function load(img) {
    img.src = img.dataset.src;
    img.removeAttribute('data-src');
  }
  if ('IntersectionObserver' in window) {
    thumbs ??= new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !target.isConnected || !target.dataset.src) continue;
        thumbs.unobserve(target);
        load(target);
      }
    }, { root: list, rootMargin: '80px' });
  }
  for (const img of list.querySelectorAll('img[data-src]')) {
    if (thumbs) thumbs.observe(img);
    else load(img);
  }
}
onTextureProgress(({ loaded, total, failed }) => {
  const el = $('#texProgress');
  const partial = loaded === total && failed > 0;
  el.querySelector('i').style.width = `${(100 * (loaded - failed)) / total}%`;
  el.querySelector('.txt').textContent = partial ? `${failed} 张贴图未载入` : `载入星图贴图 ${loaded - failed}/${total}`;
  el.classList.toggle('done', loaded === total && !failed);
  el.classList.toggle('partial', partial);
  $('#retryTextures').hidden = !partial;
});
$('#retryTextures').onclick = () => startTextures(scene);
addEventListener('online', () => {
  if (!$('#retryTextures').hidden) startTextures(scene);
  if (detailsState === 'failed') loadDetails();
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
// Keep a single instance of each control (including focus, state and event listeners).
function placeControls() {
  if (isMobile()) {
    $('#mMoreBtn').before($('#mapInfo'), $('#resetView'));
    $('#options').append($('.zoom-buttons'));
  } else {
    $('.legend').append($('#mapInfo'));
    $('.zoom').append($('.zoom-buttons'), $('#resetView'));
  }
  toggleMore(false);
  if (state.selected) setDetailMode(history.state?.peek);
  syncPanels();
  if (data && !isMobile() && !$('#probeList').childElementCount) renderList();
  observeThumbnails();
}
// Measure actual content, including font substitutions and browser text enlargement.
function fitBars() {
  if (!isMobile()) return;
  for (const bar of [$('.topbar'), $('.mbar')]) {
    const modes = bar.matches('.mbar')
      ? ['normal', 'compact', 'tight', 'minimal']
      : ['normal', 'compact', 'minimal'];
    for (const mode of modes) {
      bar.dataset.fit = mode;
      if (bar.scrollWidth <= bar.clientWidth) break;
    }
  }
  updateInsets();
}
placeControls();
if (phone.addEventListener) phone.addEventListener('change', placeControls);
else phone.addListener(placeControls);
fitViewport();
fitBars();
document.fonts?.ready.then(fitBars);
envProbe.style.width = '1rem';
if ('ResizeObserver' in window) new ResizeObserver(fitBars).observe(envProbe);
addEventListener('resize', () => requestAnimationFrame(fitBars));
addEventListener('resize', fitViewport);
addEventListener('orientationchange', () => setTimeout(fitViewport, 300));
window.visualViewport?.addEventListener('resize', fitViewport);
appMode.addEventListener?.('change', fitViewport);

// 只在星图可操作后补齐正文。已打开的详情保留导航和镜头，不再次 select。
async function loadDetails() {
  if (detailsState === 'loading' || detailsState === 'ready') return;
  detailsState = 'loading';
  if (state.selected && $('#retryDetails')) renderSelected();
  try {
    const extra = await loader.details();
    const pairs = [[data.missions, extra.missions], [data.bodyInfo.bodies, extra.bodyInfo.bodies]];
    if (!pairs.every(([a, b]) => a.length === b.length && a.every((v, i) => v.id === b[i].id)))
      throw Error('资料与星历不匹配');
    for (const [rows, fields] of pairs) rows.forEach((row, i) => Object.assign(row, fields[i]));
    detailsState = 'ready';
    performance.mark('atlas-details');
  } catch (e) {
    console.error('资料加载失败', e);
    detailsState = 'failed';
  }
  if (state.selected) renderSelected();
}

function renderSelected() {
  const id = state.selected;
  const mission = byId.get(id);
  const item = mission || bodyById.get(id.slice(5));
  $('#detail').setAttribute('aria-label', mission ? '任务详情' : '天体资料');
  if (detailsState !== 'ready') {
    const failed = detailsState === 'failed';
    $('#detailBody').innerHTML = `<div class="d-sec pending" role="status"><h2>${esc(item.name_zh)}</h2>
      ${failed ? '资料加载失败，请检查网络。<button class="link-btn" id="retryDetails">重新加载资料</button>' : '正在载入资料…'}</div>`;
    if (failed) $('#retryDetails').onclick = loadDetails;
  } else if (mission) renderDetail(mission);
  else renderBody(item);
}

async function boot() {
  if (!await loader.start()) return;
  const initial = await loader.initial;
  if (loader.failed) return;
  if (initial.error) {
    console.error('星历加载失败', initial.error);
    loader.fail(navigator.onLine ? '星历加载失败，请检查网络或稍后重试' : '网络已断开，恢复连接后重试');
    return;
  }
  data = initial.data;
  if (data.missions[0].timeline) detailsState = 'ready';
  performance.mark('atlas-data');
  byId = new Map(data.missions.map((m) => [m.id, m]));
  bodyById = new Map((data.bodyInfo?.bodies ?? []).map((b) => [b.id, b]));

  const nEst = data.missions.filter((m) => m.position.method !== 'horizons').length;
  $('#stamp').innerHTML = `星历日期 <b>${esc(data.asOf)}</b> <span>UTC</span>`;
  $('#coverage').textContent = `共 ${data.missions.length} 个任务，其中 ${data.missions.length - nEst} 个采用 JPL 星历，${nEst} 个采用估算或示意位置。星历日期为 ${data.asOf} UTC，任务状态人工核对日期为 ${data.rosterReviewedAt}。`;
  $('#stamp').title = `位置同步时间 ${data.positionsFetchedAt}\n任务状态人工核对：${data.rosterReviewedAt}\n来源：${data.source}`;

  phase = 'graphics';
  scene = new SpaceScene($('#stage'), $('#labels'), data, {
    onSelect: (id) => select(id),
    onCluster: (k) => showBodyPill(k),
    onView: (v, fromSelect) => { if (!fromSelect) select(null); setView(v, fromSelect); },
    onHover: (id, px) => showTooltip(id, px),
    onInteract: () => { toggleMore(false); },
    onAutoRotate: (on) => { $('#tRotate').checked = on; },
  });
  phase = 'ui';
  $('#tRotate').checked = scene.autoRotateWanted;
  updateInsets();
  window.atlas = { scene, data, select }; // debug / automated checks
  buildFilters();
  $('#mobileListBtn b').textContent = data.missions.length;
  $('#mobileBodiesBtn b').textContent = bodyById.size;
  fitBars();
  bindUI();
  routeFromHash();
  await new Promise(requestAnimationFrame);
  if (loader.failed) return;
  phase = 'graphics';
  scene.start();
  performance.mark('atlas-first-frame');
  loader.finish();
  loadDetails();
  startTextures(scene);
  requestAnimationFrame(() => {
    if (!isMobile() && !$('#probeList').childElementCount) renderList();
    scene.addBackdrop();
  });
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
  createFilter($(sel), items, value => {
    state[key] = value || null;
    renderList();
  });
}

const isChinese = m => m.agency.some(a => a === 'CNSA' || a === 'CAS');

function statusBadges(m) {
  const s = STATUS[m.status] ?? STATUS.uncertain;
  let h = `<span class="badge ${s.cls}">${s.zh}</span>`;
  if (m.position.method !== 'horizons') {
    const ref = referenceFor(m);
    h += ` <span class="badge b-est">${ref?.point ? '参考点' : ref ? '位置示意' : '估算位置'}</span>`;
  }
  return h;
}

function bodyRow(b) {
  const id = 'body:' + b.id, n = probesAt(b.id).length;
  return `<li data-id="${id}" aria-pressed="${id === state.selected}" class="body-row ${id === state.selected ? 'sel' : ''}" role="button" tabindex="0" title="${esc(b.name_en)} · ${esc(b.type_zh)}">
        <span class="thumb">${orb(b, 'mini')}</span>
        <span class="nm">${esc(b.name_zh)}</span>
        <span class="dist">${n ? `关联 ${n} 项任务` : ''}</span>
        <span class="meta">${esc(b.summary_zh ?? b.type_zh)}</span>
      </li>`;
}

function distanceLabel(m) {
  const ref = referenceFor(m);
  if (ref) return ref.point ? `${ref.name} 参考点距地球` : '位置示意';
  return '距地球';
}

function probeRow(m) {
  const img = images[m.id];
  const thumb = img ? `<img data-src="./${esc(img.thumb)}" loading="lazy" decoding="async" fetchpriority="low"
    width="56" height="56" alt=""/>` : '';
  return `<li data-id="${m.id}" class="probe-row ${m.id === state.selected ? 'sel' : ''}" role="button"
      aria-pressed="${m.id === state.selected}" tabindex="0" title="${esc(m.name_en)} · ${esc(m.target_zh)}">
    <span class="thumb"><svg aria-hidden="true"><use href="#sat"/></svg>${thumb}</span>
    <span class="row-copy">
      <span class="nm">${esc(m.name_zh)}</span>
      <span class="meta">${esc(m.agency.join(' / '))} · ${esc(m.agency.includes('CAS') ? m.target_zh : m.group)}</span>
      <span class="badges">${statusBadges(m)}</span>
    </span>
    <span class="dist" title="${distanceLabel(m)}">${earthDistance(m)}</span>
    <svg class="row-next" aria-hidden="true"><use href="#down"/></svg>
  </li>`;
}

function probeGroups(list) {
  const groups = GROUP_ORDER.map(name => [name, list.filter(m => m.group === name)
    .sort((a, b) => a.position.dist_earth_km - b.position.dist_earth_km)]);
  return groups.map(([name, rows]) => rows.length
    ? `<li class="group-h">${esc(name)} <span>${rows.length}</span></li>` + rows.map(probeRow).join('')
    : '').join('');
}

// 保留两个标签页的搜索条件。总量始终留在星图底栏，筛选计数只显示在列表内。
function renderList() {
  const { direct, related, bodies } = searchAtlas(data.missions, [...bodyById.values()], state);
  const bodiesTab = state.tab === 'bodies';
  $('#listPanel').classList.toggle('tab-bodies', bodiesTab);
  document.querySelectorAll('.list-tabs button').forEach((b) => { const on = b.dataset.tab === state.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('#listTitle').textContent = bodiesTab ? '天体资料' : '探测器列表';
  $('.sheet-title use').setAttribute('href', bodiesTab ? '#path' : '#sat');
  const filtered = !!(state.q || state.group || state.agency || state.status);
  $('#mobileListBtn').classList.toggle('filtered', filtered);
  $('#mobileBodiesBtn').classList.toggle('filtered', !!state.q);
  $('#clearFilters').hidden = !filtered;
  $('#search').placeholder = filtered ? '搜索任务或天体' : '搜索任务、机构或天体';
  syncListButtons();
  const n = bodiesTab ? bodies.length : direct.length + related.length;
  const total = bodiesTab ? bodyById.size : data.missions.length;
  $('#count').textContent = n === total ? n : `${n} / ${total}`;
  const matches = () => probeGroups(direct) + (related.length
    ? `<li class="group-h related">相关任务 <span>${related.length}</span></li>` +
      related.sort((a, b) => a.position.dist_earth_km - b.position.dist_earth_km).map(probeRow).join('')
    : '');
  let html = '';
  if (bodiesTab) {
    for (const [g, test] of BODY_GROUPS) {
      const items = bodies.filter((b) => test(b.type));
      if (!items.length) continue;
      html += `<li class="group-h">${g} <span>${items.length}</span></li>` + items.map(bodyRow).join('');
    }
    if (state.q) html += matches();
  } else {
    html = matches();
    if (state.q && bodies.length) html += `<li class="group-h">天体资料 <span>${bodies.length}</span></li>` + bodies.map(bodyRow).join('');
  }
  $('#probeList').innerHTML = html || '<li class="empty">没有匹配的探测器或天体</li>';
  $('#probeList').scrollTop = 0;
  observeThumbnails();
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
  if (kg == null) return `<div class="v">${esc(m.launch_mass_status_zh ?? '未公开')}</div>${note ? `<div class="u">${esc(note)}</div>` : ''}`;
  const sub = [kg >= 1000 ? `${Math.round(kg).toLocaleString('en-US')} kg` : '', note ?? ''].filter(Boolean).join(' · ');
  return `<div class="v mono">${fmtMass(kg)}</div>${sub ? `<div class="u">${esc(sub)}</div>` : ''}`;
}

function renderDetail(m) {
  const p = m.position, img = images[m.id];
  const hero = img
    ? `<span class="photo-preview" aria-hidden="true" style="background-image:url('./${esc(img.thumb)}')"></span>
       <img class="${img.model ? 'model' : ''}" src="./${esc(img.md)}" loading="${$('#detail').classList.contains('peek') ? 'lazy' : 'eager'}" decoding="async" fetchpriority="high" alt="${esc(img.caption || m.name_zh)}"/>`
    : placeholderSVG(m);
  const today = data.asOf;
  const tl = (m.timeline ?? []).map((e) => `<li class="${e.date > today ? 'future' : ''}"><time>${esc(e.date)}${e.date > today ? ' · 计划' : ''}</time>${esc(e.zh)}</li>`).join('');
  const est = p.method !== 'horizons';
  const reference = referenceFor(m);
  const posSrc = esc(positionSource(m));
  const light = missionLight(m);
  // 与本条时间线使用同一时区。原始 launch_date 还供轨迹同步脚本使用。
  const first = m.timeline?.[0];
  const localLaunch = isChinese(m) && first?.zh.includes('发射') && first.date;
  const statusNote = m.status_note_zh ? `<div class="note" style="margin-top:10px">状态说明：${esc(m.status_note_zh)}</div>` : '';
  $('#detailBody').innerHTML = `
    <div class="hero${img?.caption ? ' mission-photo' : ''}" data-photo="${esc(m.id)}"><div class="d-grip" aria-hidden="true"><span></span></div>${hero}</div>
    <div class="d-head">
      <h2>${esc(m.name_zh)}</h2>
      <div class="en">${esc(m.name_en)}</div>
      ${img?.caption ? `<p class="caption">${esc(img.caption)}</p>` : ''}
      ${img?.caption ? `<div class="credit photo-credit">
        <a href="${esc(img.source)}" target="_blank" rel="noopener" title="查看图片出处">${esc(img.credit)}</a>
        ${img.licenseUrl ? `<a href="${esc(img.licenseUrl)}" target="_blank" rel="noopener">${esc(img.license)}</a>` : ''}
      </div>` : ''}
      <div class="badges">${statusBadges(m)} ${m.agency.map((a) => `<span class="badge agency">${esc(AGENCIES[a]?.zh ?? a)}</span>`).join(' ')}</div>
    </div>
    <div class="d-sec">
      ${reference ? `<h3>${reference.name} · 位置示意</h3>
        <div class="note est">${esc(p.note_zh)}</div>${statusNote}` : `
      <h3>${est ? '距离估算' : '位置与距离'} <small>${esc(data.asOf)} UTC</small></h3>
      <div class="big-stats">
        <div class="stat"><div class="k">距地球</div><div class="v">${earthDistance(m)}</div>${est ? '' : `<div class="u">${fmtDistSub(p.dist_earth_km)}</div>`}</div>
        <div class="stat"><div class="k">距太阳</div><div class="v">${missionDistance(m, p.dist_sun_km)}</div>${est ? '' : `<div class="u">${fmtDistSub(p.dist_sun_km)}</div>`}</div>
        ${light ? `<div class="stat"><div class="k">单程光行时</div><div class="v">${light}</div>${est ? '' : '<div class="u">信号到达地球</div>'}</div>` : ''}
      </div>
      ${p.altitude_km != null && m.system === 'moon' ? `<div class="stat wide" style="margin-bottom:8px"><div class="k">距月面高度${est ? '（估算）' : ''}</div><div class="v mono">${est ? (p.altitude_km === 0 ? '月面' : missionDistance(m, p.altitude_km)) : p.altitude_km.toLocaleString('en-US') + ' km'}</div></div>` : ''}
      ${est ? `<div class="note est"><b>${posSrc}</b><br>${esc(p.note_zh ?? '')}</div>` : `<div class="u" style="font-size:12px;color:var(--dim)">位置来源：${posSrc}<br>星历时刻：${esc(p.epoch ?? '')} TDB</div>`}`}
    </div>
    <div class="d-sec">
      <h3>任务概况 <small>状态核对 ${esc(data.rosterReviewedAt)}</small></h3>
      <div class="stats">
        <div class="stat"><div class="k">机构</div><div class="v">${esc(m.agency_full_zh ?? m.agency.join(' / '))}</div></div>
        <div class="stat launch"><div class="k">发射日期</div><div class="v mono">${esc(localLaunch || m.launch_date)}</div><div class="u">${localLaunch ? '北京时间' : 'UTC'}</div></div>
        <div class="stat"><div class="k">发射质量</div>${massStat(m)}</div>
        <div class="stat wide"><div class="k">目标</div><div class="v">${esc(m.target_zh)}</div>${targetLinks(m)}</div>
        <div class="stat wide"><div class="k">位置来源</div><div class="v">${posSrc}</div></div>
        <div class="stat wide"><div class="k">${reference && m.status === 'uncertain' ? '最后已知任务' : '当前阶段'}</div><div class="v">${esc(m.phase_zh)}</div></div>
      </div>
      ${reference ? '' : statusNote}
    </div>
    <div class="d-sec"><h3>任务简介</h3><p>${esc(m.description_zh)}</p></div>
    <div class="d-sec"><h3>轨道与轨迹</h3><p>${esc(m.orbit_zh)}</p></div>
    <div class="d-sec"><h3>主要载荷</h3><div class="inst">${(m.instruments ?? []).map((i) => `<span>${esc(i)}</span>`).join('')}</div></div>
    <div class="d-sec"><h3>任务时间线 <small>${isChinese(m) ? '日期为北京时间' : '日期为 UTC'}</small></h3><ul class="timeline">${tl}</ul></div>
    <div class="d-sec sources"><h3>资料来源</h3>
      ${(m.sources ?? []).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">↗ ${esc(s.title)}</a>`).join('')}
      ${p.method === 'horizons' ? `<a href="https://ssd.jpl.nasa.gov/horizons/app.html#/" target="_blank" rel="noopener">↗ JPL Horizons（目标 ID ${esc(p.horizons_id)}）</a>` : ''}
      ${img?.licenseUrl ? '<div class="photo-note">图片经缩放和 WebP 转码，显示时按版面裁切，沿用原许可。</div>'
        : img?.caption ? `<div class="photo-note">图片经裁切、缩放或 WebP 转码。图源见上方署名，${esc(img.license)}。</div>`
        : img ? `<div class="credit">${esc(img.credit)} · <a href="${esc(img.source)}" target="_blank" rel="noopener">图片出处</a> · ${esc(img.license)}</div>` : ''}
    </div>`;
  $('#detailBody').scrollTop = 0;
}

// ---------- body info cards (天体资料卡) ----------
const targetsOf = (m) => [m.target_body ?? []].flat();
const probesAt = (bodyId) => data.missions.filter((m) => targetsOf(m).includes(bodyId));
// Where the map should fly for a card that has no marker of its own.
const FOCUS = { phobos: 'mars', europa: 'jupiter', ganymede: 'jupiter', callisto: 'jupiter', titan: 'saturn', eml2: 'moon', kuiper: 'arrokoth', heliosphere: 'voyager-1' };
const KIND_ZH = { none: '无大气', exosphere: '外逸层（近乎真空）', thin: '稀薄大气', thick: '浓密大气', giant: '无固体表面', star: '恒星大气' };
const CLASS_ZH = { 'Apollo': '阿波罗型近地小行星', 'Aten': '阿登型近地小行星', 'Main-belt Asteroid': '主带小行星', 'TransNeptunian Object': '海王星外天体', 'Jupiter Trojan': '木星特洛伊小行星' };

function orb(b, size = '') {
  const tex = b.swatch ? `background-image:url(${esc(size === 'big' ? textureUrl(b.swatch, false) : textureUrl(b.swatch))});` : '';
  const tint = b.tint ? `--tint:${esc(b.tint)};` : '';
  return `<span class="orb ${size} ${b.type === 'region' ? 'region' : ''} ${b.swatch ? 'tex' : ''} ${b.swatch && b.tint ? 'tinted' : ''} t-${b.type}" style="${tex}${tint}" aria-hidden="true"></span>`;
}

const round = (v, d) => (+v.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d });
function fmtPeriod(d) { return d >= 1000 ? [`${round(d / 365.25, 2)} 年`, `${round(d, 0)} 天`] : [`${round(d, 1)} 天`, `${round(d / 365.25, 2)} 年`]; }
function fmtSize(km) { return km >= 1 ? `${round(km, km >= 100 ? 0 : 1)} km` : `约 ${round(km * 1000, 0)} m`; }
function fmtRot(h) { return h >= 1 ? [`${round(h, 2)} 小时`, h >= 48 ? `约 ${round(h / 24, 1)} 天` : ''] : [`${round(h * 60, 1)} 分钟`, `${round(h * 3600, 0)} 秒`]; }
function jdToDate(jd) { return new Date((jd - 2440587.5) * 864e5).toISOString().slice(0, 10); }

// Stats built from the JPL SBDB values sync.mjs merged in (or the card's fallback values).
function sbdbStats(b) {
  const s = b.sbdb; if (!s) return { key: [], more: [] };
  const v = s.values, auto = new Set(s.auto), hasHandSize = (b.stats ?? []).some((x) => /直径|尺寸/.test(x.k));
  const st = (k, val, u, f) => ({ k, v: val, u, src: 'sbdb', auto: auto.has(f) });
  const key = [], more = [];
  if (v.diameter_km != null && !hasHandSize) key.push(st('直径', fmtSize(v.diameter_km), '等效直径', 'diameter'));
  if (v.rot_h != null) { const [a, u] = fmtRot(v.rot_h); const n = b.sbdb_notes?.rot; key.push(st('自转周期', a, [u, n].filter(Boolean).join('；'), 'rot')); }
  if (v.per_d != null) { const [a, u] = fmtPeriod(v.per_d); key.push(st('公转周期', a, u, 'per')); }
  if (v.i != null) key.push(st('轨道倾角（对黄道）', `${round(v.i, 2)}°`, '', 'i'));
  if (v.neo != null) key.push(st('近地 / 潜在威胁', `${v.neo ? '是' : '否'} / ${v.pha ? '是' : '否'}`, v.pha ? '潜在威胁小行星（PHA）' : v.neo ? '近地天体（NEO）' : '', 'pha'));
  if (v.a != null) more.push(st('轨道半长轴', `${round(v.a, 3)} AU`, '', 'a'));
  if (v.e != null) more.push(st('轨道偏心率', round(v.e, 3), '', 'e'));
  if (v.class) more.push({ k: '轨道类型', v: CLASS_ZH[v.class] ?? v.class, src: 'sbdb' });
  if (v.epoch_jd) more.push({ k: '轨道根数历元', v: jdToDate(v.epoch_jd), src: 'sbdb' });
  return { key, more };
}

// `src` is one source id or an array of them; each becomes a [n] link to the card's source list.
function srcRef(b, x) {
  return [x?.src ?? []].flat().map((id) => {
    const i = (b.sources ?? []).findIndex((s) => s.id === id);
    return i < 0 ? '' : `<sup><a href="#src-${esc(b.id)}-${i + 1}" data-src="${i + 1}" title="${esc(b.sources[i].title)}">[${i + 1}]</a></sup>`;
  }).join('');
}
// Wrap between measurements (e.g. hours and minutes), never inside one.
// Leave dates, prose, precision and original whitespace intact.
function measurement(value) {
  return esc(value).replace(/(约 )?([+−-]?\d[\d,.]*(?:[–~]\d[\d,.]*)?)( (?:万 )?(?:小时|分钟|年|天|分|秒|倍|万公里|km|m\/s²|m|AU|g|K|°C|hPa|bar))(?=$|[\s，；（。])/gu,
    (_, approx, number, unit) => `<span class="quantity">${approx ? `<span class="unit">${approx}</span>` : ''}${number}<span class="unit">${unit}</span></span>`);
}

// Keep the citation with the last word or short parenthesis of its label.
function statLabel(b, x) {
  const refs = srcRef(b, x);
  if (!refs) return esc(x.k);
  const tail = x.k.match(/（[^（）]{1,7}）$|\S{1,2}）?$/u)?.[0];
  if (!tail) return esc(x.k) + refs;
  return `${esc(x.k.slice(0, -tail.length))}<span class="cited">${esc(tail)}${refs}</span>`;
}

function statHTML(b, x) {
  const tag = x.auto ? `<span class="tag" title="由 JPL SBDB 自动更新${b.sbdb?.fetchedAt ? '（' + esc(b.sbdb.fetchedAt.slice(0, 10)) + '）' : ''}">SBDB</span>` : '';
  return `<div class="stat${String(x.v).length > 14 ? ' wide' : ''}"><div class="k">${statLabel(b, x)}${tag}</div><div class="v">${measurement(x.v)}</div>${x.u ? `<div class="u">${measurement(x.u)}</div>` : ''}</div>`;
}
const kvHTML = (b, x) => `<div class="kv"><span>${statLabel(b, x)}${x.auto ? '<span class="tag">SBDB</span>' : ''}</span><b>${esc(x.v)}</b></div>`;

function moonLink(b) {
  const [, name, alias] = /^(.+)（(.+)）$/.exec(b.name_zh) ?? [null, b.name_zh];
  return `<button data-body="${esc(b.id)}" aria-label="${esc(b.name_zh)}">${orb(b, 'mini')}<span>${esc(name)}${alias ? `<small>${esc(alias)}</small>` : ''}</span></button>`;
}

function renderBody(b) {
  const auto = sbdbStats(b);
  const stats = [...(b.stats ?? []), ...auto.key];
  // Pair the two periods, then radius and inclination, when all four are present.
  const pairs = ['公转周期', '自转周期', '赤道半径', '轨道倾角'].map((key) => stats.find((x) => x.k.startsWith(key)));
  const ordered = pairs.every(Boolean) ? [...pairs, ...stats.filter((x) => !pairs.includes(x))] : stats;
  const more = [...(b.more ?? []), ...auto.more];
  const probes = probesAt(b.id).sort((x, y) => (targetsOf(x)[0] === b.id ? 0 : 1) - (targetsOf(y)[0] === b.id ? 0 : 1) || x.position.dist_earth_km - y.position.dist_earth_km);
  const env = (b.environment ?? []).map((e) => `<li>${esc(e.zh)}${srcRef(b, e)}</li>`).join('');
  const today = data.asOf;
  const parent = b.parent && bodyById.get(b.parent);
  const isRegion = b.type === 'region';
  const moonCards = (b.moon_cards ?? []).map((id) => bodyById.get(id)).filter(Boolean);
  // Past and planned visits (sourced); shown instead of an empty probe list.
  const history = (b.history ?? []).map((e) => `<li class="${e.date > today ? 'future' : ''}"><time>${esc(e.date)}${e.date > today ? ' · 计划' : ''}</time>${esc(e.zh)}${srcRef(b, e)}</li>`).join('');
  $('#detail').setAttribute('aria-label', '天体资料卡');
  $('#detailBody').innerHTML = `
    <div class="hero body-hero">
      <div class="d-grip" aria-hidden="true"></div>
      ${orb(b, 'big')}
      <div class="body-title">
        <div class="en" lang="en">${esc(b.name_en)}</div>
        <h2>${esc(b.name_zh)}</h2>
        <div class="b-body">${esc(b.type_zh)}</div>
        ${parent ? `<button class="badge agency link-badge" data-body="${esc(parent.id)}">绕 ${esc(parent.name_zh)} 运行 ›</button>` : ''}
        ${b.sbdb?.values?.pha && !b.type_zh.includes('潜在威胁') ? ' <span class="badge b-uncertain">潜在威胁</span>' : ''}
      </div>
    </div>
    ${isRegion ? `<div class="d-sec"><h3>这是哪里</h3><p>${esc(b.what_zh ?? '')}</p></div>` : ''}
    <div class="d-sec">
      <h3>${isRegion ? '位置与轨道' : '主要参数'} <small>${b.sbdb?.method === 'sbdb' ? 'SBDB ' + esc((b.sbdb.fetchedAt ?? '').slice(0, 10)) : ''}</small></h3>
      <div class="stats">${ordered.map((x) => statHTML(b, x)).join('')}</div>
      ${b.targets ? `<div class="kvs targets">${b.targets.map((t) => {
        const d = t.sbdbData?.values?.diameter_km;
        return `<div class="kv"><span>${esc(t.name_zh)}<small>${esc(t.name_en)}${t.size_zh ? ' · ' + esc(t.size_zh) : d ? ' · 约 ' + round(d, 0) + ' km' : ''}</small></span><b class="${t.date > today ? 'future' : ''}">${esc(t.date)}${t.date > today ? ' · 计划' : ''}</b></div>`;
      }).join('')}</div>` : ''}
      ${b.note_zh ? `<div class="note" style="margin-top:12px">${esc(b.note_zh)}</div>` : ''}
    </div>
    ${moonCards.length ? `<div class="d-sec moon-cards"><h3>卫星资料 <small>${moonCards.length} 张资料卡</small></h3><div class="link-row">${moonCards.map(moonLink).join('')}</div></div>` : ''}
    ${b.atmosphere ? `<div class="d-sec"><h3>大气 <small>${esc(KIND_ZH[b.atmosphere.kind] ?? '')}</small></h3><p>${esc(b.atmosphere.zh)}${srcRef(b, b.atmosphere)}</p></div>` : ''}
    ${isRegion && b.why_zh ? `<div class="d-sec"><h3>为什么去这里</h3><p>${esc(b.why_zh)}</p></div>` : ''}
    ${env ? `<div class="d-sec"><h3>环境特点</h3><ul class="env">${env}</ul></div>` : ''}
    ${(b.sections ?? []).map((sec) => `<div class="d-sec"><h3>${esc(sec.h)}</h3><div class="kvs orbits">${sec.items.map((it) => `<div class="orbit-item"><b>${esc(it.k)}</b>${srcRef(b, it)}<p>${esc(it.zh)}</p>${it.body && bodyById.has(it.body) ? `<button class="link-btn" data-body="${esc(it.body)}">${esc(bodyById.get(it.body).name_zh)} 资料卡 ›</button>` : ''}</div>`).join('')}</div></div>`).join('')}
    ${more.length ? `<div class="d-sec"><details class="more"><summary>更多参数 <span>${more.length}</span></summary><div class="kvs">${more.map((x) => kvHTML(b, x)).join('')}</div></details></div>` : ''}
    ${history ? `<div class="d-sec"><h3>探测历史</h3><ul class="timeline">${history}</ul></div>` : ''}
    ${!probes.length && history ? '' : `<div class="d-sec"><h3>相关探测器（含已飞掠及计划到访） <small>${probes.length}</small></h3>
      ${probes.length ? `<ul class="plist">${probes.map((m) => `<li><button data-probe="${esc(m.id)}"><span class="nm">${esc(m.name_zh)}</span><span class="meta">${esc(m.agency.join(' / '))} · ${esc(m.target_zh)}</span><span class="badges">${statusBadges(m)}</span></button></li>`).join('')}</ul>`
        : `<p class="dim">${b.id === 'earth' ? '本站只收录深空与月球探测器；绕地卫星不在其列。地球附近的日地 L1、L2 点见对应资料卡。' : '本站目前没有收录在这里工作的探测器。'}</p>${b.id === 'earth' ? `<div class="link-row"><button class="link-btn" data-body="sel1">日地 L1 点 ›</button><button class="link-btn" data-body="sel2">日地 L2 点 ›</button></div>` : ''}`}
    </div>`}
    <div class="d-sec sources"><h3>资料来源</h3>
      <ol class="srcs">${(b.sources ?? []).map((s, i) => `<li id="src-${esc(b.id)}-${i + 1}"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join('')}</ol>
      ${b.sbdb ? `<div class="credit">标 SBDB 的数值由同步脚本从 JPL 小天体数据库自动获取${b.sbdb.fetchedAt ? `（${esc(b.sbdb.fetchedAt.slice(0, 10))}）` : '（当前为离线备用值）'}；其余为人工录入，资料核对于 ${esc(data.bodyInfo.reviewedAt ?? '')}。</div>` : `<div class="credit">数值为人工录入，每项右上角的编号对应上面的来源；资料核对于 ${esc(data.bodyInfo.reviewedAt ?? '')}。</div>`}
    </div>`;
  $('#detailBody').scrollTop = 0;
}

// Probe detail: 目标 links to the body card(s) with a one-line summary.
function targetLinks(m) {
  const bs = targetsOf(m).map((t) => bodyById.get(t)).filter(Boolean);
  if (!bs.length) return '';
  const main = bs[0];
  return `<div class="tlinks">${bs.map((b) => `<button class="link-btn" data-body="${esc(b.id)}">${orb(b, 'mini')}${esc(b.name_zh)} 资料卡 ›</button>`).join('')}</div>
    <div class="u tsum">${esc(main.name_zh)} · ${esc(main.summary_zh ?? '')}</div>`;
}

// After a cluster chip zooms in, offer that body's card in a thumb-friendly pill.
let pillTimer;
function showBodyPill(k) {
  if ($('#detail').classList.contains('peek') && state.selected) closeDetail();
  $('#reopenProbe').hidden = true;
  const b = bodyById.get(k), el = $('#bodyPill');
  // Second tap on the same chip opens the card directly.
  if (b && !el.hidden && el.dataset.body === k) { select('body:' + k); return; }
  clearTimeout(pillTimer);
  toggleMore(false);
  if (!b) { el.hidden = true; return; }
  el.dataset.body = k;
  el.innerHTML = `${orb(b, 'mini')}<span>${esc(b.name_zh)} 资料卡</span><svg><use href="#down"/></svg>`;
  el.hidden = false;
  pillTimer = setTimeout(() => { el.hidden = true; scene.labelsDue = 0; }, 9000);
}

function renderSummary(m) {
  const light = missionLight(m);
  // The pseudo-element's CSS lives in assets/, so resolve its URL relative to the page.
  const thumb = images[m.id] && new URL(images[m.id].thumb, document.baseURI).href;
  $('#probeSummary').innerHTML = `
    <div class="summary-head">
      <span class="thumb" aria-hidden="true" style="--photo:${thumb ? `url('${esc(thumb)}')` : 'none'}"><svg><use href="#sat"/></svg></span>
      <div class="summary-title" role="heading" aria-level="2">${esc(m.name_zh)}</div>
      <div class="badges">${statusBadges(m)}<span class="badge agency">${esc(m.agency.join(' / '))}</span></div>
    </div>
    <div class="summary-phase">${esc(m.phase_zh)}</div>
    <div class="summary-data">
      <div>${esc(distanceLabel(m))}<b>${esc(earthDistance(m))}</b></div>
      ${light ? `<div>单程光行时<b>${esc(light)}</b></div>` : ''}
    </div>`;
}

// Expanding changes the current card, while opening a related card adds a Back step.
function setDetailMode(compact = new URLSearchParams(location.hash.slice(1)).get('peek') === '1') {
  const panel = $('#detail'), toggle = $('#toggleDetail');
  const probe = byId.has(state.selected), peek = !!(probe && compact && isMobile());
  panel.classList.toggle('probe', probe);
  panel.classList.toggle('peek', peek);
  toggle.setAttribute('aria-expanded', !peek);
  toggle.querySelector('span').textContent = peek ? '展开详情' : '收起';
  $('#backDetail').hidden = !(history.state?.parent || (isMobile() && history.state?.list));
  syncPanels();
  updateInsets();
}

function toggleDetail() {
  const peek = !$('#detail').classList.contains('peek');
  const scroll = peek ? $('#detailBody').scrollTop : history.state?.scroll || 0;
  history.replaceState({ ...history.state, peek, scroll }, '');
  toggleMore(false);
  setDetailMode(peek);
  if (!peek) $('#detailBody').scrollTop = scroll;
  if ($('#detailBody').contains(document.activeElement)) $('#toggleDetail').focus({ preventScroll: true });
}

// Close goes straight to the map. A downward dismissal keeps a tappable selection.
let returningToMap;
function closeDetail(keep = false, after) {
  const steps = (history.state?.depth || 0) + Number(!!history.state?.list);
  hideDetail(keep);
  const finish = () => {
    history.replaceState(null, '', `#view=${scene.view}`);
    after?.();
  };
  if (!steps) return finish();
  returningToMap = finish;
  history.go(-steps);
}

function markSelection(id) {
  state.selected = id;
  document.querySelectorAll('#probeList li[data-id]').forEach((li) => {
    li.classList.toggle('sel', li.dataset.id === id);
    li.setAttribute('aria-pressed', li.dataset.id === id);
  });
}

function hideDetail(keep = false) {
  const panel = $('#detail'), pill = $('#reopenProbe');
  const m = keep && byId.get(state.selected);
  markSelection(null);
  panel.inert = true;
  panel.classList.remove('open');
  panel.setAttribute('aria-hidden', 'true');
  pill.hidden = !m;
  if (m) {
    pill.dataset.probe = m.id;
    pill.querySelector('span').textContent = m.name_zh;
  } else scene.select(null);
  syncPanels(true);
  updateInsets();
}

function select(id, fromHistory = false, cross = false) {
  const isBody = typeof id === 'string' && id.startsWith('body:');
  const b = isBody ? bodyById.get(id.slice(5)) : null;
  const m = isBody ? null : byId.get(id);
  const wasOpen = !!state.selected;
  if (!m && !b) {
    if (wasOpen && !fromHistory) closeDetail();
    else if (wasOpen || scene.selected) hideDetail();
    return;
  }
  $('#reopenProbe').hidden = true;
  $('#bodyPill').hidden = true;
  if (!fromHistory) {
    const prev = history.state, list = $('#listPanel').classList.contains('open') && isMobile();
    // A → B → A via a related link is the same trip as A → B → Back.
    if (cross && prev?.parent === id) return history.back();
    const replace = wasOpen && !cross;
    if (list) history.replaceState({ ...prev, row: id, scroll: $('#probeList').scrollTop }, '');
    if (cross) history.replaceState({ ...prev, scroll: $('#detailBody').scrollTop, more: !!$('#detailBody details[open]') }, '');
    const entry = {
      detail: true, peek: !!m && isMobile() && !cross, list: list || !!prev?.list,
      depth: (prev?.depth || 0) + (replace ? 0 : 1), parent: cross ? state.selected : prev?.parent,
    };
    history[replace ? 'replaceState' : 'pushState'](entry, '', b ? `#body=${b.id}` : `#probe=${id}`);
  }
  markSelection(id);
  $('#detail').inert = false;
  scene.setHover(null);
  if (m) renderSummary(m);
  setDetailMode(history.state?.peek);
  renderSelected();
  if (fromHistory) {
    if (history.state?.more) $('#detailBody details')?.setAttribute('open', '');
    $('#detailBody').scrollTop = history.state?.scroll || 0;
  }
  $('#detail').classList.add('open');
  $('#detail').setAttribute('aria-hidden', 'false');
  showSheet(false, true);
  syncPanels($('#loader').classList.contains('gone'));
  toggleMore(false);
  if (b) {
    scene.select(null);
    if (!scene.focusBody(b.id) && FOCUS[b.id]) {
      if (byId.has(FOCUS[b.id])) { scene.select(FOCUS[b.id]); scene.select(null); } // fly there without marking the probe
      else scene.focusBody(FOCUS[b.id]);
    }
  } else scene.select(id);
  updateInsets();
  if (!isMobile()) $('#probeList .sel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// Measure layout coordinates, unaffected by the panel's slide-in transform.
function updateInsets() {
  if (!scene) return;
  if (isMobile()) {
    const panel = $('#detail.open.peek');
    if (panel) scene.setInsets(0, 0, $('.topbar').offsetHeight, innerHeight - panel.offsetTop);
    else scene.setInsets(0, 0);
    return;
  }
  const right = $('#detail').classList.contains('open') ? $('#detail').offsetWidth + 40 : 0;
  scene.setInsets($('#listPanel').offsetWidth + 40, right);
  $('.map-ui').style.setProperty('--right', right + 'px');
}

function syncListButtons() {
  const open = $('#listPanel').classList.contains('open');
  document.querySelectorAll('[data-list]').forEach((btn) => btn.setAttribute('aria-expanded', open && btn.dataset.list === state.tab));
}

// Keep keyboard and screen reader navigation in the active phone panel. A desktop
// sidebar stays interactive, including after a resize across the phone breakpoint.
function syncPanels(moveFocus = false) {
  const list = $('#listPanel'), detail = $('#detail.open');
  const sheet = list.classList.contains('open');
  list.inert = isMobile() && (!sheet || !!detail);
  const modal = isMobile() && (sheet || !!$('#detail.open:not(.peek)'));
  for (const el of document.querySelectorAll('.mbar,.topbar,.map-ui,#labels,#stage,.body-pill')) {
    el.inert = modal;
  }
  syncListButtons();
  if (moveFocus && isMobile()) {
    const target = detail ? $('#detail.peek') ? $('#toggleDetail') : $('#closeDetail')
      : sheet ? $('#probeList .sel') || $('.list-tabs .on') : $(`[data-list="${state.tab}"]`);
    target?.focus({ preventScroll: true });
  }
}

// Phone: probe list as a bottom sheet with its own history entry (back button closes it).
function showSheet(open, fromHistory = false) {
  const p = $('#listPanel');
  if (p.classList.contains('open') === open) return;
  if (open && state.selected && !fromHistory) return closeDetail(false, () => showSheet(true));
  if (!open && !fromHistory && history.state?.sheet) { history.back(); return; } // popstate closes it
  p.classList.toggle('open', open);
  $('#scrim').classList.toggle('show', open);
  syncPanels(!state.selected);
  observeThumbnails();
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
  if (scene) scene.labelsDue = 0;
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

// Leave upward swipes on a photo to the native scroller. Only a fresh pull
// starting at the top of a card can move the sheet itself.
function bindDetailGestures() {
  const panel = $('#detail'), body = $('#detailBody');
  let start, dy;
  function reset() {
    start = null;
    dy = 0;
    panel.style.transition = panel.style.transform = '';
  }
  panel.addEventListener('touchstart', e => {
    reset();
    if (!isMobile() || e.touches.length !== 1 || e.target.closest('.close')) return;
    if (body.contains(e.target) && body.scrollTop > 0) return;
    start = e.touches[0];
  }, { passive: true });
  panel.addEventListener('touchmove', e => {
    if (!start) return;
    const dx = e.touches[0].clientX - start.clientX, y = e.touches[0].clientY - start.clientY;
    if (!dy && Math.max(Math.abs(dx), Math.abs(y)) < 5) return;
    if (!dy && (Math.abs(dx) > Math.abs(y) || (y < 0 && !panel.classList.contains('peek')))) return reset();
    if (!e.cancelable) return reset();
    e.preventDefault();
    dy = panel.classList.contains('peek') ? y : Math.max(0, y);
    panel.style.transition = 'none';
    panel.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  panel.addEventListener('touchcancel', reset);
  panel.addEventListener('touchend', () => {
    if (!start) return;
    const pull = dy;
    reset();
    if (Math.abs(pull) < 56) return;
    if (!panel.classList.contains('probe')) closeDetail();
    else if (pull > 0 && panel.classList.contains('peek')) closeDetail(true);
    else toggleDetail();
  });
}

function setView(v, fromSelect = false) {
  toggleMore(false);
  $('#bodyPill').hidden = true;
  document.querySelectorAll('.view-switch button').forEach((b) => {
    b.classList.toggle('on', b.dataset.view === v);
    b.setAttribute('aria-pressed', b.dataset.view === v);
  });
  if (scene.view !== v || !fromSelect) scene.setView(v, !fromSelect);
  $('#scaleNote').textContent = v === 'solar'
    ? '日心黄道视图。距离按 √r 压缩，天体按示意大小显示。行星附近的探测器沿圆环展开，密集标记略作偏移。有资料卡的卫星（火卫一、木卫二至四、土卫六）在放大到母星附近时出现，方向真实、距离为示意。小行星带为示意。'
    : '地心视图（黄道坐标）· 方向真实，距离按 √r 压缩 · L1/L2 轨迹为日地旋转坐标系 · 环月探测器放大展开显示';
  if (!fromSelect && !state.selected) history.replaceState(history.state, '', `#view=${v}`);
}

function showTooltip(id, px) {
  const tt = $('#tooltip');
  const b = typeof id === 'string' && id.startsWith('body:') && bodyById.get(id.slice(5));
  if (b && px && !isMobile()) {
    tt.innerHTML = `<b>${esc(b.name_zh)}</b> <span style="color:var(--dim)">${esc(b.name_en)}</span><div class="t2">${esc(b.summary_zh ?? '')}</div><div class="t2">点击查看天体资料卡 · ${probesAt(b.id).length} 个探测器</div>`;
    tt.style.left = Math.min(px[0] + 16, innerWidth - 280) + 'px';
    tt.style.top = Math.min(px[1] + 14, innerHeight - tt.offsetHeight - 12) + 'px';
    tt.style.opacity = 1;
    return;
  }
  const m = id && byId.get(id);
  if (!m || !px || isMobile()) { tt.style.opacity = 0; return; }
  tt.innerHTML = `<b>${esc(m.name_zh)}</b> <span style="color:var(--dim)">${esc(m.name_en)}</span><div class="t2">${esc(m.agency.join(' / '))} · ${esc(m.target_zh)} · ${distanceLabel(m)} ${earthDistance(m)}${m.launch_mass_kg != null ? ` · 发射质量 ${fmtMass(m.launch_mass_kg)}` : ''}</div><div class="t2">${esc(m.phase_zh)}</div>`;
  tt.style.left = Math.min(px[0] + 16, innerWidth - 280) + 'px';
  tt.style.top = Math.min(px[1] + 14, innerHeight - tt.offsetHeight - 12) + 'px';
  tt.style.opacity = 1;
}

function bindUI() {
  $('#search').addEventListener('input', (e) => { state.q = e.target.value.trim(); renderList(); });
  $('#clearFilters').addEventListener('click', e => {
    Object.assign(state, { q: '', group: null, agency: null, status: null });
    $('#search').value = '';
    resetFilters();
    renderList();
    if (!e.detail) $('#search').focus({ preventScroll: true });
  });
  document.querySelectorAll('.list-tabs button').forEach((b) => b.addEventListener('click', () => { state.tab = b.dataset.tab; renderList(); }));
  $('.list-tabs').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const tab = e.key === 'Home' ? $('[data-tab="probes"]') : e.key === 'End' ? $('[data-tab="bodies"]') : $('.list-tabs button:not(.on)');
    tab.focus();
    tab.click();
  });
  // Thumbnails fade in over the satellite glyph once decoded; a broken one just leaves the glyph.
  $('#probeList').addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('ok'); }, true);
  $('#probeList').addEventListener('error', (e) => { if (e.target.tagName === 'IMG') {
    console.warn('缩略图载入失败', e.target.src);
    e.target.remove();
  } }, true);
  $('#probeList').addEventListener('click', (e) => { const li = e.target.closest('li[data-id]'); if (li) select(li.dataset.id); });
  $('#probeList').addEventListener('mouseover', (e) => { if (isMobile()) return; const li = e.target.closest('li[data-id]'); scene.hovered = li ? li.dataset.id : null; });
  $('#probeList').addEventListener('mouseleave', () => { scene.hovered = null; });
  $('#detailBody').addEventListener('load', async e => {
    if (!e.target.matches('.hero img')) return;
    const img = e.target;
    // 保留预览图直到浏览器真正解码大图，快速切换任务时忽略旧照片。
    try { await img.decode?.(); } catch { if (!img.naturalWidth) return; }
    if (!img.isConnected) return;
    img.closest('.hero').querySelector('.photo-preview')?.remove();
    img.classList.add('ready');
  }, true);
  $('#detailBody').addEventListener('error', e => {
    if (!e.target.matches('.hero img')) return;
    console.warn('任务照片载入失败', e.target.src);
    const retry = document.createElement('button');
    retry.className = 'link-btn image-retry';
    retry.textContent = '照片载入失败，点此重试';
    retry.onclick = () => {
      retry.replaceWith(e.target);
      e.target.src = e.target.src;
    };
    e.target.replaceWith(retry);
  }, true);
  $('#closeDetail').addEventListener('click', () => select(null));
  $('#toggleDetail').addEventListener('click', toggleDetail);
  $('#backDetail').addEventListener('click', () => history.back());
  $('#reopenProbe').addEventListener('click', e => select(e.currentTarget.dataset.probe));
  $('#detailBody').addEventListener('click', (e) => {
    const t = e.target.closest('[data-body],[data-probe],[data-src]');
    if (!t) return;
    e.preventDefault();
    if (t.dataset.body) select('body:' + t.dataset.body, false, true);
    else if (t.dataset.probe) select(t.dataset.probe, false, true);
    else document.getElementById(t.getAttribute('href').slice(1))?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
  $('#bodyPill').addEventListener('click', () => select('body:' + $('#bodyPill').dataset.body));
  document.querySelectorAll('.view-switch button').forEach((b) => b.addEventListener('click', () => { select(null); setView(b.dataset.view); }));
  $('#tTrails').addEventListener('change', (e) => scene.setTrails(e.target.checked));
  $('#tLabels').addEventListener('change', (e) => scene.setLabels(e.target.checked));
  $('#tRotate').addEventListener('change', (e) => scene.setAutoRotate(e.target.checked));
  $('#resetView').addEventListener('click', () => { toggleMore(false); $('#bodyPill').hidden = true; select(null); scene.resetView(); });
  document.querySelectorAll('[data-list]').forEach((btn) => btn.addEventListener('click', () => {
    toggleMore(false);
    if (state.tab !== btn.dataset.list || !$('#probeList').childElementCount) {
      state.tab = btn.dataset.list;
      renderList();
    }
    showSheet(true);
  }));
  $('#closeSheet').addEventListener('click', () => showSheet(false));
  $('#scrim').addEventListener('click', () => showSheet(false));
  $('#mMoreBtn').addEventListener('click', (e) => {
    toggleMore();
    if (!e.detail && $('#options').classList.contains('open')) $('#tTrails').focus();
  });
  $('#mapInfo').addEventListener('click', (e) => {
    toggleInfo();
    if (!e.detail && !$('#mapNote').hidden) $('#mapNote').focus();
  });
  $('#zoomIn').addEventListener('click', () => scene.zoomBy(0.72));
  $('#zoomOut').addEventListener('click', () => scene.zoomBy(1 / 0.72));
  $('#probeList').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.click(); }
  });
  dragToClose($('#listPanel'), (t) => !!t.closest('.sheet-head'), () => showSheet(false));
  bindDetailGestures();
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const popup = $('#options').classList.contains('open') ? $('#mMoreBtn') : !$('#mapNote').hidden ? $('#mapInfo') : null;
    if (popup) { toggleMore(false); popup.focus(); }
    else if ($('#listPanel').classList.contains('open') && isMobile()) showSheet(false);
    else select(null);
  });
  addEventListener('popstate', () => {
    toggleMore(false);
    if (returningToMap) {
      const finish = returningToMap;
      returningToMap = null;
      return finish();
    }
    const h = new URLSearchParams(location.hash.slice(1)), id = h.get('probe'), bid = h.get('body');
    if (id && byId.has(id)) return select(id, true);
    if (bid && bodyById.has(bid)) return select('body:' + bid, true);
    const sheet = !!history.state?.sheet;
    if (state.selected) hideDetail();
    showSheet(sheet, true);
    if (sheet && history.state.row) {
      $('#probeList').scrollTop = history.state.scroll;
      document.querySelector(`#probeList [data-id="${CSS.escape(history.state.row)}"]`)?.focus({ preventScroll: true });
    }
    const v = h.get('view');
    if (v && v !== scene.view) history.replaceState(history.state, '', `#view=${scene.view}`);
  });
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(updateInsets, 100); });
}

function routeFromHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const id = h.get('probe'), bid = h.get('body');
  if (id && byId.has(id)) {
    // Only probe deep links need a row for select() to scroll into view at startup.
    renderList();
    setView(scene.view, true);
    select(id, true);
    return;
  }
  if (bid && bodyById.has(bid)) { setView(scene.view, true); select('body:' + bid, true); return; }
  const view = h.get('view') === 'earth' ? 'earth' : 'solar';
  scene.setView(view, false);
  setView(view, true);
  history.replaceState(history.state, '', `#view=${view}`);
}

let phase = 'ui';
boot().catch(e => {
  console.error(e);
  loader.fail(phase === 'graphics' ? '星图绘制失败，请检查浏览器的图形加速设置' : '星图初始化失败，请重新加载');
});

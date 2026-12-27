import { fmtDist, fmtLight } from './format.js';

// 这些任务只有绘图用的月球附近示意坐标。若取得星历，应直接采用星历。
const lunarSketches = new Set(['dro-b', 'tiandu-1', 'tiandu-2']);

export function referenceFor(m) {
  if (m.position.method !== 'estimated') return null;
  if (m.target_body === 'sel2') return { name: '日地 L2', point: true };
  if (m.target_body === 'eml2') return { name: '地月 L2', point: true };
  if (m.target_body === 'moon' && lunarSketches.has(m.id)) return { name: '月球附近', point: false };
  return null;
}

export function positionSource(m) {
  if (m.position.method === 'horizons') return `JPL Horizons ${m.position.horizons_id}`;
  const ref = referenceFor(m);
  if (ref) return ref.name + (ref.point ? ' 参考点（示意）' : '（示意）');
  if (m.target_body === 'kamooalewa') return '按目标小行星位置估算';
  if (m.target_body === 'mars') return '按火星位置估算';
  if (m.target_body === 'moon') return m.position.altitude_km === 0 ? '按月背位置估算' : '按环月轨道估算';
  return '估算位置';
}

// 保留排序和绘图用的原始值，只在展示时降低精度。
export function missionDistance(m, km) {
  if (!Number.isFinite(km)) return '—';
  if (m.position.method === 'horizons') return fmtDist(km);
  if (km >= 1e8) return `约 ${+(km / 1e8).toPrecision(3)} 亿公里`;
  if (km >= 1e4) {
    const step = km < 1e6 ? 1 : 10;
    return `约 ${Math.round(km / 1e4 / step) * step} 万公里`;
  }
  return `约 ${+km.toPrecision(2)} 公里`;
}

export function earthDistance(m) {
  const ref = referenceFor(m);
  if (ref && !ref.point) return ref.name;
  return missionDistance(m, m.position.dist_earth_km);
}

// 参考点的光行时不能当作探测器的光行时。详情和摘要都必须隐藏这一项。
export function missionLight(m) {
  const s = m.position.light_time_s;
  if (referenceFor(m) || !Number.isFinite(s) || s < 0) return null;
  if (m.position.method === 'horizons') return fmtLight(s);
  return '约 ' + fmtLight(s < 60 ? s : Math.round(s / 10) * 10);
}

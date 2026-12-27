export const AU_KM = 149597870.7;

export const AGENCIES = {
  NASA: { zh: 'NASA 美国', color: '#4da3ff' },
  ESA: { zh: 'ESA 欧空局', color: '#2de0c8' },
  CNSA: { zh: 'CNSA 中国', color: '#ff5a5a' },
  JAXA: { zh: 'JAXA 日本', color: '#ff9f43' },
  ISRO: { zh: 'ISRO 印度', color: '#ff7ad9' },
  KARI: { zh: 'KARI/KASA 韩国', color: '#a98bff' },
  UAESA: { zh: 'MBRSC 阿联酋', color: '#ffd166' },
  NOAA: { zh: 'NOAA 美国', color: '#7bed9f' },
  CAS: { zh: '中国科学院', color: '#ff8a65' },
  Roscosmos: { zh: 'Roscosmos 俄罗斯', color: '#e0e0e0' },
};
export const agencyColor = (a) => AGENCIES[a]?.color ?? '#cfd8e6';

export const STATUS = {
  active: { zh: '运行中', cls: 'b-active' },
  extended: { zh: '扩展任务', cls: 'b-extended' },
  uncertain: { zh: '状态存疑', cls: 'b-uncertain' },
};

export function fmtDist(km) {
  if (km == null) return '—';
  const au = km / AU_KM;
  if (km < 1e6) return `${(km / 1e4).toFixed(1)} 万公里`;
  if (au < 0.1) return `${(km / 1e4).toFixed(0)} 万公里`;
  return `${au < 10 ? au.toFixed(3) : au.toFixed(2)} AU`;
}
export function fmtDistSub(km) {
  if (km == null) return '';
  if (km < 1e8) return `${Math.round(km).toLocaleString('en-US')} km`;
  return `${(km / 1e8).toFixed(2)} 亿公里`;
}
export function fmtLight(s) {
  if (!Number.isFinite(s) || s < 0) return '—';
  // 星历包的分辨率是 0.1 秒。先按展示单位取整，再拆分时、分、秒。
  const tenths = Math.round(s * 10);
  if (tenths < 600) return `${tenths / 10} 秒`;
  const seconds = Math.round(s);
  if (seconds < 3600) {
    const min = Math.floor(seconds / 60), sec = seconds % 60;
    return sec ? `${min} 分 ${sec} 秒` : `${min} 分钟`;
  }
  const minutes = Math.round(s / 60);
  const hours = Math.floor(minutes / 60), min = minutes % 60;
  return min ? `${hours} 小时 ${min} 分` : `${hours} 小时`;
}
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Launch mass: below 1 t in kg ("685 kg"), from 1 t up in tonnes, 2 decimals trimmed ("3.63 吨", "6.5 吨").
export function fmtMass(kg) {
  if (kg == null) return null;
  if (kg < 1000) return `${Math.round(kg).toLocaleString('en-US')} kg`;
  return `${+(kg / 1000).toFixed(2)} 吨`;
}

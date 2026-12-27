import { AGENCIES } from './format.js';

// 补充公开名称中未写出的常用简写。原始名称和天体编号仅用于展示，不改写数据。
const aliases = {
  'tianwen-1': ['TW-1'], 'tianwen-2': ['TW-2'],
  'change-4': ['CE-4'], 'queqiao-1': ['鹊桥一号', '鹊桥1'],
  'voyager-1': ['Voyager I'], 'voyager-2': ['Voyager II'],
};
const digits = '零一二三四五六七八九';
function compact(value) {
  // NFKC 同时兼容全角数字和 2016 HO₃。保留字段边界，避免把不同字段拼成一个名称。
  const text = value.normalize('NFKC').toLowerCase().replace(/[\s'‘’ʻʼ·‐‑‒–—―−-]/g, '');
  if (text.length <= 1) return text;
  return text
    .replace(/([一二三四五六七八九])(?=号|$)/g, digit => digits.indexOf(digit))
    .replace(/([木土火]卫)([一二三四五六七八九])/g, (_, prefix, digit) => prefix + digits.indexOf(digit));
}

function passesFilters(m, { group, agency, status }) {
  if (group && m.group !== group) return false;
  if (agency && !m.agency.includes(agency)) return false;
  if (status === 'estimated') return m.position.method !== 'horizons';
  return !status || m.status === status;
}

export function searchAtlas(missions, bodies, filters) {
  const candidates = missions.filter(m => passesFilters(m, filters));
  const raw = filters.q?.trim();
  if (!raw) return { direct: candidates, related: [], bodies };
  const q = compact(raw);
  if (!q) return { direct: [], related: [], bodies: [] };
  // 先识别完整任务缩写或机构代码，避免 ACE 命中 Space、ESA 命中 UAESA。
  // 与天体同名的任务（如 Psyche）保留两种结果。
  const agency = Object.keys(AGENCIES).find(code => code.toLowerCase() === q);
  if (agency) return { direct: candidates.filter(m => m.agency.includes(agency)), related: [], bodies: [] };
  if (missions.some(m => m.id === q) && !bodies.some(b => b.id === q)) {
    return { direct: candidates.filter(m => m.id === q), related: [], bodies: [] };
  }

  // “中国 火星”可以跨字段。含独立数字的名称（如 Tianwen 2）只按整体匹配，
  // 不把日期、任务阶段等处的数字误认作探测器编号。
  const words = raw.split(/\s+/).map(compact);
  const multi = words.length > 1 && words.every(w => w.length > 1 && !/^\d+$/.test(w));
  const match = fields => {
    const text = fields.filter(Boolean).map(compact);
    const contains = term => text.some(t => t.includes(term));
    return contains(q) || (multi && words.every(contains));
  };

  const targets = new Set();
  const cards = bodies.filter(b => {
    const names = [b.id, b.name_zh, b.name_en];
    if (q.length >= 2 && match(names)) targets.add(b.id);
    return match([...names, b.type_zh]);
  });
  const direct = [], related = [];
  for (const m of candidates) {
    const fields = [m.id, m.name_zh, m.name_en, ...m.agency, ...m.agency.map(a => AGENCIES[a]?.zh),
      m.target_zh, m.group];
    const alias = aliases[m.id]?.some(name => compact(name) === q);
    // 阶段说明里提及的任务或天体只作关联展示，例如鹊桥二号为嫦娥四号中继。
    if (alias || match(fields)) direct.push(m);
    else if ([m.target_body].flat().some(id => targets.has(id)) || match([m.phase_zh])) related.push(m);
  }
  return { direct, related, bodies: cards };
}

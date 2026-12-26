// 单独登记手选任务。即使 images.json 丢失了整条记录，也禁止自动替换。
const manual = new Set(['ace', 'aditya-l1', 'chandrayaan-2', 'danuri', 'emirates-hope', 'exomars-tgo']);
export function isHandPicked(mission, image) {
  return manual.has(mission.id) || mission.agency.some(a => a === 'CNSA' || a === 'CAS') || !!image?.subject;
}

export function checkCatalogue(missions, images) {
  const ids = new Set(missions.map(m => m.id));
  if (ids.size !== missions.length) throw Error('任务 ID 重复');
  for (const id of Object.keys(images)) if (!ids.has(id)) throw Error('多余配图 ' + id);
  for (const m of missions) {
    const img = images[m.id];
    if (!img) throw Error(m.id + ' 缺少配图');
    const fields = ['original', 'source', 'credit', 'license'];
    if (isHandPicked(m, img)) fields.push('subject', 'caption');
    for (const key of fields) if (!img[key]?.trim()) throw Error(m.id + ' 缺少 ' + key);
    for (const size of ['thumb', 'md']) {
      if (img[size] !== 'img/' + size + '/' + m.id + '.webp') throw Error(m.id + ' 配图路径错误 ' + size);
    }
  }
}

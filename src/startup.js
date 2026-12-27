// 由 Vite 内联，先于样式和主模块运行。网络、数据、绘图三个阶段分别报错。
(() => {
  /* 轨迹解码器 */
  const { pack, details, version, counts } = document.currentScript.dataset;
  const $ = id => document.getElementById(id);
  let finished = false, fatal = false, message = '正在载入星历…', retry, wasOffline = !navigator.onLine;
  let begin, cssReady;
  const styles = new Promise(resolve => { cssReady = resolve; });
  const paint = () => {
    if (!$('loadStatus') || finished) return;
    $('loadStatus').textContent = message;
    $('retry').hidden = !retry;
    $('retry').onclick = retry;
    $('loader').querySelector('.ring').hidden = fatal;
  };
  const reload = () => location.reload();
  function fail(text, action = reload) {
    if (finished || fatal) return;
    fatal = true;
    message = text;
    retry = action;
    clearTimeout(slow);
    clearTimeout(deadline);
    paint();
  }
  const slow = setTimeout(() => {
    message = navigator.onLine ? '加载较慢，仍在等待星图资源…' : '网络已断开，恢复连接后重试';
    retry = reload;
    paint();
  }, 8000);
  const deadline = setTimeout(() => fail('星图资源响应超时，请重新加载'), 55000);
  addEventListener('error', event => {
    const tag = event.target;
    if (tag?.matches?.('script[type=module],link[rel=stylesheet]')) {
      const name = tag.tagName === 'SCRIPT' ? '脚本' : '样式';
      console.error('星图' + name + '加载失败', tag.src || tag.href);
      fail('星图' + name + '加载失败，请检查网络');
    } else if (event.error && !begin) fail('星图脚本运行失败，请重新加载');
  }, true);
  addEventListener('offline', () => {
    wasOffline = true;
    if (!fatal && !finished) {
      message = '网络已断开，恢复连接后重试';
      paint();
    }
  });
  addEventListener('online', () => {
    if (!wasOffline || finished) return;
    wasOffline = false;
    if (fatal && retry) retry();
    else { message = '网络已恢复，正在载入星图…'; paint(); }
  });

  async function read(url, compressed) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 24000);
    try {
      const response = await fetch(url, { signal: controller.signal, priority: 'high',
        cache: compressed ? 'force-cache' : 'no-cache' });
      if (!response.ok) throw Error(url + ' HTTP ' + response.status);
      if (!compressed) return await response.json();
      const bytes = new Uint8Array(await response.arrayBuffer());
      // 有些静态服务器已在 HTTP 层解压。
      if (bytes[0] !== 0x1f) return JSON.parse(new TextDecoder().decode(bytes));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return await new Response(stream).json();
    } finally { clearTimeout(timer); }
  }
  function check(d, map, full) {
    const bodies = d?.bodyInfo?.bodies;
    if (!Array.isArray(d?.missions) || !d.missions.length || !Array.isArray(bodies) ||
        (version && (d.generatedAt !== version || [d.missions.length, bodies.length].join() !== counts)) ||
        (map && (!d.bodies?.earth?.helio || !d.bodies?.moon?.geo ||
          !d.missions.every(m => m.id && m.position?.helio && m.agency))) ||
        (full && !d.missions.every(m => m.id && Array.isArray(m.timeline)))) {
      throw Error('星历版本或内容校验失败');
    }
    return d;
  }
  async function load(url, isMap) {
    if (url && typeof DecompressionStream === 'function') {
      try {
        const data = check(await read(url, true), isMap, !isMap);
        return isMap ? restoreTrails(data) : data;
      } catch (e) {
        console.warn('压缩包不可用', url, e);
        if (!navigator.onLine) throw e;
        if (isMap && !fatal) { message = '正在改用原始星历…'; paint(); }
      }
    }
    return check(await read('./data/spacecraft.json', false), true, true);
  }
  // 立即接住拒绝，主模块即使稍后才到也能拿到原始错误。
  const initial = load(pack, true).then(data => ({ data }), error => ({ error }));
  window.atlasLoader = {
    paint, fail, cssReady, initial, details: () => load(details, false),
    async start() {
      begin = true;
      if (pack) await styles;
      return !fatal;
    },
    get failed() { return fatal; },
    finish() {
      finished = true;
      clearTimeout(slow);
      clearTimeout(deadline);
      $('retry').hidden = true;
      $('loader').inert = true;
      $('loader').classList.add('gone');
    }
  };
})();

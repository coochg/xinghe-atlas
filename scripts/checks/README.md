# v1.6 复测说明

## 离线校验

在项目根目录运行。先用 `npm ci` 安装项目依赖。图片解码需要 macOS 的 `sips` 和 WebP 工具中的 `dwebp`。以下检查使用仓库内的文件，无需同步星历、下载图片或启动服务。

```sh
npm run build
node scripts/checks/data.mjs
node scripts/checks/l2.mjs
node scripts/checks/images.mjs
node scripts/checks/search.mjs
node scripts/checks/precision.mjs
```

[图片检查](images.mjs)按任务标识验证清单、原图、裁切范围、署名和两档 WebP。详见[配图核验](../../docs/探测器配图核验.md)和[版本核验](../../docs/v1.5验收.md)。

## 基线和测试

v1.5 共 51 项，其中星历 39 项、估算 12 项，29 张资料卡、224 条事件。对照版 v1.4 有 50 项任务和 219 条事件。传入 v1.4 构建目录后，`data.mjs` 只忽略生成时间，并在剔除末尾新增项后逐字段比对，包括星历获取时间、全部轨迹与天体资料。离线检查不需要启动服务。

`l2.mjs` 调用实际地月场景构造、屏幕投影和拾取逻辑，检查日地 L2 聚合数为 5、两个估算标记三维坐标一致、交替选中后两处都能命中。跳过画布绘制和镜头动画。浏览器检查 `ui.mjs` 单独验证列表、资料卡和深链接。使用 `SAVED_BASE` 时，只从新版顺序去掉 `change-6` 后再与旧版 `old` 数组比对。输出的 `current` 数组保留 51 项及分组标题。

## 浏览器检查

测试使用独立无头 Chrome。默认路径为 macOS 上的 Google Chrome，可用 `CHROME` 指定可执行文件。测试依赖和输出保存在仓库外。示例使用 4174 测试新版，14174 测试 v1.4。项目静态服务会监听所有网络接口，请在合适的测试环境使用空闲端口。

```sh
OUT=$(mktemp -d)
export RESULTS="$OUT/results"
export NODE_PATH="$OUT/node_modules"
npm install --prefix "$OUT" --ignore-scripts --no-audit --no-fund playwright-core@1.66.1
export PREVIEW=http://127.0.0.1:4174/
```

在另一个终端的项目根目录用 `PORT=4174 node scripts/serve.mjs` 提供上面构建的站点。回到已设置环境变量的终端，运行单版本检查。

```sh
node scripts/checks/entry.mjs
node scripts/checks/gestures.mjs
node scripts/checks/first-view.mjs
node scripts/checks/ui.mjs
node scripts/checks/photos.mjs
```

### 可选的双版本对照

如果 4173 已运行 v1.5，4174 已运行 v1.6，可直接运行下列手机对照。脚本分别记录星图可操作、太阳与木星和银河三张贴图传输完成、全部贴图载入三个时间点，输出毫秒中位数。

```sh
BASE_URL=http://127.0.0.1:4173/ ROUNDS=5 node scripts/checks/speed.mjs --phone
```

下列旧版故障对照仍使用 v1.4。

用 `git archive` 导出 v1.4 到仓库外，单独构建。以下示例只关闭它启动的对照进程。

```sh
(
  set -e
  BASE="$OUT/v1.4"
  mkdir "$BASE"
  git archive v1.4 | tar -x -C "$BASE"
  (cd "$BASE" && npm ci && npm run build)
  node scripts/checks/data.mjs "$BASE/dist"
  PORT=14174 node "$BASE/scripts/serve.mjs" &
  comparison_pid=$!
  trap 'kill -TERM "$comparison_pid"' EXIT
  node scripts/checks/speed.mjs
  node scripts/checks/faults.mjs
)
```

- `speed.mjs` 交错测试两版，默认各五轮，模拟下行每秒 250,000 字节、上行每秒 100,000 字节、延迟 140 毫秒。每对冷暖访问用新浏览器、新上下文，冷启动前显式清浏览器缓存，回访先到空白页再导航。仅在需要重新测公网时单独运行 `node scripts/checks/speed.mjs --public`。公网不加限速、不做拦截。
- `faults.mjs` 可带一个或多个场景名，例如 `node scripts/checks/faults.mjs 正文迟到 正文失败`。部分复测写入 `faults-part.json`，原版场景才用 14174。
- `node scripts/checks/ui.mjs 360x624-130` 可单独复测一个视口。标准字号 14 像素，130% 为 18.2 像素。若另有已核对的 `order.json`，将 `SAVED_BASE` 设为该文件的绝对路径即可比对列表顺序。
- `entry.mjs` 核对首页与本次构建的哈希，并在无头浏览器中测试筛选、触屏滚动和返回。

## 证据字段

`public.json` 和 `paired.json` 中每条记录对应一次访问。时间以该次导航开始为零点，单位毫秒。首帧来自 `atlas-first-frame`。可操作时间 `ready` 要求页面已初始化、遮罩已放行，且列表按钮或桌面搜索框通过命中检查。遮罩透明过渡结束为 `fade`。贴图 `tex` 为第 12 张完成回调时间，另核对 HTTP 和失败记录，不计后续材质淡入。

`log` 按时间记录提示正文、重试是否显示、遮罩是否放行、贴图进度、贴图进度是否结束或隐藏。旧版会在 10 秒后提前隐藏进度，因此应查进度文字及请求。遮罩退出后仍留在 DOM 的文字不代表用户仍看见。手机进度为细条，进度文字供无障碍读取。原始请求与响应见 `requests`，脚本、数据和贴图的首字节、结束和传输体积见 `timings`。本地缓存命中可显示 200 且传输量为零。浏览器控制台和脚本异常为 `errors`。

`faults.json` 分别存恢复前、后的快照和请求。刷新后的时间从新导航开始计算。注入的请求错误及其日志为预期证据。`ui.json` 包含各屏幕的项目顺序、按钮位置、筛选框、首屏图片及断言结果。`entry.json` 记录最终入口校验。

## 实拍取景与署名

`node scripts/checks/data.mjs` 离线核对十项中国任务的原图、题材、署名、图注和已核实的 HTTPS 出处，拒绝转运、展品、模型和示意图等记录。三项 CC BY 许可须匹配对应版本的许可链接，另七项须标明「未核实开放许可」且不附许可链接。脚本逐字节比对 `public/` 与 `dist/` 中的十张缩略图和十张详情图，另核对嫦娥六号原图校验值和取景坐标。传入基线目录后，任务照片仅对嫦娥四号的两张 WebP 做基线比对，保留原有数据和贴图校验。图源清单见[中国任务照片](../../docs/中国任务照片.md)。

`node scripts/checks/photos.mjs` 在 360×624、360×632、412×760 和 1600×782 下分别使用标准及 130% 字号，搜索「中国」并逐项检查十张无小字缩略图、详情取景、署名、图注、许可链接、北京时间、嫦娥任务换行和返回操作。脚本检查本地图片版本，不访问站外出处。完整运行输出 `photos.json` 及「照片-」开头的截图。

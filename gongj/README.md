# gongj · 工具链

这里放的是生成「云上六职」用到的全部工具，以及本地安装的依赖。依赖与缓存都落在本项目内，不往 C 盘写素材或缓存。

线上版本：**https://qing071548.github.io/Lvtc-School/**（GitHub Pages，`main` 分支根目录）。下面的本地启动与工具链仅用于修改、重新生成和离线预览。

## 快速启动

```powershell
# 在项目根目录
node gongj/serve.mjs 4173 --open
```

Windows 下也可以直接双击 `gongj\start.cmd`。服务只监听 `127.0.0.1`，Ctrl+C 停止。

`start.cmd` 特意保存为 **ASCII + CRLF**：Windows 的 `cmd.exe` 对 UTF-8 中文、LF-only 批处理的解析并不可靠，之前的版本会因此把 `echo` 行截成错误命令并在双击时一闪而过。修改这个文件时请保留 CRLF 与 ASCII。

`serve.mjs` 的端口策略：

- 端口上已有本站（通过 `X-Campus-Tour` 响应头或页面标题识别）：打印地址、按需打开浏览器并正常退出；
- 端口被其他程序占用：自动尝试后面的端口（最多 20 次）；
- 浏览器没有自动打开：手动复制窗口中打印的地址即可；控制台窗口需要保持打开。

## 工具一览

| 工具 | 作用 | 备注 |
| --- | --- | --- |
| `serve.mjs` | 本地静态预览服务器 | 零依赖；`[port]`、`--open`；`HOST`/`PORT` 可覆盖 |
| `start.cmd` | 双击启动 | 检查 Node，调用 `serve.mjs 4173 --open` |
| `probe-yun.mjs` | 用 Chrome 打开原作页，抓取播放器 JSON | 需要改动时先查看 720YUN 是否改版；输出到 `.tmp/probe/` |
| `fetch-yun-assets.mjs` | 下载 7 个场景的六面体原图、预览、缩略图 | 读取 `.tmp/probe/yun-scene-data.json`，输出到 `.tmp/yun-raw/` |
| `process-assets.py` | 全景投影、调色、多档导出、生成 `assets/scenes.json` | 依赖 numpy、Pillow；支持 `--only`、`--previews-only` |
| `build-fonts.py` | 生成中文 WOFF2 字体子集 | 依赖 `fonttools`、`brotli`（在 `gongj/pydeps`） |
| `build-aux-assets.py` | 生成 `noise.png` 与 `favicon.svg` | 依赖 numpy、Pillow |
| `qa.mjs` | 用 Playwright 自动跑桌面/移动/降级三套流程并截图 | 需要先启动 `serve.mjs` 和本机 Chrome；结果在 `.tmp/qa/` |

`node_modules/`、`pydeps/`、`.npm-cache/`、`.pip-cache/` 都是本项目的本地依赖/缓存；`.tmp/` 是输入原片与检查产物，可以安全删除后重建。

## 重新生成资源的顺序

以下命令均在项目根目录执行（PowerShell）：

```powershell
# 1) 让临时文件也落在项目 E: 盘，避免写系统盘
$env:TEMP = "$PWD\.tmp\temp"; $env:TMP = $TEMP
New-Item -ItemType Directory -Force $env:TEMP | Out-Null

# 2) 安装本地依赖（仅需一次）
npm install --prefix gongj --cache gongj/.npm-cache playwright-core
python -m pip install --target gongj/pydeps --cache-dir gongj/.pip-cache fonttools brotli

# 3) 抓取源数据与原图（输出到 .tmp）
node gongj/probe-yun.mjs
node gongj/fetch-yun-assets.mjs

# 4) 拼接、调色、多档输出、写 scenes.json、生成分享封面
python gongj/process-assets.py

# 5) 生成本地字体子集与装饰资源
#    （注意：字体子集依赖页面当前文本；改了文案后可重跑）
python gongj/build-fonts.py
python gongj/build-aux-assets.py
```

### process-assets.py 用法

```powershell
python gongj/process-assets.py                          # 全量
python gongj/process-assets.py --only south-gate,lake   # 只处理部分站点
python gongj/process-assets.py --previews-only           # 只按当前初始视角重渲染 preview/thumb/og（快）
```

视角定义、站点顺序、标题、描述、标签都在 `process-assets.py` 的 `SCENES` 里。`h` 为水平角（向右为正），`v` 为俯仰角（向上为正），`fov` 为垂直视场角；改完后先 `--previews-only` 看效果，必要时再全量重跑。

### 关于热点与罗盘

- 每站热点从原站 `hotspot[].data.code === 9` 的跳转点提取；`target` 映射是按场景源名整理的，用来把原始链接重排为本站的七站路线。
- 原站 `atv` 是“向下为正”，本站相机 pitch 是“向上为正”，所以 `app.js` 在构建热点时做了 `v = -hotspot.v`。
- 各站 `north`（原站给出的正北角）写入 `scenes.json`；`app.js` 的 `heading = h - north` 驱动罗盘。

### 关于字体与文案

- 字体子集只包含 `index.html`、`styles.css`、`app.js`、`assets/scenes.json` 中出现的字形和常用 ASCII/标点。**新增中文文案后请重新执行 `python gongj/build-fonts.py`**，否则新字会回退到系统字体。
- 源字体读取自 Windows 的 `C:\Windows\Fonts\NotoSerifSC-VF.ttf` / `NotoSansSC-VF.ttf`（只读）；生成文件写入本项目 `assets/fonts/`。

## 验证

先启动服务，然后：

```powershell
node gongj/qa.mjs
```

脚本会跑四组：

1. 桌面 1440×900：片头进入、`W/D/Q/E/Shift` 无人机飞行与复位、拖动、缩放、下一站、逐站访问、胶片点击、热点点击、自动环视、影像志、深链；
2. 移动 390×844：片头、进入、切到圆梦湖、影像志；
3. 降级 `?fallback=1`：静态南大门、切到田径场；
4. 深层链接 `?scene=lake&intro=0`。

结果写入 `.tmp/qa/report.json`。若 Chrome 不在默认路径，可设置 `CHROME_PATH`；服务地址不同可设置 `QA_BASE`。

## 已知注意点

- 原图抓取脚本依赖 720YUN 页面结构与图床；平台改版后抓取脚本可能需要更新，但**已生成的站点不依赖网络**。
- `probe-yun.mjs` 每次会把最新页面 JSON 覆盖到 `.tmp/probe/yun-scene-data.json`；重抓前如需保留旧版请自行备份。
- 中文字体子集覆盖的是当前文案；动态新增文案需重跑字体脚本。
- 全屏按钮依赖浏览器 Fullscreen API；在 headless 测试环境里 `fullscreenElement` 可能为空，真实桌面浏览器中表现正常。

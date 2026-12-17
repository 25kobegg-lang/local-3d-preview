# Fiberbench · 本地三维与毛发预览

在同一个 WebGPU 视窗里查看模型和贴图，切换动作，试着梳理毛发。文件在浏览器内处理，无需账户、上传或安装 npm 依赖。

[**下载最新版 ZIP**](https://github.com/25kobegg-lang/local-3d-preview/archive/refs/heads/main.zip) · [本地适配说明](docs/ADAPTERS.md) · [第三方许可](docs/THIRD_PARTY.md)

## 第一次使用

准备一台装有 **[Node.js](https://nodejs.org/) 22 或更高版本** 和 **Chrome 或 Edge** 的电脑。浏览器需支持 WebGPU 并开启硬件加速。环境就绪后可以离线使用。

1. **下载、完整解压。** 打开含 `server.mjs` 的文件夹。不要在压缩包内运行，也不要双击 `index.html`。
2. **启动工作台。** Windows 双击 `Start-Fiberbench.cmd`，macOS 双击 `Start-Fiberbench.command`。启动器自动选择空闲端口并尝试打开默认浏览器。保留终端窗口；若没有打开页面，将窗口里的完整网址复制到**这台电脑**的 Chrome 或 Edge。
3. **导入模型。** 把一个自包含的 `.glb` 拖进视窗，或点「打开本地模型」。想先体验操作，点「合成示例」即可。首次打开是空场景，不需要先删除任何文件。

**关闭和分享：** 回到启动窗口按 Enter 停止服务。终端显示的是临时本机地址，不是在线演示链接。分享时请发送[仓库主页](https://github.com/25kobegg-lang/local-3d-preview)或上面的 ZIP，让对方在自己的电脑上启动。

### 双击没有启动？

在解压目录打开终端（Windows 可在文件夹地址栏输入 `powershell` 后回车），依次执行：

```sh
node -v
node server.mjs --open
```

如果第一行找不到命令，或显示低于 v22，请先安装合适的 Node.js，重开终端再试。macOS 若解压后缺少可执行权限，也可用上述命令；如设备受组织策略管理，请联系管理员。只想手动打开浏览器，可以改用 `node server.mjs`，复制终端打印的网址，按 Ctrl+C 停止。

## 看动作、梳毛、换贴图

- **选动作：** 在视窗下方的「动作」列表里按名称选片段。点播放可循环观看，暂停后拖动时间轴检查某一帧。可先用「合成示例」切换「轻摆」和「起伏」。导入模型时，列表只显示文件里可解析的动作；如动作不全，请检查导出时是否包含全部片段。
- **梳毛：** 右栏「毛发仿真」默认关闭。开启后，调节「重力」（相对强度 0–2）并播放动作，观察发梢的跟随与回弹。按住 Shift 拖动鼠标，或点「梳毛」后直接拖动；「梳毛力度」从 0% 到 200% 可调。再点「梳毛」恢复视角旋转，滚轮缩放。
- **换贴图：** 带标准 UV 的毛发线可通过「替换毛发贴图」试用一张本地 PNG（≤ 16 MiB，宽、高各 ≤ 4096 像素）。新图替代原毛发贴图，不与原图叠加。点「恢复原图」可切回。替换只影响当前预览，不改写原文件。
- **换模型：** 直接拖入新模型即可。「移除当前模型」只清空预览，不删除磁盘上的文件。「保存预览图」将当前画面下载到本机。

## 格式和附件

一次选一个主模型。若有外部文件，请按住 Ctrl（Windows）或 Command（macOS）将附件一起选入。模型不需要放进工作台目录。Blender 工程请先导出为标准 GLB。

| 主模型 | 一起选择 | 支持范围 |
| --- | --- | --- |
| GLB 2.0 | 自包含 GLB 无需其他文件 | 三角网格、标准线段、顶点颜色、UV0 底色图（PNG、JPEG、KTX2）、节点动画和基础蒙皮 |
| glTF 2.0 | 引用的 BIN、PNG、JPEG、KTX2；也支持内嵌数据 | 和 GLB 共用解析、蒙皮和绘制路径 |
| FBX | 外置 PNG、JPEG；也支持内嵌图片 | 常见二进制和 ASCII 7.x，网格、基础底色、可匹配的节点与骨骼变换动画 |
| OBJ | 选配 MTL 及其 PNG、JPEG | 静态网格，基础 Kd、map_Kd 和 UV；缺贴图时先看几何 |
| STL | 无 | 二进制或 ASCII 静态三角面 |

- 附件只按所选文件的基本文件名匹配，忽略大小写和目录；同名冲突时请先改名并更新引用。不会尝试读取原始路径、下载远程资源或遍历本机目录。
- KTX2 底色支持标准 KHR_texture_basisu 的 ETC1S、UASTC LDR（含 Zstandard），以及未超级压缩的二维 RGBA8。离线用 Basis Universal 将第 0 级转为 RGBA8，保留 alpha，不要求 GPU 原生压缩支持；不支持 KTX1、其他 KTX2 GPU 编码、阵列、立方纹理、HDR 或厂商私有纹理。无法读取的纹理会跳过，并在页面显示提示；优先用提供的备用图片，再用材质本色。贴图降级不会制造缺失几何。
- 标准 glTF 支持 TRIANGLES、三角带/扇、LINES、LINE_STRIP、LINE_LOOP。节点位移、旋转、缩放支持 LINEAR、STEP、CUBICSPLINE 插值。蒙皮读取从 `JOINTS_0` / `WEIGHTS_0` 起连续配对的前三组数据，每个顶点最多 12 个权重。
- **能显示线不一定能仿真。** 仿真面向无分支、未闭合的独立线链，按线序确定毛根，支持每根四点的线链。总计超过 25 万个线顶点时不启用仿真。不做碰撞，不从三角网格自动生成毛发。标准毛发贴图需要线上的 `TEXCOORD_0`；私有贴图寻址和几何压缩需要另行适配。
- 预览采用基础底色和照明，不展示法线、AO、金属粗糙或发光纹理。BLEND 材质以透明度阈值近似。FBX 仅转换常见网格和部分变换轨道，复杂材质、约束和变形键不保证还原。不支持 Draco、Meshopt 几何压缩或形态键动画；如有兼容问题，先尝试导出标准、未压缩的网格。
- 模型与附件合计 ≤ 120 MiB；最多 200 万预览顶点、600 万绘制索引。glTF 文档/GLB 元数据 ≤ 48 MiB，访问器解码 ≤ 168 MiB。加载仍受浏览器内存、WebGPU 设备上限与素材结构影响；大动画在 CPU 上更新顶点。

## 排查

- **仍显示旧界面或「场景列表无效或过大」：** 关闭旧版启动窗口，在新解压的目录重新启动，使用新窗口中的地址，不要复用旧书签。当前版本为 v0.4。
- 如果专用导出的 GLB 只剩骨架，可打开工作台左栏「GLB 结构检查」，或双击随包的 diagnostics.html 后重选该文件。输出网格、场景引用、标准 POSITION、已识别压缩和图像文件头等计数，不含名称、路径、贴图、顶点数据或原始扩展名。仅复制报告排查，不必发送模型。存在标准声明不等于可解码；诊断工具不会渲染或恢复网格。
- 选不到文件时请从本机「文件」里选择完整下载的模型，可多选附带资源。不按 MIME 类型过滤，仅在本地检查扩展名和格式。
- 看到「WebGPU / 不可用」时请检查地址、浏览器版本和硬件加速，或联系单位管理员。不会绕过策略，也不自动改走其他引擎。

## 隐私

- 只监听本机回环地址并检查 Host，服务端只提供白名单内的页面、样式和脚本，不提供模型目录、上传接口、写入接口或访问日志。页面限制网络连接（`connect-src 'none'`），WASM 使用随包字节初始化。无遥测、远程字体、CDN、账户或持久历史。
- File API 读取所选文件，图像使用内存 Blob 解码。移除或关闭标签页后应用释放引用。这不等于能控制浏览器、系统或单位安全软件本身的行为。请遵守单位政策，勿把实际资产或截图提交到仓库。

## 开发与验证

普通用户无需构建或安装依赖。开发者可在项目目录运行：

    npm test
    node scripts/check-browser.mjs

发布验证 (v0.4): Windows / Chrome (WebGPU). macOS: shell launcher checked under Git Bash; Finder and WebGPU not tested on a Mac.

测试只使用合成数据。启动器测试以 `FIBERBENCH_NO_OPEN=1` 禁止弹出默认浏览器，检查独立端口、停止服务、请求方法和 Host 限制。浏览器测试默认要求硬件 WebGPU，可设置 `BROWSER_BIN` 指向浏览器。已配置软件 WebGPU 的测试机可设 `FIBERBENCH_QA_SOFTWARE=1` 允许软件适配器。测试输出位于被忽略的 `artifacts/` 目录。

GLB/glTF 解析基于 [Khronos glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)。FBX、OBJ 和 STL 使用随包提供的 Three.js 内存解析子集；渲染仍由工作台的 WebGPU 管线完成。第三方许可见 [THIRD_PARTY](docs/THIRD_PARTY.md)。普通用户无需构建；如需复现解析模块，在不含用户素材的临时目录安装以下固定版本，再从该目录运行仓库内的脚本：

    npm install --ignore-scripts --no-audit --no-fund --save-exact three@0.187.0 esbuild@0.28.2 fflate@0.8.3 earcut@3.0.2
    node /path/to/local-3d-preview/scripts/build-parsers.mjs

KTX2 参考 [Khronos KTX 2.0](https://registry.khronos.org/KTX/specs/2.0/ktxspec.v2.html) 和 [KHR_texture_basisu](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_texture_basisu)。Basis Universal 二进制和初始化器取自同一固定 Three.js 包；参见 [许可证](docs/BASIS-LICENSE.txt) 和 [NOTICE](docs/BASIS-NOTICE.txt)。若需重建这两份 vendored 模块，在上述固定依赖所在的临时目录运行：

    node /path/to/local-3d-preview/scripts/build-basis.mjs

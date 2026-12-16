# Fiberbench · 本地三维与毛发预览

解压后可离线使用。模型只在浏览器内读取、解析和绘制，不需要登录、上传或安装 npm 依赖。安装包不附带任何真实模型、贴图或用户工程。「合成示例」由程序按需生成，首次打开和刷新都是空场景。

## 三步打开

1. 使用 **Node.js 22+** 和支持 WebGPU 的 Chromium 浏览器（如 Chrome 或 Edge）。在解压后的项目目录打开终端，运行：

       node server.mjs

2. 在同一台电脑打开 [http://127.0.0.1:8765/](http://127.0.0.1:8765/)。不要直接双击 index.html。端口占用时可以运行 node server.mjs 8888，并将地址端口改为 8888。
3. 点画布中央的「选择本地模型」、顶部「打开」，或直接拖入文件。一次选 **一个主模型**。有外部资源时按住 Ctrl / Command，将模型和配套文件一起选入。资产可以存放在工作台文件夹之外。

点「移除」或「移除当前模型」清空画面、动画和预览资源，不删除磁盘上的原件。换模型无需先移除；导入失败会保留当前画面。图像导出只在点「保存预览图」时发生。

## 格式和附件

| 主模型 | 一起选择 | 支持范围 |
| --- | --- | --- |
| GLB 2.0 | 自包含 GLB 无需其他文件 | 三角网格、标准线段、顶点颜色、UV0 底色图（PNG、JPEG、KTX2）、节点动画和基础蒙皮 |
| glTF 2.0 | 引用的 BIN、PNG、JPEG、KTX2；也支持内嵌数据 | 和 GLB 共用解析、蒙皮和绘制路径 |
| FBX | 外置 PNG、JPEG；也支持内嵌图片 | 常见二进制和 ASCII 7.x，网格、基础底色、可匹配的节点与骨骼变换动画 |
| OBJ | 选配 MTL 及其 PNG、JPEG | 静态网格，基础 Kd、map_Kd 和 UV；缺贴图时先看几何 |
| STL | 无 | 二进制或 ASCII 静态三角面 |

- 附件只按所选文件的基本文件名匹配，忽略大小写和目录；同名冲突时请先改名并更新引用。不会尝试读取原始路径、下载远程资源或遍历本机目录。
- KTX2 底色支持标准 KHR_texture_basisu 的 ETC1S、UASTC LDR（含 Zstandard），以及未超级压缩的二维 RGBA8。离线用 Basis Universal 将第 0 级转为 RGBA8，保留 alpha，不要求 GPU 原生压缩支持；不支持 KTX1、其他 KTX2 GPU 编码、阵列、立方纹理、HDR 或厂商私有纹理。无法读取的纹理会跳过，并在页面显示提示；优先用提供的备用图片，再用材质本色。贴图降级不会制造缺失几何。
- 拖动旋转，滚轮缩放；正面、左右 45° 和自动旋转用于对照。可切换毛发线宽、柔光、线段显示；有动画时可选片段、拖动时间或播放。
- 标准 glTF 支持 TRIANGLES、三角带/扇、LINES、LINE_STRIP、LINE_LOOP。节点位移/旋转/缩放支持 LINEAR、STEP、CUBICSPLINE，蒙皮使用首组四权重。仅有网格时不会自动造毛。线段使用原有顶点色与材质颜色，不会自动解释私有毛发贴图规则。需要自定义适配时见 [本地适配接口](docs/ADAPTERS.md)。
- 本工具不是生产引擎的 PBR 复刻。仅预览基础底色和照明，不展示法线、AO、金属粗糙或发光纹理。BLEND 材质近似为透明度阈值。FBX 仅转换常见网格和部分变换轨道，复杂材质、约束和变形键不保证还原。不支持 Draco、Meshopt、KTX2 或形态键动画，建议导出未压缩的标准 GLB。
- 模型与附件合计 ≤ 120 MiB；最多 200 万预览顶点、600 万绘制索引。glTF 文档/GLB 元数据 ≤ 48 MiB，访问器解码 ≤ 168 MiB。加载仍受浏览器内存、WebGPU 设备上限与素材结构影响；大动画在 CPU 上更新顶点。

## 排查

- 如果出现旧版「场景列表无效或过大」，先确认已停止旧版服务，在新版目录重启并刷新，左下应为 v0.3。新版提高常见列表上限、将同材质网格与碎线段分批绘制，并在错误中显示具体字段、实际数目和最大值，或字段类型。例如 nodes[0].children 应为数组。排查时只需提供错误文字，不要上传真实文件。
- 如果专用导出的 GLB 只剩骨架，可打开工作台左栏「GLB 结构检查」，或双击随包的 diagnostics.html 后重选该文件。输出网格、场景引用、标准 POSITION、已识别压缩和图像文件头等计数，不含名称、路径、贴图、顶点数据或原始扩展名。仅复制报告排查，不必发送模型。存在标准声明不等于可解码；诊断工具不会渲染或恢复网格。
- 选不到文件时请从本机「文件」里选择完整下载的模型，可多选附带资源。不按 MIME 类型过滤，仅在本地检查扩展名和格式。
- 看到「WebGPU / 不可用」时请检查地址、浏览器版本和硬件加速，或联系单位管理员。不会绕过策略，也不自动改走其他引擎。

## 隐私

- 只监听 127.0.0.1 并检查 Host；服务端只提供白名单内的页面和脚本，不提供模型目录、上传接口、文件写入或访问日志。CSP connect-src 'none'；WASM 仅由随包固定字节初始化，不用 fetch、CDN 或 worker。无遥测、远程字体、CDN、账户和持久历史。
- File API 读取所选文件，图像使用内存 Blob 解码。移除或关闭标签页后应用释放引用。这不等于能控制浏览器、系统或单位安全软件本身的行为。请遵守单位政策，勿把实际资产或截图提交到仓库。

## 开发与验证

    npm test
    node scripts/check-browser.mjs

测试使用合成数据。第二项默认要求硬件 WebGPU，可设置 BROWSER_BIN 指向浏览器。已配置软件 WebGPU 的测试机可设 FIBERBENCH_QA_SOFTWARE=1 允许软件适配器；报告会如实记录设备类型。测试检查本机白名单、页面导入、线宽、转动、动画、外部引用阻断、持久化与窄屏布局。测试输出位于被忽略的 artifacts 目录。

GLB/glTF 解析基于 [Khronos glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)。FBX、OBJ 和 STL 使用随包提供的 Three.js 内存解析子集；渲染仍由工作台的 WebGPU 管线完成。第三方许可见 [THIRD_PARTY](docs/THIRD_PARTY.md)。普通用户无需构建；如需复现解析模块，在不含用户素材的临时目录安装以下固定版本，再从该目录运行仓库内的脚本：

    npm install --ignore-scripts --no-audit --no-fund --save-exact three@0.187.0 esbuild@0.28.2 fflate@0.8.3 earcut@3.0.2
    node /path/to/local-3d-preview/scripts/build-parsers.mjs

KTX2 参考 [Khronos KTX 2.0](https://registry.khronos.org/KTX/specs/2.0/ktxspec.v2.html) 和 [KHR_texture_basisu](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_texture_basisu)。Basis Universal 二进制和初始化器取自同一固定 Three.js 包；参见 [许可证](docs/BASIS-LICENSE.txt) 和 [NOTICE](docs/BASIS-NOTICE.txt)。若需重建这两份 vendored 模块，在上述固定依赖所在的临时目录运行：

    node /path/to/local-3d-preview/scripts/build-basis.mjs

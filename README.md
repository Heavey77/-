# GalIllust（酒馆情景插画师 v1.6.1）安装与使用指南

专为 SillyTavern 与 **iOS TauriTavern** 打造的剧情插画与角色美术工作台扩展，融合**图像级参考注入（NovelAI V4.5/V5 Precise Reference、Gemini、FLUX Kontext、OpenAI 兼容）**、**内置美术工坊**、**GaL / Gal_IGS 记忆表格联动**与**沉浸式轻小说交互体验**。

## 1. 安装步骤

### 桌面端 SillyTavern
1. 解压 `st-gal-illust.zip`，将 `st-gal-illust` 文件夹复制到 `SillyTavern/public/scripts/extensions/third-party/st-gal-illust` 并刷新酒馆。
2. （可选防跨域）将 `st-gal-illust/server-plugin` 复制到 `SillyTavern/plugins/gal-illust-proxy`，在 `config.yaml` 开启 `enableServerPlugins: true` 后重启，在「后端 → NovelAI」点击 **「用酒馆代理」** 再点 **「🔌 测试连接」**。

### iOS / TauriTavern 端
1. 通过 TauriTavern 扩展管理导入 `st-gal-illust` 文件夹即可使用（**不需要**也无法安装 `server-plugin`）。
2. 生图接口直接保持官方地址或填写你的自定义反代地址（插件已自动拦截误点桌面代理按钮）。
3. 建议开启「插画自动落盘保存」与图库「3天 / 7天自动清理」以节省 iOS 网页存储空间；点击任意图片可在全屏灯箱中**长按存储到系统相册**；长按选中正文任意段落后，在选区正下方点击「🎨 画这段」即可精准配图。

## 2. v1.6.1 完整功能一览

- **图像级角色与独立服装一致性**：支持 NovelAI V4.5/V5 Precise Reference（`character` / `style` / V5 专属 `outfit`）、Gemini 多图参考、FLUX.1 Kontext 与 OpenAI 兼容接口。
- **内置四大美术工坊**：人设三视图/全身立绘生成、正文新出场角色自动扫描建档立绘、独立无人物纯服装平铺图生成（支持手动锁定 / GaL 表穿着打扮 / LLM 点名三级自动换装）、Q 版九宫格/四宫格表情包生成与自动切图。
- **高效队列与轻小说阅读体验**：FIFO 并发队列（1~4 并发 + 自动退避重试 + 90 秒超时中止）、`@角色`/`#服装` 避让宏与 NAI 分栏协议、楼层多版本 Swipe（`1/N`）、3 套画框样式、划词即生图、锁定 Seed 微调重绘、页内毛玻璃全屏灯箱与可拖动悬浮快捷球。
- **历史图库与安全分享**：按角色卡归档、分页加载、定时自动清理、WebP/JPEG 自动轻量压缩、单删/批量删除、保存/存相册、一键重绘，以及脱敏分范围配置导出。

# 方块衣橱 · Skin Atelier

Minecraft 皮肤查询与 3D 预览工作台：输入正版 Java 玩家名，查询官方皮肤 PNG、Slim / Classic 手臂模型与披风，在浏览器里实时旋转查看带披风、鞘翅的 3D 角色，并导出透明底 PNG。

## 快速开始

需要 Node.js 18+（开发环境为 Node 22）。

```bash
npm install
npm run build     # 用 esbuild 打包前端（修改 client/ 后需要重新执行）
npm start         # 启动服务，默认 http://localhost:5050
npm run dev       # 打包并启动一步到位
```

打开 <http://localhost:5050>，也可以直接带参数：<http://localhost:5050/?player=PlayMoreMC>。

- 监听端口：默认 `5050`，可用 `PORT` 环境变量覆盖；`HOST` 默认 `0.0.0.0`。
- 页面默认加载 `PlayMoreMC`；快捷标签提供 `PlayMoreMC`、`Notch`、`Dream`。

## 功能

- **玩家查询**：并行请求 Mojang 官方档案与 PlayerDB，**优先采用 Mojang 官方档案**，PlayerDB 仅作回退（避免 PlayerDB 缓存过期时漏掉新装备的披风）；支持 UUID、正版账号与更名后的当前档案；档案缓存 10 分钟。
- **皮肤与披风**：展示原始皮肤 PNG、披风 PNG 的尺寸、文件大小和像素色板；没有披风的玩家会显示空状态。
- **模型识别**：优先读取官方纹理元数据里的 `slim` 标记，缺失时按皮肤未使用像素推断 Slim / Classic，兼容 64×32 经典皮肤、64×64 现代皮肤与 HD 皮肤。
- **真 3D 预览**：基于开源 `skinview3d`（three.js）渲染玩家模型、披风、鞘翅与外层；支持拖动旋转、滚轮缩放、自动旋转、正面/背面/侧面/45° 视角，站立/行走/奔跑/飞行姿态，以及经典/细臂手臂模型切换。
- **鞘翅形态**：切到「鞘翅」会自动进入飞行姿态并展开双翼；如果档案带独立 ELYTRA 贴图优先使用，否则使用披风贴图的 10×20 翼面区域。
- **PNG 导出**：可导出 1200×1600 透明底角色图（保留当前姿态、背饰、旋转角度，含披风或完全展开的鞘翅）、原始皮肤 PNG、披风 PNG。
- **降级处理**：浏览器不支持 WebGL 时仍可查档案、看贴图与复制 UUID，3D 操作和角色图导出会禁用并给出提示。

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 服务健康检查 |
| GET | `/api/player/:name` 或 `/api/player?name=...` | 返回玩家 UUID、名称、皮肤/披风/鞘翅贴图地址、模型样式、来源等 |
| GET | `/api/texture?url=...` | 仅允许白名单 HTTPS 图片来源的图片代理（统一 HTTPS、按 PNG 魔数校验真实格式，兼容 `application/octet-stream` 响应头，缓存 24 小时） |

玩家档案与图片都由后端代理获取，浏览器端不直连外部接口，避免 CORS 与混合内容问题。

## 目录

```
server/server.js        无框架 Node HTTP 服务：玩家查询、贴图代理、静态资源
client/main.js          前端交互：查询、贴图加载、3D 控制、PNG 导出
public/index.html       页面结构
public/styles.css       视觉与响应式样式（桌面临界降到两栏/单列）
public/vendor/app.js    esbuild 打包后的前端脚本
public/assets/          字体与 favicon
scripts/build.mjs       esbuild 构建脚本
scripts/e2e.mjs         端到端测试（Playwright + 软件 WebGL），生成截图与导出验证图
scripts/responsive-check.mjs  1440 / 1024 / 390 三档响应式检查
screenshots/            PlayMoreMC、Khalil_ntonia、Fm_Google 与 Notch 的实际页面截图
exports/                PlayMoreMC 的透明底角色图、鞘翅图、皮肤与披风 PNG
vendor/                 玩家皮肤素材包：PlayMoreMC、Khalil_ntonia、Fm_Google 的皮肤、样式说明、披风与 3D 预览
```

## 玩家素材包 vendor

`vendor/` 收录了 3 名玩家的官方皮肤 PNG、样式说明 `style.md`、透明底 3D 预览 `preview.png`，以及机器可读的 `index.json`：

| 玩家 | 模型样式 | 皮肤 | 披风 | 预览 |
| --- | --- | --- | --- | --- |
| PlayMoreMC | Slim 细臂 | 64×64 | 64×32 马卡龙粉彩披风 | `vendor/playmoremc/preview.png` |
| Khalil_ntonia | Slim 细臂 | 64×64 | 64×32 炭黑底青绿/洋红像素披风 | `vendor/khalil_ntonia/preview.png` |
| Fm_Google | Slim 细臂 | 64×64 | 64×32 暗红底红金像素披风 | `vendor/fm_google/preview.png` |

详细说明、色板与校验值见 [`vendor/README.md`](vendor/README.md)。

## 测试

```bash
npm run test:e2e          # 37 项端到端断言，要求服务已在 5050 端口运行
npm run test:responsive   # 三种视口，无横向溢出/PAGE ERROR 即通过
```

说明：

- E2E 使用 `playwright-core` 自带的 Chromium，并传入 SwiftShader 软件 WebGL 参数，因此在无 GPU 的云主机上也能真实渲染 3D 并导出透明 PNG。
- 如果机器没有 Playwright 预装浏览器，请设置 `CHROMIUM_PATH` 指向可用的 Chromium/Chrome；`BASE_URL` 可覆盖测试地址。
- 系统自带浏览器若以禁用 GPU 的模式启动（例如 `--disable-gpu --use-gl=disabled`）会拿不到 WebGL 上下文，此时页面按设计进入降级模式；真实 3D 渲染与截图请用上面的 Playwright 方式。

## 数据来源与声明

- 玩家档案：Mojang API（`api.mojang.com` / `sessionserver.mojang.com`）为主，PlayerDB（`playerdb.co`）仅在 Mojang 不可用时回退。
- 贴图：Mojang 官方纹理服务器 `textures.minecraft.net`（部分披风纹理以 `application/octet-stream` 返回，后端按 PNG 魔数验证并缓存）。
- 3D 模型与披风/鞘翅几何来自 `skinview3d` 与 `three.js`。
- 本项目为非官方工具，仅用于皮肤预览与学习，与 Mojang / Microsoft 无关；只读取公开档案，不保存玩家数据。
# vendor — Minecraft 玩家皮肤素材包

本目录收录了 3 名 Java 版玩家的官方皮肤素材、模型样式说明与透明底 3D 预览，供查询器离线使用或作为示例素材。

档案与贴图抓取时间：**2026-12-21**（UTC）。贴图均直接来自 `textures.minecraft.net`，保留原始字节，未做重采样或压缩。

## 玩家一览

| 目录 | 玩家名 | UUID | 模型样式 | 皮肤 PNG | 披风 PNG | 3D 预览 |
| --- | --- | --- | --- | --- | --- | --- |
| [`playmoremc/`](playmoremc/) | PlayMoreMC | `6a355572-6c9c-4a37-8009-56542ce68509` | Slim 细臂（3 px） | 64×64 · 3397 B | 64×32 · 1188 B | [preview.png](playmoremc/preview.png) |
| [`khalil_ntonia/`](khalil_ntonia/) | Khalil_ntonia | `e1f0a334-98cc-460c-b8fe-808ad2da328d` | Slim 细臂（3 px） | 64×64 · 1338 B | 64×32 · 926 B | [preview.png](khalil_ntonia/preview.png) |
| [`fm_google/`](fm_google/) | Fm_Google | `feb14c28-0a02-41e9-840b-510a16815c2d` | Slim 细臂（3 px） | 64×64 · 1457 B | 64×32 · 797 B | [preview.png](fm_google/preview.png) |

> 查询时玩家名不区分大小写，目录名使用小写；档案中的规范写法为 `PlayMoreMC`、`Khalil_ntonia`、`Fm_Google`。

## 每个玩家目录里有什么

| 文件 | 说明 |
| --- | --- |
| `skin.png` | 官方原始皮肤贴图（64×64 RGBA，现代 64×64 格式）。 |
| `cape.png` | 官方披风贴图（64×32 RGBA）。3 名玩家当前均已装备披风，因此各自都有对应文件。 |
| `style.md` | 样式说明：手臂模型、模型判定来源、贴图规格、披风/鞘翅情况、主色板与视觉特征。 |
| `preview.png` | 由本项目 3D 舞台导出的透明底角色预览（1200×1600 RGBA，45° 主视角、站立、披风开启）。 |

另外根目录的 [`index.json`](index.json) 是机器可读清单，包含每名玩家的 UUID、样式、文件路径、原始纹理 URL、文件大小、尺寸与 SHA-256 校验值。

## 快速查看

- 在查询器里搜索 `PlayMoreMC`、`Khalil_ntonia` 或 `Fm_Google`，即可看到与 `preview.png` 一致的 3D 效果。
- 离线使用时，可直接读取 `index.json` 中的 `skin.file`、`cape.file`（可能为 `null`）与 `preview.file`。
- 想自己渲染鞘翅，可以使用 `playmoremc/skin.png` 与 `playmoremc/cape.png`：PlayMoreMC 没有独立 ELYTRA 贴图，本项目按 `skinview3d` 的规则取披风贴图中的 10×20 翼面区域展开鞘翅。

## 文件校验

| 文件 | SHA-256 |
| --- | --- |
| `playmoremc/skin.png` | `35b924e5408b198fcae5c58fd4127039ea043c6f6684ab3d0af3d9e6c966bf20` |
| `playmoremc/cape.png` | `a91edf44989b415a12dc0599e7fbb2e07295ad82d351ec601249bb63668709a3` |
| `playmoremc/preview.png` | `abe3a7b73d823d5a2def9a8c1a587f7200f96d689270db0daf78ee2c920d76fd` |
| `khalil_ntonia/skin.png` | `a20ec09b67d682a60605b0112e91861bd5dffa461fe80e52a096ec5f6a4afd76` |
| `khalil_ntonia/cape.png` | `77065df71efe39771d3af4832ed62803c551772cc2f78e744d52822ae949f6c6` |
| `khalil_ntonia/preview.png` | `971495ffdd2570b3b5c39e06dceb42b46ca1c7572eb1beff4df4e29e1b0347da` |
| `fm_google/skin.png` | `6071960e03254b451a63cb6d2da2dab422a5eee79db2540259364d0ed467f350` |
| `fm_google/cape.png` | `36c98d675068807a423e25444336ef118aae9d4983b57ff9de236b1737ef8d1e` |
| `fm_google/preview.png` | `4f20317986f9bf5a831b1fb4ddbc31bdb83fc8c3411fa5d943e865ff93d16f7d` |

> 2026-12-21 修正记录：较早一次抓取时 PlayerDB 缓存尚未包含 `Khalil_ntonia` 与 `Fm_Google` 的披风字段，导致披风被漏记。现在查询器会优先采用 Mojang 官方档案，并兼容披风纹理以 `application/octet-stream` 返回的情况，三人的 `cape.png` 与 `preview.png` 均已补齐并重新导出。

素材版权归各玩家与 Mojang / Microsoft 所有，此处仅作为公开档案的预览与学习素材使用。
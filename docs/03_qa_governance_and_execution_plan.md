# 质量控制标准、冻结接口契约与多 Agent 交付手册（QA & Execution Governance）

> **项目名称（暂定）**：《裂隙寻晶 / Rift Quarry》  
> **独立工程目录**：`C:\Users\wangx\.gemini\antigravity\scratch\mr-rift-mining`（全新独立目录，零跨项目耦合）  
> **文档角色**：本项目最高工程质量红线与多 Agent 协同治理手册。所有承接里程碑的执行 Agent 在编码、自测与提审时，必须 100% 遵守本手册条款。

---

## 一、三方治理架构与研发门禁工作流

本项目严格采用 **「老板（终审拍板）+ 总设计师/质量控制师（统筹把关）+ 执行 Agent（按单施工）」** 分级模式：
- **老板（User）**：把握产品核心直觉与创意方向，并在每个里程碑通过 Quest 3S 真机体验做最终拍板。
- **总设计师 / 质量控制师（Lead Director & QA）**：负责设计冻结、Shader 与美术审美校准、公共契约 `src/types/contracts.ts` 锁定与哈希核对、分阶段派单、源码深度审计、桌面实拍截图肉眼审稿以及真机问题转译。
- **执行 Agent（Worker Agents）**：严格在当期里程碑（M1/M2/M3/M4）规定的文件边界内施工，**严禁擅自修改冻结契约、严禁偷换画风、严禁跳过门禁截图验收**。

```mermaid
flowchart TD
    A["总设计师派单<br/>(里程碑施工令 + 冻结契约哈希)"] --> B["执行 Agent 实现<br/>(限定目录与性能红线)"]
    B --> C["Gate 1: 自动化静态门禁<br/>(typecheck / vitest / build / audit-assets / 契约哈希)"]
    C -->|未通过| B
    C -->|通过| D["Gate 2: 桌面模拟器实拍自检<br/>(?sim=1 & ?showcase=1 截图 + HUD性能读数)"]
    D -->|画风跑偏或超预算| B
    D -->|通过| E["提交《标准交付验收单》"]
    E --> F{"总控官深度审计<br/>(肉眼审图 + 源码审计 + 独立重跑Gate 1)"}
    F -->|打回附缺陷单| B
    F -->|准予放行| G["启动局域网 HTTPS 服务"]
    G --> H["Gate 3: 老板 Quest 3S 真机体验验收"]
    H -->|提出手感/视觉微调| I["总控官转译为定向修复单"]
    I --> B
    H -->|验收通过| J["放行下一里程碑"]
```

---

## 二、Quest 3S WebXR 硬性性能红线（Hard Budgets）

Meta Quest 3S（Snapdragon XR2 Gen 2 + 菲涅尔镜片 + Meta Quest Browser）运行 `immersive-ar` 彩色透视 + 单通道 Stencil 立体传送门，必须严格执行以下红线：

| 指标 | MR 主玩法上限（墙/桌/地/天） | VR 矿车高潮上限 | 检测方式 |
| :--- | :---: | :---: | :--- |
| **目标帧率** | 稳定 **72 / 90 FPS** | 稳定 **72 / 90 FPS** | 真机实测 + 桌面 HUD |
| **DrawCalls（每帧）** | **≤ 50** | **≤ 65** | `renderer.info.render.calls` |
| **同屏三角面数** | **≤ 55,000** | **≤ 85,000** | `renderer.info.render.triangles` |
| **同屏 Stencil 传送门** | **最多 1 个大型洞窟门**（新画平滑替换旧门）+ 1 个无遮挡桌面信标 | 0（全 VR 切换） | 场景节点审计 |
| **总静态资源体积** | 全部资产（模型/纹理/音频）≤ **12 MiB**（确保网页秒开） | 同左 | `npm run audit:assets` |
| **贴图单张分辨率** | 笔触噪点/细节图 ≤ **512²**，无重型 2K 写实 PBR 贴图 | 同左 | `npm run audit:assets` |

### 6 条不可逾越的工程禁令
1. **禁止引入重型物理引擎**：严禁引入 Ammo.js、Rapier、Cannon-es 等 WASM/JS 物理引擎；碎矿弹跳、星光丝带吸附、回旋晶镐、晶蝠轨迹全部采用轻量解析数学 + 对象池 `InstancedMesh`。
2. **禁止全屏后处理 Pass**：严禁在 XR 渲染管线中挂 `EffectComposer`、全屏 `UnrealBloomPass`、全屏 `KuwaharaPass` 或多盏实时阴影灯（`castShadow` 实时阴影全禁）。所有三渲二柔阶梯、发光晶核与星芒效果均在单 Pass 自定义 Shader 内完成！
3. **禁止渲染循环内产生垃圾回收（Zero-GC Render Loop）**：`setAnimationLoop` 回调内严禁 `new THREE.Vector3()`、`new THREE.Matrix4()`、`new THREE.Color()` 或临时数组分配；所有运算复用模块级预分配临时变量，碎矿/粒子全部走固定容量对象池。
4. **必须单通道 Stencil 传送门**：初始化 `WebGLRenderer({ alpha: true, stencil: true, antialias: true })`；通过 `renderOrder` 单遍完成（遮罩写入 `1` → 洞内场景 `EqualStencilFunc` → 门环与前景工具/手套正常渲染），MR 模式下必须保持 `scene.background = null` 且 `clearAlpha = 0`。
5. **Web Audio 必须在首次用户手势内解锁**：`AudioContext.resume()` 绑定至“进入 MR / 开始冒险”按钮点击事件，杜绝浏览器静音拦截。
6. **严禁要求严格房间扫描才能画圈**：WebXR `plane-detection` 仅作可选软吸附加分项；无扫描数据或未命中的区域 **100% 允许在空间任意位置自由画圈并自动成门，绝不向玩家报“平面无效”**！

---

## 三、三层质量门禁标准（含手工三渲二审美防线）

### Gate 1：自动化工程门禁（全部 0 错误方可提审）
- `npm run typecheck`：`tsc --noEmit`（开启 `strict: true`、`noUncheckedIndexedAccess: true`）0 报错。
- `npm run test`：Vitest 单元测试 100% 通过（覆盖自由画圈平面拟合、四平面语义判定、矿脉伤害与防砸墙共振、6 大宝石收集与四幕剧情状态机、矿车轨道曲率与零侧翻断言、存档读写与损坏回退）。
- `npm run build`：Vite 生产构建成功，无循环依赖警告，静态产物可直接部署至 Cloudflare Pages / GitHub Pages。
- `npm run audit:assets`：资源体积、格式、三角面预算全部 `PASS`。
- **契约防篡改核验**：`src/types/contracts.ts` 的 SHA-256 哈希与总控官锁定的基准值逐字一致。

### Gate 2：桌面模拟器肉眼审美门禁（严防“AI 塑料感 / 生硬黑描边”）
执行 Agent 交付时必须附上以下真实运行截图（由 Playwright/Chromium 无头截取或实机录制，附带实时 DrawCall / Triangles HUD）：
- `?sim=1` 墙面明窟/暗窟实景截图（验证无黑描边、低对比度透气暗部、矿工手套与工具画风统一、宝石明显优于背景成为视觉主角）；
- `?showcase=1` 独立道具与 6 大主角宝石陈列审阅图（逐项检视宝石内部视差流光、矿工手套与极简晶锤/光索器/矿车建模干净度）。

> [!WARNING]
> **总控官一票否决项（审美红线）**：凡出现以下任意一项，直接打回重做：
> 1. 岩壁、手套或工具出现**生硬粗黑漫画描边**；
> 2. 洞窟阴影出现**死黑一片**（缺乏冷青/紫灰透气染色）；
> 3. 画面整体像**过曝荧光霓虹或油亮塑料玩具**，失去塞尔达/物语系温润哑光手工质感；
> 4. 手套出现明显性别化/写实恐怖谷特征，或与晶锤/场景画风割裂。

### Gate 3：Quest 3S 真机验收清单（老板佩戴实测）
- **连接便捷性**：局域网 HTTPS 地址可正常打开并一键进入 `immersive-ar` 彩色透视。
- **零门槛交互**：首次画圈 10 秒内成功开洞；无需扫描房间也不报错；所指之处即刻高光并给出极简提示。
- **立体与舒适度**：探头看墙洞/低头看地井具清晰双目视差；敲矿不需贴近现实墙壁（共振安全距离生效）；矿车高潮环节平稳无眩晕。
- **手部与视听沉浸**：矿工手套尺寸贴合双手自然舒适；敲矿五声音阶与震动清脆上头；星尘粒子飘过眼前自然通透。

---

## 四、冻结核心 TypeScript 接口契约（`src/types/contracts.ts`）

> **M0 已正式落盘并锁定！**
> - **唯一真相源（Single Source of Truth）**：`src/types/contracts.ts`
> - **锁定 SHA-256 哈希**：`D08298EB1D728C47CFC3097B7E3F27DB1F4EF3DAC51D2527E008237493590F3A`（同步记录于 `docs/M0_FREEZE_MANIFEST.md`）
> - 后续 M1～M4 所有执行 Agent 必须直接 import `src/types/contracts.ts` 中的类型、常量（`GEM_IDS`、`KEYSTONE_GEM_IDS`、`PERF_BUDGETS`）、工厂函数（`createInitialAdventureSave`）与服务接口（`ICircleGestureRecognizer`、`IPortalRenderer`、`IMiningAdventureEngine`、`IMinecartTrackController`、`IAudioHapticsFeedback`），**一字不得私自修改**！

---

## 五、M0 → M4 全阶段里程碑派单规划

| 里程碑 | 施工核心目标 | 关键交付与 Gate 检验重点 |
| :--- | :--- | :--- |
| **M0 · 总控立项与基线冻结（已完成）** | 老板与总控官共同确立手工三渲二画风基准、1 小时四幕设计、性能红线与独立目录，落盘 `docs/`、`docs/references/` 与锁哈希的 `src/types/contracts.ts`。 | `contracts.ts` 哈希锁定、规范与 4 张视觉参考图齐全，签发 M1 施工令。 |
| **M1 · 工程底座、手工三渲二画风与破壁原型** | 搭建 Vite+TS+Three.js+HTTPS 局域网脚手架（`package.json`、`vite.config.ts`、`tsconfig.json`、`audit-assets.mjs`、`start-dev.cmd`）；严格遵守冻结 `contracts.ts`；实现**无报错自由画圈拟合器 + 单通道 Stencil 墙面传送门**；落地 `HandcraftedCelRockShader`（无黑边、透气染色暗部、水粉笔触）、`HeroCrystalShader`、`SparkleMoteField`、**全指中性矿工手套**与极简晶锤/光索器；提供 `?sim=1` 模拟器与 `?showcase=1` 道具陈列室。 | **画风定生死关！** 肉眼严审无黑描边、透气染色暗部、全指手套与工具统一性、6 大宝石内部特效，并在 Quest 3S 真机亲测画圈破壁立体视差。 |
| **M2 · 敲矿爽感闭环、桌面信标与核心大脑** | 实现 `IMiningAdventureEngine` 完整四幕状态机与 100% 单测；实现**右手晶锤挥速测算 + 离墙 40cm 安全共振碎矿 + 对象池碎块飞溅**；实现**Web Audio 五声音阶晶体声学 + 手柄震动**；实现**左手光索辅助瞄准连吸宝石**；落地**桌面全息地形信标**（展示已收集宝石与 3 枚主矿指引）。 | 在 Quest 3S 完整爽玩第一幕与桌面联动，验证“10 秒上手、零挫败、敲矿吸宝极度解压”。 |
| **M3 · 四平面空间魔术与天花板晶怪激战** | 落地**地面画圈（雾霭深井垂钓 + 回旋晶镐）**与**天花板画圈（午夜星穹裂隙）**；实现动画三渲二风格的**水晶蝙蝠与星晶小蛛**行为与脉冲射击爆宝循环；落地 2 档工具特效升级（三叉连吸光索 + 蓄力震荡晶锤）。 | 完整打通墙/桌/地/天四平面语义魔术与房间虚实打怪掉宝，验证 DrawCall 严守 ≤ 50 红线。 |
| **M4 · 矿车过山车高潮、1 小时引导与免费上线** | 落地**星门跃入平滑过渡** + **全 VR 棱角木铜探险矿车过山车**（`CatmullRomCurve3` 严格 0° 侧翻 + 弯道柔光暗角 + 沿途脉冲射击与磁力狂吸宝石雨 + 地心月光主晶结局）；落地**桌面永久个人宝石陈列展台**；完善全流程极简无压新手引导；产出静态构建包与一键免费部署文档（Cloudflare Pages / GitHub Pages / itch.io）。 | 老板佩戴 Quest 3S 完整通关 45～60 分钟流程，验收无眩晕、无卡顿、可直接发公网链接分享！ |

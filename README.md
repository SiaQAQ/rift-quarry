# 裂隙寻晶 · Rift Quarry

面向 Meta Quest 3S（兼顾全平台 WebXR 头显）的免费轻量级 MR/VR 空间寻宝冒险网页游戏，采用《塞尔达 / 怪物猎人物语》系手工三渲二画风（无黑描边、透气染色暗部、手绘水粉笔触 + 高特效内部视差主角宝石）。

## 在线试玩（GitHub Pages）

- **Quest 3S / WebXR MR 入口**：https://siaqaq.github.io/rift-quarry/
- **电脑桌面模拟器**：https://siaqaq.github.io/rift-quarry/?sim=1
- **美术资产陈列室**：https://siaqaq.github.io/rift-quarry/?showcase=1

## 换电脑快速克隆与开发

环境要求：**Node.js 22.12+**、**Git**。

```bash
git clone https://github.com/SiaQAQ/rift-quarry.git
cd rift-quarry
npm ci
npm run dev
```

常用门禁验证命令：

```bash
npm run typecheck     # TypeScript 严格类型检查
npm run test          # Vitest 单元测试（101 项）
npm run build         # 生产包构建（输出至 dist/）
npm run audit:assets  # 冻结契约 SHA-256 与双眼性能预算审计
```

## 当前版本操作说明（M3）

| 操作 | Meta Quest 3S | 桌面模拟器 (`?sim=1`) |
| :--- | :--- | :--- |
| 自由画圈开裂隙 | 右手侧握（Grip）按住画圈 | 先按 `1 / 2 / 3 / 4` 切换墙/桌/地/天，再鼠标左键拖圈 |
| 敲矿与二阶蓄力 | 右手扳机（Trigger）+ 向前轻挥 | 点击矿簇或按 `F / 空格`（二阶可长按蓄力） |
| 回旋投锤 | 右手扳机 + 向下/远距快速甩挥 | 瞄准后按 `T` |
| 光索吸宝 / 晶怪脉冲射击 | 左手扳机（Trigger）按住 | 按住 `E` 或鼠标右键 |
| 掌心托握赏玩宝石 | 左手侧握（Grip）按住转腕 | 按住 `V` 并移动鼠标旋转 |
| 桌面信标 & 切换明暗 | 桌面画小圈；右扳机点徽记或按左手 `X` | 桌面画圈或轻按 `D`；点徽记或按 `B` |

## 项目结构与总控文档

- `docs/`：M0 冻结清单、设计书、美术与 Shader 规范、QA 治理手册与 `references/` 视觉参考图
- `src/types/contracts.ts`：冻结核心契约（受 `.gitattributes` 字节保护，SHA-256 锁定）
- `src/`：核心 WebXR、单通道 Stencil 传送门、手工三渲二着色器、程序化资产、四平面采矿战斗玩法与 Web Audio 合成
- `tests/`：Vitest 单元测试（含全 `src/` Zero-GC AST 扫描）
- `.github/workflows/deploy.yml`：推送 `main` 后自动执行门禁并部署 GitHub Pages

# M0 基线冻结清单（M0 Freeze Manifest）

- **项目代号**：《裂隙寻晶 / Rift Quarry》
- **冻结日期**：2026-12-13
- **独立工程根目录**：`C:\Users\wangx\.gemini\antigravity\scratch\mr-rift-mining`
- **M0 阶段职责**：总控立项、手工三渲二画风定调、四幕 1 小时体验设计、Quest 3S 性能红线与公共 TypeScript 契约锁定（由老板与总设计师/质量控制师共同签发，完成即放行 M1）。

## 已锁定冻结资产与哈希

| 文件路径 | 冻结等级 | SHA-256 哈希 |
| :--- | :---: | :--- |
| `src/types/contracts.ts` | **严格冻结（禁止修改）** | `D08298EB1D728C47CFC3097B7E3F27DB1F4EF3DAC51D2527E008237493590F3A` |
| `docs/01_master_design_document.md` | 总控设计基准 | 受总控官维护 |
| `docs/02_art_and_shader_bible.md` | 美术与 Shader 基准 | 受总控官维护 |
| `docs/03_qa_governance_and_execution_plan.md` | QA 门禁与执行手册 | 受总控官维护 |
| `docs/references/01_four_portals_overview.jpg` | 四平面空间全景参考 | 视觉基准图 |
| `docs/references/02_mr_cavern_benchmark.jpg` | MR 破壁手工三渲二参考 | 视觉基准图（实机严禁黑边+全指手套） |
| `docs/references/03_vr_minecart_benchmark.jpg` | 第四幕矿车高潮参考 | 视觉基准图（实机严禁黑边+全指手套） |
| `docs/references/04_gems_and_props_sheet.jpg` | 6 大宝石与工具设定板 | 视觉基准图（实机严禁黑边+全指手套） |

## 阶段总览（M0 → M4）

- **M0（已完成）**：总控设计冻结、基准图归档、核心契约 `src/types/contracts.ts` 落盘锁哈希。
- **M1（即将派单）**：工程脚手架 + 无黑边手工三渲二画风定调 + 全指矿工手套与工具 + 6 大特效宝石陈列 + 自由画圈单通道 Stencil 破壁原型（含 `?sim=1` 与 `?showcase=1`）。
- **M2（待 M1 过审后放行）**：敲矿共振爽感 + 五声音阶音频/震动 + 光索吸宝 + 桌面全息信标 + 四幕核心状态机全单测。
- **M3（待 M2 过审后放行）**：地面雾霭深井 + 天花板星穹裂隙 + 晶蝠/晶蛛入侵房间射击爆宝 + Tier 2 工具升级。
- **M4（待 M3 过审后放行）**：全 VR 防晕矿车过山车高潮 + 桌面永久宝石展台 + 1 小时新手引导打磨 + 免费公网部署。

## 里程碑验收签收记录

- **M1 验收签收（2026-12-18 · 正式通过）**：
  - Gate 1 自动化门禁与 `contracts.ts` SHA-256 独立复核全绿（`D08298EB1D728C47CFC3097B7E3F27DB1F4EF3DAC51D2527E008237493590F3A`）。
  - Gate 2 四张 1920×1080 实拍图肉眼审稿通过（9.8 / 10）。
  - Gate 3 老板 Quest 3S 真机终审通过：画风、立体感、画圈顺滑度、全指手套姿态与 FPS 均获好评。
  - **老板新增产品方向记录**：将**晨曦明窟（开灯）**定调为「手动探索模式（敲击共振 + 光索收获）」，将**幽蓝矿道（关灯/铁轨）**顺势演进为「矿车打怪模式（移动射击 + 光索收集）」。M2 先夯实敲击、光索、声学震动、桌面信标与核心状态机底座。

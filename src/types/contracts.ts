/**
 * 《裂隙寻晶 / Rift Quarry》核心冻结接口契约（M0 Freeze）
 *
 * 严禁任何执行 Agent 未经总控官书面变更单擅自修改本文件！
 * 每次提审 Gate 1 必须核验本文件的 SHA-256 哈希与 M0_FREEZE_MANIFEST.md 一致。
 */

export type Vec3Tuple = readonly [number, number, number];
export type QuatTuple = readonly [number, number, number, number];

/** 四类现实空间平面语义 */
export type SurfaceKind = 'wall' | 'desk' | 'floor' | 'ceiling';

/** 五大梦幻矿坑主题（含明暗双极） */
export type BiomeId =
  | 'sunlit_canyon'      // 第一幕：晨曦斜光冰晶明窟（明亮）
  | 'twilight_mine'      // 支线/交替：冷暖对比幽蓝矿道（半暗暖光）
  | 'misty_shaft'        // 第二幕：地面雾霭深井（半暗暖光）
  | 'starlight_dome'     // 第三幕：天花板午夜星穹窟（幽暗强荧光）
  | 'crystal_cathedral'; // 第四幕：全 VR 晶窟矿车大圣殿（暗到明高潮）

/** 6 大主角特效宝石（高精细度与专属内部 Shader） */
export type GemId =
  | 'prism_quartz'      // 虹光棱晶（晨曦明窟常见）
  | 'honey_citrine'     // 晨曦蜜黄晶（墙洞/深井常见）
  | 'nebula_amethyst'   // 星云紫晶（主线密钥 #1 · 墙洞深层）
  | 'aurora_emerald'    // 极光海绿晶（主线密钥 #2 · 地面深井）
  | 'star_sapphire'     // 午夜星蓝宝（主线密钥 #3 · 天花板晶怪掉落）
  | 'heart_moonstone';  // 地心月光主晶（第四幕矿车终点终极珍藏）

export const GEM_IDS: readonly GemId[] = [
  'prism_quartz',
  'honey_citrine',
  'nebula_amethyst',
  'aurora_emerald',
  'star_sapphire',
  'heart_moonstone',
] as const;

export const KEYSTONE_GEM_IDS: readonly GemId[] = [
  'nebula_amethyst',
  'aurora_emerald',
  'star_sapphire',
] as const;

export type ActId = 1 | 2 | 3 | 4;
export type ToolTier = 1 | 2;
export type HandSide = 'left' | 'right';
export type ComfortSpeed = 'standard' | 'gentle';

/** 运行会话模式 */
export type XRSessionModeState =
  | 'idle'
  | 'desktop_sim'
  | 'showcase'
  | 'mr_passthrough'
  | 'vr_cathedral';

/** Quest 3S 硬性性能红线常量 */
export const PERF_BUDGETS = {
  MR_MAX_DRAW_CALLS: 50,
  VR_MAX_DRAW_CALLS: 65,
  MR_MAX_TRIANGLES: 55_000,
  VR_MAX_TRIANGLES: 85_000,
  MAX_ACTIVE_CAVE_PORTALS: 1,
  MAX_TOTAL_ASSET_BYTES: 12 * 1024 * 1024,
  MAX_TEXTURE_DIMENSION: 512,
} as const;

/** 自由画圈拟合结果（永不抛错；失败仅返回 reason 供柔和光点引导） */
export interface CircleGestureResult {
  readonly accepted: boolean;
  readonly reason?: 'too_small' | 'not_closed';
  readonly center: Vec3Tuple;
  readonly normal: Vec3Tuple;
  readonly radius: number;
  readonly surfaceKind: SurfaceKind;
  readonly snappedToPlane: boolean;
}

/** 激活中的传送门描述 */
export interface PortalDescriptor {
  readonly id: string;
  readonly surfaceKind: SurfaceKind;
  readonly biome: BiomeId;
  readonly center: Vec3Tuple;
  readonly normal: Vec3Tuple;
  readonly radius: number;
  readonly openProgress: number; // 0..1 展开动画进度
  readonly isGrandStarGate: boolean;
}

/** 可挖掘矿脉节点状态 */
export interface MineableNodeState {
  readonly id: string;
  readonly gemId: GemId;
  readonly maxHp: number;
  readonly hp: number;
  readonly position: Vec3Tuple;
  readonly isKeystone: boolean;
  readonly fractured: boolean;
}

/** 房间/天穹晶怪状态（第三、四幕） */
export interface CritterState {
  readonly id: string;
  readonly kind: 'crystal_bat' | 'crystal_spider';
  readonly hp: number;
  readonly rewardGem: GemId;
  readonly position: Vec3Tuple;
  readonly alive: boolean;
}

/** 版本化轻量存档（localStorage，支持损坏回退与一键重置） */
export interface AdventureSaveV1 {
  readonly version: 1;
  readonly currentAct: ActId;
  readonly hammerTier: ToolTier;
  readonly grappleTier: ToolTier;
  readonly gemCounts: Readonly<Record<GemId, number>>;
  readonly keystonesUnlocked: readonly GemId[];
  readonly minecartCompleted: boolean;
  readonly comfortSpeed: ComfortSpeed;
}

/** 实时性能预算监控快照 */
export interface PerfBudgetSnapshot {
  readonly fps: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly activePortals: number;
  readonly withinBudget: boolean;
}

/** 构造全新初始存档（纯函数） */
export function createInitialAdventureSave(): AdventureSaveV1 {
  return {
    version: 1,
    currentAct: 1,
    hammerTier: 1,
    grappleTier: 1,
    gemCounts: {
      prism_quartz: 0,
      honey_citrine: 0,
      nebula_amethyst: 0,
      aurora_emerald: 0,
      star_sapphire: 0,
      heart_moonstone: 0,
    },
    keystonesUnlocked: [],
    minecartCompleted: false,
    comfortSpeed: 'standard',
  };
}

/** 自由画圈拟合器契约 */
export interface ICircleGestureRecognizer {
  beginStroke(worldPoint: Vec3Tuple): void;
  appendPoint(worldPoint: Vec3Tuple): void;
  finishStroke(headHeightY: number, viewerPos: Vec3Tuple): CircleGestureResult;
  reset(): void;
}

/** 单通道 Stencil 传送门渲染契约 */
export interface IPortalRenderer {
  openPortal(descriptor: PortalDescriptor): void;
  closePortal(surfaceKind: SurfaceKind): void;
  setActiveBiome(biome: BiomeId): void;
  getActiveCavePortal(): PortalDescriptor | null;
  getDeskBeacon(): PortalDescriptor | null;
  update(dt: number, elapsed: number): void;
}

/** 核心游戏进程与数值状态机契约（纯逻辑可单元测试） */
export interface IMiningAdventureEngine {
  getState(): AdventureSaveV1;
  registerGemCollected(gemId: GemId, amount?: number): {
    readonly newlyUnlockedAct?: ActId;
    readonly upgradedTool?: 'hammer' | 'grapple';
    readonly starGateReady: boolean;
  };
  canOpenSurface(surface: SurfaceKind): boolean;
  completeMinecartRun(): AdventureSaveV1;
  setComfortSpeed(speed: ComfortSpeed): void;
  serialize(): string;
  hydrate(raw: string | null): AdventureSaveV1;
  resetProgress(): AdventureSaveV1;
}

/** 矿车轨道防晕控制器契约 */
export interface IMinecartTrackController {
  startRun(speedMode: ComfortSpeed): void;
  update(dt: number): {
    readonly position: Vec3Tuple;
    readonly quaternion: QuatTuple;
    readonly progress: number; // 0..1
    readonly vignetteStrength: number; // 0..0.45 弯道防晕柔光暗角
    readonly finished: boolean;
  };
  getMaxAbsRollRadians(): number; // 单测硬断言：必须严格 === 0
}

/** 声学与震动反馈契约（Web Audio 五声音阶 + WebXR Haptics） */
export interface IAudioHapticsFeedback {
  unlockFromGesture(): Promise<void>;
  playStrike(comboStep: number, fractured: boolean, hand: HandSide): void;
  playGemCollect(chainIndex: number, gemId: GemId, hand: HandSide): void;
  playPortalOpen(surface: SurfaceKind): void;
  pulseDrawStroke(hand: HandSide): void;
}

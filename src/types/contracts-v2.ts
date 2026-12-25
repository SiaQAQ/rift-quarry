/**
 * 《裂隙寻晶 / Rift Quarry》V2 扩展类型契约（Phase 1）
 *
 * 严格保持 src/types/contracts.ts 原封不动（SHA-256 冻结），
 * 所有 V2 新增的明暗双相、定时潮汐、脱手回旋锤、极速涡流与轻体感/舒适设置类型统一定义在此文件。
 */

/** 明暗双相状态：☀ 开灯（日光相） / 🌙 关灯（荧光夜相） */
export type LightPhase = 'day' | 'night'

/** 矿脉明暗与隐藏特性 */
export type OrePhaseTrait =
  | 'neutral'     // 常规矿脉（明暗皆可击碎）
  | 'day_only'    // 日光折射矿（开灯 ☀ 显形可破）
  | 'night_only'  // 暗处荧光隐形矿（关灯 🌙 发光显形）
  | 'dual_shell'  // 双相霜壳矿（先开灯 ☀ 融壳，再关灯 🌙 破荧光核）
  | 'tide_flash'  // 潮汐闪现矿（明暗潮汐翻相瞬间闪现高额爆宝）

/** 晶怪明暗护盾类型 */
export type CritterShieldKind =
  | 'none'          // 无护盾
  | 'shadow_shield' // 暗影盾（关灯时护体，开灯 ☀ 破盾，或蓄力/弹反破盾）
  | 'flare_shell'   // 耀斑壳（开灯时护体，关灯 🌙 显弱点，或蓄力/弹反破盾）

/** 脱手掷锤类型 */
export type ThrowKind = 'normal' | 'charged' | 'perfect_catch' | 'dodge_crit'

/** 轻体感互动动作 */
export type BodyPoseAction = 'none' | 'duck' | 'lean_left' | 'lean_right' | 'hop' | 'peek'

/** 洞穴可闪避/可弹反威胁 */
export type HazardKind = 'critter_orb' | 'mist_sweep' | 'shockwave_ring'

/** 舒适/坐姿模式持久化配置（localStorage 独立键，兼容 AdventureSaveV1） */
export interface ComfortSettingsV2 {
  readonly seatedMode: boolean
}

export const COMFORT_STORAGE_KEY_V2 = 'rift-quarry.comfort.v2'

/** Phase 1 核心玩法调优常量 */
export const V2_PHASE1_CONFIG = {
  /** 轻甩脱手速度阈值（m/s，前甩/斜甩/下甩皆可，手感轻盈） */
  LIGHT_FLICK_SPEED: 0.48,
  /** 蓄力破甲掷按住时长（秒） */
  CHARGE_ARMOR_PIERCE_SECONDS: 0.4,
  /** 接锤连段完美时机窗口（秒） */
  PERFECT_CATCH_WINDOW_SECONDS: 0.52,
  /** 极速磁吸涡流同时吸附上限：T1=4，T2=8 */
  VORTEX_PULL_LIMIT_T1: 4,
  VORTEX_PULL_LIMIT_T2: 8,
  /** 极速磁吸飞行时长（秒，0.15–0.22s） */
  VORTEX_FLIGHT_T1: 0.21,
  VORTEX_FLIGHT_T2: 0.16,
  /** 洞穴定时明暗潮汐：预警时长与闪现窗口（秒） */
  TIDE_WARNING_SECONDS: 3.0,
  TIDE_FLASH_WINDOW_SECONDS: 10.0,
  /** 轻体感判定阈值（米） */
  DUCK_DELTA_Y: -0.22,
  HOP_DELTA_Y: 0.14,
  LEAN_DELTA_X: 0.16,
  /** 成功闪避后触发的灵感充能时长（秒） */
  DODGE_INSPIRE_SECONDS: 0.8,
} as const

/** 洞穴定时明暗潮汐只读快照 */
export interface TideSnapshot {
  readonly enabled: boolean
  readonly phase: LightPhase
  readonly countdown: number
  readonly warning: boolean
  readonly warningProgress: number // 0..1（最后 3 秒呼吸预警进度）
  readonly flashWindow: number     // >0 时潮汐闪现矿处于高光可破窗口
  readonly cycleCount: number
}

/** 轻体感与坐姿辅助输入 */
export interface VirtualBodyInput {
  duck: boolean
  hop: boolean
  lean: -1 | 0 | 1
  peek: boolean
}

/** 轻体感状态只读快照 */
export interface BodyMotionSnapshot {
  readonly calibrated: boolean
  readonly baselineEyeY: number
  readonly headDeltaY: number
  readonly headDeltaSide: number
  readonly isDucking: boolean
  readonly isHopping: boolean
  readonly leanDir: -1 | 0 | 1
  readonly isPeeking: boolean
  readonly dodgeBuffTimer: number
  readonly dodgeCount: number
  readonly seatedMode: boolean
  readonly virtualOffsetY: number
  readonly virtualOffsetSide: number
}

export function createDefaultComfortSettings(): ComfortSettingsV2 {
  return { seatedMode: false }
}

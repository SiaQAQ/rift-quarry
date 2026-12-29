/**
 * 《裂隙寻晶 / Rift Quarry》V2 扩展类型契约（Phase 1 + Phase 2）
 *
 * 严格保持 src/types/contracts.ts 原封不动（SHA-256 冻结），
 * 所有 V2 新增的明暗双相、定时潮汐、脱手回旋锤、极速涡流、轻体感/舒适设置、
 * 30 种矿物、12 件 3D 古代遗物、8 种晶怪、4 套涂装、12 关任务战役、
 * 4 阶工坊与 3D 私人收藏室存档结构统一定义在此文件。
 */

import type { AdventureSaveV1, GemId, SurfaceKind } from './contracts'
import { createInitialAdventureSave } from './contracts'

// ============================================================================
// Phase 1 Types & Config (kept 100% backward-compatible)
// ============================================================================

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

// ============================================================================
// Phase 2 Types: 30 Minerals, 12 3D Relics, 8 Critters, 4 Skins, 12 Missions,
// 4-Tier Workshop, 3D Private Gallery, and AdventureSaveV2
// ============================================================================

export const SAVE_STORAGE_KEY_V2 = 'rift-quarry.adventure.v2'

/** 矿物稀有度分层（普通 8 / 稀有 10 / 珍奇 8 / 传说 4 = 30 种） */
export type MineralRarity = 'common' | 'rare' | 'exotic' | 'legendary'

/** 矿物刷新条件 */
export type MineralDropCondition = 'any' | 'day' | 'night' | 'tide' | 'peek' | 'deep'

/** 30 种矿物唯一标识（包含 6 大主角宝石） */
export const MINERAL_IDS = [
  // 普通（8 种）
  'prism_quartz',
  'honey_citrine',
  'mist_calcite',
  'sun_amber_ore',
  'moss_agate',
  'slate_pyrite',
  'dew_feldspar',
  'rose_halite',
  // 稀有（10 种）
  'frost_fluorite',
  'twilight_malachite',
  'cobalt_spinel',
  'lantern_topaz',
  'echo_kunzite',
  'glacier_aquamarine',
  'dawn_rhodochrosite',
  'velvet_tanzanite',
  'tidal_labradorite',
  'cinder_garnet',
  // 珍奇（8 种）
  'nebula_amethyst',
  'aurora_emerald',
  'star_sapphire',
  'eclipse_opal',
  'solstice_alexandrite',
  'abyss_tourmaline',
  'comet_peridot',
  'phantom_celestite',
  // 传说秘宝（4 种）
  'heart_moonstone',
  'crown_benitoite',
  'astral_painite',
  'genesis_prism_heart',
] as const

export type MineralId = (typeof MINERAL_IDS)[number]

/** 12 件独立 3D 低模古代遗物 */
export const RELIC_IDS = [
  'amber_fossil',
  'dwarf_astrolabe',
  'crystal_trilobite',
  'miner_brass_lamp',
  'star_crystal_bell',
  'twin_crystal_core',
  'earth_core_gear',
  'moon_stele_shard',
  'sun_prism_dial',
  'geode_compass',
  'obsidian_flute',
  'aurora_chalice',
] as const

export type RelicId = (typeof RELIC_IDS)[number]

/** 8 种晶怪（含罕见随机奇遇：黄金财宝蝠、晶矿搬运蛛） */
export const CRITTER_SPECIES_IDS = [
  'crystal_bat',
  'shadow_bat',
  'crystal_spider',
  'flare_spider',
  'prism_beetle',
  'echo_moth',
  'golden_treasure_bat',
  'ore_carrier_spider',
] as const

export type CritterSpeciesId = (typeof CRITTER_SPECIES_IDS)[number]

/** 4 套工具与矿车收藏涂装 */
export const SKIN_IDS = [
  'timber_explorer',
  'gilded_starlight',
  'mithril_frost',
  'aurora_prism',
] as const

export type SkinId = (typeof SKIN_IDS)[number]

/** 3 大章 × 12 个任务关卡 */
export const MISSION_IDS = [
  '1-1',
  '1-2',
  '1-3',
  '1-4',
  '2-1',
  '2-2',
  '2-3',
  '2-4',
  '3-1',
  '3-2',
  '3-3',
  '3-4',
] as const

export type MissionId = (typeof MISSION_IDS)[number]
export type MissionChapter = 1 | 2 | 3

/** 4 阶工坊等级 */
export type WorkshopTier = 1 | 2 | 3 | 4

/** 3 项探险护符 */
export const CHARM_IDS = ['dodge_chrono', 'phase_radar', 'fortune_charm'] as const
export type CharmId = (typeof CHARM_IDS)[number]

/** 桌面展台模式：探险指挥台 ↔ 3D 私人收藏室 */
export type DeskViewMode = 'command' | 'gallery'

/** 矿物图鉴静态规格 */
export interface MineralSpec {
  readonly id: MineralId
  readonly name: string
  readonly enName: string
  readonly rarity: MineralRarity
  readonly baseGemId: GemId
  readonly colorHex: number
  readonly accentHex: number
  readonly unlockMission: MissionId
  readonly condition: MineralDropCondition
  readonly surfaces: readonly SurfaceKind[]
  readonly minCarat: number
  readonly maxCarat: number
  readonly miniCrownMax: number
  readonly giantCrownMin: number
  readonly valueOres: number
  readonly clue: string
  readonly note: string
}

/** 古代遗物静态规格 */
export interface RelicSpec {
  readonly id: RelicId
  readonly name: string
  readonly enName: string
  readonly chapter: MissionChapter
  readonly colorHex: number
  readonly clue: string
  readonly lore: string
}

/** 晶怪志静态规格 */
export interface CritterSpeciesSpec {
  readonly id: CritterSpeciesId
  readonly name: string
  readonly enName: string
  readonly visualKind: 'crystal_bat' | 'crystal_spider'
  readonly variantIndex: 0 | 1 | 2 | 3
  readonly shieldKind: CritterShieldKind
  readonly baseHp: number
  readonly isRareEncounter: boolean
  readonly colorHex: number
  readonly clue: string
  readonly lore: string
}

/** 收藏涂装静态规格 */
export interface SkinSpec {
  readonly id: SkinId
  readonly name: string
  readonly enName: string
  readonly shaderIndex: 0 | 1 | 2 | 3
  readonly swatchHex: number
  readonly accentHex: number
  readonly requirementText: string
}

/** 单种矿物图鉴持久化记录 */
export interface MineralCollectionRecord {
  readonly discovered: boolean
  readonly count: number
  readonly minCarat: number
  readonly maxCarat: number
  readonly hasMiniCrown: boolean
  readonly hasGiantCrown: boolean
  readonly hasShiny: boolean
  readonly shinyCount: number
}

/** 单件遗物持久化记录 */
export interface RelicCollectionRecord {
  readonly discovered: boolean
  readonly count: number
}

/** 单种晶怪持久化记录 */
export interface CritterCollectionRecord {
  readonly discovered: boolean
  readonly defeated: number
}

/** 单关任务持久化记录 */
export interface MissionProgressRecord {
  readonly unlocked: boolean
  readonly completed: boolean
  readonly stars: 0 | 1 | 2 | 3
  readonly bonusCompleted: boolean
  readonly bestTimeSec: number
}

/** 3D 私人收藏室展位配置（矿物架 4 位 + 遗物台 3 位 + 传说主座 1 位） */
export interface GalleryDisplayConfig {
  readonly mineralRack: readonly [MineralId | null, MineralId | null, MineralId | null, MineralId | null]
  readonly relicPedestals: readonly [RelicId | null, RelicId | null, RelicId | null]
  readonly legendPedestal: MineralId | null
}

/** 矿物单次掉落鉴定结果 */
export interface MineralDropRoll {
  readonly mineralId: MineralId
  readonly baseGemId: GemId
  readonly carat: number
  readonly isMiniCrown: boolean
  readonly isGiantCrown: boolean
  readonly isShiny: boolean
  readonly isNewDiscovery: boolean
  readonly isNewCrown: boolean
  readonly oreCurrencyEarned: number
}

/** 遗物盲盒开箱结果 */
export interface RelicDropRoll {
  readonly relicId: RelicId
  readonly isNewDiscovery: boolean
}

/** 单关任务配置 */
export interface MissionSpec {
  readonly id: MissionId
  readonly chapter: MissionChapter
  readonly chapterName: string
  readonly title: string
  readonly surface: Exclude<SurfaceKind, 'desk'>
  readonly initialPhase: LightPhase
  readonly tideEnabled: boolean
  readonly tideIntervalSec: number
  readonly harmonicPuzzle: boolean
  readonly bossTrial: 'none' | 'brood_spider' | 'bat_king'
  readonly rareEncounterGuaranteed: CritterSpeciesId | null
  readonly critterWave: readonly CritterSpeciesId[] | null
  readonly primaryGoalText: string
  readonly bonusChallengeText: string
  readonly targetCollectCount: number
  readonly targetCritterDefeats: number
  readonly requirePeekSecret: boolean
  readonly requirePhaseAction: boolean
  readonly requireTideOre: boolean
  readonly requireKeystone: GemId | null
  readonly bonusKind:
    | 'charged_or_catch'
    | 'ricochet_or_vortex'
    | 'rare_or_shiny'
    | 'flawless_harmonic'
    | 'vortex_chain_5'
    | 'dual_phase_2'
    | 'tide_window_2'
    | 'parry_or_dodge'
    | 'parry_orb'
    | 'fast_or_pierce'
    | 'defeat_treasure_bat'
    | 'parry_2_or_no_hit'
  readonly rewardOres: number
  readonly unlocksMinerals: readonly MineralId[]
}

/** 运行中任务快照（供 HUD / UI 渲染） */
export interface MissionRuntimeSnapshot {
  readonly missionId: MissionId
  readonly chapter: MissionChapter
  readonly title: string
  readonly surface: Exclude<SurfaceKind, 'desk'>
  readonly primaryText: string
  readonly primaryProgress: number
  readonly primaryTarget: number
  readonly bonusText: string
  readonly bonusDone: boolean
  readonly harmonicStep: number
  readonly harmonicTotal: number
  readonly harmonicActive: boolean
  readonly harmonicNodes: readonly [number, number, number]
  readonly completed: boolean
  readonly starsEarned: 0 | 1 | 2 | 3
  readonly elapsedSec: number
}

/** 关卡结算卡片数据 */
export interface MissionSettlement {
  readonly missionId: MissionId
  readonly title: string
  readonly stars: 1 | 2 | 3
  readonly bonusCompleted: boolean
  readonly elapsedSec: number
  readonly rewardOres: number
  readonly nextMissionId: MissionId | null
  readonly bonusRelic: RelicDropRoll | null
  readonly newlyUnlockedSkins: readonly SkinId[]
}

/** V2 完整存档结构（持久化于 rift-quarry.adventure.v2，支持从 V1 自动无损迁移） */
export interface AdventureSaveV2 {
  readonly version: 2
  readonly v1: AdventureSaveV1
  readonly currencyOres: number
  readonly hammerWorkshopTier: WorkshopTier
  readonly grappleWorkshopTier: WorkshopTier
  readonly charms: Readonly<Record<CharmId, number>>
  readonly activeSkin: SkinId
  readonly unlockedSkins: readonly SkinId[]
  readonly currentMissionId: MissionId
  readonly missions: Readonly<Record<MissionId, MissionProgressRecord>>
  readonly minerals: Readonly<Record<MineralId, MineralCollectionRecord>>
  readonly relics: Readonly<Record<RelicId, RelicCollectionRecord>>
  readonly critters: Readonly<Record<CritterSpeciesId, CritterCollectionRecord>>
  readonly galleryDisplay: GalleryDisplayConfig
  readonly deskViewMode: DeskViewMode
  readonly seatedMode: boolean
}

/** Phase 2 工坊与收集核心配置 */
export const V2_PHASE2_CONFIG = {
  /** 4 阶磁吸同时吸附数量：4 → 6 → 8 → 12 颗全屏清场 */
  WORKSHOP_GRAPPLE_LIMITS: [0, 4, 6, 8, 12] as const,
  /** 4 阶磁吸飞行时长（秒，严格在 0.15–0.21s 内） */
  WORKSHOP_GRAPPLE_FLIGHTS: [0, 0.21, 0.19, 0.17, 0.15] as const,
  /** 4 阶飞锤基础伤害与最大弹跳目标数（1 → 2 → 2 强化 → 3 连弹跳星穹雷神锤） */
  WORKSHOP_HAMMER_RICOCHET_TARGETS: [0, 1, 2, 2, 3] as const,
  WORKSHOP_HAMMER_CHARGE_SECONDS: [0, 0.4, 0.36, 0.28, 0.24] as const,
  /** 闪避延流护符（0/1/2 级）对应的灵感充能时长（秒） */
  DODGE_CHRONO_SECONDS: [0.8, 1.35, 1.9] as const,
  /** 幸运护符（0/1/2 级）对应的异色闪光概率、遗物掉落概率、稀有晶怪概率 */
  FORTUNE_SHINY_CHANCE: [0.06, 0.12, 0.2] as const,
  FORTUNE_RELIC_CHANCE: [0.14, 0.22, 0.32] as const,
  FORTUNE_RARE_CRITTER_CHANCE: [0.16, 0.28, 0.42] as const,
  /** 工坊升级费用（矿石点数） */
  HAMMER_UPGRADE_COSTS: [0, 0, 18, 42, 78] as const,
  GRAPPLE_UPGRADE_COSTS: [0, 0, 16, 38, 72] as const,
  CHARM_UPGRADE_COSTS: [0, 20, 48] as const,
  /** 3D 私人收藏室与单个古代遗物三角面预算上限 */
  MAX_RELIC_TRIANGLES: 420,
  MAX_GALLERY_TRIANGLES: 1600,
  MAX_GALLERY_DRAW_CALLS: 2,
} as const

export function createInitialAdventureSaveV2(v1: AdventureSaveV1 = createInitialAdventureSave()): AdventureSaveV2 {
  const missions = {} as Record<MissionId, MissionProgressRecord>
  for (let i = 0; i < MISSION_IDS.length; i++) {
    const id = MISSION_IDS[i]!
    missions[id] = {
      unlocked: i === 0,
      completed: false,
      stars: 0,
      bonusCompleted: false,
      bestTimeSec: 0,
    }
  }
  const minerals = {} as Record<MineralId, MineralCollectionRecord>
  for (const id of MINERAL_IDS) {
    minerals[id] = {
      discovered: false,
      count: 0,
      minCarat: 0,
      maxCarat: 0,
      hasMiniCrown: false,
      hasGiantCrown: false,
      hasShiny: false,
      shinyCount: 0,
    }
  }
  const relics = {} as Record<RelicId, RelicCollectionRecord>
  for (const id of RELIC_IDS) {
    relics[id] = { discovered: false, count: 0 }
  }
  const critters = {} as Record<CritterSpeciesId, CritterCollectionRecord>
  for (const id of CRITTER_SPECIES_IDS) {
    critters[id] = { discovered: false, defeated: 0 }
  }
  return {
    version: 2,
    v1,
    currencyOres: 0,
    hammerWorkshopTier: v1.hammerTier >= 2 ? 2 : 1,
    grappleWorkshopTier: v1.grappleTier >= 2 ? 2 : 1,
    charms: {
      dodge_chrono: 0,
      phase_radar: 0,
      fortune_charm: 0,
    },
    activeSkin: 'timber_explorer',
    unlockedSkins: ['timber_explorer'],
    currentMissionId: '1-1',
    missions,
    minerals,
    relics,
    critters,
    galleryDisplay: {
      mineralRack: [null, null, null, null],
      relicPedestals: [null, null, null],
      legendPedestal: null,
    },
    deskViewMode: 'command',
    seatedMode: false,
  }
}

// ============================================================================
// V3 Stage A Types & Config: Sonar, Hit-Stop, Buried Sites, Secret Wall,
// Tug-of-War, RoomUnboxBench (Geode + Dusty Relic), Physical Lantern,
// Light-Shy Thief Critter & CompanionGuide
// ============================================================================

/** 客厅开箱台物品类型：神秘晶洞（两锤敲开）或 尘封古物（挥手拂尘） */
export type UnboxKind = 'geode' | 'dusty_relic'

/** 客厅开箱台生命周期阶段 */
export type UnboxPhase =
  | 'idle'
  | 'arriving'
  | 'geode_intact'
  | 'geode_cracked'
  | 'dusty_brushing'
  | 'revealed'

/** 客厅寻宝小星灵行为态 */
export type CompanionState =
  | 'demo_circle'
  | 'guide_buried'
  | 'guide_unbox'
  | 'guide_lantern'
  | 'happy_pet'
  | 'fetch_gem'
  | 'idle_orbit'

/** 怕光偷矿小影灵行为态 */
export type ThiefState = 'hidden' | 'sneaking' | 'fleeing' | 'stunned'

/** 埋藏原石藏品类型 */
export type BuriedDepositKind = 'none' | 'ore' | 'geode' | 'dusty_relic'

/** 客厅开箱结果快照 */
export interface UnboxRewardInfo {
  readonly kind: 'mineral' | 'relic' | 'treasure_bat'
  readonly label: string
  readonly mineralId: MineralId | null
  readonly relicId: RelicId | null
  readonly isShiny: boolean
  readonly isCrown: boolean
}

/** V3 Stage A 核心手感参数常量 */
export const V3_STAGE_A_CONFIG = {
  /** 左扳机/右键短按区分阈值（秒）：< 0.22s 发声呐，长按极速磁吸涡流 */
  SONAR_TAP_MAX_SECONDS: 0.22,
  /** 声呐波扩散速度（m/s）与最大探测距离（m） */
  SONAR_SPEED: 5.4,
  SONAR_MAX_RADIUS: 7.6,
  /** 声呐透视高亮隐藏轮廓持续时间（秒） */
  SONAR_REVEAL_SECONDS: 3.5,
  /** 声呐冷却时长（秒） */
  SONAR_COOLDOWN_SECONDS: 0.85,
  /** 命中矿脉/岩壳/晶洞局部顿帧时长（秒：35–45ms） */
  HIT_STOP_ORE_SECONDS: 0.038,
  HIT_STOP_SHELL_SECONDS: 0.044,
  /** VR 拔河猛拽位移阈值（m）与舒适/桌面蓄满张力时长（s） */
  TUG_PULL_BACK_METERS: 0.16,
  TUG_PULL_SPEED_THRESHOLD: 0.85,
  TUG_COMFORT_HOLD_SECONDS: 0.85,
  /** 拔出原石飞入玩家客厅正前方的悬停距离（m） */
  UNBOX_HOVER_DISTANCE: 0.65,
  /** 晶洞开箱概率分布：70% 稀有/金冠/闪光矿物，20% 古代遗物，10% 黄金财宝蝠彩蛋 */
  GEODE_MINERAL_CHANCE: 0.7,
  GEODE_RELIC_CHANCE: 0.2,
  GEODE_BAT_CHANCE: 0.1,
  /** 晶洞蹦出的迷你黄金财宝蝠客厅盘旋时长（秒） */
  GEODE_BAT_DURATION_SECONDS: 5.0,
  /** 偷矿小影灵被开灯闪晕定身时长（秒） */
  THIEF_STUN_SECONDS: 3.0,
  /** 物理提灯和晶洞两半石壳单眼三角面上限 */
  MAX_LANTERN_TRIANGLES: 120,
  MAX_GEODE_SHELL_TRIANGLES: 140,
} as const


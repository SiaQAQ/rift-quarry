/**
 * 《裂隙寻晶 / Rift Quarry》V2 3 大章 × 12 关任务战役引擎（MissionDirector）
 *
 * - 第一章 · 晨曦与微光（墙面 1-1 ~ 1-4）：初试脱手飞锤 → 死角探头与弹跳 → 首次关灯双相 → 音律晶柱 1→2→3 解谜（主晶 #1）
 * - 第二章 · 深井回响（地面深井 2-1 ~ 2-4）：高抛弧线垂钓 → 深井暗格寻矿 → 明暗潮汐双相锁矿 → 晶蛛母巢双相破丝试炼（主晶 #2）
 * - 第三章 · 午夜星穹（天穹 3-1 ~ 3-4）：穹顶晶怪闪避与弹反 → 日夜双盾猎手混合波次 → 潮汐防御与黄金财宝蝠奇遇 → 星门守卫晶蝠王试炼（主晶 #3）
 *
 * update() 与 snapshot() 严格遵守 Zero-GC 零堆分配红线。
 */

import type { GemId } from '../types/contracts'
import {
  MISSION_IDS,
  type CritterSpeciesId,
  type MineralDropRoll,
  type MissionId,
  type MissionRuntimeSnapshot,
  type MissionSettlement,
  type MissionSpec,
  type OrePhaseTrait,
} from '../types/contracts-v2'
import { MINERAL_BY_ID, type CollectionManager } from './CollectionCatalog'

export const MISSION_CATALOG: readonly MissionSpec[] = [
  // ===================== 第一章 · 晨曦与微光（墙面） =====================
  {
    id: '1-1',
    chapter: 1,
    chapterName: '第一章 · 晨曦与微光',
    title: '初试脱手飞锤',
    surface: 'wall',
    initialPhase: 'day',
    tideEnabled: false,
    tideIntervalSec: 18,
    harmonicPuzzle: false,
    bossTrial: 'none',
    rareEncounterGuaranteed: null,
    critterWave: null,
    primaryGoalText: '在墙面裂隙脱手甩锤并极速磁吸 8 颗宝石',
    bonusChallengeText: '三星挑战：触发 1 次【蓄力破甲掷】或【接锤连段】',
    targetCollectCount: 8,
    targetCritterDefeats: 0,
    requirePeekSecret: false,
    requirePhaseAction: false,
    requireTideOre: false,
    requireKeystone: null,
    bonusKind: 'charged_or_catch',
    rewardOres: 14,
    unlocksMinerals: ['prism_quartz', 'honey_citrine', 'mist_calcite', 'sun_amber_ore'],
  },
  {
    id: '1-2',
    chapter: 1,
    chapterName: '第一章 · 晨曦与微光',
    title: '死角探头与弹跳连击',
    surface: 'wall',
    initialPhase: 'day',
    tideEnabled: false,
    tideIntervalSec: 18,
    harmonicPuzzle: false,
    bossTrial: 'none',
    rareEncounterGuaranteed: null,
    critterWave: null,
    primaryGoalText: '探头发现 1 处门缘死角秘宝，并收集 10 颗宝石',
    bonusChallengeText: '三星挑战：单次涡流连吸 ≥ 4 颗或触发弹跳连击',
    targetCollectCount: 10,
    targetCritterDefeats: 0,
    requirePeekSecret: true,
    requirePhaseAction: false,
    requireTideOre: false,
    requireKeystone: null,
    bonusKind: 'ricochet_or_vortex',
    rewardOres: 18,
    unlocksMinerals: ['moss_agate', 'slate_pyrite', 'frost_fluorite', 'twilight_malachite'],
  },
  {
    id: '1-3',
    chapter: 1,
    chapterName: '第一章 · 晨曦与微光',
    title: '首次关灯明暗双相',
    surface: 'wall',
    initialPhase: 'day',
    tideEnabled: false,
    tideIntervalSec: 18,
    harmonicPuzzle: false,
    bossTrial: 'none',
    rareEncounterGuaranteed: null,
    critterWave: null,
    primaryGoalText: '切换开灯☀/关灯🌙破除 1 簇双相矿脉，并收集 12 颗宝石',
    bonusChallengeText: '三星挑战：鉴定出稀有/珍奇矿、金冠或异色闪光',
    targetCollectCount: 12,
    targetCritterDefeats: 0,
    requirePeekSecret: false,
    requirePhaseAction: true,
    requireTideOre: false,
    requireKeystone: null,
    bonusKind: 'rare_or_shiny',
    rewardOres: 22,
    unlocksMinerals: ['cobalt_spinel', 'lantern_topaz', 'eclipse_opal'],
  },
  {
    id: '1-4',
    chapter: 1,
    chapterName: '第一章 · 晨曦与微光',
    title: '音律晶柱解谜 · 主晶试炼',
    surface: 'wall',
    initialPhase: 'night',
    tideEnabled: false,
    tideIntervalSec: 18,
    harmonicPuzzle: true,
    bossTrial: 'none',
    rareEncounterGuaranteed: null,
    critterWave: null,
    primaryGoalText: '关灯🌙循星轨序纹依序敲响音律晶柱 ①→②→③ 并采得【星云紫晶】',
    bonusChallengeText: '三星挑战：零失误一气呵成完成音律晶柱解谜',
    targetCollectCount: 10,
    targetCritterDefeats: 0,
    requirePeekSecret: false,
    requirePhaseAction: false,
    requireTideOre: false,
    requireKeystone: 'nebula_amethyst',
    bonusKind: 'flawless_harmonic',
    rewardOres: 28,
    unlocksMinerals: ['echo_kunzite', 'nebula_amethyst'],
  },

  // ===================== 第二章 · 深井回响（地面深井） =====================
  {
    id: '2-1',
    chapter: 2,
    chapterName: '第二章 · 深井回响',
    title: '高抛弧线垂钓',
    surface: 'floor',
    initialPhase: 'day',
    tideEnabled: false,
    tideIntervalSec: 18,
    harmonicPuzzle: false,
    bossTrial: 'none',
    rareEncounterGuaranteed: null,
    critterWave: null,
    primaryGoalText: '开启地面雾霭深井，向下掷锤并垂钓 12 颗深井宝石',
    bonusChallengeText: '三星挑战：单次涡流连吸 ≥ 5 颗宝石升空清场',
    targetCollectCount: 12,
    targetCritterDefeats: 0,
    requirePeekSecret: false,
    requirePhaseAction: false,
    requireTideOre: false,
    requireKeystone: null,
    bonusKind: 'vortex_chain_5',
    rewardOres: 24,
    unlocksMinerals: ['dew_feldspar', 'rose_halite', 'glacier_aquamarine'],
  },
  {
    id: '2-2',
    chapter: 2,
    chapterName: '第二章 · 深井回响',
    title: '深井暗格与双相寻矿',
    surface: 'floor',
    initialPhase: 'day',
    tideEnabled: false,
    tideIntervalSec: 18,
    harmonicPuzzle: false,
    bossTrial: 'none',
    rareEncounterGuaranteed: null,
    critterWave: null,
    primaryGoalText: '在深井发现死角秘宝并收集 14 颗深井矿石',
    bonusChallengeText: '三星挑战：在明暗切换中击破 2 簇相态限定矿脉',
    targetCollectCount: 14,
    targetCritterDefeats: 0,
    requirePeekSecret: true,
    requirePhaseAction: true,
    requireTideOre: false,
    requireKeystone: null,
    bonusKind: 'dual_phase_2',
    rewardOres: 28,
    unlocksMinerals: ['dawn_rhodochrosite', 'abyss_tourmaline'],
  },
  {
    id: '2-3',
    chapter: 2,
    chapterName: '第二章 · 深井回响',
    title: '明暗潮汐双相锁矿',
    surface: 'floor',
    initialPhase: 'day',
    tideEnabled: true,
    tideIntervalSec: 14,
    harmonicPuzzle: false,
    bossTrial: 'none',
    rareEncounterGuaranteed: null,
    critterWave: null,
    primaryGoalText: '迎接定时明暗潮汐，击破 1 簇⚡潮汐闪现矿并收集 15 颗宝石',
    bonusChallengeText: '三星挑战：在潮汐闪现窗口内连破 2 簇矿脉',
    targetCollectCount: 15,
    targetCritterDefeats: 0,
    requirePeekSecret: false,
    requirePhaseAction: false,
    requireTideOre: true,
    requireKeystone: null,
    bonusKind: 'tide_window_2',
    rewardOres: 32,
    unlocksMinerals: ['velvet_tanzanite', 'tidal_labradorite', 'solstice_alexandrite', 'crown_benitoite'],
  },
  {
    id: '2-4',
    chapter: 2,
    chapterName: '第二章 · 深井回响',
    title: '晶蛛母巢双相破丝试炼',
    surface: 'floor',
    initialPhase: 'day',
    tideEnabled: true,
    tideIntervalSec: 15,
    harmonicPuzzle: false,
    bossTrial: 'brood_spider',
    rareEncounterGuaranteed: 'ore_carrier_spider',
    critterWave: ['crystal_bat', 'echo_moth', 'flare_spider', 'ore_carrier_spider'],
    primaryGoalText: '击破深井护巢晶蛛（至少 2 只）并采得【极光海绿晶】（主晶 #2）',
    bonusChallengeText: '三星挑战：成功弹反 1 颗晶球或触发闪避灵感暴击',
    targetCollectCount: 10,
    targetCritterDefeats: 2,
    requirePeekSecret: false,
    requirePhaseAction: false,
    requireTideOre: false,
    requireKeystone: 'aurora_emerald',
    bonusKind: 'parry_or_dodge',
    rewardOres: 38,
    unlocksMinerals: ['aurora_emerald'],
  },

  // ===================== 第三章 · 午夜星穹（天花板天穹） =====================
  {
    id: '3-1',
    chapter: 3,
    chapterName: '第三章 · 午夜星穹',
    title: '穹顶晶怪闪避与弹反',
    surface: 'ceiling',
    initialPhase: 'night',
    tideEnabled: false,
    tideIntervalSec: 18,
    harmonicPuzzle: false,
    bossTrial: 'none',
    rareEncounterGuaranteed: null,
    critterWave: ['crystal_bat', 'shadow_bat', 'crystal_spider', 'flare_spider'],
    primaryGoalText: '开启天花板午夜星穹，击落 3 只穹顶晶怪',
    bonusChallengeText: '三星挑战：迎面甩锤成功弹反 1 颗发光晶球',
    targetCollectCount: 8,
    targetCritterDefeats: 3,
    requirePeekSecret: false,
    requirePhaseAction: false,
    requireTideOre: false,
    requireKeystone: null,
    bonusKind: 'parry_orb',
    rewardOres: 34,
    unlocksMinerals: ['cinder_garnet', 'phantom_celestite', 'star_sapphire'],
  },
  {
    id: '3-2',
    chapter: 3,
    chapterName: '第三章 · 午夜星穹',
    title: '日夜双盾猎手混合波次',
    surface: 'ceiling',
    initialPhase: 'night',
    tideEnabled: false,
    tideIntervalSec: 18,
    harmonicPuzzle: false,
    bossTrial: 'none',
    rareEncounterGuaranteed: null,
    critterWave: ['shadow_bat', 'echo_moth', 'flare_spider', 'prism_beetle'],
    primaryGoalText: '开灯☀破暗影盾、关灯🌙破耀斑壳，清剿整波 4 只双盾晶怪',
    bonusChallengeText: '三星挑战：60 秒内完成清场或使用蓄力破甲击破护盾',
    targetCollectCount: 10,
    targetCritterDefeats: 4,
    requirePeekSecret: false,
    requirePhaseAction: false,
    requireTideOre: false,
    requireKeystone: null,
    bonusKind: 'fast_or_pierce',
    rewardOres: 38,
    unlocksMinerals: ['comet_peridot'],
  },
  {
    id: '3-3',
    chapter: 3,
    chapterName: '第三章 · 午夜星穹',
    title: '潮汐立体防御 · 财宝蝠奇遇',
    surface: 'ceiling',
    initialPhase: 'night',
    tideEnabled: true,
    tideIntervalSec: 14,
    harmonicPuzzle: false,
    bossTrial: 'none',
    rareEncounterGuaranteed: 'golden_treasure_bat',
    critterWave: ['golden_treasure_bat', 'shadow_bat', 'flare_spider', 'prism_beetle'],
    primaryGoalText: '在星穹明暗潮汐中击落 3 只晶怪并抢获 12 颗奇晶',
    bonusChallengeText: '三星挑战：在逃逸前击落罕见的【黄金财宝蝠】！',
    targetCollectCount: 12,
    targetCritterDefeats: 3,
    requirePeekSecret: false,
    requirePhaseAction: false,
    requireTideOre: false,
    requireKeystone: null,
    bonusKind: 'defeat_treasure_bat',
    rewardOres: 44,
    unlocksMinerals: ['astral_painite'],
  },
  {
    id: '3-4',
    chapter: 3,
    chapterName: '第三章 · 午夜星穹',
    title: '星门守卫 · 晶蝠王试炼',
    surface: 'ceiling',
    initialPhase: 'night',
    tideEnabled: true,
    tideIntervalSec: 13,
    harmonicPuzzle: false,
    bossTrial: 'bat_king',
    rareEncounterGuaranteed: null,
    critterWave: ['shadow_bat', 'echo_moth', 'prism_beetle', 'ore_carrier_spider'],
    primaryGoalText: '击败星门守卫晶蝠王波次（4 只）并夺得【午夜星蓝宝】点亮终极星门',
    bonusChallengeText: '三星挑战：完成 2 次弹反或无受击击破晶蝠王试炼',
    targetCollectCount: 12,
    targetCritterDefeats: 4,
    requirePeekSecret: false,
    requirePhaseAction: false,
    requireTideOre: false,
    requireKeystone: 'star_sapphire',
    bonusKind: 'parry_2_or_no_hit',
    rewardOres: 56,
    unlocksMinerals: ['heart_moonstone', 'genesis_prism_heart'],
  },
] as const

export const MISSION_BY_ID: Readonly<Record<MissionId, MissionSpec>> = Object.fromEntries(
  MISSION_CATALOG.map((m) => [m.id, m]),
) as Record<MissionId, MissionSpec>

export function getNextMissionId(id: MissionId): MissionId | null {
  const idx = MISSION_IDS.indexOf(id)
  return idx >= 0 && idx + 1 < MISSION_IDS.length ? MISSION_IDS[idx + 1]! : null
}

/** 音律晶柱解谜 3 节点序号（1-4 墙面洞窟的 3 处醒目矿柱） */
export const HARMONIC_PILLAR_NODES: readonly [number, number, number] = [0, 2, 4] as const

/**
 * 12 关任务战役导演（支持随时选关、重玩刷三星、音律解谜追踪与结算卡片）。
 * 帧内方法 update() 与 snapshot() 严格零分配。
 */
export class MissionDirector {
  private activeId: MissionId = '1-1'
  private elapsed = 0
  private collected = 0
  private crittersDefeated = 0
  private peekFound = false
  private phaseActionCount = 0
  private tideOreCount = 0
  private tideWindowKills = 0
  private keystoneFound = false
  private harmonicStep = 0
  private harmonicErrors = 0
  private harmonicSolved = false
  private chargedOrCatch = false
  private ricochetOrVortex4 = false
  private vortexChain5 = false
  private rareOrShinyFound = false
  private parryCount = 0
  private dodgeCritUsed = false
  private armorPierceUsed = false
  private treasureBatDefeated = false
  private playerHitsTaken = 0
  private completedThisRun = false
  private lastSettlement: MissionSettlement | null = null

  onSettlement: ((settlement: MissionSettlement) => void) | null = null

  private readonly snap: {
    missionId: MissionId
    chapter: 1 | 2 | 3
    title: string
    surface: 'wall' | 'floor' | 'ceiling'
    primaryText: string
    primaryProgress: number
    primaryTarget: number
    bonusText: string
    bonusDone: boolean
    harmonicStep: number
    harmonicTotal: number
    harmonicActive: boolean
    harmonicNodes: readonly [number, number, number]
    completed: boolean
    starsEarned: 0 | 1 | 2 | 3
    elapsedSec: number
  } = {
    missionId: '1-1',
    chapter: 1,
    title: MISSION_CATALOG[0]!.title,
    surface: 'wall',
    primaryText: MISSION_CATALOG[0]!.primaryGoalText,
    primaryProgress: 0,
    primaryTarget: MISSION_CATALOG[0]!.targetCollectCount,
    bonusText: MISSION_CATALOG[0]!.bonusChallengeText,
    bonusDone: false,
    harmonicStep: 0,
    harmonicTotal: 3,
    harmonicActive: false,
    harmonicNodes: HARMONIC_PILLAR_NODES,
    completed: false,
    starsEarned: 0,
    elapsedSec: 0,
  }

  constructor(private readonly collection: CollectionManager) {
    this.activeId = this.collection.getState().currentMissionId
    this.resetRunCounters()
  }

  get currentSpec(): MissionSpec {
    return MISSION_BY_ID[this.activeId]
  }

  get settlement(): MissionSettlement | null {
    return this.lastSettlement
  }

  clearSettlement() {
    this.lastSettlement = null
  }

  get harmonicProgress(): number {
    return this.harmonicStep
  }

  get isHarmonicActive(): boolean {
    return this.currentSpec.harmonicPuzzle && !this.harmonicSolved
  }

  /** 切换或重开指定已解锁关卡 */
  selectMission(id: MissionId): boolean {
    if (!this.collection.setCurrentMission(id)) return false
    this.activeId = id
    this.resetRunCounters()
    return true
  }

  /** 与存档状态同步（如加载旧存档或重置进度后） */
  syncFromSave() {
    this.activeId = this.collection.getState().currentMissionId
    this.resetRunCounters()
  }

  resetRunCounters() {
    this.elapsed = 0
    this.collected = 0
    this.crittersDefeated = 0
    this.peekFound = false
    this.phaseActionCount = 0
    this.tideOreCount = 0
    this.tideWindowKills = 0
    this.keystoneFound = false
    this.harmonicStep = 0
    this.harmonicErrors = 0
    this.harmonicSolved = false
    this.chargedOrCatch = false
    this.ricochetOrVortex4 = false
    this.vortexChain5 = false
    this.rareOrShinyFound = false
    this.parryCount = 0
    this.dodgeCritUsed = false
    this.armorPierceUsed = false
    this.treasureBatDefeated = false
    this.playerHitsTaken = 0
    this.completedThisRun = false
    this.lastSettlement = null
    this.syncSnap()
  }

  /** 帧更新（严格 Zero-GC） */
  update(dt: number) {
    if (dt <= 0 || dt > 0.25 || this.completedThisRun) return
    this.elapsed += dt
    this.syncSnap()
  }

  /** 收集宝石事件 */
  onGemCollected(baseGemId: GemId, roll: MineralDropRoll, chainCount: number) {
    if (this.completedThisRun) return
    this.collected++
    const spec = this.currentSpec
    if (spec.requireKeystone && baseGemId === spec.requireKeystone) {
      this.keystoneFound = true
    }
    if (chainCount >= 3) this.ricochetOrVortex4 = true
    if (chainCount >= 4) this.vortexChain5 = true
    const mSpec = MINERAL_BY_ID[roll.mineralId]
    if (
      roll.isShiny ||
      roll.isGiantCrown ||
      roll.isMiniCrown ||
      mSpec.rarity === 'rare' ||
      mSpec.rarity === 'exotic' ||
      mSpec.rarity === 'legendary'
    ) {
      this.rareOrShinyFound = true
    }
    this.checkCompletion()
  }

  /** 掷锤/连击事件 */
  onThrowEvent(charged: boolean, perfectCatch: boolean, ricochetHits: number, dodgeCrit: boolean) {
    if (this.completedThisRun) return
    if (charged || perfectCatch) this.chargedOrCatch = true
    if (charged) this.armorPierceUsed = true
    if (dodgeCrit) this.dodgeCritUsed = true
    if (ricochetHits >= 2) this.ricochetOrVortex4 = true
    this.syncSnap()
  }

  /** 矿脉击碎或双相融壳事件 */
  onOreAction(trait: OrePhaseTrait, fractured: boolean, inTideFlash: boolean) {
    if (this.completedThisRun) return
    if (trait === 'day_only' || trait === 'night_only' || trait === 'dual_shell') {
      this.phaseActionCount++
    }
    if (trait === 'tide_flash' && fractured) {
      this.tideOreCount++
    }
    if (inTideFlash && fractured) {
      this.tideWindowKills++
    }
    this.checkCompletion()
  }

  /** 探头发现死角秘宝 */
  onPeekSecretDiscovered() {
    if (this.completedThisRun) return
    this.peekFound = true
    this.checkCompletion()
  }

  /** 1-4 音律晶柱序列敲击（1 → 2 → 3） */
  onHarmonicPillarHit(nodeIndex: number): 'none' | 'step' | 'solved' | 'wrong' {
    if (!this.isHarmonicActive) return 'none'
    const targetNode = HARMONIC_PILLAR_NODES[this.harmonicStep]
    if (nodeIndex === targetNode) {
      this.harmonicStep++
      if (this.harmonicStep >= HARMONIC_PILLAR_NODES.length) {
        this.harmonicSolved = true
        this.checkCompletion()
        return 'solved'
      }
      this.syncSnap()
      return 'step'
    }
    // Check if the player struck one of the other harmonic pillars out of order
    if (
      nodeIndex === HARMONIC_PILLAR_NODES[0] ||
      nodeIndex === HARMONIC_PILLAR_NODES[1] ||
      nodeIndex === HARMONIC_PILLAR_NODES[2]
    ) {
      this.harmonicErrors++
      this.harmonicStep = 0
      this.syncSnap()
      return 'wrong'
    }
    return 'none'
  }

  /** 晶怪击落事件 */
  onCritterDefeated(speciesId: CritterSpeciesId) {
    if (this.completedThisRun) return
    this.crittersDefeated++
    if (speciesId === 'golden_treasure_bat') this.treasureBatDefeated = true
    this.checkCompletion()
  }

  /** 弹反晶球 */
  onOrbParried() {
    if (this.completedThisRun) return
    this.parryCount++
    this.syncSnap()
  }

  /** 被慢速晶球擦中 */
  onPlayerHitByOrb() {
    if (this.completedThisRun) return
    this.playerHitsTaken++
    this.syncSnap()
  }

  /** 计算可选三星挑战是否达成 */
  private isBonusDone(): boolean {
    const spec = this.currentSpec
    switch (spec.bonusKind) {
      case 'charged_or_catch':
        return this.chargedOrCatch
      case 'ricochet_or_vortex':
        return this.ricochetOrVortex4
      case 'rare_or_shiny':
        return this.rareOrShinyFound
      case 'flawless_harmonic':
        return this.harmonicSolved && this.harmonicErrors === 0
      case 'vortex_chain_5':
        return this.vortexChain5
      case 'dual_phase_2':
        return this.phaseActionCount >= 2
      case 'tide_window_2':
        return this.tideWindowKills >= 2
      case 'parry_or_dodge':
        return this.parryCount >= 1 || this.dodgeCritUsed
      case 'parry_orb':
        return this.parryCount >= 1
      case 'fast_or_pierce':
        return this.elapsed <= 60 || this.armorPierceUsed
      case 'defeat_treasure_bat':
        return this.treasureBatDefeated
      case 'parry_2_or_no_hit':
        return this.parryCount >= 2 || this.playerHitsTaken === 0
    }
  }

  private isPrimaryDone(): boolean {
    const spec = this.currentSpec
    if (this.collected < spec.targetCollectCount) return false
    if (this.crittersDefeated < spec.targetCritterDefeats) return false
    if (spec.requirePeekSecret && !this.peekFound) return false
    if (spec.requirePhaseAction && this.phaseActionCount < 1) return false
    if (spec.requireTideOre && this.tideOreCount < 1) return false
    if (spec.harmonicPuzzle && !this.harmonicSolved) return false
    if (spec.requireKeystone && !this.keystoneFound) return false
    return true
  }

  private checkCompletion() {
    this.syncSnap()
    if (this.completedThisRun || !this.isPrimaryDone()) return
    this.completedThisRun = true
    const spec = this.currentSpec
    const bonusDone = this.isBonusDone()
    const fastClear = this.elapsed <= 95 && this.playerHitsTaken <= 1
    const stars: 1 | 2 | 3 = bonusDone ? 3 : fastClear ? 2 : 1
    const nextId = getNextMissionId(spec.id)

    this.collection.addCurrency(spec.rewardOres + (stars === 3 ? 10 : 0))
    const bonusRelic = stars === 3 ? this.collection.rollRelicDrop(spec.chapter, true) : null
    const newlyUnlockedSkins = this.collection.updateMissionProgress(
      spec.id,
      stars,
      bonusDone,
      this.elapsed,
      nextId,
    )

    const settlement: MissionSettlement = {
      missionId: spec.id,
      title: spec.title,
      stars,
      bonusCompleted: bonusDone,
      elapsedSec: Math.round(this.elapsed * 10) / 10,
      rewardOres: spec.rewardOres + (stars === 3 ? 10 : 0),
      nextMissionId: nextId,
      bonusRelic,
      newlyUnlockedSkins,
    }
    this.lastSettlement = settlement
    this.syncSnap()
    this.onSettlement?.(settlement)
  }

  /** 同步 Zero-GC 只读快照 */
  private syncSnap() {
    const spec = this.currentSpec
    let prog = this.collected
    let targ = spec.targetCollectCount
    if (spec.targetCritterDefeats > 0 && this.crittersDefeated < spec.targetCritterDefeats) {
      prog = this.crittersDefeated
      targ = spec.targetCritterDefeats
    } else if (spec.harmonicPuzzle && !this.harmonicSolved) {
      prog = this.harmonicStep
      targ = 3
    } else if (prog > targ) {
      prog = targ
    }
    this.snap.missionId = spec.id
    this.snap.chapter = spec.chapter
    this.snap.title = spec.title
    this.snap.surface = spec.surface
    this.snap.primaryText = spec.primaryGoalText
    this.snap.primaryProgress = prog
    this.snap.primaryTarget = targ
    this.snap.bonusText = spec.bonusChallengeText
    this.snap.bonusDone = this.isBonusDone()
    this.snap.harmonicStep = this.harmonicStep
    this.snap.harmonicTotal = 3
    this.snap.harmonicActive = this.isHarmonicActive
    this.snap.completed = this.completedThisRun
    this.snap.starsEarned = this.lastSettlement ? this.lastSettlement.stars : 0
    this.snap.elapsedSec = this.elapsed
  }

  snapshot(): MissionRuntimeSnapshot {
    this.syncSnap()
    return this.snap
  }
}

export function getMissionDisplayProgress(snap: MissionRuntimeSnapshot): string {
  return snap.primaryProgress + '/' + snap.primaryTarget
}

export { getNextMissionId as nextMissionOf }

import * as T from 'three'
import {
  GEM_IDS,
  KEYSTONE_GEM_IDS,
  type GemId,
  type ToolTier,
  type CritterState,
  type SurfaceKind,
  type MineableNodeState,
} from '../types/contracts'
import {
  V2_PHASE2_CONFIG,
  V3_STAGE_A_CONFIG,
  type CharmId,
  type CritterShieldKind,
  type CritterSpeciesId,
  type DeskViewMode,
  type LightPhase,
  type MineralDropRoll,
  type MineralId,
  type MissionId,
  type MissionSettlement,
  type OrePhaseTrait,
  type RelicDropRoll,
  type RelicId,
  type SkinId,
  type UnboxKind,
  type VirtualBodyInput,
  type WorkshopTier,
} from '../types/contracts-v2'
import { HAMMER_TIP, type hands } from '../assets/Equipment'
import { DiegeticLantern } from '../assets/DiegeticLantern'
import type { Theme } from '../shaders/HandcraftedCelRockShader'
import type { StencilPortalRenderer } from '../spatial/StencilPortalRenderer'
import { PentatonicCrystalSynth } from '../audio/PentatonicCrystalSynth'
import { SaveStorage, SaveStorageV2 } from '../core/SaveStorage'
import { MiningAdventureEngine } from './MiningAdventureEngine'
import { MIN_WALL_DISTANCE, ResonanceMining, type OrePhaseEventKind } from './ResonanceMining'
import { CritterSwarm } from './CritterSwarm'
import { HarvestEffects } from './HarvestEffects'
import { BodyMotionDetector } from './BodyMotionDetector'
import { LightPhaseTide } from './LightPhaseTide'
import { RoomUnboxBench } from './RoomUnboxBench'
import { CompanionGuide } from './CompanionGuide'
import {
  CollectionManager,
  CRITTER_BY_ID,
  MINERAL_BY_ID,
  MINERAL_CATALOG,
  RELIC_BY_ID,
  RELIC_CATALOG,
  SKIN_BY_ID,
} from './CollectionCatalog'
import { MissionDirector } from './MissionDirector'

export const gemNames: Record<GemId, string> = {
  prism_quartz: '虹光棱晶',
  honey_citrine: '晨曦蜜黄晶',
  nebula_amethyst: '星云紫晶',
  aurora_emerald: '极光海绿晶',
  star_sapphire: '午夜星蓝宝',
  heart_moonstone: '地心月光主晶',
}
type Hand = ReturnType<typeof hands>

export type NextTarget = 'wall' | 'desk' | 'floor' | 'ceiling' | 'gate' | 'done'

export interface GuidanceSnapshot {
  readonly headline: string
  readonly detail: string
  readonly control: string
  readonly next: NextTarget
}

// The two input adapters only supply poses and button states. All scoring,
// world-space boomerang throws, sonar exploration, tug-of-war extraction,
// living-room Geode cracking / relic dust brushing, physical lantern & thief
// interactions, dual-phase tides, collection, workshop and chapter flow live here.
export class QuarryPlay {
  readonly engine = new MiningAdventureEngine()
  readonly feedback = new PentatonicCrystalSynth()
  readonly mine = new ResonanceMining()
  readonly effects = new HarvestEffects()
  readonly swarm = new CritterSwarm()
  readonly motion = new BodyMotionDetector()
  readonly tide = new LightPhaseTide()
  readonly lantern = new DiegeticLantern()
  readonly unbox = new RoomUnboxBench()
  readonly companion = new CompanionGuide()
  readonly storage = new SaveStorage()
  readonly storageV2 = new SaveStorageV2()
  readonly collection = new CollectionManager()
  readonly missions = new MissionDirector(this.collection)

  private hammer = new T.Vector3()
  private muzzle = new T.Vector3()
  private target = new T.Vector3()
  private beamTip = new T.Vector3()
  private normal = new T.Vector3()
  private eye = new T.Vector3()
  private direction = new T.Vector3()
  private leftHandWorld = new T.Vector3()
  private rightHandWorld = new T.Vector3()
  private tugAnchorTmp = new T.Vector3()
  private pulse = 0
  private pendingHit = -1
  private breaking = false
  private lens = 0
  private charge = 0
  private beamReach = 0
  private beamPower = 0
  private prevReel = false
  private prevPullInput = false
  private leftHoldTime = 0
  private leftUsedPull = false
  private tugRewardKind: UnboxKind = 'geode'
  private pendingUnboxMineral: MineralId = 'nebula_amethyst'
  private pendingUnboxCarat = 6.2
  private pendingUnboxMiniCrown = false
  private pendingUnboxGiantCrown = false
  private pendingUnboxShiny = false
  private hint = ''
  private expiry = 0
  private saving = false
  private writeFailed = false
  private theme: Theme = 'sunlit_canyon'
  private ready = false
  private invasion = false
  private awaitingWall = false
  private last: GemId | null = null
  private lastShiny = false
  private inspectRelicId: RelicId | null = null
  private lastRoll: MineralDropRoll | null = null
  private lastRelicRoll: RelicDropRoll | null = null
  private total = 0
  private swing = 0
  private badge = false
  private starGateAimed = false
  private closeToRim = false
  private xrCodexPage = 0 // 0 = off (minimalist HUD), 1 = Missions, 2 = Minerals/Relics, 3 = Critters/Workshop
  private readonly dropCtx: {
    baseGemId: GemId
    surface: SurfaceKind
    lightPhase: LightPhase
    tideFlash: boolean
    isPeekSecret: boolean
    missionId: MissionId
    guaranteeExactBaseGem: boolean
  } = {
    baseGemId: 'prism_quartz',
    surface: 'wall',
    lightPhase: 'day',
    tideFlash: false,
    isPeekSecret: false,
    missionId: '1-1',
    guaranteeExactBaseGem: false,
  }

  onWorld: (() => void) | null = null
  onEnterCathedral: (() => void) | null = null
  onStateChange: (() => void) | null = null
  onMissionSettled: ((s: MissionSettlement) => void) | null = null
  onLanternToggle: (() => void) | null = null

  private onCollect = (
    id: GemId,
    chain: number,
    at: T.Vector3,
    fromPeek = false,
    fromTide = false,
  ) => {
    const award = this.engine.registerGemCollected(id)
    this.collection.syncV1(this.engine.getState())
    if (award.newlyUnlockedAct === 2) this.collection.unlockMission('2-1')
    if (award.newlyUnlockedAct === 3) this.collection.unlockMission('3-1')
    if (award.newlyUnlockedAct === 4) this.collection.unlockMission('3-4')

    const portal = this.portals.getActiveCavePortal()
    const surface: SurfaceKind = portal?.surfaceKind ?? 'wall'
    const isKeystone = KEYSTONE_GEM_IDS.includes(id)
    this.dropCtx.baseGemId = id
    this.dropCtx.surface = surface
    this.dropCtx.lightPhase = this.lightPhase
    this.dropCtx.tideFlash = fromTide || this.tide.isFlashActive
    this.dropCtx.isPeekSecret = fromPeek
    this.dropCtx.missionId = this.missions.currentSpec.id
    this.dropCtx.guaranteeExactBaseGem = isKeystone && this.engine.getState().gemCounts[id] <= 2
    const roll = this.collection.rollMineralDrop(this.dropCtx)

    this.last = id
    this.lastShiny = roll.isShiny
    this.inspectRelicId = null
    this.lastRoll = roll
    this.total++
    this.feedback.playGemCollect(chain, id, 'left')
    this.effects.collect(at)
    this.lens = 1

    const mSpec = MINERAL_BY_ID[roll.mineralId]
    if (award.newlyUnlockedAct === 2)
      this.message('获得主晶 #1 星云紫晶！腰部/桌面画圈唤罗盘 · 脚下画圈开深井', 7)
    else if (award.newlyUnlockedAct === 3)
      this.message('工坊解锁二阶进阶！抬头画圈开启午夜星穹（可随时在工坊升至四阶）', 7)
    else if (award.newlyUnlockedAct === 4) {
      this.portals.setGrandReady(true)
      this.awaitingWall = true
      this.message('三枚主晶齐聚！终极星门已开启 · 对准星门扣右扳机跃入矿车大圣殿', 8)
    } else if (roll.isShiny || roll.isNewCrown || roll.isNewDiscovery) {
      const badgeTag =
        (roll.isShiny ? '✦异色闪光 ' : '') +
        (roll.isGiantCrown ? '👑巨型金冠 ' : roll.isMiniCrown ? '👑迷你金冠 ' : '') +
        (roll.isNewDiscovery ? '【新图鉴】' : '')
      this.message(badgeTag + mSpec.name + ' · ' + roll.carat.toFixed(2) + ' ct (+' + roll.oreCurrencyEarned + '矿点)', 4.2)
    }

    this.missions.onGemCollected(id, roll, chain)
    this.applyWorkshopToSystems()
    this.schedulePersist()
  }

  private schedulePersist = () => {
    if (!this.saving) {
      this.saving = true
      queueMicrotask(this.persist)
    }
  }

  private persist = () => {
    this.saving = false
    const v1Ok = this.storage.save(this.engine)
    const v2Ok = this.storageV2.save(this.collection.getState(), this.engine)
    this.writeFailed = !(v1Ok && v2Ok)
    this.syncBeacon()
    this.onStateChange?.()
  }

  private onHit = (node: MineableNodeState, step: number) => {
    if (this.pendingHit < 0 || (node.fractured && !this.breaking)) this.pendingHit = step
    this.breaking ||= node.fractured
  }

  private onNodeStruck = (
    nodeIndex: number,
    trait: OrePhaseTrait,
    fractured: boolean,
    isPeek: boolean,
    inTide: boolean,
  ) => {
    this.missions.onOreAction(trait, fractured, inTide)

    // 1-4 Harmonic Crystal Pillar Puzzle 1 -> 2 -> 3!
    if (this.missions.isHarmonicActive) {
      const res = this.missions.onHarmonicPillarHit(nodeIndex)
      if (res === 'step') {
        this.feedback.playCatch(this.missions.harmonicProgress)
        this.message(
          '♪ 音律晶柱共鸣 (' + this.missions.harmonicProgress + '/3)！继续敲击下一座星轨晶柱',
          3.4,
        )
      } else if (res === 'solved') {
        this.feedback.playFinaleChord()
        const relic = this.collection.rollRelicDrop(1, true)
        if (relic) this.announceRelic(relic)
        else this.message('★ 音律晶柱 ①→②→③ 共鸣解谜完成！快采得【星云紫晶】通关！', 5.5)
        this.schedulePersist()
      } else if (res === 'wrong') {
        this.feedback.playArmorBounce()
        this.message('♪ 音律晶柱序纹重置 · 关灯🌙按 ①→②→③ 顺序敲击三座晶柱！', 4)
      }
    }

    // Ancient Relic blind-box drops on shattering deep veins, peek secrets, or tide-flash ores!
    if (fractured && (isPeek || inTide || this.mine.shaft)) {
      const chapter = this.missions.currentSpec.chapter
      const relic = this.collection.rollRelicDrop(chapter, isPeek)
      if (relic) {
        this.announceRelic(relic)
        this.schedulePersist()
      }
    }
  }

  private onThrowEvent = (
    charged: boolean,
    perfectCatch: boolean,
    ricochetTargets: number,
    dodgeCrit: boolean,
  ) => {
    this.missions.onThrowEvent(charged, perfectCatch, ricochetTargets, dodgeCrit)
  }

  private announceRelic(roll: RelicDropRoll) {
    this.lastRelicRoll = roll
    this.inspectRelicId = roll.relicId
    const spec = RELIC_BY_ID[roll.relicId]
    this.feedback.playPeekFound()
    this.message('🏺 ' + spec.name, 4.2)
  }

  private onCatch = (chain: number) => {
    this.feedback.playCatch(chain)
  }

  private onChargeReady = () => {
    this.feedback.playChargeReady()
  }

  private onSonarPulse = (_origin: T.Vector3) => {
    this.feedback.playSonarPulse()
    this.lens = 1
  }

  private onSonarEcho = (rarityTier: number, at: T.Vector3, isSecretWall: boolean) => {
    this.feedback.playSonarEcho(rarityTier)
    this.effects.collect(at, false)
    if (isSecretWall) this.message('📡 裂纹暗墙!', 2.6)
    else if (rarityTier >= 2) this.message('📡 稀有埋藏点!', 2.4)
  }

  private onRockShellCrack = (at: T.Vector3, brokenWall: boolean) => {
    this.feedback.playRockShellCrack(brokenWall)
    this.effects.collect(at, brokenWall)
    this.pulse = 1
    this.message(brokenWall ? '💥 暗格现身!' : '⚡ 岩壳松动·拽出', 3.0)
  }

  private onTugTensionTick = (tension: number) => {
    this.feedback.playTugTension(tension)
  }

  private onThiefEvent = (
    kind: 'spawned' | 'stole' | 'stunned' | 'captured' | 'escaped',
    at: T.Vector3,
  ) => {
    if (kind === 'spawned' || kind === 'stole') {
      this.feedback.playThiefEvent('steal')
      this.message('🌙 偷矿影灵! 拍灯☀', 3.4)
    } else if (kind === 'stunned') {
      this.feedback.playThiefEvent('stun')
      this.effects.collect(at, true)
      this.message('☀ 闪晕! 左手拽回', 3.2)
    } else if (kind === 'captured') {
      this.feedback.playThiefEvent('caught')
      this.effects.collect(at, true)
      this.companion.celebrate()
      this.collection.addCurrency(8)
      this.schedulePersist()
      this.message('✦ 夺回秘宝!', 3.2)
    } else if (kind === 'escaped') {
      this.message('影灵溜走了', 2.0)
    }
  }

  private onGeodeBatCaught = (at: T.Vector3) => {
    this.feedback.playFinaleChord()
    this.effects.collect(at, true)
    this.companion.celebrate()
    this.collection.recordCritterEncounter('golden_treasure_bat', true)
    this.collection.addCurrency(18)
    this.schedulePersist()
    this.message('★ 黄金财宝蝠! 宝石雨', 4.0)
  }

  private onGeodeCrack = (stage: 1 | 2, at: T.Vector3) => {
    this.feedback.playGeodeCrack(stage)
    this.effects.collect(at, stage === 2)
    this.pulse = 1
    if (stage === 1) this.message('✨ 再敲一下!', 2.4)
  }

  private onDustStroke = (dustRemaining: number, _at: T.Vector3) => {
    this.feedback.playDustBrush(1 - dustRemaining)
  }

  private onUnboxRewardUnlocked = (at: T.Vector3) => {
    this.effects.collect(at, true)
    if (this.unbox.outcomeKind === 'relic' && this.unbox.rewardRelicId) {
      const roll = this.collection.grantRelic(this.unbox.rewardRelicId)
      this.lastRelicRoll = roll
      this.inspectRelicId = roll.relicId
      this.feedback.playFinaleChord()
      this.companion.celebrate()
      this.message('🏺 ' + RELIC_BY_ID[roll.relicId].name, 4.0)
      this.schedulePersist()
      return
    }
    if (this.unbox.outcomeKind === 'mineral' && this.unbox.rewardMineralId) {
      const spec = MINERAL_BY_ID[this.unbox.rewardMineralId]
      const award = this.engine.registerGemCollected(spec.baseGemId)
      this.collection.syncV1(this.engine.getState())
      if (award.newlyUnlockedAct === 2) this.collection.unlockMission('2-1')
      if (award.newlyUnlockedAct === 3) this.collection.unlockMission('3-1')
      if (award.newlyUnlockedAct === 4) {
        this.collection.unlockMission('3-4')
        this.portals.setGrandReady(true)
        this.awaitingWall = true
      }
      const roll = this.collection.recordMineral(
        this.pendingUnboxMineral,
        this.pendingUnboxCarat,
        this.pendingUnboxMiniCrown,
        this.pendingUnboxGiantCrown,
        this.pendingUnboxShiny,
      )
      this.last = spec.baseGemId
      this.lastShiny = roll.isShiny
      this.inspectRelicId = null
      this.lastRoll = roll
      this.total++
      this.missions.onGemCollected(spec.baseGemId, roll, 1)
      this.applyWorkshopToSystems()
      if (roll.isShiny || roll.isGiantCrown || roll.isMiniCrown || spec.rarity === 'exotic' || spec.rarity === 'legendary') {
        this.companion.celebrate()
      }
      const tag = roll.isShiny ? '✦ ' : roll.isGiantCrown || roll.isMiniCrown ? '👑 ' : '💎 '
      this.message(tag + spec.name, 4.0)
      this.schedulePersist()
    }
  }

  private onTreasureBatBurst = (at: T.Vector3) => {
    this.swarm.spawnGeodeTreasureBat(at, this.eye)
    this.feedback.playPeekFound()
    this.effects.collect(at, true)
    this.message('⚡ 黄金财宝蝠! 快拦住', 4.5)
  }

  private onCompanionChirp = (mood: 'hint' | 'happy' | 'fetch', _at: T.Vector3) => {
    this.feedback.playCompanionChirp(mood)
  }

  private onCompanionStarBurst = (at: T.Vector3) => {
    this.effects.collect(at, false)
  }

  private onPhaseEvent = (kind: OrePhaseEventKind, _node: MineableNodeState) => {
    if (kind === 'shell_melted') {
      this.feedback.playStrike(3, false, 'right')
      this.pulse = 1
      this.message('☀ 霜壳融化 · 关灯🌙破核', 3.4)
    } else if (kind === 'peek_found') {
      this.feedback.playPeekFound()
      this.missions.onPeekSecretDiscovered()
      this.message('✦ 死角秘宝!', 3.2)
    } else if (kind === 'rock_crusted_loosened') {
      this.message('⚡ 岩壳松动·拽出', 2.8)
    } else {
      this.feedback.playArmorBounce()
      if (kind === 'need_day') this.message('☀ 开灯显形', 2.6)
      else if (kind === 'need_night') this.message('🌙 关灯荧光', 2.6)
      else if (kind === 'need_day_shell') this.message('☀ 先开灯融壳', 2.8)
      else if (kind === 'need_night_core') this.message('🌙 关灯破核', 2.6)
      else if (kind === 'need_tide') this.message('⚡ 等待潮汐', 2.8)
    }
  }

  private onCustomThrow = (ray: T.Ray, head: T.Vector3, charged: boolean, perfectCatch: boolean) => {
    // Stage A Priority 1: Living-room Geode cracking & Dusty Relic brushing!
    if (this.unbox.active) {
      if (this.unbox.kind === 'geode') {
        if (this.unbox.strikeGeode()) {
          this.swing = 1
          this.effects.launch()
          return true
        }
      } else if (this.unbox.kind === 'dusty_relic') {
        if (this.unbox.phase === 'revealed') {
          this.unbox.reset()
          return true
        }
        if (this.unbox.applyDustBrush(0.36)) {
          this.swing = 1
          return true
        }
      }
      return true
    }
    // Stage A Priority 2: Slap / tap the Physical 3D Lantern to toggle Day/Night!
    if (this.lantern.hitsRay(ray)) {
      this.slapLantern()
      return true
    }
    // Stage A Priority 3: Swat the panicked 10% Geode Golden Treasure Bat!
    if (this.swarm.aimGeodeBat(ray) && this.mine.launchCustomFlight(head, this.swarm.geodeBat.position, charged, true)) {
      this.swarm.catchGeodeBat(this.mine.grapple)
      this.launch()
      return true
    }
    // Stage A Priority 4: Intercept the Light-Shy Thief Critter!
    if (this.swarm.aimThief(ray) && this.mine.launchCustomFlight(head, this.swarm.thief.position, charged, false)) {
      this.swarm.captureThief(this.mine.grapple)
      this.launch()
      return true
    }
    const orb = this.swarm.findParryableOrb(ray)
    if (orb && this.mine.launchCustomFlight(head, orb.position, charged, true)) {
      this.swarm.parryOrb(orb)
      this.effects.collect(orb.position, true)
      this.launch()
      return true
    }
    const critter = this.swarm.aim(ray)
    if (critter && this.mine.launchCustomFlight(head, critter.world, charged, false)) {
      const dodgeCrit = this.motion.consumeDodgeCrit()
      const dmg = charged || dodgeCrit ? 3 : perfectCatch ? 2 : 1
      this.swarm.hitCritterDirect(critter, this.mine.grapple, dmg, charged || dodgeCrit)
      this.launch()
      return true
    }
    // Stage A Priority 5: Pet the living-room Companion Star-Sprite (when not aiming through it at an ore/secret wall)!
    if (this.companion.hitsRay(ray) && (!this.ready || (this.mine.aim(ray, false) < 0 && !this.mine.aimSecretWall(ray)))) {
      this.companion.celebrate()
      return true
    }
    return false
  }

  private shoot = (tier: ToolTier) => {
    this.feedback.playPulse(tier)
    this.lens = 1
  }

  private creatureHit = (c: CritterState, step: number, at: T.Vector3) => {
    this.feedback.playStrike(step, !c.alive, 'left')
    if (!c.alive) this.effects.collect(at, true)
  }

  private onCritterDefeated = (speciesId: CritterSpeciesId, isRare: boolean, at: T.Vector3) => {
    this.collection.recordCritterEncounter(speciesId, true)
    this.missions.onCritterDefeated(speciesId)
    if (isRare) {
      const spec = CRITTER_BY_ID[speciesId]
      this.collection.addCurrency(15)
      this.effects.collect(at, true)
      const relic = this.collection.rollRelicDrop(this.missions.currentSpec.chapter, true)
      if (relic) {
        this.announceRelic(relic)
      } else {
        this.feedback.playFinaleChord()
        this.message('★ ' + spec.name, 4.0)
      }
    }
    this.schedulePersist()
  }

  private onRareAppeared = (speciesId: CritterSpeciesId) => {
    const spec = CRITTER_BY_ID[speciesId]
    this.collection.recordCritterEncounter(speciesId, false)
    this.feedback.playPeekFound()
    this.message('★ ' + spec.name, 4.0)
  }

  private onRareFled = (speciesId: CritterSpeciesId) => {
    const spec = CRITTER_BY_ID[speciesId]
    this.message(spec.name + '溜走了', 2.4)
  }

  private onShieldBounce = (_c: CritterState, shield: CritterShieldKind) => {
    this.feedback.playArmorBounce()
    this.message(shield === 'shadow_shield' ? '☀ 开灯破盾' : '🌙 关灯破壳', 2.8)
  }

  private onOrbParried = (at: T.Vector3) => {
    this.feedback.playParry()
    this.effects.collect(at, true)
    this.missions.onOrbParried()
    this.message('✦ 弹反反杀!', 2.6)
  }

  private onOrbDodged = () => {
    this.onDodgeSuccess('侧身闪避')
  }

  private onOrbHitPlayer = () => {
    this.feedback.playArmorBounce()
    this.missions.onPlayerHitByOrb()
    this.message('侧身或弹反!', 2.0)
  }

  private onTideWarning = (secondsLeft: number) => {
    this.feedback.playTideWarning(secondsLeft)
  }

  private onTideFlip = (nextPhase: LightPhase) => {
    this.applyLightPhase(nextPhase, true)
    this.message(nextPhase === 'day' ? '⚡ 潮汐→☀日光' : '⚡ 潮汐→🌙荧光', 3.0)
    this.onWorld?.()
  }

  private onDodgeSuccess(label: string) {
    this.motion.triggerDodgeInspiration()
    this.feedback.playDodgeInspire()
    this.message('⚡ ' + label + '暴击!', 2.2)
  }

  private onMissionSettlement = (settlement: MissionSettlement) => {
    this.feedback.playFinaleChord()
    if (settlement.bonusRelic) {
      this.inspectRelicId = settlement.bonusRelic.relicId
      this.lastRelicRoll = settlement.bonusRelic
    }
    const starText = '★'.repeat(settlement.stars) + '☆'.repeat(3 - settlement.stars)
    this.message('🎉 ' + settlement.title + ' ' + starText, 5.0)
    this.schedulePersist()
    this.onMissionSettled?.(settlement)
  }

  constructor(
    scene: T.Scene,
    readonly portals: StencilPortalRenderer,
  ) {
    scene.add(this.effects.root, this.swarm.root, this.lantern.mesh, this.unbox.shellMesh)
    const v2 = this.storageV2.load(this.engine)
    this.collection.loadState(v2)
    this.missions.syncFromSave()
    const s = this.engine.getState()
    for (const id of GEM_IDS) this.total += s.gemCounts[id]
    this.portals.setGrandReady(s.currentAct === 4)
    this.portals.setDeskViewMode(v2.deskViewMode)
    this.applyWorkshopToSystems()

    this.swarm.onShoot = this.shoot
    this.swarm.onHit = this.creatureHit
    this.swarm.onDefeated = this.onCritterDefeated
    this.swarm.onRareAppeared = this.onRareAppeared
    this.swarm.onRareFled = this.onRareFled
    this.swarm.onShieldBounce = this.onShieldBounce
    this.swarm.onOrbParried = this.onOrbParried
    this.swarm.onOrbDodged = this.onOrbDodged
    this.swarm.onOrbHitPlayer = this.onOrbHitPlayer
    this.swarm.onThiefEvent = this.onThiefEvent
    this.swarm.onGeodeBatCaught = this.onGeodeBatCaught
    this.mine.grapple.onCollect = this.onCollect
    this.mine.grapple.onTugTensionTick = this.onTugTensionTick
    this.mine.onHit = this.onHit
    this.mine.onNodeStruck = this.onNodeStruck
    this.mine.onThrowEvent = this.onThrowEvent
    this.mine.onCatch = this.onCatch
    this.mine.onChargeReady = this.onChargeReady
    this.mine.onPhaseEvent = this.onPhaseEvent
    this.mine.onSonarPulse = this.onSonarPulse
    this.mine.onSonarEcho = this.onSonarEcho
    this.mine.onRockShellCrack = this.onRockShellCrack
    this.mine.onCustomThrow = this.onCustomThrow
    this.unbox.onGeodeCrack = this.onGeodeCrack
    this.unbox.onDustStroke = this.onDustStroke
    this.unbox.onRewardUnlocked = this.onUnboxRewardUnlocked
    this.unbox.onTreasureBatBurst = this.onTreasureBatBurst
    this.companion.onChirp = this.onCompanionChirp
    this.companion.onStarBurst = this.onCompanionStarBurst
    this.tide.onWarningTick = this.onTideWarning
    this.tide.onFlip = this.onTideFlip
    this.missions.onSettlement = this.onMissionSettlement
    this.syncBeacon()
  }

  private applyWorkshopToSystems() {
    const v2 = this.collection.getState()
    this.mine.workshopHammerTier = v2.hammerWorkshopTier
    this.mine.phaseRadarLevel = (v2.charms.phase_radar ?? 0) as 0 | 1 | 2
    this.mine.grapple.workshopTier = v2.grappleWorkshopTier
    this.motion.dodgeChronoLevel = (v2.charms.dodge_chrono ?? 0) as 0 | 1 | 2
    this.swarm.parryBonusDrops = v2.hammerWorkshopTier >= 3
  }

  syncBeacon = () => {
    this.portals.beacon.sync(this.engine.getState(), this.theme)
    this.portals.privateGallery.sync(this.collection.getState())
  }
  get inventory() {
    return this.total
  }
  get recent() {
    return this.last
  }
  get recentRoll() {
    return this.lastRoll
  }
  get recentRelicRoll() {
    return this.lastRelicRoll
  }
  get inspectingRelic(): RelicId | null {
    return this.inspectRelicId
  }
  get swingProgress() {
    return this.swing
  }
  get inspecting() {
    return this.effects.inspecting && !this.unbox.active
  }
  get canInspect() {
    return this.last !== null || this.inspectRelicId !== null
  }
  get beaconVisible() {
    return !!this.portals.getDeskBeacon()
  }
  get deskViewMode(): DeskViewMode {
    return this.collection.getState().deskViewMode
  }
  get activeSkinIndex(): number {
    return SKIN_BY_ID[this.collection.getState().activeSkin].shaderIndex
  }
  get workshopHammerTier(): WorkshopTier {
    return this.collection.getState().hammerWorkshopTier
  }
  get workshopGrappleTier(): WorkshopTier {
    return this.collection.getState().grappleWorkshopTier
  }
  get saved() {
    return !this.writeFailed
  }
  get pullCount() {
    return this.mine.grapple.pulling
  }
  get available() {
    return this.mine.grapple.activeCount
  }
  get starGateReady() {
    return this.engine.getState().currentAct === 4
  }
  get aimingStarGate() {
    return this.starGateAimed
  }
  get lightPhase(): LightPhase {
    return this.tide.currentPhase
  }
  get seatedMode() {
    return this.motion.seatedMode
  }
  get vrCodexPage(): number {
    return this.xrCodexPage
  }

  /** VR 左手 Y 键循环弹出/翻页/关闭空间图鉴卡 */
  cycleVrCodexPage(): number {
    this.xrCodexPage = (this.xrCodexPage + 1) % 4
    this.feedback.playChargeReady()
    return this.xrCodexPage
  }

  /** 指定某件已发现遗物供左手掌心 360° 赏玩 */
  selectRelicForInspection(id: RelicId): boolean {
    if (!this.collection.getState().relics[id]?.discovered) return false
    this.inspectRelicId = id
    this.feedback.playChargeReady()
    this.message('🏺 已捧起【' + RELIC_BY_ID[id].name + '】· 按住 V / 左握 360° 细赏！', 4.5)
    return true
  }

  /** 桌面展台一键切换：探险指挥台 ↔ 3D 私人收藏室 */
  toggleDeskViewMode(eye?: T.Vector3, low = false): DeskViewMode {
    const next = this.collection.toggleDeskViewMode()
    this.portals.setDeskViewMode(next)
    if (eye && !this.beaconVisible) {
      this.toggleDesk(eye, low)
    }
    this.syncBeacon()
    this.feedback.playChargeReady()
    this.message(
      next === 'gallery'
        ? '🏛 已切换至【3D 私人收藏室】· 展示矿物陈列架、古代遗物台与传说主座！'
        : '🧭 已切回【探险指挥台】· 查看主晶星阵进度与开灯/关灯徽记',
      4,
    )
    this.schedulePersist()
    this.onWorld?.()
    return next
  }

  /** 工坊升级与涂装装备 API（供 UI 与测试调用） */
  upgradeHammer() {
    const res = this.collection.upgradeHammer()
    if (res.ok) {
      this.applyWorkshopToSystems()
      this.feedback.playFinaleChord()
      this.message('⚒ 飞锤工坊升至 ' + res.newTier + ' 阶！', 4.2)
      this.schedulePersist()
    }
    return res
  }

  upgradeGrapple() {
    const res = this.collection.upgradeGrapple()
    if (res.ok) {
      this.applyWorkshopToSystems()
      this.feedback.playFinaleChord()
      this.message('⚒ 磁吸涡流升至 ' + res.newTier + ' 阶！', 4.2)
      this.schedulePersist()
    }
    return res
  }

  upgradeCharm(id: CharmId) {
    const res = this.collection.upgradeCharm(id)
    if (res.ok) {
      this.applyWorkshopToSystems()
      this.feedback.playChargeReady()
      this.message('✦ 探险护符强化成功！', 3.6)
      this.schedulePersist()
    }
    return res
  }

  equipSkin(skinId: SkinId) {
    const ok = this.collection.equipSkin(skinId)
    if (ok) {
      this.feedback.playChargeReady()
      this.message('🎨 已装备收藏涂装【' + SKIN_BY_ID[skinId].name + '】！', 3.5)
      this.schedulePersist()
    }
    return ok
  }

  setGalleryMineralSlot(slot: 0 | 1 | 2 | 3, mineralId: MineralId | null) {
    const ok = this.collection.setGalleryMineralSlot(slot, mineralId)
    if (ok) {
      this.syncBeacon()
      this.schedulePersist()
    }
    return ok
  }

  setGalleryRelicSlot(slot: 0 | 1 | 2, relicId: RelicId | null) {
    const ok = this.collection.setGalleryRelicSlot(slot, relicId)
    if (ok) {
      this.syncBeacon()
      this.schedulePersist()
    }
    return ok
  }

  setGalleryLegendSlot(mineralId: MineralId | null) {
    const ok = this.collection.setGalleryLegendSlot(mineralId)
    if (ok) {
      this.syncBeacon()
      this.schedulePersist()
    }
    return ok
  }

  selectMission(id: MissionId): boolean {
    if (!this.missions.selectMission(id)) return false
    const spec = this.missions.currentSpec
    // Ensure required surface can be opened when the mission itself is unlocked.
    const portal = this.portals.getActiveCavePortal()
    if (portal && portal.surfaceKind === spec.surface) {
      this.loadCavern()
    }
    this.feedback.playChargeReady()
    this.message('📋 当前任务：' + spec.id + '「' + spec.title + '」· ' + spec.primaryGoalText, 5.2)
    this.schedulePersist()
    this.onWorld?.()
    return true
  }

  toggleSeatedMode() {
    const on = this.motion.toggleSeatedMode()
    this.collection.setSeatedMode(on)
    this.schedulePersist()
    this.feedback.playChargeReady()
    this.message(
      on
        ? '已开启舒适/坐姿模式：桌面 C下蹲/Shift轻跳 · VR右B或摇杆下蹲/右A或摇杆上跳'
        : '已关闭坐姿模式：恢复纯头显自然体感（低头下蹲 / 侧身闪避 / 原地轻跳）',
      4.5,
    )
    this.onWorld?.()
    return on
  }

  message(text: string, seconds = 3.5) {
    this.hint = text
    this.expiry = seconds
  }

  completeFinale(extraGems = 0) {
    this.engine.completeMinecartRun()
    this.collection.syncV1(this.engine.getState())
    this.collection.recordMineral('heart_moonstone', 18.6, false, false, false)
    this.total += 1 + extraGems
    this.last = 'heart_moonstone'
    this.inspectRelicId = null
    this.feedback.playFinaleChord()
    this.persist()
    this.message('通关成功！地心月光主晶已点亮，桌面展台永久珍藏 6 大宝石并解锁传说主座', 8)
    this.onWorld?.()
  }

  nextSpatialTarget(): NextTarget {
    const s = this.engine.getState()
    const portal = this.portals.getActiveCavePortal()
    if (s.minecartCompleted) return 'done'
    if (s.currentAct === 1) return 'wall'
    if (s.currentAct === 2) {
      if (!this.beaconVisible && portal?.surfaceKind !== 'floor') return 'desk'
      return 'floor'
    }
    if (s.currentAct === 3) return 'ceiling'
    return 'gate'
  }

  hitsStarGate(ray: T.Ray) {
    const portal = this.portals.getActiveCavePortal()
    if (!this.ready || !portal || !portal.isGrandStarGate) return false
    if (this.mine.right >= 0 && !this.mine.nodes[this.mine.right]?.fractured) return false
    const facing = ray.direction.dot(this.mine.normal)
    if (facing >= -0.05) return false
    const t = this.target.subVectors(this.mine.center, ray.origin).dot(this.mine.normal) / facing
    if (t < 0 || t > 5.5) return false
    const r = portal.radius * 0.72
    return ray.at(t, this.target).distanceToSquared(this.mine.center) <= r * r
  }

  get location() {
    const d = this.portals.getActiveCavePortal()
    if (d?.isGrandStarGate) return '终极星门'
    if (d?.surfaceKind === 'floor') return '雾霭深井'
    if (d?.surfaceKind === 'ceiling') return '午夜星穹'
    return this.lightPhase === 'night' ? '幽蓝矿道' : '晨曦明窟'
  }

  /** Stage A: Emit pure-shader Sonar exploration pulse from left hand (or eye fallback). */
  triggerSonar(origin?: T.Vector3): boolean {
    if (!this.ready) return false
    const src = origin ?? (this.muzzle.lengthSq() > 0.001 ? this.muzzle : this.eye)
    return this.mine.triggerSonar(src)
  }

  /** Stage A: Physically slap/pull/click the 3D Explorer Lantern to toggle Day ☀ / Night 🌙! */
  slapLantern(): boolean {
    this.lantern.nudge(4.8, 2.2)
    if (this.onLanternToggle) {
      this.onLanternToggle()
    } else {
      this.change(this.lightPhase === 'day' ? 'twilight_mine' : 'sunlit_canyon')
    }
    return true
  }

  /** Stage A: Hide MR living-room Stage A props when transitioning into VR Minecart Cathedral. */
  setCathedralActive(inCathedral: boolean) {
    if (inCathedral) {
      this.lantern.hide()
      this.unbox.reset()
      this.swarm.setCompanionVisual(false, this.eye, this.eye, this.companion.scale)
    }
  }

  /** Stage A: Spawn a Light-Shy Thief Critter on demand (used naturally in Night phase & in E2E/tests). */
  spawnThiefNow(): boolean {
    if (!this.ready || this.lightPhase !== 'night' || this.swarm.thief.state !== 'hidden') return false
    const loot = this.mine.grapple.loot
    for (let i = 0; i < loot.length; i++) {
      const g = loot[i]!
      if (!g.active || g.lane >= 0) continue
      if (
        g.gemId === 'nebula_amethyst' ||
        g.gemId === 'aurora_emerald' ||
        g.gemId === 'star_sapphire' ||
        g.gemId === 'heart_moonstone'
      )
        continue
      return this.swarm.spawnThief(this.mine.center, this.mine.normal, g)
    }
    return false
  }

  /** Stage A: Launch a yanked Geode or Dusty Ancient Relic to 0.65m in front of the player's eyes! */
  launchUnboxFromTug(kind: UnboxKind, fromWorld: T.Vector3, forceRoll?: number) {
    const pickRelic = () => {
      const chapter = this.missions.currentSpec.chapter
      const relState = this.collection.getState().relics
      let fallback = RELIC_CATALOG[0]!
      for (let i = 0; i < RELIC_CATALOG.length; i++) {
        const r = RELIC_CATALOG[i]!
        if (r.chapter <= chapter && !relState[r.id]?.discovered) return r
        if (r.chapter <= chapter) fallback = r
      }
      for (let i = 0; i < RELIC_CATALOG.length; i++) {
        const r = RELIC_CATALOG[i]!
        if (!relState[r.id]?.discovered) return r
      }
      return fallback
    }

    if (kind === 'dusty_relic') {
      const relicSpec = pickRelic()
      this.unbox.launch(
        'dusty_relic',
        fromWorld,
        this.eye,
        this.direction,
        'relic',
        'nebula_amethyst',
        null,
        relicSpec.id,
        relicSpec.name,
        0xe8bc74,
        false,
        false,
      )
      this.message('✨ 拂尘清扫古物', 3.0)
      return
    }

    const rVal = forceRoll !== undefined ? forceRoll : Math.random()
    // 10% Easter Egg: panicked Golden Treasure Bat bursts out of the Geode!
    if (rVal >= 1 - V3_STAGE_A_CONFIG.GEODE_BAT_CHANCE) {
      this.unbox.launch(
        'geode',
        fromWorld,
        this.eye,
        this.direction,
        'treasure_bat',
        'honey_citrine',
        null,
        null,
        '黄金财宝蝠',
        0xffd25a,
        true,
        false,
      )
      this.message('🔨 敲开神秘晶洞', 3.0)
      return
    }

    // 20%: 3D Ancient Relic nestled inside the Geode!
    if (rVal >= 0.7) {
      const relicSpec = pickRelic()
      this.unbox.launch(
        'geode',
        fromWorld,
        this.eye,
        this.direction,
        'relic',
        'nebula_amethyst',
        null,
        relicSpec.id,
        relicSpec.name,
        0xe5b96e,
        false,
        false,
      )
      this.message('🔨 敲开神秘晶洞', 3.0)
      return
    }

    // 70%: High-rarity / Crown / Shiny Mineral from existing 30-mineral catalog!
    const finaleDone = this.engine.getState().minecartCompleted
    let count = 0
    for (let i = 0; i < MINERAL_CATALOG.length; i++) {
      const m = MINERAL_CATALOG[i]!
      if (m.id === 'heart_moonstone' && !finaleDone) continue
      if (m.rarity === 'rare' || m.rarity === 'exotic' || m.rarity === 'legendary') count++
    }
    let pickIdx = Math.floor(Math.random() * Math.max(1, count))
    let chosen = MINERAL_CATALOG[2]!
    for (let i = 0; i < MINERAL_CATALOG.length; i++) {
      const m = MINERAL_CATALOG[i]!
      if (m.id === 'heart_moonstone' && !finaleDone) continue
      if (m.rarity === 'rare' || m.rarity === 'exotic' || m.rarity === 'legendary') {
        if (pickIdx <= 0) {
          chosen = m
          break
        }
        pickIdx--
      }
    }
    const crownRoll = Math.random()
    const isGiant = crownRoll > 0.72
    const isMini = !isGiant && crownRoll < 0.14
    const carat = isGiant
      ? Math.round((chosen.giantCrownMin + (chosen.maxCarat - chosen.giantCrownMin) * 0.6) * 100) / 100
      : isMini
        ? Math.round((chosen.minCarat + (chosen.miniCrownMax - chosen.minCarat) * 0.4) * 100) / 100
        : Math.round(((chosen.minCarat + chosen.maxCarat) * 0.56) * 100) / 100
    const isShiny = Math.random() < 0.24

    this.pendingUnboxMineral = chosen.id
    this.pendingUnboxCarat = carat
    this.pendingUnboxMiniCrown = isMini
    this.pendingUnboxGiantCrown = isGiant
    this.pendingUnboxShiny = isShiny
    this.unbox.launch(
      'geode',
      fromWorld,
      this.eye,
      this.direction,
      'mineral',
      chosen.baseGemId,
      chosen.id,
      null,
      chosen.name,
      chosen.colorHex,
      isShiny,
      isMini || isGiant,
    )
    this.message('🔨 敲开神秘晶洞', 3.0)
  }

  guidance(xr: boolean, view?: string): GuidanceSnapshot {
    const s = this.engine.getState(),
      portal = this.portals.getActiveCavePortal(),
      next = this.nextSpatialTarget(),
      mSnap = this.missions.snapshot()

    // Stage A minimalist 2–6 char tactile badges take priority during live tactile moments!
    if (this.unbox.active) {
      if (this.unbox.phase === 'revealed') {
        return {
          headline: '✦ ' + this.unbox.rewardLabel,
          detail: '',
          control: '',
          next,
        }
      }
      if (this.unbox.kind === 'dusty_relic') {
        const pct = Math.round((1 - this.unbox.dustLevel) * 100)
        return {
          headline: '✨ 拂尘 ' + pct + '%',
          detail: '',
          control: xr ? '右手轻挥拂尘' : '鼠标划过拂尘',
          next,
        }
      }
      return {
        headline: this.unbox.phase === 'geode_cracked' ? '🔨 砸晶洞 2/2' : '🔨 砸晶洞 1/2',
        detail: '',
        control: xr ? '右手轻敲晶洞' : '点击敲开晶洞',
        next,
      }
    }
    if (this.swarm.geodeBat.active) {
      return {
        headline: '⚡ 黄金财宝蝠!',
        detail: '',
        control: xr ? '挥锤拦截爆宝' : '点击拦截爆宝',
        next,
      }
    }
    if (this.swarm.thief.state === 'stunned') {
      return {
        headline: '☀ 闪晕! 左手拽回',
        detail: '',
        control: xr ? '左扳机钩拽夺回' : '右键/E 钩拽夺回',
        next,
      }
    }
    if (this.swarm.thief.state === 'sneaking' || this.swarm.thief.state === 'fleeing') {
      return {
        headline: '🌙 偷矿影灵 · 拍灯☀',
        detail: '',
        control: xr ? '拍提灯开灯☀闪晕' : '点提灯/B开灯☀闪晕',
        next,
      }
    }
    if (this.mine.grapple.tugHooked) {
      const pct = Math.round(this.mine.grapple.tugTension * 100)
      return {
        headline: '⚡ 拔河拽出 ' + pct + '%',
        detail: '',
        control: xr ? '左手向后猛拽' : '按住E/右键蓄力拔出',
        next,
      }
    }
    if (this.lantern.hovered) {
      return {
        headline: this.lightPhase === 'day' ? '🏮 拍灯 → 🌙关灯' : '🏮 拍灯 → ☀开灯',
        detail: '',
        control: xr ? '伸手拍击提灯' : '点击提灯切灯',
        next,
      }
    }
    if (this.inspecting && this.inspectRelicId) {
      const rSpec = RELIC_BY_ID[this.inspectRelicId]
      return {
        headline: '🏺 ' + rSpec.name,
        detail: rSpec.lore,
        control: xr ? '松开左握收回' : '松开 V 收回',
        next,
      }
    }
    if (this.inspecting && this.last)
      return {
        headline: gemNames[this.last] + (this.lastShiny ? ' ✦' : ''),
        detail: '',
        control: xr ? '松开左握收回' : '松开 V 收回',
        next,
      }
    if (this.tide.isWarning) {
      const sec = Math.max(1, Math.ceil(this.tide.countdownSeconds))
      return {
        headline: '⚡ 潮汐 ' + sec + 's → ' + (this.lightPhase === 'day' ? '🌙' : '☀'),
        detail: '',
        control: this.defaultControl(xr, s.hammerTier),
        next,
      }
    }
    if (this.badge)
      return {
        headline:
          this.deskViewMode === 'gallery'
            ? '🧭 指挥台'
            : this.lightPhase === 'day'
              ? '🌙 关灯荧光'
              : '☀ 开灯日光',
        detail: '',
        control: xr ? '扣右扳机切换' : '点击确认',
        next,
      }
    if (this.starGateAimed && portal?.isGrandStarGate)
      return {
        headline: '★ 终极星门 · 出发',
        detail: '',
        control: xr ? '扣右扳机跃入' : '点击 / Enter 跃入',
        next: 'gate',
      }
    if (this.charge >= 1)
      return {
        headline: '⚡ 蓄力满 · 掷出',
        detail: '',
        control: xr ? '松开右扳机飞出' : '松开按键掷出',
        next,
      }
    if (this.motion.hasDodgeCrit)
      return {
        headline: '⚡ 闪避暴击',
        detail: '',
        control: xr ? '甩锤暴击' : '点击暴击',
        next,
      }
    const liveOre = this.mine.nodes[this.mine.right]
    const liveLock = !!this.swarm.focus || (!!liveOre && !liveOre.fractured) || this.mine.secretAimed
    if (this.expiry > 0 && (this.expiry > 2.4 || !liveLock))
      return {
        headline: this.hint,
        detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
        control: this.defaultControl(xr, s.hammerTier),
        next,
      }
    if (!xr) {
      if (view === '2' && !this.beaconVisible)
        return {
          headline: this.engine.canOpenSurface('desk') ? '○ 桌面画圈 · 星阵罗盘' : '🔒 先采星云紫晶',
          detail: '',
          control: '左键拖圈 / G 收藏室',
          next,
        }
      if (view === '3' && portal?.surfaceKind !== 'floor' && (portal?.center[1] ?? 1) > 0.48)
        return {
          headline: this.engine.canOpenSurface('floor') ? '○ 地面画圈 · 雾霭深井' : '🔒 先采星云紫晶',
          detail: '',
          control: '左键拖圈',
          next,
        }
      if (view === '4' && portal?.surfaceKind !== 'ceiling' && (portal?.center[1] ?? 1) < 1.65)
        return {
          headline: this.engine.canOpenSurface('ceiling') ? '○ 天穹画圈 · 午夜星穹' : '🔒 先采极光海绿晶',
          detail: '',
          control: '左键拖圈',
          next,
        }
    }
    if (!portal) {
      if (s.currentAct === 2)
        return {
          headline: !this.beaconVisible ? '○ 画圈唤星阵罗盘' : '○ 脚下画圈开深井',
          detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
          control: xr ? '右握画圈' : '左键拖圈',
          next,
        }
      if (s.currentAct === 3)
        return {
          headline: '○ 抬头画圈开星穹',
          detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
          control: xr ? '右握画圈' : '左键拖圈',
          next: 'ceiling',
        }
      if (s.currentAct === 4)
        return {
          headline: s.minecartCompleted ? '○ 画圈寻宝 / ★ 星门' : '○ 画圈展终极星门',
          detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
          control: xr ? '右握画圈' : '左键拖圈',
          next,
        }
      return {
        headline: '○ 画圈开洞',
        detail: '空手画圈开裂隙，轻点声呐探矿、回旋掷锤破壳与拔河开箱',
        control: xr ? '右握按住画圈' : '左键拖圈',
        next: 'wall',
      }
    }
    if (xr && this.closeToRim)
      return {
        headline: '退半步 · 甩锤',
        detail: '',
        control: '右扳机轻甩',
        next,
      }
    if (this.mine.grapple.available < 5)
      return {
        headline: '🌀 极速吸宝清场',
        detail: '',
        control: xr ? '长按左扳机' : '长按 E / 右键',
        next,
      }
    if (this.pullCount)
      return {
        headline: '🌀 吸入 ×' + this.pullCount,
        detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
        control: xr ? '长按左扳机' : '长按 E / 右键',
        next,
      }
    const creature = this.swarm.focus
    if (creature) {
      const shield = this.swarm.isShieldActive(creature)
      const cSpec = CRITTER_BY_ID[creature.speciesId]
      return {
        headline:
          cSpec.name +
          (shield ? (creature.shield === 'shadow_shield' ? ' ☀破盾' : ' 🌙破壳') : '') +
          ' ' +
          '◆'.repeat(creature.hp),
        detail: '',
        control: xr ? '左脉冲 / 右弹反' : 'E脉冲 / 点击弹反',
        next: 'ceiling',
      }
    }
    if (this.mine.secretAimed && this.mine.secretActive && !this.mine.secretBroken) {
      return {
        headline: '🧱 裂纹暗墙 ' + '◆'.repeat(this.mine.secretHp) + '◇'.repeat(this.mine.secretMaxHp - this.mine.secretHp),
        detail: '',
        control: xr ? '甩锤砸穿暗墙' : '点击/F 砸穿暗墙',
        next,
      }
    }
    if (this.mine.secretActive && this.mine.secretBroken && this.mine.secretTugState === 'loosened') {
      return {
        headline: '⚡ 暗格原石 · 拽出',
        detail: '',
        control: xr ? '左扳机钩住猛拽' : '按住E/右键拔出',
        next,
      }
    }
    const ore = this.mine.nodes[this.mine.right]
    if (ore && !ore.fractured) {
      if (ore.tugState === 'loosened') {
        return {
          headline: ore.buriedDeposit === 'dusty_relic' ? '🏺 尘封古物 · 拽出' : '💎 原石晶洞 · 拽出',
          detail: '',
          control: xr ? '左扳机钩住向后拽' : '按住E/右键拔出',
          next,
        }
      }
      if (ore.buriedCrust > 0.5) {
        return {
          headline: ore.sonarTimer > 0 ? '📡 隐藏原石 · 破壳' : '🪨 埋藏岩壳',
          detail: '',
          control: xr ? '甩锤剥壳 / 轻点左扳机声呐' : '点击剥壳 / Q 声呐',
          next,
        }
      }
      const traitTag =
        ore.phaseTrait === 'day_only'
          ? ' ☀'
          : ore.phaseTrait === 'night_only'
            ? ' 🌙'
            : ore.phaseTrait === 'dual_shell'
              ? ore.shellIntact
                ? ' ☀壳'
                : ' 🌙核'
              : ore.phaseTrait === 'tide_flash'
                ? ' ⚡'
                : ore.isPeekSecret
                  ? ' ✦'
                  : ''
      return {
        headline:
          gemNames[ore.gemId] +
          traitTag +
          ' ' +
          '◆'.repeat(ore.hp) +
          '◇'.repeat(ore.maxHp - ore.hp),
        detail: '',
        control: this.defaultControl(xr, s.hammerTier),
        next,
      }
    }
    if (this.swarm.root.visible && this.swarm.count)
      return {
        headline: '晶怪 ×' + this.swarm.count,
        detail: '',
        control: xr ? '脉冲/弹反 · 拍灯破盾' : 'E/点击 · B破盾',
        next: portal.surfaceKind === 'floor' ? 'floor' : 'ceiling',
      }
    if (this.available)
      return {
        headline: '💎 掉落 ×' + this.available,
        detail: '',
        control: xr ? '长按左扳机吸入' : '长按 E / 右键吸入',
        next,
      }
    if (portal.isGrandStarGate)
      return {
        headline: '★ 终极星门',
        detail: '',
        control: xr ? '扣右扳机跃入' : '点击 / Enter 跃入',
        next: 'gate',
      }
    if (mSnap.harmonicActive && portal.surfaceKind === 'wall')
      return {
        headline: '♪ 晶柱 ' + mSnap.harmonicStep + '/3' + (this.lightPhase === 'day' ? ' (🌙显序)' : ''),
        detail: mSnap.primaryText,
        control: xr ? '依序甩锤' : '依序点击',
        next: 'wall',
      }
    if (this.mine.empty)
      return {
        headline: '○ 再画圈刷矿',
        detail: '',
        control: xr ? '右握画圈' : '左键拖圈',
        next,
      }
    if (s.currentAct === 2 && !this.beaconVisible)
      return {
        headline: '○ 桌面画圈 · 星阵罗盘',
        detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
        control: xr ? '腰前画圈' : '按2桌面画圈',
        next,
      }
    return {
      headline: this.location,
      detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
      control: this.defaultControl(xr, s.hammerTier),
      next,
    }
  }

  private missionStatusDetail(
    mSnap: ReturnType<MissionDirector['snapshot']>,
    _act: number,
    completed: boolean,
  ) {
    if (completed) return '已通关 · 自由寻宝'
    return mSnap.missionId + ' ' + mSnap.title + ' (' + mSnap.primaryProgress + '/' + mSnap.primaryTarget + ')'
  }

  private defaultControl(xr: boolean, _tier: ToolTier) {
    if (!xr) return 'Q声呐 · 点击甩锤 · E吸/拽 · 点提灯/B切灯'
    return '轻点左声呐 · 右甩锤 · 左长按吸/拽 · 拍提灯'
  }

  guide(xr: boolean, view?: string) {
    return this.guidance(xr, view).headline
  }

  allow(surface: SurfaceKind) {
    if (this.engine.canOpenSurface(surface)) return true
    this.message(surface === 'ceiling' ? '🔒 先采极光海绿晶' : '🔒 先采星云紫晶', 3.0)
    return false
  }

  private applyLightPhase(phase: LightPhase, fromTide = false) {
    this.theme = phase === 'day' ? 'sunlit_canyon' : 'twilight_mine'
    if (!fromTide) this.tide.setPhase(phase)
    this.portals.setLightPhase(phase)
    const portal = this.portals.getActiveCavePortal()
    if (portal?.surfaceKind === 'wall') {
      const gallery = this.portals.gallery
      this.mine.rebindVisuals(gallery.state, gallery.phase, gallery.sites, gallery.buried, gallery.secretUniform)
    }
    this.mine.setLightPhase(phase, this.tide.isFlashActive)
    this.swarm.setLightPhase(phase)
    this.lantern.setLightPhase(phase, fromTide ? 2.4 : 3.8)
    queueMicrotask(this.syncBeacon)
  }

  private loadCavern() {
    const root = this.portals.root
    root.updateWorldMatrix(true, false)
    const gallery = this.portals.gallery
    const isShaft = gallery.name === 'misty_shaft'
    const isDome = gallery.name === 'starlight_dome'
    const spec = this.missions.currentSpec
    const matchesMissionSurface =
      (isShaft && spec.surface === 'floor') ||
      (isDome && spec.surface === 'ceiling') ||
      (!isShaft && !isDome && spec.surface === 'wall')
    const initialPhase: LightPhase = isDome || gallery.name === 'twilight_mine' ? 'night' : 'day'
    this.theme = initialPhase === 'day' ? 'sunlit_canyon' : 'twilight_mine'
    const tideOn = isShaft || isDome || (matchesMissionSurface && spec.tideEnabled)
    this.tide.configure(tideOn, initialPhase, matchesMissionSurface ? spec.tideIntervalSec : undefined)
    this.portals.setTideWarning(0)
    this.mine.bind(
      gallery.sites,
      gallery.state,
      root.matrixWorld,
      isShaft,
      gallery.phase,
      gallery.buried,
      gallery.secretWall,
      gallery.secretUniform,
    )
    this.mine.setLightPhase(initialPhase, false)
    this.swarm.clear()
    this.swarm.setLightPhase(initialPhase)
    this.lantern.setLightPhase(initialPhase, 2.2)
    const portal = this.portals.getActiveCavePortal()
    if (portal) {
      this.lantern.mountNearPortal(this.mine.center, this.mine.normal, portal.radius, this.eye)
    }
    // Deploy invasion in Starlight Dome OR in Mission 2-4 Brood Spider Trial inside Misty Shaft!
    this.invasion = isDome || (isShaft && matchesMissionSurface && spec.bossTrial === 'brood_spider')
    this.ready = false
  }

  opened(surface: SurfaceKind, eye: T.Vector3) {
    this.expiry = 0
    this.eye.copy(eye)
    if (surface === 'wall') this.awaitingWall = false
    if (surface === 'desk') {
      this.normal.fromArray(this.portals.getDeskBeacon()!.normal).normalize()
      this.portals.alignDesk(eye, this.normal)
      this.syncBeacon()
      this.message(this.deskViewMode === 'gallery' ? '🏛 私人收藏室' : '🧭 星阵罗盘', 3.4)
    } else {
      this.loadCavern()
    }
    this.feedback.playPortalOpen(surface)
  }

  returnWall() {
    if (!this.portals.restoreWall()) return false
    this.awaitingWall = false
    this.loadCavern()
    this.feedback.playPortalOpen('wall')
    this.onWorld?.()
    return true
  }

  toggleDesk(eye: T.Vector3, low = false) {
    if (this.beaconVisible) {
      this.portals.closePortal('desk')
      this.expiry = 0
      return
    }
    this.portals.openPortal({
      id: 'sim-desk',
      biome: this.theme,
      surfaceKind: 'desk',
      normal: [0, 1, 0],
      center: [eye.x, eye.y - (low ? 0.615 : 0.309), eye.z - (low ? 1.02 : 1.21)],
      radius: 0.36,
      openProgress: 1,
      isGrandStarGate: false,
    })
    this.opened('desk', eye)
  }

  change(theme: Theme) {
    const phase: LightPhase = theme === 'sunlit_canyon' ? 'day' : 'night'
    this.applyLightPhase(phase, false)
    this.feedback.playLanternClick(phase)
    this.feedback.playPhaseSwitch(phase)
    this.message(phase === 'day' ? '☀ 开灯日光' : '🌙 关灯荧光', 2.4)
  }

  /** 点击桌面展台前方铭牌（指挥台模式下切明暗，收藏室模式下切回指挥台） */
  activateDeskBadge(onCommandToggle: () => void) {
    if (this.deskViewMode === 'gallery') {
      this.toggleDeskViewMode()
      return
    }
    onCommandToggle()
  }

  resetRoom() {
    this.mine.clear()
    this.swarm.clear()
    this.effects.clear()
    this.unbox.reset()
    this.lantern.hide()
    this.companion.reset()
    this.motion.reset()
    this.tide.reset('day')
    this.portals.setTideWarning(0)
    this.invasion =
      this.awaitingWall =
      this.closeToRim =
      this.ready =
      this.starGateAimed =
      this.prevReel =
      this.prevPullInput =
      this.leftUsedPull =
        false
    this.charge =
      this.lens =
      this.pulse =
      this.expiry =
      this.swing =
      this.beamReach =
      this.beamPower =
      this.leftHoldTime =
        0
    this.pendingHit = -1
    this.breaking = false
  }

  resetProgress() {
    this.writeFailed = !this.storageV2.reset(this.engine)
    this.collection.reset(this.engine.getState())
    this.missions.syncFromSave()
    this.portals.setDeskViewMode('command')
    this.applyWorkshopToSystems()
    this.resetRoom()
    this.portals.closePortal('desk')
    this.portals.setGrandReady(false)
    const previous = this.portals.getActiveCavePortal()
    if (previous?.surfaceKind === 'wall') this.loadCavern()
    else if (previous) this.portals.closePortal(previous.surfaceKind)
    this.total = 0
    this.last = null
    this.lastShiny = false
    this.inspectRelicId = null
    this.lastRoll = null
    this.lastRelicRoll = null
    this.xrCodexPage = 0
    this.syncBeacon()
    this.onStateChange?.()
    this.message(this.writeFailed ? '已重置本局' : '存档已重置', 2.6)
  }

  private launch() {
    this.swing = 1
    this.feedback.pulseSwing()
    this.effects.launch()
  }

  manual(ray: T.Ray, assist: boolean, thrown = true, charged = false) {
    const perfect = this.mine.perfectCatchTimer > 0
    if (this.onCustomThrow(ray, this.hammer, charged, perfect)) return true
    if (this.ready) {
      if (this.mine.aimSecretWall(ray)) {
        const dodgeCrit = this.motion.consumeDodgeCrit()
        if (this.mine.strikeSecretWall(ray, this.hammer, charged, dodgeCrit)) {
          this.launch()
          return true
        }
      }
      const index = this.mine.aim(ray, assist)
      if (index >= 0) {
        const dodgeCrit = this.motion.consumeDodgeCrit()
        const ok = this.mine.strike(ray, this.hammer, index, thrown, charged, dodgeCrit)
        if (ok) {
          this.launch()
          return true
        }
        if (this.mine.grapple.available < 5) {
          this.message('🌀 宝石已满·吸宝清场', 1.8)
          return false
        }
      }
    }
    if (this.mine.launchFreeFlight(ray, this.hammer, charged)) {
      this.launch()
      return true
    }
    return false
  }

  private connect(left: Hand, ray: T.Ray | null, held: boolean, dt: number) {
    const ribbon = left.tool.children[1] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    const links = ribbon.material.uniforms.uLinks!.value as T.Vector4[]
    const pulling = this.mine.grapple.pulling > 0
    const tugging = this.mine.grapple.tugHooked
    const activeBeam = (!!ray && (held || pulling)) || tugging
    if ((held || tugging) && !this.prevReel && ray) this.feedback.playGrappleCast()
    this.prevReel = held || tugging
    const targetReach = activeBeam ? 4.2 : 0
    this.beamReach = activeBeam
      ? T.MathUtils.damp(this.beamReach, targetReach, 26, dt)
      : T.MathUtils.damp(this.beamReach, 0, 18, dt)
    this.beamPower = T.MathUtils.damp(this.beamPower, activeBeam ? 1 : 0, activeBeam ? 28 : 16, dt)

    if (tugging) {
      this.beamTip.copy(this.mine.grapple.tugAnchor)
    } else {
      let firstGem = this.mine.grapple.links[0]
      if (!firstGem) {
        for (let i = 1; i < this.mine.grapple.links.length; i++) {
          if (this.mine.grapple.links[i]) {
            firstGem = this.mine.grapple.links[i]
            break
          }
        }
      }
      const aimedGem = held ? this.mine.grapple.target : null
      if (firstGem) {
        this.beamTip.copy(firstGem.position)
      } else if (aimedGem && ray) {
        this.beamTip.copy(aimedGem.position)
      } else if (ray && this.beamReach > 0.08) {
        ray.at(Math.max(0.45, this.beamReach), this.beamTip)
      } else {
        this.beamTip.copy(this.muzzle)
      }
    }

    for (let i = 0; i < 4; i++) {
      const g = this.mine.grapple.links[i],
        tip = links[i]!
      if (tugging) {
        tip.set(this.beamTip.x, this.beamTip.y, this.beamTip.z, 0.96 * this.beamPower)
      } else if (g) {
        tip.set(g.position.x, g.position.y, g.position.z, 1)
      } else if (activeBeam && ray) {
        tip.set(
          this.beamTip.x,
          this.beamTip.y,
          this.beamTip.z,
          i === 0 ? 0.95 * this.beamPower : 0.64 * this.beamPower,
        )
      } else {
        tip.w = i === 0 ? -1 : 0
      }
    }
    if (ribbon.material.uniforms.uVortex) {
      ribbon.material.uniforms.uVortex.value = activeBeam
        ? (tugging ? 1.0 + this.mine.grapple.tugTension * 0.5 : pulling ? 1 : 0.72) * this.beamPower
        : 0
    }
    this.effects.beamStrength = activeBeam ? this.beamPower : 0
    this.effects.beamPulling = pulling || tugging
    this.effects.beamEnd.copy(this.beamTip)
    if (held || tugging) this.lens = Math.max(this.lens, 0.78)
  }

  private updateBeaconCue(portal: ReturnType<StencilPortalRenderer['getActiveCavePortal']>) {
    const s = this.engine.getState()
    this.effects.showBeacon = false
    if (!portal || !this.ready) return
    if (portal.isGrandStarGate && !s.minecartCompleted) {
      this.effects.showBeacon = true
      this.effects.guideBeacon.copy(this.mine.center)
      return
    }
    const wanted = s.currentAct === 1 ? 'nebula_amethyst' : s.currentAct === 2 ? 'aurora_emerald' : null
    if (!wanted) return
    for (let i = 0; i < this.mine.count; i++) {
      const n = this.mine.nodes[i]!
      if (!n.fractured && n.gemId === wanted && i !== this.mine.right) {
        this.effects.showBeacon = true
        this.effects.guideBeacon.copy(n.world)
        return
      }
    }
  }

  update(
    dt: number,
    t: number,
    left: Hand,
    right: Hand,
    l: T.Ray | null,
    r: T.Ray | null,
    pull: boolean,
    inspect: boolean,
    trigger: boolean,
    drag?: number,
    viewer?: T.Camera,
    desktopCharge = 0,
    virtualBody: VirtualBodyInput | null = null,
    isDesktop = false,
    tugBoost = false,
  ) {
    if (viewer) {
      this.eye.setFromMatrixPosition(viewer.matrixWorld)
      viewer.getWorldDirection(this.direction)
      if (
        this.awaitingWall &&
        this.expiry < 6.5 &&
        this.portals.wallInView(this.eye, this.direction)
      )
        this.returnWall()
    } else {
      this.direction.set(0, 0, -1)
    }
    this.expiry -= dt
    this.lens = Math.max(0, this.lens - dt * 4.77)
    const state = this.engine.getState()
    this.mine.tier = state.hammerTier
    this.swing = Math.max(0, this.swing - dt * 2.15)
    this.pulse = Math.max(0, this.pulse - dt * 4.2)

    const portal = this.portals.getActiveCavePortal()
    if (portal) {
      this.portals.root.updateWorldMatrix(true, false)
      this.mine.place(this.portals.root.matrixWorld)
      this.ready = portal.openProgress > 0.78
      if (portal.openProgress > 0.25 && (!this.lantern.mesh.visible || portal.openProgress < 0.99)) {
        this.lantern.mountNearPortal(this.mine.center, this.mine.normal, portal.radius, this.eye)
      }
      if (this.ready) this.missions.update(dt)
      if (this.ready && this.invasion) {
        this.invasion = false
        const spec = this.missions.currentSpec
        const matchWave =
          (portal.surfaceKind === 'ceiling' && spec.surface === 'ceiling') ||
          (portal.surfaceKind === 'floor' && spec.bossTrial === 'brood_spider')
        const fortune = this.collection.getState().charms.fortune_charm ?? 0
        const rareChance = V2_PHASE2_CONFIG.FORTUNE_RARE_CRITTER_CHANCE[fortune]!
        const allowRandomRare = !matchWave && (state.currentAct >= 4 || fortune > 0)
        const rareRoll = allowRandomRare && Math.random() < rareChance ? Math.random() : -1
        this.swarm.deploy(
          this.eye,
          this.mine.center,
          this.mine.normal,
          portal.radius,
          matchWave ? spec.critterWave : null,
          matchWave ? spec.bossTrial : 'none',
          rareRoll,
        )
      }
    } else {
      this.ready = false
      this.lantern.hide()
    }

    // Update Body Motion Detector (Side Lean Orb Dodge / Blind-Spot Peek / Seated Mode)
    this.motion.update(
      dt,
      this.eye,
      this.direction,
      virtualBody,
      portal ? this.mine.center : null,
      portal ? this.mine.normal : null,
      portal ? portal.radius : 0,
    )
    if (this.ready && this.motion.isPeeking) {
      this.mine.discoverPeekSecret()
    }

    // Update Cave Timed Light/Dark Tide & rim warning pulse
    if (this.ready) {
      const tideSnap = this.tide.update(dt)
      this.portals.setTideWarning(tideSnap.warningProgress)
      this.mine.setLightPhase(tideSnap.phase, tideSnap.flashWindow > 0)
    } else {
      this.portals.setTideWarning(0)
    }

    left.root.updateWorldMatrix(true, true)
    right.root.updateWorldMatrix(true, true)
    this.leftHandWorld.setFromMatrixPosition(left.root.matrixWorld)
    this.rightHandWorld.setFromMatrixPosition(right.root.matrixWorld)
    this.hammer.fromArray(HAMMER_TIP).applyMatrix4(right.root.matrixWorld)
    this.muzzle.set(0, 0.146, 0).applyMatrix4(left.tool.matrixWorld)
    this.badge =
      !!r &&
      (this.portals.beacon.hitsBadge(r) || this.portals.privateGallery.hitsBadge(r))
    this.portals.beacon.highlight(this.badge)

    // Stage A: Physical 3D Lantern pendulum & VR slap/pull-cord check
    this.lantern.update(dt, t, !this.unbox.active ? r : null)
    if (!isDesktop && this.lantern.mesh.visible) {
      if (this.lantern.checkHandSlap(dt, l ? this.leftHandWorld : null, r ? this.rightHandWorld : null)) {
        this.slapLantern()
      }
    }

    // Stage A: Living-room Geode cracking & Dusty Ancient Relic brushing
    this.unbox.interactWithHand(dt, r ? this.rightHandWorld : null, r, isDesktop)
    this.unbox.update(dt, t)

    this.mine.focus(this.ready && !this.badge && !this.unbox.active ? r : null, this.ready && !this.unbox.active ? l : null)
    this.starGateAimed = !!r && !this.badge && !this.unbox.active && this.hitsStarGate(r)
    this.updateBeaconCue(portal)
    this.closeToRim =
      !!r &&
      trigger &&
      this.ready &&
      !this.badge &&
      !this.unbox.active &&
      this.target.subVectors(r.origin, this.mine.center).dot(this.mine.normal) < MIN_WALL_DISTANCE

    // Always allow right-hand boomerang throw (and living-room Geode / Lantern / Companion hits)!
    if (r && !this.badge) {
      const dodgeReady = this.motion.hasDodgeCrit
      if (this.mine.sampleSwing(dt, r, this.hammer, trigger, dodgeReady)) {
        if (dodgeReady) this.motion.consumeDodgeCrit()
        this.launch()
      }
    } else this.mine.resetSwing()

    this.mine.update(dt, this.hammer)
    if (this.pendingHit >= 0) {
      this.feedback.playStrike(this.pendingHit, this.breaking, 'right')
      this.pulse = 1
      this.pendingHit = -1
      this.breaking = false
    }
    this.mine.flight.pose(right.tool, right.root)
    const fx = this.effects
    fx.muzzle.copy(this.muzzle)
    fx.tip.copy(this.mine.flight.active ? this.mine.flight.current : this.hammer)
    fx.aimEnabled = !!r && !this.badge && !inspect && !this.unbox.active
    fx.showPointer = fx.aimEnabled && trigger
    if (r && fx.showPointer) r.at(1.48, fx.pointer)
    const mSnap = this.missions.snapshot()
    fx.harmonicActive = this.ready && portal?.surfaceKind === 'wall' && mSnap.harmonicActive
    fx.harmonicStep = mSnap.harmonicStep
    fx.harmonicNightRevealed = this.lightPhase === 'night' || this.mine.phaseRadarLevel >= 2

    const hammer = right.tool.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    const lens = left.tool.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    this.charge = Math.max(this.mine.charge, desktopCharge)
    fx.charge = this.charge
    fx.perfectCatchGlow = this.mine.perfectCatchTimer > 0 ? Math.min(1, this.mine.perfectCatchTimer / 0.5) : 0
    const chronoDur = V2_PHASE2_CONFIG.DODGE_CHRONO_SECONDS[this.motion.dodgeChronoLevel]!
    fx.dodgeInspireGlow = this.motion.dodgeBuffTimer > 0 ? Math.min(1, this.motion.dodgeBuffTimer / chronoDur) : 0
    const glow = Math.max(
      this.charge * (0.72 + 0.18 * Math.sin(13 * t)),
      fx.dodgeInspireGlow * 0.85,
      fx.perfectCatchGlow * 0.65,
    )
    const visHammerTier = Math.min(2, this.workshopHammerTier)
    const visGrappleTier = Math.min(2, this.workshopGrappleTier)
    hammer.material.uniforms.uStrike!.value = Math.max(this.pulse, this.swing, glow)
    hammer.material.uniforms.uCrystal!.value = this.charge >= 1 || fx.dodgeInspireGlow > 0.1 ? 2 : visHammerTier
    lens.material.uniforms.uCrystal!.value = -visGrappleTier
    right.tool.material.uniforms.uFitting!.value = visHammerTier - 1
    left.tool.material.uniforms.uFitting!.value = 1 - visGrappleTier
    const skinIdx = this.activeSkinIndex
    if (right.tool.material.uniforms.uSkin) right.tool.material.uniforms.uSkin.value = skinIdx
    if (left.tool.material.uniforms.uSkin) left.tool.material.uniforms.uSkin.value = skinIdx

    const show = inspect && this.canInspect && !!l && !this.pullCount && !this.unbox.active
    const morph = left.mitt.morphTargetInfluences!
    morph[0] = T.MathUtils.damp(morph[0]!, show ? 1 : 0, 18, dt)
    this.effects.inspect(dt, this.last, show, left.root, drag, this.inspectRelicId, this.lastShiny, this.unbox)
    // Strictly mutually exclusive with living-room unboxing & palm inspection -> keeps MR stereo <= 50 DrawCalls!
    left.tool.visible = !this.inspecting && !this.unbox.active
    if (!l) this.mine.grapple.release()
    const active = pull && !this.inspecting && !this.unbox.active
    const aim = this.inspecting || this.unbox.active ? null : l

    // Stage A: Left-trigger Short-Tap Sonar vs Tug-of-War vs Hyper-Speed Magnetic Vortex
    if (active) {
      if (!this.prevPullInput) {
        this.leftHoldTime = 0
        this.leftUsedPull = false
      }
      this.leftHoldTime += dt
      if (!this.mine.grapple.tugHooked && aim) {
        if (this.swarm.thief.state === 'stunned' && this.swarm.aimThief(aim)) {
          this.mine.grapple.hookTug('thief', 0, this.swarm.thief.position, this.muzzle)
          this.leftUsedPull = true
        } else if (this.ready && this.mine.findAimedTugDeposit(aim)) {
          this.tugRewardKind = this.mine.aimedTug.rewardKind
          this.mine.grapple.hookTug(
            this.mine.aimedTug.kind,
            this.mine.aimedTug.index,
            this.mine.aimedTug.position,
            this.muzzle,
          )
          this.leftUsedPull = true
        }
      }
      if (this.mine.grapple.tugHooked) {
        const tk = this.mine.grapple.tugKind
        const ti = this.mine.grapple.tugIndex
        if (tk === 'thief') {
          this.tugAnchorTmp.copy(this.swarm.thief.position)
        } else if (tk === 'secret_alcove') {
          this.tugAnchorTmp.copy(this.mine.secretAlcoveWorld)
        } else if (tk === 'node' && ti >= 0 && ti < this.mine.count) {
          this.tugAnchorTmp.copy(this.mine.nodes[ti]!.world)
        }
        const comfortAutoPull = this.seatedMode || isDesktop
        const ripped = this.mine.grapple.updateTug(dt, true, this.muzzle, this.tugAnchorTmp, comfortAutoPull, tugBoost)
        if (tk === 'node' || tk === 'secret_alcove') {
          this.mine.setDepositTugTension(tk, ti, this.mine.grapple.tugTension)
        }
        if (ripped) {
          this.feedback.playTugRip()
          if (tk === 'thief') {
            this.swarm.captureThief(this.mine.grapple)
          } else if (tk === 'node' || tk === 'secret_alcove') {
            this.mine.markDepositPulled(tk, ti)
            this.launchUnboxFromTug(this.tugRewardKind, this.tugAnchorTmp)
          }
          this.mine.grapple.releaseTug()
        }
      }
    } else if (this.prevPullInput) {
      if (this.mine.grapple.tugHooked) {
        const tk = this.mine.grapple.tugKind
        if (tk === 'node' || tk === 'secret_alcove') {
          this.mine.setDepositTugTension(tk, this.mine.grapple.tugIndex, 0)
        }
        this.mine.grapple.releaseTug()
      } else if (
        this.leftHoldTime > 0 &&
        this.leftHoldTime < V3_STAGE_A_CONFIG.SONAR_TAP_MAX_SECONDS &&
        !this.leftUsedPull &&
        this.ready &&
        !this.inspecting &&
        !this.unbox.active
      ) {
        this.triggerSonar(this.muzzle)
      }
      this.leftHoldTime = 0
      this.leftUsedPull = false
    }
    this.prevPullInput = active

    // Stage A: Natural Night-phase Light-Shy Thief spawn when loose non-keystone gems sit on the floor!
    if (
      this.ready &&
      this.lightPhase === 'night' &&
      !this.unbox.active &&
      this.swarm.thief.state === 'hidden' &&
      this.swarm.thief.spawnCooldown <= 0
    ) {
      const loot = this.mine.grapple.loot
      for (let i = 0; i < loot.length; i++) {
        const g = loot[i]!
        if (!g.active || g.lane >= 0 || g.age < 1.2) continue
        if (
          g.gemId === 'nebula_amethyst' ||
          g.gemId === 'aurora_emerald' ||
          g.gemId === 'star_sapphire' ||
          g.gemId === 'heart_moonstone'
        )
          continue
        this.swarm.spawnThief(this.mine.center, this.mine.normal, g)
        break
      }
    }

    // Stage A: Update CompanionGuide (persistent living-room Star-Sprite, 0 extra DrawCalls!)
    const aimedOre = this.mine.nodes[this.mine.right]
    const needsLightSwitch =
      this.ready &&
      ((!!aimedOre && !aimedOre.fractured && !this.mine.isNodeActiveInPhase(aimedOre)) ||
        (!!this.swarm.focus && this.swarm.isShieldActive(this.swarm.focus)))
    this.companion.update(
      dt,
      t,
      this.eye,
      this.direction,
      l ? this.muzzle : null,
      r ? this.rightHandWorld : null,
      !!portal,
      portal ? this.mine.center : null,
      portal ? this.mine.normal : null,
      this.mine,
      this.mine.grapple,
      this.swarm,
      this.unbox,
      this.lantern,
      needsLightSwitch,
      !isDesktop,
    )

    const swarmActive = active && !this.mine.grapple.tugHooked
    this.swarm.update(
      dt,
      this.eye,
      aim,
      swarmActive,
      state.grappleTier,
      this.muzzle,
      this.mine.grapple,
      this.motion.leanDirection,
    )
    const reel = swarmActive && !this.swarm.focus && this.swarm.busy <= 0
    this.mine.grapple.update(dt, aim, this.muzzle, reel, state.grappleTier, r)
    if (this.mine.grapple.pulling > 0 || this.swarm.busy > 0) this.leftUsedPull = true
    this.connect(left, aim, reel, dt)
    lens.material.uniforms.uStrike!.value = this.lens
    this.effects.update(dt, t, this.mine, this.swarm, this.unbox, this.companion, this.lantern)
  }
}

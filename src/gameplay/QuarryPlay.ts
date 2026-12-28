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
  type VirtualBodyInput,
  type WorkshopTier,
} from '../types/contracts-v2'
import { HAMMER_TIP, type hands } from '../assets/Equipment'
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
import {
  CollectionManager,
  CRITTER_BY_ID,
  MINERAL_BY_ID,
  RELIC_BY_ID,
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
// world-space boomerang throws, dual-phase tides, 12-mission campaign,
// 30-mineral / 12-relic / 8-critter collection, 4-tier workshop, skins,
// motion detection, vortex pulling, sound and chapter transitions happen here.
export class QuarryPlay {
  readonly engine = new MiningAdventureEngine()
  readonly feedback = new PentatonicCrystalSynth()
  readonly mine = new ResonanceMining()
  readonly effects = new HarvestEffects()
  readonly swarm = new CritterSwarm()
  readonly motion = new BodyMotionDetector()
  readonly tide = new LightPhaseTide()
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
  private pulse = 0
  private pendingHit = -1
  private breaking = false
  private lens = 0
  private charge = 0
  private beamReach = 0
  private beamPower = 0
  private prevReel = false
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
  private xrCodexPage = 0 // 0 = off (normal guidance), 1 = Missions, 2 = Minerals/Relics, 3 = Critters/Workshop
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
    this.message(
      '🏺 古代遗物盲盒' +
        (roll.isNewDiscovery ? '【新收藏】' : '') +
        '：' +
        spec.name +
        '！按住 V / 左握掌心 360° 赏玩',
      5.5,
    )
  }

  private onCatch = (chain: number) => {
    this.feedback.playCatch(chain)
  }

  private onChargeReady = () => {
    this.feedback.playChargeReady()
  }

  private onPhaseEvent = (kind: OrePhaseEventKind, _node: MineableNodeState) => {
    if (kind === 'shell_melted') {
      this.feedback.playStrike(3, false, 'right')
      this.pulse = 1
      this.message('☀ 双相霜壳已融化！按 B / 左手 X 关灯🌙一锤破荧光核！', 4.5)
    } else if (kind === 'peek_found') {
      this.feedback.playPeekFound()
      this.missions.onPeekSecretDiscovered()
      this.message('✦ 探头发现死角秘宝！甩锤击碎可获得珍稀矿石与古代遗物！', 4.5)
    } else {
      this.feedback.playArmorBounce()
      if (kind === 'need_day') this.message('☀ 日光折射矿 · 按 B / 左手 X 开灯显形（或蓄力破甲）！', 3.4)
      else if (kind === 'need_night') this.message('🌙 暗处荧光隐形矿 · 按 B / 左手 X 关灯显现荧光矿脉！', 3.4)
      else if (kind === 'need_day_shell') this.message('☀ 双相霜壳矿 · 先开灯融化外层霜壳，再关灯破核！', 3.6)
      else if (kind === 'need_night_core') this.message('🌙 荧光核已裸露 · 关灯即可一锤粉碎！', 3.4)
      else if (kind === 'need_tide') this.message('⚡ 潮汐闪现矿 · 等待明暗潮汐翻相瞬间闪现高额爆宝！', 3.6)
    }
  }

  private onCustomThrow = (ray: T.Ray, head: T.Vector3, charged: boolean, perfectCatch: boolean) => {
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
        this.message('★ 奇遇击落【' + spec.name + '】！爆满稀有奇晶与 +15 矿点！', 5.5)
      }
    }
    this.schedulePersist()
  }

  private onRareAppeared = (speciesId: CritterSpeciesId) => {
    const spec = CRITTER_BY_ID[speciesId]
    this.collection.recordCritterEncounter(speciesId, false)
    this.feedback.playPeekFound()
    this.message('★ 罕见奇遇【' + spec.name + '】现身！停留短暂，速速击落爆珍稀矿与古物！', 5.5)
  }

  private onRareFled = (speciesId: CritterSpeciesId) => {
    const spec = CRITTER_BY_ID[speciesId]
    this.message('【' + spec.name + '】闪身钻回裂隙深处了 · 下次抓紧机会！', 3.4)
  }

  private onShieldBounce = (_c: CritterState, shield: CritterShieldKind) => {
    this.feedback.playArmorBounce()
    this.message(
      shield === 'shadow_shield'
        ? '🌙 晶怪暗影盾护体！按 B / 左手 X 开灯☀破盾，或蓄力掷锤/弹反！'
        : '☀ 晶怪耀斑壳护体！按 B / 左手 X 关灯🌙显弱点，或蓄力掷锤/弹反！',
      3.8,
    )
  }

  private onOrbParried = (at: T.Vector3) => {
    this.feedback.playParry()
    this.effects.collect(at, true)
    this.missions.onOrbParried()
    this.message(
      this.swarm.parryBonusDrops
        ? '✦ Ⅲ阶弹反反杀！能量球轰破护盾并爆出双倍宝石！'
        : '✦ 甩锤弹反晶球！能量球高速反杀晶怪并破盾！',
      3.4,
    )
  }

  private onOrbDodged = () => {
    this.onDodgeSuccess('侧身闪避')
  }

  private onOrbHitPlayer = () => {
    this.feedback.playArmorBounce()
    this.missions.onPlayerHitByOrb()
    this.message('被慢速晶球擦中 · 左右侧身或甩锤迎面弹反！', 2.4)
  }

  private onTideWarning = (secondsLeft: number) => {
    this.feedback.playTideWarning(secondsLeft)
  }

  private onTideFlip = (nextPhase: LightPhase) => {
    this.applyLightPhase(nextPhase, true)
    this.message(
      '⚡ 洞穴明暗潮汐翻相 → ' +
        (nextPhase === 'day' ? '☀ 开灯日光相' : '🌙 关灯荧光相') +
        ' · 潮汐闪现矿现身！',
      4.5,
    )
    this.onWorld?.()
  }

  private onDodgeSuccess(label: string) {
    this.motion.triggerDodgeInspiration()
    this.feedback.playDodgeInspire()
    const dur = V2_PHASE2_CONFIG.DODGE_CHRONO_SECONDS[this.motion.dodgeChronoLevel]!
    this.message('⚡ ' + label + '成功！' + dur.toFixed(1) + 's 灵感充能 · 下锤暴击 + 弹跳连碎！', 2.6)
  }

  private onMissionSettlement = (settlement: MissionSettlement) => {
    this.feedback.playFinaleChord()
    if (settlement.bonusRelic) {
      this.inspectRelicId = settlement.bonusRelic.relicId
      this.lastRelicRoll = settlement.bonusRelic
    }
    const starText = '★'.repeat(settlement.stars) + '☆'.repeat(3 - settlement.stars)
    this.message(
      '🎉 关卡 ' +
        settlement.missionId +
        '「' +
        settlement.title +
        '」完成 ' +
        starText +
        ' (+' +
        settlement.rewardOres +
        '矿点)',
      6.5,
    )
    this.schedulePersist()
    this.onMissionSettled?.(settlement)
  }

  constructor(
    scene: T.Scene,
    readonly portals: StencilPortalRenderer,
  ) {
    scene.add(this.effects.root, this.swarm.root)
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
    this.mine.grapple.onCollect = this.onCollect
    this.mine.onHit = this.onHit
    this.mine.onNodeStruck = this.onNodeStruck
    this.mine.onThrowEvent = this.onThrowEvent
    this.mine.onCatch = this.onCatch
    this.mine.onChargeReady = this.onChargeReady
    this.mine.onPhaseEvent = this.onPhaseEvent
    this.mine.onCustomThrow = this.onCustomThrow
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
    return this.effects.inspecting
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

  guidance(xr: boolean, view?: string): GuidanceSnapshot {
    const s = this.engine.getState(),
      portal = this.portals.getActiveCavePortal(),
      next = this.nextSpatialTarget(),
      mSnap = this.missions.snapshot()
    if (this.inspecting && this.inspectRelicId) {
      const rSpec = RELIC_BY_ID[this.inspectRelicId]
      return {
        headline: '🏺 ' + rSpec.name + (xr ? ' · 转动手腕 360° 细赏古物' : ' · 移动鼠标旋转，松开 V 收回'),
        detail: rSpec.lore,
        control: xr ? '松开左侧握键收回遗物' : '松开 V 收回古代遗物',
        next,
      }
    }
    if (this.inspecting && this.last)
      return {
        headline:
          gemNames[this.last] +
          (this.lastShiny ? ' ✦闪光' : '') +
          (xr ? ' · 转动手腕细赏内部流光' : ' · 移动鼠标旋转，松开 V 收回'),
        detail: '每颗主角宝石都藏着独立的立体折射宇宙',
        control: xr ? '松开左侧握键收回宝石' : '松开 V 收回宝石',
        next,
      }
    if (this.tide.isWarning) {
      const sec = Math.max(1, Math.ceil(this.tide.countdownSeconds))
      return {
        headline:
          '⚡ 明暗潮汐 ' +
          sec +
          's 后翻相 → ' +
          (this.lightPhase === 'day' ? '关灯🌙荧光相' : '开灯☀日光相') +
          '！',
        detail: '潮汐翻相瞬间将点亮高额爆宝的【潮汐闪现矿】，准备好甩锤抢矿！',
        control: this.defaultControl(xr, s.hammerTier),
        next,
      }
    }
    if (this.badge)
      return {
        headline:
          this.deskViewMode === 'gallery'
            ? '轻点展台铭牌 · 切回【探险指挥台】'
            : s.minecartCompleted
              ? '轻点桌面徽记 · 切换开灯☀/关灯🌙（按 G 切 3D 收藏室）'
              : this.lightPhase === 'day'
                ? '切换至 🌙 关灯荧光相 · 点亮隐形荧光矿脉'
                : '切换至 ☀ 开灯日光相 · 融化双相霜壳与折射矿',
        detail: '按 G 一键切换 3D 私人收藏室 · 按 M 任务 · 按 J 图鉴 · 按 U 工坊',
        control: xr ? '轻扣右扳机确认切换（或按左手 X）' : '鼠标左键点击确认（或按 B 切相 / G 收藏室）',
        next,
      }
    if (this.starGateAimed && portal?.isGrandStarGate)
      return {
        headline: '终极星门已锁定 · 立即跃入晶窟矿车大圣殿！',
        detail: '乘坐木铜矿车穿越穹顶圣殿，射击晶蝠、狂吸宝石雨并敲响【地心月光主晶】',
        control: xr ? '扣动右扳机跃入星门' : '点击星门或按 Enter 出发',
        next: 'gate',
      }
    if (this.charge >= 1)
      return {
        headline: xr ? '蓄力破甲已满 · 往外轻甩或松开右扳机掷出！' : '蓄力破甲已满 · 松开按键破甲重掷！',
        detail:
          this.workshopHammerTier >= 4
            ? 'Ⅳ阶星穹雷神锤：蓄力金光贯穿厚壳并触发【三连物理弹跳】！'
            : '蓄力金光飞锤可贯穿厚壳/双相护盾，并触发二连弹跳击碎邻近矿簇',
        control: xr ? '轻甩右手或松开右扳机飞出' : '松开左键 / F / 空格破甲掷出',
        next,
      }
    if (this.motion.hasDodgeCrit)
      return {
        headline: '⚡ 闪避灵感充能中 · 立即甩锤触发暴击弹跳连碎！',
        detail: '灵感暴击窗口：下一锤伤害大增且自动触发弹跳连击',
        control: xr ? '按住右扳机轻甩掷出暴击飞锤' : '点击 / F / 空格立即甩出暴击飞锤',
        next,
      }
    const liveOre = this.mine.nodes[this.mine.right]
    const liveLock = !!this.swarm.focus || (!!liveOre && !liveOre.fractured)
    if (this.expiry > 0 && (this.expiry > 3.2 || !liveLock))
      return {
        headline: this.hint,
        detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
        control: this.defaultControl(xr, s.hammerTier),
        next,
      }
    if (!xr) {
      if (view === '2' && !this.beaconVisible)
        return {
          headline: this.engine.canOpenSurface('desk')
            ? '在桌面拖出一个圈 · 召唤全息星阵罗盘 / 3D 私人收藏室'
            : '先在【1 墙面】收集星云紫晶 · 也可按 D/G 预览桌面展台',
          detail: '桌面支持一键切换【探险指挥台 ↔ 3D 私人收藏室】，自由陈列金冠异色矿与古代遗物',
          control: '鼠标左键拖圈（或按 G 切换收藏室）',
          next,
        }
      if (view === '3' && portal?.surfaceKind !== 'floor' && (portal?.center[1] ?? 1) > 0.48)
        return {
          headline: this.engine.canOpenSurface('floor')
            ? '在脚下画一个圈 · 开启雾霭深井开采【极光海绿晶】'
            : '当前尚未解锁深井 · 先在【1 墙面】采集【星云紫晶】',
          detail: '深井含定时明暗潮汐与潮汐闪现矿，掷锤采【极光海绿晶】并解锁第二章任务',
          control: '按住左键画圈 · 点击/F掷锤 · 右键/E极速涡流',
          next,
        }
      if (view === '4' && portal?.surfaceKind !== 'ceiling' && (portal?.center[1] ?? 1) < 1.65)
        return {
          headline: this.engine.canOpenSurface('ceiling')
            ? '在天花板画一个圈 · 开启午夜星穹迎接晶怪入侵'
            : '当前尚未解锁星穹 · 先在【3 深井】采集【极光海绿晶】',
          detail: '星穹晶怪携带暗影盾/耀斑壳并有罕见黄金财宝蝠奇遇，击落获【午夜星蓝宝】',
          control: '左键画圈 · B切相破盾 · 甩锤弹反晶球 · E脉冲/吸宝',
          next,
        }
    }
    if (!portal) {
      if (s.currentAct === 2)
        return {
          headline: !this.beaconVisible
            ? xr
              ? '第二幕：在腰前画小圈召唤星阵罗盘，或低头画圈开启深井！'
              : '第二幕：按 2 桌面画圈召唤星阵罗盘，或按 3 地面画圈开启深井！'
            : xr
              ? '第二幕：低头看脚下绿光环 · 按住右握键画圈开启雾霭深井！'
              : '第二幕：按 3 低头在地面画圈，开启雾霭深井开采【极光海绿晶】！',
          detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
          control: xr ? '对准提示光环按住右握键画圈' : '点击顶部【2 桌面】或【3 深井】并拖圈',
          next,
        }
      if (s.currentAct === 3)
        return {
          headline: xr
            ? '第三幕：抬头看头顶蓝星环 · 按住右握键画圈开启午夜星穹！'
            : '第三幕：按 4 抬头在天花板画圈，开启午夜星穹击落晶怪！',
          detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
          control: xr ? '抬头对准蓝光环按住右握键画圈' : '点击顶部【4 星穹】并在天花板拖圈',
          next: 'ceiling',
        }
      if (s.currentAct === 4)
        return {
          headline: s.minecartCompleted
            ? '已通关！随手画圈刷 30 矿图鉴/12 遗物，或开启星门再坐矿车'
            : '第四幕：在身前画一圈重新展开终极星门，准备跃入矿车大圣殿！',
          detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
          control: xr ? '按住右握键在身前画圈展开星门' : '左键画圈或点击底部【★ 跃入星门】',
          next,
        }
      return {
        headline: xr ? '第一步：按住右握键，在身前空中随手画一圈' : '第一步：鼠标左键拖出一个圈，打开你的第一道裂隙',
        detail: '在任意空中画一个大致的圈即可撕开大裂隙，体验脱手回旋掷锤与明暗双相寻晶',
        control: xr ? '右手侧握键(Grip)按住画圈，松手成门' : '按住鼠标左键拖圈，松手即开洞',
        next: 'wall',
      }
    }
    if (xr && this.closeToRim)
      return {
        headline: '稍微退后半步 · 轻甩回旋晶锤即可精准击碎洞内矿脉',
        detail: '脱手飞锤具备弧线磁力制导，可轻松命中远处与死角矿脉',
        control: '按住右扳机往外轻甩掷出飞锤',
        next,
      }
    if (this.mine.grapple.available < 5)
      return {
        headline: '场上宝石已满 · 用左手极速磁吸涡流瞬间清场！',
        detail: '极速星光涡流可一次连珠吸入 4~12 颗宝石',
        control: xr ? '按住左扳机射出星光涡流漏斗' : '按住 E 或鼠标右键开启极速涡流',
        next,
      }
    if (this.pullCount)
      return {
        headline: '星光涡流极速吸入 · 正同步牵引 ' + this.pullCount + ' 颗宝石！',
        detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
        control: xr ? '继续按住左扳机连珠吸入 · 左握可细赏' : '按住 E / 右键极速清场 · 按住 V 赏玩',
        next,
      }
    const creature = this.swarm.focus
    if (creature) {
      const shield = this.swarm.isShieldActive(creature)
      const cSpec = CRITTER_BY_ID[creature.speciesId]
      return {
        headline:
          '锁定' +
          (creature.isRare ? '★奇遇 ' : '') +
          cSpec.name +
          ' ' +
          (shield
            ? creature.shield === 'shadow_shield'
              ? '[暗影盾·开灯☀破] '
              : '[耀斑壳·关灯🌙破] '
            : '') +
          '◆'.repeat(creature.hp),
        detail: shield
          ? '按 B / 左手 X 切换明暗破除护盾，或蓄力掷锤 / 甩锤弹反晶球直接破盾！'
          : creature.isRare
            ? '罕见奇遇停留时间极短！击落必爆稀有矿与古代遗物盲盒！'
            : '击散晶怪爆出【午夜星蓝宝】（密钥 #3），慢速晶球可侧身闪避或甩锤弹反！',
        control: xr ? '左扳机脉冲 / 右扳机甩锤弹反 · X 切相破盾' : 'E 脉冲 / 点击甩锤弹反 · B 切相破盾',
        next: 'ceiling',
      }
    }
    if (this.mine.flight.active && !this.mine.flight.returning)
      return {
        headline: this.mine.flight.hasTertiary
          ? 'Ⅳ阶星穹雷神锤 · 三连物理弹跳「一锤三连脆」！'
          : this.mine.flight.hasRicochet
            ? '回旋晶锤二连弹跳！击碎两簇后自动旋回右手'
            : '回旋晶锤飞出！回手瞬间再甩触发【接锤连段】',
        detail: '按住蓄力泛金光可掷出破甲重锤，击破厚壳与双相护盾',
        control: xr ? '回手瞬间再甩连段 · 左扳机极速涡流吸宝' : '回手瞬间再按 F/点击连段 · E 极速吸宝',
        next,
      }
    if (this.swarm.root.visible && this.swarm.count)
      return {
        headline:
          (portal.surfaceKind === 'floor' ? '晶蛛母巢试炼！' : '星穹晶怪入侵！') +
          '剩余 ' +
          this.swarm.count +
          ' 只 · 切相破盾 + 弹反晶球',
        detail: '部分晶怪带有暗影盾(开灯☀破)或耀斑壳(关灯🌙破)，吐出的慢速晶球可甩锤弹反！',
        control: xr ? '左扳机脉冲 · 右扳机甩锤弹反 · X 切相' : 'E 脉冲 · 点击甩锤弹反 · B 切相',
        next: portal.surfaceKind === 'floor' ? 'floor' : 'ceiling',
      }
    const ore = this.mine.nodes[this.mine.right]
    if (ore && !ore.fractured) {
      const traitTag =
        ore.phaseTrait === 'day_only'
          ? ' · ☀日光矿'
          : ore.phaseTrait === 'night_only'
            ? ' · 🌙荧光矿'
            : ore.phaseTrait === 'dual_shell'
              ? ore.shellIntact
                ? ' · ☀霜壳待融'
                : ' · 🌙荧光核待破'
              : ore.phaseTrait === 'tide_flash'
                ? ' · ⚡潮汐奇晶'
                : ore.isPeekSecret
                  ? ' · ✦死角秘宝'
                  : ''
      return {
        headline:
          gemNames[ore.gemId] +
          (ore.isKeystone ? ' · ★主线密钥 #' + (KEYSTONE_GEM_IDS.indexOf(ore.gemId) + 1) : traitTag) +
          '   ' +
          '◆'.repeat(ore.hp) +
          '◇'.repeat(ore.maxHp - ore.hp),
        detail: !this.mine.isNodeActiveInPhase(ore)
          ? ore.phaseTrait === 'tide_flash'
            ? '等待洞穴明暗潮汐翻相瞬间闪现后击碎，可获额外丰厚晶粒！'
            : '当前明暗相态未激活：按 B / 左手 X 切换开灯☀/关灯🌙，或蓄力破甲重掷！'
          : ore.isKeystone
            ? '甩锤击碎并用极速涡流吸回这枚主线密钥即可解锁下一幕！'
            : '轻甩脱手掷锤击碎矿簇，按住蓄力金光可触发破甲与弹跳连碎',
        control: xr
          ? '按住右扳机往外轻甩掷锤 · X 切相 · Y 空间图鉴'
          : '点击 / F / 空格甩锤 · B 切相 · M 任务 / J 图鉴 / U 工坊',
        next,
      }
    }
    if (this.available)
      return {
        headline: xr ? '宝石已爆出！按住左扳机开启极速磁吸涡流' : '宝石已爆出！按住 E 或鼠标右键开启极速涡流',
        detail: '极速星光涡流漏斗 0.15~0.21s 连珠吸入 4~12 颗宝石，爽感清场！',
        control: xr ? '按住左扳机连珠吸入 · 左侧握细赏宝石' : '按住 E / 右键极速吸入 · V 赏玩',
        next,
      }
    if (portal.isGrandStarGate)
      return {
        headline: s.minecartCompleted
          ? '终极星门常驻开启 · 随时可再次乘矿车重游圣殿'
          : '第四幕：三枚主晶已集齐！对准终极星门出发吧',
        detail: '跃入星门将进入全 VR 晶窟矿车大圣殿，沿途射击晶蝠并敲响【地心月光主晶】迎来结局',
        control: xr ? '对准星门中心扣动右扳机跃入' : '点击星门中心、按 Enter 或点右下【跃入星门】',
        next: 'gate',
      }
    if (mSnap.harmonicActive && portal.surfaceKind === 'wall')
      return {
        headline:
          '♪ 1-4 音律晶柱解谜 (' +
          mSnap.harmonicStep +
          '/3) · ' +
          (this.lightPhase === 'night' ? '循星轨光环依序敲击 ①→②→③！' : '按 B/X 关灯🌙显现隐形星轨顺序！'),
        detail: mSnap.primaryText,
        control: xr ? '左手 X 关灯显星轨 · 右扳机依序甩锤' : 'B 关灯显星轨 · 点击依序甩锤',
        next: 'wall',
      }
    if (portal.surfaceKind === 'floor')
      return {
        headline: xr
          ? '第二幕深井：向下轻甩回旋锤采【极光海绿晶】· 留意明暗潮汐'
          : '第二幕深井：瞄准【极光海绿晶】点击/F 掷锤 · 留意明暗潮汐',
        detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
        control: xr ? '右扳机按住轻甩掷锤 · 左扳机极速涡流 · X 随时切相' : '点击/F甩锤 · E极速涡流 · B 切相',
        next: 'floor',
      }
    if (this.mine.empty)
      return {
        headline: '本洞矿脉已采空 · 原地重新画一圈即可刷新全新矿脉',
        detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
        control: xr ? '按住右握键再画一圈' : '左键重新画圈或切换顶部区域按钮',
        next,
      }
    if (s.currentAct === 1)
      return {
        headline: xr
          ? '第一幕目标：按住右扳机轻甩掷锤，击碎【星云紫晶】'
          : '第一幕目标：点击 / F 脱手甩锤，击碎【星云紫晶】（密钥 #1）',
        detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
        control: xr ? '右扳机轻甩掷锤 · 左扳机极速涡流 · X切相 · Y图鉴' : '点击/F甩锤 · E极速涡流 · B切相 · M任务/J图鉴/U工坊',
        next: 'wall',
      }
    if (s.currentAct === 2)
      return {
        headline: !this.beaconVisible
          ? xr
            ? '第二幕：在腰前画小圈唤出星阵罗盘，或低头画圈开深井！'
            : '第二幕：按 2 在桌面画圈召唤星阵罗盘，或按 3 在地面画圈开启深井！'
          : xr
            ? '第二幕：低头看脚下绿光环 · 按住右握键画圈开启雾霭深井！'
            : '第二幕：按 3 低头在地面画圈，开启雾霭深井寻找【极光海绿晶】！',
        detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
        control: xr ? '对准绿光环按住右握键画圈' : '点击顶部【3 深井】并在地板画圈',
        next,
      }
    if (s.currentAct === 3)
      return {
        headline: xr
          ? '第三幕：抬头看头顶蓝星环 · 按住右握键画圈开启午夜星穹！'
          : '第三幕：按 4 抬头在天花板画圈，开启午夜星穹击落晶怪！',
        detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
        control: xr ? '抬头对准蓝光环按住右握键画圈' : '点击顶部【4 星穹】并在天花板拖圈',
        next: 'ceiling',
      }
    return {
      headline: s.minecartCompleted
        ? '冒险圆满通关！在 3D 私人收藏室赏玩珍稀藏品，或重乘矿车'
        : '第四幕：三枚主晶已集齐！面向墙面终极星门准备跃入矿车',
      detail: this.missionStatusDetail(mSnap, s.currentAct, s.minecartCompleted),
      control: xr ? '面向星门扣右扳机跃入矿车' : '按 1 面向星门并点击【跃入星门】',
      next,
    }
  }

  private missionStatusDetail(
    mSnap: ReturnType<MissionDirector['snapshot']>,
    act: number,
    completed: boolean,
  ) {
    if (completed) return '已通关！可按 M 挑战 12 关三星 · 按 J 集齐 30 矿/12 遗物 · 按 G 展示 3D 收藏室'
    return (
      '任务 ' +
      mSnap.missionId +
      '「' +
      mSnap.title +
      '」(' +
      mSnap.primaryProgress +
      '/' +
      mSnap.primaryTarget +
      ') · ' +
      (act === 1
        ? '按 M 任务 / J 图鉴 / U 工坊'
        : act === 2
          ? '深井寻晶与明暗潮汐'
          : act === 3
            ? '星穹破盾弹反与奇遇'
            : '终极星门就绪')
    )
  }

  private defaultControl(xr: boolean, tier: ToolTier) {
    if (!xr) return '左键画圈 · 点击/F甩锤 · E极速涡流 · B切相 · M任务/J图鉴/U工坊/G收藏室'
    return tier === 2 || this.workshopHammerTier >= 2
      ? '右握画圈 · 右扳机轻甩(弹跳) · 左扳机极速涡流 · X切相 · Y图鉴'
      : '右握画圈 · 右扳机轻甩(破甲) · 左扳机极速涡流 · X切相 · Y图鉴'
  }

  guide(xr: boolean, view?: string) {
    return this.guidance(xr, view).headline
  }

  allow(surface: SurfaceKind) {
    if (this.engine.canOpenSurface(surface)) return true
    this.message(
      surface === 'ceiling'
        ? '天花板星穹尚未解锁 · 先在地面深井采集【极光海绿晶】！'
        : '地面深井与桌面罗盘尚未解锁 · 先在墙洞采集【星云紫晶】！',
      4.5,
    )
    return false
  }

  private applyLightPhase(phase: LightPhase, fromTide = false) {
    this.theme = phase === 'day' ? 'sunlit_canyon' : 'twilight_mine'
    if (!fromTide) this.tide.setPhase(phase)
    this.portals.setLightPhase(phase)
    const portal = this.portals.getActiveCavePortal()
    if (portal?.surfaceKind === 'wall') {
      const gallery = this.portals.gallery
      this.mine.rebindVisuals(gallery.state, gallery.phase, gallery.sites)
    }
    this.mine.setLightPhase(phase, this.tide.isFlashActive)
    this.swarm.setLightPhase(phase)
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
    this.mine.bind(gallery.sites, gallery.state, root.matrixWorld, isShaft, gallery.phase)
    this.mine.setLightPhase(initialPhase, false)
    this.swarm.clear()
    this.swarm.setLightPhase(initialPhase)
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
      this.message(
        this.deskViewMode === 'gallery'
          ? '🏛 3D 私人收藏室已展开！按 G 切回指挥台 · 按 U 自定义陈列展位'
          : this.engine.getState().minecartCompleted
            ? '通关成功！6 大主角宝石永久典藏展台已落成 · 按 G 切换 3D 私人收藏室'
            : '星阵罗盘已召唤！点击徽记切明暗 · 按 G 切换 3D 私人收藏室',
        6,
      )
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
    this.feedback.playPhaseSwitch(phase)
    this.message(
      phase === 'day'
        ? '☀ 已开灯（日光相）· 凸显日光折射矿、融化双相霜壳、破除暗影盾'
        : '🌙 已关灯（荧光夜相）· 点亮暗处荧光矿脉、击破双相核与耀斑壳',
      3.2,
    )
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
    this.motion.reset()
    this.tide.reset('day')
    this.portals.setTideWarning(0)
    this.invasion = this.awaitingWall = this.closeToRim = this.ready = this.starGateAimed = this.prevReel = false
    this.charge = this.lens = this.pulse = this.expiry = this.swing = this.beamReach = this.beamPower = 0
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
    this.message(this.writeFailed ? '已重置本局 · 浏览器未允许写入' : '已重置全部 V1/V2 存档，重新开始寻晶之旅！')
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
      const index = this.mine.aim(ray, assist)
      if (index >= 0) {
        const dodgeCrit = this.motion.consumeDodgeCrit()
        const ok = this.mine.strike(ray, this.hammer, index, thrown, charged, dodgeCrit)
        if (ok) {
          this.launch()
          return true
        }
        if (this.mine.grapple.available < 5) {
          this.message('场上宝石已满，先用左手极速涡流吸回宝石', 1.8)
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
    const activeBeam = !!ray && (held || pulling)
    if (held && !this.prevReel && ray) this.feedback.playGrappleCast()
    this.prevReel = held
    const targetReach = activeBeam ? 4.2 : 0
    this.beamReach = activeBeam
      ? T.MathUtils.damp(this.beamReach, targetReach, 26, dt)
      : T.MathUtils.damp(this.beamReach, 0, 18, dt)
    this.beamPower = T.MathUtils.damp(this.beamPower, activeBeam ? 1 : 0, activeBeam ? 28 : 16, dt)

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

    for (let i = 0; i < 4; i++) {
      const g = this.mine.grapple.links[i],
        tip = links[i]!
      if (g) {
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
      ribbon.material.uniforms.uVortex.value = activeBeam ? (pulling ? 1 : 0.72) * this.beamPower : 0
    }
    this.effects.beamStrength = activeBeam ? this.beamPower : 0
    this.effects.beamPulling = pulling
    this.effects.beamEnd.copy(this.beamTip)
    if (held) this.lens = Math.max(this.lens, 0.78)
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
    } else this.ready = false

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
    this.hammer.fromArray(HAMMER_TIP).applyMatrix4(right.root.matrixWorld)
    this.muzzle.set(0, 0.146, 0).applyMatrix4(left.tool.matrixWorld)
    this.badge =
      !!r &&
      (this.portals.beacon.hitsBadge(r) || this.portals.privateGallery.hitsBadge(r))
    this.portals.beacon.highlight(this.badge)
    this.mine.focus(this.ready && !this.badge ? r : null, this.ready ? l : null)
    this.starGateAimed = !!r && !this.badge && this.hitsStarGate(r)
    this.updateBeaconCue(portal)
    this.closeToRim =
      !!r &&
      trigger &&
      this.ready &&
      !this.badge &&
      this.target.subVectors(r.origin, this.mine.center).dot(this.mine.normal) < MIN_WALL_DISTANCE

    // Always allow right-hand boomerang throw anywhere (in open room, at ores, or at critters/orbs)!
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
    fx.aimEnabled = !!r && !this.badge && !inspect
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

    const show = inspect && this.canInspect && !!l && !this.pullCount
    const morph = left.mitt.morphTargetInfluences!
    morph[0] = T.MathUtils.damp(morph[0]!, show ? 1 : 0, 18, dt)
    this.effects.inspect(dt, this.last, show, left.root, drag, this.inspectRelicId, this.lastShiny)
    left.tool.visible = !this.inspecting
    if (!l) this.mine.grapple.release()
    const active = pull && !this.inspecting
    const aim = this.inspecting ? null : l
    this.swarm.update(
      dt,
      this.eye,
      aim,
      active,
      state.grappleTier,
      this.muzzle,
      this.mine.grapple,
      this.motion.leanDirection,
    )
    const reel = active && !this.swarm.focus && this.swarm.busy <= 0
    this.mine.grapple.update(dt, aim, this.muzzle, reel, state.grappleTier, r)
    this.connect(left, l, reel, dt)
    lens.material.uniforms.uStrike!.value = this.lens
    this.effects.update(dt, t, this.mine, this.swarm)
  }
}

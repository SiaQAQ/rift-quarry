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
import type {
  CritterShieldKind,
  LightPhase,
  VirtualBodyInput,
} from '../types/contracts-v2'
import { HAMMER_TIP, type hands } from '../assets/Equipment'
import type { Theme } from '../shaders/HandcraftedCelRockShader'
import type { StencilPortalRenderer } from '../spatial/StencilPortalRenderer'
import { PentatonicCrystalSynth } from '../audio/PentatonicCrystalSynth'
import { SaveStorage } from '../core/SaveStorage'
import { MiningAdventureEngine } from './MiningAdventureEngine'
import { MIN_WALL_DISTANCE, ResonanceMining, type OrePhaseEventKind } from './ResonanceMining'
import { CritterSwarm } from './CritterSwarm'
import { HarvestEffects } from './HarvestEffects'
import { BodyMotionDetector } from './BodyMotionDetector'
import { LightPhaseTide } from './LightPhaseTide'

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
// world-space boomerang throws, dual-phase tides, hazards, motion detection,
// vortex pulling, sound and chapter transitions happen here.
export class QuarryPlay {
  readonly engine = new MiningAdventureEngine()
  readonly feedback = new PentatonicCrystalSynth()
  readonly mine = new ResonanceMining()
  readonly effects = new HarvestEffects()
  readonly swarm = new CritterSwarm()
  readonly motion = new BodyMotionDetector()
  readonly tide = new LightPhaseTide()
  readonly storage = new SaveStorage()
  private hammer = new T.Vector3()
  private muzzle = new T.Vector3()
  private target = new T.Vector3()
  private beamTip = new T.Vector3()
  private normal = new T.Vector3()
  private eye = new T.Vector3()
  private direction = new T.Vector3()
  private side = new T.Vector3()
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
  private total = 0
  private swing = 0
  private badge = false
  private starGateAimed = false
  private closeToRim = false
  // Environmental light body-motion hazard state (crystal mist sweep / shaft shockwave ring).
  private hazardKind: 'none' | 'mist_sweep' | 'shockwave_ring' = 'none'
  private hazardStage: 'idle' | 'warning' | 'active' = 'idle'
  private hazardCooldown = 14
  private hazardTimer = 0
  private hazardResolved = false
  onWorld: (() => void) | null = null
  onEnterCathedral: (() => void) | null = null

  private onCollect = (id: GemId, chain: number, at: T.Vector3) => {
    const award = this.engine.registerGemCollected(id)
    this.last = id
    this.total++
    this.feedback.playGemCollect(chain, id, 'left')
    this.effects.collect(at)
    this.lens = 1
    if (award.newlyUnlockedAct === 2)
      this.message('获得主晶 #1 星云紫晶！腰部/桌面画圈唤罗盘 · 脚下画圈开深井', 7)
    if (award.newlyUnlockedAct === 3)
      this.message('工具升至二阶（二连弹跳飞锤 + 8颗极速涡流）！抬头画圈开启午夜星穹', 7)
    if (award.newlyUnlockedAct === 4) {
      this.portals.setGrandReady(true)
      this.awaitingWall = true
      this.message('三枚主晶齐聚！终极星门已开启 · 对准星门扣右扳机跃入矿车大圣殿', 8)
    }
    if (!this.saving) {
      this.saving = true
      queueMicrotask(this.persist)
    }
  }

  private persist = () => {
    this.saving = false
    this.writeFailed = !this.storage.save(this.engine)
    this.syncBeacon()
  }

  private onHit = (node: MineableNodeState, step: number) => {
    if (this.pendingHit < 0 || (node.fractured && !this.breaking)) this.pendingHit = step
    this.breaking ||= node.fractured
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
      this.message('✦ 探头发现死角秘宝！甩锤击碎可获得额外宝石！', 4.2)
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
    this.message('✦ 甩锤弹反晶球！能量球高速反杀晶怪并破盾！', 3.4)
  }

  private onOrbDodged = () => {
    this.onDodgeSuccess('侧身闪避')
  }

  private onOrbHitPlayer = () => {
    this.feedback.playArmorBounce()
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
    this.message('⚡ ' + label + '成功！0.8s 灵感充能 · 下锤暴击 + 二连弹跳！', 2.6)
  }

  constructor(
    scene: T.Scene,
    readonly portals: StencilPortalRenderer,
  ) {
    scene.add(this.effects.root, this.swarm.root)
    const s = this.storage.load(this.engine)
    for (const id of GEM_IDS) this.total += s.gemCounts[id]
    this.portals.setGrandReady(s.currentAct === 4)
    this.swarm.onShoot = this.shoot
    this.swarm.onHit = this.creatureHit
    this.swarm.onShieldBounce = this.onShieldBounce
    this.swarm.onOrbParried = this.onOrbParried
    this.swarm.onOrbDodged = this.onOrbDodged
    this.swarm.onOrbHitPlayer = this.onOrbHitPlayer
    this.mine.grapple.onCollect = this.onCollect
    this.mine.onHit = this.onHit
    this.mine.onCatch = this.onCatch
    this.mine.onChargeReady = this.onChargeReady
    this.mine.onPhaseEvent = this.onPhaseEvent
    this.mine.onCustomThrow = this.onCustomThrow
    this.tide.onWarningTick = this.onTideWarning
    this.tide.onFlip = this.onTideFlip
    this.syncBeacon()
  }

  syncBeacon = () => this.portals.beacon.sync(this.engine.getState(), this.theme)
  get inventory() {
    return this.total
  }
  get recent() {
    return this.last
  }
  get swingProgress() {
    return this.swing
  }
  get inspecting() {
    return this.effects.inspecting
  }
  get canInspect() {
    return this.last !== null
  }
  get beaconVisible() {
    return !!this.portals.getDeskBeacon()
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

  toggleSeatedMode() {
    const on = this.motion.toggleSeatedMode()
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
    this.total += 1 + extraGems
    this.last = 'heart_moonstone'
    this.feedback.playFinaleChord()
    this.persist()
    this.message('通关成功！地心月光主晶已点亮，桌面展台永久珍藏 6 大宝石', 8)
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
      next = this.nextSpatialTarget()
    if (this.inspecting && this.last)
      return {
        headline: gemNames[this.last] + (xr ? ' · 转动手腕细赏内部流光' : ' · 移动鼠标旋转，松开 V 收回'),
        detail: '每颗主角宝石都藏着独立的立体折射宇宙',
        control: xr ? '松开左侧握键收回宝石' : '松开 V 收回宝石',
        next,
      }
    if (this.hazardStage !== 'idle') {
      const mist = this.hazardKind === 'mist_sweep'
      return {
        headline: mist
          ? '⚠ 晶雾横扫来袭！立刻低头下蹲闪避！'
          : '⚠ 深井星尘冲击波！立刻原地轻跳跃过！',
        detail: '成功闪避触发 0.8s 灵感充能 · 下一锤暴击并触发二连弹跳！',
        control: this.seatedMode
          ? xr
            ? mist
              ? '坐姿模式：按右 B / 摇杆下推下蹲'
              : '坐姿模式：按右 A / 摇杆上推轻跳'
            : mist
              ? '按住 C 键下蹲躲避'
              : '按 Shift 键轻跳跃过'
          : xr
            ? mist
              ? '真实低头下蹲（Y 键可切坐姿模式）'
              : '原地轻跳 ≥14cm（Y 键可切坐姿模式）'
            : mist
              ? '按住 C 键下蹲躲避'
              : '按 Shift 键轻跳跃过',
        next,
      }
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
        headline: s.minecartCompleted
          ? '轻点桌面徽记 · 切换开灯☀/关灯🌙（或进入矿车重温）'
          : this.lightPhase === 'day'
            ? '切换至 🌙 关灯荧光相 · 点亮隐形荧光矿脉'
            : '切换至 ☀ 开灯日光相 · 融化双相霜壳与折射矿',
        detail: '开灯/关灯可随时自由切换，解锁不同相态的奇晶与破除晶怪护盾',
        control: xr ? '轻扣右扳机确认切换（或按左手 X）' : '鼠标左键点击确认（或按 B 切相）',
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
        detail: '蓄力金光飞锤可贯穿厚壳/双相护盾，并触发二连弹跳击碎邻近矿簇',
        control: xr ? '轻甩右手或松开右扳机飞出' : '松开左键 / F / 空格破甲掷出',
        next,
      }
    if (this.motion.hasDodgeCrit)
      return {
        headline: '⚡ 闪避灵感充能中 · 立即甩锤触发暴击二连碎！',
        detail: '0.8s 灵感暴击窗口：下一锤伤害大增且自动触发二连弹跳',
        control: xr ? '按住右扳机轻甩掷出暴击飞锤' : '点击 / F / 空格立即甩出暴击飞锤',
        next,
      }
    const liveOre = this.mine.nodes[this.mine.right]
    const liveLock = !!this.swarm.focus || (!!liveOre && !liveOre.fractured)
    if (this.expiry > 0 && (this.expiry > 3.2 || !liveLock))
      return {
        headline: this.hint,
        detail: this.chapterSummary(s.currentAct, s.minecartCompleted),
        control: this.defaultControl(xr, s.hammerTier),
        next,
      }
    if (!xr) {
      if (view === '2' && !this.beaconVisible)
        return {
          headline: this.engine.canOpenSurface('desk')
            ? '在桌面拖出一个圈 · 召唤全息星阵罗盘'
            : '先在【1 墙面】收集星云紫晶 · 也可按 D 提前预览罗盘',
          detail: '桌面画圈 → 召唤星阵罗盘，显示 3 枚主晶方位与开灯/关灯徽记',
          control: '鼠标左键拖圈（不必画得很圆）',
          next,
        }
      if (view === '3' && portal?.surfaceKind !== 'floor' && (portal?.center[1] ?? 1) > 0.48)
        return {
          headline: this.engine.canOpenSurface('floor')
            ? '在脚下画一个圈 · 开启雾霭深井开采【极光海绿晶】'
            : '当前尚未解锁深井 · 先在【1 墙面】采集【星云紫晶】',
          detail: '深井含定时明暗潮汐与星尘冲击波，掷锤采【极光海绿晶】升级二阶工具',
          control: '按住左键画圈 · 点击/F掷锤 · 右键/E极速涡流',
          next,
        }
      if (view === '4' && portal?.surfaceKind !== 'ceiling' && (portal?.center[1] ?? 1) < 1.65)
        return {
          headline: this.engine.canOpenSurface('ceiling')
            ? '在天花板画一个圈 · 开启午夜星穹迎接晶怪入侵'
            : '当前尚未解锁星穹 · 先在【3 深井】采集【极光海绿晶】',
          detail: '星穹晶怪携带暗影盾/耀斑壳并吐出可弹反晶球，击落获【午夜星蓝宝】',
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
          detail: '桌面画圈 = 星阵罗盘导航；地面画圈 = 雾霭深井（含定时潮汐与轻跳冲击波）',
          control: xr ? '对准提示光环按住右握键画圈' : '点击顶部【2 桌面】或【3 深井】并拖圈',
          next,
        }
      if (s.currentAct === 3)
        return {
          headline: xr
            ? '第三幕：抬头看头顶蓝星环 · 按住右握键画圈开启午夜星穹！'
            : '第三幕：按 4 抬头在天花板画圈，开启午夜星穹击落晶怪！',
          detail: '天花板画圈 = 午夜星穹，明暗切相破盾 + 甩锤弹反晶球，获【午夜星蓝宝】',
          control: xr ? '抬头对准蓝光环按住右握键画圈' : '点击顶部【4 星穹】并在天花板拖圈',
          next: 'ceiling',
        }
      if (s.currentAct === 4)
        return {
          headline: s.minecartCompleted
            ? '已通关！随手在墙/桌/地/天画圈重温，或打开星门再坐矿车'
            : '第四幕：在身前画一圈重新展开终极星门，准备跃入矿车大圣殿！',
          detail: this.chapterSummary(s.currentAct, s.minecartCompleted),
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
        detail: '极速星光涡流可一次连珠吸入 4~8 颗宝石',
        control: xr ? '按住左扳机射出星光涡流漏斗' : '按住 E 或鼠标右键开启极速涡流',
        next,
      }
    if (this.pullCount)
      return {
        headline: '星光涡流极速吸入 · 正同步牵引 ' + this.pullCount + ' 颗宝石！',
        detail: this.chapterSummary(s.currentAct, s.minecartCompleted),
        control: xr ? '继续按住左扳机连珠吸入 · 左握可细赏' : '按住 E / 右键极速清场 · 按住 V 赏玩',
        next,
      }
    const creature = this.swarm.focus
    if (creature) {
      const shield = this.swarm.isShieldActive(creature)
      return {
        headline:
          (creature.bat ? '锁定水晶蝙蝠 ' : '锁定星晶小蛛 ') +
          (shield
            ? creature.shield === 'shadow_shield'
              ? '[暗影盾·开灯☀破] '
              : '[耀斑壳·关灯🌙破] '
            : '') +
          '◆'.repeat(creature.hp),
        detail: shield
          ? '按 B / 左手 X 切换明暗破除护盾，或蓄力掷锤 / 甩锤弹反晶球直接破盾！'
          : '击散晶怪爆出【午夜星蓝宝】（密钥 #3），慢速晶球可侧身闪避或甩锤弹反！',
        control: xr ? '左扳机脉冲 / 右扳机甩锤弹反 · X 切相破盾' : 'E 脉冲 / 点击甩锤弹反 · B 切相破盾',
        next: 'ceiling',
      }
    }
    if (this.mine.flight.active && !this.mine.flight.returning)
      return {
        headline: this.mine.flight.hasRicochet
          ? '回旋晶锤二连弹跳！击碎两簇后自动旋回右手'
          : '回旋晶锤飞出！回手瞬间再甩触发【接锤连段】',
        detail: '按住 0.4s 泛金光可掷出蓄力破甲重锤，击破厚壳与双相护盾',
        control: xr ? '回手瞬间再甩连段 · 左扳机极速涡流吸宝' : '回手瞬间再按 F/点击连段 · E 极速吸宝',
        next,
      }
    if (portal.surfaceKind === 'ceiling' && this.swarm.count)
      return {
        headline: '星穹晶怪入侵！剩余 ' + this.swarm.count + ' 只 · 切相破盾 + 弹反晶球',
        detail: '部分晶怪带有暗影盾(开灯☀破)或耀斑壳(关灯🌙破)，吐出的慢速晶球可甩锤弹反！',
        control: xr ? '左扳机脉冲 · 右扳机甩锤弹反 · X 切相' : 'E 脉冲 · 点击甩锤弹反 · B 切相',
        next: 'ceiling',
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
            : '当前明暗相态未激活：按 B / 左手 X 切换开灯☀/关灯🌙，或蓄力 0.4s 破甲重掷！'
          : ore.isKeystone
            ? '甩锤击碎并用极速涡流吸回这枚主线密钥即可解锁下一幕！'
            : '轻甩脱手掷锤击碎矿簇，按住 0.4s 蓄力金光可触发破甲与二连弹跳',
        control: xr
          ? '按住右扳机往外轻甩掷锤（按住0.4s蓄力破甲）· X 切相'
          : '点击 / F / 空格甩锤（长按0.4s破甲）· B 切相',
        next,
      }
    }
    if (this.available)
      return {
        headline: xr ? '宝石已爆出！按住左扳机开启极速磁吸涡流' : '宝石已爆出！按住 E 或鼠标右键开启极速涡流',
        detail: '极速星光涡流漏斗 0.16~0.21s 连珠吸入 4~8 颗宝石，爽感清场！',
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
    if (portal.surfaceKind === 'floor')
      return {
        headline: xr
          ? '第二幕深井：向下轻甩回旋锤采【极光海绿晶】· 留意明暗潮汐'
          : '第二幕深井：瞄准【极光海绿晶】点击/F 掷锤 · 留意明暗潮汐',
        detail: '深井周期触发明暗潮汐（提前3s预警）与星尘冲击波（轻跳跃过触发暴击）',
        control: xr ? '右扳机按住轻甩掷锤 · 左扳机极速涡流 · 轻跳躲冲击波' : '点击/F甩锤 · E极速涡流 · Shift轻跳',
        next: 'floor',
      }
    if (this.mine.empty)
      return {
        headline: '本洞矿脉已采空 · 原地重新画一圈即可刷新全新矿脉',
        detail: this.chapterSummary(s.currentAct, s.minecartCompleted),
        control: xr ? '按住右握键再画一圈' : '左键重新画圈或切换顶部区域按钮',
        next,
      }
    if (s.currentAct === 1)
      return {
        headline: xr
          ? '第一幕目标：按住右扳机轻甩掷锤，击碎【星云紫晶】'
          : '第一幕目标：点击 / F 脱手甩锤，击碎【星云紫晶】（密钥 #1）',
        detail: '洞内含日光矿/荧光矿/双相霜壳矿与死角秘宝，可按 B/X 自由切换开灯☀/关灯🌙！',
        control: xr ? '右扳机按住轻甩掷锤 · 左扳机极速涡流 · X切相 · Y坐姿' : '点击/F甩锤(长按蓄力) · E极速涡流 · B切相 · WASD探头',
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
        detail: '桌面画圈 = 星阵罗盘导航；地面画圈 = 雾霭深井，采【极光海绿晶】升级二阶工具',
        control: xr ? '对准绿光环按住右握键画圈' : '点击顶部【3 深井】并在地板画圈',
        next,
      }
    if (s.currentAct === 3)
      return {
        headline: xr
          ? '第三幕：抬头看头顶蓝星环 · 按住右握键画圈开启午夜星穹！'
          : '第三幕：按 4 抬头在天花板画圈，开启午夜星穹击落晶怪！',
        detail: '天花板画圈 = 午夜星穹，切相破盾 + 甩锤弹反晶球，获【午夜星蓝宝】激活终极星门',
        control: xr ? '抬头对准蓝光环按住右握键画圈' : '点击顶部【4 星穹】并在天花板拖圈',
        next: 'ceiling',
      }
    return {
      headline: s.minecartCompleted
        ? '冒险圆满通关！在桌面展台赏玩 6 大宝石，或随时再坐矿车'
        : '第四幕：三枚主晶已集齐！面向墙面终极星门准备跃入矿车',
      detail: '所有四个空间平面均已解锁：墙面矿洞 · 桌面展台 · 地面深井 · 天穹星窟 · 矿车大圣殿',
      control: xr ? '面向星门扣右扳机跃入矿车' : '按 1 面向星门并点击【跃入星门】',
      next,
    }
  }

  private chapterSummary(act: number, completed: boolean) {
    if (completed) return '已集齐全部 6 大主角宝石 · 可自由切相寻晶、挑战明暗潮汐或重乘矿车'
    if (act === 1) return '进度 1/4：墙面明暗双相采【星云紫晶】→ 解锁桌面罗盘与雾霭深井'
    if (act === 2) return '进度 2/4：雾霭深井采【极光海绿晶】→ 升二阶工具并解锁午夜星穹'
    if (act === 3) return '进度 3/4：午夜星穹破盾弹反得【午夜星蓝宝】→ 开启终极星门'
    return '进度 4/4：终极星门已就绪 → 跃入全 VR 矿车大圣殿摘取【地心月光主晶】'
  }

  private defaultControl(xr: boolean, tier: ToolTier) {
    if (!xr) return '左键画圈 · 点击/F甩锤(长按破甲) · E极速涡流 · B切相 · C蹲/Shift跳'
    return tier === 2
      ? '右握画圈 · 右扳机按住轻甩(二连弹跳) · 左扳机8颗极速涡流 · X切相 · Y坐姿'
      : '右握画圈 · 右扳机按住轻甩(0.4s破甲) · 左扳机4颗极速涡流 · X切相 · Y坐姿'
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
    const initialPhase: LightPhase = isDome || gallery.name === 'twilight_mine' ? 'night' : 'day'
    this.theme = initialPhase === 'day' ? 'sunlit_canyon' : 'twilight_mine'
    this.tide.configure(isShaft || isDome, initialPhase)
    this.portals.setTideWarning(0)
    this.mine.bind(gallery.sites, gallery.state, root.matrixWorld, isShaft, gallery.phase)
    this.mine.setLightPhase(initialPhase, false)
    this.swarm.clear()
    this.swarm.setLightPhase(initialPhase)
    this.invasion = isDome
    this.ready = false
    this.hazardKind = 'none'
    this.hazardStage = 'idle'
    this.hazardCooldown = isShaft ? 11 : 15
    this.hazardTimer = 0
    this.hazardResolved = false
  }

  opened(surface: SurfaceKind, eye: T.Vector3) {
    this.expiry = 0
    this.eye.copy(eye)
    if (surface === 'wall') this.awaitingWall = false
    if (surface === 'desk') {
      this.normal.fromArray(this.portals.getDeskBeacon()!.normal).normalize()
      this.portals.beacon.align(eye, this.normal)
      this.syncBeacon()
      this.message(
        this.engine.getState().minecartCompleted
          ? '通关成功！6 大主角宝石永久典藏展台已落成，随时可重温矿车'
          : '星阵罗盘已召唤！点击徽记可随时切换开灯☀/关灯🌙',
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

  resetRoom() {
    this.mine.clear()
    this.swarm.clear()
    this.effects.clear()
    this.motion.reset()
    this.tide.reset('day')
    this.portals.setTideWarning(0)
    this.invasion = this.awaitingWall = this.closeToRim = this.ready = this.starGateAimed = this.prevReel = false
    this.charge = this.lens = this.pulse = this.expiry = this.swing = this.beamReach = this.beamPower = 0
    this.hazardKind = 'none'
    this.hazardStage = 'idle'
    this.hazardTimer = 0
    this.hazardResolved = false
    this.pendingHit = -1
    this.breaking = false
  }

  resetProgress() {
    this.writeFailed = !this.storage.reset(this.engine)
    this.resetRoom()
    this.portals.closePortal('desk')
    this.portals.setGrandReady(false)
    const previous = this.portals.getActiveCavePortal()
    if (previous?.surfaceKind === 'wall') this.loadCavern()
    else if (previous) this.portals.closePortal(previous.surfaceKind)
    this.total = 0
    this.last = null
    this.syncBeacon()
    this.message(this.writeFailed ? '已重置本局 · 浏览器未允许写入' : '已重置存档，重新开始寻晶之旅！')
  }

  private launch() {
    this.swing = 1
    this.feedback.pulseSwing()
    this.effects.launch()
  }

  /** 手动触发一次洞穴晶雾横扫或深井星尘冲击波（供测试与进阶节奏演出） */
  triggerHazard(kind: 'mist_sweep' | 'shockwave_ring') {
    this.hazardKind = kind
    this.hazardStage = 'warning'
    this.hazardTimer = 0
    this.hazardResolved = false
    this.feedback.playTideWarning(2)
  }

  private updateHazards(dt: number, portal: ReturnType<StencilPortalRenderer['getActiveCavePortal']>) {
    this.effects.hazardMode = 0
    this.effects.hazardAlpha = 0
    if (!portal || !this.ready || portal.surfaceKind === 'ceiling') {
      this.hazardStage = 'idle'
      return
    }
    if (this.hazardStage === 'idle') {
      this.hazardCooldown -= dt
      if (this.hazardCooldown <= 0) {
        this.hazardKind = portal.surfaceKind === 'floor' ? 'shockwave_ring' : 'mist_sweep'
        this.hazardStage = 'warning'
        this.hazardTimer = 0
        this.hazardResolved = false
        this.hazardCooldown = portal.surfaceKind === 'floor' ? 14 : 17
        this.feedback.playTideWarning(2)
      }
      return
    }
    this.hazardTimer += dt
    if (this.hazardStage === 'warning') {
      // 1.5s unmistakable coral-gold telegraph before the mist sweep / shockwave ring passes!
      const u = Math.min(1, this.hazardTimer / 1.5)
      this.effects.hazardAlpha = 0.42 + 0.36 * Math.sin(this.hazardTimer * 12)
      if (this.hazardKind === 'mist_sweep') {
        this.effects.hazardMode = 1
        this.side.set(this.mine.normal.z, 0, -this.mine.normal.x)
        if (this.side.lengthSq() < 0.001) this.side.set(1, 0, 0)
        this.side.normalize()
        const span = Math.max(0.85, portal.radius * 0.92)
        const hY = this.eye.y - 0.06
        this.effects.hazardA.copy(this.mine.center).addScaledVector(this.side, -span)
        this.effects.hazardA.y = hY
        this.effects.hazardB.copy(this.mine.center).addScaledVector(this.side, span)
        this.effects.hazardB.y = hY
      } else {
        this.effects.hazardMode = 2
        this.effects.hazardCenter.copy(this.mine.center)
        this.effects.hazardCenter.y += 0.14
        this.effects.hazardRadius = portal.radius * (0.45 + 0.35 * u)
      }
      if (this.hazardTimer >= 1.5) {
        this.hazardStage = 'active'
        this.hazardTimer = 0
      }
      return
    }
    // Active sweep/ring pass (~0.95s)
    const p = Math.min(1, this.hazardTimer / 0.95)
    this.effects.hazardAlpha = (1 - p * 0.6) * 0.92
    if (this.hazardKind === 'mist_sweep') {
      this.effects.hazardMode = 1
      this.side.set(this.mine.normal.z, 0, -this.mine.normal.x)
      if (this.side.lengthSq() < 0.001) this.side.set(1, 0, 0)
      this.side.normalize()
      const span = Math.max(0.95, portal.radius)
      const advance = p * 2.2
      const hY = this.eye.y - 0.06
      this.effects.hazardA
        .copy(this.mine.center)
        .addScaledVector(this.mine.normal, advance)
        .addScaledVector(this.side, -span)
      this.effects.hazardA.y = hY
      this.effects.hazardB
        .copy(this.mine.center)
        .addScaledVector(this.mine.normal, advance)
        .addScaledVector(this.side, span)
      this.effects.hazardB.y = hY
    } else {
      this.effects.hazardMode = 2
      this.effects.hazardCenter.copy(this.mine.center)
      this.effects.hazardCenter.y += 0.22
      this.effects.hazardRadius = portal.radius * (0.75 + p * 1.45)
    }
    if (!this.hazardResolved && p >= 0.56) {
      this.hazardResolved = true
      if (this.hazardKind === 'mist_sweep') {
        if (this.motion.isDucking) this.onDodgeSuccess('低头下蹲')
        else {
          this.feedback.playArmorBounce()
          this.message('被晶雾轻扫 · 下次低头下蹲（或按 C / 右B）触发暴击充能！', 2.8)
        }
      } else {
        if (this.motion.isHopping) this.onDodgeSuccess('原地轻跳')
        else {
          this.feedback.playArmorBounce()
          this.message('被冲击波轻震 · 原地轻跳（或按 Shift / 右A）可跃过并触发暴击！', 2.8)
        }
      }
    }
    if (p >= 1) {
      this.hazardStage = 'idle'
      this.hazardTimer = 0
    }
  }

  manual(ray: T.Ray, assist: boolean, thrown = true, charged = false) {
    if (!this.ready) return false
    const perfect = this.mine.perfectCatchTimer > 0
    if (this.onCustomThrow(ray, this.hammer, charged, perfect)) return true
    const index = this.mine.aim(ray, assist)
    if (index < 0) {
      if (assist) this.message('把准星移到洞内的矿簇上再甩锤掷出', 1.5)
      return false
    }
    const dodgeCrit = this.motion.consumeDodgeCrit()
    const ok = this.mine.strike(ray, this.hammer, index, thrown, charged, dodgeCrit)
    if (ok) this.launch()
    else if (this.mine.grapple.available < 5) this.message('场上宝石已满，先用左手极速涡流吸回宝石', 1.8)
    else if (this.target.subVectors(ray.origin, this.mine.center).dot(this.mine.normal) > 7.2)
      this.message('离洞口稍远，靠近一点再掷出回旋锤', 1.6)
    return ok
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
      if (this.ready && this.invasion) {
        this.invasion = false
        this.swarm.deploy(this.eye, this.mine.center, this.mine.normal, portal.radius)
      }
    } else this.ready = false

    // Update Body Motion Detector (Duck / Side Lean / Hop / Blind-Spot Peek)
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

    // Update Environmental Hazards (crystal mist sweep / shaft shockwave ring)
    this.updateHazards(dt, portal)

    left.root.updateWorldMatrix(true, true)
    right.root.updateWorldMatrix(true, true)
    this.hammer.fromArray(HAMMER_TIP).applyMatrix4(right.root.matrixWorld)
    this.muzzle.set(0, 0.146, 0).applyMatrix4(left.tool.matrixWorld)
    this.badge = !!r && this.portals.beacon.hitsBadge(r)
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

    if (this.ready && r && !this.badge) {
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
    const hammer = right.tool.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    const lens = left.tool.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    this.charge = Math.max(this.mine.charge, desktopCharge)
    fx.charge = this.charge
    fx.perfectCatchGlow = this.mine.perfectCatchTimer > 0 ? Math.min(1, this.mine.perfectCatchTimer / 0.5) : 0
    fx.dodgeInspireGlow = this.motion.dodgeBuffTimer > 0 ? Math.min(1, this.motion.dodgeBuffTimer / 0.8) : 0
    const glow = Math.max(
      this.charge * (0.72 + 0.18 * Math.sin(13 * t)),
      fx.dodgeInspireGlow * 0.85,
      fx.perfectCatchGlow * 0.65,
    )
    hammer.material.uniforms.uStrike!.value = Math.max(this.pulse, this.swing, glow)
    hammer.material.uniforms.uCrystal!.value = this.charge >= 1 || fx.dodgeInspireGlow > 0.1 ? 2 : state.hammerTier
    lens.material.uniforms.uCrystal!.value = -state.grappleTier
    right.tool.material.uniforms.uFitting!.value = state.hammerTier - 1
    left.tool.material.uniforms.uFitting!.value = 1 - state.grappleTier
    const show = inspect && !!this.last && !!l && !this.pullCount
    const morph = left.mitt.morphTargetInfluences!
    morph[0] = T.MathUtils.damp(morph[0]!, show ? 1 : 0, 18, dt)
    this.effects.inspect(dt, this.last, show, left.root, drag)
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

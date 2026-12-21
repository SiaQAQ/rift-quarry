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
import { HAMMER_TIP, type hands } from '../assets/Equipment'
import type { Theme } from '../shaders/HandcraftedCelRockShader'
import type { StencilPortalRenderer } from '../spatial/StencilPortalRenderer'
import { PentatonicCrystalSynth } from '../audio/PentatonicCrystalSynth'
import { SaveStorage } from '../core/SaveStorage'
import { MiningAdventureEngine } from './MiningAdventureEngine'
import { MIN_WALL_DISTANCE, ResonanceMining } from './ResonanceMining'
import { CritterSwarm } from './CritterSwarm'
import { HarvestEffects } from './HarvestEffects'

export const gemNames: Record<GemId, string> = {
  prism_quartz: '虹光棱晶',
  honey_citrine: '晨曦蜜黄晶',
  nebula_amethyst: '星云紫晶',
  aurora_emerald: '极光海绿晶',
  star_sapphire: '午夜星蓝宝',
  heart_moonstone: '地心月光主晶',
}
type Hand = ReturnType<typeof hands>

// The two input adapters only supply poses and button states. All scoring,
// world-space impacts, pulling, sound and chapter transitions happen here.
export class QuarryPlay {
  readonly engine = new MiningAdventureEngine()
  readonly feedback = new PentatonicCrystalSynth()
  readonly mine = new ResonanceMining()
  readonly effects = new HarvestEffects()
  readonly swarm = new CritterSwarm()
  readonly storage = new SaveStorage()
  private hammer = new T.Vector3()
  private muzzle = new T.Vector3()
  private target = new T.Vector3()
  private normal = new T.Vector3()
  private eye = new T.Vector3()
  private direction = new T.Vector3()
  private pulse = 0
  private pendingHit = -1
  private breaking = false
  private lens = 0
  private charge = 0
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
  private closeToRim = false
  onWorld: (() => void) | null = null
  private onCollect = (id: GemId, chain: number, at: T.Vector3) => {
    const award = this.engine.registerGemCollected(id)
    this.last = id
    this.total++
    this.feedback.playGemCollect(chain, id, 'left')
    this.effects.collect(at)
    this.lens = 1
    if (award.newlyUnlockedAct === 2) this.message('星云紫晶已点亮 · 桌面画小圈，脚下开深井', 6)
    if (award.newlyUnlockedAct === 3) this.message('工具升至二阶 · 抬头画圈，开启午夜星穹', 5)
    if (award.newlyUnlockedAct === 4) {
      this.portals.setGrandReady(true)
      this.awaitingWall = true
      this.message('三枚密钥已点亮 · 回望墙面，星门就绪', 5)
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
    // Resolve a two-node fan as one tactile event. A lighter secondary
    // impact must never cancel the primary break on a single actuator.
    if (this.pendingHit < 0 || (node.fractured && !this.breaking)) this.pendingHit = step
    this.breaking ||= node.fractured
  }
  private shoot = (tier: ToolTier) => {
    this.feedback.playPulse(tier)
    this.lens = 1
  }
  private creatureHit = (c: CritterState, step: number, at: T.Vector3) => {
    this.feedback.playStrike(step, !c.alive, 'left')
    if (!c.alive) this.effects.collect(at, true)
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
    this.mine.grapple.onCollect = this.onCollect
    this.mine.onHit = this.onHit
    this.syncBeacon()
  }
  private syncBeacon = () => this.portals.beacon.sync(this.engine.getState(), this.theme)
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
  message(text: string, seconds = 3) {
    this.hint = text
    this.expiry = seconds
  }
  get location() {
    const d = this.portals.getActiveCavePortal()
    if (d?.isGrandStarGate) return '终极星门'
    if (d?.surfaceKind === 'floor') return '雾霭深井'
    if (d?.surfaceKind === 'ceiling') return '午夜星穹'
    return this.theme === 'twilight_mine' ? '矿道预览' : '手动探索'
  }
  guide(xr: boolean, view?: string) {
    const s = this.engine.getState(),
      portal = this.portals.getActiveCavePortal()
    if (this.inspecting && this.last)
      return gemNames[this.last] + (xr ? ' · 转动手腕赏玩' : ' · 移动鼠标旋转，松开 V 收回')
    if (this.expiry > 0) return this.hint
    if (this.badge)
      return this.theme === 'sunlit_canyon' ? '切换至幽蓝矿道 · 矿车预览' : '切换至晨曦探索 · 手动采晶'
    if (this.beaconVisible && !this.engine.canOpenSurface('desk'))
      return '信标预览 · 收集星云紫晶点亮首枚密钥'
    if (!xr) {
      if (view === '2' && !this.beaconVisible)
        return this.engine.canOpenSurface('desk')
          ? '在桌上画个小圈，召唤星阵信标'
          : '先收集星云紫晶 · 可按 D 预览信标'
      if (view === '3' && portal?.surfaceKind !== 'floor' && (portal?.center[1] ?? 1) > 0.48)
        return this.engine.canOpenSurface('floor')
          ? '在脚下画圈 · 用回旋锤开采极光海绿晶'
          : '画圈可采晶 · 星云紫晶将解锁深井'
      if (view === '4' && portal?.surfaceKind !== 'ceiling' && (portal?.center[1] ?? 1) < 1.65)
        return this.engine.canOpenSurface('ceiling')
          ? '在天花板画圈 · 用左手光索瞄准晶怪'
          : '画圈可采晶 · 极光海绿晶将解锁星穹'
    }
    if (!portal) return xr ? '按住右握键，在空中画圈' : '左键画圈 · 点击矿簇或按空格敲击'
    if (xr && this.closeToRim) return '把右手收回一些 · 留出共振距离'
    if (this.mine.grapple.available < 5) return '先用光索收回漂浮的宝石'
    if (this.pullCount) return '星光牵引 · ' + this.pullCount + ' 颗'
    const creature = this.swarm.focus
    if (creature)
      return (
        (creature.bat ? '水晶蝙蝠' : '星晶小蛛') +
        '  ' +
        '◆'.repeat(creature.hp) +
        (xr ? ' · 左扳机连射' : ' · 按住 E 或右键连射')
      )
    if (this.mine.flight.active) return '回旋晶锤 · 自动回到右手'
    if (this.charge >= 1) return xr ? '二阶蓄力就绪 · 轻挥连碎两簇' : '蓄力就绪 · 松开按键连碎两簇'
    if (portal.isGrandStarGate) return '三枚密钥已集齐 · 终极星门就绪'
    if (portal.surfaceKind === 'ceiling' && this.swarm.count)
      return '星穹入侵 · ' + this.swarm.count + ' 只晶怪' + (xr ? ' · 左扳机射击' : ' · E 或右键射击')
    const ore = this.mine.nodes[this.mine.right]
    if (ore && !ore.fractured)
      return (
        gemNames[ore.gemId] +
        (ore.isKeystone ? ' · 密钥 ' + (KEYSTONE_GEM_IDS.indexOf(ore.gemId) + 1) : '') +
        '   ' +
        '◆'.repeat(ore.hp) +
        '◇'.repeat(ore.maxHp - ore.hp)
      )
    if (this.available) return xr ? '左扳机对准宝石 · 按住连吸' : '对准漂浮宝石，按住 E 或鼠标右键'
    if (portal.surfaceKind === 'floor')
      return xr ? '向深井快甩回旋锤 · 左扳机垂钓' : '对准极光海绿晶 · T 掷锤，E 垂钓'
    if (this.mine.empty) return '在原处重新画圈，寻找下一批矿脉'
    if (s.currentAct === 1) return xr ? '右扳机轻挥 · 先找星云紫晶' : '点击矿簇或按空格，寻找星云紫晶'
    if (!this.beaconVisible && s.currentAct === 2)
      return xr ? '桌面画小圈召唤信标，地面画圈开井' : '2 桌面画圈或轻按 D 召唤信标 · 3 探井'
    if (s.currentAct === 4) return '三枚密钥已集齐 · 星门就绪'
    if (s.currentAct === 2) return xr ? '地面画圈 · 寻找极光海绿晶' : '按 3 低头画圈 · 寻找极光海绿晶'
    return xr ? '向上画圈，狩猎星穹晶怪' : '按 4 抬头画圈 · 狩猎晶怪，寻找午夜星蓝宝'
  }
  allow(surface: SurfaceKind) {
    if (this.engine.canOpenSurface(surface)) return true
    this.message(surface === 'ceiling' ? '找到极光海绿晶，点亮天穹' : '先收集墙洞中的星云紫晶')
    return false
  }
  private loadCavern() {
    const root = this.portals.root
    root.updateWorldMatrix(true, false)
    const gallery = this.portals.gallery
    this.mine.bind(gallery.sites, gallery.state, root.matrixWorld, gallery.name === 'misty_shaft')
    this.swarm.clear()
    this.invasion = gallery.name === 'starlight_dome'
    this.ready = false
  }
  opened(surface: SurfaceKind, eye: T.Vector3) {
    this.expiry = 0
    this.eye.copy(eye)
    if (surface === 'wall') this.awaitingWall = false
    if (surface === 'desk') {
      this.normal.fromArray(this.portals.getDeskBeacon()!.normal).normalize()
      this.portals.beacon.align(eye, this.normal)
      this.syncBeacon()
    } else this.loadCavern()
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
      radius: 0.34,
      openProgress: 1,
      isGrandStarGate: false,
    })
    this.opened('desk', eye)
  }
  change(theme: Theme) {
    this.theme = theme
    if (this.portals.getActiveCavePortal()?.surfaceKind === 'wall') this.loadCavern()
    queueMicrotask(this.syncBeacon)
    this.message(theme === 'sunlit_canyon' ? '晨曦探索 · 手动采晶' : '幽蓝矿道 · 矿车预览，仍可采晶', 2.4)
  }
  resetRoom() {
    this.mine.clear()
    this.swarm.clear()
    this.effects.clear()
    this.invasion = this.awaitingWall = this.closeToRim = this.ready = false
    this.charge = this.lens = this.pulse = this.expiry = this.swing = 0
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
    this.message(this.writeFailed ? '已重置本局 · 浏览器未允许写入' : '已重置存档，矿簇已恢复')
  }
  private launch() {
    this.swing = 1
    this.feedback.pulseSwing()
    this.effects.launch()
  }
  manual(ray: T.Ray, assist: boolean, thrown = false, charged = false) {
    if (!this.ready) return false
    const index = this.mine.aim(ray, assist)
    if (index < 0) {
      if (assist) this.message('把准星移到矿簇上', 1.3)
      return false
    }
    const ok = this.mine.strike(ray, this.hammer, index, thrown, charged)
    if (ok) this.launch()
    else if (this.mine.grapple.available < 5) this.message('用光索收回散落的宝石', 1.8)
    else if (this.target.subVectors(ray.origin, this.mine.center).dot(this.mine.normal) > 2.5)
      this.message('离洞口较远，按 W 向前探身', 1.6)
    return ok
  }
  private connect(left: Hand, ray: T.Ray | null, held: boolean) {
    const ribbon = left.tool.children[1] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    const links = ribbon.material.uniforms.uLinks!.value as T.Vector4[]
    for (let i = 0; i < 3; i++) {
      const g = this.mine.grapple.links[i],
        tip = links[i]!
      if (g) tip.set(g.position.x, g.position.y, g.position.z, 1)
      else if (i === 0 && ray && held) {
        ray.at(1.05, this.target)
        tip.set(this.target.x, this.target.y, this.target.z, 0.53)
      } else tip.w = i === 0 ? -1 : 0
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
  ) {
    if (viewer) {
      this.eye.setFromMatrixPosition(viewer.matrixWorld)
      if (
        this.awaitingWall &&
        this.expiry < 4 &&
        this.portals.wallInView(this.eye, viewer.getWorldDirection(this.direction))
      )
        this.returnWall()
    }
    this.expiry -= dt
    this.lens = Math.max(0, this.lens - dt * 4.77)
    const state = this.engine.getState()
    this.mine.tier = state.hammerTier
    this.swing = Math.max(0, this.swing - dt * 1.94)
    this.pulse = Math.max(0, this.pulse - dt * 4.2)
    const portal = this.portals.getActiveCavePortal()
    if (portal) {
      this.portals.root.updateWorldMatrix(true, false)
      this.mine.place(this.portals.root.matrixWorld)
      this.ready = portal.openProgress > 0.82
      if (this.ready && this.invasion) {
        this.invasion = false
        this.swarm.deploy(this.eye, this.mine.center, this.mine.normal, portal.radius)
      }
    } else this.ready = false
    left.root.updateWorldMatrix(true, true)
    right.root.updateWorldMatrix(true, true)
    this.hammer.fromArray(HAMMER_TIP).applyMatrix4(right.root.matrixWorld)
    this.muzzle.set(0, 0.146, 0).applyMatrix4(left.tool.matrixWorld)
    this.badge = !!r && this.portals.beacon.hitsBadge(r)
    this.portals.beacon.highlight(this.badge)
    this.mine.focus(this.ready && !this.badge ? r : null, this.ready ? l : null)
    this.closeToRim =
      !!r &&
      trigger &&
      this.ready &&
      !this.badge &&
      this.target.subVectors(r.origin, this.mine.center).dot(this.mine.normal) < MIN_WALL_DISTANCE
    if (this.ready && r && !this.badge) {
      if (this.mine.sampleSwing(dt, r, this.hammer, trigger)) this.launch()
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
    const glow = this.charge * (0.7 + 0.17 * Math.sin(13 * t))
    hammer.material.uniforms.uStrike!.value = Math.max(this.pulse, this.swing, glow)
    hammer.material.uniforms.uCrystal!.value = state.hammerTier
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
    this.swarm.update(dt, this.eye, aim, active, state.grappleTier, this.muzzle, this.mine.grapple)
    const reel = active && !this.swarm.focus && this.swarm.busy <= 0
    this.mine.grapple.update(dt, aim, this.muzzle, reel, state.grappleTier, r)
    this.connect(left, l, reel)
    lens.material.uniforms.uStrike!.value = this.lens
    this.effects.update(dt, t, this.mine, this.swarm)
  }
}

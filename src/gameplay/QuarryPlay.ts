import * as T from 'three'
import {
  GEM_IDS,
  KEYSTONE_GEM_IDS,
  type GemId,
  type SurfaceKind,
  type MineableNodeState,
} from '../types/contracts'
import type { hands } from '../assets/Equipment'
import type { Theme } from '../shaders/HandcraftedCelRockShader'
import type { StencilPortalRenderer } from '../spatial/StencilPortalRenderer'
import { PentatonicCrystalSynth } from '../audio/PentatonicCrystalSynth'
import { SaveStorage } from '../core/SaveStorage'
import { MiningAdventureEngine } from './MiningAdventureEngine'
import { ResonanceMining } from './ResonanceMining'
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
  readonly storage = new SaveStorage()
  private hammer = new T.Vector3()
  private muzzle = new T.Vector3()
  private target = new T.Vector3()
  private normal = new T.Vector3()
  private pulse = 0
  private hint = ''
  private expiry = 0
  private saving = false
  private writeFailed = false
  private theme: Theme = 'sunlit_canyon'
  private ready = false
  private last: GemId | null = null
  private total = 0
  private swing = 0
  private badge = false
  private onCollect = (id: GemId, chain: number, at: T.Vector3) => {
    const award = this.engine.registerGemCollected(id)
    this.last = id
    this.total++
    this.feedback.playGemCollect(chain, id, 'left')
    this.effects.collect(at)
    if (award.newlyUnlockedAct === 2) this.message('星云紫晶已点亮 · 在桌面画小圈召唤信标', 6)
    if (award.newlyUnlockedAct === 3) this.message('晶锤与光索升至二阶 · 可同时牵引三颗', 5)
    if (award.newlyUnlockedAct === 4) this.message('三枚密钥已点亮 · 星门就绪', 5)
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
    this.feedback.playStrike(step, node.fractured, 'right')
    this.pulse = 1
  }
  constructor(
    scene: T.Scene,
    readonly portals: StencilPortalRenderer,
  ) {
    scene.add(this.effects.root)
    const s = this.storage.load(this.engine)
    for (const id of GEM_IDS) this.total += s.gemCounts[id]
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
  guide(xr: boolean) {
    const s = this.engine.getState()
    if (this.inspecting && this.last)
      return gemNames[this.last] + (xr ? ' · 转动手腕赏玩' : ' · 移动鼠标旋转，松开 V 收回')
    if (this.expiry > 0) return this.hint
    if (this.badge)
      return this.theme === 'sunlit_canyon' ? '切换至幽蓝矿道 · 矿车预览' : '切换至晨曦探索 · 手动采晶'
    if (this.beaconVisible && !this.engine.canOpenSurface('desk'))
      return '信标预览 · 收集星云紫晶点亮首枚密钥'
    if (!this.portals.getActiveCavePortal())
      return xr ? '按住右扳机，对墙画圈' : '左键画圈 · 点击矿簇或按空格敲击'
    if (this.mine.grapple.available < 5) return '先用光索收回漂浮的宝石'
    if (this.pullCount) return '星光牵引 · ' + this.pullCount + ' 颗'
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
    if (this.mine.empty) return '在墙上重新画圈，寻找下一批矿脉'
    if (s.currentAct === 1) return xr ? '右侧握轻挥 · 先找星云紫晶' : '点击矿簇或按空格，寻找星云紫晶'
    if (!this.beaconVisible && s.currentAct === 2)
      return xr ? '在桌面画个小圈' : '桌面画小圈，或轻按 D 召唤信标'
    if (s.currentAct === 4) return '三枚密钥已集齐 · 星门就绪'
    if (s.currentAct === 2) return '密钥 1 已归位 · 找到极光海绿晶可升级工具'
    return this.theme === 'twilight_mine' ? '三连吸已就绪 · 寻找午夜星蓝宝' : '切换到幽蓝矿道，寻找午夜星蓝宝'
  }
  allow(surface: SurfaceKind) {
    if (this.engine.canOpenSurface(surface)) return true
    this.message(surface === 'ceiling' ? '找到极光海绿晶，点亮天穹' : '先收集墙洞中的星云紫晶')
    return false
  }
  private bind() {
    const root = this.portals.root
    root.updateWorldMatrix(true, false)
    const gallery = this.portals.gallery
    this.mine.bind(gallery.sites, gallery.state, root.matrixWorld)
    this.ready = false
  }
  opened(surface: SurfaceKind, eye: T.Vector3) {
    this.expiry = 0
    if (surface === 'desk') {
      this.normal.fromArray(this.portals.getDeskBeacon()!.normal).normalize()
      this.portals.beacon.align(eye, this.normal)
      this.syncBeacon()
    } else this.bind()
    this.feedback.playPortalOpen(surface)
  }
  toggleDesk(eye: T.Vector3) {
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
      center: [eye.x, eye.y - 0.309, eye.z - 1.21],
      radius: 0.34,
      openProgress: 1,
      isGrandStarGate: false,
    })
    this.opened('desk', eye)
  }
  change(theme: Theme) {
    this.theme = theme
    if (this.portals.getActiveCavePortal()) this.bind()
    queueMicrotask(this.syncBeacon)
    this.message(theme === 'sunlit_canyon' ? '晨曦探索 · 手动采晶' : '幽蓝矿道 · 矿车预览，仍可采晶', 2.4)
  }
  resetRoom() {
    this.mine.clear()
    this.effects.clear()
    this.ready = false
    this.pulse = this.expiry = this.swing = 0
  }
  resetProgress() {
    this.writeFailed = !this.storage.reset(this.engine)
    this.resetRoom()
    this.portals.closePortal('desk')
    if (this.portals.getActiveCavePortal()) this.bind()
    this.total = 0
    this.last = null
    this.syncBeacon()
    this.message(this.writeFailed ? '已重置本局 · 浏览器未允许写入' : '已重置存档，矿簇已恢复')
  }
  manual(ray: T.Ray, assist: boolean) {
    if (!this.ready) return false
    const index = this.mine.aim(ray, assist)
    if (index < 0) {
      if (assist) this.message('把准星移到矿簇上', 1.3)
      return false
    }
    const ok = this.mine.strike(ray, this.hammer, index)
    if (ok) this.swing = 1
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
    grip: boolean,
    drag?: number,
  ) {
    this.expiry -= dt
    this.swing = Math.max(0, this.swing - dt * 1.94)
    this.pulse = Math.max(0, this.pulse - dt * 4.2)
    const portal = this.portals.getActiveCavePortal()
    if (portal) {
      this.portals.root.updateWorldMatrix(true, false)
      this.mine.place(this.portals.root.matrixWorld)
      this.ready = portal.openProgress > 0.82
    } else this.ready = false
    left.root.updateWorldMatrix(true, true)
    right.root.updateWorldMatrix(true, true)
    this.hammer.set(-0.088, 0.212, 0).applyMatrix4(right.tool.matrixWorld)
    this.muzzle.set(0, 0.146, 0).applyMatrix4(left.tool.matrixWorld)
    const badge = !!r && this.portals.beacon.hitsBadge(r)
    this.badge = badge
    this.portals.beacon.highlight(badge)
    this.mine.focus(this.ready && !badge ? r : null, this.ready ? l : null)
    if (this.ready && r && !badge) this.mine.sampleSwing(dt, r, this.hammer, grip)
    else this.mine.resetSwing()
    this.mine.update(dt)
    const hammer = right.tool.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    hammer.material.uniforms.uStrike!.value = Math.max(this.pulse, this.swing)
    const state = this.engine.getState()
    right.tool.material.uniforms.uFitting!.value = state.hammerTier - 1
    left.tool.material.uniforms.uFitting!.value = 1 - state.grappleTier
    const show = inspect && !!this.last && !!l && !this.pullCount
    const morph = left.mitt.morphTargetInfluences!
    morph[0] = T.MathUtils.damp(morph[0]!, show ? 1 : 0, 18, dt)
    this.effects.inspect(dt, this.last, show, left.root, drag)
    left.tool.visible = !this.inspecting
    if (!l) this.mine.grapple.release()
    const active = pull && !this.inspecting
    this.mine.grapple.update(dt, l, this.muzzle, active, state.grappleTier, r)
    this.connect(left, l, active)
    this.effects.update(dt, t, this.mine)
  }
}

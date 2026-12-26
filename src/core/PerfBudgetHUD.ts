import * as T from 'three'
import { PERF_BUDGETS as limits, type PerfBudgetSnapshot } from '../types/contracts'
import type { QuarryPlay } from '../gameplay/QuarryPlay'

function setText(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value
}

export function withinBudget(calls: number, triangles: number, active: number, vrMode = false) {
  return vrMode
    ? calls <= limits.VR_MAX_DRAW_CALLS && triangles <= limits.VR_MAX_TRIANGLES && active === 0
    : calls <= limits.MR_MAX_DRAW_CALLS &&
        triangles <= limits.MR_MAX_TRIANGLES &&
        active <= limits.MAX_ACTIVE_CAVE_PORTALS
}

export interface RideGuideSource {
  readonly active: boolean
  readonly headline: string
  readonly detail: string
  readonly control: string
}

export class PerfBudgetHUD {
  private game?: QuarryPlay
  private ride?: () => RideGuideSource | null
  private fps = 0
  private frames = 0
  private start = performance.now()
  private active = 0
  private vrMode = false
  private calls = 0
  private triangles = 0
  private panel = document.querySelector<HTMLElement>('#perf')!
  private numbers = this.panel.querySelectorAll('b')
  private result = this.panel.querySelector('strong')!
  private ui = document.querySelector<HTMLElement>('#journey')!
  private chapter = document.querySelector('#act')!
  private count = document.querySelector('#count')!
  private level = document.querySelector('#level')!
  private keysEl = document.querySelector('#keystones')
  private guide = document.querySelector('#guide')!
  private detailEl = document.querySelector('#guide-detail')
  private formatter = new Intl.NumberFormat('en-US')
  private ctx = document.createElement('canvas').getContext('2d')!
  private map = new T.CanvasTexture(this.ctx.canvas)
  readonly xrPanel = new T.Mesh(
    new T.PlaneGeometry(0.62, 0.24),
    new T.MeshBasicMaterial({ map: this.map, transparent: true, depthTest: false, depthWrite: false }),
  )
  constructor() {
    this.ctx.canvas.width = 512
    this.ctx.canvas.height = 198
    this.map.colorSpace = T.SRGBColorSpace
    this.map.generateMipmaps = false
    this.map.minFilter = T.LinearFilter
    this.xrPanel.renderOrder = 3

    this.xrPanel.visible = false
    window.setInterval(() => this.publish(), 320)
    window.setInterval(() => this.display(), 100)
  }
  attach(game: QuarryPlay, ride?: () => RideGuideSource | null) {
    this.game = game
    this.ride = ride
    this.display()
  }
  record(renderer: T.WebGLRenderer, active: number, vrMode = false) {
    this.frames++
    this.calls = renderer.info.render.calls
    this.triangles = renderer.info.render.triangles
    this.active = active
    this.vrMode = vrMode
  }
  private publish() {
    if (!this.frames) return
    const now = performance.now()
    this.fps = Math.round((1000 * this.frames) / (now - this.start))
    this.frames = 0
    this.start = now
    this.display()
    if (!this.xrPanel.visible) return
    const g = this.ctx
    const ok = withinBudget(this.calls, this.triangles, this.active, this.vrMode)
    const game = this.game,
      state = game?.engine.getState()
    const ride = this.ride?.()
    const info =
      ride && ride.active
        ? ride
        : game?.guidance(true) ?? {
            headline: '按住右握键，在身前画一圈',
            detail: '画圈打开裂隙进入晶窟',
            control: '右握画圈 · 右扳机轻甩掷锤 · 左扳机吸宝',
          }
    const keys = state?.keystonesUnlocked.length ?? 0
    const moon = state?.minecartCompleted ? '★' : '☆'
    const keyTrack = '◆'.repeat(keys) + '◇'.repeat(3 - keys) + ' ' + moon
    g.clearRect(0, 0, 512, 198)
    g.fillStyle = 'rgba(20,44,52,.88)'
    g.strokeStyle = 'rgba(255,218,144,.45)'
    g.lineWidth = 3
    g.beginPath()
    g.roundRect(3, 3, 506, 192, 16)
    g.fill()
    g.stroke()
    // Header row: Chapter + Phase + Seated pill + compact perf pill
    const phaseLabel = game?.lightPhase === 'night' ? '🌙关灯' : '☀开灯'
    const seatedLabel = game?.seatedMode ? '坐姿:开' : '坐姿:关'
    g.font = 'bold 20px "Microsoft YaHei UI", sans-serif'
    g.fillStyle = '#ffdf98'
    g.fillText(
      (ride?.active
        ? '第四幕 · 晶窟矿车大圣殿'
        : '第' + '一二三四'[(state?.currentAct ?? 1) - 1] + '幕 · ' + (game?.location ?? '晨曦明窟') + ' ' + phaseLabel),
      16,
      30,
      340,
    )
    g.font = '17px sans-serif'
    g.fillStyle = '#bfeae5'
    g.fillText('主晶 ' + keyTrack + '  宝石 ' + (game?.inventory ?? 0) + '  ' + seatedLabel, 16, 56, 470)
    g.font = '15px Consolas, monospace'
    g.fillStyle = ok ? '#8fe6be' : '#ffb985'
    g.fillText(this.fps + 'fps · ' + this.calls + 'dc', 388, 30, 112)
    // Divider
    g.fillStyle = 'rgba(255,223,152,.22)'
    g.fillRect(16, 68, 480, 1.5)
    // Primary action headline
    g.font = 'bold 23px "Microsoft YaHei UI", sans-serif'
    g.fillStyle = '#fffaf0'
    g.fillText(info.headline, 16, 102, 480)
    // Location effect & next-step roadmap explanation
    g.font = '17px "Microsoft YaHei UI", sans-serif'
    g.fillStyle = '#f8d994'
    g.fillText(info.detail, 16, 136, 480)
    // Contextual control cue
    g.font = '16px "Microsoft YaHei UI", sans-serif'
    g.fillStyle = '#c5e2e0'
    g.fillText('操作：' + info.control, 16, 174, 480)
    this.map.needsUpdate = true
  }
  private display() {
    const game = this.game
    const ride = this.ride?.()
    if (game) {
      const state = game.engine.getState()
      const view = document.body.dataset.view
      const info = ride && ride.active ? ride : game.guidance(false, view)
      setText(this.chapter, ride?.active ? '第四幕 · 矿车' : '第' + '一二三四'[state.currentAct - 1] + '幕')
      setText(this.count, '宝石 ' + String(game.inventory).padStart(2, '0'))
      setText(this.level, state.grappleTier === 1 ? '工具 Ⅰ' : '工具 Ⅱ')
      if (this.keysEl) {
        const k = state.keystonesUnlocked.length
        setText(
          this.keysEl,
          '主晶 ' + '◆'.repeat(k) + '◇'.repeat(3 - k) + (state.minecartCompleted ? ' ★' : ' ☆'),
        )
      }
      const tool = document.querySelector('#strikeVerb')
      if (tool) setText(tool, state.hammerTier === 2 ? '甩锤·二连' : '甩锤·蓄力')
      const lightLabel = document.querySelector('#light-label')
      if (lightLabel) setText(lightLabel, game.lightPhase === 'night' ? '🌙关灯' : '☀开灯')
      const seatedBtn = document.querySelector<HTMLButtonElement>('#seated-toggle')
      if (seatedBtn) {
        const on = game.seatedMode
        if (seatedBtn.getAttribute('aria-pressed') !== String(on))
          seatedBtn.setAttribute('aria-pressed', String(on))
        setText(seatedBtn, on ? '舒适坐姿：开' : '舒适坐姿：关')
      }
      setText(this.guide, info.headline + (game.saved ? '' : ' · 仅本局保存'))
      if (this.detailEl) setText(this.detailEl, info.detail)
      const next = ride?.active ? 'done' : game.nextSpatialTarget()
      const mapView: Record<string, string> = { wall: '1', desk: '2', floor: '3', ceiling: '4' }
      const recVal = mapView[next] ?? ''
      for (const btn of document.querySelectorAll<HTMLButtonElement>('#views button')) {
        const rec = btn.value === recVal && btn.getAttribute('aria-pressed') !== 'true'
        if (btn.dataset.recommended !== String(rec)) btn.dataset.recommended = String(rec)
        const unlocked =
          btn.value === '1' ||
          (btn.value === '2' && state.currentAct >= 2) ||
          (btn.value === '3' && state.currentAct >= 2) ||
          (btn.value === '4' && state.currentAct >= 3)
        if (btn.dataset.unlocked !== String(unlocked)) btn.dataset.unlocked = String(unlocked)
      }
      const gateBtn = document.querySelector<HTMLButtonElement>('#launch-cathedral')
      if (gateBtn) {
        const showGate = state.currentAct === 4 && !ride?.active
        gateBtn.hidden = !showGate
        setText(gateBtn, state.minecartCompleted ? '★ 重温矿车' : '★ 跃入星门')
      }
      const speedBtn = document.querySelector<HTMLButtonElement>('#speed-toggle')
      if (speedBtn) {
        speedBtn.hidden = !ride?.active
        setText(speedBtn, state.comfortSpeed === 'gentle' ? '速度：轻柔慢速' : '速度：标准观光')
      }
      const data = this.ui.dataset
      if (data.pull !== String(game.pullCount)) data.pull = String(game.pullCount)
      if (data.drops !== String(game.available)) data.drops = String(game.available)
      if (data.inspection !== String(game.inspecting)) data.inspection = String(game.inspecting)
      if (data.desk !== String(game.beaconVisible)) data.desk = String(game.beaconVisible)
      if (data.cathedral !== String(!!ride?.active)) data.cathedral = String(!!ride?.active)
      if (data.phase !== game.lightPhase) data.phase = game.lightPhase
      if (data.seated !== String(game.seatedMode)) data.seated = String(game.seatedMode)
      if (data.dodge !== String(game.motion.hasDodgeCrit)) data.dodge = String(game.motion.hasDodgeCrit)
      if (data.tide !== String(game.tide.isWarning)) data.tide = String(game.tide.isWarning)
    }
    if (!this.fps) return
    const sample: PerfBudgetSnapshot = {
      fps: this.fps,
      drawCalls: this.calls,
      triangles: this.triangles,
      activePortals: this.active,
      withinBudget: withinBudget(this.calls, this.triangles, this.active, this.vrMode),
    }
    setText(this.numbers[0]!, String(sample.fps))
    setText(this.numbers[1]!, String(sample.drawCalls))
    setText(this.numbers[2]!, this.formatter.format(sample.triangles))
    const data = this.panel.dataset
    if (data.active !== String(sample.activePortals)) data.active = String(sample.activePortals)
    if (data.ok !== String(sample.withinBudget)) data.ok = String(sample.withinBudget)
    setText(this.result, sample.withinBudget ? '几何预算内' : '超出预算')
  }
}

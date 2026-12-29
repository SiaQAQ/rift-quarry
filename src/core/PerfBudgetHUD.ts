import * as T from 'three'
import { PERF_BUDGETS as limits, type PerfBudgetSnapshot } from '../types/contracts'
import type { QuarryPlay } from '../gameplay/QuarryPlay'
import { SKIN_BY_ID } from '../gameplay/CollectionCatalog'

function setText(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value
}

const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'] as const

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
    g.clearRect(0, 0, 512, 198)
    g.fillStyle = 'rgba(20,44,52,.90)'
    g.strokeStyle = 'rgba(255,218,144,.48)'
    g.lineWidth = 3
    g.beginPath()
    g.roundRect(3, 3, 506, 192, 16)
    g.fill()
    g.stroke()

    // VR Spatial Codex & Mission Card (toggled via Left Y button)
    const codexPage = !ride?.active && game ? game.vrCodexPage : 0
    if (codexPage > 0 && game) {
      const sum = game.collection.getSummary()
      const mSnap = game.missions.snapshot()
      const v2 = game.collection.getState()
      g.font = 'bold 20px "Microsoft YaHei UI", sans-serif'
      g.fillStyle = '#ffdf98'
      const pageTitle =
        codexPage === 1
          ? '📋 空间任务志 (1/3) · ' + mSnap.missionId + ' ' + mSnap.title
          : codexPage === 2
            ? '📖 探险家藏品志 (2/3) · 矿物与古代遗物'
            : '⚒ 工坊与收藏室 (3/3) · 晶怪与涂装'
      g.fillText(pageTitle, 16, 30, 385)
      g.font = '14px Consolas, monospace'
      g.fillStyle = ok ? '#8fe6be' : '#ffb985'
      g.fillText(this.fps + 'fps · ' + this.calls + 'dc', 402, 30, 100)
      g.fillStyle = 'rgba(255,223,152,.25)'
      g.fillRect(16, 44, 480, 1.5)

      g.font = '18px "Microsoft YaHei UI", sans-serif'
      g.fillStyle = '#fffaf0'
      if (codexPage === 1) {
        g.fillText(
          '主目标 (' + mSnap.primaryProgress + '/' + mSnap.primaryTarget + ')：' + mSnap.primaryText,
          16,
          76,
          480,
        )
        g.fillStyle = mSnap.bonusDone ? '#8fe6be' : '#f8d994'
        g.fillText((mSnap.bonusDone ? '★ ' : '☆ ') + mSnap.bonusText, 16, 110, 480)
        g.fillStyle = '#bfeae5'
        g.fillText(
          '战役进度：已通 ' + sum.completedMissions + '/12 关 · 总星 ' + sum.totalStars + '/36 ★',
          16,
          144,
          480,
        )
      } else if (codexPage === 2) {
        g.fillText(
          '矿物图鉴：' +
            sum.mineralsDiscovered +
            '/30 种  |  👑金冠：' +
            sum.crownCount +
            '  |  ✦闪光：' +
            sum.shinyCount,
          16,
          76,
          480,
        )
        g.fillStyle = '#f8d994'
        g.fillText('古代遗物：' + sum.relicsDiscovered + '/12 件（拾取后按住左握 360° 赏玩）', 16, 110, 480)
        g.fillStyle = '#bfeae5'
        g.fillText(
          '展台模式：' + (v2.deskViewMode === 'gallery' ? '3D 私人收藏室' : '探险指挥台') + ' · 矿点 ' + sum.currencyOres,
          16,
          144,
          480,
        )
      } else {
        g.fillText(
          '工坊等级：飞锤 ' +
            ROMAN[v2.hammerWorkshopTier - 1] +
            ' 阶  |  磁吸 ' +
            ROMAN[v2.grappleWorkshopTier - 1] +
            ' 阶  |  矿点 ' +
            sum.currencyOres,
          16,
          76,
          480,
        )
        g.fillStyle = '#f8d994'
        g.fillText(
          '晶怪志：' +
            sum.crittersDiscovered +
            '/8 种  |  当前涂装：' +
            SKIN_BY_ID[v2.activeSkin].name +
            ' (' +
            sum.skinsUnlocked +
            '/4)',
          16,
          110,
          480,
        )
        g.fillStyle = '#bfeae5'
        g.fillText(
          '护符：闪避Lv' +
            v2.charms.dodge_chrono +
            ' · 雷达Lv' +
            v2.charms.phase_radar +
            ' · 幸运Lv' +
            v2.charms.fortune_charm,
          16,
          144,
          480,
        )
      }
      g.font = '15px "Microsoft YaHei UI", sans-serif'
      g.fillStyle = '#c5e2e0'
      g.fillText('操作：轻按左手 Y 翻页/关闭图鉴 · 长按 Y 切换舒适坐姿 · X 切明暗', 16, 178, 480)
      this.map.needsUpdate = true
      return
    }

    const info =
      ride && ride.active
        ? ride
        : game?.guidance(true) ?? {
            headline: '○ 画圈开洞',
            detail: '',
            control: '',
          }
    const keys = state?.keystonesUnlocked.length ?? 0
    const moon = state?.minecartCompleted ? '★' : '☆'
    const keyTrack = '◆'.repeat(keys) + '◇'.repeat(3 - keys) + ' ' + moon
    const phaseIcon = game?.lightPhase === 'night' ? '🌙' : '☀'

    // Minimalist Stage A default VR HUD: compact translucent pill (icon/count + 2–6 char badge, no text walls!)
    g.clearRect(0, 0, 512, 198)
    const pillH = ride?.active ? 148 : 118
    g.fillStyle = 'rgba(20,44,52,.84)'
    g.strokeStyle = 'rgba(255,218,144,.46)'
    g.lineWidth = 3
    g.beginPath()
    g.roundRect(14, 14, 484, pillH, 22)
    g.fill()
    g.stroke()

    // Compact top icon bar: Light Phase + Gem Counter + Keystones + Perf indicator
    g.font = 'bold 20px "Microsoft YaHei UI", sans-serif'
    g.fillStyle = '#ffdf98'
    g.fillText(phaseIcon + '  💎 ' + String(game?.inventory ?? 0).padStart(2, '0'), 32, 48, 175)
    g.font = '18px sans-serif'
    g.fillStyle = '#bfeae5'
    g.fillText(keyTrack, 212, 48, 150)
    g.font = '14px Consolas, monospace'
    g.fillStyle = ok ? '#8fe6be' : '#ffb985'
    g.fillText(this.fps + 'fps · ' + this.calls + 'dc', 382, 46, 102)

    // Subtle divider
    g.fillStyle = 'rgba(255,223,152,.20)'
    g.fillRect(30, 62, 452, 1.5)

    // Single concise 2–6 char item/state badge
    g.font = 'bold 28px "Microsoft YaHei UI", sans-serif'
    g.fillStyle = '#fffaf0'
    g.fillText(info.headline, 32, 106, 448)

    if (ride?.active && info.control) {
      g.font = '16px "Microsoft YaHei UI", sans-serif'
      g.fillStyle = '#c5e2e0'
      g.fillText(info.control, 32, 142, 448)
    }
    this.map.needsUpdate = true
  }
  private display() {
    const game = this.game
    const ride = this.ride?.()
    if (game) {
      const state = game.engine.getState()
      const view = document.body.dataset.view
      const info = ride && ride.active ? ride : game.guidance(false, view)
      const hTier = game.workshopHammerTier
      const gTier = game.workshopGrappleTier
      const topTier = Math.max(hTier, gTier)
      setText(this.chapter, ride?.active ? '矿车' : '第' + '一二三四'[state.currentAct - 1] + '幕')
      setText(this.count, String(game.inventory).padStart(2, '0'))
      if (this.level) setText(this.level, '⚒' + (ROMAN[topTier - 1] ?? 'Ⅰ'))
      if (this.keysEl) {
        const k = state.keystonesUnlocked.length
        setText(
          this.keysEl,
          '◆'.repeat(k) + '◇'.repeat(3 - k) + (state.minecartCompleted ? ' ★' : ' ☆'),
        )
      }
      const tool = document.querySelector('#strikeVerb')
      if (tool) setText(tool, hTier >= 4 ? '三连锤' : hTier >= 2 ? '二连锤' : '甩锤')
      const lightLabel = document.querySelector('#light-label')
      if (lightLabel) setText(lightLabel, game.lightPhase === 'night' ? '🌙关灯' : '☀开灯')
      const seatedBtn = document.querySelector<HTMLButtonElement>('#seated-toggle')
      if (seatedBtn) {
        const on = game.seatedMode
        if (seatedBtn.getAttribute('aria-pressed') !== String(on))
          seatedBtn.setAttribute('aria-pressed', String(on))
        setText(seatedBtn, on ? '坐姿：开' : '坐姿：关')
      }
      const galleryBtn = document.querySelector<HTMLButtonElement>('#gallery-toggle')
      if (galleryBtn) {
        const isGal = game.deskViewMode === 'gallery'
        if (galleryBtn.getAttribute('aria-pressed') !== String(isGal))
          galleryBtn.setAttribute('aria-pressed', String(isGal))
        setText(galleryBtn, isGal ? '🏛收藏室：开' : '🏛收藏室')
      }
      setText(this.guide, info.headline + (game.saved ? '' : ' · 未存'))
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
        setText(gateBtn, state.minecartCompleted ? '★ 矿车' : '★ 星门')
      }
      const speedBtn = document.querySelector<HTMLButtonElement>('#speed-toggle')
      if (speedBtn) {
        speedBtn.hidden = !ride?.active
        setText(speedBtn, state.comfortSpeed === 'gentle' ? '轻柔慢速' : '标准观光')
      }
      const data = this.ui.dataset
      const sum = game.collection.getSummary()
      if (data.pull !== String(game.pullCount)) data.pull = String(game.pullCount)
      if (data.drops !== String(game.available)) data.drops = String(game.available)
      if (data.inspection !== String(game.inspecting)) data.inspection = String(game.inspecting)
      if (data.desk !== String(game.beaconVisible)) data.desk = String(game.beaconVisible)
      if (data.deskMode !== game.deskViewMode) data.deskMode = game.deskViewMode
      if (data.mission !== game.missions.currentSpec.id) data.mission = game.missions.currentSpec.id
      if (data.stars !== String(sum.totalStars)) data.stars = String(sum.totalStars)
      if (data.cathedral !== String(!!ride?.active)) data.cathedral = String(!!ride?.active)
      if (data.phase !== game.lightPhase) data.phase = game.lightPhase
      if (data.seated !== String(game.seatedMode)) data.seated = String(game.seatedMode)
      if (data.dodge !== String(game.motion.hasDodgeCrit)) data.dodge = String(game.motion.hasDodgeCrit)
      if (data.tide !== String(game.tide.isWarning)) data.tide = String(game.tide.isWarning)
      if (data.sonar !== String(game.mine.sonarActive)) data.sonar = String(game.mine.sonarActive)
      if (data.tug !== String(game.mine.grapple.tugHooked)) data.tug = String(game.mine.grapple.tugHooked)
      if (data.unbox !== game.unbox.phase) data.unbox = game.unbox.phase
      if (data.thief !== game.swarm.thief.state) data.thief = game.swarm.thief.state
      if (data.companion !== game.companion.state) data.companion = game.companion.state
      if (data.secret !== (game.mine.secretBroken ? 'broken' : 'intact'))
        data.secret = game.mine.secretBroken ? 'broken' : 'intact'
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
    setText(this.result, sample.withinBudget ? '预算内' : '超预算')
  }
}

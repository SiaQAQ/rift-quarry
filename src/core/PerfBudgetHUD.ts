import * as T from 'three'
import { PERF_BUDGETS as limits, type PerfBudgetSnapshot } from '../types/contracts'
import type { QuarryPlay } from '../gameplay/QuarryPlay'

function setText(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value
}

export function withinBudget(calls: number, triangles: number, active: number) {
  return (
    calls <= limits.MR_MAX_DRAW_CALLS &&
    triangles <= limits.MR_MAX_TRIANGLES &&
    active <= limits.MAX_ACTIVE_CAVE_PORTALS
  )
}

export class PerfBudgetHUD {
  private game?: QuarryPlay
  private fps = 0
  private frames = 0
  private start = performance.now()
  private active = 0
  private calls = 0
  private triangles = 0
  private panel = document.querySelector<HTMLElement>('#perf')!
  private numbers = this.panel.querySelectorAll('b')
  private result = this.panel.querySelector('strong')!
  private ui = document.querySelector<HTMLElement>('#journey')!
  private chapter = document.querySelector('#act')!
  private count = document.querySelector('#count')!
  private level = document.querySelector('#level')!
  private guide = document.querySelector('#guide')!
  private formatter = new Intl.NumberFormat('en-US')
  private ctx = document.createElement('canvas').getContext('2d')!
  private map = new T.CanvasTexture(this.ctx.canvas)
  readonly xrPanel = new T.Mesh(
    new T.PlaneGeometry(0.59, 0.188),
    new T.MeshBasicMaterial({ map: this.map, transparent: true, depthTest: false, depthWrite: false }),
  )
  constructor() {
    this.ctx.canvas.width = 512
    this.ctx.canvas.height = 163
    this.map.colorSpace = T.SRGBColorSpace
    this.map.generateMipmaps = false
    this.map.minFilter = T.LinearFilter
    this.xrPanel.renderOrder = 3

    this.xrPanel.visible = false
    window.setInterval(() => this.publish(), 500)
    window.setInterval(() => this.display(), 100)
  }
  attach(game: QuarryPlay) {
    this.game = game
    this.display()
  }
  record(renderer: T.WebGLRenderer, active: number) {
    this.frames++
    this.calls = renderer.info.render.calls
    this.triangles = renderer.info.render.triangles
    this.active = active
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
    const ok = withinBudget(this.calls, this.triangles, this.active)
    const game = this.game,
      state = game?.engine.getState()
    g.clearRect(0, 0, 512, 163)
    g.fillStyle = 'rgba(24,49,59,.84)'
    g.beginPath()
    g.roundRect(0, 0, 512, 163, 13)
    g.fill()
    g.font = '21px sans-serif'
    g.fillStyle = ok ? '#9ae6c6' : '#ffb985'
    g.fillText(
      this.fps +
        ' FPS   ' +
        this.calls +
        ' DrawCalls   ' +
        this.triangles +
        ' Triangles    ' +
        (ok ? '预算内' : '超预算'),
      15,
      27,
      482,
    )
    g.fillStyle = '#ffdf98'
    g.fillText(
      '第 ' +
        state?.currentAct +
        ' 幕     宝石 ' +
        game?.inventory +
        '     工具 ' +
        state?.grappleTier +
        ' 级    ' +
        (game?.location ?? '手动探索'),
      15,
      57,
      482,
    )
    g.fillStyle = '#fff9e6'
    g.fillText(game?.guide(true) ?? '', 15, 88, 482)
    g.font = '18px sans-serif'
    g.fillStyle = '#cedfe0'
    g.fillText(
      state?.hammerTier === 2
        ? '右握画圈  ·  右扳机蓄力挥锤、快甩或点徽记'
        : '右握画圈   ·   右扳机挥锤、快甩或点徽记',
      15,
      120,
      482,
    )
    g.fillText('左扳机吸宝或射击   ·   左握赏玩   ·   X 换景', 15, 148, 482)
    this.map.needsUpdate = true
  }
  private display() {
    const game = this.game
    if (game) {
      const state = game.engine.getState()
      setText(this.chapter, '第' + '一二三四'[state.currentAct - 1] + '幕')
      setText(this.count, '宝石 ' + String(game.inventory).padStart(2, '0'))
      setText(this.level, state.grappleTier === 1 ? '工具 Ⅰ' : '工具 Ⅱ')
      const tool = document.querySelector('#strikeVerb')
      if (tool) setText(tool, state.hammerTier === 2 ? '长按蓄力' : '敲矿')
      setText(this.guide, game.guide(false, document.body.dataset.view) + (game.saved ? '' : ' · 仅本局保存'))
      const data = this.ui.dataset
      if (data.pull !== String(game.pullCount)) data.pull = String(game.pullCount)
      if (data.drops !== String(game.available)) data.drops = String(game.available)
      if (data.inspection !== String(game.inspecting)) data.inspection = String(game.inspecting)
      if (data.desk !== String(game.beaconVisible)) data.desk = String(game.beaconVisible)
    }
    if (!this.fps) return
    const sample: PerfBudgetSnapshot = {
      fps: this.fps,
      drawCalls: this.calls,
      triangles: this.triangles,
      activePortals: this.active,
      withinBudget: withinBudget(this.calls, this.triangles, this.active),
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

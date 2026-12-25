import * as T from 'three'
import { FreehandCircleRecognizer } from './FreehandCircleRecognizer'
import type { CircleGestureResult, IPortalRenderer, Vec3Tuple } from '../types/contracts'
import type { Theme } from '../shaders/HandcraftedCelRockShader'
import type { QuarryPlay } from '../gameplay/QuarryPlay'

export const MIN_CAVE_RADIUS = 0.98
export const MAX_CAVE_RADIUS = 1.52

export class Stroke {
  readonly guide = new T.Group()
  readonly guideMaterial = new T.PointsMaterial({
    size: 0.022,
    color: 0xffcc6e,
    transparent: true,
    opacity: 0.95,
  })
  readonly cursor = new T.Mesh(
    new T.SphereGeometry(0.015, 10, 7),
    new T.MeshBasicMaterial({ color: 0xffe6a3 }),
  )
  private data = new T.BufferAttribute(new Float32Array(1024 * 3), 3).setUsage(T.DynamicDrawUsage)
  private trail = new T.Points(
    new T.BufferGeometry(),
    new T.PointsMaterial({ color: 0xffde90, size: 0.03, transparent: true, opacity: 0.96 }),
  )
  private fit = new FreehandCircleRecognizer()
  private point: [number, number, number] = [0, 0, 0]
  private index = 0
  private sequence = 0
  private fade = 0
  active = false
  theme: Theme = 'sunlit_canyon'
  constructor(
    scene: T.Scene,
    private portals: IPortalRenderer,
    private onChange: () => void,
    private game?: QuarryPlay,
  ) {
    const dots = new T.BufferGeometry()
    const pos: number[] = []
    for (let i = 0; i < 96; i++) {
      const a = (Math.PI * 2 * i) / 96
      if (i % 4 !== 3) pos.push(Math.cos(a), Math.sin(a), 0)
    }
    dots.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    this.guide.add(new T.Points(dots, this.guideMaterial))
    this.guide.position.set(0, 1.45, 0.02)
    this.guide.scale.setScalar(0.84)
    this.trail.geometry.setAttribute('position', this.data)
    this.trail.geometry.setDrawRange(0, 0)
    this.trail.frustumCulled = false
    this.trail.renderOrder = this.cursor.renderOrder = 3
    this.cursor.visible = false
    scene.add(this.guide, this.trail, this.cursor)
  }
  setGuideTint(hex: number) {
    this.guideMaterial.color.setHex(hex)
  }
  begin(p: T.Vector3) {
    this.active = true
    this.index = 0
    this.fade = 1
    this.fit.beginStroke(p.toArray(this.point))
    this.add(p)
  }
  add(p: T.Vector3) {
    if (!this.active) return
    this.fit.appendPoint(p.toArray(this.point))
    const slot = this.index++ % 1024
    this.data.setXYZ(slot, p.x, p.y, p.z)
    this.trail.geometry.setDrawRange(0, Math.min(this.index, 1024))
    this.data.needsUpdate = true
  }
  finish(
    viewer: T.Vector3,
    snap?: (r: CircleGestureResult) => CircleGestureResult,
    fallback?: CircleGestureResult,
  ) {
    if (!this.active) return
    const eye: Vec3Tuple = viewer.toArray(this.point)
    const primary = this.fit.finishStroke(viewer.y, eye)
    const result = primary.accepted ? primary : fallback?.accepted ? fallback : primary
    this.active = false
    if (!result.accepted) {
      this.game?.message(
        result.reason === 'too_small'
          ? '圈画得偏小 · 稍微画大一点就能撕开裂隙'
          : '绕成大致一圈即可打开裂隙（不必画得很圆）',
        2.6,
      )
      return
    }
    const hit = snap && primary.accepted ? snap(result) : result
    // If the 3D hand fallback was used for a cave opening, project it slightly
    // forward so a huge rift never pops open right against the player's face.
    let center: Vec3Tuple = hit.center
    const locked = !!this.game && !this.game.engine.canOpenSurface(hit.surfaceKind)
    const surface = locked ? 'wall' : hit.surfaceKind
    if (!primary.accepted && surface !== 'desk') {
      const c = new T.Vector3(...hit.center)
      const n = new T.Vector3(...hit.normal).normalize()
      const dist = viewer.distanceTo(c)
      if (dist < 1.35) {
        c.addScaledVector(n, -(1.45 - dist))
        if (surface === 'floor') c.y = Math.min(c.y, 0.08)
        else if (surface === 'ceiling') c.y = Math.max(c.y, viewer.y + 0.95)
        center = c.toArray()
      }
    }
    // Generously size cave rifts so players enjoy a wide, immersive window.
    const radius =
      surface === 'desk'
        ? T.MathUtils.clamp(Math.max(0.32, hit.radius), 0.32, 0.48)
        : T.MathUtils.clamp(Math.max(MIN_CAVE_RADIUS, hit.radius * 1.42), MIN_CAVE_RADIUS, MAX_CAVE_RADIUS)
    this.portals.openPortal({
      id: 'rift-' + ++this.sequence,
      biome: surface === 'floor' ? 'misty_shaft' : surface === 'ceiling' ? 'starlight_dome' : this.theme,
      center,
      normal: hit.normal,
      surfaceKind: surface,
      radius,
      openProgress: 0,
      isGrandStarGate: false,
    })
    this.fade = 0
    if (surface !== 'desk') this.guide.visible = false
    this.game?.opened(surface, viewer)
    if (locked) this.game?.allow(hit.surfaceKind)
    this.onChange()
  }
  cancel() {
    this.active = false
    this.fit.reset()
    this.fade = 0
    this.cursor.visible = false
  }
  toggle() {
    const currentDay = this.game?.lightPhase ? this.game.lightPhase === 'day' : this.theme === 'sunlit_canyon'
    this.theme = currentDay ? 'twilight_mine' : 'sunlit_canyon'
    this.portals.setActiveBiome(this.theme)
    this.game?.change(this.theme)
    queueMicrotask(this.onChange)
  }
  update(dt: number) {
    this.guide.rotation.z += dt * 0.24
    if (!this.active) this.fade = Math.max(0, this.fade - dt * 1.95)
    this.trail.visible = this.fade > 0
    this.trail.material.opacity = this.fade
  }
}

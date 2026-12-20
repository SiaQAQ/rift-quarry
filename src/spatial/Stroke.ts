import * as T from 'three'
import { FreehandCircleRecognizer } from './FreehandCircleRecognizer'
import type { CircleGestureResult, IPortalRenderer, Vec3Tuple } from '../types/contracts'
import type { Theme } from '../shaders/HandcraftedCelRockShader'
import type { QuarryPlay } from '../gameplay/QuarryPlay'

export class Stroke {
  readonly guide = new T.Group()
  readonly cursor = new T.Mesh(
    new T.SphereGeometry(0.012, 10, 7),
    new T.MeshBasicMaterial({ color: 0xffe6a3 }),
  )
  private data = new T.BufferAttribute(new Float32Array(1024 * 3), 3).setUsage(T.DynamicDrawUsage)
  private trail = new T.Points(
    new T.BufferGeometry(),
    new T.PointsMaterial({ color: 0xffde90, size: 0.026, transparent: true, opacity: 0.94 }),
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
    this.guide.add(
      new T.Points(
        dots,
        new T.PointsMaterial({ size: 0.018, color: 0xffcc6e, transparent: true, opacity: 0.93 }),
      ),
    )
    this.guide.position.set(0, 1.45, 0.02)
    this.guide.scale.setScalar(0.78)
    this.trail.geometry.setAttribute('position', this.data)
    this.trail.geometry.setDrawRange(0, 0)
    this.trail.frustumCulled = false
    this.trail.renderOrder = this.cursor.renderOrder = 3
    this.cursor.visible = false
    scene.add(this.guide, this.trail, this.cursor)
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
    this.data.setXYZ(this.index++ % 1024, p.x, p.y, p.z)
    this.trail.geometry.setDrawRange(0, Math.min(this.index, 1024))
    this.data.needsUpdate = true
  }
  finish(viewer: T.Vector3, snap?: (r: CircleGestureResult) => CircleGestureResult) {
    if (!this.active) return
    const eye: Vec3Tuple = viewer.toArray(this.point)
    const result = this.fit.finishStroke(viewer.y, eye)
    this.active = false
    if (!result.accepted) return
    const hit = snap ? snap(result) : result
    if (this.game && !this.game.allow(hit.surfaceKind)) return
    this.portals.openPortal({
      id: 'rift-' + ++this.sequence,
      biome: this.theme,
      center: hit.center,
      normal: hit.normal,
      surfaceKind: hit.surfaceKind,
      radius: hit.radius,
      openProgress: 0,
      isGrandStarGate: false,
    })
    this.fade = 0
    if (hit.surfaceKind !== 'desk') this.guide.visible = false
    this.game?.opened(hit.surfaceKind, viewer)
    this.onChange()
  }
  cancel() {
    this.active = false
    this.fit.reset()
    this.fade = 0
    this.cursor.visible = false
  }
  toggle() {
    this.theme = this.theme === 'sunlit_canyon' ? 'twilight_mine' : 'sunlit_canyon'
    this.portals.setActiveBiome(this.theme)
    this.game?.change(this.theme)
    queueMicrotask(this.onChange)
  }
  update(dt: number) {
    this.guide.rotation.z += dt * 0.11
    if (!this.active) this.fade = Math.max(0, this.fade - dt * 1.95)
    this.trail.visible = this.fade > 0
    this.trail.material.opacity = this.fade
  }
}

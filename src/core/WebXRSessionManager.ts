import * as T from 'three'
import { hands } from '../assets/Equipment'
import type { CircleGestureResult, XRSessionModeState, IPortalRenderer } from '../types/contracts'
import { WorldHintAnchor } from './WorldHintAnchor'
import { FreehandCircleRecognizer } from '../spatial/FreehandCircleRecognizer'
import { Stroke } from '../spatial/Stroke'
import { DesktopSimulator } from '../sim/DesktopSimulator'
import { PerfBudgetHUD } from './PerfBudgetHUD'
import type { QuarryPlay } from '../gameplay/QuarryPlay'

const up = new T.Vector3(0, 1, 0)
const forward = new T.Vector3(0, 0, -1)

export class WebXRSessionManager {
  mode: XRSessionModeState = 'desktop_sim'
  readonly camera = new T.PerspectiveCamera(65, 1, 0.025, 60)
  private left = hands('left')
  private right = hands('right')
  private viewer = new T.Vector3()
  private ray = new T.Ray()
  private plane = new T.Plane()
  private target = new T.Vector3()
  private q = new T.Quaternion()
  private candidate: T.Plane | null = null
  private nextPulse = 0
  private leftRay = new T.Ray()
  private rightRay = new T.Ray()
  private trigger = false
  private leftGrip = false
  private pull = false
  private xDown = false
  private badgeSource: XRInputSource | null = null
  private source: XRInputSource | null = null
  private placeGuide = false
  private tag: WorldHintAnchor
  private reach = 1.55
  private free = new FreehandCircleRecognizer()
  private direct = new T.Vector3()
  private sample: [number, number, number] = [0, 0, 0]
  private eyeSample: [number, number, number] = [0, 0, 0]
  private indexAxis = new T.Vector3(0, 1, 0)

  constructor(
    private renderer: T.WebGLRenderer,
    scene: T.Scene,
    private sim: DesktopSimulator,
    private stroke: Stroke,
    private portals: IPortalRenderer,
    private hud: PerfBudgetHUD,
    private game?: QuarryPlay,
  ) {
    renderer.xr.enabled = true
    renderer.xr.setReferenceSpaceType('local-floor')
    scene.add(this.camera, this.left.root, this.right.root)
    scene.add(hud.xrPanel)
    this.tag = new WorldHintAnchor(hud.xrPanel)
    this.left.root.visible = this.right.root.visible = false
    this.left.root.scale.setScalar(0.87)
    this.right.root.scale.setScalar(0.87)
    renderer.xr.addEventListener('sessionend', () => this.exit())
  }
  async start() {
    const button = document.querySelector<HTMLButtonElement>('#enter')!
    button.disabled = true
    let session: XRSession | undefined
    try {
      if (!navigator.xr) throw Error()
      session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['local-floor'],
        optionalFeatures: ['plane-detection'],
      })
      session.addEventListener('selectstart', this.begin)
      session.addEventListener('selectend', this.finish)
      session.addEventListener('squeezestart', this.squeeze)
      session.addEventListener('squeezeend', this.releaseGrip)
      await this.renderer.xr.setSession(session)
      this.mode = 'mr_passthrough'
      this.sim.show(false)
      this.reset()
      this.hud.xrPanel.visible = true
      this.placeGuide = true
      this.stroke.guide.position.set(0, 1.43, -1.85)
      this.stroke.guide.scale.setScalar(0.55)
      this.renderer.setClearAlpha(0)
    } catch {
      await session?.end().catch(() => {})
      if (this.mode === 'mr_passthrough') this.exit()
      else this.sim.show(true)
      button.textContent = '进入 MR'
      const note = document.querySelector<HTMLElement>('#notice')!
      note.textContent = '正在使用桌面模拟器。使用支持透视的头显并允许空间权限后可重试。'
      setTimeout(() => (note.textContent = ''), 5600)
    } finally {
      button.disabled = false
    }
  }
  private reset() {
    this.stroke.cancel()
    this.tag.reset()
    this.free.reset()
    this.source = null
    this.badgeSource = null
    this.leftGrip = this.trigger = this.pull = this.xDown = false
    this.game?.feedback.setController('left', null)
    this.game?.feedback.setController('right', null)
    this.game?.resetRoom()
    const old = this.portals.getActiveCavePortal()
    if (old) this.portals.closePortal(old.surfaceKind)
    this.portals.closePortal('desk')
    this.stroke.guide.visible = true
    document.body.classList.remove('opened')
  }
  private exit() {
    this.mode = 'desktop_sim'
    this.sim.show(true)
    this.reset()
    this.stroke.guide.position.set(0, 1.45, 0.02)
    this.stroke.guide.quaternion.identity()
    this.stroke.guide.scale.setScalar(0.78)
    this.hud.xrPanel.visible = this.left.root.visible = this.right.root.visible = false
  }

  private aim(frame: XRFrame, source: XRInputSource, space: XRReferenceSpace) {
    const pose = frame.getPose(source.targetRaySpace, space)
    if (!pose) return false
    this.ray.origin.copy(pose.transform.position)
    this.q.copy(pose.transform.orientation)
    this.ray.direction.copy(forward).applyQuaternion(this.q)
    return true
  }
  // Prefer the nearest real surface under the ray. Ignore intersections outside
  // the measured polygon and freeze the projection plane for the entire stroke.
  private findPlane(frame: XRFrame, space: XRReferenceSpace) {
    this.candidate = null
    try {
      const planes = frame.detectedPlanes
      if (!planes) return
      let nearest = 4.5
      const matrix = new T.Matrix4(),
        localRay = new T.Ray(),
        localHit = new T.Vector3()
      const flat = new T.Plane(up, 0)
      for (const detected of planes) {
        const pose = frame.getPose(detected.planeSpace, space)
        if (!pose) continue
        matrix.fromArray(pose.transform.inverse.matrix)
        localRay.copy(this.ray).applyMatrix4(matrix)
        if (!localRay.intersectPlane(flat, localHit)) continue
        const range = localHit.distanceTo(localRay.origin)
        if (range < 0.38 || range >= nearest || Math.abs(localRay.direction.y) < 0.29) continue
        let inside = false
        const poly = detected.polygon
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const a = poly[i]!,
            b = poly[j]!
          if (
            a.z > localHit.z !== b.z > localHit.z &&
            localHit.x < ((b.x - a.x) * (localHit.z - a.z)) / (b.z - a.z) + a.x
          )
            inside = !inside
        }
        if (!inside) continue
        const plane = flat.clone().applyMatrix4(matrix.invert())
        if (plane.distanceToPoint(this.viewer) < 0) plane.negate()
        this.candidate = plane
        nearest = range
      }
    } catch {
      this.candidate = null
    }
  }
  private project() {
    // Without a measured surface, the brush follows a 3D point in front of
    // the controller. No horizontal or vertical normal is imposed on the fit.
    if (!this.candidate) this.ray.at(this.reach, this.target)
    else if (
      !this.ray.intersectPlane(this.plane, this.target) ||
      this.target.distanceToSquared(this.viewer) > 36
    )
      this.ray.at(this.reach, this.target)
    this.stroke.cursor.position.copy(this.target)
    return true
  }
  private begin = (event: XRInputSourceEvent) => {
    const source = event.inputSource,
      frame = event.frame,
      space = this.renderer.xr.getReferenceSpace()
    if (source.handedness === 'left') {
      this.pull = true
      return
    }
    if (source.handedness !== 'right' || this.source || !space || !this.aim(frame, source, space)) return
    if (this.game?.portals.beacon.hitsBadge(this.ray)) {
      this.badgeSource = source
      return
    }
    this.trigger = true
  }
  private squeeze = (event: XRInputSourceEvent) => {
    const source = event.inputSource,
      frame = event.frame,
      space = this.renderer.xr.getReferenceSpace()
    if (source.handedness === 'left') {
      this.leftGrip = true
      return
    }
    if (source.handedness !== 'right' || !space || !this.aim(frame, source, space)) return
    this.badgeSource = null
    this.trigger = false
    this.viewer.copy(this.camera.position)
    this.findPlane(frame, space)
    if (this.candidate) this.plane.copy(this.candidate)
    const dip = -this.ray.direction.y
    const desk = !this.candidate && dip > 0.49 && dip < 0.7 && this.game?.engine.canOpenSurface('desk')
    this.reach = desk ? T.MathUtils.clamp((this.ray.origin.y - 0.8) / dip, 0.52, 0.96) : 1.55
    // Track a second stroke at the physical brush for large arm circles.
    // Tiny wrist-only sweeps use the distant projected stroke above.
    this.free.beginStroke(this.ray.at(0.065, this.direct).toArray(this.sample))
    if (this.project()) {
      this.source = source
      this.stroke.begin(this.target, this.direct)
      this.stroke.cursor.visible = true
    }
  }
  private normalForSnap = new T.Vector3()
  private snap = (result: CircleGestureResult): CircleGestureResult => {
    const real = this.candidate,
      center = new T.Vector3(...result.center)
    if (
      !real ||
      Math.abs(real.distanceToPoint(center)) > 0.095 ||
      real.normal.dot(this.normalForSnap.fromArray(result.normal)) < 0.994
    )
      return result
    real.projectPoint(center, center)
    return { ...result, center: center.toArray(), normal: real.normal.toArray(), snappedToPlane: true }
  }
  private finish = (e: XRInputSourceEvent) => {
    if (e.inputSource.handedness === 'left') {
      this.pull = false
      return
    }
    if (e.inputSource.handedness !== 'right') return
    this.trigger = false
    if (e.inputSource === this.badgeSource) {
      this.badgeSource = null
      const space = this.renderer.xr.getReferenceSpace()
      if (space && this.aim(e.frame, e.inputSource, space) && this.game?.portals.beacon.hitsBadge(this.ray))
        this.stroke.toggle()
      return
    }
  }
  private releaseGrip = (e: XRInputSourceEvent) => {
    if (e.inputSource.handedness === 'left') {
      this.leftGrip = false
      return
    }
    if (e.inputSource !== this.source) return
    this.source = null
    const physical = this.free.finishStroke(
      this.camera.position.y,
      this.camera.position.toArray(this.eyeSample),
    )
    this.stroke.finish(this.camera.position, this.snap, physical)
    this.stroke.cursor.visible = false
  }
  update(frame: XRFrame, dt: number, t: number) {
    const space = this.renderer.xr.getReferenceSpace()
    if (!space) return
    if (this.placeGuide && this.camera.position.y > 0.1) {
      this.placeGuide = false
      this.target.copy(forward).applyQuaternion(this.camera.quaternion)
      this.target.y = 0
      this.stroke.guide.position.copy(this.camera.position).addScaledVector(this.target.normalize(), 1.85)
      this.stroke.guide.position.y -= 0.12
      this.stroke.guide.lookAt(this.camera.position)
    }
    if (this.camera.position.y > 0.1) this.tag.update(this.camera.position, this.camera.quaternion, dt)
    const inputs = frame.session.inputSources
    this.left.root.visible = this.right.root.visible = false
    let tracked = false,
      leftTracked = false
    let grab = false,
      swing = false,
      reel = false
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i]!
      if (input.handedness === 'none') continue
      const hand = input.handedness === 'left' ? this.left : this.right
      const pose = frame.getPose(input.gripSpace ?? input.targetRaySpace, space)
      if (!pose) continue
      this.game?.feedback.setController(input.handedness, input.gamepad ?? null)
      const buttons = input.gamepad?.buttons
      hand.root.visible = true
      hand.root.position.copy(pose.transform.position)
      hand.root.quaternion.copy(pose.transform.orientation)
      if (hand === this.left) hand.root.rotateX(-1.35)
      if (hand === this.left) {
        const x = buttons?.[4]?.pressed ?? false
        if (x && !this.xDown) this.stroke.toggle()
        this.xDown = x
        grab = this.leftGrip || !!buttons?.[1]?.pressed
        reel = this.pull || !!buttons?.[0]?.pressed
        if (this.aim(frame, input, space)) {
          leftTracked = true
          this.leftRay.copy(this.ray)
        }
      } else {
        const drawing = this.source === input
        swing = !drawing && !this.badgeSource && (this.trigger || !!buttons?.[0]?.pressed)
        const morph = hand.mitt.morphTargetInfluences!
        morph[1] = T.MathUtils.damp(morph[1]!, drawing ? 1 : 0, 16, dt)
        hand.tool.visible = morph[1]! < 0.45
        if (this.aim(frame, input, space)) {
          tracked = true
          // The tip, grip and pointer all use the same forward ray.
          hand.root.quaternion.copy(this.q)
          hand.mitt.quaternion.setFromAxisAngle(this.indexAxis, -Math.PI * 0.5 * morph[1]!)
          this.rightRay.copy(this.ray)
          if (drawing && this.project()) {
            this.free.appendPoint(this.ray.at(0.065, this.direct).toArray(this.sample))
            this.stroke.add(this.target, this.direct)
            if (t > this.nextPulse) {
              this.game?.feedback.pulseDrawStroke('right')
              this.nextPulse = t + 0.12
            }
          } else if (!drawing) {
            this.stroke.cursor.visible = true
            this.ray.at(1.55, this.stroke.cursor.position)
          }
        }
      }
    }
    if (!tracked) {
      this.source = null
      this.badgeSource = null
      this.trigger = false
      this.free.reset()
      this.game?.feedback.setController('right', null)
      this.stroke.cancel()
    }
    if (!leftTracked) {
      this.leftGrip = this.pull = this.xDown = false
      this.game?.feedback.setController('left', null)
    }
    this.game?.update(
      dt,
      t,
      this.left,
      this.right,
      leftTracked ? this.leftRay : null,
      tracked && !this.source ? this.rightRay : null,
      reel,
      grab,
      swing,
      undefined,
      this.camera,
    )
    if (tracked && !this.source && this.game && (this.game.mine.right >= 0 || swing))
      this.stroke.cursor.visible = false
  }
}

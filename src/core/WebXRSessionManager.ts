import * as T from 'three'
import { hands } from '../assets/Equipment'
import type { XRSessionModeState, IPortalRenderer } from '../types/contracts'
import type { VirtualBodyInput } from '../types/contracts-v2'
import { WorldHintAnchor } from './WorldHintAnchor'
import { FreehandCircleRecognizer } from '../spatial/FreehandCircleRecognizer'
import { Stroke } from '../spatial/Stroke'
import { DesktopSimulator } from '../sim/DesktopSimulator'
import { PerfBudgetHUD } from './PerfBudgetHUD'
import type { QuarryPlay } from '../gameplay/QuarryPlay'
import type { MinecartAdventure } from '../gameplay/MinecartAdventure'

const up = new T.Vector3(0, 1, 0)
const forward = new T.Vector3(0, 0, -1)

export class WebXRSessionManager {
  mode: XRSessionModeState = 'desktop_sim'
  readonly playerRig = new T.Group()
  readonly camera = new T.PerspectiveCamera(65, 1, 0.025, 95)
  private left = hands('left')
  private right = hands('right')
  private viewer = new T.Vector3()
  private ray = new T.Ray()
  private plane = new T.Plane()
  private target = new T.Vector3()
  private guideDir = new T.Vector3()
  private q = new T.Quaternion()
  private nextPulse = 0
  private leftRay = new T.Ray()
  private rightRay = new T.Ray()
  private trigger = false
  private leftGrip = false
  private pull = false
  private xDown = false
  private yDown = false
  private yHold = 0
  private yLongFired = false
  private badgeSource: XRInputSource | null = null
  private gateSource: XRInputSource | null = null
  private source: XRInputSource | null = null
  private guideKey = ''
  private tag: WorldHintAnchor
  private reach = 1.65
  private free = new FreehandCircleRecognizer()
  private direct = new T.Vector3()
  private sample: [number, number, number] = [0, 0, 0]
  private eyeSample: [number, number, number] = [0, 0, 0]
  private indexAxis = new T.Vector3(0, 1, 0)
  private worldPos = new T.Vector3()
  private worldQuat = new T.Quaternion()
  private normalForSnap = new T.Vector3()
  private virtualBody: VirtualBodyInput = { duck: false, hop: false, lean: 0, peek: false }

  constructor(
    private renderer: T.WebGLRenderer,
    scene: T.Scene,
    private sim: DesktopSimulator,
    private stroke: Stroke,
    private portals: IPortalRenderer,
    private hud: PerfBudgetHUD,
    private game?: QuarryPlay,
    private minecart?: MinecartAdventure,
  ) {
    renderer.xr.enabled = true
    renderer.xr.setReferenceSpaceType('local-floor')
    this.playerRig.add(this.camera, this.left.root, this.right.root, hud.xrPanel)
    scene.add(this.playerRig)
    this.tag = new WorldHintAnchor(hud.xrPanel)
    this.left.root.visible = this.right.root.visible = false
    this.left.root.scale.setScalar(0.87)
    this.right.root.scale.setScalar(0.87)
    renderer.xr.addEventListener('sessionend', () => this.exit())
  }
  setCathedralMode(inCathedral: boolean) {
    if (this.mode !== 'mr_passthrough' && this.mode !== 'vr_cathedral') return
    this.mode = inCathedral ? 'vr_cathedral' : 'mr_passthrough'
    this.renderer.setClearAlpha(inCathedral ? 1 : 0)
    this.game?.setCathedralActive(inCathedral)
    if (inCathedral) {
      this.stroke.cancel()
      this.stroke.guide.visible = false
      this.source = this.badgeSource = this.gateSource = null
    } else {
      this.playerRig.position.setScalar(0)
      this.playerRig.quaternion.identity()
      this.guideKey = ''
      // Present the upgraded 6-Gem Permanent Exhibition Stand right in front of the player!
      if (this.game && !this.game.beaconVisible && this.game.engine.getState().minecartCompleted) {
        this.game.toggleDesk(this.camera.position, false)
      }
    }
  }
  async start() {
    const button = document.querySelector<HTMLButtonElement>('#enter')!
    button.disabled = true
    let session: XRSession | undefined
    try {
      if (!navigator.xr) throw Error()
      session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['local-floor'],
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
      this.guideKey = ''
      this.stroke.guide.position.set(0, 1.43, -1.75)
      this.stroke.guide.scale.setScalar(0.68)
      this.renderer.setClearAlpha(0)
    } catch {
      await session?.end().catch(() => {})
      if (this.mode === 'mr_passthrough' || this.mode === 'vr_cathedral') this.exit()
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
    this.minecart?.abort()
    this.playerRig.position.setScalar(0)
    this.playerRig.quaternion.identity()
    this.stroke.cancel()
    this.tag.reset()
    this.free.reset()
    this.source = null
    this.badgeSource = null
    this.gateSource = null
    this.guideKey = ''
    this.leftGrip = this.trigger = this.pull = this.xDown = this.yDown = this.yLongFired = false
    this.yHold = 0
    this.virtualBody.duck = this.virtualBody.hop = this.virtualBody.peek = false
    this.virtualBody.lean = 0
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
    this.renderer.setClearAlpha(0)
    this.sim.show(true)
    this.reset()
    this.stroke.guide.position.set(0, 1.45, 0.02)
    this.stroke.guide.quaternion.identity()
    this.stroke.guide.scale.setScalar(0.84)
    this.hud.xrPanel.visible = this.left.root.visible = this.right.root.visible = false
  }

  private aim(frame: XRFrame, source: XRInputSource, space: XRReferenceSpace) {
    const pose = frame.getPose(source.targetRaySpace, space)
    if (!pose) return false
    this.ray.origin.copy(pose.transform.position)
    this.q.copy(pose.transform.orientation)
    this.ray.direction.copy(forward).applyQuaternion(this.q)
    if (this.mode === 'vr_cathedral') {
      this.playerRig.updateMatrixWorld(false)
      this.ray.origin.applyMatrix4(this.playerRig.matrixWorld)
      this.ray.direction.applyQuaternion(this.playerRig.quaternion).normalize()
    }
    return true
  }
  // Construct a clean open-air virtual drawing plane purely from controller aim
  // and headset height — never attaching to room furniture or detected meshes.
  private prepareAirPlane() {
    const dip = -this.ray.direction.y
    const eyeY = this.viewer.y > 0.2 ? this.viewer.y : 1.55
    if (dip >= 0.66) {
      this.plane.set(up, -0.04)
      this.reach = T.MathUtils.clamp((this.ray.origin.y - 0.04) / dip, 0.9, 2.3)
    } else if (dip <= -0.5) {
      const ceilingY = Math.max(2.35, eyeY + 0.95)
      this.plane.set(this.normalForSnap.set(0, -1, 0), ceilingY)
      this.reach = T.MathUtils.clamp((ceilingY - this.ray.origin.y) / -dip, 0.9, 2.4)
    } else if (
      dip >= 0.34 &&
      (this.game ? this.game.engine.canOpenSurface('desk') : dip >= 0.48)
    ) {
      const deskY = T.MathUtils.clamp(eyeY - 0.56, 0.72, 1.05)
      this.plane.set(up, -deskY)
      this.reach = T.MathUtils.clamp((this.ray.origin.y - deskY) / dip, 0.65, 1.25)
    } else {
      this.guideDir.copy(forward).applyQuaternion(this.camera.quaternion)
      this.guideDir.y = 0
      if (this.guideDir.lengthSq() < 0.001) this.guideDir.set(0, 0, -1)
      this.guideDir.normalize()
      this.normalForSnap.copy(this.guideDir).negate()
      this.reach = 1.85
      this.target.copy(this.viewer).addScaledVector(this.guideDir, this.reach)
      this.plane.setFromNormalAndCoplanarPoint(this.normalForSnap, this.target)
    }
  }
  private project() {
    if (
      !this.ray.intersectPlane(this.plane, this.target) ||
      this.target.distanceToSquared(this.viewer) > 25
    )
      this.ray.at(this.reach, this.target)
    this.stroke.cursor.position.copy(this.target)
    return true
  }
  private updateSpatialGuide() {
    if (this.mode === 'vr_cathedral' || this.stroke.active) {
      this.stroke.guide.visible = false
      return
    }
    if (this.camera.position.y <= 0.1) return
    const portal = this.portals.getActiveCavePortal()
    const next = this.game?.nextSpatialTarget() ?? 'wall'
    let want = ''
    if (!portal) want = 'wall'
    else if (next === 'desk' && !this.game?.beaconVisible) want = 'desk'
    else if (next === 'floor' && portal.surfaceKind !== 'floor') want = 'floor'
    else if (next === 'ceiling' && portal.surfaceKind !== 'ceiling') want = 'ceiling'
    if (!want) {
      this.stroke.guide.visible = false
      this.guideKey = ''
      return
    }
    this.stroke.guide.visible = true
    if (this.guideKey === want) return
    this.guideKey = want
    this.guideDir.copy(forward).applyQuaternion(this.camera.quaternion)
    this.guideDir.y = 0
    if (this.guideDir.lengthSq() < 0.001) this.guideDir.set(0, 0, -1)
    this.guideDir.normalize()
    const g = this.stroke.guide
    if (want === 'wall') {
      this.stroke.setGuideTint(0xffcc6e)
      g.position.copy(this.camera.position).addScaledVector(this.guideDir, 1.75)
      g.position.y -= 0.1
      g.scale.setScalar(0.72)
      g.lookAt(this.camera.position)
    } else if (want === 'desk') {
      this.stroke.setGuideTint(0x7ef0d6)
      g.position.copy(this.camera.position).addScaledVector(this.guideDir, 1.02)
      g.position.y = T.MathUtils.clamp(this.camera.position.y - 0.56, 0.72, 1.05)
      g.scale.setScalar(0.36)
      g.rotation.set(-Math.PI * 0.5, 0, 0)
    } else if (want === 'floor') {
      this.stroke.setGuideTint(0x76f2b4)
      g.position.copy(this.camera.position).addScaledVector(this.guideDir, 1.25)
      g.position.y = 0.05
      g.scale.setScalar(0.76)
      g.rotation.set(-Math.PI * 0.5, 0, 0)
    } else if (want === 'ceiling') {
      this.stroke.setGuideTint(0x90caff)
      g.position.copy(this.camera.position).addScaledVector(this.guideDir, 1.1)
      g.position.y = Math.max(2.35, this.camera.position.y + 0.95)
      g.scale.setScalar(0.82)
      g.rotation.set(Math.PI * 0.5, 0, 0)
    }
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
    if (this.mode === 'mr_passthrough') {
      if (
        this.game?.portals.beacon.hitsBadge(this.ray) ||
        this.game?.portals.privateGallery.hitsBadge(this.ray)
      ) {
        this.badgeSource = source
        return
      }
      if (this.game?.hitsStarGate(this.ray) && this.minecart && !this.minecart.active) {
        this.gateSource = source
        return
      }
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
    if (this.mode === 'vr_cathedral') return
    if (source.handedness !== 'right' || !space || !this.aim(frame, source, space)) return
    this.badgeSource = null
    this.gateSource = null
    this.trigger = false
    this.viewer.copy(this.camera.position)
    this.prepareAirPlane()
    this.free.beginStroke(this.ray.at(0.065, this.direct).toArray(this.sample))
    if (this.project()) {
      this.source = source
      this.stroke.begin(this.target)
      this.stroke.cursor.visible = true
    }
  }
  private finish = (e: XRInputSourceEvent) => {
    if (e.inputSource.handedness === 'left') {
      this.pull = false
      return
    }
    if (e.inputSource.handedness !== 'right') return
    this.trigger = false
    if (e.inputSource === this.gateSource) {
      this.gateSource = null
      const space = this.renderer.xr.getReferenceSpace()
      if (space && this.aim(e.frame, e.inputSource, space) && this.game?.hitsStarGate(this.ray))
        this.minecart?.start()
      return
    }
    if (e.inputSource === this.badgeSource) {
      this.badgeSource = null
      const space = this.renderer.xr.getReferenceSpace()
      if (
        space &&
        this.aim(e.frame, e.inputSource, space) &&
        (this.game?.portals.beacon.hitsBadge(this.ray) || this.game?.portals.privateGallery.hitsBadge(this.ray))
      )
        this.game.activateDeskBadge(() => this.stroke.toggle())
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
    const fallback = this.free.finishStroke(
      this.camera.position.y,
      this.camera.position.toArray(this.eyeSample),
    )
    this.stroke.finish(this.camera.position, undefined, fallback)
    this.stroke.cursor.visible = false
  }
  update(frame: XRFrame, dt: number, t: number) {
    const space = this.renderer.xr.getReferenceSpace()
    if (!space) return
    const inCathedral = !!this.minecart?.inCathedral
    if (inCathedral && this.minecart) {
      this.playerRig.position.copy(this.minecart.cartPosition)
      this.playerRig.quaternion.copy(this.minecart.cartQuaternion)
      this.playerRig.updateMatrixWorld(true)
    } else {
      // Keep MR passthrough rig strictly anchored to physical room coordinates even in Seated Mode
      // (BodyMotionDetector processes seated virtual Duck/Hop/Lean cleanly without inducing world-swim).
      this.playerRig.position.setScalar(0)
    }
    this.updateSpatialGuide()
    if (this.camera.position.y > 0.1) this.tag.update(this.camera.position, this.camera.quaternion, dt)
    const inputs = frame.session.inputSources
    this.left.root.visible = this.right.root.visible = false
    let tracked = false,
      leftTracked = false
    let grab = false,
      swing = false,
      reel = false
    this.virtualBody.duck = this.virtualBody.hop = this.virtualBody.peek = false
    this.virtualBody.lean = 0
    const seated = !!this.game?.seatedMode
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i]!
      if (input.handedness === 'none') continue
      const hand = input.handedness === 'left' ? this.left : this.right
      const pose = frame.getPose(input.gripSpace ?? input.targetRaySpace, space)
      if (!pose) continue
      this.game?.feedback.setController(input.handedness, input.gamepad ?? null)
      const buttons = input.gamepad?.buttons
      const axes = input.gamepad?.axes
      hand.root.visible = true
      hand.root.position.copy(pose.transform.position)
      hand.root.quaternion.copy(pose.transform.orientation)
      if (hand === this.left) hand.root.rotateX(-1.35)
      if (hand === this.left) {
        const x = buttons?.[4]?.pressed ?? false
        if (x && !this.xDown) {
          if (inCathedral) this.minecart?.toggleSpeed()
          else this.stroke.toggle()
        }
        this.xDown = x
        // Left Y short-press cycles VR Spatial Codex Card; long-press (>= 0.55s) toggles Comfort/Seated Mode!
        const yBtn = buttons?.[5]?.pressed ?? false
        if (!inCathedral) {
          if (yBtn) {
            if (!this.yDown) {
              this.yHold = 0
              this.yLongFired = false
            } else {
              this.yHold += dt
              if (this.yHold >= 0.55 && !this.yLongFired) {
                this.yLongFired = true
                this.game?.toggleSeatedMode()
              }
            }
          } else if (this.yDown && !this.yLongFired) {
            this.game?.cycleVrCodexPage()
          }
        }
        this.yDown = yBtn
        grab = this.leftGrip || !!buttons?.[1]?.pressed
        reel = this.pull || !!buttons?.[0]?.pressed || (buttons?.[0]?.value ?? 0) > 0.35
        if (this.aim(frame, input, space)) {
          leftTracked = true
          this.leftRay.copy(this.ray)
        }
      } else {
        const drawing = this.source === input
        if (seated && !drawing && !inCathedral) {
          // Quest 3S Seated Mode: Right B / stick down = Duck; Right A / stick up = Hop; stick X = Lean Dodge!
          const aBtn = buttons?.[4]?.pressed ?? false
          const bBtn = buttons?.[5]?.pressed ?? false
          const stickX = axes?.[2] ?? 0
          const stickY = axes?.[3] ?? 0
          this.virtualBody.duck = bBtn || stickY > 0.62
          this.virtualBody.hop = aBtn || stickY < -0.62
          this.virtualBody.lean = stickX < -0.58 ? -1 : stickX > 0.58 ? 1 : 0
        }
        const morph = hand.mitt.morphTargetInfluences!
        morph[1] = T.MathUtils.damp(morph[1]!, drawing ? 1 : 0, 16, dt)
        hand.tool.visible = morph[1]! < 0.45
        if (this.aim(frame, input, space)) {
          tracked = true
          hand.root.quaternion.copy(this.q)
          hand.mitt.quaternion.setFromAxisAngle(this.indexAxis, -Math.PI * 0.5 * morph[1]!)
          this.rightRay.copy(this.ray)
          if (drawing && this.project()) {
            this.free.appendPoint(this.ray.at(0.065, this.direct).toArray(this.sample))
            this.stroke.add(this.target)
            if (t > this.nextPulse) {
              this.game?.feedback.pulseDrawStroke('right')
              this.nextPulse = t + 0.12
            }
          } else if (!drawing && !inCathedral) {
            this.stroke.cursor.visible = true
            this.ray.at(1.65, this.stroke.cursor.position)
          }
        }
        const triggerAnalog =
          (buttons?.[0]?.value ?? 0) > 0.35 &&
          !this.game?.portals.beacon.hitsBadge(this.rightRay) &&
          !this.game?.portals.privateGallery.hitsBadge(this.rightRay) &&
          !this.game?.hitsStarGate(this.rightRay)
        swing =
          !drawing &&
          !this.badgeSource &&
          !this.gateSource &&
          (this.trigger || !!buttons?.[0]?.pressed || triggerAnalog)
      }
    }
    if (!tracked) {
      this.source = null
      this.badgeSource = null
      this.gateSource = null
      this.trigger = false
      this.free.reset()
      this.game?.feedback.setController('right', null)
      this.stroke.cancel()
    }
    if (!leftTracked) {
      this.leftGrip = this.pull = this.xDown = this.yDown = this.yLongFired = false
      this.yHold = 0
      this.game?.feedback.setController('left', null)
    }
    if (this.minecart?.active) {
      this.stroke.cursor.visible = false
      this.minecart.update(
        dt,
        t,
        this.left,
        this.right,
        leftTracked ? this.leftRay : null,
        tracked ? this.rightRay : null,
        reel,
        swing,
        true,
      )
      return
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
      0,
      this.virtualBody,
      false,
      grab && !!this.game?.mine.grapple.tugHooked,
    )
    if (
      tracked &&
      !this.source &&
      this.game &&
      (this.game.mine.right >= 0 || this.game.unbox.active || this.game.lantern.hovered || swing)
    )
      this.stroke.cursor.visible = false
    void this.worldPos
    void this.worldQuat
  }
}

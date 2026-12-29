import * as T from 'three'
import { hands } from '../assets/Equipment'
import { CHARGE_SECONDS } from '../gameplay/ResonanceMining'
import { classify } from '../spatial/FreehandCircleRecognizer'
import { Stroke } from '../spatial/Stroke'
import type { QuarryPlay } from '../gameplay/QuarryPlay'
import type { MinecartAdventure } from '../gameplay/MinecartAdventure'
import type { VirtualBodyInput } from '../types/contracts-v2'
import { room, writingTable } from './Room'

export class DesktopSimulator {
  readonly environment = room()
  private desk = writingTable()
  private keys = new Set<string>()
  private mouse = new T.Vector2()
  private ray = new T.Raycaster()
  private wall = new T.Plane(new T.Vector3(0, 0, 1), -0.012)
  private point = new T.Vector3()
  private eye = new T.Vector3(0, 1.45, 2.4)
  private left = hands('left')
  private right = hands('right')
  private pointer = -1
  private charging: string | null = null
  private charge = 0
  private mouseCharging = false
  private mouseCharge = 0
  private down = new T.Vector2()
  private travel = 0
  private badge = false
  private stageATap = false
  private tabletop = false
  private consoleHit = new T.Vector3()
  private rest = 0
  private floor = new T.Plane(new T.Vector3(0, 1, 0), -0.014)
  private ceiling = new T.Plane(new T.Vector3(0, -1, 0), 2.886)
  private workbench = new T.Plane(new T.Vector3(0, 1, 0), -0.835)
  private angle = 0
  private mode = 1
  private benchId: string | undefined
  private table = new T.Plane(new T.Vector3(0, 1, 0), -0.739)
  private pull = false
  private turn = 0
  private view = 0
  private dHold = -1
  private rightward = false
  private seatOffset = new T.Vector3()
  private lookQuat = new T.Quaternion()
  private lookEuler = new T.Euler(0, 0, 0, 'YXZ')
  private virtualBody: VirtualBodyInput = { duck: false, hop: false, lean: 0, peek: false }
  enabled = true
  modalOpen = false
  private chooseView!: (mode: number) => void
  onHotkey: ((action: 'missions' | 'codex' | 'workshop' | 'gallery' | 'close') => void) | null = null

  selectView(mode: 1 | 2 | 3 | 4) {
    this.chooseView?.(mode)
  }

  constructor(
    scene: T.Scene,
    private camera: T.PerspectiveCamera,
    private stroke: Stroke,
    canvas: HTMLCanvasElement,
    private game: QuarryPlay,
    private refresh: () => void,
    private minecart?: MinecartAdventure,
  ) {
    scene.add(this.environment, camera)
    this.environment.add(this.desk)
    camera.position.copy(this.eye)
    camera.add(this.left.root, this.right.root)
    const choose = (mode: number) => {
      if (this.minecart?.active) return
      this.cancel()
      this.mode = mode
      this.angle = mode === 2 ? -0.552 : mode === 3 ? -1.323 : mode === 4 ? 1.288 : 0
      this.eye.set(0, 1.45, 2.4)
      this.mouse.set(0, 0)
      for (const b of document.querySelectorAll<HTMLButtonElement>('#views button'))
        b.setAttribute('aria-pressed', String(b.value === String(mode)))
      if (mode === 1) game.returnWall()
      if (mode === 2) {
        const d = game.portals.getDeskBeacon()
        if (d) {
          this.eye.set(d.center[0], d.center[1] + 0.615, d.center[2] + 1.02)
          this.workbench.constant = -d.center[1]
        } else this.workbench.constant = -0.835
      }
      this.refresh()
    }
    this.chooseView = choose
    for (const b of document.querySelectorAll<HTMLButtonElement>('#views button'))
      b.onclick = () => choose(Number(b.value))
    const hitsDeskPlaque = (ray: T.Ray) =>
      game.portals.beacon.hitsBadge(ray) || game.portals.privateGallery.hitsBadge(ray)
    const aim = (e: PointerEvent) => {
      this.mouse.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)
      this.ray.setFromCamera(this.mouse, camera)
      if (this.minecart?.active) return true
      if (
        !this.ray.ray.intersectPlane(
          this.mode === 4
            ? this.ceiling
            : this.mode === 3
              ? this.floor
              : this.mode === 2
                ? this.workbench
                : this.tabletop
                  ? this.table
                  : this.wall,
          this.point,
        )
      )
        return false
      stroke.cursor.position.copy(this.point)
      stroke.cursor.visible = stroke.active
      return true
    }
    canvas.oncontextmenu = (e) => e.preventDefault()
    canvas.onpointerdown = (e) => {
      if (!this.enabled || this.modalOpen || this.pointer !== -1) return
      this.tabletop = false
      this.stageATap = false
      if (!aim(e)) return
      if (e.button === 2) {
        canvas.setPointerCapture(e.pointerId)
        this.pull = true
        return
      }
      if (e.button !== 0 || game.inspecting) return
      if (this.minecart?.active) {
        this.minecart.manualStrike(this.ray.ray)
        return
      }
      this.pointer = e.pointerId
      canvas.setPointerCapture(e.pointerId)
      this.down.set(e.clientX, e.clientY)
      this.travel = 0
      this.mouseCharge = 0
      this.badge = hitsDeskPlaque(this.ray.ray)
      if (this.badge) return
      // Direct living-room tactile targets (Geode / Dusty Relic / Physical Lantern / Companion) never start a circle stroke!
      if (
        game.unbox.active ||
        game.lantern.hitsRay(this.ray.ray) ||
        game.companion.hitsRay(this.ray.ray)
      ) {
        this.stageATap = true
        return
      }
      this.tabletop =
        this.mode === 1 &&
        game.engine.canOpenSurface('desk') &&
        !!this.ray.ray.intersectPlane(this.table, this.consoleHit) &&
        this.consoleHit.x > 1.3 &&
        this.consoleHit.x < 2.66 &&
        this.consoleHit.z > -0.15 &&
        this.consoleHit.z < 0.49
      aim(e)
      // Stationary left-hold charges armor-piercing boomerang throw when a cave portal is open;
      // dragging >= 8px seamlessly switches to freehand circle drawing!
      this.mouseCharging = !this.tabletop && !!game.portals.getActiveCavePortal() && !game.hitsStarGate(this.ray.ray)
      stroke.begin(this.point)
    }
    canvas.onpointermove = (e) => {
      if (!this.enabled || this.modalOpen) return
      if (game.inspecting) {
        this.turn += e.movementX * 0.017
        return
      }
      if (!aim(e)) return
      if (!this.minecart?.active && e.pointerId === this.pointer) {
        this.travel = Math.max(this.travel, Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y))
        if (this.travel >= 8) {
          this.mouseCharging = false
          this.mouseCharge = 0
        }
        if (!this.badge && !this.stageATap) stroke.add(this.point)
      }
    }
    canvas.onpointerup = (e) => {
      if (e.button === 2) {
        this.pull = false
        return
      }
      if (!this.enabled || e.pointerId !== this.pointer) return
      const valid = aim(e)
      const tap = valid && this.travel < 8 && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 8
      const charged = this.mouseCharge >= 1
      this.mouseCharging = false
      this.mouseCharge = 0
      if (this.badge) {
        if (tap && hitsDeskPlaque(this.ray.ray)) game.activateDeskBadge(() => stroke.toggle())
      } else if (this.stageATap) {
        if (tap) game.manual(this.ray.ray, false, true, false)
      } else if (tap && !this.tabletop) {
        stroke.cancel()
        if (game.hitsStarGate(this.ray.ray) && this.minecart?.start()) {
          /* launched cathedral ride */
        } else {
          // 100% boomerang throw: tap = quick light throw, stationary hold >= 0.4s = charged armor-pierce!
          game.manual(this.ray.ray, false, true, charged)
        }
      } else if (valid) {
        stroke.add(this.point)
        stroke.finish(camera.position)
        if (this.mode === 2) this.benchId = game.portals.getDeskBeacon()?.id
      } else stroke.cancel()
      this.pointer = -1
      this.tabletop = false
      this.stageATap = false
      stroke.cursor.visible = false
    }
    canvas.onpointercancel = () => this.cancel()
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || e.altKey || e.metaKey) return
      if (e.code === 'Escape' && this.modalOpen) {
        this.onHotkey?.('close')
        return
      }
      if (this.modalOpen) {
        if (e.code === 'KeyM') this.onHotkey?.('missions')
        else if (e.code === 'KeyJ') this.onHotkey?.('codex')
        else if (e.code === 'KeyU') this.onHotkey?.('workshop')
        return
      }
      if (e.code === 'Space') e.preventDefault()
      if (e.repeat) return
      // Allow ControlLeft / ControlRight for seated Duck without firing other shortcuts.
      if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
        this.keys.add(e.code)
        return
      }
      if (e.ctrlKey) return
      if (this.minecart?.active) {
        if (e.code === 'KeyF' || e.code === 'Space' || e.code === 'KeyT') {
          this.ray.setFromCamera(this.mouse, camera)
          this.minecart.manualStrike(this.ray.ray)
        }
        if (e.code === 'KeyC') this.minecart.toggleSpeed()
        this.keys.add(e.code)
        return
      }
      if (e.code === 'KeyM') {
        this.onHotkey?.('missions')
        return
      }
      if (e.code === 'KeyJ') {
        this.onHotkey?.('codex')
        return
      }
      if (e.code === 'KeyU') {
        this.onHotkey?.('workshop')
        return
      }
      if (e.code === 'KeyG') {
        this.onHotkey?.('gallery')
        return
      }
      if (e.code === 'KeyQ' && !stroke.active && !game.inspecting && !game.unbox.active) {
        game.triggerSonar()
      }
      if (/^Digit[1-4]$/.test(e.code)) choose(Number(e.code.slice(-1)))
      if (e.code === 'Enter' && game.starGateReady && this.minecart?.start()) return
      // T = instant power armor-piercing boomerang throw shortcut
      if (e.code === 'KeyT' && !stroke.active && !game.inspecting) game.manual(this.ray.ray, true, true, true)
      // F / Space: tap = light boomerang throw (or Geode crack), hold >= 0.4s = golden armor-piercing throw!
      if ((e.code === 'KeyF' || e.code === 'Space') && !game.mine.grapple.tugHooked) {
        if (!stroke.active && !game.inspecting && !this.charging) {
          this.charging = e.code
          this.charge = 0
        }
      }
      if (e.code === 'KeyV' && !game.canInspect) game.message('先吸宝再赏玩', 2.0)
      if (e.code === 'KeyD') {
        this.dHold = 0
        this.rightward = this.keys.has('KeyW') || this.keys.has('KeyS')
      }
      if (e.code === 'KeyB') stroke.toggle()
      if (e.code === 'KeyR') {
        choose(1)
      }
      this.keys.add(e.code)
    })
    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyD' && this.enabled && !this.modalOpen && this.dHold >= 0) {
        if (!this.rightward && this.dHold < 0.165) {
          game.toggleDesk(this.camera.position, this.mode === 2)
          this.refresh()
        }
        this.dHold = -1
      }
      if (e.code === this.charging) {
        if (this.enabled && !this.modalOpen && !this.stroke.active && !game.inspecting)
          game.manual(this.ray.ray, true, true, this.charge >= 1)
        this.charging = null
        this.charge = 0
      }
      this.keys.delete(e.code)
    })
    window.addEventListener('blur', () => this.cancel())
  }

  private cancel() {
    this.keys.clear()
    this.charging = null
    this.charge = 0
    this.mouseCharging = false
    this.mouseCharge = 0
    this.dHold = this.pointer = -1
    this.pull = this.tabletop = this.badge = this.stageATap = false
    this.stroke.cancel()
  }

  show(visible: boolean) {
    this.enabled = this.environment.visible = this.left.root.visible = this.right.root.visible = visible
    this.cancel()
  }

  setCathedralMode(inCathedral: boolean) {
    if (!this.enabled) return
    this.environment.visible = !inCathedral
    if (inCathedral) {
      this.desk.visible = false
      this.stroke.cancel()
      this.stroke.guide.visible = false
    } else {
      this.camera.rotation.set(0, 0, 0)
      this.camera.position.copy(this.eye)
      if (!this.game.beaconVisible && this.game.engine.getState().minecartCompleted) {
        this.game.toggleDesk(this.eye, false)
      }
    }
  }

  update(dt: number, t: number) {
    const c = this.camera
    const narrow = T.MathUtils.clamp(0.89 * c.aspect, 0.44, 1)
    const offset = Math.min(0.346, (0.195 + 0.034 * (1 - narrow)) * c.aspect)
    if (this.minecart?.active) {
      this.stroke.guide.visible = false
      if (this.minecart.inCathedral) {
        this.seatOffset.set(0, 1.24, -0.05).applyQuaternion(this.minecart.cartQuaternion)
        c.position.copy(this.minecart.cartPosition).add(this.seatOffset)
        this.lookEuler.set(-0.08 + this.mouse.y * 0.34, -this.mouse.x * 0.46, 0, 'YXZ')
        this.lookQuat.setFromEuler(this.lookEuler)
        c.quaternion.copy(this.minecart.cartQuaternion).multiply(this.lookQuat)
      }
      this.left.root.scale.setScalar(narrow)
      this.right.root.scale.setScalar(narrow)
      this.left.root.position.set(-offset, -0.243 + Math.sin(t * 2.1) * 0.005, -0.64)
      this.left.root.rotation.set(-0.62, 0.19, -0.49)
      this.right.root.position.set(offset, -0.237 + Math.sin(t * 2.2 + 0.9) * 0.005, -0.64)
      this.right.root.rotation.set(-0.115, 0.251 - this.mouse.x * 0.17, 0.24)
      const sw = Math.sin(Math.PI * this.minecart.swingProgress)
      this.right.root.rotation.z += 0.61 * sw
      this.right.root.position.y += 0.078 * sw
      this.right.root.rotation.x -= 0.31 * sw
      c.updateWorldMatrix(true, false)
      this.ray.setFromCamera(this.mouse, c)
      this.minecart.update(
        dt,
        t,
        this.left,
        this.right,
        this.ray.ray,
        this.ray.ray,
        this.pull || this.keys.has('KeyE'),
        false,
        false,
      )
      return
    }
    const d = this.game.portals.getDeskBeacon()
    this.desk.visible = d?.id === 'sim-desk' || this.mode === 2 || (!!d && d.id === this.benchId)
    if (d) this.desk.position.fromArray(d.center)
    else this.desk.position.set(0, 0.835, 1.38)
    if (this.mode === 3 || this.mode === 4) this.desk.visible = false
    const cave = this.game.portals.getActiveCavePortal()
    if (this.mode === 2 && cave && cave.surfaceKind === 'wall' && Math.abs(cave.center[1] - 0.835) < 0.025)
      this.desk.visible = false
    if (!this.stroke.active) {
      c.rotation.y = 0
      c.rotation.z = 0
      c.rotation.x = T.MathUtils.damp(c.rotation.x, this.angle, 11, dt)
    }
    const consoleInUse = this.tabletop || (this.mode === 1 && !!d && !this.desk.visible)
    this.environment.reserveConsole(consoleInUse)
    this.rest = T.MathUtils.damp(this.rest, consoleInUse ? 1 : 0, 12, dt)
    const k = this.keys,
      speed = dt * 0.94
    if (this.charging) this.charge = Math.min(1, this.charge + dt / CHARGE_SECONDS)
    if (this.mouseCharging && this.travel < 8) {
      this.mouseCharge = Math.min(1, this.mouseCharge + dt / CHARGE_SECONDS)
    }
    const totalCharge = Math.max(this.charge, this.mouseCharge)
    const inspecting = k.has('KeyV') && this.game.canInspect
    if (this.dHold >= 0) {
      this.dHold += dt
      if (this.dHold >= 0.165) this.rightward = true
    }

    // Desktop body-motion / Comfort Seated shortcuts:
    // C / Ctrl = Duck; Shift = Light Hop; A / D = Side Lean Dodge; W + off-axis = Peek! (Q = Sonar pulse!)
    this.virtualBody.duck = k.has('KeyC') || k.has('ControlLeft') || k.has('ControlRight')
    this.virtualBody.hop = k.has('ShiftLeft') || k.has('ShiftRight')
    this.virtualBody.lean = k.has('KeyA') ? -1 : k.has('KeyD') && this.rightward ? 1 : 0
    this.virtualBody.peek = k.has('KeyW') && (Math.abs(this.eye.x) > 0.2 || k.has('KeyA') || k.has('KeyD'))

    if (!this.stroke.active && !this.badge && !inspecting) {
      this.eye.x = T.MathUtils.clamp(
        this.eye.x + speed * (+(k.has('KeyD') && this.rightward) - +k.has('KeyA')),
        -1.23,
        1.23,
      )
      this.eye.z = T.MathUtils.clamp(this.eye.z + speed * (+k.has('KeyS') - +k.has('KeyW')), 0.76, 3.35)
      c.position.x = T.MathUtils.damp(
        c.position.x,
        this.eye.x + this.game.motion.virtualOffsetSide * 0.55 + (this.mode === 1 ? 0.16 : 0.027) * this.mouse.x,
        7,
        dt,
      )
      c.position.y = T.MathUtils.damp(
        c.position.y,
        this.eye.y + this.game.motion.virtualOffsetY + (this.mode === 1 ? 0.105 : 0.024) * this.mouse.y,
        9,
        dt,
      )
      c.position.z = T.MathUtils.damp(c.position.z, this.eye.z, 8, dt)
    }
    const guide = this.stroke.guide
    const fitted = cave ? classify(cave.normal[1], cave.center[1], 1.45) : null
    guide.visible =
      this.mode === 1
        ? fitted !== 'wall'
        : this.mode === 2
          ? !d && fitted !== 'desk'
          : this.mode === 3
            ? fitted !== 'floor'
            : fitted !== 'ceiling'
    this.stroke.setGuideTint(
      this.mode === 2 ? 0x7ef0d6 : this.mode === 3 ? 0x76f2b4 : this.mode === 4 ? 0x90caff : 0xffcc6e,
    )
    const size = this.mode === 1 ? 0.84 : this.mode === 2 ? 0.32 : 0.62
    guide.scale.setScalar(Math.min(size, c.aspect * size * 1.1))
    guide.position.set(
      0,
      this.mode === 1 ? 1.45 : this.mode === 2 ? 0.849 : this.mode === 3 ? 0.021 : 2.879,
      this.mode === 1 ? 0.02 : this.mode === 2 ? 1.38 : this.mode === 3 ? 2.037 : 1.982,
    )
    guide.rotation.x = this.mode === 1 ? 0 : this.mode === 4 ? Math.PI * 0.5 : -Math.PI * 0.5
    this.left.root.scale.setScalar(narrow)
    this.right.root.scale.setScalar(narrow)
    this.left.root.position.set(-offset, -0.243 + Math.sin(t * 1.21) * 0.004, -0.64)
    this.left.root.rotation.set(-0.62, 0.19, -0.49)
    this.right.root.position.set(offset, -0.237 + Math.sin(t * 1.27 + 0.9) * 0.004, -0.64)
    this.right.root.position.y -= this.rest * 0.205
    if (this.mode === 4) {
      this.right.root.position.y -= 0.162 * narrow
      this.right.root.position.x += 0.052 * narrow
    }
    this.right.root.rotation.set(-0.115, 0.251 - this.mouse.x * 0.17, 0.24 + 0.029 * Math.sin(t * 0.8))
    this.badge = this.pointer >= 0 && this.badge
    this.view = T.MathUtils.damp(this.view, inspecting ? 1 : 0, 13, dt)
    if (this.mode === 1 && cave?.isGrandStarGate)
      this.left.root.position.x -= 0.056 * narrow * (1 - this.view)
    this.left.root.position.x += this.view * (offset + 0.015 * narrow)
    this.left.root.scale.setScalar(narrow + (1 - narrow) * this.view * 0.45)
    this.left.root.position.y += this.view * 0.151
    this.left.root.position.z += this.view * 0.279
    this.left.root.rotation.x -= this.view * 0.531
    this.left.root.rotation.y -= this.view * 0.125
    this.left.root.rotation.z += this.view * 1.24
    const swing = Math.sin(Math.PI * this.game.swingProgress)
    this.right.root.rotation.z += 0.61 * swing
    this.right.root.rotation.y += 0.094 * swing
    this.right.root.position.x -= 0.069 * swing
    this.right.root.position.y += 0.078 * swing
    this.right.root.rotation.x -= 0.31 * swing
    this.right.root.position.z -= 0.043 * swing
    const pose = this.right.mitt.morphTargetInfluences!
    const drawingPose = this.stroke.active && !this.mouseCharging
    pose[1] = T.MathUtils.damp(pose[1]!, drawingPose ? 1 : 0, 13, dt)
    this.right.tool.visible = pose[1]! < 0.45
    this.right.mitt.rotation.y = -Math.PI * 0.5 * pose[1]!
    c.updateWorldMatrix(true, false)
    this.ray.setFromCamera(this.mouse, c)
    const ray = this.ray.ray
    this.game.update(
      dt,
      t,
      this.left,
      this.right,
      ray,
      drawingPose ? null : ray,
      this.pull || k.has('KeyE'),
      inspecting,
      false,
      this.turn,
      c,
      totalCharge,
      this.virtualBody,
      true,
      k.has('Space') && this.game.mine.grapple.tugHooked,
    )
    this.turn = 0
  }
}

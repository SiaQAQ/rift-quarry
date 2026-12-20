import * as T from 'three'
import { hands } from '../assets/Equipment'
import { Stroke } from '../spatial/Stroke'
import type { QuarryPlay } from '../gameplay/QuarryPlay'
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
  private down = new T.Vector2()
  private travel = 0
  private badge = false
  private tabletop = false
  private consoleHit = new T.Vector3()
  private rest = 0
  private table = new T.Plane(new T.Vector3(0, 1, 0), -0.739)
  private pull = false
  private turn = 0
  private view = 0
  private dStart = -1
  private rightward = false
  enabled = true
  constructor(
    scene: T.Scene,
    private camera: T.PerspectiveCamera,
    private stroke: Stroke,
    canvas: HTMLCanvasElement,
    private game: QuarryPlay,
    private refresh: () => void,
  ) {
    scene.add(this.environment, camera)
    this.environment.add(this.desk)
    camera.position.copy(this.eye)
    camera.add(this.left.root, this.right.root)
    const aim = (e: PointerEvent) => {
      this.mouse.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)
      this.ray.setFromCamera(this.mouse, camera)
      if (!this.ray.ray.intersectPlane(this.tabletop ? this.table : this.wall, this.point)) return false
      stroke.cursor.position.copy(this.point)
      stroke.cursor.visible = stroke.active
      return true
    }
    canvas.oncontextmenu = (e) => e.preventDefault()
    canvas.onpointerdown = (e) => {
      if (!this.enabled || this.pointer !== -1) return
      this.tabletop = false
      if (!aim(e)) return
      if (e.button === 2) {
        canvas.setPointerCapture(e.pointerId)
        this.pull = true
        return
      }
      if (e.button !== 0 || game.inspecting) return
      this.pointer = e.pointerId
      canvas.setPointerCapture(e.pointerId)
      this.down.set(e.clientX, e.clientY)
      this.travel = 0
      this.badge = game.portals.beacon.hitsBadge(this.ray.ray)
      if (this.badge) return
      // The wooden console is also a drawable surface after the first key.
      this.tabletop =
        game.engine.canOpenSurface('desk') &&
        !!this.ray.ray.intersectPlane(this.table, this.consoleHit) &&
        this.consoleHit.x > 1.3 &&
        this.consoleHit.x < 2.66 &&
        this.consoleHit.z > -0.15 &&
        this.consoleHit.z < 0.49
      aim(e)
      stroke.begin(this.point)
    }
    canvas.onpointermove = (e) => {
      if (!this.enabled) return
      if (game.inspecting) {
        this.turn += e.movementX * 0.017
        return
      }
      if (!aim(e)) return
      if (e.pointerId === this.pointer) {
        this.travel = Math.max(this.travel, Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y))
        if (!this.badge) stroke.add(this.point)
      }
    }
    canvas.onpointerup = (e) => {
      if (e.button === 2) {
        this.pull = false
        return
      }
      if (!this.enabled || e.pointerId !== this.pointer) return
      const valid = aim(e)
      const tap = valid && this.travel < 7 && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 7
      if (this.badge) {
        if (tap && game.portals.beacon.hitsBadge(this.ray.ray)) stroke.toggle()
      } else if (tap && !this.tabletop) {
        stroke.cancel()
        game.manual(this.ray.ray, false)
      } else if (valid) {
        stroke.add(this.point)
        stroke.finish(camera.position)
      } else stroke.cancel()
      this.pointer = -1
      this.tabletop = false
      stroke.cursor.visible = false
    }
    canvas.onpointercancel = () => this.cancel()
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.code === 'Space') e.preventDefault()
      if (e.repeat) return
      if (e.code === 'KeyF' || e.code === 'Space') {
        if (!stroke.active && !game.inspecting) game.manual(this.ray.ray, true)
      }
      if (e.code === 'KeyV' && !game.canInspect) game.message('先用光索收集一颗宝石')
      if (e.code === 'KeyD') {
        this.dStart = performance.now()
        this.rightward = this.keys.has('KeyW') || this.keys.has('KeyS')
      }
      if (e.code === 'KeyB') stroke.toggle()
      if (e.code === 'KeyR') {
        this.eye.set(0, 1.45, 2.4)
        this.mouse.set(0, 0)
      }
      this.keys.add(e.code)
    })
    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyD' && this.enabled && this.dStart >= 0) {
        if (!this.rightward && performance.now() - this.dStart < 165) {
          game.toggleDesk(this.camera.position)
          this.refresh()
        }
        this.dStart = -1
      }
      this.keys.delete(e.code)
    })
    window.addEventListener('blur', () => this.cancel())
  }
  private cancel() {
    this.keys.clear()
    this.dStart = this.pointer = -1
    this.pull = this.tabletop = this.badge = false
    this.stroke.cancel()
  }
  show(visible: boolean) {
    this.enabled = this.environment.visible = this.left.root.visible = this.right.root.visible = visible
    this.cancel()
  }
  update(dt: number, t: number) {
    const c = this.camera
    const d = this.game.portals.getDeskBeacon()
    this.desk.visible = d?.id === 'sim-desk'
    if (d) this.desk.position.fromArray(d.center)
    const consoleInUse = this.tabletop || (!!d && !this.desk.visible)
    this.environment.reserveConsole(consoleInUse)
    this.rest = T.MathUtils.damp(this.rest, consoleInUse ? 1 : 0, 12, dt)
    const k = this.keys,
      speed = dt * 0.94
    const inspecting = k.has('KeyV') && this.game.canInspect
    if (this.dStart >= 0 && performance.now() - this.dStart >= 165) this.rightward = true
    if (!this.stroke.active && !this.badge && !inspecting) {
      this.eye.x = T.MathUtils.clamp(
        this.eye.x + speed * (+(k.has('KeyD') && this.rightward) - +k.has('KeyA')),
        -1.23,
        1.23,
      )
      this.eye.z = T.MathUtils.clamp(this.eye.z + speed * (+k.has('KeyS') - +k.has('KeyW')), 0.76, 3.35)
      c.position.x = T.MathUtils.damp(c.position.x, this.eye.x + 0.16 * this.mouse.x, 7, dt)
      c.position.y = T.MathUtils.damp(c.position.y, this.eye.y + 0.105 * this.mouse.y, 7, dt)
      c.position.z = T.MathUtils.damp(c.position.z, this.eye.z, 8, dt)
    }
    const narrow = T.MathUtils.clamp(0.89 * c.aspect, 0.44, 1)
    const offset = Math.min(0.346, (0.195 + 0.034 * (1 - narrow)) * c.aspect)
    this.stroke.guide.scale.setScalar(Math.min(0.78, c.aspect * 0.86))
    this.left.root.scale.setScalar(narrow)
    this.right.root.scale.setScalar(narrow)
    this.left.root.position.set(-offset, -0.243 + Math.sin(t * 1.21) * 0.004, -0.64)
    this.left.root.rotation.set(-0.62, 0.19, -0.49)
    this.right.root.position.set(offset, -0.237 + Math.sin(t * 1.27 + 0.9) * 0.004, -0.64)
    this.right.root.position.y -= this.rest * 0.205
    this.right.root.rotation.set(-0.21, -0.37, 0.32 + 0.029 * Math.sin(t * 0.8))
    this.badge = this.pointer >= 0 && this.badge
    this.view = T.MathUtils.damp(this.view, inspecting ? 1 : 0, 13, dt)
    this.left.root.position.x += this.view * (offset - 0.071 * narrow)
    this.left.root.scale.setScalar(narrow + (1 - narrow) * this.view * 0.45)
    this.left.root.position.y += this.view * 0.163
    this.left.root.position.z += this.view * 0.209
    this.left.root.rotation.x -= this.view * 0.56
    this.left.root.rotation.z += this.view * 0.79
    const swing = Math.sin(Math.PI * this.game.swingProgress)
    this.right.root.rotation.z += 0.73 * swing
    this.right.root.position.x -= 0.097 * swing
    this.right.root.position.y += 0.078 * swing
    this.right.root.rotation.x -= 0.31 * swing
    this.right.root.position.z -= 0.043 * swing
    const pose = this.right.mitt.morphTargetInfluences!
    pose[1] = T.MathUtils.damp(pose[1]!, this.stroke.active ? 1 : 0, 13, dt)
    this.right.tool.visible = pose[1]! < 0.45
    c.updateWorldMatrix(true, false)
    this.ray.setFromCamera(this.mouse, c)
    const ray = this.ray.ray
    this.game.update(
      dt,
      t,
      this.left,
      this.right,
      ray,
      this.stroke.active ? null : ray,
      this.pull || k.has('KeyE'),
      inspecting,
      false,
      this.turn,
    )
    this.turn = 0
  }
}

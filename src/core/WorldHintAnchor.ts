import * as T from 'three'
import type { Vec3Tuple } from '../types/contracts'

const FORWARD: Vec3Tuple = [0, 0, -1]
const deadZone = Math.cos((35 * Math.PI) / 180)
const up = new T.Vector3(0, 1, 0)

// The gaze reference is the player's heading at placement, not the current
// vector to the label. Looking directly at the label leaves its transform intact.
export class WorldHintAnchor {
  private origin = new T.Vector3()
  private heading = new T.Vector3()
  private view = new T.Vector3()
  private destination = new T.Vector3()
  private facing = new T.Quaternion()
  private matrix = new T.Matrix4()
  private placed = false
  private moving = false
  constructor(readonly tag: T.Object3D) {}
  reset() {
    this.moving = this.placed = false
  }
  update(eye: T.Vector3, orientation: T.Quaternion, dt: number) {
    this.view.fromArray(FORWARD).applyQuaternion(orientation)
    this.view.y = 0
    if (this.view.lengthSq() < 0.001) {
      if (this.placed) this.view.copy(this.heading)
      else this.view.fromArray(FORWARD)
    }
    this.view.normalize()
    if (
      !this.placed ||
      this.heading.dot(this.view) < deadZone - 1e-8 ||
      this.origin.distanceToSquared(eye) > 1.44
    ) {
      this.origin.copy(eye)
      this.heading.copy(this.view)
      this.destination.copy(this.view).applyAxisAngle(up, -0.417).multiplyScalar(1.35).add(eye)
      this.destination.y -= 0.224
      this.facing.setFromRotationMatrix(this.matrix.lookAt(eye, this.destination, up))
      if (!this.placed) {
        this.tag.position.copy(this.destination)
        this.tag.quaternion.copy(this.facing)
        this.placed = true
        return
      }
      this.moving = true
    }
    if (!this.moving) return
    // Move along a horizontal arc when turning around. A straight-line
    // interpolation of opposite headings would pass through the viewer.
    const blend = 1 - Math.exp(-dt * 3.1)
    const p = this.tag.position,
      q = this.destination
    const sx = p.x - eye.x,
      sz = p.z - eye.z,
      ex = q.x - eye.x,
      ez = q.z - eye.z
    const a = Math.atan2(sx, sz) + Math.atan2(ex * sz - ez * sx, sx * ex + sz * ez) * blend
    const d = T.MathUtils.lerp(Math.hypot(sx, sz), Math.hypot(ex, ez), blend)
    p.set(eye.x + Math.sin(a) * d, T.MathUtils.lerp(p.y, q.y, blend), eye.z + Math.cos(a) * d)
    this.tag.quaternion.setFromRotationMatrix(this.matrix.lookAt(eye, p, up))
    if (p.distanceToSquared(q) < 0.000004) {
      p.copy(q)
      this.tag.quaternion.copy(this.facing)
      this.moving = false
    }
  }
}

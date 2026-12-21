import * as T from 'three'
import { HAMMER_TIP } from '../assets/Equipment'
import type { Vec3Tuple } from '../types/contracts'

const tip: Vec3Tuple = HAMMER_TIP
// The same mesh leaves the glove and returns to a LIVE controller pose.
// Measure the unanimated grip independently so the flight never arms a swing.
export class BoomerangThrow {
  readonly start = new T.Vector3()
  readonly end = new T.Vector3()
  readonly current = new T.Vector3()
  private lateral = new T.Vector3()
  private inverse = new T.Matrix4()
  private offset = new T.Vector3()
  private age = 0
  private spin = 0
  outbound = 0
  active = false
  launch(from: T.Vector3, target: T.Vector3) {
    this.active = true
    this.age = this.spin = 0
    this.start.copy(from)
    this.current.copy(from)
    this.end.copy(target)
    this.outbound = T.MathUtils.clamp(0.29 + 0.041 * from.distanceTo(target), 0.34, 0.53)
    this.offset.subVectors(target, from).normalize()
    this.lateral.set(-this.offset.z, 0, this.offset.x)
    if (this.lateral.lengthSq() < 0.05) this.lateral.set(1, 0, 0)
    this.lateral.normalize().multiplyScalar(Math.min(0.27, 0.12 * from.distanceTo(target)))
    return this.outbound
  }
  reset() {
    this.active = false
    this.age = this.spin = 0
  }
  update(dt: number, hand: T.Vector3) {
    if (!this.active) return
    this.age += dt
    // Display the contact pose on the first frame that crosses the impact
    // timestamp, including the exact half-way boundary at a fixed timestep.
    if (this.age >= this.outbound && this.age - dt < this.outbound && this.age < this.outbound + 0.51) {
      this.current.copy(this.end)
      this.spin = -2 * Math.PI
      return
    }
    const comingBack = this.age >= this.outbound
    const t = comingBack ? (this.age - this.outbound) / 0.51 : this.age / this.outbound
    if (comingBack && t >= 1 - 1e-10) {
      this.current.copy(hand)
      this.reset()
      return
    }
    const bend = Math.sin(Math.PI * t)
    const w = comingBack ? 1 - (1 - t) ** 2 : t * (1.55 - 0.55 * t)
    this.current.lerpVectors(comingBack ? this.end : this.start, comingBack ? hand : this.end, w)
    this.current.addScaledVector(this.lateral, comingBack ? -bend : bend * 0.61)
    this.current.y += bend * (comingBack ? 0.19 : 0.076)
    this.spin = -2 * Math.PI * (comingBack ? 1 + w : w)
  }
  pose(tool: T.Object3D, parent: T.Object3D) {
    if (!this.active) {
      tool.position.setScalar(0)
      tool.quaternion.identity()
      return
    }
    this.inverse.copy(parent.matrixWorld).invert()
    tool.rotation.set(this.spin, 0, 0.24 * Math.sin(this.spin))
    this.offset.fromArray(tip).applyQuaternion(tool.quaternion)
    tool.position.copy(this.current).applyMatrix4(this.inverse).sub(this.offset)
  }
}

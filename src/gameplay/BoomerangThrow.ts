import * as T from 'three'
import { HAMMER_TIP } from '../assets/Equipment'
import type { Vec3Tuple } from '../types/contracts'

const tip: Vec3Tuple = HAMMER_TIP
export const RETURN_DURATION = 0.28

// The same mesh leaves the glove, curves with magnetic guidance to its primary target,
// optionally ricochets in a crisp bounce arc to a 2nd target (T2/T3) and 3rd target (T4),
// and spins back to the LIVE right-hand pose. Measure the unanimated grip independently
// so flight never arms a throw.
export class BoomerangThrow {
  readonly start = new T.Vector3()
  readonly end = new T.Vector3()
  readonly ricochetEnd = new T.Vector3()
  readonly tertiaryEnd = new T.Vector3()
  readonly current = new T.Vector3()
  private lateral = new T.Vector3()
  private inverse = new T.Matrix4()
  private offset = new T.Vector3()
  private age = 0
  private spin = 0
  outbound = 0
  ricochetDuration = 0
  tertiaryDuration = 0
  returnDuration = RETURN_DURATION
  hasRicochet = false
  hasTertiary = false
  charged = false
  perfectCatch = false
  parryThrow = false
  active = false
  returning = false
  justCaught = false

  launch(
    from: T.Vector3,
    target: T.Vector3,
    secondary: T.Vector3 | null = null,
    speedScale = 1,
    charged = false,
    perfectCatch = false,
    parryThrow = false,
    tertiary: T.Vector3 | null = null,
  ) {
    this.active = true
    this.returning = false
    this.justCaught = false
    this.age = this.spin = 0
    this.charged = charged
    this.perfectCatch = perfectCatch
    this.parryThrow = parryThrow
    this.start.copy(from)
    this.current.copy(from)
    this.end.copy(target)
    const dist = from.distanceTo(target)
    const mult = Math.max(0.65, speedScale)
    this.outbound = T.MathUtils.clamp((0.16 + 0.03 * dist) / mult, 0.14, 0.32)
    this.returnDuration = perfectCatch ? 0.23 : RETURN_DURATION
    if (secondary) {
      this.hasRicochet = true
      this.ricochetEnd.copy(secondary)
      const hopDist = target.distanceTo(secondary)
      this.ricochetDuration = T.MathUtils.clamp((0.11 + 0.042 * hopDist) / mult, 0.11, 0.19)
      if (tertiary) {
        this.hasTertiary = true
        this.tertiaryEnd.copy(tertiary)
        const hopDist2 = secondary.distanceTo(tertiary)
        this.tertiaryDuration = T.MathUtils.clamp((0.1 + 0.04 * hopDist2) / mult, 0.1, 0.17)
      } else {
        this.hasTertiary = false
        this.tertiaryDuration = 0
      }
    } else {
      this.hasRicochet = false
      this.hasTertiary = false
      this.ricochetDuration = 0
      this.tertiaryDuration = 0
    }
    this.offset.subVectors(target, from)
    if (this.offset.lengthSq() < 1e-6) this.offset.set(0, 0, -1)
    else this.offset.normalize()
    this.lateral.set(-this.offset.z, 0, this.offset.x)
    if (this.lateral.lengthSq() < 0.05) this.lateral.set(1, 0, 0)
    this.lateral.normalize().multiplyScalar(Math.min(0.24, 0.095 * dist))
    return this.outbound
  }

  get ricochetTime() {
    return this.outbound + this.ricochetDuration
  }

  get tertiaryTime() {
    return this.outbound + this.ricochetDuration + this.tertiaryDuration
  }

  reset() {
    this.active = false
    this.returning = false
    this.justCaught = false
    this.hasRicochet = false
    this.hasTertiary = false
    this.charged = false
    this.perfectCatch = false
    this.parryThrow = false
    this.age = this.spin = 0
    this.ricochetDuration = 0
    this.tertiaryDuration = 0
  }

  update(dt: number, hand: T.Vector3) {
    this.justCaught = false
    if (!this.active) return
    const prevAge = this.age
    this.age += dt
    const ricochetEndTime = this.outbound + this.ricochetDuration
    const finalImpactTime = ricochetEndTime + this.tertiaryDuration

    // Snap cleanly onto the primary contact point on the exact crossing frame.
    if (this.age >= this.outbound && prevAge < this.outbound && this.age < finalImpactTime + this.returnDuration) {
      this.current.copy(this.end)
      this.spin = -2 * Math.PI
      this.returning = !this.hasRicochet
      return
    }

    // Leg 1: Ricochet hop between primary and secondary target!
    if (this.hasRicochet && this.age >= this.outbound && this.age < ricochetEndTime) {
      this.returning = false
      const t = T.MathUtils.clamp((this.age - this.outbound) / Math.max(0.0001, this.ricochetDuration), 0, 1)
      this.current.lerpVectors(this.end, this.ricochetEnd, t)
      this.current.y += Math.sin(Math.PI * t) * 0.13
      this.spin = -2 * Math.PI * (1 + t * 1.15)
      return
    }

    // Snap onto the secondary ricochet target on the exact crossing frame.
    if (
      this.hasRicochet &&
      this.age >= ricochetEndTime &&
      prevAge < ricochetEndTime &&
      this.age < finalImpactTime + this.returnDuration
    ) {
      this.current.copy(this.ricochetEnd)
      this.spin = -4 * Math.PI
      this.returning = !this.hasTertiary
      return
    }

    // Leg 2 (T4 Starlight Thunder Hammer): 3rd-target ricochet hop!
    if (this.hasTertiary && this.age >= ricochetEndTime && this.age < finalImpactTime) {
      this.returning = false
      const t = T.MathUtils.clamp(
        (this.age - ricochetEndTime) / Math.max(0.0001, this.tertiaryDuration),
        0,
        1,
      )
      this.current.lerpVectors(this.ricochetEnd, this.tertiaryEnd, t)
      this.current.y += Math.sin(Math.PI * t) * 0.15
      this.spin = -2 * Math.PI * (2 + t * 1.25)
      return
    }

    // Snap onto the tertiary ricochet target on the exact crossing frame.
    if (
      this.hasTertiary &&
      this.age >= finalImpactTime &&
      prevAge < finalImpactTime &&
      this.age < finalImpactTime + this.returnDuration
    ) {
      this.current.copy(this.tertiaryEnd)
      this.spin = -6 * Math.PI
      this.returning = true
      return
    }

    const comingBack = this.age >= finalImpactTime
    this.returning = comingBack
    const t = comingBack ? (this.age - finalImpactTime) / this.returnDuration : this.age / this.outbound
    if (comingBack && t >= 1 - 1e-10) {
      this.current.copy(hand)
      this.reset()
      this.justCaught = true
      return
    }
    const bend = Math.sin(Math.PI * t)
    const w = comingBack ? 1 - (1 - t) ** 2 : t * (1.58 - 0.58 * t)
    const returnFrom = this.hasTertiary ? this.tertiaryEnd : this.hasRicochet ? this.ricochetEnd : this.end
    this.current.lerpVectors(comingBack ? returnFrom : this.start, comingBack ? hand : this.end, w)
    this.current.addScaledVector(this.lateral, comingBack ? -bend : bend * 0.54)
    this.current.y += bend * (comingBack ? 0.15 : 0.064)
    const baseSpin = this.hasTertiary ? 3 : this.hasRicochet ? 2 : 1
    this.spin = -2 * Math.PI * (comingBack ? baseSpin + w * 1.25 : w)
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

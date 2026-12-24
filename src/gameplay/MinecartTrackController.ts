import * as T from 'three'
import type { ComfortSpeed, IMinecartTrackController, QuatTuple, Vec3Tuple } from '../types/contracts'

const WORLD_UP = new T.Vector3(0, 1, 0)
const WAYPOINTS: readonly Vec3Tuple[] = [
  [0, 1.2, 0],
  [0, 1.15, -18],
  [4.5, 0.85, -38],
  [13.5, 0.2, -58],
  [21, -0.4, -80],
  [16.5, 0.35, -104],
  [3.5, 1.35, -124],
  [-11.5, 0.9, -144],
  [-17.5, -0.1, -166],
  [-9.5, -0.5, -188],
  [3.5, 0.15, -208],
  [11, 0.9, -228],
  [6, 1.25, -246],
  [0, 1.35, -264],
  [0, 1.35, -278],
]

export const STANDARD_RUN_SECONDS = 52
export const GENTLE_RUN_SECONDS = 74

export function createCathedralCurve() {
  return new T.CatmullRomCurve3(
    WAYPOINTS.map(([x, y, z]) => new T.Vector3(x, y, z)),
    false,
    'centripetal',
    0.5,
  )
}

/**
 * Strictly zero-roll VR minecart track controller implementing IMinecartTrackController.
 * Every frame builds a level right-handed basis with right.y === 0, guaranteeing
 * 0 radians of bank/roll everywhere along the 3D spline to prevent VR motion sickness.
 */
export class MinecartTrackController implements IMinecartTrackController {
  readonly curve = createCathedralCurve()
  private speedMode: ComfortSpeed = 'standard'
  private elapsed = 0
  private duration = STANDARD_RUN_SECONDS
  private progress = 0
  private vignette = 0
  private prevYaw = 0
  private hasYaw = false
  private maxAbsRoll = 0

  // Preallocated scratch vectors and return payload (Zero-GC update loop).
  private pos = new T.Vector3()
  private tan = new T.Vector3()
  private right = new T.Vector3()
  private up = new T.Vector3()
  private back = new T.Vector3()
  private basis = new T.Matrix4()
  private quat = new T.Quaternion()
  private posTuple: [number, number, number] = [0, 0, 0]
  private quatTuple: [number, number, number, number] = [0, 0, 0, 1]
  private result = {
    position: this.posTuple as Vec3Tuple,
    quaternion: this.quatTuple as QuatTuple,
    progress: 0,
    vignetteStrength: 0,
    finished: false,
  }

  constructor() {
    this.sampleAt(0)
  }

  startRun(speedMode: ComfortSpeed) {
    this.speedMode = speedMode
    this.duration = speedMode === 'gentle' ? GENTLE_RUN_SECONDS : STANDARD_RUN_SECONDS
    this.elapsed = 0
    this.progress = 0
    this.vignette = 0
    this.hasYaw = false
    this.maxAbsRoll = 0
    this.sampleAt(0)
  }

  setSpeedMode(speedMode: ComfortSpeed) {
    if (this.speedMode === speedMode) return
    this.speedMode = speedMode
    const nextDuration = speedMode === 'gentle' ? GENTLE_RUN_SECONDS : STANDARD_RUN_SECONDS
    this.elapsed = this.progress * nextDuration
    this.duration = nextDuration
  }

  private sampleAt(u: number) {
    const clamped = T.MathUtils.clamp(u, 0, 1)
    this.curve.getPointAt(clamped, this.pos)
    this.curve.getTangentAt(clamped, this.tan).normalize()
    // Build a strictly horizontal right axis so local roll is identically zero.
    this.right.crossVectors(this.tan, WORLD_UP)
    if (this.right.lengthSq() < 1e-8) this.right.set(1, 0, 0)
    else this.right.normalize()
    this.right.y = 0
    this.back.copy(this.tan).negate()
    this.up.crossVectors(this.back, this.right).normalize()
    this.basis.makeBasis(this.right, this.up, this.back)
    this.quat.setFromRotationMatrix(this.basis)
    const roll = Math.abs(Math.atan2(this.right.y, this.up.y))
    if (roll > this.maxAbsRoll) this.maxAbsRoll = roll
    this.posTuple[0] = this.pos.x
    this.posTuple[1] = this.pos.y
    this.posTuple[2] = this.pos.z
    this.quatTuple[0] = this.quat.x
    this.quatTuple[1] = this.quat.y
    this.quatTuple[2] = this.quat.z
    this.quatTuple[3] = this.quat.w
  }

  update(dt: number) {
    const step = T.MathUtils.clamp(dt, 0, 0.1)
    // Gentle ease-in at departure and gentle deceleration arriving at the Altar.
    const ease =
      this.progress < 0.05
        ? 0.48 + 0.52 * (this.progress / 0.05)
        : this.progress > 0.9
          ? 0.35 + 0.65 * ((1 - this.progress) / 0.1)
          : 1
    this.elapsed = Math.min(this.duration, this.elapsed + step * ease)
    this.progress = T.MathUtils.clamp(this.elapsed / this.duration, 0, 1)
    this.sampleAt(this.progress)

    const yaw = Math.atan2(this.tan.x, this.tan.z)
    let yawRate = 0
    if (this.hasYaw && step > 1e-5) {
      let delta = yaw - this.prevYaw
      if (delta > Math.PI) delta -= Math.PI * 2
      else if (delta < -Math.PI) delta += Math.PI * 2
      yawRate = Math.abs(delta) / step
    }
    this.prevYaw = yaw
    this.hasYaw = true

    const maxVignette = this.speedMode === 'gentle' ? 0.26 : 0.42
    const targetVignette = T.MathUtils.clamp(yawRate * 1.15, 0, maxVignette)
    this.vignette = T.MathUtils.damp(this.vignette, this.progress >= 1 ? 0 : targetVignette, 5.5, step)

    this.result.progress = this.progress
    this.result.vignetteStrength = T.MathUtils.clamp(this.vignette, 0, 0.45)
    this.result.finished = this.progress >= 1 - 1e-6
    return this.result
  }

  getMaxAbsRollRadians() {
    return this.maxAbsRoll
  }
}

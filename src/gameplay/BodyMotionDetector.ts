import * as T from 'three'
import {
  COMFORT_STORAGE_KEY_V2,
  V2_PHASE1_CONFIG,
  V2_PHASE2_CONFIG,
  type BodyMotionSnapshot,
  type ComfortSettingsV2,
  type VirtualBodyInput,
} from '../types/contracts-v2'

type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const UP = new T.Vector3(0, 1, 0)

/**
 * 轻体感互动基座 + 舒适/坐姿模式检测器（全程 Zero-GC）。
 *
 * - 真实体感：低头下蹲（headDeltaY <= -0.22m）、左右侧身（|side| >= 0.16m）、
 *   原地轻跳（headDeltaY >= 0.14m 或瞬时上跃）、探头窥视裂隙盲区死角；
 * - 舒适/坐姿模式：开启后自动映射手柄按键/摇杆或桌面快捷键，
 *   提供平滑虚拟下蹲/侧身/跳跃位移，确保坐姿玩家享有 100% 闪避与灵感充能判定。
 */
export class BodyMotionDetector {
  private calibrated = false
  private baselineEyeY = 1.52
  private baselineX = 0
  private baselineZ = 0
  private prevEyeY = 1.52
  private headDeltaY = 0
  private headDeltaSide = 0
  private duckActive = false
  private hopActive = false
  private hopGrace = 0
  private virtualHopTime = 0
  private prevVirtualHop = false
  private leanDir: -1 | 0 | 1 = 0
  private peekHold = 0
  private peekActive = false
  private dodgeBuff = 0
  private dodges = 0
  private seated = false
  private virtualY = 0
  private virtualSide = 0

  private forward = new T.Vector3(0, 0, -1)
  private right = new T.Vector3(1, 0, 0)
  private delta = new T.Vector3()
  private portalOffset = new T.Vector3()
  private readonly store?: KeyValue

  private readonly snap: {
    calibrated: boolean
    baselineEyeY: number
    headDeltaY: number
    headDeltaSide: number
    isDucking: boolean
    isHopping: boolean
    leanDir: -1 | 0 | 1
    isPeeking: boolean
    dodgeBuffTimer: number
    dodgeCount: number
    seatedMode: boolean
    virtualOffsetY: number
    virtualOffsetSide: number
  } = {
    calibrated: false,
    baselineEyeY: 1.52,
    headDeltaY: 0,
    headDeltaSide: 0,
    isDucking: false,
    isHopping: false,
    leanDir: 0,
    isPeeking: false,
    dodgeBuffTimer: 0,
    dodgeCount: 0,
    seatedMode: false,
    virtualOffsetY: 0,
    virtualOffsetSide: 0,
  }

  constructor(store?: KeyValue) {
    this.store = store
    this.loadSettings()
  }

  get seatedMode() {
    return this.seated
  }

  get dodgeBuffTimer() {
    return this.dodgeBuff
  }

  get hasDodgeCrit() {
    return this.dodgeBuff > 0
  }

  get isDucking() {
    return this.duckActive
  }

  get isHopping() {
    return this.hopActive
  }

  get leanDirection() {
    return this.leanDir
  }

  get isPeeking() {
    return this.peekActive
  }

  get virtualOffsetY() {
    return this.virtualY
  }

  get virtualOffsetSide() {
    return this.virtualSide
  }

  loadSettings(): ComfortSettingsV2 {
    try {
      const storage = this.store ?? (typeof window !== 'undefined' ? window.localStorage : undefined)
      const raw = storage?.getItem(COMFORT_STORAGE_KEY_V2)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ComfortSettingsV2>
        if (typeof parsed?.seatedMode === 'boolean') this.seated = parsed.seatedMode
      }
    } catch {
      /* session-only fallback */
    }
    this.syncSnap()
    return { seatedMode: this.seated }
  }

  setSeatedMode(enabled: boolean) {
    this.seated = !!enabled
    try {
      const storage = this.store ?? (typeof window !== 'undefined' ? window.localStorage : undefined)
      storage?.setItem(COMFORT_STORAGE_KEY_V2, JSON.stringify({ seatedMode: this.seated }))
    } catch {
      /* ignore storage errors */
    }
    this.syncSnap()
    return this.seated
  }

  toggleSeatedMode() {
    return this.setSeatedMode(!this.seated)
  }

  recalibrate(eyePos: T.Vector3) {
    if (eyePos.y <= 0.25) return
    this.calibrated = true
    this.baselineEyeY = eyePos.y
    this.prevEyeY = eyePos.y
    this.baselineX = eyePos.x
    this.baselineZ = eyePos.z
    this.headDeltaY = 0
    this.headDeltaSide = 0
    this.syncSnap()
  }

  reset() {
    this.calibrated = false
    this.headDeltaY = 0
    this.headDeltaSide = 0
    this.duckActive = false
    this.hopActive = false
    this.hopGrace = 0
    this.virtualHopTime = 0
    this.prevVirtualHop = false
    this.leanDir = 0
    this.peekHold = 0
    this.peekActive = false
    this.dodgeBuff = 0
    this.virtualY = 0
    this.virtualSide = 0
    this.syncSnap()
  }

  dodgeChronoLevel: 0 | 1 | 2 = 0

  triggerDodgeInspiration() {
    this.dodgeBuff = V2_PHASE2_CONFIG.DODGE_CHRONO_SECONDS[this.dodgeChronoLevel] ?? V2_PHASE1_CONFIG.DODGE_INSPIRE_SECONDS
    this.dodges++
    this.syncSnap()
  }

  consumeDodgeCrit() {
    if (this.dodgeBuff <= 0) return false
    this.dodgeBuff = 0
    this.syncSnap()
    return true
  }

  snapshot(): BodyMotionSnapshot {
    this.syncSnap()
    return this.snap
  }

  private syncSnap() {
    this.snap.calibrated = this.calibrated
    this.snap.baselineEyeY = this.baselineEyeY
    this.snap.headDeltaY = this.headDeltaY
    this.snap.headDeltaSide = this.headDeltaSide
    this.snap.isDucking = this.duckActive
    this.snap.isHopping = this.hopActive
    this.snap.leanDir = this.leanDir
    this.snap.isPeeking = this.peekActive
    this.snap.dodgeBuffTimer = this.dodgeBuff
    this.snap.dodgeCount = this.dodges
    this.snap.seatedMode = this.seated
    this.snap.virtualOffsetY = this.virtualY
    this.snap.virtualOffsetSide = this.virtualSide
  }

  /**
   * 帧更新：综合真实头显位移与坐姿/桌面虚拟输入，输出实时下蹲/侧身/轻跳/探头状态。
   */
  update(
    dt: number,
    eyePos: T.Vector3,
    eyeForward: T.Vector3,
    virtualInput: VirtualBodyInput | null,
    portalCenter: T.Vector3 | null,
    portalNormal: T.Vector3 | null,
    portalRadius: number,
  ): BodyMotionSnapshot {
    if (dt <= 0 || dt > 0.12) {
      this.syncSnap()
      return this.snap
    }
    this.dodgeBuff = Math.max(0, this.dodgeBuff - dt)

    if (!this.calibrated && eyePos.y > 0.25) {
      this.calibrated = true
      this.baselineEyeY = eyePos.y
      this.prevEyeY = eyePos.y
      this.baselineX = eyePos.x
      this.baselineZ = eyePos.z
    }

    // Horizontal facing basis for lateral lean detection.
    this.forward.set(eyeForward.x, 0, eyeForward.z)
    if (this.forward.lengthSq() < 0.001) this.forward.set(0, 0, -1)
    this.forward.normalize()
    this.right.crossVectors(this.forward, UP).normalize()

    // Virtual hop arc for Comfort/Seated Mode (or desktop Shift key).
    const vDuck = !!virtualInput?.duck
    const vHopPressed = !!virtualInput?.hop
    const vLean = virtualInput?.lean ?? 0
    const vPeek = !!virtualInput?.peek

    if (vHopPressed && !this.prevVirtualHop && this.virtualHopTime <= 0) {
      this.virtualHopTime = 0.5
    }
    this.prevVirtualHop = vHopPressed

    let virtualHopArc = 0
    if (this.virtualHopTime > 0) {
      this.virtualHopTime = Math.max(0, this.virtualHopTime - dt)
      const u = 1 - this.virtualHopTime / 0.5
      virtualHopArc = Math.sin(Math.PI * u) * 0.34
    }

    const targetVirtualY = virtualHopArc > 0.01 ? virtualHopArc : vDuck ? -0.34 : 0
    this.virtualY = T.MathUtils.damp(this.virtualY, targetVirtualY, 16, dt)
    this.virtualSide = T.MathUtils.damp(this.virtualSide, vLean * 0.28, 14, dt)

    // Physical head displacement relative to calibrated baseline.
    const rawDeltaY = this.calibrated ? eyePos.y - this.baselineEyeY : 0
    const velY = this.calibrated ? (eyePos.y - this.prevEyeY) / dt : 0
    this.prevEyeY = eyePos.y

    this.delta.set(eyePos.x - this.baselineX, 0, eyePos.z - this.baselineZ)
    const rawDeltaSide = this.calibrated ? this.delta.dot(this.right) : 0

    // Combine physical motion + seated virtual motion.
    this.headDeltaY = rawDeltaY + this.virtualY
    this.headDeltaSide = rawDeltaSide + this.virtualSide

    // Slowly re-center baseline ONLY when resting neutrally without virtual override.
    if (
      this.calibrated &&
      !vDuck &&
      this.virtualHopTime <= 0 &&
      Math.abs(rawDeltaY) < 0.09 &&
      Math.abs(velY) < 0.25
    ) {
      this.baselineEyeY = T.MathUtils.lerp(this.baselineEyeY, eyePos.y, Math.min(1, dt * 0.22))
    }
    if (this.calibrated && vLean === 0) {
      const adapt = Math.abs(rawDeltaSide) < 0.1 ? dt * 0.9 : dt * 0.18
      this.baselineX = T.MathUtils.lerp(this.baselineX, eyePos.x, Math.min(1, adapt))
      this.baselineZ = T.MathUtils.lerp(this.baselineZ, eyePos.z, Math.min(1, adapt))
    }

    // 1. Duck detection (with hysteresis)
    const duckEnter = V2_PHASE1_CONFIG.DUCK_DELTA_Y
    const duckExit = duckEnter * 0.62
    this.duckActive = vDuck || (this.duckActive ? this.headDeltaY <= duckExit : this.headDeltaY <= duckEnter)

    // 2. Light Hop detection (>= 14cm physical rise, upward jump impulse, or seated hop button)
    const hopEnter = V2_PHASE1_CONFIG.HOP_DELTA_Y
    const physicalHop = rawDeltaY >= hopEnter || (velY >= 0.65 && rawDeltaY >= 0.08)
    const virtualHop = this.virtualHopTime > 0.04
    if (physicalHop || virtualHop) {
      this.hopGrace = Math.max(this.hopGrace, physicalHop ? 0.42 : 0.16)
    } else {
      this.hopGrace = Math.max(0, this.hopGrace - dt)
    }
    this.hopActive = physicalHop || virtualHop || this.hopGrace > 0

    // 3. Side Lean Dodge detection (with hysteresis)
    const leanEnter = V2_PHASE1_CONFIG.LEAN_DELTA_X
    const leanExit = leanEnter * 0.6
    if (vLean !== 0) {
      this.leanDir = vLean
    } else if (this.leanDir === -1) {
      this.leanDir = this.headDeltaSide <= -leanExit ? -1 : this.headDeltaSide >= leanEnter ? 1 : 0
    } else if (this.leanDir === 1) {
      this.leanDir = this.headDeltaSide >= leanExit ? 1 : this.headDeltaSide <= -leanEnter ? -1 : 0
    } else {
      this.leanDir = this.headDeltaSide <= -leanEnter ? -1 : this.headDeltaSide >= leanEnter ? 1 : 0
    }

    // 4. Peek detection (lean/move closer and offset off-axis near an open portal rim)
    let peekingNow = vPeek
    if (!peekingNow && portalCenter && portalNormal && portalRadius > 0.1) {
      this.portalOffset.subVectors(eyePos, portalCenter)
      const planeDist = this.portalOffset.dot(portalNormal)
      this.portalOffset.addScaledVector(portalNormal, -planeDist)
      const lateral = this.portalOffset.length()
      // Player leans closer to the rift aperture and off-center to peer into inner blind-spot nooks.
      if (planeDist > 0.12 && planeDist < 1.95 && lateral >= Math.min(0.28, portalRadius * 0.25)) {
        peekingNow = true
      }
    }
    if (peekingNow) {
      this.peekHold = Math.min(1, this.peekHold + dt)
    } else {
      this.peekHold = Math.max(0, this.peekHold - dt * 2.5)
    }
    this.peekActive = this.peekHold >= 0.18

    this.syncSnap()
    return this.snap
  }
}

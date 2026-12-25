import {
  V2_PHASE1_CONFIG,
  type LightPhase,
  type TideSnapshot,
} from '../types/contracts-v2'

export const TIDE_FIRST_INTERVAL = 12.0
export const TIDE_CYCLE_INTERVAL = 18.0

/**
 * 洞穴定时明暗潮汐引擎（全程 Zero-GC）。
 *
 * 在进阶场景（地面雾霭深井、天花板午夜星穹）中周期运转：
 * 1) 提前 3 秒进入呼吸预警（裂隙边缘光环呼吸 + 低鸣提示）；
 * 2) 归零瞬间自动翻转开灯 ☀ / 关灯 🌙 相态，并开启 10 秒「潮汐闪现矿」高光窗口；
 * 3) 支持玩家随时主动切相，主动切相不会打断潮汐节律。
 */
export class LightPhaseTide {
  private enabled = false
  private phase: LightPhase = 'day'
  private countdown = TIDE_FIRST_INTERVAL
  private flashWindow = 0
  private cycleCount = 0
  private warningSec = -1

  onWarningTick: ((secondsLeft: number) => void) | null = null
  onFlip: ((nextPhase: LightPhase, cycleCount: number) => void) | null = null

  private readonly snap: {
    enabled: boolean
    phase: LightPhase
    countdown: number
    warning: boolean
    warningProgress: number
    flashWindow: number
    cycleCount: number
  } = {
    enabled: false,
    phase: 'day',
    countdown: TIDE_FIRST_INTERVAL,
    warning: false,
    warningProgress: 0,
    flashWindow: 0,
    cycleCount: 0,
  }

  get currentPhase() {
    return this.phase
  }

  get isEnabled() {
    return this.enabled
  }

  get isWarning() {
    return this.enabled && this.countdown <= V2_PHASE1_CONFIG.TIDE_WARNING_SECONDS
  }

  get warningProgress() {
    if (!this.isWarning) return 0
    return Math.max(0, Math.min(1, 1 - this.countdown / V2_PHASE1_CONFIG.TIDE_WARNING_SECONDS))
  }

  get isFlashActive() {
    return this.flashWindow > 0
  }

  get countdownSeconds() {
    return this.countdown
  }

  configure(enabled: boolean, initialPhase: LightPhase, firstInterval = TIDE_FIRST_INTERVAL) {
    this.enabled = enabled
    this.phase = initialPhase
    this.countdown = firstInterval
    this.flashWindow = 0
    this.warningSec = -1
    this.syncSnap()
  }

  setPhase(phase: LightPhase) {
    this.phase = phase
    this.syncSnap()
  }

  togglePhase(): LightPhase {
    this.phase = this.phase === 'day' ? 'night' : 'day'
    this.syncSnap()
    return this.phase
  }

  reset(initialPhase: LightPhase = 'day') {
    this.enabled = false
    this.phase = initialPhase
    this.countdown = TIDE_FIRST_INTERVAL
    this.flashWindow = 0
    this.cycleCount = 0
    this.warningSec = -1
    this.syncSnap()
  }

  /** 手动立即触发一次潮汐翻转（供测试与进阶事件使用） */
  triggerFlipNow() {
    this.phase = this.phase === 'day' ? 'night' : 'day'
    this.cycleCount++
    this.countdown = TIDE_CYCLE_INTERVAL
    this.flashWindow = V2_PHASE1_CONFIG.TIDE_FLASH_WINDOW_SECONDS
    this.warningSec = -1
    this.syncSnap()
    this.onFlip?.(this.phase, this.cycleCount)
  }

  update(dt: number): TideSnapshot {
    if (dt <= 0) {
      this.syncSnap()
      return this.snap
    }
    if (this.flashWindow > 0) {
      this.flashWindow = Math.max(0, this.flashWindow - dt)
    }
    if (this.enabled) {
      this.countdown -= dt
      if (this.countdown <= 0) {
        this.triggerFlipNow()
        return this.snap
      }
      if (this.countdown <= V2_PHASE1_CONFIG.TIDE_WARNING_SECONDS) {
        const sec = Math.ceil(this.countdown)
        if (sec !== this.warningSec && sec >= 1 && sec <= 3) {
          this.warningSec = sec
          this.onWarningTick?.(sec)
        }
      } else {
        this.warningSec = -1
      }
    }
    this.syncSnap()
    return this.snap
  }

  snapshot(): TideSnapshot {
    this.syncSnap()
    return this.snap
  }

  private syncSnap() {
    this.snap.enabled = this.enabled
    this.snap.phase = this.phase
    this.snap.countdown = this.countdown
    this.snap.warning = this.isWarning
    this.snap.warningProgress = this.warningProgress
    this.snap.flashWindow = this.flashWindow
    this.snap.cycleCount = this.cycleCount
  }
}

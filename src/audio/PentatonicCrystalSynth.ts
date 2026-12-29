import {
  GEM_IDS,
  type GemId,
  type HandSide,
  type ToolTier,
  type IAudioHapticsFeedback,
  type SurfaceKind,
} from '../types/contracts'
import type { LightPhase } from '../types/contracts-v2'

export const NOTES = [523.25, 587.33, 659.25, 783.99, 880] as const
const ignore = () => {}
type Actuator = {
  pulse?: (value: number, ms: number) => Promise<unknown> | void
  playEffect?: (effect: GamepadHapticEffectType, options: GamepadEffectParameters) => Promise<unknown> | void
}
// The optional dual-rumble fallback shares immutable parameter objects.
const rumbles: Record<number, GamepadEffectParameters> = {}
for (const [level, ms] of [
  [0.18, 28],
  [0.24, 24],
  [0.28, 26],
  [0.35, 30],
  [0.38, 34],
  [0.48, 45],
  [0.58, 46],
  [0.65, 95],
  [0.68, 48],
  [0.78, 75],
  [0.85, 110],
  [0.88, 92],
  [1, 120],
] as const) {
  rumbles[ms] = { duration: ms, startDelay: 0, weakMagnitude: level, strongMagnitude: level }
}
type Controller = {
  hapticActuators?: readonly Actuator[]
  vibrationActuator?: Actuator | null
}
function buzz(controller: Controller | null, level: number, ms: number) {
  if (!controller) return
  try {
    const first = controller.hapticActuators?.[0]
    const a = first?.pulse || first?.playEffect ? first : controller.vibrationActuator
    if (a?.pulse) a.pulse(level, ms)?.catch(ignore)
    else a?.playEffect?.('dual-rumble', rumbles[ms] ?? rumbles[45]!)?.catch(ignore)
  } catch {
    /* Runtimes may remove haptics between two frames. */
  }
}

class Voice {
  readonly sound: OscillatorNode
  readonly gain: GainNode
  constructor(ctx: AudioContext, output: GainNode) {
    this.gain = ctx.createGain()
    this.gain.gain.value = 0
    this.gain.connect(output)
    this.sound = ctx.createOscillator()
    this.sound.connect(this.gain)
    this.sound.start()
  }
  play(time: number, freq: number, volume: number, duration: number, attack: number, bend: number) {
    const f = this.sound.frequency,
      a = this.gain.gain
    f.cancelScheduledValues(time)
    f.setValueAtTime(freq, time)
    if (bend !== 1) f.exponentialRampToValueAtTime(freq * bend, time + duration * 0.65)
    a.cancelScheduledValues(time)
    a.setValueAtTime(0, time)
    a.linearRampToValueAtTime(volume, time + attack)
    a.exponentialRampToValueAtTime(0.00005, time + duration)
    a.setValueAtTime(0, time + duration + 0.01)
  }
}

export class PentatonicCrystalSynth implements IAudioHapticsFeedback {
  private ctx?: AudioContext
  private voices: Voice[] = []
  private index = 0
  private controllers: Record<HandSide, Controller | null> = { left: null, right: null }
  private doublePulse: Partial<Record<HandSide, ReturnType<typeof setTimeout>>> = {}
  private rebound = () => buzz(this.controllers.right, 0.85, 110)
  private reboundLeft = () => buzz(this.controllers.left, 0.85, 110)

  setController(side: HandSide, controller: Controller | null) {
    if (!controller && this.controllers[side]) clearTimeout(this.doublePulse[side])
    this.controllers[side] = controller
  }

  async unlockFromGesture() {
    try {
      if (!this.ctx) {
        if (!globalThis.AudioContext) return
        const ctx = new AudioContext()
        const mix = ctx.createGain()
        mix.gain.value = 0.46
        mix.connect(ctx.destination)
        this.voices = Array.from({ length: 24 }, () => new Voice(ctx, mix))
        this.ctx = ctx
      }
      if (this.ctx.state !== 'running') await this.ctx.resume()
    } catch {
      /* Audio is optional in private or muted browser sessions. */
    }
  }

  private tone(hz: number, level: number, life: number, delay = 0, attack = 0.004, bend = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return
    const voice = this.voices[this.index++ % this.voices.length]!
    voice.play(this.ctx.currentTime + delay, hz, level, life, attack, bend)
  }

  playStrike(comboStep: number, fractured: boolean, hand: HandSide) {
    const f = NOTES[Math.max(0, comboStep | 0) % 5]!
    this.tone(f, 0.24, 0.63)
    this.tone(f * 2.013, 0.09, 0.38, 0.002)
    this.tone(f * 3.79, 0.042, 0.16)
    this.tone(236, 0.2, 0.068, 0, 0.001, 0.34)
    this.tone(1184, 0.064, 0.043, 0, 0.001, 0.15)
    if (fractured) {
      this.tone(f * 1.25, 0.13, 1.45, 0.025)
      this.tone(f * 1.5, 0.12, 1.63, 0.068)
      this.tone(f * 2, 0.093, 1.49, 0.104)
      this.tone(f * 2.5, 0.043, 0.74, 0.19)
      this.tone(f * 3, 0.034, 0.59, 0.274)
      buzz(this.controllers[hand], 1, 120)
      clearTimeout(this.doublePulse[hand])
      if (this.controllers[hand])
        this.doublePulse[hand] = setTimeout(hand === 'left' ? this.reboundLeft : this.rebound, 130)
    } else buzz(this.controllers[hand], 0.78, 75)
  }

  playGemCollect(chainIndex: number, gemId: GemId, hand: HandSide) {
    const raw = Math.max(0, chainIndex | 0)
    const step = raw % 10
    const f = NOTES[step % 5]! * (step >= 5 ? 2 : 1)
    this.tone(f, 0.17, 0.72, 0, 0.008)
    this.tone(f * 2, 0.054, 0.52, 0.01)
    this.tone(f * 1.5, 0.06 + 0.004 * GEM_IDS.indexOf(gemId), 0.85, 0.042)
    if (raw >= 6) buzz(this.controllers[hand], 0.68, 48)
    else if (raw >= 3) buzz(this.controllers[hand], 0.58, 46)
    else buzz(this.controllers[hand], 0.48, 45)
  }

  pulseSwing() {
    buzz(this.controllers.right, 0.35, 30)
  }

  playChargeReady() {
    this.tone(783.99, 0.11, 0.34, 0, 0.004, 1.12)
    this.tone(1174.66, 0.06, 0.42, 0.03, 0.006, 1)
    buzz(this.controllers.right, 0.28, 26)
  }

  playCatch(chain: number) {
    const f = NOTES[Math.max(0, chain | 0) % 5]! * 1.5
    this.tone(f, 0.12, 0.26, 0, 0.003, 1.08)
    this.tone(f * 1.5, 0.06, 0.32, 0.018, 0.004, 1)
    buzz(this.controllers.right, 0.38, 34)
  }

  playParry() {
    this.tone(659.25, 0.22, 0.85, 0, 0.002, 1.25)
    this.tone(987.77, 0.15, 0.92, 0.018, 0.003, 1.12)
    this.tone(1318.51, 0.11, 0.98, 0.042, 0.004, 1)
    buzz(this.controllers.right, 0.88, 92)
  }

  playPhaseSwitch(phase: LightPhase) {
    if (phase === 'day') {
      this.tone(523.25, 0.13, 0.68, 0, 0.01, 1.06)
      this.tone(659.25, 0.11, 0.72, 0.05, 0.01, 1)
      this.tone(783.99, 0.09, 0.82, 0.1, 0.01, 1)
    } else {
      this.tone(659.25, 0.12, 0.76, 0, 0.012, 0.94)
      this.tone(493.88, 0.11, 0.82, 0.055, 0.012, 1)
      this.tone(392.0, 0.1, 0.92, 0.11, 0.015, 1)
    }
    buzz(this.controllers.left, 0.28, 26)
  }

  playTideWarning(secondsLeft: number) {
    const f = secondsLeft <= 1 ? 146.83 : secondsLeft === 2 ? 130.81 : 110.0
    this.tone(f, 0.14, 0.62, 0, 0.04, 1.08)
    this.tone(f * 2, 0.06, 0.55, 0.03, 0.03, 1)
    buzz(this.controllers.left, 0.18, 28)
    buzz(this.controllers.right, 0.18, 28)
  }

  playDodgeInspire() {
    this.tone(587.33, 0.13, 0.45, 0, 0.005, 1.2)
    this.tone(880.0, 0.11, 0.55, 0.04, 0.005, 1.12)
    this.tone(1174.66, 0.09, 0.62, 0.08, 0.005, 1)
    buzz(this.controllers.left, 0.35, 30)
    buzz(this.controllers.right, 0.35, 30)
  }

  playArmorBounce() {
    this.tone(246.94, 0.14, 0.18, 0, 0.002, 0.74)
    this.tone(369.99, 0.06, 0.14, 0.01, 0.002, 0.82)
    buzz(this.controllers.right, 0.24, 24)
  }

  playPeekFound() {
    this.tone(659.25, 0.12, 0.55, 0, 0.006, 1)
    this.tone(783.99, 0.11, 0.62, 0.06, 0.006, 1)
    this.tone(1046.5, 0.1, 0.78, 0.12, 0.006, 1)
    buzz(this.controllers.right, 0.28, 26)
  }

  playPulse(tier: ToolTier) {
    const f = tier === 2 ? 880 : 659.25
    this.tone(f, 0.128, 0.21, 0, 0.003, 1.42)
    this.tone(f * 1.5, 0.073, 0.27, 0.016, 0.005, 1.16)
    this.tone(f * 0.5, 0.052, 0.11, 0, 0.002, 0.68)
    buzz(this.controllers.left, 0.35, 30)
  }

  playGrappleCast() {
    this.tone(392, 0.095, 0.24, 0, 0.005, 1.55)
    this.tone(783.99, 0.062, 0.28, 0.018, 0.008, 1.24)
    buzz(this.controllers.left, 0.35, 30)
  }

  playFinaleChord() {
    buzz(this.controllers.left, 0.85, 110)
    buzz(this.controllers.right, 0.85, 110)
    this.tone(261.625, 0.16, 3.6, 0, 0.04)
    this.tone(392, 0.14, 3.4, 0.06, 0.04)
    this.tone(523.25, 0.15, 3.2, 0.12, 0.03)
    this.tone(659.25, 0.13, 3.0, 0.2, 0.03)
    this.tone(783.99, 0.12, 2.8, 0.28, 0.03)
    this.tone(1046.5, 0.11, 2.6, 0.36, 0.04)
  }

  playPortalOpen(surface: SurfaceKind) {
    buzz(this.controllers.right, 0.65, 95)
    buzz(this.controllers.left, 0.65, 95)
    const f = surface === 'floor' ? 98 : surface === 'ceiling' ? 392 : surface === 'desk' ? 261.625 : 130.8125
    this.tone(f, 0.15, 3.8, 0, 0.28)
    this.tone(f * 1.5, 0.12, 2.1, 0.09, 0.17)
    this.tone(f * 2.004, 0.106, 2.4, 0.15, 0.13)
    this.tone(f * 3, 0.078, 2.6, 0.24, 0.22)
    this.tone(f * 4, 0.051, 1.7, 0.34, 0.12)
  }

  pulseDrawStroke(hand: HandSide) {
    buzz(this.controllers[hand], 0.18, 28)
  }

  // ---- V3 Stage A tactile audio & haptics (all Zero-GC) ----

  playSonarPulse() {
    this.tone(293.66, 0.11, 0.36, 0, 0.008, 1.45)
    this.tone(587.33, 0.075, 0.42, 0.015, 0.008, 1.18)
    buzz(this.controllers.left, 0.24, 24)
  }

  playSonarEcho(rarityTier: number) {
    // 0=empty rock thud, 1=common/rare hollow chime, 2=exotic/geode bright echo, 3=secret wall/legendary bell
    if (rarityTier <= 0) {
      this.tone(138.59, 0.09, 0.24, 0, 0.005, 0.78)
      buzz(this.controllers.left, 0.18, 28)
      return
    }
    const base = rarityTier >= 3 ? 880 : rarityTier === 2 ? 783.99 : 659.25
    this.tone(base, 0.13, 0.56, 0, 0.005, 1.03)
    this.tone(base * 1.5, 0.08, 0.68, 0.035, 0.006, 1)
    if (rarityTier >= 3) {
      this.tone(base * 2, 0.06, 0.85, 0.07, 0.008, 1)
      buzz(this.controllers.left, 0.68, 48)
    } else if (rarityTier === 2) {
      buzz(this.controllers.left, 0.48, 45)
    } else {
      buzz(this.controllers.left, 0.28, 26)
    }
  }

  playRockShellCrack(brokenWall = false) {
    this.tone(128, 0.24, 0.14, 0, 0.001, 0.42)
    this.tone(264, 0.16, 0.11, 0.008, 0.001, 0.55)
    this.tone(brokenWall ? 523.25 : 440, 0.12, 0.48, 0.02, 0.004, 1.06)
    if (brokenWall) {
      this.tone(659.25, 0.11, 0.72, 0.055, 0.006, 1)
      this.tone(783.99, 0.1, 0.92, 0.1, 0.008, 1)
      buzz(this.controllers.right, 1, 120)
    } else {
      buzz(this.controllers.right, 0.78, 75)
    }
  }

  playTugTension(tension: number) {
    const f = 196 + tension * 220
    this.tone(f, 0.055 + 0.04 * tension, 0.11, 0, 0.004, 1.09)
    buzz(this.controllers.left, tension > 0.65 ? 0.58 : 0.28, tension > 0.65 ? 46 : 26)
  }

  playTugRip() {
    this.tone(164.81, 0.2, 0.18, 0, 0.002, 1.95)
    this.tone(523.25, 0.15, 0.58, 0.03, 0.004, 1.15)
    this.tone(783.99, 0.12, 0.76, 0.07, 0.005, 1)
    buzz(this.controllers.left, 0.88, 92)
  }

  playGeodeCrack(stage: 1 | 2) {
    if (stage === 1) {
      this.tone(146.83, 0.24, 0.13, 0, 0.001, 0.45)
      this.tone(587.33, 0.16, 0.68, 0.015, 0.003, 1.12)
      this.tone(880, 0.11, 0.82, 0.045, 0.005, 1)
      buzz(this.controllers.right, 0.78, 75)
    } else {
      this.tone(130.81, 0.22, 0.16, 0, 0.001, 0.5)
      this.tone(523.25, 0.18, 1.4, 0.015, 0.004, 1)
      this.tone(659.25, 0.15, 1.5, 0.055, 0.004, 1)
      this.tone(783.99, 0.14, 1.6, 0.095, 0.005, 1)
      this.tone(1046.5, 0.13, 1.8, 0.14, 0.006, 1)
      buzz(this.controllers.right, 1, 120)
    }
  }

  playDustBrush(progress: number) {
    const idx = Math.min(4, Math.floor(progress * 5))
    const f = NOTES[idx]! * 1.5
    this.tone(1480 + progress * 420, 0.042, 0.085, 0, 0.006, 0.72)
    this.tone(f, 0.095, 0.36, 0.01, 0.006, 1.04)
    buzz(this.controllers.right, 0.18, 28)
  }

  playLanternClick(phase: LightPhase) {
    // Crisp mechanical brass latch click + warm/cool resonant chime!
    this.tone(1120, 0.12, 0.035, 0, 0.001, 0.48)
    this.tone(420, 0.11, 0.048, 0.012, 0.001, 0.65)
    this.playPhaseSwitch(phase)
    buzz(this.controllers.right, 0.35, 30)
  }

  playThiefEvent(kind: 'steal' | 'stun' | 'caught') {
    if (kind === 'steal') {
      this.tone(698.46, 0.09, 0.14, 0, 0.004, 1.25)
      this.tone(830.61, 0.08, 0.16, 0.07, 0.004, 0.88)
    } else if (kind === 'stun') {
      this.tone(880, 0.18, 0.45, 0, 0.002, 0.64)
      this.tone(1174.66, 0.14, 0.56, 0.03, 0.003, 1.15)
      this.tone(1318.51, 0.1, 0.68, 0.07, 0.004, 1)
      buzz(this.controllers.left, 0.48, 45)
      buzz(this.controllers.right, 0.48, 45)
    } else {
      this.playFinaleChord()
    }
  }

  playCompanionChirp(mood: 'hint' | 'happy' | 'fetch') {
    if (mood === 'happy') {
      this.tone(783.99, 0.11, 0.24, 0, 0.004, 1.18)
      this.tone(1046.5, 0.11, 0.32, 0.06, 0.004, 1.15)
      this.tone(1318.51, 0.09, 0.44, 0.12, 0.005, 1)
      buzz(this.controllers.right, 0.24, 24)
    } else if (mood === 'fetch') {
      this.tone(659.25, 0.09, 0.24, 0, 0.005, 1.12)
      this.tone(880, 0.09, 0.32, 0.055, 0.005, 1)
    } else {
      this.tone(987.77, 0.06, 0.22, 0, 0.006, 1.08)
    }
  }
}

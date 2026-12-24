import {
  GEM_IDS,
  type GemId,
  type HandSide,
  type ToolTier,
  type IAudioHapticsFeedback,
  type SurfaceKind,
} from '../types/contracts'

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
  [0.35, 30],
  [0.78, 75],
  [1, 120],
  [0.85, 110],
  [0.48, 45],
  [0.65, 95],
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
    else a?.playEffect?.('dual-rumble', rumbles[ms]!)?.catch(ignore)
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
    const step = Math.max(0, chainIndex | 0) % 10
    const f = NOTES[step % 5]! * (step >= 5 ? 2 : 1)
    this.tone(f, 0.17, 0.76, 0, 0.009)
    this.tone(f * 2, 0.054, 0.56, 0.01)
    this.tone(f * 1.5, 0.06 + 0.004 * GEM_IDS.indexOf(gemId), 0.92, 0.048)
    buzz(this.controllers[hand], 0.48, 45)
  }
  pulseSwing() {
    buzz(this.controllers.right, 0.35, 30)
  }
  playPulse(tier: ToolTier) {
    const f = tier === 2 ? 880 : 659.25
    this.tone(f, 0.128, 0.21, 0, 0.003, 1.42)
    this.tone(f * 1.5, 0.073, 0.27, 0.016, 0.005, 1.16)
    this.tone(f * 0.5, 0.052, 0.11, 0, 0.002, 0.68)
    buzz(this.controllers.left, 0.35, 30)
  }
  playGrappleCast() {
    this.tone(392, 0.095, 0.24, 0, 0.005, 1.48)
    this.tone(783.99, 0.055, 0.28, 0.02, 0.008, 1.18)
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
}

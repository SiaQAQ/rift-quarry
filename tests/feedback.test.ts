import { afterEach, expect, it, vi } from 'vitest'
import { PentatonicCrystalSynth, NOTES } from '../src/audio/PentatonicCrystalSynth'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('unlocks only on gesture, uses the five strike fundamentals, chord tails, ascending bells and portal tones', async () => {
  const pitch: number[] = [],
    levels: number[] = []
  const start = vi.fn(),
    resume = vi.fn()
  function param(log: number[]) {
    return {
      value: 0,
      cancelScheduledValues() {},
      setValueAtTime: (v: number) => log.push(v),
      exponentialRampToValueAtTime() {},
      linearRampToValueAtTime: (v: number) => log.push(v),
    }
  }
  class Context {
    state = 'suspended'
    currentTime = 1
    createGain() {
      return { gain: param(levels), connect() {} }
    }
    createOscillator() {
      return { frequency: param(pitch), connect() {}, start }
    }
    async resume() {
      this.state = 'running'
      resume()
    }
  }
  vi.stubGlobal('AudioContext', Context)
  const synth = new PentatonicCrystalSynth()
  synth.playStrike(0, false, 'right')
  expect(start).not.toHaveBeenCalled()
  await synth.unlockFromGesture()
  await synth.unlockFromGesture()
  expect(resume).toHaveBeenCalledOnce()
  expect(NOTES).toEqual([523.25, 587.33, 659.25, 783.99, 880])
  for (let i = 0; i < 6; i++) {
    pitch.length = 0
    synth.playStrike(i, i === 5, 'right')
    expect(pitch[0]).toBe(NOTES[i % 5])
    expect(pitch).toHaveLength(i === 5 ? 10 : 5)
  }
  for (let i = 0; i < 5; i++) {
    pitch.length = 0
    synth.playGemCollect(i, 'nebula_amethyst', 'left')
    expect(pitch[0]).toBe(NOTES[i])
  }
  pitch.length = 0
  for (const s of ['desk', 'wall', 'floor', 'ceiling'] as const) synth.playPortalOpen(s)
  expect(new Set([pitch[0], pitch[5], pitch[10], pitch[15]]).size).toBe(4)
  expect(Math.max(...levels)).toBeGreaterThan(0)
  expect(start).toHaveBeenCalledTimes(24)
})

it('uses the correct hand and schedules two discrete fracture pulses', () => {
  vi.useFakeTimers()
  const synth = new PentatonicCrystalSynth()
  const left = vi.fn(),
    right = vi.fn()
  synth.setController('left', { vibrationActuator: { pulse: left } })
  synth.setController('right', { hapticActuators: [{ pulse: right }] })
  synth.pulseDrawStroke('right')
  synth.playStrike(1, false, 'right')
  synth.playStrike(2, true, 'right')
  synth.playGemCollect(1, 'aurora_emerald', 'left')
  expect(left.mock.calls).toEqual([[0.48, 45]])
  expect(right.mock.calls).toEqual([
    [0.18, 28],
    [0.78, 75],
    [1, 120],
  ])
  vi.advanceTimersByTime(129)
  expect(right).toHaveBeenCalledTimes(3)
  vi.advanceTimersByTime(1)
  expect(right.mock.calls[3]).toEqual([0.85, 110])
})
it('degrades gracefully without audio, haptics, or on disconnection', async () => {
  const s = new PentatonicCrystalSynth()
  await s.unlockFromGesture()
  s.playStrike(1, false, 'right')
  s.pulseDrawStroke('left')
  const playEffect = vi.fn().mockRejectedValue(Error('disconnected'))
  s.setController('left', { vibrationActuator: { playEffect } })
  s.playGemCollect(2, 'honey_citrine', 'left')
  expect(playEffect).toHaveBeenCalledWith(
    'dual-rumble',
    expect.objectContaining({ duration: 45, strongMagnitude: 0.48 }),
  )
  s.setController('right', {
    hapticActuators: [
      {
        pulse() {
          throw Error('disabled')
        },
      },
    ],
  })
  expect(() => s.playStrike(0, false, 'right')).not.toThrow()
})
it('pulses both hands on opening, distinguishes launch from hit, and allows overlapping rebounds', () => {
  vi.useFakeTimers()
  const a = new PentatonicCrystalSynth(),
    left = vi.fn(),
    right = vi.fn()
  a.setController('left', { hapticActuators: [{ pulse: left }] })
  a.setController('right', { vibrationActuator: { pulse: right } })
  a.playPortalOpen('floor')
  a.pulseSwing()
  a.playPulse(2)
  a.playStrike(1, true, 'left')
  a.playStrike(0, true, 'right')
  vi.advanceTimersByTime(130)
  for (const p of [left, right])
    expect(p.mock.calls).toEqual([
      [0.65, 95],
      [0.35, 30],
      [1, 120],
      [0.85, 110],
    ])
  a.playStrike(0, true, 'right')
  a.setController('right', null)
  a.setController('right', { vibrationActuator: { pulse: right } })
  vi.advanceTimersByTime(150)
  expect(right).toHaveBeenCalledTimes(5)
})
it('uses the vibration actuator if the browser reports an empty primary actuator', () => {
  const synth = new PentatonicCrystalSynth(),
    playEffect = vi.fn()
  synth.setController('right', { hapticActuators: [{}], vibrationActuator: { playEffect } })
  synth.pulseSwing()
  expect(playEffect).toHaveBeenCalledWith('dual-rumble', {
    duration: 30,
    startDelay: 0,
    weakMagnitude: 0.35,
    strongMagnitude: 0.35,
  })
})

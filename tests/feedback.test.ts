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
  expect(left.mock.calls).toEqual([[0.22, 25]])
  expect(right.mock.calls).toEqual([
    [0.08, 22],
    [0.45, 45],
    [0.75, 90],
  ])
  vi.advanceTimersByTime(126)
  expect(right.mock.calls[3]).toEqual([0.75, 90])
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
    expect.objectContaining({ duration: 25, strongMagnitude: 0.22 }),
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

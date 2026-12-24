import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { classify, FreehandCircleRecognizer } from '../src/spatial/FreehandCircleRecognizer'
import type { ICircleGestureRecognizer, Vec3Tuple } from '../src/types/contracts'

const viewer: Vec3Tuple = [0, 1.64, 2]
function stroke(
  y = 1.1,
  n: Vec3Tuple = [0, 0, 1],
  radius = 0.46,
  gap = 0,
  noise = 0,
  reverse = false,
  steps = 80,
) {
  const fit: ICircleGestureRecognizer = new FreehandCircleRecognizer()
  const normal = new Vector3(...n).normalize()
  const u = new Vector3().crossVectors(normal, new Vector3(1, 0, 0)).normalize()
  const v = new Vector3().crossVectors(normal, u)
  const p = new Vector3(),
    sample: [number, number, number] = [0, 0, 0]
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) ** 1.4 * (2 * Math.PI - gap) * (reverse ? -1 : 1)
    p.set(0.2, y, -0.6)
      .addScaledVector(u, radius * Math.cos(a) * (1 + noise * Math.sin(5 * a)))
      .addScaledVector(v, radius * Math.sin(a) * (1 - noise))
      .addScaledVector(normal, noise * 0.23 * Math.sin(7 * a))
    p.toArray(sample)
    if (i === 0) fit.beginStroke(sample)
    else fit.appendPoint(sample)
  }
  return fit.finishStroke(viewer[1], viewer)
}

describe('自由画圈 · local-floor', () => {
  it.each([
    [1.32, [0, 0, 1], 'wall'],
    [0.93, [0, 1, 0], 'desk'],
    [0.17, [0, 1, 0], 'floor'],
    [2.26, [0, -1, 0], 'ceiling'],
  ] as const)('height %f maps to %s', (y, n, kind) => {
    for (const reverse of [false, true]) {
      const r = stroke(y, n, 0.59, 0.22, 0, reverse)
      expect(r).toMatchObject({ accepted: true, surfaceKind: kind, snappedToPlane: false })
      expect(r.radius).toBeCloseTo(0.59, 6)
      expect(new Vector3(...r.center).distanceTo(new Vector3(0.2, y, -0.6))).toBeLessThan(1e-6)
      expect(new Vector3(...r.normal).dot(new Vector3(...n))).toBeCloseTo(1)
    }
  })
  it('handles slanted, wobbly and unevenly sampled ovals', () => {
    const r = stroke(1.34, [0.43, 0.32, 0.88], 0.61, 0.3, 0.11)
    expect(r.surfaceKind).toBe('wall')
    expect(r.accepted).toBe(true)
    expect(r.radius).toBeGreaterThan(0.53)
    expect(new Vector3(...r.normal).dot(new Vector3(0.43, 0.32, 0.88).normalize())).toBeGreaterThan(0.99)
    expect(stroke(0.82, [0.32, 0.93, -0.2], 0.4, 0.1, 0.047).surfaceKind).toBe('desk')
  })
  it('accepts imperfect open loops and overshoot spirals while rejecting short arcs and retraces', () => {
    // Open loop (~230° swept) and overshoot spiral (~420° swept) both succeed smoothly.
    expect(stroke(1, [0, 0, 1], 0.5, 2.2).accepted).toBe(true)
    expect(stroke(1, [0, 0, 1], 0.5, -1.2).accepted).toBe(true)
    // Short arc (< 180°) still cleanly declines as not_closed.
    expect(stroke(1, [0, 0, 1], 0.5, 3.6)).toMatchObject({ accepted: false, reason: 'not_closed' })
  })
  it('recognizes 8 cm radius and gently declines a tiny loop, clamping huge circles to 1.55 m', () => {
    expect(stroke(1, [0, 0, 1], 0.08).accepted).toBe(true)
    expect(stroke(1, [0, 0, 1], 0.075)).toMatchObject({ accepted: false, reason: 'too_small' })
    expect(stroke(1, [0, 0, 1], 14).radius).toBe(1.55)
  })
  it('supports very long traces and reuses the sample tuple safely', () => {
    expect(stroke(1, [0.1, 0.13, 1], 0.8, 0.01, 0, false, 6000).accepted).toBe(true)
  })
  it('declines short arcs and retraced semicircles even when the fitted end gap is small', () => {
    expect(stroke(1, [0, 0, 1], 0.61, 2 * Math.PI - 0.88)).toMatchObject({
      accepted: false,
      reason: 'not_closed',
    })
    const fit = new FreehandCircleRecognizer()
    fit.beginStroke([0.6, 1, 0])
    for (let i = 1; i <= 80; i++) {
      const a = (Math.PI * Math.min(i, 80 - i)) / 40
      fit.appendPoint([0.6 * Math.cos(a), 1 + 0.6 * Math.sin(a), 0])
    }
    expect(fit.finishStroke(1.6, viewer)).toMatchObject({ accepted: false, reason: 'not_closed' })
  })
  it('checks angle, floor, desk and raised gaze limits', () => {
    expect(stroke(0.48, [0, 1, 0]).surfaceKind).toBe('desk')
    expect(stroke(1.38, [0, 1, 0]).surfaceKind).toBe('desk')
    expect(classify(0.549, 0.2, 1.5)).toBe('wall')
    expect(classify(0.55, 0.479, 1.5)).toBe('floor')
    expect(classify(0.55, 0.48, 1.5)).toBe('desk')
    expect(classify(1, 1.38, 1.5)).toBe('desk')
    expect(classify(-0.55, 1.66, 1.8)).toBe('ceiling')
    expect(classify(-1, 1.59, 1.31)).toBe('ceiling')
  })
  it('does not throw on corrupt, repeated, empty, infinite or collinear input', () => {
    const fit = new FreehandCircleRecognizer()
    expect(fit.finishStroke(1.6, viewer).accepted).toBe(false)
    for (const v of [
      [NaN, Infinity, -Infinity],
      [1e300, 1e300, 1e300],
      [],
      null,
      [0, 0, 0],
      [Symbol(), 1, 0],
    ]) {
      const p = v as unknown as Vec3Tuple
      fit.beginStroke(p)
      for (let i = 0; i < 30; i++) fit.appendPoint(p)
      expect(fit.finishStroke(NaN, p).accepted).toBe(false)
    }
    fit.beginStroke([0, 0, 0])
    for (let i = 0; i < 25; i++) fit.appendPoint([i * 0.1, 1 * i, 2 * i])
    fit.appendPoint([0, 0, 0])
    expect(fit.finishStroke(1.5, viewer).accepted).toBe(false)
    fit.reset()
    fit.appendPoint(viewer)
    expect(fit.finishStroke(1.5, viewer).accepted).toBe(false)
  })
})

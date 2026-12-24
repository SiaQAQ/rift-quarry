import { Vector3 } from 'three'
import type {
  CircleGestureResult,
  ICircleGestureRecognizer,
  SurfaceKind,
  Vec3Tuple,
} from '../types/contracts'

export function classify(ny: number, y: number, head: number): SurfaceKind {
  // The fitted centroid and normal can drift a few ulps across an inclusive boundary.
  const epsilon = 1e-10
  if (Math.abs(ny) < 0.55 - epsilon) return 'wall'
  if (ny < 0 && (y > 1.65 + epsilon || y > head + epsilon)) return 'ceiling'
  if (y < 0.48 - epsilon) return 'floor'
  return y <= 1.38 + epsilon ? 'desk' : 'wall'
}

function valid(p: Vec3Tuple) {
  return (
    p &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    Number.isFinite(p[2]) &&
    Math.abs(p[0]) < 10000 &&
    Math.abs(p[1]) < 10000 &&
    Math.abs(p[2]) < 10000
  )
}

// Jacobi diagonalization. The shortest principal axis minimizes squared plane distances.
// Runs on release only, never on a tracked frame.
function axes(points: Vector3[], count: number, origin: Vector3) {
  const a = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  const basis = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)]
  const d = new Vector3()
  for (let k = 0; k < count; k++) {
    d.subVectors(points[k]!, origin)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) a[i]![j]! += d.getComponent(i) * d.getComponent(j)
  }
  for (let sweep = 0; sweep < 10; sweep++) {
    for (let i = 0; i < 2; i++)
      for (let j = i + 1; j < 3; j++) {
        const row = a[i]!,
          col = a[j]!
        if (Math.abs(row[j]!) < 1e-12) continue
        const t = 0.5 * Math.atan2(2 * row[j]!, col[j]! - row[i]!)
        const c = Math.cos(t),
          s = Math.sin(t)
        for (let k = 0; k < 3; k++) {
          const x = row[k]!,
            y = col[k]!
          row[k] = c * x - s * y
          col[k] = s * x + c * y
        }
        for (const r of a) {
          const x = r[i]!,
            y = r[j]!
          r[i] = c * x - s * y
          r[j] = s * x + c * y
        }
        d.copy(basis[i]!)
        basis[i]!.multiplyScalar(c).addScaledVector(basis[j]!, -s)
        basis[j]!.multiplyScalar(c).addScaledVector(d, s)
      }
  }
  const order = [0, 1, 2].sort((i, j) => a[i]![i]! - a[j]![j]!)
  return { normal: basis[order[0]!]!, u: basis[order[1]!]!, v: basis[order[2]!]! }
}

const reject = (reason: 'too_small' | 'not_closed'): CircleGestureResult => ({
  accepted: false,
  reason,
  center: [0, 0, 0],
  normal: [0, 0, 1],
  radius: 0,
  surfaceKind: 'wall',
  snappedToPlane: false,
})

export const MIN_CIRCLE_RADIUS = 0.08
export const MAX_CIRCLE_RADIUS = 1.55

export class FreehandCircleRecognizer implements ICircleGestureRecognizer {
  private points = Array.from({ length: 1024 }, () => new Vector3())
  private count = 0
  private active = false
  reset() {
    this.count = 0
    this.active = false
  }
  beginStroke(point: Vec3Tuple) {
    this.reset()
    this.active = true
    this.appendPoint(point)
  }
  appendPoint(point: Vec3Tuple) {
    if (!this.active || !valid(point)) return
    if (this.count === this.points.length) {
      for (let i = 1; i < 512; i++) this.points[i]!.copy(this.points[i * 2]!)
      this.count = 512
    }
    const p = this.points[this.count]!.fromArray(point)
    if (!this.count || p.distanceToSquared(this.points[this.count - 1]!) > 1e-6) this.count++
  }

  finishStroke(headHeightY: number, viewerPos: Vec3Tuple): CircleGestureResult {
    const n = this.count,
      points = this.points
    this.reset()
    if (n < 5) return reject('not_closed')
    const mean = new Vector3(),
      d = new Vector3()
    for (let i = 0; i < n; i++) mean.add(points[i]!)
    mean.divideScalar(n)
    const { normal, u, v } = axes(points, n, mean)
    // Project onto the best-fit plane and gather both bounding-box extents
    // (robust for rough/open loops and spirals) and algebraic circle moments.
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity
    let xx = 0,
      yy = 0,
      xy = 0,
      xr = 0,
      yr = 0
    for (let i = 0; i < n; i++) {
      d.subVectors(points[i]!, mean)
      const x = d.dot(u),
        y = d.dot(v),
        r = x * x + y * y
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      xx += x * x
      yy += y * y
      xy += x * y
      xr += x * r
      yr += y * r
    }
    const spanX = maxX - minX,
      spanY = maxY - minY
    const major = Math.max(spanX, spanY),
      minor = Math.min(spanX, spanY)
    // Reject straight lines or near-1D scribbles, while allowing stretched ovals/potatoes.
    if (major < 1e-4 || minor < major * 0.22) return reject('not_closed')

    const boxCx = 0.5 * (minX + maxX),
      boxCy = 0.5 * (minY + maxY)
    let boxRadius = 0
    for (let i = 0; i < n; i++) {
      d.subVectors(points[i]!, mean)
      boxRadius += Math.hypot(d.dot(u) - boxCx, d.dot(v) - boxCy)
    }
    boxRadius /= n

    // Prefer algebraic circle fit when well-conditioned and consistent with the
    // bounding box; fall back to the robust bounding-box center on rough arcs/spirals.
    let cx = boxCx,
      cy = boxCy,
      radius = boxRadius
    const det = xx * yy - xy * xy
    if (det >= 1e-15 && det >= 0.002 * (xx + yy) ** 2) {
      const a = (xr * yy - yr * xy) / (2 * det),
        b = (yr * xx - xr * xy) / (2 * det)
      const fitR = Math.sqrt((xx + yy) / n + a * a + b * b)
      if (
        Number.isFinite(fitR) &&
        Math.hypot(a - boxCx, b - boxCy) <= boxRadius * 0.48 &&
        fitR >= boxRadius * 0.65 &&
        fitR <= boxRadius * 1.45
      ) {
        cx = a
        cy = b
        radius = fitR
      }
    }

    if (radius + 1e-8 < MIN_CIRCLE_RADIUS) return reject('too_small')

    // Measure continuous angular wrap around the center. Accepts rough ~195°+ loops,
    // ovals and overshoot spirals, while rejecting short arcs and out-and-back traces.
    let swept = 0
    let prevAngle = 0
    let maxSpan = 0,
      minSpan = 0
    for (let i = 0; i < n; i++) {
      d.subVectors(points[i]!, mean)
      const angle = Math.atan2(d.dot(v) - cy, d.dot(u) - cx)
      if (i > 0) {
        let step = angle - prevAngle
        if (step > Math.PI) step -= Math.PI * 2
        else if (step < -Math.PI) step += Math.PI * 2
        swept += step
        if (swept > maxSpan) maxSpan = swept
        if (swept < minSpan) minSpan = swept
      }
      prevAngle = angle
    }
    const netSweep = Math.abs(swept)
    const spanSweep = maxSpan - minSpan
    // Reject out-and-back retraces (high span but net sweep collapses near 0)
    // and short arcs (less than ~195° around the center).
    if (netSweep < 3.4 || netSweep < spanSweep * 0.55) return reject('not_closed')
    // For partial loops (< 290°), accept generous gaps up to ~96% of diameter so rough ~220°+ loops open cleanly.
    const endGap = points[0]!.distanceTo(points[n - 1]!)
    if (netSweep < 5.05 && endGap > radius * 1.92 + 1e-8) return reject('not_closed')

    const center = mean.addScaledVector(u, cx).addScaledVector(v, cy)
    const head = Number.isFinite(headHeightY) ? headHeightY : 1.6
    const viewer = valid(viewerPos) ? d.fromArray(viewerPos) : d.set(0, head, 0)
    if (normal.dot(viewer.sub(center)) < 0) normal.negate()
    return {
      accepted: true,
      center: center.toArray(),
      normal: normal.toArray(),
      radius: Math.min(radius, MAX_CIRCLE_RADIUS),
      surfaceKind: classify(normal.y, center.y, head),
      snappedToPlane: false,
    }
  }
}

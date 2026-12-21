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
    const center = new Vector3(),
      d = new Vector3()
    for (let i = 0; i < n; i++) center.add(points[i]!)
    center.divideScalar(n)
    const { normal, u, v } = axes(points, n, center)
    // Fit x²+y² = 2ax+2by+c in the centered plane. Unlike a centroid this
    // stays centered if the player slows down or leaves a gap at the seam.
    let xx = 0,
      yy = 0,
      xy = 0,
      xr = 0,
      yr = 0
    for (let i = 0; i < n; i++) {
      d.subVectors(points[i]!, center)
      const x = d.dot(u),
        y = d.dot(v),
        r = x * x + y * y
      xx += x * x
      yy += y * y
      xy += x * y
      xr += x * r
      yr += y * r
    }
    const det = xx * yy - xy * xy
    if (det < 1e-15 || det < 0.002 * (xx + yy) ** 2) return reject('not_closed')
    const a = (xr * yy - yr * xy) / (2 * det),
      b = (yr * xx - xr * xy) / (2 * det)
    center.addScaledVector(u, a).addScaledVector(v, b)
    const radius = Math.sqrt((xx + yy) / n + a * a + b * b)
    if (radius + 1e-8 < 0.14) return reject('too_small')
    if (points[0]!.distanceTo(points[n - 1]!) > radius * 0.9 + 1e-8) return reject('not_closed')
    // A short arc or an out-and-back trace can fit a large circle with a
    // very small end gap. Close that gap and check for a turn around the center.
    let turns = 0
    d.subVectors(points[n - 1]!, center)
    let px = d.dot(u),
      py = d.dot(v)
    for (let i = 0; i < n; i++) {
      d.subVectors(points[i]!, center)
      const x = d.dot(u),
        y = d.dot(v)
      const cross = px * y - x * py
      if (py <= 0 && y > 0 && cross > 0) turns++
      if (py > 0 && y <= 0 && cross < 0) turns--
      px = x
      py = y
    }
    if (!turns) return reject('not_closed')
    const head = Number.isFinite(headHeightY) ? headHeightY : 1.6
    const viewer = valid(viewerPos) ? d.fromArray(viewerPos) : d.set(0, head, 0)
    if (normal.dot(viewer.sub(center)) < 0) normal.negate()
    // Even a high sloped face can lean toward the viewer. Reversing its
    // front face for classification alone would make the stencil disappear.
    return {
      accepted: true,
      center: center.toArray(),
      normal: normal.toArray(),
      radius: Math.min(radius, 1.35),
      surfaceKind: classify(normal.y, center.y, head),
      snappedToPlane: false,
    }
  }
}

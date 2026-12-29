import * as T from 'three'
import { display, randomSource } from '../shaders/HandcraftedCelRockShader'
import type { Vec3Tuple } from '../types/contracts'

type Section = [y: number, width: number, depth?: number, x?: number, z?: number, ao?: number, angle?: number]
export type Paint = [lit: number, shadow: number]
export function tint(color: number, gain: number) {
  return display(color).multiplyScalar(gain).getHex(T.LinearSRGBColorSpace)
}

// Bake the separate pieces into one draw with per-vertex gouache colors.
export class Carving {
  private positions: number[] = []
  private pigments: number[] = []
  private shadows: number[] = []
  private ao: number[] = []
  private lit = new T.Color()
  private shade = new T.Color()
  private transform = new T.Matrix4()
  private rand = randomSource(14)
  private secretTag = false
  secret(on: boolean) {
    this.secretTag = on
    return this
  }
  pose(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    this.transform.makeRotationFromEuler(new T.Euler(rx, ry, rz, 'ZYX')).setPosition(x, y, z)
    return this
  }
  paint([lit, shade]: Paint) {
    this.lit = display(lit)
    this.shade = display(shade)
    return this
  }
  triangle(a: T.Vector3, b: T.Vector3, c: T.Vector3, aoA = 0, aoB = aoA, aoC = aoA, gain = 1) {
    for (const v of [a, b, c]) {
      this.positions.push(v.x, v.y, v.z)
      this.pigments.push(this.lit.r * gain, this.lit.g * gain, this.lit.b * gain)
      this.shadows.push(this.shade.r * gain, this.shade.g * gain, this.shade.b * gain)
    }
    if (this.secretTag) this.ao.push(-2 - Math.max(0, aoA), -2 - Math.max(0, aoB), -2 - Math.max(0, aoC))
    else this.ao.push(aoA, aoB, aoC)
  }
  // Loft elliptical sections along Y. Angle tilts a section about Z (finger curl).
  loft(
    count: number,
    sections: Section[],
    options: { jitter?: number; cap?: boolean; phase?: number; grain?: number } = {},
  ) {
    const { jitter = 0, cap = true, phase = 0, grain = 0.035 } = options
    const rings = sections.map(([y, w, h = w, x = 0, z = 0, , angle = 0]) => {
      return Array.from({ length: count }, (_, i) => {
        const a = (i * Math.PI * 2) / count + phase + (this.rand() - 0.5) * jitter
        const u = Math.cos(a) * w * (1 + (this.rand() - 0.5) * jitter)
        const v = Math.sin(a) * h * (1 + (this.rand() - 0.5) * jitter)
        return new T.Vector3(
          x + u * Math.cos(angle),
          y + u * Math.sin(angle) + (this.rand() - 0.5) * jitter * w * 0.42,
          z + v,
        ).applyMatrix4(this.transform)
      })
    })
    for (let r = 1; r < rings.length; r++) {
      const lo = rings[r - 1]!,
        hi = rings[r]!,
        a = sections[r - 1]![5] ?? 0,
        b = sections[r]![5] ?? 0
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count,
          k = 1 + (this.rand() - 0.5) * grain
        this.triangle(lo[i]!, hi[i]!, hi[j]!, a, b, b, k)
        this.triangle(lo[i]!, hi[j]!, lo[j]!, a, b, a, k)
      }
    }
    if (cap)
      for (let j = 2; j < count; j++) {
        const lo = rings[0]!,
          hi = rings.at(-1)!
        this.triangle(lo[0]!, lo[j - 1]!, lo[j]!, sections[0]![5])
        this.triangle(hi[0]!, hi[j]!, hi[j - 1]!, sections.at(-1)![5])
      }
    return this
  }
  bar(w: number, h: number, d: number) {
    return this.loft(
      4,
      [
        [-h / 2, w / Math.SQRT2, d / Math.SQRT2],
        [h / 2, w / Math.SQRT2, d / Math.SQRT2],
      ],
      { phase: Math.PI / 4 },
    )
  }
  tube(r: number, h: number, count = 8, cap = true) {
    return this.loft(
      count,
      [
        [-h / 2, r],
        [h / 2, r],
      ],
      { cap },
    )
  }
  rod(a: Vec3Tuple, b: Vec3Tuple, r: number, count = 6) {
    const v = new T.Vector3(...a),
      d = new T.Vector3(...b).sub(v)
    this.transform.makeRotationFromQuaternion(
      new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.clone().normalize()),
    )
    this.transform.setPosition(v.addScaledVector(d, 0.5))
    return this.tube(r, d.length(), count)
  }
  stone(w: number, h: number, d: number, count = 7) {
    const offset = (this.rand() - 0.5) * w * 0.36
    return this.loft(
      count,
      [
        [-0.48 * h, w * 0.4, d * 0.37, 0, 0, 0.7],
        [-0.18 * h, w * 0.52, d * 0.5, 0, 0, 0.35],
        [0.31 * h, w * 0.46, d * 0.42, offset],
        [0.5 * h, w * 0.29, d * 0.32, offset],
      ],
      { jitter: 0.32, grain: 0.11 },
    )
  }
  get vertexCount() {
    return this.positions.length / 3
  }
  geometry() {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('pigment', new T.Float32BufferAttribute(this.pigments, 3))
    geo.setAttribute('shade', new T.Float32BufferAttribute(this.shadows, 3))
    geo.setAttribute('ao', new T.Float32BufferAttribute(this.ao, 1))
    geo.computeVertexNormals()
    return geo
  }
}

export function triangles(root: T.Object3D) {
  let total = 0
  root.traverse((o) => {
    if (o instanceof T.Mesh)
      total +=
        ((o.geometry.index?.count ?? o.geometry.getAttribute('position').count) / 3) *
        (o instanceof T.InstancedMesh ? o.count : 1)
  })
  return total
}

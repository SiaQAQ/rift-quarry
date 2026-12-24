import * as T from 'three'
import { critters } from '../assets/Critters'
import { type CritterState, type GemId, type ToolTier } from '../types/contracts'
import { CRITTER_AIM_COSINE, insideCone, type GrapplePulse } from './GrapplePulse'
import { Ink, type ImpactBatch } from './ImpactBatch'

export const BAT_COUNT = 2,
  SPIDER_COUNT = 2
export const PULSE_GAP = [0, 0.365, 0.216] as const
class Creature implements CritterState {
  readonly id: string
  readonly kind: CritterState['kind']
  readonly position: [number, number, number] = [0, 0, 0]
  readonly rewardGem: GemId = 'star_sapphire'
  readonly world = new T.Vector3()
  readonly origin = new T.Vector3()
  hp = 0
  alive = false
  flash = 0
  age = 0
  size = 0
  get bat() {
    return this.kind === 'crystal_bat'
  }
  constructor(index: number) {
    this.kind = index < BAT_COUNT ? 'crystal_bat' : 'crystal_spider'
    this.id = this.kind + '-' + index
  }
}
class Shot {
  target: Creature | null = null
  readonly from = new T.Vector3()
  readonly current = new T.Vector3()
  readonly tail = new T.Vector3()
  age = 0
  duration = 0
  hit = false
}

// All creatures live in the room. One preallocated instance stream per kind,
// independent of the clipped aperture and the number still alive.
export class CritterSwarm {
  readonly root = new T.Group()
  readonly bats = critters('crystal_bat', BAT_COUNT)
  readonly spiders = critters('crystal_spider', SPIDER_COUNT)
  readonly stock = Array.from({ length: BAT_COUNT + SPIDER_COUNT }, (_, i) => new Creature(i))
  readonly shots = Array.from({ length: 4 }, () => new Shot())
  private pivot = new T.Object3D()
  private anchor = new T.Vector3()
  private normal = new T.Vector3()
  private right = new T.Vector3()
  private along = new T.Vector3()
  private front = new T.Vector3()
  private eye = new T.Vector3()
  private center = new T.Vector3()
  private temp = new T.Vector3()
  private facing = new T.Vector3()
  private radius = 0
  private cooldown = 0
  private combo = 0
  count = 0
  busy = 0
  focus: Creature | null = null
  onShoot: ((tier: ToolTier) => void) | null = null
  onHit: ((critter: CritterState, step: number, at: T.Vector3) => void) | null = null
  constructor() {
    this.root.add(this.bats, this.spiders)
    this.root.renderOrder = 3
    this.root.visible = false
  }
  clear() {
    this.root.visible = false
    this.focus = null
    this.count = this.cooldown = this.combo = this.busy = 0
    for (let i = 0; i < this.stock.length; i++) this.stock[i]!.alive = false
    for (let i = 0; i < this.shots.length; i++) this.shots[i]!.target = null
  }
  deploy(eye: T.Vector3, center: T.Vector3, normal: T.Vector3, radius: number) {
    this.clear()
    this.root.visible = true
    this.anchor.copy(center)
    this.normal.copy(normal).normalize()
    this.radius = radius
    this.eye.copy(eye)
    this.front.subVectors(center, eye)
    this.front.y = 0
    if (this.front.lengthSq() < 0.015) this.front.set(0, 0, -1)
    this.front.normalize()
    this.pivot.up.copy(this.front).negate()
    this.right.set(-this.front.z, 0, this.front.x).projectOnPlane(this.normal).normalize()
    if (this.right.lengthSq() < 0.01) this.right.set(1, 0, 0)
    this.along.crossVectors(this.normal, this.right).normalize()
    this.count = this.stock.length
    for (let i = 0; i < this.count; i++) {
      const c = this.stock[i]!
      c.flash = c.size = 0
      c.alive = true
      c.age = -0.18 * i
      c.hp = c.bat ? 2 : 3
      c.origin
        .copy(center)
        .addScaledVector(this.right, (i % 2 ? 0.24 : -0.24) * radius)
        .addScaledVector(normal, -0.18 * radius)
      c.world.copy(c.origin).toArray(c.position)
    }
    this.bats.count = this.spiders.count = 0
  }
  aim(ray: T.Ray, limit = -1) {
    let target: Creature | null = null,
      best = limit
    for (let i = 0; i < this.stock.length; i++) {
      const c = this.stock[i]!
      if (!c.alive || c.age < 0.15 || !insideCone(ray, c.world, CRITTER_AIM_COSINE)) continue
      const score = this.temp.subVectors(c.world, ray.origin).normalize().dot(ray.direction)
      if (score > best) {
        best = score
        target = c
      }
    }
    return target
  }
  private motion(dt: number, c: Creature, index: number) {
    c.age += dt
    c.flash = Math.max(0, c.flash - dt * 3.97)
    if (c.age < 0) return
    const t = c.age,
      s = index % 2 ? 1 : -1
    const enter = T.MathUtils.smoothstep(t, 0, c.bat ? 1.54 : 1.04)
    const spread = T.MathUtils.clamp(this.radius, 0.52, 1.05)
    if (c.bat) {
      // A sloping approach, then a small oval in front of the player.
      this.center.copy(this.eye)
      // A low or oblique mid-air dome leaves less vertical room. Move
      // forward instead of sending the bat back through the opening.
      const rise = 0.787 + 0.092 * Math.sin(t * 1.23 + s) + 0.038 * s
      const excess = Math.max(0, this.eye.y + rise - (this.anchor.y - 0.16))
      this.center.addScaledVector(this.front, 0.232 + 0.092 * Math.sin(t * 0.92 + s) + 0.038 * s + excess)
      this.center.y = this.eye.y + rise - excess
      this.center.addScaledVector(this.right, s * (0.327 + 0.149 * spread + 0.065 * Math.sin(t * 0.88 + s)))
    } else {
      const a = s > 0 ? 0.74 + 0.27 * Math.sin(t * 0.71) : 3.99 + 0.27 * Math.sin(t * 0.8 + 0.6)
      const r = this.radius * (0.93 + 0.055 * Math.sin(t * 1.65))
      this.center
        .copy(this.anchor)
        .addScaledVector(this.right, r * Math.cos(a))
        .addScaledVector(this.along, r * Math.sin(a))
        .addScaledVector(this.normal, 0.082 + 0.04 * Math.sin(t * 1.53))
    }
    c.world.lerpVectors(c.origin, this.center, enter)
    this.facing.subVectors(c.world, this.eye)
    const distance = this.facing.length()
    this.facing.normalize()
    c.world.addScaledVector(this.facing, Math.max(0, 0.71 - distance) + 0.135 * c.flash)
    // Resolve the clearance against the fitted plane after recoil. For
    // nearly overhead openings, slide tangentially to preserve face space.
    const inset = T.MathUtils.lerp(-0.18 * this.radius, c.bat ? 0.13 : 0.041, enter)
    const gap = this.temp.subVectors(c.world, this.anchor).dot(this.normal)
    if (gap < inset) c.world.addScaledVector(this.normal, inset - gap)
    if (this.temp.subVectors(c.world, this.eye).lengthSq() < 0.71 * 0.71) {
      const offset = this.temp.dot(this.normal)
      this.temp.addScaledVector(this.normal, -offset)
      if (this.temp.lengthSq() < 0.0001) this.temp.copy(this.front).projectOnPlane(this.normal)
      const reach = Math.sqrt(Math.max(0, 0.71 * 0.71 - offset * offset))
      c.world
        .copy(this.eye)
        .addScaledVector(this.normal, offset)
        .addScaledVector(this.temp.normalize(), reach)
    }
    c.world.toArray(c.position)
    c.size =
      (c.bat ? 0.13 : 0.142) * T.MathUtils.clamp(distance, 0.81, 1.38) * T.MathUtils.smoothstep(t, 0.0, 0.52)
    const mesh = c.bat ? this.bats : this.spiders
    this.pivot.position.copy(c.world)
    this.pivot.lookAt(this.eye)
    this.pivot.rotateZ(s * 0.16 * Math.sin(t * 2.39) + (c.bat ? 0.0 : -0.1))
    this.pivot.scale.setScalar(c.size * (1 - 0.18 * c.flash))
    mesh.geometry.attributes.aMood!.setXYZ(mesh.count, c.flash, c === this.focus ? 1 : 0, index * 2.4)
    this.pivot.updateMatrix()
    mesh.setMatrixAt(mesh.count++, this.pivot.matrix)
  }
  private fire(c: Creature, muzzle: T.Vector3, tier: ToolTier) {
    for (let i = 0; i < this.shots.length; i++) {
      const bolt = this.shots[i]!
      if (bolt.target) continue
      bolt.target = c
      bolt.from.copy(muzzle)
      bolt.current.copy(muzzle)
      bolt.tail.copy(muzzle)
      bolt.age = 0
      bolt.hit = false
      bolt.duration = T.MathUtils.clamp(0.117 + 0.046 * muzzle.distanceTo(c.world), 0.135, 0.19)
      this.cooldown = PULSE_GAP[tier]
      this.onShoot?.(tier)
      break
    }
  }
  private impact(c: Creature, g: GrapplePulse) {
    if (!c.alive || (c.hp === 1 && g.available < 5)) return
    c.hp--
    c.flash = 1
    if (c.hp === 0) {
      c.alive = false
      this.busy = 0.19
      this.count--
      this.focus = null
      // Fan out across the room, keeping the gems away from the face.
      this.facing.subVectors(this.eye, c.world).normalize()
      this.center.copy(c.world).addScaledVector(this.facing, -0.334)
      g.scatter(c.rewardGem, c.world, this.center, this.facing, 0.53, 2, false, this.anchor.y)
      g.scatter(
        c.bat ? 'prism_quartz' : 'honey_citrine',
        c.world,
        this.center,
        this.facing,
        0.69,
        3,
        false,
        this.anchor.y,
      )
    }
    this.onHit?.(c, this.combo++ % 5, c.world)
  }
  update(
    dt: number,
    eye: T.Vector3 | null,
    ray: T.Ray | null,
    held: boolean,
    tier: ToolTier,
    muzzle: T.Vector3,
    g: GrapplePulse,
  ) {
    if (!this.root.visible) return
    if (eye) this.eye.copy(eye)
    this.cooldown = Math.max(0, this.cooldown - dt)
    this.busy = Math.max(0, this.busy - dt)
    this.bats.count = this.spiders.count = 0
    for (let i = 0; i < this.stock.length; i++) {
      const c = this.stock[i]!
      if (c.alive) this.motion(dt, c, i)
    }
    this.bats.instanceMatrix.needsUpdate = this.spiders.instanceMatrix.needsUpdate = true
    this.bats.geometry.attributes.aMood!.needsUpdate =
      this.spiders.geometry.attributes.aMood!.needsUpdate = true
    this.bats.visible = this.bats.count > 0
    this.spiders.visible = this.spiders.count > 0
    // Compare angular errors, so a gem directly under the reticle always wins
    // over a creature near the outside of the same twelve-degree cone.
    const gem = ray ? g.aim(ray) : null
    const score =
      gem && ray ? this.temp.subVectors(gem.position, ray.origin).normalize().dot(ray.direction) : -1
    this.focus = ray ? this.aim(ray, score) : null
    if (held && this.focus && this.cooldown <= 0 && (this.focus.hp > 1 || g.available >= 5))
      this.fire(this.focus, muzzle, tier)
    for (let i = 0; i < this.shots.length; i++) {
      const b = this.shots[i]!,
        c = b.target
      if (!c) continue
      b.age += dt
      if (b.hit) {
        if (b.age > b.duration + 0.27) b.target = null
        continue
      }
      const p = Math.min(1, b.age / b.duration)
      b.tail.lerpVectors(b.from, c.world, Math.max(0, p - 0.29))
      b.current.lerpVectors(b.from, c.world, p)
      if (p === 1) {
        b.hit = true
        this.impact(c, g)
      }
    }
  }
  draw(fx: ImpactBatch, time: number) {
    if (!this.root.visible) return
    if (this.focus)
      fx.add(Ink.critter, this.focus.world, this.focus.size * (this.focus.bat ? 1.43 : 1.22), 1, time, 0.017)
    for (let i = 0; i < this.shots.length; i++) {
      const b = this.shots[i]!
      if (!b.target) continue
      if (!b.hit) {
        fx.add(Ink.comet, b.tail, 0.018, 0.89, time, 0.003, 1, b.current)
        fx.add(Ink.bolt, b.current, 0.046, 1, time, 0.021)
      } else {
        const fade = 1 - (b.age - b.duration) / 0.27
        fx.add(Ink.comet, b.from, 0.013, fade * 0.56, time, 0.009, 1, b.current)
        fx.add(Ink.hit, b.current, 0.128, fade * 1.07, time, 0.051)
        fx.add(Ink.absorb, b.current, 0.25 - 0.17 * fade, 0.76 * fade, time)
      }
    }
  }
}

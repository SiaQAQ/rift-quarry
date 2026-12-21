import * as T from 'three'
import {
  GEM_IDS,
  KEYSTONE_GEM_IDS,
  type GemId,
  type MineableNodeState,
  type ToolTier,
} from '../types/contracts'
import type { OreSite } from '../assets/Cavern'
import { GrapplePulse } from './GrapplePulse'
import { BoomerangThrow } from './BoomerangThrow'

export const CHARGE_SECONDS = 0.48
export const MIN_STRIKE_SPEED = 0.46
export const THROW_SPEED = 1.55
export const CHIP_COUNT = 16
export const MIN_WALL_DISTANCE = 0.3,
  MAX_WALL_DISTANCE = 2.5
type MutableNode = { -readonly [K in keyof MineableNodeState]: MineableNodeState[K] }
class Node implements MutableNode {
  readonly id: string
  gemId: GemId = GEM_IDS[0]!
  hp = 3
  maxHp = 3
  position: [number, number, number] = [0, 0, 0]
  isKeystone = false
  fractured = false
  readonly world = new T.Vector3()
  readonly local = new T.Vector3()
  height = 0
  flash = 0
  size = 1
  constructor(i: number) {
    this.id = 'ore-' + i
  }
}
class Wave {
  index = -1
  secondary = -1
  damage = 1
  thrown = false
  charged = false
  wide = false
  age = 0
  duration = 0.24
  hit = false
  readonly start = new T.Vector3()
  readonly end = new T.Vector3()
}
class Chip {
  life = 0
  readonly position = new T.Vector3()
  readonly velocity = new T.Vector3()
  id: GemId = GEM_IDS[0]!
  floor = 0
}

export class ResonanceMining {
  readonly nodes = Array.from({ length: 8 }, (_, i) => new Node(i))
  readonly waves = [new Wave(), new Wave()]
  readonly chips = Array.from({ length: CHIP_COUNT }, () => new Chip())
  readonly normal = new T.Vector3(0, 0, 1)
  readonly center = new T.Vector3()
  readonly grapple = new GrapplePulse()
  readonly flight = new BoomerangThrow()
  tier: ToolTier = 1
  charge = 0
  shaft = false
  private traverse = new T.Vector3()
  private along = new T.Vector3()
  onHit: ((node: MineableNodeState, step: number) => void) | null = null
  private state: T.Vector4[] = []
  private radius = 1
  private combo = 0
  private comboTime = 0
  private cooldown = 0
  private depleted = 0
  private cursor = 0
  private last = new T.Vector3()
  private delta = new T.Vector3()
  private sampling = false
  private armed = true
  private locked = -1
  private grace = 0
  count = 0
  right = -1
  left = -1
  bind(sites: readonly OreSite[], state: T.Vector4[], model: T.Matrix4, shaft = false) {
    this.grapple.surfaceDrops()
    this.shaft = shaft
    this.count = Math.min(8, sites.length)
    this.state = state
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!,
        site = sites[i]!
      n.local.fromArray(site.center)
      n.gemId = site.gemId
      n.height = site.height
      n.isKeystone = KEYSTONE_GEM_IDS.includes(n.gemId)
      n.maxHp = n.isKeystone ? 4 : 3
    }
    this.place(model)
    this.refresh()
  }
  place(model: T.Matrix4) {
    this.radius = this.delta.setFromMatrixColumn(model, 0).length()
    this.center.setFromMatrixPosition(model)
    this.normal.set(0, 0, 1).transformDirection(model)
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      n.world.copy(n.local).applyMatrix4(model).toArray(n.position)
    }
  }
  refresh() {
    this.depleted = this.combo = this.comboTime = this.cooldown = this.grace = 0
    this.right = this.left = this.locked = -1
    this.resetSwing()
    this.flight.reset()
    for (let i = 0; i < this.waves.length; i++) this.waves[i]!.index = -1
    for (let i = 0; i < this.chips.length; i++) this.chips[i]!.life = 0
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      n.hp = n.maxHp
      n.fractured = false
      n.flash = 0
      n.size = 1
      this.state[i]!.set(0, 0, 1, n.isKeystone ? 2 : 0)
    }
  }
  clear() {
    this.refresh()
    this.count = 0
    this.grapple.reset()
  }
  // Reject rays outside the opening even if they cross a distant node.
  aim(ray: T.Ray, assist = false) {
    if (!this.count) return -1
    const facing = ray.direction.dot(this.normal)
    if (facing >= -0.001) return -1
    const t = this.delta.subVectors(this.center, ray.origin).dot(this.normal) / facing
    if (t < 0 || ray.at(t, this.delta).distanceToSquared(this.center) > this.radius * this.radius * 1.04)
      return -1
    let best = Infinity,
      idx = -1
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      if (n.fractured) continue
      this.delta.subVectors(n.world, ray.origin)
      const depth = this.delta.dot(ray.direction)
      if (depth < 0) continue
      const miss = this.delta.addScaledVector(ray.direction, -depth).length()
      const width = n.height * this.radius * 0.46
      const error = miss / (width + depth * 0.026)
      if ((error <= 1 || assist) && error < best) {
        best = error
        idx = i
      }
    }
    return idx
  }
  focus(right: T.Ray | null, left: T.Ray | null) {
    this.right = right ? this.aim(right) : -1
    this.left = left ? this.aim(left) : -1
  }
  resetSwing() {
    this.charge = 0
    this.sampling = false
    this.armed = true
    this.locked = -1
    this.grace = 0
  }
  // Sample the hammer head, so a small wrist tilt also counts. The latch
  // re-arms only after slowing down; tracking jumps never count as a swing.
  sampleSwing(dt: number, ray: T.Ray, head: T.Vector3, trigger: boolean) {
    if (!trigger || this.flight.active || dt <= 0 || dt > 0.1) {
      this.resetSwing()
      return false
    }
    const aimed = this.aim(ray)
    this.grace -= dt
    if (aimed >= 0) {
      this.locked = aimed
      this.grace = 0.115
      if (this.tier === 2 && this.armed) this.charge = Math.min(1, this.charge + dt / CHARGE_SECONDS)
    } else if (this.grace <= 0) {
      this.charge = 0
      this.locked = -1
    }
    const movement = this.delta.subVectors(head, this.last).length()
    const forward = this.delta.dot(ray.direction),
      down = -this.delta.y
    this.last.copy(head)
    if (!this.sampling || movement > 0.18) {
      this.sampling = true
      return false
    }
    const speed = movement / dt
    if (speed < 0.24) this.armed = true
    if (!this.armed || speed < MIN_STRIKE_SPEED || speed > 5.5) return false
    // A downward flick may be perpendicular to the wall ray. Require
    // throw speed in that case, so lowering a resting hand is harmless.
    const flick = speed >= THROW_SPEED && down > 0.58 * movement
    if (forward < movement * 0.27 && !flick && (!this.shaft || down < movement * 0.52)) return false
    const index = this.grace > 0 ? this.locked : aimed
    const target = this.nodes[index]
    const distant = !!target && head.distanceToSquared(target.world) > 4
    const thrown = flick || (speed >= THROW_SPEED && (this.shaft || distant))
    const ok = this.strike(ray, head, index, thrown)
    if (ok) {
      this.armed = false
      this.charge = 0
    }
    return ok
  }
  strike(ray: T.Ray, head: T.Vector3, index = this.aim(ray), thrown = false, charged = this.charge >= 1) {
    if (this.cooldown > 0 || this.flight.active || !this.count) return false
    const distance = this.delta.subVectors(ray.origin, this.center).dot(this.normal)
    if (distance < 0 || distance > (thrown ? 4.5 : MAX_WALL_DISTANCE) + 1e-8) return false
    let direct = false
    if (distance < 0.52) {
      let nearest = Infinity
      for (let i = 0; i < this.count; i++) {
        const n = this.nodes[i]!,
          d = head.distanceTo(n.world)
        if (!n.fractured && d < 0.081 + n.height * this.radius * 0.48 && d < nearest) {
          nearest = d
          index = i
          direct = true
        }
      }
      if (!direct && distance < MIN_WALL_DISTANCE - 1e-8) return false
    }
    const n = this.nodes[index]
    const full = this.tier === 2 && charged
    const damage = thrown || full ? 4 : this.tier
    if (index >= this.count || !n || n.fractured || (n.hp <= damage && this.grapple.available < 5))
      return false
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i]!
      if (w.index >= 0) continue
      w.index = index
      w.thrown = thrown
      w.charged = full
      w.damage = damage
      w.wide = this.tier === 2
      w.secondary = w.wide ? this.adjacent(index, ray) : -1
      w.start.copy(head)
      w.end.copy(n.world)
      w.age = 0
      w.duration = thrown
        ? this.flight.launch(head, n.world)
        : direct
          ? 0
          : T.MathUtils.clamp(0.115 + 0.044 * head.distanceTo(n.world), 0.18, 0.27)
      w.hit = false
      this.cooldown = 0.325
      if (!w.duration) this.impact(w)
      return true
    }
    return false
  }
  private adjacent(index: number, ray: T.Ray) {
    // A fan strikes one additional visible mine in the same angular sector.
    const n = this.nodes[index]!
    this.along.subVectors(n.world, ray.origin).normalize()
    let best = Infinity,
      other = -1
    for (let i = 0; i < this.count; i++) {
      const m = this.nodes[i]!
      if (i === index || m.fractured) continue
      this.traverse.subVectors(m.world, ray.origin).normalize()
      const cosine = this.traverse.dot(this.along)
      if (cosine < 0.875) continue
      const facing = this.traverse.dot(this.normal)
      if (facing >= -0.001) continue
      const depth = this.delta.subVectors(this.center, ray.origin).dot(this.normal) / facing
      if (
        this.delta.copy(ray.origin).addScaledVector(this.traverse, depth).distanceToSquared(this.center) >
        this.radius * this.radius
      )
        continue
      const score = 1 - cosine + (0.025 * n.world.distanceTo(m.world)) / this.radius
      if (score >= best) continue
      best = score
      other = i
    }
    return other
  }
  private impact(w: Wave) {
    w.hit = true
    this.damage(w.index, w.damage)
    if (w.secondary >= 0) this.damage(w.secondary, w.charged ? 4 : 2)
  }
  private damage(index: number, damage: number) {
    const n = this.nodes[index]!
    if (n.fractured || (n.hp <= damage && this.grapple.available < 5)) return
    n.hp = Math.max(0, n.hp - damage)
    n.flash = 1
    n.fractured = n.hp === 0
    if (!this.comboTime) this.combo = 0
    this.comboTime = 1.65
    this.onHit?.(n, this.combo++ % 5)
    for (let i = 0; i < 6; i++) {
      const chip = this.chips[this.cursor++ % CHIP_COUNT]!,
        a = (i - 2.5) * 0.879 + 0.115 * Math.sin(this.cursor * 1.63)
      chip.id = n.gemId
      chip.life = 1
      chip.position.copy(n.world)
      chip.floor = this.shaft ? n.world.y - 0.16 : Math.max(0.12, n.world.y - 0.19)
      this.delta.set(this.normal.z, 0, -this.normal.x)
      if (this.delta.lengthSq() < 0.001) this.delta.set(1, 0, 0)
      chip.velocity
        .copy(this.normal)
        .multiplyScalar(1.35 + 0.24 * Math.cos(this.cursor))
        .addScaledVector(this.delta.normalize(), 1.77 * Math.sin(a))
      if (this.shaft) chip.velocity.z += 1.38 * Math.cos(a)
      else chip.velocity.y += 1.75 * Math.cos(a) + 0.21 * Math.sin(this.cursor * 4.2)
    }
    if (n.fractured) {
      this.grapple.scatter(n.gemId, n.world, this.center, this.normal, this.radius, 5, this.shaft)
      this.depleted++
    }
  }
  update(dt: number, hand = this.flight.start) {
    this.flight.update(dt, hand)
    this.cooldown = Math.max(0, this.cooldown - dt)
    this.comboTime = Math.max(0, this.comboTime - dt)
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i]!
      if (w.index < 0) continue
      w.age += dt
      if (!w.hit && w.age >= w.duration) this.impact(w)
      if (w.age > w.duration + 0.36) w.index = -1
    }
    for (let i = 0; i < this.chips.length; i++) {
      const chip = this.chips[i]!
      if (chip.life <= 0) continue
      chip.life = Math.max(0, chip.life - dt * 1.28)
      chip.velocity.y -= dt * 4.6
      chip.position.addScaledVector(chip.velocity, dt)
      if (chip.position.y < chip.floor) {
        chip.position.y = chip.floor
        chip.velocity.y = Math.abs(chip.velocity.y) * 0.45
      }
    }
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      n.flash = Math.max(0, n.flash - 3.1 * dt)
      if (n.fractured) n.size = Math.max(0, n.size - dt * 6.2)
      const damage = n.fractured ? 0 : 1 - n.hp / n.maxHp
      const hint = (n.isKeystone ? 2 : 0) + (i === this.right || i === this.left ? 1 : 0)
      this.state[i]!.set(n.flash, n.flash * n.height * 0.084, n.size, damage + hint)
    }
  }
  get scale() {
    return this.radius
  }
  get empty() {
    return this.count > 0 && this.depleted === this.count
  }
}

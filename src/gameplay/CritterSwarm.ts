import * as T from 'three'
import { critters } from '../assets/Critters'
import { type CritterState, type GemId, type ToolTier } from '../types/contracts'
import {
  V3_STAGE_A_CONFIG,
  type CritterShieldKind,
  type CritterSpeciesId,
  type LightPhase,
  type ThiefState,
} from '../types/contracts-v2'
import { CRITTER_BY_ID } from './CollectionCatalog'
import { CRITTER_AIM_COSINE, insideCone, type GrapplePulse, type LooseGem } from './GrapplePulse'
import { Ink, type ImpactBatch } from './ImpactBatch'

export const BAT_COUNT = 2,
  SPIDER_COUNT = 2
export const PULSE_GAP = [0, 0.365, 0.216] as const
export const ORB_SPEED = 1.38
export const PARRIED_ORB_SPEED = 4.8
export const RARE_FLEE_SECONDS = 14.5

class Creature implements CritterState {
  readonly id: string
  readonly kind: CritterState['kind']
  readonly position: [number, number, number] = [0, 0, 0]
  rewardGem: GemId = 'star_sapphire'
  readonly world = new T.Vector3()
  readonly origin = new T.Vector3()
  speciesId: CritterSpeciesId
  variantIndex = 0
  isRare = false
  isBoss = false
  fleeTimer = 0
  hp = 0
  alive = false
  flash = 0
  age = 0
  size = 0
  shield: CritterShieldKind = 'none'
  shieldBroken = false
  orbCooldown = 4
  orbWindup = 0
  get bat() {
    return this.kind === 'crystal_bat'
  }
  constructor(index: number) {
    this.kind = index < BAT_COUNT ? 'crystal_bat' : 'crystal_spider'
    this.speciesId = index === 0 ? 'crystal_bat' : index === 1 ? 'shadow_bat' : index === 2 ? 'crystal_spider' : 'flare_spider'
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

export class EnergyOrb {
  active = false
  parried = false
  source: Creature | null = null
  readonly position = new T.Vector3()
  readonly origin = new T.Vector3()
  readonly target = new T.Vector3()
  readonly velocity = new T.Vector3()
  age = 0
  travelDist = 1
}

/** V3 Stage A: Light-Shy Thief Critter reusing swarm.spiders InstancedMesh (0 extra DrawCalls!) */
export class ThiefCritter {
  state: ThiefState = 'hidden'
  readonly position = new T.Vector3()
  readonly retreatAnchor = new T.Vector3()
  readonly normal = new T.Vector3(0, 0, 1)
  stolenGem: LooseGem | null = null
  stunTimer = 0
  age = 0
  flash = 0
  size = 0.145
  spawnCooldown = 4.5
}

/** V3 Stage A: Miniature Golden Treasure Bat popping out of 10% Geode surprises (0 extra DrawCalls!) */
export class GeodeTreasureBat {
  active = false
  readonly position = new T.Vector3()
  readonly center = new T.Vector3()
  age = 0
  duration: number = V3_STAGE_A_CONFIG.GEODE_BAT_DURATION_SECONDS
  flash = 0
  size = 0.115
}

// All creatures live in the room. One preallocated instance stream per kind,
// independent of the clipped aperture and the number still alive.
// Extra capacity slots render CompanionGuide + Geode Golden Bat (in bats)
// and Light-Shy Thief Critter (in spiders) with strictly 0 extra DrawCalls!
export class CritterSwarm {
  readonly root = new T.Group()
  readonly bats = critters('crystal_bat', BAT_COUNT + 2, BAT_COUNT)
  readonly spiders = critters('crystal_spider', SPIDER_COUNT + 1, SPIDER_COUNT)
  readonly stock = Array.from({ length: BAT_COUNT + SPIDER_COUNT }, (_, i) => new Creature(i))
  readonly shots = Array.from({ length: 4 }, () => new Shot())
  readonly orbs = Array.from({ length: 4 }, () => new EnergyOrb())
  readonly thief = new ThiefCritter()
  readonly geodeBat = new GeodeTreasureBat()
  lightPhase: LightPhase = 'night'
  /** Workshop T3+ doubles reward loot on parried orb KO! */
  parryBonusDrops = false
  private companionVisible = false
  private readonly companionPos = new T.Vector3()
  private readonly companionLook = new T.Vector3()
  private companionScale = 0.088
  private companionFlip = 0
  private companionFlash = 0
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
  onDefeated: ((speciesId: CritterSpeciesId, isRare: boolean, at: T.Vector3) => void) | null = null
  onRareAppeared: ((speciesId: CritterSpeciesId) => void) | null = null
  onRareFled: ((speciesId: CritterSpeciesId) => void) | null = null
  onShieldBounce: ((critter: CritterState, shield: CritterShieldKind) => void) | null = null
  onOrbParried: ((at: T.Vector3) => void) | null = null
  onOrbDodged: (() => void) | null = null
  onOrbHitPlayer: (() => void) | null = null
  onThiefEvent: ((kind: 'spawned' | 'stole' | 'stunned' | 'captured' | 'escaped', at: T.Vector3) => void) | null = null
  onGeodeBatCaught: ((at: T.Vector3) => void) | null = null

  constructor() {
    this.root.add(this.bats, this.spiders)
    this.root.renderOrder = 3
    this.root.visible = false
  }

  /** Provide live CompanionGuide transform so it shares the bats InstancedMesh with 0 extra DrawCalls! */
  setCompanionVisual(visible: boolean, pos: T.Vector3, lookAt: T.Vector3, scale: number, flip = 0, flash = 0) {
    this.companionVisible = visible
    this.companionPos.copy(pos)
    this.companionLook.copy(lookAt)
    this.companionScale = scale
    this.companionFlip = flip
    this.companionFlash = flash
    if (visible) this.root.visible = true
  }

  clear() {
    this.focus = null
    this.count = this.cooldown = this.combo = this.busy = 0
    for (let i = 0; i < this.stock.length; i++) this.stock[i]!.alive = false
    for (let i = 0; i < this.shots.length; i++) this.shots[i]!.target = null
    for (let i = 0; i < this.orbs.length; i++) {
      this.orbs[i]!.active = false
      this.orbs[i]!.source = null
    }
    this.clearStageAExtras()
    this.root.visible = this.companionVisible
  }

  clearStageAExtras() {
    this.thief.state = 'hidden'
    this.thief.stolenGem = null
    this.thief.stunTimer = 0
    this.thief.spawnCooldown = 4.5
    this.geodeBat.active = false
  }

  /** Spawn the 10% Geode Easter Egg miniature Golden Treasure Bat circling in the living room for 5s! */
  spawnGeodeTreasureBat(origin: T.Vector3, eye: T.Vector3) {
    this.root.visible = true
    this.eye.copy(eye)
    this.geodeBat.active = true
    this.geodeBat.age = 0
    this.geodeBat.flash = 1
    this.geodeBat.duration = V3_STAGE_A_CONFIG.GEODE_BAT_DURATION_SECONDS
    this.geodeBat.center.copy(origin)
    this.geodeBat.position.copy(origin)
  }

  /** Spawn a sneaky Light-Shy Thief Critter creeping out from the dark cave rim to steal a loose gem. */
  spawnThief(portalCenter: T.Vector3, portalNormal: T.Vector3, targetGem: LooseGem): boolean {
    if (this.thief.state !== 'hidden') return false
    this.root.visible = true
    this.thief.state = 'sneaking'
    this.thief.age = 0
    this.thief.stunTimer = 0
    this.thief.flash = 0.5
    this.thief.stolenGem = targetGem
    this.thief.normal.copy(portalNormal).normalize()
    this.thief.retreatAnchor.copy(portalCenter).addScaledVector(this.thief.normal, -0.55)
    this.thief.position.copy(portalCenter).addScaledVector(this.thief.normal, 0.14)
    this.thief.position.y = Math.max(0.28, portalCenter.y - 0.32)
    this.onThiefEvent?.('spawned', this.thief.position)
    return true
  }

  /** Triggered the moment lights turn ON (Day ☀): flashes and stuns an active Thief Critter for 3.0s! */
  flashStunThief(): boolean {
    if (this.thief.state !== 'sneaking' && this.thief.state !== 'fleeing') return false
    this.thief.state = 'stunned'
    this.thief.stunTimer = V3_STAGE_A_CONFIG.THIEF_STUN_SECONDS
    this.thief.flash = 1
    this.onThiefEvent?.('stunned', this.thief.position)
    return true
  }

  /** Rescue stolen gem & burst bonus treasure stash when player yanks or smashes the Thief Critter! */
  captureThief(g: GrapplePulse): boolean {
    if (this.thief.state === 'hidden') return false
    const at = this.temp.copy(this.thief.position)
    if (this.thief.stolenGem && this.thief.stolenGem.active) {
      this.thief.stolenGem.home.copy(at)
      this.thief.stolenGem.home.y = Math.max(0.45, at.y + 0.15)
    }
    this.thief.stolenGem = null
    this.thief.state = 'hidden'
    this.thief.stunTimer = 0
    this.thief.spawnCooldown = 14
    // Burst the thief's hidden rare treasure stash right into the living room!
    this.facing.subVectors(this.eye, at)
    if (this.facing.lengthSq() < 0.01) this.facing.set(0, 0, 1)
    this.facing.normalize()
    const bonus = Math.min(4, Math.max(0, g.available))
    if (bonus > 0) {
      g.scatter('nebula_amethyst', at, at, this.facing, 0.42, bonus, false, 2.4, true, false)
    }
    this.onThiefEvent?.('captured', at)
    return true
  }

  /** Catch/swat the 10% Geode Golden Treasure Bat -> explodes into a shimmering gem rain! */
  catchGeodeBat(g: GrapplePulse): boolean {
    if (!this.geodeBat.active) return false
    const at = this.temp.copy(this.geodeBat.position)
    this.geodeBat.active = false
    this.facing.subVectors(this.eye, at)
    if (this.facing.lengthSq() < 0.01) this.facing.set(0, 0, 1)
    this.facing.normalize()
    const rainA = Math.min(4, Math.max(0, g.available))
    if (rainA > 0) g.scatter('nebula_amethyst', at, at, this.facing, 0.48, rainA, false, 2.4, true, true)
    const rainB = Math.min(4, Math.max(0, g.available))
    if (rainB > 0) g.scatter('honey_citrine', at, at, this.facing, 0.56, rainB, false, 2.4, true, true)
    this.onGeodeBatCaught?.(at)
    return true
  }

  aimThief(ray: T.Ray): boolean {
    return this.thief.state !== 'hidden' && insideCone(ray, this.thief.position, CRITTER_AIM_COSINE)
  }

  aimGeodeBat(ray: T.Ray): boolean {
    return this.geodeBat.active && insideCone(ray, this.geodeBat.position, CRITTER_AIM_COSINE)
  }

  setLightPhase(phase: LightPhase) {
    this.lightPhase = phase
    if (phase === 'day') this.flashStunThief()
  }

  isShieldActive(c: Creature): boolean {
    if (c.shieldBroken || c.shield === 'none') return false
    if (c.shield === 'shadow_shield') return this.lightPhase === 'night'
    return this.lightPhase === 'day'
  }

  /**
   * 部署晶怪波次。
   * - 默认无附加参数时保持 Phase 1 原样（2 蝙蝠含暗影盾 + 2 晶蛛含耀斑壳，完全兼容所有旧测试）；
   * - 传入 missionWave / bossTrial / rareChance 时支持全部 8 种晶怪、章末试炼与罕见财宝蝠/搬运蛛奇遇。
   */
  deploy(
    eye: T.Vector3,
    center: T.Vector3,
    normal: T.Vector3,
    radius: number,
    missionWave: readonly CritterSpeciesId[] | null = null,
    bossTrial: 'none' | 'brood_spider' | 'bat_king' = 'none',
    rareRoll = -1,
  ) {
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
      c.flash = c.size = c.orbWindup = 0
      c.alive = true
      c.age = -0.18 * i
      c.shieldBroken = false
      c.isBoss = false
      c.isRare = false
      c.fleeTimer = 0
      c.rewardGem = bossTrial === 'brood_spider' ? 'aurora_emerald' : 'star_sapphire'

      let species: CritterSpeciesId =
        i === 0 ? 'crystal_bat' : i === 1 ? 'shadow_bat' : i === 2 ? 'crystal_spider' : 'flare_spider'
      if (missionWave && missionWave.length > i) {
        const candidate = missionWave[i]!
        // Ensure bat slots (0..1) receive flying species and spider slots (2..3) receive spider/beetle species.
        const spec = CRITTER_BY_ID[candidate]
        if ((c.bat && spec.visualKind === 'crystal_bat') || (!c.bat && spec.visualKind === 'crystal_spider')) {
          species = candidate
        }
      }
      // Random rare encounter override when not already a rare slot and rareRoll triggered (0..1 < chance)
      if (rareRoll >= 0 && !missionWave) {
        if (i === 0 && rareRoll < 0.5) species = 'golden_treasure_bat'
        else if (i === 2 && rareRoll >= 0.5) species = 'ore_carrier_spider'
      }

      const spec = CRITTER_BY_ID[species]
      c.speciesId = species
      c.variantIndex = spec.variantIndex
      c.shield = spec.shieldKind
      c.hp = spec.baseHp
      c.isRare = spec.isRareEncounter
      if (c.isRare) {
        c.fleeTimer = RARE_FLEE_SECONDS
        this.onRareAppeared?.(species)
      }
      if (bossTrial === 'bat_king' && i === 1) {
        c.isBoss = true
        c.hp = 5
      } else if (bossTrial === 'brood_spider' && i === 2) {
        c.isBoss = true
        c.hp = 5
      }

      c.orbCooldown = 3.2 + i * 1.45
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

  /** 查找准星前方的可弹反晶怪能量球 */
  findParryableOrb(ray: T.Ray): EnergyOrb | null {
    let best: EnergyOrb | null = null
    let bestScore = 0.72
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i]!
      if (!o.active || o.parried) continue
      this.temp.subVectors(o.position, ray.origin)
      const dist = this.temp.length()
      if (dist < 0.08 || dist > 4.2) continue
      const align = this.temp.dot(ray.direction) / dist
      if (align > bestScore || (dist < 1.15 && align > 0.55)) {
        bestScore = align
        best = o
      }
    }
    return best
  }

  /** 用甩出的飞锤弹反晶怪能量球，原路高速轰回晶怪并破盾！ */
  parryOrb(orb: EnergyOrb): boolean {
    if (!orb.active || orb.parried) return false
    orb.parried = true
    orb.age = 0
    orb.origin.copy(orb.position)
    if (orb.source && orb.source.alive) {
      orb.target.copy(orb.source.world)
    } else {
      orb.target.copy(orb.position).addScaledVector(orb.velocity, -2.5)
    }
    orb.velocity.subVectors(orb.target, orb.position)
    if (orb.velocity.lengthSq() < 1e-6) orb.velocity.set(0, 0, -1)
    orb.velocity.normalize().multiplyScalar(PARRIED_ORB_SPEED)
    this.onOrbParried?.(orb.position)
    return true
  }

  /** 允许右手飞锤直接击打晶怪（蓄力/暴击可强行破除明暗护盾） */
  hitCritterDirect(c: Creature, g: GrapplePulse, damage: number, armorPierce: boolean) {
    if (!c.alive) return false
    if (this.isShieldActive(c)) {
      if (!armorPierce) {
        c.flash = 0.55
        this.onShieldBounce?.(c, c.shield)
        return false
      }
      c.shieldBroken = true
    }
    this.applyDamage(c, g, damage, false)
    return true
  }

  /** 主动生成一颗晶怪慢速发光晶球（也用于测试） */
  spawnOrb(c: Creature, targetEye: T.Vector3) {
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i]!
      if (o.active) continue
      o.active = true
      o.parried = false
      o.source = c
      o.age = 0
      o.origin.copy(c.world)
      o.position.copy(c.world)
      o.target.copy(targetEye)
      o.velocity.subVectors(targetEye, c.world)
      o.travelDist = Math.max(0.4, o.velocity.length())
      o.velocity.normalize().multiplyScalar(ORB_SPEED)
      return o
    }
    return null
  }

  private motion(dt: number, c: Creature, index: number) {
    c.age += dt
    c.flash = Math.max(0, c.flash - dt * 3.97)
    if (c.age < 0) return

    // Rare encounters (Golden Treasure Bat / Ore Carrier Spider) flee swiftly if ignored!
    if (c.isRare && c.fleeTimer > 0) {
      c.fleeTimer -= dt
      if (c.fleeTimer <= 0) {
        c.alive = false
        this.count--
        if (this.focus === c) this.focus = null
        this.onRareFled?.(c.speciesId)
        return
      }
    }

    const t = c.age,
      s = index % 2 ? 1 : -1
    const enter = T.MathUtils.smoothstep(t, 0, c.bat ? 1.54 : 1.04)
    const spread = T.MathUtils.clamp(this.radius, 0.52, 1.05)
    const speedBoost = c.isRare ? 1.38 : 1
    if (c.bat) {
      this.center.copy(this.eye)
      const rise = 0.62 + 0.085 * Math.sin(t * 1.23 * speedBoost + s) + 0.038 * s
      const excess = Math.max(0, this.eye.y + rise - (this.anchor.y - 0.16))
      this.center.addScaledVector(
        this.front,
        0.56 + 0.092 * Math.sin(t * 0.92 * speedBoost + s) + 0.038 * s + excess,
      )
      this.center.y = this.eye.y + rise - excess
      this.center.addScaledVector(
        this.right,
        s * (0.327 + 0.149 * spread + 0.065 * Math.sin(t * 0.88 * speedBoost + s)),
      )
    } else {
      const a =
        s > 0
          ? 0.74 + 0.27 * Math.sin(t * 0.71 * speedBoost)
          : 3.99 + 0.27 * Math.sin(t * 0.8 * speedBoost + 0.6)
      const r = this.radius * (0.93 + 0.055 * Math.sin(t * 1.65))
      this.center
        .copy(this.anchor)
        .addScaledVector(this.right, r * Math.cos(a))
        .addScaledVector(this.along, r * Math.sin(a))
        .addScaledVector(this.normal, 0.044 + 0.004 * Math.sin(t * 1.53))
    }
    c.world.lerpVectors(c.origin, this.center, enter)
    this.facing.subVectors(c.world, this.eye)
    const distance = this.facing.length()
    this.facing.normalize()
    c.world.addScaledVector(this.facing, Math.max(0, 0.71 - distance) + 0.135 * c.flash)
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
    const bossScale = c.isBoss ? 1.28 : c.isRare ? 1.12 : 1
    c.size =
      (c.bat ? 0.13 : 0.142) *
      bossScale *
      T.MathUtils.clamp(distance, 0.81, 1.38) *
      T.MathUtils.smoothstep(t, 0.0, 0.52)

    // Periodically telegraph and spit slow glowing crystal orbs once fully entered!
    if (enter >= 0.99 && !c.isRare) {
      c.orbCooldown -= dt
      if (c.orbCooldown <= 0.9 && c.orbCooldown > 0) {
        c.orbWindup = 1 - c.orbCooldown / 0.9
      } else if (c.orbCooldown <= 0) {
        c.orbWindup = 0
        c.orbCooldown = (c.isBoss ? 3.5 : 4.6) + (index % 2) * 1.1
        this.spawnOrb(c, this.eye)
      }
    }

    const mesh = c.bat ? this.bats : this.spiders
    const slot = mesh.count
    this.pivot.position.copy(c.world)
    this.pivot.lookAt(this.eye)
    this.pivot.rotateZ(s * 0.16 * Math.sin(t * 2.39) + (c.bat ? 0.0 : -0.1))
    this.pivot.scale.setScalar(c.size * (1 - 0.18 * c.flash))
    mesh.geometry.attributes.aMood!.setXYZ(slot, c.flash, c === this.focus ? 1 : 0, index * 2.4)
    const shieldCode = c.shield === 'shadow_shield' ? 1 : c.shield === 'flare_shell' ? -1 : 0
    mesh.geometry.attributes.aShield!.setXY(slot, shieldCode, this.isShieldActive(c) ? 1 : 0)
    mesh.geometry.attributes.aSpecies!.setX(slot, c.variantIndex)
    this.pivot.updateMatrix()
    mesh.setMatrixAt(mesh.count++, this.pivot.matrix)
  }

  private updateStageAExtras(dt: number, g: GrapplePulse, ray: T.Ray | null, held: boolean) {
    // 1. Companion Star-Sprite instance inside swarm.bats (0 extra DrawCall!)
    if (this.companionVisible && this.bats.count < BAT_COUNT + 2) {
      const slot = this.bats.count
      this.pivot.up.set(0, 1, 0)
      this.pivot.position.copy(this.companionPos)
      this.pivot.lookAt(this.companionLook)
      if (this.companionFlip > 0.001) this.pivot.rotateX(this.companionFlip)
      this.pivot.scale.setScalar(this.companionScale)
      this.bats.geometry.attributes.aMood!.setXYZ(slot, this.companionFlash, 0.25, 9.1)
      this.bats.geometry.attributes.aShield!.setXY(slot, -1, this.companionFlash > 0.2 ? 0.55 : 0.18)
      this.bats.geometry.attributes.aSpecies!.setX(slot, 4)
      this.pivot.updateMatrix()
      this.bats.setMatrixAt(this.bats.count++, this.pivot.matrix)
    }

    // 2. Geode 10% Golden Treasure Bat circling in living room for 5s!
    if (this.geodeBat.active && this.bats.count < BAT_COUNT + 2) {
      const gb = this.geodeBat
      gb.age += dt
      gb.flash = Math.max(0, gb.flash - dt * 3.5)
      if (gb.age >= gb.duration) {
        gb.active = false
      } else {
        const a = gb.age * 4.4
        gb.position.set(
          gb.center.x + Math.sin(a) * 0.42,
          gb.center.y + 0.12 + Math.sin(a * 1.9) * 0.14,
          gb.center.z + Math.cos(a) * 0.28,
        )
        const slot = this.bats.count
        this.pivot.up.set(0, 1, 0)
        this.pivot.position.copy(gb.position)
        this.pivot.lookAt(this.eye)
        this.pivot.rotateZ(0.28 * Math.sin(gb.age * 11))
        this.pivot.scale.setScalar(gb.size)
        this.bats.geometry.attributes.aMood!.setXYZ(slot, gb.flash, 0.7, 4.7)
        this.bats.geometry.attributes.aShield!.setXY(slot, -1, 0.45)
        this.bats.geometry.attributes.aSpecies!.setX(slot, 3)
        this.pivot.updateMatrix()
        this.bats.setMatrixAt(this.bats.count++, this.pivot.matrix)

        if (held && ray && this.aimGeodeBat(ray)) {
          this.catchGeodeBat(g)
        }
      }
    }

    // 3. Light-Shy Thief Critter inside swarm.spiders (0 extra DrawCall!)
    const th = this.thief
    if (th.state !== 'hidden' && this.spiders.count < SPIDER_COUNT + 1) {
      th.age += dt
      th.flash = Math.max(0, th.flash - dt * 3.2)
      if (th.state === 'sneaking') {
        const gem = th.stolenGem
        if (!gem || !gem.active || gem.lane >= 0) {
          th.state = 'hidden'
          th.stolenGem = null
        } else {
          this.temp.subVectors(gem.position, th.position)
          const dist = this.temp.length()
          if (dist < 0.14) {
            th.state = 'fleeing'
            this.onThiefEvent?.('stole', th.position)
          } else {
            th.position.addScaledVector(this.temp.normalize(), Math.min(dist, dt * 0.62))
          }
        }
      } else if (th.state === 'fleeing') {
        this.temp.subVectors(th.retreatAnchor, th.position)
        const dist = this.temp.length()
        if (dist < 0.15 || th.age > 9.5) {
          if (th.stolenGem && th.stolenGem.active && th.stolenGem.lane < 0) {
            th.stolenGem.active = false
            g.activeCount = Math.max(0, g.activeCount - 1)
          }
          th.stolenGem = null
          th.state = 'hidden'
          th.spawnCooldown = 14
          this.onThiefEvent?.('escaped', th.position)
        } else {
          th.position.addScaledVector(this.temp.normalize(), Math.min(dist, dt * 0.44))
          if (th.stolenGem && th.stolenGem.active && th.stolenGem.lane < 0) {
            th.stolenGem.position.copy(th.position)
            th.stolenGem.position.y += 0.12
            th.stolenGem.home.copy(th.stolenGem.position)
          }
        }
      } else if (th.state === 'stunned') {
        th.stunTimer -= dt
        // Drops/holds gem right beside stunned thief so left-hand tug rescues + bursts stash!
        if (th.stolenGem && th.stolenGem.active && th.stolenGem.lane < 0) {
          th.stolenGem.position.copy(th.position)
          th.stolenGem.position.y += 0.13 + 0.02 * Math.sin(th.age * 14)
          th.stolenGem.home.copy(th.stolenGem.position)
        }
        if (th.stunTimer <= 0) {
          th.state = 'fleeing'
        }
      }

      if (th.state !== 'hidden') {
        const slot = this.spiders.count
        this.pivot.up.set(0, 1, 0)
        this.pivot.position.copy(th.position)
        this.pivot.lookAt(this.eye)
        if (th.state === 'stunned') {
          // Clutching head shaking rapidly while flash-stunned!
          this.pivot.rotateZ(0.32 * Math.sin(th.age * 28))
          this.pivot.rotateX(-0.35)
        } else {
          this.pivot.rotateZ(0.18 * Math.sin(th.age * 11))
        }
        this.pivot.scale.setScalar(th.size * (th.state === 'stunned' ? 0.92 : 1))
        this.spiders.geometry.attributes.aMood!.setXYZ(
          slot,
          th.state === 'stunned' ? 0.45 + 0.35 * Math.sin(th.age * 18) : th.flash,
          th.state === 'stunned' ? 1 : 0.4,
          th.age * 3.1,
        )
        this.spiders.geometry.attributes.aShield!.setXY(slot, th.state === 'stunned' ? -1 : 1, th.state === 'stunned' ? 0.72 : 0.35)
        this.spiders.geometry.attributes.aSpecies!.setX(slot, 5)
        this.pivot.updateMatrix()
        this.spiders.setMatrixAt(this.spiders.count++, this.pivot.matrix)
      }
    } else if (th.spawnCooldown > 0) {
      th.spawnCooldown = Math.max(0, th.spawnCooldown - dt)
    }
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

  private applyDamage(c: Creature, g: GrapplePulse, amount: number, fromParry: boolean) {
    if (!c.alive || (c.hp <= amount && g.available < 5)) return
    c.hp = Math.max(0, c.hp - amount)
    c.flash = 1
    if (c.hp === 0) {
      c.alive = false
      this.busy = 0.19
      this.count--
      if (this.focus === c) this.focus = null
      this.facing.subVectors(this.eye, c.world).normalize()
      this.center.copy(c.world).addScaledVector(this.facing, -0.334)
      const bonusMul = (fromParry && this.parryBonusDrops ? 2 : 1) + (c.isRare ? 1 : 0)
      const keyDrops = Math.min(2 * bonusMul, Math.max(2, g.available - 3))
      const extraDrops = Math.min(3 * bonusMul, Math.max(3, g.available - keyDrops))
      g.scatter(c.rewardGem, c.world, this.center, this.facing, 0.53, keyDrops, false, this.anchor.y, c.isRare, c.isRare)
      g.scatter(
        c.bat ? 'prism_quartz' : 'honey_citrine',
        c.world,
        this.center,
        this.facing,
        0.69,
        extraDrops,
        false,
        this.anchor.y,
        c.isRare,
        c.isRare,
      )
      this.onDefeated?.(c.speciesId, c.isRare, c.world)
    }
    this.onHit?.(c, this.combo++ % 5, c.world)
  }

  private impact(c: Creature, g: GrapplePulse) {
    if (!c.alive) return
    if (this.isShieldActive(c)) {
      c.flash = 0.5
      this.onShieldBounce?.(c, c.shield)
      return
    }
    this.applyDamage(c, g, 1, false)
  }

  private updateOrbs(dt: number, g: GrapplePulse, leanDir: -1 | 0 | 1) {
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i]!
      if (!o.active) continue
      o.age += dt
      o.position.addScaledVector(o.velocity, dt)
      if (o.parried) {
        const src = o.source
        if (src && src.alive) {
          o.velocity.subVectors(src.world, o.position).normalize().multiplyScalar(PARRIED_ORB_SPEED)
          if (o.position.distanceToSquared(src.world) <= 0.24 * 0.24 || o.age > 1.2) {
            src.shieldBroken = true
            this.applyDamage(src, g, 6, true)
            o.active = false
            o.source = null
          }
        } else if (o.age > 0.65) {
          o.active = false
          o.source = null
        }
        continue
      }
      // Hostile slow glowing crystal orb approaching the player.
      const traveled = o.position.distanceTo(o.origin)
      if (traveled >= o.travelDist - 0.14 || o.age > 4.5) {
        const lateralMiss = o.position.distanceTo(this.eye)
        o.active = false
        o.source = null
        if (leanDir !== 0 || lateralMiss >= 0.24) {
          this.onOrbDodged?.()
        } else {
          this.onOrbHitPlayer?.()
        }
      }
    }
  }

  update(
    dt: number,
    eye: T.Vector3 | null,
    ray: T.Ray | null,
    held: boolean,
    tier: ToolTier,
    muzzle: T.Vector3,
    g: GrapplePulse,
    leanDir: -1 | 0 | 1 = 0,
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
    this.updateStageAExtras(dt, g, ray, held)
    this.bats.instanceMatrix.needsUpdate = this.spiders.instanceMatrix.needsUpdate = true
    this.bats.geometry.attributes.aMood!.needsUpdate =
      this.spiders.geometry.attributes.aMood!.needsUpdate = true
    this.bats.geometry.attributes.aShield!.needsUpdate =
      this.spiders.geometry.attributes.aShield!.needsUpdate = true
    this.bats.geometry.attributes.aSpecies!.needsUpdate =
      this.spiders.geometry.attributes.aSpecies!.needsUpdate = true
    this.bats.visible = this.bats.count > 0
    this.spiders.visible = this.spiders.count > 0
    this.updateOrbs(dt, g, leanDir)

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
    if (this.focus) {
      fx.add(Ink.critter, this.focus.world, this.focus.size * (this.focus.bat ? 1.43 : 1.22), 1, time, 0.017)
      if (this.isShieldActive(this.focus)) {
        fx.add(
          Ink.shield,
          this.focus.world,
          this.focus.size * 1.75,
          0.92,
          this.focus.shield === 'shadow_shield' ? -1 : 1,
          0.02,
        )
      }
    }
    if (this.geodeBat.active) {
      fx.add(Ink.shield, this.geodeBat.position, 0.16, 0.92, 1, 0.016)
    }
    if (this.thief.state !== 'hidden') {
      if (this.thief.state === 'stunned') {
        // Spinning golden stun stars halo above the flash-stunned Thief Critter!
        this.temp.copy(this.thief.position)
        this.temp.y += 0.16
        fx.add(Ink.shield, this.temp, 0.17, 0.98, 1, 0.018)
        fx.add(Ink.aim, this.thief.position, 0.19, 0.92, time * 5.2, 0.016)
      } else {
        fx.add(Ink.critter, this.thief.position, 0.17, 0.85, time * 2.4, 0.016)
      }
    }
    for (let i = 0; i < this.stock.length; i++) {
      const c = this.stock[i]!
      if (!c.alive) continue
      if (c.isRare) {
        fx.add(Ink.shield, c.world, c.size * 1.55, 0.85, 1, 0.018)
      }
      if (c.orbWindup > 0.05) {
        fx.add(Ink.orb, c.world, 0.05 + 0.06 * c.orbWindup, 0.72 * c.orbWindup, time, 0.01)
      }
    }
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i]!
      if (!o.active) continue
      const phase = o.parried ? -1 : time
      fx.add(Ink.orb, o.position, o.parried ? 0.13 : 0.105, 0.96, phase, 0.016)
      if (o.parried) {
        fx.add(Ink.comet, o.origin, 0.025, 0.85, time, 0.004, 1, o.position)
      }
    }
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

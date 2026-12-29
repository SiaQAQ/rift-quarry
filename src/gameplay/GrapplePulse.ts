import * as T from 'three'
import { GEM_IDS, type GemId, type ToolTier } from '../types/contracts'
import { V2_PHASE1_CONFIG, V2_PHASE2_CONFIG, V3_STAGE_A_CONFIG, type WorkshopTier } from '../types/contracts-v2'

export const AIM_COSINE = Math.cos((24 * Math.PI) / 180)
export const CRITTER_AIM_COSINE = Math.cos((16 * Math.PI) / 180)
export const TUG_AIM_COSINE = Math.cos((26 * Math.PI) / 180)
export const FLOOR_LIMIT = 0.16
export const LOOT_CAPACITY = 64
export const MAX_VORTEX_LANES = V2_PHASE1_CONFIG.VORTEX_PULL_LIMIT_T2
export const MAX_WORKSHOP_VORTEX_LANES = V2_PHASE2_CONFIG.WORKSHOP_GRAPPLE_LIMITS[4]

export type TugTargetKind = 'none' | 'node' | 'secret_alcove' | 'thief'

export class LooseGem {
  active = false
  inShaft = false
  gemId: GemId = GEM_IDS[0]!
  readonly position = new T.Vector3()
  readonly start = new T.Vector3()
  readonly gate = new T.Vector3()
  readonly home = new T.Vector3()
  readonly from = new T.Vector3()
  age = 0
  flight = 0
  pull = 0
  lane = -1
  highlight = 0
  phase = 0
  size = 0.083
  fromPeek = false
  fromTide = false
}
export type CollectionListener = (id: GemId, chain: number, at: T.Vector3, fromPeek?: boolean, fromTide?: boolean) => void

// Aim helpers use the direction of a normalized world-space controller ray.
// No raycaster intersections, mesh allocations or per-target sorting.
export function insideCone(ray: T.Ray, point: T.Vector3, cosine = AIM_COSINE) {
  const x = point.x - ray.origin.x,
    y = point.y - ray.origin.y,
    z = point.z - ray.origin.z
  const forward = x * ray.direction.x + y * ray.direction.y + z * ray.direction.z
  return forward > 0 && forward * forward + 1e-12 >= (x * x + y * y + z * z) * cosine * cosine
}

export class GrapplePulse {
  readonly loot = Array.from({ length: LOOT_CAPACITY }, () => new LooseGem())
  readonly links: (LooseGem | null)[] = Array.from({ length: MAX_WORKSHOP_VORTEX_LANES }, () => null)
  /** 0 = legacy ToolTier (1->4, 2->8); 1..4 = Phase 2 Workshop (4->6->8->12 gems!) */
  workshopTier: 0 | WorkshopTier = 0
  // Stage A: Tug-of-War embedded heavy treasure anchor state (Zero-GC)
  tugHooked = false
  tugKind: TugTargetKind = 'none'
  tugIndex = -1
  tugTension = 0
  tugPullDistance = 0
  tugRipped = false
  readonly tugAnchor = new T.Vector3()
  private readonly tugHookHand = new T.Vector3()
  private readonly tugPrevHand = new T.Vector3()
  private readonly tugPullDir = new T.Vector3()
  private tugHoldTime = 0
  private tugTickTimer = 0
  private side = new T.Vector3()
  private up = new T.Vector3()
  private offset = new T.Vector3()
  private beamPoint = new T.Vector3()
  private chain = 0
  private idle = 0
  private sequence = 0
  target: LooseGem | null = null
  activeCount = 0
  pulling = 0
  onCollect: CollectionListener | null = null
  onTugTensionTick: ((tension: number) => void) | null = null

  reset() {
    for (let i = 0; i < this.loot.length; i++) this.loot[i]!.active = false
    this.links.fill(null)
    this.target = null
    this.activeCount = this.pulling = this.chain = this.idle = 0
    this.releaseTug()
  }

  releaseTug() {
    this.tugHooked = false
    this.tugKind = 'none'
    this.tugIndex = -1
    this.tugTension = 0
    this.tugPullDistance = 0
    this.tugHoldTime = 0
    this.tugTickTimer = 0
    this.tugRipped = false
  }

  /** Begin hooking a loosened Geode, Secret Alcove treasure, or Stunned Thief with the starlight tether. */
  hookTug(kind: TugTargetKind, index: number, anchorWorld: T.Vector3, handWorld: T.Vector3) {
    this.tugHooked = true
    this.tugKind = kind
    this.tugIndex = index
    this.tugAnchor.copy(anchorWorld)
    this.tugHookHand.copy(handWorld)
    this.tugPrevHand.copy(handWorld)
    this.tugPullDir.subVectors(handWorld, anchorWorld)
    if (this.tugPullDir.lengthSq() < 1e-6) this.tugPullDir.set(0, 0, 1)
    else this.tugPullDir.normalize()
    this.tugTension = 0.08
    this.tugPullDistance = 0
    this.tugHoldTime = 0
    this.tugTickTimer = 0
    this.tugRipped = false
  }

  /**
   * Update an active Tug-of-War pull:
   * - VR physical pull: yanking wrist back >= 0.16m (or brisk yank >= 0.85 m/s over >= 0.08m) rips it free!
   * - Comfort/Seated or Desktop: holding tether 0.85s (or pressing instantBoost) builds tension to 100% and pops it free!
   */
  updateTug(
    dt: number,
    held: boolean,
    handWorld: T.Vector3,
    anchorWorld: T.Vector3,
    comfortAutoPull: boolean,
    instantBoost = false,
  ): boolean {
    this.tugRipped = false
    if (!this.tugHooked) return false
    if (!held) {
      this.releaseTug()
      return false
    }
    this.tugAnchor.copy(anchorWorld)
    this.tugHoldTime += dt
    this.tugTickTimer += dt

    this.offset.subVectors(handWorld, this.tugHookHand)
    const pullBack = this.offset.dot(this.tugPullDir)
    this.tugPullDistance = Math.max(0, pullBack)

    this.offset.subVectors(handWorld, this.tugPrevHand)
    const pullSpeed = dt > 0.001 ? this.offset.dot(this.tugPullDir) / dt : 0
    this.tugPrevHand.copy(handWorld)

    const physicalRatio = this.tugPullDistance / V3_STAGE_A_CONFIG.TUG_PULL_BACK_METERS
    const holdRatio = comfortAutoPull
      ? this.tugHoldTime / V3_STAGE_A_CONFIG.TUG_COMFORT_HOLD_SECONDS
      : this.tugHoldTime / 1.55
    const briskYank =
      pullSpeed >= V3_STAGE_A_CONFIG.TUG_PULL_SPEED_THRESHOLD &&
      this.tugPullDistance >= V3_STAGE_A_CONFIG.TUG_PULL_BACK_METERS * 0.5

    this.tugTension = T.MathUtils.clamp(Math.max(this.tugTension, physicalRatio, holdRatio), 0.08, 1)
    if (this.tugTickTimer >= 0.14) {
      this.tugTickTimer = 0
      this.onTugTensionTick?.(this.tugTension)
    }

    if (
      instantBoost ||
      this.tugPullDistance >= V3_STAGE_A_CONFIG.TUG_PULL_BACK_METERS ||
      briskYank ||
      (comfortAutoPull && this.tugHoldTime >= V3_STAGE_A_CONFIG.TUG_COMFORT_HOLD_SECONDS)
    ) {
      this.tugTension = 1
      this.tugRipped = true
      return true
    }
    return false
  }

  /** Collect a loose gem directly (used when CompanionGuide fetches a stray gem back to the player's hand). */
  collectDirect(g: LooseGem) {
    if (!g.active || g.lane >= 0) return false
    g.active = false
    this.activeCount = Math.max(0, this.activeCount - 1)
    this.idle = 0
    this.onCollect?.(g.gemId, this.chain++, g.position, g.fromPeek, g.fromTide)
    return true
  }

  release() {
    for (let i = 0; i < MAX_WORKSHOP_VORTEX_LANES; i++) {
      const g = this.links[i]
      if (!g) continue
      g.lane = -1
      g.home.copy(g.position)
      g.age = g.flight + 1
      this.links[i] = null
    }
    this.pulling = 0
    this.releaseTug()
  }

  // If the opening changes, any remaining deep drops finish rising. They
  // cannot be stranded below a floor that is no longer transparent.
  surfaceDrops() {
    for (let i = 0; i < this.loot.length; i++) {
      const g = this.loot[i]!
      if (!g.active || !g.inShaft) continue
      g.inShaft = false
      g.home.y = Math.max(g.home.y, FLOOR_LIMIT + 0.19)
      g.position.y = Math.max(g.position.y, FLOOR_LIMIT)
    }
  }

  get available() {
    return LOOT_CAPACITY - this.activeCount
  }

  // The first half of the trajectory passes through the aperture. The second
  // half fans out in front of it. All loot lives in the foreground scene.
  scatter(
    id: GemId,
    from: T.Vector3,
    center: T.Vector3,
    normal: T.Vector3,
    radius: number,
    count: number,
    shaft = false,
    roomCeiling = Infinity,
    fromPeek = false,
    fromTide = false,
  ) {
    this.side.set(normal.z, 0, -normal.x)
    if (this.side.lengthSq() < 0.001) this.side.set(1, 0, 0)
    this.side.normalize()
    this.up.crossVectors(normal, this.side).normalize()
    this.offset.subVectors(from, center)
    const depth = -normal.dot(this.offset)
    this.offset.addScaledVector(normal, depth).multiplyScalar(1 / (1 + Math.max(0, depth) * 0.63))
    this.offset.clampLength(0, 0.66 * radius)
    const room = Number.isFinite(roomCeiling)
    let added = 0
    const phase = this.sequence++ * 2.39
    for (let i = 0; i < this.loot.length && added < count; i++) {
      const g = this.loot[i]!
      if (g.active) continue
      const angle = phase + (added * 2 * Math.PI) / count
      const spread = T.MathUtils.clamp(radius * 0.32, 0.16, 0.36)
      g.active = true
      g.inShaft = shaft
      g.gemId = id
      g.fromPeek = fromPeek
      g.fromTide = fromTide
      g.age = g.pull = g.highlight = 0
      g.lane = -1
      g.phase = angle
      g.size = 0.092 + 0.018 * Math.sin(i * 17 + 0.18)
      g.flight = room ? 0.34 + 0.022 * added : 0.46 + 0.04 * added
      g.start.copy(from)
      g.position.copy(from)
      if (!shaft) g.position.y = Math.max(FLOOR_LIMIT, g.position.y)
      g.gate
        .copy(center)
        .add(this.offset)
        .addScaledVector(this.side, Math.cos(angle) * radius * (room ? 0.31 : 0.11))
        .addScaledVector(this.up, Math.sin(angle) * radius * (room ? 0.28 : 0.07))
      g.home
        .copy(center)
        .addScaledVector(this.offset, 0.8)
        .addScaledVector(normal, 0.32 + 0.12 * (1 + Math.cos(angle * 2)))
        .addScaledVector(this.side, Math.cos(angle) * spread)
        .addScaledVector(this.up, 0.075 + Math.sin(angle) * spread * 0.76)
      if (shaft) {
        g.flight = 0.86 + added * 0.08
        g.gate.addScaledVector(normal, -0.3 * radius)
        g.home
          .copy(center)
          .addScaledVector(this.offset, 0.59)
          .addScaledVector(normal, -(0.13 + 0.21 * added) * radius)
          .addScaledVector(this.side, Math.cos(angle) * radius * 0.27)
          .addScaledVector(this.up, Math.sin(angle) * radius * 0.25)
      } else {
        g.home.y = Math.max(FLOOR_LIMIT + 0.08, Math.min(roomCeiling - 0.22, g.home.y))
        g.gate.y = Math.min(g.gate.y, roomCeiling - 0.18)
      }
      this.activeCount++
      added++
    }
    return added
  }

  aim(ray: T.Ray) {
    let result: LooseGem | null = null,
      best = -Infinity
    const wideFunnel = this.workshopTier >= 4 ? 1.05 : this.workshopTier >= 3 ? 0.76 : 0.56
    const nearHandRadius = this.workshopTier >= 4 ? 1.35 : 0.82
    for (let i = 0; i < this.loot.length; i++) {
      const g = this.loot[i]!
      if (!g.active || g.lane !== -1 || g.age < g.flight * 0.12) continue
      this.offset.subVectors(g.position, ray.origin)
      const distSq = this.offset.lengthSq()
      if (distSq < 1e-8) {
        result = g
        break
      }
      const dist = Math.sqrt(distSq)
      const forward = this.offset.dot(ray.direction)
      const inCone = forward > 0 && forward >= dist * AIM_COSINE
      // Generous starlight vortex suction cone + near-hand magnetic aura (scales up at Workshop T3/T4!).
      const perpSq = Math.max(0, distSq - forward * forward)
      const nearBeam = forward > -0.15 && forward < 6.4 && perpSq <= wideFunnel * wideFunnel
      const nearHand = distSq <= nearHandRadius * nearHandRadius
      if (!inCone && !nearBeam && !nearHand) continue
      const score = forward / dist - 0.002 * dist + (nearHand ? 0.32 : 0)
      if (score > best) {
        best = score
        result = g
      }
    }
    return result
  }

  update(
    dt: number,
    ray: T.Ray | null,
    hand: T.Vector3,
    held: boolean,
    tier: ToolTier,
    other: T.Ray | null = null,
  ) {
    const wt = this.workshopTier
    const limit =
      wt > 0
        ? V2_PHASE2_CONFIG.WORKSHOP_GRAPPLE_LIMITS[wt]!
        : tier === 1
          ? V2_PHASE1_CONFIG.VORTEX_PULL_LIMIT_T1
          : V2_PHASE1_CONFIG.VORTEX_PULL_LIMIT_T2
    const duration =
      wt > 0
        ? V2_PHASE2_CONFIG.WORKSHOP_GRAPPLE_FLIGHTS[wt]!
        : tier === 2
          ? V2_PHASE1_CONFIG.VORTEX_FLIGHT_T2
          : V2_PHASE1_CONFIG.VORTEX_FLIGHT_T1

    if (held && ray && !this.tugHooked) {
      let grabbed = 0
      for (let i = 0; i < limit; i++) {
        if (this.links[i]) continue
        const g = this.aim(ray)
        if (!g) break
        g.lane = i
        // Micro-stagger launches so rapid 4/6/8/12-gem bursts stream in as musical pearls.
        g.pull = -grabbed * (wt >= 4 ? 0.01 : 0.014)
        g.from.copy(g.position)
        this.links[i] = g
        this.pulling++
        grabbed++
      }
    }
    const l = ray ? this.aim(ray) : null,
      r = other ? this.aim(other) : null
    this.target = l
    this.idle += dt
    if (this.idle > 1.45 && !this.pulling) this.chain = 0
    const suctionRange = wt >= 4 ? 2.45 : wt >= 3 ? 1.95 : 1.65
    for (let i = 0; i < this.loot.length; i++) {
      const g = this.loot[i]!
      if (!g.active) continue
      g.age += dt
      g.highlight = T.MathUtils.damp(g.highlight, g === l || g === r || g.lane >= 0 ? 1 : 0, 14, dt)
      if (g.lane >= 0) {
        g.pull += dt
        const t = T.MathUtils.clamp(g.pull / duration, 0, 1)
        // Hyper-speed magnetic vortex whip with near-hand secondary acceleration surge!
        const p =
          t < 0.52
            ? 0.38 * (t / 0.52) * (t / 0.52)
            : 0.38 + 0.62 * Math.pow((t - 0.52) / 0.48, 1.38)
        g.position.lerpVectors(g.from, hand, p)
        // Narrowing spiral funnel into the left palm.
        const swirlRadius = (1 - p) * Math.sin(Math.PI * t) * (0.075 + 0.016 * (g.lane % 4))
        const swirlAngle = g.lane * 1.5708 + t * 9.2
        g.position.y += Math.sin(swirlAngle) * swirlRadius + Math.sin(Math.PI * t) * 0.055
        g.position.x += Math.cos(swirlAngle) * swirlRadius
        if (t >= 1) {
          this.links[g.lane] = null
          g.active = false
          g.lane = -1
          this.pulling--
          this.activeCount--
          this.idle = 0
          this.onCollect?.(g.gemId, this.chain++, g.position, g.fromPeek, g.fromTide)
          continue
        }
      } else if (g.age < g.flight) {
        const t = g.age / g.flight
        if (t < 0.42) {
          const q = t / 0.42
          g.position.lerpVectors(g.start, g.gate, q)
          g.position.y += 0.045 * 4 * q * (1 - q)
        } else {
          const q = (t - 0.42) / 0.58
          g.position.lerpVectors(g.gate, g.home, 1 - (1 - q) * (1 - q))
          g.position.y += 0.16 * 4 * q * (1 - q)
        }
      } else {
        // Strong vortex funnel suction pulls nearby loose gems rapidly toward the beam axis!
        if (held && ray && !this.tugHooked) {
          this.offset.subVectors(g.home, ray.origin)
          const along = this.offset.dot(ray.direction)
          if (along > 0 && along < 6.4) {
            ray.at(Math.max(0.22, along * 0.8), this.beamPoint)
            const lateral = this.beamPoint.distanceTo(g.home)
            if (lateral < suctionRange) {
              const pullRate = Math.min(1, dt * (4.1 - lateral * (2.6 / suctionRange)))
              g.home.lerp(hand, pullRate * 0.55)
              g.home.lerp(this.beamPoint, pullRate * 0.5)
              g.highlight = Math.max(g.highlight, 0.65)
            }
          }
        }
        const t = g.age - g.flight
        g.position.copy(g.home)
        g.position.y += (1 - Math.exp(-4 * t)) * 0.033 * Math.sin(g.phase + t * 2.18)
        g.position.x += 0.018 * Math.sin(t * 1.63 + g.phase) * (1 - Math.exp(-3 * t))
      }
      if (g.position.y >= FLOOR_LIMIT && g.lane >= 0) g.inShaft = false
      if (!g.inShaft && g.position.y < FLOOR_LIMIT)
        g.position.y = FLOOR_LIMIT + Math.min(0.07, (FLOOR_LIMIT - g.position.y) * 0.24)
    }
  }
}

import * as T from 'three'
import {
  GEM_IDS,
  KEYSTONE_GEM_IDS,
  type GemId,
  type MineableNodeState,
  type ToolTier,
} from '../types/contracts'
import {
  V2_PHASE1_CONFIG,
  V2_PHASE2_CONFIG,
  V3_STAGE_A_CONFIG,
  type BuriedDepositKind,
  type LightPhase,
  type OrePhaseTrait,
  type UnboxKind,
  type WorkshopTier,
} from '../types/contracts-v2'
import type { OreSite, SecretWallSpec } from '../assets/Cavern'
import { sonarAlpha, sonarOrigin, sonarRadius } from '../shaders/HandcraftedCelRockShader'
import { nodeBuried, nodePhases } from '../shaders/HeroCrystalShader'
import { GrapplePulse, TUG_AIM_COSINE, insideCone } from './GrapplePulse'
import { BoomerangThrow } from './BoomerangThrow'

export const CHARGE_SECONDS = V2_PHASE1_CONFIG.CHARGE_ARMOR_PIERCE_SECONDS
export const LIGHT_FLICK_SPEED = V2_PHASE1_CONFIG.LIGHT_FLICK_SPEED
export const PERFECT_CATCH_WINDOW = V2_PHASE1_CONFIG.PERFECT_CATCH_WINDOW_SECONDS
export const CHIP_COUNT = 16
export const MIN_WALL_DISTANCE = 0.18,
  MAX_WALL_DISTANCE = 4.2,
  MAX_THROW_DISTANCE = 7.2

export type OrePhaseEventKind =
  | 'shell_melted'
  | 'need_day'
  | 'need_night'
  | 'need_day_shell'
  | 'need_night_core'
  | 'need_tide'
  | 'peek_found'
  | 'rock_crusted_loosened'

function traitCode(trait: OrePhaseTrait): number {
  switch (trait) {
    case 'day_only':
      return 1
    case 'night_only':
      return 2
    case 'dual_shell':
      return 3
    case 'tide_flash':
      return 4
    default:
      return 0
  }
}

type MutableNode = { -readonly [K in keyof MineableNodeState]: MineableNodeState[K] }
class Node implements MutableNode {
  readonly id: string
  gemId: GemId = GEM_IDS[0]!
  hp = 3
  maxHp = 3
  position: [number, number, number] = [0, 0, 0]
  isKeystone = false
  fractured = false
  phaseTrait: OrePhaseTrait = 'neutral'
  shellIntact = false
  isPeekSecret = false
  peekDiscovered = false
  buriedDeposit: BuriedDepositKind = 'none'
  rarityTier: 0 | 1 | 2 | 3 = 0
  /** 1.0 = buried under rough rock crust, 0.42 = cracked/loosened ready to yank, 0 = exposed */
  buriedCrust = 0
  sonarTimer = 0
  sonarPinged = false
  tugState: 'none' | 'loosened' | 'pulled' = 'none'
  tugTension = 0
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
  tertiary = -1
  damage = 1
  secondaryDamage = 0
  tertiaryDamage = 0
  thrown = true
  charged = false
  wide = false
  perfectCatch = false
  dodgeCrit = false
  isSecretWall = false
  age = 0
  duration = 0.2
  ricochetTime = 0
  tertiaryTime = 0
  hit = false
  ricochetHit = false
  tertiaryHit = false
  readonly start = new T.Vector3()
  readonly end = new T.Vector3()
  readonly ricochetEnd = new T.Vector3()
  readonly tertiaryEnd = new T.Vector3()
}
class Chip {
  life = 0
  readonly position = new T.Vector3()
  readonly velocity = new T.Vector3()
  id: GemId = GEM_IDS[0]!
  floor = 0
  isRockShell = false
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
  /** 1..4 阶工坊等级（1=轻甩, 2=二连弹跳, 3=快蓄破甲弹反, 4=三连弹跳星穹雷神锤） */
  workshopHammerTier: WorkshopTier = 1
  /** 双相秘矿雷达护符等级 (0..2) */
  phaseRadarLevel: 0 | 1 | 2 = 0
  charge = 0
  gripping = false
  shaft = false
  lightPhase: LightPhase = 'day'
  tideFlashActive = false
  perfectCatchTimer = 0
  catchChain = 0

  // ---- Stage A: Sonar Pulse + Hit-Stop + Breakable Secret Wall (100% Zero-GC) ----
  sonarActive = false
  sonarRadiusValue = 0
  sonarCooldown = 0
  readonly sonarOriginPos = new T.Vector3()
  private sonarEchoHits = 0
  hitStopTimer = 0
  secretActive = false
  secretHp = 2
  secretMaxHp = 2
  secretBroken = false
  secretCollapse = 0
  secretFlash = 0
  secretSonarTimer = 0
  secretSonarPinged = false
  secretAimed = false
  secretRewardKind: UnboxKind = 'geode'
  secretTugState: 'none' | 'loosened' | 'pulled' = 'none'
  secretTugTension = 0
  readonly secretLocal = new T.Vector3()
  readonly secretWorld = new T.Vector3()
  readonly secretAlcoveLocal = new T.Vector3()
  readonly secretAlcoveWorld = new T.Vector3()
  secretRadius = 0.44
  private secretUniform: T.Vector4 | null = null

  private traverse = new T.Vector3()
  private along = new T.Vector3()
  onHit: ((node: MineableNodeState, step: number) => void) | null = null
  onNodeStruck: ((nodeIndex: number, trait: OrePhaseTrait, fractured: boolean, isPeek: boolean, inTide: boolean) => void) | null = null
  onThrowEvent: ((charged: boolean, perfectCatch: boolean, ricochetTargets: number, dodgeCrit: boolean) => void) | null = null
  onCatch: ((chain: number) => void) | null = null
  onChargeReady: (() => void) | null = null
  onPhaseEvent: ((kind: OrePhaseEventKind, node: MineableNodeState) => void) | null = null
  onSonarPulse: ((origin: T.Vector3) => void) | null = null
  onSonarEcho: ((rarityTier: number, at: T.Vector3, isSecretWall: boolean) => void) | null = null
  onRockShellCrack: ((at: T.Vector3, brokenWall: boolean) => void) | null = null
  /** Optional hook allowing QuarryPlay to intercept a flick to parry an orb or hit a critter */
  onCustomThrow: ((ray: T.Ray, head: T.Vector3, charged: boolean, perfectCatch: boolean) => boolean) | null = null
  private state: T.Vector4[] = []
  private phaseUniforms: T.Vector4[] = nodePhases()
  private buriedUniforms: T.Vector4[] = nodeBuried()
  private radius = 1
  private combo = 0
  private comboTime = 0
  private cooldown = 0
  private depleted = 0
  private cursor = 0
  private last = new T.Vector3()
  private delta = new T.Vector3()
  private freeTarget = new T.Vector3()
  private sampling = false
  private armed = true
  private locked = -1
  private grace = 0
  private prevTrigger = false
  private holdTime = 0
  private thrownWhileHeld = false
  private chargeNotified = false
  private recentPeak = 0
  private recentPeakAge = 1
  count = 0
  right = -1
  left = -1

  /** 当前生效的飞锤等级（向后兼容直接设置 tier=2 的旧单测） */
  get effectiveHammerTier(): WorkshopTier {
    return (this.workshopHammerTier > this.tier ? this.workshopHammerTier : this.tier) as WorkshopTier
  }

  /** 当前蓄力时长（T1/T2 0.40s，T3 0.28s，T4 0.24s） */
  get chargeDurationSeconds(): number {
    return this.workshopHammerTier >= 3
      ? V2_PHASE2_CONFIG.WORKSHOP_HAMMER_CHARGE_SECONDS[this.workshopHammerTier]!
      : CHARGE_SECONDS
  }

  bind(
    sites: readonly OreSite[],
    state: T.Vector4[],
    model: T.Matrix4,
    shaft = false,
    phase: T.Vector4[] = nodePhases(),
    buried: T.Vector4[] = nodeBuried(),
    secretWall?: SecretWallSpec,
    secretUniform?: T.Vector4,
  ) {
    this.grapple.surfaceDrops()
    this.shaft = shaft
    this.count = Math.min(8, sites.length)
    this.state = state
    this.phaseUniforms = phase
    this.buriedUniforms = buried
    this.secretUniform = secretUniform ?? null
    if (secretWall) {
      this.secretActive = true
      this.secretLocal.fromArray(secretWall.center)
      this.secretAlcoveLocal.fromArray(secretWall.alcoveCenter)
      this.secretRadius = secretWall.radius
      this.secretRewardKind = secretWall.rewardKind
    } else {
      this.secretActive = false
    }
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!,
        site = sites[i]!
      n.local.fromArray(site.center)
      n.gemId = site.gemId
      n.height = site.height
      n.isKeystone = KEYSTONE_GEM_IDS.includes(n.gemId)
      n.phaseTrait = site.phaseTrait ?? 'neutral'
      n.isPeekSecret = !!site.isPeekSecret
      n.peekDiscovered = false
      n.buriedDeposit = site.buriedDeposit ?? 'none'
      n.rarityTier = site.rarityTier ?? (n.isKeystone ? 2 : 0)
      n.maxHp = n.isKeystone ? 4 : n.phaseTrait === 'dual_shell' ? 2 : 3
    }
    this.place(model)
    this.refresh()
  }

  /** Switch visual shader uniform arrays (e.g. Wall Day <-> Night) without wiping mined progress or melted shells! */
  rebindVisuals(
    state: T.Vector4[],
    phase: T.Vector4[],
    sites?: readonly OreSite[],
    buried?: T.Vector4[],
    secretUniform?: T.Vector4,
  ) {
    this.state = state
    this.phaseUniforms = phase
    if (buried) this.buriedUniforms = buried
    if (secretUniform) this.secretUniform = secretUniform
    if (sites) {
      for (let i = 0; i < this.count && i < sites.length; i++) {
        const n = this.nodes[i]!,
          site = sites[i]!
        n.gemId = site.gemId
        n.isKeystone = KEYSTONE_GEM_IDS.includes(n.gemId)
      }
    }
    this.syncUniforms()
  }

  setLightPhase(phase: LightPhase, tideFlash = this.tideFlashActive) {
    this.lightPhase = phase
    this.tideFlashActive = tideFlash
    this.syncUniforms()
  }

  /** Stage A: Emit pure-shader Sonar exploration pulse (0 DrawCalls, 0 GC) revealing buried sites & secret wall for 3.5s! */
  triggerSonar(origin: T.Vector3): boolean {
    if (this.sonarCooldown > 0) return false
    this.sonarActive = true
    this.sonarRadiusValue = 0.08
    this.sonarCooldown = V3_STAGE_A_CONFIG.SONAR_COOLDOWN_SECONDS
    this.sonarEchoHits = 0
    this.sonarOriginPos.copy(origin)
    sonarOrigin.value.copy(origin)
    sonarRadius.value = 0.08
    sonarAlpha.value = 1
    for (let i = 0; i < this.count; i++) this.nodes[i]!.sonarPinged = false
    this.secretSonarPinged = false
    this.onSonarPulse?.(origin)
    return true
  }

  /** Locate the highest-value hidden buried site or intact secret wall for CompanionGuide hinting. */
  findBestHiddenTarget(out: T.Vector3): boolean {
    if (this.secretActive && !this.secretBroken) {
      out.copy(this.secretWorld)
      return true
    }
    let bestScore = -1
    let found = false
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      if (n.fractured || n.tugState === 'pulled') continue
      if (n.buriedCrust > 0.5 || n.tugState === 'loosened') {
        const score = n.rarityTier + (n.tugState === 'loosened' ? 4 : 0)
        if (score > bestScore) {
          bestScore = score
          out.copy(n.world)
          found = true
        }
      }
    }
    return found
  }

  readonly aimedTug: {
    kind: 'node' | 'secret_alcove'
    index: number
    rewardKind: UnboxKind
    readonly position: T.Vector3
  } = {
    kind: 'node',
    index: -1,
    rewardKind: 'geode',
    position: new T.Vector3(),
  }

  /** Find a loosened buried deposit or exposed secret-alcove treasure ready for Left-Hand Tug-of-War (Zero-GC)! */
  findAimedTugDeposit(ray: T.Ray): boolean {
    // Prefer the exposed secret alcove treasure first if aimed!
    if (
      this.secretActive &&
      this.secretBroken &&
      this.secretTugState === 'loosened' &&
      insideCone(ray, this.secretAlcoveWorld, TUG_AIM_COSINE)
    ) {
      this.aimedTug.kind = 'secret_alcove'
      this.aimedTug.index = -1
      this.aimedTug.rewardKind = this.secretRewardKind
      this.aimedTug.position.copy(this.secretAlcoveWorld)
      return true
    }
    let bestIdx = -1
    let bestScore = -Infinity
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      if (n.fractured || n.tugState !== 'loosened') continue
      if (!insideCone(ray, n.world, TUG_AIM_COSINE)) continue
      const score = this.delta.subVectors(n.world, ray.origin).normalize().dot(ray.direction)
      if (score > bestScore) {
        bestScore = score
        bestIdx = i
      }
    }
    if (bestIdx >= 0) {
      const n = this.nodes[bestIdx]!
      this.aimedTug.kind = 'node'
      this.aimedTug.index = bestIdx
      this.aimedTug.rewardKind = n.buriedDeposit === 'dusty_relic' ? 'dusty_relic' : 'geode'
      this.aimedTug.position.copy(n.world)
      return true
    }
    return false
  }

  /** Mark a loosened node or secret alcove deposit as pulled out by Tug-of-War! */
  markDepositPulled(kind: 'node' | 'secret_alcove', index: number) {
    if (kind === 'secret_alcove') {
      this.secretTugState = 'pulled'
      this.secretTugTension = 0
      return
    }
    const n = this.nodes[index]
    if (!n) return
    n.tugState = 'pulled'
    n.tugTension = 0
    if (!n.fractured) {
      n.hp = 0
      n.fractured = true
      n.buriedCrust = 0
      this.depleted++
    }
    this.syncUniforms()
  }

  setDepositTugTension(kind: 'node' | 'secret_alcove', index: number, tension: number) {
    if (kind === 'secret_alcove') {
      this.secretTugTension = tension
      return
    }
    const n = this.nodes[index]
    if (n) n.tugTension = tension
  }

  discoverPeekSecret(): MineableNodeState | null {
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      if (n.isPeekSecret && !n.fractured && !n.peekDiscovered) {
        n.peekDiscovered = true
        n.sonarTimer = Math.max(n.sonarTimer, V3_STAGE_A_CONFIG.SONAR_REVEAL_SECONDS)
        n.flash = 0.85
        this.onPhaseEvent?.('peek_found', n)
        this.syncUniforms()
        return n
      }
    }
    return null
  }

  isNodeActiveInPhase(n: Node): boolean {
    if (n.phaseTrait === 'neutral') return true
    if (n.phaseTrait === 'day_only') return this.lightPhase === 'day'
    if (n.phaseTrait === 'night_only') return this.lightPhase === 'night'
    if (n.phaseTrait === 'dual_shell') return n.shellIntact ? this.lightPhase === 'day' : this.lightPhase === 'night'
    return this.tideFlashActive
  }

  place(model: T.Matrix4) {
    this.radius = this.delta.setFromMatrixColumn(model, 0).length()
    this.center.setFromMatrixPosition(model)
    this.normal.set(0, 0, 1).transformDirection(model)
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      n.world.copy(n.local).applyMatrix4(model).toArray(n.position)
    }
    if (this.secretActive) {
      this.secretWorld.copy(this.secretLocal).applyMatrix4(model)
      this.secretAlcoveWorld.copy(this.secretAlcoveLocal).applyMatrix4(model)
    }
  }

  refresh() {
    this.depleted = this.combo = this.comboTime = this.cooldown = this.grace = 0
    this.perfectCatchTimer = this.catchChain = 0
    this.hitStopTimer = 0
    this.right = this.left = this.locked = -1
    this.secretAimed = false
    this.secretHp = this.secretMaxHp = 2
    this.secretBroken = false
    this.secretCollapse = 0
    this.secretFlash = 0
    this.secretSonarTimer = 0
    this.secretSonarPinged = false
    this.secretTugState = 'none'
    this.secretTugTension = 0
    this.resetSwing()
    this.flight.reset()
    for (let i = 0; i < this.waves.length; i++) this.waves[i]!.index = -1
    for (let i = 0; i < this.chips.length; i++) this.chips[i]!.life = 0
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      n.hp = n.maxHp
      n.fractured = false
      n.shellIntact = n.phaseTrait === 'dual_shell'
      n.peekDiscovered = false
      n.buriedCrust = n.buriedDeposit !== 'none' ? 1 : 0
      n.sonarTimer = 0
      n.sonarPinged = false
      n.tugState = 'none'
      n.tugTension = 0
      n.flash = 0
      n.size = 1
    }
    this.syncUniforms()
  }

  clear() {
    this.refresh()
    this.count = 0
    this.secretActive = false
    this.sonarActive = false
    sonarAlpha.value = 0
    this.grapple.reset()
  }

  private syncUniforms() {
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      const st = this.state[i]
      if (st) {
        const damage = n.fractured ? 0 : 1 - n.hp / n.maxHp
        const radarBoost = this.phaseRadarLevel >= 2 && (n.isPeekSecret || n.phaseTrait === 'tide_flash') ? 2 : 0
        const hint = (n.isKeystone ? 2 : radarBoost) + (i === this.right || i === this.left ? 1 : 0)
        st.set(n.flash, n.flash * n.height * 0.084, n.size, damage + hint)
      }
      const ph = this.phaseUniforms[i]
      if (ph) {
        const active = this.isNodeActiveInPhase(n) ? 1 : 0
        const pulse =
          (n.phaseTrait === 'tide_flash' && this.tideFlashActive) ||
          n.peekDiscovered ||
          (this.phaseRadarLevel >= 1 && n.isPeekSecret)
            ? 1
            : 0
        ph.set(traitCode(n.phaseTrait), active, n.shellIntact ? 1 : 0, pulse)
      }
      const bur = this.buriedUniforms[i]
      if (bur) {
        const sonarLit = T.MathUtils.clamp(n.sonarTimer / 0.85, 0, 1)
        const tugVis = n.tugState === 'loosened' ? Math.max(0.22, n.tugTension) : 0
        bur.set(n.buriedCrust, sonarLit, n.rarityTier, tugVis)
      }
    }
    if (this.secretUniform) {
      const hpRatio = this.secretMaxHp > 0 ? this.secretHp / this.secretMaxHp : 0
      const sonarGlow = T.MathUtils.clamp(this.secretSonarTimer / 0.85, 0, 1)
      this.secretUniform.set(hpRatio, this.secretFlash, sonarGlow, this.secretCollapse)
    }
  }

  /** Check whether a world-space ray aims at the intact Breakable Cracked Secret Wall inside the cave. */
  aimSecretWall(ray: T.Ray): boolean {
    if (!this.secretActive || this.secretBroken) return false
    const facing = ray.direction.dot(this.normal)
    if (facing >= -0.001) return false
    this.delta.subVectors(this.secretWorld, ray.origin)
    const depth = this.delta.dot(ray.direction)
    if (depth < 0.2 || depth > MAX_THROW_DISTANCE) return false
    const miss = this.delta.addScaledVector(ray.direction, -depth).length()
    const hitRadius = Math.max(0.22, this.secretRadius * this.radius * 0.72)
    return miss <= hitRadius + depth * 0.025
  }

  /** Strike the Breakable Cracked Secret Wall with the boomerang hammer (2-3 hits shatters into hidden alcove!). */
  strikeSecretWall(ray: T.Ray, head: T.Vector3, charged = this.charge >= 1, dodgeCrit = false): boolean {
    if (this.cooldown > 0 || this.flight.active || !this.secretActive || this.secretBroken) return false
    if (!this.aimSecretWall(ray)) return false
    const perfect = this.perfectCatchTimer > 0
    if (perfect) {
      this.catchChain = Math.min(5, this.catchChain + 1)
      this.perfectCatchTimer = 0
    }
    const dmg = charged || dodgeCrit || this.effectiveHammerTier >= 2 ? 2 : 1
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i]!
      if (w.index >= 0) continue
      w.index = 99
      w.secondary = -1
      w.tertiary = -1
      w.isSecretWall = true
      w.thrown = true
      w.charged = charged
      w.wide = charged
      w.perfectCatch = perfect
      w.dodgeCrit = dodgeCrit
      w.damage = dmg
      w.secondaryDamage = 0
      w.tertiaryDamage = 0
      w.start.copy(head)
      w.end.copy(this.secretWorld)
      w.age = 0
      w.duration = this.flight.launch(head, this.secretWorld, null, perfect ? 1.25 : 1, charged, perfect, false)
      w.ricochetTime = w.duration
      w.tertiaryTime = w.duration
      w.hit = false
      w.ricochetHit = true
      w.tertiaryHit = true
      this.cooldown = 0.2
      this.onThrowEvent?.(charged, perfect, 1, dodgeCrit)
      return true
    }
    return false
  }

  // Wide magnetic aim cone for effortless boomerang lock-on across the rift.
  aim(ray: T.Ray, assist = false) {
    if (!this.count) return -1
    const facing = ray.direction.dot(this.normal)
    if (facing >= -0.001) return -1
    const t = this.delta.subVectors(this.center, ray.origin).dot(this.normal) / facing
    if (t < 0 || ray.at(t, this.delta).distanceToSquared(this.center) > this.radius * this.radius * 1.38)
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
      const width = Math.max(0.22, n.height * this.radius * 0.92)
      let error = miss / (width + depth * 0.145)
      // Prefer phase-active nodes slightly when two ores overlap in the magnetic cone.
      if (!this.isNodeActiveInPhase(n)) error += 0.28
      if ((error <= 1.05 || assist) && error < best) {
        best = error
        idx = i
      }
    }
    return idx
  }

  focus(right: T.Ray | null, left: T.Ray | null) {
    const secretHit = !!right && this.aimSecretWall(right)
    this.right = right && !secretHit ? this.aim(right) : -1
    this.left = left ? this.aim(left) : -1
    this.secretAimed = secretHit
  }

  resetSwing() {
    this.charge = 0
    this.gripping = false
    this.sampling = false
    this.armed = true
    this.locked = -1
    this.grace = 0
    this.prevTrigger = false
    this.holdTime = 0
    this.thrownWhileHeld = false
    this.chargeNotified = false
    this.recentPeak = 0
    this.recentPeakAge = 1
  }

  /**
   * 100% 脱手轻甩回旋掷锤检测（彻底取消旧的近战空挥逻辑）：
   * 1) 按住右扳机握紧锤柄（显示弧线制导与握持星芒），按住约 0.4s（T3/T4 更短）锤头泛金光进入蓄力破甲态；
   * 2) 往外轻甩（低速度阈值 0.48 m/s，前甩/斜甩/下甩皆可）即刻脱手飞出；
   * 3) 松开右扳机时若已蓄满破甲、或刚完成轻甩/轻点扳机，同样顺滑脱手掷出；
   * 4) 不按扳机的空挥手臂完全忽略（零误触）。
   */
  sampleSwing(dt: number, ray: T.Ray, head: T.Vector3, trigger: boolean, dodgeCrit = false) {
    if (this.flight.active || dt <= 0 || dt > 0.1 || (!trigger && !this.prevTrigger)) {
      this.resetSwing()
      return false
    }
    this.gripping = trigger
    const secretHit = this.aimSecretWall(ray)
    const aimed = secretHit ? -1 : this.aim(ray)
    this.grace -= dt
    this.recentPeakAge += dt
    if (this.recentPeakAge > 0.18) this.recentPeak = 0
    if (aimed >= 0) {
      this.locked = aimed
      this.grace = 0.36
    } else if (this.grace <= 0) {
      this.locked = -1
    }

    const movement = this.delta.subVectors(head, this.last).length()
    const forward = this.delta.dot(ray.direction),
      down = -this.delta.y
    this.last.copy(head)

    const released = this.prevTrigger && !trigger
    const justPressed = !this.prevTrigger && trigger
    this.prevTrigger = trigger
    if (justPressed) {
      this.holdTime = 0
      this.thrownWhileHeld = false
      this.charge = 0
      this.chargeNotified = false
    } else if (trigger) {
      this.holdTime += dt
      if (this.armed && !this.thrownWhileHeld) {
        const nextCharge = Math.min(1, this.charge + dt / this.chargeDurationSeconds)
        if (nextCharge >= 1 && !this.chargeNotified) {
          this.chargeNotified = true
          this.onChargeReady?.()
        }
        this.charge = nextCharge
      }
    }

    // Trigger release: ALWAYS launch if not already thrown while held (zero dead zone!).
    if (released) {
      const charged = this.charge >= 1
      const shouldThrow = !this.thrownWhileHeld
      this.charge = 0
      this.gripping = false
      if (shouldThrow) {
        const perfect = this.perfectCatchTimer > 0
        if (this.onCustomThrow?.(ray, head, charged, perfect)) {
          this.armed = false
          this.recentPeak = 0
          return true
        }
        if (secretHit && this.strikeSecretWall(ray, head, charged, dodgeCrit)) {
          this.armed = false
          this.recentPeak = 0
          return true
        }
        const targetIdx = this.grace > 0 ? this.locked : aimed >= 0 ? aimed : this.aim(ray, true)
        if (targetIdx >= 0 && this.strike(ray, head, targetIdx, true, charged, dodgeCrit)) {
          this.armed = false
          this.recentPeak = 0
          return true
        }
        if (this.launchFreeFlight(ray, head, charged)) {
          this.armed = false
          this.recentPeak = 0
          return true
        }
      }
      return false
    }

    if (!this.sampling || movement > 0.24) {
      this.sampling = true
      return false
    }
    const speed = movement / dt
    if (speed < 0.26 || (this.cooldown <= 0 && forward < -movement * 0.2 && down < 0)) this.armed = true
    if (speed > 15.0) return false

    const deliberate =
      forward >= movement * 0.06 ||
      down >= movement * 0.14 ||
      (speed >= LIGHT_FLICK_SPEED && forward > -movement * 0.35)

    if (deliberate && speed > this.recentPeak) {
      this.recentPeak = speed
      this.recentPeakAge = 0
    }
    if (!this.armed || speed < LIGHT_FLICK_SPEED || !deliberate) return false

    const charged = this.charge >= 1
    const perfect = this.perfectCatchTimer > 0
    if (this.onCustomThrow?.(ray, head, charged, perfect)) {
      this.armed = false
      this.charge = 0
      this.thrownWhileHeld = true
      return true
    }

    if (secretHit && this.strikeSecretWall(ray, head, charged, dodgeCrit)) {
      this.armed = false
      this.charge = 0
      this.thrownWhileHeld = true
      return true
    }

    const index = this.grace > 0 ? this.locked : aimed >= 0 ? aimed : this.aim(ray, true)
    const target = this.nodes[index]
    if (target && !target.fractured) {
      const ok = this.strike(ray, head, index, true, charged, dodgeCrit)
      if (ok) {
        this.armed = false
        this.charge = 0
        this.thrownWhileHeld = true
        return true
      }
    }

    const okFree = this.launchFreeFlight(ray, head, charged)
    if (okFree) {
      this.armed = false
      this.charge = 0
      this.thrownWhileHeld = true
    }
    return okFree
  }

  /**
   * 发射空地/自由方向物理回旋飞锤：无论是否在洞口或瞄准矿脉，锤子都会丝滑脱手飞出并旋回右手。
   */
  launchFreeFlight(ray: T.Ray, from: T.Vector3, charged = false) {
    if (this.cooldown > 0 || this.flight.active) return false
    ray.at(charged ? 3.2 : 2.6, this.freeTarget)
    return this.launchCustomFlight(from, this.freeTarget, charged, false, true)
  }

  /**
   * 发射非矿脉目标（如弹反晶怪能量球或直击晶怪）的物理回旋飞锤。
   */
  launchCustomFlight(
    from: T.Vector3,
    target: T.Vector3,
    charged = false,
    parryThrow = false,
    consumeCatch = true,
  ) {
    if (this.cooldown > 0 || this.flight.active) return false
    const perfect = consumeCatch && this.perfectCatchTimer > 0
    if (perfect) {
      this.catchChain = Math.min(5, this.catchChain + 1)
      this.perfectCatchTimer = 0
    }
    const speedScale = parryThrow ? 1.45 : perfect ? 1.28 : charged ? 1.12 : 1
    this.flight.launch(from, target, null, speedScale, charged, perfect, parryThrow)
    this.cooldown = 0.2
    this.onThrowEvent?.(charged, perfect, 1, false)
    return true
  }

  /**
   * 100% 脱手回旋掷锤攻击（支持 T2/T3 二连弹跳与 T4 星穹雷神三连弹跳）。
   */
  strike(
    ray: T.Ray,
    head: T.Vector3,
    index = this.aim(ray),
    _thrown = true,
    charged = this.charge >= 1,
    dodgeCrit = false,
  ) {
    if (this.cooldown > 0 || this.flight.active || !this.count) return false
    const distance = this.delta.subVectors(ray.origin, this.center).dot(this.normal)
    if (distance < -0.15 || distance > MAX_THROW_DISTANCE + 1e-8) return false
    if (distance < MIN_WALL_DISTANCE - 1e-8) {
      if (index < 0) return false
    }
    const n = this.nodes[index]
    if (index < 0 || index >= this.count || !n || n.fractured) return false

    const perfect = this.perfectCatchTimer > 0
    if (perfect) {
      this.catchChain = Math.min(5, this.catchChain + 1)
      this.perfectCatchTimer = 0
    }
    const hTier = this.effectiveHammerTier
    const full = charged
    const baseDmg = this.shaft ? 4 : hTier >= 3 ? 3 : hTier === 2 ? 2 : 1
    const damage = full ? 4 : baseDmg + (perfect ? 1 : 0) + (dodgeCrit ? 2 : 0)
    const primaryVulnerable =
      n.phaseTrait === 'tide_flash'
        ? this.tideFlashActive
        : this.isNodeActiveInPhase(n) || full || dodgeCrit
    const canRicochet = primaryVulnerable && (hTier >= 2 || full || perfect || dodgeCrit)
    const secondary = canRicochet ? this.adjacent(index, ray, -1) : -1
    const secondaryDamage = secondary >= 0 ? (full && hTier >= 2 ? 4 : full || dodgeCrit ? 2 : hTier >= 3 ? 3 : Math.min(2, hTier)) : 0
    // Workshop Tier 4 (Starlight Thunder Hammer): 3-hit physical ricochet!
    const tertiary = secondary >= 0 && hTier >= 4 ? this.adjacent(secondary, ray, index) : -1
    const tertiaryDamage = tertiary >= 0 ? (full || dodgeCrit ? 3 : 2) : 0

    // Prevent losing loot when pool is full on a killing blow against a vulnerable ore.
    if (this.isNodeActiveInPhase(n) && !n.shellIntact && n.hp <= damage && this.grapple.available < 5)
      return false

    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i]!
      if (w.index >= 0) continue
      w.index = index
      w.secondary = secondary
      w.tertiary = tertiary
      w.isSecretWall = false
      w.thrown = true
      w.charged = full
      w.wide = canRicochet
      w.perfectCatch = perfect
      w.dodgeCrit = dodgeCrit
      w.damage = damage
      w.secondaryDamage = secondaryDamage
      w.tertiaryDamage = tertiaryDamage
      w.start.copy(head)
      w.end.copy(n.world)
      if (secondary >= 0) w.ricochetEnd.copy(this.nodes[secondary]!.world)
      if (tertiary >= 0) w.tertiaryEnd.copy(this.nodes[tertiary]!.world)
      w.age = 0
      const speedScale = perfect ? 1.28 : full || dodgeCrit ? 1.14 : hTier >= 4 ? 1.12 : 1
      w.duration = this.flight.launch(
        head,
        n.world,
        secondary >= 0 ? this.nodes[secondary]!.world : null,
        speedScale,
        full,
        perfect,
        false,
        tertiary >= 0 ? this.nodes[tertiary]!.world : null,
      )
      w.ricochetTime = this.flight.ricochetTime
      w.tertiaryTime = this.flight.tertiaryTime
      w.hit = false
      w.ricochetHit = secondary < 0
      w.tertiaryHit = tertiary < 0
      this.cooldown = 0.2
      const hitCount = 1 + (secondary >= 0 ? 1 : 0) + (tertiary >= 0 ? 1 : 0)
      this.onThrowEvent?.(full, perfect, hitCount, dodgeCrit)
      return true
    }
    return false
  }

  private adjacent(index: number, ray: T.Ray, exclude = -1) {
    // Ricochet picks one nearby unfractured ore inside the aperture (preferring phase-active ores).
    const n = this.nodes[index]!
    this.along.subVectors(n.world, ray.origin).normalize()
    let best = Infinity,
      other = -1
    const minCos = exclude >= 0 ? 0.62 : 0.78
    for (let i = 0; i < this.count; i++) {
      const m = this.nodes[i]!
      if (i === index || i === exclude || m.fractured) continue
      this.traverse.subVectors(m.world, ray.origin).normalize()
      const cosine = this.traverse.dot(this.along)
      if (cosine < minCos) continue
      const facing = this.traverse.dot(this.normal)
      if (facing >= -0.001) continue
      const depth = this.delta.subVectors(this.center, ray.origin).dot(this.normal) / facing
      if (
        this.delta.copy(ray.origin).addScaledVector(this.traverse, depth).distanceToSquared(this.center) >
        this.radius * this.radius * 1.25
      )
        continue
      const phasePenalty = this.isNodeActiveInPhase(m) ? 0 : 0.35
      const score = 1 - cosine + (0.04 * n.world.distanceTo(m.world)) / Math.max(0.2, this.radius) + phasePenalty
      if (score >= best) continue
      best = score
      other = i
    }
    return other
  }

  private impactSecretWall(w: Wave) {
    w.hit = true
    if (!this.secretActive || this.secretBroken) return
    this.secretHp = Math.max(0, this.secretHp - w.damage)
    this.secretFlash = 1
    this.hitStopTimer = V3_STAGE_A_CONFIG.HIT_STOP_SHELL_SECONDS
    this.spawnRockChips(this.secretWorld, 'prism_quartz', 8)
    if (this.secretHp === 0) {
      this.secretBroken = true
      this.secretTugState = 'loosened'
      this.secretSonarTimer = V3_STAGE_A_CONFIG.SONAR_REVEAL_SECONDS
      this.onRockShellCrack?.(this.secretWorld, true)
    } else {
      this.onRockShellCrack?.(this.secretWorld, false)
    }
    this.syncUniforms()
  }

  private impactPrimary(w: Wave) {
    if (w.isSecretWall) {
      this.impactSecretWall(w)
      return
    }
    w.hit = true
    this.damage(w.index, w.damage, w.charged, w.dodgeCrit)
  }

  private impactSecondary(w: Wave) {
    w.ricochetHit = true
    if (w.secondary >= 0) this.damage(w.secondary, w.secondaryDamage, w.charged, w.dodgeCrit)
  }

  private impactTertiary(w: Wave) {
    w.tertiaryHit = true
    if (w.tertiary >= 0) this.damage(w.tertiary, w.tertiaryDamage, w.charged, w.dodgeCrit)
  }

  private spawnRockChips(at: T.Vector3, id: GemId, count: number) {
    for (let i = 0; i < count; i++) {
      const chip = this.chips[this.cursor++ % CHIP_COUNT]!,
        a = (i - 2.5) * 0.879 + 0.115 * Math.sin(this.cursor * 1.63)
      chip.id = id
      chip.isRockShell = true
      chip.life = 1
      chip.position.copy(at)
      chip.floor = this.shaft ? at.y - 0.16 : Math.max(0.12, at.y - 0.19)
      this.delta.set(this.normal.z, 0, -this.normal.x)
      if (this.delta.lengthSq() < 0.001) this.delta.set(1, 0, 0)
      chip.velocity
        .copy(this.normal)
        .multiplyScalar(1.5 + 0.28 * Math.cos(this.cursor))
        .addScaledVector(this.delta.normalize(), 1.95 * Math.sin(a))
      if (this.shaft) chip.velocity.z += 1.42 * Math.cos(a)
      else chip.velocity.y += 1.85 * Math.cos(a) + 0.25 * Math.sin(this.cursor * 4.2)
    }
  }

  private spawnChips(n: Node, count: number) {
    for (let i = 0; i < count; i++) {
      const chip = this.chips[this.cursor++ % CHIP_COUNT]!,
        a = (i - 2.5) * 0.879 + 0.115 * Math.sin(this.cursor * 1.63)
      chip.id = n.gemId
      chip.isRockShell = false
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
  }

  private damage(index: number, damage: number, charged: boolean, dodgeCrit: boolean) {
    const n = this.nodes[index]!
    if (n.fractured) return
    const armorPierce = charged || dodgeCrit

    // Handle dual-phase ore traits!
    if (n.phaseTrait === 'dual_shell') {
      if (n.shellIntact) {
        if (this.lightPhase === 'day' || armorPierce) {
          n.shellIntact = false
          n.flash = 1
          this.hitStopTimer = V3_STAGE_A_CONFIG.HIT_STOP_SHELL_SECONDS
          this.spawnRockChips(n.world, n.gemId, 6)
          this.onPhaseEvent?.('shell_melted', n)
          this.onNodeStruck?.(index, n.phaseTrait, false, n.isPeekSecret || n.peekDiscovered, this.tideFlashActive)
          this.syncUniforms()
          return
        }
        n.flash = 0.45
        this.onPhaseEvent?.('need_day_shell', n)
        return
      }
      if (this.lightPhase !== 'night' && !armorPierce) {
        n.flash = 0.45
        this.onPhaseEvent?.('need_night_core', n)
        return
      }
    } else if (n.phaseTrait === 'day_only' && this.lightPhase !== 'day' && !armorPierce) {
      n.flash = 0.45
      this.onPhaseEvent?.('need_day', n)
      return
    } else if (n.phaseTrait === 'night_only' && this.lightPhase !== 'night' && !armorPierce) {
      n.flash = 0.45
      this.onPhaseEvent?.('need_night', n)
      return
    } else if (n.phaseTrait === 'tide_flash' && !this.tideFlashActive) {
      n.flash = 0.45
      this.onPhaseEvent?.('need_tide', n)
      return
    }

    // Stage A: Layered Rock-Shell peeling on buried Geode/Relic deposits (Hit 1 blasts outer crust & loosens for Tug-of-War!)
    if (n.buriedCrust > 0.55) {
      n.buriedCrust = 0.42
      n.flash = 1
      this.hitStopTimer = V3_STAGE_A_CONFIG.HIT_STOP_SHELL_SECONDS
      if (!this.comboTime) this.combo = 0
      this.comboTime = 1.85
      this.onHit?.(n, this.combo++ % 5)
      this.spawnRockChips(n.world, n.gemId, 6)
      this.onRockShellCrack?.(n.world, false)
      if (n.buriedDeposit === 'geode' || n.buriedDeposit === 'dusty_relic') {
        n.tugState = 'loosened'
        n.sonarTimer = Math.max(n.sonarTimer, V3_STAGE_A_CONFIG.SONAR_REVEAL_SECONDS)
        this.onPhaseEvent?.('rock_crusted_loosened', n)
      }
      this.onNodeStruck?.(index, n.phaseTrait, false, n.isPeekSecret || n.peekDiscovered, this.tideFlashActive)
      this.syncUniforms()
      return
    }

    const effectiveDamage = n.phaseTrait === 'dual_shell' && !n.shellIntact && this.lightPhase === 'night'
      ? Math.max(damage, n.hp)
      : damage
    if (n.hp <= effectiveDamage && this.grapple.available < 5) return
    n.hp = Math.max(0, n.hp - effectiveDamage)
    n.flash = 1
    n.fractured = n.hp === 0
    this.hitStopTimer = n.fractured
      ? V3_STAGE_A_CONFIG.HIT_STOP_SHELL_SECONDS
      : V3_STAGE_A_CONFIG.HIT_STOP_ORE_SECONDS
    if (!this.comboTime) this.combo = 0
    this.comboTime = 1.85
    this.onHit?.(n, this.combo++ % 5)
    this.onNodeStruck?.(index, n.phaseTrait, n.fractured, n.isPeekSecret || n.peekDiscovered, this.tideFlashActive)
    this.spawnChips(n, 6)
    if (n.fractured) {
      n.buriedCrust = 0
      n.tugState = 'none'
      const bonus = n.phaseTrait === 'tide_flash' || n.peekDiscovered ? 7 : 5
      const dropCount = Math.min(bonus, this.grapple.available)
      this.grapple.scatter(
        n.gemId,
        n.world,
        this.center,
        this.normal,
        this.radius,
        Math.max(5, dropCount),
        this.shaft,
        Infinity,
        n.isPeekSecret || n.peekDiscovered,
        n.phaseTrait === 'tide_flash' || this.tideFlashActive,
      )
      this.depleted++
    }
    this.syncUniforms()
  }

  private updateSonar(dt: number) {
    this.sonarCooldown = Math.max(0, this.sonarCooldown - dt)
    if (this.sonarActive) {
      this.sonarRadiusValue += dt * V3_STAGE_A_CONFIG.SONAR_SPEED
      const maxR = V3_STAGE_A_CONFIG.SONAR_MAX_RADIUS
      const alpha = 1 - T.MathUtils.smoothstep(this.sonarRadiusValue, maxR * 0.55, maxR)
      sonarRadius.value = this.sonarRadiusValue
      sonarAlpha.value = alpha

      for (let i = 0; i < this.count; i++) {
        const n = this.nodes[i]!
        if (n.fractured || n.sonarPinged) continue
        const dist = this.sonarOriginPos.distanceTo(n.world)
        if (this.sonarRadiusValue >= dist) {
          n.sonarPinged = true
          if (n.buriedCrust > 0.05 || n.tugState === 'loosened' || n.isPeekSecret || n.rarityTier >= 2) {
            n.sonarTimer = V3_STAGE_A_CONFIG.SONAR_REVEAL_SECONDS
            if (n.isPeekSecret && !n.peekDiscovered) n.peekDiscovered = true
            this.sonarEchoHits++
            this.onSonarEcho?.(Math.max(1, n.rarityTier), n.world, false)
          }
        }
      }
      if (this.secretActive && !this.secretBroken && !this.secretSonarPinged) {
        const dist = this.sonarOriginPos.distanceTo(this.secretWorld)
        if (this.sonarRadiusValue >= dist) {
          this.secretSonarPinged = true
          this.secretSonarTimer = V3_STAGE_A_CONFIG.SONAR_REVEAL_SECONDS
          this.sonarEchoHits++
          this.onSonarEcho?.(3, this.secretWorld, true)
        }
      }
      if (this.sonarRadiusValue >= maxR) {
        this.sonarActive = false
        sonarAlpha.value = 0
        if (this.sonarEchoHits === 0) {
          this.onSonarEcho?.(0, this.sonarOriginPos, false)
        }
      }
    }
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      if (n.sonarTimer > 0) n.sonarTimer = Math.max(0, n.sonarTimer - dt)
    }
    if (this.secretSonarTimer > 0) this.secretSonarTimer = Math.max(0, this.secretSonarTimer - dt)
  }

  update(dt: number, hand = this.flight.start) {
    this.updateSonar(dt)

    // Localized 38–44ms Hit-Stop: freezes hammer flight & impact burst on real frames (never freezing VR head tracking!).
    let simDt = dt
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt)
      if (dt <= 0.05) simDt = 0
    }

    this.flight.update(simDt, hand)
    if (this.flight.justCaught) {
      this.resetSwing()
      this.perfectCatchTimer = PERFECT_CATCH_WINDOW
      this.onCatch?.(this.catchChain)
    } else if (this.perfectCatchTimer > 0) {
      this.perfectCatchTimer = Math.max(0, this.perfectCatchTimer - dt)
      if (this.perfectCatchTimer === 0) this.catchChain = 0
    }
    this.cooldown = Math.max(0, this.cooldown - dt)
    this.comboTime = Math.max(0, this.comboTime - dt)
    this.secretFlash = Math.max(0, this.secretFlash - 3.6 * dt)
    if (this.secretBroken && this.secretCollapse < 1) {
      this.secretCollapse = Math.min(1, this.secretCollapse + simDt * 2.2)
    }
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i]!
      if (w.index < 0) continue
      w.age += simDt
      if (!w.hit && w.age >= w.duration) this.impactPrimary(w)
      if (w.hit && !w.ricochetHit && w.age >= w.ricochetTime) this.impactSecondary(w)
      if (w.ricochetHit && !w.tertiaryHit && w.age >= w.tertiaryTime) this.impactTertiary(w)
      if (w.age > w.tertiaryTime + 0.38) w.index = -1
    }
    for (let i = 0; i < this.chips.length; i++) {
      const chip = this.chips[i]!
      if (chip.life <= 0) continue
      chip.life = Math.max(0, chip.life - simDt * 1.28)
      chip.velocity.y -= simDt * 4.6
      chip.position.addScaledVector(chip.velocity, simDt)
      if (chip.position.y < chip.floor) {
        chip.position.y = chip.floor
        chip.velocity.y = Math.abs(chip.velocity.y) * 0.45
      }
    }
    for (let i = 0; i < this.count; i++) {
      const n = this.nodes[i]!
      n.flash = Math.max(0, n.flash - 3.1 * simDt)
      if (n.fractured) n.size = Math.max(0, n.size - simDt * 6.2)
    }
    this.syncUniforms()
  }

  get scale() {
    return this.radius
  }

  get empty() {
    return this.count > 0 && this.depleted === this.count
  }
}

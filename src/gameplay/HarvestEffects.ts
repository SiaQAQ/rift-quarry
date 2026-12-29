import * as T from 'three'
import { ImpactBatch, Ink } from './ImpactBatch'
import type { CritterSwarm } from './CritterSwarm'
import { GEM_IDS, type GemId } from '../types/contracts'
import { RELIC_IDS, type RelicId } from '../types/contracts-v2'
import { cradle } from '../assets/Equipment'
import { Gems } from '../assets/Gems'
import { buildAllRelicMeshes } from '../assets/Relics'
import { pixels } from '../shaders/Atmosphere'
import { CHIP_COUNT, type ResonanceMining } from './ResonanceMining'
import { LOOT_CAPACITY, MAX_WORKSHOP_VORTEX_LANES } from './GrapplePulse'
import { HARMONIC_PILLAR_NODES } from './MissionDirector'
import type { RoomUnboxBench } from './RoomUnboxBench'
import type { CompanionGuide } from './CompanionGuide'
import type { DiegeticLantern } from '../assets/DiegeticLantern'

const CAPACITY = CHIP_COUNT + LOOT_CAPACITY
const STARS = LOOT_CAPACITY * 3 + 8 * 26 + CHIP_COUNT

function jewels() {
  const g = new Gems().single('prism_quartz', 0, -0.5).build()
  g.material.transparent = true
  g.material.name = 'Room treasures'
  g.geometry.setAttribute(
    'aLoot',
    new T.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(T.DynamicDrawUsage),
  )
  const mesh = new T.InstancedMesh(g.geometry, g.material, CAPACITY)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  return mesh
}

function sparkleBatch() {
  const geo = new T.BufferGeometry()
  geo.setAttribute(
    'position',
    new T.BufferAttribute(new Float32Array(STARS * 3), 3).setUsage(T.DynamicDrawUsage),
  )
  geo.setAttribute('shine', new T.BufferAttribute(new Float32Array(STARS), 1).setUsage(T.DynamicDrawUsage))
  return new T.Points(
    geo,
    new T.ShaderMaterial({
      name: 'Collection sparkles',
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { uPixels: pixels },
      vertexShader: `
      attribute float shine;
      uniform float uPixels;
      varying float vLight;
      void main(){
        vLight=shine;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=clamp((.015+.022*shine)*uPixels/gl_Position.w,4.,51.);
      }`,
      fragmentShader: `
      varying float vLight;
      void main(){
        vec2 q=abs(gl_PointCoord-.5);
        float star=exp(-6.*length(q)-48.*min(q.x,q.y));
        gl_FragColor=vec4(1.,.96,.79,min(1.,(star*2.+exp(-10.*length(q)))*vLight));
      }`,
    }),
  )
}

// None of these objects belongs to the stencilled cave subtree. Their transforms
// and vertex buffers are reused even at the crest of a 12-gem T4 vortex pull.
export class HarvestEffects {
  readonly root = new T.Group()
  readonly pool = jewels()
  readonly sparkle = sparkleBatch()
  readonly ink = new ImpactBatch()
  readonly wave = this.ink.mesh
  readonly tip = new T.Vector3()
  readonly muzzle = new T.Vector3()
  readonly pointer = new T.Vector3()
  readonly beamEnd = new T.Vector3()
  readonly guideBeacon = new T.Vector3()
  beamStrength = 0
  beamPulling = false
  showBeacon = false
  showPointer = false
  aimEnabled = false
  charge = 0
  perfectCatchGlow = 0
  dodgeInspireGlow = 0
  /** 1-4 Harmonic Crystal Pillar Puzzle visual rune cues rendered in shared ImpactBatch (0 extra draws!) */
  harmonicActive = false
  harmonicStep = 0
  harmonicNightRevealed = false
  private trail = Array.from({ length: 9 }, () => new T.Vector3())
  private cursor = 0
  private samples = 0
  private swing = 0
  private effectPoint = new T.Vector3()
  private arcPrev = new T.Vector3()
  private arcCurr = new T.Vector3()
  private retreat = 0
  readonly inspection = GEM_IDS.map((id) => new Gems().single(id, 0, -0.5).sparkles(0, -0.5, 0, 1).build())
  readonly relicInspection = buildAllRelicMeshes()
  private pivot = new T.Object3D()
  private pointCount = 0
  private count = 0
  private burst = Array.from({ length: 8 }, () => ({ p: new T.Vector3(), age: 1, critter: false }))
  private next = 0
  private angle = 0
  private viewSize = 0
  private shown = -1
  private shownRelic = -1

  get inspecting() {
    return this.shown >= 0 || this.shownRelic >= 0
  }

  constructor() {
    this.root.add(this.pool, this.sparkle, this.wave, ...this.inspection, ...this.relicInspection)
    this.root.traverse((o) => {
      o.renderOrder = 3
      o.frustumCulled = false
    })
    for (const obj of this.root.children) obj.visible = false
  }

  launch() {
    this.swing = 1
  }

  collect(point: T.Vector3, critter = false) {
    const b = this.burst[this.next++ % this.burst.length]!
    b.critter = critter
    if (!critter) this.retreat = 1
    b.p.copy(point)
    b.age = 0
  }

  private star(x: number, y: number, z: number, weight: number) {
    const attrs = this.sparkle.geometry.attributes
    attrs.position!.setXYZ(this.pointCount, x, y, z)
    attrs.shine!.setX(this.pointCount++, weight)
  }

  private instance(
    p: T.Vector3,
    angle: number,
    h: number,
    id: GemId,
    highlight: number,
    alpha: number,
    chip: boolean,
  ) {
    const obj = this.pivot
    obj.position.copy(p)
    obj.rotation.set(
      chip ? angle * 0.72 : 0.24 * Math.sin(angle),
      angle,
      (chip ? 0.8 : 0.25) * Math.sin(2 * angle),
    )
    obj.scale.setScalar(Math.max(0.00001, h))
    obj.updateMatrix()
    this.pool.setMatrixAt(this.count, obj.matrix)
    this.pool.geometry.attributes.aLoot!.setXYZ(this.count++, GEM_IDS.indexOf(id), highlight, alpha)
  }

  /**
   * 360° 左手掌心赏玩（或互斥渲染客厅开箱台 RoomUnboxBench 内部宝石 / 尘封古物 uDust）：
   * 零新增 DrawCall，严格保证同时最多只显示 1 个宝石或遗物网格！
   */
  inspect(
    dt: number,
    id: GemId | null,
    held: boolean,
    palm: T.Object3D,
    drag?: number,
    relicId: RelicId | null = null,
    shinyGem = false,
    unbox?: RoomUnboxBench,
  ) {
    // Priority: RoomUnboxBench hovering treasure in the living room (mutually exclusive with palm inspect!)
    if (unbox && unbox.active) {
      const wantRelic = unbox.showsInnerRelic && unbox.rewardRelicId ? RELIC_IDS.indexOf(unbox.rewardRelicId) : -1
      const wantGem = wantRelic < 0 && unbox.showsInnerGem ? unbox.rewardGemIndex : -1
      if (wantGem !== this.shown) {
        if (this.shown >= 0) this.inspection[this.shown]!.visible = false
        this.shown = wantGem
        if (wantGem >= 0) this.inspection[wantGem]!.visible = true
      }
      if (wantRelic !== this.shownRelic) {
        if (this.shownRelic >= 0) {
          this.relicInspection[this.shownRelic]!.visible = false
          this.relicInspection[this.shownRelic]!.material.uniforms.uDust!.value = 0
        }
        this.shownRelic = wantRelic
        if (wantRelic >= 0) this.relicInspection[wantRelic]!.visible = true
      }
      if (wantRelic >= 0) {
        const relic = this.relicInspection[wantRelic]!
        relic.position.copy(unbox.position)
        relic.rotation.set(0.18 * Math.sin(unbox.spinAngle * 0.7), unbox.spinAngle, 0.08 * Math.cos(unbox.spinAngle * 0.5))
        relic.scale.setScalar(unbox.phase === 'revealed' ? 0.28 : 0.24)
        relic.material.uniforms.uDust!.value = unbox.kind === 'dusty_relic' ? unbox.dustLevel : 0
      } else if (wantGem >= 0) {
        const gem = this.inspection[wantGem]!
        gem.position.copy(unbox.position)
        gem.rotation.set(0.18 * Math.sin(unbox.spinAngle * 0.8), unbox.spinAngle, 0.1 * Math.cos(unbox.spinAngle * 0.6))
        const crownBoost = unbox.rewardCrown ? 1.24 : 1.0
        gem.scale.setScalar((unbox.phase === 'revealed' ? 0.21 : 0.155) * crownBoost)
        if (gem.material.uniforms.uShiny) gem.material.uniforms.uShiny.value = unbox.rewardShiny ? 1 : 0
      }
      return
    }

    const hasItem = !!(relicId || id)
    const target = hasItem && held ? 1 : 0
    this.viewSize = T.MathUtils.damp(this.viewSize, target, 16, dt)
    this.angle += dt * 0.74 + (drag ?? 0)
    const wantRelic = this.viewSize > 0.012 && relicId ? RELIC_IDS.indexOf(relicId) : -1
    const wantGem = wantRelic < 0 && this.viewSize > 0.012 && id ? GEM_IDS.indexOf(id) : -1

    if (wantGem !== this.shown) {
      if (this.shown >= 0) this.inspection[this.shown]!.visible = false
      this.shown = wantGem
      if (wantGem >= 0) this.inspection[wantGem]!.visible = true
    }
    if (wantRelic !== this.shownRelic) {
      if (this.shownRelic >= 0) {
        this.relicInspection[this.shownRelic]!.visible = false
        this.relicInspection[this.shownRelic]!.material.uniforms.uDust!.value = 0
      }
      this.shownRelic = wantRelic
      if (wantRelic >= 0) this.relicInspection[wantRelic]!.visible = true
    }

    if (wantRelic >= 0) {
      const relic = this.relicInspection[wantRelic]!
      relic.material.uniforms.uDust!.value = 0
      cradle(relic, palm, this.angle, this.viewSize * 1.15)
      return
    }
    if (wantGem >= 0) {
      const gem = this.inspection[wantGem]!
      if (gem.material.uniforms.uShiny) gem.material.uniforms.uShiny.value = shinyGem ? 1 : 0
      cradle(gem, palm, this.angle, this.viewSize)
    }
  }

  clear() {
    for (let i = 0; i < this.burst.length; i++) this.burst[i]!.age = 1
    for (let i = 0; i < this.inspection.length; i++) this.inspection[i]!.visible = false
    for (let i = 0; i < this.relicInspection.length; i++) {
      this.relicInspection[i]!.visible = false
      this.relicInspection[i]!.material.uniforms.uDust!.value = 0
    }
    this.shown = -1
    this.shownRelic = -1
    this.viewSize =
      this.retreat =
      this.swing =
      this.samples =
      this.beamStrength =
      this.perfectCatchGlow =
      this.dodgeInspireGlow =
        0
    this.beamPulling = this.showBeacon = this.harmonicActive = false
    this.harmonicStep = 0
    this.pool.visible = this.wave.visible = this.sparkle.visible = false
  }

  update(
    dt: number,
    time: number,
    mine: ResonanceMining,
    swarm?: CritterSwarm,
    unbox?: RoomUnboxBench,
    companion?: CompanionGuide,
    lantern?: DiegeticLantern,
  ) {
    this.count = this.pointCount = 0
    const loot = mine.grapple.loot
    for (let i = 0; i < loot.length; i++) {
      const g = loot[i]!
      if (!g.active) continue
      const h =
        g.size *
        T.MathUtils.smoothstep(g.age, 0, 0.16) *
        (1 + 0.18 * g.highlight) *
        (1 - 0.65 * T.MathUtils.smoothstep(g.pull, 0.11, 0.21))
      this.instance(g.position, g.phase + time * 1.36, h, g.gemId, g.highlight, 1, false)
      for (let k = 0; k < 3; k++) {
        const a = g.phase + 2.094 * k + time * 1.6
        this.star(
          g.position.x + 0.29 * h * Math.cos(a),
          g.position.y + h * 0.45 * Math.sin(a),
          g.position.z + h * 0.18,
          0.16 + 0.83 * Math.pow(0.5 + 0.5 * Math.sin(time * 5 + i * 1.59 + k * 2), 3),
        )
      }
    }
    for (let i = 0; i < mine.chips.length; i++) {
      const c = mine.chips[i]!
      if (c.life > 0) {
        const h = (0.083 + 0.021 * (i % 3)) * Math.min(1, c.life * 3) * (c.isRockShell ? 1.18 : 1)
        this.instance(c.position, i + time * 8, h, c.id, c.isRockShell ? 0.12 : 0.49, Math.min(1, c.life * 2), true)
        this.star(c.position.x + 0.19 * h, c.position.y + 0.31 * h, c.position.z + 0.18 * h, 0.87 * c.life)
      }
    }
    for (let i = 0; i < this.burst.length; i++) {
      const b = this.burst[i]!
      if (b.age >= 1) continue
      b.age += dt * (b.critter ? 1.64 : 2.16)
      for (let k = 0; k < 26; k++) {
        const a = k * 2.4 + i,
          r = (b.critter ? 0.23 : 0.094) * (1 + 0.24 * (k % 5)) * Math.sqrt(b.age)
        this.star(
          b.p.x + Math.cos(a) * r,
          b.p.y + Math.sin(a) * r + b.age * 0.063,
          b.p.z - r * 0.62 * Math.sin(a * 3),
          Math.max(0, 1 - b.age),
        )
      }
    }
    // Companion Star-Sprite gentle golden tail sparkles (using existing sparkle batch capacity!)
    if (companion && this.pointCount + 4 <= STARS) {
      for (let k = 0; k < 3; k++) {
        const a = time * 4.5 + k * 2.09
        this.star(
          companion.position.x + Math.cos(a) * 0.055,
          companion.position.y + Math.sin(a) * 0.045 - 0.02,
          companion.position.z + Math.sin(a * 0.7) * 0.04,
          0.55 + 0.4 * Math.sin(time * 7 + k * 2),
        )
      }
    }
    this.pool.count = this.count
    this.pool.visible = !!this.count
    if (this.count) {
      this.pool.instanceMatrix.needsUpdate = true
      this.pool.geometry.attributes.aLoot!.needsUpdate = true
    }
    this.sparkle.visible = !!this.pointCount
    if (this.pointCount) {
      this.sparkle.geometry.setDrawRange(0, this.pointCount)
      this.sparkle.geometry.attributes.position!.needsUpdate = true
      this.sparkle.geometry.attributes.shine!.needsUpdate = true
    }
    this.drawInk(dt, time, mine, swarm, unbox, companion, lantern)
  }

  private drawInk(
    dt: number,
    time: number,
    mine: ResonanceMining,
    swarm?: CritterSwarm,
    unbox?: RoomUnboxBench,
    companion?: CompanionGuide,
    lantern?: DiegeticLantern,
  ) {
    const fx = this.ink
    fx.begin()
    const n = mine.nodes[mine.right]
    if (this.aimEnabled && n && !n.fractured) {
      if (mine.gripping || this.charge > 0.02) {
        this.arcPrev.copy(this.tip)
        for (let seg = 1; seg <= 3; seg++) {
          const u = seg / 3
          this.arcCurr.lerpVectors(this.tip, n.world, u)
          this.arcCurr.y += Math.sin(Math.PI * u) * 0.085
          fx.add(Ink.guide, this.arcPrev, 0.0038 + 0.002 * this.charge, 0.88, 0, 0.003, 1, this.arcCurr)
          this.arcPrev.copy(this.arcCurr)
        }
      } else {
        fx.add(Ink.guide, this.tip, 0.0032, 0.78, 0, 0.0029, 1, n.world)
      }
      fx.add(Ink.aim, n.world, 0.65 * n.height * mine.scale, 0.94, time, 0.018)
      if (!mine.isNodeActiveInPhase(n)) {
        const needNight = n.phaseTrait === 'night_only' || (n.phaseTrait === 'dual_shell' && !n.shellIntact)
        fx.add(Ink.shield, n.world, 0.82 * n.height * mine.scale, 0.85, needNight ? -1 : 1, 0.018)
      }
    } else if (this.aimEnabled && mine.secretAimed && mine.secretActive && !mine.secretBroken) {
      // Aiming directly at the Breakable Cracked Secret Wall!
      fx.add(Ink.guide, this.tip, 0.004, 0.82, 0, 0.003, 1, mine.secretWorld)
      fx.add(Ink.aim, mine.secretWorld, 0.28, 0.94, time * 1.8, 0.018)
    } else if (this.showPointer) {
      fx.add(Ink.aim, this.pointer, 0.044, 0.74, time, 0.004)
    }

    // Stage A: Sonar revealed silhouettes & loosened Tug-of-War deposit beacons!
    for (let i = 0; i < mine.count; i++) {
      const node = mine.nodes[i]!
      if (node.fractured) continue
      if (node.tugState === 'loosened') {
        fx.add(Ink.loot, node.world, 0.14 + 0.04 * Math.sin(time * 6 + i), 0.96, time * 2.5, 0.018)
      } else if (node.sonarTimer > 0.05 && node.buriedCrust > 0.4) {
        const fade = Math.min(1, node.sonarTimer / 0.8)
        fx.add(Ink.absorb, node.world, 0.16 + 0.03 * Math.sin(time * 5 + i), 0.82 * fade, time * 2, 0.016)
      }
    }
    if (mine.secretActive) {
      if (!mine.secretBroken && mine.secretSonarTimer > 0.05) {
        const fade = Math.min(1, mine.secretSonarTimer / 0.8)
        fx.add(Ink.shield, mine.secretWorld, 0.34, 0.9 * fade, 1, 0.02)
      } else if (mine.secretBroken && mine.secretTugState === 'loosened') {
        fx.add(Ink.loot, mine.secretAlcoveWorld, 0.19 + 0.04 * Math.sin(time * 6), 0.98, time * 3, 0.02)
        fx.add(Ink.shield, mine.secretAlcoveWorld, 0.25, 0.85, 1, 0.018)
      }
    }

    // Stage A: Active Tug-of-War straining tether highlight ring!
    if (mine.grapple.tugHooked) {
      const ten = mine.grapple.tugTension
      fx.add(Ink.shield, mine.grapple.tugAnchor, 0.18 + 0.1 * ten, 0.95, 1, 0.018)
      fx.add(Ink.comet, this.muzzle, 0.018 + 0.014 * ten, 0.96, time * 4, 0.004, 1, mine.grapple.tugAnchor)
    }

    // Stage A: Physical 3D Lantern hover / click highlight ring
    if (lantern && lantern.mesh.visible && lantern.hovered) {
      fx.add(Ink.aim, lantern.bulbWorld, 0.14, 0.9, time * 2.5, 0.01)
    }

    // 1-4 Harmonic Crystal Pillar Puzzle: invisible starlight sequence 1 -> 2 -> 3 revealed in Night phase!
    if (this.harmonicActive && this.harmonicNightRevealed && mine.count > 4) {
      const targetIdx = HARMONIC_PILLAR_NODES[Math.min(2, this.harmonicStep)]!
      const targetNode = mine.nodes[targetIdx]
      if (targetNode && !targetNode.fractured) {
        const pulse = 0.72 + 0.24 * Math.sin(time * 4.5)
        fx.add(Ink.shield, targetNode.world, 0.78 * targetNode.height * mine.scale, pulse, -1, 0.022)
        fx.add(Ink.aim, targetNode.world, 0.56 * targetNode.height * mine.scale, 0.92, time * 1.6, 0.016)
      }
      for (let s = this.harmonicStep; s < 2; s++) {
        const aNode = mine.nodes[HARMONIC_PILLAR_NODES[s]!]
        const bNode = mine.nodes[HARMONIC_PILLAR_NODES[s + 1]!]
        if (aNode && bNode && !aNode.fractured && !bNode.fractured) {
          fx.add(Ink.guide, aNode.world, 0.005, 0.68, 0, 0.003, 1, bNode.world)
        }
      }
    }

    if (this.showBeacon) {
      const pulse = 0.62 + 0.34 * Math.sin(time * 3.8)
      fx.add(Ink.aim, this.guideBeacon, 0.14 + 0.04 * Math.sin(time * 3.8), pulse, time * 1.4, 0.022)
    }
    if (this.aimEnabled && this.charge > 0.04) {
      fx.add(Ink.aim, this.tip, 0.132 - 0.08 * this.charge, 0.82 * this.charge, time * 4)
      if (this.charge >= 1) fx.add(Ink.shield, this.tip, 0.095, 0.92, 1, 0.01)
    }
    if (this.perfectCatchGlow > 0.03) {
      fx.add(Ink.shield, this.tip, 0.085 + 0.035 * this.perfectCatchGlow, 0.88 * this.perfectCatchGlow, 1, 0.008)
    }
    if (this.dodgeInspireGlow > 0.03) {
      fx.add(Ink.shield, this.tip, 0.125, 0.92 * this.dodgeInspireGlow, 1, 0.014)
    }

    const target = mine.grapple.target
    if (target && swarm?.focus == null) fx.add(Ink.loot, target.position, 0.095, 0.97, time, 0.021)

    // Left-hand Hyper-Speed Magnetic Vortex: funnel mouth + 5 fast inward-streaming rings + extra T2/T3/T4 strands!
    if (this.beamStrength > 0.03) {
      const s = this.beamStrength
      fx.add(Ink.bolt, this.beamEnd, (this.beamPulling ? 0.078 : 0.058) * s, 0.95 * s, time * 2, 0.014)
      fx.add(Ink.absorb, this.beamEnd, (this.beamPulling ? 0.17 : 0.12) * s, 0.86 * s, time * 3, 0.012)
      fx.add(Ink.absorb, this.muzzle, 0.052 * s, 0.78 * s, time * 4)
      for (let k = 0; k < 5; k++) {
        const u = 1 - ((time * (this.beamPulling ? 3.8 : 2.5) + k / 5) % 1)
        this.effectPoint.lerpVectors(this.muzzle, this.beamEnd, u)
        const ringAlpha = s * Math.sin(Math.PI * u) * (this.beamPulling ? 0.92 : 0.68)
        fx.add(Ink.absorb, this.effectPoint, 0.024 + 0.115 * u, ringAlpha, time * 3 + k, 0.008)
      }
      // Render starlight vortex filaments for extra simultaneously pulled gems (lanes 4..11 on T2/T3/T4!).
      for (let lane = 4; lane < MAX_WORKSHOP_VORTEX_LANES; lane++) {
        const extra = mine.grapple.links[lane]
        if (!extra) continue
        fx.add(Ink.comet, this.muzzle, 0.016, 0.82 * s, time, 0.003, 1, extra.position)
      }
    }

    this.retreat = Math.max(0, this.retreat - dt * 3.6)
    if (this.retreat > 0)
      fx.add(Ink.absorb, this.muzzle, 0.025 + 0.089 * this.retreat, Math.min(1, this.retreat * 2), time)

    for (let i = 0; i < mine.waves.length; i++) {
      const w = mine.waves[i]!
      if (w.index < 0) continue
      const fade = Math.max(0, (w.age - w.duration) / 0.36)
      const strength = 1 - T.MathUtils.smoothstep(fade, 0.2, 1)
      if (w.hit) {
        fx.add(Ink.flash, w.end, 0.058, 1.05 * strength, fade, 0.18 + 0.08 * fade)
        if (w.wide) {
          fx.add(
            Ink.fan,
            w.end,
            0.05 + 0.07 * fade,
            strength * 0.85,
            0.5,
            0.12 + 0.08 * fade,
            w.charged ? 2.1 : 1.65,
          )
        }
        if (w.secondary >= 0 && !w.ricochetHit) {
          fx.add(Ink.trail, w.end, 0.018, 0.9, time, 0, 1, w.ricochetEnd)
        }
      }
      if (w.ricochetHit && w.secondary >= 0) {
        const rf = Math.max(0, (w.age - w.ricochetTime) / 0.36)
        const rs = 1 - T.MathUtils.smoothstep(rf, 0.2, 1)
        fx.add(Ink.flash, w.ricochetEnd, 0.058, rs, rf, 0.16 + 0.06 * rf)
        if (w.tertiary >= 0 && !w.tertiaryHit) {
          fx.add(Ink.trail, w.ricochetEnd, 0.018, 0.92, time, 0, 1, w.tertiaryEnd)
        }
      }
      if (w.tertiaryHit && w.tertiary >= 0) {
        const tf = Math.max(0, (w.age - w.tertiaryTime) / 0.36)
        const ts = 1 - T.MathUtils.smoothstep(tf, 0.2, 1)
        fx.add(Ink.flash, w.tertiaryEnd, 0.064, ts, tf, 0.18 + 0.06 * tf)
      }
    }

    const p = this.trail[this.cursor]!
    p.copy(this.tip)
    this.cursor = (this.cursor + 1) % this.trail.length
    this.samples = Math.min(this.trail.length, this.samples + 1)
    this.swing = Math.max(0, this.swing - dt * 1.79)
    if (mine.flight.active || (this.aimEnabled && this.swing > 0)) {
      const power = mine.flight.active ? (mine.flight.charged || mine.flight.perfectCatch ? 1 : 0.92) : Math.min(1, this.swing * 2)
      fx.add(Ink.arc, this.tip, 0.122, power * 1.23, time, 0.025, 1.32)
      let recent = p
      for (let j = 1; j < this.samples; j++) {
        const old = this.trail[(this.cursor - 1 - j + this.trail.length) % this.trail.length]!
        const length = recent.distanceToSquared(old)
        if (length > 0.000003 && length < 1)
          fx.add(
            mine.flight.parryThrow ? Ink.comet : Ink.trail,
            old,
            0.024 * (1 - 0.09 * j),
            power * (1 - 0.102 * j),
            time,
            0,
            1,
            recent,
          )
        recent = old
      }
    }
    unbox?.drawInk(fx, time)
    companion?.drawInk(fx, time)
    swarm?.draw(fx, time)
    fx.flush()
  }
}

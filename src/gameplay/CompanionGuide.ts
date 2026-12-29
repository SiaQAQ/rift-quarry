/**
 * 《裂隙寻晶 / Rift Quarry》客厅常驻寻宝小跟班：「寻宝小星灵」（CompanionGuide）
 *
 * 严格零新增 DrawCall（复用 CritterSwarm.bats 预分配容量槽 + 共享 ImpactBatch 虚线/波纹）：
 * 1. 开局空中画圈示范（demo_circle）：在玩家眼前 1.6m 处亲身绕出 glowing dashed circle 并回头看玩家；
 * 2. 洞开后探矿指路（guide_buried）：主动飞向洞内最有价值的隐藏埋藏点 / 裂纹暗墙，拍翅蹭两下泛起小波纹；
 * 3. 原石/古物开箱提示（guide_unbox）：绕着悬停在客厅眼前的晶洞/尘封古物转圈轻点或左右拂动示范；
 * 4. 切灯暗示（guide_lantern）：遇偷矿小影灵或需切灯时，主动飞去撞一下物理 3D 提灯并闪烁；
 * 5. 摸头卖萌（happy_pet）：玩家手靠近轻抚或开出珍奇宝藏时，开心原地 360° 翻跟头喷星星；
 * 6. 顺手帮捡漏（fetch_gem）：把滚远闲置的碎小宝石叼回来丢进玩家左手！
 *
 * 全程严格 Zero-GC（所有向量与轨迹点预分配）。
 */

import * as T from 'three'
import type { CompanionState } from '../types/contracts-v2'
import type { DiegeticLantern } from '../assets/DiegeticLantern'
import type { CritterSwarm } from './CritterSwarm'
import type { GrapplePulse, LooseGem } from './GrapplePulse'
import { Ink, type ImpactBatch } from './ImpactBatch'
import type { ResonanceMining } from './ResonanceMining'
import type { RoomUnboxBench } from './RoomUnboxBench'

const DEMO_DOTS = 14

export class CompanionGuide {
  state: CompanionState = 'demo_circle'
  readonly position = new T.Vector3(0.32, 1.48, 0.85)
  readonly lookTarget = new T.Vector3(0, 1.45, 2.4)
  readonly demoCenter = new T.Vector3(0, 1.45, 0.8)
  private readonly targetPos = new T.Vector3(0.32, 1.48, 0.85)
  private readonly hiddenTarget = new T.Vector3()
  private readonly rightAxis = new T.Vector3(1, 0, 0)
  private readonly upAxis = new T.Vector3(0, 1, 0)
  private readonly fwd = new T.Vector3(0, 0, -1)
  private readonly temp = new T.Vector3()
  private readonly dotPts = Array.from({ length: DEMO_DOTS }, () => new T.Vector3())
  private dotCount = 0
  private demoPhase = 0
  private happyTimer = 0
  private petCooldown = 0
  private nudgeTimer = 0
  private lanternBumpCooldown = 0
  private fetchGem: LooseGem | null = null
  private fetchCarrying = false
  private flipAngle = 0
  private flash = 0
  private initialized = false
  scale = 0.088

  onChirp: ((mood: 'hint' | 'happy' | 'fetch', at: T.Vector3) => void) | null = null
  onStarBurst: ((at: T.Vector3) => void) | null = null

  reset() {
    this.state = 'demo_circle'
    this.happyTimer = 0
    this.petCooldown = 0
    this.nudgeTimer = 0
    this.lanternBumpCooldown = 0
    this.fetchGem = null
    this.fetchCarrying = false
    this.flipAngle = 0
    this.flash = 0
    this.dotCount = 0
    this.initialized = false
  }

  /** Trigger a joyful 360° backflip + star shower (e.g. hand petting or rare treasure unbox!). */
  celebrate() {
    if (this.happyTimer > 0.45) return
    this.happyTimer = 1.35
    this.petCooldown = 1.9
    this.flash = 1
    this.state = 'happy_pet'
    this.onChirp?.('happy', this.position)
    this.onStarBurst?.(this.position)
  }

  /** Check if a ray (desktop click/pet) hits the companion sprite. */
  hitsRay(ray: T.Ray): boolean {
    this.temp.subVectors(this.position, ray.origin)
    const along = this.temp.dot(ray.direction)
    if (along < 0.05 || along > 3.5) return false
    const distSq = this.temp.addScaledVector(ray.direction, -along).lengthSq()
    return distSq <= 0.16 * 0.16
  }

  private findStrayGem(grapple: GrapplePulse, eye: T.Vector3, thiefGem: LooseGem | null): LooseGem | null {
    let best: LooseGem | null = null
    let bestScore = 0
    for (let i = 0; i < grapple.loot.length; i++) {
      const g = grapple.loot[i]!
      if (!g.active || g.lane >= 0 || g === thiefGem || g.age < 4.5) continue
      const d = g.position.distanceTo(eye)
      if (d > bestScore) {
        bestScore = d
        best = g
      }
    }
    return best
  }

  update(
    dt: number,
    elapsed: number,
    eye: T.Vector3,
    viewDir: T.Vector3,
    leftHand: T.Vector3 | null,
    rightHand: T.Vector3 | null,
    portalOpen: boolean,
    portalCenter: T.Vector3 | null,
    portalNormal: T.Vector3 | null,
    mine: ResonanceMining,
    grapple: GrapplePulse,
    swarm: CritterSwarm,
    unbox: RoomUnboxBench,
    lantern: DiegeticLantern,
    needsLightSwitch: boolean,
    allowHandPet = true,
  ) {
    this.flash = Math.max(0, this.flash - dt * 2.8)
    this.petCooldown = Math.max(0, this.petCooldown - dt)
    this.lanternBumpCooldown = Math.max(0, this.lanternBumpCooldown - dt)
    this.nudgeTimer += dt

    this.fwd.copy(viewDir)
    this.fwd.y = 0
    if (this.fwd.lengthSq() < 0.01) this.fwd.set(0, 0, -1)
    this.fwd.normalize()
    this.rightAxis.crossVectors(this.fwd, this.upAxis).normalize()

    if (!this.initialized) {
      this.initialized = true
      this.position.copy(eye).addScaledVector(this.fwd, 1.05).addScaledVector(this.rightAxis, -0.44)
      this.position.y = eye.y + 0.08
    }

    // Check gentle petting by either hand in VR (on desktop, clicking the sprite pets it!)
    if (allowHandPet && this.petCooldown <= 0) {
      const leftNear = !!leftHand && leftHand.distanceTo(this.position) < 0.23
      const rightNear = !!rightHand && rightHand.distanceTo(this.position) < 0.23
      if (leftNear || rightNear) {
        this.celebrate()
      }
    }

    this.dotCount = 0

    // Priority 1: Happy backflip celebration!
    if (this.happyTimer > 0) {
      this.happyTimer = Math.max(0, this.happyTimer - dt)
      this.state = 'happy_pet'
      const p = 1 - this.happyTimer / 1.35
      this.flipAngle = p * Math.PI * 2
      this.targetPos.copy(eye).addScaledVector(this.fwd, 0.72).addScaledVector(this.rightAxis, 0.22)
      this.targetPos.y = eye.y - 0.04 + Math.sin(p * Math.PI) * 0.18
      this.lookTarget.copy(eye)
    } else {
      this.flipAngle = 0
      // Priority 2: Alert player to slap the Physical 3D Lantern when Thief is loose or wrong light phase!
      const thiefRunning = swarm.thief.state === 'sneaking' || swarm.thief.state === 'fleeing'
      if (portalOpen && lantern.mesh.visible && (thiefRunning || needsLightSwitch)) {
        this.state = 'guide_lantern'
        this.fetchGem = null
        this.fetchCarrying = false
        const bump = Math.sin(elapsed * 6.4)
        this.targetPos.copy(lantern.bulbWorld)
        this.targetPos.x += Math.cos(elapsed * 3.2) * 0.15
        this.targetPos.y += 0.04 + bump * 0.06
        this.targetPos.z += 0.12 + Math.abs(bump) * 0.05
        this.lookTarget.copy(lantern.bulbWorld)
        if (this.lanternBumpCooldown <= 0 && this.position.distanceTo(lantern.bulbWorld) < 0.28) {
          lantern.nudge(2.1, 0.9)
          this.flash = 0.85
          this.lanternBumpCooldown = 2.4
          this.onChirp?.('hint', this.position)
        }
      } else if (unbox.active && unbox.phase !== 'revealed') {
        // Priority 3: Orbit & demonstrate cracking the Geode / brushing the Dusty Relic!
        this.state = 'guide_unbox'
        this.fetchGem = null
        this.fetchCarrying = false
        if (unbox.kind === 'geode') {
          const a = elapsed * 2.8
          const dip = Math.pow(Math.max(0, Math.sin(elapsed * 3.6)), 4)
          this.targetPos.set(
            unbox.position.x + Math.cos(a) * (0.24 - dip * 0.09),
            unbox.position.y + 0.08 + Math.sin(a * 1.5) * 0.07 - dip * 0.05,
            unbox.position.z + Math.sin(a) * 0.18,
          )
          if (dip > 0.85 && this.nudgeTimer > 1.4) {
            this.nudgeTimer = 0
            this.flash = 0.7
            this.onChirp?.('hint', unbox.position)
          }
        } else {
          // Sweep gently left-to-right across the dusty relic to demonstrate dust brushing!
          this.targetPos.set(
            unbox.position.x + Math.sin(elapsed * 4.2) * 0.2,
            unbox.position.y + 0.1 + Math.cos(elapsed * 8.4) * 0.03,
            unbox.position.z + 0.13,
          )
        }
        this.lookTarget.copy(unbox.position)
      } else if (!portalOpen) {
        // Priority 4: Opening circle-drawing demonstration at 1.6m in front of the player!
        this.state = 'demo_circle'
        this.fetchGem = null
        this.fetchCarrying = false
        this.demoCenter.copy(eye).addScaledVector(this.fwd, 1.58)
        this.demoCenter.y = eye.y - 0.02
        this.demoPhase = (this.demoPhase + dt * 0.36) % 1.38
        const circleR = 0.34
        if (this.demoPhase <= 1.0) {
          const a = this.demoPhase * Math.PI * 2 + Math.PI * 0.5
          this.targetPos
            .copy(this.demoCenter)
            .addScaledVector(this.rightAxis, Math.cos(a) * circleR)
            .addScaledVector(this.upAxis, Math.sin(a) * circleR)
          this.lookTarget.copy(this.demoCenter)
        } else {
          // Brief friendly pause at the top looking back at the player!
          this.targetPos.copy(this.demoCenter).addScaledVector(this.upAxis, circleR + 0.04 * Math.sin(elapsed * 5))
          this.lookTarget.copy(eye)
        }
        // Populate preallocated glowing dashed circle waypoints!
        const visibleSteps = this.demoPhase <= 1.0 ? Math.max(2, Math.floor(this.demoPhase * DEMO_DOTS)) : DEMO_DOTS
        this.dotCount = visibleSteps
        for (let i = 0; i < visibleSteps; i++) {
          const a = (i / DEMO_DOTS) * Math.PI * 2 + Math.PI * 0.5
          this.dotPts[i]!
            .copy(this.demoCenter)
            .addScaledVector(this.rightAxis, Math.cos(a) * circleR)
            .addScaledVector(this.upAxis, Math.sin(a) * circleR)
        }
      } else {
        // Priority 5: Fetch stray uncollected gems back to the player's left hand!
        if (this.fetchGem && (!this.fetchGem.active || this.fetchGem.lane >= 0 || this.fetchGem === swarm.thief.stolenGem)) {
          this.fetchGem = null
          this.fetchCarrying = false
        }
        if (!this.fetchGem && !grapple.pulling && !grapple.tugHooked) {
          this.fetchGem = this.findStrayGem(grapple, eye, swarm.thief.stolenGem)
          this.fetchCarrying = false
        }
        if (this.fetchGem) {
          this.state = 'fetch_gem'
          const handTarget = leftHand ?? eye
          if (!this.fetchCarrying) {
            this.targetPos.copy(this.fetchGem.position)
            this.targetPos.y += 0.08
            this.lookTarget.copy(this.fetchGem.position)
            if (this.position.distanceTo(this.fetchGem.position) < 0.16) {
              this.fetchCarrying = true
              this.flash = 0.65
              this.onChirp?.('fetch', this.position)
            }
          } else {
            this.targetPos.copy(handTarget)
            this.targetPos.y += 0.06
            this.lookTarget.copy(handTarget)
            this.fetchGem.position.copy(this.position)
            this.fetchGem.position.y -= 0.07
            this.fetchGem.home.copy(this.fetchGem.position)
            if (this.position.distanceTo(handTarget) < 0.24) {
              grapple.collectDirect(this.fetchGem)
              this.fetchGem = null
              this.fetchCarrying = false
              this.flash = 0.8
            }
          }
        } else if (mine.findBestHiddenTarget(this.hiddenTarget) && portalCenter && portalNormal) {
          // Priority 6: Fly toward the highest-value buried site / cracked secret wall & rub twice with ripples!
          this.state = 'guide_buried'
          // Stay just on the room/mouth side of the portal pointing right toward the buried site!
          this.temp.subVectors(this.hiddenTarget, portalCenter)
          const depth = this.temp.dot(portalNormal)
          this.targetPos.copy(this.hiddenTarget)
          if (depth < 0.05) {
            // Pull forward along the ray from target toward eye so the sprite stays unobstructed & clearly visible
            this.temp.subVectors(eye, this.hiddenTarget).normalize()
            this.targetPos.addScaledVector(this.temp, Math.min(0.62, Math.abs(depth) * 0.32 + 0.16))
          }
          const rub = Math.sin(elapsed * 5.2) * 0.07
          this.targetPos.x += rub
          this.targetPos.y += 0.06 + Math.abs(Math.cos(elapsed * 5.2)) * 0.05
          this.lookTarget.copy(this.hiddenTarget)
          if (this.nudgeTimer > 3.6) {
            this.nudgeTimer = 0
            this.flash = 0.55
          }
        } else {
          // Gentle cozy living-room orbit beside the player
          this.state = 'idle_orbit'
          this.targetPos
            .copy(eye)
            .addScaledVector(this.fwd, 0.92 + Math.sin(elapsed * 0.8) * 0.12)
            .addScaledVector(this.rightAxis, -0.44 + Math.cos(elapsed * 1.1) * 0.1)
          this.targetPos.y = eye.y - 0.06 + Math.sin(elapsed * 1.8) * 0.06
          this.lookTarget.copy(eye)
        }
      }
    }

    const followRate = this.state === 'fetch_gem' || this.state === 'guide_lantern' ? 6.5 : 4.2
    this.position.x = T.MathUtils.damp(this.position.x, this.targetPos.x, followRate, dt)
    this.position.y = T.MathUtils.damp(this.position.y, this.targetPos.y, followRate, dt)
    this.position.z = T.MathUtils.damp(this.position.z, this.targetPos.z, followRate, dt)

    // Write directly into CritterSwarm.bats reserved slot (0 extra DrawCall!)
    swarm.setCompanionVisual(true, this.position, this.lookTarget, this.scale, this.flipAngle, this.flash)
  }

  /** Emit glowing dashed circle demo dots & buried-site invitation ripples into shared ImpactBatch (0 extra DrawCalls). */
  drawInk(fx: ImpactBatch, time: number) {
    if (this.state === 'demo_circle' && this.dotCount > 0) {
      for (let i = 0; i < this.dotCount; i++) {
        fx.add(Ink.bolt, this.dotPts[i]!, 0.022, 0.72, time + i * 0.3, 0.004)
      }
    } else if (this.state === 'guide_buried') {
      const ripple = (time * 0.9) % 1
      fx.add(Ink.absorb, this.hiddenTarget, 0.06 + 0.16 * ripple, (1 - ripple) * 0.78, time * 2, 0.01)
    } else if (this.state === 'guide_lantern') {
      fx.add(Ink.flash, this.position, 0.075, 0.78, time * 3, 0.01)
    } else if (this.state === 'happy_pet') {
      fx.add(Ink.flash, this.position, 0.11, 0.9, time * 4, 0.02)
    }
  }
}

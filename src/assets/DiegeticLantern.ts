/**
 * 《裂隙寻晶 / Rift Quarry》物理拍击/拉绳 3D 探险提灯（DiegeticLantern）
 *
 * - 纯程序化 Carving + HandcraftedCelRockShader，严格单 DrawCall、≤ 110 单眼三角面；
 * - 零黑描边、零 T.BackSide、零实时阴影、所有暗部染色亮度 L >= 20%；
 * - 悬吊于裂隙边缘舒适伸手高度：支持 VR 真实拍击/轻拽拉绳/甩锤轻碰、桌面直接点击、以及 X/B 快捷切换；
 * - 内置 Zero-GC 阻尼单摆物理晃动，切灯瞬间「咔哒」清脆开关声并切换 ☀开灯 / 🌙关灯。
 */

import * as T from 'three'
import { Carving, type Paint } from './Carving'
import { HandcraftedCelRockShader } from '../shaders/HandcraftedCelRockShader'
import type { LightPhase } from '../types/contracts-v2'

const brass: Paint = [0xf0c678, 0x9c6b3f]
const bronze: Paint = [0xc28c50, 0x76503c]
const rope: Paint = [0xd6b07c, 0x8a6448]
const bulbWarm: Paint = [0xffe99c, 0xffd06e]

function buildLanternGeometry(): T.BufferGeometry {
  const c = new Carving()
  // Top hanging hook & short cord (origin at pivot = top mount ring!)
  c.paint(bronze).pose(0, -0.02, 0).tube(0.011, 0.045, 4, false)
  // Top hood cap
  c.paint(brass)
    .pose(0, -0.072, 0)
    .loft(5, [
      [-0.024, 0.068],
      [0.012, 0.048],
      [0.032, 0.022],
    ])
  // Glowing faceted crystal lamp core (ao = -1 marks unlit emissive core controlled by uLanternLit)
  c.paint(bulbWarm).pose(0, -0.148, 0)
  const coreRings = [
    [-0.052, 0.036],
    [0, 0.048],
    [0.052, 0.036],
  ] as const
  const corePts: T.Vector3[][] = []
  for (let r = 0; r < coreRings.length; r++) {
    const [y, rad] = coreRings[r]!
    const row: T.Vector3[] = []
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5
      row.push(new T.Vector3(Math.cos(a) * rad, -0.148 + y, Math.sin(a) * rad))
    }
    corePts.push(row)
  }
  for (let r = 1; r < corePts.length; r++) {
    const lo = corePts[r - 1]!
    const hi = corePts[r]!
    for (let i = 0; i < 5; i++) {
      const j = (i + 1) % 5
      c.triangle(lo[i]!, hi[i]!, hi[j]!, -1)
      c.triangle(lo[i]!, hi[j]!, lo[j]!, -1)
    }
  }
  // 3 slender protective bronze cage bars (3-sided crisp faceted struts)
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.4
    c.paint(bronze)
      .pose(Math.cos(a) * 0.056, -0.148, Math.sin(a) * 0.056)
      .tube(0.006, 0.115, 3, false)
  }
  // Bottom brass oil base
  c.paint(brass).pose(0, -0.214, 0).tube(0.062, 0.022, 5)
  // Pull-cord & tactile brass tassel bob at the bottom
  c.paint(rope).pose(0, -0.265, 0).tube(0.005, 0.082, 3, false)
  c.paint(brass).pose(0, -0.314, 0).tube(0.017, 0.028, 4)
  return c.geometry()
}

export class DiegeticLantern {
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  readonly anchor = new T.Vector3(0.95, 1.48, -0.8)
  readonly bulbWorld = new T.Vector3(0.95, 1.33, -0.8)
  private rightAxis = new T.Vector3()
  private upAxis = new T.Vector3(0, 1, 0)
  private temp = new T.Vector3()
  private prevLeft = new T.Vector3()
  private prevRight = new T.Vector3()
  private hasPrevHands = false
  private swingX = 0
  private swingZ = 0
  private velX = 0
  private velZ = 0
  private cooldown = 0
  private flash = 0
  private litAmount = 1
  hovered = false
  phase: LightPhase = 'day'

  constructor() {
    const mat = HandcraftedCelRockShader('sunlit_canyon')
    mat.name = 'DiegeticExplorerLantern'
    mat.uniforms.uLanternLit!.value = 1
    this.mesh = new T.Mesh(buildLanternGeometry(), mat)
    this.mesh.name = 'Diegetic Lantern'
    this.mesh.castShadow = false
    this.mesh.receiveShadow = false
    this.mesh.renderOrder = 3
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }

  /** Place the lantern beside the active rift rim at comfortable arm-reach height. */
  mountNearPortal(portalCenter: T.Vector3, portalNormal: T.Vector3, portalRadius: number, viewerEye: T.Vector3) {
    this.mesh.visible = true
    if (Math.abs(portalNormal.y) > 0.7) {
      // Floor shaft or ceiling dome: hang beside the player's right-front rim at chest height.
      this.temp.subVectors(portalCenter, viewerEye)
      this.temp.y = 0
      if (this.temp.lengthSq() < 0.01) this.temp.set(0, 0, -1)
      this.temp.normalize()
      this.rightAxis.set(-this.temp.z, 0, this.temp.x).normalize()
      this.anchor
        .copy(viewerEye)
        .addScaledVector(this.temp, 0.88)
        .addScaledVector(this.rightAxis, 0.48)
      this.anchor.y = Math.max(1.05, viewerEye.y + 0.08)
    } else {
      // Wall rift: hang right outside the right-upper edge of the glowing portal rim!
      this.rightAxis.crossVectors(this.upAxis, portalNormal)
      if (this.rightAxis.lengthSq() < 0.01) this.rightAxis.set(1, 0, 0)
      this.rightAxis.normalize()
      const sideReach = Math.min(portalRadius * 0.86, 0.92)
      this.anchor
        .copy(portalCenter)
        .addScaledVector(this.rightAxis, sideReach)
        .addScaledVector(portalNormal, 0.16)
      this.anchor.y = portalCenter.y + Math.min(0.46, portalRadius * 0.36)
    }
    this.mesh.position.copy(this.anchor)
    this.bulbWorld.copy(this.anchor)
    this.bulbWorld.y -= 0.16
  }

  hide() {
    this.mesh.visible = false
    this.hovered = false
    this.hasPrevHands = false
  }

  setLightPhase(phase: LightPhase, impulse = 0) {
    this.phase = phase
    if (impulse > 0) this.nudge(impulse, impulse * 0.45)
  }

  /** Apply a physical pendulum impulse (slap, pull-cord tug, hammer tap, or companion bump). */
  nudge(ix: number, iz = 0) {
    this.velZ = T.MathUtils.clamp(this.velZ + ix, -8.5, 8.5)
    this.velX = T.MathUtils.clamp(this.velX + iz, -6.5, 6.5)
    this.flash = 1
  }

  /** Ray intersection against the lantern body + pull-cord tassel (desktop click or VR hammer throw). */
  hitsRay(ray: T.Ray): boolean {
    if (!this.mesh.visible) return false
    this.temp.subVectors(this.bulbWorld, ray.origin)
    const along = this.temp.dot(ray.direction)
    if (along < 0.05 || along > 4.6) return false
    const distSq = this.temp.addScaledVector(ray.direction, -along).lengthSq()
    return distSq <= 0.16 * 0.16
  }

  /** Check physical VR hand slap or cord pull within arm reach (debounced cleanly). */
  checkHandSlap(dt: number, leftHand: T.Vector3 | null, rightHand: T.Vector3 | null): boolean {
    if (!this.mesh.visible || dt <= 0) {
      this.hasPrevHands = false
      return false
    }
    let slapped = false
    if (this.cooldown <= 0 && this.hasPrevHands) {
      if (leftHand) {
        const d = leftHand.distanceTo(this.bulbWorld)
        const speed = this.temp.subVectors(leftHand, this.prevLeft).length() / Math.max(0.004, dt)
        if (d < 0.21 && speed > 0.34) {
          this.nudge(this.temp.x >= 0 ? 4.8 : -4.8, 2.2)
          this.cooldown = 0.48
          slapped = true
        }
      }
      if (!slapped && rightHand) {
        const d = rightHand.distanceTo(this.bulbWorld)
        const speed = this.temp.subVectors(rightHand, this.prevRight).length() / Math.max(0.004, dt)
        if (d < 0.21 && speed > 0.34) {
          this.nudge(this.temp.x >= 0 ? 4.8 : -4.8, 2.2)
          this.cooldown = 0.48
          slapped = true
        }
      }
    }
    if (leftHand) this.prevLeft.copy(leftHand)
    if (rightHand) this.prevRight.copy(rightHand)
    this.hasPrevHands = !!(leftHand || rightHand)
    return slapped
  }

  update(dt: number, elapsed: number, aimRay: T.Ray | null) {
    if (!this.mesh.visible) return
    this.cooldown = Math.max(0, this.cooldown - dt)
    this.flash = Math.max(0, this.flash - dt * 3.2)
    this.hovered = !!aimRay && this.hitsRay(aimRay)

    // Damped spring pendulum dynamics (Zero-GC!)
    const stiffness = 26
    const damping = 3.6
    this.velX += (-stiffness * this.swingX - damping * this.velX) * dt
    this.velZ += (-stiffness * this.swingZ - damping * this.velZ) * dt
    this.swingX = T.MathUtils.clamp(this.swingX + this.velX * dt, -0.78, 0.78)
    this.swingZ = T.MathUtils.clamp(this.swingZ + this.velZ * dt, -0.78, 0.78)

    const idleSway = 0.035 * Math.sin(elapsed * 1.45)
    this.mesh.position.copy(this.anchor)
    this.mesh.rotation.set(this.swingX, 0.14 * Math.sin(elapsed * 0.7), this.swingZ + idleSway)
    this.bulbWorld.set(0, -0.16, 0).applyEuler(this.mesh.rotation).add(this.anchor)

    const targetLit = this.phase === 'day' ? 1 : 0
    this.litAmount = T.MathUtils.damp(this.litAmount, targetLit, 12, dt)
    this.mesh.material.uniforms.uLanternLit!.value = this.litAmount
    this.mesh.material.uniforms.uStrike!.value = Math.max(this.flash, this.hovered ? 0.42 : 0)
  }
}

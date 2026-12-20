import * as T from 'three'
import type { BiomeId, IPortalRenderer, PortalDescriptor, SurfaceKind } from '../types/contracts'
import { cavern } from '../assets/Cavern'
import { DeskBeacon } from '../assets/DeskBeacon'
import { clipCave, portalMask, PortalStencilRimShader } from '../shaders/PortalStencilRimShader'

const forward = new T.Vector3(0, 0, 1)
type Active = { -readonly [K in keyof PortalDescriptor]: PortalDescriptor[K] }

export class StencilPortalRenderer implements IPortalRenderer {
  readonly root = new T.Group()
  private day = cavern('sunlit_canyon')
  private night = cavern('twilight_mine')
  private width = { value: 0.08 }
  private ice = { value: 0 }
  private portal: Active | null = null
  private desk: Active | null = null
  readonly beacon = new DeskBeacon()
  get gallery() {
    return this.day.visible ? this.day : this.night
  }
  private normal = new T.Vector3()

  constructor(scene: T.Scene) {
    this.day.traverse(clipCave)
    this.night.traverse(clipCave)
    this.root.add(portalMask(this.width), this.day, this.night, PortalStencilRimShader(this.width, this.ice))
    this.root.visible = this.beacon.root.visible = false
    scene.add(this.root, this.beacon.root)
  }
  openPortal(d: PortalDescriptor) {
    const desk = d.surfaceKind === 'desk',
      node = desk ? this.beacon.root : this.root
    node.position.fromArray(d.center)
    this.normal.fromArray(d.normal).normalize()
    node.quaternion.setFromUnitVectors(forward, this.normal)
    if (d.surfaceKind === 'wall') {
      node.lookAt(this.normal.add(node.position))
    }
    node.visible = true
    if (desk) {
      this.desk = { ...d, openProgress: 1 }
      node.quaternion.setFromUnitVectors(node.up, this.normal)
      node.scale.setScalar(T.MathUtils.clamp(d.radius, 0.19, 0.46))
    } else {
      this.portal = { ...d }
      this.setActiveBiome(d.biome)
      this.update(0, 0)
    }
  }
  setActiveBiome(id: BiomeId) {
    this.ice.value = id === 'twilight_mine' ? 1 : 0
    this.day.visible = !this.ice.value
    this.night.visible = !this.day.visible
    if (this.portal) this.portal.biome = id
    if (this.desk) this.desk.biome = id
  }
  getActiveCavePortal() {
    return this.portal
  }
  getDeskBeacon() {
    return this.desk
  }
  closePortal(kind: SurfaceKind) {
    if (kind === 'desk') {
      this.desk = null
      this.beacon.root.visible = false
    } else if (this.portal?.surfaceKind === kind) {
      this.portal = null
      this.root.visible = false
    }
  }
  update(dt: number, _elapsed: number) {
    const d = this.portal
    if (!d) return
    d.openProgress = T.MathUtils.clamp(d.openProgress + dt * 1.95, 0, 1)
    const radius = Math.max(0.001, d.radius * (1 - (1 - d.openProgress) ** 3))
    this.width.value = Math.min(0.45, 0.082 / radius)
    this.root.scale.setScalar(radius)
  }
}

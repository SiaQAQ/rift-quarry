import * as T from 'three'
import type { BiomeId, IPortalRenderer, PortalDescriptor, SurfaceKind } from '../types/contracts'
import type { DeskViewMode, LightPhase } from '../types/contracts-v2'
import { cavern } from '../assets/Cavern'
import { DeskBeacon } from '../assets/DeskBeacon'
import { PrivateGallery } from '../assets/PrivateGallery'
import { classify } from './FreehandCircleRecognizer'
import { clipCave, portalMask, PortalStencilRimShader } from '../shaders/PortalStencilRimShader'

const forward = new T.Vector3(0, 0, 1)
type Active = { -readonly [K in keyof PortalDescriptor]: PortalDescriptor[K] }

export class StencilPortalRenderer implements IPortalRenderer {
  readonly root = new T.Group()
  private day = cavern('sunlit_canyon')
  private night = cavern('twilight_mine')
  private shaft = cavern('misty_shaft')
  private dome = cavern('starlight_dome')
  private active = this.day
  private grand = { value: 0 }
  private ready = false
  private lastWall: Active | null = null
  private width = { value: 0.08 }
  private ice = { value: 0 }
  private tideWarn = { value: 0 }
  private portal: Active | null = null
  private desk: Active | null = null
  private deskMode: DeskViewMode = 'command'
  readonly beacon = new DeskBeacon()
  readonly privateGallery = new PrivateGallery()
  get gallery() {
    return this.active
  }
  get deskViewMode(): DeskViewMode {
    return this.deskMode
  }
  private normal = new T.Vector3()

  constructor(scene: T.Scene) {
    for (const gallery of [this.day, this.night, this.shaft, this.dome]) {
      gallery.traverse(clipCave)
      gallery.visible = gallery === this.active
    }
    this.root.add(
      portalMask(this.width),
      this.day,
      this.night,
      PortalStencilRimShader(this.width, this.ice, this.grand, this.tideWarn),
      this.shaft,
      this.dome,
    )
    this.root.visible = this.beacon.root.visible = this.privateGallery.root.visible = false
    scene.add(this.root, this.beacon.root, this.privateGallery.root)
  }

  /** 互斥切换桌面展台模式：探险指挥台 (command) ↔ 3D 私人收藏室 (gallery) */
  setDeskViewMode(mode: DeskViewMode) {
    this.deskMode = mode
    this.syncDeskVisibility()
  }

  private syncDeskVisibility() {
    const shown = !!this.desk
    this.beacon.root.visible = shown && this.deskMode === 'command'
    this.privateGallery.root.visible = shown && this.deskMode === 'gallery'
    if (shown) {
      this.privateGallery.root.position.copy(this.beacon.root.position)
      this.privateGallery.root.quaternion.copy(this.beacon.root.quaternion)
      this.privateGallery.root.scale.copy(this.beacon.root.scale)
    }
  }

  alignDesk(viewer: T.Vector3, normal: T.Vector3) {
    this.beacon.align(viewer, normal)
    this.privateGallery.root.position.copy(this.beacon.root.position)
    this.privateGallery.root.quaternion.copy(this.beacon.root.quaternion)
    this.privateGallery.root.scale.copy(this.beacon.root.scale)
  }

  openPortal(d: PortalDescriptor) {
    const desk = d.surfaceKind === 'desk',
      node = desk ? this.beacon.root : this.root
    node.position.fromArray(d.center)
    this.normal.fromArray(d.normal).normalize()
    node.quaternion.setFromUnitVectors(forward, this.normal)
    // Keep local +Z exactly on the fitted normal. For near-vertical
    // openings stabilize the roll so rock shelves stay level.
    if (d.surfaceKind === 'wall' && Math.abs(this.normal.y) < 0.86)
      node.lookAt(this.normal.add(node.position))
    if (desk) {
      this.desk = { ...d, openProgress: 1 }
      node.quaternion.setFromUnitVectors(node.up, this.normal)
      node.scale.setScalar(T.MathUtils.clamp(d.radius, 0.28, 0.48))
      this.syncDeskVisibility()
    } else {
      node.visible = true
      this.portal = { ...d, isGrandStarGate: d.surfaceKind === 'wall' && (this.ready || d.isGrandStarGate) }
      // Locked horizontal surfaces borrow the first gallery. They must not
      // overwrite the remembered physical wall the user returns to later.
      if (d.surfaceKind === 'wall' && classify(d.normal[1], d.center[1], 1.65) === 'wall')
        this.lastWall = this.portal
      this.grand.value = this.portal.isGrandStarGate ? 1 : 0
      this.setActiveBiome(d.biome)
      this.update(0, 0)
    }
  }
  setGrandReady(ready: boolean) {
    this.ready = ready
    if (this.lastWall) this.lastWall.isGrandStarGate = ready
    if (this.portal && this.portal.surfaceKind === 'wall') this.portal.isGrandStarGate = ready
  }
  setTideWarning(value: number) {
    this.tideWarn.value = T.MathUtils.clamp(value, 0, 1)
  }
  setLightPhase(phase: LightPhase) {
    const night = phase === 'night'
    if (this.portal?.surfaceKind === 'wall') {
      this.setActiveBiome(night ? 'twilight_mine' : 'sunlit_canyon')
      return
    }
    this.ice.value = night ? 1 : 0
    this.active.setLightPhase(phase)
  }
  wallInView(eye: T.Vector3, view: T.Vector3) {
    return (
      !!this.lastWall && this.normal.fromArray(this.lastWall.center).sub(eye).normalize().dot(view) > 0.78
    )
  }
  restoreWall() {
    const d = this.lastWall
    if (!d || this.portal === d) return false
    this.portal = d
    d.openProgress = 0
    this.root.position.fromArray(d.center)
    this.normal.fromArray(d.normal).normalize()
    this.root.quaternion.setFromUnitVectors(forward, this.normal)
    if (Math.abs(this.normal.y) < 0.86) this.root.lookAt(this.normal.add(this.root.position))
    this.root.visible = true
    this.grand.value = +d.isGrandStarGate
    this.setActiveBiome(d.biome)
    this.update(0, 0)
    return true
  }
  setActiveBiome(id: BiomeId) {
    if (id === 'crystal_cathedral') return
    if (id === 'sunlit_canyon' || id === 'twilight_mine') {
      if (this.lastWall) this.lastWall.biome = id
      if (this.desk) this.desk.biome = id
      if (this.portal && this.portal.surfaceKind !== 'wall') return
    }
    this.ice.value = id === 'twilight_mine' || id === 'starlight_dome' ? 1 : 0
    this.active =
      id === 'misty_shaft'
        ? this.shaft
        : id === 'starlight_dome'
          ? this.dome
          : id === 'twilight_mine'
            ? this.night
            : this.day
    this.day.visible = this.active === this.day
    this.night.visible = this.active === this.night
    this.shaft.visible = this.active === this.shaft
    this.dome.visible = this.active === this.dome
    this.active.setLightPhase(id === 'twilight_mine' || id === 'starlight_dome' ? 'night' : 'day')
    if (this.portal) this.portal.biome = id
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
      this.privateGallery.root.visible = false
    } else if (this.portal?.surfaceKind === kind) {
      this.portal = this.lastWall = null
      this.tideWarn.value = 0
      this.root.visible = false
    }
  }
  update(dt: number, elapsed: number) {
    if (this.privateGallery.root.visible) {
      this.privateGallery.update(dt, elapsed)
    }
    const d = this.portal
    if (!d) return
    d.openProgress = T.MathUtils.clamp(d.openProgress + dt * 2.1, 0, 1)
    this.grand.value = T.MathUtils.damp(this.grand.value, d.isGrandStarGate ? 1 : 0, 4, dt)
    const size = T.MathUtils.lerp(
      d.radius,
      Math.max(d.radius, Math.min(1.68, d.radius * 1.18 + 0.14)),
      this.grand.value,
    )
    const radius = Math.max(0.001, size * (1 - (1 - d.openProgress) ** 3))
    this.width.value = Math.min(0.45, 0.082 / radius)
    this.root.scale.setScalar(radius)
  }
}

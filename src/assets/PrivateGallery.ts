/**
 * 《裂隙寻晶 / Rift Quarry》3D 私人收藏室（PrivateGallery）
 *
 * 与桌面「探险指挥台（DeskBeacon）」互斥切换，严格控制在 2 DrawCalls / ≤ 1,600 三角面内：
 * - Draw 1：手雕木铜三区展台（矿物陈列架 4 展位 + 古代遗物台 3 展位 + 传说主座 1 展位）+ 动态合批的 3 件自选 3D 古代遗物；
 * - Draw 2：5 实例 HeroCrystalShader 展柜宝石（4 颗矿物陈列架 + 1 颗传说主座，支持 👑大小金冠比例与 ✦异色闪光光泽）。
 *
 * update() 严格遵守 Zero-GC 红线。
 */

import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GEM_IDS } from '../types/contracts'
import type {
  AdventureSaveV2,
  GalleryDisplayConfig,
  MineralId,
  RelicId,
} from '../types/contracts-v2'
import { Carving, type Paint } from './Carving'
import { Gems } from './Gems'
import { relicGeometry } from './Relics'
import { MINERAL_BY_ID } from '../gameplay/CollectionCatalog'
import { HandcraftedCelRockShader } from '../shaders/HandcraftedCelRockShader'

const oak: Paint = [0xc28958, 0x765141]
const deepWood: Paint = [0x996548, 0x5c423f]
const brass: Paint = [0xf0c778, 0x9b6b3e]
const velvetSlate: Paint = [0x587680, 0x354b57]
const creamMarble: Paint = [0xe8dec8, 0x8e8b92]

// 4 Mineral Rack slots along the front-left / front-right stepped tiers
const MINERAL_SLOTS: readonly (readonly [number, number, number])[] = [
  [-0.68, 0.33, 0.22],
  [-0.39, 0.35, 0.48],
  [0.39, 0.35, 0.48],
  [0.68, 0.33, 0.22],
] as const

// 3 Ancient Relic Pedestals framing the elevated rear collector's alcove (unobstructed behind Legend Throne)
const RELIC_SLOTS: readonly (readonly [number, number, number, number])[] = [
  [-0.6, 0.56, -0.34, 0.3],
  [0.0, 0.74, -0.54, 0],
  [0.6, 0.56, -0.34, -0.3],
] as const

// 1 Hero Legend Centerpiece Throne (top pad at y = 0.36, positioned forward so rear center relic shines cleanly above it)
const LEGEND_SLOT: readonly [number, number, number] = [0, 0.36, 0.19] as const

const PLAQUE_Z = 0.937
const PLAQUE_Y = 0.144
const PLAQUE_W = 1.09
const PLAQUE_H = 0.237
const UP = new T.Vector3(0, 1, 0)

function buildCabinetStand(): T.BufferGeometry {
  const c = new Carving()
  // Base collector plinth (warm oak + brass rim collar)
  c.paint(deepWood).pose(0, 0.055, 0).tube(0.96, 0.11, 12)
  c.paint(brass).pose(0, 0.112, 0).tube(0.98, 0.025, 12, false)
  c.paint(velvetSlate).pose(0, 0.125, 0).tube(0.9, 0.022, 12)

  // Zone 1: 4 stepped Mineral Rack pedestals
  for (let i = 0; i < MINERAL_SLOTS.length; i++) {
    const [x, y, z] = MINERAL_SLOTS[i]!
    const h = y - 0.12
    c.paint(oak).pose(x, 0.12 + h * 0.5, z).tube(0.115, h, 6)
    c.paint(brass).pose(x, y - 0.015, z).tube(0.13, 0.022, 6, false)
  }

  // Zone 2: 3 Ancient Relic exhibition pedestals (back curved stepped gallery)
  for (let i = 0; i < RELIC_SLOTS.length; i++) {
    const [x, y, z] = RELIC_SLOTS[i]!
    const baseTop = y - 0.17
    const h = baseTop - 0.12
    c.paint(creamMarble).pose(x, 0.12 + h * 0.5, z).tube(0.155, h, 6)
    c.paint(brass).pose(x, baseTop, z).tube(0.172, 0.028, 6, false)
  }

  // Zone 3: Elevated Legend Centerpiece Throne (forward-centered oak & brass pedestal)
  c.paint(oak).pose(0, 0.23, 0.19).tube(0.21, 0.22, 8)
  c.paint(brass).pose(0, 0.345, 0.19).tube(0.23, 0.03, 8, false)
  c.paint(velvetSlate).pose(0, 0.36, 0.19).tube(0.18, 0.02, 8)

  // Front brass toggle plaque (clicking returns to Command Desk)
  c.paint(brass).pose(0, PLAQUE_Y, PLAQUE_Z).bar(PLAQUE_W * 0.86, PLAQUE_H * 0.56, 0.04)

  return c.geometry()
}

function buildCrystalDisplayBatch(): T.InstancedMesh<T.BufferGeometry, T.ShaderMaterial> {
  const g = new Gems().single('prism_quartz', 0, -0.5).build()
  g.material.name = 'Gallery hero crystals'
  g.geometry.setAttribute(
    'aLoot',
    new T.InstancedBufferAttribute(new Float32Array(5 * 3), 3).setUsage(T.DynamicDrawUsage),
  )
  const mesh = new T.InstancedMesh(g.geometry, g.material, 5)
  mesh.name = 'PrivateGallery Crystals'
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.count = 0
  return mesh
}

function makeMountedRelicGeometry(id: RelicId, x: number, y: number, z: number, ry: number): T.BufferGeometry {
  const src = relicGeometry(id)
  const copy = src.clone()
  const mat = new T.Matrix4()
    .makeRotationY(ry)
    .scale(new T.Vector3(0.36, 0.36, 0.36))
    .setPosition(x, y, z)
  copy.applyMatrix4(mat)
  return copy
}

export class PrivateGallery {
  readonly root = new T.Group()
  private readonly standGeo = buildCabinetStand()
  readonly cabinet: T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  readonly crystals: T.InstancedMesh<T.BufferGeometry, T.ShaderMaterial>
  private relicKey = ''
  private pivot = new T.Object3D()
  private inverse = new T.Matrix4()
  private cursor = new T.Ray()
  private point = new T.Vector3()
  private plane = new T.Plane(new T.Vector3(0, 0, 1), -PLAQUE_Z)
  private xAxis = new T.Vector3()
  private zAxis = new T.Vector3()

  // Preallocated slot metadata for Zero-GC animation in update()
  private readonly slotGemIndex: number[] = [-1, -1, -1, -1, -1]
  private readonly slotScale: number[] = [0, 0, 0, 0, 0]
  private readonly slotShiny: number[] = [0, 0, 0, 0, 0]
  private activeCrystals = 0

  constructor() {
    const mat = HandcraftedCelRockShader('sunlit_canyon')
    mat.name = 'PrivateGallery Cabinet'
    this.cabinet = new T.Mesh(this.standGeo, mat)
    this.cabinet.name = 'PrivateGallery Stand & Relics'
    this.cabinet.castShadow = false
    this.crystals = buildCrystalDisplayBatch()
    this.crystals.castShadow = false
    this.root.name = 'PrivateGallery • V2'
    this.root.add(this.cabinet, this.crystals)
    this.root.traverse((o) => {
      o.renderOrder = 3
    })
    this.root.visible = false
  }

  align(viewer: T.Vector3, normal: T.Vector3 = UP) {
    this.zAxis.subVectors(viewer, this.root.position)
    this.xAxis.crossVectors(normal, this.zAxis)
    if (this.xAxis.lengthSq() < 0.0001) this.xAxis.set(1, 0, 0)
    this.xAxis.normalize()
    this.zAxis.crossVectors(this.xAxis, normal).normalize()
    this.root.quaternion.setFromRotationMatrix(this.inverse.makeBasis(this.xAxis, normal, this.zAxis))
  }

  hitsBadge(ray: T.Ray): boolean {
    if (!this.root.visible) return false
    this.root.updateWorldMatrix(true, false)
    this.inverse.copy(this.root.matrixWorld).invert()
    this.cursor.copy(ray).applyMatrix4(this.inverse)
    return (
      !!this.cursor.intersectPlane(this.plane, this.point) &&
      Math.abs(this.point.x) < PLAQUE_W * 0.58 &&
      Math.abs(this.point.y - PLAQUE_Y) < PLAQUE_H * 0.78
    )
  }

  /**
   * 同步 3D 私人收藏室内容（仅在配置变更或存档同步时调用，绝不在帧循环内调用）。
   */
  sync(save: AdventureSaveV2) {
    const cfg: GalleryDisplayConfig = save.galleryDisplay

    // 1. Rebuild merged Draw-1 cabinet + up to 3 mounted 3D Ancient Relics only if selection changed.
    const nextKey = cfg.relicPedestals.map((r) => r ?? '-').join('|')
    if (nextKey !== this.relicKey) {
      this.relicKey = nextKey
      const parts: T.BufferGeometry[] = [this.standGeo]
      const temps: T.BufferGeometry[] = []
      for (let i = 0; i < 3; i++) {
        const relicId = cfg.relicPedestals[i]
        if (!relicId) continue
        const [rx, ry, rz, rotY] = RELIC_SLOTS[i]!
        const mounted = makeMountedRelicGeometry(relicId, rx, ry, rz, rotY)
        parts.push(mounted)
        temps.push(mounted)
      }
      const prevGeo = this.cabinet.geometry
      if (parts.length === 1) {
        this.cabinet.geometry = this.standGeo
      } else {
        const merged = mergeGeometries(parts, false)
        if (merged) this.cabinet.geometry = merged
      }
      if (prevGeo !== this.standGeo && prevGeo !== this.cabinet.geometry) {
        prevGeo.dispose()
      }
      for (const tmp of temps) tmp.dispose()
    }

    // 2. Update 5 crystal slot parameters (4 Mineral Rack + 1 Legend Centerpiece)
    const setMineralSlot = (slotIdx: number, mineralId: MineralId | null, baseSize: number) => {
      if (!mineralId) {
        this.slotGemIndex[slotIdx] = -1
        this.slotScale[slotIdx] = 0
        this.slotShiny[slotIdx] = 0
        return
      }
      const spec = MINERAL_BY_ID[mineralId]
      const rec = save.minerals[mineralId]
      const crownScale = rec?.hasGiantCrown ? 1.22 : rec?.hasMiniCrown ? 0.8 : 1.0
      this.slotGemIndex[slotIdx] = GEM_IDS.indexOf(spec.baseGemId)
      this.slotScale[slotIdx] = baseSize * crownScale
      this.slotShiny[slotIdx] = rec?.hasShiny ? 2.0 : 0.35
    }

    for (let i = 0; i < 4; i++) {
      setMineralSlot(i, cfg.mineralRack[i] ?? null, 0.24)
    }
    setMineralSlot(4, cfg.legendPedestal ?? null, 0.3)
    this.update(0, 0)
  }

  /** 帧更新：零分配驱动 5 颗展台宝石轻盈悬浮旋转 */
  update(_dt: number, elapsed: number) {
    let count = 0
    const attr = this.crystals.geometry.attributes.aLoot!
    for (let i = 0; i < 5; i++) {
      const gemIdx = this.slotGemIndex[i]!
      if (gemIdx < 0) continue
      const isLegend = i === 4
      const slot = isLegend ? LEGEND_SLOT : MINERAL_SLOTS[i]!
      const scale = this.slotScale[i]!
      const bob = Math.sin(elapsed * 1.45 + i * 1.37) * (isLegend ? 0.024 : 0.015)
      this.pivot.position.set(slot[0], slot[1] + scale * 0.5 + (isLegend ? 0.04 : 0.025) + bob, slot[2])
      this.pivot.rotation.set(0.12 * Math.sin(elapsed * 0.7 + i), elapsed * (isLegend ? 0.85 : 0.65) + i * 1.1, 0)
      this.pivot.scale.setScalar(scale)
      this.pivot.updateMatrix()
      this.crystals.setMatrixAt(count, this.pivot.matrix)
      attr.setXYZ(count, gemIdx, this.slotShiny[i]!, 1)
      count++
    }
    this.activeCrystals = count
    this.crystals.count = count
    this.crystals.visible = count > 0
    if (count > 0) {
      this.crystals.instanceMatrix.needsUpdate = true
      attr.needsUpdate = true
    }
  }

  get displayedCrystalCount(): number {
    return this.activeCrystals
  }
}

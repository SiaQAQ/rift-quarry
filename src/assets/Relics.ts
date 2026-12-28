/**
 * 《裂隙寻晶 / Rift Quarry》12 件独立 3D 低模古代遗物（手绘哑光赛璐珞雕刻）
 *
 * 严格遵循 docs/02_art_and_shader_bible.md 红线：
 * - 纯程序化 Carving + HandcraftedCelRockShader，单 DrawCall；
 * - 零黑色描边、零 T.BackSide、零实时阴影、所有暗部染色亮度 L >= 16%；
 * - 每件遗物严格控制在 ≤ 280 三角面，支持左手掌心 360° 赏玩与 3D 私人收藏室合批陈列。
 */

import * as T from 'three'
import { Carving, type Paint } from './Carving'
import { HandcraftedCelRockShader } from '../shaders/HandcraftedCelRockShader'
import { RELIC_IDS, type RelicId } from '../types/contracts-v2'

// Palette swatches (all shadow tints strictly L >= 22% with colored cool/warm hues!)
const brass: Paint = [0xf0c678, 0x9c6b3f]
const bronze: Paint = [0xc99254, 0x7d533e]
const oak: Paint = [0xbe8252, 0x755143]
const slate: Paint = [0x7c92a2, 0x485870]
const duskStone: Paint = [0x677299, 0x3f476b]
const amberLit: Paint = [0xf6b95c, 0xa8683c]
const amberCore: Paint = [0xffe49c, 0xc77e45]
const jadeCrystal: Paint = [0x78d8c2, 0x458086]
const skyCrystal: Paint = [0x92d4f0, 0x4e7aa8]
const amethystCore: Paint = [0xc89cf0, 0x72549c]
const pearlCream: Paint = [0xfff2d6, 0x96a0b4]
const coralAccent: Paint = [0xf09b88, 0x9c5562]

function buildAmberFossil(): T.BufferGeometry {
  const c = new Carving()
  // Rounded translucent-look faceted amber cabochon
  c.paint(amberLit)
    .pose(0, 0, 0, 0.08, 0.2, 0)
    .loft(7, [
      [-0.44, 0.16, 0.12, 0, 0, 0.4],
      [-0.22, 0.34, 0.24, 0, 0, 0.15],
      [0.14, 0.36, 0.25, 0, 0, 0.05],
      [0.42, 0.2, 0.15, 0.02, 0, 0.15],
    ])
  // Embedded fossil beetle shell & wings emerging cleanly on front ridge
  c.paint(bronze)
    .pose(0, 0.02, 0.19, 0.1, 0, -0.15)
    .loft(5, [
      [-0.18, 0.07, 0.05],
      [0, 0.11, 0.08],
      [0.18, 0.06, 0.05],
    ])
  for (const s of [-1, 1]) {
    c.paint(amberCore)
      .pose(s * 0.12, 0.06, 0.2, 0.1, s * 0.2, -s * 0.45)
      .bar(0.14, 0.05, 0.03)
  }
  // Brass pendant collar at crown
  c.paint(brass).pose(0.02, 0.43, 0).tube(0.08, 0.09, 6)
  return c.geometry()
}

function buildDwarfAstrolabe(): T.BufferGeometry {
  const c = new Carving()
  // Outer octagonal brass ring built from 8 chamfered segments
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    c.paint(i % 2 === 0 ? brass : bronze)
      .pose(Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0, 0, 0, a)
      .bar(0.065, 0.31, 0.055)
  }
  // Tilted inner meridian ring (6 segments)
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3
    c.paint(brass)
      .pose(Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0, 0.35, 0.45, a)
      .bar(0.045, 0.24, 0.04)
  }
  // Cross sighting pointer & central star-crystal sphere
  c.paint(bronze).pose(0, 0, 0, 0, 0, 0.65).bar(0.038, 0.72, 0.032)
  c.paint(skyCrystal)
    .pose(0, 0, 0)
    .loft(6, [
      [-0.11, 0.02],
      [0, 0.11],
      [0.11, 0.02],
    ])
  // Top suspension loop
  c.paint(brass).pose(0, 0.45, 0).tube(0.06, 0.08, 6)
  return c.geometry()
}

function buildCrystalTrilobite(): T.BufferGeometry {
  const c = new Carving()
  // Carved slate matrix slab
  c.paint(slate)
    .pose(0, -0.08, -0.06, 0.2, 0, 0)
    .loft(7, [
      [-0.4, 0.36, 0.13, 0, 0, 0.4],
      [0, 0.44, 0.16, 0, 0, 0.15],
      [0.4, 0.34, 0.12, 0, 0, 0.2],
    ])
  // Cephalon (head shield)
  c.paint(jadeCrystal)
    .pose(0, 0.22, 0.09, 0.2, 0, 0)
    .loft(6, [
      [-0.1, 0.22, 0.1],
      [0.06, 0.2, 0.09],
      [0.14, 0.1, 0.05],
    ])
  // Segmented crystal thorax ribs (4 bands)
  for (let i = 0; i < 4; i++) {
    const y = 0.08 - i * 0.095
    const w = 0.34 - i * 0.042
    c.paint(i % 2 === 0 ? jadeCrystal : pearlCream)
      .pose(0, y, 0.08 + i * 0.008, 0.2, 0, 0)
      .bar(w, 0.062, 0.08)
  }
  // Central axial spine ridge
  c.paint(skyCrystal).pose(0, -0.02, 0.13, 0.2, 0, 0).bar(0.085, 0.44, 0.07)
  return c.geometry()
}

function buildMinerBrassLamp(): T.BufferGeometry {
  const c = new Carving()
  // Stepped octagonal brass oil base
  c.paint(brass)
    .pose(0, -0.34, 0)
    .loft(6, [
      [-0.08, 0.28],
      [0.05, 0.24],
      [0.12, 0.18],
    ])
  // Glowing amber crystal lamp core
  c.paint(amberCore)
    .pose(0, -0.02, 0)
    .loft(6, [
      [-0.2, 0.15],
      [0, 0.18],
      [0.2, 0.14],
    ])
  // 4 protective bronze cage posts
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4
    c.paint(bronze)
      .pose(Math.cos(a) * 0.2, -0.02, Math.sin(a) * 0.2)
      .tube(0.022, 0.44, 5)
  }
  // Chimney hood & carry ring
  c.paint(brass)
    .pose(0, 0.26, 0)
    .loft(6, [
      [-0.05, 0.24],
      [0.06, 0.17],
      [0.16, 0.09],
    ])
  c.paint(oak).pose(0, 0.45, 0, Math.PI / 2, 0, 0).tube(0.045, 0.14, 6)
  return c.geometry()
}

function buildStarCrystalBell(): T.BufferGeometry {
  const c = new Carving()
  // Flared celestial crystal bell skirt
  c.paint(skyCrystal)
    .pose(0, -0.04, 0)
    .loft(8, [
      [-0.32, 0.34],
      [-0.14, 0.24],
      [0.1, 0.19],
      [0.26, 0.12],
    ])
  // Brass acoustic collar & crown handle
  c.paint(brass).pose(0, 0.26, 0).tube(0.15, 0.07, 8)
  c.paint(bronze).pose(0, 0.38, 0).tube(0.06, 0.16, 6)
  // Hanging crystal clapper pearl
  c.paint(pearlCream)
    .pose(0, -0.34, 0)
    .loft(5, [
      [-0.09, 0.02],
      [0, 0.085],
      [0.09, 0.02],
    ])
  // Embossed golden star band
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    c.paint(brass)
      .pose(Math.cos(a) * 0.24, -0.08, Math.sin(a) * 0.24, 0, -a, 0.4)
      .bar(0.04, 0.1, 0.09)
  }
  return c.geometry()
}

function buildTwinCrystalCore(): T.BufferGeometry {
  const c = new Carving()
  // Warm Solar Crystal Prism (tilted left)
  c.paint(amberCore)
    .pose(-0.11, 0.02, 0.03, 0.12, 0.2, 0.28)
    .loft(6, [
      [-0.36, 0.03],
      [-0.16, 0.13],
      [0.16, 0.14],
      [0.38, 0.02],
    ])
  // Cool Lunar Amethyst Prism (tilted right)
  c.paint(amethystCore)
    .pose(0.11, -0.02, -0.03, -0.12, -0.2, -0.28)
    .loft(6, [
      [-0.36, 0.03],
      [-0.16, 0.13],
      [0.16, 0.14],
      [0.38, 0.02],
    ])
  // Orbiting bronze-and-brass gimbal ring binding both phases
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    c.paint(i % 2 === 0 ? brass : bronze)
      .pose(Math.cos(a) * 0.33, Math.sin(a) * 0.12, Math.sin(a) * 0.31, 0.35, -a, 0)
      .bar(0.04, 0.055, 0.25)
  }
  return c.geometry()
}

function buildEarthCoreGear(): T.BufferGeometry {
  const c = new Carving()
  // Main bronze wheel disc
  c.paint(bronze).pose(0, 0, 0, Math.PI / 2, 0, 0).tube(0.3, 0.12, 8)
  // Inner stepped brass collar
  c.paint(brass).pose(0, 0, 0, Math.PI / 2, 0, 0).tube(0.18, 0.16, 8)
  // 8 chunky chamfered gear teeth
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    c.paint(i % 2 === 0 ? brass : bronze)
      .pose(Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0, 0, 0, a)
      .bar(0.13, 0.11, 0.11)
  }
  // Glowing jade crystal axle core
  c.paint(jadeCrystal).pose(0, 0, 0, Math.PI / 2, 0, 0).tube(0.095, 0.22, 6)
  return c.geometry()
}

function buildMoonSteleShard(): T.BufferGeometry {
  const c = new Carving()
  // Asymmetric fractured slate tablet
  c.paint(duskStone)
    .pose(0, 0, 0, 0, 0, 0.05)
    .loft(5, [
      [-0.44, 0.32, 0.11, 0, 0, 0.35],
      [0.05, 0.35, 0.11, -0.02, 0, 0.12],
      [0.34, 0.25, 0.09, -0.05, 0, 0.15],
      [0.46, 0.08, 0.06, -0.1, 0, 0.2],
    ])
  // 3 inlaid luminous keystone glyphs (Amethyst, Emerald, Sapphire)
  c.paint(amethystCore).pose(-0.11, -0.14, 0.11).bar(0.08, 0.12, 0.05)
  c.paint(jadeCrystal).pose(0.09, -0.14, 0.11).bar(0.08, 0.12, 0.05)
  c.paint(skyCrystal).pose(-0.02, 0.08, 0.11).bar(0.09, 0.14, 0.05)
  // Golden crescent relief near the fractured apex
  c.paint(brass).pose(-0.04, 0.24, 0.1, 0, 0, 0.35).bar(0.18, 0.04, 0.04)
  return c.geometry()
}

function buildSunPrismDial(): T.BufferGeometry {
  const c = new Carving()
  // Octagonal stepped sundial plinth
  c.paint(oak)
    .pose(0, -0.26, 0)
    .loft(8, [
      [-0.08, 0.38],
      [0.04, 0.36],
      [0.1, 0.3],
    ])
  // Brass dial plate
  c.paint(brass).pose(0, -0.13, 0).tube(0.28, 0.04, 8)
  // Angled golden gnomon fin
  c.paint(bronze).pose(0, 0.08, -0.02, 0.42, 0, 0).bar(0.045, 0.42, 0.24)
  // Crowned solar refractor prism crystal
  c.paint(amberCore)
    .pose(0, 0.3, 0.06, 0.2, 0, Math.PI / 2)
    .loft(5, [
      [-0.22, 0.04],
      [0, 0.12],
      [0.22, 0.04],
    ])
  return c.geometry()
}

function buildGeodeCompass(): T.BufferGeometry {
  const c = new Carving()
  // Outer slate geode bowl
  c.paint(slate)
    .pose(0, -0.04, 0, 0.3, 0, 0)
    .loft(8, [
      [-0.24, 0.22],
      [-0.08, 0.38],
      [0.14, 0.41],
      [0.22, 0.34],
    ])
  // Brass bezel ring
  c.paint(brass).pose(0, 0.12, 0.05, 0.3, 0, 0).tube(0.34, 0.06, 8)
  // Inner jade crystal bed
  c.paint(jadeCrystal).pose(0, 0.08, 0.03, 0.3, 0, 0).tube(0.26, 0.05, 6)
  // Floating diamond wayfinder needle
  c.paint(coralAccent)
    .pose(0, 0.18, 0.08, 0.3, 0.35, 0)
    .loft(4, [
      [-0.03, 0.08, 0.26],
      [0.04, 0.03, 0.05],
    ])
  c.paint(pearlCream).pose(0, 0.2, 0.09).tube(0.05, 0.05, 5)
  return c.geometry()
}

function buildObsidianFlute(): T.BufferGeometry {
  const c = new Carving()
  // Tapered amethyst-slate crystal flute body angled diagonally
  c.paint(duskStone)
    .pose(0, 0, 0, 0, 0, -0.42)
    .loft(6, [
      [-0.46, 0.06],
      [-0.1, 0.08],
      [0.28, 0.09],
      [0.46, 0.065],
    ])
  // 4 brass harmonic tone-hole rings along the barrel
  for (let i = 0; i < 4; i++) {
    const t = -0.26 + i * 0.16
    c.paint(brass)
      .pose(-Math.sin(-0.42) * t, Math.cos(-0.42) * t, 0, 0, 0, -0.42)
      .tube(0.095, 0.036, 6)
  }
  // Crystal resonance crest near mouthpiece
  c.paint(amethystCore)
    .pose(-0.14, 0.35, 0.04, 0.2, 0, -0.42)
    .loft(5, [
      [-0.08, 0.04],
      [0.06, 0.11],
      [0.18, 0.02],
    ])
  return c.geometry()
}

function buildAuroraChalice(): T.BufferGeometry {
  const c = new Carving()
  // Pedestal foot & stem
  c.paint(brass)
    .pose(0, -0.28, 0)
    .loft(7, [
      [-0.14, 0.26],
      [-0.06, 0.2],
      [0.06, 0.075],
      [0.2, 0.09],
    ])
  // Scalloped aurora-jade chalice bowl
  c.paint(jadeCrystal)
    .pose(0, 0.14, 0)
    .loft(7, [
      [-0.22, 0.12],
      [-0.04, 0.28],
      [0.18, 0.33],
      [0.24, 0.28],
    ])
  // Brass rim trim
  c.paint(brass).pose(0, 0.34, 0).tube(0.32, 0.045, 7)
  // Luminous pearl-aurora floating core inside the chalice
  c.paint(pearlCream)
    .pose(0, 0.28, 0)
    .loft(6, [
      [-0.08, 0.12],
      [0.04, 0.16],
      [0.16, 0.03],
    ])
  return c.geometry()
}

const builders: Readonly<Record<RelicId, () => T.BufferGeometry>> = {
  amber_fossil: buildAmberFossil,
  dwarf_astrolabe: buildDwarfAstrolabe,
  crystal_trilobite: buildCrystalTrilobite,
  miner_brass_lamp: buildMinerBrassLamp,
  star_crystal_bell: buildStarCrystalBell,
  twin_crystal_core: buildTwinCrystalCore,
  earth_core_gear: buildEarthCoreGear,
  moon_stele_shard: buildMoonSteleShard,
  sun_prism_dial: buildSunPrismDial,
  geode_compass: buildGeodeCompass,
  obsidian_flute: buildObsidianFlute,
  aurora_chalice: buildAuroraChalice,
}

const geometryCache = new Map<RelicId, T.BufferGeometry>()

/** 获取指定古代遗物的共享低模几何体（只构建一次，零重复分配） */
export function relicGeometry(id: RelicId): T.BufferGeometry {
  let geo = geometryCache.get(id)
  if (!geo) {
    geo = builders[id]()
    geometryCache.set(id, geo)
  }
  return geo
}

/** 创建可独立渲染或掌心 360° 赏玩的单 DrawCall 古代遗物网格 */
export function relicMesh(id: RelicId): T.Mesh<T.BufferGeometry, T.ShaderMaterial> {
  const mat = HandcraftedCelRockShader('sunlit_canyon')
  mat.name = 'Relic ' + id
  const mesh = new T.Mesh(relicGeometry(id), mat)
  mesh.name = 'Relic • ' + id
  mesh.castShadow = false
  mesh.receiveShadow = false
  return mesh
}

/** 构造全部 12 件古代遗物网格数组（与 RELIC_IDS 顺序一致） */
export function buildAllRelicMeshes(): T.Mesh<T.BufferGeometry, T.ShaderMaterial>[] {
  return RELIC_IDS.map((id) => relicMesh(id))
}

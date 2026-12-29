import * as T from 'three'
import { Carving, tint, type Paint } from './Carving'
import { Gems } from './Gems'
import { verticalCavern } from './VerticalCavern'
import {
  HandcraftedCelRockShader,
  palettes,
  randomSource,
  type Theme,
  type CaveTheme,
} from '../shaders/HandcraftedCelRockShader'
import { SparkleMoteField, VolumetricSunbeam } from '../shaders/Atmosphere'
import type { GemId, Vec3Tuple } from '../types/contracts'
import type { BuriedDepositKind, LightPhase, OrePhaseTrait } from '../types/contracts-v2'

export function sampleRock(theme: Theme) {
  const c = new Carving(),
    p = palettes[theme]
  c.paint([p.lit, p.shadow]).pose(0, 0.4, 0, 0.12, 0.27, -0.23).stone(0.72, 0.93, 0.6)
  c.pose(0.29, 0.2, 0.11, 0, 1, -0.28).stone(0.35, 0.47, 0.54)
  c.pose(-0.34, 0.14, 0.08, 0.2, 0.1, 0.3).stone(0.44, 0.48, 0.46)
  c.paint([tint(p.lit, 1.13), p.shadow])
    .pose(-0.12, 0.08, 0.31)
    .stone(0.47, 0.36, 0.32, 6)
  c.pose(0.2, 0, 0.36).stone(0.23, 0.18, 0.21, 5)
  return new T.Mesh(c.geometry(), HandcraftedCelRockShader(theme))
}

export interface OreSite {
  readonly gemId: GemId
  readonly center: Vec3Tuple
  readonly height: number
  readonly phaseTrait?: OrePhaseTrait
  readonly isPeekSecret?: boolean
  readonly buriedDeposit?: BuriedDepositKind
  readonly rarityTier?: 0 | 1 | 2 | 3
}

export interface SecretWallSpec {
  readonly center: Vec3Tuple
  readonly radius: number
  readonly rewardKind: 'geode' | 'dusty_relic'
  readonly alcoveCenter: Vec3Tuple
}

export function cavern(theme: CaveTheme) {
  if (theme === 'starlight_dome' || theme === 'misty_shaft') return verticalCavern(theme)
  const sites: OreSite[] = []
  const root = new T.Group(),
    c = new Carving(),
    gems = new Gems()
  const day = theme === 'sunlit_canyon',
    p = palettes[theme],
    rand = randomSource(day ? 814 : 158)
  const stone = (k = 1): Paint => [tint(p.lit, k), tint(p.shadow, k)]
  const sand: Paint = day ? [0xd1bb93, 0x787581] : [0xa08366, 0x45495b]
  const timber: Paint = [0x94684c, 0x523e40]
  const ore = (
    id: GemId,
    x: number,
    y: number,
    z: number,
    h: number,
    lean = 0,
    phaseTrait: OrePhaseTrait = 'neutral',
    isPeekSecret = false,
    buriedDeposit: BuriedDepositKind = 'none',
    rarityTier: 0 | 1 | 2 | 3 = 0,
  ) => {
    const center: Vec3Tuple = [x - 0.36 * h * Math.sin(lean), y + 0.38 * h, z + 0.03 * h]
    gems.node(sites.length, center).cluster(id, x, y, z, h, lean)
    sites.push({ gemId: id, center, height: h, phaseTrait, isPeekSecret, buriedDeposit, rarityTier })
    c.paint(stone(0.9))
      .pose(x, y - 0.07 * h, z, 0.03, 0.17)
      .stone(0.88 * h, 0.31 * h, 0.73 * h, 6)
  }
  // An unbroken lining sits behind overlapping voussoirs. Each successive arch
  // has a different center and pitch so a sidestep reveals the next gallery.
  // Inside-facing triangles keep the exact flat colours of the original
  // lining and distant exit in the gallery draw. AO < 0 marks unlit paint.
  const lining = (i: number, r: number, z: number) =>
    new T.Vector3(r * Math.sin((i * Math.PI) / 12), r * Math.cos((i * Math.PI) / 12), z)
  c.paint([p.shadow, p.shadow])
  for (let i = 0; i < 24; i++) {
    const a = lining(i, 1.8, 0),
      b = lining(i + 1, 1.8, 0),
      d = lining(i, 3.35, -11),
      e = lining(i + 1, 3.35, -11)
    c.triangle(a, d, b, -1)
    c.triangle(b, d, e, -1)
  }
  const exit = day ? 0xc0e0e5 : 0x698292
  const a = new T.Vector3(-5, -5, -10.3),
    b = new T.Vector3(5, -5, -10.3),
    d = new T.Vector3(-5, 5, -10.3),
    e = new T.Vector3(5, 5, -10.3)
  c.paint([exit, exit])
  c.triangle(a, b, d, -1)
  c.triangle(b, e, d, -1)
  for (let i = 0; i < 7; i++) {
    const d = [0.43, 1.43, 2.58, 3.98, 5.48, 7.24, 9.23][i]!,
      k = i === 0 ? 1 : 1.04 + Math.sin(i * 1.58) * 0.16 + i * 0.051
    const off = 0.23 * Math.sin(i * 2.15) + (i > 4 ? 0.34 : 0)
    // Deep fog-occluded arches (i >= 5, >7m away) use 4-sided silhouettes to preserve Quest 3S triangle headroom.
    const segs = i >= 5 ? 4 : 6
    for (let j = 0; j <= 15; j++) {
      const a = -0.77 + j * 0.313 + rand() * 0.07,
        x = Math.cos(a),
        y = Math.sin(a)
      const r = (1.34 + 0.23 * rand()) * k * (i > 4 ? 0.67 : 1)
      const gain = 0.86 + rand() * 0.3
      c.paint(stone(gain))
      if (day && i === 1 && j >= 4 && j <= 6) c.paint([0xd6c6a9, 0x807981])
      c.pose(
        off + r * x,
        r * y - 0.04,
        -d - rand() * 0.19,
        rand() * 0.4,
        rand() * 0.6,
        a - 1.57 + 0.39 * (rand() - 0.5),
      ).stone((0.62 + 0.42 * rand()) * k, (0.73 + 0.46 * rand()) * k, Math.min(d * 1.35, 1.25 * k), segs)
      if (i < 5 && j % 2 === 0 && (i !== 0 || j !== 0)) {
        c.paint(stone(gain * 0.87))
          .pose(off + (r - 0.39) * x, (r - 0.39) * y, -d - 0.16, 0.19, rand(), a - 1.47)
          .stone(0.53 * k, 0.48 * k, 0.64 * k, 5)
      }
    }
  }
  c.paint(stone()).pose(0, -1.23, -4.55).bar(6, 0.38, 9.1)
  for (let j = 0; j < 20; j++) {
    const z = -0.3 - j * 0.47
    const floorSegs = j >= 12 ? 4 : 6
    c.paint(j % 3 === 0 ? stone() : sand)
      .pose(0.29 * Math.sin(j * 0.54), -1.066, z, 0.025, 0.13 * rand(), 0.05 * rand())
      .stone(1.46, 0.27, 0.87, floorSegs)
    for (const s of [-1, 1]) {
      const x = s * ((j < 2 ? 1.12 : 0.76) + rand() * 0.49)
      c.paint(stone(0.86 + rand() * 0.28))
        .pose(x, -0.94, z, 0.1, rand(), 0.2)
        .stone(1.03, 0.49 + rand() * 0.33, 0.97, floorSegs)
      if (j < 10)
        for (let m = 0; m < 3; m++) {
          const w = 0.055 + rand() * 0.22
          c.paint(m === 0 ? sand : stone())
            .pose(x * 0.64, -0.88 + rand() * 0.12, z + rand() * 0.24, 0.1, rand(), rand() - 0.5)
            .stone(w, 0.69 * w, w, 5)
        }
    }
  }
  // Raised ledges frame the central path.
  for (const [x, y, z, w] of [
    [-0.99, -0.16, -1.86, 0.94],
    [1.02, 0.22, -2.52, 0.92],
    [0.94, -0.47, -1.31, 0.84],
    [-0.87, -0.57, -0.47, 0.74],
    [-1.28, -0.48, -4.37, 1.26],
    [1.05, -0.44, -5.7, 1.18],
  ] as const) {
    c.paint(stone(1.06))
      .pose(x, y - 0.51, z, 0.13, 0.1, x * 0.12)
      .stone(w, 1, 0.85, 6)
    c.paint(day ? [0xd5c8ac, 0x687283] : stone(1.18))
      .pose(x, y - 0.065, z)
      .stone(w, 0.14, 0.81, 6)
  }
  // Stage A: Mix immediately visible veins with buried high-value Geodes & Dusty Relics hidden under rock crust!
  ore(day ? 'prism_quartz' : 'honey_citrine', -0.686, -0.55, -0.39, 0.53, -0.23, 'neutral', false, 'none', 0)
  ore(day ? 'honey_citrine' : 'nebula_amethyst', 0.515, -0.65, -0.29, 0.43, 0.18, 'day_only', false, 'none', 1)
  ore('nebula_amethyst', -0.719, -0.135, -1.79, 0.43, -0.14, 'neutral', false, 'none', 2)
  ore('prism_quartz', 0.731, 0.24, -2.37, 0.315, 0.17, 'night_only', false, 'geode', 2)
  ore('honey_citrine', 0.899, -0.43, -1.26, 0.28, 0.24, 'dual_shell', false, 'none', 1)
  ore('prism_quartz', -0.81, -0.44, -4.33, 0.44, -0.15, 'day_only', false, 'geode', 2)
  ore('honey_citrine', 0.62, -0.42, -5.61, 0.39, 0.2, 'night_only', false, 'dusty_relic', 3)
  // Tucked just inside the foreground rift lip: peeking / sonar reveals this blind-spot secret nook!
  ore('prism_quartz', -0.374, -0.753, -0.37, 0.19, -0.25, 'neutral', true, 'dusty_relic', 3)

  // Stage A: Breakable Cracked Secret Wall embedded flush into the upper-left cavern cliff wall!
  // Encoded via Carving.secret(true) inside the single cave rock batch (0 extra DrawCalls, ~96 tris).
  const secretWall: SecretWallSpec = {
    center: [-0.46, 0.44, -2.02],
    radius: 0.42,
    rewardKind: day ? 'geode' : 'dusty_relic',
    alcoveCenter: [-0.58, 0.44, -2.38],
  }
  c.paint(stone(0.76))
    .pose(-0.62, 0.44, -2.44)
    .stone(0.84, 0.72, 0.62, 5)
  c.secret(true)
    .paint(day ? [0x8ea2af, 0x4c5d76] : [0x607687, 0x314056])
    .pose(secretWall.center[0], secretWall.center[1], secretWall.center[2], 0.08, 0.24, -0.06)
    .stone(0.68, 0.64, 0.3, 6)
    .pose(secretWall.center[0] + 0.12, secretWall.center[1] - 0.14, secretWall.center[2] + 0.06, -0.1, -0.18, 0.1)
    .stone(0.32, 0.3, 0.22, 5)
    .secret(false)

  c.paint(stone()).pose(-0.44, -0.857, -0.46).stone(0.49, 0.2, 0.43, 6)
  c.pose(0.52, -0.789, -0.395).stone(0.63, 0.276, 0.47, 6)
  c.pose(-0.53, -0.895, -0.82).stone(0.514, 0.22, 0.47, 6)
  c.pose(-0.21, 0.17, -8.92, 0, 0.2, -0.26).stone(1.09, 2.38, 1.05, 5)
  if (!day) {
    for (let i = 0; i < 4; i++) {
      const z = -1.24 - i * 2.13,
        s = i % 2 === 0 ? -1 : 1
      c.paint(timber)
      for (const sign of [-1, 1]) {
        c.pose(sign * 0.94, -0.02, z, 0, 0, 0.09 * sign).bar(0.159, 1.93, 0.19)
        c.pose(sign * 0.73, 0.62, z, 0, 0, 0.8 * sign).bar(0.116, 0.69, 0.15)
      }
      c.pose(0, 0.88, z).bar(2.29, 0.17, 0.22)
      const x = s * 0.41
      c.pose(x, 0.67, z).tube(0.013, 0.39, 5)
      c.paint([0xffe6a3, 0xffb259])
        .pose(x, 0.39, z)
        .loft(6, [
          [-0.095, 0.06],
          [0, 0.087],
          [0.095, 0.06],
        ])
      c.paint(timber)
      for (const post of [-1, 1]) c.pose(x + post * 0.075, 0.39, z + 0.034).tube(0.007, 0.19, 4)
      c.paint([0xc49359, 0x735042])
      for (const y of [0.29, 0.49]) c.pose(x, y, z).tube(0.103, 0.04, 6)
    }
    for (let j = 0; j < 15; j++) {
      const z = -0.58 - j * 0.5
      c.paint(timber).pose(0, -0.88, z).bar(0.95, 0.051, 0.129)
    }
    for (const sign of [-1, 1])
      c.paint([0xc4ac86, 0x636073])
        .pose(0.31 * sign, -0.834, -4.25)
        .bar(0.05, 0.06, 7.96)
  }
  const wallMat = HandcraftedCelRockShader(theme, true)
  wallMat.uniforms.uSecretCenter!.value.fromArray(secretWall.center)
  const walls = new T.Mesh(c.geometry(), wallMat)
  walls.name = 'Carved gallery'
  const oreMesh = gems.build()
  root.add(walls, oreMesh, SparkleMoteField(theme), VolumetricSunbeam(theme))
  root.name = theme
  const setLightPhase = (_phase: LightPhase) => {
    /* Wall switches between sunlit_canyon (day) and twilight_mine (night) galleries directly */
  }
  return Object.assign(root, {
    sites,
    state: gems.state,
    phase: gems.phase,
    buried: gems.buried,
    secretWall,
    secretUniform: wallMat.uniforms.uSecretWall!.value as T.Vector4,
    setLightPhase,
  })
}

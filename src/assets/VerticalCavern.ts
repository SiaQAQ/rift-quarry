import * as T from 'three'
import { Carving, tint, type Paint } from './Carving'
import { Gems } from './Gems'
import type { OreSite, SecretWallSpec } from './Cavern'
import {
  HandcraftedCelRockShader,
  brushNoise,
  clock,
  output,
  palettes,
  randomSource,
} from '../shaders/HandcraftedCelRockShader'
import { SparkleMoteField } from '../shaders/Atmosphere'
import type { BiomeId, GemId, Vec3Tuple } from '../types/contracts'
import type { BuriedDepositKind, LightPhase, OrePhaseTrait } from '../types/contracts-v2'

type VerticalTheme = Extract<BiomeId, 'misty_shaft' | 'starlight_dome'>
// A distant painted plane, viewed through real concentric tiers. The spiral
// haze and star clouds move much more slowly than the dust near the opening.
function horizon(sky: boolean) {
  return new T.Mesh(
    new T.PlaneGeometry(16, 16).translate(0, 0, -8.25),
    new T.ShaderMaterial({
      name: sky ? 'Starlight vault' : 'Well of amber',
      uniforms: { uTime: clock, uPhaseShift: { value: 0 }, noiseMap: { value: brushNoise() } },
      vertexShader: `varying vec2 v;
      void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `
      uniform sampler2D noiseMap;
      uniform float uTime, uPhaseShift;
      varying vec2 v;
      float hash(vec2 p){return fract(sin(dot(p,vec2(17.92,73.43)))*4357.41);}
      float stars(vec2 p){
        vec2 tile=floor(p);
        float seed=hash(tile);
        vec2 offset=abs(fract(p)-.2-.60*vec2(hash(tile*1.67),seed));
        float twinkle=.74+.25*sin(seed*175.+uTime*2.39);
        return (exp(-length(offset)*32.)*1.8+exp(-min(offset.x,offset.y)*68.-length(offset)*10.))*twinkle*step(.6,seed);
      }
      void main(){
        float r=length(v);
        float a=atan(v.y,v.x+.0001);
        vec2 q=vec2(r*.067+.006*uTime,.16*sin(a*2.+r*.85));
        float b=texture2D(noiseMap,v*.18).r-.5;
        float w=texture2D(noiseMap,q).r-.5;
        ${
          sky
            ? `
          float lane=exp(-abs(v.x+.63*v.y+.47*sin(v.y*1.72+uTime*.08)+w*.84)*1.48);
          vec3 col=mix(vec3(.113,.16,.31),vec3(.31,.36,.63),.45+.32*cos(r*2.-a)+b);
          col+=lane*vec3(.18,.37,.45)+w*.136;
          col+=vec3(.85,.91,.98)*(stars(v*3.47)+.56*stars(v*9.15+.48));
          float moon=length(v-vec2(-.61,1.02));
          col+=exp(-moon*3.5)*vec3(.31,.41,.42);
          col=mix(col,vec3(.87,.953,.994),1.-smoothstep(.341,.356,moon+b*.023));
          if(uPhaseShift<-.01) col=mix(col,vec3(.68,.79,.88)+vec3(.18,.15,.08)*exp(-r*1.1),(-uPhaseShift)*.62);
        `
            : `
          float fog=clamp(1.09-.38*r+.093*sin(5.*r+2.*a-uTime*.32)+b*.18+w*.38,.0,1.);
          vec3 col=mix(vec3(.41,.533,.565),vec3(.949,.784,.545),fog);
          col+=.18*exp(-r*1.8)+stars(v*5.)*.46;
          if(uPhaseShift>.01) col=mix(col,mix(vec3(.16,.24,.38),vec3(.26,.68,.74),fog)+stars(v*5.)*.42,uPhaseShift*.68);
        `
        }
        gl_FragColor=vec4(col,1.);
        ${output}
      }`,
    }),
  )
}

export function verticalCavern(theme: VerticalTheme) {
  const sky = theme === 'starlight_dome',
    p = palettes[theme],
    rand = randomSource(sky ? 608 : 875)
  const root = new T.Group(),
    c = new Carving(),
    gems = new Gems(),
    sites: OreSite[] = []
  const slate = (k: number): Paint => [tint(p.lit, k), tint(p.shadow, k)]
  const timbers: Paint = [0xaf7856, 0x684945],
    brass: Paint = [0xefbe7e, 0x93603d]
  // Local -Z always recedes into the rift, even for an oblique opening.
  const polar = (a: number, r: number, d: number): Vec3Tuple => [Math.cos(a) * r, Math.sin(a) * r, -d]
  const pt = (j: number, r: number, d: number) => new T.Vector3(...polar((j * Math.PI) / 12, r, d))
  c.paint([p.shadow, p.shadow])
  for (let i = 0; i < 24; i++) {
    const a = pt(i, 1.53, 0),
      b = pt(i + 1, 1.53, 0),
      d = pt(i, 4.1, 8.5),
      e = pt(i + 1, 4.1, 8.5)
    c.triangle(a, b, d)
    c.triangle(b, e, d)
  }
  for (let k = 0; k < 6; k++) {
    const depth = [0.42, 1.46, 2.63, 3.98, 5.51, 7.23][k]!
    const scale = 1 + k * (sky ? 0.227 : 0.117)
    for (let i = 0; i < 17; i++) {
      const a = (i * 2 * Math.PI) / 17 + 0.14 * k + 0.06 * rand()
      const r = (1.34 + 0.2 * rand() + 0.095 * Math.cos(a * 4 + k)) * scale
      const x = Math.cos(a),
        y = Math.sin(a)
      c.paint(slate(0.89 + rand() * 0.41))
        .pose(...polar(a, r, depth + 0.12 * rand()), 0.2 * rand(), 0.25 * rand(), a - 1.6 + 0.17 * rand())
        .stone((0.65 + 0.35 * rand()) * scale, (0.67 + 0.34 * rand()) * scale, k === 0 ? 0.81 : 1.55, 6)
      const lip = r - 0.396 * scale
      if (i % 2 === 0) {
        c.paint(sky ? [0x69729e, 0x323d64] : [0x718a81, 0x405d5b])
          .pose(...polar(a, lip, depth - 0.08), -0.087, 0.1, a - 1.54)
          .stone(0.58 * scale, 0.21 * scale, 0.58, 5)
      }
      if (sky && k < 4) {
        // Pendant, glassy stone teeth cast down toward the player.
        const h = (0.27 + rand() * 0.62) * Math.min(0.56 + depth * 0.59, 1.9)
        const w = 0.074 + rand() * 0.115
        c.paint(i % 4 === 0 ? [0x9ccce2, 0x4863a2] : [0x8894ca, 0x4b4e83])
          .pose(x * lip, y * lip, -depth, 0.97 + rand() * 0.32, 0.16, a + Math.PI * 0.5)
          .loft(
            5,
            [
              [-0.12, w * 0.72],
              [h * 0.46, w],
              [h * 0.64, w * 0.86],
              [h, 0.008],
            ],
            { cap: false },
          )
      } else if (!sky && i % 3 === 0 && k < 4) {
        for (let l = 0; l < 4; l++) {
          const len = 0.09 + 0.16 * rand()
          c.paint(l % 2 ? [0x9bb083, 0x50684f] : [0xb4bd84, 0x637854])
            .pose(x * (lip - 0.045), y * (lip - 0.045), -depth + 0.16, rand() * 0.95, 0, a + 0.8 + l * 0.49)
            .loft(
              4,
              [
                [0, 0.003],
                [len * 0.6, 0.035, 0.012],
                [len, 0.003],
              ],
              { cap: false },
            )
        }
      }
    }
  }
  if (!sky) {
    // Broken runs of a helix, with rope railings and lanterns. All geometry
    // including the brass fittings belongs to the single rock batch.
    for (let k = 0; k < 4; k++) {
      const arc = k * 1.81 + 0.12,
        r = 0.89 + k * 0.095,
        z = 0.59 + k * 1.48
      for (let j = 0; j < 7; j++) {
        const a = arc + j * 0.15,
          d = z + j * 0.104
        c.paint(j % 2 ? timbers : [0xbf8b65, 0x785744])
          .pose(...polar(a, r, d), 0, 0.025, a)
          .bar(0.42, 0.122 + r * 0.014, 0.055)
        if (j % 3 === 0) {
          const base = polar(a, r - 0.185, d)
          c.paint(timbers)
            .pose(...base, Math.PI * 0.5)
            .tube(0.024, 0.44, 5)
          c.paint(brass)
            .pose(...polar(a, r - 0.185, d - 0.18), Math.PI * 0.5)
            .tube(0.031, 0.041, 6)
          if (j < 6)
            c.paint([0xd4a374, 0x9b6b52]).rod(
              polar(a, r - 0.185, d - 0.15),
              polar(a + 0.45, r - 0.185, d + 0.162),
              0.012,
              4,
            )
        }
      }
      const a = arc + 0.94
      c.paint([0xffdf8b, 0xf6af5f])
        .pose(...polar(a, r - 0.18, z + 0.22), Math.PI * 0.5)
        .loft(6, [
          [-0.08, 0.044],
          [0, 0.068],
          [0.08, 0.044],
        ])
      c.paint(brass)
        .pose(...polar(a, r - 0.18, z + 0.123), Math.PI * 0.5)
        .tube(0.061, 0.035, 6)
    }
  }
  const ore = (
    id: GemId,
    a: number,
    r: number,
    d: number,
    h: number,
    phaseTrait: OrePhaseTrait = 'neutral',
    isPeekSecret = false,
    buriedDeposit: BuriedDepositKind = 'none',
    rarityTier: 0 | 1 | 2 | 3 = 0,
  ) => {
    const lean = a + Math.PI * 0.5
    const base = polar(a, r, d)
    const center = polar(a, r - 0.395 * h, d - 0.038 * h)
    gems.node(sites.length, center).cluster(id, ...base, h, lean)
    sites.push({ gemId: id, center, height: h, phaseTrait, isPeekSecret, buriedDeposit, rarityTier })
    c.paint(sky ? [0x6577a0, 0x394765] : [0x83998c, 0x495e59])
      .pose(...polar(a, r + 0.071, d + 0.06), -0.075, 0.12, lean)
      .stone(h * 1.24, h * 0.56, h * 0.94, 6)
  }
  if (sky) {
    const skyTraits: readonly OrePhaseTrait[] = [
      'neutral',
      'night_only',
      'day_only',
      'dual_shell',
      'tide_flash',
      'night_only',
      'tide_flash',
    ]
    for (let i = 0; i < 7; i++)
      ore(
        i % 2 ? 'prism_quartz' : 'nebula_amethyst',
        i * 0.897 + 0.27,
        1.04 + 0.117 * (i % 3),
        0.69 + (i % 3) * 1.04,
        0.36 + 0.14 * (i % 2),
        skyTraits[i]!,
        i === 0,
        i === 2 ? 'geode' : i === 5 ? 'dusty_relic' : 'none',
        i === 5 ? 3 : i === 2 || i === 4 ? 2 : 1,
      )
  } else {
    ore('aurora_emerald', 2.92, 0.94, 0.88, 0.59, 'neutral', false, 'none', 2)
    ore('honey_citrine', -0.39, 0.92, 0.72, 0.47, 'day_only', true, 'dusty_relic', 3)
    ore('prism_quartz', -1.91, 1.06, 1.04, 0.43, 'night_only', false, 'geode', 2)
    ore('honey_citrine', 1.31, 1.09, 1.87, 0.55, 'dual_shell', false, 'none', 1)
    ore('aurora_emerald', 0.38, 1.14, 2.93, 0.53, 'tide_flash', false, 'geode', 2)
    ore('honey_citrine', -2.51, 1.07, 3.61, 0.39, 'night_only', false, 'none', 1)
    ore('prism_quartz', 2.41, 1.29, 4.58, 0.41, 'day_only', false, 'none', 1)
    ore('aurora_emerald', -1.32, 1.24, 5.23, 0.54, 'tide_flash', false, 'dusty_relic', 3)
  }
  const secretWall: SecretWallSpec = {
    center: polar(0.85, 0.98, 1.65),
    radius: 0.42,
    rewardKind: sky ? 'dusty_relic' : 'geode',
    alcoveCenter: polar(0.85, 1.12, 1.85),
  }
  c.secret(true)
    .paint(sky ? [0x5d6a94, 0x30395c] : [0x6e8589, 0x394d56])
    .pose(secretWall.center[0], secretWall.center[1], secretWall.center[2], 0.12, 0.25, 0.85)
    .stone(0.56, 0.54, 0.24, 5)
    .secret(false)

  const material = HandcraftedCelRockShader(theme, true)
  material.uniforms.uSecretCenter!.value.fromArray(secretWall.center)
  material.uniforms.uFogRange!.value.set(1.55, sky ? 9.8 : 8.3)
  if (!sky) material.uniforms.uFogColor!.value.setRGB(0.86, 0.738, 0.558)
  const wall = new T.Mesh(c.geometry(), material)
  wall.name = sky ? 'Hanging crystal shelves' : 'Spiral moss terraces'
  const skyPlane = horizon(sky)
  root.name = theme
  root.add(wall, gems.build(), SparkleMoteField(theme), skyPlane)
  const setLightPhase = (phase: LightPhase) => {
    const shift = sky ? (phase === 'day' ? -1 : 0) : phase === 'night' ? 1 : 0
    material.uniforms.uPhaseShift!.value = shift
    skyPlane.material.uniforms.uPhaseShift!.value = shift
  }
  return Object.assign(root, {
    sites,
    state: gems.state,
    phase: gems.phase,
    buried: gems.buried,
    secretWall,
    secretUniform: material.uniforms.uSecretWall!.value as T.Vector4,
    setLightPhase,
  })
}

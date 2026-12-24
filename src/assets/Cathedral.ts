import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Carving, tint, type Paint } from './Carving'
import { Gems } from './Gems'
import {
  brushNoise,
  clock,
  display,
  HandcraftedCelRockShader,
  output,
  randomSource,
} from '../shaders/HandcraftedCelRockShader'
import { pixels } from '../shaders/Atmosphere'
import type { GemId } from '../types/contracts'

export const CATHEDRAL_PALETTE = {
  lit: 0x6b8090,
  shadow: 0x38485e,
  sun: 0xfce2ae,
  fog: 0x9bb6c4,
} as const

export interface TrackOreSite {
  readonly id: number
  readonly gemId: GemId
  readonly world: T.Vector3
  readonly scale: number
  readonly u: number
  hp: number
  fractured: boolean
  flash: number
}

const woodDark: Paint = [0x9c6b47, 0x5c3e35]
const woodWarm: Paint = [0xbe8655, 0x765041]
const woodPlank: Paint = [0xb0784c, 0x6a473b]
const brass: Paint = [0xecc377, 0x966338]
const bronze: Paint = [0xc28f50, 0x7c5136]
const iron: Paint = [0x8697a4, 0x455464]
const lanternGlass: Paint = [0xfff2c6, 0xf6b962]

function cathedralShader(fog = true, fogNear = 7, fogFar = 64) {
  const mat = HandcraftedCelRockShader('sunlit_canyon', fog)
  mat.uniforms.uRimColor!.value = display(CATHEDRAL_PALETTE.sun)
  mat.uniforms.uFogColor!.value = display(CATHEDRAL_PALETTE.fog)
  mat.uniforms.uFogRange!.value.set(fog ? fogNear : 1e6, fog ? fogFar : 2e6)
  return mat
}

/**
 * Handcrafted angular wood & brass explorer minecart cockpit with centered warm
 * glowing lantern (key VR anti-sickness visual anchor) — asset A-08 cockpit.
 */
export function minecartCockpit() {
  const root = new T.Group()
  root.name = 'Explorer minecart • A-08'
  const c = new Carving()

  // Front angled wood wall + lower hull planks framing the player comfortably.
  c.paint(woodWarm).pose(0, 0.56, -0.82, 0.14).bar(1.06, 0.44, 0.075)
  c.paint(woodPlank).pose(0, 0.78, -0.85, 0.08).bar(1.12, 0.09, 0.11)
  c.paint(woodDark).pose(0, 0.34, -0.78).bar(0.98, 0.08, 0.08)

  // Left and right angled wooden side walls + top rails.
  for (const s of [-1, 1]) {
    c.paint(woodPlank).pose(s * 0.54, 0.54, -0.25, 0, 0, -s * 0.12).bar(0.068, 0.44, 1.18)
    c.paint(woodWarm).pose(s * 0.57, 0.77, -0.25).bar(0.095, 0.075, 1.24)
    c.paint(woodDark).pose(s * 0.51, 0.32, -0.25).bar(0.075, 0.075, 1.14)
    // Handcrafted brass corner brackets + rivets at front corners.
    c.paint(brass).pose(s * 0.55, 0.77, -0.85).bar(0.14, 0.11, 0.14)
    c.paint(bronze).pose(s * 0.53, 0.56, -0.83).bar(0.11, 0.34, 0.095)
    c.paint(brass).pose(s * 0.55, 0.35, -0.8).bar(0.12, 0.09, 0.12)
    c.paint(iron).pose(s * 0.57, 0.77, -0.25).bar(0.11, 0.028, 0.07)
  }

  // Plank floorboard base so looking down stays solidly grounded inside the cart.
  for (let i = 0; i < 4; i++) {
    c.paint(i % 2 ? woodDark : woodPlank)
      .pose(0, 0.16, -0.64 + i * 0.3)
      .bar(0.94, 0.05, 0.27)
  }

  // Centered brass Explorer Lantern perched on the front lip (horizon anchor).
  c.paint(bronze).pose(0, 0.85, -0.85).tube(0.078, 0.045, 8)
  c.paint(brass).pose(0, 0.89, -0.85).tube(0.064, 0.025, 8)
  c.paint(brass).pose(0, 1.07, -0.85).tube(0.072, 0.03, 8)
  c.paint(bronze).pose(0, 1.11, -0.85).loft(8, [
    [0, 0.068],
    [0.036, 0.036],
    [0.058, 0.012],
  ])
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4
    c.paint(brass)
      .pose(Math.cos(a) * 0.054, 0.98, -0.85 + Math.sin(a) * 0.054)
      .tube(0.008, 0.17, 4)
  }
  c.paint(lanternGlass)
    .pose(0, 0.98, -0.85)
    .loft(8, [
      [-0.072, 0.038],
      [0, 0.05],
      [0.072, 0.038],
    ])

  const body = new T.Mesh(c.geometry(), cathedralShader(false))
  body.name = 'Minecart wood & brass hull'
  body.renderOrder = 3

  // Warm soft glow halo around the lantern glass (1 single-pass billboard quad).
  const halo = new T.Mesh(
    new T.PlaneGeometry(0.46, 0.46),
    new T.ShaderMaterial({
      name: 'Minecart lantern glow',
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { uTime: clock },
      vertexShader: `varying vec2 v; void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `
      uniform float uTime;
      varying vec2 v;
      void main(){
        float r=length(v);
        float flicker=.88+.12*sin(uTime*5.4)+.06*cos(uTime*11.7);
        float glow=exp(-r*r*4.2)*flicker;
        gl_FragColor=vec4(vec3(1.,.86,.52),glow*.62);
        ${output}
      }`,
    }),
  )
  halo.position.set(0, 0.98, -0.84)
  halo.renderOrder = 3

  root.add(body, halo)
  return root
}

/**
 * Builds curved wooden ties and twin iron rails following the exact zero-roll spline.
 * Kept compact so minecartCockpit + railTrack stay strictly <= 4,500 triangles (A-08 budget).
 */
export function buildRailTrack(curve: T.CatmullRomCurve3) {
  const c = new Carving()
  const samples = 84
  const up = new T.Vector3(0, 1, 0)
  const pos = new T.Vector3()
  const next = new T.Vector3()
  const tan = new T.Vector3()
  const right = new T.Vector3()
  const nextRight = new T.Vector3()
  const p0 = new T.Vector3()
  const p1 = new T.Vector3()
  const halfGauge = 0.42

  for (let i = 0; i < samples; i++) {
    const u0 = i / samples
    const u1 = (i + 1) / samples
    curve.getPointAt(u0, pos)
    curve.getPointAt(u1, next)
    curve.getTangentAt(u0, tan).normalize()
    right.crossVectors(tan, up).normalize()
    right.y = 0

    // Wooden crosstie every sample (4-sided bar -> only 16 tris per tie!).
    const yaw = Math.atan2(tan.x, tan.z)
    c.paint(i % 2 ? woodDark : woodPlank)
      .pose(pos.x, pos.y + 0.03, pos.z, 0, yaw, 0)
      .bar(1.16, 0.055, 0.14)

    // Twin iron rails spanning u0 -> u1 as simple top + inner strips (4 tris per rail segment!).
    curve.getTangentAt(u1, tan).normalize()
    nextRight.crossVectors(tan, up).normalize()
    nextRight.y = 0
    c.paint(iron)
    for (const s of [-1, 1]) {
      const a = p0.copy(pos).addScaledVector(right, s * halfGauge)
      const b = p1.copy(next).addScaledVector(nextRight, s * halfGauge)
      const aL = a.clone().addScaledVector(right, -0.032)
      const aR = a.clone().addScaledVector(right, 0.032)
      const bL = b.clone().addScaledVector(nextRight, -0.032)
      const bR = b.clone().addScaledVector(nextRight, 0.032)
      aL.y += 0.09
      aR.y += 0.09
      bL.y += 0.09
      bR.y += 0.09
      c.triangle(aL, bL, bR)
      c.triangle(aL, bR, aR)
    }
  }
  const mesh = new T.Mesh(c.geometry(), cathedralShader(true, 10, 66))
  mesh.name = 'Curved wooden ties & iron rails'
  return mesh
}

function cathedralSkyDome() {
  const geo = new T.SphereGeometry(52, 20, 14)
  const ix = geo.index!
  for (let i = 0; i < ix.count; i += 3) {
    const b = ix.getX(i + 1)
    ix.setX(i + 1, ix.getX(i + 2))
    ix.setX(i + 2, b)
  }
  return new T.Mesh(
    geo,
    new T.ShaderMaterial({
      name: 'Cathedral atmosphere vault',
      depthWrite: false,
      uniforms: { uTime: clock, uBrush: { value: brushNoise() } },
      vertexShader: `varying vec3 dir; void main(){dir=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `
      uniform float uTime;
      uniform sampler2D uBrush;
      varying vec3 dir;
      void main(){
        float h=clamp(dir.y*.5+.5,0.,1.);
        float b=texture2D(uBrush,dir.xz*.9+dir.yy*.5).r-.5;
        vec3 deep=vec3(.19,.26,.38);
        vec3 mist=vec3(.56,.69,.76);
        vec3 gold=vec3(.98,.89,.68);
        vec3 col=mix(deep,mist,smoothstep(.15,.62,h));
        col=mix(col,gold,smoothstep(.68,.98,h)*.65)+b*.035;
        gl_FragColor=vec4(col,1.);
        ${output}
      }`,
    }),
  )
}

/**
 * Camera-attached Starlight Transition Veil & VR Curve Comfort Vignette (1 draw call).
 */
export function comfortOverlay() {
  const mat = new T.ShaderMaterial({
    name: 'Starlight veil & comfort vignette',
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uVeil: { value: 0 },
      uVignette: { value: 0 },
      uAurora: { value: 0 },
      uTime: clock,
    },
    vertexShader: `varying vec2 v; void main(){v=position.xy;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
    uniform float uVeil,uVignette,uAurora,uTime;
    varying vec2 v;
    void main(){
      float r=length(v);
      float vig=smoothstep(.58,1.18,r)*uVignette;
      float swirl=.5+.5*sin(v.x*4.+v.y*3.-uTime*2.2);
      vec3 veilCol=mix(vec3(.16,.24,.38),vec3(.99,.93,.76),clamp(.35+.45*swirl+uAurora*.5,0.,1.));
      float alpha=max(vig,uVeil);
      vec3 col=mix(vec3(.11,.17,.24),veilCol,uVeil/max(.001,alpha));
      if(uAurora>.01){
        float band=exp(-abs(v.y-.22*sin(v.x*3.+uTime*1.8))*5.);
        col=mix(col,vec3(.78,.99,.94),uAurora*band*.65);
        alpha=max(alpha,uAurora*(.35+.45*band));
      }
      if(alpha<.003)discard;
      gl_FragColor=vec4(col,min(.98,alpha));
      ${output}
    }`,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), mat)
  mesh.frustumCulled = false
  mesh.renderOrder = 10
  mesh.visible = false
  return mesh
}

/**
 * Full Act 4 Crystal Cathedral environment along the spline:
 * - Handcrafted slate-blue canyon arches & vaulted skylight openings
 * - Golden volumetric sunbeams pouring from overhead skylights
 * - 24 interactive trackside giant crystals (1 instanced draw)
 * - Floating golden cathedral dust motes
 * - Crowning giant Heart Moonstone Altar at the spline terminus
 */
export function buildCrystalCathedral(curve: T.CatmullRomCurve3) {
  const root = new T.Group()
  root.name = 'Crystal Cathedral • Act 4'
  const rand = randomSource(404)
  const p = CATHEDRAL_PALETTE
  const stone = (k = 1): Paint => [tint(p.lit, k), tint(p.shadow, k)]
  const c = new Carving()
  const up = new T.Vector3(0, 1, 0)
  const pos = new T.Vector3()
  const tan = new T.Vector3()
  const right = new T.Vector3()
  const sunParts: T.BufferGeometry[] = []
  const motePos: number[] = []
  const sites: TrackOreSite[] = []

  // Carve 30 rhythmic grand cavern arches & canyon ledges along the entire 280m spline.
  const archCount = 30
  for (let i = 0; i < archCount; i++) {
    const u = 0.02 + (i / (archCount - 1)) * 0.94
    curve.getPointAt(u, pos)
    curve.getTangentAt(u, tan).normalize()
    right.crossVectors(tan, up).normalize()
    right.y = 0
    const yaw = Math.atan2(tan.x, tan.z)
    const skylight = i % 5 === 2 || i >= archCount - 3
    const wide = skylight ? 6.2 : 4.5 + 0.7 * Math.sin(i * 1.3)

    // Left & right massive faceted canyon pillars framing the track.
    for (const s of [-1, 1]) {
      const px = pos.x + right.x * s * wide
      const pz = pos.z + right.z * s * wide
      c.paint(stone(0.86 + rand() * 0.28))
        .pose(px, pos.y + 1.8, pz, 0.08 * rand(), yaw + rand() * 0.3, s * 0.14)
        .stone(2.6 + rand() * 1.1, 6.2 + rand() * 1.4, 3.8 + rand() * 1.2, 5)
      // Raised rocky shoulder ledges holding the glowing giant crystals.
      c.paint(stone(1.04))
        .pose(pos.x + right.x * s * (wide - 1.55), pos.y - 0.15, pos.z + right.z * s * (wide - 1.55), 0, yaw, 0)
        .stone(2.1, 1.5, 2.8, 5)
    }

    // Track bed canyon bridge/floor below the rails.
    c.paint(stone(0.84))
      .pose(pos.x, pos.y - 0.95, pos.z, 0, yaw, 0)
      .bar(3.4, 1.65, 9.6)

    // Overhead rock arch (omitted at skylight canyons so warm golden skybeams shine down!).
    if (!skylight) {
      c.paint(stone(0.92 + rand() * 0.2))
        .pose(pos.x, pos.y + 5.15, pos.z, 0, yaw, (rand() - 0.5) * 0.18)
        .stone(wide * 2.05, 1.9, 3.6, 5)
    } else {
      // Pour a warm golden volumetric skylight cone down into the canyon!
      const beam = new T.CylinderGeometry(1.15, 3.1, 12.5, 12, 1, true)
        .rotateZ(0.24 * (i % 2 ? 1 : -1))
        .translate(pos.x, pos.y + 4.4, pos.z)
      sunParts.push(beam)
    }

    // Seed floating dust motes along the corridor.
    for (let m = 0; m < 10; m++) {
      const side = (rand() - 0.5) * wide * 1.5
      motePos.push(
        pos.x + right.x * side + (rand() - 0.5) * 3,
        pos.y + 0.5 + rand() * 4.5,
        pos.z + right.z * side + (rand() - 0.5) * 4,
      )
    }
  }

  // Grand Circular Sanctuary Altar at the end of the track (u = 1.0).
  const endPos = curve.getPointAt(1)
  const endTan = curve.getTangentAt(1).normalize()
  const altarCenter = endPos.clone().addScaledVector(endTan, 5.4)
  altarCenter.y += 1.65
  c.paint(stone(1.12))
    .pose(altarCenter.x, endPos.y - 0.55, altarCenter.z)
    .loft(10, [
      [0, 3.8],
      [0.65, 3.2],
      [1.1, 2.2],
    ])
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    c.paint(stone(0.95 + 0.12 * (i % 2)))
      .pose(altarCenter.x + Math.cos(a) * 6.8, endPos.y + 2.6, altarCenter.z + Math.sin(a) * 6.8, 0, -a, 0.12)
      .stone(2.2, 8.2, 2.4, 5)
  }
  sunParts.push(
    new T.CylinderGeometry(1.6, 4.2, 14, 14, 1, true).translate(altarCenter.x, altarCenter.y + 3.2, altarCenter.z),
  )

  const walls = new T.Mesh(c.geometry(), cathedralShader(true, 9, 68))
  walls.name = 'Cathedral carved slate arches'

  const rails = buildRailTrack(curve)

  // Overhead skylight beams (single draw call!).
  const sunbeams = new T.Mesh(
    mergeGeometries(sunParts),
    new T.ShaderMaterial({
      name: 'Cathedral skylight shafts',
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: display(CATHEDRAL_PALETTE.sun) } },
      vertexShader: `
      varying vec2 v;
      varying vec3 vNorm, eye;
      void main(){
        v=uv;
        vNorm=normalMatrix*normal;
        vec4 mv=modelViewMatrix*vec4(position,1.);
        eye=-mv.xyz;
        gl_Position=projectionMatrix*mv;
      }`,
      fragmentShader: `
      varying vec2 v;
      varying vec3 vNorm, eye;
      uniform vec3 uColor;
      void main(){
        float fade=smoothstep(.0,.55,v.y)*(1.-smoothstep(.82,1.,v.y));
        float facing=clamp(dot(normalize(vNorm),normalize(eye)),0.,1.);
        gl_FragColor=vec4(uColor,fade*facing*facing*.26);
        ${output}
      }`,
    }),
  )

  // Floating cathedral sparkles (single draw call!).
  const moteGeo = new T.BufferGeometry()
  moteGeo.setAttribute('position', new T.Float32BufferAttribute(motePos, 3))
  const motes = new T.Points(
    moteGeo,
    new T.ShaderMaterial({
      name: 'Cathedral motes',
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { uTime: clock, uPixels: pixels, uColor: { value: display(CATHEDRAL_PALETTE.sun) } },
      vertexShader: `
      uniform float uTime,uPixels;
      varying float vAlpha;
      void main(){
        float f=float(gl_VertexID)*7.31;
        vec3 p=position;
        p.y+=.22*sin(uTime*.75+f);
        p.x+=.16*cos(uTime*.52+f);
        vAlpha=.42+.45*sin(uTime*1.8+f);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize=clamp(.032*uPixels/max(.2,gl_Position.w),2.,16.);
      }`,
      fragmentShader: `
      uniform vec3 uColor;
      varying float vAlpha;
      void main(){
        float r=length(gl_PointCoord-.5);
        gl_FragColor=vec4(uColor,(1.-smoothstep(.04,.48,r))*vAlpha);
      }`,
    }),
  )

  // 24 interactive giant trackside crystals in ONE single InstancedMesh draw!
  const crystalPalette: readonly GemId[] = [
    'prism_quartz',
    'honey_citrine',
    'aurora_emerald',
    'nebula_amethyst',
    'star_sapphire',
  ]
  const crystalProto = new Gems().cluster('prism_quartz', 0, 0, 0, 1, 0).build()
  crystalProto.material.transparent = true
  crystalProto.geometry.setAttribute(
    'aLoot',
    new T.InstancedBufferAttribute(new Float32Array(24 * 3), 3).setUsage(T.DynamicDrawUsage),
  )
  const trackCrystals = new T.InstancedMesh(crystalProto.geometry, crystalProto.material, 24)
  trackCrystals.name = 'Trackside giant crystals'
  trackCrystals.instanceMatrix.setUsage(T.DynamicDrawUsage)
  trackCrystals.frustumCulled = false

  const dummy = new T.Object3D()
  for (let i = 0; i < 24; i++) {
    const u = 0.05 + (i / 24) * 0.86
    curve.getPointAt(u, pos)
    curve.getTangentAt(u, tan).normalize()
    right.crossVectors(tan, up).normalize()
    right.y = 0
    const s = i % 2 === 0 ? -1 : 1
    const dist = 2.45 + (i % 3) * 0.45
    const scale = 1.05 + (i % 3) * 0.24
    const world = new T.Vector3(
      pos.x + right.x * s * dist,
      pos.y + 0.25 + (i % 2) * 0.45,
      pos.z + right.z * s * dist,
    )
    const gemId = crystalPalette[i % crystalPalette.length]!
    sites.push({ id: i, gemId, world, scale, u, hp: 1, fractured: false, flash: 0 })
    dummy.position.copy(world)
    dummy.rotation.set(0, Math.atan2(tan.x, tan.z), -s * 0.28)
    dummy.scale.setScalar(scale)
    dummy.updateMatrix()
    trackCrystals.setMatrixAt(i, dummy.matrix)
  }
  trackCrystals.instanceMatrix.needsUpdate = true

  // Crowning giant Heart Moonstone hovering above the Sanctuary Altar!
  const moonstone = new Gems().single('heart_moonstone', 0, -0.5, 0, 1.0).sparkles(0, -0.5, 0, 1.0).build()
  moonstone.name = 'Heart Moonstone • Finale Altar'
  moonstone.position.copy(altarCenter)
  moonstone.scale.setScalar(2.15)

  const sky = cathedralSkyDome()
  root.add(sky, walls, rails, trackCrystals, moonstone, sunbeams, motes)
  return { root, sky, walls, rails, trackCrystals, moonstone, altarCenter, sites }
}

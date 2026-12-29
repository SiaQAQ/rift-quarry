import * as T from 'three'
import { Carving, type Paint } from './Carving'
import { brushNoise, clock, output } from '../shaders/HandcraftedCelRockShader'
import type { CritterState, Vec3Tuple } from '../types/contracts'

type Species = CritterState['kind']
const dusk: Paint = [0x524f81, 0x35395d],
  glint: Paint = [0xfffce4, 0xd7faff]
const lilac: Paint = [0xc9a3ea, 0x795ca6],
  aqua: Paint = [0x8cdfd3, 0x4688a3]
const coral: Paint = [0xffb49e, 0xc96b84],
  topaz: Paint = [0xffdf83, 0xd98b5b]
// Three diamond sections share the knee. A single tapered shin keeps the
// little feet connected as the vertex shader rocks each pair independently.
function foot(c: Carving, side: number, row: number) {
  const shoulder = new T.Vector3(0.266 * side, 0.091 - row * 0.112, -0.088 + row * 0.14)
  const elbow = new T.Vector3(side * (0.635 - 0.085 * row), 0.318 - 0.187 * row, -0.207 + row * 0.209)
  const toe = new T.Vector3(side * (0.804 - 0.13 * row), -0.05 - 0.196 * row, -0.173 + row * 0.243)
  const section = (p: T.Vector3, along: T.Vector3, w: number) => {
    const rim = new T.Vector3(-along.y, along.x, 0).normalize().multiplyScalar(w)
    const z = new T.Vector3(0, 0, w)
    return [p.clone().add(rim), p.clone().add(z), p.clone().sub(rim), p.clone().sub(z)]
  }
  const upper = elbow.clone().sub(shoulder),
    lower = toe.clone().sub(elbow)
  const rings = [
    section(shoulder, upper, 0.068),
    section(elbow, upper.clone().normalize().add(lower.clone().normalize()), 0.083),
    section(toe.clone().addScaledVector(lower, -0.24), lower, 0.047),
  ]
  for (let j = 0; j < 2; j++) {
    c.paint(j === 1 ? [0xffb899, 0xba637d] : row % 2 ? aqua : [0xb7b8ff, 0x6465ab])
    const a = rings[j]!,
      b = rings[j + 1]!
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4
      c.triangle(a[i]!, a[n]!, b[i]!)
      c.triangle(a[n]!, b[n]!, b[i]!)
    }
  }
  c.paint(topaz)
  for (let i = 0; i < 4; i++) c.triangle(rings[2]![i]!, rings[2]![(i + 1) % 4]!, toe)
}
function creature(kind: Species) {
  const bat = kind === 'crystal_bat',
    c = new Carving(),
    parts: number[] = []
  const fur = bat ? lilac : aqua
  // Flags are baked into the same flat-shaded geometry as the face.
  const mark = (part: number) => {
    while (parts.length < c.vertexCount) parts.push(part)
  }
  c.paint(fur)
    .pose(0, 0.01, 0)
    .loft(8, [
      [-0.42, 0.206, 0.182],
      [-0.26, 0.39, 0.272],
      [0.058, 0.458, 0.327],
      [0.281, 0.347, 0.232],
      [0.343, 0.206, 0.146],
    ])
  c.paint(bat ? [0xffe6c6, 0xc88e99] : [0xffedc4, 0xdc9272])
    .pose(0, -0.116, 0.143)
    .loft(7, [
      [-0.229, 0.156, 0.061],
      [-0.096, 0.338, 0.186],
      [0.139, 0.337, 0.18],
      [0.245, 0.203, 0.094],
    ])
  for (const s of [-1, 1]) {
    c.paint(dusk)
      .pose(s * 0.153, -0.014, 0.303, 0.0, s * 0.14, s * 0.085)
      .loft(6, [
        [-0.101, 0.061, 0.042],
        [0, 0.089, 0.059],
        [0.104, 0.058, 0.032],
      ])
    c.paint(glint)
      .pose(s * 0.149 - 0.018, 0.038, 0.358, Math.PI * 0.5)
      .tube(0.026, 0.012, 4)
    c.paint(coral)
      .pose(s * 0.26, -0.127, 0.263, 0, 0.4 * s)
      .tube(0.049, 0.039, 4)
  }
  c.paint(dusk)
  for (const s of [-1, 1]) {
    const a = new T.Vector3(0, -0.151, 0.345),
      b = new T.Vector3(s * 0.056, -0.12, 0.342),
      d = new T.Vector3(0, -0.177, 0.344)
    c.triangle(a, b, d)
  }
  if (bat) {
    for (const s of [-1, 1]) {
      c.paint(lilac)
        .pose(s * 0.27, 0.264, 0.04, 0, 0, -s * 0.44)
        .loft(
          5,
          [
            [-0.11, 0.173, 0.11],
            [0.118, 0.158, 0.09],
            [0.336, 0.013, 0.012],
          ],
          { cap: false },
        )
      c.paint(coral)
        .pose(s * 0.277, 0.288, 0.105, 0, 0, -s * 0.44)
        .loft(
          4,
          [
            [0, 0.087, 0.042],
            [0.227, 0.01, 0.01],
          ],
          { cap: false },
        )
      c.paint(topaz)
        .pose(s * 0.134, -0.368, 0.051, 0, 0, s * 0.32)
        .tube(0.069, 0.136, 5)
    }
    c.paint(aqua)
      .pose(0, 0.28, 0.18)
      .loft(
        5,
        [
          [-0.108, 0.008],
          [0.02, 0.087],
          [0.182, 0.014],
        ],
        { cap: false },
      )
    mark(0)
    // Each membranous wing fans between joint, scalloped tips and pale ribs.
    for (const s of [-1, 1]) {
      const root = new T.Vector3(s * 0.24, 0.067, -0.079)
      const joint = new T.Vector3(s * 0.693, 0.287, -0.078)
      const fan: Vec3Tuple[] = [
        [0.3, 0.16, -0.05],
        [0.61, 0.51, -0.08],
        [0.94, 0.533, -0.06],
        [1.326, 0.416, 0.047],
        [1.142, 0.149, 0.054],
        [1.08, -0.104, 0.12],
        [0.905, 0.011, 0.036],
        [0.826, 0.01, 0.019],
        [0.72, -0.227, 0.09],
        [0.54, -0.093, -0.012],
        [0.326, -0.284, -0.055],
      ]
      for (let j = 0; j < fan.length - 1; j++) {
        const a = new T.Vector3(...fan[j]!),
          b = new T.Vector3(...fan[j + 1]!)
        a.x *= s
        b.x *= s
        c.paint(j % 2 ? [0xb3e5ff, 0x738dd0] : [0xc9b7f4, 0x8263b5])
        c.triangle(joint, a, b)
      }
      c.triangle(root, joint, new T.Vector3(0.3 * s, 0.16, -0.05))
      c.triangle(root, joint, new T.Vector3(s * 0.326, -0.284, -0.055))
      mark(1)
      c.paint([0xd8f3fa, 0x9297d5])
      for (const i of [3, 5, 8]) {
        const v = fan[i]!
        c.triangle(
          joint,
          new T.Vector3(joint.x + s * 0.044, joint.y - 0.047, joint.z + 0.017),
          new T.Vector3(s * v[0], v[1], v[2] + 0.01),
        )
      }
      c.triangle(root, joint, new T.Vector3(joint.x, 0.425, -0.046))
      // A tiny four-point facet on each wing and a taper at the leading edge.
      const centre = new T.Vector3(0.828 * s, 0.337, -0.003)
      for (let j = 0; j < 4; j++) {
        const a = j * Math.PI * 0.5
        c.paint(j % 2 ? glint : topaz)
        c.triangle(
          centre,
          new T.Vector3(centre.x + 0.064 * Math.cos(a), centre.y + 0.092 * Math.sin(a), -0.023),
          new T.Vector3(centre.x + 0.018 * Math.cos(a + 0.79), centre.y + 0.023 * Math.sin(a + 0.79), -0.015),
        )
        c.triangle(
          centre,
          new T.Vector3(centre.x + 0.018 * Math.cos(a - 0.79), centre.y + 0.023 * Math.sin(a - 0.79), -0.015),
          new T.Vector3(centre.x + 0.064 * Math.cos(a), centre.y + 0.092 * Math.sin(a), -0.023),
        )
      }
      mark(2)
    }
  } else {
    c.paint([0x62c5d3, 0x4768a1])
      .pose(0, 0.156, -0.198, 0.61)
      .loft(
        6,
        [
          [-0.336, 0.269, 0.184],
          [0.04, 0.46, 0.294],
          [0.33, 0.293, 0.187],
          [0.537, 0.012, 0.014],
        ],
        { cap: false },
      )
    c.paint(topaz)
      .pose(0, 0.288, 0.231)
      .loft(
        5,
        [
          [-0.09, 0.01],
          [0, 0.104],
          [0.134, 0.009],
        ],
        { cap: false },
      )
    mark(0)
    for (const s of [-1, 1])
      for (let i = 0; i < 3; i++) {
        foot(c, s, i)
        mark((i + (s > 0 ? 1 : 0)) % 2 ? 3 : 4)
      }
  }
  const geo = c.geometry()
  geo.setAttribute('aPart', new T.Float32BufferAttribute(parts, 1))
  return geo
}
export function critters(kind: Species, count = 1, initialCount = count) {
  const geo = creature(kind)
  geo.setAttribute(
    'aMood',
    new T.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage),
  )
  geo.setAttribute(
    'aShield',
    new T.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(T.DynamicDrawUsage),
  )
  geo.setAttribute(
    'aSpecies',
    new T.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(T.DynamicDrawUsage),
  )
  const material = new T.ShaderMaterial({
    name: kind,
    uniforms: { uTime: clock, uBrush: { value: brushNoise() } },
    transparent: true,
    depthWrite: true,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader: `
      attribute float aPart, aSpecies;
      attribute vec3 pigment,shade,aMood;
      attribute vec2 aShield;
      varying vec3 vPaint;
      varying vec2 vUV;
      varying float vAlpha;
      uniform float uTime;
      void main(){
        vec3 p=position;
        vUV=p.xy*.38+p.zz*.12;
        float phase=uTime*8.4+aMood.z;
        if(aPart>.5&&aPart<2.5){
          float s=sign(p.x);
          float angle=sin(phase)*.51-.055;
          vec2 offset=vec2(abs(p.x)-.27,p.y);
          p.xy=vec2(s*(.27+offset.x*cos(angle)-offset.y*sin(angle)),offset.y*cos(angle)+offset.x*sin(angle));
          p.z+=.15*sin(phase-.9)*offset.x;
        }else if(aPart>2.5){
          float move=sin(phase)*sign(aPart-3.5)*smoothstep(.38,.72,abs(p.x));
          p.y+=move*.081;
          p.z+=move*.092;
        }
        vec3 n=normalize(mat3(modelViewMatrix*instanceMatrix)*normal);
        if(aPart>.5 && aPart<2.5 && n.z<0.)n=-n;
        float lit=dot(n,normalize(vec3(-.44,.81,.53)));
        vec3 color=mix(shade,pigment,.25+.41*smoothstep(-.25,.04,lit)+.34*smoothstep(.35,.52,lit));
        // V2 8-species + V3 Stage A Companion Star-Sprite (4) & Light-Shy Thief Critter (5) palettes.
        if(aSpecies>.5 && aSpecies<1.5){
          // Variant 1: Shadow Bat (velvet indigo) / Flare Spider (warm amber-coral)
          color=mix(color,aPart>2.5||aPart<.5?vec3(.42,.38,.76):vec3(.56,.44,.88),.32);
        }else if(aSpecies>=1.5 && aSpecies<2.5){
          // Variant 2: Echo Moth (moon-mint bioluminescence) / Prism Beetle (opalescent sky-violet)
          color=mix(color,vec3(.52,.91,.86),.42);
        }else if(aSpecies>=2.5 && aSpecies<3.5){
          // Variant 3: Rare Encounter! Golden Treasure Bat / Ore Carrier Spider (warm champagne gold & emerald)
          float glintWave=.5+.5*sin(uTime*6.4+position.y*8.+position.x*6.);
          color=mix(color,mix(vec3(.96,.79,.35),vec3(1.,.94,.66),glintWave),.68);
        }else if(aSpecies>=3.5 && aSpecies<4.5){
          // Variant 4: Companion Star-Sprite (warm honey-gold body + lantern-cream crown + soft aqua wings)
          float glow=.5+.5*sin(uTime*4.2+position.y*6.);
          vec3 bodyGold=mix(vec3(.98,.84,.48),vec3(1.,.96,.76),glow);
          vec3 wingMint=vec3(.78,.96,.95);
          color=mix(color,aPart>.5?wingMint:bodyGold,.74);
        }else if(aSpecies>=4.5){
          // Variant 5: Light-Shy Thief Critter (mischievous twilight plum-indigo with soft lavender rim)
          color=mix(color,vec3(.38,.28,.62),.58);
        }
        vAlpha=aPart==1.?.68:1.;
        float stripe=sin(phase*.33+abs(position.x)*7.+position.y*4.);
        color+=vec3(.049,.098,.102)*smoothstep(.48,.98,stripe)*step(.5,aPart);
        float rim=pow(max(0.,1.-abs(n.z)),2.6);
        color+=vec3(.113,.14,.145)*rim;
        if(aShield.y>.05){
          // Shadow Shield (+1): velvety amethyst-indigo aura; Flare Shell (-1): warm pale solar crust.
          vec3 shieldCol=aShield.x>0.?vec3(.48,.34,.88):vec3(1.,.84,.42);
          float pulse=.65+.35*sin(uTime*5.2+position.y*6.);
          color=mix(color,shieldCol,aShield.y*(.26+.48*rim)*pulse);
        }
        color=mix(color,vec3(1.,.809,.655),aMood.y*.23);
        vPaint=mix(color,vec3(1.,.995,.871),aMood.x*.94);
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec3 vPaint;
      varying float vAlpha;
      varying vec2 vUV;
      uniform sampler2D uBrush;
      void main(){
        float grain=texture2D(uBrush,vUV).r-.5;
        gl_FragColor=vec4(vPaint+.078*grain,vAlpha);
        ${output}
      }`,
  })
  const mesh = new T.InstancedMesh(geo, material, count)
  mesh.count = initialCount
  mesh.name = kind
  mesh.renderOrder = 3
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  return mesh
}

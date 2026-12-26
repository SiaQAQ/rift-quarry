import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Carving, type Paint } from './Carving'
import { HandcraftedCelRockShader, clock } from '../shaders/HandcraftedCelRockShader'
import type { HandSide, ToolTier, Vec3Tuple } from '../types/contracts'

const canvas: Paint = [0xe9cc98, 0xa27b59],
  suede: Paint = [0xc79061, 0x85563f]
const piping: Paint = [0x9f6744, 0x644443],
  leather: Paint = [0xb27346, 0x704237]
const oak: Paint = [0xbe8250, 0x785241],
  brass: Paint = [0xf1c77a, 0x9f6b3b]
const bronze: Paint = [0xc89653, 0x855638],
  glass: Paint = [0xc5f7ea, 0x54949f]
const toolCrystal: Paint = [0xfff1d0, 0x8498b2]
export const tier: ToolTier = 1

// Both the shader and the world-space hit test use the very same local tip.
export const HAMMER_TIP: Vec3Tuple = [0, 0.212, -0.123]
export const PALM_CENTER: Vec3Tuple = [-0.009, -0.007, 0.129]
export const CRADLE_SIZE = 0.135

const palmRotation = new T.Quaternion()
const liftAxis = new T.Vector3(1, 0, 0)
const spinAxis = new T.Vector3(0, 1, 0)
export function cradle(stone: T.Object3D, palm: T.Object3D, angle: number, amount = 1) {
  palm.getWorldQuaternion(palmRotation)
  stone.position.fromArray(PALM_CENTER)
  stone.position.z += 0.0025 * Math.sin(angle * 2.3)
  stone.position.applyMatrix4(palm.matrixWorld)
  stone.quaternion.copy(palmRotation)
  stone.rotateOnAxis(liftAxis, Math.PI * 0.5)
  stone.rotateOnAxis(spinAxis, angle)
  stone.scale.setScalar(CRADLE_SIZE * amount * palm.matrixWorld.getMaxScaleOnAxis())
}

function glovePose(pose: 'grip' | 'open' | 'point' | 'cradle') {
  const cradle = pose === 'cradle'
  const grip = pose === 'grip' || pose === 'point'
  const c = new Carving()
  // The dorsal shell, overlaid suede palm and bound canvas gauntlet.
  c.paint(canvas)
    .pose(grip ? 0.057 : 0.038, 0, 0, 0, 0, 1.42)
    .loft(9, [
      [-0.04, 0.042, 0.032],
      [-0.016, 0.053, 0.036],
      [0.022, 0.052, 0.034],
      [0.043, 0.044, 0.024, -0.002, -0.013, 0.55],
    ])
  c.paint(suede)
    .pose(grip ? 0.052 : 0.037, -0.004, 0.014, 0, 0, 1.39)
    .loft(8, [
      [-0.031, 0.036, 0.025],
      [-0.004, 0.046, 0.029],
      [0.032, 0.043, 0.024, 0, -0.004],
    ])
  const angle = 1.0,
    x = 0.094,
    y = -0.036
  c.pose(x, y, 0.007, 0, 0, angle)
    .paint(canvas)
    .loft(10, [
      [-0.036, 0.053, 0.044],
      [-0.03, 0.054, 0.045],
      [0.011, 0.043, 0.036, 0, 0, 0.4],
      [0.041, 0.044, 0.035],
    ])
    .paint(piping)
    .loft(
      10,
      [
        [-0.037, 0.0535, 0.0445],
        [-0.032, 0.055, 0.046],
      ],
      { cap: false },
    )
    .paint(leather)
    .loft(
      10,
      [
        [-0.005, 0.049, 0.042],
        [0.011, 0.047, 0.04],
      ],
      { cap: false },
    )
    .paint(brass)
    .pose(0.091, -0.033, 0.049, Math.PI / 2)
    .tube(0.0058, 0.005)
  for (let i = 0; i < 6; i++) {
    const along = (i - 2.5) * 0.009
    c.paint(piping)
      .pose(0.112 + along * 0.54, -0.048 + along * 0.84, 0.05 - 0.00079 * (i - 2.5) ** 2, 0, 0, 1)
      .bar(0.005, 0.0015, 0.0015)
  }
  for (let i = 0; i < 4; i++) {
    const r = 0.0129 - 0.00065 * i,
      mid = 0.036 - 0.0234 * i
    const open = pose === 'open' || (pose === 'point' && i === 0)
    const length = [0.076, 0.084, 0.079, 0.065][i]!
    const dy = (1.5 - i) * 0.005
    // Sections pivot around the handle, with a continuous cloth cap on every fingertip.
    c.pose(0, mid, 0, 0, 0, Math.PI / 2).paint(canvas)
    if (cradle) {
      // Cupped phalanges go around the underside, not straight through the cut.
      const rise = 0.007 * Math.abs(i - 1.42)
      c.pose(0, mid, 0, 0, -Math.PI / 2, Math.PI / 2).loft(7, [
        [-0.02, 0.018, r, -0.006, 0, 0.35],
        [0.012, 0.017, r, 0.001, -dy * 0.25, 0, -0.17],
        [0.034, 0.014, r * 0.97, 0.009 + rise, -dy * 0.36, 0, -0.37],
        [length * 0.76, 0.012, r * 0.94, 0.022 + rise, -dy * 0.43, 0.08, -0.78],
        [length * 0.869, 0.01, r * 0.87, 0.036 + rise, -dy * 0.32, 0, -1.12],
        [length * 0.89, 0.006, r * 0.58, 0.043 + rise, -dy * 0.21, 0, -1.31],
      ])
    } else if (open)
      c.loft(7, [
        [-0.019, r, 0.019, 0, -0.013, 0.45],
        [0.012, r, 0.014, dy * 0.4, -0.014],
        [0.04, r * 0.91, 0.012, dy, -0.011, 0.18],
        [length - 0.012, r * 0.87, 0.011, dy * 1.6, -0.005],
        [length - 0.004, r * 0.78, 0.009, dy * 1.7, -0.003],
        [length, r * 0.45, 0.006, dy * 1.76, -0.002],
      ])
    else {
      c.pose(0, mid, 0, 0, -Math.PI / 2, Math.PI / 2).loft(7, [
        [-0.018, 0.015, r, -0.017, 0, 0.5],
        [0.01, 0.013, r, -0.027, 0, 0.25, -0.12],
        [0.029, 0.013, r, -0.018, 0, 0.1, -0.84],
        [0.032, 0.013, r, 0.006, 0, 0, -1.72],
        [0.022, 0.012, r * 0.97, 0.023, 0, 0.14, -2.4],
        [0.009, 0.008, r * 0.74, 0.028, 0, 0.45, -3.04],
      ])
    }
  }
  c.paint(suede)
    .pose(
      cradle ? 0.046 : 0.039,
      cradle ? 0.024 : pose === 'open' ? 0.019 : 0.011,
      0.029,
      cradle ? 0.436 : 0,
      0,
      cradle ? 0.115 : pose === 'open' ? 0.18 : 1.04,
    )
    .loft(8, [
      [-0.02, 0.022, 0.011],
      [-0.002, 0.025, 0.018],
      [0.022, 0.018, 0.017, -0.004, 0.004],
      [0.039, 0.016, 0.014, -0.006, 0.005, 0.35],
    ])
  c.paint(canvas).loft(8, [
    [0.036, 0.016, 0.014, -0.006, 0.005, 0.2],
    [0.058, 0.014, 0.013, -0.012, 0.003],
    [pose === 'open' ? 0.078 : 0.066, 0.009, 0.009, -0.014, 0],
  ])
  return c.geometry()
}

export function glove(side: HandSide, cup = false) {
  const geo = glovePose('grip')
  geo.morphTargetsRelative = true
  for (const name of ['position', 'normal'] as const) {
    const base = geo.getAttribute(name)
    geo.morphAttributes[name] = (['open', 'point'] as const).map((pose) => {
      const a = glovePose(cup && pose === 'open' ? 'cradle' : pose).getAttribute(name) as T.BufferAttribute
      for (let i = 0; i < a.array.length; i++) a.array[i]! -= base.array[i]!
      return a
    })
  }
  const mesh = new T.Mesh(geo, HandcraftedCelRockShader())
  mesh.name = side + ' glove'
  if (side === 'left') mesh.scale.x = -1
  return mesh
}

export function hammer(level: ToolTier = 1) {
  const c = new Carving()
  c.paint(oak).loft(10, [
    [-0.133, 0.018],
    [-0.127, 0.022],
    [-0.11, 0.019],
    [-0.061, 0.014],
    [0.064, 0.014],
    [0.135, 0.015],
    [0.2, 0.021],
    [0.242, 0.016],
  ])
  c.paint(leather)
  for (let i = 0; i < 5; i++)
    c.pose(0, 0.122 + i * 0.012, 0, 0, 0, 0.13).tube(0.019 + i * 0.001, 0.011, 9, false)
  c.pose(0, 0.212, 0, 0, 0, Math.PI / 2)
    .paint(piping)
    .tube(0.048, 0.06, 10)
  c.paint([0x996145, 0x693f36]).tube(0.05, 0.037, 10, false)
  for (const side of [-1, 1]) {
    c.pose(side * 0.013, 0.212, 0, 0, side * 0.54, Math.PI / 2 + side * 0.45)
      .paint(leather)
      .tube(0.051, 0.016, 9, false)
  }
  c.pose(0, 0.212, 0.048, Math.PI / 2)
    .paint(brass)
    .tube(0.007, 0.009, 6)
  c.paint(leather).pose(0, -0.108, 0).tube(0.021, 0.012, 9, false)
  const head = new Carving()
    .pose(0, 0.212, 0, 0, 0, Math.PI / 2)
    .paint(toolCrystal)
    .loft(
      8,
      [
        [HAMMER_TIP[2], 0.003],
        [-0.084, 0.038],
        [-0.044, 0.045],
        [0.056, 0.045],
        [0.093, 0.037],
        [0.104, 0.026],
      ],
      { jitter: 0.21, grain: 0.16 },
    )
  // Rotate the baked assembly, including rivets and crossed leather, as a
  // whole. The narrower (+X) point now lies on -Z; the grip remains on Y.
  for (const z of [-1, 1])
    c.paint(bronze)
      .pose(z * 0.03, 0.212, 0, 0, 0, Math.PI / 2)
      .tube(0.049, 0.005, 10, false)
  c.paint(brass)
    .pose(0, 0.212, -0.048, -Math.PI / 2)
    .tube(0.007, 0.009, 6)
  const root = new T.Mesh(c.geometry().rotateY(Math.PI / 2), HandcraftedCelRockShader())
  const tip = new T.Mesh(
    head.geometry().rotateY(Math.PI / 2),
    HandcraftedCelRockShader('sunlit_canyon', false, 0.9),
  )
  tip.name = 'Forward crystal'
  root.material.uniforms.uFitting!.value = level - 1
  tip.material.uniforms.uCrystal!.value = level
  root.frustumCulled = tip.frustumCulled = false
  root.add(tip)
  root.name = 'Crystal hammer T' + level
  return root
}

export function grapple(preview = false, level: ToolTier = 1) {
  const c = new Carving()
  c.paint(oak).loft(10, [
    [-0.076, 0.023, 0.022, -0.011],
    [-0.05, 0.021, 0.022, -0.004],
    [0.035, 0.02],
    [0.064, 0.035],
    [0.118, 0.033],
  ])
  c.paint(brass).pose(-0.01, -0.07, 0, 0, 0, -0.1).tube(0.026, 0.014, 10)
  c.pose(-0.008, -0.049, 0.021, Math.PI / 2).tube(0.004, 0.006, 6)
  c.paint(bronze).pose(0, 0.067, 0.031, 0, 0, -0.08).bar(0.033, 0.06, 0.008)
  c.paint(brass)
    .pose(0, 0.045, 0.036, Math.PI / 2)
    .tube(0.008, 0.008, 8)
  c.paint(brass).pose(0, 0.058, 0).tube(0.038, 0.018, 12)
  c.pose(0, 0.118, 0).paint(bronze).tube(0.036, 0.024, 12)
  c.pose(0, 0.129, 0).paint(brass).tube(0.038, 0.009, 12)
  c.pose(0, 0.086, 0.034, Math.PI / 2)
    .paint(brass)
    .tube(0.026, 0.013, 10)
  c.pose(0, 0.086, 0.043, Math.PI / 2)
    .paint(bronze)
    .tube(0.02, 0.008, 10)
  c.pose(0, 0.086, 0.048, Math.PI / 2)
    .paint(glass)
    .loft(9, [
      [0, 0.016],
      [0.008, 0.01],
    ])
  for (const s of [-1, 1]) {
    c.pose(0.033 * s, 0.093, 0.01)
      .paint(brass)
      .bar(0.009, 0.089, 0.014)
    c.pose(0.037 * s, 0.144, 0.009, 0, 0, -0.41 * s)
      .paint(brass)
      .bar(0.008, 0.025, 0.013)
    c.pose(0.017 * s, 0.086, 0.004)
      .paint(glass)
      .bar(0.009, 0.051, 0.056)
    c.pose(0.021 * s, 0.086, 0.041, Math.PI / 2)
      .paint(brass)
      .tube(0.003, 0.004, 6)
  }
  const lens = new Carving()
    .pose(0, 0.131, 0)
    .paint(glass)
    .loft(10, [
      [0, 0.026],
      [0.011, 0.019],
      [0.017, 0.008],
    ])
  const root = new T.Mesh(c.geometry(), HandcraftedCelRockShader())
  root.name = 'Luminous tether T' + level
  root.material.uniforms.uFitting!.value = 1 - level
  const core = new T.Mesh(lens.geometry(), HandcraftedCelRockShader('sunlit_canyon', false, 0.82))
  core.material.uniforms.uCrystal!.value = -level
  root.add(core)
  const strips = Array.from({ length: preview ? 1 : 4 }, (_, i) => {
    const g = new T.PlaneGeometry(0.015, 0.24, 1, preview ? 48 : 20)
    const uv = g.getAttribute('uv')
    for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) + i * 2)
    return g
  })
  const ribbon = new T.Mesh(
    mergeGeometries(strips),
    new T.ShaderMaterial({
      name: 'Starlight tether',
      uniforms: {
        uTime: clock,
        uVortex: { value: 0 },
        uLinks: {
          value: [
            new T.Vector4(0, 0, 0, -1),
            new T.Vector4(0, 0, 0, 0),
            new T.Vector4(0, 0, 0, 0),
            new T.Vector4(0, 0, 0, 0),
          ],
        },
      },
      transparent: true,
      side: T.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      vertexShader: `
      uniform float uTime, uVortex;
      uniform vec4 uLinks[4];
      varying vec2 v;
      varying float power;
      varying float vLane;
      void main(){
        float lane=floor(uv.x*.5);
        vLane=lane;
        v=vec2(uv.x-lane*2.,uv.y);
        float t=uv.y, phase=t*9.-1.9*uTime;
        vec4 tip=uLinks[int(lane)];
        power=tip.w;
        if(power<0.){
          vec3 p=vec3(.039*sin(phase)*t+position.x,.141+t*${preview ? '0.138' : '0.095'},.028*cos(phase)*t);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }else if(power==0.){
          gl_Position=vec4(2.,2.,2.,1.);
        }else{
          vec3 start=(modelViewMatrix*vec4(0.,.146,0.,1.)).xyz;
          vec3 end=(viewMatrix*vec4(tip.xyz,1.)).xyz;
          vec2 dir=end.xy-start.xy;
          vec2 across=normalize(vec2(-dir.y,dir.x)+vec2(.0001));
          vec3 p=mix(start,end,t);
          float extent=min(2.0,distance(start,end));
          float arch=sin(t*3.141593)*extent;
          // Visible starlight vortex funnel: narrow at hand muzzle, flaring & twisting along beam!
          float funnel=t*(.065+.11*uVortex)*extent;
          float swirlAngle=t*11.5-uTime*10.5+lane*1.5708;
          float helix=(lane>.5)?(funnel*sin(swirlAngle)):(.036*sin(phase));
          p.y+=arch*(.045+.018*lane)+(lane>.5?funnel*cos(swirlAngle)*.55:0.);
          float widthScale=(lane<.5?1.25:.82)*(1.+.45*uVortex*t);
          p.xy+=across*(helix+.014*arch*cos(t*13.+uTime)+(v.x-.5)*(.024+.032*abs(p.z))*widthScale);
          gl_Position=projectionMatrix*vec4(p,1.);
        }
      }
    `,
      fragmentShader: `
      varying vec2 v;
      varying float power;
      varying float vLane;
      uniform float uTime, uVortex;
      void main(){
        float w=abs(v.x-.5)*2.;
        float glimmer=pow(.5+.5*cos(v.y*57.+uTime*14.),10.);
        float pullPulse=pow(.5+.5*cos(v.y*38.+uTime*22.),7.)*step(0.,power);
        float core=exp(-5.4*w*w);
        float glow=exp(-2.1*w*w);
        float thread=exp(-82.*pow(abs(w-.45-.15*sin(v.y*22.-uTime*5.2+vLane)),2.));
        vec3 baseCyan=mix(vec3(.24,.84,.88),vec3(.42,.95,1.),uVortex*.65);
        vec3 tint=mix(baseCyan,vec3(.98,1.,.94),.66*core+.32*glimmer+.38*pullPulse);
        float scatter=pow(max(0.,cos(v.y*101.+uTime*26.)),18.)*exp(-abs(v.x-.5-.27*sin(11.*v.y+uTime*3.5))*18.);
        tint+=.38*scatter;
        float fade=power<0.?1.-smoothstep(.42,1.,v.y):power;
        gl_FragColor=vec4(tint,fade*min(.98,.74*core+.38*glow+.46*thread+.34*glimmer+.52*pullPulse+.5*scatter));
      }
    `,
    }),
  )
  ribbon.frustumCulled = false
  root.add(ribbon)
  return root
}

export function hands(side: HandSide) {
  const root = new T.Group()
  const mitt = glove(side, side === 'left'),
    tool = side === 'right' ? hammer() : grapple()
  root.add(mitt, tool)
  root.traverse((o) => (o.renderOrder = 3))
  return { root, mitt, tool }
}

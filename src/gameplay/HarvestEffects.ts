import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GEM_IDS, type GemId } from '../types/contracts'
import { Gems } from '../assets/Gems'
import { clock, output } from '../shaders/HandcraftedCelRockShader'
import { pixels } from '../shaders/Atmosphere'
import { CHIP_COUNT, type ResonanceMining } from './ResonanceMining'
import { LOOT_CAPACITY } from './GrapplePulse'

const CAPACITY = CHIP_COUNT + LOOT_CAPACITY
const STARS = LOOT_CAPACITY * 3 + 48 + CHIP_COUNT

function rings() {
  // Six soft, hand-cut wave fronts, grouped as two overlapping strikes.
  const geometry = mergeGeometries(
    Array.from({ length: 6 }, (_, i) => {
      const g = new T.PlaneGeometry(2, 2)
      g.translate(0, 0, i)
      return g
    }),
  )
  const mat = new T.ShaderMaterial({
    name: 'Resonance wave',
    transparent: true,
    depthWrite: false,
    uniforms: {
      uStarts: { value: [new T.Vector4(), new T.Vector4()] },
      uEnds: { value: [new T.Vector4(), new T.Vector4()] },
      uTime: clock,
    },
    vertexShader: `
      uniform vec4 uStarts[2],uEnds[2];
      varying vec2 v;
      varying float strength,phase;
      void main(){
        int slot=int(position.z/3.);
        float echo=mod(position.z,3.);
        vec4 a=uStarts[slot],b=uEnds[slot];
        float t=clamp(a.w-echo*.21,0.,1.);
        float finish=b.w;
        strength=step(.0,a.w)*(1.-smoothstep(.34,1.,finish))*(1.-echo*.285)*smoothstep(0.,.09,t);
        phase=echo*.56;
        v=position.xy;
        vec4 p=viewMatrix*vec4(mix(a.xyz,b.xyz,t),1.);
        float r=.054+min(.37,.080*abs(p.z))*t;
        r*=1.+finish*.86-echo*.095;
        p.xy+=position.xy*r;
        p.z+=min(.13,abs(p.z)*.06);
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 v;
      varying float strength,phase;
      void main(){
        float a=atan(v.y,v.x+.00001);
        float r=length(v);
        float lobe=sin(10.*a+phase+uTime*4.);
        float d=r-.704-lobe*.016-.009*cos(a*7.+phase);
        float edge=exp(-abs(d)*61.)+.46*exp(-abs(d-.113-.025*lobe)*94.);
        float mist=exp(-abs(d)*12.);
        float flecks=pow(.5+.5*cos(a*24.+phase),34.)*exp(-abs(r-.82)*18.);
        float glow=edge+.38*mist+.83*flecks;
        vec3 hue=mix(vec3(.94,.65,.23),vec3(1.,.972,.79),smoothstep(.05,.94,glow));
        gl_FragColor=vec4(hue,min(1.,glow*1.25)*strength);
        ${output}
      }
    `,
  })
  return new T.Mesh(geometry, mat)
}
function jewels() {
  const g = new Gems().single('prism_quartz', 0, -0.5).build()
  g.material.transparent = true
  g.material.name = 'Room treasures'
  g.geometry.setAttribute(
    'aLoot',
    new T.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(T.DynamicDrawUsage),
  )
  const mesh = new T.InstancedMesh(g.geometry, g.material, CAPACITY)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  return mesh
}
function sparkleBatch() {
  const geo = new T.BufferGeometry()
  geo.setAttribute(
    'position',
    new T.BufferAttribute(new Float32Array(STARS * 3), 3).setUsage(T.DynamicDrawUsage),
  )
  geo.setAttribute('shine', new T.BufferAttribute(new Float32Array(STARS), 1).setUsage(T.DynamicDrawUsage))
  return new T.Points(
    geo,
    new T.ShaderMaterial({
      name: 'Collection sparkles',
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { uPixels: pixels },
      vertexShader: `
      attribute float shine;
      uniform float uPixels;
      varying float vLight;
      void main(){
        vLight=shine;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=clamp((.015+.022*shine)*uPixels/gl_Position.w,4.,51.);
      }`,
      fragmentShader: `
      varying float vLight;
      void main(){
        vec2 q=abs(gl_PointCoord-.5);
        float star=exp(-6.*length(q)-48.*min(q.x,q.y));
        gl_FragColor=vec4(1.,.96,.79,min(1.,(star*2.+exp(-10.*length(q)))*vLight));
      }`,
    }),
  )
}

// None of these objects belongs to the stencilled cave subtree. Their transforms
// and vertex buffers are reused even at the crest of a three-strand pull.
export class HarvestEffects {
  readonly root = new T.Group()
  readonly pool = jewels()
  readonly sparkle = sparkleBatch()
  readonly wave = rings()
  readonly inspection = GEM_IDS.map((id) => new Gems().single(id, 0, -0.5).sparkles(0, -0.5, 0, 1).build())
  private pivot = new T.Object3D()
  private pointCount = 0
  private count = 0
  private burst = Array.from({ length: 3 }, () => ({ p: new T.Vector3(), age: 1 }))
  private next = 0
  private angle = 0
  private startPose = new T.Quaternion()
  private wrist = new T.Quaternion()
  private viewSize = 0
  private shown = -1
  get inspecting() {
    return this.shown >= 0
  }
  constructor() {
    this.root.add(this.pool, this.sparkle, this.wave, ...this.inspection)
    this.root.traverse((o) => {
      o.renderOrder = 3
      o.frustumCulled = false
    })
    for (const obj of this.root.children) obj.visible = false
  }
  collect(point: T.Vector3) {
    const b = this.burst[this.next++ % 3]!
    b.p.copy(point)
    b.age = 0
  }
  private star(x: number, y: number, z: number, weight: number) {
    const attrs = this.sparkle.geometry.attributes
    attrs.position!.setXYZ(this.pointCount, x, y, z)
    attrs.shine!.setX(this.pointCount++, weight)
  }
  private instance(
    p: T.Vector3,
    angle: number,
    h: number,
    id: GemId,
    highlight: number,
    alpha: number,
    chip: boolean,
  ) {
    const obj = this.pivot
    obj.position.copy(p)
    obj.rotation.set(
      chip ? angle * 0.72 : 0.24 * Math.sin(angle),
      angle,
      (chip ? 0.8 : 0.25) * Math.sin(2 * angle),
    )
    obj.scale.setScalar(Math.max(0.00001, h))
    obj.updateMatrix()
    this.pool.setMatrixAt(this.count, obj.matrix)
    this.pool.geometry.attributes.aLoot!.setXYZ(this.count++, GEM_IDS.indexOf(id), highlight, alpha)
  }
  inspect(dt: number, id: GemId | null, held: boolean, palm: T.Object3D, drag?: number) {
    const target = id && held ? 1 : 0
    this.viewSize = T.MathUtils.damp(this.viewSize, target, 16, dt)
    this.angle += dt * 0.74 + (drag ?? 0)
    const index = this.viewSize > 0.012 && id ? GEM_IDS.indexOf(id) : -1
    if (index !== this.shown) {
      if (this.shown >= 0) this.inspection[this.shown]!.visible = false
      this.shown = index
      if (index >= 0) {
        this.inspection[index]!.visible = true
        palm.getWorldQuaternion(this.startPose).invert()
      }
    }
    if (index < 0) return
    const gem = this.inspection[index]!
    gem.position.set(0.007, 0.115, 0.049).applyMatrix4(palm.matrixWorld)
    gem.position.y += 0.031 + 0.009 * Math.sin(this.angle * 3)
    gem.rotation.set(0.15 * Math.cos(this.angle), this.angle, 0.1 * Math.sin(this.angle))
    // XR carries the actual change of wrist orientation from the moment of
    // pickup. Desktop viewing uses mouse drag instead of the animated wrist.
    if (drag === undefined)
      gem.quaternion.premultiply(palm.getWorldQuaternion(this.wrist).multiply(this.startPose))
    gem.scale.setScalar(0.156 * this.viewSize)
  }
  clear() {
    for (let i = 0; i < this.burst.length; i++) this.burst[i]!.age = 1
    for (let i = 0; i < this.inspection.length; i++) this.inspection[i]!.visible = false
    this.shown = -1
    this.viewSize = 0
  }
  update(dt: number, time: number, mine: ResonanceMining) {
    this.count = this.pointCount = 0
    const loot = mine.grapple.loot
    for (let i = 0; i < loot.length; i++) {
      const g = loot[i]!
      if (!g.active) continue
      const h =
        g.size *
        T.MathUtils.smoothstep(g.age, 0, 0.19) *
        (1 + 0.18 * g.highlight) *
        (1 - 0.68 * T.MathUtils.smoothstep(g.pull, 0.25, 0.52))
      this.instance(g.position, g.phase + time * 1.36, h, g.gemId, g.highlight, 1, false)
      for (let k = 0; k < 3; k++) {
        const a = g.phase + 2.094 * k + time * 1.6
        this.star(
          g.position.x + 0.29 * h * Math.cos(a),
          g.position.y + h * 0.45 * Math.sin(a),
          g.position.z + h * 0.18,
          0.16 + 0.83 * Math.pow(0.5 + 0.5 * Math.sin(time * 5 + i * 1.59 + k * 2), 3),
        )
      }
    }
    for (let i = 0; i < mine.chips.length; i++) {
      const c = mine.chips[i]!
      if (c.life > 0) {
        const h = (0.058 + 0.017 * (i % 3)) * Math.min(1, c.life * 3)
        this.instance(c.position, i + time * 8, h, c.id, 0.24, Math.min(1, c.life * 2), true)
        this.star(c.position.x + 0.19 * h, c.position.y + 0.31 * h, c.position.z + 0.18 * h, 0.87 * c.life)
      }
    }
    for (let i = 0; i < this.burst.length; i++) {
      const b = this.burst[i]!
      if (b.age >= 1) continue
      b.age += dt * 2.35
      for (let k = 0; k < 16; k++) {
        const a = k * 2.4 + i,
          r = (0.065 + 0.019 * (k % 5)) * Math.sqrt(b.age)
        this.star(
          b.p.x + Math.cos(a) * r,
          b.p.y + Math.sin(a) * r + b.age * 0.063,
          b.p.z - 0.041 * Math.sin(a * 3),
          Math.max(0, 1 - b.age),
        )
      }
    }
    this.pool.count = this.count
    this.pool.visible = !!this.count
    if (this.count) {
      this.pool.instanceMatrix.needsUpdate = true
      this.pool.geometry.attributes.aLoot!.needsUpdate = true
    }
    this.sparkle.visible = !!this.pointCount
    if (this.pointCount) {
      this.sparkle.geometry.setDrawRange(0, this.pointCount)
      this.sparkle.geometry.attributes.position!.needsUpdate = true
      this.sparkle.geometry.attributes.shine!.needsUpdate = true
    }
    this.wave.visible = false
    const u = this.wave.material.uniforms
    for (let i = 0; i < mine.waves.length; i++) {
      const w = mine.waves[i]!
      if (w.index >= 0) this.wave.visible = true
      u.uStarts!.value[i].set(
        w.start.x,
        w.start.y,
        w.start.z,
        w.index < 0 ? -1 : w.age / Math.max(0.0001, w.duration),
      )
      u.uEnds!.value[i].set(w.end.x, w.end.y, w.end.z, Math.max(0, (w.age - w.duration) / 0.36))
    }
  }
}

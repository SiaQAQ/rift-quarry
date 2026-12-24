import * as T from 'three'
import { GEM_IDS, KEYSTONE_GEM_IDS, type AdventureSaveV1, type BiomeId } from '../types/contracts'
import { Gems } from './Gems'
import { clock, output } from '../shaders/HandcraftedCelRockShader'

const slots = [
  [-0.57, 0.245],
  [0, 0.535],
  [0.57, 0.245],
] as const
const badgeZ = 0.937,
  badgeY = 0.144,
  badgeWidth = 1.09,
  badgeHeight = 0.237
const up = new T.Vector3(0, 1, 0)

// The terraced island, compass, sockets and enamel badge are all in a single
// transparent batch. The three key stones share a second faceted draw.
function relief() {
  const pos: number[] = [],
    uv: number[] = [],
    layers: number[] = []
  function vertex(v: T.Vector3, u: number, t: number, layer: number) {
    pos.push(v.x, v.y, v.z)
    uv.push(u, t)
    layers.push(layer)
  }
  function quad(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, layer: number) {
    vertex(a, 0, 0, layer)
    vertex(b, 1, 0, layer)
    vertex(c, 1, 1, layer)
    vertex(a, 0, 0, layer)
    vertex(c, 1, 1, layer)
    vertex(d, 0, 1, layer)
  }
  const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
  function disk(x: number, y: number, z: number, r: number, part: number) {
    quad(v(x - r, y, z + r), v(x + r, y, z + r), v(x + r, y, z - r), v(x - r, y, z - r), part)
  }
  function plaque(x: number, y: number, z: number, w: number, h: number, part: number) {
    quad(v(x - w / 2, y, z), v(x + w / 2, y, z), v(x + w / 2, y + h, z), v(x - w / 2, y + h, z), part)
  }
  const edge = (i: number, y: number) =>
    v(0.968 * Math.sin((i * Math.PI) / 32), y, 0.968 * Math.cos((i * Math.PI) / 32))
  for (let i = 0; i < 64; i++) quad(edge(i, 0.002), edge(i + 1, 0.002), edge(i + 1, 0.077), edge(i, 0.077), 0)
  disk(0, 0.077, 0, 1.08, 1)
  const summit = (x: number, z: number, cx: number, cz: number, h: number, s: number) =>
    Math.max(0, h - s * Math.hypot(x - cx, z - cz))
  function ridge(i: number, j: number) {
    const a = (2 * Math.PI * i) / 40
    const r = (j / 10) * (0.822 + 0.032 * Math.cos(5 * a) + 0.027 * Math.sin(13 * a))
    const x = r * Math.sin(a),
      z = r * Math.cos(a) * 0.7 - 0.13
    const peak = Math.max(
      summit(x, z, -0.11, -0.23, 0.69, 1.05),
      summit(x, z, 0.319, -0.33, 0.483, 1.39),
      summit(x, z, -0.463, -0.16, 0.378, 1.32),
      summit(x, z, 0.15, -0.045, 0.321, 1.03),
    )
    const crags =
      0.026 * Math.sin(x * 27 + z * 13) + 0.03 * Math.sin(z * 36 - x * 14) + 0.013 * Math.cos(z * 47 + x * 25)
    const y = 0.111 + Math.max(0, 0.06 + peak + crags) * (1 - T.MathUtils.smoothstep(r, 0.57, 0.852))
    return v(x, y, z)
  }
  for (let j = 9; j >= 0; j--)
    for (let i = 0; i < 40; i++) {
      const a = ridge(i, j + 1),
        b = ridge(i + 1, j + 1),
        c = ridge(i + 1, j),
        d = ridge(i, j)
      if (!j) {
        vertex(a, 0, 0, 2)
        vertex(b, 0, 0, 2)
        vertex(c, 0, 0, 2)
      } else quad(a, b, c, d, 2)
    }
  for (let i = 0; i < 3; i++) {
    const [x, z] = slots[i]!
    disk(x, 0.19, z, 0.237, 3 + i)
    plaque(x, 0.19, z, 0.39, 0.69, 6 + i)
  }
  for (let i = 0; i < 36; i++) {
    const a = i * 2.399
    const r = 0.39 + 0.46 * (0.5 + 0.5 * Math.sin(i * 3.13 + 0.2))
    const size = 0.037 + 0.043 * (i % 3) * 0.52
    plaque(Math.sin(a) * r, 0.2 + 0.33 * (1 + Math.cos(i * 13.4)), Math.cos(a) * r, size, size, 10 + i)
  }
  plaque(0, badgeY - badgeHeight / 2, badgeZ, badgeWidth, badgeHeight, 9)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('aLayer', new T.Float32BufferAttribute(layers, 1))
  g.computeVertexNormals()
  return g
}

function chartMaterial(map: T.Texture) {
  return new T.ShaderMaterial({
    name: 'Tidal contour map',
    side: T.DoubleSide,
    forceSinglePass: true,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: clock,
      uSlots: { value: new T.Vector3() },
      uBadge: { value: map },
      uHover: { value: 0 },
    },
    vertexShader: `
    attribute float aLayer;
    uniform float uTime;
    varying float layer;
    varying vec2 v;
    varying vec3 p,n;
    void main(){
      p=position;
      n=normal;
      v=uv;
      layer=aLayer;
      if(layer>9.5)p.y+=.049*sin(uTime*1.35+layer*7.);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,
    fragmentShader: `
    uniform sampler2D uBadge;
    uniform vec3 uSlots;
    uniform float uHover,uTime;
    varying vec2 v;
    varying vec3 p,n;
    varying float layer;
    const vec3 cream=vec3(1.,.907,.655),gold=vec3(.864,.616,.298);
    const vec3 lake=vec3(.09,.265,.318),mint=vec3(.58,.959,.919);
    float line(float d,float w){return 1.-smoothstep(w,w+max(fwidth(d),.00045),abs(d));}
    float ring(float r,float k,float w){return line(r-k,w);}
    void main(){
      vec2 q=2.*v-1.;
      float r=length(q);
      float a=atan(q.y,q.x+.00001);
      vec3 col=lake;float alpha=1.;
      if(layer<.5){
        float band=step(.73,v.y)+step(v.y,.18);
        col=mix(vec3(.122,.221,.24),mix(gold,cream,.46+.35*sin(p.x*7.)),band);
        col+=.19*ring(v.y,.38,.013);
      }else if(layer<1.5){
        r*=1.08;
        float ridge=ring(r,.941,.010)+ring(r,.803,.004)+ring(r,.756,.002);
        float mark=step(.832,r)*step(r,.896)*line(sin(a*48.),.067);
        float compass=step(.777,r)*step(r,.911)*step(abs(sin(a*4.)),.107*(1.-abs(r-.847)/.074));
        float sweep=pow(max(0.,cos(a-uTime*.4)),9.);
        float foam=exp(-abs(r-.975)*58.);
        float flow=line(sin(29.*r+2.*sin(a*4.)-uTime*.23),.048);
        col=mix(lake,vec3(.15,.55,.586),.23+.46*(1.-r)+.26*flow);
        col=mix(col,mix(gold,cream,.73),min(1.,ridge+mark+compass));
        col+=foam*cream*.72+sweep*.14*mint;
        alpha=.925*(1.-smoothstep(.963,.97,r))+foam*.82;
      }else if(layer<2.5){
        float height=p.y;
        float water=height*17. - uTime*.052;
        float contour=line(fract(water)-.5,.024);
        float side=.5+.5*dot(normalize(n),normalize(vec3(-.6,.81,.48)));
        col=mix(vec3(.13,.497,.518),vec3(.72,.925,.824),clamp(height*1.02,0.,1.));
        col*=.66+.48*side;
        col=mix(col,mint,contour*.89);
        col=mix(col,cream,smoothstep(.625,.84,height)*.77);
        alpha=.60+.11*side+.19*contour;
      }else if(layer<8.5){
        int i=int(mod(floor(layer+.5),3.));
        float lit=uSlots[i];
        vec3 hue=i==0?vec3(.816,.615,1.):i==1?mint:vec3(.55,.764,1.);
        if(layer<5.5){
          float arc=ring(r,.716,.03)+ring(r,.89,.013)*smoothstep(-.4,.15,cos(a*3.+uTime*.42));
          float pool=exp(-r*r*5.);
          col=mix(lake,mix(hue,cream,lit*.57),clamp(pool+arc,0.,1.));
          alpha=.84*(1.-smoothstep(.68,.77,r))+.78*arc;
        }else{
          float beam=exp(-q.x*q.x*4.)*(1.-v.y)*smoothstep(0.,.07,v.y);
          col=mix(hue,vec3(.918,1.,1.),.29);
          alpha=beam*(.62+lit*.23);
          float t=abs(q.x)*.91+abs((q.y-.08)*1.57);
          float outline=line(t-.68,.017);
          float halfArrow=abs(q.x)*.78+(i==1?-1.:1.)*(q.y-.08)*1.5;
          float arrow=line(halfArrow,.025)*(1.-smoothstep(.207,.23,abs(q.x)));
          float ink=(1.-lit)*(outline+.87*arrow);
          col=mix(col,cream,clamp(ink+.3,0.,1.));
          alpha+=ink+(1.-lit)*.44*(1.-smoothstep(.635,.685,t));
        }
      }else if(layer<9.5){
        vec4 paint=texture2D(uBadge,v);
        col=paint.rgb+uHover*.095;
        alpha=paint.a;
      }else{
        float sparkle=exp(-3.2*r-13.*min(abs(q.x),abs(q.y)));
        col=cream;
        alpha=sparkle*(.9+.73*cos(uTime*2.+layer*21.));
      }
      if(alpha<.005)discard;
      gl_FragColor=vec4(clamp(col,.05,1.),min(alpha,1.));
      ${output}
    }`,
  })
}

export class DeskBeacon {
  readonly root = new T.Group()
  private stones = new Gems()
  private canvas =
    typeof document !== 'undefined' && document.createElement ? document.createElement('canvas') : null
  private map = this.canvas ? new T.CanvasTexture(this.canvas) : new T.Texture()
  readonly chart = new T.Mesh(relief(), chartMaterial(this.map))
  private inverse = new T.Matrix4()
  private cursor = new T.Ray()
  private point = new T.Vector3()
  private plane = new T.Plane(new T.Vector3(0, 0, 1), -badgeZ)
  private x = new T.Vector3()
  private z = new T.Vector3()
  private total = -1
  private mode: BiomeId = 'sunlit_canyon'
  private completed = false
  constructor() {
    if (this.canvas) {
      this.canvas.width = 512
      this.canvas.height = 112
    }
    // Nodes 0..2: the three main chapter Keystones in their compass sockets.
    for (let i = 0; i < 3; i++) {
      const [x, z] = slots[i]!
      this.stones.node(i, [x, 0.525, z]).single(KEYSTONE_GEM_IDS[i]!, x, 0.298, z, 0.443, 0, 0.33)
      this.stones.state[i]!.z = 0
    }
    // Nodes 3..5: revealed upon Minecart completion to form the Permanent 6-Gem Exhibition!
    this.stones.node(3, [-0.46, 0.56, -0.34]).single('prism_quartz', -0.46, 0.38, -0.34, 0.37, 0.08, 0.2)
    this.stones.node(4, [0.46, 0.56, -0.34]).single('honey_citrine', 0.46, 0.38, -0.34, 0.37, -0.08, -0.2)
    this.stones.node(5, [0, 0.98, -0.05]).single('heart_moonstone', 0, 0.72, -0.05, 0.54, 0, 0.4)
    for (let i = 3; i < 6; i++) this.stones.state[i]!.z = 0
    const keys = this.stones.build()
    keys.material.defines = { BEACON: 1 }
    keys.material.transparent = true
    this.root.add(this.chart, keys)
    this.root.name = 'Atlas • A-06'
    this.root.traverse((o) => (o.renderOrder = 3))
    this.paint(0, 'sunlit_canyon', false)
  }
  align(viewer: T.Vector3, normal: T.Vector3 = up) {
    this.z.subVectors(viewer, this.root.position)
    this.x.crossVectors(normal, this.z)
    if (this.x.lengthSq() < 0.0001) this.x.set(1, 0, 0)
    this.x.normalize()
    this.z.crossVectors(this.x, normal).normalize()
    this.root.quaternion.setFromRotationMatrix(this.inverse.makeBasis(this.x, normal, this.z))
  }
  hitsBadge(ray: T.Ray) {
    if (!this.root.visible) return false
    this.root.updateWorldMatrix(true, false)
    this.inverse.copy(this.root.matrixWorld).invert()
    this.cursor.copy(ray).applyMatrix4(this.inverse)
    return (
      !!this.cursor.intersectPlane(this.plane, this.point) &&
      Math.abs(this.point.x) < badgeWidth * 0.58 &&
      Math.abs(this.point.y - badgeY) < badgeHeight * 0.78
    )
  }
  highlight(on: boolean) {
    this.chart.material.uniforms.uHover!.value = on ? 1 : 0
  }
  sync(save: AdventureSaveV1, mode: BiomeId) {
    const sockets = this.chart.material.uniforms.uSlots!.value as T.Vector3
    for (let i = 0; i < 3; i++) {
      const lit = save.keystonesUnlocked.includes(KEYSTONE_GEM_IDS[i]!) ? 1 : 0
      sockets.setComponent(i, lit)
      this.stones.state[i]!.z = lit
    }
    const exhibition = save.minecartCompleted ? 1 : 0
    for (let i = 3; i < 6; i++) this.stones.state[i]!.z = exhibition
    let count = 0
    for (let i = 0; i < GEM_IDS.length; i++) count += save.gemCounts[GEM_IDS[i]!]!
    if (count !== this.total || mode !== this.mode || save.minecartCompleted !== this.completed)
      this.paint(count, mode, save.minecartCompleted)
  }
  private paint(count: number, mode: BiomeId, completed: boolean) {
    this.total = count
    this.mode = mode
    this.completed = completed
    const ctx = this.canvas?.getContext('2d')
    if (!ctx) return
    const day = mode === 'sunlit_canyon'
    ctx.clearRect(0, 0, 512, 112)
    ctx.fillStyle = completed ? '#1d3c4a' : day ? '#18444b' : '#233950'
    ctx.strokeStyle = completed ? '#ffe194' : '#edcd91'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.roundRect(5, 5, 502, 102, 47)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = day ? '#ffd18a' : '#b8e3f1'
    ctx.beginPath()
    ctx.arc(57, 56, 15, 0, Math.PI * 2)
    ctx.fill()
    if (day) {
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        ctx.beginPath()
        ctx.moveTo(57 + Math.cos(a) * 20, 56 + Math.sin(a) * 20)
        ctx.lineTo(57 + Math.cos(a) * 28, 56 + Math.sin(a) * 28)
        ctx.stroke()
      }
    } else {
      ctx.fillStyle = '#233950'
      ctx.beginPath()
      ctx.arc(65, 49, 14, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.font = 'bold 38px "Microsoft YaHei UI", sans-serif'
    ctx.fillStyle = '#fff3d1'
    ctx.textBaseline = 'middle'
    ctx.fillText(completed ? '典藏展台' : day ? '晨曦探索' : '幽蓝矿道', 98, 59)
    ctx.font = '38px "Segoe UI Symbol", sans-serif'
    ctx.fillText(completed ? '✦' : '⇄', 276, 56)
    ctx.fillStyle = '#aecfc8'
    ctx.fillRect(337, 33, 2, 46)
    ctx.fillStyle = '#99e7de'
    ctx.beginPath()
    ctx.moveTo(363, 55)
    ctx.lineTo(377, 37)
    ctx.lineTo(391, 55)
    ctx.lineTo(377, 74)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#fff4cc'
    ctx.font = 'bold 41px Consolas, monospace'
    ctx.fillText(count > 999 ? '999+' : String(count).padStart(2, '0'), 401, 59, 82)
    this.map.needsUpdate = true
  }
}

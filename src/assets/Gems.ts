import * as T from 'three'
import { GEM_IDS, type GemId, type Vec3Tuple } from '../types/contracts'
import { HeroCrystalShader, nodeTransform, nodeStates, nodePhases, nodeBuried } from '../shaders/HeroCrystalShader'
import { clock, randomSource } from '../shaders/HandcraftedCelRockShader'

type Cut = [height: number, width: number, twist: number]

export class Gems {
  readonly state = nodeStates()
  readonly phase = nodePhases()
  readonly buried = nodeBuried()
  private index = 0
  private center: Vec3Tuple = [0, 0, 0]
  private indices: number[] = []
  private centers: number[] = []
  private flareIndices: number[] = []
  private flareCenters: number[] = []
  node(index: number, center: Vec3Tuple) {
    this.index = index
    this.center = center
    return this
  }
  private positions: number[] = []
  private cores: number[] = []
  private axes: number[] = []
  private edges: number[] = []
  private kinds: number[] = []
  private glints: number[] = []
  private rand = randomSource(954)
  // Stone pivot is the root of the crystal. Flattened pavilion and a hand-cut crown.
  single(id: GemId, x = 0, y = 0, z = 0, h = 1, lean = 0, spin = 0, tilt = 0, slim = false) {
    const kind = GEM_IDS.indexOf(id)
    const jewel = !slim && kind >= 4
    const n = jewel ? 9 : 6,
      width = h * (jewel ? 0.386 : slim ? 0.19 : 0.25)
    const cuts: Cut[] = jewel
      ? [
          [0, 0.054, 0],
          [0.17, 0.71, 0.37],
          [0.49, 1, 0],
          [0.81, 0.81, 0.39],
          [1, 0.08, 0.1],
        ]
      : [
          [0, 0.21, 0.1],
          [0.18, 0.85, 0],
          [0.72, 1, 0.045],
          [0.83, 0.8, 0.19],
          [1, 0.04, 0.28],
        ]
    const rot = new T.Euler(tilt, spin, lean, 'ZXY')
    const axis = new T.Vector3(0, 1, 0).applyEuler(rot)
    const pivot = new T.Vector3(x, y, z)
    const rings = cuts.map(([v, w, t], r) =>
      Array.from({ length: n }, (_, i) => {
        const a = (i * Math.PI * 2) / n + t
        const k = w * (1 + 0.085 * (this.rand() - 0.5))
        const q = r === 0 || r === cuts.length - 1 ? 0 : (this.rand() - 0.5) * (jewel ? 0.071 : 0.123)
        return new T.Vector3(k * Math.cos(a) + (v === 1 ? 0.11 : 0), 2 * (v + q) - 1, k * Math.sin(a))
      }),
    )
    const tri = (a: T.Vector3, b: T.Vector3, c: T.Vector3) => {
      for (const p of [a, b, c]) {
        const v = new T.Vector3(p.x * width, ((p.y + 1) * h) / 2, p.z * width).applyEuler(rot).add(pivot)
        this.positions.push(v.x, v.y, v.z)
        const q = p.clone().applyEuler(rot)
        this.cores.push(q.x, q.y, q.z)
        this.axes.push(axis.x, axis.y, axis.z)
        this.kinds.push(kind)
        this.indices.push(this.index)
        this.centers.push(...this.center)
      }
      this.edges.push(1, 0, 0, 0, 1, 0, 0, 0, 1)
    }
    for (let i = 1; i < rings.length; i++)
      for (let j = 0; j < n; j++) {
        const lo = rings[i - 1]!,
          hi = rings[i]!,
          k = (j + 1) % n
        tri(lo[j]!, hi[j]!, hi[k]!)
        tri(lo[j]!, hi[k]!, lo[k]!)
      }
    for (let j = 2; j < n; j++) {
      const base = rings[0]!,
        tip = rings.at(-1)!
      tri(base[0]!, base[j - 1]!, base[j]!)
      tri(tip[0]!, tip[j]!, tip[j - 1]!)
    }
    return this
  }
  cluster(id: GemId, x = 0, y = 0, z = 0, h = 1, lean = 0) {
    this.single(id, x, y, z, h, lean, 0.23, -0.08, true)
    for (const s of [-1, 1]) {
      this.single(
        id,
        x + s * h * 0.054,
        y,
        z + 0.046 * h,
        h * (s === 1 ? 0.61 : 0.69),
        lean - s * 0.52,
        s * 0.42,
        0.14,
        true,
      )
      this.single(
        id,
        x + s * h * 0.024,
        y - 0.01 * h,
        z + 0.085 * h,
        h * (s === 1 ? 0.46 : 0.34),
        lean - s * 0.29,
        0.78,
        0.62,
        true,
      )
    }
    return this.sparkles(x, y, z, h, lean)
  }
  sparkles(x: number, y: number, z: number, h: number, lean = 0) {
    for (let i = 0; i < 3; i++) {
      this.flareIndices.push(this.index)
      this.flareCenters.push(...this.center)
    }
    for (const [u, v, w] of [
      [-0.24, 0.68, 0.28],
      [0.19, 0.31, 0.36],
      [0.09, 0.88, 0.19],
    ] as const) {
      this.glints.push(
        x + h * (u * Math.cos(lean) - v * Math.sin(lean)),
        y + h * (v * Math.cos(lean) + u * Math.sin(lean)),
        z + h * w,
      )
    }
    return this
  }
  build() {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('core', new T.Float32BufferAttribute(this.cores, 3))
    geo.setAttribute('axis', new T.Float32BufferAttribute(this.axes, 3))
    geo.setAttribute('edge', new T.Float32BufferAttribute(this.edges, 3))
    geo.setAttribute('kind', new T.Float32BufferAttribute(this.kinds, 1))
    geo.setAttribute('aNodeIndex', new T.Float32BufferAttribute(this.indices, 1))
    geo.setAttribute('aNodeCenter', new T.Float32BufferAttribute(this.centers, 3))
    geo.computeVertexNormals()
    const root = new T.Mesh(geo, HeroCrystalShader(this.state, this.phase, this.buried))
    if (this.glints.length) {
      const dots = new T.BufferGeometry()
      dots.setAttribute('position', new T.Float32BufferAttribute(this.glints, 3))
      dots.setAttribute('aNodeIndex', new T.Float32BufferAttribute(this.flareIndices, 1))
      dots.setAttribute('aNodeCenter', new T.Float32BufferAttribute(this.flareCenters, 3))
      root.add(
        new T.Points(
          dots,
          new T.ShaderMaterial({
            name: 'Crystal flares',
            uniforms: {
              uTime: clock,
              uNodeState: { value: this.state },
              uNodePhase: { value: this.phase },
              uNodeBuried: { value: this.buried },
            },
            transparent: true,
            blending: T.AdditiveBlending,
            depthWrite: false,
            vertexShader: `
          ${nodeTransform}
          varying float pulse;
          varying vec3 vTint;
          void main(){
            vec4 state=uNodeState[int(aNodeIndex)];
            vec4 ph=uNodePhase[int(aNodeIndex)];
            vec4 bur=uNodeBuried[int(aNodeIndex)];
            float isLive=mix(.15,1.,ph.y)*mix(1.,.12+bur.y*.95,bur.x);
            pulse=pow(.5+.5*sin(uTime*2.8+float(gl_VertexID)*4.3),3.)*state.z*isLive*(1.+.35*ph.w+.45*bur.y);
            vTint=bur.y>.2?vec3(.56,.98,1.):ph.x>1.5&&ph.x<2.5?vec3(.62,.98,1.):ph.x>3.5?vec3(.78,1.,.9):vec3(1.,.95,.81);
            gl_Position=projectionMatrix*modelViewMatrix*vec4(moveNode(position,state,ph,bur),1.);
            if(state.z<=0.)gl_Position=vec4(2.,2.,2.,1.);
            gl_PointSize=9.+pulse*24.;
          }
        `,
            fragmentShader: `
          varying float pulse;
          varying vec3 vTint;
          void main(){
            vec2 q=abs(gl_PointCoord-.5);
            float ray=exp(-6.*length(q)-48.*min(q.x,q.y));
            gl_FragColor=vec4(vTint,(ray*1.9+exp(-9.*length(q)))*pulse);
          }
        `,
          }),
        ),
      )
    }
    return root
  }
}

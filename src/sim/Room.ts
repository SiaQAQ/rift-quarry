import * as T from 'three'
import { Carving, type Paint } from '../assets/Carving'
import {
  brushNoise,
  HandcraftedCelRockShader,
  output,
  randomSource,
} from '../shaders/HandcraftedCelRockShader'

// Only the desktop shortcut has a virtual writing table. In passthrough
// the same beacon rests on the user's own table.
export function writingTable() {
  const c = new Carving()
  c.paint([0xb68156, 0x765040]).pose(0, -0.045, 0).bar(0.996, 0.071, 0.788)
  c.paint([0x996547, 0x66483e]).pose(0, -0.06, 0.394).bar(0.998, 0.015, 0.008)
  c.paint([0xe5be78, 0x935e3d]).pose(0, -0.032, 0.396).bar(0.994, 0.003, 0.008)
  for (let j = 0; j < 7; j++) {
    const z = (j - 3) * 0.113
    c.paint(j % 2 ? [0xd9ad79, 0x976548] : [0xe0b584, 0x996546])
      .pose(0, -0.009, z)
      .bar(1, 0.018, 0.1126)
  }
  for (const s of [-1, 1]) {
    c.paint([0xb38860, 0x8e5e3b])
      .pose(0.474 * s, -0.013, 0)
      .bar(0.052, 0.032, 0.8)
    for (const z of [-0.35, 0.35]) {
      c.paint([0xe6bf77, 0x915834])
        .pose(0.476 * s, 0.003, z)
        .tube(0.008, 0.003)
      c.paint([0xa96d42, 0x75534c])
        .pose(0.444 * s, -0.57, z)
        .bar(0.067, 1, 0.065)
    }
  }
  const desk = new T.Mesh(c.geometry(), HandcraftedCelRockShader())
  desk.visible = false
  return desk
}
export function room() {
  const root = new T.Group()
  const plaster = new T.Mesh(
    new T.PlaneGeometry(13, 7),
    new T.ShaderMaterial({
      depthWrite: false,
      uniforms: { brush: { value: brushNoise() } },
      vertexShader: `varying vec2 p;
      void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `
      varying vec2 p;
      uniform sampler2D brush;
      float pane(float x,float w,float blur){return 1.-smoothstep(w-blur,w+blur,abs(x));}
      void main(){
        float grain=texture2D(brush,p*.89).r-.5;
        float windowLight=p.x+p.y*.63+1.02;
        vec3 wall=mix(vec3(.745,.706,.65),vec3(.977,.95,.881),clamp(.6-p.x*.21-.18*p.y,.0,1.));
        wall+=.067*pane(windowLight,.79,.07)*(1.-pane(windowLight,.036,.046))*(1.-pane(p.y+.33,.047,.046));
        wall-=.071*smoothstep(.89,1.45,abs(p.y));
        wall-=.098*exp(-5.*length((p-vec2(1.81,.18))*vec2(1.,.72)));
        wall-=.13*exp(-5.*length((p-vec2(1.92,-.75))*vec2(.65,1.)));
        wall+=grain*.028;
        if(p.y< -1.45){
          wall=vec3(.79,.65,.5)+grain*.08;
          wall-=.05*pane(fract(p.x*3.)-.5,.005,.005);
        }
        if(p.x< -1.64 && p.y>-.86 && p.y<1.53){
          float leaves=texture2D(brush,p*.7).r;
          wall=mix(vec3(.72,.8,.69)+leaves*.29,vec3(.87,.949,.986),smoothstep(-.5,.51,p.y+leaves*.25));
        }
        gl_FragColor=vec4(wall,1.);
        ${output}
      }`,
    }),
  )
  plaster.position.set(0, 1.45, -0.08)
  plaster.renderOrder = -2
  root.add(plaster)
  // Simulation-only surfaces are painted before the stencil pass. Physical
  // floor and ceiling planes are not drawn at all in passthrough.
  const boards = new T.Mesh(
    new T.PlaneGeometry(14, 7).rotateX(-Math.PI / 2).translate(0, 0, 3.43),
    new T.ShaderMaterial({
      depthWrite: false,
      uniforms: { brush: { value: brushNoise() } },
      vertexShader: `varying vec2 p;
        void main(){p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `
        uniform sampler2D brush;
        varying vec2 p;
        float panel(float x,float w,float blur){return 1.-smoothstep(w-blur,w+blur,abs(x));}
        void main(){
          float row=floor(p.y*4.77);
          vec2 uv=fract(vec2(p.x*.59+.37*row,p.y*4.77));
          float grain=texture2D(brush,vec2(p.x*.29,p.y*2.7)).r-.5;
          float wood=texture2D(brush,vec2(p.x*.16,p.y*1.39)).r-.5;
          float joint=1.-panel(uv.y-.5,.494,.006);
          joint+=1.-panel(uv.x-.5,.499,.001);
          float warmth=fract(sin(row*9.814+floor(p.x*.59+.37*row))*119.05);
          vec3 col=mix(vec3(.788,.62,.469),vec3(.895,.756,.584),warmth);
          col+=.088*grain+.076*wood-.103*joint;
          col-=.082*exp(-abs(p.y)*4.);
          float sun=p.x+.63*p.y-.26;
          col+=vec3(.12,.134,.15)*panel(sun,1.02,.08)*(1.-panel(sun,.054,.047))*(1.-panel(p.y-2.37,.043,.053));
          col-=smoothstep(1.09,3.47,p.x+.23*p.y)*.105;
          gl_FragColor=vec4(col,1.);
          ${output}
        }`,
    }),
  )
  boards.renderOrder = -1
  const plasterTop = new T.Mesh(
    new T.PlaneGeometry(14, 7).rotateX(Math.PI / 2).translate(0, 2.9, 3.43),
    new T.ShaderMaterial({
      depthWrite: false,
      uniforms: { brush: { value: brushNoise() } },
      vertexShader: `varying vec2 p;
        void main(){p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `
        uniform sampler2D brush;
        varying vec2 p;
        void main(){
          float b=texture2D(brush,p*.73).r-.5;
          float frame=abs(abs(p.x)-1.33);
          float trim=abs(p.y-.34);
          float d=min(frame,trim);
          vec3 base=mix(vec3(.917,.887,.826),vec3(.7,.712,.71),smoothstep(-2.,2.,p.x));
          base+=b*.054-.17*exp(-12.*d)-.12*exp(-4.*p.y);
          vec3 wood=vec3(.708,.535,.396)+.064*b+.115*step(d,.061);
          vec3 col=mix(wood,base,smoothstep(.094,.098,d));
          col+=vec3(.072,.082,.11)*exp(-abs(d-.137)*91.);
          gl_FragColor=vec4(col,1.);
          ${output}
        }`,
    }),
  )
  plasterTop.renderOrder = -1
  root.add(boards, plasterTop)
  const c = new Carving(),
    white: Paint = [0xfffdf1, 0xccc6be],
    wood: Paint = [0xd5a374, 0x91694c]
  c.paint(white)
  for (const x of [-1.62, -1.69, -2.36, -3.12]) c.pose(x, 1.74, -0.023).bar(0.062, 2.38, 0.096)
  for (const y of [0.6, 1.6, 2.83]) c.pose(-2.61, y, -0.021).bar(2, 0.048, 0.095)
  c.pose(-2.67, 0.565, 0.02).bar(2.21, 0.074, 0.21)
  c.pose(0, 0.067, 0).bar(9, 0.128, 0.081)
  // Slatted sill, console and a small framed landscape.
  c.paint(wood).pose(1.98, 0.704, 0.17).bar(1.23, 0.061, 0.47)
  for (const x of [1.46, 2.47]) for (const z of [0.06, 0.32]) c.pose(x, 0.34, z).bar(0.057, 0.68, 0.06)
  c.pose(1.98, 0.561, 0.17).bar(1.13, 0.221, 0.38)
  c.paint([0xa57654, 0x805646])
  for (let i = 0; i < 32; i++) c.pose(1.45 + i * 0.034, 0.56, 0.365).bar(0.012, 0.205, 0.012)
  c.paint(wood).pose(1.84, 1.95, -0.024).bar(0.61, 0.8, 0.051)
  c.paint(white).pose(1.84, 1.95, 0.004).bar(0.562, 0.749, 0.012)
  c.paint([0xc3d6d4, 0xacc6c8]).pose(1.84, 1.95, 0.013).bar(0.47, 0.63, 0.009)
  c.paint([0xffdb9c, 0xf4bf7b])
    .pose(1.77, 2.075, 0.024, Math.PI / 2)
    .tube(0.077, 0.006, 32)
  for (let i = 0; i < 3; i++) {
    c.paint(
      (
        [
          [0x93afab, 0x91aca8],
          [0x74969a, 0x728f93],
          [0x476d77, 0x50737c],
        ] as Paint[]
      )[i]!,
    )
    const z = 0.03 + i * 0.004
    for (let j = 0; j < 20; j++) {
      const point = (k: number) =>
        new T.Vector3(
          1.605 + (0.47 * k) / 20,
          1.925 - 0.086 * i + 0.037 * Math.sin(k * 0.35 + 3 * i) + 0.013 * Math.sin(k * 0.97),
          z,
        )
      const a = point(j),
        b = point(j + 1),
        d = new T.Vector3(a.x, 1.635, z),
        e = new T.Vector3(b.x, 1.635, z)
      c.triangle(a, d, b)
      c.triangle(b, d, e)
    }
  }
  // Keep the books and plant at the end of the existing batch. A drawn
  // tabletop hologram can take their place without another draw or buffer.
  const bare = c.vertexCount
  for (let j = 0; j < 3; j++) {
    c.paint(j % 2 ? white : [0x73999c, 0x506879])
      .pose(1.84 + j * 0.012, 0.759 + j * 0.053, 0.21, 0, j * 0.07)
      .bar(0.33, 0.05, 0.22)
  }
  c.paint(white)
    .pose(1.594, 0.733, 0.219)
    .loft(18, [
      [0, 0.079],
      [0.102, 0.097],
      [0.148, 0.091],
      [0.152, 0.098],
    ])
  const rand = randomSource(190)
  for (let i = 0; i < 18; i++) {
    const a = rand() * 6.283,
      w = 0.085 + rand() * 0.21,
      h = 0.13 + rand() * 0.31
    const stem = new T.Vector3(1.594, 0.856, 0.219)
    const tip = new T.Vector3(Math.cos(a) * w, h, Math.sin(a) * w * 0.67).add(stem)
    const mid = stem.clone().lerp(tip, 0.57)
    c.paint([0x829068, 0x486658]).rod(stem.toArray(), mid.toArray(), 0.0031, 4)
    const d = new T.Vector3(-Math.sin(a), 0.33, Math.cos(a)).multiplyScalar(0.047)
    const v = mid.clone().lerp(tip, 0.45)
    v.y += 0.04
    for (const s of [-1, 1]) {
      const lip = v.clone().addScaledVector(d, s)
      lip.y -= 0.036
      c.paint(s > 0 ? [0x93ac70, 0x50775e] : [0x759668, 0x45675b])
      c.triangle(mid, lip, v)
      c.triangle(lip, tip, v)
      c.triangle(v, lip, mid)
      c.triangle(v, tip, lip)
    }
  }
  const furniture = new T.Mesh(c.geometry(), HandcraftedCelRockShader())
  furniture.renderOrder = -1
  root.add(furniture)
  const full = c.vertexCount
  return Object.assign(root, {
    reserveConsole(occupied: boolean) {
      furniture.geometry.setDrawRange(0, occupied ? bare : full)
    },
  })
}

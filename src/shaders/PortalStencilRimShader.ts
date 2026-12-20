import * as T from 'three'
import { brushNoise, clock, output } from './HandcraftedCelRockShader'

const boundary = `
  uniform float uTime;
  uniform float uWidth;
  varying vec2 v;
  float edge(float a){
    return 1.+uWidth*(.038*sin(a*7.+uTime*.6)+.034*sin(a*13.-uTime*.4)+.013*sin(a*29.));
  }
`

export function portalMask(width: T.IUniform<number>) {
  const mat = new T.ShaderMaterial({
    name: 'Aperture',
    colorWrite: false,
    depthWrite: false,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: T.AlwaysStencilFunc,
    stencilZPass: T.ReplaceStencilOp,
    uniforms: { uTime: clock, uWidth: width },
    vertexShader: `
      ${boundary}
      void main(){
        v=position.xy;
        float a=atan(v.y,v.x+.00001);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(v*edge(a),0.,1.);
      }`,
    fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
  })
  const mask = new T.Mesh(new T.CircleGeometry(1, 160), mat)
  mask.renderOrder = 1
  return mask
}

export function clipCave(o: T.Object3D) {
  // Three sorts groupOrder before renderOrder. Keep nested groups at the
  // same priority as the rim so transparent dust and beams draw before it.
  if (o instanceof T.Group) o.renderOrder = 0
  if (o instanceof T.Mesh || o instanceof T.Points) {
    o.renderOrder = 2
    const material: T.Material = o.material
    material.stencilWrite = true
    material.stencilFunc = T.EqualStencilFunc
    material.stencilRef = 1
    material.stencilZPass = T.KeepStencilOp
  }
}

export function PortalStencilRimShader(width: T.IUniform<number>, ice: T.IUniform<number>) {
  const mat = new T.ShaderMaterial({
    name: 'PortalStencilRimShader',
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: clock, uWidth: width, uIce: ice, noiseMap: { value: brushNoise() } },
    vertexShader: `
      ${boundary}
      void main(){
        v=position.xy*(1.+uWidth*position.z);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(v,.003,1.);
      }
    `,
    fragmentShader: `
      ${boundary}
      uniform float uIce;
      uniform sampler2D noiseMap;
      void main(){
        float a=atan(v.y,v.x);
        float b=texture2D(noiseMap,v*2.4+uTime*.019).r;
        float d=(length(v)-edge(a))/uWidth+(b-.5)*.045;
        float thread=.13*sin(6.*a+uTime)+.058*sin(14.*a-uTime*.7);
        float light=exp(-abs(d)*3.9);
        float curl=exp(-abs(d-thread)*54.)+exp(-abs(d+.22*sin(9.*a-uTime))*74.);
        float dust=pow(max(0.,cos(61.*a+sin(a*25.)*7.)),18.)*exp(-abs(d-.54*sin(a*17.+uTime))*43.);
        vec3 hue=mix(vec3(1.,.795,.36),vec3(.39,.84,1.),uIce);
        vec3 col=mix(hue,vec3(1.,.995,.93),smoothstep(.15,.83,light+.31*curl));
        float alpha=light*(.95+.19*b)+.68*curl+.87*dust+.22*exp(-abs(d)*1.6);
        gl_FragColor=vec4(col,min(1.,alpha));
        ${output}
      }`,
  })
  const geo = new T.RingGeometry(1, 2, 192)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i))
    pos.setXYZ(i, pos.getX(i) / r, pos.getY(i) / r, r < 1.5 ? -1.35 : 1.55)
  }
  const rim = new T.Mesh(geo, mat)
  rim.renderOrder = 3
  return rim
}

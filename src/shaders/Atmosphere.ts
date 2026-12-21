import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as T from 'three'
import {
  clock,
  display,
  output,
  palettes,
  randomSource,
  type Theme,
  type CaveTheme,
} from './HandcraftedCelRockShader'

// The radial halo and the three frusta share a tint and blend mode. Bake their
// transforms once. A negative uv.x marks the radial falloff part of the batch.
export function VolumetricSunbeam(theme: Theme) {
  const day = theme === 'sunlit_canyon'
  const parts: T.BufferGeometry[] = []
  function light(size: number, x: number, y: number, z: number) {
    const g = new T.PlaneGeometry(size, size).translate(x, y, z)
    const uv = g.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) - 2)
    parts.push(g)
  }
  if (day) {
    for (let i = 2; i >= 0; i--) {
      const r = [0.43, 0.19, 0.12][i]!
      parts.push(
        new T.CylinderGeometry(r * 0.43, r, 3.25, 18, 1, true)
          .rotateZ(-0.49)
          .translate(-0.25 + 0.32 * i, 0.24, -1.26 - 0.16 * i),
      )
    }
    light(2.35, 0.51, 0.89, -0.82)
  } else {
    for (let i = 3; i >= 0; i--) light(1.42, i % 2 === 0 ? -0.41 : 0.41, 0.39, -1.1 - i * 2.13)
  }
  return new T.Mesh(
    mergeGeometries(parts),
    new T.ShaderMaterial({
      name: day ? 'VolumetricSunbeam' : 'Lantern halos',
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: display(palettes[theme].sun) }, strength: { value: day ? 0.84 : 0.81 } },
      vertexShader: `
      varying vec2 v;
      varying vec3 vNorm, eye;
      void main(){
        v=uv;
        vNorm=normalMatrix*normal;
        vec4 mv=modelViewMatrix*vec4(position,1.);
        eye=-mv.xyz;
        gl_Position=projectionMatrix*mv;
      }
    `,
      fragmentShader: `
      varying vec2 v;
      varying vec3 vNorm, eye;
      uniform vec3 uColor;
      uniform float strength;
      void main(){
        float fade=smoothstep(.0,.68,v.y)*(1.-smoothstep(.82,1.,v.y));
        float facing=clamp(dot(normalize(vNorm),normalize(eye)),0.,1.);
        float alpha=v.x<0.?strength*pow(max(0.,1.-2.*length(v+vec2(1.5,-.5))),2.):fade*facing*facing*.28;
        gl_FragColor=vec4(uColor,alpha);
        ${output}
      }
    `,
    }),
  )
}

export const pixels = { value: 900 }
export function SparkleMoteField(theme: CaveTheme) {
  const pos: number[] = [],
    seed = randomSource(173)
  for (let i = 0; i < 240; i++) {
    const a = seed() * 6.283,
      r = Math.sqrt(seed())
    pos.push(r * Math.cos(a), r * Math.sin(a), i < 30 ? 0.025 * seed() : -seed() * 2.9)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  return new T.Points(
    geo,
    new T.ShaderMaterial({
      name: 'SparkleMoteField',
      uniforms: { uTime: clock, uPixels: pixels, uColor: { value: display(palettes[theme].sun) } },
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      vertexShader: `
      uniform float uTime,uPixels;
      varying float vAlpha;
      void main(){
        float f=float(gl_VertexID)*13.193;
        vec3 p=position;
        ${
          theme === 'misty_shaft'
            ? 'p.z=mod(p.z+3.+uTime*(.105+.052*sin(f)),3.)-3.;'
            : theme === 'starlight_dome'
              ? 'p.y+=.061*sin(f+uTime*.22);'
              : 'p.y=mod(p.y+1.+uTime*(.026+.009*sin(f)),2.)-1.;'
        }
        p.x+=.048*sin(uTime*.61+f);
        vAlpha=(.44+.36*sin(uTime*1.65+f))*(1.-smoothstep(.8,1.,abs(p.y)));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        float radius=${theme === 'starlight_dome' ? '.008' : '.004'}+.002*sin(f*1.3);
        // Project a diameter in metres through the half-height of the viewport.
        gl_PointSize=clamp(radius*uPixels*projectionMatrix[1][1]/gl_Position.w,1.,18.);
      }
    `,
      fragmentShader: `
      uniform vec3 uColor;
      varying float vAlpha;
      void main(){
        float r=length(gl_PointCoord-.5);
        gl_FragColor=vec4(uColor,(1.-smoothstep(.02,.48,r))*vAlpha);
      }
    `,
    }),
  )
}

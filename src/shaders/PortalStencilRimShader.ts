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

export function PortalStencilRimShader(
  width: T.IUniform<number>,
  ice: T.IUniform<number>,
  grand: T.IUniform<number> = { value: 0 },
  tideWarn: T.IUniform<number> = { value: 0 },
) {
  const mat = new T.ShaderMaterial({
    name: 'PortalStencilRimShader',
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: clock,
      uWidth: width,
      uIce: ice,
      uGrand: grand,
      uTideWarn: tideWarn,
      noiseMap: { value: brushNoise() },
    },
    vertexShader: `
      ${boundary}
      void main(){
        v=position.xy*(1.+uWidth*position.z);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(v,.003,1.);
      }
    `,
    fragmentShader: `
      ${boundary}
      uniform float uIce,uGrand,uTideWarn;
      uniform sampler2D noiseMap;
      float hash(float seed) {return fract(sin(seed*17.53+2.7)*437.429);}
      // Irregular tapering dry-brush forks, with widely varying lengths.
      float fracture(float a,float d){
        float s=(a+3.141593)*3.978874;
        float id=floor(s), k=hash(id);
        float y=max(.0,d)/(.35+1.23*k);
        float signX=hash(id+41.)>.5?1.:-1.;
        float x=fract(s)-.5-(hash(id+19.)-.5)*.51;
        x*=signX;
        float spine=.31*y-.32*max(0.,y-.31)+.39*max(0.,y-.56)+.051*abs(fract(y*3.1+k)-.48)*2.;
        float stroke=abs(x-spine);
        float fork=abs(x-spine+.83*(y-.37));
        float w=mix(.018,.003,smoothstep(.0,.94,y));
        float thread=1.-smoothstep(.0,w+.006,stroke);
        thread+=.74*(1.-smoothstep(.0,w,fork))*smoothstep(.33,.41,y)*(1.-smoothstep(.54,.76,y));
        return (thread+.23*exp(-stroke*29.))*smoothstep(-.02,.16,d)*(1.-smoothstep(.67,1.,y))*(.48+.49*k);
      }
      float peel(float a,float d){
        float s=(a+3.141593)*7.321127;
        float k=hash(floor(s)*3.1), u=fract(k*13.+uTime*(.16+.095*k));
        vec2 p=vec2(fract(s)-.52-.26*sin(4.*u+16.*k), d-(.12+u*(.6+1.15*k)));
        p.x+=p.y*(k-.5)*1.3;
        float r=abs(p.x)*1.35+abs(p.y)*.65;
        return (.36*exp(-13.*r)+1.-smoothstep(.012,.036+k*.044,r))*sin(3.14159*u);
      }
      void main(){
        float a=atan(v.y,v.x);
        float b=texture2D(noiseMap,v*2.4+uTime*.019).r;
        float d=(length(v)-edge(a))/uWidth+(b-.5)*.045;
        float thread=.13*sin(6.*a+uTime)+.058*sin(14.*a-uTime*.7);
        float light=exp(-abs(d)*4.5);
        float curl=exp(-abs(d-thread)*54.)+exp(-abs(d+.22*sin(9.*a-uTime))*74.);
        float sweep=sin(5.*a-uTime*.77+.5*sin(a*8.));
        float wisps=exp(-abs(d+.33+.37*sweep)*64.)*(.46+.33*sin(a*11.-uTime));
        wisps+=exp(-abs(d+.44+.33*sweep+.048*sin(a*23.))*42.)*.38;
        float chips=peel(a,d);
        float dust=pow(max(0.,cos(61.*a+sin(a*25.)*7.)),18.)*exp(-abs(d-.54*sin(a*17.+uTime))*43.);
        vec3 gold=vec3(1.,.795,.36),ice=vec3(.39,.84,1.);
        vec3 hue=mix(gold,ice,uIce);
        float cracks=fracture(a,d);
        float alpha=light*(.95+.19*b)+.68*curl+.87*dust+.19*exp(-abs(d)*1.6)+wisps+cracks+chips;
        vec3 col=mix(hue,vec3(1.,.995,.93),smoothstep(.15,.83,light+.31*curl+.56*chips+.45*cracks));
        if(uTideWarn>.005){
          // 3-second pre-tide breathing pulse along the rift rim in alternating day/night phase colors.
          float breath=.5+.5*sin(uTime*7.2+a*3.);
          vec3 targetHue=mix(ice,gold,uIce);
          float tideBand=exp(-abs(d-.14*sin(uTime*5.5))*7.5)*(.55+.45*breath);
          col=mix(col,mix(targetHue,vec3(1.,.98,.86),.35*breath),uTideWarn*clamp(tideBand*1.2,0.,1.));
          alpha+=uTideWarn*tideBand*.65;
        }
        if(uGrand>.002){
          float knot=sin(6.*a-uTime*.78);
          float chord=.52+.345*knot;
          float warm=exp(-abs(d-chord)*11.)+.78*exp(-abs(d+.41+.182*knot)*18.);
          float blue=exp(-abs(d-.52+.345*knot)*11.)+.72*exp(-abs(d+.41-.182*knot)*18.);
          float axis=abs(sin(a*6.-uTime*.39));
          float petal=axis*1.7+abs(d-.53);
          float star=1.-smoothstep(.23,.28,petal);
          star+=exp(-axis*75.-abs(d-.53)*2.8);
          float halo=.12*exp(-abs(d-.48)*2.)+.72*exp(-abs(d-1.11)*58.)*smoothstep(.1,.8,axis);
          float glint=pow(.5+.5*cos(a*84.-uTime*5.46),8.)*exp(-abs(d-1.11)*13.);
          vec3 interlace=mix(vec3(1.,.73,.27),vec3(.29,.807,1.),blue/(.001+warm+blue));
          col=mix(col,interlace,uGrand*clamp((warm+blue)*2.,.0,1.));
          col=mix(col,vec3(1.,.985,.805),uGrand*clamp(star+.8*glint,.0,1.));
          alpha+=uGrand*(warm+blue+star+halo+glint);
          // Three cut stones in the rim echo the beacon sockets. Keep their
          // scale in physical units; the entire weave stays on the rim mesh.
          float orbit=(a-1.570796-.036*sin(uTime*.52))*.47746483+.5;
          vec2 uv=vec2((fract(orbit)-.5)*2.094395/uWidth,d-.52);
          if(abs(uv.x)<1.42){
            float key=mod(floor(orbit),3.);
            vec3 gem=key<.5?vec3(.764,.517,.918):key<1.5?vec3(.193,.858,.731):vec3(.38,.593,.988);
            float bevel=abs(uv.x)*1.21+abs(uv.y)*.824;
            float body=1.-smoothstep(.48,.54,bevel);
            float brass=1.-smoothstep(.602,.68,bevel);
            float facet=.76+.16*step(0.,uv.y)+.11*step(0.,uv.x)+.16*step(abs(uv.y)*.19,abs(uv.x));
            float vein=exp(-abs(abs(uv.y)*.36-abs(uv.x))*52.);
            float sparkle=exp(-min(abs(uv.x),abs(uv.y-.18))*28.-4.*length(uv-vec2(.0,.18)));
            float orbitLine=exp(-abs(length(uv*vec2(1.038,.947))-.941)*39.);
            vec3 stone=mix(vec3(1.,.876,.52),gem*facet+vec3(.18*vein+sparkle),body);
            col=mix(col,stone,brass*uGrand);
            col=mix(col,vec3(1.,.986,.826),uGrand*clamp(orbitLine+exp(-abs(bevel-.552)*32.),.0,1.));
            alpha+=uGrand*(brass+orbitLine+.24*exp(-1.28*bevel));
          }
        }
        gl_FragColor=vec4(col,min(1.,alpha));
        ${output}
      }`,
  })
  const geo = new T.RingGeometry(1, 2, 192)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i))
    pos.setXYZ(i, pos.getX(i) / r, pos.getY(i) / r, r < 1.5 ? -1.42 : 2.06)
  }
  const rim = new T.Mesh(geo, mat)
  rim.renderOrder = 3
  return rim
}

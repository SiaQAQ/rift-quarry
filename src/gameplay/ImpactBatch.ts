import * as T from 'three'
import { clock, output } from '../shaders/HandcraftedCelRockShader'
import type { Vec3Tuple } from '../types/contracts'

// Each item is either a world-centred billboard or a thin band between two
// world points. The vertex shader projects each point separately for each eye.
export const INK_CAPACITY = 56
export const Ink = {
  aim: 0,
  loot: 1,
  critter: 2,
  wave: 3,
  fan: 4,
  flash: 5,
  arc: 6,
  absorb: 7,
  bolt: 8,
  guide: 9,
  trail: 10,
  comet: 11,
  hit: 12,
} as const
const corners: readonly Vec3Tuple[] = [
  [-1, -1, 0],
  [1, -1, 0],
  [1, 1, 0],
  [-1, 1, 0],
]
function channels() {
  return new T.BufferAttribute(new Float32Array(INK_CAPACITY * 16), 4).setUsage(T.DynamicDrawUsage)
}
export class ImpactBatch {
  private start = channels()
  private end = channels()
  private paint = channels()
  private used = 0
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  constructor() {
    const geo = new T.BufferGeometry(),
      positions: number[] = [],
      ix: number[] = []
    for (let i = 0; i < INK_CAPACITY; i++) {
      const n = i * 4
      for (const corner of corners) positions.push(...corner)
      ix.push(n, n + 1, n + 2, n, n + 2, n + 3)
    }
    geo.setIndex(ix)
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geo.setAttribute('aStart', this.start)
    geo.setAttribute('aEnd', this.end)
    geo.setAttribute('aPaint', this.paint)
    this.mesh = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        name: 'Resonance wave',
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: T.DoubleSide,
        forceSinglePass: true,
        uniforms: { uTime: clock },
        vertexShader: `
        attribute vec4 aStart,aEnd,aPaint;
        varying vec2 uvInk;
        varying vec4 style;
        varying float opacity;
        void main(){
          style=aPaint;
          opacity=aEnd.w;
          float kind=style.x;
          vec3 a=(viewMatrix*vec4(aStart.xyz,1.)).xyz;
          vec3 b=(viewMatrix*vec4(aEnd.xyz,1.)).xyz;
          uvInk=position.xy;
          vec3 p=a;
          if(kind>8.5&&kind<11.5){
            // World ribbon: each end has its own projection depth.
            vec2 dir=b.xy/max(.01,-b.z)-a.xy/max(.01,-a.z);
            vec2 normal=normalize(vec2(-dir.y,dir.x)+vec2(.000001));
            float t=uvInk.x*.5+.5;
            p=mix(a,b,t);
            p.xy+=normal*uvInk.y*(aStart.w+style.z*max(.001,-p.z));
            if(a.z>=-.03||b.z>=-.03)opacity=0.;
          }else{
            float scale=aStart.w+style.z*max(.001,-a.z);
            p.xy+=uvInk*scale*vec2(style.w,1.);
          }
          gl_Position=projectionMatrix*vec4(p,1.);
        }`,
        fragmentShader: `
        uniform float uTime;
        varying vec2 uvInk;
        varying vec4 style;
        varying float opacity;
        const vec3 honey=vec3(1.,.758,.312);
        const vec3 pool=vec3(.31,.885,.947);
        const vec3 coral=vec3(1.,.505,.391);
        const vec3 cream=vec3(1.,.989,.834);
        const vec3 frost=vec3(.86,1.,.996);
        float stroke(float d,float w){return exp(-abs(d)*w);}
        float crossLight(vec2 p,float thin){
          vec2 s=abs(p);
          return exp(-min(s.x,s.y)*thin-length(s)*3.35);
        }
        void main(){
          vec2 v=uvInk;
          float k=style.x, t=style.y;
          float a=atan(v.y,v.x+.00001),r=length(v);
          float strength=0.;
          vec3 tint=honey,light=cream;
          if(k<2.5){
            tint=k>.5?(k>1.5?coral:pool):honey;
            if(k>.5&&k<1.5)light=frost;
            float w=cos(4.*a-t*.48);
            float focus=.662+.014*sin(uTime*4.);
            float d=r-focus;
            float ring=stroke(d,60.)*(.46+.76*smoothstep(-.86,-.56,w));
            float ticks=stroke(d-.094,116.)*smoothstep(.15,.87,-w);
            float diamond=1.-smoothstep(.55,1.,abs(w-1.)*6.+abs(d-.045)*5.35);
            float points=stroke(d-.161,41.)*pow(max(.0,cos(a*20.-t*2.4)),22.);
            strength=ring+.8*ticks+.9*diamond+.23*stroke(d,13.)+.64*points;
            if(k<.5)strength+=1.-smoothstep(.023,.055,r);
          }else if(k<4.5){
            float rough=.016*sin(10.*a+t+uTime*4.)+.009*cos(a*7.+t);
            float d=r-.689-rough;
            float wave=stroke(d,49.)+.58*stroke(d-.139-.017*sin(7.*a),78.);
            float wash=.49*stroke(d,10.);
            float dust=pow(.5+.5*cos(a*24.+t),20.)*stroke(r-.844,15.);
            strength=wave+wash+.98*dust;
            if(k>3.5){
              strength*=.29+.79*smoothstep(.04,.44,abs(v.x));
              strength+=.72*stroke(d+.159,31.)*smoothstep(.0,.63,abs(v.x));
              tint=mix(pool,honey,.39+.55*cos(a*2.));
            }
          }else if(k<5.5||k>11.5){
            if(k>11.5){tint=pool;light=frost;}
            float rays=pow(max(0.,cos(8.*a+t*.43)),8.)+.77*pow(max(0.,cos(13.*a)),28.);
            strength=1.6*crossLight(v,54.)+1.24*exp(-r*4.84)+rays*exp(-r*2.95)*1.8;
          }else if(k<6.5){
            // Three dry brush marks, broad at the head and trailing away.
            float band=r-.751+.018*sin(a*8.+1.);
            float tail=smoothstep(-.97,.27,v.x)*smoothstep(-.64,.18,v.y);
            strength=(1.16*stroke(band,14.)+.76*stroke(band+.121+.029*sin(a*4.),48.)+.77*stroke(band-.119,72.))*tail;
            strength+=pow(max(.0,cos(a*48.+22.*t)),18.)*stroke(r-.925,29.)*tail;
          }else if(k<7.5){
            tint=pool;light=frost;
            strength=1.2*stroke(r-.72,39.)+.63*stroke(r-.55,73.)+.38*exp(-r*3.);
            strength+=pow(max(.0,cos(a*8.+t*3.)),14.)*stroke(r-.77,22.);
          }else if(k<8.5){
            tint=pool;light=frost;
            float cut=abs(v.x)*1.4+abs(v.y);
            strength=(1.-smoothstep(.21,.5,cut))+.89*crossLight(v,21.)+.68*stroke(r-.53,22.)+.7*exp(-r*3.);
          }else{
            float x=v.x*.5+.5;
            float q=abs(v.y);
            if(k<9.5){
              float dots=pow(max(.0,cos(77.*x-4.*uTime)),5.);
              strength=(.44+.88*dots)*stroke(q,3.8)*smoothstep(.0,.19,x)*(1.-smoothstep(.83,1.,x));
            }else{
              if(k>10.5){tint=pool;light=frost;}
              strength=(.94*exp(-q*q*7.)+.6*stroke(q-.61,16.))*(.31+.69*x);
            }
          }
          vec3 color=mix(tint,light,smoothstep(.27,1.43,strength));
          gl_FragColor=vec4(color,clamp(strength*opacity,0.,.97));
          ${output}
        }`,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
  }
  begin() {
    this.used = 0
  }
  add(
    kind: number,
    from: T.Vector3,
    radius: number,
    opacity: number,
    phase = 0,
    byDepth = 0,
    aspect = 1,
    to = from,
  ) {
    if (opacity <= 0.001 || this.used >= INK_CAPACITY) return
    const base = 4 * this.used++
    for (let i = base; i < base + 4; i++) {
      this.start.setXYZW(i, from.x, from.y, from.z, radius)
      this.end.setXYZW(i, to.x, to.y, to.z, opacity)
      this.paint.setXYZW(i, kind, phase, byDepth, aspect)
    }
  }
  flush() {
    this.mesh.visible = this.used > 0
    this.mesh.geometry.setDrawRange(0, this.used * 6)
    if (!this.used) return
    this.start.needsUpdate = this.end.needsUpdate = this.paint.needsUpdate = true
  }
}

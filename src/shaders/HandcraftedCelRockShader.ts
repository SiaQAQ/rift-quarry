import * as T from 'three'
import { PERF_BUDGETS, type BiomeId } from '../types/contracts'

export type Theme = Extract<BiomeId, 'sunlit_canyon' | 'twilight_mine'>
export type CaveTheme = Exclude<BiomeId, 'crystal_cathedral'>
export const palettes = {
  misty_shaft: { lit: 0x62787d, shadow: 0x334550, sun: 0xf2c88b, fog: 0x7b959c },
  starlight_dome: { lit: 0x4c577a, shadow: 0x282e4a, sun: 0xa6d8f5, fog: 0x394266 },
  sunlit_canyon: { lit: 0x8ea4b2, shadow: 0x4e5d78, sun: 0xfff1d0, fog: 0xc6d8e4 },
  twilight_mine: { lit: 0x5d7382, shadow: 0x2f3d52, sun: 0xf5be72, fog: 0x475b70 },
}
export const display = (rgb: number) => new T.Color().setHex(rgb, T.LinearSRGBColorSpace)
export const output = `
  gl_FragColor = sRGBTransferEOTF(gl_FragColor);
  #include <colorspace_fragment>
`
export const clock = { value: 0 }
/** Shared pure-shader Sonar exploration wave uniforms (0 extra DrawCalls, 0 GC) */
export const sonarOrigin = { value: new T.Vector3(0, 1.4, 0) }
export const sonarRadius = { value: 0 }
export const sonarAlpha = { value: 0 }
export function randomSource(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

let texture: T.DataTexture | undefined
export function brushNoise() {
  if (texture) return texture
  const side = Math.min(256, PERF_BUDGETS.MAX_TEXTURE_DIMENSION),
    rand = randomSource(471)
  const data = new Uint8Array(side * side)
  for (let i = 0; i < data.length; i++) data[i] = 95 + rand() * 65
  // Dry brush footprints wrap across both seams. A few bristles skip each pass.
  for (let i = 0; i < 3200; i++) {
    const x = rand() * side,
      y = rand() * side,
      w = 3 + rand() * 23,
      h = 1 + rand() * 5,
      m = rand() * 0.8 - 0.65
    const ink = (rand() - 0.5) * 135
    for (let b = -h; b < h; b++) {
      const load = rand() * 0.65 + 0.35
      for (let a = -w; a < w; a++) {
        const wt = 1 - (a / w) ** 2 - (b / h) ** 2
        if (wt <= 0) continue
        const index = ((Math.floor(x + a) + side) % side) + ((Math.floor(y + b + a * m) + side) % side) * side
        data[index] = T.MathUtils.clamp(data[index]! + load * ink * wt, 0, 255)
      }
    }
  }
  texture = new T.DataTexture(data, side, side, T.RedFormat)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

export function HandcraftedCelRockShader(theme: CaveTheme = 'sunlit_canyon', fog = false, opacity = 1) {
  const p = palettes[theme]
  return new T.ShaderMaterial({
    name: 'HandcraftedCelRockShader',
    transparent: opacity < 1,
    depthWrite: opacity === 1,
    uniforms: {
      brushNoise: { value: brushNoise() },
      uBrushStrength: { value: 0.06 },
      uOpacity: { value: opacity },
      uCrystal: { value: 0 },
      uTime: clock,
      uStrike: { value: 0 },
      uFitting: { value: 0 },
      uSkin: { value: 0 },
      uPhaseShift: { value: 0 },
      uDust: { value: 0 },
      uLanternLit: { value: -1 },
      uSecretWall: { value: new T.Vector4(1, 0, 0, 0) },
      uSecretCenter: { value: new T.Vector3(0, 0, -2.5) },
      uSonarOrigin: sonarOrigin,
      uSonarRadius: sonarRadius,
      uSonarAlpha: sonarAlpha,
      uLightDir: { value: new T.Vector3(-0.49, 0.82, 0.34).normalize() },
      uRimColor: { value: display(p.sun) },
      uFogColor: { value: display(p.fog) },
      uFogRange: { value: new T.Vector2(fog ? 2.8 : 1e6, fog ? 12 : 2e6) },
    },
    vertexShader: `
      #include <morphtarget_pars_vertex>
      attribute vec3 pigment, shade;
      attribute float ao;
      uniform float uFitting, uSkin, uTime, uLanternLit;
      uniform vec4 uSecretWall;
      uniform vec3 uSecretCenter;
      varying vec3 vWorld, vWorldNormal, uLitColor, uShadowTint;
      varying float vVertexAO, vSecretWall;
      varying vec2 vPaint;
      void main(){
        vec3 p=position, n=normal;
        #ifdef USE_MORPHTARGETS
          for(int i=0;i<MORPHTARGETS_COUNT;i++){
            p+=getMorph(gl_VertexID,i,0).xyz*morphTargetInfluences[i];
            n+=getMorph(gl_VertexID,i,1).xyz*morphTargetInfluences[i];
          }
        #endif
        // Secret cracked wall vertices are tagged via ao <= -1.5 (encoded without extra vertex attributes).
        float isSecret=step(ao,-1.5);
        vSecretWall=isSecret;
        float cleanAO=isSecret>.5?max(0.,-ao-2.0):ao;
        if(isSecret>.5){
          float collapse=uSecretWall.w;
          float hitFlash=uSecretWall.y;
          vec3 rel=p-uSecretCenter;
          if(collapse>.001){
            float fall=collapse*collapse;
            p=uSecretCenter+rel*(1.-collapse*.96)+vec3(sign(rel.x)*collapse*.32,-fall*1.15,collapse*.42);
            if(collapse>.98) p=vec3(0.,-50.,0.);
          }else if(hitFlash>.01){
            p+=vec3(sin(uTime*110.),cos(uTime*91.),0.)*hitFlash*.042;
          }
        }
        vPaint=vec2(dot(position,vec3(1.,.28,.6)),dot(position,vec3(-.14,1.,.64)));
        vWorld=(modelMatrix*vec4(p,1.)).xyz;
        vWorldNormal=normalize(vec3(vec4(normalMatrix*n,0.)*viewMatrix));
        vVertexAO=cleanAO;
        uLitColor=pigment;
        uShadowTint=shade;
        // Upgrade the bindings in place without adding a mesh or a material.
        if((uFitting>0. && (abs(position.y-.146)<.036 || (position.y>.159 && abs(position.z)>.026)))||
           (uFitting<0. && abs(position.y-.118)<.016)){
          uLitColor=vec3(.99,.847,.48);
          uShadowTint=vec3(.66,.415,.194);
        }
        // Physical diegetic lantern bulb core (marked via cleanAO < -0.5) switches warmly between Day & Night.
        if(uLanternLit>-.5 && cleanAO<-.5){
          uLitColor=mix(vec3(.36,.52,.72),vec3(1.,.91,.58),uLanternLit);
          uShadowTint=uLitColor;
        }
        // V2 Cosmetic Skins (uSkin: 0=Timber Explorer, 1=Gilded Starlight, 2=Mithril Frost, 3=Aurora Prism)
        if(uSkin>.5 && uSkin<1.5){
          uLitColor=mix(uLitColor,vec3(.96,.79,.42),.34);
          uShadowTint=mix(uShadowTint,vec3(.24,.42,.48),.38);
        }else if(uSkin>=1.5 && uSkin<2.5){
          uLitColor=mix(uLitColor,vec3(.78,.89,.96),.42);
          uShadowTint=mix(uShadowTint,vec3(.38,.49,.65),.44);
        }else if(uSkin>=2.5){
          uLitColor=mix(uLitColor,vec3(.56,.91,.84),.36);
          uShadowTint=mix(uShadowTint,vec3(.44,.38,.68),.42);
        }
        gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D brushNoise;
      uniform vec3 uLightDir, uRimColor, uFogColor, uSonarOrigin;
      uniform float uBrushStrength, uOpacity, uStrike,uCrystal,uTime,uPhaseShift,uSkin,uDust,uLanternLit;
      uniform float uSonarRadius, uSonarAlpha;
      uniform vec4 uSecretWall;
      uniform vec2 uFogRange;
      varying vec3 vWorld, vWorldNormal, uLitColor, uShadowTint;
      varying float vVertexAO, vSecretWall;
      varying vec2 vPaint;
      void main(){
        float brush=texture2D(brushNoise,vPaint*1.72).r;
        float n=(brush-0.5)*uBrushStrength;
        float ndl=dot(vWorldNormal,uLightDir);
        float wrapped=clamp((ndl+0.42+n)/1.42,0.0,1.0);
        wrapped-=vVertexAO*0.31;
        float band1=smoothstep(0.32,0.44,wrapped);
        float band2=smoothstep(0.72,0.84,wrapped);
        vec3 uMidColor=mix(uShadowTint,uLitColor,0.58);
        vec3 col=mix(uShadowTint,uMidColor,band1);
        col=mix(col,uLitColor,band2);
        vec3 viewDir=normalize(cameraPosition-vWorld);
        float rim=pow(1.0-clamp(dot(vWorldNormal,viewDir),0.,1.),3.2)*smoothstep(0.1,0.7,wrapped);
        vec3 skinRim=uSkin>2.5?mix(vec3(.5,.95,.88),vec3(.82,.65,1.),.5+.5*sin(uTime*2.1+vPaint.y*5.)):uSkin>1.5?vec3(.78,.92,1.):uSkin>.5?vec3(1.,.88,.52):uRimColor;
        col+=skinRim*rim*(uSkin>.5?0.3:0.22)+n*1.35;
        // Stage A: Ancient archaeology clay-dust coating (uDust: 1.0 -> 0.0 as player brushes relic clean!).
        if(uDust>.005){
          float grain=texture2D(brushNoise,vPaint*3.2+vec2(.17,.31)).r;
          float dustMask=smoothstep(1.-uDust-.24,1.-uDust+.18,grain*.78+.22*wrapped);
          vec3 dustTone=mix(vec3(.38,.36,.35),vec3(.62,.58,.52),band1*.7+band2*.3);
          col=mix(col,dustTone,clamp(dustMask*uDust*1.08,0.,0.95));
        }
        // Stage A: Breakable Secret Wall hairline cracks & treasure-alcove glow leaking behind!
        if(vSecretWall>.5 && uSecretWall.w<.98){
          float dmg=clamp(1.-uSecretWall.x,0.,1.);
          float sonarGlow=uSecretWall.z;
          float c1=abs(sin(vPaint.x*6.2+vPaint.y*4.1+sin(vPaint.y*9.5)*.45));
          float c2=abs(sin(vPaint.x*4.4-vPaint.y*7.3+cos(vPaint.x*8.2)*.38));
          float crackW=.07+.15*dmg+.09*sonarGlow;
          float fissure=max(1.-smoothstep(.0,crackW,c1),1.-smoothstep(.0,crackW*.85,c2));
          float pulse=.68+.32*sin(uTime*4.2+vPaint.y*3.5);
          vec3 secretHue=mix(vec3(.45,.92,.95),vec3(1.,.84,.44),.45+.45*sin(uTime*2.1+vPaint.x*4.));
          float seamGlow=fissure*(.24+.62*dmg+.68*sonarGlow)*pulse;
          col=mix(col,secretHue,clamp(seamGlow,0.,.92));
          col=mix(col,vec3(1.,.96,.82),clamp(uSecretWall.y*.78+sonarGlow*rim*.72,0.,.92));
        }
        // Stage A: Pure-shader Sonar spherical wave sweep across cave walls (0 extra DrawCalls).
        if(uSonarAlpha>.005){
          float dist=length(vWorld-uSonarOrigin);
          float band=exp(-abs(dist-uSonarRadius)*8.5)*uSonarAlpha;
          float wake=smoothstep(.65,0.,uSonarRadius-dist)*step(dist,uSonarRadius)*.18*uSonarAlpha;
          vec3 waveCol=mix(vec3(.42,.92,.96),vec3(1.,.88,.52),vSecretWall);
          col=mix(col,waveCol,clamp(band*.74+wake,0.,.84));
        }
        if(uPhaseShift>.01){
          // Night phase tint: cool bioluminescent indigo shadow shift while keeping colored lightness >= 16%.
          col=mix(col,col*vec3(.68,.78,.96)+vec3(.04,.06,.11),uPhaseShift*.62);
        }else if(uPhaseShift<-.01){
          // Day phase lift: warm sunlit dawn clarity inside dark domes.
          col=mix(col,col*vec3(1.16,1.12,1.02)+vec3(.11,.095,.055),(-uPhaseShift)*.62);
        }
        float haze=smoothstep(uFogRange.x,uFogRange.y,length(cameraPosition-vWorld));
        float L=.5*(max(max(col.r,col.g),col.b)+min(min(col.r,col.g),col.b));
        col+=max(.16-L,0.);
        if(abs(uCrystal)>.5){
          vec3 warm=vec3(1.,.824,.416), cold=vec3(.39,.958,.988);
          vec3 tint=uCrystal>0.?warm:cold;
          if(abs(uCrystal)>1.5){
            float veins=sin(vPaint.y*139.+3.7*sin(vPaint.x*80.)+uTime*1.72);
            float etch=exp(-abs(veins)*14.);
            col=mix(col,tint,.21+etch*.62);
          }
          float wave=.52+.28*cos(vPaint.x*94.+uStrike*10.);
          col=mix(col,tint*.55+vec3(.47),uStrike*(wave+.17));
        }
        if(uLanternLit>-.5 && vVertexAO>-.5){
          // Subtle warm glow spill onto brass lantern cage when lit (Day) vs cool sheen when off (Night).
          col+=mix(vec3(.04,.08,.12),vec3(.14,.1,.04),uLanternLit)*(.35+uStrike*.65);
        }
        vec3 fogTint=uPhaseShift>.01?mix(uFogColor,vec3(.24,.32,.46),uPhaseShift*.55):uPhaseShift<-.01?mix(uFogColor,vec3(.78,.84,.86),(-uPhaseShift)*.52):uFogColor;
        gl_FragColor=vec4(vVertexAO<0.?uLitColor:mix(col,fogTint,haze),uOpacity);
        ${output}
      }
    `,
  })
}

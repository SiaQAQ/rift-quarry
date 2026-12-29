import * as T from 'three'
import { clock, output, sonarOrigin, sonarRadius, sonarAlpha } from './HandcraftedCelRockShader'
import { GEM_IDS } from '../types/contracts'

export const nodeStates = () => Array.from({ length: 8 }, () => new T.Vector4(0, 0, 1, 0))
export const nodePhases = () => Array.from({ length: 8 }, () => new T.Vector4(0, 1, 0, 0))
/** x=buriedCrust (0..1), y=sonarHighlight (0..1), z=rarityTier (0..3), w=tugTension (0..1) */
export const nodeBuried = () => Array.from({ length: 8 }, () => new T.Vector4(0, 0, 0, 0))
export const nodeTransform = `
  uniform float uTime;
  attribute float aNodeIndex;
  attribute vec3 aNodeCenter;
  uniform vec4 uNodeState[8];
  uniform vec4 uNodePhase[8];
  uniform vec4 uNodeBuried[8];
  vec3 moveNode(vec3 p,vec4 state,vec4 phase,vec4 buried){
    vec3 shake=vec3(sin(uTime*99.),cos(uTime*83.),0.)*(state.y+buried.w*.038);
    float squash=state.x*(.18*cos((1.-state.x)*8.)+.05);
    float vis=mix(.46,1.,phase.y);
    float buryScale=mix(1.,.64,buried.x);
    float surge=1.+.1*phase.w*step(3.5,phase.x)+.08*buried.w*sin(uTime*26.);
    vec3 impact=vec3(1.+squash*.76,1.-squash,1.+squash*.51)*vis*buryScale*surge;
    return aNodeCenter+(p-aNodeCenter)*state.z*impact+shake;
  }
`

// Each stone carries its own local coordinates, including in the batched cave.
export function HeroCrystalShader(state = nodeStates(), phase = nodePhases(), buried = nodeBuried()) {
  return new T.ShaderMaterial({
    name: 'HeroCrystalShader',
    uniforms: {
      uTime: clock,
      uNodeState: { value: state },
      uNodePhase: { value: phase },
      uNodeBuried: { value: buried },
      uSonarOrigin: sonarOrigin,
      uSonarRadius: sonarRadius,
      uSonarAlpha: sonarAlpha,
      uMineralTint: { value: new T.Vector4(1, 1, 1, 0) },
      uShiny: { value: 0 },
    },
    vertexShader: `
      ${nodeTransform}
      attribute vec3 core, edge, axis;
      attribute float kind;
      #ifdef USE_INSTANCING
        attribute vec3 aLoot;
      #endif
      varying vec3 vWorld, N, p, facets;
      varying vec3 vHit;
      varying vec4 vPhase, vBuried;
      varying float gem,alpha,vShiny;
      void main(){
        vec4 state=uNodeState[int(aNodeIndex)];
        vec4 ph=uNodePhase[int(aNodeIndex)];
        vec4 bur=uNodeBuried[int(aNodeIndex)];
        float glow=step(2.,state.w)*(.105+.07*sin(uTime*2.8))+step(1.,mod(state.w,2.))*.36;
        vHit=vec3(state.x,fract(state.w),glow);
        vPhase=ph;
        vBuried=bur;
        mat3 basis=mat3(modelMatrix);
        vec3 local=moveNode(position,state,ph,bur);
        gem=kind;
        alpha=1.;
        vShiny=0.;
        #ifdef USE_INSTANCING
          local=(instanceMatrix*vec4(position,1.)).xyz;
          basis*=mat3(instanceMatrix);
          gem=aLoot.x;
          vHit=vec3(0.,0.,min(1.,aLoot.y)*.35);
          vShiny=step(1.5,aLoot.y);
          vPhase=vec4(0.,1.,0.,0.);
          vBuried=vec4(0.,0.,0.,0.);
          alpha=aLoot.z;
        #endif
        #ifdef BEACON
          float a=uTime*.82+aNodeIndex*2.;
          mat3 spin=mat3(cos(a),0.,sin(a), 0.,1.,0., -sin(a),0.,cos(a));
          local=spin*(local-aNodeCenter)+aNodeCenter+vec3(0.,.024*sin(a*2.),0.);
          basis*=spin;
        #endif
        vWorld=(modelMatrix*vec4(local,1.)).xyz;
        N=normalize(basis*normal);
        // Express the virtual interior in a per-eye basis even at a side view.
        vec3 vertical=normalize(basis*axis);
        vec3 eye=normalize(cameraPosition-vWorld);
        vec3 across=cross(vertical,eye);
        if(dot(across,across)<.01){
          vec3 reference=abs(eye.x)<.8?vec3(1.,0.,0.):vec3(0.,1.,0.);
          across=cross(reference,eye);
        }
        across=normalize(across);
        vec3 q=basis*core/max(.000001,length(basis[0]));
        p=vec3(dot(q,across),dot(q,cross(eye,across)),dot(q,eye));
        facets=edge;
        gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
      }
    `,
    fragmentShader: `
      varying vec3 vWorld, N, p, facets;
      varying vec3 vHit;
      varying vec4 vPhase, vBuried;
      varying float gem,alpha,vShiny;
      uniform float uTime, uShiny, uSonarRadius, uSonarAlpha;
      uniform vec3 uSonarOrigin;
      uniform vec4 uMineralTint;
      float hash(vec2 p){
        vec3 p3=fract(p.xyx*vec3(.1031,.103,.0973));
        p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      float crossLight(vec2 d){
        d=abs(d);
        return exp(-8.*length(d))+.75*exp(-48.*min(d.x,d.y)-3.8*max(d.x,d.y));
      }
      float stars(vec2 p,float density){
        vec2 cell=floor(p);
        float k=hash(cell);
        vec2 q=fract(p)-.25-.5*vec2(hash(cell+7.),hash(cell-2.));
        return step(1.-density,k)*(.6+.4*sin(12.*k+uTime*1.6))*crossLight(q*2.7);
      }
      void main(){
        vec3 viewDir=normalize(cameraPosition-vWorld);
        vec3 ray=refract(-viewDir,N,0.72);
        vec3 l=normalize(vec3(-.5,.75,.45));
        float spec=dot(reflect(-l,N),viewDir);
        float glint=smoothstep(0.88,0.96,spec);
        float fres=pow(1.-clamp(dot(N,viewDir),0.,1.),2.);
        float f=clamp(.45+.44*dot(l,N)+.2*sin(17.*N.y+5.*N.x),.0,1.);
        vec2 uv=p.xy+ray.xy*.54;
        float t=uTime*.32;
        float r=length(uv);
        float belly=1.-smoothstep(.15,1.1,r);
        vec3 pearl=.5+.5*cos(vec3(0.,2.1,4.2)+uv.x*3.+uv.y*5.+t+ray.x*4.);
        vec3 col;
        float spark=stars(uv*5.,.2);
        if(gem<.5){
          col=mix(vec3(.31,.52,.79),vec3(.88,.96,1.),f);
          col+=pearl*.21-.155+belly*.085;
        }else if(gem<1.5){
          float honey=pow(max(0.,dot(-l,N)),1.6);
          col=mix(vec3(.71,.295,.12),vec3(1.,.84,.37),f);
          col+=vec3(.19,.17,.04)*(honey+belly)+vec3(.05,.07,.07)*sin(9.*uv.y+uv.x*5.+t);
          spark+=crossLight(uv*1.75);
        }else if(gem<2.5){
          float theta=atan(uv.y,uv.x+.0001)+r*5.7-t;
          float cloud=.5+.5*sin(3.*theta+sin(uv.y*12.+t)*.48);
          float spiral=pow(cloud,3.)*belly;
          col=mix(vec3(.225,.135,.415),vec3(.72,.49,.89),f);
          col+=vec3(.31,.24,.31)*(spiral+belly*.29)+vec3(.51,.5,.5)*exp(-9.*r);
          spark+=stars(uv*7.,.5);
        }else if(gem<3.5){
          float wave=uv.y-0.36*sin(3.9*uv.x+t*1.7)-0.07*sin(8.*uv.x-t);
          float band=exp(-abs(wave)*6.)+.45*exp(-abs(wave+.26)*14.);
          col=mix(vec3(.04,.345,.39),vec3(.4,.91,.77),f);
          col+=vec3(.27,.37,.31)*(band+.33*belly)+vec3(.07,.08,.08)*sin(uv.x*35.+t)*band;
        }else if(gem<4.5){
          col=mix(vec3(.09,.13,.34),vec3(.35,.5,.89),f);
          col+=vec3(.19,.12,.27)*belly*(1.+sin(6.*uv.y-3.*uv.x+t))*.56;
          spark+=stars((p.xy+.91*ray.xy)*3.1,.55)+.65*stars((p.xy+ray.xy*.28)*8.7,.42);
          spark+=crossLight((uv+vec2(.21,-.16))*1.6);
        }else{
          col=mix(vec3(.41,.55,.72),vec3(.94,.91,.89),f);
          col+=pearl*.19-.107+belly*.086;
          col=mix(col,vec3(.99,.97,.94),.35*belly);
        }
        if(uMineralTint.w>.01){
          col=mix(col,uMineralTint.rgb*(.65+.45*f),uMineralTint.w);
        }
        float shinyAmt=max(uShiny,vShiny);
        if(shinyAmt>.5){
          vec3 irid=.55+.45*cos(vec3(0.,2.0,4.1)+uv.x*4.5-uv.y*3.5+uTime*1.4);
          col=mix(col,mix(irid,vec3(1.,.94,.76),.42),.28+.24*fres);
          spark+=.35*stars(uv*9.+uTime*.2,.42);
        }
        vec3 bary=smoothstep(vec3(.0),1.2*fwidth(facets),facets);
        float seam=1.-min(bary.x,min(bary.y,bary.z));
        // V2 dual-phase visual language:
        // x: trait (1=day_only, 2=night_only, 3=dual_shell, 4=tide_flash)
        // y: phaseActive (0=dormant, 1=vulnerable/active)
        // z: shellIntact (1=frost shell on dual_shell)
        // w: specialPulse (tide flash or discovered peek secret)
        float trait=vPhase.x;
        float isLive=vPhase.y;
        float shell=vPhase.z;
        float pulse=vPhase.w;
        if(trait>.5){
          if(isLive<.5){
            // Dormant phase: muted cool stone mist so players clearly see which light phase unlocks it.
            vec3 dormant=trait<1.5?vec3(.42,.47,.56):trait<2.5?vec3(.35,.43,.58):vec3(.38,.48,.58);
            col=mix(dormant,col,.28);
            spark*=.18;
          }else{
            if(trait>1.5 && trait<2.5){
              // Night-only fluorescent vein glow in darkness.
              float fluor=.5+.5*sin(uTime*3.6+p.y*7.+p.x*5.);
              col=mix(col,vec3(.44,.94,.96),.24+.22*fres+.14*fluor);
              spark+=.35*fluor;
            }else if(trait>3.5){
              // Tide-flash surge: golden-aqua harmonic radiance.
              float wave=.5+.5*sin(uTime*6.2+p.y*9.);
              col=mix(col,mix(vec3(1.,.86,.45),vec3(.45,.96,.95),wave),.28+.24*pulse);
              spark+=.45*pulse;
            }
          }
          if(shell>.5){
            // Dual-shell frost crust: pale icy-gold crystalline armor awaiting sunlit melt.
            float frostBand=smoothstep(-.25,.55,p.y+.18*sin(p.x*11.));
            vec3 frostCol=isLive>.5?vec3(.96,.94,.82):vec3(.68,.78,.88);
            col=mix(col,frostCol,.48*frostBand+.24*seam+.18*fres);
          }
        }
        if(pulse>.5 && trait<.5){
          // Discovered blind-spot peek treasure golden shimmer.
          col=mix(col,vec3(1.,.9,.56),.18+.22*fres);
        }
        col=mix(col,vec3(1.,.986,.97),clamp(.42*glint+.38*fres+.15*seam+spark,0.,1.));
        float fissure=1.-smoothstep(.006,.026,abs(p.x+.21*p.y+.078*sin(p.y*13.)+.02*sin(p.y*32.)));
        // Stage A: Buried matte rock-crust cloak + Sonar X-ray rarity contour + Tug-of-War tension glow!
        float buriedAmt=vBuried.x;
        float sonarLit=vBuried.y;
        float rarity=vBuried.z;
        float tug=vBuried.w;
        vec3 rarityCol=rarity>2.5?vec3(1.,.84,.38):rarity>1.5?vec3(.82,.56,1.):rarity>.5?vec3(.44,.94,.96):vec3(.62,.92,.78);
        if(buriedAmt>.02){
          vec3 crust=mix(vec3(.28,.35,.44),vec3(.48,.56,.62),smoothstep(.25,.75,f));
          float leak=fissure*(.25+.75*sonarLit+(1.-buriedAmt)*.55);
          col=mix(col,crust,buriedAmt*(.86-leak*.55));
          col=mix(col,rarityCol,clamp(leak*.82+sonarLit*(.38*fres+.32*seam),0.,.92));
        }else if(sonarLit>.01){
          col=mix(col,rarityCol,clamp(sonarLit*(.34*fres+.22*seam),0.,.75));
        }
        if(uSonarAlpha>.005){
          float sBand=exp(-abs(length(vWorld-uSonarOrigin)-uSonarRadius)*8.5)*uSonarAlpha;
          col=mix(col,rarityCol,clamp(sBand*.82,0.,.88));
        }
        if(tug>.02){
          float tugPulse=.55+.45*sin(uTime*16.+p.y*8.);
          col=mix(col,mix(vec3(.42,.96,.98),vec3(1.,.84,.42),tug),clamp(tug*(.42+.38*fres)*tugPulse,0.,.88));
        }
        float crack=vHit.y*(.66*fissure+.36*seam);
        col=mix(col,vec3(1.,.985,.88),min(.94,vHit.x*.99+crack+vHit.z*(.63+.67*fres)));
        gl_FragColor=vec4(clamp(col,.05,1.),alpha);
        ${output}
      }
    `,
    userData: { gems: GEM_IDS },
  })
}

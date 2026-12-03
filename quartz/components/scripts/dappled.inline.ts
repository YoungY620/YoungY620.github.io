(function(){var je=`
  attribute vec2 position;
  varying vec2 vUv;
  void main() {
    vUv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`,Me=`#extension GL_OES_standard_derivatives : enable
  precision highp float;
  #define MAXSEG 1024         // loop ceiling; actual count is uSegCount
  uniform sampler2D uSegTex; // L-system segments packed as RGBA8 (16-bit), 3 texels/seg
  uniform float uPosScale;   // decode: pos = raw * uPosScale - 1.0
  uniform float uWidScale;   // decode: width = raw * uWidScale
  uniform int uSegCount;     // number of live segments
  uniform vec2 uLeafGrad;    // canopy gradient dir in uv space (toward the origin sides)
  uniform float uLeafFall;   // ramp strength of leaf cover along the gradient
  uniform float uLeafFollow; // 0 = uniform leaf depth, 1 = leaf depth tracks branches
  uniform float uTrunkCount; // 0, 1, or 2 decorative trunks
  uniform vec2 uTrunkX;      // their x positions (uv space)
  uniform float uTrunkW;     // trunk half-width (uv space), seeded thin
  uniform float uTime;       // real seconds (slow canopy drift)
  uniform vec2 uDisp[4];     // per-layer cumulative sway displacement
  uniform vec2 uResolution;
  uniform vec3 uColorA;      // lit wall
  uniform vec3 uColorMid;    // glow (transition zones)
  uniform vec3 uColorB;      // shadow
  uniform float uContrast;
  uniform float uCenter;
  uniform float uGoldLo;
  uniform float uGoldHi;
  uniform float uCanopy;
  uniform vec4 uLayerOn;     // per-layer enable
  uniform vec4 uBlur;        // per-layer blur (distance): 0 sharp+dark -> 1 soft+faint
  uniform float uDither;     // 1 dithered, 0 hard
  uniform vec2 uSeed;        // random per-load offset into the noise field
  uniform float uParallax;   // -1..1 (mouse x / device tilt); shifts layers by depth
  uniform vec3 uFloor;       // per-layer floor top range (trunk, thick, thin); floor = blur^2 * top
  varying vec2 vUv;

  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p){
    float v = 0.0, a = 0.55;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.02 + 7.0; a *= 0.5; }
    return v;
  }
  // ridged noise -> thin filament ridges (branch-like)
  float ridged(vec2 p){ return 1.0 - abs(2.0 * noise(p) - 1.0); }
  float ridgedFbm(vec2 p){
    float v = 0.0, a = 0.6;
    for (int i = 0; i < 4; i++) { v += a * ridged(p); a *= 0.5; p = p * 1.97 + 3.3; }
    return v;
  }
  // unpack a 16-bit value stored across two RGBA8 channels ([0,1] each)
  float dec16(vec2 c){ return (c.x * 255.0 * 256.0 + c.y * 255.0) / 65535.0; }
  // shadow from the L-system branch segments (grown CPU-side, packed into a texture;
  // segments are tapered capsules in buv space, x: 0..aspect, y: 0..1). we also grab
  // the local limb radius at the nearest point so thin limbs dither.
  // returns (signed distance to nearest limb surface, blended local depth). shared
  // by the branch shadow and the leaf layer so we only walk the segments once.
  vec2 branchField(vec2 buv){
    buv.x += uParallax * 0.04;
    buv += uDisp[1] * 0.5; // wind sway
    float d1 = 1e9, d2 = 1e9;     // nearest + runner-up limb distance
    float dep1 = 0.0, dep2 = 0.0; // ...and their depths
    float rowScale = 1.0 / float(MAXSEG);
    for (int i = 0; i < MAXSEG; i++){
      if (i >= uSegCount) break;
      float row = (float(i) + 0.5) * rowScale;
      vec4 t0 = texture2D(uSegTex, vec2(0.5 / 4.0, row)); // x0,y0
      vec4 t1 = texture2D(uSegTex, vec2(1.5 / 4.0, row)); // x1,y1
      vec4 t2 = texture2D(uSegTex, vec2(2.5 / 4.0, row)); // w0,w1
      vec2 a = vec2(dec16(t0.rg), dec16(t0.ba)) * uPosScale - 1.0;
      vec2 bb = vec2(dec16(t1.rg), dec16(t1.ba)) * uPosScale - 1.0;
      vec2 pa = buv - a, ba = bb - a;
      float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
      float r = mix(dec16(t2.rg), dec16(t2.ba), h) * uWidScale;
      float dist = length(pa - ba * h) - r;
      if (dist < d2) {
        float dep = dec16(texture2D(uSegTex, vec2(3.5 / 4.0, row)).rg);
        if (dist < d1) { d2 = d1; dep2 = dep1; d1 = dist; dep1 = dep; }
        else { d2 = dist; dep2 = dep; }
      }
    }
    // depth from the nearest limb alone is piecewise-constant: it partitions
    // the frame into voronoi plates around each segment, and every plate
    // boundary prints as a seam (a jump in penumbra width, umbra darkness, and
    // the leaf softness/floor that follow depth). blend the two nearest depths
    // across the equidistance locus so the depth field is continuous.
    float t = clamp(0.5 + 0.5 * (d2 - d1) / 0.12, 0.0, 1.0);
    return vec2(d1, mix(dep2, dep1, t));
  }
  // penumbra: the shadow darkens across a band whose half-width grows with the
  // caster's distance (depth). a thick limb is wider than the band, so its core
  // reaches full umbra while the edges lighten; a thin twig is narrower than the
  // band, so its penumbras overlap and it never fully darkens (dithers on its own).
  float branchShadow(float d, float nearDepth){
    float pen = 0.006 + nearDepth * 0.06;
    float shadow = 1.0 - smoothstep(-pen, pen, d); // 1 deep inside -> 0 outside
    float umbra = mix(0.03, 0.34, nearDepth); // far limbs' deepest shadow is fainter
    return mix(1.0, umbra, shadow);
  }
  // foliage: blobby noise. blur -> softer penumbra + fainter shadow. cover (0..1)
  // biases density: high near the scene's canopy origin, sparse in the open area.
  float leafLayer(vec2 buv, float scale, vec2 disp, float b, vec2 seed, float cover){
    buv.x += uParallax * (0.15 + b) * 0.1; // depth-based parallax (far layers shift more)
    vec2 p = buv * scale + disp + seed;
    float soft = 0.05 + b * 0.30;
    float floorT = b * 0.38;
    float thr = mix(0.85, 0.48, cover); // low cover -> high threshold -> few leaves
    float s = smoothstep(thr + soft, thr - soft, fbm(p));
    return mix(1.0, floorT, s);
  }
  // branches: domain-warped, anisotropic ridged noise read as wandering limbs.
  // higher thick -> thinner branches; blur -> softer + fainter shadow.
  float branchLayer(vec2 buv, float scale, vec2 disp, float thick, float b, vec2 seed, float topRange){
    buv.x += uParallax * (0.15 + b) * 0.1; // depth-based parallax
    vec2 p = buv * scale + disp + seed;
    p += (vec2(noise(p * 0.5 + 2.1), noise(p * 0.5 + 8.7)) - 0.5) * 0.8; // gentle wander, not swirly ribbons
    mat2 R = mat2(0.86, -0.51, 0.51, 0.86);
    float r = ridgedFbm(R * p * vec2(1.0, 0.35)); // anisotropy = longer, connected limbs
    float soft = 0.03 + b * 0.22;
    float s = smoothstep(thick, thick + soft, r); // 1 on the ridge (wood)
    float floorT = b * b * topRange; // shadow fades with distance^2 toward topRange
    return mix(1.0, floorT, s);
  }
  // decorative thick trunk(s): 0-2 near-vertical solid bands. count and x-positions
  // are decided CPU-side (uTrunkCount, uTrunkX) so they're rare and sit near the
  // scene's focus column. fixed-width, so they can't blow up into a slab. uv-space.
  float trunkLayer(vec2 uv, float thick, float b, float topRange){
    if (uTrunkCount < 0.5) return 1.0; // no trunk this scene
    float lean = (noise(vec2(uTrunkX.x * 41.0, uv.y * 0.6)) - 0.5) * 0.06; // gentle wobble
    float x = uv.x + lean + uParallax * 0.015;
    float halfw = uTrunkW; // seeded width (CPU-side, biased thin)
    float d = abs(x - uTrunkX.x);
    if (uTrunkCount > 1.5) d = min(d, abs(x - uTrunkX.y));
    float s = 1.0 - smoothstep(halfw, halfw + 0.02 + b * 0.1, d);
    float floorT = b * b * topRange;
    return mix(1.0, floorT, s);
  }
  float bayer4(vec2 c){
    int x = int(mod(c.x, 4.0));
    int y = int(mod(c.y, 4.0));
    int i = x + y * 4;
    float t = 5.0;
    if (i==0) t=0.0; else if (i==1) t=8.0; else if (i==2) t=2.0; else if (i==3) t=10.0;
    else if (i==4) t=12.0; else if (i==5) t=4.0; else if (i==6) t=14.0; else if (i==7) t=6.0;
    else if (i==8) t=3.0; else if (i==9) t=11.0; else if (i==10) t=1.0; else if (i==11) t=9.0;
    else if (i==12) t=15.0; else if (i==13) t=7.0; else if (i==14) t=13.0;
    return (t + 0.5) / 16.0;
  }

  void main(){
    vec2 uv = vUv;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 buv = vec2(uv.x * aspect, uv.y);
    float t = uTime;

    // walk the L-system segments once; reuse the field for branches AND leaves
    vec2 bf = branchField(buv); // (signed dist, depth) of the nearest limb
    // rare decorative thick trunk(s), count/positions decided CPU-side
    float l0 = mix(1.0, trunkLayer(uv, 0.45, uBlur.x, uFloor.x), uLayerOn.x);
    float l1 = mix(1.0, branchShadow(bf.x, bf.y), uLayerOn.y);
    float l2 = 1.0;
    // leaf cover ramps along the scene gradient: dense on the branch-origin side(s),
    // sparse on the open side (uv-0.5 projected onto the gradient direction)
    float leafCover = clamp(0.55 + dot(uLeafGrad, uv - 0.5) * uLeafFall, 0.12, 1.0);
    // leaf depth follows the nearby branch (sitting just beyond the twigs) so foliage
    // softens/fades with the limbs it hangs from instead of being one flat plane
    float leafDepth = mix(uBlur.w, clamp(bf.y + 0.2, 0.0, 1.0), uLeafFollow);
    float l3 = mix(1.0, leafLayer(buv, 11.0, uDisp[3], leafDepth, uSeed + vec2(13.0, 89.0), leafCover), uLayerOn.w);

    // canopy glow: higher frequency so several blotches always fit the frame
    // (the frame mean can't wander far from 0.5 -> no whole-frame dim-out into
    // mush or shadow), and a wide smoothstep band that fbm rarely exits, so the
    // field never sits on a 0/1 plateau whose clamped contour is a straight line
    float canopy = smoothstep(0.15, 0.85, fbm(buv * 0.7 + vec2(t * 0.01, 19.0) + uSeed + vec2(101.0, 57.0)));
    // multiplicative so opaque wood stays opaque (additive bias was lifting the
    // trunk into the dithered mid-tones); only modulates light that gets through
    float modulate = 1.0 + (canopy - 0.5) * uCanopy + (1.0 - uv.y) * 0.10 - uv.x * 0.05;

    float light = pow(l0 * l1 * l2 * l3, 0.6) * 1.3 * modulate;
    light = clamp((light - 0.5) * uContrast + uCenter, 0.0, 1.0);

    // 2-tone ordered dither; gold only where tone is mid AND it's an actual
    // light/dark edge (the penumbra rim), not flat interiors.
    float bayer = uDither > 0.5 ? bayer4(gl_FragCoord.xy) : 0.5;
    float bayerG = uDither > 0.5 ? bayer4(gl_FragCoord.xy + vec2(2.0, 1.0)) : 0.5;
    float lit = step(bayer, light);
    float goldMix = smoothstep(uGoldLo, uGoldHi, light) * smoothstep(0.015, 0.1, fwidth(light));
    float darkIsGold = step(bayerG, goldMix);
    vec3 dark = darkIsGold > 0.5 ? uColorMid : uColorB;
    vec3 col = lit > 0.5 ? uColorA : dark;
    gl_FragColor = vec4(col, 1.0);
  }
`;function Ne(te){let le=te.trim().replace("#","");le.length===3&&(le=le[0]+le[0]+le[1]+le[1]+le[2]+le[2]);let C=parseInt(le.slice(0,6),16);return[(C>>16&255)/255,(C>>8&255)/255,(C&255)/255]}function we(te){let le=getComputedStyle(document.documentElement).getPropertyValue(te);return le&&le.trim().startsWith("#")?Ne(le):[0,0,0]}function Ce(te,le){let C=parseFloat(getComputedStyle(document.documentElement).getPropertyValue(te));return isNaN(C)?le:C}function _(te){return we(te).map(le=>Math.round(le*255)).join(",")}function Le(te){let le=getComputedStyle(te),C=parseFloat(le.paddingLeft)+parseFloat(le.paddingRight),M=parseFloat(le.paddingTop)+parseFloat(le.paddingBottom);return[Math.max(1,te.clientWidth-C),Math.max(1,te.clientHeight-M)]}function Ze(te){let le=document.createElement("canvas");le.className="dappled-canvas",te.appendChild(le);let C=le.getContext("webgl",{antialias:!1,alpha:!1});if(!C){console.error("[dappled-light] no WebGL");return}C.getExtension("OES_standard_derivatives");let M=(L,K)=>{let I=C.createShader(L);return C.shaderSource(I,K),C.compileShader(I),C.getShaderParameter(I,C.COMPILE_STATUS)||console.error("[dappled-light] shader:",C.getShaderInfoLog(I)),I},ne=C.createProgram();C.attachShader(ne,M(C.VERTEX_SHADER,je)),C.attachShader(ne,M(C.FRAGMENT_SHADER,Me)),C.linkProgram(ne),C.getProgramParameter(ne,C.LINK_STATUS)||console.error("[dappled-light] link:",C.getProgramInfoLog(ne)),C.useProgram(ne);let ye=C.createBuffer();C.bindBuffer(C.ARRAY_BUFFER,ye),C.bufferData(C.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),C.STATIC_DRAW);let ge=C.getAttribLocation(ne,"position");C.enableVertexAttribArray(ge),C.vertexAttribPointer(ge,2,C.FLOAT,!1,0,0);let Y=L=>C.getUniformLocation(ne,L),se={uTime:Y("uTime"),uDisp:Y("uDisp[0]"),uResolution:Y("uResolution"),uColorA:Y("uColorA"),uColorMid:Y("uColorMid"),uColorB:Y("uColorB"),uContrast:Y("uContrast"),uCenter:Y("uCenter"),uGoldLo:Y("uGoldLo"),uGoldHi:Y("uGoldHi"),uCanopy:Y("uCanopy"),uLayerOn:Y("uLayerOn"),uBlur:Y("uBlur"),uDither:Y("uDither"),uSeed:Y("uSeed"),uParallax:Y("uParallax"),uFloor:Y("uFloor"),uSegTex:Y("uSegTex"),uPosScale:Y("uPosScale"),uWidScale:Y("uWidScale"),uSegCount:Y("uSegCount"),uLeafGrad:Y("uLeafGrad"),uLeafFall:Y("uLeafFall"),uLeafFollow:Y("uLeafFollow"),uTrunkCount:Y("uTrunkCount"),uTrunkX:Y("uTrunkX"),uTrunkW:Y("uTrunkW")};C.uniform2f(se.uSeed,Math.random()*100,Math.random()*100);let q={contrast:1.6,center:Ce("--komorebi-center",.38),goldLo:.45,goldHi:.7,canopy:1,dither:1,layerOn:[1,1,0,1],blur:[0,.12,.35,.45],floor:[.1,.4,.7],sensitivity:5,rest:.35,gustSpeed:1},D=1024,ke=4,_e=.1,Fe=new Uint8Array(ke*D*4),et=0,Ae=12,Xe=0,ot=1,qe=0,vt=.5,lt=.5,ft=.018,xt=C.createTexture();C.bindTexture(C.TEXTURE_2D,xt),C.texParameteri(C.TEXTURE_2D,C.TEXTURE_MIN_FILTER,C.NEAREST),C.texParameteri(C.TEXTURE_2D,C.TEXTURE_MAG_FILTER,C.NEAREST),C.texParameteri(C.TEXTURE_2D,C.TEXTURE_WRAP_S,C.CLAMP_TO_EDGE),C.texParameteri(C.TEXTURE_2D,C.TEXTURE_WRAP_T,C.CLAMP_TO_EDGE);let Mt=Math.floor(Math.random()*1e9),R={sceneType:-1,trunkCount:-1,leafBias:1.4,leafFollow:.6,rootOffset:.9,nTrees:6,trunkWidth:.035,lenRatio:16,maxLen:.4,curl:.3,split3:.3,forkProb:.7,depthDrift:.4,leader:.618,golden:1,conserve:.95,endPx:.5},tt=L=>()=>{L|=0,L=L+1831565813|0;let K=Math.imul(L^L>>>15,1|L);return K=K+Math.imul(K^K>>>7,61|K)^K,((K^K>>>14)>>>0)/4294967296},He=()=>{let L=bt/Math.max(kt,1),K=kt,I=tt(Mt),Oe=[],nt=R.endPx/(2*K),Ie=($e,Ue,Ve)=>Math.max(Ue,Math.min(Ve,$e)),De=Math.PI*(3-Math.sqrt(5)),Lt=2/(1+Math.sqrt(5)),Je=($e,Ue)=>Math.min(.98,Math.max(.02,$e+(I()-.5)*Ue)),it=($e,Ue,Ve,Ot,Ut,Bt,Vt)=>{if(Ot<nt||Oe.length>=D)return;let er=Math.min(Ot*R.lenRatio,R.maxLen)*(.85+I()*.3),Jt=Ve+Ut+(I()-.5)*.05,tr=$e+Math.cos(Jt)*er,qt=Ue+Math.sin(Jt)*er,yt=Ot*.97;Oe.push([$e,Ue,tr,qt,Ot,yt,Vt]);let Ge=yt*yt*R.conserve;if(I()>=R.forkProb){it(tr,qt,Jt,Math.sqrt(Ge),Ut,Bt+De,Je(Vt,R.depthDrift*.25));return}let a=I()<R.split3?3:2,u=Ge*(R.leader*(.92+I()*.16)),y=Math.sqrt(Math.min(Ge,u));it(tr,qt,Jt,y,Ut,Bt+De,Je(Vt,R.depthDrift*.25));let b=Math.max(0,Ge-y*y);for(let A=0;A<a-1;A++){let k=A===a-2?b:b*(.45+I()*.25);b-=k;let O=Math.sqrt(k);if(O<nt)continue;let T=Bt+(A+1)*De,N=R.golden*Math.cos(T)+(1-R.golden)*(I()-.5)*2>=0?1:-1,z=1-Math.min(1,O/Math.max(yt,1e-6)),Z=Jt+N*(.35+z*.55)+(I()-.5)*.15;it(tr,qt,Z,O,(I()-.5)*R.curl,T,Je(Vt,R.depthDrift))}},ut=[{edges:[2],fx:.33,top:!0,gx:0,gy:1},{edges:[2,0],fx:.33,top:!0,gx:-.7,gy:.7},{edges:[2,1],fx:.67,top:!0,gx:.7,gy:.7},{edges:[3,1],fx:.67,top:!1,gx:.7,gy:-.7},{edges:[3,0],fx:.33,top:!1,gx:-.7,gy:-.7}],gt=R.sceneType>=0?Math.min(4,Math.round(R.sceneType)):Math.floor(I()*ut.length),ht=ut[gt];Xe=ht.gx,ot=ht.gy;let mt=I();qe=R.trunkCount>=0?Math.round(R.trunkCount):mt<.2?0:mt<.8?1:2,vt=Ie(ht.fx+(I()-.5)*.25,.05,.95),lt=Ie(ht.fx+(I()-.5)*.5,.05,.95),ft=.008+I()*I()*.03;let Qt=R.rootOffset,ir=($e,Ue)=>{let Ve=.1+Ue*.45,Ot=Ie(ht.fx+(I()-.5)*Ve,.04,.96);if($e===2)return[Ot*L,1+Qt,-Math.PI/2+(I()-.5)*.6];if($e===3)return[Ot*L,-Qt,Math.PI/2+(I()-.5)*.6];let Ut=ht.top?.7:.3,Bt=Ie(Ut+(I()-.5)*Ve,.05,.95);return $e===0?[-Qt,Bt,(I()-.5)*.6]:[L+Qt,Bt,Math.PI+(I()-.5)*.6]},Wt=Math.max(1,Math.round(R.nTrees));for(let $e=0;$e<Wt&&!(Oe.length>=D);$e++){let Ue=ht.edges[$e%ht.edges.length],Ve=Wt>1?$e/(Wt-1):0,Ot=Ie(.12+Ve*.4+(I()-.5)*.1,.04,.95),[Ut,Bt,Vt]=ir(Ue,Ve),er=R.trunkWidth*(1-Ve*.5)*(.9+I()*.2);it(Ut,Bt,Vt,er,(I()-.5)*R.curl,I()*Math.PI*2,Ot)}et=Math.min(Oe.length,D),Ae=L+2;let Ht=($e,Ue)=>{let Ve=Math.max(0,Math.min(65535,Math.round($e*65535)));Fe[Ue]=Ve>>8&255,Fe[Ue+1]=Ve&255};Fe.fill(0);for(let $e=0;$e<et;$e++){let Ue=Oe[$e],Ve=$e*ke*4;Ht((Ue[0]+1)/Ae,Ve),Ht((Ue[1]+1)/Ae,Ve+2),Ht((Ue[2]+1)/Ae,Ve+4),Ht((Ue[3]+1)/Ae,Ve+6),Ht(Ue[4]/_e,Ve+8),Ht(Ue[5]/_e,Ve+10),Ht(Ue[6],Ve+12)}C.bindTexture(C.TEXTURE_2D,xt),C.texImage2D(C.TEXTURE_2D,0,C.RGBA,ke,D,0,C.RGBA,C.UNSIGNED_BYTE,Fe)},wt=we("--komorebi-light"),Ke=we("--komorebi-mid"),ze=we("--komorebi-shadow"),Nt=_("--secondary"),Tt=window.matchMedia("(prefers-reduced-motion: reduce)").matches,dt=2,jt=600,St=180,bt=200,kt=60,Rt=()=>{[jt,St]=Le(te),bt=Math.max(1,Math.round(jt/dt)),kt=Math.max(1,Math.round(St/dt)),le.width=bt,le.height=kt,le.style.width=jt+"px",le.style.height=St+"px",C.viewport(0,0,bt,kt),He()};Rt();let At=new ResizeObserver(()=>{Rt(),Tt&&zt()});At.observe(te);let v=()=>{wt=we("--komorebi-light"),Ke=we("--komorebi-mid"),ze=we("--komorebi-shadow"),q.center=Ce("--komorebi-center",.38),Nt=_("--secondary"),Tt&&zt()};document.addEventListener("themechange",v);let E=q.rest,j=q.rest,G=0,U=0,V=0,W=0,de=0,ve=L=>{let K=L.timeStamp;if(de){let I=K-de;if(I>0){let Oe=Math.hypot(L.clientX-V,L.clientY-W)/I;j=Math.min(1,Math.max(j,Oe/q.sensitivity))}}V=L.clientX,W=L.clientY,de=K,U=(L.clientX/window.innerWidth-.5)*2};window.addEventListener("pointermove",ve,{passive:!0});let Re=L=>{L.gamma!=null&&(U=Math.max(-1,Math.min(1,L.gamma/35)))};window.addEventListener("deviceorientation",Re);let rt=L=>.7+.3*(.65*Math.sin(L*.27*q.gustSpeed)+.35*Math.sin(L*.13*q.gustSpeed+2)),ue=[.97,.22],be=["trunk","branches","(unused)","leaves"],J=[0,.05,.1,.36],re=[0,.03,.08,.42],Ee=[0,.7,1.5,3.2],H=[0,1,2.4,3.9],Se=new Float32Array(8),Pe=document.createElement("div");Pe.className="dappled-debug",Pe.style.display="none";let st=(L,K,I)=>{let Oe=document.createElement("div");Oe.className="dappled-chart";let nt=document.createElement("span");Oe.appendChild(nt);let Ie=document.createElement("canvas");Ie.width=206,Ie.height=30,Oe.appendChild(Ie);let De=Ie.getContext("2d"),Lt=Ie.width,Je=new Float32Array(Lt),it=0;return{wrap:Oe,update:ut=>{Je[it]=ut,it=(it+1)%Lt,nt.textContent=`${L}: ${ut.toFixed(I)}`,De.clearRect(0,0,Lt,Ie.height),De.beginPath();for(let gt=0;gt<Lt;gt++){let ht=Math.min(Je[(it+gt)%Lt],K),mt=Ie.height-1-ht/K*(Ie.height-2);gt===0?De.moveTo(gt,mt):De.lineTo(gt,mt)}De.strokeStyle=`rgb(${Nt})`,De.lineWidth=1,De.stroke()}}},Et=st("fps",80,0),ct=st("wind",1,2);Pe.appendChild(Et.wrap),Pe.appendChild(ct.wrap);let _t=L=>{let K=document.createElement("div");K.className="dappled-debug-h",K.textContent=L,Pe.appendChild(K)},he=(L,K,I,Oe,nt,Ie)=>{let De=document.createElement("label"),Lt=document.createElement("span"),Je=document.createElement("input");Je.type="range",Je.min=String(K),Je.max=String(I),Je.step=String(Oe),Je.value=String(nt());let it=()=>Lt.textContent=`${L}: ${(+Je.value).toFixed(2)}`;it(),Je.addEventListener("input",()=>{Ie(parseFloat(Je.value)),it()}),De.append(Lt,Je),Pe.appendChild(De)},Pt=(L,K,I)=>{let Oe=document.createElement("label");Oe.className="dappled-debug-toggle";let nt=document.createElement("input");nt.type="checkbox",nt.checked=K(),nt.addEventListener("change",()=>I(nt.checked));let Ie=document.createElement("span");Ie.textContent=L,Oe.append(nt,Ie),Pe.appendChild(Oe)},rr=(L,K)=>{let I=document.createElement("button");I.className="dappled-debug-btn",I.textContent=L,I.addEventListener("click",K),Pe.appendChild(I)},We=()=>{He(),Tt&&zt()};_t("wind"),he("cursor sensitivity",1,15,.5,()=>q.sensitivity,L=>q.sensitivity=L),he("resting wind",0,1,.01,()=>q.rest,L=>q.rest=L),he("gust speed",.2,3,.05,()=>q.gustSpeed,L=>q.gustSpeed=L),_t("branches");for(let L=0;L<4;L++){let K=L;K!==2&&(Pt(be[K],()=>q.layerOn[K]>.5,I=>q.layerOn[K]=I?1:0),he(`${be[K]} blur`,0,1,.02,()=>q.blur[K],I=>q.blur[K]=I),K<3&&he(`${be[K]} floor max`,0,1,.02,()=>q.floor[K],I=>q.floor[K]=I),he(`${be[K]} bend`,0,.5,.005,()=>J[K],I=>J[K]=I),he(`${be[K]} flutter`,0,.5,.005,()=>re[K],I=>re[K]=I),he(`${be[K]} flutter spd`,0,5,.1,()=>Ee[K],I=>Ee[K]=I))}_t("tree (L-system)"),rr("reshuffle tree",()=>{Mt=Math.floor(Math.random()*1e9),We()}),he("scene (-1=rand)",-1,4,1,()=>R.sceneType,L=>{R.sceneType=L,We()}),he("root offset",0,1.6,.02,()=>R.rootOffset,L=>{R.rootOffset=L,We()}),he("trunks (-1=rand)",-1,2,1,()=>R.trunkCount,L=>{R.trunkCount=L,We()}),he("leaf bias",0,3,.05,()=>R.leafBias,L=>{R.leafBias=L}),he("leaf follows depth",0,1,.05,()=>R.leafFollow,L=>{R.leafFollow=L}),he("trees",1,12,1,()=>R.nTrees,L=>{R.nTrees=L,We()}),he("trunk width",.02,.09,.002,()=>R.trunkWidth,L=>{R.trunkWidth=L,We()}),he("len / width",4,28,.5,()=>R.lenRatio,L=>{R.lenRatio=L,We()}),he("max seg len",.06,.7,.01,()=>R.maxLen,L=>{R.maxLen=L,We()}),he("curl",0,.8,.02,()=>R.curl,L=>{R.curl=L,We()}),he("P(3 split)",0,1,.05,()=>R.split3,L=>{R.split3=L,We()}),he("fork prob",.3,1,.05,()=>R.forkProb,L=>{R.forkProb=L,We()}),he("depth drift",0,.9,.05,()=>R.depthDrift,L=>{R.depthDrift=L,We()}),he("leader share",.4,.95,.02,()=>R.leader,L=>{R.leader=L,We()}),he("golden phyllotaxis",0,1,.05,()=>R.golden,L=>{R.golden=L,We()}),he("width conserve",.7,1,.01,()=>R.conserve,L=>{R.conserve=L,We()}),he("end thickness px",.5,3,.1,()=>R.endPx,L=>{R.endPx=L,We()}),_t("tone & dither"),Pt("dither",()=>q.dither>.5,L=>q.dither=L?1:0),he("contrast",.5,3,.05,()=>q.contrast,L=>q.contrast=L),he("brightness",.1,.7,.01,()=>q.center,L=>q.center=L),he("gold start",0,.8,.01,()=>q.goldLo,L=>q.goldLo=L),he("gold end",.2,.95,.01,()=>q.goldHi,L=>q.goldHi=L),he("canopy",0,1.5,.05,()=>q.canopy,L=>q.canopy=L),document.body.appendChild(Pe);let Ft=["ArrowUp","ArrowUp","ArrowDown","ArrowDown","ArrowLeft","ArrowRight","ArrowLeft","ArrowRight"],Ct=[],Dt=L=>{Ct.push(L.key),Ct.length>Ft.length&&(Ct=Ct.slice(-Ft.length)),Ct.length===Ft.length&&Ft.every((K,I)=>Ct[I]===K)&&(Pe.style.display=Pe.style.display==="none"?"block":"none",Ct=[])};document.addEventListener("keydown",Dt);let Gt=0,Xt=q.rest,zt=()=>{C.uniform1f(se.uTime,Gt),C.uniform2f(se.uResolution,bt,kt),C.uniform2fv(se.uDisp,Se),C.uniform3f(se.uColorA,wt[0],wt[1],wt[2]),C.uniform3f(se.uColorMid,Ke[0],Ke[1],Ke[2]),C.uniform3f(se.uColorB,ze[0],ze[1],ze[2]),C.uniform1f(se.uContrast,q.contrast),C.uniform1f(se.uCenter,q.center),C.uniform1f(se.uGoldLo,q.goldLo),C.uniform1f(se.uGoldHi,q.goldHi),C.uniform1f(se.uCanopy,q.canopy),C.uniform4f(se.uLayerOn,q.layerOn[0],q.layerOn[1],q.layerOn[2],q.layerOn[3]),C.uniform4f(se.uBlur,q.blur[0],q.blur[1],q.blur[2],q.blur[3]),C.uniform1f(se.uDither,q.dither),C.uniform1f(se.uParallax,G),C.uniform3f(se.uFloor,q.floor[0],q.floor[1],q.floor[2]),C.activeTexture(C.TEXTURE0),C.bindTexture(C.TEXTURE_2D,xt),C.uniform1i(se.uSegTex,0),C.uniform1f(se.uPosScale,Ae),C.uniform1f(se.uWidScale,_e),C.uniform1i(se.uSegCount,et),C.uniform2f(se.uLeafGrad,Xe,ot),C.uniform1f(se.uLeafFall,R.leafBias),C.uniform1f(se.uLeafFollow,R.leafFollow),C.uniform1f(se.uTrunkCount,qe),C.uniform2f(se.uTrunkX,vt,lt),C.uniform1f(se.uTrunkW,ft),C.drawArrays(C.TRIANGLES,0,3)},pt=0,It=!0,Kt=0,Zt=0,$t=L=>{let K=Kt?Math.min(.05,(L-Kt)/1e3):.016;Kt=L,Gt+=K,j=Math.max(q.rest,j*.97),E+=(j-E)*(j>E?.02:.05),G+=(U-G)*.08,Xt=rt(Gt)*E;let I=0;for(let Oe=0;Oe<4;Oe++)I+=Xt*(J[Oe]+re[Oe]*Math.sin(Gt*Ee[Oe]+H[Oe])),Se[2*Oe]=ue[0]*I,Se[2*Oe+1]=ue[1]*I;zt(),Zt+=((K>0?1/K:0)-Zt)*.1,Pe.style.display!=="none"&&(Et.update(Zt),ct.update(Xt)),It&&(pt=requestAnimationFrame($t))},nr=()=>{document.hidden?(It=!1,cancelAnimationFrame(pt)):Tt||(It=!0,Kt=0,pt=requestAnimationFrame($t))};Tt?zt():(pt=requestAnimationFrame($t),document.addEventListener("visibilitychange",nr)),window.addCleanup(()=>{It=!1,cancelAnimationFrame(pt),At.disconnect(),window.removeEventListener("pointermove",ve),window.removeEventListener("deviceorientation",Re),document.removeEventListener("themechange",v),document.removeEventListener("visibilitychange",nr),document.removeEventListener("keydown",Dt),Pe.remove(),C.deleteTexture(xt),C.getExtension("WEBGL_lose_context")?.loseContext(),le.remove()})}document.addEventListener("nav",()=>{let te=document.querySelector(".dappled-scene");!te||te.dataset.init==="true"||(te.dataset.init="true",Ze(te))})})()
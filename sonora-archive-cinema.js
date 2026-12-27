(function(){function g9(){let NQ=window.__SONORA_MODS__;if(!NQ)return!1;if(window.__SONORA_ARCHIVE_LOADED_ENGINES__&&window.__SONORA_ARCHIVE_LOADED_ENGINES__.cinema)return!0;if(!NQ["cinema-scenes-archive-core.js"])NQ["cinema-scenes-archive-core.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{evalVolcanoTerrain:cQ,tileableFbm2D:LQ,tileableRidged2D:_Q}=NQ["cinema-math.js"],{createVolcanicEmberSystem:gQ,createKeplerDebrisSystem:DQ,createDeepStarfield:eQ}=NQ["cinema-particles.js"],{NavierStokesSolver:Y0}=NQ["fluid-solver.js"];function rQ(u){let H=u>>>0;return function UQ(){H|=0,H=H+1831565813|0;let PQ=Math.imul(H^H>>>15,1|H);return PQ=PQ+Math.imul(PQ^PQ>>>7,61|PQ)^PQ,((PQ^PQ>>>14)>>>0)/4294967296}}function wQ({count:u,cloudTex:H,populateFn:UQ,fragmentBody:PQ,uniforms:P={},blending:b=Q.NormalBlending}={}){let I=new Q.PlaneGeometry(1,1),W=new Float32Array(u*3),j=new Float32Array(u*4),U=new Float32Array(u*4);for(let D=0;D<u;D++)UQ(D,W,j,U);I.setAttribute("aOffset",new Q.InstancedBufferAttribute(W,3)),I.setAttribute("aScaleRot",new Q.InstancedBufferAttribute(j,4)),I.setAttribute("aParams",new Q.InstancedBufferAttribute(U,4));let $=new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:b,uniforms:{uCloudTex:{value:H},uTime:{value:0},uSlowTime:{value:0},uIncandescence:{value:0.45},uCoreFlash:{value:0},...P},vertexShader:`attribute vec3 aOffset;
attribute vec4 aScaleRot;
attribute vec4 aParams;
uniform float uTime;
uniform float uSlowTime;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec4 vParams;
varying float vLayer;
varying float vLife;
void main() {
vUv = uv;
vParams = aParams;
vLayer = aScaleRot.w;
vec3 center = aOffset;
float life = 0.5;
float size = aScaleRot.x;
float rot = aScaleRot.y + uSlowTime * aParams.w;
if (aParams.x > 0.001) {
life = fract(aScaleRot.z + uSlowTime * aParams.x);
float swell = 0.65 + pow(life, 0.85) * 2.15;
size *= swell;
center.y += pow(life, 0.88) * aParams.y;
center.x += pow(life, 1.35) * aParams.z + sin(uSlowTime * 0.45 + aScaleRot.z * 9.0) * (1.2 + life * 2.4);
center.z += cos(uSlowTime * 0.35 + aScaleRot.z * 7.0) * (0.8 + life * 1.8);
} else {
float ang = uSlowTime * aParams.y;
float ca = cos(ang);
float sa = sin(ang);
center.xz = mat2(ca, -sa, sa, ca) * center.xz;
center += normalize(center + vec3(0.0001)) * sin(uSlowTime * 0.55 + aScaleRot.z * 6.283) * aParams.z;
life = aScaleRot.z;
}
vLife = life;
float cr = cos(rot);
float sr = sin(rot);
vec2 rotated = mat2(cr, -sr, sr, cr) * (position.xy * size);
vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
vec3 worldPos = center + camRight * rotated.x + camUp * rotated.y;
vWorldPos = worldPos;
gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}`,fragmentShader:`uniform sampler2D uCloudTex;
uniform float uTime;
uniform float uSlowTime;
uniform float uIncandescence;
uniform float uCoreFlash;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec4 vParams;
varying float vLayer;
varying float vLife;
${PQ}
`}),V=new Q.InstancedMesh(I,$,u),Y=new Q.Matrix4;for(let D=0;D<u;D++)V.setMatrixAt(D,Y);return V.instanceMatrix.needsUpdate=!0,V.frustumCulled=!1,{mesh:V,material:$,dispose(){I.dispose(),$.dispose()}}}function zQ(u=256,H=88,UQ=0,PQ=-4.5){let P=new Uint8Array(u*u*4),b=H/u,I=0;for(let j=0;j<u;j++){let U=(j+0.5)/u,$=PQ+(U-0.5)*H;for(let V=0;V<u;V++){let Y=(V+0.5)/u,D=UQ+(Y-0.5)*H,K=cQ(D,$),J=cQ(D+b,$).y-cQ(D-b,$).y,S=cQ(D,$+b).y-cQ(D,$-b).y,_=-J,G=-S,F=Math.hypot(_,G);if(F>0.0001)_=Math.max(-1,Math.min(1,_/(F+0.15))),G=Math.max(-1,Math.min(1,G/(F+0.15)));else{let w=D-UQ,f=$-PQ,l=Math.hypot(w,f)+0.0001;_=w/l*0.45,G=f/l*0.45}let v=K.craterLake>0.08||K.magma>0.14,M=Math.hypot(D-UQ,$-PQ),p=!v&&M>5.8&&K.y>0.6?255:0;P[I++]=p,P[I++]=Math.max(0,Math.min(255,Math.round((_*0.5+0.5)*255))),P[I++]=Math.max(0,Math.min(255,Math.round((G*0.5+0.5)*255))),P[I++]=Math.max(0,Math.min(255,Math.round(Math.min(1,K.craterLake*1.15)*255)))}}let W=new Q.DataTexture(P,u,u,Q.RGBAFormat);return W.wrapS=Q.ClampToEdgeWrapping,W.wrapT=Q.ClampToEdgeWrapping,W.minFilter=Q.LinearFilter,W.magFilter=Q.LinearFilter,W.generateMipmaps=!1,W.needsUpdate=!0,W}function pQ(u,H,UQ={}){let PQ=[],P=(C)=>{return PQ.push(C),C},b=UQ.renderer||null;u.background=new Q.Color(197383),u.fog=new Q.FogExp2(328712,0.0044),u.environment=H.envRT.texture;let I=88,W=P(zQ(256,I,0,-4.5)),j=P(new Y0(b,{profile:"magma",aspect:1,qualityTier:UQ.qualityTier??0,isSoftwareGl:Boolean(UQ.isSoftwareGl),obstacleTex:W,slopeTex:W,baseVelHeight:224,dyeMultiplier:2,jacobiIterations:18})),U=P(new Y0(b,{profile:"storm",aspect:1,qualityTier:UQ.qualityTier??0,isSoftwareGl:Boolean(UQ.isSoftwareGl),baseVelHeight:128,dyeMultiplier:1.5,jacobiIterations:14})),$=(C,s,qQ,QQ,O=1)=>{let m=C*0.4,i=(0.72+s*0.95)*O,e=(0.58+qQ*0.72+QQ*0.35)*O;j.resetEmitters(),j.setEmitter(0,{x:0.5+0.014*Math.sin(m*0.9),y:0.5+0.014*Math.cos(m*0.7),radius:0.072,fx:Math.cos(m*0.85)*0.35*e,fy:Math.sin(m*0.75)*0.35*e,temp:1.45+s*0.65,dyeR:1.65*(0.85+s*0.45),dyeG:1.15,dyeB:0,dyeA:1.25,active:1});let XQ=[0.22,1.38,2.55,3.85,5.15];for(let $Q=0;$Q<XQ.length;$Q++){let a=XQ[$Q]+Math.sin(m*0.5+$Q)*0.14,ZQ=0.078;j.setEmitter($Q+1,{x:0.5+Math.cos(a)*0.078,y:0.5+Math.sin(a)*0.078,radius:0.044,fx:Math.cos(a)*1.12*i,fy:Math.sin(a)*1.12*i,temp:1.25+s*0.58,dyeR:1.42*(0.82+s*0.45),dyeG:0.85,dyeB:0,dyeA:0.95,active:1})}U.resetEmitters(),U.setEmitter(0,{x:0.46+0.045*Math.sin(m*0.8),y:0.14,radius:0.095,fx:(0.48+0.25*Math.sin(m*0.6))*e,fy:(1.55+s*0.75)*i,temp:1.35+s*0.65,dyeR:1.45,dyeG:0.95+s*0.45,dyeB:0,dyeA:1,active:1}),U.setEmitter(1,{x:0.55+0.05*Math.cos(m*0.7),y:0.28,radius:0.085,fx:(0.82+0.3*Math.cos(m*0.9))*e,fy:(1.15+qQ*0.55)*i,temp:1.05+qQ*0.45,dyeR:1.15,dyeG:0.72,dyeB:0,dyeA:0.85,active:1})},V=P(new Q.SphereGeometry(280,48,32)),Y=P(new Q.ShaderMaterial({side:Q.BackSide,depthWrite:!1,uniforms:{uIncandescence:{value:0.45},uLightning:{value:0}},vertexShader:`varying vec3 vDir;
void main() {
vDir = normalize(position);
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`uniform float uIncandescence;
uniform float uLightning;
varying vec3 vDir;
void main() {
float h = clamp(vDir.y, -0.2, 1.0);
vec3 zenith = vec3(0.004, 0.007, 0.020);
vec3 midSky = vec3(0.012, 0.009, 0.018);
vec3 horizon = vec3(0.042, 0.011, 0.008);
vec3 col = mix(horizon, midSky, smoothstep(-0.02, 0.24, h));
col = mix(col, zenith, smoothstep(0.18, 0.72, h));
vec3 summitDir = normalize(vec3(0.0, 0.14, -1.0));
float craterGlow = pow(max(0.0, dot(vDir, summitDir)), 7.5);
col += vec3(0.26, 0.052, 0.010) * craterGlow * (0.35 + uIncandescence * 0.55);
col += vec3(0.12, 0.16, 0.34) * uLightning * smoothstep(-0.05, 0.45, h) * 0.38;
gl_FragColor = vec4(col, 1.0);
}`}));u.add(new Q.Mesh(V,Y));let D=P(eQ({count:3200,radius:245,galaxyTilt:0.55}));u.add(D.mesh);let K=200,J=148,S=210,_=128,G=P(new Q.PlaneGeometry(S,_,K,J));G.rotateX(-Math.PI*0.5);let F=G.attributes.position,v=new Float32Array(F.count*3);for(let C=0;C<F.count;C++){let s=F.getX(C),qQ=F.getZ(C),QQ=cQ(s,qQ);F.setY(C,QQ.y),v[C*3]=QQ.magma,v[C*3+1]=QQ.craterLake,v[C*3+2]=QQ.ridge}G.setAttribute("aMagma",new Q.BufferAttribute(v,3)),G.computeVertexNormals();let M={uSlowTime:{value:0},uIncandescence:{value:0.48},uCoreFlash:{value:0},uLightning:{value:0},uNoiseLut:{value:H.noiseLut},uCraterPos:{value:new Q.Vector3(0,9.2,-4.5)},uMagmaScalar:{value:j.scalarTexture},uMagmaNormal:{value:j.normalTexture},uFluidSpan:{value:I}},p=P(new Q.MeshStandardMaterial({color:5130832,map:H.basalt.map,normalMap:H.basalt.normalMap,normalScale:new Q.Vector2(2.1,2.1),roughnessMap:H.basalt.roughnessMap,roughness:0.94,metalness:0.06,envMapIntensity:0.24}));p.onBeforeCompile=(C)=>{Object.assign(C.uniforms,M),C.vertexShader=C.vertexShader.replace("#include <common>",`#include <common>
attribute vec3 aMagma;
varying vec3 vWorldPos;
varying vec3 vMagmaData;`).replace("#include <begin_vertex>",`#include <begin_vertex>
         vMagmaData = aMagma;
         vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`),C.fragmentShader=C.fragmentShader.replace("#include <common>",`#include <common>
uniform float uSlowTime;
uniform float uIncandescence;
uniform float uCoreFlash;
uniform float uLightning;
uniform sampler2D uNoiseLut;
uniform vec3 uCraterPos;
uniform sampler2D uMagmaScalar;
uniform sampler2D uMagmaNormal;
uniform float uFluidSpan;
varying vec3 vWorldPos;
varying vec3 vMagmaData;
vec3 blackbodyRamp(float temp) {
vec3 c0 = vec3(0.012, 0.003, 0.003);
vec3 c1 = vec3(0.52, 0.015, 0.002);
vec3 c2 = vec3(1.55, 0.24, 0.012);
vec3 c3 = vec3(2.85, 1.32, 0.30);
if (temp < 0.34) return mix(c0, c1, temp / 0.34);
if (temp < 0.72) return mix(c1, c2, (temp - 0.34) / 0.38);
return mix(c2, c3, clamp((temp - 0.72) / 0.28, 0.0, 1.0));
}`).replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
vec2 rel = vWorldPos.xz - uCraterPos.xz;
float rDist = length(rel);
vec2 fluidUv = rel / uFluidSpan + 0.5;
float inDomain = step(0.01, fluidUv.x) * step(fluidUv.x, 0.99) * step(0.01, fluidUv.y) * step(fluidUv.y, 0.99);
vec4 cfd = texture2D(uMagmaScalar, clamp(fluidUv, vec2(0.005), vec2(0.995))) * inDomain;
vec3 cfdN = texture2D(uMagmaNormal, clamp(fluidUv, vec2(0.005), vec2(0.995))).xyz * 2.0 - 1.0;
float fluidHeat = clamp(cfd.r * 0.78 + cfd.g * 0.28, 0.0, 1.45);
float fluidShear = clamp(cfd.b, 0.0, 1.8);
vec4 nWarp = texture2D(uNoiseLut, vWorldPos.xz * 0.065 + vec2(0.0, uSlowTime * 0.012));
vec2 flowUv = vWorldPos.xz * 0.11 + cfdN.xy * 0.44 + (nWarp.rg - 0.5) * 0.32;
vec4 nCrust = texture2D(uNoiseLut, flowUv);
vec4 nFine = texture2D(uNoiseLut, vWorldPos.xz * 0.24 - cfdN.xy * 0.24 + (nWarp.gr - 0.5) * 0.18);
float chanMask = smoothstep(0.18, 0.86, max(vMagmaData.x, fluidHeat * 0.85));
float coreStream = pow(chanMask, 1.85) * (0.45 + 0.65 * smoothstep(0.24, 0.82, nCrust.r * 0.55 + nFine.g * 0.45));
float raftEdge = (1.0 - smoothstep(0.03, 0.26 + fluidShear * 0.14, nCrust.b)) * (0.35 + 0.65 * nFine.r) * (1.0 - coreStream * 0.5);
float shearTear = smoothstep(0.12, 0.78, fluidShear) * (0.50 + 0.55 * nFine.g);
float moltenRiver = clamp(coreStream * 0.88 + raftEdge * 0.42 + shearTear * 0.78, 0.0, 1.40);
float lakeMask = smoothstep(0.20, 0.84, vMagmaData.y);
float chanTemp = chanMask * (0.12 + moltenRiver * 0.78 + fluidHeat * 0.44) * (0.78 + uIncandescence * 0.42 + uCoreFlash * 0.30);
float lakeTemp = lakeMask * (0.56 + (0.45 + 0.55 * nCrust.r) * 0.48 + fluidShear * 0.30) * (0.88 + uIncandescence * 0.46 + uCoreFlash * 0.38);
float microVents = smoothstep(0.88, 0.99, nFine.g) * smoothstep(20.0, 5.0, rDist) * 0.22 * uIncandescence;
float finalTemp = clamp(max(max(chanTemp, lakeTemp), microVents), 0.0, 1.22);
vec3 magmaCol = blackbodyRamp(finalTemp) * smoothstep(0.07, 0.22, finalTemp);
float dCrater = length(vWorldPos - uCraterPos);
float bounce = exp(-dCrater * 0.19) * (0.11 + uIncandescence * 0.20 + uCoreFlash * 0.18);
vec3 ridgeBounce = vec3(0.65, 0.10, 0.012) * bounce * (0.20 + vMagmaData.z * 0.85);
vec3 stormFlash = vec3(0.32, 0.42, 0.88) * uLightning * exp(-dCrater * 0.045) * 0.26;
totalEmissiveRadiance += magmaCol + ridgeBounce + stormFlash;`)};let w=new Q.Mesh(G,p);u.add(w);let f=P(new Q.PlaneGeometry(340,58,128,24)),l=f.attributes.position;for(let C=0;C<l.count;C++){let s=l.getX(C),qQ=l.getY(C),QQ=(s+170)/340,O=_Q(QQ,0.35,7,4,211)*18+LQ(QQ,0.65,5,3,73)*8,m=1-0.52*Math.exp(-Math.pow(s/36,2)),i=Math.max(0,(qQ+29)/58);l.setY(C,qQ+O*i*m-5)}f.computeVertexNormals();let x=P(new Q.MeshStandardMaterial({color:460298,roughness:0.97,metalness:0.02,envMapIntensity:0.14})),d=new Q.Mesh(f,x);d.position.set(0,-1.5,-78),u.add(d);let g=new Q.HemisphereLight(2636392,1443588,0.22);u.add(g);let c=new Q.DirectionalLight(7181008,0.68);c.position.set(-48,36,-24),u.add(c);let h=new Q.DirectionalLight(10109982,0.1);h.position.set(22,14,34),u.add(h);let JQ=new Q.PointLight(16727050,24,46,2);JQ.position.set(0,11.4,-4.5),u.add(JQ);let n=new Q.PointLight(11057407,0,75,2);n.position.set(2.2,20,-5),u.add(n);let X=rQ(8821),Z=P(wQ({count:140,cloudTex:H.cloudSpriteA,blending:Q.NormalBlending,uniforms:{uCraterPos:{value:new Q.Vector3(0,9.6,-4.5)},uLightPos:{value:new Q.Vector3(2.2,21,-5)},uLightning:{value:0},uAshScalar:{value:U.scalarTexture},uAshNormal:{value:U.normalTexture}},populateFn:(C,s,qQ,QQ)=>{let O=C>=100,m=X()*Math.PI*2,i=O?2.5+X()*8.5:0.4+X()*3.2;s[C*3]=Math.cos(m)*i,s[C*3+1]=O?17+X()*4.5:8.8+X()*2.2,s[C*3+2]=-4.5+Math.sin(m)*i*0.8,qQ[C*4]=O?9.5+X()*9:5.8+X()*6.5,qQ[C*4+1]=X()*Math.PI*2,qQ[C*4+2]=X(),qQ[C*4+3]=O?1:0,QQ[C*4]=O?0.018+X()*0.016:0.032+X()*0.024,QQ[C*4+1]=O?9+X()*6:18.5+X()*6.5,QQ[C*4+2]=(O?14:7.5)+(X()-0.35)*9,QQ[C*4+3]=(X()-0.5)*0.14},fragmentBody:`uniform vec3 uCraterPos;
uniform vec3 uLightPos;
uniform float uLightning;
uniform sampler2D uAshScalar;
uniform sampler2D uAshNormal;
void main() {
vec2 plumeUv = clamp(vec2(
(vWorldPos.x - uCraterPos.x) / 36.0 + 0.44,
(vWorldPos.y - uCraterPos.y) / 26.0 + 0.08
), vec2(0.01), vec2(0.99));
vec4 cfdAsh = texture2D(uAshScalar, plumeUv);
vec3 cfdAshN = texture2D(uAshNormal, plumeUv).xyz * 2.0 - 1.0;
vec2 warpedUv = clamp(vUv + cfdAshN.xy * 0.055, vec2(0.005), vec2(0.995));
vec4 tex = texture2D(uCloudTex, warpedUv);
float density = tex.a * (0.72 + clamp(cfdAsh.r * 0.42, 0.0, 0.58));
if (density < 0.012) discard;
float lifeFade = smoothstep(0.0, 0.14, vLife) * smoothstep(1.0, 0.58, vLife);
float alpha = density * lifeFade * (vLayer > 0.5 ? 0.46 : 0.62);
vec2 nXY = normalize((tex.rg * 2.0 - 1.0) + cfdAshN.xy * 0.48);
float thickness = tex.b;
vec3 toCrater = uCraterPos - vWorldPos;
float distC = length(toCrater);
float underBias = clamp(0.48 - nXY.y * 0.78 + cfdAsh.b * 0.20, 0.02, 1.0);
float heightFade = exp(-max(0.0, vWorldPos.y - uCraterPos.y) * 0.16);
float craterScatter = exp(-distC * 0.12) * underBias * heightFade * (0.88 + uIncandescence * 0.95 + uCoreFlash * 0.65 + cfdAsh.g * 0.28);
float distL = length(uLightPos - vWorldPos);
float boltScatter = exp(-distL * 0.26) * uLightning * (0.35 + thickness * 0.65);
vec3 ashBase = mix(vec3(0.007, 0.006, 0.009), vec3(0.024, 0.024, 0.032), smoothstep(-0.2, 0.88, nXY.y - nXY.x * 0.45));
vec3 magmaLight = mix(vec3(0.75, 0.09, 0.010), vec3(1.55, 0.42, 0.045), clamp(craterScatter * 1.15, 0.0, 1.0)) * craterScatter * 1.15;
vec3 elecLight = vec3(0.55, 0.68, 1.45) * boltScatter * 0.62;
vec3 col = ashBase + min(magmaLight, vec3(1.22, 0.46, 0.10)) + elecLight;
gl_FragColor = vec4(col, alpha);
}`}));u.add(Z.mesh);let L=P(((C)=>{let s=rQ(C),qQ=[],QQ=(m,i,e,XQ)=>{if(XQ<=0){qQ.push(m.x,m.y,m.z,i.x,i.y,i.z);return}let $Q=new Q.Vector3().addVectors(m,i).multiplyScalar(0.5);if($Q.x+=(s()-0.5)*e,$Q.y+=(s()-0.5)*e*0.45,$Q.z+=(s()-0.5)*e*0.8,QQ(m,$Q,e*0.54,XQ-1),QQ($Q,i,e*0.54,XQ-1),XQ>=2&&s()>0.45){let a=$Q.clone().add(new Q.Vector3((s()-0.5)*e*1.8,-(0.8+s()*e*1.2),(s()-0.5)*e*1.4));QQ($Q,a,e*0.42,XQ-2)}};QQ(new Q.Vector3(1.8,25.5,-4.6),new Q.Vector3(-0.6,12.2,-4.2),3.6,4),QQ(new Q.Vector3(3.4,24,-5.2),new Q.Vector3(5.8,15,-4.8),2.5,3);let O=new Q.BufferGeometry;return O.setAttribute("position",new Q.Float32BufferAttribute(qQ,3)),O})(4242)),q=P(new Q.LineBasicMaterial({color:new Q.Color(2.2,2.35,3.8),transparent:!0,opacity:0,blending:Q.AdditiveBlending,depthWrite:!1})),A=new Q.LineSegments(L,q);u.add(A);let B=P(gQ({count:30000}));u.add(B.mesh);let R=new Q.Vector3(0,8.2,-4.5),k=0.45,T=0.35,y=0.25,E=1;return{scaleTier:V0.TIER_1_COSMIC,vFovDeg:40,initialTime:4.5,exposure:0.94,chromatic:0.0011,vignette:0.3,grain:0.015,bloom:{threshold:1.5,strength:0.28,radius:0.24},cameraConfig:{baseDist:36,heroHalfWidth:16.5,margin:1.12,minFactor:0.92,maxFactor:1.44},warmup(C,s=72,qQ=null,QQ={}){if(!C)return;let O=QQ.qualityTier??(UQ.qualityTier??0),m=QQ.isSoftwareGl??Boolean(UQ.isSoftwareGl);j.syncBudget(C,{aspect:1,qualityTier:O,isSoftwareGl:m}),U.syncBudget(C,{aspect:1,qualityTier:O,isSoftwareGl:m});let i=qQ?.bass??0.55,e=qQ?.mid??0.42,XQ=qQ?.high??0.32;j.warmup(C,s,($Q,a,ZQ,IQ)=>{$(IQ+1,i,e,XQ,1)},0.016666666666666666),U.warmup(C,Math.max(48,Math.round(s*0.8)),($Q,a,ZQ,IQ)=>{$(IQ+1,i,e,XQ,1)},0.016666666666666666),M.uMagmaScalar.value=j.scalarTexture,M.uMagmaNormal.value=j.normalTexture,Z.material.uniforms.uAshScalar.value=U.scalarTexture,Z.material.uniforms.uAshNormal.value=U.normalTexture},update({ballistics:C,camera:s,adaptiveDist:qQ,yaw:QQ,pitch:O,pixelRatio:m,stageRig:i=0,ballisticsMode:e="precision",pointer:XQ=null}){let $Q=C;if(k=$Q.bass,T=$Q.mid,y=$Q.high,E=e==="fast"?1.16:e==="smooth"?0.78:e==="analog"?0.66:1,$($Q.simTime,$Q.bass,$Q.mid,$Q.high,E),XQ&&XQ.active>0.01)j.setPointerWake({x:XQ.u,y:XQ.v,dx:XQ.du*16*E,dy:XQ.dv*16*E,radius:0.055,active:Math.min(0.85,XQ.active),dyeR:1.25,dyeG:0.85,dyeB:0,dyeA:0.9}),U.setPointerWake({x:XQ.u,y:XQ.v,dx:XQ.du*18*E,dy:XQ.dv*18*E,radius:0.068,active:Math.min(0.85,XQ.active),dyeR:0.85,dyeG:0.55,dyeB:0,dyeA:0.7});if(M.uSlowTime.value=$Q.slowTime,M.uIncandescence.value=$Q.incandescence,M.uCoreFlash.value=$Q.coreFlash,M.uLightning.value=$Q.lightningFlash,Y.uniforms.uIncandescence.value=$Q.incandescence,Y.uniforms.uLightning.value=$Q.lightningFlash,i===1)g.intensity=0.14,c.color.setHex(11061503),c.intensity=1.38,h.color.setHex(13918248),h.intensity=0.22;else if(i===2)g.intensity=0.26,c.color.setHex(3718648),c.intensity=1.45,h.color.setHex(16007006),h.intensity=0.92;else if(i===3)g.intensity=0.03,c.color.setHex(4940944),c.intensity=0.14,h.color.setHex(5579278),h.intensity=0.02;else g.intensity=0.22,c.color.setHex(7181008),c.intensity=0.68,h.color.setHex(10109982),h.intensity=0.1;let a=i===3?0.85:i===1?1.15:1;if(JQ.intensity=(24+$Q.incandescence*28+$Q.coreFlash*28)*a,n.intensity=$Q.lightningFlash*28,q.opacity=$Q.lightningFlash,$Q.lightningFlash>0.01){let SQ=$Q.lightningSeed;A.rotation.y=SQ%1.2-0.6,A.position.x=Math.sin(SQ*3.1)*2.4}Z.material.uniforms.uTime.value=$Q.simTime,Z.material.uniforms.uSlowTime.value=$Q.slowTime,Z.material.uniforms.uIncandescence.value=$Q.incandescence,Z.material.uniforms.uCoreFlash.value=$Q.coreFlash,Z.material.uniforms.uLightning.value=$Q.lightningFlash,B.update($Q,m),D.update($Q.time,m);let ZQ=Math.sin($Q.slowTime*0.14)*0.14+QQ*0.45,IQ=12.6+Math.sin($Q.slowTime*0.1)*0.9+O*5.2;return s.position.set(Math.sin(ZQ)*qQ+$Q.tremorX*14,IQ+$Q.tremorY*14,-4.5+Math.cos(ZQ)*qQ+$Q.tremorZ*10),s.lookAt(R.x+$Q.tremorX*4,R.y+$Q.tremorY*4,R.z),{heatShimmer:0.0014+$Q.incandescence*0.0018,shockStrength:$Q.shockwaveAmp*0.0045,shockRadius:$Q.shockwavePhase*0.85,shockCenterX:0.5,shockCenterY:0.52}},preRender(C,s,{qualityTier:qQ=0,isSoftwareGl:QQ=!1,dt:O=0.016666666666666666,time:m=0}={}){let i=j.syncBudget(C,{aspect:1,qualityTier:qQ,isSoftwareGl:QQ}),e=U.syncBudget(C,{aspect:1,qualityTier:qQ,isSoftwareGl:QQ});if(i)j.warmup(C,QQ?54:68,(XQ,$Q,a,ZQ)=>{$(ZQ+1,Math.max(0.45,k),Math.max(0.35,T),Math.max(0.25,y),E)},0.016666666666666666);if(e)U.warmup(C,QQ?42:54,(XQ,$Q,a,ZQ)=>{$(ZQ+1,Math.max(0.45,k),Math.max(0.35,T),Math.max(0.25,y),E)},0.016666666666666666);j.step(C,O,m),U.step(C,O,m),M.uMagmaScalar.value=j.scalarTexture,M.uMagmaNormal.value=j.normalTexture,Z.material.uniforms.uAshScalar.value=U.scalarTexture,Z.material.uniforms.uAshNormal.value=U.normalTexture},getFluidTelemetry(){return{...j.getTelemetry(),plume:U.getTelemetry()}},getFluidDebugTexture(){return j.velocityTexture},dispose(){PQ.forEach((C)=>C.dispose?.())}}}function o(u,H){let UQ=[],PQ=(L)=>{return UQ.push(L),L};u.background=new Q.Color(66053),u.fog=null,u.environment=H.envRT.texture;let P=new Q.Vector3(-0.76,0.34,0.55).normalize(),b=new Q.Vector3(3.15,0.72,1.35),I=PQ(new Q.SphereGeometry(280,48,32)),W=PQ(new Q.ShaderMaterial({side:Q.BackSide,depthWrite:!1,uniforms:{uNoiseLut:{value:H.noiseLut},uIncandescence:{value:0.5}},vertexShader:`varying vec3 vDir;
void main() {
vDir = normalize(position);
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`uniform sampler2D uNoiseLut;
uniform float uIncandescence;
varying vec3 vDir;
void main() {
float galLat = dot(vDir, normalize(vec3(0.18, 0.90, -0.39)));
float band = exp(-galLat * galLat * 18.0);
vec2 uv = vec2(atan(vDir.z, vDir.x) / 6.28318 + 0.5, vDir.y * 0.5 + 0.5);
vec4 n1 = texture2D(uNoiseLut, uv * vec2(4.0, 2.0));
vec4 n2 = texture2D(uNoiseLut, uv * vec2(8.0, 4.0) + n1.rg * 0.25);
vec3 voidCol = vec3(0.002, 0.003, 0.007);
vec3 dustCol = mix(vec3(0.012, 0.018, 0.038), vec3(0.030, 0.018, 0.014), n2.r);
vec3 col = voidCol + dustCol * band * (0.35 + n1.g * 0.70) * (1.0 - n2.b * 0.50);
gl_FragColor = vec4(col, 1.0);
}`}));u.add(new Q.Mesh(I,W));let j=PQ(eQ({count:7500,radius:240,galaxyTilt:0.36}));u.add(j.mesh);let U=4.65,$=new Q.Vector3(-1.35,-0.25,0),V=new Q.Vector3().subVectors(b,$).normalize(),Y=PQ(new Q.SphereGeometry(U,128,96)),D=Y.attributes.position,K=new Q.Vector3;for(let L=0;L<D.count;L++){K.fromBufferAttribute(D,L);let q=K.clone().normalize(),A=Math.atan2(q.z,q.x)/(Math.PI*2)+0.5,B=Math.acos(Math.max(-1,Math.min(1,q.y)))/Math.PI,R=LQ(A,B,6,4,301)*0.18+_Q(A,B,8,3,503)*0.14,k=q.dot(V),T=Math.acos(Math.max(-1,Math.min(1,k))),y=-0.58*Math.exp(-Math.pow(T/0.34,2.2)),E=0.24*Math.exp(-Math.pow((T-0.44)/0.14,2)),C=U+R+y+E;D.setXYZ(L,q.x*C,q.y*C,q.z*C)}Y.computeVertexNormals();let J={uSlowTime:{value:0},uIncandescence:{value:0.52},uCoreFlash:{value:0},uImpactDir:{value:V.clone()},uNoiseLut:{value:H.noiseLut}},S=PQ(new Q.MeshStandardMaterial({color:9472646,map:H.planetCrust.map,normalMap:H.planetCrust.normalMap,normalScale:new Q.Vector2(2.1,2.1),roughnessMap:H.planetCrust.roughnessMap,roughness:0.9,metalness:0.1,envMapIntensity:0.28}));S.onBeforeCompile=(L)=>{Object.assign(L.uniforms,J),L.vertexShader=L.vertexShader.replace("#include <common>",`#include <common>
varying vec3 vLocalDir;`).replace("#include <begin_vertex>",`#include <begin_vertex>
vLocalDir = normalize(position);`),L.fragmentShader=L.fragmentShader.replace("#include <common>",`#include <common>
uniform float uSlowTime;
uniform float uIncandescence;
uniform float uCoreFlash;
uniform vec3 uImpactDir;
uniform sampler2D uNoiseLut;
varying vec3 vLocalDir;
vec3 magmaHDR(float t) {
vec3 c1 = vec3(0.62, 0.032, 0.004);
vec3 c2 = vec3(2.05, 0.46, 0.035);
vec3 c3 = vec3(3.85, 2.40, 0.92);
return t < 0.45
? mix(c1, c2, clamp(t / 0.45, 0.0, 1.0))
: mix(c2, c3, clamp((t - 0.45) / 0.55, 0.0, 1.0));
}`).replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
vec3 d = normalize(vLocalDir);
float angDist = acos(clamp(dot(d, normalize(uImpactDir)), -1.0, 1.0));
vec2 suv = vec2(atan(d.z, d.x) / 6.28318 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159 + 0.5);
vec4 nMacro = texture2D(uNoiseLut, suv * vec2(4.0, 2.0) + vec2(uSlowTime * 0.008, 0.0));
vec4 nCrack = texture2D(uNoiseLut, suv * vec2(7.0, 3.5) + (nMacro.rg - 0.5) * 0.14);
float woundCore = exp(-pow(angDist / 0.36, 2.0));
float shockZone = exp(-pow(angDist / 1.18, 1.65));
float vorFissure = pow(1.0 - smoothstep(0.03, 0.34, nCrack.b), 2.1);
float faultLines = vorFissure * shockZone * (0.65 + 0.65 * nMacro.g);
float heat = woundCore * (0.85 + 0.45 * (1.0 - nCrack.b)) + faultLines * 0.92;
heat *= (0.78 + uIncandescence * 0.55 + uCoreFlash * 0.58);
vec3 emissiveMagma = magmaHDR(clamp(heat, 0.0, 1.4)) * smoothstep(0.07, 0.24, heat);
totalEmissiveRadiance += emissiveMagma;`)};let _=new Q.Mesh(Y,S);_.position.copy($),u.add(_);let G=PQ(new Q.SphereGeometry(U*1.085,72,56)),F=PQ(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.FrontSide,uniforms:{uSunDir:{value:P.clone()},uImpactDir:{value:V.clone()},uIncandescence:{value:0.5}},vertexShader:`varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vLocalDir;
void main() {
vLocalDir = normalize(position);
vWorldNormal = normalize(mat3(modelMatrix) * normal);
vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
}`,fragmentShader:`uniform vec3 uSunDir;
uniform vec3 uImpactDir;
uniform float uIncandescence;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vLocalDir;
void main() {
vec3 N = normalize(vWorldNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.6);
float sunLit = smoothstep(-0.25, 0.65, dot(N, uSunDir));
float nearImpact = pow(max(0.0, dot(normalize(vLocalDir), normalize(uImpactDir))), 2.2);
vec3 rayleigh = vec3(0.24, 0.54, 1.15) * (0.28 + sunLit * 0.95);
vec3 shockVapor = vec3(1.65, 0.52, 0.14) * nearImpact * (0.85 + uIncandescence * 0.9);
vec3 col = (rayleigh + shockVapor) * fresnel;
gl_FragColor = vec4(col, clamp(fresnel * 0.9, 0.0, 1.0));
}`})),v=new Q.Mesh(G,F);v.position.copy($),u.add(v);let M=2.42,p=new Q.Vector3(5.65,1.48,2.05),w=new Q.Vector3().subVectors(b,p).normalize(),f=PQ(new Q.SphereGeometry(M,96,72)),l=f.attributes.position;for(let L=0;L<l.count;L++){K.fromBufferAttribute(l,L);let q=K.clone().normalize(),A=Math.atan2(q.z,q.x)/(Math.PI*2)+0.5,B=Math.acos(Math.max(-1,Math.min(1,q.y)))/Math.PI,R=_Q(A,B,7,4,709)*0.2+LQ(A,B,5,3,919)*0.12,k=q.dot(w),T=-0.34*Math.pow(Math.max(0,k),2),y=M+R+T;l.setXYZ(L,q.x*y,q.y*y,q.z*y)}f.computeVertexNormals();let x={uSlowTime:{value:0},uIncandescence:{value:0.52},uCoreFlash:{value:0},uImpactDir:{value:w.clone()},uNoiseLut:{value:H.noiseLut}},d=PQ(new Q.MeshStandardMaterial({color:10392200,map:H.planetCrust.map,normalMap:H.planetCrust.normalMap,normalScale:new Q.Vector2(2.1,2.1),roughnessMap:H.planetCrust.roughnessMap,roughness:0.92,metalness:0.08,envMapIntensity:0.26}));d.onBeforeCompile=(L)=>{Object.assign(L.uniforms,x),L.vertexShader=L.vertexShader.replace("#include <common>",`#include <common>
varying vec3 vLocalDir;`).replace("#include <begin_vertex>",`#include <begin_vertex>
vLocalDir = normalize(position);`),L.fragmentShader=L.fragmentShader.replace("#include <common>",`#include <common>
uniform float uSlowTime;
uniform float uIncandescence;
uniform float uCoreFlash;
uniform vec3 uImpactDir;
uniform sampler2D uNoiseLut;
varying vec3 vLocalDir;`).replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
vec3 d = normalize(vLocalDir);
float face = max(0.0, dot(d, normalize(uImpactDir)));
vec2 suv = vec2(atan(d.z, d.x) / 6.28318 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159 + 0.5);
vec4 n = texture2D(uNoiseLut, suv * vec2(5.0, 3.0) - vec2(uSlowTime * 0.01, 0.0));
float cracks = pow(1.0 - smoothstep(0.03, 0.34, n.b), 2.0);
float heat = (pow(face, 2.0) * 0.85 + cracks * pow(face, 0.72) * 0.80) * (0.76 + uIncandescence * 0.45 + uCoreFlash * 0.45);
vec3 lava = mix(vec3(0.95, 0.12, 0.012), vec3(3.4, 1.95, 0.72), clamp(heat, 0.0, 1.0));
totalEmissiveRadiance += lava * smoothstep(0.12, 0.36, heat) * (0.65 + heat * 0.65);`)};let g=new Q.Mesh(f,d);g.position.copy(p),u.add(g);let c=rQ(5513),h=PQ(wQ({count:48,cloudTex:H.cloudSpriteB,blending:Q.NormalBlending,uniforms:{uImpactPos:{value:b.clone()}},populateFn:(L,q,A,B)=>{let R=L/48,k=-0.3+R*2.15+(c()-0.5)*0.28,T=0.4+Math.pow(R,0.92)*7.8+(c()-0.5)*1.1,y=(c()-0.5)*(0.8+R*2);q[L*3]=b.x+Math.cos(k)*T*0.88-R*2.4,q[L*3+1]=b.y+Math.sin(k)*T*0.42+y,q[L*3+2]=b.z+Math.sin(k)*T*0.52,A[L*4]=1.6+Math.pow(R,0.72)*3.4+c()*1.1,A[L*4+1]=c()*Math.PI*2,A[L*4+2]=c(),A[L*4+3]=R,B[L*4]=0,B[L*4+1]=0.032+(1-R)*0.022,B[L*4+2]=0.28+R*0.45,B[L*4+3]=(c()-0.5)*0.1},fragmentBody:`uniform vec3 uImpactPos;
void main() {
vec4 tex = texture2D(uCloudTex, vUv);
if (tex.a < 0.015) discard;
float dist = length(vWorldPos - uImpactPos);
float coreHeat = exp(-dist * 0.42);
vec3 darkDust = vec3(0.025, 0.018, 0.016);
vec3 amberVapor = vec3(1.15, 0.24, 0.03);
vec3 hotCore = vec3(2.85, 1.55, 0.55);
vec3 col = mix(darkDust, amberVapor, smoothstep(0.08, 0.50, coreHeat));
col = mix(col, hotCore, smoothstep(0.50, 0.96, coreHeat));
col *= (0.62 + uIncandescence * 0.42 + uCoreFlash * 0.45);
float alpha = tex.a * (0.14 + coreHeat * 0.34) * (1.0 - vLayer * 0.45);
gl_FragColor = vec4(col, alpha);
}`}));u.add(h.mesh);let JQ=PQ(DQ({rockCount:4200,dustCount:45800,impactPoint:b,sunDir:P}));u.add(JQ.mesh);let n=new Q.DirectionalLight(16054271,2.15);n.position.copy(P).multiplyScalar(60),u.add(n);let X=new Q.DirectionalLight(3034245,0.24);X.position.set(28,-16,-34),u.add(X);let Z=new Q.PointLight(16732692,32,38,2);Z.position.copy(b).add(new Q.Vector3(0.3,0.25,0.9)),u.add(Z);let z=new Q.Vector3(1.35,0.35,0.4);return{scaleTier:V0.TIER_1_COSMIC,vFovDeg:38,initialTime:6,exposure:0.98,chromatic:0.0012,vignette:0.26,grain:0.014,bloom:{threshold:1.4,strength:0.38,radius:0.38},cameraConfig:{baseDist:23.5,heroHalfWidth:10.6,margin:1.16,minFactor:0.94,maxFactor:1.48},update({ballistics:L,camera:q,adaptiveDist:A,yaw:B,pitch:R,pixelRatio:k,stageRig:T=0}){let y=L;if(J.uSlowTime.value=y.slowTime,J.uIncandescence.value=y.incandescence,J.uCoreFlash.value=y.coreFlash,x.uSlowTime.value=y.slowTime,x.uIncandescence.value=y.incandescence,x.uCoreFlash.value=y.coreFlash,F.uniforms.uIncandescence.value=y.incandescence,W.uniforms.uIncandescence.value=y.incandescence,T===1)n.color.setHex(16777215),n.intensity=3.05,X.color.setHex(5014230),X.intensity=0.42;else if(T===2)n.color.setHex(8968447),n.intensity=2.45,X.color.setHex(16007006),X.intensity=1.35;else if(T===3)n.color.setHex(13162736),n.intensity=0.85,X.color.setHex(1451072),X.intensity=0.06;else n.color.setHex(16054271),n.intensity=2.15,X.color.setHex(3034245),X.intensity=0.24;Z.intensity=(26+y.incandescence*28+y.coreFlash*32)*(T===3?0.88:1),h.material.uniforms.uTime.value=y.simTime,h.material.uniforms.uSlowTime.value=y.slowTime,h.material.uniforms.uIncandescence.value=y.incandescence,h.material.uniforms.uCoreFlash.value=y.coreFlash,JQ.update(y,k),j.update(y.time,k);let E=-0.18+Math.sin(y.slowTime*0.16)*0.22+B*0.65,C=0.16+Math.cos(y.slowTime*0.12)*0.08+R*0.48,s=Math.cos(C);return q.position.set(z.x+Math.sin(E)*s*A+y.tremorX*6,z.y+Math.sin(C)*A+y.tremorY*6,z.z+Math.cos(E)*s*A),q.lookAt(z),{shockCenterX:0.56,shockCenterY:0.52,shockRadius:y.shockwavePhase*0.95,shockStrength:y.shockwaveAmp*0.0085,heatShimmer:0}},dispose(){UQ.forEach((L)=>L.dispose?.())}}}return{buildCalderaInfrasoundScene:pQ,buildTheiaImpactScene:o}}();if(!NQ["atmosphere-sky.js"])NQ["atmosphere-sky.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],V0=new Q.Vector3,cQ=new Q.Vector3,LQ=new Q.Vector3;function _Q(rQ,wQ,zQ=2.4){let pQ=Math.max(0.015,Math.min(1,rQ)),o=1/(pQ+0.15*Math.pow(Math.max(0,93.885-Math.acos(pQ)*57.2958),-1.253)+0.04),u=0.75*(1+wQ*wQ),H=0.78,UQ=0.6084,PQ=0.39159999999999995/(4*Math.PI*Math.pow(Math.max(0.08,1.6084-1.56*wQ),1.5)),P=Math.max(0.5,zQ);return{opticalDepth:o,rayleigh:u*Math.min(8,o),mie:PQ*P*Math.min(6,o)}}function gQ(rQ,wQ,zQ){V0.copy(rQ).normalize().multiplyScalar(220).add(wQ.position),cQ.copy(V0).project(wQ),wQ.getWorldDirection(LQ);let pQ=LQ.dot(rQ);zQ.x=cQ.x*0.5+0.5,zQ.y=cQ.y*0.5+0.5;let o=Math.max(Math.abs(zQ.x-0.5)-0.68,Math.abs(zQ.y-0.5)-0.68,0),u=Math.max(0,1-o*2.2),H=Math.max(0,Math.min(1,(pQ+0.18)/0.45));return zQ.visibility=u*H,zQ}let DQ=`varying vec3 vWorldDir;
void main() {
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldDir = normalize(position);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,eQ=`precision highp float;
uniform vec3 uSunDir;
uniform float uSunIntensity;
uniform float uSunDiscSize;
uniform float uTurbidity;
uniform float uMieG;
uniform float uHorizonHaze;
uniform vec3 uHorizonColor;
uniform vec3 uZenithTint;
uniform vec3 uAlpenglowColor;
uniform float uAlpenglowStrength;
uniform float uStarIntensity;
uniform float uNightFloor;
uniform float uAudioGlow;
uniform float uTime;
varying vec3 vWorldDir;
float hash31(vec3 p) {
p = fract(p * vec3(443.8975, 397.2973, 491.1871));
p += dot(p, p.yxz + 19.19);
return fract((p.x + p.y) * p.z);
}
vec3 computeAtmosphericSky(vec3 dir, vec3 sunDir) {
float y = dir.y;
float sunElev = sunDir.y;
float elevClamped = max(y, 0.0);
float airmass = 1.0 / (elevClamped + 0.14 * pow(elevClamped + 0.095, -0.82) + 0.025);
airmass = min(airmass, 28.0);
float sunAirmass = 1.0 / (max(sunElev + 0.08, 0.015) + 0.12);
sunAirmass = min(sunAirmass, 26.0);
vec3 betaR = vec3(0.058, 0.135, 0.331);
vec3 betaO = vec3(0.028, 0.072, 0.006);
vec3 betaM = vec3(0.024) * uTurbidity;
vec3 sunTrans = exp(-(betaR * 0.55 + betaO * 0.65 + betaM * 0.32) * sunAirmass);
vec3 viewTrans = exp(-(betaR * 0.24 + betaO * 0.18 + betaM * 0.18) * airmass);
float cosTheta = dot(dir, sunDir);
float rayleighPhase = 0.75 * (1.0 + cosTheta * cosTheta);
float g = clamp(uMieG, 0.2, 0.96);
float g2 = g * g;
float denom = pow(max(0.03, 1.0 + g2 - 2.0 * g * cosTheta), 1.5);
float miePhase = (1.5 * (1.0 - g2) / (2.0 + g2)) * ((1.0 + cosTheta * cosTheta) / denom);
vec3 scatterR = betaR * rayleighPhase * (1.0 - viewTrans) * 4.4;
vec3 scatterM = betaM * miePhase * (1.0 - exp(-0.22 * airmass)) * 0.38;
float dayWeight = smoothstep(-0.22, 0.14, sunElev);
vec3 sky = (scatterR + scatterM) * sunTrans * uSunIntensity * (0.28 + 0.72 * dayWeight);
float zenithMask = smoothstep(-0.04, 0.65, y);
sky += uZenithTint * (uNightFloor + 0.24 * zenithMask) * (1.0 + uAudioGlow * 0.12);
float horizonBand = exp(-pow(abs(y) * 5.2 + 0.0001, 1.6));
float solarAzimuth = smoothstep(-0.45, 0.92, cosTheta) * 0.65 + 0.35;
vec3 alpenglow = uAlpenglowColor * horizonBand * uAlpenglowStrength * solarAzimuth * (1.0 + uAudioGlow * 0.24);
sky += alpenglow;
float hazeCurve = exp(-max(y, 0.0) * (7.5 / max(0.35, uHorizonHaze)));
sky = mix(sky, uHorizonColor * (1.0 + uAudioGlow * 0.16) + alpenglow * 0.55, clamp(hazeCurve * uHorizonHaze * 0.78, 0.0, 0.94));
if (y < 0.0) {
float below = smoothstep(0.0, -0.35, y);
sky = mix(sky, uHorizonColor * 0.36 + uZenithTint * 0.18, below);
}
if (uSunDiscSize > 0.0001 && sunElev > -0.10) {
float sunAngle = acos(clamp(cosTheta, -1.0, 1.0));
float disc = smoothstep(uSunDiscSize * 1.45, uSunDiscSize * 0.55, sunAngle);
float aureole = exp(-sunAngle / max(0.015, uSunDiscSize * 5.2)) * 0.65;
float horizonOcc = smoothstep(-0.04, 0.04, y);
vec3 sunCol = mix(vec3(1.0, 0.52, 0.22), vec3(1.0, 0.95, 0.86), clamp(sunElev * 2.8 + 0.25, 0.0, 1.0));
sky += sunCol * (disc * 4.5 + aureole * 1.35) * uSunIntensity * horizonOcc;
}
return clamp(sky, vec3(0.0), vec3(64.0));
}
vec3 computeStarfield(vec3 dir) {
if (uStarIntensity <= 0.001) return vec3(0.0);
float aboveHorizon = smoothstep(-0.02, 0.22, dir.y);
if (aboveHorizon <= 0.001) return vec3(0.0);
vec3 acc = vec3(0.0);
vec3 p1 = dir * 165.0;
vec3 id1 = floor(p1);
vec3 f1 = fract(p1) - 0.5;
float h1 = hash31(id1);
if (h1 > 0.968) {
vec3 jitter = vec3(hash31(id1 + 11.3), hash31(id1 + 27.9), hash31(id1 + 43.1)) - 0.5;
float d = length(f1 - jitter * 0.55);
float star = smoothstep(0.16, 0.015, d);
float twinkle = 0.78 + 0.22 * sin(uTime * (1.2 + fract(h1 * 31.7) * 2.4) + h1 * 90.0);
vec3 tempCol = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.86, 0.68), fract(h1 * 17.3));
acc += tempCol * star * star * twinkle * (1.2 + fract(h1 * 53.1) * 1.4);
}
vec3 p2 = dir * 320.0;
vec3 id2 = floor(p2);
vec3 f2 = fract(p2) - 0.5;
float h2 = hash31(id2 + 71.7);
if (h2 > 0.955) {
vec3 jitter2 = vec3(hash31(id2 + 5.1), hash31(id2 + 19.4), hash31(id2 + 37.2)) - 0.5;
float d2 = length(f2 - jitter2 * 0.52);
float s2 = smoothstep(0.19, 0.02, d2);
acc += vec3(0.76, 0.85, 1.0) * s2 * 0.48;
}
float galPlane = abs(dot(dir, normalize(vec3(0.42, 0.68, -0.60))));
float galBand = exp(-galPlane * galPlane * 14.0) * 0.045;
acc += vec3(0.32, 0.42, 0.68) * galBand;
return acc * uStarIntensity * aboveHorizon;
}
void main() {
vec3 dir = normalize(vWorldDir);
vec3 sunDir = normalize(uSunDir);
vec3 color = computeAtmosphericSky(dir, sunDir);
color += computeStarfield(dir);
gl_FragColor = vec4(max(vec3(0.0), color), 1.0);
}`;function Y0({radius:rQ=320,sunDir:wQ=[0.45,0.14,-0.88],sunIntensity:zQ=1.4,sunDiscSize:pQ=0.022,turbidity:o=2.6,mieG:u=0.8,horizonHaze:H=0.65,horizonColor:UQ=2897480,zenithTint:PQ=726576,alpenglowColor:P=14248008,alpenglowStrength:b=0.45,starIntensity:I=0,nightFloor:W=0.06}={}){let j=new Q.SphereGeometry(rQ,48,32),$={uSunDir:{value:new Q.Vector3(wQ[0],wQ[1],wQ[2]).normalize()},uSunIntensity:{value:zQ},uSunDiscSize:{value:pQ},uTurbidity:{value:o},uMieG:{value:u},uHorizonHaze:{value:H},uHorizonColor:{value:new Q.Color(UQ)},uZenithTint:{value:new Q.Color(PQ)},uAlpenglowColor:{value:new Q.Color(P)},uAlpenglowStrength:{value:b},uStarIntensity:{value:I},uNightFloor:{value:W},uAudioGlow:{value:0},uTime:{value:0}},V=new Q.ShaderMaterial({uniforms:$,vertexShader:DQ,fragmentShader:eQ,side:Q.BackSide,depthWrite:!1,depthTest:!0,fog:!1}),Y=new Q.Mesh(j,V);return Y.frustumCulled=!1,Y.renderOrder=-100,{mesh:Y,material:V,uniforms:$,setSunDirection(D,K,J){$.uSunDir.value.set(D,K,J).normalize()},projectGodRayOrigin(D,K){return gQ($.uSunDir.value,D,K)},dispose(){j.dispose(),V.dispose()}}}return{computeRayleighMieSample:_Q,projectCrepuscularSource:gQ,createAtmosphereSky:Y0}}();if(!NQ["cinema-iceland-raymarch.js"])NQ["cinema-iceland-raymarch.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"];function V0(DQ=0,eQ=!1){if(eQ)return{qualityTier:DQ,auroraSteps:30,reflectAuroraSteps:16,terrainSteps:78,iceSteps:84,shadowSteps:12,reflectSteps:28};let Y0=Math.max(0,Math.min(3,Math.round(Number(DQ)||0)));return[{qualityTier:0,auroraSteps:40,reflectAuroraSteps:22,terrainSteps:118,iceSteps:108,shadowSteps:22,reflectSteps:46},{qualityTier:1,auroraSteps:36,reflectAuroraSteps:20,terrainSteps:104,iceSteps:96,shadowSteps:18,reflectSteps:40},{qualityTier:2,auroraSteps:32,reflectAuroraSteps:18,terrainSteps:92,iceSteps:86,shadowSteps:16,reflectSteps:34},{qualityTier:3,auroraSteps:28,reflectAuroraSteps:16,terrainSteps:80,iceSteps:76,shadowSteps:14,reflectSteps:28}][Y0]}function cQ(DQ=256){let eQ=new Uint8Array(DQ*DQ*4),Y0=1369949145,rQ=()=>{return Y0=Math.imul(Y0,1664525)+1013904223>>>0,Y0>>>24};for(let zQ=0;zQ<DQ*DQ;zQ++){let pQ=zQ*4;eQ[pQ]=rQ(),eQ[pQ+1]=rQ(),eQ[pQ+2]=rQ(),eQ[pQ+3]=rQ()}for(let zQ=0;zQ<DQ;zQ++)for(let pQ=0;pQ<DQ;pQ++){let o=pQ+37&DQ-1,u=zQ+17&DQ-1;eQ[(zQ*DQ+pQ)*4+1]=eQ[(u*DQ+o)*4];let H=pQ+91&DQ-1,UQ=zQ+53&DQ-1;eQ[(zQ*DQ+pQ)*4+3]=eQ[(UQ*DQ+H)*4+2]}let wQ=new Q.DataTexture(eQ,DQ,DQ,Q.RGBAFormat);return wQ.wrapS=Q.RepeatWrapping,wQ.wrapT=Q.RepeatWrapping,wQ.magFilter=Q.LinearFilter,wQ.minFilter=Q.LinearFilter,wQ.generateMipmaps=!1,wQ.needsUpdate=!0,wQ}let LQ=`varying vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.0, 1.0);
}`,_Q=`precision highp float;
varying vec2 vUv;
uniform sampler2D uNoiseTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uSlowTime;
uniform float uAudioEnergy;
uniform float uSubBass;
uniform float uSpectralFlux;
uniform float uHighShimmer;
uniform float uIdleBlend;
uniform float uStageRig;
uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform float uTanHalfFov;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform float uAuroraSteps;
uniform float uReflectAuroraSteps;
uniform float uTerrainSteps;
uniform float uIceSteps;
uniform float uShadowSteps;
uniform float uReflectSteps;
const float PI = 3.14159265359;
const float MAX_DIST = 280.0;
const float AURORA_Y0 = 26.0;
const float AURORA_Y1 = 88.0;
const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);
float safePow(float x, float y) {
return pow(max(x, 1e-5), y);
}
vec3 safeNorm(vec3 v) {
float l2 = dot(v, v);
return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
}
mat2 rot2(float a) {
float c = cos(a);
float s = sin(a);
return mat2(c, -s, s, c);
}
vec3 hash33(vec3 p3) {
p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
p3 += dot(p3, p3.yxz + 33.33);
return fract((p3.xxy + p3.yxx) * p3.zyx);
}
float ign(vec2 fragCoord) {
return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}
float vnoise2(vec2 x) {
vec2 i = floor(x);
vec2 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (i + f + 0.5) / 256.0;
return texture2D(uNoiseTex, uv).r;
}
vec2 vnoise2Pair(vec2 x) {
vec2 i = floor(x);
vec2 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (i + f + 0.5) / 256.0;
return texture2D(uNoiseTex, uv).rb;
}
float vnoise3(vec3 x) {
vec3 i = floor(x);
vec3 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (i.xy + vec2(37.0, 17.0) * i.z) + f.xy;
vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).rg;
return mix(rg.x, rg.y, f.z);
}
float smin(float a, float b, float k) {
float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
return mix(b, a, h) - k * h * (1.0 - h);
}
float smax(float a, float b, float k) {
return -smin(-a, -b, k);
}
vec3 tintAuroraColor(vec3 col, float weight) {
if (uTintStrength <= 0.001) return col;
float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.45 + 0.03), 0.92);
return mix(col, tinted, clamp(uTintStrength * weight, 0.0, 0.85));
}
float basaltHeadlandStack(vec2 p, vec2 center, vec2 radii, float yaw, float peakH, float seed) {
vec2 q = rot2(yaw) * (p - center);
vec2 s = q / radii;
float r2 = dot(s, s);
if (r2 > 5.5) return 0.0;
vec2 w = s + (vnoise2Pair(q * 0.16 + seed) - 0.5) * 0.55;
float crag = length(w);
float env = exp(-crag * crag * 1.55);
float rawH = env * peakH;
float terrace = rawH - 0.52 * sin(rawH * 1.35) * smoothstep(0.18, 0.72, env);
float rib = 1.0 - abs(vnoise2(q * vec2(0.55, 0.35) + seed) * 2.0 - 1.0);
float crestTilt = 0.85 + 0.32 * clamp(w.x * 0.55 - w.y * 0.30, -0.5, 0.6);
return max(0.0, (terrace + (rib - 0.45) * 2.6 * env) * crestTilt);
}
float terrainHeight(vec2 p, float pixelFootprint, int maxOctaves) {
float channelCurve = sin(p.y * 0.015 - 0.25) * 14.0 + cos(p.y * 0.008) * 6.0;
float distFromCenter = abs(p.x - channelCurve);
float sideWall = smoothstep(22.0, 66.0, distFromCenter) * smoothstep(36.0, 74.0, -p.y);
float headWall = smoothstep(104.0, 162.0, -p.y) * (0.60 + 0.40 * smoothstep(10.0, 48.0, distFromCenter));
float farMassif = smoothstep(142.0, 218.0, -p.y);
float mountainMask = clamp(max(sideWall * 1.02, headWall * 0.96) + farMassif * 0.42, 0.0, 1.35);
if (mountainMask < 0.002 && p.y > -52.0) {
return -2.2;
}
vec2 wp = p * 0.013;
vec2 warp = (vnoise2Pair(wp * 0.90 + vec2(3.1, 7.4)) - 0.5) * 1.10;
vec2 q = wp + warp * 0.46;
float h = 0.0;
float amp = 1.0;
float freq = 1.0;
float weight = 1.0;
for (int i = 0; i < 9; i++) {
if (i >= maxOctaves) break;
float worldWaveLen = 1.0 / (0.013 * freq);
float nyquistAtten = smoothstep(pixelFootprint * 2.2, pixelFootprint * 6.8, worldWaveLen);
if (nyquistAtten < 0.005) break;
float n = vnoise2(q * freq + vec2(float(i) * 11.7, float(i) * 5.3));
float ridge = 1.0 - abs(n * 2.0 - 1.0);
ridge = ridge * ridge;
ridge *= weight;
weight = clamp(ridge * 1.78, 0.16, 1.0);
h += ridge * amp * nyquistAtten;
q = ROT_OCT * q;
freq *= 2.03;
amp *= 0.49;
}
float elevation = h * 34.0 * mountainMask - 2.1;
vec2 dL = (p - vec2(-58.0, -86.0)) * vec2(0.019, 0.023);
vec2 dR = (p - vec2(62.0, -90.0)) * vec2(0.018, 0.022);
vec2 dC = (p - vec2(-4.0, -158.0)) * vec2(0.021, 0.028);
elevation += exp(-dot(dL, dL)) * (14.5 + h * 15.0);
elevation += exp(-dot(dR, dR)) * (16.0 + h * 15.5);
elevation += exp(-dot(dC, dC)) * (11.0 + h * 12.0);
float stacks = 0.0;
stacks = max(stacks, basaltHeadlandStack(p, vec2(-34.0, -64.0), vec2(8.5, 6.2), 0.42, 14.5, 1.3));
stacks = max(stacks, basaltHeadlandStack(p, vec2(-25.5, -72.0), vec2(5.4, 4.5), -0.35, 9.2, 4.7));
stacks = max(stacks, basaltHeadlandStack(p, vec2(38.0, -68.0), vec2(9.2, 6.8), -0.48, 16.2, 8.9));
stacks = max(stacks, basaltHeadlandStack(p, vec2(28.5, -78.0), vec2(5.6, 4.6), 0.55, 10.4, 12.4));
return max(elevation, stacks - 1.8);
}
vec3 calcTerrainNormal(vec3 p, float t) {
float eps = max(0.002, 0.0014 * t);
float footprint = max(0.0025, (t * uTanHalfFov * 2.0) / max(uResolution.y, 480.0));
float hL = terrainHeight(p.xz - vec2(eps, 0.0), footprint, 9);
float hR = terrainHeight(p.xz + vec2(eps, 0.0), footprint, 9);
float hD = terrainHeight(p.xz - vec2(0.0, eps), footprint, 9);
float hU = terrainHeight(p.xz + vec2(0.0, eps), footprint, 9);
return safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
}
float calcTerrainSoftShadow(vec3 ro, vec3 rd, float maxT) {
float res = 1.0;
float t = 0.8;
int maxSteps = int(uShadowSteps);
for (int i = 0; i < 24; i++) {
if (i >= maxSteps || t > maxT) break;
vec3 p = ro + rd * t;
float h = p.y - terrainHeight(p.xz, 0.05 + 0.002 * t, 4);
if (h < 0.01) return 0.16;
res = min(res, 5.4 * h / t);
t += clamp(h * 0.45, 0.65, 7.5);
}
return clamp(res, 0.16, 1.0);
}
float conchoidalScallop(vec3 p) {
vec3 w1 = p * 0.92 + vec3(vnoise3(p * 0.48) - 0.5) * 0.82;
vec3 f1 = fract(w1) - 0.5;
float r1 = length(f1);
vec3 w2 = p * 1.68 + vec3(4.3, 1.7, 8.9);
w2.xz = ROT_OCT * w2.xz;
vec3 f2 = fract(w2) - 0.5;
float r2 = length(f2);
float bowl1 = smoothstep(0.06, 0.54, r1);
float bowl2 = smoothstep(0.08, 0.52, r2);
return (bowl1 * 0.66 + bowl2 * 0.34) - 0.52;
}
float sdGlacialMass(vec3 p, vec3 r) {
vec3 q = p / max(r, vec3(0.08));
float dEllip = (length(q) - 1.0) * min(r.x, min(r.y, r.z));
float dOct = ((abs(q.x) + abs(q.y) * 1.15 + abs(q.z)) * 0.66 - 1.0) * min(r.x, min(r.y, r.z));
return mix(dEllip, dOct, 0.46);
}
float sdBox(vec3 p, vec3 b) {
vec3 q = abs(p) - b;
return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
float sdHeroIceberg(vec3 p, vec3 center, vec3 scale, float yaw, float seed, float detailFade, bool includeCarving) {
vec3 q = p - center;
float boundR = length(scale) * 1.65 + 1.5;
if (dot(q, q) > boundR * boundR) return length(q) - boundR + 0.5;
q.xz = rot2(yaw) * q.xz;
vec3 qn = q / max(scale, vec3(0.5));
vec3 qw = q + vec3(
sin(qn.y * 1.65 + seed * 1.3) * scale.x * 0.11 + cos(qn.z * 1.35 - seed) * scale.x * 0.08,
cos(qn.x * 1.45 + seed) * scale.y * 0.08,
sin(qn.y * 1.40 - seed * 0.9) * scale.z * 0.10
);
vec3 qHull = qw - vec3(0.0, scale.y * 0.02, 0.0);
float dHull = sdGlacialMass(qHull, vec3(scale.x * 1.08, scale.y * 0.54, scale.z * 0.84));
vec3 qPeakA = qw - vec3(-scale.x * 0.24, scale.y * 0.36, -scale.z * 0.08);
qPeakA.xy = rot2(0.32 + 0.16 * sin(seed)) * qPeakA.xy;
qPeakA.yz = rot2(-0.18) * qPeakA.yz;
float dPeakA = sdGlacialMass(qPeakA, vec3(scale.x * 0.62, scale.y * 0.86, scale.z * 0.56));
vec3 qPeakB = qw - vec3(scale.x * 0.44, scale.y * 0.22, scale.z * 0.14);
qPeakB.xz = rot2(0.48 + seed * 0.22) * qPeakB.xz;
qPeakB.xy = rot2(-0.38) * qPeakB.xy;
float dPeakB = sdGlacialMass(qPeakB, vec3(scale.x * 0.64, scale.y * 0.64, scale.z * 0.52));
vec3 qShoulder = qw - vec3(scale.x * 0.72, -scale.y * 0.02, -scale.z * 0.16);
qShoulder.xz = rot2(-0.42) * qShoulder.xz;
float dShoulder = sdGlacialMass(qShoulder, vec3(scale.x * 0.54, scale.y * 0.36, scale.z * 0.46));
float d = smin(dHull, dPeakA, 0.28);
d = smin(d, dPeakB, 0.26);
d = smin(d, dShoulder, 0.24);
vec3 cleaveN = safeNorm(vec3(0.48 * sin(seed + 1.2), 0.80, -0.34 * cos(seed)));
float cleaveUndul = (sin(qn.x * 2.4 + seed) * 0.09 + cos(qn.z * 2.1 - seed * 0.7) * 0.07) * scale.y;
float cleavePlane = dot(q - vec3(0.0, scale.y * 0.92 + cleaveUndul, 0.0), cleaveN);
d = smax(d, cleavePlane, 0.22);
float notchBand = exp(-safePow((p.y - 0.04) / 0.20, 2.0));
d += notchBand * 0.25;
if (includeCarving && detailFade > 0.01 && abs(d) < 0.92) {
vec3 sp = q * 0.86 + vec3(seed * 3.1, seed * 1.4, -seed * 2.3);
float scallop = conchoidalScallop(sp);
float ridgeCrack = abs(vnoise3(sp * 2.15 + vec3(0.0, q.y * 1.8, 0.0)) * 2.0 - 1.0);
d += (scallop * 0.28 + (ridgeCrack - 0.45) * 0.11) * detailFade;
}
return d * 0.68;
}
float sdBrashShard(vec3 p, vec3 center, vec3 size, float yaw, float seed) {
vec3 q = p - center;
float rBound = length(size) * 1.6 + 0.5;
if (dot(q, q) > rBound * rBound) return length(q) - rBound + 0.3;
q.xz = rot2(yaw) * q.xz;
vec2 edgeWarp = (vnoise2Pair(q.xz * 1.45 + seed) - 0.5) * 0.48;
vec2 w = q.xz + edgeWarp;
float dBox = sdBox(vec3(w.x, q.y - size.y * 0.35, w.y), vec3(size.x * 0.78, size.y, size.z * 0.68)) - 0.04;
float topNoise = (vnoise2(q.xz * 2.8 + seed * 3.0) - 0.5) * 0.11;
float topCut = q.y - (size.y + topNoise + q.x * 0.05);
float d = max(dBox, topCut);
return d * 0.78;
}
float sdIcebergs(vec3 p, float detailFade, bool includeCarving) {
if (p.y > 12.5 || p.y < -4.5 || p.z > 6.5 || p.z < -72.0 || abs(p.x) > 65.0) {
return 10.0;
}
float d = 1e5;
if (p.x < 5.0) {
d = min(d, sdHeroIceberg(p, vec3(-7.4, 0.14, -17.6), vec3(4.2, 4.9, 3.0), 0.38, 1.7, detailFade, includeCarving));
d = min(d, sdHeroIceberg(p, vec3(-12.8, 0.06, -8.2), vec3(2.4, 1.85, 1.7), 0.94, 5.1, detailFade, includeCarving));
d = min(d, sdHeroIceberg(p, vec3(-21.5, 0.12, -32.0), vec3(5.8, 6.2, 3.8), 0.22, 8.4, detailFade, includeCarving));
d = min(d, sdHeroIceberg(p, vec3(-33.5, 0.14, -29.0), vec3(5.2, 5.1, 3.4), 0.56, 12.1, detailFade * 0.85, includeCarving));
if (p.y < 1.6 && p.z > -27.5) {
d = min(d, sdBrashShard(p, vec3(-4.0, 0.01, -5.8), vec3(0.88, 0.13, 0.58), 0.42, 0.7));
d = min(d, sdBrashShard(p, vec3(-11.2, 0.01, -12.6), vec3(1.18, 0.16, 0.74), -0.58, 4.2));
d = min(d, sdBrashShard(p, vec3(-3.6, 0.01, -24.5), vec3(1.05, 0.14, 0.68), 0.96, 5.4));
d = min(d, sdBrashShard(p, vec3(-24.8, 0.01, -18.5), vec3(1.38, 0.17, 0.90), 0.35, 7.1));
}
}
if (p.x > -5.0) {
d = min(d, sdHeroIceberg(p, vec3(9.8, 0.12, -23.0), vec3(5.0, 5.5, 3.4), -0.62, 3.3, detailFade, includeCarving));
d = min(d, sdHeroIceberg(p, vec3(3.2, 0.08, -38.5), vec3(3.1, 3.8, 2.2), -0.26, 6.8, detailFade, includeCarving));
d = min(d, sdHeroIceberg(p, vec3(24.5, 0.14, -34.5), vec3(5.8, 6.0, 3.8), -0.42, 10.2, detailFade, includeCarving));
d = min(d, sdHeroIceberg(p, vec3(35.5, 0.14, -29.5), vec3(5.4, 5.3, 3.5), -0.58, 14.5, detailFade * 0.85, includeCarving));
if (p.y < 1.6 && p.z > -25.0) {
d = min(d, sdBrashShard(p, vec3(5.4, 0.01, -8.4), vec3(0.98, 0.14, 0.64), -0.78, 1.9));
d = min(d, sdBrashShard(p, vec3(8.0, 0.01, -13.0), vec3(0.76, 0.12, 0.52), 1.18, 3.1));
d = min(d, sdBrashShard(p, vec3(15.0, 0.01, -17.0), vec3(1.15, 0.15, 0.70), -1.12, 6.3));
d = min(d, sdBrashShard(p, vec3(27.5, 0.01, -21.5), vec3(1.42, 0.18, 0.92), -0.35, 8.2));
}
}
return d;
}
vec3 calcIceNormal(vec3 p, float t, float detailFade) {
float eps = max(0.0015, 0.0012 * t);
vec2 k = vec2(1.0, -1.0);
return safeNorm(
k.xyy * sdIcebergs(p + k.xyy * eps, detailFade, true) +
k.yyx * sdIcebergs(p + k.yyx * eps, detailFade, true) +
k.yxy * sdIcebergs(p + k.yxy * eps, detailFade, true) +
k.xxx * sdIcebergs(p + k.xxx * eps, detailFade, true)
);
}
float calcIceAO(vec3 p, vec3 N, float detailFade) {
float d1 = sdIcebergs(p + N * 0.22, detailFade, true);
float d2 = sdIcebergs(p + N * 0.65, 0.0, false);
float occ = max(0.0, 0.22 - d1) * 1.45 + max(0.0, 0.65 - d2) * 0.65;
return clamp(1.0 - 1.55 * occ, 0.20, 1.0);
}
vec3 starField(vec3 rd) {
if (rd.y < 0.01) return vec3(0.0);
vec3 col = vec3(0.0);
for (int layer = 0; layer < 2; layer++) {
float scale = layer == 0 ? 150.0 : 280.0;
vec3 sp = rd * scale;
vec3 id = floor(sp);
vec3 f = fract(sp) - 0.5;
vec3 rnd = hash33(id + float(layer) * 41.3);
float thresh = layer == 0 ? 0.985 : 0.990;
if (rnd.x > thresh) {
vec3 offset = (rnd - 0.5) * 0.58;
float dist = length(f - offset);
float core = 1.0 - smoothstep(0.007, 0.088, dist);
float mag = safePow((rnd.x - thresh) / (1.0 - thresh), 1.9);
float twinkle = 0.86 + 0.14 * sin(uTime * (1.2 + rnd.y * 2.5) + rnd.z * 50.0);
vec3 starCol = mix(vec3(0.72, 0.85, 1.0), vec3(1.0, 0.92, 0.78), rnd.z);
col += starCol * core * (0.45 + 1.85 * mag) * twinkle;
}
}
return col * smoothstep(0.015, 0.20, rd.y);
}
vec2 evalAuroraRibbon(vec3 p, float altNorm, float ribbonId) {
float tFlow = uSlowTime * (0.14 + ribbonId * 0.03) + uTime * 0.020;
vec2 xz = p.xz * 0.0088 + vec2(0.028, -0.020) * (p.y - AURORA_Y0) * 0.009;
float x = xz.x;
float curveA = -1.02 + 0.42 * sin(x * 1.45 + tFlow * 0.70 + 0.35)
+ 0.18 * cos(x * 2.95 - tFlow * 0.48)
+ 0.07 * sin(x * 5.30 + tFlow * 1.02);
float curveB = -1.85 + 0.46 * cos(x * 1.20 - tFlow * 0.55 + 1.1)
+ 0.19 * sin(x * 2.65 + tFlow * 0.62);
float targetZ = ribbonId < 0.5 ? curveA : curveB;
float foldWarp = (vnoise2(vec2(x * 1.75 + tFlow * 0.24, xz.y * 0.90 + ribbonId * 7.3)) - 0.5) * 0.14;
float distToRibbon = abs(xz.y - (targetZ + foldWarp));
float sheetWidth = mix(0.034, 0.078, altNorm);
float sheet = exp(-safePow(distToRibbon / sheetWidth, 2.0));
float arcCoord = x * 1.38 + (targetZ + foldWarp) * 0.55;
float ray1 = vnoise2(vec2(arcCoord * 15.0 + tFlow * 0.55, ribbonId * 13.7 + altNorm * 0.14));
float ray2 = vnoise2(vec2(arcCoord * 32.0 - tFlow * 0.85, ribbonId * 5.1 + altNorm * 0.26));
float ray3 = vnoise2(vec2(arcCoord * 58.0 + tFlow * 1.20, ribbonId * 19.3 + altNorm * 0.32));
float striations = smoothstep(0.28, 0.88, ray1 * 0.50 + ray2 * 0.34 + ray3 * 0.16);
striations = 0.14 + 1.50 * safePow(striations, 1.45);
float waveCrest = 1.0 + uSpectralFlux * 0.48 * (0.5 + 0.5 * sin(arcCoord * 3.8 - uTime * 2.5));
float bottomEdge = smoothstep(0.00, 0.08, altNorm);
float upperFade = exp(-altNorm * (3.15 - uSubBass * 0.35 - uAudioEnergy * 0.28)) * (1.0 - smoothstep(0.72, 1.0, altNorm));
float vertProfile = bottomEdge * upperFade;
float arcCenter = ribbonId < 0.5 ? 0.15 : -0.45;
float arcEnvelope = exp(-safePow((x - arcCenter) * 0.56, 2.0));
float density = sheet * striations * vertProfile * waveCrest * (0.12 + 0.88 * arcEnvelope);
return vec2(density, striations);
}
vec3 evalAuroraVolume(vec3 ro, vec3 rd, float maxRayDist, float jitter, int steps) {
if (rd.y <= 0.02) return vec3(0.0);
float tEnter = (AURORA_Y0 - ro.y) / rd.y;
float tExit = (AURORA_Y1 - ro.y) / rd.y;
if (tExit <= 0.0 || tEnter >= maxRayDist) return vec3(0.0);
tEnter = max(tEnter, 2.0);
tExit = min(tExit, min(maxRayDist, 420.0));
if (tExit <= tEnter) return vec3(0.0);
float stepLen = (tExit - tEnter) / float(steps);
float t = tEnter + stepLen * jitter;
vec3 accLight = vec3(0.0);
float trans = 1.0;
vec3 colN2Blue = tintAuroraColor(vec3(0.24, 0.62, 1.42), 0.72);
vec3 colEmerald = tintAuroraColor(vec3(0.10, 1.48, 0.58), 0.85);
vec3 colViolet = tintAuroraColor(vec3(0.72, 0.16, 1.12), 0.78);
vec3 colCrimson = tintAuroraColor(vec3(1.10, 0.14, 0.36), 0.72);
float audioGain = 0.88 + uAudioEnergy * 0.48 + uSubBass * 0.25;
for (int i = 0; i < 40; i++) {
if (i >= steps || trans < 0.03) break;
vec3 p = ro + rd * t;
float altNorm = clamp((p.y - AURORA_Y0) / (AURORA_Y1 - AURORA_Y0), 0.0, 1.0);
vec2 rA = evalAuroraRibbon(p, altNorm, 0.0);
vec2 rB = evalAuroraRibbon(p, altNorm, 1.0);
float dens = rA.x * 1.25 + rB.x * 0.85;
if (dens > 0.002) {
vec3 em = mix(colN2Blue, colEmerald, smoothstep(0.01, 0.10, altNorm));
em = mix(em, colViolet, smoothstep(0.24, 0.56, altNorm));
em = mix(em, colCrimson, smoothstep(0.54, 0.88, altNorm) * (0.62 + uHighShimmer * 0.38));
float lowerCrest = exp(-safePow((altNorm - 0.08) / 0.052, 2.0)) * 0.98;
float stepSample = dens * stepLen * 0.034;
accLight += trans * em * (1.0 + lowerCrest) * stepSample * audioGain;
trans *= exp(-stepSample * 0.26);
}
t += stepLen;
}
float horizonFade = smoothstep(0.02, 0.14, rd.y);
return accLight * horizonFade;
}
vec3 evalSkyAndAurora(vec3 ro, vec3 rd, float jitter, int auroraStepCount) {
float up = clamp(rd.y, 0.0, 1.0);
vec3 zenithCol = vec3(0.003, 0.007, 0.018);
vec3 midSkyCol = vec3(0.007, 0.016, 0.036);
vec3 horizonCol = vec3(0.015, 0.032, 0.058);
vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.28, up));
sky = mix(sky, zenithCol, smoothstep(0.22, 0.78, up));
float airglow = exp(-up * 11.5) * (0.035 + uAudioEnergy * 0.018);
sky += tintAuroraColor(vec3(0.05, 0.22, 0.20), 0.55) * airglow;
float mwBand = exp(-safePow((rd.x * 0.62 + rd.y * 0.78 - 0.46) * 3.8, 2.0)) * smoothstep(0.14, 0.55, up);
float mwDust = vnoise2(rd.xz / (rd.y + 0.35) * 2.5 + vec2(4.1, 1.8));
sky += vec3(0.010, 0.015, 0.030) * mwBand * (0.4 + 0.6 * mwDust);
vec3 stars = starField(rd);
vec3 aurora = evalAuroraVolume(ro, rd, 420.0, jitter, auroraStepCount);
float auroraAtten = exp(-dot(aurora, vec3(0.35, 0.55, 0.30)) * 1.55);
return sky + stars * auroraAtten + aurora;
}
vec3 calcWaterNormal(vec2 xz, float dist) {
float distAtten = exp(-dist * 0.018);
float microAtten = exp(-dist * 0.058);
float t = uTime * 0.80;
float swellGain = 0.76 + uSubBass * 0.16;
vec2 grad = vec2(0.0);
vec2 d1 = vec2(0.84, 0.54);
grad += d1 * cos(dot(xz, d1) * 0.52 + t * 1.05) * (0.018 * swellGain);
vec2 d2 = vec2(-0.62, 0.78);
grad += d2 * cos(dot(xz, d2) * 0.94 - t * 1.30) * (0.012 * swellGain);
vec2 d3 = vec2(0.32, -0.95);
grad += d3 * cos(dot(xz, d3) * 1.70 + t * 1.72) * (0.0075 * distAtten);
vec2 d4 = vec2(-0.91, -0.41);
grad += d4 * cos(dot(xz, d4) * 3.05 - t * 2.30) * (0.0048 * microAtten);
if (microAtten > 0.03) {
vec2 cp = xz * 1.35 + vec2(t * 0.24, -t * 0.18);
float c0 = vnoise2(cp);
float cx = vnoise2(cp + vec2(0.07, 0.0));
float cz = vnoise2(cp + vec2(0.0, 0.07));
grad += vec2(cx - c0, cz - c0) * (0.13 * microAtten * (0.85 + uHighShimmer * 0.24));
}
return safeNorm(vec3(-grad.x, 1.0, -grad.y));
}
float schlickFresnel(float cosTheta, float f0) {
return f0 + (1.0 - f0) * safePow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}
float ggxSpec(vec3 N, vec3 V, vec3 L, float roughness) {
vec3 H = safeNorm(V + L);
float NoH = max(dot(N, H), 0.0);
float NoV = max(dot(N, V), 1e-4);
float NoL = max(dot(N, L), 0.0);
float a = max(roughness * roughness, 0.004);
float a2 = a * a;
float denom = NoH * NoH * (a2 - 1.0) + 1.0;
float D = a2 / max(PI * denom * denom, 1e-5);
float k = (roughness + 1.0);
k = (k * k) / 8.0;
float G = (NoV / (NoV * (1.0 - k) + k)) * (NoL / (NoL * (1.0 - k) + k));
return (D * G) / max(4.0 * NoV * NoL, 1e-4);
}
vec3 applyArcticAerialPerspective(vec3 col, float dist, vec3 rd) {
float fog = 1.0 - exp(-safePow(max(dist - 24.0, 0.0) * 0.0048, 1.25));
vec3 fogCol = mix(vec3(0.009, 0.019, 0.036), vec3(0.015, 0.030, 0.052), smoothstep(-0.08, 0.25, rd.y));
return mix(col, fogCol, clamp(fog * 0.80, 0.0, 0.76));
}
vec3 shadeBasaltTerrain(vec3 p, vec3 N, vec3 V, float t) {
vec3 Lmoon = safeNorm(vec3(-0.62, 0.50, 0.60));
vec3 Laurora = safeNorm(vec3(0.16, 0.86, -0.48));
float shadow = calcTerrainSoftShadow(p + N * 0.25, Lmoon, 64.0);
float rockVar = vnoise2(p.xz * 0.09 + p.y * 0.05);
vec3 basaltAlbedo = mix(vec3(0.015, 0.017, 0.023), vec3(0.038, 0.041, 0.050), rockVar);
float snowNoise = vnoise2(p.xz * 0.13 + vec2(2.3, 6.1));
float elevFactor = smoothstep(2.0, 8.8, p.y + (snowNoise - 0.5) * 3.6);
float slopeSnow = smoothstep(0.66, 0.86, N.y + (snowNoise - 0.5) * 0.15);
float snowMask = clamp(slopeSnow * elevFactor, 0.0, 0.92);
vec3 snowAlbedo = vec3(0.46, 0.55, 0.68);
vec3 albedo = mix(basaltAlbedo, snowAlbedo, snowMask);
float roughness = mix(0.74, 0.88, snowMask);
float ndlMoon = max(dot(N, Lmoon), 0.0);
vec3 moonLight = vec3(0.32, 0.44, 0.66) * (0.95 + uStageRig * 0.05);
vec3 col = albedo * moonLight * ndlMoon * shadow;
float hemi = 0.5 + 0.5 * N.y;
vec3 skyAmb = mix(vec3(0.008, 0.012, 0.024), vec3(0.048, 0.075, 0.118), hemi);
col += albedo * skyAmb;
float specMoon = ggxSpec(N, V, Lmoon, roughness) * ndlMoon * shadow;
col += vec3(0.36, 0.50, 0.72) * specMoon * mix(0.06, 0.02, snowMask);
float NoV = max(dot(N, V), 0.0);
float grazingRim = schlickFresnel(NoV, 0.02) * smoothstep(0.18, 0.88, max(dot(N, Laurora), 0.0));
vec3 auroraRimCol = tintAuroraColor(vec3(0.10, 0.54, 0.32), 0.80);
col += auroraRimCol * grazingRim * (0.052 + uAudioEnergy * 0.028) * mix(0.60, 0.85, snowMask);
float wetBand = 1.0 - smoothstep(-0.05, 1.35, p.y);
col *= mix(1.0, 0.52, wetBand);
return col;
}
vec3 shadeGlacialIce(vec3 p, vec3 N, vec3 V, float t, float detailFade) {
vec3 Lmoon = safeNorm(vec3(-0.62, 0.52, 0.58));
vec3 Lback = safeNorm(vec3(0.22, 0.58, -0.78));
vec3 Laurora = safeNorm(vec3(0.10, 0.90, -0.42));
float ao = calcIceAO(p, N, detailFade);
float snowTex = vnoise3(p * 1.55 + vec3(1.2, 4.7, 2.1));
float isBrash = 1.0 - smoothstep(0.14, 0.44, p.y);
float snowThreshold = mix(0.62, 0.76, isBrash);
float snowMask = smoothstep(snowThreshold, snowThreshold + 0.16, N.y + (snowTex - 0.5) * 0.16)
* smoothstep(0.05, 0.22, p.y);
float veins = smoothstep(0.46, 0.84, vnoise3(p * vec3(1.2, 3.6, 1.2) + vec3(2.5)));
vec3 refrDir = refract(-V, N, 1.0 / 1.309);
if (dot(refrDir, refrDir) < 0.01) refrDir = -V;
float d1 = sdIcebergs(p + refrDir * 0.35, 0.0, false);
float d2 = sdIcebergs(p + refrDir * 1.10, 0.0, false);
float d3 = sdIcebergs(p + refrDir * 2.50, 0.0, false);
float opticalDepth = clamp(max(0.0, -d1) * 1.15 + max(0.0, -d2) * 1.65 + max(0.0, -d3) * 1.95, 0.06, 6.5);
float l1 = sdIcebergs(p + Lback * 0.55, 0.0, false);
float l2 = sdIcebergs(p + Laurora * 0.95, 0.0, false);
float thinEdge = exp(-max(0.0, -l1) * 1.85) * 0.60 + exp(-max(0.0, -l2) * 1.45) * 0.40;
vec3 sigmaA = vec3(0.76, 0.28, 0.105);
vec3 transmittance = exp(-sigmaA * opticalDepth * 1.55);
vec3 deepSapphire = vec3(0.005, 0.022, 0.068);
vec3 midGlacial = vec3(0.018, 0.105, 0.245);
vec3 edgeAqua = tintAuroraColor(vec3(0.07, 0.46, 0.74), 0.30);
vec3 iceBody = mix(deepSapphire, midGlacial, clamp(transmittance.b * 0.78, 0.0, 1.0));
iceBody = mix(iceBody, edgeAqua, clamp(thinEdge * transmittance.g * 0.74, 0.0, 0.78));
float ndlMoon = max(dot(N, Lmoon), 0.0);
float ndlAurora = max(dot(N, Laurora), 0.0);
float NoV = max(dot(N, V), 0.0);
vec3 directIce = iceBody * (0.12 * ao + 0.82 * ndlMoon * (0.40 + 0.60 * ao));
vec3 backLight = vec3(0.09, 0.34, 0.62) * thinEdge
+ tintAuroraColor(vec3(0.07, 0.44, 0.34), 0.68) * (0.16 + uAudioEnergy * 0.16) * thinEdge;
vec3 sss = transmittance * backLight * (0.22 + 0.68 * thinEdge) * (1.0 - snowMask * 0.88);
sss += vec3(0.03, 0.10, 0.20) * veins * transmittance.b * (0.26 + 0.42 * ndlMoon) * (1.0 - snowMask);
float fresnel = schlickFresnel(NoV, 0.018);
vec3 R = reflect(-V, N);
vec3 envRefl = mix(vec3(0.006, 0.018, 0.042), vec3(0.04, 0.13, 0.24), clamp(R.y * 0.85 + 0.2, 0.0, 1.0));
envRefl += tintAuroraColor(vec3(0.08, 0.46, 0.32), 0.78) * smoothstep(0.06, 0.62, R.y) * (0.18 + uAudioEnergy * 0.14);
float roughness = mix(0.24 + veins * 0.14, 0.86, snowMask);
float specMoon = ggxSpec(N, V, Lmoon, roughness) * ndlMoon;
float specAurora = ggxSpec(N, V, Laurora, roughness + 0.14) * ndlAurora;
vec3 specCol = vec3(0.55, 0.76, 0.98) * specMoon * 0.30
+ tintAuroraColor(vec3(0.16, 0.68, 0.46), 0.78) * specAurora * (0.12 + uAudioEnergy * 0.09);
vec3 snowBase = vec3(0.40, 0.49, 0.62) * (0.14 * ao + 0.86 * ndlMoon)
+ tintAuroraColor(vec3(0.08, 0.30, 0.22), 0.65) * ndlAurora * (0.08 + uAudioEnergy * 0.05);
vec3 iceFinal = directIce + sss + envRefl * fresnel * (0.85 - snowMask * 0.76) * ao + specCol * (1.0 - snowMask * 0.90);
vec3 col = mix(iceFinal, snowBase, snowMask);
float waterContact = 1.0 - smoothstep(0.0, 0.34, p.y);
col *= mix(1.0, 0.64, waterContact);
col += vec3(0.05, 0.18, 0.32) * exp(-safePow(p.y / 0.055, 2.0)) * 0.32;
return col;
}
float marchTerrain(vec3 ro, vec3 rd, float maxT) {
if (rd.y > 0.44) return -1.0;
float t = 0.8;
if (ro.z > -35.0 && rd.z < -0.05) {
t = max(t, (-35.0 - ro.z) / rd.z);
}
float prevT = t;
int maxSteps = int(uTerrainSteps);
for (int i = 0; i < 120; i++) {
if (i >= maxSteps || t > maxT) break;
vec3 p = ro + rd * t;
if (p.y > 58.0 && rd.y > 0.0) return -1.0;
float footprint = max(0.004, (t * uTanHalfFov * 2.0) / max(uResolution.y, 480.0));
float h = p.y - terrainHeight(p.xz, footprint, 6);
if (h < 0.0018 * t) {
float lo = prevT;
float hi = t;
for (int b = 0; b < 6; b++) {
float mid = 0.5 * (lo + hi);
vec3 mp = ro + rd * mid;
float mh = mp.y - terrainHeight(mp.xz, footprint, 7);
if (mh < 0.0) hi = mid; else lo = mid;
}
return 0.5 * (lo + hi);
}
prevT = t;
t += clamp(h * 0.31, 0.0035 * t, 8.5);
}
return -1.0;
}
float marchIcebergs(vec3 ro, vec3 rd, float maxT) {
if (rd.y > 0.30) return -1.0;
float t = 0.35;
if (ro.z > 6.5 && rd.z < -0.05) {
t = max(t, (6.5 - ro.z) / rd.z);
}
int maxSteps = int(uIceSteps);
for (int i = 0; i < 112; i++) {
if (i >= maxSteps || t > maxT) break;
vec3 p = ro + rd * t;
if (p.y > 13.0 && rd.y > 0.0) return -1.0;
if (p.z < -73.0 && rd.z < 0.0) return -1.0;
float detailFade = 1.0 - smoothstep(12.0, 58.0, t);
float d = sdIcebergs(p, detailFade, t < 56.0);
if (d < max(0.0012, 0.0007 * t)) {
return t;
}
t += max(0.025 + 0.0018 * t, d * 0.84);
}
return -1.0;
}
vec3 traceWaterReflection(vec3 wp, vec3 R, float jitter) {
vec3 rRo = wp + vec3(0.0, 0.03, 0.0);
int reflSteps = int(uReflectSteps);
float tIce = 0.20;
bool hitIce = false;
for (int i = 0; i < 48; i++) {
if (i >= reflSteps || tIce > 66.0) break;
vec3 p = rRo + R * tIce;
if (p.y > 11.0 && R.y > 0.0) break;
float d = sdIcebergs(p, 0.35, tIce < 36.0);
if (d < 0.022) {
hitIce = true;
break;
}
tIce += max(0.10, d * 0.88);
}
if (hitIce) {
vec3 ip = rRo + R * tIce;
vec3 iN = calcIceNormal(ip, tIce, 0.35);
vec3 col = shadeGlacialIce(ip, iN, -R, tIce, 0.35);
return applyArcticAerialPerspective(col, tIce, R);
}
float tTer = 1.0;
if (rRo.z > -20.0 && R.z < -0.05) {
tTer = max(tTer, (-20.0 - rRo.z) / R.z);
}
bool hitTer = false;
int terSteps = max(reflSteps, 38);
for (int i = 0; i < 50; i++) {
if (i >= terSteps || tTer > 250.0) break;
vec3 p = rRo + R * tTer;
if (p.y > 58.0 && R.y > 0.0) break;
float h = p.y - terrainHeight(p.xz, 0.06 + 0.002 * tTer, 5);
if (h < 0.012 * tTer) {
hitTer = true;
break;
}
tTer += max(0.020 * tTer, h * 0.38);
}
if (hitTer) {
vec3 tp = rRo + R * tTer;
vec3 tN = calcTerrainNormal(tp, tTer * 1.25);
vec3 col = shadeBasaltTerrain(tp, tN, -R, tTer);
return applyArcticAerialPerspective(col, tTer, R);
}
return evalSkyAndAurora(rRo, R, 0.5 * (jitter + 0.5), int(uReflectAuroraSteps));
}
void main() {
vec2 res = max(uResolution, vec2(1.0));
vec2 ndc = vUv * 2.0 - 1.0;
float aspect = res.x / res.y;
vec3 ro = uCamPos;
vec3 forward = safeNorm(uCamTarget - ro);
vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
vec3 up = cross(right, forward);
vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
float jitter = ign(gl_FragCoord.xy + fract(uTime * 0.13) * 19.0);
float tWater = (rd.y < -0.0004 && ro.y > 0.0) ? (-ro.y / rd.y) : MAX_DIST;
if (tWater < 0.0 || tWater > MAX_DIST) tWater = MAX_DIST;
float tIce = marchIcebergs(ro, rd, min(tWater, 80.0));
float tLimit = min(tWater, tIce > 0.0 ? tIce : MAX_DIST);
float tTer = marchTerrain(ro, rd, tLimit);
vec3 color = vec3(0.0);
if (tIce > 0.0 && (tTer < 0.0 || tIce < tTer) && tIce < tWater) {
vec3 p = ro + rd * tIce;
float detailFade = 1.0 - smoothstep(12.0, 56.0, tIce);
vec3 N = calcIceNormal(p, tIce, detailFade);
color = shadeGlacialIce(p, N, -rd, tIce, detailFade);
color = applyArcticAerialPerspective(color, tIce, rd);
} else if (tTer > 0.0 && tTer < tWater) {
vec3 p = ro + rd * tTer;
vec3 N = calcTerrainNormal(p, tTer);
color = shadeBasaltTerrain(p, N, -rd, tTer);
color = applyArcticAerialPerspective(color, tTer, rd);
} else if (tWater < MAX_DIST) {
vec3 wp = ro + rd * tWater;
vec3 wN = calcWaterNormal(wp.xz, tWater);
vec3 V = -rd;
float NoV = max(dot(wN, V), 0.002);
float fresnel = schlickFresnel(NoV, 0.02);
vec3 R = reflect(rd, wN);
R.y = max(R.y, 0.006);
R = safeNorm(R);
vec3 reflCol = traceWaterReflection(wp, R, jitter);
vec3 waterDeep = vec3(0.003, 0.007, 0.014);
float dBerg = sdIcebergs(wp, 0.0, false);
float contactAO = smoothstep(0.0, 1.35, dBerg);
float submergedKeel = exp(-max(dBerg, 0.0) * 1.85) * (1.0 - smoothstep(8.0, 52.0, tWater));
vec3 keelGlow = tintAuroraColor(vec3(0.03, 0.22, 0.42), 0.22) * submergedKeel * (0.26 + 0.12 * (1.0 - fresnel));
float meniscus = exp(-safePow(max(dBerg, 0.0) / 0.13, 2.0)) * (1.0 - smoothstep(6.0, 40.0, tWater));
vec3 Lmoon = safeNorm(vec3(-0.62, 0.52, 0.58));
float waterSpec = ggxSpec(wN, V, Lmoon, 0.07) * 0.22 * exp(-tWater * 0.022);
color = mix(waterDeep + keelGlow, reflCol * 0.86, clamp(fresnel * 0.94 + 0.06, 0.0, 0.96));
color *= mix(0.42, 1.0, contactAO);
color += vec3(0.16, 0.34, 0.50) * meniscus * 0.22 + vec3(0.38, 0.54, 0.76) * waterSpec;
color = applyArcticAerialPerspective(color, tWater, rd);
} else {
color = evalSkyAndAurora(ro, rd, jitter, int(uAuroraSteps));
}
color = max(color, vec3(0.0));
if (any(isnan(color)) || any(isinf(color))) {
color = vec3(0.0);
}
gl_FragColor = vec4(color, 1.0);
}`;function gQ(DQ,eQ,Y0={}){let{qualityTier:rQ=0,isSoftwareGl:wQ=!1}=Y0||{},zQ=new Q.Group;zQ.name="iceland-aurora-zero-polygon-raymarch",DQ.add(zQ);let pQ=cQ(256),o=new Q.BufferGeometry;o.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let u=V0(rQ,wQ),H={uNoiseTex:{value:pQ},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:3.6},uSlowTime:{value:1.8},uAudioEnergy:{value:0.42},uSubBass:{value:0.35},uSpectralFlux:{value:0.22},uHighShimmer:{value:0.28},uIdleBlend:{value:0.5},uStageRig:{value:0},uCamPos:{value:new Q.Vector3(0,3.25,16.4)},uCamTarget:{value:new Q.Vector3(0,7,-48)},uTanHalfFov:{value:Math.tan(42*Math.PI/360)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uAuroraSteps:{value:u.auroraSteps},uReflectAuroraSteps:{value:u.reflectAuroraSteps},uTerrainSteps:{value:u.terrainSteps},uIceSteps:{value:u.iceSteps},uShadowSteps:{value:u.shadowSteps},uReflectSteps:{value:u.reflectSteps}},UQ=new Q.ShaderMaterial({uniforms:H,vertexShader:LQ,fragmentShader:_Q,depthWrite:!1,depthTest:!1,toneMapped:!1}),PQ=new Q.Mesh(o,UQ);PQ.frustumCulled=!1,PQ.renderOrder=0,zQ.add(PQ);let P=1600,b=1200;return{root:zQ,bgColor:132626,vFovDeg:42,exposure:1.06,chromatic:0.0009,vignette:0.22,grain:0.011,anamorphic:0.09,anamorphicTint:8320459,gradeSat:1.06,bloom:{threshold:1.18,strength:0.3,radius:0.36},cameraConfig:{baseDist:26,heroHalfWidth:16.5,margin:1.08,minFactor:0.92,maxFactor:1.32},update({ballistics:I,camera:W,adaptiveDist:j,yaw:U,pitch:$,stageRig:V,qualityTier:Y,colorTintHex:D,colorTintStrength:K,resolutionWidth:J,resolutionHeight:S}){let _=Number.isFinite(Y)?Y:rQ;if(u=V0(_,wQ),H.uAuroraSteps.value=u.auroraSteps,H.uReflectAuroraSteps.value=u.reflectAuroraSteps,H.uTerrainSteps.value=u.terrainSteps,H.uIceSteps.value=u.iceSteps,H.uShadowSteps.value=u.shadowSteps,H.uReflectSteps.value=u.reflectSteps,J>0&&S>0)P=J,b=S,H.uResolution.value.set(J,S);let G=Math.max(0,Math.min(1.6,I.bass*0.5+I.subBass*0.24+I.incandescence*0.26));if(H.uTime.value=I.time,H.uSlowTime.value=I.slowTime,H.uAudioEnergy.value=G,H.uSubBass.value=Math.max(0,Math.min(1.5,I.subBass||0)),H.uSpectralFlux.value=Math.max(0,Math.min(1.5,I.spectralFlux||0)),H.uHighShimmer.value=Math.max(0,Math.min(1.5,I.high*0.72+I.mid*0.28)),H.uIdleBlend.value=I.idleBlend??0.5,H.uStageRig.value=Number(V)||0,D&&K>0.001)H.uTintColor.value.set(D),H.uTintStrength.value=Math.max(0,Math.min(0.85,K));else H.uTintColor.value.setHex(16777215),H.uTintStrength.value=0;let F=Math.sin(I.slowTime*0.065)*1.45+U*6.8+(I.tremorX||0)*0.8,v=Math.max(1.85,3.25+Math.cos(I.slowTime*0.055)*0.16+$*2.6),M=16.4+(j-26)*0.34,p=U*3.6,w=7+$*6.2,f=-48;if(H.uCamPos.value.set(F,v,M),H.uCamTarget.value.set(p,w,f),H.uTanHalfFov.value=Math.tan((W?.fov||42)*Math.PI/360),W)W.position.set(F,v,M),W.lookAt(p,w,f);return{shockCenterX:0.5,shockCenterY:0.64,shockRadius:0,shockStrength:0,heatShimmer:0,godRayStrength:0}},getSceneMetrics(){return{pipeline:"zero-polygon-glsl-raymarch",polygonMeshes:0,fullscreenTriangles:1,qualityTier:u.qualityTier,auroraSteps:u.auroraSteps,reflectAuroraSteps:u.reflectAuroraSteps,terrainSteps:u.terrainSteps,iceSteps:u.iceSteps,shadowSteps:u.shadowSteps,reflectSteps:u.reflectSteps,resolution:[P,b]}},dispose(){DQ.remove(zQ),o.dispose(),UQ.dispose(),pQ.dispose()}}}return{ICELAND_AURORA_VERTEX_SHADER:LQ,ICELAND_AURORA_FRAGMENT_SHADER:_Q,getIcelandRaymarchBudget:V0,buildIcelandAuroraRaymarchScene:gQ}}();if(!NQ["cinema-neon-rain.js"])NQ["cinema-neon-rain.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{createAtmosphereSky:cQ}=NQ["atmosphere-sky.js"],{REFLECTION_EXCLUDE_LAYER:LQ,createPlanarReflection:_Q}=NQ["planar-reflection.js"],{createVolumetricStrataLayer:gQ}=NQ["volumetric-strata.js"],DQ=64;function eQ(W=2049){let j=W>>>0;return()=>{return j=Math.imul(j,1664525)+1013904223>>>0,j/4294967296}}class Y0{constructor(W=64){this.bandCount=W,this.levels=new Float32Array(W),this.peaks=new Float32Array(W),this.peakHang=new Float32Array(W),this.peakVel=new Float32Array(W),this.transients=new Float32Array(W),this.averages=new Float32Array(W),this.texData=new Uint8Array(W*2*4),this.meanEnergy=0,this.bassEnergy=0,this.midEnergy=0,this.highEnergy=0}update(W,j,U=0.01667){let $=Math.max(0.001,Math.min(0.1,Number(U)||0.01667)),V=this.bandCount,Y=W?.specSmooth,D=W?.freqMain,K=W?.bands,J=Y&&Y.length>=16?Y.length:D&&D.length>=16?D.length:0,S=K&&K.length>=8?K.length:0,_=j?.time??0,G=Math.max(0,Math.min(1,j?.idleBlend??0)),F=Math.max(Number(W?.energy)||0,(j?.bass||0)*0.5+(j?.mid||0)*0.35+(j?.high||0)*0.25),v=J>0||S>0,M=0;if(J>0)for(let X=0;X<16;X++){let Z=Math.min(J-1,Math.floor(X/16*J*0.5));M+=Y?Y[Z]||0:(D[Z]||0)/255}else if(S>0)for(let X=0;X<Math.min(16,S);X++)M+=K[X]||0;let p=M<0.002&&(Number(W?.energy)||0)<0.005,w=1-Math.exp(-$*28),f=1-Math.exp(-$*5.4),l=1-Math.exp(-$*2.2),x=Math.exp(-$*12),d=0.24,g=1.75,c=0,h=0,JQ=0,n=0;for(let X=0;X<V;X++){let Z=X/(V-1),z=0;if(v&&!p)if(J>0){let y=Math.floor(Math.pow(Z,1.62)*(J*0.7)),E=Math.max(y+1,Math.floor(Math.pow(Math.min(1,(X+1)/V),1.62)*(J*0.7))),C=0,s=0,qQ=0,QQ=Math.min(J,E);for(let m=y;m<QQ;m++){let i=Y?Y[m]||0:(D[m]||0)/255;if(i>C)C=i;s+=i,qQ++}let O=qQ>0?s/qQ:0;z=C*0.62+O*0.38,z*=0.88+Math.pow(Z,0.75)*0.62}else{let y=Z*(S-1),E=Math.floor(y),C=Math.min(S-1,E+1),s=y-E;z=(K[E]||0)*(1-s)+(K[C]||0)*s,z*=0.92+Math.pow(Z,0.7)*0.38}let L=p?0.045+0.035*Math.sin(Z*10.5+_*1.15)*Math.sin(Z*5.2-_*0.7):G*(0.075+0.14*Math.exp(-Math.pow((Z-0.16)/0.11,2))*(0.55+0.45*Math.sin(_*2.1+Z*6))+0.11*Math.exp(-Math.pow((Z-0.48)/0.14,2))*(0.5+0.5*Math.cos(_*1.7-Z*9))+0.08*Math.exp(-Math.pow((Z-0.78)/0.12,2))*(0.5+0.5*Math.sin(_*2.9+Z*13))),q=Math.max(0.02,Math.min(1,z*(1-G*0.65)+L)),A=this.levels[X],B=q>A?A+(q-A)*w:A+(q-A)*f;this.levels[X]=B;let R=Math.max(0,q-A);if(this.transients[X]=Math.min(1,Math.max(this.transients[X]*x,R*3.4)),this.averages[X]+=(B-this.averages[X])*l,B>=this.peaks[X])this.peaks[X]=B,this.peakHang[X]=d,this.peakVel[X]=0;else if(this.peakHang[X]>0)this.peakHang[X]=Math.max(0,this.peakHang[X]-$);else this.peakVel[X]+=g*$,this.peaks[X]=Math.max(B,this.peaks[X]-this.peakVel[X]*$);if(c+=B,Z<0.3)h+=B;else if(Z<0.68)JQ+=B;else n+=B;let k=X*4;this.texData[k]=Math.round(Math.max(0,Math.min(1,B))*255),this.texData[k+1]=Math.round(Math.max(0,Math.min(1,this.peaks[X]))*255),this.texData[k+2]=Math.round(Math.max(0,Math.min(1,this.transients[X]))*255),this.texData[k+3]=Math.round(Math.max(0,Math.min(1,this.averages[X]))*255);let T=(V+X)*4;this.texData[T]=Math.round(Math.max(0,Math.min(1,this.averages[X]))*255),this.texData[T+1]=Math.round(Math.max(0,Math.min(1,Math.max(B,this.peaks[X]*0.92)))*255),this.texData[T+2]=Math.round(Math.max(0,Math.min(1,F))*255),this.texData[T+3]=255}this.meanEnergy=c/V,this.bassEnergy=h/Math.max(1,Math.floor(V*0.3)),this.midEnergy=JQ/Math.max(1,Math.floor(V*0.38)),this.highEnergy=n/Math.max(1,Math.ceil(V*0.32))}}function rQ(){if(typeof document==="undefined"){let D=new Q.DataTexture(new Uint8Array([0,0,0,0]),1,1,Q.RGBAFormat);return D.needsUpdate=!0,D}let W=1024,j=128,U=document.createElement("canvas");U.width=W,U.height=j;let $=U.getContext("2d");$.clearRect(0,0,W,j),$.strokeStyle="rgba(170, 224, 255, 0.38)",$.lineWidth=2,$.beginPath(),$.moveTo(16,20),$.lineTo(W-16,20),$.stroke(),$.strokeStyle="rgba(140, 210, 255, 0.34)",$.lineWidth=1.5;for(let D=0;D<=48;D++){let K=24+D/48*(W-48),J=D%6===0;$.beginPath(),$.moveTo(K,20),$.lineTo(K,J?44:33),$.stroke()}let V=[{u:0.04,text:"32Hz"},{u:0.16,text:"60Hz"},{u:0.31,text:"250Hz"},{u:0.5,text:"1kHz"},{u:0.7,text:"4kHz"},{u:0.88,text:"16kHz"}];$.font="600 26px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",$.textAlign="center",$.textBaseline="top";for(let D of V){let K=24+D.u*(W-48);$.fillStyle="rgba(215, 240, 255, 0.92)",$.fillText(D.text,K,54)}$.font="600 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",$.textAlign="left",$.fillStyle="rgba(255, 165, 92, 0.78)",$.fillText("SONORA RTA-64 // SECTOR 09",24,92),$.textAlign="right",$.fillStyle="rgba(110, 232, 255, 0.78)",$.fillText("PEAK HOLD · dBFS",W-24,92);let Y=new Q.CanvasTexture(U);return Y.colorSpace=Q.SRGBColorSpace,Y.wrapS=Q.ClampToEdgeWrapping,Y.wrapT=Q.ClampToEdgeWrapping,Y.minFilter=Q.LinearMipmapLinearFilter,Y.magFilter=Q.LinearFilter,Y.needsUpdate=!0,Y}let wQ=`varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
varying vec3 vTint;
void main() {
vUv = uv;
#ifdef USE_INSTANCING_COLOR
vTint = instanceColor;
#else
vTint = vec3(1.0);
#endif
#ifdef USE_INSTANCING
vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
mat3 nMat = mat3(modelMatrix) * mat3(instanceMatrix);
#else
vec4 wp = modelMatrix * vec4(position, 1.0);
mat3 nMat = mat3(modelMatrix);
#endif
vWorldPos = wp.xyz;
vWorldNormal = normalize(nMat * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,zQ=`precision highp float;
uniform sampler2D tConcreteAlbedo;
uniform sampler2D tConcreteNormal;
uniform sampler2D tConcreteRough;
uniform float uTime;
uniform float uAudioBass;
uniform float uAudioHigh;
uniform float uRimBoost;
uniform vec3 uWarmAccent;
uniform vec3 uCoolAccent;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
varying vec3 vTint;
float hash21(vec2 p) {
p = fract(p * vec2(127.1, 311.7));
p += dot(p, p + 34.57);
return fract(p.x * p.y);
}
vec3 hash32(vec2 p) {
vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
p3 += dot(p3, p3.yzx + 33.33);
return fract((p3.xxy + p3.yzz) * p3.zyx);
}
vec3 evalParallaxRoom(vec2 roomUv, vec2 cellId, vec3 viewT, float distFade) {
vec3 rnd = hash32(cellId);
float floorCluster = hash21(vec2(cellId.y * 0.5, floor(cellId.x * 0.25)));
float occupied = step(0.46, floorCluster) * step(0.36, rnd.x);
vec2 p = roomUv - 0.5;
float depth = 0.72 + rnd.y * 0.45;
vec3 rd = normalize(vec3(viewT.x, viewT.y, -max(abs(viewT.z), 0.18)));
float tBack = depth / max(0.05, -rd.z);
float tX = ((rd.x > 0.0 ? 0.5 : -0.5) - p.x) / (abs(rd.x) > 0.001 ? rd.x : 0.001);
float tY = ((rd.y > 0.0 ? 0.5 : -0.5) - p.y) / (abs(rd.y) > 0.001 ? rd.y : 0.001);
float tHit = min(tBack, min(max(tX, 0.0), max(tY, 0.0)));
vec3 hitPos = vec3(p, 0.0) + rd * tHit;
bool hitBack = (tBack <= tX && tBack <= tY);
bool hitFloorCeil = (!hitBack && tY <= tX);
float depthShade = exp(-tHit * 0.95);
vec3 darkInterior = vec3(0.012, 0.018, 0.028) * (0.6 + 0.4 * depthShade);
if (occupied < 0.5) {
return darkInterior;
}
float isServer = step(0.76, rnd.z);
float isAmber = step(0.58, rnd.z) * (1.0 - isServer);
vec3 warmOffice = mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.84, 0.62), rnd.y);
vec3 serverCol = mix(uCoolAccent, vec3(0.35, 0.88, 1.0), 0.5);
vec3 amberBay = mix(uWarmAccent, vec3(1.0, 0.48, 0.18), 0.5);
vec3 roomTint = mix(warmOffice, amberBay, isAmber);
roomTint = mix(roomTint, serverCol, isServer);
float lum = 0.0;
if (hitFloorCeil) {
if (hitPos.y > 0.0) {
float strip = (1.0 - smoothstep(0.10, 0.28, abs(hitPos.x))) * (1.0 - smoothstep(0.15, 0.45, abs(fract(hitPos.z * 2.2) - 0.5)));
lum = 0.35 + strip * 1.45;
} else {
lum = 0.22 * depthShade;
}
} else if (hitBack) {
float deskSil = smoothstep(-0.18, -0.05, hitPos.y);
float blinds = 0.82 + 0.18 * sin(roomUv.y * 26.0);
if (isServer > 0.5) {
float rackCols = step(0.18, fract(hitPos.x * 5.0 + 0.5));
float rackLed = step(0.65, hash21(floor(vec2(hitPos.x * 10.0, hitPos.y * 14.0)) + floor(uTime * 1.6 + rnd.x * 9.0)));
lum = (0.30 + rackCols * 0.38 + rackLed * 1.25) * depthShade;
} else {
lum = (0.28 + 0.62 * deskSil) * depthShade * blinds;
}
} else {
lum = (0.34 + 0.26 * (hitPos.y + 0.5)) * depthShade;
}
float mullion = smoothstep(0.04, 0.08, roomUv.x) * smoothstep(0.04, 0.08, 1.0 - roomUv.x)
* smoothstep(0.06, 0.11, roomUv.y) * smoothstep(0.06, 0.11, 1.0 - roomUv.y);
float intensity = (0.45 + 0.65 * rnd.y) * (0.85 + uAudioBass * 0.18);
return mix(darkInterior, roomTint * lum * intensity, mullion * distFade);
}
void main() {
vec3 N = normalize(vWorldNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float dist = length(cameraPosition - vWorldPos);
float isSide = abs(N.x) > abs(N.z) ? 1.0 : 0.0;
float horiz = mix(vWorldPos.x, vWorldPos.z, isSide);
float horizFace = step(0.58, abs(N.y));
float roofMask = step(0.62, N.y);
float soffitMask = step(0.62, -N.y);
vec2 concUv = vec2(horiz * 0.11, vWorldPos.y * 0.11);
vec3 concAlb = texture2D(tConcreteAlbedo, concUv).rgb * vTint;
vec3 concN = texture2D(tConcreteNormal, concUv).xyz * 2.0 - 1.0;
float concRough = texture2D(tConcreteRough, concUv).r;
float rainStreak = sin(horiz * 2.8 + sin(horiz * 0.9) * 1.4) * 0.5 + 0.5;
float wetPatch = smoothstep(0.32, 0.85, rainStreak * 0.65 + (1.0 - concRough) * 0.55);
float effectiveRough = mix(0.62, 0.20, wetPatch);
float bayW = 2.2;
float floorH = 2.75;
vec2 bayCoord = vec2(horiz / bayW, vWorldPos.y / floorH);
vec2 bayId = floor(bayCoord);
vec2 bayF = fract(bayCoord);
float isMegaPier = step(2.6, mod(abs(bayId.x), 4.0));
float isMechFloor = step(4.5, mod(abs(bayId.y), 6.0));
float groundPlinth = 1.0 - smoothstep(4.2, 6.2, vWorldPos.y);
float inWindowX = step(0.20, bayF.x) * step(bayF.x, 0.80);
float inWindowY = step(0.26, bayF.y) * step(bayF.y, 0.76);
float windowMask = (1.0 - horizFace) * (1.0 - isMegaPier) * (1.0 - isMechFloor) * (1.0 - groundPlinth) * inWindowX * inWindowY;
vec3 T = isSide > 0.5 ? vec3(0.0, 0.0, sign(N.x)) : vec3(sign(N.z), 0.0, 0.0);
vec3 B = vec3(0.0, 1.0, 0.0);
vec3 viewT = vec3(dot(V, T), dot(V, B), dot(V, N));
vec3 Np = normalize(N + (T * concN.x + B * concN.y) * (0.34 * (1.0 - windowMask)));
vec3 LleftEQ = vec3(-13.4, 11.4, -20.0) - vWorldPos;
vec3 LrightEQ = vec3(13.4, 11.8, -23.5) - vWorldPos;
vec3 LbridgeEQ = vec3(0.0, 14.5, -34.0) - vWorldPos;
float attenL = 1.0 / (1.0 + dot(LleftEQ, LleftEQ) * 0.0018);
float attenR = 1.0 / (1.0 + dot(LrightEQ, LrightEQ) * 0.0018);
float attenB = 1.0 / (1.0 + dot(LbridgeEQ, LbridgeEQ) * 0.0015);
float ndlL = max(0.0, dot(Np, normalize(LleftEQ)));
float ndlR = max(0.0, dot(Np, normalize(LrightEQ)));
float ndlB = max(0.0, dot(Np, normalize(LbridgeEQ)));
float hemi = 0.5 + 0.5 * Np.y;
vec3 darkConcrete = concAlb * vec3(0.14, 0.17, 0.23) * mix(1.0, 0.64, wetPatch);
float slabShadow = 1.0 - 0.42 * (1.0 - smoothstep(0.0, 0.14, abs(bayF.y - 0.12))) * (1.0 - horizFace);
float pierRib = 1.0 + 0.24 * isMegaPier * (1.0 - smoothstep(0.15, 0.48, abs(bayF.x - 0.5)));
darkConcrete *= slabShadow * pierRib;
vec3 litConcrete = darkConcrete * (
mix(vec3(0.05, 0.07, 0.12), vec3(0.24, 0.34, 0.50), hemi)
+ uWarmAccent * ndlL * attenL * (3.2 + uAudioBass * 1.4)
+ uCoolAccent * ndlR * attenR * (3.4 + uAudioHigh * 1.3)
+ mix(uWarmAccent, uCoolAccent, 0.55) * ndlB * attenB * (2.4 + uAudioBass * 0.9)
);
float fresnel = pow(max(0.0001, 1.0 - clamp(dot(Np, V), 0.0, 1.0)), 3.2);
vec3 rimColor = mix(uWarmAccent, uCoolAccent, smoothstep(-18.0, 18.0, vWorldPos.x));
litConcrete += rimColor * fresnel * (0.28 + 0.34 * wetPatch) * (0.88 + uAudioBass * 0.25) * uRimBoost;
vec3 H1 = normalize(normalize(LleftEQ) + V);
vec3 H2 = normalize(normalize(LrightEQ) + V);
float specPow = mix(20.0, 92.0, 1.0 - effectiveRough);
float sp1 = pow(max(0.0001, dot(Np, H1)), specPow) * attenL * (1.0 - effectiveRough * 0.58);
float sp2 = pow(max(0.0001, dot(Np, H2)), specPow) * attenR * (1.0 - effectiveRough * 0.58);
litConcrete += (uWarmAccent * sp1 * 1.15 + uCoolAccent * sp2 * 1.15);
vec2 roomUv = vec2((bayF.x - 0.20) / 0.60, (bayF.y - 0.26) / 0.50);
float distFade = 1.0 - smoothstep(140.0, 290.0, dist);
vec3 roomCol = windowMask > 0.5 ? evalParallaxRoom(roomUv, bayId + vec2(isSide * 31.0, 0.0), viewT, distFade) : vec3(0.0);
vec3 glassRefl = mix(vec3(0.05, 0.10, 0.18), rimColor * 0.50, fresnel);
vec3 glazedBay = roomCol + glassRefl * (0.26 + 0.54 * fresnel);
vec3 col = mix(litConcrete, glazedBay, windowMask);
if (isMechFloor > 0.5 && horizFace < 0.5) {
float louvre = 0.55 + 0.45 * sin(bayF.y * 46.0);
col *= (0.52 + 0.38 * louvre);
}
float soffitStrip = soffitMask * smoothstep(0.32, 0.48, abs(vUv.y - 0.5));
float roofEdge = roofMask * smoothstep(0.45, 0.50, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)));
col += uCoolAccent * soffitStrip * (0.55 + uAudioHigh * 0.35);
col += vec3(1.4, 0.22, 0.18) * roofEdge * (0.45 + 0.35 * sin(uTime * 1.9 + vWorldPos.x * 0.3));
float heightMist = exp(-max(0.0, vWorldPos.y) * 0.019);
float fogAmt = 1.0 - exp(-pow(max(0.0001, dist * uFogDensity * (0.64 + 0.44 * heightMist)), 1.32));
vec3 mistCol = mix(uFogColor, uFogColor * 1.28 + vec3(0.012, 0.032, 0.054), heightMist * 0.55);
col = mix(col, mistCol, clamp(fogAmt, 0.0, 0.86));
col = max(col, vec3(0.0));
if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(48.0)), 1.0);
}`,pQ=`varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vWorldNormal = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,o=`precision highp float;
uniform sampler2D uEqDataTex;
uniform sampler2D uAudioSpectrumTex;
uniform sampler2D uScaleTex;
uniform float uSpectrumHead;
uniform float uTime;
uniform float uColumns;
uniform float uRows;
uniform float uShowScaleHud;
uniform float uMirrorMode;
uniform float uBrightness;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uSeed;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
float hash21(vec2 p) {
p = fract(p * vec2(123.34, 456.21));
p += dot(p, p + 45.32);
return fract(p.x * p.y);
}
vec3 eqBandColor(float bandU, float heightV) {
vec3 bassLow = vec3(1.15, 0.14, 0.18);
vec3 bassHigh = vec3(1.45, 0.68, 0.12);
vec3 midLow = vec3(0.05, 0.72, 0.92);
vec3 midHigh = vec3(0.18, 1.25, 1.38);
vec3 highLow = vec3(0.42, 0.48, 1.35);
vec3 highTop = vec3(1.18, 1.32, 1.55);
vec3 bassCol = mix(bassLow, bassHigh, smoothstep(0.15, 0.88, heightV));
vec3 midCol = mix(midLow, midHigh, smoothstep(0.15, 0.88, heightV));
vec3 highCol = mix(highLow, highTop, smoothstep(0.20, 0.90, heightV));
float m1 = smoothstep(0.24, 0.38, bandU);
float m2 = smoothstep(0.62, 0.78, bandU);
vec3 col = mix(bassCol, midCol, m1);
col = mix(col, highCol, m2);
if (uTintStrength > 0.001) {
float lum = dot(col, vec3(0.299, 0.587, 0.114));
vec3 warmAlt = mix(uTintColor * 1.45, vec3(1.4, 1.28, 1.08), heightV * 0.45);
vec3 coolAlt = mix(uTintColor.bgr * 1.25 + vec3(0.12, 0.24, 0.36), vec3(1.15, 1.35, 1.5), heightV * 0.4);
vec3 tinted = mix(warmAlt, coolAlt, smoothstep(0.25, 0.82, bandU)) * max(0.45, lum);
col = mix(col, tinted, clamp(uTintStrength * 0.78, 0.0, 0.85));
}
return col;
}
float glassRainStreaks(vec2 uv, float t) {
vec2 g = vec2(uv.x * 26.0, uv.y * 4.5);
vec2 id = floor(g);
vec2 f = fract(g);
float rnd = hash21(id + uSeed * 13.7);
float speed = 0.28 + rnd * 0.42;
float dropY = fract(f.y + t * speed + rnd);
float xOff = (rnd - 0.5) * 0.55 + sin(uv.y * 18.0 + rnd * 12.0) * 0.06;
float dx = abs(f.x - 0.5 - xOff);
float head = 1.0 - smoothstep(0.02, 0.11, length(vec2(dx * 2.2, (dropY - 0.15) * 3.5)));
float trail = (1.0 - smoothstep(0.01, 0.055, dx)) * smoothstep(0.15, 0.72, dropY) * (1.0 - smoothstep(0.72, 0.96, dropY));
return (head * 0.9 + trail * 0.45) * step(0.42, rnd);
}
void main() {
vec3 N = normalize(vWorldNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float dist = length(cameraPosition - vWorldPos);
float hudBottom = uShowScaleHud > 0.5 ? 0.125 : 0.03;
float padX = 0.028;
float padTop = 0.038;
vec2 eqUv = vec2(
(vUv.x - padX) / max(0.001, 1.0 - padX * 2.0),
(vUv.y - hudBottom) / max(0.001, 1.0 - hudBottom - padTop)
);
bool inActiveMatrix = (eqUv.x >= 0.0 && eqUv.x <= 1.0 && eqUv.y >= 0.0 && eqUv.y <= 1.0);
vec3 col = vec3(0.012, 0.016, 0.024);
float inXSpan = step(padX - 0.004, vUv.x) * step(vUv.x, 1.0 - padX + 0.004);
float inYSpan = step(hudBottom - 0.004, vUv.y) * step(vUv.y, 1.0 - padTop + 0.004);
float frameX = ((1.0 - smoothstep(0.002, 0.008, abs(vUv.x - padX))) + (1.0 - smoothstep(0.002, 0.008, abs(vUv.x - (1.0 - padX))))) * inYSpan;
float frameY = ((1.0 - smoothstep(0.002, 0.007, abs(vUv.y - hudBottom))) + (1.0 - smoothstep(0.002, 0.007, abs(vUv.y - (1.0 - padTop))))) * inXSpan;
float frameLine = clamp(frameX + frameY, 0.0, 1.0) * 0.18;
col += mix(vec3(0.24, 0.68, 0.90), uTintColor, uTintStrength * 0.6) * frameLine;
if (inActiveMatrix) {
float colIdx = floor(eqUv.x * uColumns);
float colF = fract(eqUv.x * uColumns);
float rowIdx = floor(eqUv.y * uRows);
float rowF = fract(eqUv.y * uRows);
float rawU = (colIdx + 0.5) / uColumns;
float bandU = rawU;
if (uMirrorMode > 1.5) {
bandU = 1.0 - rawU;
} else if (uMirrorMode > 0.5) {
bandU = abs(rawU * 2.0 - 1.0);
}
vec4 eqSample = texture2D(uEqDataTex, vec2(bandU, 0.25));
float engineSpec = texture2D(uAudioSpectrumTex, vec2(bandU, uSpectrumHead)).r;
float barLevel = clamp(max(eqSample.r, engineSpec * 0.52), 0.03, 0.99);
float peakLevel = clamp(max(eqSample.g, barLevel), 0.04, 0.995);
float transient = eqSample.b;
float brickY = (rowIdx + 0.5) / uRows;
float brickStep = 1.0 / uRows;
float cellX = smoothstep(0.11, 0.19, colF) * smoothstep(0.11, 0.19, 1.0 - colF);
float cellY = smoothstep(0.17, 0.27, rowF) * smoothstep(0.17, 0.27, 1.0 - rowF);
float ledBrick = cellX * cellY;
float ledCore = 1.0 - length((vec2(colF, rowF) - 0.5) * vec2(1.45, 1.6));
ledCore = smoothstep(-0.1, 0.78, ledCore);
float dbGrid = (1.0 - smoothstep(0.002, 0.007, abs(fract(eqUv.y * 4.0) - 0.5))) * 0.04;
col += vec3(0.28, 0.52, 0.72) * dbGrid;
col += vec3(0.018, 0.026, 0.038) * ledBrick;
float isBarOn = step(brickY, barLevel);
float peakDist = abs(brickY - peakLevel);
float isPeakCap = 1.0 - smoothstep(brickStep * 0.45, brickStep * 1.15, peakDist);
vec3 bandCol = eqBandColor(bandU, brickY);
if (isBarOn > 0.5) {
float crestBoost = smoothstep(max(0.0, barLevel - 0.18), barLevel, brickY);
float hdrGain = (0.86 + crestBoost * 0.44 + transient * 0.30) * uBrightness;
col += bandCol * ledBrick * (0.70 + 0.38 * ledCore) * hdrGain;
}
if (isPeakCap > 0.01) {
vec3 capCol = mix(bandCol * 1.32, vec3(1.55, 1.68, 1.88), 0.52);
col += capCol * ledBrick * isPeakCap * (1.38 + transient * 0.45) * uBrightness;
}
float glowFalloff = exp(-max(0.0, eqUv.y - barLevel) * 11.5);
col += bandCol * glowFalloff * 0.08 * barLevel * uBrightness;
}
if (uShowScaleHud > 0.5 && vUv.y < hudBottom) {
vec2 scaleUv = vec2(vUv.x, vUv.y / hudBottom);
vec4 hud = texture2D(uScaleTex, scaleUv);
vec3 hudTint = mix(vec3(0.85, 0.96, 1.0), uTintColor * 1.3 + vec3(0.35), uTintStrength * 0.45);
col = mix(col, hud.rgb * hudTint * 1.25, hud.a * 0.92);
}
float fresnel = pow(max(0.0001, 1.0 - clamp(abs(dot(N, V)), 0.0, 1.0)), 3.2);
float rainGlint = glassRainStreaks(vUv, uTime);
col += vec3(0.10, 0.16, 0.26) * fresnel * 0.55;
col += (vec3(0.45, 0.72, 0.95) + col * 0.35) * rainGlint * 0.24;
float fogAmt = 1.0 - exp(-pow(max(0.0001, dist * uFogDensity * 0.58), 1.35));
col = mix(col, uFogColor * 1.15, clamp(fogAmt, 0.0, 0.78));
col = max(col, vec3(0.0));
if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(42.0)), 1.0);
}`,u=`uniform mat4 uTextureMatrix;
varying vec4 vReflectCoord;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vReflectCoord = uTextureMatrix * wp;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,H=`precision highp float;
uniform sampler2D tReflection;
uniform sampler2D tNormalMap;
uniform sampler2D tRoughnessMap;
uniform float uTime;
uniform float uAudioBass;
uniform float uAudioHigh;
uniform vec3 uWarmAccent;
uniform vec3 uCoolAccent;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec4 vReflectCoord;
varying vec3 vWorldPos;
varying vec2 vUv;
float hash21(vec2 p) {
p = fract(p * vec2(123.34, 456.21));
p += dot(p, p + 45.32);
return fract(p.x * p.y);
}
vec2 hash22(vec2 p) {
float n = hash21(p);
return vec2(n, hash21(p + n * 19.37));
}
vec2 computeSplashRipples(vec2 pos, float t, float distAtten) {
if (distAtten < 0.02) return vec2(0.0);
vec2 slope = vec2(0.0);
for (int layer = 0; layer < 3; layer++) {
float fl = float(layer);
float freq = 0.95 + fl * 0.68;
vec2 p = pos * freq + vec2(fl * 17.3, fl * 31.7);
vec2 cell = floor(p);
vec2 local = fract(p) - 0.5;
vec2 rnd = hash22(cell + fl * 23.1);
float life = fract(t * (0.85 + rnd.x * 0.45) + rnd.y);
vec2 center = (rnd - 0.5) * 0.56;
vec2 delta = local - center;
float d = length(delta);
float radius = life * 0.42;
float ringDist = d - radius;
float env = exp(-ringDist * ringDist * 220.0) * (1.0 - life) * smoothstep(0.0, 0.08, life);
float wave = sin(ringDist * 64.0) * env;
vec2 dir = delta / max(0.001, d);
slope += dir * wave * (0.48 + fl * 0.14);
}
return slope * distAtten;
}
void main() {
vec3 V = normalize(cameraPosition - vWorldPos);
float dist = length(cameraPosition - vWorldPos);
vec2 xz = vWorldPos.xz;
vec2 macroUv = xz * 0.042;
vec2 microUv = xz * 0.24;
vec3 nMicro = texture2D(tNormalMap, microUv).xyz * 2.0 - 1.0;
vec3 nMacro = texture2D(tNormalMap, macroUv).xyz * 2.0 - 1.0;
float rMicro = texture2D(tRoughnessMap, microUv).r;
float rMacro = texture2D(tRoughnessMap, macroUv + vec2(0.19, 0.61)).r;
float tireTrack = exp(-pow((abs(xz.x) - 4.4) / 2.8, 2.0)) + exp(-pow((abs(xz.x) - 10.6) / 2.2, 2.0)) * 0.85;
float macroPuddle = sin(xz.x * 0.19 + 0.8) * cos(xz.y * 0.11 - 0.5) * 0.5 + 0.5;
float puddleField = rMacro * 0.52 + macroPuddle * 0.34 + tireTrack * 0.38;
float puddleMask = smoothstep(0.42, 0.72, puddleField);
float rough = mix(clamp(0.28 + rMicro * 0.22, 0.24, 0.48), 0.040, puddleMask);
float rippleAtten = 1.0 - smoothstep(22.0, 82.0, dist);
vec2 rippleSlope = computeSplashRipples(xz, uTime, rippleAtten) * (0.20 + 0.85 * puddleMask);
float grainAmp = mix(0.26, 0.022, puddleMask);
vec3 N = normalize(vec3(
(nMicro.x * 0.72 + nMacro.x * 0.28) * grainAmp + rippleSlope.x * 0.18,
1.0,
(nMicro.y * 0.72 + nMacro.y * 0.28) * grainAmp + rippleSlope.y * 0.18
));
vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
float distScale = 1.0 / (1.0 + dist * 0.015);
vec2 perturb = N.xz * (0.20 + rough * 0.88) * distScale;
vec2 reflUv = clamp(projUv + perturb, 0.002, 0.998);
vec3 refl = texture2D(tReflection, reflUv).rgb;
float blurX = rough * 0.009;
float blurY = rough * 0.022;
if (blurY > 0.0012) {
vec3 acc = refl * 0.28;
acc += texture2D(tReflection, clamp(reflUv + vec2(blurX, 0.0), 0.002, 0.998)).rgb * 0.12;
acc += texture2D(tReflection, clamp(reflUv - vec2(blurX, 0.0), 0.002, 0.998)).rgb * 0.12;
acc += texture2D(tReflection, clamp(reflUv + vec2(0.0, blurY), 0.002, 0.998)).rgb * 0.14;
acc += texture2D(tReflection, clamp(reflUv - vec2(0.0, blurY), 0.002, 0.998)).rgb * 0.14;
acc += texture2D(tReflection, clamp(reflUv + vec2(0.0, blurY * 2.1), 0.002, 0.998)).rgb * 0.10;
acc += texture2D(tReflection, clamp(reflUv - vec2(0.0, blurY * 2.1), 0.002, 0.998)).rgb * 0.10;
refl = acc;
}
float NdotV = clamp(dot(N, V), 0.02, 1.0);
float f0 = mix(0.03, 0.055, puddleMask);
float fresnel = f0 + (1.0 - f0) * pow(max(0.0001, 1.0 - NdotV), 4.2);
float reflWeight = mix(0.46, 1.18, puddleMask) * (0.42 + 0.58 * fresnel);
vec3 tarmac = vec3(0.015, 0.019, 0.028) * (0.72 + 0.45 * rMicro);
float crackMask = 1.0 - smoothstep(0.04, 0.16, abs(nMacro.x + nMacro.y));
tarmac *= (1.0 - crackMask * 0.25);
float wear = smoothstep(0.24, 0.65, rMicro + 0.18);
float centerDouble = (1.0 - smoothstep(0.05, 0.14, abs(abs(xz.x) - 0.34))) * step(abs(xz.x), 1.0);
float outerDash = (1.0 - smoothstep(0.06, 0.16, abs(abs(xz.x) - 6.2))) * step(0.45, fract(xz.y * 0.12));
float curbStripe = 1.0 - smoothstep(0.07, 0.22, abs(abs(xz.x) - 12.2));
float crosswalk = step(abs(xz.x), 11.4) * (1.0 - smoothstep(0.18, 0.45, abs(fract(xz.x * 0.42) - 0.5)))
* (1.0 - smoothstep(0.6, 1.8, abs(xz.y + 8.5)));
tarmac += vec3(0.16, 0.11, 0.035) * centerDouble * wear * (1.0 - puddleMask * 0.6);
tarmac += vec3(0.12, 0.13, 0.15) * (outerDash + crosswalk * 0.7) * wear * (1.0 - puddleMask * 0.55);
tarmac += vec3(0.06, 0.075, 0.095) * curbStripe;
tarmac *= mix(1.0, 0.40, puddleMask);
vec3 L1 = normalize(vec3(-13.4, 11.4, -20.0) - vWorldPos);
vec3 L2 = normalize(vec3(13.4, 11.8, -23.5) - vWorldPos);
vec3 H1 = normalize(L1 + V);
vec3 H2 = normalize(L2 + V);
float specPow = mix(38.0, 220.0, puddleMask);
float s1 = pow(max(0.0001, dot(N, H1)), specPow) * (0.45 + 0.55 * puddleMask);
float s2 = pow(max(0.0001, dot(N, H2)), specPow) * (0.45 + 0.55 * puddleMask);
vec3 specCol = uWarmAccent * s1 * (0.36 + uAudioBass * 0.28) + uCoolAccent * s2 * (0.36 + uAudioHigh * 0.28);
float reflLum = clamp(dot(refl, vec3(0.30, 0.58, 0.12)), 0.0, 2.0);
float ringSpark = length(rippleSlope) * (0.12 + 0.88 * reflLum) * puddleMask * (0.45 + 0.55 * fresnel);
vec3 ringCol = mix(uWarmAccent, uCoolAccent, smoothstep(-10.0, 10.0, xz.x)) * ringSpark * 0.065;
vec3 col = tarmac * (1.0 - fresnel * 0.52) + refl * reflWeight + specCol + ringCol;
float fogFactor = 1.0 - exp(-pow(max(0.0001, dist * uFogDensity * 1.12), 1.32));
float farHorizonBlend = smoothstep(140.0, 310.0, dist);
vec3 farFogCol = uFogColor * 1.18 + vec3(0.008, 0.022, 0.042);
col = mix(col, farFogCol, clamp(max(fogFactor, farHorizonBlend * 0.96), 0.0, 0.99));
col = max(col, vec3(0.0));
if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(48.0)), 1.0);
}`,UQ=`attribute vec3 aOffset;
attribute vec3 aSeed;
uniform float uTime;
uniform float uWindShear;
varying vec2 vUv;
varying float vLayer;
varying float vDepthFade;
varying vec3 vWorldCenter;
varying float vPhase;
void main() {
vUv = uv;
vLayer = aSeed.z;
vPhase = aSeed.x;
float fallH = 52.0;
float speed = mix(17.0, 29.0, aSeed.y);
float y = mod(aOffset.y - uTime * speed + aSeed.x * fallH, fallH);
float windDrift = (fallH - y) * uWindShear;
vec3 center = vec3(aOffset.x + windDrift, y, aOffset.z);
vWorldCenter = center;
float widthScale = vLayer > 1.5 ? 0.036 : (vLayer > 0.5 ? 0.020 : 0.028);
float lenScale = vLayer > 1.5 ? 1.25 : (vLayer > 0.5 ? (1.05 + aSeed.y * 0.55) : 1.65);
vec3 rainAxis = normalize(vec3(uWindShear, 1.0, 0.0));
vec3 toCam = normalize(cameraPosition - center);
vec3 side = normalize(cross(rainAxis, toCam));
vec3 worldPos = center + side * (position.x * widthScale) + rainAxis * (position.y * lenScale);
float dist = length(cameraPosition - center);
if (vLayer > 1.5) {
vDepthFade = smoothstep(3.8, 9.2, dist) * (1.0 - smoothstep(16.0, 25.0, dist));
} else if (vLayer > 0.5) {
vDepthFade = smoothstep(6.5, 16.0, dist) * (1.0 - smoothstep(58.0, 92.0, dist));
} else {
vDepthFade = smoothstep(34.0, 58.0, dist) * (1.0 - smoothstep(130.0, 190.0, dist));
}
gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}`,PQ=`precision highp float;
uniform float uAudioHigh;
uniform float uAudioBass;
uniform vec3 uWarmAccent;
uniform vec3 uCoolAccent;
varying vec2 vUv;
varying float vLayer;
varying float vDepthFade;
varying vec3 vWorldCenter;
varying float vPhase;
void main() {
float along = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.32, 1.0, vUv.y));
float across = vLayer > 1.5
? exp(-pow((vUv.x - 0.5) * 3.4, 2.0))
: (1.0 - smoothstep(0.05, 0.48, abs(vUv.x - 0.5)));
float dLeft = length(vWorldCenter - vec3(-13.4, 11.4, -20.0));
float dRight = length(vWorldCenter - vec3(13.4, 11.8, -23.5));
float dBridge = length(vWorldCenter - vec3(0.0, 14.5, -34.0));
float spillL = exp(-dLeft * 0.058);
float spillR = exp(-dRight * 0.058);
float spillB = exp(-dBridge * 0.048);
float totalSpill = spillL + spillR + spillB;
vec3 baseTint = vec3(0.36, 0.54, 0.78);
vec3 litTint = baseTint * 0.34
+ uWarmAccent * spillL * (0.85 + uAudioBass * 0.45)
+ uCoolAccent * spillR * (0.95 + uAudioHigh * 0.45)
+ mix(uWarmAccent, uCoolAccent, 0.5) * spillB * 0.65;
float layerOpacity = vLayer > 1.5 ? 0.065 : (vLayer > 0.5 ? 0.165 : 0.085);
float glint = 0.68 + 0.42 * step(0.84, fract(vPhase * 19.7 + vUv.y));
float alpha = along * across * vDepthFade * layerOpacity * (0.72 + totalSpill * 0.85 + uAudioHigh * 0.22);
if (alpha < 0.004) discard;
gl_FragColor = vec4(litTint * glint * (0.95 + totalSpill * 0.55), alpha);
}`,P=`attribute vec4 aOrigin;
attribute vec2 aScale;
uniform float uTime;
varying vec2 vUv;
varying float vLife;
varying float vSide;
varying float vPhase;
void main() {
vUv = uv;
float life = fract(uTime * 0.09 + aOrigin.w);
vLife = life;
vSide = sign(aOrigin.x);
vPhase = aOrigin.w;
float yOff = life * aScale.y;
float driftX = sin(uTime * 0.35 + aOrigin.w * 6.2831) * 0.85 * life + life * 1.15;
vec3 center = vec3(aOrigin.x + driftX, aOrigin.y + yOff, aOrigin.z);
float szW = aScale.x * (0.48 + life * 0.92);
float szH = aScale.x * (1.25 + life * 1.45);
vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
vec3 wp = center + right * (position.x * szW) + up * (position.y * szH);
gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`,b=`precision highp float;
uniform sampler2D tCloudSprite;
uniform float uTime;
uniform float uAudioBass;
uniform vec3 uWarmAccent;
uniform vec3 uCoolAccent;
varying vec2 vUv;
varying float vLife;
varying float vSide;
varying float vPhase;
void main() {
vec2 warpedUv = vec2(
vUv.x + sin(vUv.y * 5.2 - uTime * 0.7 + vPhase * 12.0) * 0.14,
vUv.y
);
vec4 s1 = texture2D(tCloudSprite, warpedUv);
vec4 s2 = texture2D(tCloudSprite, fract(warpedUv * vec2(1.4, 2.2) - vec2(0.0, uTime * 0.18 + vPhase)));
float edgeMask = (1.0 - smoothstep(0.18, 0.48, abs(vUv.x - 0.5)))
* smoothstep(0.04, 0.28, vUv.y) * (1.0 - smoothstep(0.55, 0.96, vUv.y));
float wisp = s1.a * (0.45 + 0.55 * s2.r) * edgeMask;
float lifeFade = smoothstep(0.0, 0.20, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
float alpha = wisp * lifeFade * 0.14;
if (alpha < 0.004) discard;
vec3 baseMist = vec3(0.24, 0.36, 0.48);
vec3 sideGlow = vSide < 0.0 ? mix(baseMist, uWarmAccent * 0.42, 0.32) : mix(baseMist, uCoolAccent * 0.48, 0.38);
vec3 col = mix(sideGlow, baseMist * 0.85, smoothstep(0.15, 0.75, vLife));
col *= (0.85 + uAudioBass * 0.20);
gl_FragColor = vec4(col, alpha);
}`;function I(W,j,{hdrFloatSupported:U=!0,isSoftwareGl:$=!1}={}){let V=[],Y=eQ(204917),D=new Q.Object3D,K=new Q.Color,J=new Q.Color(2679551),S=new Q.Vector3,_=660514;W.background=new Q.Color(396310),W.fog=new Q.FogExp2(660514,0.0064),W.environment=j.envRT.texture,W.environmentIntensity=0.68;let G=cQ({radius:460,sunDir:[0.06,-0.14,-0.98],sunIntensity:0.16,sunDiscSize:0,turbidity:4.6,mieG:0.72,horizonHaze:0.92,horizonColor:858925,zenithTint:198416,alpenglowColor:1585740,alpenglowStrength:0.14,starIntensity:0.02,nightFloor:0.04});W.add(G.mesh),V.push(G);let F=new Y0(64),v=new Q.DataTexture(F.texData,64,2,Q.RGBAFormat,Q.UnsignedByteType);v.minFilter=Q.LinearFilter,v.magFilter=Q.LinearFilter,v.wrapS=Q.ClampToEdgeWrapping,v.wrapT=Q.ClampToEdgeWrapping,v.generateMipmaps=!1,v.needsUpdate=!0,V.push(v);let M=rQ();V.push(M);let p=new Q.DataTexture(new Uint8Array([0,0,0,255]),1,1,Q.RGBAFormat);p.needsUpdate=!0,V.push(p);let w=_Q({yLevel:0,hdrFloatSupported:U,clipBias:0.015});V.push(w);let f={tReflection:{value:w.texture},uTextureMatrix:{value:w.textureMatrix},tNormalMap:{value:j.basalt.normalMap},tRoughnessMap:{value:j.basalt.roughnessMap},uTime:{value:0},uAudioBass:{value:0},uAudioHigh:{value:0},uWarmAccent:{value:new Q.Color(16740912)},uCoolAccent:{value:new Q.Color(2155775)},uFogColor:{value:new Q.Color(660514)},uFogDensity:{value:0.0068}},l=new Q.ShaderMaterial({uniforms:f,vertexShader:u,fragmentShader:H,depthWrite:!0,depthTest:!0,fog:!1}),x=new Q.PlaneGeometry(360,440,1,1);x.rotateX(-Math.PI/2);let d=new Q.Mesh(x,l);d.position.set(0,0,-175),d.renderOrder=1,W.add(d),V.push(x,l);let g={tConcreteAlbedo:{value:j.brutalistConcrete.map},tConcreteNormal:{value:j.brutalistConcrete.normalMap},tConcreteRough:{value:j.brutalistConcrete.roughnessMap},uTime:{value:0},uAudioBass:{value:0},uAudioHigh:{value:0},uRimBoost:{value:1},uWarmAccent:{value:new Q.Color(16742964)},uCoolAccent:{value:new Q.Color(2286847)},uFogColor:{value:new Q.Color(660514)},uFogDensity:{value:0.0068}},c=new Q.ShaderMaterial({uniforms:g,vertexShader:wQ,fragmentShader:zQ,fog:!1});V.push(c);let h=new Q.MeshStandardMaterial({color:1712686,map:j.brushedMetal.map,normalMap:j.brushedMetal.normalMap,roughnessMap:j.brushedMetal.roughnessMap,metalness:0.82,roughness:0.36});V.push(h);let JQ=new Q.MeshStandardMaterial({color:2502978,map:j.brutalistConcrete.map,normalMap:j.brutalistConcrete.normalMap,roughnessMap:j.brutalistConcrete.roughnessMap,metalness:0.12,roughness:0.58});V.push(JQ);let n=new Q.HemisphereLight(3824268,725018,0.95);W.add(n);let X=new Q.DirectionalLight(8173823,0.85);X.position.set(-24,52,22),W.add(X);let Z=new Q.PointLight(16739116,16,48,1.6);Z.position.set(-12,10,-20),W.add(Z);let z=new Q.PointLight(2024191,18,52,1.6);z.position.set(12,11,-24),W.add(z);let L=[],q=[],A=[],B=[],R=(N,t,HQ,tQ,nQ,WQ,RQ=14411510)=>{L.push({x:N,y:t,z:HQ,sx:tQ,sy:nQ,sz:WQ,tintHex:RQ})},k=(N,t,HQ,tQ,nQ,WQ,RQ=0,J0=0,TQ=0,Q0=9347256)=>{q.push({x:N,y:t,z:HQ,sx:tQ,sy:nQ,sz:WQ,rx:RQ,ry:J0,rz:TQ,tintHex:Q0})},T=(N,t,HQ,tQ,nQ,WQ,RQ=0,J0=0,TQ=0,Q0=10005956)=>{A.push({x:N,y:t,z:HQ,sx:tQ,sy:nQ,sz:WQ,rx:RQ,ry:J0,rz:TQ,tintHex:Q0})},y=(N,t,HQ,tQ,nQ,WQ,RQ)=>{B.push({x:N,y:t,z:HQ,sx:tQ,sy:nQ,sz:WQ,colorHex:RQ})},E=(N,t,HQ,tQ,nQ,WQ,RQ=2)=>{let J0=WQ<0?14542322:13689589,TQ=5.4+Y()*2.2;R(N,TQ*0.5,t,HQ*1.08,TQ,tQ*1.08,12372186),k(N,TQ+0.45,t,HQ*1.14,0.9,tQ*1.14,0,0,0,8031398);let Q0=nQ*0.68,C0=TQ+Q0*0.5;R(N,C0,t,HQ,Q0,tQ,J0);let D0=TQ+Q0+1.8;T(N,D0,t,HQ*0.88,3.6,tQ*0.88,0,0,0,6452362),k(N,D0+2,t,HQ*1.05,0.75,tQ*1.05,0,0,0,8360877);let F0=nQ*0.3+Y()*12,FQ=HQ*(0.64+Y()*0.12),EQ=tQ*(0.66+Y()*0.12),w0=D0+2.3+F0*0.5;if(R(N+WQ*(HQ*0.1),w0,t-0.5,FQ,F0,EQ,13293806),RQ>=1){let U0=N-WQ*(HQ*0.5),L0=RQ>=2?4:2;for(let B0=0;B0<L0;B0++){let P0=t+(B0/Math.max(1,L0-1)-0.5)*(tQ*0.82),N0=TQ+Q0+2.5;k(U0-WQ*0.55,N0*0.5,P0,1.15,N0,0.85,0,0,0,8228776),k(U0-WQ*0.85,1.3,P0,1.1,2.6,1,0,0,0,7176086)}if(RQ>=2){let B0=t+tQ*0.5;for(let P0 of[-0.34,0.34])k(N+P0*HQ,(TQ+Q0)*0.5,B0+0.55,0.95,TQ+Q0,1.1,0,0,0,7768226);for(let P0=0;P0<3;P0++){let N0=TQ+6.5+P0*(Q0*0.28);k(U0-WQ*0.95,N0,t,1.7,0.5,tQ*0.78,0,0,0,7110036),T(U0-WQ*1.7,N0+0.7,t,0.16,0.22,tQ*0.78)}T(U0-WQ*0.45,D0,t,0.32,0.32,tQ*0.78,0.38,0,0),T(U0-WQ*0.45,D0,t,0.32,0.32,tQ*0.78,-0.38,0,0),T(U0-WQ*0.38,(TQ+Q0)*0.5,t+tQ*0.28,0.44,Q0*0.85,0.44),y(U0-WQ*0.62,D0,t,0.2,0.24,tQ*0.72,WQ<0?16734762:2024191)}}let q0=w0+F0*0.5;if(T(N+WQ*1.2,q0+1.6,t,FQ*0.42,3.2,EQ*0.42),Y()>0.22){let U0=12+Y()*18,L0=N+WQ*(HQ*0.12);T(L0,q0+U0*0.5,t-0.4,0.46,U0,0.46),T(L0,q0+U0*0.55,t-0.4,2.2,0.26,0.26),y(L0,q0+U0+0.4,t-0.4,0.65,0.65,0.65,16721956)}};k(-18.5,0.16,-155,12,0.32,390,0,0,0,6056830),k(18.5,0.16,-155,12,0.32,390,0,0,0,6056830);for(let N=6;N>=-140;N-=16)for(let t of[-1,1]){let HQ=t*12.7;if(T(HQ,0.34,N,0.85,0.1,2),y(HQ,0.37,N,0.45,0.06,1.5,t<0?16729634:1627391),N<-26||N>-2)T(t*13.6,2.4,N,0.22,4.8,0.22),T(t*12.6,4.75,N,2.1,0.18,0.24),y(t*11.8,4.62,N,0.85,0.12,0.3,t<0?16755284:7399679)}for(let N=0;N<14;N++){let t=6-N*16.5;for(let HQ of[-1,1]){let tQ=12+Y()*6.5,nQ=11.5+Y()*4.5,WQ=36+Y()*34+N*2.6,J0=HQ*((N===0?22.8:16.8)+tQ*0.5+Y()*2);E(J0,t,tQ,nQ,WQ,HQ,N<6?2:1);for(let TQ=1;TQ<=3;TQ++){let Q0=13+Y()*10,C0=12+Y()*8,D0=28+Y()*48+TQ*6,F0=HQ*(36+TQ*24+Y()*10),FQ=t-TQ*5+(Y()-0.5)*12;E(F0,FQ,Q0,C0,D0,HQ,TQ===1&&N<4?1:0)}}}let C=[{x:-20,z:-175,w:18,d:18,h:78,side:-1},{x:20,z:-182,w:18,d:18,h:84,side:1},{x:-16,z:-215,w:18,d:20,h:98,side:-1},{x:16,z:-222,w:18,d:20,h:102,side:1},{x:-26,z:-248,w:26,d:24,h:118,side:-1},{x:28,z:-254,w:26,d:24,h:122,side:1},{x:-9,z:-272,w:15,d:18,h:112,side:-1},{x:11,z:-286,w:16,d:18,h:124,side:1},{x:-38,z:-308,w:34,d:28,h:144,side:-1},{x:40,z:-314,w:34,d:28,h:148,side:1},{x:-1,z:-318,w:22,d:24,h:142,side:1}];for(let N of C)E(N.x,N.z,N.w,N.d,N.h,N.side,0),y(N.x-N.side*(N.w*0.22),N.h*0.42,N.z+N.d*0.52,0.35,N.h*0.52,0.25,N.side<0?2024191:16740408),y(N.x,N.h*0.72,N.z+N.d*0.52,N.w*0.58,0.32,0.25,2155775);let s=[{z:-34,y:14.5,span:35,h:4.8,d:4.6},{z:-66,y:20.5,span:37,h:5.2,d:5},{z:-108,y:27,span:40,h:4.4,d:4.6},{z:-146,y:11.5,span:44,h:2.2,d:4.2},{z:-192,y:18,span:48,h:2.4,d:4.4}];for(let N of s){T(0,N.y+N.h*0.48,N.z,N.span,0.72,N.d),T(0,N.y-N.h*0.48,N.z,N.span,0.78,N.d),R(0,N.y,N.z,N.span*0.94,N.h*0.76,N.d*0.74,11057874);for(let t=-15;t<=15;t+=5)if(T(t,N.y,N.z+N.d*0.48,0.38,N.h,0.38),T(t,N.y,N.z-N.d*0.48,0.38,N.h,0.38),t<15)T(t+2.5,N.y,N.z-N.d*0.48,0.26,N.h*1.25,0.26,0,0,0.65),T(t+2.5,N.y,N.z-N.d*0.48,0.26,N.h*1.25,0.26,0,0,-0.65);y(0,N.y-N.h*0.54,N.z,N.span*0.8,0.16,0.24,N.z<-120?16740408:2155775)}let qQ=[{name:"hero-left",pos:[-13.3,11.4,-20],rotY:0.56,w:7.4,h:12.6,cols:32,rows:48,showHud:1,mirrorMode:0,brightness:1.12,wallAnchorX:-16.8,seed:1.1},{name:"hero-right",pos:[13.3,11.8,-23.5],rotY:-0.56,w:7.4,h:12.8,cols:32,rows:48,showHud:1,mirrorMode:2,brightness:1.12,wallAnchorX:16.8,seed:2.3},{name:"bridge-near",pos:[0,14.5,-31.55],rotY:0,w:22.8,h:4.5,cols:48,rows:32,showHud:1,mirrorMode:0,brightness:1.14,wallAnchorX:0,isBridge:!0,seed:3.7},{name:"bridge-mid",pos:[0,20.5,-63.35],rotY:0,w:25,h:4.8,cols:48,rows:32,showHud:1,mirrorMode:1,brightness:1.1,wallAnchorX:0,isBridge:!0,seed:4.9},{name:"wing-left",pos:[-21.2,11.8,-11.5],rotY:0.44,w:5.8,h:13.2,cols:28,rows:46,showHud:1,mirrorMode:0,brightness:1.06,wallAnchorX:-24.5,seed:5.5},{name:"wing-right",pos:[21.2,12,-12],rotY:-0.44,w:5.8,h:13.2,cols:28,rows:46,showHud:1,mirrorMode:2,brightness:1.06,wallAnchorX:24.5,seed:6.7},{name:"vu-l1",pos:[-14.2,11.5,-45.5],rotY:0.46,w:4.4,h:13.5,cols:24,rows:42,showHud:0,mirrorMode:0,brightness:1.02,wallAnchorX:-16.8,seed:7.2},{name:"vu-r1",pos:[14.2,12.4,-50],rotY:-0.46,w:4.6,h:14,cols:24,rows:42,showHud:0,mirrorMode:2,brightness:1.02,wallAnchorX:16.8,seed:8.4},{name:"vu-l2",pos:[-14.6,15.5,-79],rotY:0.36,w:5.4,h:16,cols:24,rows:40,showHud:0,mirrorMode:0,brightness:0.98,wallAnchorX:-17.2,seed:9.1},{name:"vu-r2",pos:[14.6,16,-86],rotY:-0.36,w:5.4,h:16,cols:24,rows:40,showHud:0,mirrorMode:2,brightness:0.98,wallAnchorX:17.2,seed:10.3}],QQ=new Q.PlaneGeometry(1,1);V.push(QQ);let O=[],m=[];for(let N of qQ){let t=Math.sin(N.rotY),HQ=Math.cos(N.rotY),tQ=-0.34;T(N.pos[0]+t*-0.34,N.pos[1],N.pos[2]+HQ*-0.34,N.w+0.56,N.h+0.56,0.56,0,N.rotY,0,6846864);for(let RQ of[-1,1])T(N.pos[0]+t*0.08,N.pos[1]+RQ*(N.h*0.5+0.18),N.pos[2]+HQ*0.08,N.w+0.72,0.34,0.48,0,N.rotY,0,9085114);for(let RQ of[-1,1]){let J0=RQ*(N.w*0.5+0.18);T(N.pos[0]+HQ*J0+t*0.08,N.pos[1],N.pos[2]-t*J0+HQ*0.08,0.34,N.h+0.56,0.48,0,N.rotY,0,9085114);for(let TQ of[-1,1]){let Q0=RQ*(N.w*0.5+0.24),C0=TQ*(N.h*0.5+0.24);T(N.pos[0]+HQ*Q0+t*0.14,N.pos[1]+C0,N.pos[2]-t*Q0+HQ*0.14,0.62,0.62,0.62,0,N.rotY,0,10269388)}}if(!N.isBridge){let RQ=N.wallAnchorX,J0=Math.sign(RQ),TQ=N.pos[0]+J0*(N.w*0.16),Q0=N.pos[2]-Math.abs(t)*(N.w*0.25)-0.85,C0=(TQ+RQ)*0.5,D0=Math.max(1.8,Math.abs(RQ-TQ)+0.45);for(let F0 of[-0.36,0,0.36]){let FQ=N.pos[1]+F0*N.h;T(C0,FQ,Q0,D0,0.34,0.38),T(C0,FQ-0.95,Q0,D0*0.9,0.22,0.24,0,0,J0*0.42)}}let nQ=new Q.ShaderMaterial({uniforms:{uEqDataTex:{value:v},uAudioSpectrumTex:{value:p},uScaleTex:{value:M},uSpectrumHead:{value:0},uTime:{value:0},uColumns:{value:N.cols},uRows:{value:N.rows},uShowScaleHud:{value:N.showHud},uMirrorMode:{value:N.mirrorMode},uBrightness:{value:N.brightness},uTintColor:{value:new Q.Color(2679551)},uTintStrength:{value:0},uFogColor:{value:new Q.Color(660514)},uFogDensity:{value:0.0068},uSeed:{value:N.seed}},vertexShader:pQ,fragmentShader:o,side:Q.FrontSide,fog:!1}),WQ=new Q.Mesh(QQ,nQ);if(WQ.name=`eq-billboard-${N.name}`,WQ.position.set(N.pos[0],N.pos[1],N.pos[2]),WQ.rotation.y=N.rotY,WQ.scale.set(N.w,N.h,1),W.add(WQ),O.push(nQ),V.push(nQ),N.name==="hero-left"||N.name==="hero-right"||N.name==="bridge-near")m.push(WQ)}let i=new Q.BoxGeometry(1,1,1);V.push(i);let e=(N,t)=>{let HQ=new Q.InstancedMesh(i,t,N.length);for(let tQ=0;tQ<N.length;tQ++){let nQ=N[tQ];D.position.set(nQ.x,nQ.y,nQ.z),D.rotation.set(nQ.rx||0,nQ.ry||0,nQ.rz||0),D.scale.set(nQ.sx,nQ.sy,nQ.sz),D.updateMatrix(),HQ.setMatrixAt(tQ,D.matrix),K.setHex(nQ.tintHex??nQ.colorHex??16777215),HQ.setColorAt(tQ,K)}if(HQ.instanceMatrix.needsUpdate=!0,HQ.instanceColor)HQ.instanceColor.needsUpdate=!0;return HQ.computeBoundingSphere(),W.add(HQ),HQ};e(L,c),e(q,JQ),e(A,h);let XQ=new Q.MeshBasicMaterial({color:16777215,toneMapped:!1});V.push(XQ);let $Q=e(B,XQ);for(let N=0;N<B.length;N++)K.setHex(B[N].colorHex).multiplyScalar(1.85),$Q.setColorAt(N,K);if($Q.instanceColor)$Q.instanceColor.needsUpdate=!0;let a=new Q.ConeGeometry(9.5,115,24,1,!0);a.translate(0,57.5,0);let ZQ=new Q.ShaderMaterial({uniforms:{uColor:{value:new Q.Color(9492223)},uIntensity:{value:0.24}},vertexShader:`varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
vUv = uv;
vec4 mv = modelViewMatrix * vec4(position, 1.0);
vViewPos = -mv.xyz;
vNormalView = normalize(normalMatrix * normal);
gl_Position = projectionMatrix * mv;
}`,fragmentShader:`precision highp float;
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
float ndv = clamp(abs(dot(normalize(vNormalView), normalize(vViewPos))), 0.0, 1.0);
float edge = pow(max(0.0001, ndv), 1.9);
float heightFade = smoothstep(0.0, 0.12, vUv.y) * pow(max(0.0001, 1.0 - vUv.y), 1.55);
float a = edge * heightFade * uIntensity;
gl_FragColor = vec4(uColor * (1.15 + edge * 0.75), a);
}`,transparent:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,fog:!1});V.push(a,ZQ);let IQ=[],SQ=[[-20,22,-74,0,0.25],[22,24,-88,1.7,-0.24],[-44,24,-126,3.1,0.22],[46,26,-138,4.5,-0.24],[-16,38,-210,1.1,0.19],[18,40,-218,3.9,-0.19]];for(let[N,t,HQ,tQ,nQ]of SQ){let WQ=new Q.Mesh(a,ZQ);WQ.position.set(N,t,HQ),WQ.renderOrder=5,W.add(WQ),IQ.push({mesh:WQ,phase:tQ,amp:nQ})}let MQ=gQ({type:"street-fog",noise3D:j.noise3D,blueNoise:j.blueNoise,center:[0,14,-95],size:[190,38,220],density:0.48,steps:$?10:16,primaryColor:1454669,secondaryColor:860472,accentColor:2518158,opacity:0.28});W.add(MQ.mesh),V.push(MQ);let uQ=28,dQ=new Q.PlaneGeometry(1,1),yQ=new Q.InstancedBufferGeometry;yQ.index=dQ.index,yQ.attributes.position=dQ.attributes.position,yQ.attributes.uv=dQ.attributes.uv,yQ.instanceCount=uQ,dQ.dispose();let oQ=new Float32Array(uQ*4),Z0=new Float32Array(uQ*2);for(let N=0;N<uQ;N++){let t=N%2===0?-1:1,HQ=4-Math.floor(N/2)*7.8+(Y()-0.5)*2.5;oQ[N*4]=t*(12.2+Y()*1.4),oQ[N*4+1]=0.65,oQ[N*4+2]=HQ,oQ[N*4+3]=Y(),Z0[N*2]=3.2+Y()*2.2,Z0[N*2+1]=5.5+Y()*3.8}yQ.setAttribute("aOrigin",new Q.InstancedBufferAttribute(oQ,4)),yQ.setAttribute("aScale",new Q.InstancedBufferAttribute(Z0,2));let bQ={tCloudSprite:{value:j.cloudSpriteA},uTime:{value:0},uAudioBass:{value:0},uWarmAccent:{value:new Q.Color(16734764)},uCoolAccent:{value:new Q.Color(2155775)}},X0=new Q.ShaderMaterial({uniforms:bQ,vertexShader:P,fragmentShader:b,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,fog:!1}),iQ=new Q.Mesh(yQ,X0);iQ.frustumCulled=!1,iQ.renderOrder=6,W.add(iQ),V.push(yQ,X0);let xQ=84,YQ=new Q.PlaneGeometry(3.2,0.24),KQ=new Q.InstancedBufferGeometry;KQ.index=YQ.index,KQ.attributes.position=YQ.attributes.position,KQ.attributes.uv=YQ.attributes.uv,KQ.instanceCount=xQ,YQ.dispose();let fQ=new Float32Array(xQ*4);for(let N=0;N<xQ;N++){let t=N%6;fQ[N*4]=Y(),fQ[N*4+1]=11.5+t*6.8+Y()*2.4,fQ[N*4+2]=-36-t*34-Y()*22,fQ[N*4+3]=t%2===0?1:-1}KQ.setAttribute("aMeta",new Q.InstancedBufferAttribute(fQ,4));let lQ=new Q.ShaderMaterial({uniforms:{uTime:{value:0},uAudio:{value:0}},vertexShader:`attribute vec4 aMeta;
uniform float uTime;
varying vec2 vUv;
varying float vDir;
void main() {
vUv = uv;
vDir = aMeta.w;
float span = 260.0;
float x = mod(aMeta.x * span + uTime * 10.5 * aMeta.w, span) - span * 0.5;
vec3 wp = vec3(x + position.x * (1.0 + abs(aMeta.z) * 0.012), aMeta.y + position.y, aMeta.z);
gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uAudio;
varying vec2 vUv;
varying float vDir;
void main() {
float head = clamp(vDir > 0.0 ? vUv.x : (1.0 - vUv.x), 0.0, 1.0);
float streak = pow(max(0.0001, head), 2.4) * max(0.0, 1.0 - abs(vUv.y - 0.5) * 2.0);
vec3 col = vDir > 0.0 ? vec3(2.3, 0.30, 0.22) : vec3(1.9, 1.65, 1.20);
gl_FragColor = vec4(col * (1.0 + uAudio * 0.32), streak * 0.90);
}`,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,fog:!1}),sQ=new Q.Mesh(KQ,lQ);sQ.frustumCulled=!1,sQ.renderOrder=7,W.add(sQ),V.push(KQ,lQ);let $0=7000,aQ=8500,OQ=420,jQ=$0+aQ+OQ,mQ=new Q.PlaneGeometry(1,1),GQ=new Q.InstancedBufferGeometry;GQ.index=mQ.index,GQ.attributes.position=mQ.attributes.position,GQ.attributes.uv=mQ.attributes.uv,GQ.instanceCount=jQ,mQ.dispose();let r=new Float32Array(jQ*3),BQ=new Float32Array(jQ*3),AQ=0;for(let N=0;N<$0;N++,AQ++)r[AQ*3]=(Y()-0.5)*160,r[AQ*3+1]=Y()*52,r[AQ*3+2]=-40-Y()*130,BQ[AQ*3]=Y(),BQ[AQ*3+1]=0.35+Y()*0.35,BQ[AQ*3+2]=0;for(let N=0;N<aQ;N++,AQ++)r[AQ*3]=(Y()-0.5)*95,r[AQ*3+1]=Y()*52,r[AQ*3+2]=10-Y()*78,BQ[AQ*3]=Y(),BQ[AQ*3+1]=0.55+Y()*0.45,BQ[AQ*3+2]=1;for(let N=0;N<OQ;N++,AQ++)r[AQ*3]=(Y()-0.5)*34,r[AQ*3+1]=Y()*32,r[AQ*3+2]=17-Y()*20,BQ[AQ*3]=Y(),BQ[AQ*3+1]=0.72+Y()*0.28,BQ[AQ*3+2]=2;GQ.setAttribute("aOffset",new Q.InstancedBufferAttribute(r,3)),GQ.setAttribute("aSeed",new Q.InstancedBufferAttribute(BQ,3));let VQ={uTime:{value:0},uWindShear:{value:0.105},uAudioHigh:{value:0},uAudioBass:{value:0},uWarmAccent:{value:new Q.Color(16740912)},uCoolAccent:{value:new Q.Color(2155775)}},kQ=new Q.ShaderMaterial({uniforms:VQ,vertexShader:UQ,fragmentShader:PQ,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,fog:!1}),hQ=new Q.Mesh(GQ,kQ);return hQ.frustumCulled=!1,hQ.layers.set(LQ),hQ.renderOrder=9,W.add(hQ),V.push(GQ,kQ),{scaleTier:V0.TIER_1_COSMIC,vFovDeg:45,initialTime:4.2,exposure:1.08,chromatic:0.0014,vignette:0.28,grain:0.014,anamorphic:0.24,bloom:{threshold:1.24,strength:0.36,radius:0.38},cameraConfig:{baseDist:28,heroHalfWidth:19.5,margin:1.12,minFactor:0.9,maxFactor:1.32},heroBillboards:m,eqAnalyzer:F,update({ballistics:N,camera:t,adaptiveDist:HQ,yaw:tQ,pitch:nQ,dt:WQ,stageRig:RQ,audioData:J0,audioTextures:TQ,colorTintHex:Q0,colorTintStrength:C0}){let D0=RQ===2?1.28:RQ===1?1.12:RQ===3?0.56:1;F.update(J0,N,WQ),v.needsUpdate=!0;let F0=(N.bass*0.52+F.bassEnergy*0.48)*D0,FQ=(N.high*0.45+F.highEnergy*0.55)*D0,EQ=Q0&&C0>0.001?Math.min(1,C0):0;if(EQ>0.001)J.set(Q0);let w0=RQ===2?16727192:16741936,q0=RQ===2?1897215:2155775;if(g.uWarmAccent.value.setHex(w0),g.uCoolAccent.value.setHex(q0),EQ>0.001)g.uWarmAccent.value.lerp(J,EQ*0.55),K.setRGB(J.b*0.6+0.2,J.g*0.7+0.25,J.r*0.6+0.35),g.uCoolAccent.value.lerp(K,EQ*0.45);f.uWarmAccent.value.copy(g.uWarmAccent.value),f.uCoolAccent.value.copy(g.uCoolAccent.value),VQ.uWarmAccent.value.copy(g.uWarmAccent.value),VQ.uCoolAccent.value.copy(g.uCoolAccent.value),bQ.uWarmAccent.value.copy(g.uWarmAccent.value),bQ.uCoolAccent.value.copy(g.uCoolAccent.value),Z.color.copy(g.uWarmAccent.value),z.color.copy(g.uCoolAccent.value),Z.intensity=(14+F0*10)*D0,z.intensity=(16+FQ*10)*D0,G.uniforms.uTime.value=N.time,G.uniforms.uAudioGlow.value=F0,g.uTime.value=N.time,g.uAudioBass.value=F0,g.uAudioHigh.value=FQ,g.uRimBoost.value=D0,f.uTime.value=N.time,f.uAudioBass.value=F0,f.uAudioHigh.value=FQ,bQ.uTime.value=N.time,bQ.uAudioBass.value=F0,VQ.uTime.value=N.time,VQ.uAudioBass.value=F0,VQ.uAudioHigh.value=FQ,lQ.uniforms.uTime.value=N.time,lQ.uniforms.uAudio.value=F0,MQ.uniforms.uTime.value=N.time,MQ.uniforms.uAudioEnergy.value=F0,MQ.uniforms.uOpacity.value=RQ===3?0.18:0.28,ZQ.uniforms.uIntensity.value=(0.2+F0*0.14)*(RQ===3?0.45:1);for(let O0=0;O0<IQ.length;O0++){let vQ=IQ[O0];vQ.mesh.rotation.z=Math.sin(N.slowTime*0.25+vQ.phase)*vQ.amp,vQ.mesh.rotation.x=Math.cos(N.slowTime*0.19+vQ.phase*1.3)*0.12}let U0=TQ?.spectrum||p,L0=TQ?.spectrumHead??0;for(let O0=0;O0<O.length;O0++){let vQ=O[O0].uniforms;vQ.uAudioSpectrumTex.value=U0,vQ.uSpectrumHead.value=L0,vQ.uTime.value=N.time,vQ.uTintColor.value.copy(J),vQ.uTintStrength.value=EQ}let B0=Math.sin(N.slowTime*0.1)*1.65+tQ*6.8+N.tremorX*1.8,P0=4.5+Math.cos(N.slowTime*0.08)*0.35+nQ*3.2+N.tremorY*1.6,N0=15.2+(HQ-28)*0.52;return t.position.set(B0,Math.max(1.8,P0),N0),S.set(tQ*2.6,11.4+nQ*5.2,-88),t.lookAt(S),{anamorphic:0.24+F.bassEnergy*0.14,shockCenterX:0.5,shockCenterY:0.5,shockRadius:0,shockStrength:0,heatShimmer:0,godRayStrength:0}},preRender(N,t,HQ){t.layers.enable(LQ),w.render(N,W,t,d,HQ)},dispose(){V.forEach((N)=>N.dispose?.())}}}return{NEON_RAIN_BAND_COUNT:64,NeonRainEqAnalyzer:Y0,buildNeonRainMegastructureScene:I}}();if(!NQ["cinema-dolomites-raymarch.js"])NQ["cinema-dolomites-raymarch.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],cQ=0.42;function LQ(wQ=0,zQ=!1){if(zQ)return{qualityTier:Math.max(0,Math.min(3,Math.round(Number(wQ)||0))),terrainSteps:120,binaryRefineSteps:6,cloudSteps:26,crepuscularSteps:16,shadowSteps:16,stepFactor:0.38};let pQ=Math.max(0,Math.min(3,Math.round(Number(wQ)||0)));return[{qualityTier:0,terrainSteps:156,binaryRefineSteps:6,cloudSteps:36,crepuscularSteps:20,shadowSteps:24,stepFactor:0.36},{qualityTier:1,terrainSteps:140,binaryRefineSteps:6,cloudSteps:32,crepuscularSteps:18,shadowSteps:20,stepFactor:0.38},{qualityTier:2,terrainSteps:124,binaryRefineSteps:6,cloudSteps:28,crepuscularSteps:16,shadowSteps:18,stepFactor:0.4},{qualityTier:3,terrainSteps:108,binaryRefineSteps:6,cloudSteps:24,crepuscularSteps:14,shadowSteps:16,stepFactor:0.42}][pQ]}function _Q(wQ,zQ,pQ){if(!Number.isFinite(wQ))return zQ;return wQ<zQ?zQ:wQ>pQ?pQ:wQ}function gQ(wQ={},zQ=0){let pQ=Number(zQ)||0,o=pQ===2?1.2:pQ===1?1.12:pQ===3?0.68:1,u=_Q(wQ.subBass??wQ.bass??0,0,1.5),H=_Q(wQ.bass??u,0,1.5),UQ=_Q(wQ.mid??0,0,1.5),PQ=_Q(wQ.high??0,0,1.5),P=_Q(wQ.energy??H*0.55+UQ*0.3+PQ*0.15,0,1.5),b=_Q(wQ.incandescence??0.18+u*0.52+P*0.3,0,1.5),I=_Q(wQ.spectralFlux??0,0,1.5),W=_Q(wQ.spectralCentroid??0.36,0,1),j=_Q(wQ.idleBlend??(P<0.025?1:0),0,1),U=_Q(1-j*0.92,0.08,1),$=_Q((u*0.56+H*0.24+P*0.2)*U,0,1.35),V=_Q(($*0.88+Math.max(0,b-0.18)*0.42)*o,0,1.45),Y=_Q(($*0.84+UQ*0.22*U+I*0.24)*o,0,1.4),D=_Q(($*0.86+UQ*0.26*U)*o,0,1.4),K=_Q((I*0.86+Math.max(0,u-0.3)*0.34)*U*o,0,1.2),J=_Q((W-0.38)*0.72*U+$*0.14,-0.26,0.4);return{alpenglowBoost:V,crepuscularBoost:Y,cloudBacklight:D,ridgeFlare:K,twilightWarmth:J,activeWeight:U,rigMul:o,idleBlend:j}}function DQ(wQ=256){let zQ=new Uint8Array(wQ*wQ*4),pQ=1942559311,o=()=>{return pQ=Math.imul(pQ,1664525)+1013904223>>>0,pQ>>>24};for(let H=0;H<wQ*wQ;H++){let UQ=H*4;zQ[UQ]=o(),zQ[UQ+1]=o(),zQ[UQ+2]=o(),zQ[UQ+3]=o()}for(let H=0;H<wQ;H++)for(let UQ=0;UQ<wQ;UQ++){let PQ=UQ+37&wQ-1,P=H+17&wQ-1;zQ[(H*wQ+UQ)*4+1]=zQ[(P*wQ+PQ)*4];let b=UQ+91&wQ-1,I=H+53&wQ-1;zQ[(H*wQ+UQ)*4+3]=zQ[(I*wQ+b)*4+2]}let u=new Q.DataTexture(zQ,wQ,wQ,Q.RGBAFormat);return u.wrapS=Q.RepeatWrapping,u.wrapT=Q.RepeatWrapping,u.magFilter=Q.LinearFilter,u.minFilter=Q.LinearFilter,u.generateMipmaps=!1,u.needsUpdate=!0,u}let eQ=`varying vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.0, 1.0);
}`,Y0=`precision highp float;
varying vec2 vUv;
uniform sampler2D uNoiseTex;
uniform sampler2D uBlueNoiseTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uSlowTime;
uniform float uAlpenglowBoost;
uniform float uCrepuscularBoost;
uniform float uCloudBacklight;
uniform float uRidgeFlare;
uniform float uTwilightWarmth;
uniform float uStageRig;
uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform float uTanHalfFov;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform float uTerrainSteps;
uniform float uCloudSteps;
uniform float uCrepuscularSteps;
uniform float uShadowSteps;
uniform float uStepFactor;
const float PI = 3.14159265359;
const float MAX_DIST = 285.0;
const float CLOUD_Y0 = 4.2;
const float CLOUD_Y1 = 13.8;
const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);
float safePow(float x, float y) {
return pow(max(x, 1e-5), y);
}
vec3 safeNorm(vec3 v) {
float l2 = dot(v, v);
return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
}
mat2 rot2(float a) {
float c = cos(a);
float s = sin(a);
return mat2(c, -s, s, c);
}
vec3 hash33(vec3 p3) {
p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
p3 += dot(p3, p3.yxz + 33.33);
return fract((p3.xxy + p3.yxx) * p3.zyx);
}
float sampleBlueJitter(vec2 fragCoord) {
float bn = texture2D(uBlueNoiseTex, (fragCoord + vec2(17.0, 31.0)) / 64.0).r;
float ign = fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
return fract(mix(ign, bn, 0.65));
}
float vnoise2(vec2 x) {
vec2 i = floor(x);
vec2 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (i + f + 0.5) / 256.0;
return texture2D(uNoiseTex, uv).r;
}
vec2 vnoise2Pair(vec2 x) {
vec2 i = floor(x);
vec2 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (i + f + 0.5) / 256.0;
return texture2D(uNoiseTex, uv).rb;
}
float vnoise3(vec3 x) {
vec3 i = floor(x);
vec3 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (i.xy + vec2(37.0, 17.0) * i.z) + f.xy;
vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).rg;
return mix(rg.x, rg.y, f.z);
}
float smax(float a, float b, float k) {
float h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
return max(a, b) + h * h * k * 0.25;
}
float hgPhase(float cosTheta, float g) {
float g2 = g * g;
float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.045);
return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
}
vec3 tintEnrosadira(vec3 col, float weight) {
if (uTintStrength <= 0.001) return col;
float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.48 + 0.02), 0.90);
return mix(col, tinted, clamp(uTintStrength * weight, 0.0, 0.84));
}
vec3 getSunDir() {
float elev = 0.162 + uTwilightWarmth * 0.014;
return safeNorm(vec3(0.855, elev, 0.492));
}
vec3 getSkySunsetDir() {
return safeNorm(vec3(0.76, 0.105, -0.64));
}
float massifEnvelope(vec2 p, vec2 center, vec2 radii, float yaw, float peakH, float tilt) {
vec2 q = rot2(yaw) * (p - center);
q.x *= (q.x > 0.0 ? (1.0 + tilt) : (1.0 - tilt * 0.40));
vec2 s = q / radii;
float r2 = dot(s, s);
float core = exp(-r2 * 1.18) * peakH;
float apron = exp(-r2 * 0.36) * (peakH * 0.36);
return core + apron;
}
float secedaEnvelope(vec2 p) {
float xSpan = exp(-safePow((p.x + 28.0) / 28.0, 2.0));
float ridgeZ = -60.0 + (p.x + 28.0) * 0.22 + sin(p.x * 0.065) * 3.5;
float dz = p.y - ridgeZ;
float zScale = dz > 0.0 ? 14.5 : 21.0;
float crossEnv = exp(-safePow(dz / zScale, 2.0));
float crestUndul = 0.78 + 0.22 * sin(p.x * 0.21 + 0.9) + 0.14 * cos(p.x * 0.41 - 0.5);
return xSpan * crossEnv * crestUndul * 27.5;
}
float terrainHeight(vec2 p, float pixelFootprint, int maxOctaves) {
vec2 vp = p * 0.020;
float v1 = vnoise2(vp + vec2(4.2, 1.9));
float v2 = vnoise2(vp * 2.5 + vec2(9.1, 3.7));
float valleyBase = 1.1 + v1 * 2.3 + v2 * 1.0;
float foreRidgeL = exp(-safePow((p.y - 18.0) / 15.0, 2.0)) * smoothstep(10.0, 42.0, -p.x) * 6.2;
float foreRidgeR = exp(-safePow((p.y - 19.0) / 16.0, 2.0)) * smoothstep(14.0, 46.0, p.x) * 5.6;
float valleyH = valleyBase + foreRidgeL + foreRidgeR;
float env = 0.0;
env = smax(env, secedaEnvelope(p), 3.6);
env = smax(env, massifEnvelope(p, vec2(-2.5, -66.0), vec2(14.5, 13.0), 0.24, 24.5, 0.34), 3.8);
env = smax(env, massifEnvelope(p, vec2(14.0, -62.0), vec2(16.0, 14.2), -0.22, 28.5, 0.38), 4.0);
env = smax(env, massifEnvelope(p, vec2(32.0, -65.0), vec2(14.5, 13.0), 0.32, 23.5, -0.28), 3.8);
env = smax(env, massifEnvelope(p, vec2(8.0, -45.0), vec2(26.0, 13.5), -0.14, 12.2, 0.18), 4.5);
env = smax(env, massifEnvelope(p, vec2(-22.0, -44.0),vec2(22.0, 12.5), 0.18, 11.5, -0.18), 4.5);
env = smax(env, massifEnvelope(p, vec2(-62.0, -70.0), vec2(20.0, 16.0), 0.24, 21.5, 0.30), 4.4);
env = smax(env, massifEnvelope(p, vec2(-96.0, -78.0), vec2(24.0, 18.5), -0.20, 22.0, 0.24), 4.8);
env = smax(env, massifEnvelope(p, vec2(-132.0,-86.0), vec2(28.0, 21.0), 0.26, 21.0, -0.18), 5.2);
env = smax(env, massifEnvelope(p, vec2(58.0, -70.0), vec2(19.0, 15.5), -0.26, 21.5, 0.28), 4.4);
env = smax(env, massifEnvelope(p, vec2(92.0, -77.0), vec2(23.0, 18.0), 0.18, 22.5, -0.22), 4.8);
env = smax(env, massifEnvelope(p, vec2(128.0,-85.0), vec2(27.0, 20.5), -0.24, 21.0, 0.20), 5.2);
float farTier1 = exp(-safePow((p.y + 120.0) / 28.0, 2.0)) * 22.5;
float farTier2 = exp(-safePow((p.y + 175.0) / 36.0, 2.0)) * 25.5;
env = smax(env, farTier1, 5.2);
env = smax(env, farTier2, 6.0);
vec2 wp = p * 0.025;
vec2 warp1 = (vnoise2Pair(wp * 0.85 + vec2(3.7, 6.2)) - 0.5) * 1.15;
vec2 warp2 = (vnoise2Pair(wp * 2.05 + warp1 * 0.65 + vec2(11.3, 2.8)) - 0.5) * 0.44;
vec2 q = wp + warp1 * 0.48 + warp2 * 0.24;
float macroRidge = 0.0;
float fineRidge = 0.0;
float amp = 1.0;
float freq = 1.0;
float weight = 1.0;
for (int i = 0; i < 10; i++) {
if (i >= maxOctaves) break;
float worldWaveLen = 1.0 / (0.025 * freq);
float nyquistAtten = smoothstep(pixelFootprint * 2.0, pixelFootprint * 6.2, worldWaveLen);
if (nyquistAtten < 0.004) break;
float n = vnoise2(q * freq + vec2(float(i) * 13.7, float(i) * 7.3));
float r = 1.0 - abs(n * 2.0 - 1.0);
r = r * r;
r *= weight;
weight = clamp(r * 1.85, 0.20, 1.0);
if (i < 3) {
macroRidge += r * amp * nyquistAtten;
} else {
fineRidge += r * amp * nyquistAtten;
}
q = ROT_OCT * q;
freq *= 2.05;
amp *= 0.49;
}
vec2 fluteUv = p * vec2(0.095, 0.028) + warp1 * 0.88;
float f1 = 1.0 - abs(vnoise2(fluteUv) * 2.0 - 1.0);
float f2 = 1.0 - abs(vnoise2(fluteUv * 2.25 + vec2(5.4, 2.9)) * 2.0 - 1.0);
float couloirFlute = (f1 * 0.60 + f2 * 0.40);
float cragFactor = 0.46 + macroRidge * 0.86;
float sculptedMassif = env * cragFactor;
float cliffMask = smoothstep(4.5, 17.5, sculptedMassif);
sculptedMassif += (fineRidge - 0.14) * 11.8 * cliffMask;
sculptedMassif += (couloirFlute - 0.46) * 4.2 * cliffMask;
float strataNoise = vnoise2(vec2(sculptedMassif * 0.24 + vnoise2(p * 0.04) * 1.8, p.x * 0.028));
sculptedMassif += (strataNoise - 0.5) * 0.65 * smoothstep(9.0, 22.0, sculptedMassif);
float valleyMask = 1.0 - smoothstep(4.0, 13.0, sculptedMassif);
float totalH = valleyH + sculptedMassif + (fineRidge - 0.12) * 3.1 * valleyMask;
return totalH;
}
vec3 calcTerrainNormal(vec3 p, float t, float pixelFootprintRad) {
float worldFootprint = t * pixelFootprintRad;
float eps = max(0.0012, worldFootprint);
float hL = terrainHeight(p.xz - vec2(eps, 0.0), worldFootprint, 10);
float hR = terrainHeight(p.xz + vec2(eps, 0.0), worldFootprint, 10);
float hD = terrainHeight(p.xz - vec2(0.0, eps), worldFootprint, 10);
float hU = terrainHeight(p.xz + vec2(0.0, eps), worldFootprint, 10);
return safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
}
float calcTerrainMicroAO(vec3 p, vec3 N, float worldFootprint) {
float d1 = 0.45;
float d2 = 1.45;
float d3 = 3.50;
vec3 p1 = p + N * d1;
vec3 p2 = p + N * d2;
vec3 p3 = p + N * d3;
float h1 = p1.y - terrainHeight(p1.xz, max(worldFootprint, 0.04), 7);
float h2 = p2.y - terrainHeight(p2.xz, max(worldFootprint, 0.12), 6);
float h3 = p3.y - terrainHeight(p3.xz, max(worldFootprint, 0.28), 5);
float occ = clamp(1.0 - h1 / d1, 0.0, 1.0) * 0.46
+ clamp(1.0 - h2 / d2, 0.0, 1.0) * 0.34
+ clamp(1.0 - h3 / d3, 0.0, 1.0) * 0.28;
return clamp(1.0 - occ * 0.85, 0.15, 1.0);
}
float calcSoftShadow(vec3 ro, vec3 rd, float maxT) {
float res = 1.0;
float t = 0.50;
int maxSteps = int(uShadowSteps);
for (int i = 0; i < 24; i++) {
if (i >= maxSteps || t > maxT) break;
vec3 p = ro + rd * t;
if (p.y > 96.0 && rd.y > 0.0) break;
float h = p.y - terrainHeight(p.xz, 0.04 + 0.0020 * t, 5);
if (h < 0.015) return 0.05;
res = min(res, 6.8 * h / t);
t += clamp(h * 0.38, 0.40, 6.5);
}
return clamp(res, 0.05, 1.0);
}
vec3 starField(vec3 rd) {
if (rd.y < 0.10) return vec3(0.0);
vec3 sp = rd * 195.0;
vec3 id = floor(sp);
vec3 f = fract(sp) - 0.5;
vec3 rnd = hash33(id + 23.7);
if (rnd.x < 0.984) return vec3(0.0);
vec3 offset = (rnd - 0.5) * 0.54;
float dist = length(f - offset);
float core = 1.0 - smoothstep(0.008, 0.080, dist);
float mag = safePow((rnd.x - 0.984) / 0.016, 1.8);
float twinkle = 0.85 + 0.15 * sin(uTime * (1.3 + rnd.y * 2.4) + rnd.z * 42.0);
vec3 col = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.92, 0.80), rnd.z);
return col * core * (0.35 + 1.35 * mag) * twinkle * smoothstep(0.11, 0.38, rd.y);
}
vec3 evalAlpineTwilightSky(vec3 rd, vec3 skySunDir) {
float up = clamp(rd.y, 0.0, 1.0);
float sunDot = clamp(dot(rd, skySunDir), -1.0, 1.0);
float warmShift = uTwilightWarmth;
vec3 zenithCol = vec3(0.009, 0.020, 0.078) + vec3(0.005, 0.002, -0.004) * warmShift;
vec3 midSkyCol = vec3(0.044, 0.060, 0.148) + vec3(0.024, 0.009, -0.014) * warmShift;
vec3 horizonCool = vec3(0.16, 0.12, 0.23);
vec3 horizonWarm = tintEnrosadira(vec3(0.74, 0.27, 0.18), 0.55);
float sunAz = smoothstep(-0.35, 0.92, sunDot);
vec3 horizonCol = mix(horizonCool, horizonWarm, sunAz * 0.80 + 0.14);
vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.24, up));
sky = mix(sky, zenithCol, smoothstep(0.18, 0.68, up));
float antiSun = smoothstep(0.05, 0.85, -sunDot);
float venusBand = exp(-safePow((up - 0.09) / 0.075, 2.0)) * antiSun;
sky += tintEnrosadira(vec3(0.24, 0.09, 0.17), 0.45) * venusBand * 0.42;
float mieGlow = hgPhase(sunDot, 0.62) * 0.22 + hgPhase(sunDot, 0.82) * 0.09;
vec3 mieCol = tintEnrosadira(vec3(1.18, 0.48, 0.24), 0.66);
sky += mieCol * mieGlow * (0.78 + uAlpenglowBoost * 0.28) * (1.0 - smoothstep(0.18, 0.62, up));
if (rd.y > 0.03) {
vec2 cloudUv = rd.xz / (rd.y + 0.22) * 1.25 + vec2(uSlowTime * 0.012, -uSlowTime * 0.005);
float c1 = vnoise2(cloudUv * vec2(1.4, 3.2));
float c2 = vnoise2(cloudUv * vec2(3.4, 6.8) + vec2(4.3, 1.7));
float cirrus = smoothstep(0.58, 0.86, c1 * 0.62 + c2 * 0.38) * smoothstep(0.04, 0.22, rd.y) * (1.0 - smoothstep(0.42, 0.84, rd.y));
vec3 cirrusCol = mix(vec3(0.19, 0.14, 0.27), tintEnrosadira(vec3(0.95, 0.38, 0.26), 0.65), sunAz * 0.82 + 0.18);
sky = mix(sky, cirrusCol * (0.88 + uAlpenglowBoost * 0.24), cirrus * 0.46);
}
sky += starField(rd) * (0.88 - clamp(uAlpenglowBoost * 0.12, 0.0, 0.22));
return max(sky, vec3(0.0));
}
vec3 evalCrepuscularShafts(vec3 ro, vec3 rd, vec3 skySunDir, float maxRayDist, float jitter) {
float tStart = 18.0;
float tEnd = min(maxRayDist, 148.0);
if (tEnd <= tStart + 3.0) return vec3(0.0);
float sunDot = dot(rd, skySunDir);
float hg = hgPhase(sunDot, 0.72);
float directionalPhase = 0.22 + clamp(hg * 1.05, 0.0, 1.55);
int steps = int(uCrepuscularSteps);
float stepLen = (tEnd - tStart) / float(steps);
float t = tStart + stepLen * jitter;
float litAccum = 0.0;
for (int i = 0; i < 20; i++) {
if (i >= steps) break;
vec3 p = ro + rd * t;
float altEnv = smoothstep(5.5, 13.5, p.y) * exp(-max(p.y - 12.0, 0.0) * 0.062);
if (altEnv > 0.015) {
vec3 s1 = p + skySunDir * 14.0;
vec3 s2 = p + skySunDir * 34.0;
float clear1 = smoothstep(-0.4, 2.4, s1.y - terrainHeight(s1.xz, 0.28, 4));
float clear2 = smoothstep(-0.8, 3.4, s2.y - terrainHeight(s2.xz, 0.52, 4));
float sunVis = clear1 * clear2;
float corridor = exp(-safePow((p.z + 56.0) / 34.0, 2.0));
float mistStreak = 0.62 + 0.38 * vnoise2(vec2(p.x * 0.055 - p.y * 0.042, p.z * 0.035 + uSlowTime * 0.08));
litAccum += sunVis * altEnv * corridor * mistStreak * stepLen;
}
t += stepLen;
}
vec3 shaftCol = tintEnrosadira(vec3(1.52, 0.62, 0.30), 0.72);
float audioGain = 0.24 + uCrepuscularBoost * 0.76 + uRidgeFlare * 0.22;
float rigScale = uStageRig > 2.5 ? 0.55 : 1.0;
vec3 raw = shaftCol * (litAccum * 0.0082 * directionalPhase * audioGain * rigScale);
return raw / (1.0 + raw * 1.10);
}
float evalCloudDensity(vec3 p, float terH) {
float hNorm = clamp((p.y - CLOUD_Y0) / (CLOUD_Y1 - CLOUD_Y0), 0.0, 1.0);
float vertProfile = smoothstep(0.0, 0.22, hNorm) * (1.0 - smoothstep(0.42, 1.0, hNorm));
if (vertProfile < 0.004) return 0.0;
float terrainClear = p.y - terH;
float terrainSoft = smoothstep(-0.6, 3.0, terrainClear);
if (terrainSoft < 0.004) return 0.0;
float zBasin = (1.0 - smoothstep(2.0, 22.0, p.z)) * (1.0 - smoothstep(64.0, 108.0, -p.z));
if (zBasin < 0.004) return 0.0;
vec3 drift = vec3(uSlowTime * 0.60, 0.0, -uSlowTime * 0.14);
vec3 q = (p + drift) * vec3(0.044, 0.135, 0.044);
float n1 = vnoise3(q);
float n2 = vnoise3(q * 2.18 + vec3(7.3, 2.1, 4.9));
float n3 = vnoise3(q * 4.55 + vec3(13.1, 5.7, 9.4));
float n4 = vnoise3(q * 8.60 + vec3(21.4, 3.8, 15.2));
float fbm = n1 * 0.48 + n2 * 0.28 + n3 * 0.15 + n4 * 0.09;
float bankMask = vnoise2((p.xz + drift.xz * 0.65) * 0.021 + vec2(1.8, 5.2));
float billow = smoothstep(0.35, 0.74, fbm * (0.76 + 0.38 * bankMask) + (0.24 - hNorm * 0.44));
return billow * vertProfile * terrainSoft * zBasin * 0.80;
}
vec4 marchValleyClouds(vec3 ro, vec3 rd, vec3 sunDir, float maxRayDist, float jitter) {
float tA = 0.0;
float tB = maxRayDist;
if (abs(rd.y) > 1e-4) {
float ty0 = (CLOUD_Y0 - ro.y) / rd.y;
float ty1 = (CLOUD_Y1 - ro.y) / rd.y;
tA = min(ty0, ty1);
tB = max(ty0, ty1);
} else if (ro.y < CLOUD_Y0 || ro.y > CLOUD_Y1) {
return vec4(0.0, 0.0, 0.0, 1.0);
}
float tEnter = max(max(tA, 7.0), 0.0);
float tExit = min(min(tB, maxRayDist), 140.0);
if (tExit <= tEnter + 0.4) return vec4(0.0, 0.0, 0.0, 1.0);
int steps = int(uCloudSteps);
float stepLen = (tExit - tEnter) / float(steps);
float t = tEnter + stepLen * jitter;
float cosTheta = dot(rd, sunDir);
float phase = mix(hgPhase(cosTheta, 0.72), hgPhase(cosTheta, -0.20), 0.36);
vec3 sunTopCol = tintEnrosadira(vec3(1.16, 0.50, 0.36), 0.62);
vec3 internalGlowCol = tintEnrosadira(vec3(1.48, 0.58, 0.28), 0.72);
vec3 shadowUnderCol = vec3(0.028, 0.052, 0.135);
vec3 skyBounceCol = vec3(0.115, 0.160, 0.295);
float rigCloudScale = uStageRig > 2.5 ? 0.68 : 1.0;
vec3 accumLight = vec3(0.0);
float trans = 1.0;
for (int i = 0; i < 36; i++) {
if (i >= steps || trans < 0.025) break;
vec3 p = ro + rd * t;
float terH = terrainHeight(p.xz, 0.28, 4);
float dens = evalCloudDensity(p, terH);
if (dens > 0.003) {
float depthFeather = smoothstep(0.0, 4.2, maxRayDist - t);
dens *= depthFeather;
float hNorm = clamp((p.y - CLOUD_Y0) / (CLOUD_Y1 - CLOUD_Y0), 0.0, 1.0);
vec3 sPos1 = p + sunDir * 2.4;
vec3 sPos2 = p + sunDir * 6.5;
float dSun1 = evalCloudDensity(sPos1, terH);
float dSun2 = evalCloudDensity(sPos2, terH);
float sunOD = (dSun1 * 2.6 + dSun2 * 4.6) * 2.05;
float msBeer = 0.62 * exp(-sunOD) + 0.28 * exp(-sunOD * 0.28) + 0.10 * exp(-sunOD * 0.08);
float powder = 1.0 - 0.54 * exp(-dens * 5.8);
vec3 mProbe = p + sunDir * 22.0;
float mtnShadow = smoothstep(-2.0, 6.0, mProbe.y - terrainHeight(mProbe.xz, 0.5, 4));
float sunLit = msBeer * powder * (0.22 + 0.78 * mtnShadow) * smoothstep(0.10, 0.80, hNorm);
vec3 direct = sunTopCol * sunLit * (0.55 + phase * 1.05) * (0.76 + uAlpenglowBoost * 0.42);
vec3 ambient = mix(shadowUnderCol, skyBounceCol, smoothstep(0.08, 0.86, hNorm));
float thinMargin = exp(-dens * 2.6) * (0.32 + 0.68 * hNorm);
vec3 audioBacklit = internalGlowCol * thinMargin * uCloudBacklight * 0.62 * (0.35 + 0.65 * mtnShadow);
vec3 sampleCol = (direct + ambient + audioBacklit) * rigCloudScale;
float stepExt = dens * stepLen * 0.42;
float stepTrans = exp(-stepExt);
accumLight += trans * sampleCol * (1.0 - stepTrans);
trans *= stepTrans;
}
t += stepLen;
}
return vec4(accumLight, trans);
}
vec3 applyAerialPerspective(vec3 col, float dist, vec3 p, vec3 rd, vec3 skySunDir) {
float sunDot = clamp(dot(rd, skySunDir), -1.0, 1.0);
float valleyDensity = 0.0018 + exp(-max(p.y - 4.0, 0.0) * 0.070) * 0.0022;
float fogAmt = 1.0 - exp(-safePow(max(dist - 24.0, 0.0) * valleyDensity, 1.28));
vec3 coolHaze = vec3(0.048, 0.072, 0.168);
vec3 warmHaze = tintEnrosadira(vec3(0.34, 0.15, 0.21), 0.52);
float warmBlend = clamp(smoothstep(14.0, 36.0, p.y) * 0.42 + smoothstep(0.15, 0.92, sunDot) * 0.40, 0.0, 0.74);
vec3 hazeCol = mix(coolHaze, warmHaze, warmBlend) * (0.90 + uAlpenglowBoost * 0.14);
return mix(col, hazeCol, clamp(fogAmt, 0.0, 0.64));
}
float sampleCliffRock3D(vec3 p, float nyqMid, float nyqFine) {
vec3 q0 = p * vec3(0.13, 0.11, 0.13);
float w0 = vnoise3(q0 * 0.78 + vec3(3.1, 1.9, 6.4));
float macroLedge = (1.0 - abs(vnoise3(q0 + vec3(w0 * 0.90, w0 * 0.85, -w0 * 0.80)) * 2.0 - 1.0));
macroLedge = macroLedge * macroLedge;
vec3 q1 = p * vec3(0.32, 0.12, 0.32);
float vertRibs = (1.0 - abs(vnoise3(q1 + vec3(w0 * 0.60, 2.7, -w0 * 0.50)) * 2.0 - 1.0));
vertRibs = vertRibs * vertRibs;
float midCracks = (1.0 - abs(vnoise3(p * vec3(0.42, 0.24, 0.42) + vec3(9.4, 3.2, 6.1)) * 2.0 - 1.0)) * nyqMid;
float micro = (vnoise3(p * vec3(1.10, 0.90, 1.10) + vec3(4.1, 8.7, 2.9)) - 0.5) * nyqFine;
return macroLedge * 0.44 + vertRibs * 0.48 + midCracks * 0.26 + micro * 0.16;
}
vec3 perturbCliffNormal3D(vec3 p, vec3 N, float worldFootprint, out float cliffCavity) {
float steepness = smoothstep(0.14, 0.62, 1.0 - clamp(N.y, 0.0, 1.0)) * smoothstep(7.0, 14.5, p.y);
cliffCavity = 1.0;
if (steepness < 0.01) return N;
float nyqMid = smoothstep(worldFootprint * 2.0, worldFootprint * 6.0, 2.2);
float nyqFine = smoothstep(worldFootprint * 2.0, worldFootprint * 6.0, 0.95);
float nyqBase = smoothstep(worldFootprint * 2.0, worldFootprint * 6.0, 6.5);
if (nyqBase < 0.01) return N;
float e = max(0.10, worldFootprint * 1.9);
float c0 = sampleCliffRock3D(p, nyqMid, nyqFine);
float cx = sampleCliffRock3D(p + vec3(e, 0.0, 0.0), nyqMid, nyqFine);
float cy = sampleCliffRock3D(p + vec3(0.0, e, 0.0), nyqMid, nyqFine);
float cz = sampleCliffRock3D(p + vec3(0.0, 0.0, e), nyqMid, nyqFine);
vec3 g = vec3(cx - c0, cy - c0, cz - c0) / e;
cliffCavity = mix(1.0, clamp(0.62 + c0 * 0.56, 0.60, 1.06), steepness * nyqBase);
vec3 tGrad = g - N * dot(g, N);
return safeNorm(N - tGrad * (1.05 * steepness * nyqBase));
}
vec3 shadeDolomitesTerrain(vec3 p, vec3 geoN, vec3 V, vec3 sunDir, float t, float pixelFootprintRad) {
float worldFootprint = t * pixelFootprintRad;
float cliffCavity = 1.0;
vec3 N = perturbCliffNormal3D(p, geoN, worldFootprint, cliffCavity);
float microAO = calcTerrainMicroAO(p, geoN, worldFootprint) * cliffCavity;
float shadow = calcSoftShadow(p + geoN * max(0.20, worldFootprint * 2.4), sunDir, 96.0);
float strataWarp = vnoise2(p.xz * 0.038 + vec2(2.1, 5.4)) * 5.2 + vnoise2(p.xz * 0.11) * 1.6;
float strataY = p.y * 0.42 + p.x * 0.045 + strataWarp;
float bed1 = vnoise2(vec2(strataY * 0.55, p.x * 0.025 + p.z * 0.025));
float bed2 = vnoise2(vec2(strataY * 1.65 + 4.2, p.z * 0.048 - p.x * 0.032));
float strataVar = clamp(bed1 * 0.62 + bed2 * 0.38, 0.0, 1.0);
float fineCrack = smoothstep(0.32, 0.86, vnoise2(vec2(p.x * 0.22 + p.z * 0.18, p.y * 0.36)));
float vertStreak = smoothstep(0.22, 0.82, vnoise2(vec2(p.x * 0.54 + p.z * 0.42, p.y * 0.085)));
vec3 limCool = vec3(0.35, 0.36, 0.42);
vec3 limPale = vec3(0.49, 0.47, 0.46);
vec3 limWarm = vec3(0.53, 0.48, 0.44);
vec3 limestoneAlbedo = mix(limCool, mix(limPale, limWarm, fineCrack), smoothstep(0.20, 0.80, strataVar));
limestoneAlbedo *= (0.76 + 0.26 * vertStreak) * mix(0.84, 1.06, clamp((cliffCavity - 0.54) / 0.54, 0.0, 1.0));
float lowSlope = smoothstep(0.44, 0.84, N.y);
float valleyElev = 1.0 - smoothstep(6.0, 14.5, p.y);
float screeElev = smoothstep(4.8, 11.5, p.y) * (1.0 - smoothstep(14.5, 23.0, p.y));
float sc1 = vnoise2(p.xz * 0.46 + vec2(1.4, 8.2));
float sc2 = vnoise2(p.xz * 1.65 + vec2(6.7, 3.1));
float sc3 = vnoise2(p.xz * 4.20 + vec2(3.3, 9.5));
float pineClusters = smoothstep(0.26, 0.78, sc1 * 0.48 + sc2 * 0.34 + sc3 * 0.18);
float boulderSpeck = smoothstep(0.34, 0.82, sc2 * 0.58 + sc3 * 0.42);
vec3 screeAlbedo = mix(vec3(0.20, 0.21, 0.25), vec3(0.36, 0.35, 0.37), boulderSpeck);
vec3 darkSpruce = vec3(0.024, 0.048, 0.044);
vec3 alpinePine = vec3(0.058, 0.088, 0.062);
vec3 valleyFloorAlbedo = mix(darkSpruce, alpinePine, pineClusters);
valleyFloorAlbedo = mix(valleyFloorAlbedo, screeAlbedo * 0.78, smoothstep(0.34, 0.68, 1.0 - N.y));
float screeMask = clamp(screeElev * lowSlope * 0.84, 0.0, 0.84);
float valleyMask = clamp(valleyElev * smoothstep(0.28, 0.68, N.y), 0.0, 0.96);
vec3 albedo = mix(limestoneAlbedo, screeAlbedo, screeMask);
albedo = mix(albedo, valleyFloorAlbedo, valleyMask);
float snowNoise = vnoise2(p.xz * 0.15 + vec2(4.1, 7.6));
float gullyPocket = (1.0 - microAO) * 0.12;
float snowSlope = smoothstep(0.58, 0.82, N.y + (snowNoise - 0.5) * 0.12 + gullyPocket)
* smoothstep(0.36, 0.64, geoN.y);
float snowAlt = smoothstep(12.0, 22.5, p.y + (snowNoise - 0.5) * 4.0);
float snowMask = clamp(snowSlope * snowAlt, 0.0, 0.92);
vec3 snowAlbedo = vec3(0.84, 0.88, 0.94);
albedo = mix(albedo, snowAlbedo, snowMask);
float ndl = max(dot(N, sunDir), 0.0);
float alpenglowElev = smoothstep(9.5, 22.5, p.y + p.x * 0.04);
float flareWave = 0.5 + 0.5 * sin(p.x * 0.13 - uTime * 2.2 + p.y * 0.10);
float ridgeFlareGain = uRidgeFlare * 0.48 * smoothstep(14.0, 28.0, p.y) * (0.45 + 0.55 * flareWave);
vec3 roseCrimson = tintEnrosadira(vec3(2.05, 0.48, 0.24), 0.64);
vec3 copperGold = tintEnrosadira(vec3(2.45, 0.94, 0.38), 0.56);
vec3 sunColor = mix(roseCrimson, copperGold, smoothstep(16.0, 34.0, p.y));
float rigGlow = uStageRig > 1.5 && uStageRig < 2.5 ? 1.16 : (uStageRig > 2.5 ? 0.72 : 1.0);
float sunPower = (1.16 + uAlpenglowBoost * 0.68 + ridgeFlareGain) * rigGlow;
vec3 rawDirect = albedo * sunColor * ndl * shadow * alpenglowElev * sunPower;
vec3 directLight = rawDirect / (1.0 + rawDirect * 0.22);
float NoV = max(dot(N, V), 0.0);
float rim = safePow(1.0 - NoV, 2.8) * smoothstep(-0.08, 0.78, dot(N, sunDir)) * shadow * smoothstep(13.0, 26.0, p.y);
directLight += tintEnrosadira(vec3(2.15, 0.78, 0.36), 0.64) * rim * (0.20 + uAlpenglowBoost * 0.56 + ridgeFlareGain * 0.52) * rigGlow;
vec3 H = safeNorm(sunDir + V);
float specPow = mix(26.0, 56.0, snowMask);
float spec = safePow(max(dot(N, H), 0.0), specPow) * ndl * shadow * alpenglowElev;
directLight += sunColor * spec * mix(0.045, 0.18, snowMask) * (0.85 + uAlpenglowBoost * 0.38);
float hemi = 0.5 + 0.5 * N.y;
vec3 deepShadowFill = vec3(0.020, 0.042, 0.118);
vec3 twilightSkyFill = vec3(0.082, 0.140, 0.305);
vec3 skyAmbient = mix(deepShadowFill, twilightSkyFill, hemi);
float bounceFace = clamp(0.5 - 0.5 * dot(N, sunDir), 0.0, 1.0) * smoothstep(10.0, 26.0, p.y);
vec3 warmBounce = tintEnrosadira(vec3(0.095, 0.036, 0.034), 0.48) * bounceFace * (0.45 + uAlpenglowBoost * 0.42);
vec3 ambient = albedo * (skyAmbient + warmBounce) * microAO;
return ambient + directLight;
}
float marchTerrain(vec3 ro, vec3 rd, float maxT, float pixelFootprintRad) {
if (rd.y > 0.56) return -1.0;
float t = 1.0;
float prevT = t;
float stepFactor = min(uStepFactor, 0.44);
int maxSteps = int(uTerrainSteps);
for (int i = 0; i < 160; i++) {
if (i >= maxSteps || t > maxT) break;
vec3 p = ro + rd * t;
if (p.y > 96.0 && rd.y > 0.0) return -1.0;
float worldFootprint = max(0.002, t * pixelFootprintRad);
float h = p.y - terrainHeight(p.xz, worldFootprint, 7);
if (h < max(0.0014, 0.0011 * t)) {
float lo = prevT;
float hi = t;
for (int b = 0; b < 6; b++) {
float mid = 0.5 * (lo + hi);
vec3 mp = ro + rd * mid;
float mh = mp.y - terrainHeight(mp.xz, worldFootprint, 8);
if (mh < 0.0) hi = mid; else lo = mid;
}
return 0.5 * (lo + hi);
}
prevT = t;
float minStep = max(0.06, 0.0038 * t);
t += clamp(h * stepFactor, minStep, 7.6);
}
if (rd.y < -0.008) {
float tFloor = (2.4 - ro.y) / rd.y;
if (tFloor > 1.0 && tFloor < maxT) return tFloor;
}
return -1.0;
}
void main() {
vec2 res = max(uResolution, vec2(1.0));
vec2 ndc = vUv * 2.0 - 1.0;
float aspect = res.x / res.y;
vec3 ro = uCamPos;
vec3 forward = safeNorm(uCamTarget - ro);
vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
vec3 up = cross(right, forward);
vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
float pixelFootprintRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
float jitter = sampleBlueJitter(gl_FragCoord.xy);
vec3 sunDir = getSunDir();
vec3 skySunDir = getSkySunsetDir();
float tTer = marchTerrain(ro, rd, MAX_DIST, pixelFootprintRad);
float sceneDepth = tTer > 0.0 ? tTer : MAX_DIST;
vec3 color = vec3(0.0);
if (tTer > 0.0) {
vec3 p = ro + rd * tTer;
vec3 N = calcTerrainNormal(p, tTer, pixelFootprintRad);
color = shadeDolomitesTerrain(p, N, -rd, sunDir, tTer, pixelFootprintRad);
color = applyAerialPerspective(color, tTer, p, rd, skySunDir);
} else {
color = evalAlpineTwilightSky(rd, skySunDir);
}
vec4 clouds = marchValleyClouds(ro, rd, sunDir, sceneDepth, jitter);
color = color * clouds.a + clouds.rgb;
vec3 godRays = evalCrepuscularShafts(ro, rd, skySunDir, sceneDepth, jitter);
color += godRays * (0.45 + 0.55 * clouds.a);
color = max(color, vec3(0.0));
if (any(isnan(color)) || any(isinf(color))) {
color = vec3(0.0);
}
gl_FragColor = vec4(color, 1.0);
}`;function rQ(wQ,zQ,pQ={}){let{qualityTier:o=0,isSoftwareGl:u=!1}=pQ||{},H=new Q.Group;H.name="dolomites-alpenglow-zero-polygon-raymarch",wQ.add(H);let UQ=DQ(256),PQ=zQ?.blueNoise||UQ,P=new Q.BufferGeometry;P.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let b=LQ(o,u),I={uNoiseTex:{value:UQ},uBlueNoiseTex:{value:PQ},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:3.6},uSlowTime:{value:1.8},uAlpenglowBoost:{value:0.25},uCrepuscularBoost:{value:0.2},uCloudBacklight:{value:0.2},uRidgeFlare:{value:0},uTwilightWarmth:{value:0},uStageRig:{value:0},uCamPos:{value:new Q.Vector3(-1.5,22.8,46)},uCamTarget:{value:new Q.Vector3(2,19.6,-56)},uTanHalfFov:{value:Math.tan(42*Math.PI/360)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uTerrainSteps:{value:b.terrainSteps},uCloudSteps:{value:b.cloudSteps},uCrepuscularSteps:{value:b.crepuscularSteps},uShadowSteps:{value:b.shadowSteps},uStepFactor:{value:b.stepFactor}},W=new Q.ShaderMaterial({uniforms:I,vertexShader:eQ,fragmentShader:Y0,depthWrite:!1,depthTest:!1,toneMapped:!1}),j=new Q.Mesh(P,W);j.frustumCulled=!1,j.renderOrder=0,H.add(j);let U=1600,$=1200;return{root:H,scaleTier:V0.TIER_1_COSMIC,bgColor:527906,vFovDeg:42,initialTime:3.6,exposure:1.02,chromatic:0.0008,vignette:0.22,grain:0.01,anamorphic:0.08,anamorphicTint:16745044,gradeSat:1.08,bloom:{threshold:1.24,strength:0.3,radius:0.36},cameraConfig:{baseDist:46,heroHalfWidth:28,margin:1.08,minFactor:0.92,maxFactor:1.32},update({ballistics:V,camera:Y,adaptiveDist:D,yaw:K,pitch:J,stageRig:S,qualityTier:_,colorTintHex:G,colorTintStrength:F,resolutionWidth:v,resolutionHeight:M}){let p=Number.isFinite(_)?_:o;if(b=LQ(p,u),I.uTerrainSteps.value=b.terrainSteps,I.uCloudSteps.value=b.cloudSteps,I.uCrepuscularSteps.value=b.crepuscularSteps,I.uShadowSteps.value=b.shadowSteps,I.uStepFactor.value=b.stepFactor,v>0&&M>0)U=v,$=M,I.uResolution.value.set(v,M);let w=gQ(V,S);if(I.uTime.value=V.time,I.uSlowTime.value=V.slowTime,I.uAlpenglowBoost.value=w.alpenglowBoost,I.uCrepuscularBoost.value=w.crepuscularBoost,I.uCloudBacklight.value=w.cloudBacklight,I.uRidgeFlare.value=w.ridgeFlare,I.uTwilightWarmth.value=w.twilightWarmth,I.uStageRig.value=Number(S)||0,G&&F>0.001)I.uTintColor.value.set(G),I.uTintStrength.value=Math.max(0,Math.min(0.84,F));else I.uTintColor.value.setHex(16777215),I.uTintStrength.value=0;let f=-1.5+Math.sin(V.slowTime*0.07)*2.4+K*11.5+(V.tremorX||0)*0.9,l=Math.max(16,22.8+Math.cos(V.slowTime*0.06)*0.45+J*3.8),x=46+(D-46)*0.46,d=2+K*4.5,g=19.6+J*6,c=-56;if(I.uCamPos.value.set(f,l,x),I.uCamTarget.value.set(d,g,c),I.uTanHalfFov.value=Math.tan((Y?.fov||42)*Math.PI/360),Y)Y.position.set(f,l,x),Y.lookAt(d,g,c);return{shockCenterX:0.5,shockCenterY:0.56,shockRadius:0,shockStrength:0,heatShimmer:0,godRayStrength:0}},getSceneMetrics(){return{pipeline:"zero-polygon-glsl-raymarch",polygonMeshes:0,fullscreenTriangles:1,qualityTier:b.qualityTier,terrainSteps:b.terrainSteps,binaryRefineSteps:b.binaryRefineSteps,cloudSteps:b.cloudSteps,crepuscularSteps:b.crepuscularSteps,shadowSteps:b.shadowSteps,stepFactor:b.stepFactor,resolution:[U,$]}},dispose(){wQ.remove(H),P.dispose(),W.dispose(),UQ.dispose()}}}return{DOLOMITES_MAX_STEP_FACTOR:0.42,DOLOMITES_VERTEX_SHADER:eQ,DOLOMITES_FRAGMENT_SHADER:Y0,getDolomitesRaymarchBudget:LQ,computeDolomitesAudioDrive:gQ,buildDolomitesRaymarchScene:rQ}}();if(!NQ["cinema-sahara-raymarch.js"])NQ["cinema-sahara-raymarch.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],cQ=0.45;function LQ(wQ=0,zQ=!1){if(zQ)return{qualityTier:Math.max(0,Math.min(3,Math.round(Number(wQ)||0))),terrainSteps:128,binaryRefineSteps:6,veilSteps:24,shadowSteps:20,stepFactor:0.42};let pQ=Math.max(0,Math.min(3,Math.round(Number(wQ)||0)));return[{qualityTier:0,terrainSteps:148,binaryRefineSteps:6,veilSteps:32,shadowSteps:28,stepFactor:0.4},{qualityTier:1,terrainSteps:132,binaryRefineSteps:6,veilSteps:28,shadowSteps:24,stepFactor:0.42},{qualityTier:2,terrainSteps:118,binaryRefineSteps:6,veilSteps:24,shadowSteps:20,stepFactor:0.44},{qualityTier:3,terrainSteps:104,binaryRefineSteps:6,veilSteps:20,shadowSteps:18,stepFactor:0.45}][pQ]}function _Q(wQ,zQ,pQ){if(!Number.isFinite(wQ))return zQ;return wQ<zQ?zQ:wQ>pQ?pQ:wQ}function gQ(wQ={},zQ=0){let pQ=Number(zQ)||0,o=pQ===2?1.22:pQ===1?1.12:pQ===3?0.64:1,u=_Q(wQ.subBass??wQ.bass??0,0,1.5),H=_Q(wQ.bass??u,0,1.5),UQ=_Q(wQ.mid??0,0,1.5),PQ=_Q(wQ.high??0,0,1.5),P=_Q(wQ.energy??H*0.55+UQ*0.3+PQ*0.15,0,1.5),b=_Q(wQ.incandescence??0.16+u*0.52+P*0.32,0,1.5),I=_Q(wQ.spectralFlux??0,0,1.5),W=_Q(wQ.spectralCentroid??0.38,0,1),j=_Q(wQ.idleBlend??(P<0.025?1:0),0,1),U=_Q(1-j*0.92,0.08,1),$=_Q((u*0.56+H*0.24+P*0.2)*U,0,1.35),V=_Q(($*0.9+Math.max(0,b-0.16)*0.44)*o,0,1.45),Y=_Q(($*0.94+UQ*0.26*U+I*0.28)*o,0,1.45),D=_Q((I*0.92+Math.max(0,H-0.28)*0.36)*U*o,0,1.3),K=_Q((PQ*0.62+I*0.54+UQ*0.2)*U*o,0,1.35),J=_Q((W-0.38)*0.7*U+$*0.16,-0.24,0.42);return{sunGlowBoost:V,veilBoost:Y,gustBoost:D,glintBoost:K,heatWarmth:J,activeWeight:U,rigMul:o,idleBlend:j}}function DQ(wQ=256){let zQ=new Uint8Array(wQ*wQ*4),pQ=1518244307,o=()=>{return pQ=Math.imul(pQ,1664525)+1013904223>>>0,pQ>>>24};for(let H=0;H<wQ*wQ;H++){let UQ=H*4;zQ[UQ]=o(),zQ[UQ+1]=o(),zQ[UQ+2]=o(),zQ[UQ+3]=o()}for(let H=0;H<wQ;H++)for(let UQ=0;UQ<wQ;UQ++){let PQ=UQ+37&wQ-1,P=H+17&wQ-1;zQ[(H*wQ+UQ)*4+1]=zQ[(P*wQ+PQ)*4];let b=UQ+91&wQ-1,I=H+53&wQ-1;zQ[(H*wQ+UQ)*4+3]=zQ[(I*wQ+b)*4+2]}let u=new Q.DataTexture(zQ,wQ,wQ,Q.RGBAFormat);return u.wrapS=Q.RepeatWrapping,u.wrapT=Q.RepeatWrapping,u.magFilter=Q.LinearFilter,u.minFilter=Q.LinearFilter,u.generateMipmaps=!1,u.needsUpdate=!0,u}let eQ=`varying vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.0, 1.0);
}`,Y0=`precision highp float;
varying vec2 vUv;
uniform sampler2D uNoiseTex;
uniform sampler2D uBlueNoiseTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uSlowTime;
uniform float uSunGlowBoost;
uniform float uVeilBoost;
uniform float uGustBoost;
uniform float uGlintBoost;
uniform float uHeatWarmth;
uniform float uStageRig;
uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform float uTanHalfFov;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform float uTerrainSteps;
uniform float uVeilSteps;
uniform float uShadowSteps;
uniform float uStepFactor;
const float PI = 3.14159265359;
const float MAX_DIST = 260.0;
const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);
float safePow(float x, float y) {
return pow(max(x, 1e-5), y);
}
vec3 safeNorm(vec3 v) {
float l2 = dot(v, v);
return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
}
float hash21(vec2 p) {
p = fract(p * vec2(123.34, 456.21));
p += dot(p, p + 45.32);
return fract(p.x * p.y);
}
vec2 hash22(vec2 p) {
vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
p3 += dot(p3, p3.yzx + 33.33);
return fract((p3.xx + p3.yz) * p3.zy);
}
float sampleBlueJitter(vec2 fragCoord) {
float bn = texture2D(uBlueNoiseTex, (fragCoord + vec2(19.0, 37.0)) / 64.0).r;
float ign = fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
return fract(mix(ign, bn, 0.65));
}
float vnoise2(vec2 x) {
vec2 i = floor(x);
vec2 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (i + f + 0.5) / 256.0;
return texture2D(uNoiseTex, uv).r;
}
float vnoise3(vec3 x) {
vec3 i = floor(x);
vec3 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (i.xy + vec2(37.0, 17.0) * i.z) + f.xy;
vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).rg;
return mix(rg.x, rg.y, f.z);
}
float fbm2(vec2 p) {
float s = 0.0;
float a = 0.52;
for (int i = 0; i < 3; i++) {
s += vnoise2(p) * a;
p = ROT_OCT * p * 2.03 + vec2(7.1, 3.7);
a *= 0.48;
}
return s;
}
float smax(float a, float b, float k) {
float h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
return max(a, b) + h * h * k * 0.25;
}
float hgPhase(float cosTheta, float g) {
float g2 = g * g;
float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.032);
return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
}
vec3 tintSahara(vec3 col, float weight) {
if (uTintStrength <= 0.001) return col;
float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.46 + 0.02), 0.88);
return mix(col, tinted, clamp(uTintStrength * weight, 0.0, 0.84));
}
vec3 getSunDir() {
float elev = 0.148 + uHeatWarmth * 0.012;
return safeNorm(vec3(0.84, elev, -0.52));
}
vec3 getSkySunDir() {
float elev = 0.118 + uHeatWarmth * 0.010;
return safeNorm(vec3(0.38, elev, -0.917));
}
vec2 getWindDir() {
return normalize(vec2(-0.92, 0.39));
}
float barchanWave(float phase, float skewAmt, out float crestProx) {
float skewed = phase + skewAmt * sin(phase * 2.0 - 0.30);
float s = sin(skewed);
float ridge = 1.0 - safePow(sqrt(s * s + 0.00030), 0.72);
crestProx = exp(-s * s * 22.0);
return clamp(ridge, 0.0, 1.0);
}
float heroBarchanSpine(vec2 p, float xCenter, float windwardW, float leewardW, float peakH, out float crestProx) {
float dx = p.x - xCenter;
float w = dx >= 0.0 ? windwardW : leewardW;
float u = dx / w;
float absU = sqrt(u * u + 0.00035);
float shape = max(0.0, 1.0 - safePow(absU, 0.76)) * exp(-u * u * 0.46);
if (dx >= 0.0) {
shape += 0.09 * exp(-u * u * 1.35) * smoothstep(0.0, 0.42, u);
}
crestProx = exp(-u * u * 24.0);
return shape * peakH;
}
vec2 evalDuneField(vec2 p) {
float macroWarp = (vnoise2(p * 0.014 + vec2(2.7, 5.4)) - 0.5) * 4.2;
float heroCenter = 4.2 + sin(p.y * 0.056 + 0.65) * 11.2 + cos(p.y * 0.028 - 0.3) * 4.5 + macroWarp * 0.55;
float heroSpan = exp(-safePow((p.y + 8.0) / 52.0, 2.0));
float heroUndul = 0.84 + 0.16 * sin(p.y * 0.048 + 0.8);
float heroCrestProx = 0.0;
float heroH = heroBarchanSpine(
p,
heroCenter,
24.0,
10.8,
14.2 * heroSpan * heroUndul,
heroCrestProx
);
heroCrestProx *= smoothstep(0.22, 0.72, heroSpan);
float leftCenter = -27.0 + sin(p.y * 0.046 - 0.95) * 14.5 + cos(p.y * 0.024) * 5.2 + macroWarp * 0.65;
float leftSpan = exp(-safePow((p.y + 38.0) / 66.0, 2.0));
float leftCrestProx = 0.0;
float leftH = heroBarchanSpine(
p,
leftCenter,
25.5,
11.5,
18.6 * leftSpan * (0.82 + 0.18 * cos(p.y * 0.042 + 0.4)),
leftCrestProx
);
leftCrestProx *= smoothstep(0.24, 0.72, leftSpan);
float midRightCenter = 24.0 + cos(p.y * 0.044 + 0.55) * 14.0 + sin(p.y * 0.022) * 5.8 - macroWarp * 0.55;
float midRightSpan = exp(-safePow((p.y + 52.0) / 68.0, 2.0));
float midRightCrestProx = 0.0;
float midRightH = heroBarchanSpine(
p,
midRightCenter,
27.0,
12.2,
19.8 * midRightSpan * (0.84 + 0.16 * sin(p.y * 0.038 - 0.6)),
midRightCrestProx
);
midRightCrestProx *= smoothstep(0.24, 0.72, midRightSpan);
float farLeftCenter = -66.0 + sin(p.y * 0.038 + 0.8) * 18.0;
float farLeftCrestProx = 0.0;
float farLeftH = heroBarchanSpine(p, farLeftCenter, 28.0, 13.0, 20.5 * exp(-safePow((p.y + 62.0) / 80.0, 2.0)), farLeftCrestProx);
float farRightCenter = 66.0 + cos(p.y * 0.036 - 0.5) * 18.0;
float farRightCrestProx = 0.0;
float farRightH = heroBarchanSpine(p, farRightCenter, 28.0, 13.0, 20.0 * exp(-safePow((p.y + 64.0) / 80.0, 2.0)), farRightCrestProx);
float domainWarp = (fbm2(p * 0.010 + vec2(4.7, 9.2)) - 0.5) * 4.6;
vec2 ergCoord1 = vec2(p.x * 0.58 - p.y * 0.815, p.x * 0.815 + p.y * 0.58);
float sBend1 = sin(ergCoord1.y * 0.032 + 0.7) * 2.15 + domainWarp * 0.75;
float phase1 = ergCoord1.x * 0.062 + sBend1;
float c1 = 0.0;
float wave1 = barchanWave(phase1, 0.36, c1);
vec2 ergCoord2 = vec2(p.x * 0.88 + p.y * 0.475, -p.x * 0.475 + p.y * 0.88);
float sBend2 = cos(ergCoord2.y * 0.026 - 0.4) * 2.05 + domainWarp * 0.62;
float phase2 = ergCoord2.x * 0.052 + sBend2;
float c2 = 0.0;
float wave2 = barchanWave(phase2, 0.34, c2);
float duneScaleVar = 0.58 + 0.78 * vnoise2(p * 0.0085 + vec2(1.4, 6.8));
float ergGrow = 1.0 - smoothstep(-28.0, 14.0, p.y);
float outerWings = smoothstep(24.0, 70.0, abs(p.x));
float ergAmp = mix(3.4, 17.5, clamp(ergGrow + outerWings * 0.55, 0.0, 1.0)) * duneScaleVar;
float farTierRise = (1.0 - smoothstep(-175.0, -32.0, p.y)) * (4.5 + 7.5 * duneScaleVar);
float ergH = smax(wave1 * ergAmp, wave2 * (ergAmp * 0.88), 1.65) + farTierRise;
float ergCrest = max(c1 * step(wave2 * 0.88, wave1 + 0.10), c2 * step(wave1, wave2 * 0.88 + 0.10))
* clamp(ergGrow + outerWings * 0.45, 0.12, 1.0);
float h = smax(heroH, leftH, 1.8);
h = smax(h, midRightH, 2.0);
h = smax(h, farLeftH, 2.2);
h = smax(h, farRightH, 2.2);
h = smax(h, ergH, 2.4);
float megaUndul = (vnoise2(p * 0.008 + vec2(11.3, 4.2)) - 0.5) * 2.6;
h += megaUndul;
float crest = max(
heroCrestProx * smoothstep(h - 1.1, h + 0.05, heroH + megaUndul),
max(
leftCrestProx * smoothstep(h - 1.2, h + 0.05, leftH + megaUndul),
max(
midRightCrestProx * smoothstep(h - 1.2, h + 0.05, midRightH + megaUndul),
ergCrest * smoothstep(h - 1.4, h + 0.05, ergH + megaUndul) * 0.72
)
)
);
return vec2(h, clamp(crest, 0.0, 1.0));
}
float duneHeight(vec2 p) {
return evalDuneField(p).x;
}
vec3 calcDuneNormal(vec3 p, float t, float pixelFootprintRad) {
float worldFootprint = t * pixelFootprintRad;
float eps = max(0.006, worldFootprint * 0.85);
float hL = duneHeight(p.xz - vec2(eps, 0.0));
float hR = duneHeight(p.xz + vec2(eps, 0.0));
float hD = duneHeight(p.xz - vec2(0.0, eps));
float hU = duneHeight(p.xz + vec2(0.0, eps));
return safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
}
vec3 applyAeolianRipples(vec3 p, vec3 geoN, float t, float pixelFootprintRad, out float windwardMask, out float rippleCrest) {
vec2 windDir = getWindDir();
float faceIntoWind = dot(safeNorm(vec3(geoN.x, 0.0, geoN.z) + vec3(1e-4, 0.0, 0.0)), vec3(-windDir.x, 0.0, -windDir.y));
float slopeAmt = 1.0 - clamp(geoN.y, 0.0, 1.0);
float isSlipFace = smoothstep(0.10, 0.30, slopeAmt) * smoothstep(-0.05, 0.30, -faceIntoWind);
windwardMask = clamp(1.0 - isSlipFace, 0.0, 1.0);
float worldFootprint = t * pixelFootprintRad;
float nyq1 = smoothstep(worldFootprint * 2.4, worldFootprint * 8.5, 0.42);
float nyq2 = smoothstep(worldFootprint * 2.4, worldFootprint * 8.5, 0.22);
float distFade = 1.0 - smoothstep(24.0, 76.0, t);
float atten = windwardMask * distFade;
rippleCrest = 0.0;
if (atten * nyq1 < 0.004) return geoN;
vec2 windPerp = vec2(-windDir.y, windDir.x);
vec2 ruv = vec2(dot(p.xz, windDir), dot(p.xz, windPerp));
float warp1 = (vnoise2(p.xz * 0.30 + vec2(3.1, 7.4)) - 0.5) * 1.65;
float warp2 = (vnoise2(p.xz * 0.85 + vec2(11.2, 2.9)) - 0.5) * 0.48;
float ph1 = ruv.x * 15.2 + warp1 * 2.6 + warp2 * 1.1 + sin(ruv.y * 0.95) * 0.7;
float r1 = sin(ph1 + 0.32 * sin(ph1));
float dr1 = cos(ph1 + 0.32 * sin(ph1)) * (1.0 + 0.32 * cos(ph1));
float ph2 = ruv.x * 30.5 - warp1 * 1.8 + warp2 * 2.4;
float dr2 = cos(ph2 + 0.24 * sin(ph2)) * (1.0 + 0.24 * cos(ph2));
float patchVar = 0.62 + 0.38 * vnoise2(p.xz * 0.16 + vec2(5.2, 1.8));
float slopeGrad = (dr1 * 0.135 * nyq1 + dr2 * 0.055 * nyq2) * atten * patchVar;
rippleCrest = clamp(0.5 + 0.5 * r1, 0.0, 1.0) * atten * nyq1;
vec3 rippleTilt = vec3(windDir.x, 0.0, windDir.y) * slopeGrad;
vec3 tTilt = rippleTilt - geoN * dot(rippleTilt, geoN);
return safeNorm(geoN + tTilt);
}
vec3 evalQuartzGlints(vec3 p, vec3 N, vec3 V, vec3 L, float shadow, float t, float pixelFootprintRad) {
float worldFootprint = t * pixelFootprintRad;
float distGate = (1.0 - smoothstep(16.0, 62.0, t)) * smoothstep(0.32, 0.82, shadow);
if (distGate < 0.01) return vec3(0.0);
vec3 H = safeNorm(L + V);
float NoH = max(dot(N, H), 0.0);
if (NoH < 0.28) return vec3(0.0);
float cellScale = mix(14.0, 5.5, smoothstep(5.0, 42.0, t));
vec2 cellId = floor(p.xz * cellScale);
vec2 cellF = fract(p.xz * cellScale) - 0.5;
vec2 rnd = hash22(cellId);
float crystalMask = smoothstep(0.78, 0.97, rnd.x);
if (crystalMask < 0.01) return vec3(0.0);
vec2 jitterOff = (hash22(cellId + 37.2) - 0.5) * 0.56;
float grainDisk = 1.0 - smoothstep(0.06, 0.30, length(cellF - jitterOff));
vec2 tilt = (hash22(cellId + 91.7) - 0.5) * 0.58;
vec3 facetN = safeNorm(N + vec3(tilt.x, 0.0, tilt.y));
float mNoH = max(dot(facetN, H), 0.0);
float alpha = 0.048;
float a2 = alpha * alpha;
float denom = mNoH * mNoH * (a2 - 1.0) + 1.0;
float ggx = a2 / max(PI * denom * denom, 1e-4);
float gustWave = 0.68 + 0.32 * sin(uTime * 2.8 + rnd.y * 42.0 - p.x * 0.18);
float glintVal = clamp(ggx * 0.016, 0.0, 2.6) * crystalMask * grainDisk * distGate * gustWave;
float nyqFade = smoothstep(worldFootprint * 1.4, worldFootprint * 4.5, 0.16);
vec3 glintCol = tintSahara(vec3(3.10, 2.30, 1.32), 0.52);
return glintCol * glintVal * (0.55 + uGlintBoost * 1.15) * (0.42 + 0.58 * nyqFade);
}
float orenNayarDiffuse(vec3 N, vec3 V, vec3 L, float roughness) {
float NdotL = max(dot(N, L), 0.0);
float NdotV = max(dot(N, V), 0.0);
if (NdotL <= 0.0) return 0.0;
float s2 = roughness * roughness;
float A = 1.0 - 0.5 * (s2 / (s2 + 0.33));
float B = 0.45 * (s2 / (s2 + 0.09));
vec3 lProj = L - N * NdotL;
vec3 vProj = V - N * NdotV;
float cosPhi = 0.0;
float lLen2 = dot(lProj, lProj);
float vLen2 = dot(vProj, vProj);
if (lLen2 > 1e-6 && vLen2 > 1e-6) {
cosPhi = max(0.0, dot(lProj, vProj) * inversesqrt(lLen2 * vLen2));
}
float sinAlpha = sqrt(max(0.0, 1.0 - min(NdotL, NdotV) * min(NdotL, NdotV)));
float tanBeta = sqrt(max(0.0, 1.0 - max(NdotL, NdotV) * max(NdotL, NdotV))) / max(max(NdotL, NdotV), 0.05);
return NdotL * (A + B * cosPhi * sinAlpha * tanBeta);
}
float calcSoftShadow(vec3 ro, vec3 rd, float maxT) {
float res = 1.0;
float t = 0.28;
int maxSteps = int(uShadowSteps);
for (int i = 0; i < 28; i++) {
if (i >= maxSteps || t > maxT) break;
vec3 p = ro + rd * t;
if (p.y > 46.0 && rd.y > 0.0) break;
float h = p.y - duneHeight(p.xz);
if (h < 0.012) return 0.015;
res = min(res, 14.0 * h / t);
t += clamp(h * 0.44, 0.24, 5.2);
}
return clamp(res, 0.015, 1.0);
}
vec3 evalSaharaSky(vec3 rd, vec3 skySunDir) {
float up = clamp(rd.y, 0.0, 1.0);
float sunDot = clamp(dot(rd, skySunDir), -1.0, 1.0);
float warmShift = uHeatWarmth;
vec3 zenithCol = vec3(0.018, 0.042, 0.125) + vec3(0.010, 0.004, -0.008) * warmShift;
vec3 midSkyCol = vec3(0.145, 0.115, 0.195) + vec3(0.032, 0.012, -0.016) * warmShift;
vec3 horizonCool = vec3(0.32, 0.16, 0.15);
vec3 horizonWarm = tintSahara(vec3(0.84, 0.36, 0.14), 0.56);
float sunAz = smoothstep(-0.30, 0.94, sunDot);
vec3 horizonCol = mix(horizonCool, horizonWarm, sunAz * 0.78 + 0.14);
vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.22, up));
sky = mix(sky, zenithCol, smoothstep(0.16, 0.66, up));
float mieBroad = hgPhase(sunDot, 0.62) * 0.14;
float mieTight = hgPhase(sunDot, 0.86) * 0.07;
vec3 mieCol = tintSahara(vec3(1.32, 0.56, 0.20), 0.64);
float audioSun = 0.82 + uSunGlowBoost * 0.44;
sky += mieCol * (mieBroad + mieTight) * audioSun * (1.0 - smoothstep(0.20, 0.62, up));
sky = sky / (1.0 + sky * 0.26);
float sunAngular = acos(clamp(sunDot, -1.0, 1.0));
float sunDisc = 1.0 - smoothstep(0.018, 0.028, sunAngular);
float sunCorona = exp(-sunAngular * 18.0) * 0.48;
vec3 sunCoreCol = tintSahara(vec3(2.85, 1.65, 0.72), 0.45);
sky += sunCoreCol * (sunDisc * 1.95 + sunCorona) * (0.78 + uSunGlowBoost * 0.72) * smoothstep(-0.01, 0.025, rd.y);
if (rd.y > 0.03) {
vec2 duv = rd.xz / (rd.y + 0.26) * 1.25 + vec2(-uSlowTime * 0.012, uSlowTime * 0.004);
float w1 = vnoise2(duv * vec2(1.2, 3.8));
float w2 = vnoise2(duv * vec2(2.8, 7.6) + vec2(3.4, 8.1));
float wisp = smoothstep(0.58, 0.88, w1 * 0.60 + w2 * 0.40) * smoothstep(0.04, 0.18, rd.y) * (1.0 - smoothstep(0.34, 0.74, rd.y));
vec3 wispCol = tintSahara(vec3(0.92, 0.42, 0.20), 0.58) * (0.82 + uSunGlowBoost * 0.26);
sky = mix(sky, wispCol, wisp * 0.30);
}
return max(sky, vec3(0.0));
}
float evalSandVeilDensity(vec3 p, vec2 windDir, out float heightAbove) {
vec2 fieldHere = evalDuneField(p.xz);
heightAbove = p.y - fieldHere.x;
if (heightAbove < -0.4 || heightAbove > 4.8) return 0.0;
vec2 upwind1 = evalDuneField(p.xz - windDir * 3.4);
vec2 upwind2 = evalDuneField(p.xz - windDir * 7.6);
vec2 upwind3 = evalDuneField(p.xz - windDir * 12.2);
float c0 = fieldHere.y * fieldHere.y;
float c1 = upwind1.y * upwind1.y;
float c2 = upwind2.y * upwind2.y;
float c3 = upwind3.y * upwind3.y;
float h0 = max(heightAbove, 0.0);
float h1 = p.y - (upwind1.x + 0.18);
float h2 = p.y - (upwind2.x - 0.35);
float h3 = p.y - (upwind3.x - 1.15);
float launch = c0 * exp(-h0 * 1.15) * smoothstep(-0.20, 0.18, heightAbove);
float ribbon1 = c1 * exp(-h1 * h1 * 0.58) * smoothstep(-0.25, 0.35, heightAbove) * 0.95;
float ribbon2 = c2 * exp(-h2 * h2 * 0.36) * smoothstep(0.0, 0.95, heightAbove) * 0.72;
float ribbon3 = c3 * exp(-h3 * h3 * 0.24) * smoothstep(0.2, 1.4, heightAbove) * 0.44;
float crestEnv = max(max(launch, ribbon1), max(ribbon2, ribbon3));
if (crestEnv < 0.02) return 0.0;
vec2 windPerp = vec2(-windDir.y, windDir.x);
float gustSpeed = 4.6 + uGustBoost * 3.4;
vec3 flowPos = vec3(
dot(p.xz, windDir) * 0.068 - uTime * gustSpeed * 0.14,
p.y * 0.36 + sin(dot(p.xz, windDir) * 0.16 - uTime * 1.3) * 0.28,
dot(p.xz, windPerp) * 0.19
);
float curlW = vnoise3(flowPos * 0.72 + vec3(2.4, 5.1, 8.7));
vec3 q = flowPos + vec3(curlW * 0.68, (curlW - 0.5) * 0.48, (curlW - 0.5) * 0.72);
float s1 = vnoise3(q);
float s2 = vnoise3(q * vec3(1.9, 2.2, 2.1) + vec3(7.3, 1.9, 4.6));
float fbm = s1 * 0.64 + s2 * 0.36;
float gustWave = 0.65 + 0.35 * sin(dot(p.xz, windDir) * 0.075 - uTime * 2.2 + curlW * 2.2);
float gustMod = mix(1.0, 0.72 + 0.76 * gustWave, clamp(0.24 + uGustBoost * 0.68, 0.0, 1.0));
float wisp = smoothstep(0.32, 0.78, fbm) * gustMod;
return crestEnv * wisp * (0.24 + uVeilBoost * 0.44);
}
vec4 marchBlowingSandVeils(vec3 ro, vec3 rd, vec3 sunDir, vec3 skySunDir, float maxRayDist, float jitter) {
float tStart = 6.0;
float tEnd = min(maxRayDist, 108.0);
if (tEnd <= tStart + 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
if (rd.y > 0.22) return vec4(0.0, 0.0, 0.0, 1.0);
int steps = int(uVeilSteps);
float invSteps = 1.0 / float(steps);
vec2 windDir = getWindDir();
float cosTheta = max(dot(rd, skySunDir), dot(rd, sunDir) * 0.88);
float hgFwd = hgPhase(cosTheta, 0.80);
float hgSide = hgPhase(cosTheta, 0.34);
float phase = clamp(0.28 + hgFwd * 0.62 + hgSide * 0.36, 0.24, 1.95);
vec3 sunlitVeilCol = tintSahara(vec3(1.75, 0.92, 0.38), 0.62);
vec3 rimHaloCol = tintSahara(vec3(2.35, 1.24, 0.56), 0.68);
vec3 shadowVeilCol = vec3(0.16, 0.095, 0.14);
float rigScale = uStageRig > 2.5 ? 0.58 : (uStageRig > 1.5 ? 1.18 : 1.0);
float audioRadiance = (0.68 + uVeilBoost * 1.05 + uSunGlowBoost * 0.38) * rigScale;
float smoothJitter = 0.34 + (jitter - 0.5) * 0.32;
vec3 accum = vec3(0.0);
float trans = 1.0;
for (int i = 0; i < 32; i++) {
if (i >= steps || trans < 0.10) break;
float u0 = (float(i) + smoothJitter) * invSteps;
float u1 = (float(i + 1) + smoothJitter) * invSteps;
float t0 = mix(tStart, tEnd, u0 * (0.55 + 0.45 * u0));
float t1 = mix(tStart, tEnd, u1 * (0.55 + 0.45 * u1));
float dt = max(t1 - t0, 0.25);
float tMid = 0.5 * (t0 + t1);
if (tMid >= maxRayDist) break;
vec3 pA = ro + rd * mix(t0, t1, 0.30);
vec3 pB = ro + rd * mix(t0, t1, 0.75);
if (pA.y > 32.0 && pB.y > 32.0) continue;
float hA = 0.0, hB = 0.0;
float dens = 0.5 * (evalSandVeilDensity(pA, windDir, hA) + evalSandVeilDensity(pB, windDir, hB));
if (dens > 0.002) {
vec3 p = 0.5 * (pA + pB);
vec3 sp = p + sunDir * 4.8;
float sunClear = smoothstep(-0.5, 1.6, sp.y - duneHeight(sp.xz));
float depthSoft = smoothstep(0.0, 2.8, maxRayDist - tMid);
float nearFade = smoothstep(6.0, 13.0, tMid);
float farFade = 1.0 - smoothstep(68.0, 106.0, tMid);
float sigma = dens * depthSoft * nearFade * farFade * 0.40;
float stepTrans = exp(-sigma * dt);
float scatterAmt = (1.0 - stepTrans);
vec3 lit = mix(shadowVeilCol, mix(sunlitVeilCol, rimHaloCol, smoothstep(0.28, 0.90, cosTheta)), sunClear);
vec3 stepLight = lit * (0.38 + 0.62 * phase * sunClear) * audioRadiance;
accum += trans * stepLight * scatterAmt;
trans *= stepTrans;
}
}
return vec4(accum, trans);
}
vec3 shadeSaharaDune(vec3 p, vec3 geoN, vec3 V, vec3 sunDir, float t, float pixelFootprintRad) {
float windwardMask = 0.0;
float rippleCrest = 0.0;
vec3 N = applyAeolianRipples(p, geoN, t, pixelFootprintRad, windwardMask, rippleCrest);
float shadow = calcSoftShadow(p + geoN * max(0.08, t * pixelFootprintRad * 1.8), sunDir, 95.0);
float mineralVar = vnoise2(p.xz * 0.024 + vec2(3.4, 7.8));
float grainVar = vnoise2(p.xz * 0.36 + vec2(8.1, 2.4));
vec3 sandGold = tintSahara(vec3(0.72, 0.37, 0.14), 0.54);
vec3 sandOchre = tintSahara(vec3(0.56, 0.24, 0.095), 0.58);
vec3 sandPale = tintSahara(vec3(0.82, 0.50, 0.22), 0.48);
vec3 albedo = mix(sandOchre, sandGold, smoothstep(0.20, 0.80, mineralVar));
albedo = mix(albedo, sandPale, rippleCrest * 0.26 + grainVar * 0.09);
albedo *= mix(0.84, 1.05, windwardMask);
float onDiff = orenNayarDiffuse(N, V, sunDir, 0.66);
float rigGlow = uStageRig > 1.5 && uStageRig < 2.5 ? 1.18 : (uStageRig > 2.5 ? 0.66 : 1.0);
vec3 sunCol = tintSahara(vec3(2.45, 1.16, 0.40), 0.60);
float sunPower = (1.06 + uSunGlowBoost * 0.72) * rigGlow;
vec3 rawDirect = albedo * sunCol * onDiff * shadow * sunPower;
vec3 directLight = rawDirect / (1.0 + rawDirect * 0.18);
float wrapDiff = max(0.0, (dot(geoN, sunDir) + 0.24) / 1.24);
float sssRim = safePow(1.0 - max(dot(N, V), 0.0), 3.0) * smoothstep(-0.08, 0.72, dot(geoN, sunDir)) * shadow;
vec3 ochreWrap = tintSahara(vec3(1.75, 0.62, 0.20), 0.62) * (wrapDiff * 0.065 * shadow + sssRim * (0.24 + uSunGlowBoost * 0.56)) * rigGlow;
float hemi = 0.5 + 0.5 * N.y;
vec3 shadowTrough = vec3(0.024, 0.018, 0.046);
vec3 twilightSkyFill = vec3(0.084, 0.072, 0.138);
vec3 skyFill = mix(shadowTrough, twilightSkyFill, hemi);
float bounceAmt = clamp(0.5 - 0.5 * dot(geoN, sunDir), 0.0, 1.0) * (1.0 - shadow * 0.78);
vec3 sandBounce = tintSahara(vec3(0.155, 0.056, 0.024), 0.50) * bounceAmt * (0.58 + uSunGlowBoost * 0.34);
vec3 ambient = albedo * (skyFill + sandBounce);
vec3 quartz = evalQuartzGlints(p, N, V, sunDir, shadow, t, pixelFootprintRad);
return ambient + directLight + ochreWrap + quartz;
}
vec3 applyDesertDustHaze(vec3 col, float dist, vec3 p, vec3 rd, vec3 skySunDir) {
float cosSun = clamp(dot(rd, skySunDir), -1.0, 1.0);
float dustDensity = 0.0029 + exp(-max(p.y - 2.0, 0.0) * 0.085) * 0.0014;
float fogAmt = 1.0 - exp(-safePow(max(dist - 28.0, 0.0) * dustDensity, 1.32));
vec3 coolDust = vec3(0.19, 0.11, 0.14);
vec3 warmDust = tintSahara(vec3(0.84, 0.40, 0.16), 0.58);
float sunScatter = smoothstep(-0.20, 0.94, cosSun);
float mieLift = hgPhase(cosSun, 0.72) * 0.12;
vec3 hazeCol = (mix(coolDust, warmDust, sunScatter * 0.76 + 0.14) + tintSahara(vec3(0.95, 0.46, 0.18), 0.60) * mieLift)
* (0.86 + uSunGlowBoost * 0.32);
return mix(col, hazeCol, clamp(fogAmt, 0.0, 0.80));
}
float marchDunes(vec3 ro, vec3 rd, float maxT) {
if (rd.y > 0.42) return -1.0;
float t = 0.6;
float prevT = t;
float stepFactor = min(uStepFactor, 0.45);
int maxSteps = int(uTerrainSteps);
for (int i = 0; i < 152; i++) {
if (i >= maxSteps || t > maxT) break;
vec3 p = ro + rd * t;
if (p.y > 54.0 && rd.y > 0.0) return -1.0;
float h = p.y - duneHeight(p.xz);
if (h < max(0.0012, 0.0009 * t)) {
float lo = prevT;
float hi = t;
for (int b = 0; b < 6; b++) {
float mid = 0.5 * (lo + hi);
vec3 mp = ro + rd * mid;
float mh = mp.y - duneHeight(mp.xz);
if (mh < 0.0) hi = mid; else lo = mid;
}
return 0.5 * (lo + hi);
}
prevT = t;
float minStep = max(0.04, 0.0028 * t);
t += clamp(h * stepFactor, minStep, 4.8);
}
if (rd.y < -0.008) {
float tFloor = (2.0 - ro.y) / rd.y;
if (tFloor > 0.8 && tFloor < maxT) return tFloor;
}
return -1.0;
}
void main() {
vec2 res = max(uResolution, vec2(1.0));
vec2 ndc = vUv * 2.0 - 1.0;
float aspect = res.x / res.y;
vec3 ro = uCamPos;
vec3 forward = safeNorm(uCamTarget - ro);
vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
vec3 up = cross(right, forward);
vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
float pixelFootprintRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
float jitter = sampleBlueJitter(gl_FragCoord.xy);
vec3 sunDir = getSunDir();
vec3 skySunDir = getSkySunDir();
float tDune = marchDunes(ro, rd, MAX_DIST);
float sceneDepth = tDune > 0.0 ? tDune : MAX_DIST;
vec3 color = vec3(0.0);
vec3 skyCol = evalSaharaSky(rd, skySunDir);
if (tDune > 0.0) {
vec3 p = ro + rd * tDune;
vec3 geoN = calcDuneNormal(p, tDune, pixelFootprintRad);
color = shadeSaharaDune(p, geoN, -rd, sunDir, tDune, pixelFootprintRad);
color = applyDesertDustHaze(color, tDune, p, rd, skySunDir);
float horizonMelt = smoothstep(182.0, MAX_DIST - 4.0, tDune);
color = mix(color, skyCol, horizonMelt);
} else {
color = skyCol;
}
vec4 veil = marchBlowingSandVeils(ro, rd, sunDir, skySunDir, sceneDepth, jitter);
color = color * veil.a + veil.rgb;
color = max(color, vec3(0.0));
if (any(isnan(color)) || any(isinf(color))) {
color = vec3(0.0);
}
gl_FragColor = vec4(color, 1.0);
}`;function rQ(wQ,zQ,pQ={}){let{qualityTier:o=0,isSoftwareGl:u=!1}=pQ||{},H=new Q.Group;H.name="sahara-dunes-zero-polygon-raymarch",wQ.add(H);let UQ=DQ(256),PQ=zQ?.blueNoise||UQ,P=new Q.BufferGeometry;P.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let b=LQ(o,u),I={uNoiseTex:{value:UQ},uBlueNoiseTex:{value:PQ},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:4},uSlowTime:{value:2},uSunGlowBoost:{value:0.2},uVeilBoost:{value:0.2},uGustBoost:{value:0},uGlintBoost:{value:0.16},uHeatWarmth:{value:0},uStageRig:{value:0},uCamPos:{value:new Q.Vector3(6.5,16,31)},uCamTarget:{value:new Q.Vector3(2,12.6,-54)},uTanHalfFov:{value:Math.tan(42*Math.PI/360)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uTerrainSteps:{value:b.terrainSteps},uVeilSteps:{value:b.veilSteps},uShadowSteps:{value:b.shadowSteps},uStepFactor:{value:b.stepFactor}},W=new Q.ShaderMaterial({uniforms:I,vertexShader:eQ,fragmentShader:Y0,depthWrite:!1,depthTest:!1,toneMapped:!1}),j=new Q.Mesh(P,W);j.frustumCulled=!1,j.renderOrder=0,H.add(j);let U=1600,$=1200;return{root:H,scaleTier:V0.TIER_1_COSMIC,bgColor:2495760,vFovDeg:42,initialTime:4,exposure:1,chromatic:0.0008,vignette:0.24,grain:0.01,anamorphic:0.08,anamorphicTint:16752712,gradeSat:1.08,bloom:{threshold:1.24,strength:0.28,radius:0.34},cameraConfig:{baseDist:31,heroHalfWidth:26,margin:1.08,minFactor:0.9,maxFactor:1.34},update({ballistics:V,camera:Y,adaptiveDist:D,yaw:K,pitch:J,stageRig:S,qualityTier:_,colorTintHex:G,colorTintStrength:F,resolutionWidth:v,resolutionHeight:M}){let p=Number.isFinite(_)?_:o;if(b=LQ(p,u),I.uTerrainSteps.value=b.terrainSteps,I.uVeilSteps.value=b.veilSteps,I.uShadowSteps.value=b.shadowSteps,I.uStepFactor.value=b.stepFactor,v>0&&M>0)U=v,$=M,I.uResolution.value.set(v,M);let w=gQ(V,S);if(I.uTime.value=V.time,I.uSlowTime.value=V.slowTime,I.uSunGlowBoost.value=w.sunGlowBoost,I.uVeilBoost.value=w.veilBoost,I.uGustBoost.value=w.gustBoost,I.uGlintBoost.value=w.glintBoost,I.uHeatWarmth.value=w.heatWarmth,I.uStageRig.value=Number(S)||0,G&&F>0.001)I.uTintColor.value.set(G),I.uTintStrength.value=Math.max(0,Math.min(0.84,F));else I.uTintColor.value.setHex(16777215),I.uTintStrength.value=0;let f=6.5+Math.sin(V.slowTime*0.065)*2.4+K*11+(V.tremorX||0)*0.8,l=Math.max(12.8,16+Math.cos(V.slowTime*0.055)*0.45+J*3.6),x=31+(D-31)*0.44,d=2+K*4.5,g=12.6+J*5.2,c=-54;if(I.uCamPos.value.set(f,l,x),I.uCamTarget.value.set(d,g,c),I.uTanHalfFov.value=Math.tan((Y?.fov||42)*Math.PI/360),Y)Y.position.set(f,l,x),Y.lookAt(d,g,c);return{shockCenterX:0.5,shockCenterY:0.54,shockRadius:0,shockStrength:0,heatShimmer:0.0003+w.sunGlowBoost*0.0009,godRayStrength:0}},getSceneMetrics(){return{pipeline:"zero-polygon-glsl-raymarch",polygonMeshes:0,spriteParticles:0,fullscreenTriangles:1,qualityTier:b.qualityTier,terrainSteps:b.terrainSteps,binaryRefineSteps:b.binaryRefineSteps,veilSteps:b.veilSteps,shadowSteps:b.shadowSteps,stepFactor:b.stepFactor,resolution:[U,$]}},dispose(){wQ.remove(H),P.dispose(),W.dispose(),UQ.dispose()}}}return{SAHARA_MAX_STEP_FACTOR:0.45,SAHARA_VERTEX_SHADER:eQ,SAHARA_FRAGMENT_SHADER:Y0,getSaharaRaymarchBudget:LQ,computeSaharaAudioDrive:gQ,buildSaharaRaymarchScene:rQ}}();if(!NQ["cinema-scenes-batch1.js"])NQ["cinema-scenes-batch1.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{tileableFbm2D:cQ,tileableRidged2D:LQ}=NQ["cinema-math.js"],{createAtmosphereSky:_Q,projectCrepuscularSource:gQ}=NQ["atmosphere-sky.js"],{buildIcelandAuroraRaymarchScene:DQ}=NQ["cinema-iceland-raymarch.js"],{buildNeonRainMegastructureScene:eQ}=NQ["cinema-neon-rain.js"],{buildDolomitesRaymarchScene:Y0}=NQ["cinema-dolomites-raymarch.js"],{buildSaharaRaymarchScene:rQ}=NQ["cinema-sahara-raymarch.js"];function wQ(j,U,$=4,V=17){let Y=(j*0.125%1+1)%1,D=(U*0.125%1+1)%1;return cQ(Y,D,8,$,V)}function zQ(j,U,$=4,V=31){let Y=(j*0.125%1+1)%1,D=(U*0.125%1+1)%1;return LQ(Y,D,8,$,V)}function pQ(j=1337){let U=j>>>0;return()=>{return U=Math.imul(U,1664525)+1013904223>>>0,U/4294967296}}let o=new Q.Vector3,u={x:0.5,y:0.5,visibility:0},H=new Q.Object3D,UQ=new Q.Color;function PQ(j,U,$={}){return eQ(j,U,$)}function P(j,U,$={}){return DQ(j,U,$)}function b(j,U){let $=[];j.background=new Q.Color(66054),j.environment=U.envRT.texture,j.environmentIntensity=0.25;let V=_Q({radius:340,sunDir:[0,0.14,-0.99],sunIntensity:0.1,sunDiscSize:0,turbidity:1,mieG:0.85,horizonHaze:0.12,horizonColor:132107,zenithTint:66054,alpenglowColor:1451080,alpenglowStrength:0.06,starIntensity:1.35,nightFloor:0.015});j.add(V.mesh),$.push(V);let Y=175,D=-182.5,K=-62,J=new Q.SphereGeometry(Y,96,48,0,Math.PI*2,0,Math.PI*0.42),S=new Q.ShaderMaterial({uniforms:{tCrust:{value:U.planetCrust.map},uTime:{value:0},uAudio:{value:0}},vertexShader:`varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vWorldNormal = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform sampler2D tCrust;
uniform float uTime;
uniform float uAudio;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
void main() {
vec3 N = normalize(vWorldNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float ndv = clamp(dot(N, V), 0.0, 1.0);
float limb = pow(max(0.0001, 1.0 - ndv), 8.5);
float grazing = pow(max(0.0001, 1.0 - ndv), 22.0);
float clouds = texture2D(tCrust, vUv * vec2(12.0, 4.0) + vec2(uTime * 0.002, 0.0)).r;
vec3 nightBody = vec3(0.003, 0.006, 0.014) * (0.65 + clouds * 0.65);
float wx = vWorldPos.x * 0.015;
float sunAzimuth = exp(-(wx * wx));
vec3 rayleighRim = vec3(0.08, 0.32, 0.92) * limb * (0.55 + 0.65 * sunAzimuth);
vec3 sunsetRim = vec3(1.15, 0.42, 0.16) * grazing * (0.45 + 0.85 * sunAzimuth) * (1.0 + uAudio * 0.25);
vec3 col = nightBody + rayleighRim + sunsetRim;
gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(16.0)), 1.0);
}`,fog:!1}),_=new Q.Mesh(J,S);_.position.set(0,D,K),j.add(_),$.push(J,S);let G=new Q.SphereGeometry(Y*1.016,96,40,0,Math.PI*2,0,Math.PI*0.4),F=new Q.ShaderMaterial({uniforms:{uAudio:{value:0}},vertexShader:`varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vWorldNormal = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uAudio;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
vec3 N = normalize(vWorldNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float rim = pow(max(0.0001, 1.0 - clamp(abs(dot(N, V)), 0.0, 1.0)), 9.0);
float cx = vWorldPos.x * 0.014;
float centerFocus = exp(-(cx * cx));
vec3 col = mix(vec3(0.06, 0.24, 0.78), vec3(0.88, 0.36, 0.16), centerFocus * 0.42);
float alpha = rim * (0.24 + 0.28 * centerFocus) * (1.0 + uAudio * 0.22);
gl_FragColor = vec4(clamp(col * 0.75, vec3(0.0), vec3(8.0)), clamp(alpha, 0.0, 0.72));
}`,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.BackSide,fog:!1}),v=new Q.Mesh(G,F);v.position.set(0,D,K),j.add(v),$.push(G,F);let M=new Q.Vector3(0,4.6,-42),p=7.4,w=new Q.PlaneGeometry(118,72,1,1),f={tNoise:{value:U.noiseLut},uTime:{value:0},uBass:{value:0},uHigh:{value:0},uShockPhase:{value:0},uShockAmp:{value:0},uRigColor:{value:new Q.Color(14413567)}},l=new Q.ShaderMaterial({uniforms:f,vertexShader:`varying vec2 vUv;
varying vec2 vLocal;
void main() {
vUv = uv;
vLocal = position.xy;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform sampler2D tNoise;
uniform float uTime;
uniform float uBass;
uniform float uHigh;
uniform float uShockPhase;
uniform float uShockAmp;
uniform vec3 uRigColor;
varying vec2 vUv;
varying vec2 vLocal;
const float MOON_R = 7.4;
void main() {
vec2 p = vLocal;
float r = length(p);
float rn = r / MOON_R;
if (rn < 0.94) discard;
float tilt = 0.24;
mat2 rot = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt));
vec2 dp = rot * p;
float theta = atan(dp.y, dp.x);
float absSin = abs(sin(theta));
float absCos = abs(cos(theta));
float dLimb = max(0.0, rn - 0.992);
float innerCorona = exp(-dLimb * 10.5) * 1.65 + exp(-dLimb * 3.1) * 0.34;
float eqT = absSin * 2.85;
float equatorBelt = exp(-(eqT * eqT));
float cuspWidth = mix(0.36, 0.11, smoothstep(1.0, 4.0, rn));
float h1T = (absSin - 0.10 * exp(-dLimb * 0.6)) / cuspWidth;
float h2T = (absSin - 0.30 * exp(-dLimb * 0.4)) / (cuspWidth * 1.25);
float helmet1 = exp(-(h1T * h1T));
float helmet2 = exp(-(h2T * h2T)) * 0.58;
vec2 polarUvA = vec2(theta * 0.15915 + 0.5, log(max(1.0, rn)) * 0.48 - uTime * 0.024);
vec2 polarUvB = vec2(theta * 0.3183 + 0.25, log(max(1.0, rn)) * 0.78 - uTime * 0.040);
float fibA = texture2D(tNoise, polarUvA).g;
float fibB = texture2D(tNoise, polarUvB).r;
float fineRad = 0.55 + 0.45 * sin(theta * 46.0 + fibA * 4.0);
float filaments = (0.35 + 0.85 * fibA * fibB) * fineRad;
float helmetFalloff = exp(-dLimb * 0.82) * smoothstep(6.8, 1.0, rn);
float streamers = (helmet1 + helmet2 + equatorBelt * 0.32) * helmetFalloff * filaments * 0.82;
float pT = absCos * 3.2;
float poleMask = exp(-(pT * pT));
float plumeBase = clamp(0.5 + 0.5 * sin(theta * 42.0 + fibA * 3.0), 0.0, 1.0);
float plumeRays = plumeBase * plumeBase * plumeBase;
float polarPlumes = poleMask * (0.28 + 0.72 * plumeRays) * exp(-dLimb * 1.95) * 0.46;
float shockR = 1.08 + uShockPhase * 3.6;
float shT = (rn - shockR) * 4.2;
float shockRing = exp(-(shT * shT)) * uShockAmp * (0.45 + 0.55 * filaments) * 0.55;
vec3 coronaCol = mix(vec3(0.56, 0.76, 1.0), uRigColor, 0.55)
* (innerCorona + streamers + polarPlumes + shockRing)
* (0.92 + uBass * 0.36);
float promNoise = texture2D(tNoise, vec2(theta * 0.48 + 0.12, uTime * 0.012)).g;
float dt1 = theta - 0.62;
float dt2 = theta + 2.35;
float dt3 = theta - 2.68;
float dt4 = theta + 0.95;
float promSpots = exp(-(dt1 * dt1) * 24.0)
+ exp(-(dt2 * dt2) * 18.0) * 0.92
+ exp(-(dt3 * dt3) * 26.0) * 0.85
+ exp(-(dt4 * dt4) * 28.0) * 0.75;
float promReach = 0.045 + promSpots * (0.14 + 0.08 * promNoise);
float chromo = exp(-dLimb / max(0.016, promReach)) * smoothstep(0.985, 1.008, rn);
vec3 hAlpha = vec3(2.95, 0.14, 0.38) * chromo * (0.28 + promSpots * 1.85) * (0.95 + uBass * 0.34);
vec2 beadPos = vec2(cos(0.64), sin(0.64)) * (MOON_R * 1.012);
vec2 bd = p - beadPos;
float bdDist = length(bd);
float beadCore = exp(-bdDist * 2.2) * 2.85 + exp(-bdDist * 0.65) * 0.48;
float s1 = exp(-abs(bd.y) * 7.8) * exp(-abs(bd.x) * 0.14);
float s2 = exp(-abs(bd.x * 0.866 + bd.y * 0.5) * 8.2) * exp(-abs(-bd.x * 0.5 + bd.y * 0.866) * 0.18);
float s3 = exp(-abs(bd.x * 0.866 - bd.y * 0.5) * 8.2) * exp(-abs(bd.x * 0.5 + bd.y * 0.866) * 0.18);
float spikes = (s1 * 1.15 + s2 * 0.68 + s3 * 0.68) * (0.72 + uHigh * 0.88);
vec2 bead2Pos = vec2(cos(0.46), sin(0.46)) * (MOON_R * 1.010);
float bead2 = exp(-length(p - bead2Pos) * 2.8) * (0.95 + uHigh * 1.25);
vec3 diamondRing = vec3(1.0, 0.94, 0.82) * (beadCore + spikes * 1.05 + bead2) * (0.85 + uHigh * 0.48);
vec2 edge = smoothstep(vec2(0.0), vec2(0.12), vUv) * smoothstep(vec2(1.0), vec2(0.88), vUv);
float mask = edge.x * edge.y * smoothstep(0.985, 1.012, rn);
vec3 total = clamp((coronaCol + hAlpha + diamondRing) * mask, vec3(0.0), vec3(6.5));
float alpha = clamp(max(total.r, max(total.g, total.b)), 0.0, 1.0);
gl_FragColor = vec4(total, alpha);
}`,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,fog:!1}),x=new Q.Mesh(w,l);x.position.copy(M),x.renderOrder=3,j.add(x),$.push(w,l);let d=new Q.SphereGeometry(p,64,48),g={tAlbedo:{value:U.planetCrust.map},tNormal:{value:U.planetCrust.normalMap},uEarthshine:{value:0.15},uCoronaBounce:{value:0}},c=new Q.ShaderMaterial({uniforms:g,vertexShader:`varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vWorldNormal = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform sampler2D tAlbedo;
uniform sampler2D tNormal;
uniform float uEarthshine;
uniform float uCoronaBounce;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
void main() {
vec3 N = normalize(vWorldNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
vec3 alb = texture2D(tAlbedo, vUv * 2.2).rgb;
vec3 nMap = texture2D(tNormal, vUv * 2.2).xyz * 2.0 - 1.0;
vec3 pertN = normalize(N + vec3(nMap.x, nMap.y, 0.0) * 0.42);
vec3 Learth = normalize(vec3(0.18, -0.58, 0.79));
float earthDiff = max(0.0, dot(pertN, Learth));
vec3 earthshineCol = vec3(0.12, 0.20, 0.34) * (0.28 + alb * 2.2) * (0.18 + earthDiff * 0.82) * uEarthshine;
float limb = pow(max(0.0001, 1.0 - clamp(dot(N, V), 0.0, 1.0)), 9.0);
vec3 rimGlow = vec3(0.88, 0.92, 1.0) * limb * (0.48 + uCoronaBounce * 0.52);
gl_FragColor = vec4(clamp(earthshineCol + rimGlow, vec3(0.0), vec3(64.0)), 1.0);
}`,fog:!1}),h=new Q.Mesh(d,c);h.position.copy(M),h.rotation.y=0.72,h.renderOrder=2,j.add(h),$.push(d,c);let JQ=new Q.Vector3(0,0.12,-1).normalize(),n=0,X=0;return{scaleTier:V0.TIER_1_COSMIC,vFovDeg:40,initialTime:2.8,exposure:0.98,chromatic:0.0014,vignette:0.3,grain:0.013,bloom:{threshold:1.38,strength:0.28,radius:0.3},cameraConfig:{baseDist:38,heroHalfWidth:26,margin:1.12,minFactor:0.9,maxFactor:1.42},update({ballistics:Z,camera:z,adaptiveDist:L,yaw:q,pitch:A,dt:B,stageRig:R}){let k=R===2?1.25:R===1?1.12:R===3?0.56:1,T=(Z.bass*0.55+Z.subBass*0.15+Z.incandescence*0.3)*k,y=(Z.high*0.7+Z.coreFlash*0.45)*k;if(Z.coreFlash>0.28&&X<0.25)n=0,X=Math.min(0.95,0.45+Z.coreFlash*0.55);if(n+=B*0.32,X=Math.max(0,X-B*0.24),n>1.2)X=0;let E=Math.max(n,Z.shockwavePhase<1?Z.shockwavePhase:n),C=Math.max(X,Z.shockwaveAmp*0.75);V.uniforms.uTime.value=Z.time,S.uniforms.uTime.value=Z.slowTime,S.uniforms.uAudio.value=T,F.uniforms.uAudio.value=T,f.uTime.value=Z.slowTime,f.uBass.value=T,f.uHigh.value=y,f.uShockPhase.value=E,f.uShockAmp.value=C,f.uRigColor.value.setHex(R===2?10416383:R===1?16773336:14413567),g.uCoronaBounce.value=T,h.rotation.y=0.72+Z.slowTime*0.008;let s=Math.sin(Z.slowTime*0.08)*2.4+q*12+Z.tremorX*1.4,qQ=3.6+Math.cos(Z.slowTime*0.07)*0.6+A*6+Z.tremorY*1.4,QQ=L-38+10;return z.position.set(s,qQ,QQ),o.set(0,2.2,-42),z.lookAt(o),x.quaternion.copy(z.quaternion),JQ.copy(M).sub(z.position).normalize(),gQ(JQ,z,u),{shockCenterX:u.x,shockCenterY:u.y,shockRadius:0.12+E*0.42,shockStrength:C*0.006,heatShimmer:0,godRayX:u.x,godRayY:u.y,godRayStrength:u.visibility*(0.05+y*0.06)*(R===3?0.35:1),godRayColor:13427455,godRayDecay:0.86}},dispose(){$.forEach((Z)=>Z.dispose?.())}}}function I(j,U,$={}){return Y0(j,U,$)}function W(j,U,$={}){return rQ(j,U,$)}return{buildNeonRainScene:PQ,buildIcelandAuroraScene:P,buildSolarEclipseScene:b,buildDolomitesAlpenglowScene:I,buildSaharaDunesScene:W}}();if(!NQ["cinema-supercell-raymarch.js"])NQ["cinema-supercell-raymarch.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{NavierStokesSolver:cQ}=NQ["fluid-solver.js"],LQ=40,_Q=64;function gQ(o=0,u=!1){let H=Math.max(0,Math.min(3,Math.round(Number(o)||0)));if(u)return{qualityTier:H,cloudSteps:48,lightSteps:5,rainSteps:12,terrainSteps:36,jacobiIterations:12};return[{qualityTier:0,cloudSteps:64,lightSteps:6,rainSteps:16,terrainSteps:48,jacobiIterations:20},{qualityTier:1,cloudSteps:56,lightSteps:6,rainSteps:14,terrainSteps:42,jacobiIterations:17},{qualityTier:2,cloudSteps:48,lightSteps:5,rainSteps:12,terrainSteps:36,jacobiIterations:14},{qualityTier:3,cloudSteps:40,lightSteps:4,rainSteps:10,terrainSteps:32,jacobiIterations:12}][H]}function DQ(o,u,H){if(!Number.isFinite(o))return u;return o<u?u:o>H?H:o}function eQ(o={},u=0,H="precision"){let UQ=Number(u)||0,PQ=H==="club"?1.18:H==="chill"?0.86:1,P=DQ(o.subBass??o.bass??0,0,1.5),b=DQ(o.bass??P,0,1.5),I=DQ(o.mid??0,0,1.5),W=DQ(o.high??0,0,1.5),j=DQ(o.energy??b*0.55+I*0.3+W*0.15,0,1.5),U=DQ(o.spectralFlux??0,0,1.5),$=DQ(o.incandescence??0.18+P*0.48+j*0.34,0,1.5),V=DQ(o.idleBlend??(j<0.025?1:0),0,1),Y=Number.isFinite(o.simTime)?o.simTime:Number(o.time)||0,D=DQ(1-V*0.9,0.1,1),K=DQ((P*0.52+b*0.28+j*0.2)*D,0,1.4),J=DQ((0.92+P*1.15+j*0.42)*PQ,0.82,2.65),S=DQ((0.95+b*0.88+I*0.54)*PQ,0.85,2.55),_=DQ((0.48+U*1.35+W*0.45)*PQ,0.42,2.4),G=DQ((1.18+P*0.96+I*0.32)*PQ,1.05,2.6),F=DQ(22+I*8.5+U*12.5,20,42),v=DQ(0.52+P*0.44+j*0.18,0.48,1.18),M=DQ(o.lightningFlash??0,0,1.5),p=DQ(o.coreFlash??0,0,1.5),w=Math.pow(0.5+0.5*Math.sin(Y*3.15+0.6),4),f=Math.pow(0.5+0.5*Math.sin(Y*4.7+2.3),5),l=DQ((K*0.72+U*0.65)*(0.48+0.78*w),0,1.35)*DQ((j-0.08)*3.5,0,1),x=DQ((I*0.55+U*0.85+W*0.32)*(0.36+0.88*f),0,1.25)*DQ((j-0.1)*3.5,0,1),d=UQ===3?1.28:UQ===2?1.14:1,g=DQ(Math.max(M*1.08+Math.max(0,p-0.35)*0.82,l)*d,0,1.55),c=DQ(Math.max(M*0.62+U*0.58*D,x)*d,0,1.35),h=DQ(K*0.55+Math.max(0,$-0.18)*0.42,0,1.25),JQ=DQ(0.28+P*0.24+j*0.14,0.26,0.72);return{updraftForce:J,inflowTorque:S,shearEddyBoost:_,swirlStrength:G,vorticityStrength:F,buoyancy:v,lightningA:g,lightningB:c,anvilGlowBoost:h,rotationSpeed:JQ,activeWeight:D,modeGain:PQ,liveDrive:K}}function Y0(o=256){let u=new Uint8Array(o*o*4),H=999421127,UQ=()=>{return H=Math.imul(H,1664525)+1013904223>>>0,H>>>24};for(let P=0;P<o*o;P++){let b=P*4;u[b]=UQ(),u[b+1]=UQ(),u[b+2]=UQ(),u[b+3]=UQ()}for(let P=0;P<o;P++)for(let b=0;b<o;b++){let I=b+37&o-1,W=P+17&o-1;u[(P*o+b)*4+1]=u[(W*o+I)*4];let j=b+91&o-1,U=P+53&o-1;u[(P*o+b)*4+3]=u[(U*o+j)*4+2]}let PQ=new Q.DataTexture(u,o,o,Q.RGBAFormat);return PQ.wrapS=Q.RepeatWrapping,PQ.wrapT=Q.RepeatWrapping,PQ.magFilter=Q.LinearFilter,PQ.minFilter=Q.LinearFilter,PQ.generateMipmaps=!1,PQ.needsUpdate=!0,PQ}let rQ=`varying vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.0, 1.0);
}`,wQ=`precision highp float;
varying vec2 vUv;
uniform sampler2D uNoiseTex;
uniform sampler2D uBlueNoiseTex;
uniform sampler2D uFluidVel;
uniform sampler2D uFluidScalar;
uniform sampler2D uFluidCurl;
uniform float uFluidEncoded;
uniform float uFluidEncodeRange;
uniform vec2 uResolution;
uniform float uTime;
uniform float uSimTime;
uniform float uStormAngle;
uniform float uAnvilGlow;
uniform float uEnergy;
uniform float uStageRig;
uniform float uLightningA;
uniform float uLightningB;
uniform vec3 uFlashPosA;
uniform vec3 uFlashPosB;
uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform float uTanHalfFov;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform float uCloudSteps;
uniform float uLightSteps;
uniform float uRainSteps;
uniform float uTerrainSteps;
const float PI = 3.14159265359;
const vec3 STORM_CENTER = vec3(0.0, 0.0, -58.0);
const float STORM_CFD_RADIUS = 44.0;
const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);
float safePow(float x, float y) {
return pow(max(x, 1e-5), y);
}
vec3 safeNorm(vec3 v) {
float l2 = dot(v, v);
return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
}
vec2 rot2(vec2 p, float a) {
float c = cos(a), s = sin(a);
return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}
float sampleBlueJitter(vec2 fragCoord) {
float bn = texture2D(uBlueNoiseTex, (fragCoord + vec2(17.0, 41.0)) / 64.0).r;
float ign = fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
return fract(mix(ign, bn, 0.65));
}
float vnoise2(vec2 x) {
vec2 i = floor(x);
vec2 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (i + f + 0.5) / 256.0;
return texture2D(uNoiseTex, uv).r;
}
float vnoise3(vec3 x) {
vec3 i = floor(x);
vec3 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (i.xy + vec2(37.0, 17.0) * i.z) + f.xy;
vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).rg;
return mix(rg.x, rg.y, f.z);
}
float fbm3(vec3 p) {
float sum = 0.0;
float amp = 0.52;
for (int i = 0; i < 3; i++) {
sum += vnoise3(p) * amp;
p = vec3(ROT_OCT * p.xz, p.y).xzy * 2.03 + vec3(7.3, 4.1, 11.7);
amp *= 0.48;
}
return sum;
}
vec3 hash33(vec3 p) {
p = fract(p * vec3(0.1031, 0.1030, 0.0973));
p += dot(p, p.yxz + 33.33);
return fract((p.xxy + p.yxx) * p.zyx);
}
float worleyBillow3(vec3 p) {
vec3 i = floor(p);
vec3 f = fract(p);
float minD = 1.0;
for (int z = -1; z <= 1; z++) {
for (int y = -1; y <= 1; y++) {
for (int x = -1; x <= 1; x++) {
vec3 g = vec3(float(x), float(y), float(z));
vec3 o = hash33(i + g);
vec3 r = g + o - f;
float d = dot(r, r);
minD = min(minD, d);
}
}
}
return clamp(1.0 - sqrt(minD), 0.0, 1.0);
}
vec4 decodeFluid(vec4 raw) {
if (uFluidEncoded > 0.5) {
return (raw - 0.5) * (2.0 * uFluidEncodeRange);
}
return raw;
}
float hgPhase(float cosTheta, float g) {
float g2 = g * g;
float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.028);
return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
}
float dualLobeHG(float cosTheta) {
float fwd = hgPhase(cosTheta, 0.76);
float back = hgPhase(cosTheta, -0.25);
return mix(fwd, back, 0.34);
}
vec3 tintStorm(vec3 col, float weight) {
if (uTintStrength <= 0.001) return col;
float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
float shadowKeep = smoothstep(0.03, 0.24, lum);
vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.42 + 0.015), 0.85);
return mix(col, tinted, clamp(uTintStrength * weight * shadowKeep, 0.0, 0.78));
}
vec3 getSunDir() {
return safeNorm(vec3(-0.72, 0.145, -0.68));
}
struct FluidSample {
vec2 vel;
float density;
float billow;
float curl;
float shear;
};
FluidSample sampleStormCFD(vec3 relP) {
FluidSample fs;
float hNorm = clamp((relP.y - 3.5) / 30.0, 0.0, 1.0);
float twist = uStormAngle + hNorm * 1.35;
vec2 rotXZ = rot2(relP.xz, twist);
float scaleR = mix(STORM_CFD_RADIUS * 0.76, STORM_CFD_RADIUS * 1.55, smoothstep(0.48, 1.0, hNorm));
vec2 fUv = rotXZ / (2.0 * scaleR) + 0.5;
vec2 edgeFadeVec = smoothstep(vec2(0.01), vec2(0.14), fUv) * smoothstep(vec2(0.01), vec2(0.14), 1.0 - fUv);
float mask = edgeFadeVec.x * edgeFadeVec.y;
vec2 cUv = clamp(fUv, vec2(0.01), vec2(0.99));
vec4 velRaw = decodeFluid(texture2D(uFluidVel, cUv));
vec4 scRaw = texture2D(uFluidScalar, cUv);
vec4 curlRaw = decodeFluid(texture2D(uFluidCurl, cUv));
fs.vel = rot2(velRaw.xy, -twist) * mask;
fs.density = clamp(scRaw.r * 0.75 + scRaw.a * 0.35, 0.0, 2.2) * mask;
fs.billow = clamp(scRaw.g, 0.0, 2.0) * mask;
fs.curl = clamp(abs(curlRaw.x), 0.0, 2.5) * mask;
fs.shear = clamp(curlRaw.y + scRaw.b * 0.45, 0.0, 2.5) * mask;
return fs;
}
vec2 evalSupercellDensity(vec3 p, bool detailed) {
vec3 rel = p - STORM_CENTER;
float y = rel.y;
if (y < 2.6 || y > 36.5) return vec2(0.0);
vec2 coreShift = vec2(smoothstep(8.0, 32.0, y) * 5.2, smoothstep(10.0, 32.0, y) * -3.0);
vec2 xz = rel.xz - coreShift;
float r = length(xz);
if (r > 96.0) return vec2(0.0);
FluidSample fs = sampleStormCFD(rel);
vec3 advP = rel;
advP.xz -= fs.vel * mix(3.4, 6.2, smoothstep(6.0, 28.0, y));
advP.y -= (fs.billow - 0.35) * 1.45;
float az = atan(xz.y, xz.x);
float spiralPhase = az * 2.0 + y * 0.78 - uStormAngle * 2.5 + fs.density * 1.55 + fs.curl * 0.85;
float wallY = smoothstep(3.6, 5.2, y) * (1.0 - smoothstep(7.8, 10.4, y));
float wallR = 13.6 + 3.0 * sin(az * 2.0 - uStormAngle * 1.8) + fs.density * 2.1;
float wallMask = (1.0 - smoothstep(wallR * 0.54, wallR, r)) * wallY;
vec2 tailRel = rel.xz - vec2(17.5, 9.0);
vec2 tailRot = rot2(tailRel, -0.42);
float tailEllip = length(vec2(tailRot.x / 18.0, tailRot.y / 6.0));
float tailY = smoothstep(4.6, 6.4, y) * (1.0 - smoothstep(7.8, 10.6, y));
float tailMask = (1.0 - smoothstep(0.42, 1.04, tailEllip)) * tailY * 0.82;
float mesoH = clamp((y - 7.2) / 15.6, 0.0, 1.0);
float mesoY = smoothstep(6.8, 9.0, y) * (1.0 - smoothstep(20.5, 24.4, y));
float shelfTerrace = 0.5 + 0.5 * sin(spiralPhase * 2.8 + r * 0.28);
float subShelf = 0.5 + 0.5 * sin(spiralPhase * 5.2 - r * 0.16);
float shelfBlend = shelfTerrace * 0.78 + subShelf * 0.22;
float mesoTargetR = mix(15.5, 35.5, safePow(mesoH, 0.76)) + (shelfTerrace - 0.5) * 5.4 + (subShelf - 0.5) * 1.8 + fs.density * 3.0;
float mesoRadial = 1.0 - smoothstep(mesoTargetR * 0.50, mesoTargetR, r);
float striationCarve = mix(0.38, 1.32, smoothstep(0.16, 0.86, shelfBlend));
float mesoMask = mesoRadial * mesoY * mix(1.0, striationCarve, smoothstep(mesoTargetR * 0.36, mesoTargetR * 0.90, r));
float towerH = clamp((y - 14.0) / 20.5, 0.0, 1.0);
float towerR = mix(22.5, 12.2, smoothstep(0.34, 1.0, towerH)) + fs.billow * 2.6;
float towerY = smoothstep(13.0, 16.2, y) * (1.0 - smoothstep(29.2, 35.0, y));
float towerMask = (1.0 - smoothstep(towerR * 0.34, towerR, r)) * towerY;
vec2 anvilXZ = rel.xz - vec2(10.0, -4.0);
float anvilDist = length(vec2(anvilXZ.x / 84.0, anvilXZ.y / 44.0));
float anvilBot = 21.6 + smoothstep(0.28, 0.96, anvilDist) * 3.8;
float anvilTop = 31.8 - smoothstep(0.24, 0.98, anvilDist) * 4.6;
float mamCell = 0.0;
if (detailed && y > 19.2 && y < 26.5 && anvilDist > 0.22 && anvilDist < 0.88) {
vec3 mamPos = vec3(advP.x * 0.145, advP.y * 0.22, advP.z * 0.145);
mamCell = worleyBillow3(mamPos) * smoothstep(0.22, 0.44, anvilDist) * (1.0 - smoothstep(0.72, 0.90, anvilDist));
anvilBot -= mamCell * 2.6;
}
float anvilY = smoothstep(anvilBot - 1.5, anvilBot + 2.2, y) * (1.0 - smoothstep(anvilTop - 2.4, anvilTop + 1.8, y));
float anvilRad = 1.0 - smoothstep(0.34, 1.04, anvilDist);
float anvilMask = anvilRad * anvilY * 0.86;
float macroShape = max(max(wallMask, tailMask), max(mesoMask, max(towerMask, anvilMask)));
if (macroShape < 0.015) return vec2(0.0);
vec3 rotAdv = vec3(rot2(advP.xz, uStormAngle * 0.85), advP.y).xzy;
vec3 nCoord = rotAdv * vec3(0.056, 0.088, 0.056) + vec3(-uSimTime * 0.08, -uSimTime * 0.11, uSimTime * 0.06);
float fbmLow = fbm3(nCoord);
float anvilZone = smoothstep(21.0, 28.5, y) * smoothstep(0.30, 0.78, anvilDist);
float detailErode = fbmLow;
if (detailed) {
vec3 wispCoord = vec3(
advP.x * 0.028 - uSimTime * 0.14,
advP.y * 0.24,
advP.z * 0.072 + uSimTime * 0.05
);
float cirrusWisp = fbm3(wispCoord);
float worley1 = worleyBillow3(rotAdv * 0.088 + vec3(0.0, -uSimTime * 0.15, 0.0));
float worley2 = worleyBillow3(rotAdv * 0.185 + vec3(3.1, -uSimTime * 0.24, 1.7));
float worley = worley1 * 0.68 + worley2 * 0.32;
float cumulusBillow = mix(fbmLow, fbmLow * 0.42 + worley * 0.66, 0.82);
detailErode = mix(cumulusBillow, fbmLow * 0.44 + cirrusWisp * 0.64, anvilZone * 0.76);
}
float cfdBoost = fs.density * 0.34 + fs.curl * 0.24 + fs.shear * 0.14;
float erosionThresh = mix(0.26, 0.42, anvilZone);
float erosionWidth = mix(0.28, 0.48, anvilZone);
float dens = smoothstep(erosionThresh, erosionThresh + erosionWidth, macroShape + (detailErode - 0.48) * 0.88 + cfdBoost * 0.36);
float densityScale = mix(0.42, 0.14, anvilZone) * (0.94 + uEnergy * 0.14);
float finalDens = dens * densityScale * (0.82 + 0.34 * striationCarve);
float collarBias = mix(0.76, 1.08, smoothstep(0.38, 1.32, striationCarve));
float shadeH = clamp(((y - 4.0) / 28.5) * mix(1.0, collarBias, mesoY * 0.75) + mamCell * 0.08, 0.0, 1.0);
return vec2(max(finalDens, 0.0), shadeH);
}
float marchSunOpticalDepth(vec3 pos, vec3 sunDir) {
float od = 0.0;
int steps = int(uLightSteps);
float stepLen = 2.6;
for (int i = 0; i < 6; i++) {
if (i >= steps) break;
float t = (float(i) + 0.45) * stepLen;
vec2 ds = evalSupercellDensity(pos + sunDir * t, false);
od += ds.x * stepLen;
stepLen *= 1.42;
if (od > 6.5) break;
}
return od;
}
float prairieHeight(vec2 xz) {
float swell1 = (vnoise2(xz * 0.0085 + vec2(3.2, 7.4)) - 0.5) * 1.45;
float swell2 = (vnoise2(xz * 0.022 + vec2(11.7, 2.9)) - 0.5) * 0.48;
float distZ = 1.0 - smoothstep(-140.0, -58.0, xz.y);
float wing = smoothstep(18.0, 95.0, abs(xz.x));
float ridgeNoise = smoothstep(0.42, 0.82, vnoise2(xz * 0.011 + vec2(5.8, 1.3)));
float farRidge = ridgeNoise * 3.8 * distZ * (0.28 + 0.72 * wing);
return swell1 + swell2 + farRidge;
}
float marchPrairie(vec3 ro, vec3 rd, float maxT) {
if (rd.y >= 0.015) return -1.0;
float tStart = max(1.0, (5.5 - ro.y) / min(rd.y, -0.002));
if (tStart > maxT) return -1.0;
float t = tStart;
float prevT = t;
int steps = int(uTerrainSteps);
for (int i = 0; i < 48; i++) {
if (i >= steps || t > maxT) break;
vec3 p = ro + rd * t;
float h = p.y - prairieHeight(p.xz);
if (h < max(0.012, 0.002 * t)) {
float lo = prevT;
float hi = t;
for (int b = 0; b < 4; b++) {
float mid = 0.5 * (lo + hi);
vec3 mp = ro + rd * mid;
if (mp.y - prairieHeight(mp.xz) < 0.0) hi = mid; else lo = mid;
}
return 0.5 * (lo + hi);
}
prevT = t;
t += clamp(h * 0.62, max(0.18, 0.008 * t), 10.0);
}
if (rd.y < -0.003) {
float tPlane = (0.0 - ro.y) / rd.y;
if (tPlane > 1.0 && tPlane < maxT) return tPlane;
}
return -1.0;
}
vec3 shadeGreatPlains(vec3 p, vec3 rd, vec3 sunDir, float dist, float pixelRad) {
float eps = max(0.25, dist * pixelRad * 2.2);
float hL = prairieHeight(p.xz - vec2(eps, 0.0));
float hR = prairieHeight(p.xz + vec2(eps, 0.0));
float hD = prairieHeight(p.xz - vec2(0.0, eps));
float hU = prairieHeight(p.xz + vec2(0.0, eps));
vec3 N = safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
vec3 V = -rd;
float worldFootprint = dist * pixelRad;
float fieldFade = 1.0 - smoothstep(28.0, 165.0, dist);
float macroBiome = vnoise2(p.xz * 0.014 + vec2(1.4, 8.2));
vec2 secUv = p.xz * 0.036;
vec2 secCell = floor(secUv);
vec2 secF = fract(secUv);
float patchTone = vnoise2(secCell * 1.37 + vec2(4.1, 9.2));
float borderX = min(secF.x, 1.0 - secF.x);
float borderZ = min(secF.y, 1.0 - secF.y);
float treeLineEdge = 1.0 - smoothstep(0.0, max(0.035, worldFootprint * 0.04), min(borderX, borderZ));
float patchMix = smoothstep(worldFootprint * 1.8, worldFootprint * 5.2, 14.0) * 0.44 * fieldFade;
float rowDir = step(0.5, fract(patchTone * 7.31));
float rowCoord = mix(p.x, p.z, rowDir) * 0.72;
float rowNyq = smoothstep(worldFootprint * 2.2, worldFootprint * 6.5, 0.55) * (1.0 - smoothstep(14.0, 62.0, dist));
float cropRows = sin(rowCoord) * 0.075 * rowNyq;
float microNyq = smoothstep(worldFootprint * 2.4, worldFootprint * 8.0, 0.75) * (1.0 - smoothstep(14.0, 58.0, dist));
float grassMottle = (vnoise2(p.xz * 0.45) - 0.5) * 0.14 * microNyq;
vec3 darkGrass = vec3(0.018, 0.028, 0.020);
vec3 dryPrairie = vec3(0.048, 0.041, 0.024);
vec3 dampSoil = vec3(0.013, 0.015, 0.019);
vec3 shelterbelt = vec3(0.008, 0.014, 0.011);
vec3 albedo = mix(darkGrass, dryPrairie, smoothstep(0.24, 0.78, macroBiome));
albedo = mix(albedo, dampSoil, patchTone * patchMix) * (1.0 + grassMottle + cropRows);
albedo = mix(albedo, shelterbelt, treeLineEdge * 0.55 * fieldFade);
float roadCenterX = 5.4 + (p.z - 22.0) * 0.052;
float dRoad = abs(p.x - roadCenterX);
float roadAa = max(worldFootprint * 1.5, 0.08);
float roadMask = (1.0 - smoothstep(0.88 - roadAa, 0.98 + roadAa, dRoad)) * (1.0 - smoothstep(85.0, 175.0, dist));
float shoulderMask = (1.0 - smoothstep(1.25 - roadAa, 1.48 + roadAa, dRoad)) * (1.0 - roadMask) * (1.0 - smoothstep(55.0, 125.0, dist));
float dashPattern = smoothstep(0.40, 0.56, fract(p.z * 0.24));
float centerLine = (1.0 - smoothstep(0.03, 0.07 + roadAa * 0.45, dRoad)) * dashPattern * (1.0 - smoothstep(12.0, 54.0, dist));
float edgeLine = (1.0 - smoothstep(0.025, 0.065 + roadAa * 0.45, abs(dRoad - 0.74))) * (1.0 - smoothstep(14.0, 62.0, dist));
albedo = mix(albedo, vec3(0.028, 0.026, 0.022), shoulderMask * 0.65);
albedo = mix(albedo, vec3(0.015, 0.017, 0.021), roadMask * 0.92);
albedo = mix(albedo, vec3(0.26, 0.20, 0.08), centerLine * 0.62 * roadMask);
albedo = mix(albedo, vec3(0.18, 0.19, 0.20), edgeLine * 0.42 * roadMask);
float stormDist = length(p.xz - STORM_CENTER.xz);
float stormShadow = mix(0.16, 1.0, smoothstep(18.0, 76.0, stormDist));
float sunDiff = max(dot(N, sunDir), 0.0) * stormShadow;
float rigSun = uStageRig > 2.5 ? 0.24 : (uStageRig > 0.5 && uStageRig < 1.5 ? 1.24 : 1.0);
vec3 duskSunCol = tintStorm(vec3(0.92, 0.46, 0.20), 0.55) * rigSun;
vec3 stormSkyFill = tintStorm(vec3(0.072, 0.104, 0.145), 0.48);
float fresnel = safePow(1.0 - max(dot(N, V), 0.0), 4.0);
float wetPatch = (1.0 - smoothstep(12.0, 42.0, stormDist)) * 0.48 + 0.14 + roadMask * 0.65;
vec3 sheen = mix(vec3(0.09, 0.13, 0.19), duskSunCol * 0.48, smoothstep(-0.2, 0.85, dot(rd, sunDir))) * fresnel * wetPatch * 0.52;
float dFA = length(p - uFlashPosA);
float dFB = length(p - uFlashPosB);
float stormCoreProx = 1.0 - smoothstep(14.0, 62.0, stormDist);
float lBounce = (exp(-dFA * 0.056) * uLightningA + exp(-dFB * 0.060) * uLightningB * 0.65) * (0.28 + 0.72 * stormCoreProx);
vec3 flashGroundCol = vec3(0.32, 0.38, 0.82) * lBounce * (0.14 + 0.52 * fresnel + roadMask * 0.55);
vec3 col = albedo * (stormSkyFill * (0.52 + 0.48 * N.y) + duskSunCol * sunDiff * 0.74) + sheen + flashGroundCol;
return max(col, vec3(0.0));
}
vec3 evalStormSky(vec3 rd, vec3 sunDir) {
float up = clamp(rd.y, 0.0, 1.0);
float sunDot = clamp(dot(rd, sunDir), -1.0, 1.0);
float rigBright = uStageRig > 2.5 ? 0.28 : (uStageRig > 0.5 && uStageRig < 1.5 ? 1.18 : 1.0);
vec3 zenithCol = tintStorm(vec3(0.014, 0.026, 0.058), 0.45);
vec3 midSkyCol = tintStorm(vec3(0.052, 0.082, 0.128), 0.55);
vec3 horCool = tintStorm(vec3(0.115, 0.145, 0.185), 0.55);
vec3 horWarm = tintStorm(vec3(0.76, 0.34, 0.15), 0.62) * rigBright;
float sunAz = smoothstep(-0.28, 0.92, sunDot);
vec3 horCol = mix(horCool, horWarm, sunAz * 0.74 + 0.14);
vec3 sky = mix(horCol, midSkyCol, smoothstep(0.0, 0.24, up));
sky = mix(sky, zenithCol, smoothstep(0.18, 0.72, up));
float mieGlow = hgPhase(sunDot, 0.68) * 0.16 * (1.0 - smoothstep(0.18, 0.58, up));
sky += tintStorm(vec3(1.18, 0.52, 0.22), 0.62) * mieGlow * (0.82 + uAnvilGlow * 0.42) * rigBright;
if (rd.y > 0.04) {
vec2 suv = rd.xz / (rd.y + 0.32) * 1.1 + vec2(-uSimTime * 0.010, uSimTime * 0.004);
float w = vnoise2(suv * vec2(1.4, 3.2)) * 0.6 + vnoise2(suv * vec2(3.1, 6.8) + 4.3) * 0.4;
float cirrus = smoothstep(0.56, 0.86, w) * smoothstep(0.04, 0.16, rd.y) * (1.0 - smoothstep(0.42, 0.78, rd.y));
vec3 cirrusCol = mix(vec3(0.14, 0.18, 0.26), horWarm * 0.95, sunAz);
sky = mix(sky, cirrusCol, cirrus * 0.26);
}
float stormDir = smoothstep(0.42, 0.96, dot(rd, safeNorm(uFlashPosA - uCamPos)));
sky += vec3(0.16, 0.20, 0.46) * (uLightningA * 0.45 + uLightningB * 0.28) * stormDir;
return max(sky, vec3(0.0));
}
vec4 marchRainCurtains(vec3 ro, vec3 rd, vec3 sunDir, float maxDist, float jitter) {
float tNear = 28.0;
float tFar = min(maxDist, 112.0);
if (tFar <= tNear + 1.0 || rd.y > 0.24) return vec4(0.0, 0.0, 0.0, 1.0);
int steps = int(uRainSteps);
float dt = (tFar - tNear) / float(steps);
float softJitter = 0.5 + (jitter - 0.5) * 0.55;
vec3 accum = vec3(0.0);
float trans = 1.0;
vec2 rainCenter1 = STORM_CENTER.xz + vec2(16.5, -2.5);
vec2 rainCenter2 = STORM_CENTER.xz + vec2(-22.5, -7.5);
for (int i = 0; i < 16; i++) {
if (i >= steps || trans < 0.18) break;
float t = tNear + (float(i) + softJitter) * dt;
if (t >= maxDist) break;
vec3 p = ro + rd * t;
if (p.y < -0.5 || p.y > 14.5) continue;
float footFlare = 1.0 + (1.0 - smoothstep(0.0, 3.6, p.y)) * 0.34;
vec2 slantXZ = p.xz + vec2(p.y * 0.36, p.y * 0.08);
float r1 = length((slantXZ - rainCenter1) / (vec2(17.5, 12.5) * footFlare));
float r2 = length((slantXZ - rainCenter2) / (vec2(14.5, 11.0) * footFlare));
float coreEnv = max(1.0 - smoothstep(0.26, 1.0, r1), (1.0 - smoothstep(0.32, 1.0, r2)) * 0.62);
if (coreEnv < 0.02) continue;
float vertEnv = smoothstep(-0.3, 1.2, p.y) * (1.0 - smoothstep(7.8, 13.8, p.y));
float streak1 = vnoise2(vec2(slantXZ.x * 0.44 + slantXZ.y * 0.18, p.y * 0.12 + uTime * 1.55));
float streak2 = vnoise2(vec2(slantXZ.x * 0.96 - slantXZ.y * 0.25, p.y * 0.24 + uTime * 2.25));
float streaks = smoothstep(0.20, 0.80, streak1 * 0.62 + streak2 * 0.38);
float groundMist = (1.0 - smoothstep(0.0, 3.2, p.y)) * 0.52;
float dens = coreEnv * vertEnv * (streaks + groundMist) * 0.078;
if (dens > 0.0008) {
float stepTrans = exp(-dens * dt);
float sunScatter = smoothstep(-0.2, 0.9, dot(rd, sunDir));
vec3 rainBase = tintStorm(vec3(0.032, 0.052, 0.074), 0.48);
vec3 rainRim = tintStorm(vec3(0.52, 0.27, 0.14), 0.55) * sunScatter * 0.36;
float dFA = length(p - uFlashPosA);
float dFB = length(p - uFlashPosB);
float flashRain = exp(-dFA * 0.044) * uLightningA + exp(-dFB * 0.046) * uLightningB * 0.70;
vec3 rainCol = rainBase + rainRim + vec3(0.46, 0.54, 1.15) * flashRain * 0.58;
accum += trans * rainCol * (1.0 - stepTrans);
trans *= stepTrans;
}
}
return vec4(accum, trans);
}
vec2 intersectBox(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) {
vec3 invD = 1.0 / (rd + vec3(1e-7));
vec3 t0 = (bMin - ro) * invD;
vec3 t1 = (bMax - ro) * invD;
vec3 tSmall = min(t0, t1);
vec3 tBig = max(t0, t1);
float tEnter = max(max(tSmall.x, tSmall.y), tSmall.z);
float tExit = min(min(tBig.x, tBig.y), tBig.z);
return vec2(max(tEnter, 0.0), tExit);
}
vec4 marchSupercellVolume(vec3 ro, vec3 rd, vec3 sunDir, float maxDist, float jitter) {
vec3 bMin = STORM_CENTER + vec3(-86.0, 2.8, -50.0);
vec3 bMax = STORM_CENTER + vec3( 86.0, 35.6, 42.0);
vec2 hit = intersectBox(ro, rd, bMin, bMax);
float tStart = max(hit.x, 4.0);
float tEnd = min(hit.y, maxDist);
if (tEnd <= tStart + 0.5) return vec4(0.0, 0.0, 0.0, 1.0);
int steps = int(uCloudSteps);
float dt = (tEnd - tStart) / float(steps);
float softJitter = 0.5 + (jitter - 0.5) * 0.55;
float cosTheta = clamp(dot(rd, sunDir), -1.0, 1.0);
float phase = dualLobeHG(cosTheta);
float rigSun = uStageRig > 2.5 ? 0.24 : (uStageRig > 0.5 && uStageRig < 1.5 ? 1.24 : 1.0);
vec3 deepBellyCol = tintStorm(vec3(0.014, 0.029, 0.044), 0.42);
vec3 hailCoreTeal = tintStorm(vec3(0.018, 0.068, 0.072), 0.46);
vec3 midStormCol = tintStorm(vec3(0.046, 0.074, 0.106), 0.55);
vec3 upperSkyFill = tintStorm(vec3(0.112, 0.142, 0.198), 0.52);
vec3 sunLitCol = tintStorm(vec3(1.88, 1.02, 0.50), 0.60) * rigSun * (0.94 + uAnvilGlow * 0.36);
vec3 silverRimCol = tintStorm(vec3(2.35, 1.48, 0.84), 0.56) * rigSun * (0.90 + uAnvilGlow * 0.42);
vec3 accum = vec3(0.0);
float trans = 1.0;
for (int i = 0; i < 64; i++) {
if (i >= steps || trans < 0.015) break;
float t = tStart + (float(i) + softJitter) * dt;
if (t >= maxDist) break;
vec3 p = ro + rd * t;
vec2 ds = evalSupercellDensity(p, true);
float dens = ds.x;
if (dens > 0.0012) {
float shadeH = ds.y;
float sunOd = marchSunOpticalDepth(p, sunDir);
float beer = exp(-sunOd * 1.55);
float powder = 1.0 - exp(-2.0 * max(sunOd, 0.05));
float multiOct = 0.11 * exp(-sunOd * 0.34);
float directEnergy = mix(beer, beer * powder * 2.55, 0.62) + multiOct;
float rimStrength = smoothstep(0.30, 0.96, shadeH) * (0.42 + 1.88 * phase);
vec3 sunDirect = mix(sunLitCol, silverRimCol, smoothstep(0.45, 0.95, cosTheta)) * directEnergy * (0.36 + 0.64 * rimStrength);
sunDirect = sunDirect / (1.0 + sunDirect * 0.36);
float heightMix = smoothstep(0.04, 0.52, shadeH);
float topMix = smoothstep(0.48, 0.96, shadeH);
float coreRad = length(p.xz - STORM_CENTER.xz);
float hailTint = (1.0 - smoothstep(0.0, 0.38, shadeH)) * (1.0 - smoothstep(8.0, 30.0, coreRad));
vec3 ambientCol = mix(deepBellyCol, hailCoreTeal, hailTint * 0.72);
ambientCol = mix(ambientCol, midStormCol, heightMix);
ambientCol = mix(ambientCol, upperSkyFill, topMix);
float westBounce = smoothstep(-0.1, 0.85, dot(safeNorm(p - STORM_CENTER), sunDir)) * (1.0 - smoothstep(0.0, 0.40, shadeH));
ambientCol += tintStorm(vec3(0.32, 0.14, 0.07), 0.55) * westBounce * 0.30 * rigSun;
vec3 lightningLight = vec3(0.0);
if (uLightningA > 0.01) {
vec3 toA = uFlashPosA - p;
float dA = length(toA);
float attenA = exp(-dA * 0.082) / (1.0 + dA * dA * 0.0055);
float midDensA = evalSupercellDensity(p + toA * 0.42, false).x;
float transA = exp(-midDensA * min(dA, 18.0) * 0.95);
float phaseA = 0.52 + 0.48 * hgPhase(dot(rd, safeNorm(toA)), 0.54);
vec3 colA = mix(vec3(0.46, 0.56, 1.95), vec3(2.45, 2.38, 3.85), exp(-dA * 0.11));
lightningLight += colA * attenA * (0.18 + 0.82 * transA) * phaseA * uLightningA * 4.4;
}
if (uLightningB > 0.01) {
vec3 toB = uFlashPosB - p;
float dB = length(toB);
float attenB = exp(-dB * 0.086) / (1.0 + dB * dB * 0.0060);
float midDensB = evalSupercellDensity(p + toB * 0.42, false).x;
float transB = exp(-midDensB * min(dB, 18.0) * 0.95);
vec3 colB = mix(vec3(0.42, 0.64, 1.85), vec3(2.15, 2.25, 3.55), exp(-dB * 0.11));
lightningLight += colB * attenB * (0.18 + 0.82 * transB) * uLightningB * 3.4;
}
float aerial = 1.0 - exp(-max(t - 32.0, 0.0) * 0.0038);
vec3 hazeTint = mix(vec3(0.036, 0.054, 0.082), tintStorm(vec3(0.28, 0.16, 0.12), 0.52), smoothstep(-0.2, 0.88, cosTheta) * 0.50);
vec3 stepRad = ambientCol + sunDirect + lightningLight;
stepRad = mix(stepRad, hazeTint, clamp(aerial * 0.30, 0.0, 0.36));
float stepTrans = exp(-dens * dt);
vec3 integScatter = stepRad * (1.0 - stepTrans);
accum += trans * integScatter;
trans *= stepTrans;
}
}
return vec4(accum, trans);
}
void main() {
vec2 res = max(uResolution, vec2(1.0));
vec2 ndc = vUv * 2.0 - 1.0;
float aspect = res.x / res.y;
vec3 ro = uCamPos;
vec3 forward = safeNorm(uCamTarget - ro);
vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
vec3 up = cross(right, forward);
vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
float pixelRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
float jitter = sampleBlueJitter(gl_FragCoord.xy);
vec3 sunDir = getSunDir();
vec3 skyCol = evalStormSky(rd, sunDir);
float tGround = marchPrairie(ro, rd, 240.0);
float sceneDepth = tGround > 0.0 ? tGround : 240.0;
vec3 bgCol = skyCol;
if (tGround > 0.0) {
vec3 gp = ro + rd * tGround;
bgCol = shadeGreatPlains(gp, rd, sunDir, tGround, pixelRad);
float fogAmt = 1.0 - exp(-safePow(max(tGround - 12.0, 0.0) * 0.0082, 1.28));
float horizonBlend = smoothstep(145.0, 232.0, tGround);
vec3 mistCol = mix(
tintStorm(vec3(0.075, 0.105, 0.145), 0.52),
tintStorm(vec3(0.42, 0.22, 0.14), 0.58),
smoothstep(-0.2, 0.9, dot(rd, sunDir)) * 0.58
);
bgCol = mix(bgCol, mistCol, clamp(fogAmt, 0.0, 0.88));
bgCol = mix(bgCol, skyCol, horizonBlend);
}
vec4 rain = marchRainCurtains(ro, rd, sunDir, sceneDepth, jitter);
vec3 col = bgCol * rain.a + rain.rgb;
vec4 cloud = marchSupercellVolume(ro, rd, sunDir, sceneDepth, jitter);
col = col * cloud.a + cloud.rgb;
col = max(col, vec3(0.0));
if (any(isnan(col)) || any(isinf(col))) {
col = vec3(0.0);
}
gl_FragColor = vec4(col, 1.0);
}`;function zQ(o,u,H){o.resetEmitters();let UQ=u*(0.82+H.rotationSpeed*0.55),PQ=H.updraftForce,P=H.inflowTorque,b=H.shearEddyBoost;for(let U=0;U<4;U++){let $=UQ+U*(Math.PI*0.5),V=0.2+0.035*Math.sin(UQ*1.15+U*1.7),Y=0.5+Math.cos($)*V,D=0.5+Math.sin($)*V,K=-Math.sin($),J=Math.cos($),S=-Math.cos($),_=-Math.sin($);o.setEmitter(U,{x:Y,y:D,radius:0.088,fx:(K*2.65+S*0.62)*P,fy:(J*2.65+_*0.62)*P,temp:1.05+PQ*0.45,dyeR:1.42*(0.78+PQ*0.28),dyeG:1.08*(0.72+P*0.3),dyeB:0,dyeA:0.92,active:1})}let I=UQ*1.35;o.setEmitter(4,{x:0.5+Math.cos(I)*0.05,y:0.5+Math.sin(I)*0.05,radius:0.115,fx:-Math.sin(I)*1.85*PQ,fy:Math.cos(I)*1.85*PQ,temp:1.35+PQ*0.55,dyeR:1.65,dyeG:1.32,dyeB:0,dyeA:1,active:1});let W=-UQ*0.62+0.8,j=0.34+0.04*Math.cos(UQ*0.9);o.setEmitter(5,{x:0.5+Math.cos(W)*j,y:0.5+Math.sin(W)*j,radius:0.092,fx:(-Math.sin(W)*2.15+Math.cos(W)*0.85)*b,fy:(Math.cos(W)*2.15+Math.sin(W)*0.85)*b,temp:0.85+b*0.35,dyeR:1.08,dyeG:1.24,dyeB:0,dyeA:0.82,active:1})}function pQ(o,u,H={}){let{renderer:UQ=null,qualityTier:PQ=0,isSoftwareGl:P=!1}=H||{},b=new Q.Group;b.name="supercell-mesocyclone-zero-polygon-volumetric",o.add(b);let I=new cQ(UQ,{profile:"storm",aspect:1,qualityTier:PQ,isSoftwareGl:Boolean(P),baseVelHeight:256,dyeMultiplier:2,jacobiIterations:20,wrapS:Q.ClampToEdgeWrapping,wrapT:Q.ClampToEdgeWrapping}),W=Y0(256),j=u?.blueNoise||W,U=new Q.BufferGeometry;U.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let $=gQ(PQ,P),V=eQ({energy:0,bass:0,mid:0,high:0,simTime:4},0,"precision"),Y=0.65,D=1600,K=1200,J={uNoiseTex:{value:W},uBlueNoiseTex:{value:j},uFluidVel:{value:I.velocityTexture},uFluidScalar:{value:I.scalarTexture},uFluidCurl:{value:I.curlTexture},uFluidEncoded:{value:I.encodedMode?1:0},uFluidEncodeRange:{value:I.encodeRange},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:4},uSimTime:{value:4},uStormAngle:{value:Y},uAnvilGlow:{value:0.25},uEnergy:{value:0},uStageRig:{value:0},uLightningA:{value:0},uLightningB:{value:0},uFlashPosA:{value:new Q.Vector3(2,16.5,-54)},uFlashPosB:{value:new Q.Vector3(-12,21,-60)},uCamPos:{value:new Q.Vector3(0,4.4,22)},uCamTarget:{value:new Q.Vector3(0,14.5,-58)},uTanHalfFov:{value:Math.tan(42*Math.PI/360)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uCloudSteps:{value:$.cloudSteps},uLightSteps:{value:$.lightSteps},uRainSteps:{value:$.rainSteps},uTerrainSteps:{value:$.terrainSteps}},S=new Q.ShaderMaterial({uniforms:J,vertexShader:rQ,fragmentShader:wQ,depthWrite:!1,depthTest:!1,toneMapped:!1}),_=new Q.Mesh(U,S);_.frustumCulled=!1,_.renderOrder=0,b.add(_);let G=()=>{J.uFluidVel.value=I.velocityTexture,J.uFluidScalar.value=I.scalarTexture,J.uFluidCurl.value=I.curlTexture,J.uFluidEncoded.value=I.encodedMode?1:0,J.uFluidEncodeRange.value=I.encodeRange};if(UQ){let F=P?60:80;I.warmup(UQ,F,(v,M,p,w)=>{let f=eQ({bass:0.42,mid:0.36,high:0.28,energy:0.36,simTime:w+1},0,"precision");zQ(v,w+1,f)},0.02),G()}return{root:b,scaleTier:V0.TIER_1_COSMIC,bgColor:659481,vFovDeg:42,initialTime:5.5,exposure:1.02,chromatic:0.0008,vignette:0.28,grain:0.011,anamorphic:0.1,anamorphicTint:10401023,gradeSat:1.06,bloom:{threshold:1.18,strength:0.34,radius:0.36},cameraConfig:{baseDist:22,heroHalfWidth:34,margin:1.06,minFactor:0.92,maxFactor:1.28},warmup(F,v=80,M=null,p={}){if(!F)return;let w=p.qualityTier??PQ,f=p.isSoftwareGl??Boolean(P);I.syncBudget(F,{aspect:1,qualityTier:w,isSoftwareGl:f});let l=M?.bass??0.48,x=M?.mid??0.4,d=M?.high??0.32,g=M?.rmsLin??0.42,c=Math.max(40,Math.min(120,Math.round(Number(v)||80)));I.warmup(F,c,(h,JQ,n,X)=>{let Z=eQ({bass:l,mid:x,high:d,energy:g,simTime:X+1},0,"precision");zQ(h,X+1,Z)},0.02),G()},update({ballistics:F,camera:v,adaptiveDist:M,yaw:p,pitch:w,dt:f=0.016666666666666666,stageRig:l=0,ballisticsMode:x="precision",pointer:d=null,qualityTier:g,colorTintHex:c,colorTintStrength:h,resolutionWidth:JQ,resolutionHeight:n}){let X=Number.isFinite(g)?g:PQ;if($=gQ(X,P),J.uCloudSteps.value=$.cloudSteps,J.uLightSteps.value=$.lightSteps,J.uRainSteps.value=$.rainSteps,J.uTerrainSteps.value=$.terrainSteps,JQ>0&&n>0)D=JQ,K=n,J.uResolution.value.set(JQ,n);let Z=Math.max(0.004,Math.min(0.05,Number(f)||0.016666666666666666)),z=eQ(F,l,x);if(V=z,Y+=Z*z.rotationSpeed,J.uTime.value=F.time,J.uSimTime.value=F.simTime,J.uStormAngle.value=Y,J.uAnvilGlow.value=z.anvilGlowBoost,J.uEnergy.value=DQ(F.energy??0,0,1.5),J.uStageRig.value=Number(l)||0,zQ(I,F.simTime,z),d&&d.active>0.01){let E=6.5*z.modeGain;I.setPointerWake({x:d.u,y:d.v,dx:d.du*E,dy:d.dv*E,radius:0.055,active:Math.min(0.65,d.active),dyeR:0.55,dyeG:0.65,dyeB:0,dyeA:0.45})}I.setDynamicParams({swirlStrength:z.swirlStrength,buoyancy:z.buoyancy,vorticityStrength:z.vorticityStrength,advectScale:1.02+z.liveDrive*0.28});let L=(F.lightningSeed||0)*2.9+Math.floor(F.simTime*1.15)*1.73,q=L*1.61+2.4;if(J.uFlashPosA.value.set(Math.cos(L)*10.5,12.5+Math.abs(Math.sin(L*1.3))*6.5,-50+Math.sin(L)*5.5),J.uFlashPosB.value.set(Math.cos(q)*18+3,19.5+Math.abs(Math.cos(q*1.1))*5.5,-53+Math.sin(q)*6.5),J.uLightningA.value=z.lightningA,J.uLightningB.value=z.lightningB,c&&h>0.001)J.uTintColor.value.set(c),J.uTintStrength.value=Math.max(0,Math.min(0.84,h));else J.uTintColor.value.setHex(16777215),J.uTintStrength.value=0;let A=Math.sin(F.slowTime*0.085)*3.8+p*14+(F.tremorX||0)*2.2,B=Math.max(2.6,4.4+Math.cos(F.slowTime*0.075)*0.35+w*3.2+(F.tremorY||0)*1.4),R=22+(M-22)*0.36,k=p*6.5,T=14.5+w*4,y=-58;if(J.uCamPos.value.set(A,B,R),J.uCamTarget.value.set(k,T,y),J.uTanHalfFov.value=Math.tan((v?.fov||42)*Math.PI/360),v)v.position.set(A,B,R),v.lookAt(k,T,y);return{shockCenterX:0.5,shockCenterY:0.45,shockRadius:0,shockStrength:0,godRayStrength:0,anamorphic:0.09+z.lightningA*0.14}},preRender(F,v,{qualityTier:M=0,isSoftwareGl:p=!1,dt:w=0.016666666666666666,time:f=0}={}){if(I.syncBudget(F,{aspect:1,qualityTier:M,isSoftwareGl:p}))I.warmup(F,p?56:80,(x,d,g,c)=>{zQ(x,c+1,V)},0.02);I.step(F,w,f),G()},getFluidTelemetry(){return I.getTelemetry()},getSceneMetrics(){let F=I.getTelemetry();return{pipeline:"zero-polygon-cfd-volumetric-raymarch",polygonMeshes:0,billboardCards:0,fullscreenTriangles:1,qualityTier:$.qualityTier,cloudSteps:$.cloudSteps,lightSteps:$.lightSteps,rainSteps:$.rainSteps,terrainSteps:$.terrainSteps,cfdGrid:[F.velWidth,F.velHeight],cfdDyeGrid:[F.dyeWidth,F.dyeHeight],jacobiIterations:F.jacobiIterations,cfdStepCount:F.stepCount,resolution:[D,K]}},dispose(){o.remove(b),I.dispose(),U.dispose(),S.dispose(),W.dispose()}}}return{SUPERCELL_MIN_CLOUD_STEPS:40,SUPERCELL_MAX_CLOUD_STEPS:64,SUPERCELL_VERTEX_SHADER:rQ,SUPERCELL_FRAGMENT_SHADER:wQ,getSupercellRaymarchBudget:gQ,computeSupercellAudioDrive:eQ,buildSupercellVolumetricScene:pQ}}();if(!NQ["cinema-scenes-fluid.js"])NQ["cinema-scenes-fluid.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{createAtmosphereSky:cQ}=NQ["atmosphere-sky.js"],{createVolumetricStrataLayer:LQ}=NQ["volumetric-strata.js"],{NavierStokesSolver:_Q}=NQ["fluid-solver.js"],{buildSupercellVolumetricScene:gQ}=NQ["cinema-supercell-raymarch.js"];function DQ(zQ){let pQ=zQ>>>0;return function o(){pQ|=0,pQ=pQ+1831565813|0;let u=Math.imul(pQ^pQ>>>15,1|pQ);return u=u+Math.imul(u^u>>>7,61|u)^u,((u^u>>>14)>>>0)/4294967296}}function eQ(zQ){if(zQ==="fast")return 1.18;if(zQ==="smooth")return 0.78;if(zQ==="analog")return 0.66;return 1}function Y0(zQ,pQ,o={}){let u=[],H=(f)=>{return u.push(f),f},UQ=o.renderer||null,PQ=Math.max(1,Math.min(3.6,Number(o.aspect)||1.7777777777777777));zQ.background=new Q.Color(197381),zQ.fog=null,zQ.environment=pQ.envRT.texture;let P=H(new _Q(UQ,{profile:"ink",aspect:PQ,qualityTier:o.qualityTier??0,isSoftwareGl:Boolean(o.isSoftwareGl),baseVelHeight:160,dyeMultiplier:1.5,jacobiIterations:12})),b=(f,l,x,d,g,c=1,h=0,JQ=0)=>{f.resetEmitters();let n=l*0.56,X=(0.95+JQ*1.15+x*0.45)*c,Z=(1.05+d*0.72+g*0.48+h*1.45)*c,z=1+h*0.95+JQ*0.35;f.setEmitter(0,{x:0.16+0.08*Math.sin(n*0.92),y:0.24+0.07*Math.cos(n*0.74),radius:0.028,fx:(3.15+0.95*Math.cos(n*1.05))*Z,fy:(2.25+0.75*Math.sin(n*0.88))*X,temp:1.05+JQ*0.65,dyeR:1.45*(0.88+JQ*0.45),dyeG:0.12,dyeB:0,dyeA:1.95*(0.85+h*0.75+g*0.38),active:1}),f.setEmitter(1,{x:0.84+0.08*Math.cos(n*0.84+1.2),y:0.76+0.07*Math.sin(n*0.72),radius:0.036,fx:(-3.25-0.85*Math.sin(n*0.96))*Z,fy:(-2.05-0.68*Math.cos(n*0.82))*X,temp:0.72+x*0.4,dyeR:1.95*(0.9+JQ*0.42),dyeG:0.08,dyeB:0,dyeA:0.85*(0.75+h*0.6),active:1}),f.setEmitter(2,{x:0.76+0.09*Math.sin(n*0.78+2.4),y:0.22+0.07*Math.cos(n*0.66+0.7),radius:0.026,fx:(-2.85+0.75*Math.cos(n*1.12))*Z,fy:(2.35+0.68*Math.sin(n*0.78))*X,temp:1.12+d*0.5,dyeR:0.25,dyeG:1.35*(0.72+d*0.55+h*0.55),dyeB:0,dyeA:1.25*(0.75+g*0.55+h*0.45),active:1}),f.setEmitter(3,{x:0.24+0.08*Math.cos(n*0.72+3.8),y:0.78+0.06*Math.sin(n*0.62+1.4),radius:0.025,fx:(2.75+0.72*Math.sin(n*0.98))*Z,fy:(-1.95+0.58*Math.cos(n*0.84))*X,temp:0.82+d*0.42,dyeR:0.42,dyeG:1.18*(0.68+d*0.48),dyeB:0,dyeA:1.42*(0.78+h*0.65),active:1});let L=0.5+0.24*Math.sin(n*1.18),q=0.5+0.19*Math.cos(n*1.46);f.setEmitter(4,{x:L,y:q,radius:0.022,fx:Math.cos(n*1.46)*3.45*z*c,fy:-Math.sin(n*1.18)*2.95*z*c,temp:0.95+JQ*0.75,dyeR:0.35,dyeG:0.22,dyeB:0,dyeA:2.35*(0.9+JQ*0.42+h*0.85),active:1}),f.setEmitter(5,{x:0.1+0.8*(0.5+0.5*Math.sin(n*0.58)),y:0.5+0.24*Math.cos(n*0.68),radius:0.024,fx:-Math.sin(n*0.58)*2.65*Z,fy:Math.cos(n*0.68)*1.85*X,temp:0.88+h*0.55,dyeR:1.15,dyeG:0.58,dyeB:0,dyeA:1.65*(0.8+h*0.72),active:1})},I=H(new Q.PlaneGeometry(1,1,1,1)),W={uScalar:{value:P.scalarTexture},uNormal:{value:P.normalTexture},uCurl:{value:P.curlTexture},uNoiseLut:{value:pQ.noiseLut},uTime:{value:0},uAspect:{value:PQ},uBass:{value:0.35},uHigh:{value:0.25},uTransient:{value:0},uGroove:{value:0},uIncandescence:{value:0.45},uCoreFlash:{value:0},uStageRig:{value:0},uHover:{value:new Q.Vector2(0,0)}},j=H(new Q.ShaderMaterial({uniforms:W,depthWrite:!1,depthTest:!1,vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform sampler2D uScalar;
uniform sampler2D uNormal;
uniform sampler2D uCurl;
uniform sampler2D uNoiseLut;
uniform float uTime;
uniform float uAspect;
uniform float uBass;
uniform float uHigh;
uniform float uTransient;
uniform float uGroove;
uniform float uIncandescence;
uniform float uCoreFlash;
uniform float uStageRig;
uniform vec2 uHover;
varying vec2 vUv;
void main() {
vec2 uv = vUv;
vec4 sRaw = texture2D(uScalar, uv);
vec4 nRaw = texture2D(uNormal, uv);
vec3 N = normalize(nRaw.xyz * 2.0 - 1.0);
float curlVal = texture2D(uCurl, uv).r;
vec2 refrUv = clamp(uv + N.xy * 0.011 + vec2(curlVal, -curlVal) * 0.0025, vec2(0.002), vec2(0.998));
vec4 sc = mix(sRaw, texture2D(uScalar, refrUv), 0.62);
float inkDens = clamp(sc.r, 0.0, 2.8);
float micaDens = clamp(sc.g, 0.0, 2.5);
float shear = clamp(sc.b + abs(curlVal) * 0.35, 0.0, 2.8);
float goldTracer = clamp(sc.a, 0.0, 3.0);
vec2 advUv = uv * vec2(uAspect, 1.0);
vec4 flakeN = texture2D(uNoiseLut, advUv * 3.8 + N.xy * 0.22 + vec2(uTime * 0.012, -uTime * 0.009));
vec4 fineN = texture2D(uNoiseLut, advUv * 11.5 - N.xy * 0.30 + vec2(-uTime * 0.007, uTime * 0.010));
vec4 microN = texture2D(uNoiseLut, advUv * 24.0 + N.xy * 0.14);
vec3 bgCenter;
vec3 bgEdge;
vec3 keyDir;
vec3 rimDir;
vec3 keyColor;
vec3 rimColor;
if (uStageRig > 2.5) {
bgCenter = vec3(0.016, 0.015, 0.020);
bgEdge = vec3(0.002, 0.003, 0.005);
keyDir = normalize(vec3(0.35 + uHover.x * 0.25, 0.65, 0.68));
rimDir = normalize(vec3(-0.75, -0.35, 0.55));
keyColor = vec3(1.25, 1.02, 0.68);
rimColor = vec3(0.42, 0.52, 0.72);
} else if (uStageRig > 1.5) {
bgCenter = vec3(0.024, 0.030, 0.044);
bgEdge = vec3(0.003, 0.005, 0.010);
keyDir = normalize(vec3(0.68, 0.38, 0.60));
rimDir = normalize(vec3(-0.78, 0.30, 0.52));
keyColor = vec3(1.42, 0.96, 0.52);
rimColor = vec3(0.48, 0.76, 1.18);
} else if (uStageRig > 0.5) {
bgCenter = vec3(0.038, 0.030, 0.022);
bgEdge = vec3(0.003, 0.003, 0.005);
keyDir = normalize(vec3(-0.22 + uHover.x * 0.25, 0.78, 0.56));
rimDir = normalize(vec3(0.62, -0.42, 0.64));
keyColor = vec3(1.48, 1.24, 0.88);
rimColor = vec3(0.75, 0.66, 0.54);
} else {
bgCenter = vec3(0.028, 0.026, 0.034);
bgEdge = vec3(0.003, 0.004, 0.007);
keyDir = normalize(vec3(-0.42 + uHover.x * 0.22, 0.64 - uHover.y * 0.16, 0.62));
rimDir = normalize(vec3(0.68, -0.36, 0.62));
keyColor = vec3(1.36, 1.18, 0.90);
rimColor = vec3(0.56, 0.68, 0.86);
}
vec2 normC = (uv - 0.5) * vec2(1.18, 1.12);
float softbox = exp(-dot(normC, normC) * 1.9);
vec3 backdrop = mix(bgEdge, bgCenter, clamp(softbox, 0.0, 1.0));
backdrop *= (0.88 + 0.22 * (flakeN.r * 0.55 + fineN.g * 0.45));
vec3 V = vec3(0.0, 0.0, 1.0);
float NdotK = max(0.0, dot(N, keyDir));
float NdotR = max(0.0, dot(N, rimDir));
float fresnel = pow(max(1e-5, 1.0 - max(0.0, dot(N, V))), 2.8);
vec3 Hk = normalize(keyDir + V);
vec3 Hr = normalize(rimDir + V);
float inkMask = 1.0 - exp(-inkDens * 1.85);
vec3 inkVelvet = vec3(0.005, 0.006, 0.011) + vec3(0.018, 0.026, 0.042) * fresnel * (0.45 + uGroove * 0.55);
vec3 fluidCol = mix(backdrop, inkVelvet, inkMask * 0.90);
float wetSpec = pow(max(1e-5, dot(N, Hk)), 48.0) * 0.42 + pow(max(1e-5, dot(N, Hr)), 28.0) * 0.20;
fluidCol += mix(rimColor, keyColor, 0.55) * wetSpec * clamp(inkDens + shear, 0.0, 1.0) * (0.55 + uGroove * 0.45);
float micaFil = smoothstep(0.28, 0.82, flakeN.g * 0.52 + fineN.r * 0.48);
float micaAlpha = (1.0 - exp(-micaDens * 0.95)) * (0.28 + 0.72 * micaFil) * (0.35 + 0.65 * clamp(shear * 1.2 + fresnel, 0.0, 1.0));
vec3 micaCol = vec3(0.14, 0.19, 0.28) * (0.40 + 0.85 * NdotR) * rimColor
+ vec3(0.62, 0.54, 0.42) * pow(max(1e-5, dot(N, Hr)), 24.0) * 0.48;
fluidCol = mix(fluidCol, micaCol, clamp(micaAlpha * 0.56, 0.0, 0.62));
float marblePattern = sin((flakeN.r * 7.2 + fineN.g * 4.5 + shear * 3.8 + goldTracer * 2.2) * 3.14159) * 0.5 + 0.5;
float sharpVein = smoothstep(0.44, 0.88, goldTracer * 0.58 + shear * 0.55 + marblePattern * 0.36);
float microEdge = smoothstep(0.68, 0.94, goldTracer * 0.50 + shear * 0.68 + fineN.g * 0.34);
float veinMask = clamp(sharpVein * smoothstep(0.08, 0.38, goldTracer + shear * 0.65) + microEdge * 0.55, 0.0, 1.0);
float leafSparkle = 0.58 + 0.92 * smoothstep(0.40, 0.86, microN.r * 0.52 + flakeN.g * 0.48);
vec3 goldDark = vec3(0.36, 0.20, 0.03);
vec3 goldBase = vec3(0.95, 0.64, 0.14);
vec3 goldHot = vec3(2.25, 1.62, 0.56);
float goldSpecK = pow(max(1e-5, dot(N, Hk)), 22.0);
float goldSpecR = pow(max(1e-5, dot(N, Hr)), 16.0);
float goldAniso = pow(max(1e-5, 1.0 - abs(dot(N, normalize(vec3(0.42, -0.68, 0.55))))), 3.2);
vec3 goldCol = mix(goldDark, goldBase, clamp(0.28 + NdotK * 0.88 + microEdge * 0.45, 0.0, 1.0)) * keyColor
+ goldHot * (goldSpecK * 1.95 + goldSpecR * 0.95 + goldAniso * 0.58 + fresnel * 0.62) * leafSparkle;
goldCol *= (0.92 + uIncandescence * 0.36 + uHigh * 0.32 + uTransient * 0.78 + uGroove * 0.35 + uCoreFlash * 0.38);
fluidCol = mix(fluidCol, goldCol, clamp(veinMask * 0.94, 0.0, 0.96));
fluidCol += vec3(2.45, 1.72, 0.58) * microEdge * (0.45 + goldSpecK * 1.05 + fresnel * 0.65)
* (0.72 + uTransient * 1.15 + uHigh * 0.55 + uCoreFlash * 0.55);
vec2 edgeUv = min(uv, 1.0 - uv);
float glassBevel = smoothstep(0.0, 0.035, min(edgeUv.x, edgeUv.y));
fluidCol *= (0.68 + 0.32 * glassBevel);
fluidCol *= 1.0 - 0.24 * dot(normC * 0.85, normC * 0.85);
gl_FragColor = vec4(clamp(fluidCol, vec3(0.0), vec3(12.0)), 1.0);
}`})),U=new Q.Mesh(I,j);U.position.set(0,0,0),U.renderOrder=0,zQ.add(U);let $=1400,V=DQ(9901),Y=H(new Q.BufferGeometry),D=new Float32Array($*3),K=new Float32Array($*3);for(let f=0;f<$;f++)D[f*3]=(V()-0.5)*44,D[f*3+1]=(V()-0.5)*16,D[f*3+2]=0.6+V()*3.8,K[f*3]=V()*Math.PI*2,K[f*3+1]=0.35+V()*0.95,K[f*3+2]=0.7+V()*1.6;Y.setAttribute("position",new Q.BufferAttribute(D,3)),Y.setAttribute("aPhase",new Q.BufferAttribute(K,3));let J=H(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uPixelRatio:{value:1},uHigh:{value:0.25},uTransient:{value:0},uIncandescence:{value:0.45}},vertexShader:`attribute vec3 aPhase;
uniform float uTime;
uniform float uPixelRatio;
uniform float uTransient;
varying float vTwinkle;
void main() {
vec3 p = position;
float t = uTime * 0.18 * aPhase.y;
p.x += sin(t + aPhase.x) * 0.85;
p.y += cos(t * 0.92 + aPhase.x * 1.4) * 0.54;
vTwinkle = 0.40 + 0.60 * sin(uTime * (1.4 + aPhase.y * 1.6) + aPhase.x * 5.0);
vec4 mv = modelViewMatrix * vec4(p, 1.0);
gl_Position = projectionMatrix * mv;
gl_PointSize = clamp((1.5 + aPhase.z * 1.3 + uTransient * 1.4) * uPixelRatio * (14.0 / max(4.0, -mv.z)), 1.0, 5.5);
}`,fragmentShader:`precision highp float;
uniform float uHigh;
uniform float uTransient;
uniform float uIncandescence;
varying float vTwinkle;
void main() {
vec2 c = gl_PointCoord - 0.5;
float r2 = dot(c, c);
if (r2 > 0.25) discard;
float soft = exp(-r2 * 16.0);
vec3 gold = vec3(1.85, 1.30, 0.46) * (0.55 + uHigh * 0.55 + uTransient * 1.15 + uIncandescence * 0.30);
float a = soft * vTwinkle * 0.52;
gl_FragColor = vec4(gold * a, a);
}`})),S=new Q.Points(Y,J);S.renderOrder=2,zQ.add(S);let _=new Q.Vector3(0,0,0),G=0.35,F=0.3,v=0.25,M=0.2,p=0.3,w=1;return{scaleTier:V0.TIER_2_ATMOSPHERIC,vFovDeg:40,initialTime:4,exposure:1.04,chromatic:0.0008,vignette:0.24,grain:0.012,bloom:{threshold:1.18,strength:0.42,radius:0.3},cameraConfig:{baseDist:16,heroHalfWidth:10,margin:1,minFactor:1,maxFactor:1},warmup(f,l=64,x=null,d={}){if(!f)return;let g=Math.max(1,Math.min(3.6,Number(d.aspect)||PQ));P.syncBudget(f,{aspect:g,qualityTier:d.qualityTier??(o.qualityTier??0),isSoftwareGl:d.isSoftwareGl??Boolean(o.isSoftwareGl)});let c=x?.bass??0.58,h=x?.mid??0.46,JQ=x?.high??0.38;P.warmup(f,l,(n,X,Z,z)=>{let L=0.88+0.34*Math.sin(z*2.8);b(n,z+1.5,c*L,h,JQ,1.24,0.35*L,0.52*L)},0.025),W.uScalar.value=P.scalarTexture,W.uNormal.value=P.normalTexture,W.uCurl.value=P.curlTexture},update({ballistics:f,camera:l,yaw:x,pitch:d,pixelRatio:g,aspect:c,stageRig:h=0,ballisticsMode:JQ="precision",pointer:n=null}){let X=f,Z=X.fastTransient??X.spectralFlux??0,z=X.punchGroove??X.subBass??0;G=X.bass,F=X.mid,v=X.high,M=Z,p=z,w=eQ(JQ);let L=16;l.position.set(x*0.45,d*0.28,L),l.lookAt(_);let q=Q.MathUtils.degToRad(l.fov||40),A=2*Math.tan(q*0.5)*L*1.08,B=A*Math.max(1,c||1.7777777777777777);if(U.scale.set(B,A,1),b(P,X.simTime,X.bass,X.mid,X.high,w,Z,z),n&&n.active>0.01){let R=(26+Z*14)*w;P.setPointerWake({x:n.u,y:n.v,dx:n.du*R,dy:n.dv*R,radius:0.032,active:Math.min(1,n.active),dyeR:0.32,dyeG:0.18,dyeB:0,dyeA:1.65})}return P.setDynamicParams({vorticityStrength:28+X.mid*8*w+Z*16,buoyancy:0.32+z*0.36*w}),W.uTime.value=X.simTime,W.uAspect.value=Math.max(1,c||1.7777777777777777),W.uBass.value=X.bass,W.uHigh.value=X.high,W.uTransient.value=Z,W.uGroove.value=z,W.uIncandescence.value=X.incandescence,W.uCoreFlash.value=X.coreFlash,W.uStageRig.value=h,W.uHover.value.set(x,d),J.uniforms.uTime.value=X.simTime,J.uniforms.uPixelRatio.value=g,J.uniforms.uHigh.value=X.high,J.uniforms.uTransient.value=Z,J.uniforms.uIncandescence.value=X.incandescence,{shockStrength:0,heatShimmer:0}},preRender(f,l,{qualityTier:x=0,isSoftwareGl:d=!1,aspect:g=1.7777777777777777,dt:c=0.016666666666666666,time:h=0}={}){if(P.syncBudget(f,{aspect:g,qualityTier:x,isSoftwareGl:d}))P.warmup(f,d?48:64,(n,X,Z,z)=>{b(n,z+1.5,Math.max(0.45,G),Math.max(0.35,F),Math.max(0.3,v),w,M,p)},0.016666666666666666);P.step(f,c,h),W.uScalar.value=P.scalarTexture,W.uNormal.value=P.normalTexture,W.uCurl.value=P.curlTexture},getFluidTelemetry(){return P.getTelemetry()},dispose(){u.forEach((f)=>f.dispose?.())}}}function rQ(zQ,pQ,o={}){let u=[],H=(x)=>{return u.push(x),x},UQ=o.renderer||null,PQ=Math.max(1,Math.min(3.6,Number(o.aspect)||1.7777777777777777));zQ.background=new Q.Color(198674),zQ.fog=new Q.FogExp2(397342,0.0052),zQ.environment=pQ.envRT.texture;let P=new Q.Vector3(-0.34,0.068,-0.935).normalize(),b=H(cQ({radius:340,sunDir:[P.x,P.y,P.z],sunIntensity:0.62,sunDiscSize:0.008,turbidity:4.8,mieG:0.82,horizonHaze:0.85,horizonColor:1055788,zenithTint:132882,alpenglowColor:4941962,alpenglowStrength:0.28,starIntensity:0.48,nightFloor:0.05}));zQ.add(b.mesh);let I=H(LQ({type:"valley-clouds",noise3D:pQ.noise3D,blueNoise:pQ.blueNoise,center:[0,34,-108],size:[360,34,90],density:0.72,steps:o.isSoftwareGl?14:20,sunDir:[P.x,P.y,P.z],primaryColor:6060184,secondaryColor:528412,accentColor:10203852,opacity:0.78}));zQ.add(I.mesh);let W=H(new _Q(UQ,{profile:"ocean",aspect:1.6,qualityTier:o.qualityTier??0,isSoftwareGl:Boolean(o.isSoftwareGl),baseVelHeight:256,dyeMultiplier:2,jacobiIterations:18,wrapS:Q.RepeatWrapping,wrapT:Q.RepeatWrapping})),j=(x,d,g,c,h,JQ=1)=>{x.resetEmitters();let n=d*0.28,X=(0.68+g*0.92)*JQ,Z=(0.58+c*0.65+h*0.5)*JQ;for(let z=0;z<6;z++){let L=z*1.0472+n*(0.52+z%3*0.16),q=((0.1+z*0.162+0.1*Math.sin(L))%1+1)%1,A=((0.14+z*0.29%0.76+0.09*Math.cos(L*0.85))%1+1)%1,B=(z%2===0?1:-1)*(0.85+0.38*Math.sin(L*1.3));x.setEmitter(z,{x:q,y:A,radius:0.068+z%2*0.016,fx:(2.15+0.65*Math.cos(L))*Z,fy:B*X,temp:0.52+g*0.55,dyeR:(1.28+h*0.58)*(0.8+g*0.42),dyeG:(1.35+g*0.95)*(0.78+c*0.5),dyeB:0,dyeA:0.9,active:1})}},U=H(new Q.PlaneGeometry(360,195,220,150));U.rotateX(-Math.PI*0.5);let $={uTime:{value:0},uSlowTime:{value:0},uSwellAmp:{value:1},uBioGain:{value:1},uFoamGain:{value:1},uHigh:{value:0.25},uCoreFlash:{value:0},uSunDir:{value:P.clone()},uSkyHorizon:{value:new Q.Color(2045522)},uSkyZenith:{value:new Q.Color(264984)},uMoonTint:{value:new Q.Color(10404072)},uScalar:{value:W.scalarTexture},uNormal:{value:W.normalTexture},uNoiseLut:{value:pQ.noiseLut},uFogColor:{value:new Q.Color(397342)},uFogDensity:{value:0.0054}},V=H(new Q.ShaderMaterial({uniforms:$,vertexShader:`uniform float uSlowTime;
uniform float uSwellAmp;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vCrest;
varying float vElev;
varying vec2 vFluidUv;
void gerstnerWave(vec2 pos, vec2 dir, float steepness, float wavelength, float speed, float t,
inout vec3 disp, inout vec3 tangent, inout vec3 binormal, inout float crestAccum) {
float k = 6.2831853 / wavelength;
float c = sqrt(9.8 / k) * speed;
vec2 d = normalize(dir);
float f = k * (dot(d, pos) - c * t);
float a = (steepness / k) * uSwellAmp;
float cosF = cos(f);
float sinF = sin(f);
disp.x += d.x * (a * cosF);
disp.y += a * sinF;
disp.z += d.y * (a * cosF);
float wa = k * a;
tangent += vec3(-d.x * d.x * (wa * sinF), d.x * (wa * cosF), -d.x * d.y * (wa * sinF));
binormal += vec3(-d.x * d.y * (wa * sinF), d.y * (wa * cosF), -d.y * d.y * (wa * sinF));
crestAccum += max(0.0, sinF) * steepness;
}
void main() {
vec4 wp0 = modelMatrix * vec4(position, 1.0);
vec2 xz = wp0.xz;
vec3 disp = vec3(0.0);
vec3 tangent = vec3(1.0, 0.0, 0.0);
vec3 binormal = vec3(0.0, 0.0, 1.0);
float crest = 0.0;
float t = uSlowTime * 0.92;
gerstnerWave(xz, vec2( 0.86, 0.51), 0.24, 46.0, 0.72, t, disp, tangent, binormal, crest);
gerstnerWave(xz, vec2(-0.42, 0.91), 0.20, 31.0, 0.78, t, disp, tangent, binormal, crest);
gerstnerWave(xz, vec2( 0.95, -0.31), 0.16, 19.5, 0.84, t, disp, tangent, binormal, crest);
gerstnerWave(xz, vec2( 0.34, 0.94), 0.13, 13.0, 0.92, t, disp, tangent, binormal, crest);
gerstnerWave(xz, vec2(-0.78, 0.62), 0.10, 8.6, 0.98, t, disp, tangent, binormal, crest);
gerstnerWave(xz, vec2( 0.61, 0.79), 0.07, 5.4, 1.05, t, disp, tangent, binormal, crest);
float distFade = smoothstep(145.0, 42.0, length(xz - vec2(0.0, -18.0)));
vec3 finalWorld = wp0.xyz + disp * (0.28 + 0.72 * distFade);
vWorldPos = finalWorld;
vNormal = normalize(cross(binormal, tangent));
vCrest = clamp(crest * 1.15, 0.0, 1.8);
vElev = disp.y;
vFluidUv = vec2(xz.x * 0.0175 + 0.5, xz.y * 0.0215 + 0.55);
gl_Position = projectionMatrix * viewMatrix * vec4(finalWorld, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uSlowTime;
uniform float uBioGain;
uniform float uFoamGain;
uniform float uHigh;
uniform float uCoreFlash;
uniform vec3 uSunDir;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyZenith;
uniform vec3 uMoonTint;
uniform sampler2D uScalar;
uniform sampler2D uNormal;
uniform sampler2D uNoiseLut;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vCrest;
varying float vElev;
varying vec2 vFluidUv;
void main() {
vec3 V = normalize(cameraPosition - vWorldPos);
float dist = length(cameraPosition - vWorldPos);
vec4 fluidSc = texture2D(uScalar, vFluidUv);
vec3 fluidN = texture2D(uNormal, vFluidUv).xyz * 2.0 - 1.0;
vec2 advWarp = fluidN.xy * 0.14;
vec4 cap1 = texture2D(uNoiseLut, vWorldPos.xz * 0.085 + advWarp + vec2(uSlowTime * 0.036, uSlowTime * 0.020));
vec4 cap2 = texture2D(uNoiseLut, vWorldPos.xz * 0.215 - advWarp * 0.65 - vec2(uSlowTime * 0.028, -uSlowTime * 0.042));
vec4 cap3 = texture2D(uNoiseLut, vWorldPos.xz * 0.48 + vec2(uSlowTime * 0.055, -uSlowTime * 0.031));
vec2 ripple = (cap1.rg - 0.5) * 0.26 + (cap2.rg - 0.5) * (0.20 + uHigh * 0.12) + (cap3.rg - 0.5) * 0.13;
float detailAtten = smoothstep(138.0, 12.0, dist);
vec3 N = normalize(vNormal + vec3(
(fluidN.x * 0.30 + ripple.x) * detailAtten,
0.0,
(fluidN.y * 0.30 + ripple.y) * detailAtten
));
float NdotV = max(0.02, dot(N, V));
float fresnel = 0.022 + 0.978 * pow(max(0.0001, 1.0 - NdotV), 4.8);
vec3 abyssalDeep = vec3(0.004, 0.013, 0.028);
vec3 pelagicMid = vec3(0.010, 0.044, 0.072);
vec3 waterBody = mix(abyssalDeep, pelagicMid, clamp(vElev * 0.28 + 0.32, 0.0, 1.0));
vec3 L = normalize(uSunDir);
float backLight = pow(max(0.0001, dot(V, normalize(-L + N * 0.55))), 3.6);
float crestTrans = clamp(vCrest * 0.72 + max(0.0, vElev) * 0.26, 0.0, 1.2);
vec3 sssCol = vec3(0.014, 0.19, 0.22) * backLight * crestTrans * 0.85;
vec3 R = reflect(-V, N);
float skyGrad = smoothstep(-0.04, 0.44, max(0.0, R.y));
vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, skyGrad);
float horizonGlow = exp(-abs(R.y) * 9.5) * pow(max(0.0001, dot(normalize(vec3(R.x, 0.0, R.z)), normalize(vec3(L.x, 0.0, L.z)))), 4.5);
skyRefl += uMoonTint * horizonGlow * 0.42;
vec3 H = normalize(L + V);
float specTight = pow(max(0.0001, dot(N, H)), 180.0) * (1.65 + uHigh * 0.75);
float specBroad = pow(max(0.0001, dot(N, H)), 30.0) * 0.22;
vec3 col = mix(waterBody + sssCol, skyRefl, clamp(fresnel * 0.88, 0.0, 0.94));
col += uMoonTint * (specTight + specBroad);
float foamFluid = clamp(fluidSc.r * 0.95, 0.0, 1.5);
float shear = clamp(fluidSc.b, 0.0, 2.2);
vec2 windUv = vec2(vWorldPos.x * 0.16 + vWorldPos.z * 0.07, vWorldPos.z * 0.28 - vWorldPos.x * 0.05) + advWarp * 1.45;
float fbmA = texture2D(uNoiseLut, windUv + vec2(uSlowTime * 0.025, 0.0)).r;
float fbmB = texture2D(uNoiseLut, windUv * 2.35 - advWarp * 0.9).g;
float fineLace = smoothstep(0.38, 0.80, fbmA * 0.52 + fbmB * 0.48) * smoothstep(0.24, 0.72, cap3.r * 0.6 + cap2.g * 0.4);
float crestBreak = smoothstep(0.56, 1.24, vCrest + (fbmA - 0.5) * 0.45);
float foamMask = clamp((foamFluid * fineLace * 0.95 + crestBreak * (0.45 + 0.65 * fineLace) + shear * fineLace * 0.35) * uFoamGain, 0.0, 1.0);
foamMask *= smoothstep(142.0, 14.0, dist);
vec3 foamLit = mix(vec3(0.16, 0.24, 0.34), vec3(0.76, 0.86, 0.94), clamp(0.42 + max(0.0, dot(N, L)) * 0.78 + crestBreak * 0.32, 0.0, 1.0));
col = mix(col, foamLit, foamMask * 0.72);
float bioField = clamp(fluidSc.g, 0.0, 2.4);
float shearTrigger = smoothstep(0.08, 0.72, shear * 0.95 + crestBreak * 0.78 + length(fluidN.xy) * 0.55);
float bioFilaments = smoothstep(0.22, 0.76, fbmB * 0.58 + cap3.g * 0.42);
float bioIntensity = bioField * (0.42 + 1.35 * shearTrigger) * (0.55 + 0.65 * bioFilaments) * uBioGain;
float nearFocus = smoothstep(138.0, 10.0, dist);
vec3 bioDeep = vec3(0.008, 0.48, 0.96);
vec3 bioCore = vec3(0.10, 1.95, 3.15);
vec3 bioCol = mix(bioDeep, bioCore, clamp(bioIntensity * 0.72, 0.0, 1.0))
* smoothstep(0.10, 0.98, bioIntensity)
* nearFocus
* (0.90 + uCoreFlash * 0.58);
col += bioCol;
float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.72));
col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.98));
gl_FragColor = vec4(max(vec3(0.0), col), 1.0);
}`})),Y=new Q.Mesh(U,V);Y.position.set(0,0,-28),zQ.add(Y);let D=4200,K=DQ(6143),J=H(new Q.BufferGeometry),S=new Float32Array(D*3),_=new Float32Array(D*4);for(let x=0;x<D;x++)S[x*3]=(K()-0.5)*165,S[x*3+1]=0.2+K()*3.8,S[x*3+2]=-6-K()*88,_[x*4]=K(),_[x*4+1]=0.4+K(),_[x*4+2]=0.7+K()*1.4,_[x*4+3]=K();J.setAttribute("position",new Q.BufferAttribute(S,3)),J.setAttribute("aAttr",new Q.BufferAttribute(_,4));let G=H(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uPixelRatio:{value:1},uHigh:{value:0.25},uBioGain:{value:1}},vertexShader:`attribute vec4 aAttr;
uniform float uTime;
uniform float uPixelRatio;
uniform float uHigh;
varying float vAlpha;
varying float vBio;
void main() {
float life = fract(aAttr.x + uTime * 0.085 * aAttr.y);
vec3 p = position;
p.x += (life - 0.5) * (10.0 + uHigh * 6.0);
p.y += sin(life * 3.14159) * (1.4 + uHigh * 1.2);
vAlpha = sin(life * 3.14159) * (0.22 + uHigh * 0.34);
vBio = step(0.68, aAttr.w);
vec4 mv = modelViewMatrix * vec4(p, 1.0);
gl_Position = projectionMatrix * mv;
gl_PointSize = clamp(aAttr.z * 2.1 * uPixelRatio * (22.0 / max(8.0, -mv.z)), 1.0, 4.8);
}`,fragmentShader:`precision highp float;
uniform float uBioGain;
varying float vAlpha;
varying float vBio;
void main() {
vec2 c = gl_PointCoord - 0.5;
float r2 = dot(c, c);
if (r2 > 0.25) discard;
float s = exp(-r2 * 13.0);
vec3 col = mix(vec3(0.55, 0.72, 0.88), vec3(0.18, 1.45, 2.35) * uBioGain, vBio);
float a = s * vAlpha;
gl_FragColor = vec4(col * a, a);
}`})),F=new Q.Points(J,G);zQ.add(F);let v=new Q.Vector3(0,1.2,-38),M={x:0.5,y:0.5,visibility:0},p=0.42,w=0.34,f=0.28,l=1;return{scaleTier:V0.TIER_1_COSMIC,vFovDeg:40,initialTime:5,exposure:1.02,chromatic:0.0011,vignette:0.26,grain:0.014,bloom:{threshold:1.34,strength:0.4,radius:0.34},cameraConfig:{baseDist:28,heroHalfWidth:16,margin:1.08,minFactor:0.9,maxFactor:1.25},warmup(x,d=72,g=null,c={}){if(!x)return;W.syncBudget(x,{aspect:1.6,qualityTier:c.qualityTier??(o.qualityTier??0),isSoftwareGl:c.isSoftwareGl??Boolean(o.isSoftwareGl)});let h=g?.bass??0.55,JQ=g?.mid??0.42,n=g?.high??0.35;W.warmup(x,d,(X,Z,z,L)=>{j(X,L+1,h,JQ,n,1)},0.016666666666666666),$.uScalar.value=W.scalarTexture,$.uNormal.value=W.normalTexture},update({ballistics:x,camera:d,adaptiveDist:g,yaw:c,pitch:h,pixelRatio:JQ,stageRig:n=0,ballisticsMode:X="precision",pointer:Z=null}){let z=x;if(p=z.bass,w=z.mid,f=z.high,l=eQ(X),n===1)b.uniforms.uSunIntensity.value=1.32,b.uniforms.uHorizonColor.value.setHex(2571864),b.uniforms.uAlpenglowColor.value.setHex(10404072),$.uSkyHorizon.value.setHex(2967656),$.uMoonTint.value.setHex(13953279),$.uFogColor.value.setHex(727081);else if(n===2)b.uniforms.uSunIntensity.value=1.15,b.uniforms.uHorizonColor.value.setHex(2761788),b.uniforms.uAlpenglowColor.value.setHex(13134434),$.uSkyHorizon.value.setHex(3156292),$.uMoonTint.value.setHex(9364223),$.uFogColor.value.setHex(790560);else if(n===3)b.uniforms.uSunIntensity.value=0.28,b.uniforms.uHorizonColor.value.setHex(462102),b.uniforms.uAlpenglowColor.value.setHex(1320506),$.uSkyHorizon.value.setHex(660516),$.uMoonTint.value.setHex(4945054),$.uFogColor.value.setHex(198414);else b.uniforms.uSunIntensity.value=0.62,b.uniforms.uHorizonColor.value.setHex(1055788),b.uniforms.uAlpenglowColor.value.setHex(4941962),$.uSkyHorizon.value.setHex(1452610),$.uMoonTint.value.setHex(9155810),$.uFogColor.value.setHex(331034);if(j(W,z.simTime,z.bass,z.mid,z.high,l),Z&&Z.active>0.01){let B=24*l;W.setPointerWake({x:Z.u,y:Z.v,dx:Z.du*B,dy:Z.dv*B,radius:0.052,active:Math.min(1,Z.active),dyeR:1.15,dyeG:1.65,dyeB:0,dyeA:0.9})}W.setDynamicParams({vorticityStrength:14.5+z.mid*5*l}),b.uniforms.uTime.value=z.time,b.uniforms.uAudioGlow.value=z.incandescence*0.45,I.uniforms.uTime.value=z.slowTime,I.uniforms.uAudioEnergy.value=z.incandescence*0.55,$.uTime.value=z.simTime,$.uSlowTime.value=z.slowTime,$.uSwellAmp.value=0.88+z.subBass*0.34,$.uBioGain.value=(n===3?1.24:1)*(0.76+z.incandescence*0.68+z.bass*0.35),$.uFoamGain.value=0.85+z.high*0.32,$.uHigh.value=z.high,$.uCoreFlash.value=z.coreFlash,G.uniforms.uTime.value=z.simTime,G.uniforms.uPixelRatio.value=JQ,G.uniforms.uHigh.value=z.high,G.uniforms.uBioGain.value=$.uBioGain.value;let L=Math.sin(z.slowTime*0.11)*0.16+c*0.42,q=6.2+Math.sin(z.slowTime*0.38)*0.55+h*3.8,A=Math.min(34,g*0.72);return d.position.set(Math.sin(L)*A*0.55+z.tremorX*8,Math.max(3.2,q+z.tremorY*6),12+Math.cos(L)*(A*0.45)),d.lookAt(v.x+c*6,v.y+h*3,v.z),b.projectGodRayOrigin(d,M),{godRayX:M.x,godRayY:M.y,godRayStrength:M.visibility*(n===3?0.04:0.16),godRayColor:9352412,godRayDecay:0.88}},preRender(x,d,{qualityTier:g=0,isSoftwareGl:c=!1,dt:h=0.016666666666666666,time:JQ=0}={}){if(W.syncBudget(x,{aspect:1.6,qualityTier:g,isSoftwareGl:c}))W.warmup(x,c?54:68,(X,Z,z,L)=>{j(X,L+1,Math.max(0.45,p),Math.max(0.35,w),Math.max(0.3,f),l)},0.016666666666666666);W.step(x,h,JQ),$.uScalar.value=W.scalarTexture,$.uNormal.value=W.normalTexture},getFluidTelemetry(){return W.getTelemetry()},dispose(){u.forEach((x)=>x.dispose?.())}}}function wQ(zQ,pQ,o={}){return gQ(zQ,pQ,o)}return{buildAbyssalInkGoldScene:Y0,buildPelagicSwellScene:rQ,buildSupercellMesocycloneScene:wQ}}();if(!NQ["cinema-metro-monorail.js"])NQ["cinema-metro-monorail.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{createPlanarReflection:cQ,REFLECTION_EXCLUDE_LAYER:LQ}=NQ["planar-reflection.js"],{createVolumetricStrataLayer:_Q}=NQ["volumetric-strata.js"],gQ=Object.freeze({vFovDeg:42,physicalScaleTier:2,trackOffset:2.48,beamWidth:0.92,beamHeight:1.56,inboundCarCount:5,outboundCarCount:4,carLength:9,carSpacing:9.68,inboundCruiseSpeed:11.2,outboundCruiseSpeed:11.6,cycleLength:184,initialTime:0,inboundStartS:-16.8,outboundStartS:-23.5,stationStartS:-20,stationEndS:-66,viaductLedSegments:48,canopyLedSegments:32,hasFeedbackBuffer:!1,usesMotionTrailSmear:!1});function DQ(X,Z,z){if(!Number.isFinite(X))return Z;return X<Z?Z:X>z?z:X}function eQ(X){let Z=X>>>0;return function z(){Z|=0,Z=Z+1831565813|0;let L=Math.imul(Z^Z>>>15,1|Z);return L=L+Math.imul(L^L>>>7,61|L)^L,((L^L>>>14)>>>0)/4294967296}}function Y0(X=0){let Z=Number.isFinite(X)?X:0,z=0.0142,L=5.4*Math.sin(Z*0.0142)+0.00048*Z*Z,q=0.07668000000000001*Math.cos(Z*0.0142)+0.00096*Z,A=1/Math.hypot(q,1),B=q*A,R=A,k=R,T=-B,y=Math.atan2(B,R);return{x:L,y:0,z:Z,tx:B,tz:R,nx:k,nz:T,yaw:y}}function rQ(X=0,Z=0,z=0){let L=Y0(X);return{x:L.x+L.nx*Z,y:z,z:L.z+L.nz*Z,tx:L.tx,tz:L.tz,nx:L.nx,nz:L.nz,yaw:L.yaw}}function wQ(X=0,Z=0,z=1){let L=Number.isFinite(X)?X:0,q=Math.max(0,Math.floor(Number(Z)||0)),A=z>=0?1:-1,B=gQ.cycleLength,R,k,T;if(A>0){k=gQ.inboundCruiseSpeed;let C=(gQ.inboundStartS+L*k+136)%B;R=(C<0?C+B:C)-136,T=-gQ.trackOffset}else{k=gQ.outboundCruiseSpeed;let C=(gQ.outboundStartS-L*k+162)%B;R=(C<0?C+B:C)-162,T=gQ.trackOffset}let y=R-q*gQ.carSpacing,E=rQ(y,T,0);return{s:y,leadS:R,x:E.x,y:E.y,z:E.z,yaw:E.yaw,tx:E.tx,tz:E.tz,nx:E.nx,nz:E.nz,speed:k,trackOffset:T}}function zQ(X={},Z=0){let z=Number(Z)||0,L=z===1?1.16:z===2?1.24:z===3?0.65:1,q=DQ(X.subBass??X.bass??0,0,1.5),A=DQ(X.bass??q,0,1.5),B=DQ(X.mid??0,0,1.5),R=DQ(X.high??0,0,1.5),k=DQ(X.energy??A*0.55+B*0.3+R*0.15,0,1.5),T=DQ(X.incandescence??0.18+q*0.5+k*0.32,0,1.5),y=DQ(X.spectralFlux??0,0,1.5),E=DQ(X.idleBlend??(k<0.025?1:0),0,1),C=DQ(1-E*0.94,0.06,1),s=DQ((q*0.64+A*0.36)*C*L,0,1.45),qQ=DQ((B*0.72+k*0.28)*C*L,0,1.4),QQ=DQ((R*0.75+y*0.45)*C*L,0,1.45),O=DQ((q*0.62+Math.max(0,T-0.18)*0.44)*C*L,0,1.35),m=DQ((q*0.5+k*0.38)*C*L,0,1.25),i=DQ(Math.max(0,y-0.1)*1.55*C*L,0,1.35);return{bassPulse:s,midCascade:qQ,highSparkle:QQ,mistGlow:O,headlampBoost:m,sparkFlash:i,activeWeight:C,rigMul:L,idleBlend:E}}function pQ({viaductBuf:X,canopyBuf:Z,audioData:z=null,ballistics:L={},dt:q=0.016666666666666666,simTime:A=0}){let B=DQ(q,0.001,0.05),R=1-Math.exp(-B*16),k=1-Math.exp(-B*5.4),T=z?.specSmooth,y=z?.freqMain,E=T&&T.length>=16?T.length:y&&y.length>=16?y.length:0,C=(a)=>T?T[a]||0:(y[a]||0)/255,s=DQ(L.energy??0,0,1.5),qQ=DQ(L.subBass??L.bass??0,0,1.5),QQ=DQ(L.bass??qQ,0,1.5),O=DQ(L.mid??0,0,1.5),m=DQ(L.high??0,0,1.5),i=DQ(L.idleBlend??(s<0.025?1:0),0,1),e=1-i*0.92,XQ=0;for(let a=0;a<X.length;a++){let ZQ=a/Math.max(1,X.length-1),IQ=0;if(E>8){let Z0=Math.floor(Math.pow(ZQ,1.35)*(E*0.28));IQ=C(Math.min(E-1,Z0))}let SQ=0.58+0.42*Math.sin(A*3.2-a*0.46),MQ=DQ((IQ*0.52+(qQ*0.58+QQ*0.42)*0.72)*(0.64+0.36*SQ),0,1),uQ=0.11+0.035*Math.sin(A*1.15-a*0.35),dQ=DQ(uQ*(0.16+0.84*i)+MQ*e,0.07,1),yQ=Number.isFinite(X[a])?X[a]:uQ,oQ=yQ+(dQ-yQ)*(dQ>yQ?R:k);X[a]=oQ,XQ+=oQ}let $Q=0;for(let a=0;a<Z.length;a++){let ZQ=a/Math.max(1,Z.length-1),IQ=0;if(E>8){let Z0=Math.floor((0.16+Math.pow(ZQ,1.25)*0.56)*(E-1));IQ=C(Math.min(E-1,Z0))}let SQ=0.54+0.46*Math.sin(A*3.8-a*0.52),MQ=DQ((IQ*0.55+(O*0.62+m*0.38)*0.7)*(0.62+0.38*SQ),0,1),uQ=0.12+0.04*Math.cos(A*1.25-a*0.4),dQ=DQ(uQ*(0.16+0.84*i)+MQ*e,0.08,1),yQ=Number.isFinite(Z[a])?Z[a]:uQ,oQ=yQ+(dQ-yQ)*(dQ>yQ?R:k);Z[a]=oQ,$Q+=oQ}return{viaductMean:X.length?XQ/X.length:0,canopyMean:Z.length?$Q/Z.length:0}}function o(X=0,Z=0,z=0,L=1.7777777777777777){let q=DQ(Number(X)||0,-0.85,0.85),A=DQ(Number(Z)||0,-0.45,0.45),B=Number.isFinite(z)?z:0,R=DQ(Number(L)||1.7777777777777777,0.8,4.2),k=DQ((1.6-R)/0.35,0,1),T=DQ((R-1.78)/1.78,0,1),y=Math.sin(B*0.16)*0.32,E=Math.cos(B*0.12)*0.15,C=DQ(5.75+k*0.45-T*0.48+y+q*4.2,-2.5,11.5),s=DQ(4.1+k*0.22-T*0.22+E+A*2.2,1.9,8.6),qQ=DQ(16+k*1.65-T*1.25,11.5,19.2),QQ=-0.85+k*0.25+q*2.5,O=1.24+A*1.35,m=-33;return{camX:C,camY:s,camZ:qQ,targetX:QQ,targetY:O,targetZ:-33}}function u(X,Z,z,{srgb:L=!0,maxAniso:q=8,repeat:A=!1,repeatX:B=1,repeatY:R=1}={}){let k=document.createElement("canvas");k.width=X,k.height=Z;let T=k.getContext("2d");z(T,X,Z);let y=new Q.CanvasTexture(k);if(y.colorSpace=L?Q.SRGBColorSpace:Q.NoColorSpace,y.anisotropy=Math.max(1,q),A||B!==1||R!==1)y.wrapS=Q.RepeatWrapping,y.wrapT=Q.RepeatWrapping,y.repeat.set(B,R);else y.wrapS=Q.ClampToEdgeWrapping,y.wrapT=Q.ClampToEdgeWrapping;return y.needsUpdate=!0,y}function H(X=8){let Z=eQ(30917),z=u(512,512,(A,B,R)=>{A.fillStyle="#434c59",A.fillRect(0,0,B,R);for(let k=0;k<4600;k++){let T=Z()*B,y=Z()*R,E=1+Z()*3.2,C=50+Math.floor(Z()*38);A.fillStyle=`rgba(${C}, ${C+5}, ${C+12}, 0.20)`,A.fillRect(T,y,E,E)}for(let k=0;k<72;k++){let T=Z()*B,y=2+Z()*12,E=A.createLinearGradient(0,0,0,R);E.addColorStop(0,"rgba(20, 25, 34, 0.30)"),E.addColorStop(0.5,"rgba(28, 35, 46, 0.14)"),E.addColorStop(1,"rgba(18, 22, 30, 0.26)"),A.fillStyle=E,A.fillRect(T,0,y,R)}A.strokeStyle="rgba(18, 22, 30, 0.68)",A.lineWidth=2;for(let k=0;k<R;k+=128)A.beginPath(),A.moveTo(0,k+1),A.lineTo(B,k+1),A.stroke();for(let k=0;k<B;k+=128)A.beginPath(),A.moveTo(k+1,0),A.lineTo(k+1,R),A.stroke();A.fillStyle="rgba(15, 19, 27, 0.72)";for(let k=32;k<R;k+=64)for(let T=32;T<B;T+=64)A.beginPath(),A.arc(T,k,2.8,0,Math.PI*2),A.fill()},{srgb:!0,maxAniso:X,repeat:!0}),L=eQ(88413),q=u(256,256,(A,B,R)=>{A.fillStyle="#c2c2c2",A.fillRect(0,0,B,R);for(let k=0;k<48;k++){let T=L()*B,y=L()*R,E=18+L()*44,C=12+L()*34,s=A.createRadialGradient(T,y,2,T,y,Math.max(E,C));s.addColorStop(0,"rgba(48, 48, 48, 0.88)"),s.addColorStop(0.65,"rgba(92, 92, 92, 0.45)"),s.addColorStop(1,"rgba(194, 194, 194, 0)"),A.fillStyle=s,A.beginPath(),A.ellipse(T,y,E,C,0,0,Math.PI*2),A.fill()}},{srgb:!1,maxAniso:X,repeat:!0});return{map:z,roughnessMap:q}}function UQ(X=8){let Z=eQ(74191),z=document.createElement("canvas");z.width=512,z.height=1024;let L=z.getContext("2d"),q=document.createElement("canvas");q.width=512,q.height=1024;let A=q.getContext("2d");L.fillStyle="#131b2b",L.fillRect(0,0,512,1024),A.fillStyle="#000000",A.fillRect(0,0,512,1024);let B=12,R=44,k=512/B,T=1024/R;for(let C=0;C<R;C++){let s=C%12===5,qQ=s?0.02:0.08+Z()*0.28,QQ=Z();L.fillStyle="#090e18",L.fillRect(0,C*T,512,6);let O=!1,m="#000000";for(let i=0;i<B;i++){let e=i*k+4,XQ=C*T+6,$Q=k-8,a=T-10;if(L.fillStyle="#1a2538",L.fillRect(e,XQ,$Q,a),i%3===0||Z()<0.45){O=!s&&Z()<qQ;let ZQ=Z()<0.4+QQ*0.42,IQ=0.38+Z()*0.62;if(ZQ){let SQ=Math.round(255*IQ),MQ=Math.round((190+Z()*42)*IQ),uQ=Math.round((115+Z()*48)*IQ);m=`rgb(${SQ},${MQ},${uQ})`}else{let SQ=Math.round((136+Z()*48)*IQ),MQ=Math.round((204+Z()*38)*IQ),uQ=Math.round(255*IQ);m=`rgb(${SQ},${MQ},${uQ})`}}if(O)L.fillStyle=m,L.fillRect(e+1,XQ+1,$Q-2,a-2),A.fillStyle=m,A.fillRect(e+1,XQ+1,$Q-2,a-2),A.fillStyle="rgba(0,0,0,0.34)",A.fillRect(e+1,XQ+1,$Q-2,Math.max(2,a*0.25))}}L.fillStyle="#0a0f19";for(let C=0;C<=B;C++)L.fillRect(C*k-1.5,0,3,1024);let y=new Q.CanvasTexture(z);y.colorSpace=Q.SRGBColorSpace,y.wrapS=Q.RepeatWrapping,y.wrapT=Q.RepeatWrapping,y.anisotropy=Math.max(1,X),y.needsUpdate=!0;let E=new Q.CanvasTexture(q);return E.colorSpace=Q.SRGBColorSpace,E.wrapS=Q.RepeatWrapping,E.wrapT=Q.RepeatWrapping,E.anisotropy=Math.max(1,X),E.needsUpdate=!0,{map:y,emissiveMap:E}}function PQ(X=8){return u(1024,256,(Z,z,L)=>{Z.fillStyle="#060b15",Z.fillRect(0,0,z,L),Z.strokeStyle="#28527a",Z.lineWidth=4,Z.strokeRect(10,10,z-20,L-20),Z.fillStyle="#18a8f0",Z.fillRect(28,30,88,86),Z.fillStyle="#05101d",Z.font='bold 52px "Inter", system-ui, sans-serif',Z.textAlign="center",Z.textBaseline="middle",Z.fillText("M4",72,74),Z.textAlign="left",Z.fillStyle="#eaf5ff",Z.font='700 38px "Inter", system-ui, sans-serif',Z.fillText("BAYSIDE EXPRESS  ·  HANEDA / SHIBAURA",138,58),Z.fillStyle="#6ec8ff",Z.font='600 23px "JetBrains Mono", ui-monospace, monospace',Z.fillText("TRACK 1  APPROACHING  ·  5-CAR MONORAIL  ·  ON TIME",138,102),Z.fillStyle="#1b3552",Z.fillRect(28,134,z-56,3),Z.fillStyle="#ffbe55",Z.font='700 26px "JetBrains Mono", ui-monospace, monospace',Z.fillText("01  EXPRESS  ODAIBA-BAY    00:14",34,174),Z.fillStyle="#7ce2b8",Z.font='600 24px "JetBrains Mono", ui-monospace, monospace',Z.fillText("02  LOCAL    TENNOZU ISLE  03:40",34,218)},{srgb:!0,maxAniso:X})}function P(X=8){return u(256,64,(Z,z,L)=>{Z.fillStyle="#050910",Z.fillRect(0,0,z,L),Z.fillStyle="#ff9e2c",Z.fillRect(8,10,62,44),Z.fillStyle="#090b10",Z.font='bold 28px "Inter", system-ui, sans-serif',Z.textAlign="center",Z.textBaseline="middle",Z.fillText("EXP",39,33),Z.fillStyle="#ffe4a8",Z.textAlign="left",Z.font='700 24px "JetBrains Mono", ui-monospace, monospace',Z.fillText("BAYSIDE 04",82,33)},{srgb:!0,maxAniso:X})}function b(X){let Z=new Q.PMREMGenerator(X);Z.compileEquirectangularShader();let z=new Q.Scene;z.background=new Q.Color(396056);let L=new Q.PlaneGeometry(1,1),q=(B,R,k,T)=>{let y=new Q.MeshBasicMaterial({color:new Q.Color(B).multiplyScalar(R),side:Q.DoubleSide}),E=new Q.Mesh(L,y);E.position.set(k[0],k[1],k[2]),E.scale.set(T[0],T[1],1),E.lookAt(0,0,0),z.add(E)};q(4091060,1.15,[0,14,-4],[26,20]),q(16760436,1.4,[14,3,-6],[14,8]),q(4241663,1.15,[-14,2,-6],[14,8]),q(16748104,0.85,[0,-2,-16],[20,8]),q(9749232,1.05,[4,7,15],[14,10]);let A=Z.fromScene(z,0.04);return z.traverse((B)=>{if(B.isMesh)B.material.dispose()}),L.dispose(),Z.dispose(),A}function I(X,Z,z,L,q=120,A=0.25,B=0.25){let R=X.length,k=[],T=[],y=[],E=[0];for(let s=1;s<R;s++){let qQ=X[s][0]-X[s-1][0],QQ=X[s][1]-X[s-1][1];E.push(E[s-1]+Math.hypot(qQ,QQ))}for(let s=0;s<=q;s++){let qQ=s/q,QQ=z+(L-z)*qQ,O=rQ(QQ,Z,0),m=(QQ-z)*A;for(let i=0;i<R;i++){let e=X[i][0],XQ=X[i][1];k.push(O.x+O.nx*e,XQ,O.z+O.nz*e),T.push(m,E[i]*B)}}for(let s=0;s<q;s++)for(let qQ=0;qQ<R-1;qQ++){let QQ=s*R+qQ,O=(s+1)*R+qQ,m=(s+1)*R+(qQ+1),i=s*R+(qQ+1);y.push(QQ,m,O,QQ,i,m)}let C=new Q.BufferGeometry;return C.setAttribute("position",new Q.Float32BufferAttribute(k,3)),C.setAttribute("uv",new Q.Float32BufferAttribute(T,2)),C.setIndex(y),C.computeVertexNormals(),C}function W(X){let Z=0,z=0;for(let y of X)Z+=y.attributes.position.count,z+=y.index?y.index.count:y.attributes.position.count;let L=new Float32Array(Z*3),q=new Float32Array(Z*3),A=new Float32Array(Z*2),B=new Uint32Array(z),R=0,k=0;for(let y of X){let E=y.attributes.position.array,C=y.attributes.normal.array,s=y.attributes.uv?y.attributes.uv.array:null;if(L.set(E,R*3),q.set(C,R*3),s)A.set(s,R*2);let qQ=y.attributes.position.count;if(y.index){let QQ=y.index.array;for(let O=0;O<QQ.length;O++)B[k+O]=QQ[O]+R;k+=QQ.length}else{for(let QQ=0;QQ<qQ;QQ++)B[k+QQ]=QQ+R;k+=qQ}R+=qQ}let T=new Q.BufferGeometry;return T.setAttribute("position",new Q.BufferAttribute(L,3)),T.setAttribute("normal",new Q.BufferAttribute(q,3)),T.setAttribute("uv",new Q.BufferAttribute(A,2)),T.setIndex(new Q.BufferAttribute(B,1)),T}function j(X,Z,z,L=0.025){let q=new Q.Shape,A=Math.max(0.01,X*0.5-L),B=Math.max(0.01,Z*0.5-L);q.moveTo(-A,-B),q.lineTo(A,-B),q.lineTo(A,B),q.lineTo(-A,B),q.closePath();let R=Math.max(0.02,z-L*2),k=new Q.ExtrudeGeometry(q,{depth:R,bevelEnabled:!0,bevelThickness:L,bevelSize:L,bevelSegments:1});return k.translate(0,0,-R*0.5),k.computeVertexNormals(),k}function U(){let X=new Q.Shape;X.moveTo(-1.12,-2.38),X.lineTo(1.12,-2.38),X.lineTo(1.62,-1.52),X.lineTo(3.75,-0.76),X.lineTo(3.92,-0.54),X.lineTo(3.92,0),X.lineTo(3.05,0),X.lineTo(2.96,-0.08),X.lineTo(2,-0.08),X.lineTo(1.92,0),X.lineTo(-1.92,0),X.lineTo(-2,-0.08),X.lineTo(-2.96,-0.08),X.lineTo(-3.05,0),X.lineTo(-3.92,0),X.lineTo(-3.92,-0.54),X.lineTo(-3.75,-0.76),X.lineTo(-1.62,-1.52),X.closePath();let Z=new Q.ExtrudeGeometry(X,{depth:1.56,bevelEnabled:!0,bevelThickness:0.09,bevelSize:0.07,bevelSegments:2});return Z.translate(0,0,-0.78),Z.computeVertexNormals(),Z}function $(){let X=new Q.Shape,Z=1.12,z=0.92,L=0.24;X.moveTo(-0.8800000000000001,-0.92),X.lineTo(-0.32,-0.92),X.lineTo(-0.26,-0.81),X.lineTo(0.26,-0.81),X.lineTo(0.32,-0.92),X.lineTo(0.8800000000000001,-0.92),X.lineTo(1.12,-0.68),X.lineTo(1.12,-0.24),X.lineTo(1,-0.18),X.lineTo(1,0.18),X.lineTo(1.12,0.24),X.lineTo(1.12,0.68),X.lineTo(0.8800000000000001,0.92),X.lineTo(0.32,0.92),X.lineTo(0.26,0.81),X.lineTo(-0.26,0.81),X.lineTo(-0.32,0.92),X.lineTo(-0.8800000000000001,0.92),X.lineTo(-1.12,0.68),X.lineTo(-1.12,0.24),X.lineTo(-1,0.18),X.lineTo(-1,-0.18),X.lineTo(-1.12,-0.24),X.lineTo(-1.12,-0.68),X.closePath();let q=new Q.ExtrudeGeometry(X,{depth:22,bevelEnabled:!0,bevelThickness:0.06,bevelSize:0.05,bevelSegments:1});return q.rotateX(Math.PI*0.5),q.computeVertexNormals(),q}function V(){let X=gQ.beamWidth*0.5+0.045,Z=gQ.beamHeight+0.03,z=[],L=j(0.08,Z,0.22,0.015);L.translate(-X,-Z*0.5,0);let q=j(0.08,Z,0.22,0.015);q.translate(X,-Z*0.5,0);let A=j(X*2+0.06,0.07,0.22,0.015);A.translate(0,0.015,0);let B=j(1.06,0.12,1.32,0.025);B.translate(0,-Z-0.04,0);let R=j(1.24,0.14,1.52,0.03);R.translate(0,-Z-0.15,0),z.push(L,q,A,B,R);let k=W(z);return z.forEach((T)=>T.dispose()),k}function Y(){let X=[],Z=j(0.05,0.56,0.18,0.012),z=j(0.11,0.11,0.14,0.02);z.translate(0.04,0.17,0);let L=j(0.11,0.11,0.14,0.02);L.translate(0.04,-0.17,0),X.push(Z,z,L);let q=W(X);return X.forEach((A)=>A.dispose()),q}function D(){let X=[],Z=j(0.32,7.1,0.09,0.018);Z.translate(0,2.55,0.15);let z=j(0.32,7.1,0.09,0.018);z.translate(0,2.55,-0.15);let L=j(0.12,7,0.26,0.014);L.translate(0,2.55,0);let q=j(0.56,0.28,0.58,0.03);q.translate(0,-0.92,0),X.push(Z,z,L,q);let A=W(X);return X.forEach((B)=>B.dispose()),A}function K(){let z=[];for(let k of[-0.16,0.16]){let T=j(9.3,0.11,0.11,0.02);T.translate(0,0.34,k);let y=j(9.3,0.11,0.11,0.02);y.translate(0,-0.34,k),z.push(T,y)}let L=10,q=8.8/L,A=Math.hypot(q,0.68),B=Math.atan2(0.68,q);for(let k=0;k<=L;k++){let T=-4.4+k*q,y=j(0.09,0.09,0.34,0.015);y.translate(T,0.34,0);let E=j(0.09,0.09,0.34,0.015);if(E.translate(T,-0.34,0),z.push(y,E),k<L){let C=T+q*0.5,s=k%2===0?1:-1;for(let qQ of[-0.16,0.16]){let QQ=j(A,0.075,0.075,0.012);QQ.rotateZ(s*B),QQ.translate(C,0,qQ),z.push(QQ)}}}let R=W(z);return z.forEach((k)=>k.dispose()),R}function J(){let X=[],Z=j(0.42,0.96,0.28,0.03),z=j(0.32,0.06,0.28,0.012);z.translate(0,0.3,0.18);let L=j(0.32,0.06,0.24,0.012);L.translate(0,-0.1,0.16),X.push(Z,z,L);let q=W(X);return X.forEach((A)=>A.dispose()),q}function S(){let X=new Q.Shape;X.moveTo(7.85,0.24),X.lineTo(8.52,0.24),X.lineTo(8.78,4.92),X.lineTo(9.45,5.2),X.lineTo(9.45,5.42),X.lineTo(8.35,5.48),X.lineTo(4.6,5.88),X.lineTo(1.42,6.14),X.lineTo(1.42,5.88),X.lineTo(4.65,5.56),X.lineTo(7.72,5.05),X.lineTo(7.92,4.48),X.closePath();let Z=new Q.ExtrudeGeometry(X,{depth:0.32,bevelEnabled:!0,bevelThickness:0.035,bevelSize:0.03,bevelSegments:2});return Z.translate(0,0,-0.16),Z.computeVertexNormals(),Z}function _(){let X=[],Z=j(0.14,1.28,0.22,0.02);Z.translate(0,0,-1.48);let z=j(0.14,1.28,0.22,0.02);z.translate(0,0,1.48);let L=j(0.16,0.14,3.16,0.025);L.translate(0,0.58,0);let q=j(0.14,0.18,3.16,0.02);q.translate(0,-0.54,0),X.push(Z,z,L,q);let A=W(X);return X.forEach((B)=>B.dispose()),A}function G(X=9){let Z=new Q.Shape;Z.moveTo(-1.26,0.24),Z.lineTo(1.26,0.24),Z.lineTo(1.34,0.86),Z.lineTo(1.3,2.2),Z.lineTo(1.06,2.68),Z.lineTo(0.62,2.84),Z.lineTo(-0.62,2.84),Z.lineTo(-1.06,2.68),Z.lineTo(-1.3,2.2),Z.lineTo(-1.34,0.86),Z.closePath();let z=new Q.ExtrudeGeometry(Z,{depth:X,bevelEnabled:!0,bevelThickness:0.05,bevelSize:0.035,bevelSegments:2});return z.translate(0,0,-X*0.5),z.computeVertexNormals(),z}function F(X=8.92){let Z=new Q.Shape;Z.moveTo(-1.32,0.28),Z.lineTo(1.32,0.28),Z.lineTo(1.28,-0.78),Z.lineTo(1.12,-0.96),Z.lineTo(0.55,-0.96),Z.lineTo(0.5,0.04),Z.lineTo(-0.5,0.04),Z.lineTo(-0.55,-0.96),Z.lineTo(-1.12,-0.96),Z.lineTo(-1.28,-0.78),Z.closePath();let z=new Q.ExtrudeGeometry(Z,{depth:X,bevelEnabled:!0,bevelThickness:0.03,bevelSize:0.025,bevelSegments:1});return z.translate(0,0,-X*0.5),z.computeVertexNormals(),z}function v(){let X=new Q.Shape;X.moveTo(-0.72,0),X.lineTo(0.72,0),X.lineTo(0.58,0.26),X.lineTo(-0.58,0.26),X.closePath();let Z=new Q.ExtrudeGeometry(X,{depth:2.32,bevelEnabled:!0,bevelThickness:0.04,bevelSize:0.04,bevelSegments:2});return Z.translate(0,0,-1.16),Z.computeVertexNormals(),Z}function M(){let X=[];for(let z=0;z<4;z++){let L=z%2*0.09,q=new Q.Shape,A=1.16+L*0.5;q.moveTo(-A+0.06,0.3),q.lineTo(A-0.06,0.3),q.lineTo(A,0.86),q.lineTo(A-0.04,2.16),q.lineTo(A*0.78,2.66+L*0.3),q.lineTo(-A*0.78,2.66+L*0.3),q.lineTo(-A+0.04,2.16),q.lineTo(-A,0.86),q.closePath();let B=new Q.ExtrudeGeometry(q,{depth:0.14,bevelEnabled:!0,bevelThickness:0.02,bevelSize:0.02,bevelSegments:1});B.translate(0,0,-0.32+z*0.18),B.computeVertexNormals(),X.push(B)}let Z=W(X);return X.forEach((z)=>z.dispose()),Z}function p(){let X=new Q.Shape;X.moveTo(0,0.24),X.lineTo(2.96,0.28),X.lineTo(3.36,0.64),X.lineTo(3.22,1.04),X.lineTo(1.92,2.32),X.lineTo(0.94,2.74),X.lineTo(0,2.84),X.closePath();let Z=new Q.ExtrudeGeometry(X,{depth:2.52,bevelEnabled:!0,bevelThickness:0.07,bevelSize:0.05,bevelSegments:3});Z.translate(0,0,-1.26),Z.rotateY(-Math.PI*0.5);let z=Z.attributes.position;for(let L=0;L<z.count;L++){let q=z.getX(L),A=z.getY(L),B=z.getZ(L),R=DQ(B/3.42,0,1),k=A>1.85?1-(A-1.85)*0.14:1,T=(1-0.3*R*R)*k;z.setX(L,q*T)}return Z.computeVertexNormals(),Z}function w(){let X=F(2.55),Z=X.attributes.position;for(let z=0;z<Z.count;z++){let L=Z.getX(z),q=Z.getY(z),A=Z.getZ(z),B=DQ((A+1.275)/2.55,0,1),R=Math.abs(L),k=R>0.65?0.65+(R-0.65)*(1-0.35*B):R,T=q<-0.2?q+B*0.24:q;Z.setXYZ(z,Math.sign(L)*k,T,A+1.25)}return X.computeVertexNormals(),X}function f(X=1.74,Z=1.32){let z=new Q.PlaneGeometry(X,Z,12,5),L=X*0.5,q=z.attributes.position;for(let A=0;A<q.count;A++){let B=q.getX(A),R=q.getY(A),k=B/L,T=-k*k*0.13,y=1-Math.max(0,R+Z*0.5)*0.13;q.setXYZ(A,B*y,R,T)}return z.rotateX(-0.793),z.computeVertexNormals(),z}function l(){let X=new Q.Shape,Z=0.5,z=0.085,L=0.025;X.moveTo(-0.415,-0.5),X.lineTo(0.415,-0.5),X.lineTo(0.44,-0.475),X.lineTo(0.475,-0.44),X.lineTo(0.5,-0.415),X.lineTo(0.5,0.415),X.lineTo(0.475,0.44),X.lineTo(0.44,0.475),X.lineTo(0.415,0.5),X.lineTo(-0.415,0.5),X.lineTo(-0.44,0.475),X.lineTo(-0.475,0.44),X.lineTo(-0.5,0.415),X.lineTo(-0.5,-0.415),X.lineTo(-0.475,-0.44),X.lineTo(-0.44,-0.475),X.closePath();let q=new Q.ExtrudeGeometry(X,{depth:1,bevelEnabled:!0,bevelThickness:0.008,bevelSize:0.008,bevelSegments:1});q.rotateX(-Math.PI*0.5),q.translate(0,-0.5,0),q.computeVertexNormals();let A=q.attributes.position,B=q.attributes.normal,R=new Float32Array(A.count*2);for(let k=0;k<A.count;k++){let T=A.getX(k),y=A.getY(k),E=A.getZ(k),C=Math.abs(B.getX(k)),s=Math.abs(B.getZ(k)),qQ=(C>s?E:T)+0.5,QQ=(y+0.5)*1.85;R[k*2]=qQ,R[k*2+1]=QQ}return q.setAttribute("uv",new Q.BufferAttribute(R,2)),q}function x(){let X=[],Z=j(1,0.55,1,0.04);Z.translate(0,-0.22,0);let z=j(0.66,0.45,0.66,0.035);z.translate(0,0.25,0);let L=j(0.08,0.65,0.08,0.015);L.translate(0,0.72,0),X.push(Z,z,L);let q=W(X);return X.forEach((A)=>A.dispose()),q}let d=`precision highp float;
uniform float uMistGlow;
uniform vec3 uTintColor;
uniform float uTintStrength;
varying vec3 vDir;
vec3 sanitizeRgb(vec3 c, vec3 fallback) {
bool badR = !(c.r == c.r) || abs(c.r) > 65000.0;
bool badG = !(c.g == c.g) || abs(c.g) > 65000.0;
bool badB = !(c.b == c.b) || abs(c.b) > 65000.0;
if (badR || badG || badB) return fallback;
return clamp(c, vec3(0.0), vec3(24.0));
}
void main() {
float h = clamp(vDir.y, -0.25, 1.0);
vec3 zenith = vec3(0.013, 0.021, 0.050);
vec3 midSky = vec3(0.034, 0.056, 0.116);
vec3 horizonBase = vec3(0.092, 0.124, 0.214);
vec3 urbanWarm = vec3(0.15, 0.088, 0.072) * (0.34 + uMistGlow * 0.46);
vec3 horizon = horizonBase + urbanWarm;
vec3 accentHint = mix(vec3(1.0), mix(vec3(1.0), uTintColor * 1.15, 0.28), uTintStrength);
horizon *= accentHint;
vec3 col = mix(horizon, midSky, smoothstep(-0.02, 0.22, h));
col = mix(col, zenith, smoothstep(0.20, 0.78, h));
float cloudBand = exp(-pow((h - 0.10) * 11.0, 2.0)) * (0.14 + uMistGlow * 0.18);
col += vec3(0.15, 0.22, 0.35) * cloudBand * accentHint;
gl_FragColor = vec4(sanitizeRgb(col, vec3(0.014, 0.022, 0.050)), 1.0);
}`,g=`precision highp float;
uniform float uCabinGlow;
uniform float uTime;
uniform vec3 uTintColor;
uniform float uTintStrength;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
vec3 sanitizeRgb(vec3 c) {
bool badR = !(c.r == c.r) || abs(c.r) > 65000.0;
bool badG = !(c.g == c.g) || abs(c.g) > 65000.0;
bool badB = !(c.b == c.b) || abs(c.b) > 65000.0;
if (badR || badG || badB) return vec3(0.05);
return clamp(c, vec3(0.0), vec3(16.0));
}
void main() {
vec3 N = normalize(vWorldNorm);
vec3 V = normalize(cameraPosition - vWorldPos);
float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
float paneIdx = floor(vUv.x * 5.0);
float px = fract(vUv.x * 5.0);
float py = vUv.y;
float pillarX = smoothstep(0.055, 0.095, px) * (1.0 - smoothstep(0.905, 0.945, px));
float frameY = smoothstep(0.08, 0.14, py) * (1.0 - smoothstep(0.86, 0.92, py));
float isDoorPane = step(0.5, paneIdx) * (1.0 - step(1.5, paneIdx)) + step(2.5, paneIdx) * (1.0 - step(3.5, paneIdx));
float doorSeam = 1.0 - isDoorPane * (1.0 - smoothstep(0.016, 0.036, abs(px - 0.50)));
float transomBar = 1.0 - (1.0 - isDoorPane) * (1.0 - smoothstep(0.012, 0.026, abs(py - 0.72))) * 0.65;
float glassMask = pillarX * frameY * doorSeam;
vec3 frameCol = vec3(0.026, 0.035, 0.054) + vec3(0.07, 0.11, 0.17) * pow(1.0 - ndv, 3.0);
vec3 tangentApprox = normalize(cross(vec3(0.0, 1.0, 0.0), N + vec3(0.0001, 0.0, 0.0)));
float viewParallaxX = dot(V, tangentApprox) * 0.24;
float viewParallaxY = V.y * 0.18;
vec2 iuv = vec2(px + viewParallaxX, py + viewParallaxY);
float ceilingStrip = smoothstep(0.70, 0.94, iuv.y);
float midWall = smoothstep(0.24, 0.74, iuv.y) * (1.0 - ceilingStrip * 0.42);
float seatSil = 1.0 - smoothstep(0.22, 0.37, iuv.y + 0.045 * sin(iuv.x * 16.0 + paneIdx * 2.3));
float grabPole = (1.0 - smoothstep(0.014, 0.032, abs(fract(iuv.x * 2.0 + 0.25) - 0.5))) * 0.62;
float bayVar = 0.90 + 0.10 * sin(paneIdx * 2.7 + 1.1);
vec3 ceilingCol = vec3(1.52, 1.34, 1.02);
vec3 wallCol = vec3(1.02, 0.74, 0.40);
vec3 seatCol = vec3(0.09, 0.08, 0.11);
vec3 interior = wallCol * (0.50 + 0.50 * midWall) + ceilingCol * ceilingStrip * 0.95;
interior = mix(interior, seatCol, seatSil * 0.78);
interior *= (1.0 - grabPole * 0.56) * transomBar;
interior *= bayVar * uCabinGlow;
float fresnel = pow(1.0 - ndv, 3.0);
vec3 glassRefl = mix(vec3(0.20, 0.38, 0.62), uTintColor * 0.50, uTintStrength * 0.45) * fresnel * 0.68;
vec3 col = mix(frameCol, interior + glassRefl, glassMask);
gl_FragColor = vec4(sanitizeRgb(col), 1.0);
}`,c=`precision highp float;
uniform float uIntensity;
uniform vec3 uColor;
varying vec2 vUv;
varying vec3 vNorm;
varying vec3 vView;
void main() {
float axialFade = smoothstep(0.0, 0.24, vUv.y) * smoothstep(0.0, 0.14, 1.0 - vUv.y) * pow(max(0.0001, vUv.y), 1.35);
float ndv = abs(dot(normalize(vNorm), normalize(vView)));
float softEdge = pow(clamp(ndv, 0.0, 1.0), 1.85);
float alpha = clamp(axialFade * softEdge * uIntensity, 0.0, 0.52);
vec3 col = clamp(uColor * alpha, vec3(0.0), vec3(12.0));
bool bad = !(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b);
if (bad || alpha < 0.002) discard;
gl_FragColor = vec4(col, alpha);
}`,h=`precision highp float;
uniform sampler2D uBoardTex;
uniform float uBands[32];
uniform float uActivity;
uniform float uShowSpectrum;
uniform vec3 uTintColor;
uniform float uTintStrength;
varying vec2 vUv;
float readBand(float u) {
float idx = clamp(u, 0.0, 1.0) * 31.0;
int i0 = int(floor(idx));
int i1 = i0 + 1;
if (i1 > 31) i1 = 31;
float f = fract(idx);
float v0 = 0.0;
float v1 = 0.0;
for (int i = 0; i < 32; i++) {
if (i == i0) v0 = uBands[i];
if (i == i1) v1 = uBands[i];
}
return mix(v0, v1, f);
}
void main() {
vec3 texCol = texture2D(uBoardTex, vUv).rgb;
vec3 accent = mix(vec3(0.24, 0.84, 1.0), mix(vec3(0.24, 0.84, 1.0), uTintColor * 1.15, 0.72), uTintStrength);
float inMeterX = smoothstep(0.68, 0.69, vUv.x) * (1.0 - smoothstep(0.95, 0.96, vUv.x));
float inMeterY = smoothstep(0.09, 0.11, vUv.y) * (1.0 - smoothstep(0.42, 0.44, vUv.y));
float inMeter = inMeterX * inMeterY * uShowSpectrum;
vec3 col = texCol * (1.12 + uActivity * 0.28);
if (inMeter > 0.01) {
float mx = clamp((vUv.x - 0.69) / 0.26, 0.0, 1.0);
float my = clamp((vUv.y - 0.11) / 0.31, 0.0, 1.0);
float amp = readBand(mx);
float cellX = fract(mx * 16.0);
float gapX = smoothstep(0.12, 0.22, cellX) * (1.0 - smoothstep(0.78, 0.88, cellX));
float cellY = fract(my * 6.0);
float gapY = smoothstep(0.14, 0.24, cellY) * (1.0 - smoothstep(0.76, 0.86, cellY));
float lit = (1.0 - smoothstep(amp - 0.04, amp + 0.04, my)) * gapX * gapY;
vec3 barCol = mix(accent, vec3(1.0, 0.76, 0.28), smoothstep(0.55, 0.95, my));
vec3 meterBg = vec3(0.02, 0.04, 0.08);
col = mix(col, meterBg + barCol * lit * (1.15 + uActivity * 0.45), inMeter);
}
col = clamp(col, vec3(0.0), vec3(16.0));
bool bad = !(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b);
gl_FragColor = vec4(bad ? vec3(0.0) : col, 1.0);
}`,JQ=`precision highp float;
uniform sampler2D tReflection;
uniform sampler2D tConcreteMap;
uniform sampler2D tRoughMap;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uMistGlow;
varying vec4 vReflectCoord;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
vec2 tileUv = vUv * vec2(2.2, 14.0);
vec3 stone = texture2D(tConcreteMap, tileUv).rgb * 0.48;
float rough = texture2D(tRoughMap, tileUv * 0.85).r;
float wetness = clamp(1.0 - rough, 0.14, 0.90);
vec3 V = normalize(cameraPosition - vWorldPos);
float fresnel = 0.10 + 0.74 * pow(1.0 - clamp(V.y, 0.0, 1.0), 3.4);
vec2 reflUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
vec2 distort = vec2(sin(vWorldPos.z * 3.8 + vWorldPos.x * 4.5), cos(vWorldPos.z * 2.9)) * (0.0025 * (1.0 - wetness * 0.45));
vec3 refl = texture2D(tReflection, clamp(reflUv + distort, 0.002, 0.998)).rgb;
vec3 warmAmbient = vec3(0.19, 0.14, 0.09) * (0.68 + uMistGlow * 0.26);
vec3 col = stone * (0.56 + warmAmbient * 2.2) + refl * fresnel * wetness * 1.15;
float dist = length(cameraPosition - vWorldPos);
float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
col = clamp(col, vec3(0.0), vec3(24.0));
bool bad = !(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b);
gl_FragColor = vec4(bad ? uFogColor : col, 1.0);
}`;function n(X,Z,z={}){let L=[],q=(CQ)=>{if(CQ)L.push(CQ);return CQ},A=z.renderer||null,B=A?Math.min(8,A.capabilities.getMaxAnisotropy()):4,R=Boolean(z.hdrFloatSupported??!0),k=Boolean(z.isSoftwareGl??!1),T=594468,y=0.0104;X.background=new Q.Color(396056),X.fog=new Q.FogExp2(594468,0.0104);let E=A?q(b(A)):null;X.environment=E?E.texture:Z?.envRT?.texture||null;let C=H(B);q(C.map),q(C.roughnessMap);let s=UQ(B);q(s.map),q(s.emissiveMap);let qQ=q(PQ(B)),QQ=q(P(B)),O={uMistGlow:{value:0.25},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0}},m=q(new Q.SphereGeometry(290,32,20)),i=q(new Q.ShaderMaterial({side:Q.BackSide,depthWrite:!1,uniforms:O,vertexShader:`varying vec3 vDir;
void main() {
vDir = normalize(position);
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:d})),e=new Q.Mesh(m,i);e.name="monorail-nocturnal-sky",e.userData.aovHideInGeoPass=!0,X.add(e);let XQ=q(new Q.MeshStandardMaterial({color:14213096,map:C.map,roughnessMap:C.roughnessMap,roughness:0.78,metalness:0.1,...Z?.brutalistConcrete?.normalMap?{normalMap:Z.brutalistConcrete.normalMap}:Z?.basalt?.normalMap?{normalMap:Z.basalt.normalMap}:{},normalScale:new Q.Vector2(0.22,0.22),envMapIntensity:0.8})),$Q=q(new Q.MeshStandardMaterial({color:1910067,roughness:0.36,metalness:0.86,envMapIntensity:1.1})),a=q(new Q.MeshStandardMaterial({color:10267325,roughness:0.24,metalness:0.92,...Z?.brushedMetal?.roughnessMap?{roughnessMap:Z.brushedMetal.roughnessMap}:{},envMapIntensity:1.32})),ZQ=q(new Q.MeshStandardMaterial({color:13673074,roughness:0.2,metalness:0.94,envMapIntensity:1.45})),IQ=q(new Q.MeshStandardMaterial({color:1185310,roughness:0.88,metalness:0.08})),SQ=36,MQ=-230,uQ=128,dQ=gQ.beamWidth*0.5,yQ=gQ.beamHeight,oQ=0.095,Z0=[[-dQ+oQ,0],[dQ-oQ,0],[dQ,-oQ],[dQ,-yQ+oQ],[dQ-oQ,-yQ],[-dQ+oQ,-yQ],[-dQ,-yQ+oQ],[-dQ,-oQ],[-dQ+oQ,0]],bQ=I(Z0,-gQ.trackOffset,SQ,MQ,uQ,0.24,0.45),X0=I(Z0,gQ.trackOffset,SQ,MQ,uQ,0.24,0.45),iQ=gQ.stationStartS,xQ=gQ.stationEndS,YQ=0.24,KQ=[[4.06,YQ-0.02],[9.72,YQ-0.02],[9.72,-1.35],[9.25,-1.82],[4.48,-1.82],[4.06,-0.35],[4.06,YQ-0.02]],fQ=I(KQ,0,iQ,xQ,32,0.22,0.35),lQ=j(5.6,2.02,0.48,0.04),sQ=rQ(iQ-0.18,6.89,-0.8);lQ.rotateY(sQ.yaw),lQ.translate(sQ.x,sQ.y,sQ.z);let $0=j(5.6,2.02,0.48,0.04),aQ=rQ(xQ+0.18,6.89,-0.8);$0.rotateY(aQ.yaw),$0.translate(aQ.x,aQ.y,aQ.z);let OQ=q(W([bQ,X0,fQ,lQ,$0]));[bQ,X0,fQ,lQ,$0].forEach((CQ)=>CQ.dispose());let jQ=new Q.Mesh(OQ,XQ);jQ.name="monorail-concrete-straddle-beams",jQ.layers.set(LQ),X.add(jQ);let mQ=[[-0.032,0.052],[0.022,0.052],[0.042,0.032],[0.042,-0.032],[0.022,-0.052],[-0.032,-0.052],[-0.042,-0.032],[-0.042,0.032],[-0.032,0.052]],GQ=(CQ,W0,K0)=>{let x0=mQ.map(([G0,k0])=>[G0*W0+W0*(dQ+0.052),k0+K0]);return I(x0,CQ,SQ,MQ,104,0.25,1)},r=[GQ(-gQ.trackOffset,1,-0.44),GQ(-gQ.trackOffset,1,-0.78),GQ(-gQ.trackOffset,-1,-0.44),GQ(gQ.trackOffset,-1,-0.44),GQ(gQ.trackOffset,-1,-0.78),GQ(gQ.trackOffset,1,-0.44),GQ(gQ.trackOffset,1,-0.78)],BQ=q(W(r));r.forEach((CQ)=>CQ.dispose());let AQ=new Q.Mesh(BQ,ZQ);AQ.name="monorail-side-power-rails",AQ.layers.set(LQ),X.add(AQ);let VQ=new Q.Matrix4,kQ=new Q.Vector3,hQ=new Q.Quaternion,N=new Q.Vector3(1,1,1),t=new Q.Euler,HQ=54,tQ=q(Y()),nQ=new Q.InstancedMesh(tQ,$Q,HQ*2);nQ.name="monorail-power-rail-brackets",nQ.layers.set(LQ);for(let CQ=0;CQ<HQ;CQ++){let W0=28-CQ*4.2,K0=Y0(W0);t.set(0,K0.yaw,0),hQ.setFromEuler(t);let x0=rQ(W0,-gQ.trackOffset+dQ+0.02,-0.61);kQ.set(x0.x,x0.y,x0.z),VQ.compose(kQ,hQ,N),nQ.setMatrixAt(CQ*2,VQ);let G0=rQ(W0,gQ.trackOffset+dQ+0.02,-0.61);kQ.set(G0.x,G0.y,G0.z),VQ.compose(kQ,hQ,N),nQ.setMatrixAt(CQ*2+1,VQ)}nQ.instanceMatrix.needsUpdate=!0,nQ.computeBoundingSphere(),X.add(nQ);let RQ=q(I([[-1.42,-0.84],[1.42,-0.84],[1.48,-0.9],[1.42,-0.98],[-1.42,-0.98],[-1.48,-0.9],[-1.42,-0.84]],0,SQ,MQ,96,0.4,0.8)),J0=new Q.Mesh(RQ,$Q);J0.name="monorail-maintenance-catwalk",J0.layers.set(LQ),X.add(J0);let TQ=[[-0.022,0.028],[0.022,0.028],[0.028,0],[0.022,-0.028],[-0.022,-0.028],[-0.028,0],[-0.022,0.028]],Q0=[I(TQ.map(([CQ,W0])=>[CQ-1.36,W0-0.16]),0,SQ,MQ,88,0.2,1),I(TQ.map(([CQ,W0])=>[CQ+1.36,W0-0.16]),0,SQ,MQ,88,0.2,1),I(TQ.map(([CQ,W0])=>[CQ-1.36,W0-0.48]),0,SQ,MQ,88,0.2,1),I(TQ.map(([CQ,W0])=>[CQ+1.36,W0-0.48]),0,SQ,MQ,88,0.2,1)],C0=q(W(Q0));Q0.forEach((CQ)=>CQ.dispose());let D0=new Q.Mesh(C0,a);D0.name="monorail-catwalk-handrails",D0.layers.set(LQ),X.add(D0);let F0=20,FQ=4,EQ=q(U()),w0=q($()),q0=q(V()),U0=new Q.InstancedMesh(EQ,XQ,F0),L0=new Q.InstancedMesh(w0,XQ,F0+FQ),B0=new Q.InstancedMesh(q0,IQ,F0*2);U0.name="monorail-t-pylon-caps",L0.name="monorail-t-pylon-columns",B0.name="monorail-expansion-joints",U0.layers.set(LQ),L0.layers.set(LQ),B0.layers.set(LQ);for(let CQ=0;CQ<F0;CQ++){let W0=24-CQ*12.6,K0=Y0(W0);t.set(0,K0.yaw,0),hQ.setFromEuler(t),kQ.set(K0.x,-1.78,K0.z),VQ.compose(kQ,hQ,N),U0.setMatrixAt(CQ,VQ),kQ.set(K0.x,-3.92,K0.z),VQ.compose(kQ,hQ,N),L0.setMatrixAt(CQ,VQ);for(let x0=0;x0<2;x0++){let G0=x0===0?-gQ.trackOffset:gQ.trackOffset,k0=rQ(W0,G0,0);kQ.set(k0.x,k0.y,k0.z),VQ.compose(kQ,hQ,N),B0.setMatrixAt(CQ*2+x0,VQ)}}for(let CQ=0;CQ<FQ;CQ++){let W0=iQ-5-CQ*((iQ-xQ-10)/(FQ-1)),K0=rQ(W0,6.9,-1.82);t.set(0,K0.yaw,0),hQ.setFromEuler(t),kQ.set(K0.x,K0.y,K0.z),VQ.compose(kQ,hQ,N),L0.setMatrixAt(F0+CQ,VQ)}U0.instanceMatrix.needsUpdate=!0,L0.instanceMatrix.needsUpdate=!0,B0.instanceMatrix.needsUpdate=!0,U0.computeBoundingSphere(),L0.computeBoundingSphere(),B0.computeBoundingSphere(),X.add(U0,L0,B0);let P0=[-2.5,-72,-104,-136,-168,-200],N0=D();N0.translate(-4.38,0,0);let O0=D();O0.translate(4.38,0,0);let vQ=K();vQ.translate(0,5.76,0);let j0=J();j0.translate(-gQ.trackOffset,5.05,0);let v0=J();v0.translate(gQ.trackOffset,5.05,0);let I0=q(W([N0,O0,vQ,j0,v0]));[N0,O0,vQ,j0,v0].forEach((CQ)=>CQ.dispose());let S0=q(new Q.CircleGeometry(0.125,16)),f0=new Q.InstancedMesh(I0,$Q,P0.length),_0=q(new Q.MeshBasicMaterial({color:16777215,side:Q.DoubleSide,toneMapped:!1})),g0=new Q.InstancedMesh(S0,_0,P0.length*2);f0.name="monorail-signal-gantry-trusses",g0.name="monorail-signal-aspect-lamps";let o0=new Q.Color;for(let CQ=0;CQ<P0.length;CQ++){let W0=P0[CQ],K0=Y0(W0);t.set(0,K0.yaw,0),hQ.setFromEuler(t),kQ.set(K0.x,0,K0.z),VQ.compose(kQ,hQ,N),f0.setMatrixAt(CQ,VQ);for(let x0=0;x0<2;x0++){let G0=x0===0?-gQ.trackOffset:gQ.trackOffset,k0=rQ(W0,G0,5.05);if(kQ.set(k0.x+K0.tx*0.16,k0.y+0.1,k0.z+K0.tz*0.16),VQ.compose(kQ,hQ,N),g0.setMatrixAt(CQ*2+x0,VQ),x0===0)o0.setRGB(0.24,2.45,1.18);else o0.setRGB(2.45,1.42,0.22);g0.setColorAt(CQ*2+x0,o0)}}if(f0.instanceMatrix.needsUpdate=!0,g0.instanceMatrix.needsUpdate=!0,g0.instanceColor)g0.instanceColor.needsUpdate=!0;f0.computeBoundingSphere(),g0.computeBoundingSphere(),X.add(f0,g0);let T0=gQ.viaductLedSegments,A8=q(j(0.095,0.165,3.05,0.018)),K9=q(new Q.MeshBasicMaterial({color:16777215,toneMapped:!1})),y0=new Q.InstancedMesh(A8,K9,T0*3);y0.name="monorail-viaduct-diegetic-led-ribs",y0.layers.set(LQ);let n0=new Q.Color;for(let CQ=0;CQ<T0;CQ++){let W0=18-CQ*3.55,K0=Y0(W0);t.set(0,K0.yaw,0),hQ.setFromEuler(t);let x0=rQ(W0,-gQ.trackOffset+dQ+0.046,-1.18);kQ.set(x0.x,x0.y,x0.z),VQ.compose(kQ,hQ,N),y0.setMatrixAt(CQ*3,VQ);let G0=rQ(W0,gQ.trackOffset+dQ+0.046,-1.18);kQ.set(G0.x,G0.y,G0.z),VQ.compose(kQ,hQ,N),y0.setMatrixAt(CQ*3+1,VQ);let k0=rQ(W0,-(gQ.trackOffset+dQ+0.046),-1.18);kQ.set(k0.x,k0.y,k0.z),VQ.compose(kQ,hQ,N),y0.setMatrixAt(CQ*3+2,VQ),n0.setRGB(1.15,0.5,0.16),y0.setColorAt(CQ*3,n0),y0.setColorAt(CQ*3+1,n0),y0.setColorAt(CQ*3+2,n0)}if(y0.instanceMatrix.needsUpdate=!0,y0.instanceColor)y0.instanceColor.needsUpdate=!0;y0.computeBoundingSphere(),X.add(y0);let $8=q(cQ({yLevel:YQ,hdrFloatSupported:R,clipBias:0.012})),l8=q(I([[4.1,YQ],[9.65,YQ]],0,iQ,xQ,32,0.18,0.25)),G8={tReflection:{value:$8.texture},uTextureMatrix:{value:$8.textureMatrix},tConcreteMap:{value:C.map},tRoughMap:{value:C.roughnessMap},uFogColor:{value:new Q.Color(594468)},uFogDensity:{value:0.0104},uMistGlow:{value:0.25}},V9=q(new Q.ShaderMaterial({uniforms:G8,vertexShader:`uniform mat4 uTextureMatrix;
varying vec4 vReflectCoord;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vReflectCoord = uTextureMatrix * wp;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:JQ})),Y9=new Q.Mesh(l8,V9);Y9.name="monorail-station-wet-platform",X.add(Y9);let X$=[[4.26,YQ+0.025],[4.7,YQ+0.025]],Z$=q(I(X$,0,iQ,xQ,32,0.4,1)),K$=q(new Q.MeshStandardMaterial({color:16762932,emissive:16754712,emissiveIntensity:0.96,roughness:0.45,metalness:0.08})),h9=new Q.Mesh(Z$,K$);h9.name="monorail-station-tactile-strip",X.add(h9);let c8=13,V$=q(_()),Y$=q(j(0.05,0.92,2.68,0.01)),W$=q(new Q.MeshStandardMaterial({color:9227508,emissive:1591408,emissiveIntensity:0.35,roughness:0.12,metalness:0.25,transparent:!0,opacity:0.46,depthWrite:!1})),S8=new Q.InstancedMesh(V$,$Q,c8),M8=new Q.InstancedMesh(Y$,W$,c8);S8.name="monorail-platform-gate-frames",M8.name="monorail-platform-gate-glass";for(let CQ=0;CQ<c8;CQ++){let W0=iQ-1.8-CQ*((iQ-xQ-3.6)/(c8-1)),K0=rQ(W0,4.18,YQ+0.64);t.set(0,K0.yaw,0),hQ.setFromEuler(t),kQ.set(K0.x,K0.y,K0.z),VQ.compose(kQ,hQ,N),S8.setMatrixAt(CQ,VQ),kQ.set(K0.x,K0.y+0.04,K0.z),VQ.compose(kQ,hQ,N),M8.setMatrixAt(CQ,VQ)}S8.instanceMatrix.needsUpdate=!0,M8.instanceMatrix.needsUpdate=!0,S8.computeBoundingSphere(),M8.computeBoundingSphere(),X.add(S8,M8);let W9=10,j$=q(S()),f8=new Q.InstancedMesh(j$,$Q,W9);f8.name="monorail-station-canopy-ribs";for(let CQ=0;CQ<W9;CQ++){let W0=iQ-1-CQ*((iQ-xQ-2)/(W9-1)),K0=Y0(W0);t.set(0,K0.yaw,0),hQ.setFromEuler(t),kQ.set(K0.x,0,K0.z),VQ.compose(kQ,hQ,N),f8.setMatrixAt(CQ,VQ)}f8.instanceMatrix.needsUpdate=!0,f8.computeBoundingSphere(),X.add(f8);let q$=q(I([[1.46,6.08],[4.62,5.82],[9.45,5.32],[9.45,5.48],[4.62,5.98],[1.46,6.22],[1.46,6.08]],0,iQ+0.6,xQ-0.6,32,0.25,0.5)),F$=q(new Q.MeshStandardMaterial({color:3560564,roughness:0.14,metalness:0.58,transparent:!0,opacity:0.74,envMapIntensity:1.45})),u9=new Q.Mesh(q$,F$);u9.name="monorail-station-canopy-glass",X.add(u9);let z$=q(I([[4.85,5.66],[6.65,5.46]],0,iQ-0.6,xQ+0.6,24,0.2,1)),D$=q(new Q.MeshBasicMaterial({color:new Q.Color(1.52,1.1,0.64),side:Q.DoubleSide,toneMapped:!1})),m9=new Q.Mesh(z$,D$);m9.name="monorail-station-warm-cove-light",X.add(m9);let _8=gQ.canopyLedSegments,I$=q(j(0.18,0.2,1.2,0.025)),L$=q(new Q.MeshBasicMaterial({color:16777215,toneMapped:!1})),u0=new Q.InstancedMesh(I$,L$,_8*2);u0.name="monorail-station-canopy-diegetic-leds";for(let CQ=0;CQ<_8;CQ++){let W0=iQ-0.6-CQ*((iQ-xQ-1.2)/(_8-1)),K0=rQ(W0,1.44,6.02);t.set(0,K0.yaw,0),hQ.setFromEuler(t),kQ.set(K0.x,K0.y,K0.z),VQ.compose(kQ,hQ,N),u0.setMatrixAt(CQ*2,VQ);let x0=rQ(W0,4.38,5.72);kQ.set(x0.x,x0.y,x0.z),VQ.compose(kQ,hQ,N),u0.setMatrixAt(CQ*2+1,VQ),n0.setRGB(0.28,0.94,1.38),u0.setColorAt(CQ*2,n0),u0.setColorAt(CQ*2+1,n0)}if(u0.instanceMatrix.needsUpdate=!0,u0.instanceColor)u0.instanceColor.needsUpdate=!0;u0.computeBoundingSphere(),X.add(u0);let z8=new Float32Array(_8);z8.fill(0.14);let y8=new Float32Array(T0);y8.fill(0.12);let k8=new Q.Group,n8=rQ(-23.5,5.65,4.32);k8.position.set(n8.x,n8.y,n8.z),k8.rotation.y=n8.yaw-0.12,k8.name="monorail-station-departure-board";let H9=j(4.65,1.28,0.26,0.035),j9=j(0.09,1.25,0.09,0.015);j9.translate(-1.65,0.98,0);let q9=j(0.09,1.25,0.09,0.015);q9.translate(1.65,0.98,0);let N$=q(W([H9,j9,q9]));[H9,j9,q9].forEach((CQ)=>CQ.dispose());let w$=new Q.Mesh(N$,$Q),g8={uBoardTex:{value:qQ},uBands:{value:z8},uActivity:{value:0.25},uShowSpectrum:{value:1},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0}},U$=q(new Q.ShaderMaterial({uniforms:g8,vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:h,toneMapped:!1})),P$=q(new Q.PlaneGeometry(4.38,1.08)),d9=new Q.Mesh(P$,U$);d9.position.z=0.14,k8.add(w$,d9),X.add(k8);let E8=gQ.inboundCarCount+gQ.outboundCarCount,C$=gQ.inboundCarCount-1+(gQ.outboundCarCount-1),R9=q(new Q.MeshStandardMaterial({color:14082028,roughness:0.24,metalness:0.8,...Z?.brushedMetal?.roughnessMap?{roughnessMap:Z.brushedMetal.roughnessMap}:{},envMapIntensity:1.42})),T9=q(new Q.MeshStandardMaterial({color:1317670,roughness:0.3,metalness:0.74,envMapIntensity:1.14})),D8=q(new Q.MeshStandardMaterial({color:1611496,emissive:811698,emissiveIntensity:1.05,roughness:0.22,metalness:0.58})),p8={uCabinGlow:{value:1.54},uTime:{value:0},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0}},v$=q(new Q.ShaderMaterial({uniforms:p8,vertexShader:`varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
void main() {
vUv = uv;
#ifdef USE_INSTANCING
vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
vWorldNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
#else
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldNorm = normalize(mat3(modelMatrix) * normal);
#endif
vWorldPos = wp.xyz;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:g,toneMapped:!1})),x$=q(G(gQ.carLength)),b9=F(gQ.carLength-0.08),F9=v();F9.translate(0,2.82,2.1);let z9=v();z9.translate(0,2.82,-2.1);let B$=q(W([b9,F9,z9]));[b9,F9,z9].forEach((CQ)=>CQ.dispose());let h8=new Q.PlaneGeometry(gQ.carLength*0.88,0.94);h8.rotateY(-Math.PI*0.5),h8.rotateZ(-0.02985),h8.translate(-1.37,1.56,0);let u8=new Q.PlaneGeometry(gQ.carLength*0.88,0.94);u8.rotateY(Math.PI*0.5),u8.rotateZ(0.02985),u8.translate(1.37,1.56,0);let O$=q(W([h8,u8]));h8.dispose(),u8.dispose();let D9=j(0.048,0.22,gQ.carLength*0.97,0.011);D9.translate(-1.384,0.86,0);let I9=j(0.048,0.22,gQ.carLength*0.97,0.011);I9.translate(1.384,0.86,0);let A$=q(W([D9,I9]));D9.dispose(),I9.dispose();let G$=q(M()),I8=new Q.InstancedMesh(x$,R9,E8),L8=new Q.InstancedMesh(B$,T9,E8),N8=new Q.InstancedMesh(O$,v$,E8),w8=new Q.InstancedMesh(A$,D8,E8),U8=new Q.InstancedMesh(G$,IQ,C$);[I8,L8,N8,w8,U8].forEach((CQ)=>{CQ.frustumCulled=!1}),I8.name="monorail-train-bodies",L8.name="monorail-train-straddle-skirts",N8.name="monorail-train-parallax-windows",w8.name="monorail-train-livery-stripes",U8.name="monorail-train-articulated-bellows",X.add(I8,L8,N8,w8,U8);let S$=q(new Q.SphereGeometry(0.11,10,8)),l9=q(new Q.MeshBasicMaterial({color:new Q.Color(0.6,1.55,2.35),transparent:!0,opacity:0,blending:Q.AdditiveBlending,depthWrite:!1,toneMapped:!1})),J8=new Q.InstancedMesh(S$,l9,gQ.inboundCarCount*2);J8.frustumCulled=!1,J8.name="monorail-power-rail-sparks",J8.layers.set(LQ),X.add(J8);let o8=3,h0=gQ.carLength*0.5-0.06,c9=p();c9.translate(0,0,h0);let M$=q(c9),L9=w();L9.translate(0,0,gQ.carLength*0.5-0.08);let N9=f(1.88,1.44);N9.translate(0,1.68,h0+2.68);let f$=q(W([L9,N9]));L9.dispose(),N9.dispose();let n9=f(1.72,1.28);n9.translate(0,1.68,h0+2.72);let _$=q(n9),y$=q(new Q.MeshStandardMaterial({color:792618,roughness:0.06,metalness:0.82,envMapIntensity:1.95})),E9=j(1.52,0.3,0.28,0.028);E9.translate(0,0.72,h0+3.33);let k$=q(E9),X8=new Q.InstancedMesh(M$,R9,o8),Z8=new Q.InstancedMesh(f$,T9,o8),K8=new Q.InstancedMesh(_$,y$,o8),V8=new Q.InstancedMesh(k$,IQ,o8);[X8,Z8,K8,V8].forEach((CQ)=>{CQ.frustumCulled=!1}),X8.name="monorail-cab-noses",Z8.name="monorail-cab-cowlings-and-visors",K8.name="monorail-cab-windshields",V8.name="monorail-cab-lamp-nacelles",X.add(X8,Z8,K8,V8);let i0=new Q.Group;i0.name="monorail-hero-lead-cab",X.add(i0);let i8=j(0.05,0.2,2.35,0.012);i8.rotateY(0.145),i8.translate(-1.2,0.86,h0+1.15);let s8=j(0.05,0.2,2.35,0.012);s8.rotateY(-0.145),s8.translate(1.2,0.86,h0+1.15);let g$=q(W([i8,s8]));i8.dispose(),s8.dispose();let p$=new Q.Mesh(g$,D8);i0.add(p$);let h$=q(new Q.PlaneGeometry(0.96,0.21)),u$=q(new Q.MeshBasicMaterial({map:QQ,toneMapped:!1})),w9=new Q.Mesh(h$,u$);w9.position.set(0,2.02,h0+2.4),w9.rotation.x=-0.793,i0.add(w9);let m$=q(new Q.MeshBasicMaterial({color:new Q.Color(2.65,2.44,2.04),toneMapped:!1})),U9=j(0.38,0.16,0.1,0.018);U9.translate(-0.48,0.72,h0+3.45);let P9=j(0.38,0.16,0.1,0.018);P9.translate(0.48,0.72,h0+3.45);let C9=j(0.46,0.055,0.09,0.012);C9.translate(0,0.72,h0+3.44);let H$=q(W([U9,P9,C9]));[U9,P9,C9].forEach((CQ)=>CQ.dispose());let d$=new Q.Mesh(H$,m$);i0.add(d$);let t8=new Q.ConeGeometry(1.08,15.5,20,1,!0);t8.rotateX(-Math.PI*0.5),t8.translate(-0.48,0.58,h0+11.2);let r8=new Q.ConeGeometry(1.08,15.5,20,1,!0);r8.rotateX(-Math.PI*0.5),r8.translate(0.48,0.58,h0+11.2);let R$=q(W([t8,r8]));t8.dispose(),r8.dispose();let o9={uIntensity:{value:0.22},uColor:{value:new Q.Color(1,0.94,0.8)}},T$=q(new Q.ShaderMaterial({uniforms:o9,vertexShader:`varying vec2 vUv;
varying vec3 vNorm;
varying vec3 vView;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vNorm = normalize(mat3(modelMatrix) * normal);
vView = normalize(cameraPosition - wp.xyz);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:c,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,toneMapped:!1})),v9=new Q.Mesh(R$,T$);v9.layers.set(LQ),v9.userData.aovHideInGeoPass=!0,i0.add(v9);let x9=new Q.PointLight(16773332,9.5,34,1.5);x9.position.set(0,1.35,h0+5.8),i0.add(x9);let b$=q(new Q.MeshBasicMaterial({color:new Q.Color(2.95,0.16,0.22),toneMapped:!1})),B9=j(1.38,0.11,0.1,0.016);B9.translate(0,0.72,h0+3.44);let O9=j(0.36,0.17,0.1,0.018);O9.translate(-0.48,0.72,h0+3.46);let A9=j(0.36,0.17,0.1,0.018);A9.translate(0.48,0.72,h0+3.46);let l$=q(W([B9,O9,A9]));[B9,O9,A9].forEach((CQ)=>CQ.dispose());let P8=new Q.InstancedMesh(l$,b$,2);P8.frustumCulled=!1,P8.name="monorail-ruby-tail-lamps",X.add(P8);let H0=eQ(49103),G9=74,c$=q(l()),n$=q(x()),E$=q(new Q.MeshStandardMaterial({color:16777215,map:s.map,emissiveMap:s.emissiveMap,emissive:16768952,emissiveIntensity:0.56,roughness:0.44,metalness:0.52,envMapIntensity:0.62})),o$=q(new Q.MeshStandardMaterial({color:1120295,roughness:0.52,metalness:0.64})),i$=q(new Q.SphereGeometry(0.28,8,8)),i9=q(new Q.MeshBasicMaterial({color:new Q.Color(2.4,0.18,0.18),toneMapped:!1})),t0=new Q.InstancedMesh(c$,E$,G9),m8=new Q.InstancedMesh(n$,o$,G9),H8=[];t0.name="monorail-nocturnal-skyline-towers",m8.name="monorail-skyline-penthouses";let a8=new Q.Color;for(let CQ=0;CQ<G9;CQ++){let W0=CQ%2===0?-1:1,K0=CQ>=46,x0=K0?-112-H0()*122:10-CQ*4.3-H0()*6,G0=Y0(x0),k0=W0>0&&x0<-12&&x0>-74?20.5:16.5,v8=K0?W0*(12+H0()*66):W0*(k0+CQ%3*11.2+H0()*13.5),x8=6.8+H0()*11.5,r0=7.2+H0()*12,a0=K0?34+H0()*74:24+H0()*58,e9=-19,B8=G0.x+G0.nx*v8,e0=G0.z+G0.nz*v8;t.set(0,G0.yaw+(H0()-0.5)*0.08,0),hQ.setFromEuler(t),kQ.set(B8,-19+a0*0.5,e0),N.set(x8,a0,r0),VQ.compose(kQ,hQ,N),t0.setMatrixAt(CQ,VQ);let M0=K0?0.58+CQ%5*0.05:0.76+CQ%4*0.07;a8.setRGB(M0*0.92,M0*0.96,M0*1.06),t0.setColorAt(CQ,a8);let Q8=x8*(0.58+H0()*0.22),p0=r0*(0.58+H0()*0.22),m0=3.2+H0()*5.8;if(kQ.set(B8,-19+a0+m0*0.45,e0),N.set(Q8,m0,p0),VQ.compose(kQ,hQ,N),m8.setMatrixAt(CQ,VQ),a0>42&&H8.length<32)H8.push({x:B8,y:-19+a0+m0+0.65,z:e0})}if(t0.instanceMatrix.needsUpdate=!0,t0.instanceColor)t0.instanceColor.needsUpdate=!0;m8.instanceMatrix.needsUpdate=!0,t0.computeBoundingSphere(),m8.computeBoundingSphere(),X.add(t0,m8);let d8=new Q.InstancedMesh(i$,i9,Math.max(1,H8.length));d8.name="monorail-aviation-beacons",N.set(1,1,1),hQ.identity();for(let CQ=0;CQ<H8.length;CQ++){let W0=H8[CQ];kQ.set(W0.x,W0.y,W0.z),VQ.compose(kQ,hQ,N),d8.setMatrixAt(CQ,VQ)}d8.instanceMatrix.needsUpdate=!0,d8.computeBoundingSphere(),X.add(d8);let s9=q(new Q.PlaneGeometry(260,340));s9.rotateX(-Math.PI*0.5);let s$=q(new Q.MeshStandardMaterial({color:593432,roughness:0.4,metalness:0.28,envMapIntensity:0.45})),e8=new Q.Mesh(s9,s$);e8.position.set(0,-18.5,-100),e8.name="monorail-lower-boulevard",e8.layers.set(LQ),X.add(e8);let S9=28,t$=q(j(0.16,0.1,3.2,0.02)),r$=q(new Q.MeshBasicMaterial({color:16777215,toneMapped:!1})),s0=new Q.InstancedMesh(t$,r$,S9);s0.frustumCulled=!1,s0.name="monorail-boulevard-traffic-streaks",s0.layers.set(LQ);let t9=[],M9=eQ(61421);for(let CQ=0;CQ<S9;CQ++){let W0=CQ%2===0?1:-1;t9.push({s0:-180+M9()*200,lane:W0*(4.2+M9()*5.4),speed:6.5+M9()*5,dir:W0}),s0.setColorAt(CQ,W0>0?a8.setRGB(1.42,1.12,0.66):a8.setRGB(1.75,0.1,0.14))}if(s0.instanceColor)s0.instanceColor.needsUpdate=!0;X.add(s0);let d0=null;if(Z?.noise3D&&Z?.blueNoise)d0=q(_Q({type:"street-fog",noise3D:Z.noise3D,blueNoise:Z.blueNoise,center:[0,-9.2,-92],size:[148,17,210],density:0.72,steps:k?6:18,primaryColor:2509698,secondaryColor:1990804,accentColor:16754776,opacity:0.58,additive:!1})),d0.mesh.name="monorail-volumetric-canyon-mist",d0.mesh.layers.set(LQ),d0.mesh.userData.aovHideInGeoPass=!0,X.add(d0.mesh);let r9=new Q.DirectionalLight(9353970,1.58);r9.position.set(-16,28,22),X.add(r9);let a$=new Q.HemisphereLight(5011128,2628888,0.82);X.add(a$);let f9=rQ(-28,5.8,4.6),_9=new Q.PointLight(16758888,12.5,30,1.55);_9.position.set(f9.x,f9.y,f9.z),X.add(_9);let y9=rQ(-54,5.8,4.6),k9=new Q.PointLight(16758888,11,30,1.55);k9.position.set(y9.x,y9.y,y9.z),X.add(k9);let a9=new Q.Vector3,R0=new Q.Color(16777215),Y8=new Q.Color,W8=new Q.Color,j8=new Q.Color,C8=new Q.Vector3(1,1,1),E0={leadCarS:gQ.inboundStartS,leadCarX:0,leadCarZ:gQ.inboundStartS,outboundCarS:gQ.outboundStartS,viaductLedMean:0.12,canopyLedMean:0.14,bassPulse:0,midCascade:0,mistGlow:0,hasFeedbackBuffer:!1,usesMotionTrailSmear:!1};return{scaleTier:V0.TIER_2_ATMOSPHERIC,vFovDeg:gQ.vFovDeg,initialTime:gQ.initialTime,exposure:1.06,chromatic:0.0004,vignette:0.22,grain:0.008,anamorphic:0.12,anamorphicTint:7784703,gradeSat:1.06,bloom:{threshold:1.26,strength:0.35,radius:0.33},cameraConfig:{baseDist:16,heroHalfWidth:7.4,margin:1.08,minFactor:0.94,maxFactor:1.24},update({ballistics:CQ,camera:W0,yaw:K0,pitch:x0,aspect:G0,dt:k0,stageRig:v8,audioData:x8,colorTintHex:r0,colorTintStrength:a0,showEqLine:e9,eqLineStyle:B8}){let e0=Number(v8)||0,M0=zQ(CQ,e0),Q8=o(K0,x0,CQ.slowTime,G0);W0.layers.enable(LQ),W0.position.set(Q8.camX,Q8.camY,Q8.camZ),a9.set(Q8.targetX,Q8.targetY,Q8.targetZ),W0.lookAt(a9),W0.updateMatrixWorld(!0);let p0=r0&&a0>0.001?DQ(a0,0,0.85):0;if(p0>0.001)R0.set(r0);else R0.setHex(16777215);if(O.uMistGlow.value=0.2+M0.mistGlow*0.85,O.uTintColor.value.copy(R0),O.uTintStrength.value=p0,d0)if(d0.uniforms.uTime.value=CQ.simTime,d0.uniforms.uAudioEnergy.value=M0.mistGlow,d0.uniforms.uHighShimmer.value=M0.highSparkle,d0.uniforms.uOpacity.value=0.46+M0.mistGlow*0.22,p0>0.001)d0.uniforms.uSecondaryColor.value.setHex(1990804).lerp(R0,p0*0.45);else d0.uniforms.uSecondaryColor.value.setHex(1990804);G8.uMistGlow.value=0.22+M0.mistGlow*0.65;let m0=0,Q$=0,q8=null;for(let A0=0;A0<gQ.inboundCarCount;A0++){let z0=wQ(CQ.simTime,A0,1);if(t.set(0,z0.yaw,0),hQ.setFromEuler(t),kQ.set(z0.x,z0.y,z0.z),VQ.compose(kQ,hQ,C8),I8.setMatrixAt(m0,VQ),L8.setMatrixAt(m0,VQ),N8.setMatrixAt(m0,VQ),w8.setMatrixAt(m0,VQ),A0===0)i0.position.set(z0.x,z0.y,z0.z),i0.rotation.y=z0.yaw,X8.setMatrixAt(0,VQ),Z8.setMatrixAt(0,VQ),K8.setMatrixAt(0,VQ),V8.setMatrixAt(0,VQ),E0.leadCarS=z0.s,E0.leadCarX=z0.x,E0.leadCarZ=z0.z;if(A0===gQ.inboundCarCount-1)t.set(0,z0.yaw+Math.PI,0),hQ.setFromEuler(t),kQ.set(z0.x,z0.y,z0.z),VQ.compose(kQ,hQ,C8),X8.setMatrixAt(2,VQ),Z8.setMatrixAt(2,VQ),K8.setMatrixAt(2,VQ),V8.setMatrixAt(2,VQ),P8.setMatrixAt(1,VQ);let l0=M0.sparkFlash>0.08?0.45+0.85*Math.abs(Math.sin(CQ.time*18+A0*2.3)):0.001;if(t.set(0,z0.yaw,0),hQ.setFromEuler(t),N.setScalar(l0),kQ.set(z0.x+z0.nx*0.54+z0.tx*2.6,-0.44,z0.z+z0.nz*0.54+z0.tz*2.6),VQ.compose(kQ,hQ,N),J8.setMatrixAt(A0*2,VQ),kQ.set(z0.x+z0.nx*0.54-z0.tx*2.6,-0.78,z0.z+z0.nz*0.54-z0.tz*2.6),VQ.compose(kQ,hQ,N),J8.setMatrixAt(A0*2+1,VQ),q8){let c0=(q8.s+z0.s)*0.5,$9=rQ(c0,-gQ.trackOffset,0);t.set(0,$9.yaw,0),hQ.setFromEuler(t),kQ.set($9.x,$9.y,$9.z),VQ.compose(kQ,hQ,C8),U8.setMatrixAt(Q$++,VQ)}q8=z0,m0++}q8=null;for(let A0=0;A0<gQ.outboundCarCount;A0++){let z0=wQ(CQ.simTime,A0,-1);if(t.set(0,z0.yaw,0),hQ.setFromEuler(t),kQ.set(z0.x,z0.y,z0.z),VQ.compose(kQ,hQ,C8),I8.setMatrixAt(m0,VQ),L8.setMatrixAt(m0,VQ),N8.setMatrixAt(m0,VQ),w8.setMatrixAt(m0,VQ),A0===0)X8.setMatrixAt(1,VQ),Z8.setMatrixAt(1,VQ),K8.setMatrixAt(1,VQ),V8.setMatrixAt(1,VQ),P8.setMatrixAt(0,VQ),E0.outboundCarS=z0.s;if(q8){let l0=(q8.s+z0.s)*0.5,c0=rQ(l0,gQ.trackOffset,0);t.set(0,c0.yaw,0),hQ.setFromEuler(t),kQ.set(c0.x,c0.y,c0.z),VQ.compose(kQ,hQ,C8),U8.setMatrixAt(Q$++,VQ)}q8=z0,m0++}I8.instanceMatrix.needsUpdate=!0,L8.instanceMatrix.needsUpdate=!0,N8.instanceMatrix.needsUpdate=!0,w8.instanceMatrix.needsUpdate=!0,U8.instanceMatrix.needsUpdate=!0,X8.instanceMatrix.needsUpdate=!0,Z8.instanceMatrix.needsUpdate=!0,K8.instanceMatrix.needsUpdate=!0,V8.instanceMatrix.needsUpdate=!0,P8.instanceMatrix.needsUpdate=!0,J8.instanceMatrix.needsUpdate=!0,l9.opacity=DQ(M0.sparkFlash*0.88,0,0.92);let $$=pQ({viaductBuf:y8,canopyBuf:z8,audioData:x8,ballistics:CQ,dt:k0,simTime:CQ.simTime}),e$=B8!=="off"&&e9!==!1,Q9=B8==="off"?0.55:1;if(Y8.setRGB(0.68,0.17,0.08),W8.setRGB(1.98,0.98,0.28),e0===2)Y8.setRGB(0.58,0.12,0.36),W8.setRGB(1.95,0.46,0.94);if(p0>0.001)Y8.lerp(R0,p0*0.56),W8.lerp(R0,p0*0.62);let F8=e0===3?0.58:1;for(let A0=0;A0<T0;A0++){let z0=y8[A0]*Q9,l0=(0.38+z0*1.58+M0.bassPulse*0.46*Q9)*F8;j8.copy(Y8).lerp(W8,DQ(z0*1.18,0,1)).multiplyScalar(l0),y0.setColorAt(A0*3,j8),y0.setColorAt(A0*3+1,j8),y0.setColorAt(A0*3+2,j8)}if(y0.instanceColor)y0.instanceColor.needsUpdate=!0;if(Y8.setRGB(0.14,0.56,1.02),W8.setRGB(1.22,1.94,2.18),p0>0.001)Y8.lerp(R0,p0*0.64),W8.lerp(R0,p0*0.54);for(let A0=0;A0<_8;A0++){let z0=z8[A0]*Q9,l0=(0.4+z0*1.52+M0.midCascade*0.44*Q9)*F8;j8.copy(Y8).lerp(W8,DQ(z0*1.2,0,1)).multiplyScalar(l0),u0.setColorAt(A0*2,j8),u0.setColorAt(A0*2+1,j8)}if(u0.instanceColor)u0.instanceColor.needsUpdate=!0;if(g8.uActivity.value=DQ(M0.midCascade*0.72+M0.highSparkle*0.35,0,1.3),g8.uShowSpectrum.value=e$?1:0.25,g8.uTintColor.value.copy(R0),g8.uTintStrength.value=p0,p8.uCabinGlow.value=(1.44+M0.bassPulse*0.26+M0.midCascade*0.18)*(e0===3?0.75:1),p8.uTime.value=CQ.simTime,p8.uTintColor.value.copy(R0),p8.uTintStrength.value=p0,p0>0.001)D8.color.setHex(1611496).lerp(R0,p0*0.68),D8.emissive.setHex(811698).lerp(R0,p0*0.68);else D8.color.setHex(1611496),D8.emissive.setHex(811698);o9.uIntensity.value=(0.2+M0.headlampBoost*0.18)*F8,x9.intensity=(8.8+M0.headlampBoost*4.5)*F8,_0.color.setScalar((0.88+M0.highSparkle*0.42)*F8),_9.intensity=(12+M0.midCascade*2.8)*F8,k9.intensity=(10.5+M0.midCascade*2.4)*F8;for(let A0=0;A0<S9;A0++){let z0=t9[A0],l0=z0.s0+z0.dir*CQ.simTime*z0.speed;l0=((l0+210)%230+230)%230-210;let c0=rQ(l0,z0.lane,-18.25);t.set(0,c0.yaw,0),hQ.setFromEuler(t),kQ.set(c0.x,c0.y,c0.z),VQ.compose(kQ,hQ,C8),s0.setMatrixAt(A0,VQ)}s0.instanceMatrix.needsUpdate=!0;let Q6=0.55+0.45*Math.sin(CQ.simTime*2.4);return i9.color.setRGB(2+Q6*1.1,0.14,0.16),E0.viaductLedMean=$$.viaductMean,E0.canopyLedMean=$$.canopyMean,E0.bassPulse=M0.bassPulse,E0.midCascade=M0.midCascade,E0.mistGlow=M0.mistGlow,{anamorphic:0.11+M0.headlampBoost*0.06}},warmup(CQ,W0=28,K0=null,x0={}){y8.fill(0.11),z8.fill(0.12);let G0=K0?DQ(K0.energy??K0.rms??0,0,1.2):0,k0=Number.isFinite(x0?.ballistics?.simTime)?x0.ballistics.simTime:0.25,v8={energy:G0,bass:K0?DQ(K0.bass??G0,0,1.2):0,mid:K0?DQ(K0.mid??G0,0,1.2):0,high:K0?DQ(K0.high??G0,0,1.2):0,idleBlend:G0<0.04?1:0,simTime:k0},x8=Math.max(12,Math.min(64,Math.round(Number(W0)||28)));for(let r0=0;r0<x8;r0++)pQ({viaductBuf:y8,canopyBuf:z8,audioData:K0,ballistics:v8,dt:0.020833333333333332,simTime:k0})},preRender(CQ,W0,K0){$8.render(CQ,X,W0,Y9,{qualityTier:K0?.qualityTier??0,isSoftwareGl:Boolean(K0?.isSoftwareGl)})},getSceneMetrics(){return{...E0}},dispose(){if(X.environment===E?.texture)X.environment=null;L.forEach((CQ)=>{try{CQ.dispose?.()}catch{}})}}}return{MONORAIL_SPEC:gQ,MONORAIL_SKY_FRAGMENT_SHADER:d,MONORAIL_CABIN_WINDOW_FRAGMENT_SHADER:g,HEADLAMP_CONE_FRAGMENT_SHADER:c,STATION_BOARD_SPECTRUM_FRAGMENT_SHADER:h,WET_PLATFORM_FRAGMENT_SHADER:JQ,evalViaductCurve:Y0,evalTrackPoint:rQ,computeMonorailTrainKinematics:wQ,computeMonorailAudioDrive:zQ,updateMonorailSpectrumBands:pQ,computeMonorailCameraPose:o,buildMetroMonorailScene:n}}();if(!NQ["cinema-orbital-observatory.js"])NQ["cinema-orbital-observatory.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],cQ=Object.freeze({cupolaRadius:5.6,vFovDeg:42,sillTopLipY:-1.66,headerBottomLipY:1.72,avionicsTopY:-1.735,avionicsBottomY:-1.935,avionicsHeightRatio:0.052,unobstructedCenterRatio43:0.8,unobstructedCenterRatio329:0.79,mullionAzimuthsDeg:Object.freeze([-74,-50,-25.2,25.2,50,74]),maxCamOffsetX:0.42,maxCamOffsetY:0.24,maxCamLookYawRad:0.14,maxCamLookPitchRad:0.095,sillHarmonicBandCount:32});function LQ(P,b,I){if(!Number.isFinite(P))return b;return P<b?b:P>I?I:P}function _Q(P={},b=0){let I=Number(b)||0,W=I===1?1.16:I===2?1.24:I===3?0.68:1,j=LQ(P.subBass??P.bass??0,0,1.5),U=LQ(P.bass??j,0,1.5),$=LQ(P.mid??0,0,1.5),V=LQ(P.high??0,0,1.5),Y=LQ(P.energy??U*0.55+$*0.3+V*0.15,0,1.5),D=LQ(P.incandescence??0.18+j*0.52+Y*0.3,0,1.5),K=LQ(P.spectralFlux??0,0,1.5),J=LQ(P.lightningFlash??0,0,1.5),S=LQ(P.idleBlend??(Y<0.025?1:0),0,1),_=LQ(1-S*0.94,0.06,1),G=LQ((j*0.58+U*0.24+Y*0.18)*_,0,1.4),F=LQ((G*0.72+Math.max(0,D-0.18)*0.38)*W,0,1.35),v=LQ((G*0.78+$*0.24*_)*W,0,1.4),M=LQ((G*0.56+$*0.34*_+Y*0.2*_)*W,0,1.25),p=LQ((G*0.85+V*0.32*_+Math.max(0,D-0.18)*0.36)*W,0,1.45),w=LQ((Math.max(0,K-0.1)*1.15+J*0.95)*_,0,1.25),f=LQ((Y*0.72+G*0.35+K*0.28)*_,0,1.35),l=LQ((K*0.92+Math.max(0,j-0.35)*0.45)*_,0,1.25);return{limbBoost:F,airglowBoost:v,cityRadianceBoost:M,auroraBoost:p,stormFlash:w,sillActivity:f,sillPulse:l,activeWeight:_,rigMul:W,idleBlend:S}}function gQ(P=0,b=0,I=0,W=1.7777777777777777){let j=LQ(Number(P)||0,-1.1,1.1),U=LQ(Number(b)||0,-0.55,0.55),$=Number.isFinite(I)?I:0,V=LQ(Number(W)||1.7777777777777777,0.75,4.2),Y=Math.sin($*0.11)*0.045,D=Math.cos($*0.085)*0.028,K=LQ(j*0.36+Y,-cQ.maxCamOffsetX,cQ.maxCamOffsetX),J=LQ(U*0.34+D,-cQ.maxCamOffsetY,cQ.maxCamOffsetY),_=0.08-LQ((V-1.55)/1.9,0,1)*0.14,G=LQ(j*0.12+Math.sin($*0.07)*0.012,-cQ.maxCamLookYawRad,cQ.maxCamLookYawRad),F=LQ(-0.02+U*0.14+Math.cos($*0.065)*0.008,-cQ.maxCamLookPitchRad-0.02,cQ.maxCamLookPitchRad),v=20,M=K+Math.sin(G)*Math.cos(F)*20,p=J+Math.sin(F)*20,w=_-Math.cos(G)*Math.cos(F)*20,f=j*0.88+$*0.028,l=LQ(U*0.36,-0.22,0.22),x=Math.hypot(K,J,_),d=cQ.cupolaRadius-x;return{camX:K,camY:J,camZ:_,targetX:M,targetY:p,targetZ:w,lookYaw:G,lookPitch:F,earthLonOffset:f,earthLatTilt:l,cupolaClearance:d}}function DQ({smoothBuf:P,audioData:b=null,ballistics:I={},dt:W=0.016666666666666666,simTime:j=0}){let U=P.length,$=LQ(W,0.001,0.05),V=1-Math.exp(-$*12),Y=1-Math.exp(-$*4.5),D=b?.specSmooth,K=b?.freqMain,J=D&&D.length>=16?D.length:K&&K.length>=16?K.length:0,S=LQ(I.energy??0,0,1.5),_=LQ(I.bass??0,0,1.5),G=LQ(I.mid??0,0,1.5),F=LQ(I.high??0,0,1.5),v=LQ(I.idleBlend??(S<0.025?1:0),0,1),M=0,p=0;for(let w=0;w<U;w++){let f=w/Math.max(1,U-1),l=Math.abs(f-0.5)*2,x=0;if(J>8){let Z=Math.floor(Math.pow(l,1.45)*(J*0.65)),z=Math.max(0,Math.min(J-1,Z-1)),L=Math.max(0,Math.min(J-1,Z)),q=Math.max(0,Math.min(J-1,Z+1)),A=(B)=>D?D[B]||0:(K[B]||0)/255;x=A(z)*0.25+A(L)*0.5+A(q)*0.25}let d=_*Math.exp(-l*2.8)*0.72+G*Math.exp(-Math.pow((l-0.45)/0.34,2))*0.66+F*Math.exp(-Math.pow((l-0.85)/0.3,2))*0.54,g=0.55+0.45*Math.sin(j*(2.6+l*1.9)-w*0.42),c=LQ((x*0.58+d*0.52)*(0.65+0.35*g),0,0.96),h=0.09+0.035*Math.sin(j*0.9+f*Math.PI*4)*Math.sin(f*Math.PI),JQ=LQ(h*(0.2+0.8*v)+c*(1-v*0.9),0.04,0.96),n=Number.isFinite(P[w])?P[w]:h,X=n+(JQ-n)*(JQ>n?V:Y);if(P[w]=X,M+=X,X>p)p=X}return{meanLevel:U>0?M/U:0,peakLevel:p}}function eQ(P=256){let b=new Uint8Array(P*P*4),I=1369949145,W=()=>{return I=Math.imul(I,1664525)+1013904223>>>0,I>>>24};for(let U=0;U<P*P;U++){let $=U*4;b[$]=W(),b[$+1]=W(),b[$+2]=W(),b[$+3]=W()}for(let U=0;U<P;U++)for(let $=0;$<P;$++){let V=$+37&P-1,Y=U+17&P-1;b[(U*P+$)*4+1]=b[(Y*P+V)*4];let D=$+89&P-1,K=U+53&P-1;b[(U*P+$)*4+3]=b[(K*P+D)*4+2]}let j=new Q.DataTexture(b,P,P,Q.RGBAFormat);return j.wrapS=Q.RepeatWrapping,j.wrapT=Q.RepeatWrapping,j.magFilter=Q.LinearFilter,j.minFilter=Q.LinearFilter,j.generateMipmaps=!1,j.needsUpdate=!0,j}function Y0(P=256,b=4){let I=new Uint8Array(P*P*4),W=new Uint8Array(P*P*4),j=2654435769,U=()=>{return j=Math.imul(j,1664525)+1013904223>>>0,(j>>>8)/16777216},$=new Float32Array(P);for(let Y=0;Y<P;Y++)$[Y]=U();for(let Y=0;Y<P;Y++){let D=$[Y]*0.65+$[Y+1&P-1]*0.35;for(let K=0;K<P;K++){let J=U(),S=0.5+0.5*Math.sin(K/P*Math.PI*6+D*4),_=LQ(0.45+(D-0.5)*0.42+(J-0.5)*0.16+(S-0.5)*0.08,0,1),G=LQ(0.32+(1-D)*0.16+(J-0.5)*0.06,0.18,0.58),F=(Y*P+K)*4,v=Math.round(_*255),M=Math.round(G*255);I[F]=v,I[F+1]=v,I[F+2]=v,I[F+3]=255,W[F]=M,W[F+1]=M,W[F+2]=M,W[F+3]=255}}let V=(Y,D,K)=>{let J=new Q.DataTexture(Y,P,P,Q.RGBAFormat);return J.wrapS=Q.RepeatWrapping,J.wrapT=Q.RepeatWrapping,J.repeat.set(D,K),J.generateMipmaps=!0,J.minFilter=Q.LinearMipmapLinearFilter,J.magFilter=Q.LinearFilter,J.anisotropy=b,J.needsUpdate=!0,J};return{bumpMap:V(I,2,4),roughnessMap:V(W,2,4)}}function rQ(P=128,b=4){let I=new Uint8Array(P*P*4),W=new Uint8Array(P*P*4);for(let U=0;U<P;U++)for(let $=0;$<P;$++){let V=$>>2&3,Y=U>>2&3,D=(V+Y&3)<2?1:0,K=(($&3)+0.5)/4,J=((U&3)+0.5)/4,S=D>0.5?Math.sin(K*Math.PI):Math.sin(J*Math.PI),_=LQ(0.28+S*0.55+D*0.12,0,1),G=LQ(0.62+(1-S)*0.24,0.54,0.88),F=(U*P+$)*4,v=Math.round(_*255),M=Math.round(G*255);I[F]=v,I[F+1]=v,I[F+2]=v,I[F+3]=255,W[F]=M,W[F+1]=M,W[F+2]=M,W[F+3]=255}let j=(U)=>{let $=new Q.DataTexture(U,P,P,Q.RGBAFormat);return $.wrapS=Q.RepeatWrapping,$.wrapT=Q.RepeatWrapping,$.repeat.set(6,3),$.generateMipmaps=!0,$.minFilter=Q.LinearMipmapLinearFilter,$.magFilter=Q.LinearFilter,$.anisotropy=b,$.needsUpdate=!0,$};return{bumpMap:j(I),roughnessMap:j(W)}}function wQ(P){let b=new Q.PMREMGenerator(P);b.compileEquirectangularShader();let I=new Q.Scene;I.background=new Q.Color(66053);let W=new Q.PlaneGeometry(1,1),j=($,V,Y,D)=>{let K=new Q.MeshBasicMaterial({color:new Q.Color($).multiplyScalar(V),side:Q.DoubleSide}),J=new Q.Mesh(W,K);J.position.set(Y[0],Y[1],Y[2]),J.scale.set(D[0],D[1],1),J.lookAt(0,0,0),I.add(J)};j(4952022,0.56,[0,-10,-13],[22,14]),j(15388842,0.44,[-14,-4,-9],[12,10]),j(8938054,0.24,[13,-5,-10],[10,8]),j(2636376,0.36,[0,5,12],[14,10]);let U=b.fromScene(I,0.04);return I.traverse(($)=>{if($.isMesh)$.material.dispose()}),W.dispose(),b.dispose(),U}let zQ=`varying vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.9999, 1.0);
}`,pQ=`precision highp float;
varying vec2 vUv;
uniform sampler2D uNoiseTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uSlowTime;
uniform vec3 uCamPos;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTanHalfFov;
uniform vec3 uSunDir;
uniform float uEarthLonOffset;
uniform float uEarthLatTilt;
uniform float uLimbBoost;
uniform float uAirglowBoost;
uniform float uCityBoost;
uniform float uAuroraBoost;
uniform float uStormFlash;
uniform float uStormSeed;
uniform float uStageRig;
uniform vec3 uTintColor;
uniform float uTintStrength;
const float PI = 3.14159265359;
const vec3 EARTH_CENTER = vec3(0.0, -34.2, -31.0);
const float R_EARTH = 37.2;
const float R_CLOUD = 37.41;
const float R_ATMO = 39.05;
float safePow(float x, float y) {
return pow(max(x, 1e-5), y);
}
vec3 safeNorm(vec3 v) {
float l2 = dot(v, v);
return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
}
mat2 rot2(float a) {
float c = cos(a);
float s = sin(a);
return mat2(c, -s, s, c);
}
float lutNoise3(vec3 x) {
vec3 p = floor(x);
vec3 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (p.xy + vec2(37.0, 17.0) * p.z) + f.xy;
vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).xy;
return mix(rg.x, rg.y, f.z);
}
float hash31(vec3 p3) {
p3 = fract(p3 * 0.1031);
p3 += dot(p3, p3.yzx + 33.33);
return fract((p3.x + p3.y) * p3.z);
}
vec3 hash33(vec3 p3) {
p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
p3 += dot(p3, p3.yxz + 33.33);
return fract((p3.xxy + p3.yxx) * p3.zyx);
}
float fbm5(vec3 p) {
float v = 0.0;
float a = 0.52;
for (int i = 0; i < 5; i++) {
v += a * lutNoise3(p);
p = p * 2.04 + vec3(11.7, -7.3, 19.1);
a *= 0.5;
}
return v;
}
float fbm3(vec3 p) {
float v = 0.0;
float a = 0.55;
for (int i = 0; i < 3; i++) {
v += a * lutNoise3(p);
p = p * 2.08 + vec3(-5.1, 13.7, 9.3);
a *= 0.5;
}
return v;
}
float ridged4(vec3 p) {
float v = 0.0;
float a = 0.52;
float w = 1.0;
for (int i = 0; i < 4; i++) {
float n = 1.0 - abs(lutNoise3(p) * 2.0 - 1.0);
n = n * n * w;
w = clamp(n * 1.85, 0.15, 1.0);
v += n * a;
p = p * 2.12 + vec3(7.3, 15.1, -11.9);
a *= 0.5;
}
return v;
}
vec2 intersectSphere(vec3 ro, vec3 rd, vec3 center, float radius) {
vec3 oc = ro - center;
float b = dot(oc, rd);
float c = dot(oc, oc) - radius * radius;
float h = b * b - c;
if (h < 0.0) return vec2(-1.0);
float sh = sqrt(h);
return vec2(-b - sh, -b + sh);
}
vec3 toPlanetSpace(vec3 nWorld) {
vec3 p = nWorld;
p.yz = rot2(uEarthLatTilt - 0.56) * p.yz;
p.xz = rot2(uEarthLonOffset) * p.xz;
return p;
}
vec2 sampleEarthGeo(vec3 p) {
vec3 q = p * 3.35;
vec3 warp = vec3(
lutNoise3(q * 0.95 + vec3(1.4, -2.1, 0.7)),
lutNoise3(q * 0.95 + vec3(-3.2, 1.9, 2.6)),
lutNoise3(q * 0.95 + vec3(2.8, 0.5, -1.7))
) - 0.5;
float baseCont = fbm5(q + warp * 1.15);
float coastDetail = (lutNoise3(p * 24.0 + warp * 2.2) - 0.5) * 0.085
+ (lutNoise3(p * 64.0 + warp * 1.4) - 0.5) * 0.044
+ (lutNoise3(p * 145.0) - 0.5) * 0.022
+ (lutNoise3(p * 290.0) - 0.5) * 0.011;
float rightContinent = smoothstep(-0.04, 0.30, p.x) * 0.185;
float leftOceanBasin = exp(-dot(p.xy - vec2(-0.24, 0.54), p.xy - vec2(-0.24, 0.54)) * 13.5) * 0.235;
float leftCordillera = exp(-dot(p.xy - vec2(-0.46, 0.34), p.xy - vec2(-0.46, 0.34)) * 15.0) * 0.215;
float centerPeninsula = exp(-dot(p.xy - vec2(-0.04, 0.36), p.xy - vec2(-0.04, 0.36)) * 18.0) * 0.165;
float elev = baseCont + coastDetail + rightContinent + leftCordillera + centerPeninsula - leftOceanBasin;
float mountains = ridged4(p * 9.5 + warp * 1.5) * 0.78 + ridged4(p * 34.0) * 0.22;
return vec2(elev, mountains);
}
float sampleCloudDeck(vec3 p, float t) {
vec3 cp = p;
cp.xz = rot2(t * 0.0085) * cp.xz;
vec3 v1 = safeNorm(vec3(-0.34, 0.44, 0.83));
vec3 v2 = safeNorm(vec3(0.28, 0.62, 0.73));
float d1 = length(cp - v1);
float swirl1 = exp(-d1 * d1 * 24.0) * 2.40;
vec3 rel1 = cp - v1;
rel1.xy = rot2(swirl1) * rel1.xy;
vec3 sp1 = v1 + rel1;
float d2 = length(cp - v2);
float swirl2 = exp(-d2 * d2 * 20.0) * -2.05;
vec3 rel2 = sp1 - v2;
rel2.xy = rot2(swirl2) * rel2.xy;
vec3 sp = v2 + rel2;
vec3 stretched = vec3(sp.x * 3.6, sp.y * 6.2, sp.z * 3.6);
vec3 flow = vec3(
lutNoise3(stretched * 1.15 + vec3(4.1, 1.3, -2.7)),
lutNoise3(stretched * 1.15 + vec3(-1.9, 6.2, 3.4)),
lutNoise3(stretched * 1.15 + vec3(2.3, -4.8, 1.1))
) - 0.5;
float synoptic = fbm5(stretched + flow * 1.45);
float cumulus = lutNoise3(sp * 32.0 + flow * 2.5) * 0.45
+ lutNoise3(sp * 88.0 + flow * 1.6) * 0.30
+ lutNoise3(sp * 195.0) * 0.16
+ lutNoise3(sp * 380.0) * 0.09;
float cirrus = fbm3(vec3(sp.x * 10.5, sp.y * 22.0, sp.z * 10.5) + flow * 2.8);
float cycloneArm = (exp(-d1 * d1 * 22.0) + exp(-d2 * d2 * 18.0) * 0.75) * 0.13;
float deck = smoothstep(0.55, 0.74, synoptic + (cumulus - 0.48) * 0.32 + cycloneArm);
float wisps = smoothstep(0.64, 0.86, cirrus) * 0.28;
return clamp(deck + wisps * (1.0 - deck * 0.72), 0.0, 1.0);
}
vec2 hash22(vec2 p) {
vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
p3 += dot(p3, p3.yzx + 33.33);
return fract((p3.xx + p3.yz) * p3.zy);
}
vec3 sampleCityLights(vec3 p, float elev, float landMask, float polarIce) {
if (landMask < 0.08 || polarIce > 0.85) return vec3(0.0);
float coastCorridor = smoothstep(0.495, 0.522, elev) * (1.0 - smoothstep(0.555, 0.70, elev));
float lowland = 1.0 - smoothstep(0.59, 0.76, elev);
float latBelt = 1.0 - smoothstep(0.72, 0.90, abs(p.y));
float habitable = landMask * (1.0 - polarIce) * latBelt * (0.34 * lowland + 1.15 * coastCorridor);
if (habitable < 0.02) return vec3(0.0);
float latRad = asin(clamp(p.y, -0.999, 0.999));
float lonRad = atan(p.x, p.z);
vec2 geoUv = vec2(lonRad * max(0.35, cos(latRad)), latRad);
float megaRegion = smoothstep(0.35, 0.68, fbm3(p * 5.8 + vec3(2.1, -1.7, 3.3)));
vec3 wCity = vec3(
lutNoise3(p * 12.5 + vec3(2.4, -1.3, 4.1)),
lutNoise3(p * 12.5 + vec3(-3.1, 2.7, -1.8)),
lutNoise3(p * 12.5 + vec3(1.5, -4.2, 2.2))
) - 0.5;
vec2 uvWarp = geoUv + wCity.xy * 0.012;
vec2 sp1 = uvWarp * 40.0;
vec2 gi1 = floor(sp1);
vec2 gf1 = fract(sp1);
float metroCores = 0.0;
float metroSprawl = 0.0;
for (int dy = -1; dy <= 1; dy++) {
for (int dx = -1; dx <= 1; dx++) {
vec2 off = vec2(float(dx), float(dy));
vec2 cell = gi1 + off;
vec2 rnd = hash22(cell);
float w = smoothstep(0.48, 0.95, rnd.x);
if (w > 0.01) {
vec2 jitter = hash22(cell + vec2(19.3, 7.1));
vec2 d = off + (0.15 + 0.70 * jitter) - gf1;
float d2 = dot(d, d);
float w2 = w * w;
metroCores += exp(-d2 * 165.0) * w2;
metroSprawl += exp(-d2 * 28.0) * w2 * 0.52;
}
}
}
vec2 sp2 = geoUv * 108.0;
vec2 gi2 = floor(sp2);
vec2 gf2 = fract(sp2);
float townPinpoints = 0.0;
for (int dy = -1; dy <= 1; dy++) {
for (int dx = -1; dx <= 1; dx++) {
vec2 off = vec2(float(dx), float(dy));
vec2 cell = gi2 + off;
vec2 rnd = hash22(cell + vec2(53.7, 29.1));
float w = smoothstep(0.56, 0.96, rnd.x);
if (w > 0.01) {
vec2 jitter = hash22(cell + vec2(11.4, 41.9));
vec2 d = off + (0.16 + 0.68 * jitter) - gf2;
float d2 = dot(d, d);
townPinpoints += exp(-d2 * 185.0) * w;
}
}
}
float roadRidgeA = 1.0 - abs(lutNoise3(p * 24.0 + wCity * 2.2) * 2.0 - 1.0);
float roadRidgeB = 1.0 - abs(lutNoise3(p * 39.0 - wCity * 1.9 + vec3(5.2, -3.1, 2.8)) * 2.0 - 1.0);
float highwayWeb = (safePow(roadRidgeA, 11.0) * 0.62 + safePow(roadRidgeB, 13.0) * 0.42)
* smoothstep(0.32, 0.68, megaRegion);
float coastChain = coastCorridor
* smoothstep(0.46, 0.76, lutNoise3(p * 48.0 + wCity * 1.6))
* (0.35 + 0.65 * megaRegion) * 0.58;
float streetSparkle = 0.36
+ safePow(lutNoise3(p * 195.0), 1.8) * 0.82
+ safePow(lutNoise3(p * 390.0), 2.4) * 1.35;
float sprawlLayer = (metroSprawl + highwayWeb + coastChain) * streetSparkle;
float coreLayer = metroCores * 1.65 + townPinpoints * (0.45 + 0.75 * megaRegion) * 0.95;
float cityIntensity = habitable * (0.24 + 0.92 * megaRegion) * (coreLayer + sprawlLayer);
cityIntensity = min(cityIntensity, 1.45);
vec3 suburbanCol = vec3(1.00, 0.54, 0.13);
vec3 coreCol = vec3(1.00, 0.89, 0.62);
float coreMix = clamp(metroCores * 1.35 + townPinpoints * 0.40, 0.0, 1.0);
vec3 col = mix(suburbanCol, coreCol, coreMix);
return col * cityIntensity;
}
vec3 evalPinpointStars(vec3 rd, float pixelRad) {
vec3 dir = rd;
dir.xz = rot2(uEarthLonOffset * 0.18) * dir.xz;
dir.yz = rot2(uEarthLatTilt * 0.15) * dir.yz;
vec3 stars = vec3(0.0);
for (int layer = 0; layer < 3; layer++) {
float scale = layer == 0 ? 190.0 : (layer == 1 ? 115.0 : 62.0);
float prob = layer == 0 ? 0.86 : (layer == 1 ? 0.92 : 0.965);
float lumMul = layer == 0 ? 0.42 : (layer == 1 ? 0.85 : 1.55);
vec3 p = dir * scale;
vec3 cell = floor(p);
vec3 f = fract(p) - 0.5;
vec3 rnd = hash33(cell + float(layer) * 41.7);
if (rnd.x > prob) {
vec3 starOffset = (rnd - 0.5) * 0.68;
float distCell = length(f - starOffset);
float angDist = distCell / scale;
float starRad = max(pixelRad * (layer == 2 ? 1.15 : 0.82), 0.00022);
float airy = exp(-(angDist * angDist) / (starRad * starRad * 0.62));
vec3 sCol = mix(vec3(0.68, 0.82, 1.08), vec3(1.06, 0.86, 0.64), rnd.y);
float mag = safePow(fract(rnd.z * 17.3), 2.1);
float twinkle = 0.90 + 0.10 * sin(uTime * (0.9 + rnd.z * 1.4) + rnd.y * 25.0);
stars += sCol * airy * (0.28 + mag * lumMul) * twinkle;
}
}
float galPlane = exp(-pow(dot(dir, safeNorm(vec3(0.28, 0.86, -0.42))) * 4.5, 2.0));
float dust = fbm3(dir * 5.2) * galPlane * 0.012;
stars += vec3(0.45, 0.58, 0.85) * dust;
return stars;
}
float hgPhase(float cosTheta, float g) {
float g2 = g * g;
float denom = max(0.001, 1.0 + g2 - 2.0 * g * cosTheta);
return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
}
float ggxSpec(vec3 N, vec3 V, vec3 L, float roughness) {
vec3 H = safeNorm(L + V);
float ndh = max(dot(N, H), 0.0);
float ndv = max(dot(N, V), 0.001);
float ndl = max(dot(N, L), 0.0);
float a = roughness * roughness;
float a2 = a * a;
float dDenom = ndh * ndh * (a2 - 1.0) + 1.0;
float D = a2 / max(0.0001, PI * dDenom * dDenom);
float k = (roughness + 1.0);
k = (k * k) * 0.125;
float gv = ndv / (ndv * (1.0 - k) + k);
float gl = ndl / (ndl * (1.0 - k) + k);
float F = 0.02 + 0.98 * safePow(1.0 - max(dot(H, V), 0.0), 5.0);
return (D * gv * gl * F) / max(0.001, 4.0 * ndv * max(ndl, 0.001));
}
void main() {
vec2 ndc = vUv * 2.0 - 1.0;
float aspect = uResolution.x / max(1.0, uResolution.y);
vec3 rd = safeNorm(
uCamForward +
uCamRight * (ndc.x * aspect * uTanHalfFov) +
uCamUp * (ndc.y * uTanHalfFov)
);
vec3 ro = uCamPos;
vec3 L = safeNorm(uSunDir);
float pixelRad = (2.0 * uTanHalfFov) / max(1.0, uResolution.y);
vec2 hitAtmo = intersectSphere(ro, rd, EARTH_CENTER, R_ATMO);
vec2 hitCloud = intersectSphere(ro, rd, EARTH_CENTER, R_CLOUD);
vec2 hitEarth = intersectSphere(ro, rd, EARTH_CENTER, R_EARTH);
bool hitsPlanet = hitEarth.x > 0.0;
vec3 color = vec3(0.0);
if (!hitsPlanet) {
color = evalPinpointStars(rd, pixelRad);
}
if (hitsPlanet) {
vec3 surfWorld = ro + rd * hitEarth.x;
vec3 N = safeNorm(surfWorld - EARTH_CENTER);
vec3 V = -rd;
vec3 pPlanet = toPlanetSpace(N);
vec2 geo = sampleEarthGeo(pPlanet);
float elev = geo.x;
float mtn = geo.y;
float lat = abs(pPlanet.y);
float landMask = smoothstep(0.494, 0.506, elev);
float shelfMask = smoothstep(0.435, 0.497, elev) * (1.0 - landMask);
vec3 deepOcean = vec3(0.007, 0.028, 0.088);
vec3 midOcean = vec3(0.011, 0.056, 0.145);
vec3 shelfCol = vec3(0.022, 0.175, 0.275);
float bathymetry = smoothstep(0.32, 0.48, elev);
vec3 oceanAlbedo = mix(mix(deepOcean, midOcean, bathymetry), shelfCol, shelfMask);
float moisture = fbm3(pPlanet * 3.8 + vec3(-4.2, 1.5, 2.8));
float aridBelt = smoothstep(0.06, 0.44, 1.0 - abs(lat - 0.28) * 3.1) * smoothstep(0.36, 0.64, 1.0 - moisture);
vec3 lushForest = vec3(0.042, 0.125, 0.055);
vec3 boreal = vec3(0.072, 0.115, 0.062);
vec3 steppe = vec3(0.185, 0.195, 0.105);
vec3 desert = vec3(0.455, 0.345, 0.205);
vec3 alpineRock = vec3(0.285, 0.275, 0.265);
vec3 snowCap = vec3(0.84, 0.89, 0.95);
vec3 landAlbedo = mix(lushForest, boreal, smoothstep(0.34, 0.62, lat));
landAlbedo = mix(landAlbedo, steppe, smoothstep(0.51, 0.59, elev));
landAlbedo = mix(landAlbedo, desert, aridBelt * 0.86);
float highland = smoothstep(0.60, 0.78, elev + mtn * 0.24);
landAlbedo = mix(landAlbedo, alpineRock, highland);
landAlbedo = mix(landAlbedo, snowCap, smoothstep(0.74, 0.86, elev + mtn * 0.30));
float polarIce = smoothstep(0.75, 0.87, lat + (elev - 0.5) * 0.14);
landAlbedo = mix(landAlbedo, snowCap, polarIce);
vec3 albedo = mix(oceanAlbedo, landAlbedo, landMask);
float eps = 0.0026;
vec3 tU = safeNorm(cross(abs(N.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), N));
vec3 tV = cross(N, tU);
vec3 pU = toPlanetSpace(safeNorm(N + tU * eps));
vec3 pV = toPlanetSpace(safeNorm(N + tV * eps));
float hC = elev + mtn * 0.34;
float hU = sampleEarthGeo(pU).x + sampleEarthGeo(pU).y * 0.34;
float hV = sampleEarthGeo(pV).x + sampleEarthGeo(pV).y * 0.34;
vec3 landN = safeNorm(N - (tU * (hU - hC) + tV * (hV - hC)) * 46.0);
float waveU = (lutNoise3(pPlanet * 290.0 + vec3(uSlowTime * 0.05, 0.0, 0.0)) - 0.5) * 0.045;
float waveV = (lutNoise3(pPlanet * 290.0 + vec3(13.7, uSlowTime * 0.04, 7.1)) - 0.5) * 0.045;
vec3 oceanN = safeNorm(N + tU * waveU + tV * waveV);
vec3 surfN = safeNorm(mix(oceanN, landN, landMask));
float ndlGeom = dot(N, L);
float ndl = dot(surfN, L);
float cloudShadow = 0.0;
float shadowFade = smoothstep(-0.16, -0.015, ndlGeom);
if (shadowFade > 0.001) {
vec2 shHit = intersectSphere(surfWorld, L, EARTH_CENTER, R_CLOUD);
if (shHit.y > 0.0) {
vec3 shCloudN = safeNorm((surfWorld + L * shHit.y) - EARTH_CENTER);
float shDens = sampleCloudDeck(toPlanetSpace(shCloudN), uSlowTime);
cloudShadow = shDens * 0.88 * shadowFade;
}
}
float sunVis = smoothstep(-0.045, 0.13, ndlGeom);
float grazing = 1.0 - smoothstep(0.0, 0.28, max(ndlGeom, 0.0));
vec3 sunTransmittance = mix(vec3(1.0, 0.97, 0.92), vec3(1.16, 0.40, 0.12), grazing * grazing);
float diff = max(ndl, 0.0) * sunVis * (1.0 - cloudShadow);
vec3 skyFill = vec3(0.08, 0.17, 0.34) * smoothstep(-0.01, 0.20, ndlGeom) * 0.22;
float oceanMask = (1.0 - landMask) * (1.0 - polarIce * 0.85);
float glintTight = ggxSpec(oceanN, V, L, 0.18);
float glintBroad = ggxSpec(oceanN, V, L, 0.34) * 0.68;
float glintMask = oceanMask * sunVis * (1.0 - cloudShadow * 0.96);
vec3 oceanGlint = sunTransmittance * (glintTight * 1.45 + glintBroad * 1.25) * glintMask * (2.35 + uLimbBoost * 0.38);
oceanGlint = min(oceanGlint, vec3(2.25));
vec3 surfaceCol = albedo * (sunTransmittance * diff * 2.35 + skyFill) + oceanGlint;
float sunsetBand = exp(-pow((ndlGeom + 0.008) * 16.0, 2.0));
surfaceCol += albedo * vec3(1.25, 0.38, 0.11) * sunsetBand * 0.30 * (1.0 - cloudShadow * 0.65);
float nightMask = 1.0 - smoothstep(-0.10, 0.03, ndlGeom);
vec3 cityLights = vec3(0.0);
if (nightMask > 0.02) {
cityLights = sampleCityLights(pPlanet, elev, landMask, polarIce) * nightMask * (1.45 + uCityBoost * 0.95);
}
vec3 nightFloor = mix(vec3(0.0007, 0.0014, 0.0034), vec3(0.0016, 0.0023, 0.0038), landMask) * nightMask;
surfaceCol += nightFloor + cityLights;
if (hitCloud.x > 0.0 && hitCloud.x < hitEarth.x) {
vec3 cloudWorld = ro + rd * hitCloud.x;
vec3 cN = safeNorm(cloudWorld - EARTH_CENTER);
vec3 cp = toPlanetSpace(cN);
float cDens = sampleCloudDeck(cp, uSlowTime);
if (cDens > 0.012) {
vec3 cpSun = toPlanetSpace(safeNorm(cN + L * 0.013));
float cDensSun = sampleCloudDeck(cpSun, uSlowTime);
float selfShade = clamp(1.0 - (cDensSun - cDens) * 1.65, 0.38, 1.18);
float cNdl = dot(cN, L);
float cSunVis = smoothstep(-0.065, 0.14, cNdl);
float cGrazing = 1.0 - smoothstep(0.0, 0.32, max(cNdl, 0.0));
vec3 cSunTint = mix(vec3(0.99, 0.98, 0.96), vec3(1.22, 0.44, 0.14), cGrazing * cGrazing);
vec3 cloudLit = cSunTint * (0.24 + 0.96 * max(cNdl, 0.0)) * cSunVis * selfShade * 1.32;
vec3 cloudAmb = vec3(0.06, 0.12, 0.24) * smoothstep(-0.08, 0.16, cNdl) * 0.24;
vec3 cityDiffusion = cityLights * 0.30 * cDens;
vec3 stormGlow = vec3(0.0);
float cNight = 1.0 - smoothstep(-0.12, 0.02, cNdl);
if (cNight > 0.05 && cDens > 0.38 && uStormFlash > 0.02) {
vec3 flashCenter = safeNorm(vec3(
0.24 + 0.18 * sin(uStormSeed * 3.7),
0.80 + 0.06 * cos(uStormSeed * 5.3),
0.50 + 0.10 * sin(uStormSeed * 2.1)
));
float flashDist = length(cp - flashCenter);
float cellFlash = exp(-flashDist * flashDist * 380.0) * smoothstep(0.36, 0.74, cDens);
stormGlow = vec3(0.80, 0.92, 1.42) * cellFlash * uStormFlash * cNight * 2.6;
}
vec3 cloudCol = cloudLit + cloudAmb + cityDiffusion + stormGlow;
float cloudAlpha = clamp(cDens * 0.90, 0.0, 0.94);
surfaceCol = mix(surfaceCol, cloudCol, cloudAlpha);
}
}
color = surfaceCol;
}
if (hitAtmo.y > 0.0) {
float tStart = max(0.0, hitAtmo.x);
float tEnd = hitsPlanet ? min(hitEarth.x, hitAtmo.y) : hitAtmo.y;
if (tEnd > tStart) {
const int ATMO_STEPS = 9;
float stepLen = (tEnd - tStart) / float(ATMO_STEPS);
float cosTheta = dot(rd, L);
float phaseR = 0.0596831 * (1.0 + cosTheta * cosTheta);
float phaseM = hgPhase(cosTheta, 0.76);
float H_R = 0.33;
float H_M = 0.135;
vec3 betaR = vec3(0.115, 0.275, 0.695);
float betaM = 0.12;
vec3 trayTint = mix(vec3(1.0), mix(vec3(1.0), uTintColor * 1.18, 0.62), uTintStrength);
vec3 sumR = vec3(0.0);
vec3 sumM = vec3(0.0);
vec3 sumAirglow = vec3(0.0);
vec3 sumAurora = vec3(0.0);
float optDepthR = 0.0;
float optDepthM = 0.0;
for (int i = 0; i < ATMO_STEPS; i++) {
float tMid = tStart + (float(i) + 0.5) * stepLen;
vec3 samplePos = ro + rd * tMid;
vec3 rel = samplePos - EARTH_CENTER;
float r = length(rel);
float h = max(0.0, r - R_EARTH);
vec3 nDir = rel / max(0.001, r);
float densR = exp(-h / H_R) * stepLen;
float densM = exp(-h / H_M) * stepLen;
optDepthR += densR;
optDepthM += densM;
float sunCos = dot(nDir, L);
float sunPathScale = 1.0 / max(0.06, sunCos + 0.22);
float sunVis = smoothstep(-0.11, 0.13, sunCos);
if (sunVis > 0.002) {
float sunOptR = exp(-h / H_R) * H_R * sunPathScale * 1.38;
float sunOptM = exp(-h / H_M) * H_M * sunPathScale * 1.15;
vec3 tau = betaR * (optDepthR + sunOptR) + vec3(betaM * 1.15) * (optDepthM + sunOptM);
vec3 atten = exp(-tau) * sunVis;
sumR += densR * atten;
sumM += densM * atten;
}
float hGreen = (h - 0.62) / 0.056;
float greenShell = exp(-hGreen * hGreen);
float hRed = (h - 1.12) / 0.165;
float redShell = exp(-hRed * hRed);
float viewGrazing = 1.0 - smoothstep(0.14, 0.46, abs(dot(nDir, rd)));
float airglowMask = (1.0 - smoothstep(-0.10, 0.20, sunCos)) * (hitsPlanet ? viewGrazing : 1.0);
if (airglowMask > 0.01) {
vec3 greenAirglowCol = vec3(0.32, 1.12, 0.44) * mix(vec3(1.0), trayTint, 0.45);
vec3 crimsonFRegionCol = vec3(0.76, 0.18, 0.52) * mix(vec3(1.0), trayTint, 0.55);
sumAirglow += (greenAirglowCol * greenShell * 0.078 + crimsonFRegionCol * redShell * 0.017)
* airglowMask * stepLen;
float hAur = smoothstep(0.28, 0.58, h) * (1.0 - smoothstep(0.84, 1.48, h));
float horizonOnly = hitsPlanet ? (1.0 - smoothstep(0.06, 0.24, abs(dot(nDir, rd)))) : 1.0;
if (hAur > 0.01 && horizonOnly > 0.02) {
vec3 pAur = toPlanetSpace(nDir);
float ovalDist = abs(pAur.y - 0.90 - sin(pAur.x * 6.5 + uSlowTime * 0.14) * 0.032);
float ovalMask = exp(-ovalDist * ovalDist * 420.0) * smoothstep(0.08, 0.34, pAur.x);
if (ovalMask > 0.02) {
float curtainWave = fbm3(vec3(pAur.x * 24.0 + uSlowTime * 0.16, pAur.z * 24.0 - uSlowTime * 0.10, 1.3));
float rays = smoothstep(0.42, 0.78, curtainWave);
float altFrac = clamp((h - 0.28) / 1.10, 0.0, 1.0);
vec3 aurCol = mix(vec3(0.14, 1.38, 0.58), vec3(0.68, 0.20, 1.15), smoothstep(0.32, 0.84, altFrac));
aurCol *= mix(vec3(1.0), trayTint, 0.50);
sumAurora += aurCol * hAur * ovalMask * rays * airglowMask * horizonOnly * stepLen * 0.38;
}
}
}
}
vec3 rayleighScatter = sumR * betaR * phaseR * 8.6 * mix(vec3(1.0), trayTint, 0.42);
vec3 mieScatter = sumM * vec3(1.02, 0.94, 0.84) * betaM * phaseM * 5.4;
vec3 viewTransmittance = exp(-(betaR * optDepthR * 0.42 + vec3(betaM) * optDepthM * 0.36));
float limbGain = 1.0 + uLimbBoost * 0.55;
float airglowGain = 1.0 + uAirglowBoost * 0.85;
float auroraGain = 0.55 + uAuroraBoost * 1.15;
vec3 scatterTotal = (rayleighScatter + mieScatter) * limbGain
+ sumAirglow * airglowGain
+ sumAurora * auroraGain;
color = color * viewTransmittance + scatterTotal;
}
}
if (uStageRig > 2.5) {
color *= 0.90;
} else if (uStageRig > 0.5 && uStageRig < 1.5) {
color *= 1.06;
}
color = max(color, vec3(0.0));
if (any(isnan(color)) || any(isinf(color))) {
color = vec3(0.0);
}
gl_FragColor = vec4(color, 1.0);
}`,o=`precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uBands[32];
uniform float uActivity;
uniform float uFluxPulse;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform float uStageRig;
float sampleBand(float u) {
float fIdx = clamp(u, 0.0, 1.0) * 31.0;
int i0 = int(floor(fIdx));
int i1 = min(31, i0 + 1);
float frac = fract(fIdx);
float v0 = 0.0;
float v1 = 0.0;
for (int i = 0; i < 32; i++) {
if (i == i0) v0 = uBands[i];
if (i == i1) v1 = uBands[i];
}
return mix(v0, v1, frac);
}
void main() {
vec2 uv = vUv;
vec3 bg = vec3(0.009, 0.014, 0.024);
float glassSheen = smoothstep(0.72, 1.0, uv.y) * 0.028 + (1.0 - smoothstep(0.0, 0.16, uv.y)) * 0.012;
bg += vec3(0.24, 0.48, 0.76) * glassSheen;
vec3 baseCyan = vec3(0.34, 0.78, 0.98);
vec3 baseAmber = vec3(1.00, 0.76, 0.38);
vec3 accent = mix(baseCyan, mix(baseCyan, uTintColor * 1.12, 0.72), uTintStrength);
float edgeX = min(uv.x, 1.0 - uv.x);
float edgeY = min(uv.y, 1.0 - uv.y);
float innerFrame = (1.0 - smoothstep(0.0, 0.005, edgeX)) + (1.0 - smoothstep(0.0, 0.055, edgeY));
bg += accent * clamp(innerFrame, 0.0, 1.0) * 0.12;
float tickPhase = fract(uv.x * 56.0);
float tickLine = exp(-pow((tickPhase - 0.5) * 20.0, 2.0));
float majorTick = exp(-pow((fract(uv.x * 8.0) - 0.5) * 36.0, 2.0));
float topBand = smoothstep(0.78, 0.90, uv.y) * (1.0 - smoothstep(0.92, 0.98, uv.y));
float botBand = (1.0 - smoothstep(0.10, 0.22, uv.y)) * smoothstep(0.02, 0.08, uv.y);
float xMargin = smoothstep(0.025, 0.055, uv.x) * (1.0 - smoothstep(0.945, 0.975, uv.x));
float ticks = (tickLine * 0.42 + majorTick * 0.95) * (topBand + botBand) * xMargin;
float centerHairline = exp(-pow((uv.y - 0.50) * 72.0, 2.0)) * xMargin * 0.18;
float amp = sampleBand(uv.x);
float env = smoothstep(0.025, 0.095, uv.x) * (1.0 - smoothstep(0.905, 0.975, uv.x));
float wavePhase = uv.x * 30.0 - uTime * 2.1;
float carrier = sin(wavePhase) * 0.54 + sin(wavePhase * 1.85 + 1.1) * 0.30 + cos(wavePhase * 0.65 - uTime * 0.8) * 0.16;
float waveY = 0.50 + carrier * (0.065 + amp * 0.33) * env;
float dWave = abs(uv.y - waveY);
float barCell = fract(uv.x * 32.0);
float barGap = smoothstep(0.12, 0.24, barCell) * (1.0 - smoothstep(0.76, 0.88, barCell));
float barHalf = (0.03 + amp * 0.29) * env;
float barFill = (1.0 - smoothstep(0.0, barHalf + 0.015, abs(uv.y - 0.50))) * barGap * (0.14 + uActivity * 0.24);
float coreLine = exp(-dWave * dWave * 2800.0);
float haloLine = exp(-dWave * dWave * 260.0) * 0.26;
float sideGaugeL = exp(-pow((uv.x - 0.035) * 110.0, 2.0)) * smoothstep(0.20, 0.32, uv.y) * (1.0 - smoothstep(0.68, 0.80, uv.y));
float sideGaugeR = exp(-pow((uv.x - 0.965) * 110.0, 2.0)) * smoothstep(0.20, 0.32, uv.y) * (1.0 - smoothstep(0.68, 0.80, uv.y));
float rigScale = uStageRig > 2.5 ? 0.65 : 1.0;
float pulseLift = 0.88 + uActivity * 0.42 + uFluxPulse * 0.36;
vec3 col = bg;
col += accent * ticks * (0.36 + uFluxPulse * 0.26) * rigScale;
col += accent * centerHairline * rigScale;
col += accent * barFill * rigScale;
col += mix(accent, baseAmber, clamp(uFluxPulse * 0.42 + amp * 0.38, 0.0, 0.68)) * (coreLine * 0.96 + haloLine) * pulseLift * rigScale;
col += baseAmber * (sideGaugeL + sideGaugeR) * (0.48 + uFluxPulse * 0.38) * rigScale;
col = clamp(col, vec3(0.0), vec3(1.18));
if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
gl_FragColor = vec4(col, 1.0);
}`,u=`precision highp float;
varying vec2 vUv;
uniform vec3 uEarthshineCol;
uniform float uIntensity;
void main() {
vec2 p = abs(vUv * 2.0 - 1.0);
float corner = smoothstep(0.78, 1.0, p.x) * smoothstep(0.76, 1.0, p.y);
float mask = clamp(corner * 0.72, 0.0, 1.0);
if (mask < 0.002) discard;
vec3 arCoat = mix(vec3(0.28, 0.56, 0.86), vec3(0.56, 0.34, 0.74), smoothstep(0.80, 1.0, p.x));
vec3 col = mix(arCoat, uEarthshineCol, 0.45) * mask * uIntensity;
gl_FragColor = vec4(col, clamp(mask * 0.09 * uIntensity, 0.0, 0.11));
}`;function H(P,b,I){let W=P*0.5,j=I*0.5,U=Math.min(P,I)*0.24,$=new Q.Shape;$.moveTo(-W+U,-j),$.lineTo(W-U,-j),$.lineTo(W,-j+U),$.lineTo(W,j-U),$.lineTo(W-U,j),$.lineTo(-W+U,j),$.lineTo(-W,j-U),$.lineTo(-W,-j+U),$.closePath();let V=new Q.ExtrudeGeometry($,{depth:b,bevelEnabled:!0,bevelThickness:0.015,bevelSize:0.012,bevelSegments:2,curveSegments:1});return V.rotateX(-Math.PI*0.5),V.translate(0,-b*0.5,0),V.computeVertexNormals(),V}function UQ(P,b,I,W,j,U=!1){let $=[],V=[],Y=[],D=U?[{r:b,y:W},{r:b,y:I},{r:P+0.055,y:I-0.022},{r:P,y:I+0.032},{r:P,y:W}]:[{r:b,y:I},{r:b,y:W},{r:P+0.055,y:W+0.02},{r:P,y:W-0.032},{r:P,y:I}],K=D.length,J=j.length;for(let _=0;_<J;_++){let G=_/Math.max(1,J-1),F=j[_]*Math.PI/180,v=Math.sin(F),M=-Math.cos(F);for(let p=0;p<K;p++){let{r:w,y:f}=D[p];$.push(v*w,f,M*w),V.push(G*5,p/(K-1))}}for(let _=0;_<J-1;_++)for(let G=0;G<K-1;G++){let F=_*K+G,v=(_+1)*K+G,M=(_+1)*K+(G+1),p=_*K+(G+1);Y.push(F,v,M,F,M,p)}let S=new Q.BufferGeometry;return S.setAttribute("position",new Q.Float32BufferAttribute($,3)),S.setAttribute("uv",new Q.Float32BufferAttribute(V,2)),S.setIndex(Y),S.computeVertexNormals(),S}function PQ(P,b,I={}){let W=[],j=(BQ)=>{if(BQ)W.push(BQ);return BQ},U=I.renderer||null,$=U?Math.min(8,U.capabilities.getMaxAnisotropy()):4;P.background=new Q.Color(0),P.fog=null;let V=U?j(wQ(U)):null;P.environment=V?V.texture:b?.envRT?.texture||null;let Y=j(eQ(256)),D=j(new Q.BufferGeometry);D.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let K=new Q.Vector3(-0.73,0.315,-0.606).normalize(),J={uNoiseTex:{value:Y},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:2.5},uSlowTime:{value:0.9},uCamPos:{value:new Q.Vector3(0,0,0)},uCamForward:{value:new Q.Vector3(0,0,-1)},uCamRight:{value:new Q.Vector3(1,0,0)},uCamUp:{value:new Q.Vector3(0,1,0)},uTanHalfFov:{value:Math.tan(cQ.vFovDeg*Math.PI/360)},uSunDir:{value:K.clone()},uEarthLonOffset:{value:0},uEarthLatTilt:{value:0},uLimbBoost:{value:0},uAirglowBoost:{value:0},uCityBoost:{value:0},uAuroraBoost:{value:0},uStormFlash:{value:0},uStormSeed:{value:1.7},uStageRig:{value:0},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0}},S=j(new Q.ShaderMaterial({uniforms:J,vertexShader:zQ,fragmentShader:pQ,depthTest:!1,depthWrite:!1,toneMapped:!1})),_=new Q.Mesh(D,S);_.name="orbital-earth-optical-backdrop",_.frustumCulled=!1,_.renderOrder=-10,_.userData.aovHideInGeoPass=!0,P.add(_);let G=new Q.Group;G.name="iss-cupola-titanium-framing",P.add(G);let F=Y0(256,$);j(F.bumpMap),j(F.roughnessMap);let v=rQ(128,$);j(v.bumpMap),j(v.roughnessMap);let M=j(new Q.MeshStandardMaterial({color:2238774,metalness:0.42,roughness:0.64,bumpMap:F.bumpMap,bumpScale:0.01,roughnessMap:F.roughnessMap,envMapIntensity:0.36,side:Q.DoubleSide})),p=j(new Q.MeshStandardMaterial({color:3884889,metalness:0.8,roughness:0.34,bumpMap:F.bumpMap,bumpScale:0.005,envMapIntensity:0.68,side:Q.DoubleSide})),w=j(new Q.MeshStandardMaterial({color:2238774,metalness:0.24,roughness:0.78,bumpMap:F.bumpMap,bumpScale:0.008,envMapIntensity:0.24,side:Q.DoubleSide})),f=j(new Q.MeshStandardMaterial({color:1448740,metalness:0.14,roughness:0.78,bumpMap:v.bumpMap,bumpScale:0.014,roughnessMap:v.roughnessMap,envMapIntensity:0.48,side:Q.DoubleSide})),l=j(new Q.MeshStandardMaterial({color:6451332,metalness:0.86,roughness:0.28,envMapIntensity:0.9})),x=cQ.cupolaRadius,d=[-86,-74,-50,-25.2,25.2,50,74,86],g=Math.cos(25.2*Math.PI/180),c=j(UQ(x-0.1,x+0.58,-2.75,cQ.sillTopLipY,d,!1)),h=new Q.Mesh(c,M);h.name="cupola-lower-sill",G.add(h);let JQ=j(UQ(x-0.135,x-0.055,cQ.sillTopLipY-0.042,cQ.sillTopLipY+0.01,d,!1)),n=new Q.Mesh(JQ,w);n.name="cupola-lower-sill-bevel-trim",G.add(n);let X=j(UQ(x-0.14,x+0.36,-2.78,-1.965,d,!1)),Z=new Q.Mesh(X,f);Z.name="cupola-lower-carbon-liner",G.add(Z);let z=j(UQ(x-0.08,x+0.52,cQ.headerBottomLipY,2.95,d,!0)),L=new Q.Mesh(z,M);L.name="cupola-upper-header",G.add(L);let q=j(UQ(x-0.12,x-0.04,cQ.headerBottomLipY-0.01,cQ.headerBottomLipY+0.042,d,!0)),A=new Q.Mesh(q,w);A.name="cupola-upper-header-bevel-trim",G.add(A);let B=4.05,R=j(H(0.155,B,0.25)),k=j(H(0.068,B-0.06,0.28)),T=j(H(0.115,B-0.1,0.08)),y=cQ.mullionAzimuthsDeg,E=new Q.InstancedMesh(R,M,y.length),C=new Q.InstancedMesh(k,p,y.length),s=new Q.InstancedMesh(T,f,y.length);E.name="cupola-mullion-ribs",C.name="cupola-mullion-flanges",s.name="cupola-mullion-carbon-caps";let qQ=new Q.Matrix4,QQ=new Q.Quaternion,O=new Q.Vector3,m=new Q.Vector3(1,1,1),i=new Q.Euler,e=j(new Q.CylinderGeometry(0.026,0.03,0.026,6));e.rotateX(Math.PI*0.5);let XQ=[];for(let BQ=0;BQ<y.length;BQ++){let AQ=y[BQ]*Math.PI/180,VQ=Math.sin(AQ),kQ=-Math.cos(AQ),hQ=x-0.04;O.set(VQ*hQ,0.04,kQ*hQ),i.set(0.045*Math.cos(AQ),-AQ,-0.045*Math.sin(AQ),"YXZ"),QQ.setFromEuler(i),qQ.compose(O,QQ,m),E.setMatrixAt(BQ,qQ),O.set(VQ*(hQ-0.025),0.04,kQ*(hQ-0.025)),qQ.compose(O,QQ,m),C.setMatrixAt(BQ,qQ),O.set(VQ*(hQ-0.115),0.04,kQ*(hQ-0.115)),qQ.compose(O,QQ,m),s.setMatrixAt(BQ,qQ);for(let N=0;N<5;N++){let t=-1.42+N*0.72,HQ=hQ-0.158-t*0.042;XQ.push({x:VQ*HQ,y:t,z:kQ*HQ,ang:AQ})}}let $Q=-(x-0.1)*g;for(let BQ of[-2.08,-1.78,-1.46,1.46,1.78,2.08])XQ.push({x:BQ,y:-1.835,z:$Q+0.018,ang:0});E.instanceMatrix.needsUpdate=!0,C.instanceMatrix.needsUpdate=!0,s.instanceMatrix.needsUpdate=!0,E.computeBoundingSphere(),C.computeBoundingSphere(),s.computeBoundingSphere(),G.add(E,C,s);let a=new Q.InstancedMesh(e,l,XQ.length);a.name="cupola-recessed-fasteners";for(let BQ=0;BQ<XQ.length;BQ++){let AQ=XQ[BQ];O.set(AQ.x,AQ.y,AQ.z),i.set(0,-AQ.ang,0),QQ.setFromEuler(i),qQ.compose(O,QQ,m),a.setMatrixAt(BQ,qQ)}a.instanceMatrix.needsUpdate=!0,a.computeBoundingSphere(),G.add(a);let ZQ={uEarthshineCol:{value:new Q.Color(5416703)},uIntensity:{value:0.58}},IQ=j(new Q.ShaderMaterial({uniforms:ZQ,vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:u,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.FrontSide})),SQ=[{a0:-25,a1:25},{a0:-49.8,a1:-25.4},{a0:25.4,a1:49.8}];for(let BQ=0;BQ<SQ.length;BQ++){let AQ=SQ[BQ],VQ=(AQ.a0+AQ.a1)*0.5*Math.PI/180,kQ=(AQ.a1-AQ.a0)*Math.PI/180,hQ=2*(x-0.02)*Math.sin(kQ*0.5),N=cQ.headerBottomLipY-cQ.sillTopLipY,t=j(new Q.PlaneGeometry(hQ,N,1,1)),HQ=new Q.Mesh(t,IQ),tQ=(x-0.02)*Math.cos(kQ*0.5);HQ.position.set(Math.sin(VQ)*tQ,0.03,-Math.cos(VQ)*tQ),HQ.rotation.y=-VQ,HQ.renderOrder=4,HQ.userData.aovHideInGeoPass=!0,HQ.name=`cupola-glass-ar-corner-${BQ}`,G.add(HQ)}let MQ=new Float32Array(cQ.sillHarmonicBandCount);MQ.fill(0.09);let uQ=2.52,dQ=cQ.avionicsTopY-cQ.avionicsBottomY,yQ=(cQ.avionicsTopY+cQ.avionicsBottomY)*0.5,oQ=$Q+0.032,Z0=j(H(uQ+0.095,dQ+0.068,0.036)),bQ=new Q.Mesh(Z0,p);bQ.position.set(0,yQ,oQ-0.018),bQ.rotation.x=-0.06,bQ.name="cupola-sill-avionics-bezel",G.add(bQ);let X0={uTime:{value:0},uBands:{value:MQ},uActivity:{value:0.15},uFluxPulse:{value:0},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uStageRig:{value:0}},iQ=j(new Q.ShaderMaterial({uniforms:X0,vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:o,toneMapped:!1})),xQ=j(new Q.PlaneGeometry(uQ,dQ,1,1)),YQ=new Q.Mesh(xQ,iQ);YQ.position.set(0,yQ,oQ+0.022),YQ.rotation.x=-0.06,YQ.renderOrder=5,YQ.name="cupola-sill-avionics-display",G.add(YQ);let KQ=new Q.DirectionalLight(4949448,0.34);KQ.position.set(-4.5,-7.5,-4),P.add(KQ);let fQ=new Q.DirectionalLight(16110244,0.64);fQ.position.set(-9,2.2,-5),P.add(fQ);let lQ=new Q.PointLight(9283272,1.15,18,1.4);lQ.position.set(0.3,-0.35,1.8),P.add(lQ);let sQ=new Q.HemisphereLight(4611458,3300238,0.58);P.add(sQ);let $0=new Q.Vector3,aQ=new Q.Vector3,OQ=new Q.Vector3,jQ=new Q.Vector3,mQ=new Q.Vector3,GQ=new Q.Color(16777215),r={orbitYaw:0,orbitPitch:0,earthLonOffset:0,earthLatTilt:0,camX:0,camY:0,camZ:0,cupolaClearance:cQ.cupolaRadius,sillHeightRatio:cQ.avionicsHeightRatio,unobstructedCenterRatio:cQ.unobstructedCenterRatio43,hasClutterMeshes:!1,limbBoost:0,airglowBoost:0,cityRadianceBoost:0,auroraBoost:0,stormFlash:0,sillMeanLevel:0.09};return{scaleTier:V0.TIER_1_COSMIC,vFovDeg:cQ.vFovDeg,initialTime:2.8,exposure:1.06,chromatic:0.0005,vignette:0.18,grain:0.009,anamorphic:0.08,anamorphicTint:7258879,gradeSat:1.06,bloom:{threshold:1.22,strength:0.34,radius:0.34},cameraConfig:{baseDist:5.6,heroHalfWidth:4.2,margin:1.04,minFactor:0.96,maxFactor:1.12},update({ballistics:BQ,camera:AQ,yaw:VQ,pitch:kQ,aspect:hQ,dt:N,stageRig:t,audioData:HQ,colorTintHex:tQ,colorTintStrength:nQ,resolutionWidth:WQ,resolutionHeight:RQ}){let J0=Number(t)||0,TQ=_Q(BQ,J0),Q0=gQ(VQ,kQ,BQ.slowTime,hQ);if(AQ.position.set(Q0.camX,Q0.camY,Q0.camZ),$0.set(Q0.targetX,Q0.targetY,Q0.targetZ),AQ.lookAt($0),AQ.updateMatrixWorld(!0),aQ.set(0,0,-1).transformDirection(AQ.matrixWorld).normalize(),OQ.set(1,0,0).transformDirection(AQ.matrixWorld).normalize(),jQ.set(0,1,0).transformDirection(AQ.matrixWorld).normalize(),J0===2)mQ.set(-0.79,0.23,-0.57).normalize();else if(J0===1)mQ.set(-0.65,0.37,-0.66).normalize();else mQ.copy(K);let C0=tQ&&nQ>0.001?LQ(nQ,0,0.85):0;if(C0>0.001)GQ.set(tQ);else GQ.setHex(16777215);let D0=Math.max(64,Number(WQ)||1600),F0=Math.max(64,Number(RQ)||1200);J.uResolution.value.set(D0,F0),J.uTime.value=BQ.time,J.uSlowTime.value=BQ.slowTime,J.uCamPos.value.copy(AQ.position),J.uCamForward.value.copy(aQ),J.uCamRight.value.copy(OQ),J.uCamUp.value.copy(jQ),J.uTanHalfFov.value=Math.tan((AQ.fov||cQ.vFovDeg)*Math.PI/360),J.uSunDir.value.copy(mQ),J.uEarthLonOffset.value=Q0.earthLonOffset,J.uEarthLatTilt.value=Q0.earthLatTilt,J.uLimbBoost.value=TQ.limbBoost,J.uAirglowBoost.value=TQ.airglowBoost,J.uCityBoost.value=TQ.cityRadianceBoost,J.uAuroraBoost.value=TQ.auroraBoost,J.uStormFlash.value=TQ.stormFlash,J.uStormSeed.value=BQ.lightningSeed||1.7,J.uStageRig.value=J0,J.uTintColor.value.copy(GQ),J.uTintStrength.value=C0;let FQ=DQ({smoothBuf:MQ,audioData:HQ,ballistics:BQ,dt:N,simTime:BQ.simTime});X0.uTime.value=BQ.simTime,X0.uActivity.value=TQ.sillActivity,X0.uFluxPulse.value=TQ.sillPulse,X0.uTintColor.value.copy(GQ),X0.uTintStrength.value=C0,X0.uStageRig.value=J0;let EQ=J0===3?0.62:J0===1?1.12:1;if(KQ.intensity=(0.34+TQ.limbBoost*0.14)*EQ,fQ.intensity=(0.56+TQ.limbBoost*0.16)*EQ,ZQ.uIntensity.value=(0.48+TQ.limbBoost*0.18)*EQ,C0>0.001)ZQ.uEarthshineCol.value.setHex(5416703).lerp(GQ,C0*0.5);else ZQ.uEarthshineCol.value.setHex(5416703);return r.orbitYaw=Q0.lookYaw,r.orbitPitch=Q0.lookPitch,r.earthLonOffset=Q0.earthLonOffset,r.earthLatTilt=Q0.earthLatTilt,r.camX=Q0.camX,r.camY=Q0.camY,r.camZ=Q0.camZ,r.cupolaClearance=Q0.cupolaClearance,r.unobstructedCenterRatio=hQ>2.2?cQ.unobstructedCenterRatio329:cQ.unobstructedCenterRatio43,r.limbBoost=TQ.limbBoost,r.airglowBoost=TQ.airglowBoost,r.cityRadianceBoost=TQ.cityRadianceBoost,r.auroraBoost=TQ.auroraBoost,r.stormFlash=TQ.stormFlash,r.sillMeanLevel=FQ.meanLevel,{anamorphic:0.07+TQ.limbBoost*0.05}},getSceneMetrics(){return{...r}},dispose(){if(P.environment===V?.texture)P.environment=null;W.forEach((BQ)=>{try{BQ.dispose?.()}catch{}})}}}return{ORBITAL_CUPOLA_SPEC:cQ,ORBITAL_EARTH_VERTEX_SHADER:zQ,ORBITAL_EARTH_FRAGMENT_SHADER:pQ,ORBITAL_SILL_AVIONICS_FRAGMENT_SHADER:o,computeOrbitalAudioDrive:_Q,computeOrbitalCameraPose:gQ,updateOrbitalSillHarmonics:DQ,buildOrbitalObservatoryScene:PQ}}();if(!NQ["cinema-subglacial-cavern.js"])NQ["cinema-subglacial-cavern.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],cQ=20;function LQ(o,u,H){if(!Number.isFinite(o))return u;return o<u?u:o>H?H:o}function _Q(o){let u=Number(o)||0;return Math.sin(u*0.068)*1.95+Math.cos(u*0.031)*0.72}function gQ(o,u){let H=_Q(u),UQ=14.5,PQ=LQ((Number(o)-H)/14.5,-1,1),b=1.15+Math.sqrt(Math.max(0.02,1-PQ*PQ*0.92))*6.45,I=Math.sin(u*0.26+o*0.14)*0.34+Math.cos(o*0.38-u*0.18)*0.22,W=Math.sin(u*0.085)*0.42;return b+I+W}function DQ({smoothBuf:o,peakBuf:u,audioData:H=null,ballistics:UQ={},dt:PQ=0.016666666666666666,simTime:P=0}){let b=o.length,I=LQ(PQ,0.001,0.05),W=1-Math.exp(-I*11.5),j=1-Math.exp(-I*3.8),U=I*0.42,$=H?.specSmooth,V=H?.freqMain,Y=$&&$.length>=16?$.length:V&&V.length>=16?V.length:0,D=LQ(UQ.energy??0,0,1.5),K=LQ(UQ.bass??0,0,1.5),J=LQ(UQ.mid??0,0,1.5),S=LQ(UQ.high??0,0,1.5),_=LQ(UQ.idleBlend??(D<0.04?1:0),0,1),G=0,F=0,v=0;for(let M=0;M<b;M++){let p=M/Math.max(1,b-1),w=0;if(Y>8){let Z=Math.floor(Math.pow(p,1.48)*(Y*0.68)),z=Math.max(0,Math.min(Y-1,Z-1)),L=Math.max(0,Math.min(Y-1,Z)),q=Math.max(0,Math.min(Y-1,Z+1)),A=(B)=>$?$[B]||0:(V[B]||0)/255;w=A(z)*0.25+A(L)*0.5+A(q)*0.25}let f=K*Math.exp(-p*3.1)*0.92+J*Math.exp(-Math.pow((p-0.44)/0.3,2))*0.88+S*Math.exp(-Math.pow((p-0.82)/0.28,2))*0.82,l=0.5+0.5*Math.sin(P*(3.1+p*2.4)-M*0.88)*(0.62+0.38*Math.cos(P*1.65+M*1.32)),x=Math.pow(LQ(w,0,1),1.15),d=LQ(x*(0.46+0.56*l)+f*(0.32+0.52*l)+D*0.08*l,0,0.98),g=0.095+0.045*Math.sin(P*1.1-M*0.48)+0.025*Math.cos(P*0.65+M*0.78),c=LQ(g*(0.15+0.85*_)+d*(1-_*0.88),0.06,0.98),h=Number.isFinite(o[M])?o[M]:g,JQ=h+(c-h)*(c>h?W:j),n=Math.abs(JQ-h);if(n>F)F=n;o[M]=JQ;let X=Number.isFinite(u[M])?u[M]:JQ;if(u[M]=Math.max(JQ,Math.max(0.06,X-U)),G+=JQ,JQ>v)v=JQ}return{meanHeight:G/Math.max(1,b),maxHeight:v,maxDelta:F}}function eQ(o=1.7777777777777777){let u=LQ(Number(o)||1.7777777777777777,0.8,4.2),H=LQ((u-1.333)/2.223,0,1);return{vFovDeg:47-H*5.5,posY:1.92-H*0.14,posZ:3.15-H*0.45,lookY:1.85-H*0.1,lookZ:-15.5}}function Y0(o=0,u=!1){let H=Math.max(0,Math.min(3,Math.round(Number(o)||0)));if(u)return{qualityTier:H,primarySteps:90,reflectSteps:52,volSteps:22,sssProbes:3};return[{qualityTier:0,primarySteps:112,reflectSteps:64,volSteps:28,sssProbes:3},{qualityTier:1,primarySteps:96,reflectSteps:54,volSteps:24,sssProbes:3},{qualityTier:2,primarySteps:82,reflectSteps:44,volSteps:20,sssProbes:3},{qualityTier:3,primarySteps:70,reflectSteps:36,volSteps:16,sssProbes:2}][H]}function rQ(o=256){let u=new Uint8Array(o*o*4),H=999184925,UQ=()=>{return H=Math.imul(H,1664525)+1013904223>>>0,H>>>24};for(let P=0;P<o*o;P++){let b=P*4;u[b]=UQ(),u[b+1]=UQ(),u[b+2]=UQ(),u[b+3]=UQ()}for(let P=0;P<o;P++)for(let b=0;b<o;b++){let I=(P*o+b)*4,W=b-37+o&o-1,U=((P-17+o&o-1)*o+W)*4;u[I+1]=u[U]}let PQ=new Q.DataTexture(u,o,o,Q.RGBAFormat);return PQ.wrapS=Q.RepeatWrapping,PQ.wrapT=Q.RepeatWrapping,PQ.magFilter=Q.LinearFilter,PQ.minFilter=Q.LinearFilter,PQ.generateMipmaps=!1,PQ.needsUpdate=!0,PQ}let wQ=`out vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.0, 1.0);
}`,zQ=`precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uNoiseTex;
uniform sampler2D uBandTex;
uniform sampler2D uAudioSpectrumTex;
uniform float uSpectrumHead;
uniform vec2 uResolution;
uniform float uTime;
uniform float uSimTime;
uniform float uEnergy;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uIncand;
uniform float uStageRig;
uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform float uTanHalfFov;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform float uPrimarySteps;
uniform float uReflectSteps;
uniform float uVolSteps;
const float COL_START_Z = -3.8;
const float COL_STEP_Z = 1.62;
const float COL_PAIRS = 20.0;
vec3 safeNorm(vec3 v) {
float l = dot(v, v);
return l > 1e-12 ? v * inversesqrt(l) : vec3(0.0, 1.0, 0.0);
}
float ignJitter(vec2 fc) {
return fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715))));
}
float n3(vec3 x) {
vec3 p = floor(x);
vec3 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (p.xy + vec2(37.0, 17.0) * p.z) + f.xy;
vec2 rg = texture(uNoiseTex, (uv + 0.5) / 256.0).yx;
return mix(rg.x, rg.y, f.z);
}
float fbm3(vec3 p) {
float v = 0.0;
float a = 0.52;
mat3 m = mat3(
0.80, 0.60, 0.00,
-0.60, 0.80, 0.00,
0.00, 0.00, 1.00
);
for (int i = 0; i < 4; i++) {
v += a * n3(p);
p = m * p * 2.03 + vec3(11.3, 5.7, 8.9);
a *= 0.48;
}
return v;
}
float smin(float a, float b, float k) {
float h = max(k - abs(a - b), 0.0) / k;
return min(a, b) - h * h * k * 0.25;
}
float smax(float a, float b, float k) {
return -smin(-a, -b, k);
}
float tunnelCenterX(float z) {
return sin(z * 0.068) * 1.95 + cos(z * 0.031) * 0.72;
}
float hash13(vec3 p) {
p = fract(p * 0.1031);
p += dot(p, p.yzx + 33.33);
return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
p = fract(p * vec3(0.1031, 0.1030, 0.0973));
p += dot(p, p.yxz + 33.33);
return fract((p.xxy + p.yxx) * p.zyx);
}
float voronoiScallops(vec3 p) {
vec3 i = floor(p);
vec3 f = fract(p);
float dMin = 8.0;
for (int z = -1; z <= 1; z++) {
for (int y = -1; y <= 1; y++) {
for (int x = -1; x <= 1; x++) {
vec3 g = vec3(float(x), float(y), float(z));
vec3 o = hash33(i + g) * 0.78 + 0.11;
vec3 r = g + o - f;
float d = dot(r, r);
dMin = smin(dMin, sqrt(d), 0.18);
}
}
}
return clamp(dMin, 0.0, 1.35);
}
float fastScallopCup(vec3 p) {
float c1 = abs(n3(p * vec3(0.56, 0.64, 0.44)) * 2.0 - 1.0);
float c2 = abs(n3(p * vec3(1.12, 1.24, 0.92) + vec3(5.3, -2.1, 3.7)) * 2.0 - 1.0);
return 0.68 * (c1 * c1) + 0.32 * (c2 * c2);
}
vec3 sampleBandData(float bandIdx) {
float u = clamp((bandIdx + 0.5) / 64.0, 0.005, 0.995);
vec4 b = texture(uBandTex, vec2(u, 0.5));
float specU = clamp(bandIdx / max(1.0, COL_PAIRS - 1.0), 0.02, 0.98);
float specLive = texture(uAudioSpectrumTex, vec2(specU, uSpectrumHead)).r;
float h = clamp(b.r * 0.90 + specLive * 0.12 * clamp(uEnergy, 0.0, 1.0), 0.05, 1.0);
return vec3(h, max(h, b.g), b.b);
}
vec3 getColumnColor(float bandU, float yFrac) {
vec3 subBassCol = vec3(0.18, 0.30, 1.48);
vec3 midTealCol = vec3(0.04, 0.88, 1.32);
vec3 highIceCol = vec3(0.24, 1.08, 1.36);
vec3 baseCol = bandU < 0.48
? mix(subBassCol, midTealCol, bandU / 0.48)
: mix(midTealCol, highIceCol, (bandU - 0.48) / 0.52);
vec3 col = mix(baseCol * 0.58, mix(baseCol, vec3(0.92, 1.24, 1.44), 0.42), pow(clamp(yFrac, 0.0, 1.0), 1.45));
if (uTintStrength > 0.001) {
vec3 tintLin = max(uTintColor, vec3(0.02));
vec3 tinted = mix(col, tintLin * (0.82 + 0.68 * yFrac) * 1.28, uTintStrength * 0.85);
col = mix(col, tinted, 0.94);
}
if (uStageRig > 1.5 && uStageRig < 2.5) {
col = mix(col, col.bgr * vec3(1.12, 0.90, 1.15), 0.42);
} else if (uStageRig > 2.5) {
col *= 0.82;
}
return col;
}
vec2 mapCavern(vec3 p) {
float cx = tunnelCenterX(p.z);
vec3 q = vec3(p.x - cx, p.y, p.z);
float breathW = 7.35 + sin(p.z * 0.14) * 1.15 + cos(p.z * 0.29) * 0.48;
float breathH = 6.15 + cos(p.z * 0.12) * 0.72 + sin(p.z * 0.25) * 0.30;
vec2 archUV = vec2(q.x / breathW, (q.y - 0.30) / breathH);
float dVault = (1.0 - length(archUV)) * min(breathW, breathH);
float scallops = fastScallopCup(p);
float flowRibs = (fbm3(p * vec3(0.30, 0.52, 0.21)) - 0.5) * 0.88;
float shearCrack = abs(n3(p * 1.10 + vec3(0.0, p.z * 0.12, 0.0)) - 0.5) * 0.22;
dVault += (scallops - 0.35) * 0.82 + flowRibs + shearCrack;
float sideSign = q.x >= 0.0 ? 1.0 : -1.0;
float ribWave = 0.5 + 0.5 * cos(p.z * 0.92 + sideSign * 0.65 + q.y * 0.18);
float ribMask = smoothstep(2.4, 5.8, abs(q.x));
float archRib = pow(ribWave, 2.0) * (0.85 + 0.35 * sin(q.y * 0.75 + p.z * 0.32)) * ribMask;
dVault -= archRib;
float nxArch = clamp(q.x / (breathW * 0.90), -0.95, 0.95);
float localCeilY = 0.30 + breathH * sqrt(max(0.05, 1.0 - nxArch * nxArch));
vec2 cellSize = vec2(2.45, 2.85);
vec2 stCoord = vec2(q.x, p.z);
vec2 cellId = floor(stCoord / cellSize);
vec2 cellLoc = mod(stCoord, cellSize) - 0.5 * cellSize;
float hSeed = hash13(vec3(cellId.x, cellId.y, 17.3));
float hSeed2 = hash13(vec3(cellId.x + 5.1, cellId.y - 3.7, 9.2));
float centerGate = smoothstep(0.45, 2.1, abs(q.x)) * 0.65 + 0.35;
float dropLen = (0.95 + hSeed * 1.95) * centerGate;
vec2 jitterXZ = (vec2(hSeed, hSeed2) - 0.5) * cellSize * 0.34;
vec2 relS = cellLoc - jitterXZ;
float downFromCeil = localCeilY + 0.35 - q.y;
float tipT = clamp(downFromCeil / max(0.35, dropLen), 0.0, 1.0);
float angS = atan(relS.y, relS.x);
float flutes = 1.0 + 0.11 * sin(angS * 5.0 + downFromCeil * 2.2 + hSeed * 6.28);
float rootFlare = exp(-max(0.0, downFromCeil) * 1.05) * 0.16;
float tipRadius = (0.19 * pow(1.0 - tipT, 1.32) + 0.018 + rootFlare) * flutes * (0.78 + 0.42 * hSeed2);
float dCone = length(relS) - tipRadius;
float dTipCap = (localCeilY - dropLen) - q.y;
float dStal = smax(dCone, dTipCap, 0.06);
vec2 relSub = relS - vec2(0.34 * (hSeed2 - 0.5), 0.32 * (hSeed - 0.5));
float subLen = dropLen * (0.55 + 0.25 * hSeed2);
float subT = clamp(downFromCeil / max(0.25, subLen), 0.0, 1.0);
float subR = 0.095 * pow(1.0 - subT, 1.40) + 0.015;
float dSub = smax(length(relSub) - subR, (localCeilY - subLen) - q.y, 0.04);
dStal = smin(dStal, dSub, 0.10);
float archMask = smoothstep(breathW * 0.80, breathW * 0.54, abs(q.x));
dStal += (1.0 - archMask) * 4.5 + smoothstep(2.5, 1.2, q.y) * 1.8;
float dIce = smin(dVault, dStal, 0.38);
float stalBlend = smoothstep(0.45, -0.20, dStal - dVault) * archMask * smoothstep(2.0, 3.2, q.y);
float shoreMeander = 2.42 + sin(p.z * 0.29) * 0.30 + cos(p.z * 0.17 + sideSign) * 0.20 + (flowRibs * 0.42);
float bankDist = abs(q.x) - shoreMeander;
float fissureGroove = -exp(-pow((abs(q.x) - 3.22) * 2.4, 2.0)) * 0.07;
float bankH = -0.34 + smoothstep(-0.42, 2.15, bankDist) * 1.18
+ (scallops - 0.35) * 0.26
+ fissureGroove;
float dBank = q.y - bankH;
if (dBank < dIce + 0.65) {
dIce = smin(dIce, dBank, 0.48);
stalBlend *= smoothstep(1.2, 2.4, q.y);
}
float dEnd = (p.z + 41.5) + (scallops - 0.38) * 1.3;
dIce = smin(dIce, dEnd, 1.6);
return vec2(dIce * 0.48, clamp(stalBlend, 0.0, 1.0));
}
vec3 calcIceNormal(vec3 p, float tDist, float pixelRad) {
float eps = max(0.0024, tDist * pixelRad * 0.72);
vec2 k = vec2(1.0, -1.0);
vec3 g =
k.xyy * mapCavern(p + k.xyy * eps).x +
k.yyx * mapCavern(p + k.yyx * eps).x +
k.yxy * mapCavern(p + k.yxy * eps).x +
k.xxx * mapCavern(p + k.xxx * eps).x;
return safeNorm(g / eps);
}
vec3 applyIceMicroNormal(vec3 p, vec3 N, float tDist, float pixelRad, out float scallopVal) {
vec3 sp = p * vec3(0.56, 0.62, 0.46);
scallopVal = voronoiScallops(sp);
float fp = tDist * pixelRad;
float fade = 1.0 - smoothstep(0.016, 0.105, fp);
if (fade <= 0.001) return N;
float e = max(0.036, fp * 1.3);
vec3 gs = vec3(
voronoiScallops(sp + vec3(e, 0.0, 0.0)) - scallopVal,
voronoiScallops(sp + vec3(0.0, e, 0.0)) - scallopVal,
voronoiScallops(sp + vec3(0.0, 0.0, e)) - scallopVal
) / e;
float f0 = n3(p * vec3(2.8, 1.6, 2.8));
float em = 0.028;
vec3 gm = vec3(
n3((p + vec3(em, 0.0, 0.0)) * vec3(2.8, 1.6, 2.8)) - f0,
n3((p + vec3(0.0, em, 0.0)) * vec3(2.8, 1.6, 2.8)) - f0,
n3((p + vec3(0.0, 0.0, em)) * vec3(2.8, 1.6, 2.8)) - f0
) / em;
return safeNorm(N - (gs * 0.44 + gm * 0.085) * fade);
}
float calcIceAO(vec3 p, vec3 N) {
float occ = 0.0;
float w = 1.0;
for (int i = 1; i <= 4; i++) {
float h = 0.20 * float(i) * float(i);
float d = mapCavern(p + N * h).x / 0.48;
occ += max(0.0, h - d) * w;
w *= 0.54;
}
return clamp(1.0 - 0.62 * occ, 0.16, 1.0);
}
float probeIceThickness(vec3 p, vec3 probeDir) {
float d1 = mapCavern(p + probeDir * 0.42).x;
float d2 = mapCavern(p + probeDir * 1.25).x;
float d3 = mapCavern(p + probeDir * 2.85).x;
float thick = 1.15;
thick += clamp(-d1 * 3.2, 0.0, 1.9);
thick += clamp(-d2 * 2.8, 0.0, 3.2);
thick += clamp(-d3 * 2.4, 0.0, 4.4);
return thick;
}
vec3 beerLambertIce(float thicknessMeters) {
return exp(-vec3(0.55, 0.16, 0.04) * max(0.05, thicknessMeters));
}
float ggxSpec(vec3 N, vec3 V, vec3 L, float rough) {
vec3 H = safeNorm(V + L);
float ndh = max(0.0, dot(N, H));
float ndl = max(0.0, dot(N, L));
float ndv = max(0.001, dot(N, V));
float a = rough * rough;
float a2 = a * a;
float denom = ndh * ndh * (a2 - 1.0) + 1.0;
float D = a2 / max(3.14159 * denom * denom, 1e-5);
float k = (rough + 1.0) * (rough + 1.0) * 0.125;
float G = (ndl / (ndl * (1.0 - k) + k)) * (ndv / (ndv * (1.0 - k) + k));
return (D * G) / max(4.0 * ndl * ndv, 0.01);
}
vec3 computeColumnBounceLight(vec3 p, vec3 N, vec3 V, float rough) {
float fIdx = (COL_START_Z - p.z) / COL_STEP_Z;
float baseIdx = clamp(floor(fIdx + 0.5), 0.0, COL_PAIRS - 1.0);
vec3 bounce = vec3(0.0);
for (int o = -1; o <= 1; o++) {
float idx = clamp(baseIdx + float(o), 0.0, COL_PAIRS - 1.0);
float cz = COL_START_Z - idx * COL_STEP_Z;
float cx = tunnelCenterX(cz);
vec3 bData = sampleBandData(idx);
float colH = 0.34 + bData.x * 4.35;
float bandU = idx / (COL_PAIRS - 1.0);
float colRadX = 3.22 + sin(idx * 0.45) * 0.14;
for (int side = -1; side <= 1; side += 2) {
vec3 colMid = vec3(cx + float(side) * colRadX, clamp(p.y, 0.18, colH), cz);
vec3 toCol = colMid - p;
float d2 = dot(toCol, toCol);
float d = sqrt(d2 + 1e-4);
vec3 L = toCol / d;
float att = 1.0 / (1.0 + d2 * 0.52);
float ndl = max(0.0, dot(N, L));
float sp = ggxSpec(N, V, L, rough) * 0.18;
vec3 cCol = getColumnColor(bandU, clamp(colMid.y / max(0.35, colH), 0.0, 1.0));
float power = 0.10 + bData.x * 0.46 + uEnergy * 0.12;
bounce += cCol * att * (ndl * 0.50 + sp) * power;
}
}
return bounce;
}
vec3 shadeIceSurface(vec3 p, vec3 Ngeom, vec3 V, float tDist, float stalBlend, float pixelRad) {
float scallopVal = 0.5;
vec3 N = applyIceMicroNormal(p, Ngeom, tDist, pixelRad, scallopVal);
float ao = calcIceAO(p, Ngeom);
vec3 skyBackDir = safeNorm(vec3(0.06, 0.90, -0.42));
float dThick = probeIceThickness(p, skyBackDir);
float ridgeThin = smoothstep(0.46, 0.92, scallopVal);
dThick *= (1.0 - ridgeThin * 0.34);
float stalTipGrad = smoothstep(6.2, 2.8, p.y);
float stalThinFactor = stalBlend * (0.25 + 0.75 * stalTipGrad);
dThick = mix(dThick, max(0.65, dThick * 0.28), stalThinFactor);
vec3 iceTrans = beerLambertIce(dThick * 1.15);
vec3 deepScatter = beerLambertIce(dThick * 2.15);
float warp = fbm3(p * vec3(0.26, 0.34, 0.22)) * 3.8;
float strataCoord = p.y * 1.25 + p.z * 0.17 + p.x * 0.22 + warp;
float ashVein1 = pow(max(0.0, 1.0 - abs(sin(strataCoord))), 7.5);
float ashVein2 = pow(max(0.0, 1.0 - abs(sin(strataCoord * 2.25 + 1.3))), 11.0) * 0.72;
float ashVein3 = pow(max(0.0, 1.0 - abs(sin(strataCoord * 4.4 - 0.8))), 14.0) * 0.45;
float ashNoise = smoothstep(0.22, 0.74, fbm3(p * 2.1));
float wallMask = mix(1.0, 0.14, stalThinFactor);
float ashMask = clamp((ashVein1 + ashVein2 + ashVein3) * ashNoise * wallMask, 0.0, 0.92);
float skyCrevasse = smoothstep(1.2, 6.8, p.y) * (0.38 + 0.62 * sin(p.z * 0.19 + 0.8) * sin(p.z * 0.19 + 0.8));
float distGlow = exp(-max(0.0, (p.z + 36.0) * 0.095));
vec3 skylightCol = vec3(0.17, 0.35, 0.58) * (0.30 + skyCrevasse * 0.72 + distGlow * 0.64);
vec3 iceBody = skylightCol * iceTrans * (0.18 + 0.82 * ao)
+ vec3(0.008, 0.062, 0.215) * deepScatter * (0.28 + 0.72 * ao);
iceBody += vec3(0.065, 0.25, 0.42) * iceTrans * ridgeThin * 0.30 * ao;
iceBody += vec3(0.11, 0.38, 0.60) * iceTrans * stalBlend * stalTipGrad * 0.34;
float fracture = smoothstep(0.73, 0.92, fbm3(p * 3.4 + vec3(0.0, p.z * 0.3, 0.0)));
iceBody += vec3(0.12, 0.38, 0.62) * iceTrans * fracture * 0.24;
vec3 ashCol = vec3(0.0025, 0.0045, 0.0085) * (0.35 + 0.65 * ao);
iceBody = mix(iceBody, ashCol, ashMask * 0.88);
float ndv = clamp(dot(N, V), 0.0, 1.0);
float fresnel = 0.018 + 0.982 * pow(1.0 - ndv, 4.8);
float wetRough = mix(0.072, 0.22, ashMask * 0.72 + (1.0 - ao) * 0.28);
vec3 keySkyDir = safeNorm(vec3(-0.24, 0.86, 0.45));
vec3 backCrevDir = safeNorm(vec3(0.14, 0.48, -0.86));
float specSky = ggxSpec(N, V, keySkyDir, wetRough) * (0.14 + 0.28 * skyCrevasse);
float specBack = ggxSpec(N, V, backCrevDir, wetRough * 1.15) * (0.18 + 0.36 * distGlow);
vec3 col = iceBody;
col += vec3(0.42, 0.72, 0.98) * (specSky + specBack) * (1.0 - ashMask * 0.72);
col += vec3(0.07, 0.26, 0.48) * fresnel * (0.35 + 0.45 * iceTrans.b) * (1.0 - ashMask * 0.62);
vec3 colBounce = computeColumnBounceLight(p, N, V, wetRough);
col += colBounce * mix(iceTrans * 0.72 + vec3(0.18), vec3(0.05), ashMask * 0.78);
vec3 mistCol = mix(vec3(0.004, 0.020, 0.056), vec3(0.022, 0.112, 0.238), distGlow * 0.75);
if (uTintStrength > 0.001) {
mistCol = mix(mistCol, mistCol * (0.65 + uTintColor * 0.65), uTintStrength * 0.35);
}
float fogF = 1.0 - exp(-tDist * 0.028);
col = mix(col, mistCol, clamp(fogF, 0.0, 0.86));
return col;
}
vec3 integrateSpectrumColumns(vec3 ro, vec3 rd, float maxDist) {
vec3 accum = vec3(0.0);
for (int i = 0; i < 20; i++) {
float fi = float(i);
float cz = COL_START_Z - fi * COL_STEP_Z;
float invZ = abs(rd.z) > 1e-4 ? (1.0 / rd.z) : 1e4;
float tPlane = (cz - ro.z) * invZ;
if (tPlane < 0.2 || tPlane > maxDist + 1.0) continue;
float cx = tunnelCenterX(cz);
vec3 bData = sampleBandData(fi);
float hNorm = bData.x;
float pNorm = bData.y;
float colH = 0.28 + pow(hNorm, 1.05) * 4.45;
float peakY = 0.28 + pow(pNorm, 1.05) * 4.45 + 0.14;
float bandU = fi / (COL_PAIRS - 1.0);
float colRadX = 3.22 + sin(fi * 0.45) * 0.14;
for (int side = -1; side <= 1; side += 2) {
vec2 cXZ = vec2(cx + float(side) * colRadX, cz);
vec2 dRo = ro.xz - cXZ;
float rdXZ2 = dot(rd.xz, rd.xz);
float tNear = rdXZ2 > 1e-5 ? clamp(-dot(dRo, rd.xz) / rdXZ2, 0.15, maxDist) : tPlane;
if (tNear >= maxDist) continue;
vec3 pHit = ro + rd * tNear;
vec2 relXZ = pHit.xz - cXZ;
float radialDist = length(relXZ);
if (radialDist > 0.78 || pHit.y < -0.10 || pHit.y > peakY + 0.45) continue;
float ang = atan(relXZ.y, relXZ.x);
float hexFacet = 0.88 + 0.12 * cos(ang * 6.0 + fi * 0.65);
float coreRad = (0.165 + 0.032 * hNorm) * hexFacet;
float yFrac = clamp(pHit.y / max(0.25, colH), 0.0, 1.0);
float taper = mix(1.0, 0.58, pow(yFrac, 2.4));
float rEff = radialDist / max(0.02, coreRad * taper);
float verticalMask = smoothstep(-0.04, 0.06, pHit.y) * smoothstep(colH + 0.05, colH - 0.07, pHit.y);
float crystalBody = exp(-pow(rEff, 3.2) * 1.45) * verticalMask;
float edgeBevel = exp(-pow((rEff - 0.82) * 4.5, 2.0)) * verticalMask;
float innerCore = exp(-rEff * rEff * 5.2) * verticalMask;
float outerHalo = exp(-radialDist * radialDist * 9.5)
* smoothstep(-0.06, 0.10, pHit.y)
* smoothstep(colH + 0.28, colH * 0.35, pHit.y);
float strataWave = 0.82 + 0.18 * sin(pHit.y * 8.5 - uSimTime * (3.8 + uEnergy * 3.0) + fi * 0.9);
float facetRibs = 0.82 + 0.28 * pow(0.5 + 0.5 * cos(ang * 6.0 + 0.35), 2.5);
float dyPeak = abs(pHit.y - peakY) * 14.5;
float dxPeak = radialDist / max(0.02, coreRad * 0.72);
float diamondD = dxPeak * 1.15 + dyPeak;
float peakCap = exp(-pow(diamondD, 3.2) * 1.35) * smoothstep(0.14, 0.40, pNorm);
float depthAtt = exp(-tNear * 0.026);
vec3 colCol = getColumnColor(bandU, yFrac);
float energyBoost = 0.32 + hNorm * 0.78 + uEnergy * 0.22;
vec3 shaftLight = colCol * (crystalBody * 0.72 * strataWave * facetRibs + outerHalo * 0.14) * energyBoost
+ mix(colCol, vec3(0.95, 1.32, 1.55), 0.45) * (edgeBevel * 0.42 + innerCore * 0.28) * energyBoost;
vec3 capLight = mix(colCol, vec3(0.92, 1.32, 1.52), 0.46) * peakCap * (0.64 + pNorm * 0.48);
float baseGlow = exp(-(radialDist * radialDist * 10.0 + pHit.y * pHit.y * 22.0)) * (0.24 + hNorm * 0.62);
vec3 fissureLight = colCol * baseGlow * 0.40;
accum += (shaftLight + capLight + fissureLight) * depthAtt;
}
}
return accum;
}
vec3 getMeltwaterNormal(vec2 xz, float tDist) {
float fade = exp(-tDist * 0.036);
float t = uSimTime;
float w1 = sin(xz.x * 2.6 + xz.y * 1.25 - t * 1.35);
float w2 = cos(xz.x * 1.75 - xz.y * 2.95 + t * 1.05);
float w3 = sin(xz.x * 5.4 + xz.y * 4.6 - t * 2.15) * 0.38;
float amp = (0.011 + uBass * 0.009 + uEnergy * 0.005) * fade;
vec3 n = vec3(
(w1 * 0.55 + w2 * 0.35 + w3) * amp,
1.0,
(w2 * 0.55 - w1 * 0.35 + w3) * amp
);
return safeNorm(n);
}
bool traceCavern(vec3 ro, vec3 rd, float tStart, float tMax, int maxSteps, float pixelRad, out float outT, out float outMat) {
float t = tStart;
float tPrev = tStart;
float bestD = 1e5;
float bestT = tMax;
float bestMat = 0.0;
outMat = 0.0;
for (int i = 0; i < 120; i++) {
if (i >= maxSteps) break;
vec3 p = ro + rd * t;
vec2 res = mapCavern(p);
if (res.x < bestD) {
bestD = res.x;
bestT = t;
bestMat = res.y;
}
float eps = max(0.0026, t * pixelRad * 0.45);
if (res.x < eps) {
float lo = tPrev;
float hi = t;
outMat = res.y;
for (int b = 0; b < 3; b++) {
float mid = 0.5 * (lo + hi);
vec2 rm = mapCavern(ro + rd * mid);
if (rm.x < eps) {
hi = mid;
outMat = rm.y;
} else {
lo = mid;
}
}
outT = hi;
return true;
}
tPrev = t;
t += max(res.x, eps * 0.65);
if (t > tMax) break;
}
if (bestD < 0.085 && bestT < tMax - 0.15) {
outT = bestT;
outMat = bestMat;
return true;
}
outT = tMax;
return false;
}
void main() {
vec2 res = max(uResolution, vec2(1.0));
vec2 ndc = vUv * 2.0 - 1.0;
float aspect = res.x / res.y;
vec3 ro = uCamPos;
vec3 forward = safeNorm(uCamTarget - ro);
vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
vec3 up = cross(right, forward);
vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
float pixelRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
float tWater = (rd.y < -1e-4 && ro.y > 0.0) ? (-ro.y / rd.y) : 1e5;
float maxSolidT = min(44.0, tWater > 0.05 ? tWater + 0.01 : 44.0);
float tHit;
float matHit;
bool hitIce = traceCavern(ro, rd, 0.15, maxSolidT, int(uPrimarySteps), pixelRad, tHit, matHit);
vec3 farMistCol = vec3(0.018, 0.095, 0.215);
vec3 col = farMistCol;
float finalDist = maxSolidT;
bool hitWater = (!hitIce && tWater > 0.05 && tWater < 44.0);
if (hitWater) {
finalDist = tWater;
vec3 wp = ro + rd * tWater;
vec3 Nw = getMeltwaterNormal(wp.xz, tWater);
vec3 V = -rd;
vec3 reflDir = reflect(rd, Nw);
if (reflDir.y < 0.015) reflDir.y = abs(reflDir.y) + 0.015;
reflDir = safeNorm(reflDir);
float tRefl;
float matRefl;
bool hitRefl = traceCavern(wp + vec3(0.0, 0.025, 0.0), reflDir, 0.08, 38.0, int(uReflectSteps), pixelRad * 1.45, tRefl, matRefl);
vec3 reflCol = farMistCol;
if (hitRefl) {
vec3 rp = wp + reflDir * tRefl;
vec3 rN = calcIceNormal(rp, tRefl, pixelRad * 1.45);
reflCol = shadeIceSurface(rp, rN, -reflDir, tRefl, matRefl, pixelRad * 1.45);
}
vec3 reflColsLight = integrateSpectrumColumns(wp + vec3(0.0, 0.02, 0.0), reflDir, hitRefl ? tRefl : 38.0);
reflCol += reflColsLight * 0.88;
float ndvW = clamp(dot(Nw, V), 0.0, 1.0);
float fresW = 0.025 + 0.975 * pow(1.0 - ndvW, 3.8);
vec3 waterBed = vec3(0.002, 0.009, 0.024) * (0.72 + 0.28 * n3(vec3(wp.xz * 0.85, 0.5)));
float cxW = tunnelCenterX(wp.z);
float shoreBand = smoothstep(1.85, 2.85, abs(wp.x - cxW));
waterBed += vec3(0.006, 0.026, 0.064) * shoreBand;
col = mix(waterBed, reflCol, clamp(0.26 + fresW * 0.68, 0.0, 0.93));
float fogW = 1.0 - exp(-tWater * 0.025);
col = mix(col, farMistCol * 0.72, clamp(fogW, 0.0, 0.82));
} else if (hitIce) {
finalDist = tHit;
vec3 p = ro + rd * tHit;
vec3 Ngeom = calcIceNormal(p, tHit, pixelRad);
col = shadeIceSurface(p, Ngeom, -rd, tHit, matHit, pixelRad);
}
vec3 volColumns = integrateSpectrumColumns(ro, rd, finalDist);
col += volColumns;
vec3 farP = ro + rd * min(finalDist * 0.78, 28.0);
float farCx = tunnelCenterX(farP.z);
float diagBeam = exp(-pow(((farP.x - farCx) - (farP.y - 2.2) * 0.32) * 0.42, 2.0));
float shaft = diagBeam * smoothstep(0.0, 5.4, farP.y) * smoothstep(-10.0, -28.0, farP.z);
col += vec3(0.032, 0.135, 0.255) * shaft * (0.55 + uEnergy * 0.30);
vec3 dustP = (ro + rd * min(finalDist * 0.55, 11.5)) * 2.9 + vec3(0.0, -uSimTime * 0.08, 0.0);
float dust = pow(max(0.0, n3(dustP) * n3(dustP * 2.4 + 3.7)), 14.0);
col += vec3(0.22, 0.58, 0.88) * dust * (0.35 + uEnergy * 0.35);
col = max(col, vec3(0.0));
if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
outColor = vec4(col, 1.0);
}`;function pQ(o,u,H={}){let{qualityTier:UQ=0,isSoftwareGl:PQ=!1}=H||{},P=[],b=(p)=>{return P.push(p),p};o.background=new Q.Color(133656),o.fog=null;let I=b(rQ(256)),W=new Uint8Array(256);for(let p=0;p<64;p++)W[p*4]=36,W[p*4+1]=42,W[p*4+2]=0,W[p*4+3]=255;let j=b(new Q.DataTexture(W,64,1,Q.RGBAFormat));j.wrapS=Q.ClampToEdgeWrapping,j.wrapT=Q.ClampToEdgeWrapping,j.magFilter=Q.LinearFilter,j.minFilter=Q.LinearFilter,j.generateMipmaps=!1,j.needsUpdate=!0;let U=b(new Q.DataTexture(new Uint8Array([0,0,0,255]),1,1,Q.RGBAFormat));U.needsUpdate=!0;let $=new Float32Array(20),V=new Float32Array(20);$.fill(0.14),V.fill(0.16);let Y=Y0(UQ,PQ),D=1600,K=1200,J={meanHeight:0.14,maxHeight:0.18,maxDelta:0},S=b(new Q.BufferGeometry);S.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let _={uNoiseTex:{value:I},uBandTex:{value:j},uAudioSpectrumTex:{value:H.audioTextures?.spectrumTex||U},uSpectrumHead:{value:0},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:2.6},uSimTime:{value:2.6},uEnergy:{value:0},uBass:{value:0},uMid:{value:0},uHigh:{value:0},uIncand:{value:0.25},uStageRig:{value:0},uCamPos:{value:new Q.Vector3(0,1.85,3)},uCamTarget:{value:new Q.Vector3(0,1.8,-15.5)},uTanHalfFov:{value:Math.tan(45*Math.PI/360)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uPrimarySteps:{value:Y.primarySteps},uReflectSteps:{value:Y.reflectSteps},uVolSteps:{value:Y.volSteps}},G=b(new Q.ShaderMaterial({glslVersion:Q.GLSL3,uniforms:_,vertexShader:wQ,fragmentShader:zQ,depthTest:!1,depthWrite:!1,toneMapped:!1})),F=new Q.Mesh(S,G);F.frustumCulled=!1,F.renderOrder=0,o.add(F);let v=new Q.Vector3,M=(p)=>{let w=Math.round(LQ(p,0,1)*255);for(let f=0;f<20;f++){let l=f*4;W[l]=Math.round(LQ($[f],0,1)*255),W[l+1]=Math.round(LQ(V[f],0,1)*255),W[l+2]=w,W[l+3]=255}j.needsUpdate=!0};return{scaleTier:V0.TIER_2_FLUID,vFovDeg:46,initialTime:2.6,exposure:0.96,chromatic:0.0007,vignette:0.26,grain:0.011,anamorphic:0.1,anamorphicTint:5430527,bloom:{threshold:1.48,strength:0.24,radius:0.28},cameraConfig:{baseDist:14,heroHalfWidth:9.5,margin:1.08,minFactor:0.9,maxFactor:1.3},getSceneMetrics(){return{pipeline:"zero-polygon-glsl3-raymarch",polygonMeshes:0,spectrumColumns:40,meanColumnHeight:Number(J.meanHeight.toFixed(4)),maxColumnHeight:Number(J.maxHeight.toFixed(4)),maxBandDelta:Number(J.maxDelta.toFixed(4)),primarySteps:Y.primarySteps,reflectSteps:Y.reflectSteps,volSteps:Y.volSteps,sssProbes:Y.sssProbes,resolution:[D,K]}},warmup(p,w=24,f=null,l={}){let x=f?LQ(f.energy??f.rms??0,0,1.2):0,d=l.ballistics||{energy:x,bass:f?LQ(f.bass??x,0,1.2):0,mid:f?LQ(f.mid??x,0,1.2):0,high:f?LQ(f.high??x,0,1.2):0,idleBlend:x<0.04?1:0,simTime:2.6},g=Math.max(4,Math.min(48,Math.round(w)));for(let c=0;c<g;c++)J=DQ({smoothBuf:$,peakBuf:V,audioData:f,ballistics:d,dt:0.020833333333333332,simTime:(d.simTime||2.6)+c*0.020833333333333332});M(d.energy||0)},update({ballistics:p,camera:w,yaw:f=0,pitch:l=0,aspect:x=1.7777777777777777,dt:d=0.016666666666666666,stageRig:g=0,audioData:c=null,audioTextures:h=null,qualityTier:JQ=0,colorTintHex:n=null,colorTintStrength:X=0,resolutionWidth:Z=1600,resolutionHeight:z=1200}){let L=p.simTime;if(D=Math.max(1,Math.round(Z||1600)),K=Math.max(1,Math.round(z||1200)),Y=Y0(JQ,PQ),_.uPrimarySteps.value=Y.primarySteps,_.uReflectSteps.value=Y.reflectSteps,_.uVolSteps.value=Y.volSteps,_.uResolution.value.set(D,K),h?.spectrumTex)_.uAudioSpectrumTex.value=h.spectrumTex,_.uSpectrumHead.value=h.spectrumHead??0;if(J=DQ({smoothBuf:$,peakBuf:V,audioData:c,ballistics:p,dt:d,simTime:L}),M(p.energy||0),_.uTime.value=p.time,_.uSimTime.value=L,_.uEnergy.value=p.energy,_.uBass.value=p.bass,_.uMid.value=p.mid,_.uHigh.value=p.high,_.uIncand.value=p.incandescence,_.uStageRig.value=Number(g)||0,n&&X>0.001)_.uTintColor.value.set(n),_.uTintStrength.value=LQ(X,0,1);else _.uTintColor.value.setRGB(1,1,1),_.uTintStrength.value=0;let q=eQ(x);if(Math.abs(w.fov-q.vFovDeg)>0.05)w.fov=q.vFovDeg,w.updateProjectionMatrix();let A=q.posZ+Math.sin(p.slowTime*0.14)*0.48,R=_Q(A)+Math.sin(p.slowTime*0.18)*0.55+f*2.2,k=Math.max(0.65,q.posY+Math.cos(p.slowTime*0.16)*0.14+l*1.15),T=_Q(q.lookZ);return w.position.set(R,k,A),v.set(T+f*1.6,q.lookY+l*0.9,q.lookZ),w.lookAt(v),_.uCamPos.value.copy(w.position),_.uCamTarget.value.copy(v),_.uTanHalfFov.value=Math.tan(w.fov*Math.PI/360),null},dispose(){P.forEach((p)=>p.dispose?.())}}}return{SUBGLACIAL_BAND_COUNT:20,getSubglacialTunnelCenterX:_Q,computeSubglacialCeilingHeight:gQ,updateSubglacialSpectrumBands:DQ,computeSubglacialCamera:eQ,getSubglacialRaymarchBudget:Y0,buildSubglacialCavernScene:pQ}}();if(!NQ["cinema-hydrothermal-vents.js"])NQ["cinema-hydrothermal-vents.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{NavierStokesSolver:cQ}=NQ["fluid-solver.js"],LQ=Object.freeze([Object.freeze({id:0,x:-1.65,z:-4.85,height:4.95,baseRadius:1.52,topRadius:0.36,seed:1.35,domainX:0.44}),Object.freeze({id:1,x:2.35,z:-5.95,height:5.55,baseRadius:1.66,topRadius:0.4,seed:3.1,domainX:0.58}),Object.freeze({id:2,x:-5.85,z:-6.35,height:4.35,baseRadius:1.44,topRadius:0.34,seed:5.25,domainX:0.28}),Object.freeze({id:3,x:6.45,z:-6.75,height:4.65,baseRadius:1.48,topRadius:0.35,seed:7.4,domainX:0.74}),Object.freeze({id:4,x:-10.45,z:-8.9,height:5.2,baseRadius:1.7,topRadius:0.38,seed:9.15,domainX:0.14})]);function _Q(W,j,U){if(!Number.isFinite(W))return j;return W<j?j:W>U?U:W}function gQ(W){let j=W>>>0;return function U(){j|=0,j=j+1831565813|0;let $=Math.imul(j^j>>>15,1|j);return $=$+Math.imul($^$>>>7,61|$)^$,(($^$>>>14)>>>0)/4294967296}}function DQ(W,j){let U=Math.sin(j*0.085)*2.15,$=Math.abs(W-U),V=Math.min(4.85,Math.pow($*0.145,1.62)*3.95),Y=Math.sin(W*0.36+j*0.26)*0.46+Math.cos(W*0.68-j*0.52)*0.24+Math.sin(W*1.28+j*1.12)*0.12,D=-Math.exp(-$*$*0.36)*0.58;return-3.2+V+Y+D}function eQ(W,j,U=LQ){let $=DQ(W,j);for(let V=0;V<U.length;V++){let Y=U[V],D=Y.baseY??DQ(Y.x,Y.z)-0.35,K=W-Y.x,J=j-Y.z,S=Math.hypot(K,J),_=(Y.baseRadius||Y.radius||1.55)*1.28;if(S<_){let G=Math.max(0,1-S/_),F=D+(Y.height||4.8)+0.28,v=D+(F-D)*Math.pow(G,0.55);if(v>$)$=v}}return $}function Y0(W,j,U,$=LQ,V=1.85,Y=0.72){let D=Math.max(V,Y*1.85),K=Number.isFinite(W)?W:0,J=Number.isFinite(U)?U:-2.5,S=Number.isFinite(j)?j:1.5;for(let v=0;v<2;v++)for(let M=0;M<$.length;M++){let p=$[M],w=p.baseRadius||p.radius||1.55,l=(p.baseY??DQ(p.x,p.z)-0.35)+(p.height||4.8),x=K-p.x,d=J-p.z,g=Math.hypot(x,d),c=w*1.25+Y*1.85;if(g<c){if(S<l+D)if(g>0.01){let h=(c-g)*1.08;K+=x/g*h,J+=d/g*h}else K+=c}}let _=DQ(W,U),G=DQ(K,J),F=eQ(K,J,$);return S=Math.max(S,_+D,G+D,F+D),{x:K,y:S,z:J,terrainY:G,obstacleY:F,clearance:S-F,terrainClearance:S-G}}function rQ(W,j=0,U=26,$=1){let V=Math.max(12,Number(U)||26),Y=(((Number(W)||0)+(Number(j)||0)*3.7)%V+V)%V,D=3.6,K=1;if(Y<3.6){let S=Y/3.6;K=0.24+0.76*(0.5-0.5*Math.cos(S*Math.PI))}else if(Y>V-3.6){let S=(V-Y)/3.6;K=0.24+0.76*(0.5-0.5*Math.cos(S*Math.PI))}let J=0.9+0.1*Math.sin((Number(W)||0)*0.42+(Number(j)||0)*1.9);return _Q(K*J*_Q($,0,1),0,1)}function wQ(W=1.7777777777777777){let j=_Q(Number(W)||1.7777777777777777,0.75,4.2),U=_Q((j-1.333)/2.223,0,1);return{vFovDeg:43-U*7.5,posY:0.95-U*0.28,posZ:11.4-U*2.15,lookY:0.05-U*0.18,lookZ:-5.4}}function zQ(W={},j=0,U="precision"){let $=Number(j)||0,V=U==="club"?1.18:U==="chill"?0.86:1,Y=_Q(W.subBass??W.bass??0,0,1.5),D=_Q(W.bass??Y,0,1.5),K=_Q(W.mid??0,0,1.5),J=_Q(W.high??0,0,1.5),S=_Q(W.energy??D*0.55+K*0.3+J*0.15,0,1.5),_=_Q(W.spectralFlux??0,0,1.5),G=_Q(W.incandescence??0.2+Y*0.45+S*0.35,0,1.5),F=_Q((0.58+Y*0.56+S*0.24)*V,0.52,1.45),v=_Q((1.05+Y*1.15+S*0.45)*V,0.95,2.85),M=_Q(19.5+K*9.5+_*13,18,42),p=_Q((0.62+Y*0.92+G*0.52)*($===3?0.78:1),0.45,2.35),w=_Q((0.45+S*1.15+D*0.65)*V,0.35,2.4),f=_Q((0.18+_*1.35+J*0.75)*V,0.15,2.2);return{buoyancy:F,plumeForce:v,vorticity:M,throatGlow:p,bioPulse:w,combSpark:f,energy:S,subBass:Y,mid:K,high:J,flux:_,modeGain:V}}function pQ(W=0,j=!1){let U=Math.max(0,Math.min(3,Math.round(Number(W)||0)));if(j)return{qualityTier:U,solidSteps:82,plumeSteps:24,shadowSteps:10,jacobiIterations:12};return[{qualityTier:0,solidSteps:96,plumeSteps:32,shadowSteps:12,jacobiIterations:18},{qualityTier:1,solidSteps:84,plumeSteps:26,shadowSteps:10,jacobiIterations:16},{qualityTier:2,solidSteps:74,plumeSteps:22,shadowSteps:8,jacobiIterations:14},{qualityTier:3,solidSteps:64,plumeSteps:18,shadowSteps:6,jacobiIterations:12}][U]}function o(W=256){let j=new Uint8Array(W*W*4),U=1369950691,$=()=>{return U=Math.imul(U,1664525)+1013904223>>>0,U>>>24};for(let Y=0;Y<W*W;Y++){let D=Y*4;j[D]=$(),j[D+1]=$(),j[D+2]=$(),j[D+3]=$()}for(let Y=0;Y<W;Y++)for(let D=0;D<W;D++){let K=D+37&W-1,J=Y+17&W-1;j[(Y*W+D)*4+1]=j[(J*W+K)*4];let S=D+89&W-1,_=Y+53&W-1;j[(Y*W+D)*4+3]=j[(_*W+S)*4+2]}let V=new Q.DataTexture(j,W,W,Q.RGBAFormat);return V.wrapS=Q.RepeatWrapping,V.wrapT=Q.RepeatWrapping,V.magFilter=Q.LinearFilter,V.minFilter=Q.LinearFilter,V.generateMipmaps=!1,V.needsUpdate=!0,V}let u=`out vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.0, 1.0);
}`,H=`precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uNoiseTex;
uniform sampler2D uBlueNoiseTex;
uniform sampler2D uFluidScalar;
uniform sampler2D uFluidVel;
uniform sampler2D uFluidNormal;
uniform float uFluidEncoded;
uniform float uFluidEncodeRange;
uniform vec2 uResolution;
uniform float uTime;
uniform float uSimTime;
uniform float uThroatGlow;
uniform float uBioPulse;
uniform float uEnergy;
uniform float uStageRig;
uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform float uTanHalfFov;
uniform mat4 uViewProjMatrix;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform vec3 uJellyLights[4];
uniform vec3 uJellyCols[4];
uniform float uSolidSteps;
uniform float uPlumeSteps;
uniform float uShadowSteps;
uniform vec4 uChimneyPos[5];
uniform vec4 uChimneyMeta[5];
vec3 safeNorm(vec3 v) {
float l = dot(v, v);
return l > 1e-8 ? v * inversesqrt(l) : vec3(0.0, 1.0, 0.0);
}
float sampleBlueJitter(vec2 fragCoord) {
return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}
float n3(vec3 x) {
vec3 p = floor(x);
vec3 f = fract(x);
f = f * f * (3.0 - 2.0 * f);
vec2 uv = (p.xy + vec2(37.0, 17.0) * p.z) + f.xy;
vec2 rg = texture(uNoiseTex, (uv + 0.5) / 256.0).yx;
return mix(rg.x, rg.y, f.z);
}
float fbm3(vec3 p) {
float v = 0.0;
float a = 0.52;
mat3 m = mat3(
0.80, 0.60, 0.00,
-0.60, 0.80, 0.00,
0.00, 0.00, 1.00
);
for (int i = 0; i < 4; i++) {
v += a * n3(p);
p = m * p * 2.04 + vec3(13.1, 7.4, 5.2);
a *= 0.48;
}
return v;
}
float smin(float a, float b, float k) {
float h = max(k - abs(a - b), 0.0) / k;
return min(a, b) - h * h * k * 0.25;
}
float getAbyssFloorBase(vec2 xz) {
float riftCenter = sin(xz.y * 0.085) * 2.15;
float distRift = abs(xz.x - riftCenter);
float valleyWalls = min(4.85, pow(distRift * 0.145, 1.62) * 3.95);
float crags = sin(xz.x * 0.36 + xz.y * 0.26) * 0.46
+ cos(xz.x * 0.68 - xz.y * 0.52) * 0.24
+ sin(xz.x * 1.28 + xz.y * 1.12) * 0.12;
float fissureCut = -exp(-distRift * distRift * 0.36) * 0.58;
return -3.20 + valleyWalls + crags + fissureCut;
}
float getAbyssFloorDetail(vec3 p) {
float baseH = getAbyssFloorBase(p.xz);
float n1 = n3(vec3(p.x * 0.52, 0.2, p.z * 0.52));
float n2 = n3(vec3(p.x * 1.42 + 4.3, 1.4, p.z * 1.42 - 2.1));
float n3v = n3(vec3(p.x * 3.6 - 1.7, 2.8, p.z * 3.6 + 5.9));
float ridge1 = (1.0 - abs(n1 * 2.0 - 1.0)) * 0.52;
float ridge2 = (1.0 - abs(n2 * 2.0 - 1.0)) * 0.24;
float microCrag = (n3v - 0.5) * 0.10;
return baseH + ridge1 + ridge2 + microCrag - 0.36;
}
float sdSulfideChimney(vec3 p, vec4 cPos, vec4 cMeta) {
vec3 q = p - vec3(cPos.x, cPos.y, cPos.z);
float h = cPos.w;
float rBase = cMeta.x;
float rTop = cMeta.y;
float seed = cMeta.z;
float hn = clamp(q.y / max(h, 0.1), 0.0, 1.0);
q.x += sin(hn * 3.6 + seed) * 0.22 * hn;
q.z += cos(hn * 3.1 + seed * 1.4) * 0.18 * hn;
float ang = atan(q.z, q.x);
float taper = mix(rBase, rTop, pow(hn, 0.72));
float flangeWave = sin(q.y * 5.2 + seed * 2.0 + sin(ang * 2.0 + seed) * 0.7);
float flangeLedge = pow(max(0.0, flangeWave), 3.0) * 0.30 * (1.0 - hn * 0.48) * smoothstep(0.08, 0.22, hn);
float lobe = (0.14 * sin(ang * 3.0 + q.y * 1.15 + seed)
+ 0.09 * cos(ang * 5.0 - q.y * 1.85 + seed * 1.7)) * (1.0 - hn * 0.35);
float rockNoise = (n3(q * 1.45 + vec3(seed * 3.1)) - 0.5) * 0.28
+ (n3(q * 3.8 + vec3(seed * 7.3)) - 0.5) * 0.10;
float rad = max(0.14, taper + flangeLedge + lobe * rBase + rockNoise);
float radialDist = length(q.xz) - rad;
float topCap = q.y - h + 0.08 * sin(ang * 4.0 + seed);
float dBody = max(radialDist, topCap);
vec3 qSub = q - vec3(cos(seed * 2.1) * rBase * 0.58, h * 0.36, sin(seed * 2.1) * rBase * 0.58);
float subHn = clamp((qSub.y + h * 0.36) / (h * 0.52), 0.0, 1.0);
float subRad = mix(rBase * 0.44, rTop * 0.52, subHn) + (n3(qSub * 2.4 + seed) - 0.5) * 0.14;
float dSub = max(length(qSub.xz) - subRad, qSub.y - h * 0.22);
dBody = smin(dBody, dSub, 0.34);
float craterDepth = 0.55;
float craterR = rTop * 0.62;
vec3 qCrater = vec3(q.x, q.y - (h - craterDepth * 0.45), q.z);
float dCrater = length(vec2(length(qCrater.xz) / max(craterR, 0.12), qCrater.y / craterDepth)) * craterR - craterR;
dBody = max(dBody, -dCrater * 0.85);
return dBody * 0.62;
}
vec2 mapAbyss(vec3 p) {
float floorH = getAbyssFloorDetail(p);
float dFloor = (p.y - floorH) * 0.44;
float dChim = 1e5;
int nearIdx = 0;
for (int i = 0; i < 5; i++) {
vec4 cp = uChimneyPos[i];
vec2 dXZ = p.xz - cp.xz;
float boundR = uChimneyMeta[i].x * 2.35;
float approxXZ = length(dXZ) - boundR;
if (approxXZ < dChim && p.y < cp.y + cp.w + 1.4) {
float d = sdSulfideChimney(p, cp, uChimneyMeta[i]);
if (d < dChim) {
dChim = d;
nearIdx = i;
}
}
}
float dScene = smin(dFloor, dChim, 0.46);
float matId = dChim < dFloor + 0.14 ? 1.0 : 0.0;
if (matId > 0.5) {
vec4 cp = uChimneyPos[nearIdx];
float topY = cp.y + cp.w;
float rApex = length(p.xz - cp.xz);
if (rApex < uChimneyMeta[nearIdx].y * 0.68 && p.y > topY - 0.58 && p.y < topY - 0.02) {
matId = 2.0;
}
}
return vec2(dScene, matId);
}
vec3 calcNormal(vec3 p, float tDist, float pixelRad) {
float eps = max(0.008, tDist * pixelRad * 1.15);
vec2 e = vec2(eps, -eps);
return safeNorm(
e.xyy * mapAbyss(p + e.xyy).x +
e.yyx * mapAbyss(p + e.yyx).x +
e.yxy * mapAbyss(p + e.yxy).x +
e.xxx * mapAbyss(p + e.xxx).x
);
}
vec3 applyVolcanicMicroBump(vec3 p, vec3 N, float tDist, float pixelRad) {
float footprint = tDist * pixelRad;
float microFade = 1.0 - smoothstep(0.015, 0.095, footprint);
if (microFade <= 0.001) return N;
float e = 0.035;
float f0 = fbm3(p * 3.4);
vec3 grad = vec3(
fbm3((p + vec3(e, 0.0, 0.0)) * 3.4) - f0,
fbm3((p + vec3(0.0, e, 0.0)) * 3.4) - f0,
fbm3((p + vec3(0.0, 0.0, e)) * 3.4) - f0
) / e;
return safeNorm(N - grad * 0.22 * microFade);
}
float calcAO(vec3 p, vec3 N) {
float occ = 0.0;
float w = 1.0;
for (int i = 1; i <= 4; i++) {
float h = 0.14 * float(i) * float(i);
float d = mapAbyss(p + N * h).x;
occ += (h - d) * w;
w *= 0.55;
}
return clamp(1.0 - 1.45 * occ, 0.12, 1.0);
}
float calcSoftShadow(vec3 ro, vec3 rd) {
float res = 1.0;
float t = 0.14;
int maxS = int(uShadowSteps);
for (int i = 0; i < 14; i++) {
if (i >= maxS) break;
float h = mapAbyss(ro + rd * t).x;
res = min(res, 5.5 * h / t);
t += clamp(h, 0.16, 0.85);
if (res < 0.04 || t > 11.0) break;
}
return clamp(res, 0.12, 1.0);
}
vec4 samplePlumeFluid(vec3 p, out vec3 outNormal, out float outHeat) {
float totalDens = 0.0;
float maxHeat = 0.0;
vec3 accNorm = vec3(0.0, 1.0, 0.0);
for (int i = 0; i < 5; i++) {
vec4 cp = uChimneyPos[i];
vec4 cm = uChimneyMeta[i];
float topY = cp.y + cp.w;
float dy = p.y - (topY - 0.15);
if (dy < -0.1 || dy > 8.6) continue;
float hn = clamp(dy / 8.5, 0.0, 1.0);
float swayX = sin(uSimTime * 0.42 + dy * 0.52 + cm.z) * (0.12 + hn * 0.88) + hn * 0.62;
float swayZ = cos(uSimTime * 0.35 + dy * 0.45 + cm.z * 1.3) * (0.10 + hn * 0.62);
vec2 rel = vec2(p.x - (cp.x + swayX), p.z - (cp.z + swayZ));
float plumeRad = cm.y * 0.92 + pow(hn, 0.72) * 2.15;
float r2 = dot(rel, rel) / max(plumeRad * plumeRad, 0.05);
if (r2 > 2.4) continue;
float uF = clamp(cm.w + (rel.x / 18.0), 0.02, 0.98);
float vF = clamp(0.06 + hn * 0.88, 0.02, 0.98);
vec4 sc = texture(uFluidScalar, vec2(uF, vF));
vec4 nf = texture(uFluidNormal, vec2(uF, vF));
vec3 advP = vec3(rel.x, dy - uSimTime * (1.35 + uEnergy * 0.52), rel.y);
float billow1 = fbm3(advP * (1.45 - hn * 0.40) + vec3(cm.z * 2.7, 0.0, cm.z));
float billow2 = n3(advP * 3.1 + vec3(0.0, -uSimTime * 1.8, cm.z * 4.1));
float cloudShape = billow1 * 0.72 + billow2 * 0.28;
float cfdDensity = clamp(sc.r * 0.95 + sc.g * 0.65 + sc.a * 0.42, 0.0, 2.0);
float envelope = exp(-r2 * 1.25) * smoothstep(0.0, 0.045, hn) * smoothstep(1.0, 0.14, hn);
float dens = envelope * (0.48 + cfdDensity * 1.15) * smoothstep(0.22, 0.72, cloudShape + cfdDensity * 0.28);
if (dens > 0.002) {
totalDens += dens;
float throatHeat = exp(-hn * 7.8) * (0.65 + sc.r * 0.75) * exp(-r2 * 1.5);
maxHeat = max(maxHeat, throatHeat);
vec3 nDec = safeNorm(vec3((nf.x * 2.0 - 1.0) * 1.25, (nf.y * 2.0 - 1.0) * 0.85 + 0.30, nf.z));
accNorm += nDec * dens;
}
}
outNormal = safeNorm(accNorm);
outHeat = maxHeat;
return vec4(accNorm, clamp(totalDens, 0.0, 2.4));
}
vec3 beerLambertWater(float dist) {
return exp(-vec3(0.18, 0.060, 0.035) * max(0.0, dist));
}
vec3 getAbyssWaterBg(vec3 rd) {
float upT = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
vec3 deepTrench = vec3(0.0012, 0.0055, 0.0155);
vec3 midPelagic = vec3(0.0045, 0.0185, 0.0440);
vec3 upperGlow = vec3(0.0105, 0.0410, 0.0880);
vec3 col = mix(deepTrench, midPelagic, smoothstep(0.18, 0.62, upT));
col = mix(col, upperGlow, smoothstep(0.56, 0.98, upT) * 0.85);
float cone = pow(max(0.0, dot(rd, safeNorm(vec3(-0.08, 0.32, -0.94)))), 5.0);
col += vec3(0.008, 0.028, 0.056) * cone * (0.65 + uEnergy * 0.30);
return col;
}
void main() {
vec2 res = max(uResolution, vec2(1.0));
vec2 ndc = vUv * 2.0 - 1.0;
float aspect = res.x / res.y;
vec3 ro = uCamPos;
vec3 forward = safeNorm(uCamTarget - ro);
vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
vec3 up = cross(right, forward);
vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
float pixelRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
float jitter = sampleBlueJitter(gl_FragCoord.xy);
float t = 0.25;
float tPrev = 0.25;
float maxT = 36.0;
bool hitSolid = false;
float hitMat = 0.0;
int maxSolid = int(uSolidSteps);
for (int i = 0; i < 104; i++) {
if (i >= maxSolid) break;
vec3 p = ro + rd * t;
vec2 resMap = mapAbyss(p);
float eps = max(0.0035, t * pixelRad * 0.42);
if (resMap.x < eps) {
float lo = tPrev;
float hi = t;
for (int b = 0; b < 3; b++) {
float mid = 0.5 * (lo + hi);
vec2 rm = mapAbyss(ro + rd * mid);
if (rm.x < eps) {
hi = mid;
hitMat = rm.y;
} else {
lo = mid;
}
}
t = hi;
hitSolid = true;
break;
}
tPrev = t;
t += resMap.x;
if (t > maxT) break;
}
vec3 bgCol = getAbyssWaterBg(rd);
vec3 col = bgCol;
float sceneDepth = maxT;
vec3 keyDir = safeNorm(vec3(-0.32, 0.68, 0.66));
vec3 rimDir = safeNorm(vec3(0.45, 0.72, -0.52));
vec3 keyCol = uStageRig > 2.5 ? vec3(0.62, 0.78, 0.96) : vec3(1.25, 1.04, 0.82);
if (hitSolid) {
sceneDepth = t;
vec3 p = ro + rd * t;
vec3 Ngeom = calcNormal(p, t, pixelRad);
vec3 N = applyVolcanicMicroBump(p, Ngeom, t, pixelRad);
vec3 V = -rd;
float ao = pow(calcAO(p, Ngeom), 1.42);
float sh = calcSoftShadow(p + Ngeom * 0.045, keyDir);
float grain = fbm3(p * 1.45);
float micro = fbm3(p * 5.2);
float riftCenter = sin(p.z * 0.085) * 2.15;
float distRift = abs(p.x - riftCenter);
vec3 basalt = mix(vec3(0.011, 0.015, 0.022), vec3(0.042, 0.048, 0.056), grain * 0.68 + micro * 0.32);
vec3 sulfideOchre = vec3(0.22, 0.115, 0.046) * (0.62 + micro * 0.74);
vec3 anhydriteCrust = vec3(0.32, 0.29, 0.24) * (0.68 + micro * 0.56);
vec3 albedo = basalt;
float specRough = 0.52;
if (hitMat > 0.5) {
float ledgeMask = smoothstep(0.36, 0.86, N.y) * (0.50 + 0.50 * micro);
float heightCrust = smoothstep(-0.6, 2.0, p.y) * (0.40 + 0.60 * grain);
albedo = mix(vec3(0.026, 0.024, 0.024), sulfideOchre, 0.44 + 0.38 * grain);
albedo = mix(albedo, anhydriteCrust, clamp(ledgeMask * 0.52 + heightCrust * 0.24, 0.0, 0.66));
specRough = 0.42;
} else {
float sedMask = smoothstep(6.8, 0.9, distRift) * smoothstep(0.34, 0.82, grain);
albedo = mix(basalt, sulfideOchre * 0.62, sedMask * 0.54);
float matPatch = smoothstep(0.70, 0.88, grain) * smoothstep(5.0, 1.4, distRift) * smoothstep(0.48, 0.85, N.y);
albedo = mix(albedo, anhydriteCrust * 0.48, matPatch * 0.42);
specRough = 0.58;
}
float diffKey = max(0.0, dot(N, keyDir)) * sh;
float diffRim = max(0.0, dot(N, rimDir));
vec3 H = safeNorm(keyDir + V);
float spec = pow(max(0.0, dot(N, H)), mix(16.0, 44.0, 1.0 - specRough)) * sh * (0.26 + 0.42 * micro);
float fres = pow(1.0 - max(0.0, dot(N, V)), 4.2);
float beamDist = length(p - ro);
float rovSpot = exp(-beamDist * 0.068) * smoothstep(0.50, 0.96, dot(rd, forward));
vec3 lit = albedo * (
vec3(0.014, 0.042, 0.082) * (0.30 + 0.70 * max(0.0, N.y)) * ao
+ keyCol * diffKey * (0.72 + rovSpot * 2.15)
+ vec3(0.06, 0.22, 0.44) * diffRim * 0.48 * ao
);
lit += keyCol * spec * (0.28 + rovSpot * 1.15);
lit += vec3(0.018, 0.072, 0.135) * fres * ao * 0.45;
vec3 thermalBounce = vec3(0.0);
for (int i = 0; i < 5; i++) {
vec4 cp = uChimneyPos[i];
vec3 ventApex = vec3(cp.x, cp.y + cp.w - 0.10, cp.z);
vec3 toVent = ventApex - p;
float dv = length(toVent);
float att = 1.0 / (1.0 + dv * dv * 0.75);
float ndl = max(0.08, dot(N, toVent / max(dv, 0.001)));
thermalBounce += vec3(1.35, 0.38, 0.07) * att * ndl * uThroatGlow * 0.85;
}
lit += albedo * thermalBounce * 1.65;
if (hitMat > 1.5) {
float throatPulse = 0.82 + 0.18 * sin(uSimTime * 2.2 + p.x * 1.7);
lit += vec3(2.35, 0.56, 0.09) * uThroatGlow * throatPulse * (0.65 + 0.35 * micro);
} else if (hitMat < 0.5) {
float crack = abs(p.x - riftCenter + sin(p.z * 0.52) * 0.78);
float crackMask = exp(-crack * 11.0) * smoothstep(-2.55, -3.40, p.y) * smoothstep(0.35, 0.74, micro);
lit += vec3(1.45, 0.34, 0.05) * crackMask * uThroatGlow * 0.62;
}
for (int j = 0; j < 4; j++) {
vec3 toJ = uJellyLights[j] - p;
float dj = length(toJ);
float jAtt = 1.0 / (1.0 + dj * dj * 0.22);
float jNdl = max(0.0, dot(N, toJ / max(dj, 0.001)));
lit += albedo * uJellyCols[j] * jAtt * (0.32 + 0.68 * jNdl) * (0.68 + uBioPulse * 0.62);
}
vec3 transmittance = beerLambertWater(t);
vec3 inScatter = bgCol * (vec3(1.0) - transmittance) * 1.08;
col = lit * transmittance + inScatter;
vec4 clipPos = uViewProjMatrix * vec4(p, 1.0);
gl_FragDepth = clamp((clipPos.z / clipPos.w) * 0.5 + 0.5, 0.0, 0.99999);
} else {
gl_FragDepth = 0.99999;
}
float invRdz = abs(rd.z) > 1e-4 ? (1.0 / rd.z) : 1e4;
float tzA = (-2.2 - ro.z) * invRdz;
float tzB = (-11.8 - ro.z) * invRdz;
float tStart = max(1.5, min(tzA, tzB));
float tEnd = min(sceneDepth, max(tzA, tzB));
if (tEnd > tStart + 0.15) {
int pSteps = int(uPlumeSteps);
float stepLen = (tEnd - tStart) / float(pSteps);
vec3 plumeAccum = vec3(0.0);
float plumeTrans = 1.0;
for (int s = 0; s < 36; s++) {
if (s >= pSteps || plumeTrans < 0.03) break;
float tm = tStart + (float(s) + jitter) * stepLen;
vec3 mp = ro + rd * tm;
if (mp.y < -2.4 || mp.y > 10.2) continue;
vec3 pNorm;
float pHeat;
vec4 pSample = samplePlumeFluid(mp, pNorm, pHeat);
float dens = pSample.a;
if (dens > 0.006) {
float ndlKey = clamp(dot(pNorm, keyDir) * 0.5 + 0.5, 0.0, 1.0);
float ndlTop = clamp(pNorm.y * 0.5 + 0.5, 0.0, 1.0);
vec3 sootDark = vec3(0.005, 0.009, 0.016);
vec3 sootLit = vec3(0.042, 0.062, 0.088);
vec3 sootBase = mix(sootDark, sootLit, pow(ndlKey, 1.35) * 0.72 + ndlTop * 0.28);
vec3 throatScatter = vec3(1.95, 0.52, 0.09) * pHeat * uThroatGlow * (0.95 + 0.45 * (1.0 - ndlTop));
vec3 jellyBounce = vec3(0.0);
for (int j = 0; j < 4; j++) {
vec3 dJ = uJellyLights[j] - mp;
float dist2 = dot(dJ, dJ);
jellyBounce += uJellyCols[j] * (1.0 / (1.0 + dist2 * 0.22)) * (0.24 + 0.24 * uBioPulse);
}
vec3 sampleCol = (sootBase + throatScatter + jellyBounce * 0.52) * beerLambertWater(tm * 0.55);
float alpha = 1.0 - exp(-dens * stepLen * 1.42);
plumeAccum += plumeTrans * sampleCol * alpha;
plumeTrans *= (1.0 - alpha);
}
}
col = col * plumeTrans + plumeAccum;
}
vec3 snowGrid = (ro + rd * min(sceneDepth * 0.65, 10.5)) * 3.1 + vec3(0.0, -uSimTime * 0.14, 0.0);
float snowSpec = pow(max(0.0, n3(snowGrid) * n3(snowGrid * 2.3 + 4.1)), 12.0);
col += vec3(0.14, 0.36, 0.56) * snowSpec * (0.38 + uEnergy * 0.30);
if (uTintStrength > 0.001) {
vec3 tintedHaze = mix(vec3(1.0), uTintColor * 1.15, uTintStrength * 0.22);
col *= mix(vec3(1.0), tintedHaze, 0.38);
}
col = max(col, vec3(0.0));
if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
outColor = vec4(col, 1.0);
}`;function UQ(){let U=[],$=[],V=[],Y=[];for(let J=0;J<=28;J++){let S=J/28,_=S*Math.PI*0.56,G=S>0.82?Math.pow((S-0.82)/0.18,1.5)*0.08:0,F=Math.pow(Math.sin(_),0.86)*0.96-G,v=Math.pow(Math.max(0,Math.cos(_)),0.78)*0.68-0.06-(S>0.86?(S-0.86)*0.35:0),M=Math.pow(Math.max(0,(S-0.6)/0.4),1.5);for(let p=0;p<=56;p++){let w=p/56,f=w*Math.PI*2,l=1+0.062*Math.cos(f*16)*M+0.024*Math.cos(f*8)*Math.sin(S*Math.PI),x=Math.max(0.002,F*l),d=v-0.042*Math.abs(Math.sin(f*8))*M,g=Math.cos(f)*x,c=Math.sin(f)*x;U.push(g,d,c),$.push(g,d+0.35,c),V.push(w,S)}}let D=57;for(let J=0;J<28;J++)for(let S=0;S<56;S++){let _=J*D+S,G=_+1,F=_+D,v=F+1;Y.push(_,F,G,G,F,v)}let K=new Q.BufferGeometry;return K.setAttribute("position",new Q.Float32BufferAttribute(U,3)),K.setAttribute("normal",new Q.Float32BufferAttribute($,3)),K.setAttribute("uv",new Q.Float32BufferAttribute(V,2)),K.setIndex(Y),K.computeVertexNormals(),K}function PQ(){let U=[],$=[],V=[];for(let K=0;K<=18;K++){let J=K/18,S=J*Math.PI,_=Math.sin(S)*(0.42*(1-J*0.35))+0.08*(1-J),G=0.24+Math.cos(S)*0.16-J*0.14;for(let F=0;F<=48;F++){let v=F/48,M=v*Math.PI*2,p=0.45+0.55*Math.pow(0.5+0.5*Math.cos(M*4),1.65),w=1+0.08*Math.sin(M*16+J*6),f=Math.max(0.004,_*p*w);U.push(Math.cos(M)*f,G,Math.sin(M)*f),$.push(v,J)}}let Y=49;for(let K=0;K<18;K++)for(let J=0;J<48;J++){let S=K*Y+J,_=S+1,G=S+Y,F=G+1;V.push(S,G,_,_,G,F)}let D=new Q.BufferGeometry;return D.setAttribute("position",new Q.Float32BufferAttribute(U,3)),D.setAttribute("uv",new Q.Float32BufferAttribute($,2)),D.setIndex(V),D.computeVertexNormals(),D}function P(){let W=[],j=[],U=[],$=[],V=0,Y=({ringR:K,length:J,halfWidth:S,angle:_,segs:G,seed:F,isOral:v})=>{let M=Math.cos(_)*K,p=Math.sin(_)*K,w=-Math.sin(_),f=Math.cos(_),l=Math.cos(_),x=Math.sin(_);for(let d=0;d<=G;d++){let g=d/G,c=(v?0.04:-0.18)-g*J,h=v?(0.55+0.45*Math.sin(g*Math.PI*0.92))*(1-g*0.72)*(1+0.34*Math.sin(g*26+F*6.28)):1-g*0.84,JQ=S*Math.max(0.08,h),n=v?g*5.2+F*6.28:g*2.1+F*6.28,X=Math.cos(n),Z=Math.sin(n),z=(w*X+l*Z)*JQ,L=(f*X+x*Z)*JQ;W.push(M-z,c,p-L),W.push(M+z,c,p+L),j.push(0,g,1,g),U.push(F,v?1:0,_,F,v?1:0,_)}for(let d=0;d<G;d++){let g=V+d*2,c=g+1,h=g+2,JQ=g+3;$.push(g,h,c,c,h,JQ)}V+=(G+1)*2};for(let K=0;K<4;K++)Y({ringR:0.15,length:2.55+K%2*0.34,halfWidth:0.175,angle:K/4*Math.PI*2+0.35,segs:34,seed:K/4,isOral:!0});for(let K=0;K<20;K++){let J=K/20;Y({ringR:0.72+0.05*Math.sin(K*2.1),length:2.1+0.92*Math.abs(Math.sin(K*1.7+0.4)),halfWidth:0.015,angle:J*Math.PI*2,segs:28,seed:J,isOral:!1})}let D=new Q.BufferGeometry;return D.setAttribute("position",new Q.Float32BufferAttribute(W,3)),D.setAttribute("uv",new Q.Float32BufferAttribute(j,2)),D.setAttribute("aMeta",new Q.Float32BufferAttribute(U,3)),D.setIndex($),D.computeVertexNormals(),D}function b(W,j,U){W.resetEmitters();let $=U.plumeForce,V=0.55+U.energy*0.45;for(let K=0;K<LQ.length;K++){let J=LQ[K],S=Math.sin(j*(1.8+K*0.25)+J.seed),_=Math.cos(j*(1.1+K*0.18)+J.seed*1.7);W.setEmitter(K,{x:J.domainX+_*0.012,y:0.09,radius:0.044+(K<2?0.01:0),fx:_*0.55*V,fy:(2.35+0.45*S)*$,temp:1.35+U.subBass*0.65,dyeR:1.48*(0.85+U.energy*0.35),dyeG:1.12*(0.8+U.mid*0.32),dyeB:0,dyeA:0.95,active:1})}let Y=0.5+Math.sin(j*0.42)*0.32,D=0.56+Math.cos(j*0.36)*0.14;W.setEmitter(5,{x:Y,y:D,radius:0.085,fx:Math.cos(j*0.55)*1.15*V,fy:0.85*$,temp:0.55,dyeR:0.32,dyeG:0.45,dyeB:0,dyeA:0.35,active:1})}function I(W,j,U={}){let{renderer:$=null,qualityTier:V=0,isSoftwareGl:Y=!1}=U||{},D=[],K=(O)=>{return D.push(O),O};W.background=new Q.Color(67087),W.fog=null;let J=new cQ($,{profile:"ink",aspect:1.6,qualityTier:V,isSoftwareGl:Boolean(Y),baseVelHeight:224,dyeMultiplier:1.75,jacobiIterations:18,wrapS:Q.ClampToEdgeWrapping,wrapT:Q.ClampToEdgeWrapping}),S=K(o(256)),_=j?.blueNoise||S,G=LQ.map((O)=>({...O,baseY:DQ(O.x,O.z)-0.35})),F=G.map((O)=>new Q.Vector4(O.x,O.baseY,O.z,O.height)),v=G.map((O)=>new Q.Vector4(O.baseRadius,O.topRadius,O.seed,O.domainX)),M=pQ(V,Y),p=zQ({energy:0,bass:0,mid:0,high:0,simTime:2.5},0,"precision"),w=1600,f=1200,l=K(new Q.BufferGeometry);l.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let x=[new Q.Vector3(-3.6,1.4,-2.6),new Q.Vector3(0.4,1.8,-2.2),new Q.Vector3(4.1,1.3,-3.1),new Q.Vector3(-7.6,2,-4.6)],d=[new Q.Color(2680063),new Q.Color(13125887),new Q.Color(3841279),new Q.Color(3077304)],g={uNoiseTex:{value:S},uBlueNoiseTex:{value:_},uFluidScalar:{value:J.scalarTexture},uFluidVel:{value:J.velocityTexture},uFluidNormal:{value:J.normalTexture},uFluidEncoded:{value:J.encodedMode?1:0},uFluidEncodeRange:{value:J.encodeRange},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:2.5},uSimTime:{value:2.5},uThroatGlow:{value:0.72},uBioPulse:{value:0.55},uEnergy:{value:0},uStageRig:{value:0},uCamPos:{value:new Q.Vector3(0,0.85,10.6)},uCamTarget:{value:new Q.Vector3(0,0,-5.4)},uTanHalfFov:{value:Math.tan(40*Math.PI/360)},uViewProjMatrix:{value:new Q.Matrix4},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uJellyLights:{value:x},uJellyCols:{value:d},uSolidSteps:{value:M.solidSteps},uPlumeSteps:{value:M.plumeSteps},uShadowSteps:{value:M.shadowSteps},uChimneyPos:{value:F},uChimneyMeta:{value:v}},c=K(new Q.ShaderMaterial({glslVersion:Q.GLSL3,uniforms:g,vertexShader:u,fragmentShader:H,depthTest:!1,depthWrite:!0,toneMapped:!1})),h=new Q.Mesh(l,c);h.frustumCulled=!1,h.renderOrder=0,W.add(h);let JQ=()=>{g.uFluidScalar.value=J.scalarTexture,g.uFluidVel.value=J.velocityTexture,g.uFluidNormal.value=J.normalTexture,g.uFluidEncoded.value=J.encodedMode?1:0,g.uFluidEncodeRange.value=J.encodeRange};if($){J.setDynamicParams({buoyancy:0.68,vorticityStrength:21,swirlStrength:0.14});let O=Y?64:80;J.warmup($,O,(m,i,e,XQ)=>{let $Q=zQ({bass:0.38,mid:0.34,high:0.25,energy:0.34,simTime:XQ+1},0,"precision");b(m,XQ+1,$Q)},0.020833333333333332),JQ()}let n=K(UQ()),X=K(PQ()),Z=K(P()),z=[{core:1623295,rim:7796479,organ:4385023,accent:10772223},{core:9323775,rim:16742632,organ:16732872,accent:5433599},{core:2527999,rim:8182015,organ:6468863,accent:12744959},{core:1501364,rim:9371616,organ:3735504,accent:4761855}],q=[{cx:-3.55,cz:-1.95,baseY:1.25,radX:1.25,radZ:0.85,speed:0.22,phase:0.35,cycle:28,scale:0.92,pal:0},{cx:-0.25,cz:-1.4,baseY:1.95,radX:1.05,radZ:0.8,speed:0.19,phase:1.65,cycle:30,scale:1.04,pal:1},{cx:4.35,cz:-2.45,baseY:1.35,radX:1.25,radZ:0.9,speed:0.24,phase:2.85,cycle:26,scale:0.88,pal:2},{cx:-0.95,cz:-7.85,baseY:2.75,radX:1.45,radZ:1,speed:0.18,phase:4.1,cycle:29,scale:0.74,pal:3},{cx:-7.95,cz:-3.45,baseY:1.68,radX:1.55,radZ:1.1,speed:0.2,phase:0.95,cycle:27,scale:0.94,pal:3},{cx:8.35,cz:-3.8,baseY:1.65,radX:1.6,radZ:1.05,speed:0.21,phase:3.45,cycle:31,scale:0.9,pal:0},{cx:-11.4,cz:-5.2,baseY:2.15,radX:1.75,radZ:1.2,speed:0.17,phase:5.05,cycle:28,scale:0.86,pal:1},{cx:11.6,cz:-5.1,baseY:2.05,radX:1.75,radZ:1.15,speed:0.18,phase:2.25,cycle:29,scale:0.84,pal:2}].map((O,m)=>{let i=z[O.pal%z.length],e=new Q.Group;W.add(e);let XQ=K(new Q.ShaderMaterial({transparent:!0,depthTest:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.NormalBlending,uniforms:{uTime:{value:0},uPhase:{value:O.phase},uOpacity:{value:1},uCoreCol:{value:new Q.Color(i.core)},uRimCol:{value:new Q.Color(i.rim)},uAccentCol:{value:new Q.Color(i.accent)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uBioPulse:{value:0.55},uCombSpark:{value:0.25}},vertexShader:`uniform float uTime;
uniform float uPhase;
uniform float uBioPulse;
varying vec2 vUv;
varying vec3 vObjPos;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying float vWave;
void main() {
vUv = uv;
vec3 p = position;
float margin = smoothstep(0.18, 1.0, uv.y);
float swimCycle = uTime * 2.15 + uPhase * 1.9 - uv.y * 1.55;
float pulse = sin(swimCycle);
vWave = 0.5 + 0.5 * pulse;
float radialExpand = 1.0 + pulse * (0.16 + 0.04 * min(1.2, uBioPulse)) * margin;
p.x *= radialExpand;
p.z *= radialExpand;
p.y *= 1.0 - sin(uTime * 2.15 + uPhase * 1.9) * 0.095;
p.y += cos(swimCycle) * 0.038 * margin;
vObjPos = p;
vec4 wp = modelMatrix * vec4(p, 1.0);
vWorldPos = wp.xyz;
vWorldNorm = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uPhase;
uniform float uOpacity;
uniform vec3 uCoreCol;
uniform vec3 uRimCol;
uniform vec3 uAccentCol;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform float uBioPulse;
uniform float uCombSpark;
varying vec2 vUv;
varying vec3 vObjPos;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying float vWave;
void main() {
vec3 N = normalize(gl_FrontFacing ? vWorldNorm : -vWorldNorm);
vec3 V = normalize(cameraPosition - vWorldPos);
float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
float fres = 0.04 + 0.96 * pow(1.0 - ndotv, 2.35);
float phi = atan(vObjPos.z, vObjPos.x);
float combMask = pow(0.5 + 0.5 * cos(phi * 8.0), 6.0) * smoothstep(0.06, 0.25, vUv.y);
float travelWave = pow(0.5 + 0.5 * sin(vUv.y * 9.5 - uTime * 3.8 + uPhase * 2.0), 3.0);
float combFlicker = 0.45 + 0.55 * sin(vUv.y * 28.0 - uTime * 7.5 + phi * 4.0);
float combGlow = combMask * (0.35 + travelWave * 1.15 + combFlicker * uCombSpark * 0.75);
float marginRing = exp(-pow((vUv.y - 0.91) * 14.0, 2.0));
float subScatter = smoothstep(0.95, 0.15, vUv.y) * (0.28 + 0.32 * vWave);
vec3 coreC = mix(uCoreCol, uTintColor * 1.15, uTintStrength * 0.62);
vec3 rimC = mix(uRimCol, mix(uRimCol, uTintColor * 1.35, 0.75), uTintStrength * 0.70);
vec3 accC = mix(uAccentCol, uTintColor * 1.25, uTintStrength * 0.55);
vec3 glassBody = coreC * (0.14 + subScatter * 0.28);
vec3 rimLight = rimC * fres * (1.28 + uBioPulse * 0.72);
vec3 combLight = mix(rimC, accC, 0.45) * combGlow * (0.85 + uBioPulse * 0.78);
vec3 lappetLight = rimC * marginRing * (1.35 + uBioPulse * 0.85);
vec3 L = normalize(vec3(-0.35, 0.72, 0.60));
vec3 H = normalize(L + V);
float spec = pow(max(0.0, dot(N, H)), 48.0) * 0.55;
vec3 col = glassBody + rimLight + combLight + lappetLight + vec3(0.75, 0.92, 1.0) * spec;
float dist = length(cameraPosition - vWorldPos);
vec3 waterAtt = exp(-vec3(0.11, 0.042, 0.026) * max(0.0, dist - 2.0));
col *= waterAtt;
float alpha = clamp((0.12 + fres * 0.74 + combGlow * 0.34 + marginRing * 0.42) * uOpacity, 0.0, 0.96);
gl_FragColor = vec4(col, alpha);
}`})),$Q=K(new Q.ShaderMaterial({transparent:!0,depthTest:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uPhase:{value:O.phase},uOpacity:{value:1},uOrganCol:{value:new Q.Color(i.organ)},uAccentCol:{value:new Q.Color(i.accent)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uBioPulse:{value:0.55}},vertexShader:`uniform float uTime;
uniform float uPhase;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
void main() {
vUv = uv;
vec3 p = position;
float breathe = 1.0 + sin(uTime * 2.15 + uPhase * 1.9 + 0.35) * 0.08;
p.xz *= breathe;
vec4 wp = modelMatrix * vec4(p, 1.0);
vWorldPos = wp.xyz;
vWorldNorm = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uPhase;
uniform float uOpacity;
uniform vec3 uOrganCol;
uniform vec3 uAccentCol;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform float uBioPulse;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
void main() {
vec3 N = normalize(gl_FrontFacing ? vWorldNorm : -vWorldNorm);
vec3 V = normalize(cameraPosition - vWorldPos);
float ndv = abs(dot(N, V));
float lacyRim = pow(1.0 - ndv, 1.45) * 0.82 + 0.18 * ndv;
float petalRib = 0.55 + 0.45 * pow(0.5 + 0.5 * cos(vUv.x * 25.1327), 2.0);
float heartPulse = 0.76 + 0.24 * sin(uTime * 2.15 + uPhase * 1.9);
vec3 c1 = mix(uOrganCol, uTintColor * 1.35, uTintStrength * 0.65);
vec3 c2 = mix(uAccentCol, uTintColor * 1.15, uTintStrength * 0.55);
vec3 col = mix(c1, c2, vUv.y * 0.70) * lacyRim * petalRib * heartPulse * (0.78 + uBioPulse * 0.68);
float dist = length(cameraPosition - vWorldPos);
col *= exp(-vec3(0.11, 0.042, 0.026) * max(0.0, dist - 2.0));
float alpha = clamp(lacyRim * petalRib * 0.42 * uOpacity, 0.0, 0.72);
gl_FragColor = vec4(col * uOpacity, alpha);
}`})),a=K(new Q.ShaderMaterial({transparent:!0,depthTest:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uPhase:{value:O.phase},uOpacity:{value:1},uCoreCol:{value:new Q.Color(i.core)},uRimCol:{value:new Q.Color(i.rim)},uAccentCol:{value:new Q.Color(i.accent)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uBioPulse:{value:0.55},uVelDrift:{value:new Q.Vector3(0,0,0)}},vertexShader:`attribute vec3 aMeta;
uniform float uTime;
uniform float uPhase;
uniform vec3 uVelDrift;
varying vec2 vUv;
varying float vIsOral;
varying float vSeed;
varying vec3 vWorldPos;
void main() {
vUv = uv;
vSeed = aMeta.x;
vIsOral = aMeta.y;
float v = uv.y;
vec3 p = position;
float bellSync = sin(uTime * 2.15 + uPhase * 1.9 - 1.35);
float attachPull = (1.0 - smoothstep(0.0, 0.25, v));
p.x *= 1.0 + bellSync * 0.14 * attachPull * (1.0 - vIsOral * 0.65);
p.z *= 1.0 + bellSync * 0.14 * attachPull * (1.0 - vIsOral * 0.65);
float lag = v * (vIsOral > 0.5 ? 4.4 : 5.6);
float amp = pow(v, 1.28) * (vIsOral > 0.5 ? 0.36 : 0.56);
float waveA = uTime * 2.05 - lag + uPhase * 1.6 + vSeed * 6.283;
float waveB = uTime * 1.45 - lag * 0.78 + uPhase + aMeta.z;
p.x += sin(waveA) * amp + cos(waveB) * amp * 0.38 - uVelDrift.x * pow(v, 1.4) * 0.55;
p.z += cos(waveA * 0.88 + 0.6) * amp * 0.86 + sin(waveB) * amp * 0.32 - uVelDrift.z * pow(v, 1.4) * 0.55;
p.y += sin(waveA * 0.7) * 0.06 * v;
vec4 wp = modelMatrix * vec4(p, 1.0);
vWorldPos = wp.xyz;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uPhase;
uniform float uOpacity;
uniform vec3 uCoreCol;
uniform vec3 uRimCol;
uniform vec3 uAccentCol;
uniform vec3 uTintColor;
uniform float uTintStrength;
uniform float uBioPulse;
varying vec2 vUv;
varying float vIsOral;
varying float vSeed;
varying vec3 vWorldPos;
void main() {
float v = vUv.y;
float edge = abs(vUv.x * 2.0 - 1.0);
float frill = vIsOral > 0.5
? (0.28 + 0.72 * pow(edge, 1.6)) * (0.68 + 0.32 * sin(v * 34.0 + vSeed * 12.0))
: (1.0 - edge * edge * 0.55);
float nodes = 0.55 + 0.45 * pow(0.5 + 0.5 * sin(v * 18.0 - uTime * 3.4 + vSeed * 18.0), 4.0);
float lenFade = smoothstep(0.0, 0.06, v) * pow(1.0 - v, vIsOral > 0.5 ? 1.15 : 1.45);
vec3 cCore = mix(uCoreCol, uTintColor * 1.2, uTintStrength * 0.60);
vec3 cRim = mix(uRimCol, uTintColor * 1.35, uTintStrength * 0.68);
vec3 cAcc = mix(uAccentCol, uTintColor * 1.25, uTintStrength * 0.55);
vec3 col = mix(cRim, mix(cCore, cAcc, v * 0.65), v) * frill * nodes * (0.72 + uBioPulse * 0.68);
float dist = length(cameraPosition - vWorldPos);
col *= exp(-vec3(0.11, 0.042, 0.026) * max(0.0, dist - 2.0));
float alpha = lenFade * frill * (vIsOral > 0.5 ? 0.56 : 0.44) * uOpacity;
gl_FragColor = vec4(col * lenFade * uOpacity, alpha);
}`})),ZQ=new Q.Mesh(X,$Q);ZQ.renderOrder=10;let IQ=new Q.Mesh(Z,a);IQ.renderOrder=12;let SQ=new Q.Mesh(n,XQ);return SQ.renderOrder=14,e.add(ZQ,IQ,SQ),e.scale.setScalar(O.scale),{spec:O,group:e,bellMat:XQ,organMat:$Q,appendMat:a,idx:m,prevPos:new Q.Vector3(O.cx,O.baseY,O.cz),lastAlpha:1,lastClearance:2}}),A=gQ(7419),B=Y?320:680,R=K(new Q.BufferGeometry),k=new Float32Array(B*3),T=new Float32Array(B);for(let O=0;O<B;O++)k[O*3]=(A()-0.5)*32,k[O*3+1]=-2.2+A()*9.5,k[O*3+2]=6.5-A()*19,T[O]=A();R.setAttribute("position",new Q.BufferAttribute(k,3)),R.setAttribute("aSeed",new Q.BufferAttribute(T,1));let y=K(new Q.ShaderMaterial({transparent:!0,depthTest:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uBioPulse:{value:0.5},uPixelRatio:{value:1}},vertexShader:`attribute float aSeed;
uniform float uTime;
uniform float uPixelRatio;
varying float vAlpha;
varying float vSeed;
void main() {
vSeed = aSeed;
vec3 p = position;
p.y = mod(p.y + 2.4 - uTime * (0.08 + aSeed * 0.06), 9.6) - 2.4;
p.x += sin(uTime * 0.35 + aSeed * 18.0) * 0.32;
p.z += cos(uTime * 0.28 + aSeed * 14.0) * 0.24;
vec4 mv = modelViewMatrix * vec4(p, 1.0);
float dist = max(1.5, -mv.z);
vAlpha = smoothstep(22.0, 4.0, dist) * (0.28 + 0.42 * sin(uTime * 1.6 + aSeed * 25.0) * 0.5 + 0.22);
gl_PointSize = clamp((14.0 + aSeed * 14.0) * uPixelRatio / dist, 1.2, 4.2);
gl_Position = projectionMatrix * mv;
}`,fragmentShader:`precision highp float;
uniform float uBioPulse;
varying float vAlpha;
varying float vSeed;
void main() {
vec2 c = gl_PointCoord - 0.5;
float r2 = dot(c, c);
if (r2 > 0.25) discard;
float soft = exp(-r2 * 14.0);
vec3 col = mix(vec3(0.45, 0.72, 0.92), vec3(0.55, 0.92, 1.0), vSeed) * (0.65 + uBioPulse * 0.35);
gl_FragColor = vec4(col, soft * vAlpha * 0.55);
}`})),E=new Q.Points(R,y);E.renderOrder=18,W.add(E);let C=new Q.Vector3,s=new Q.Vector3,qQ=2,QQ=0;return{scaleTier:V0.TIER_2_FLUID,vFovDeg:40,initialTime:2.6,exposure:1.08,chromatic:0.0007,vignette:0.24,grain:0.01,anamorphic:0.09,anamorphicTint:5433599,bloom:{threshold:1.32,strength:0.36,radius:0.34},cameraConfig:{baseDist:11.4,heroHalfWidth:10.2,margin:1.06,minFactor:0.85,maxFactor:1.25},warmup(O,m=80,i=null,e={}){if(!O)return;let XQ=e.qualityTier??V,$Q=e.isSoftwareGl??Boolean(Y);J.syncBudget(O,{aspect:1.6,qualityTier:XQ,isSoftwareGl:$Q});let a=i?.bass??0.42,ZQ=i?.mid??0.36,IQ=i?.high??0.28,SQ=i?.rmsLin??0.36,MQ=Math.max(48,Math.min(120,Math.round(Number(m)||80)));J.warmup(O,MQ,(uQ,dQ,yQ,oQ)=>{let Z0=zQ({bass:a,mid:ZQ,high:IQ,energy:SQ,simTime:oQ+1},0,"precision");b(uQ,oQ+1,Z0)},0.020833333333333332),JQ()},update({ballistics:O,camera:m,yaw:i=0,pitch:e=0,aspect:XQ=1.7777777777777777,pixelRatio:$Q=1,dt:a=0.016666666666666666,stageRig:ZQ=0,ballisticsMode:IQ="precision",pointer:SQ=null,qualityTier:MQ,colorTintHex:uQ,colorTintStrength:dQ,resolutionWidth:yQ,resolutionHeight:oQ}){let Z0=Number.isFinite(MQ)?MQ:V;if(M=pQ(Z0,Y),g.uSolidSteps.value=M.solidSteps,g.uPlumeSteps.value=M.plumeSteps,g.uShadowSteps.value=M.shadowSteps,yQ>0&&oQ>0)w=yQ,f=oQ,g.uResolution.value.set(yQ,oQ);let bQ=O.simTime,X0=Math.max(0.004,Math.min(0.05,Number(a)||0.016666666666666666)),iQ=zQ(O,ZQ,IQ);if(p=iQ,g.uTime.value=O.time,g.uSimTime.value=bQ,g.uThroatGlow.value=iQ.throatGlow,g.uBioPulse.value=iQ.bioPulse,g.uEnergy.value=iQ.energy,g.uStageRig.value=Number(ZQ)||0,b(J,bQ,iQ),SQ&&SQ.active>0.01)J.setPointerWake({x:SQ.u,y:SQ.v,dx:SQ.du*4.5,dy:SQ.dv*4.5,radius:0.045,active:Math.min(0.55,SQ.active),dyeR:0.35,dyeG:0.45,dyeB:0,dyeA:0.3});J.setDynamicParams({buoyancy:iQ.buoyancy,vorticityStrength:iQ.vorticity,advectScale:0.9+iQ.energy*0.25});let xQ=Boolean(uQ&&dQ>0.001),YQ=xQ?_Q(dQ,0,0.85):0;if(xQ)g.uTintColor.value.set(uQ);else g.uTintColor.value.setHex(16777215);g.uTintStrength.value=YQ;let KQ=wQ(XQ);if(m&&Math.abs(m.fov-KQ.vFovDeg)>0.04)m.fov=KQ.vFovDeg,m.updateProjectionMatrix();let fQ=Math.sin(O.slowTime*0.11)*1.15+i*3.8,lQ=_Q(KQ.posY+Math.cos(O.slowTime*0.09)*0.16+e*1.65,-0.35,3.2),sQ=KQ.posZ,$0=i*2.1,aQ=KQ.lookY+e*1.15,OQ=KQ.lookZ;if(m)m.position.set(fQ,lQ,sQ),C.set($0,aQ,OQ),m.lookAt(C),m.updateMatrixWorld(!0),g.uViewProjMatrix.value.multiplyMatrices(m.projectionMatrix,m.matrixWorldInverse);g.uCamPos.value.set(fQ,lQ,sQ),g.uCamTarget.value.set($0,aQ,OQ),g.uTanHalfFov.value=Math.tan((m?.fov||KQ.vFovDeg)*Math.PI/360);let jQ=999;for(let mQ=0;mQ<q.length;mQ++){let GQ=q[mQ],r=GQ.spec,BQ=bQ*r.speed+r.phase,AQ=Math.sin(bQ*2.15+r.phase*1.9-0.65),VQ=r.cx+Math.sin(BQ)*r.radX+Math.sin(BQ*0.5)*0.35,kQ=r.cz+Math.cos(BQ*0.76)*r.radZ,hQ=r.baseY+Math.sin(BQ*1.18)*0.68+AQ*0.12,N=0.94*r.scale,t=Y0(VQ,hQ,kQ,G,1.85,N);if(GQ.lastClearance=t.clearance,t.clearance<jQ)jQ=t.clearance;s.set((t.x-GQ.prevPos.x)/X0,(t.y-GQ.prevPos.y)/X0,(t.z-GQ.prevPos.z)/X0),GQ.prevPos.set(t.x,t.y,t.z),GQ.group.position.set(t.x,t.y,t.z),GQ.group.rotation.z=_Q(-Math.cos(BQ)*0.22-s.x*0.04,-0.34,0.34),GQ.group.rotation.x=_Q(Math.sin(BQ*0.76)*0.14+s.z*0.04,-0.26,0.26),GQ.group.rotation.y=BQ*0.28+r.phase;let HQ=Math.hypot(t.x-fQ,t.y-lQ,t.z-sQ),tQ=_Q(1-Math.max(0,HQ-15)/14,0.15,1),nQ=rQ(bQ,r.phase,r.cycle,tQ),WQ=Math.abs(nQ-GQ.lastAlpha);if(WQ>QQ&&bQ>0.1)QQ=WQ;if(GQ.lastAlpha=nQ,GQ.bellMat.uniforms.uTime.value=bQ,GQ.bellMat.uniforms.uOpacity.value=nQ,GQ.bellMat.uniforms.uBioPulse.value=iQ.bioPulse,GQ.bellMat.uniforms.uCombSpark.value=iQ.combSpark,GQ.bellMat.uniforms.uTintStrength.value=YQ,xQ)GQ.bellMat.uniforms.uTintColor.value.set(uQ);if(GQ.organMat.uniforms.uTime.value=bQ,GQ.organMat.uniforms.uOpacity.value=nQ,GQ.organMat.uniforms.uBioPulse.value=iQ.bioPulse,GQ.organMat.uniforms.uTintStrength.value=YQ,xQ)GQ.organMat.uniforms.uTintColor.value.set(uQ);if(GQ.appendMat.uniforms.uTime.value=bQ,GQ.appendMat.uniforms.uOpacity.value=nQ,GQ.appendMat.uniforms.uBioPulse.value=iQ.bioPulse,GQ.appendMat.uniforms.uTintStrength.value=YQ,GQ.appendMat.uniforms.uVelDrift.value.set(_Q(s.x,-1.5,1.5),_Q(s.y,-1,1),_Q(s.z,-1.5,1.5)),xQ)GQ.appendMat.uniforms.uTintColor.value.set(uQ);if(mQ<4){x[mQ].set(t.x,t.y,t.z);let RQ=z[r.pal%z.length];if(d[mQ].setHex(RQ.rim),xQ)d[mQ].lerp(g.uTintColor.value,YQ*0.65)}}return qQ=jQ,y.uniforms.uTime.value=bQ,y.uniforms.uBioPulse.value=iQ.bioPulse,y.uniforms.uPixelRatio.value=Math.min(2,$Q||1),{anamorphic:0.08+iQ.bioPulse*0.06}},preRender(O,m,{qualityTier:i=0,isSoftwareGl:e=!1,dt:XQ=0.016666666666666666,time:$Q=0}={}){if(J.syncBudget(O,{aspect:1.6,qualityTier:i,isSoftwareGl:e}))J.warmup(O,e?56:80,(ZQ,IQ,SQ,MQ)=>{b(ZQ,MQ+1,p)},0.020833333333333332);J.step(O,XQ,$Q),JQ()},getFluidTelemetry(){return J.getTelemetry()},getSceneMetrics(){let O=J.getTelemetry();return{pipeline:"hybrid-raymarch-cfd-3d-jellyfish",chimneyCount:G.length,jellyCount:q.length,minJellyClearance:Number(qQ.toFixed(3)),zeroRockClipping:qQ>=1.5,maxAlphaStep:Number(QQ.toFixed(5)),cfdGrid:[O.velWidth,O.velHeight],cfdDyeGrid:[O.dyeWidth,O.dyeHeight],jacobiIterations:O.jacobiIterations,cfdStepCount:O.stepCount,solidSteps:M.solidSteps,plumeSteps:M.plumeSteps,resolution:[w,f],chimneysWorld:G.map((m)=>({x:m.x,baseY:Number(m.baseY.toFixed(2)),topY:Number((m.baseY+m.height).toFixed(2)),z:m.z})),jelliesWorld:q.map((m)=>({x:Number(m.group.position.x.toFixed(2)),y:Number(m.group.position.y.toFixed(2)),z:Number(m.group.position.z.toFixed(2)),scale:m.spec.scale,alpha:Number(m.lastAlpha.toFixed(3)),clearance:Number(m.lastClearance.toFixed(3))}))}},dispose(){J.dispose(),D.forEach((O)=>O.dispose?.())}}}return{HYDROTHERMAL_CHIMNEYS:LQ,getAbyssTerrainHeight:DQ,getSeafloorAndVentHeight:eQ,enforceJellyfishClearance:Y0,computeJellyfishLifecycleAlpha:rQ,computeUltrawideAbyssCamera:wQ,computeHydrothermalAudioDrive:zQ,getHydrothermalRaymarchBudget:pQ,buildHydrothermalVentsScene:I}}();if(!NQ["cinema-scenes-rebuilds.js"])NQ["cinema-scenes-rebuilds.js"]=function(){let Q=NQ["cinema-sony-turntable.js"],V0=NQ["cinema-metro-monorail.js"],cQ=NQ["cinema-orbital-observatory.js"],LQ=NQ["cinema-subglacial-cavern.js"],_Q=NQ["cinema-hydrothermal-vents.js"];return Object.assign({},{buildSonyTurntableScene:Q.buildSonyTurntableScene,computeTurntableTonearmAngle:Q.computeTurntableTonearmAngle},{buildMetroMonorailScene:V0.buildMetroMonorailScene,MONORAIL_SPEC:V0.MONORAIL_SPEC,evalViaductCurve:V0.evalViaductCurve,evalTrackPoint:V0.evalTrackPoint,computeMonorailTrainKinematics:V0.computeMonorailTrainKinematics,computeMonorailAudioDrive:V0.computeMonorailAudioDrive,updateMonorailSpectrumBands:V0.updateMonorailSpectrumBands,computeMonorailCameraPose:V0.computeMonorailCameraPose},{buildOrbitalObservatoryScene:cQ.buildOrbitalObservatoryScene,ORBITAL_CUPOLA_SPEC:cQ.ORBITAL_CUPOLA_SPEC,computeOrbitalAudioDrive:cQ.computeOrbitalAudioDrive,computeOrbitalCameraPose:cQ.computeOrbitalCameraPose,updateOrbitalSillHarmonics:cQ.updateOrbitalSillHarmonics},{buildSubglacialCavernScene:LQ.buildSubglacialCavernScene,computeSubglacialCeilingHeight:LQ.computeSubglacialCeilingHeight,getSubglacialTunnelCenterX:LQ.getSubglacialTunnelCenterX,updateSubglacialSpectrumBands:LQ.updateSubglacialSpectrumBands,computeSubglacialCamera:LQ.computeSubglacialCamera,getSubglacialRaymarchBudget:LQ.getSubglacialRaymarchBudget},{buildHydrothermalVentsScene:_Q.buildHydrothermalVentsScene,getAbyssTerrainHeight:_Q.getAbyssTerrainHeight,getSeafloorAndVentHeight:_Q.getSeafloorAndVentHeight,enforceJellyfishClearance:_Q.enforceJellyfishClearance,computeUltrawideAbyssCamera:_Q.computeUltrawideAbyssCamera},{})}();if(!NQ["cinema-scenes-batch3.js"])NQ["cinema-scenes-batch3.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{createDeepStarfield:cQ}=NQ["cinema-particles.js"],{createAtmosphereSky:LQ}=NQ["atmosphere-sky.js"],{createPlanarReflection:_Q,createWetSurfaceMaterial:gQ,REFLECTION_EXCLUDE_LAYER:DQ}=NQ["planar-reflection.js"],{createVolumetricStrataLayer:eQ}=NQ["volumetric-strata.js"],{NavierStokesSolver:Y0}=NQ["fluid-solver.js"],{CinemaCameraRig:rQ}=NQ["cinema-camera.js"],{CrtBeamEngine:wQ}=NQ["crt-beam-engine.js"];function zQ(V){let Y=V>>>0;return function D(){Y|=0,Y=Y+1831565813|0;let K=Math.imul(Y^Y>>>15,1|Y);return K=K+Math.imul(K^K>>>7,61|K)^K,((K^K>>>14)>>>0)/4294967296}}function pQ(V,Y){let D=2.35+Math.sin(Y*0.14)*0.25,K=Math.max(0,Math.abs(V)-D),J=Math.min(3.6,Math.pow(K*0.22,1.45)*2.8),S=(Math.sin(V*0.34+Y*0.22)*0.32+Math.cos(V*0.52-Y*0.41)*0.18)*Math.min(1,K*0.35);return J+S}function o(V,Y,D=0.42,K=0){let J=Math.max(0,Math.min(1.5,Number(V)||0)),S=J*J,_=Math.sin(Y*0.85+K)+0.36*Math.sin(Y*1.92+K*1.7),G=Math.cos(Y*0.63+K*1.3)*0.45;return{dx:S*D*_||0,dz:S*D*G||0}}function u(V,Y,D,K=0.085){let J=Math.sin(Y*0.62+D*1.15+V*0.18),S=Math.cos(V*0.85-D*0.92+Y*0.34)*0.55,_=Math.sin((V+Y)*1.35+D*1.65)*0.22,G=(J+S+_)*K,F=Math.cos(Y*0.62+D*1.15+V*0.18)*0.62*K*0.45,v=-Math.sin(V*0.85-D*0.92+Y*0.34)*0.85*K*0.55;return{y:G,pitch:F,roll:v}}function H(V,Y=1.25){let D=Math.max(0.08,Math.abs(Number(V)||0)),K=Math.max(0.1,Number(Y)||1.25),J=D/K;return 1/(J*(1+J)*(1+J))}function UQ(V,Y,D=0,{sep:K=2.85,omega:J=0.85,wellDepth:S=2.95,wellRadius:_=1.35,strainAmp:G=0.62,kWave:F=0.92}={}){let v=D*J,M=Math.cos(v)*K,p=Math.sin(v)*K,w=-M,f=-p,l=Math.hypot(V-M,Y-p),x=Math.hypot(V-w,Y-f),d=-S/Math.sqrt(l*l+_*_),g=-S/Math.sqrt(x*x+_*_),c=Math.hypot(V,Y),h=Math.atan2(Y,V),JQ=Math.min(1,Math.max(0,(c-K*0.55)/(K*1.15))),n=1/Math.sqrt(c+1.85),X=G*JQ*n*Math.cos(2*h-F*c+2*v);return{y:d+g+X,strain:X,well:d+g,bh1:[M,p],bh2:[w,f]}}function PQ(V,{radius:Y=2.2,charge:D=1,phi0:K=0,vz:J=3.2}={}){let S=D>=0?1:-1,_=Math.max(0.2,Number(Y)||2.2),G=Number(V)||0;return{x:_*(Math.cos(S*G+K)-Math.cos(K)),y:_*(Math.sin(S*G+K)-Math.sin(K)),z:J*G}}function P(V=1.7777777777777777,{heroHalfWidth:Y=6.5,heroHalfHeight:D=3.8,vFovDeg:K=46,minDist:J=8,maxDist:S=36}={}){let _=Math.max(0.85,Math.min(4.2,Number(V)||1.7777777777777777)),G=K*0.5*Math.PI/180,F=Math.tan(G),v=F*_,M=D/F,p=Y/v,w=Math.max(J,Math.min(S,Math.max(M,p))),f=Math.max(0,Math.min(1,(_-1.33)/2.2));return{distance:w,aspect:_,wideFactor:f,visibleHalfWidth:w*v,visibleHalfHeight:w*F}}function b(V){let D=new Uint8Array(65536);for(let J=0;J<128;J++){let _=14-J/127*52;for(let G=0;G<128;G++){let v=(G/127-0.5)*24,M=0;if(Math.abs(v)>7.6)M=Math.max(M,Math.min(1,(Math.abs(v)-7.6)*0.85));if(Math.abs(_+15.5)<2.2&&Math.abs(v)>5.5)M=1;let w=(v-2.15)/1.05,f=(_-0.85)/3.4;if(w*w+f*f<1)M=Math.max(M,0.92);for(let d=0;d<V.length;d++){let g=V[d],c=Math.hypot(v-g.x,_-g.z);if(c<0.72)M=Math.max(M,1-c/0.72)}let l=(J*128+G)*4,x=Math.round(Math.min(1,M)*255);D[l]=x,D[l+1]=x,D[l+2]=x,D[l+3]=255}}let K=new Q.DataTexture(D,128,128,Q.RGBAFormat);return K.minFilter=Q.LinearFilter,K.magFilter=Q.LinearFilter,K.wrapS=Q.ClampToEdgeWrapping,K.wrapT=Q.ClampToEdgeWrapping,K.needsUpdate=!0,K}function I(V,Y,D={}){let K=[],J=(FQ)=>{if(FQ)K.push(FQ);return FQ},S=zQ(410927),_=D.hdrFloatSupported!==!1;if(V.background=new Q.Color(397336),V.fog=new Q.FogExp2(728104,0.02),Y.envRT?.texture)V.environment=Y.envRT.texture;let G=new Q.Vector3(-0.14,0.27,-0.95).normalize(),F=J(LQ({radius:260,sunDir:[G.x,G.y,G.z],sunIntensity:0.85,sunDiscSize:0.036,turbidity:3,mieG:0.78,horizonHaze:0.68,horizonColor:1587272,zenithTint:331290,alpenglowColor:3040370,alpenglowStrength:0.36,starIntensity:0.45,nightFloor:0.52}));V.add(F.mesh);let v=new Q.HemisphereLight(6002352,924706,1.15);V.add(v);let M=new Q.DirectionalLight(10278130,1.75);M.position.set(-10,22,-26),V.add(M);let p=new Q.Vector3(-2.75,1.85,2.35),w=new Q.PointLight(16751675,16,20,1.6);w.position.copy(p),V.add(w);let f=new Q.PointLight(16749108,24,30,1.45);f.position.set(0,4.4,-10.8),V.add(f);let l=new Q.PointLight(4626612,22,34,1.4);l.position.set(0,3.8,-20.5),V.add(l);let x=new Q.PointLight(16753736,10.5,18,1.65);x.position.set(3.35,2,-3.55),V.add(x);let d=J(_Q({yLevel:0.02,hdrFloatSupported:_,clipBias:0.008})),g=gQ({reflectionTexture:d.texture,textureMatrix:d.textureMatrix,normalMap:Y.basalt.normalMap,roughnessMap:Y.basalt.roughnessMap,mode:"rain-asphalt",rippleIntensity:1,reflectStrength:0.9,roughnessScale:0.22,distortion:0.026,baseColor:new Q.Color(792092),fogColor:new Q.Color(728104),fogDensity:0.02,accentLightPos:p.clone(),accentLightColor:new Q.Color(16751675),secondLightColor:new Q.Color(5416644)});J(g.material);let c=J(new Q.PlaneGeometry(52,68,1,1));c.rotateX(-Math.PI*0.5);let h=new Q.Mesh(c,g.material);h.position.set(0,0.02,-16),V.add(h);let JQ=J(new Q.BoxGeometry(1,0.07,1)),n=J(new Q.MeshStandardMaterial({color:2766396,map:Y.basalt.map,normalMap:Y.basalt.normalMap,normalScale:new Q.Vector2(0.45,0.45),roughness:0.24,metalness:0.08})),X=34,Z=new Q.InstancedMesh(JQ,n,X),z=new Q.Matrix4,L=new Q.Quaternion,q=new Q.Vector3,A=new Q.Vector3,B=new Q.Euler;for(let FQ=0;FQ<X;FQ++){let EQ=7.5-FQ*1.15,w0=Math.sin(EQ*0.22)*0.48+(FQ%2===0?-0.52:0.52);B.set(0,(S()-0.5)*0.14,0),L.setFromEuler(B),A.set(1.25+S()*0.45,1,0.78+S()*0.26),q.set(w0,0.015,EQ),z.compose(q,L,A),Z.setMatrixAt(FQ,z)}Z.instanceMatrix.needsUpdate=!0,V.add(Z);let R=J(new Q.PlaneGeometry(68,66,72,64));R.rotateX(-Math.PI*0.5);let k=R.attributes.position;for(let FQ=0;FQ<k.count;FQ++){let EQ=k.getX(FQ),w0=k.getZ(FQ)-15,q0=pQ(EQ,w0),U0=Math.abs(EQ)<2.25?-0.18:q0-0.06;k.setXYZ(FQ,EQ,U0,w0)}R.computeVertexNormals();let T=J(new Q.MeshStandardMaterial({color:1718313,map:Y.alpineLimestone.map,normalMap:Y.alpineLimestone.normalMap,normalScale:new Q.Vector2(0.7,0.7),roughness:0.74,metalness:0.04})),y=new Q.Mesh(R,T);V.add(y);let E=J(new Q.MeshStandardMaterial({color:5397858,map:Y.basalt.map,normalMap:Y.basalt.normalMap,normalScale:new Q.Vector2(0.55,0.55),roughness:0.58,metalness:0.08})),C=J(new Q.MeshBasicMaterial({color:new Q.Color(1.95,1.12,0.36)}));function s(FQ,EQ,w0=1){let q0=new Q.Group,U0=Math.max(0.02,pQ(FQ,EQ)-0.05);q0.position.set(FQ,U0,EQ),q0.scale.setScalar(w0);let L0=new Q.Mesh(J(new Q.CylinderGeometry(0.56,0.68,0.28,6)),E);L0.position.y=0.14,q0.add(L0);let B0=new Q.Mesh(J(new Q.CylinderGeometry(0.21,0.27,1.15,10)),E);B0.position.y=0.85,q0.add(B0);let P0=new Q.Mesh(J(new Q.CylinderGeometry(0.52,0.3,0.24,6)),E);P0.position.y=1.52,q0.add(P0);let N0=new Q.Mesh(J(new Q.CylinderGeometry(0.26,0.26,0.48,6)),C);N0.position.y=1.88,q0.add(N0);let O0=J(new Q.BoxGeometry(0.065,0.52,0.065)),vQ=new Q.InstancedMesh(O0,E,6);for(let S0=0;S0<6;S0++){let f0=S0/6*Math.PI*2;q.set(Math.cos(f0)*0.34,1.88,Math.sin(f0)*0.34),L.identity(),A.set(1,1,1),z.compose(q,L,A),vQ.setMatrixAt(S0,z)}vQ.instanceMatrix.needsUpdate=!0,q0.add(vQ);let j0=new Q.Mesh(J(new Q.ConeGeometry(0.84,0.42,6)),E);j0.position.y=2.34,q0.add(j0);let v0=new Q.Mesh(J(new Q.CylinderGeometry(0.76,0.88,0.08,6)),E);v0.position.y=2.15,q0.add(v0);let I0=new Q.Mesh(J(new Q.SphereGeometry(0.14,12,10)),E);return I0.scale.set(1,1.38,1),I0.position.y=2.62,q0.add(I0),V.add(q0),{group:q0,core:N0}}s(-2.75,2.35,1.05),s(3.35,-3.55,0.92);let qQ=J(new Q.MeshStandardMaterial({color:12724252,normalMap:Y.basalt.normalMap,normalScale:new Q.Vector2(0.14,0.14),roughness:0.26,metalness:0.12,emissive:new Q.Color(3540997),emissiveIntensity:0.55})),QQ=J(new Q.MeshStandardMaterial({color:1382430,roughness:0.22,metalness:0.38})),O=J(new Q.MeshStandardMaterial({color:15119444,roughness:0.24,metalness:0.88})),m=new Q.Group;m.position.set(0,0.02,-11.4);let i=J(new Q.CylinderGeometry(0.42,0.5,0.85,16)),e=new Q.Mesh(i,QQ);e.position.set(-2.55,0.42,0);let XQ=new Q.Mesh(i,QQ);XQ.position.set(2.55,0.42,0),m.add(e,XQ);let $Q=J(new Q.CylinderGeometry(0.3,0.36,6.2,18)),a=new Q.Mesh($Q,qQ);a.position.set(-2.45,3.45,0),a.rotation.z=-0.028;let ZQ=new Q.Mesh($Q,qQ);ZQ.position.set(2.45,3.45,0),ZQ.rotation.z=0.028,m.add(a,ZQ);let IQ=new Q.Mesh(J(new Q.BoxGeometry(7.2,0.34,0.36)),qQ);IQ.position.set(0,5.15,0),m.add(IQ);let SQ=new Q.Mesh(J(new Q.BoxGeometry(7.9,0.42,0.52)),qQ);SQ.position.set(0,6.38,0),m.add(SQ);let MQ=J(new Q.BoxGeometry(8.8,0.3,0.72,24,1,1)),uQ=MQ.attributes.position;for(let FQ=0;FQ<uQ.count;FQ++){let EQ=uQ.getX(FQ),w0=uQ.getY(FQ),q0=Math.pow(Math.abs(EQ)/4.4,2.3)*0.62;uQ.setY(FQ,w0+q0)}MQ.computeVertexNormals();let dQ=new Q.Mesh(MQ,QQ);dQ.position.set(0,6.72,0),m.add(dQ);let yQ=new Q.Mesh(J(new Q.BoxGeometry(0.76,1.05,0.16)),QQ);yQ.position.set(0,5.76,0.06);let oQ=new Q.Mesh(J(new Q.BoxGeometry(0.62,0.88,0.19)),O);oQ.position.set(0,5.76,0.06),m.add(yQ,oQ);let Z0=J(new Q.SphereGeometry(0.28,14,12));Z0.scale(1,1.38,1);let bQ=new Q.Mesh(Z0,C);bQ.position.set(-1.55,4.52,0);let X0=new Q.Mesh(Z0,C);X0.position.set(1.55,4.52,0),m.add(bQ,X0),V.add(m);let iQ=new Q.Group;iQ.position.set(0,0.25,-24.5);let xQ=new Q.Mesh(J(new Q.BoxGeometry(4.2,2.2,3.2)),QQ);xQ.position.y=1.1;let YQ=new Q.Mesh(J(new Q.PlaneGeometry(1.6,1.1)),C);YQ.position.set(0,1.35,1.62);let KQ=new Q.Mesh(J(new Q.ConeGeometry(3.8,1.55,4)),QQ);KQ.rotation.y=Math.PI*0.25,KQ.position.y=2.95,iQ.add(xQ,YQ,KQ),V.add(iQ);let fQ=J(new Q.CylinderGeometry(0.055,0.06,1,8)),lQ=J(new Q.MeshStandardMaterial({color:4543540,roughness:0.42,metalness:0.06})),sQ=[];for(let FQ of[-1,1])for(let EQ=6.5;EQ>=-18.5;EQ-=2.5){let w0=FQ*(2.65+Math.sin(EQ*0.14)*0.25),q0=pQ(w0,EQ);if(sQ.push({pos:[w0,q0+0.65,EQ],rot:[0,0,0],scale:[1.3,1.35,1.3]}),EQ>-18.5){let U0=EQ-2.5,L0=FQ*(2.65+Math.sin(U0*0.14)*0.25),B0=(w0+L0)*0.5,P0=(EQ+U0)*0.5,N0=Math.atan2(L0-w0,U0-EQ);sQ.push({pos:[B0,q0+1.05,P0],rot:[Math.PI*0.5,N0,0],scale:[0.95,2.58,0.95]}),sQ.push({pos:[B0,q0+0.48,P0],rot:[Math.PI*0.5,N0,0],scale:[0.95,2.58,0.95]})}}let $0=new Q.InstancedMesh(fQ,lQ,sQ.length);sQ.forEach((FQ,EQ)=>{B.set(FQ.rot[0],FQ.rot[1],FQ.rot[2]),L.setFromEuler(B),q.set(FQ.pos[0],FQ.pos[1],FQ.pos[2]),A.set(FQ.scale[0],FQ.scale[1],FQ.scale[2]),z.compose(q,L,A),$0.setMatrixAt(EQ,z)}),$0.instanceMatrix.needsUpdate=!0,V.add($0);let aQ=220,OQ=J(new Q.CylinderGeometry(0.11,0.165,1,10,14,!1));OQ.translate(0,0.5,0);let jQ=new Float32Array(aQ*4),mQ=[];for(let FQ=0;FQ<aQ;FQ++){let EQ=FQ%2===0?-1:1,q0=7.2-Math.pow(S(),0.78)*44,U0=3.05+Math.pow(S(),1.25)*24,L0=EQ*U0+(S()-0.5)*0.9;if(Math.hypot(L0-p.x,q0-p.z)<1.45)L0-=1.5;let B0=pQ(L0,q0)-0.12,P0=11.5+S()*11.5,N0=0.72+S()*0.68,O0=-EQ*(0.28+S()*0.65),vQ=(S()-0.5)*0.45,j0=S()*Math.PI*2;jQ[FQ*4]=P0,jQ[FQ*4+1]=O0,jQ[FQ*4+2]=vQ,jQ[FQ*4+3]=j0,mQ.push({x:L0,y:B0,z:q0,height:P0,rScale:N0,leanX:O0,leanZ:vQ,phase:j0})}OQ.setAttribute("aCulmMeta",new Q.InstancedBufferAttribute(jQ,4));let GQ=J(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uWindAmp:{value:0.42},uLanternPos:{value:p.clone()},uLanternIntensity:{value:1},uToriiPos:{value:new Q.Vector3(0,4.1,-11.2)},uMoonDir:{value:G.clone()},uFogColor:{value:new Q.Color(728104)},uFogDensity:{value:0.02},uCentroid:{value:0.45}},vertexShader:`attribute vec4 aCulmMeta;
uniform float uTime;
uniform float uWindAmp;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vHeightMeters;
varying float vSeed;
void main() {
float yN = position.y;
float h = aCulmMeta.x;
float phase = aCulmMeta.w;
float nodeWave = sin(yN * h * 7.2 + phase * 2.0);
float nodeBulge = 1.0 + 0.14 * pow(max(0.0, nodeWave), 8.0);
vec3 pLocal = vec3(position.x * nodeBulge, yN, position.z * nodeBulge);
vec4 wp = modelMatrix * instanceMatrix * vec4(pLocal, 1.0);
float bend = yN * yN;
float gust = sin(uTime * 0.85 + phase) + 0.36 * sin(uTime * 1.92 + phase * 1.7);
float crossW = cos(uTime * 0.63 + phase * 1.3) * 0.45;
wp.x += bend * (aCulmMeta.y * 1.6 + uWindAmp * gust);
wp.z += bend * (aCulmMeta.z * 1.4 + uWindAmp * crossW);
vWorldPos = wp.xyz;
vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
vHeightMeters = yN * h;
vSeed = phase;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform vec3 uLanternPos;
uniform float uLanternIntensity;
uniform vec3 uToriiPos;
uniform vec3 uMoonDir;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uCentroid;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vHeightMeters;
varying float vSeed;
void main() {
vec3 N = normalize(vNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
vec3 Lmoon = normalize(uMoonDir);
float nodePhase = fract(vHeightMeters * 1.15 + vSeed * 0.31);
float groove = smoothstep(0.0, 0.04, nodePhase) * smoothstep(0.11, 0.05, nodePhase);
float waxRing = smoothstep(0.06, 0.11, nodePhase) * smoothstep(0.18, 0.12, nodePhase);
vec3 baseGreen = mix(vec3(0.065, 0.18, 0.14), vec3(0.11, 0.27, 0.19), fract(vSeed * 3.17));
baseGreen = mix(baseGreen, vec3(0.02, 0.05, 0.04), groove * 0.72);
baseGreen = mix(baseGreen, vec3(0.20, 0.34, 0.28), waxRing * 0.35);
float ndl = max(0.0, dot(N, Lmoon));
vec3 Hmoon = normalize(Lmoon + V);
float specMoon = pow(max(0.0, dot(N, Hmoon)), 42.0) * 0.72;
float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.0);
vec3 moonTint = mix(vec3(0.36, 0.68, 0.84), vec3(0.64, 0.88, 0.98), uCentroid);
vec3 col = baseGreen * (0.34 + 0.92 * ndl * moonTint) + moonTint * (specMoon + fresnel * 0.26);
vec3 toL = uLanternPos - vWorldPos;
float distL = length(toL);
vec3 L1 = toL / max(0.001, distL);
float atten1 = 1.0 / (1.0 + 0.10 * distL * distL);
float ndl1 = max(0.0, dot(N, L1));
vec3 H1 = normalize(L1 + V);
float spec1 = pow(max(0.0, dot(N, H1)), 28.0) * 0.55;
col += vec3(1.0, 0.58, 0.20) * uLanternIntensity * atten1 * (baseGreen * 2.2 * ndl1 + spec1 * 0.85);
vec3 toT = uToriiPos - vWorldPos;
float distT = length(toT);
float attenT = 1.0 / (1.0 + 0.045 * distT * distT);
col += vec3(1.0, 0.45, 0.16) * attenT * max(0.0, dot(N, toT / max(0.001, distT))) * 0.46;
float camDist = length(cameraPosition - vWorldPos);
float fogF = 1.0 - exp(-pow(camDist * uFogDensity, 1.32));
col = mix(col, uFogColor, clamp(fogF, 0.0, 0.92));
gl_FragColor = vec4(col, 1.0);
}`})),r=new Q.InstancedMesh(OQ,GQ,aQ);r.frustumCulled=!1;for(let FQ=0;FQ<aQ;FQ++){let EQ=mQ[FQ];q.set(EQ.x,EQ.y,EQ.z),L.identity(),A.set(EQ.rScale,EQ.height,EQ.rScale),z.compose(q,L,A),r.setMatrixAt(FQ,z)}r.instanceMatrix.needsUpdate=!0,V.add(r);let BQ=640,AQ=J(new Q.PlaneGeometry(1.15,0.34,3,1)),VQ=AQ.attributes.position;for(let FQ=0;FQ<VQ.count;FQ++){let EQ=VQ.getX(FQ),w0=VQ.getY(FQ),q0=1-Math.pow(Math.abs(EQ)/0.58,1.8);VQ.setY(FQ,w0*Math.max(0.08,q0)),VQ.setZ(FQ,-EQ*EQ*0.28)}AQ.computeVertexNormals();let kQ=J(new Q.MeshStandardMaterial({color:1919544,roughness:0.36,metalness:0.05,side:Q.DoubleSide})),hQ=new Q.InstancedMesh(AQ,kQ,BQ);for(let FQ=0;FQ<BQ;FQ++){let EQ=mQ[FQ%mQ.length],w0=0.42+S()*0.52,q0=EQ.y+EQ.height*w0,U0=EQ.x+EQ.leanX*w0*w0*1.6+(S()-0.5)*1.1,L0=EQ.z+EQ.leanZ*w0*w0*1.4+(S()-0.5)*1.1;B.set((S()-0.5)*0.7,S()*Math.PI*2,-0.35+(S()-0.5)*0.6),L.setFromEuler(B),A.set(0.8+S()*1.1,0.8+S()*0.9,1),q.set(U0,q0,L0),z.compose(q,L,A),hQ.setMatrixAt(FQ,z)}hQ.instanceMatrix.needsUpdate=!0,V.add(hQ);let N=J(eQ({type:"street-fog",noise3D:Y.noise3D,blueNoise:Y.blueNoise,center:[0,2.3,-12],size:[46,5.4,34],density:0.32,steps:22,sunDir:[G.x,G.y,G.z],primaryColor:2052708,secondaryColor:16751675,accentColor:7321807,opacity:0.42,additive:!1}));V.add(N.mesh);let t=1800,HQ=J(new Q.PlaneGeometry(0.022,0.78)),tQ=new Float32Array(t*4);for(let FQ=0;FQ<t;FQ++)tQ[FQ*4]=(S()-0.5)*34,tQ[FQ*4+1]=S()*16,tQ[FQ*4+2]=7.5-S()*34,tQ[FQ*4+3]=0.72+S()*0.65;HQ.setAttribute("aRainSeed",new Q.InstancedBufferAttribute(tQ,4));let nQ=J(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uFlux:{value:0},uLanternPos:{value:p.clone()},uToriiPos:{value:new Q.Vector3(0,4.1,-11.2)}},vertexShader:`attribute vec4 aRainSeed;
uniform float uTime;
varying vec2 vUv;
varying vec3 vWorldPos;
varying float vBright;
void main() {
vUv = uv;
float speed = 13.5 * aRainSeed.w;
float y = mod(aRainSeed.y - uTime * speed, 16.0);
float windX = (16.0 - y) * 0.065;
vec3 center = vec3(aRainSeed.x + windX, y, aRainSeed.z);
vec3 rawToCam = cameraPosition - center;
float camDist = max(0.01, length(rawToCam));
vec3 toCam = rawToCam / camDist;
vec3 up = normalize(vec3(-0.07, 1.0, 0.0));
vec3 rawRight = cross(up, toCam);
float rLen = length(rawRight);
vec3 right = rLen > 0.001 ? rawRight / rLen : vec3(1.0, 0.0, 0.0);
vec3 worldPos = center + right * position.x + up * position.y;
vWorldPos = worldPos;
vBright = aRainSeed.w;
gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uFlux;
uniform vec3 uLanternPos;
uniform vec3 uToriiPos;
varying vec2 vUv;
varying vec3 vWorldPos;
varying float vBright;
void main() {
float xFade = smoothstep(0.0, 0.45, vUv.x) * smoothstep(1.0, 0.55, vUv.x);
float yFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
float dLantern = length(vWorldPos - uLanternPos);
float dTorii = length(vWorldPos - uToriiPos);
float warmGlow = 1.0 / (1.0 + 0.18 * dLantern * dLantern) + 0.7 / (1.0 + 0.09 * dTorii * dTorii);
vec3 col = mix(vec3(0.45, 0.75, 0.90), vec3(1.15, 0.72, 0.34), clamp(warmGlow * 1.15, 0.0, 1.0));
float alpha = xFade * yFade * (0.20 + 0.26 * clamp(warmGlow, 0.0, 1.0) + uFlux * 0.24) * vBright;
gl_FragColor = vec4(col * alpha, alpha);
}`})),WQ=new Q.InstancedMesh(HQ,nQ,t);WQ.layers.set(DQ),WQ.frustumCulled=!1;for(let FQ=0;FQ<t;FQ++)z.identity(),WQ.setMatrixAt(FQ,z);WQ.instanceMatrix.needsUpdate=!0,V.add(WQ);let RQ=110,J0=J(new Q.PlaneGeometry(1,1));J0.rotateX(-Math.PI*0.5);let TQ=new Float32Array(RQ*4);for(let FQ=0;FQ<RQ;FQ++)TQ[FQ*4]=(S()-0.5)*10.5,TQ[FQ*4+1]=7-S()*26,TQ[FQ*4+2]=S(),TQ[FQ*4+3]=0.55+S()*0.75;J0.setAttribute("aRingSeed",new Q.InstancedBufferAttribute(TQ,4));let Q0=J(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uLanternPos:{value:p.clone()}},vertexShader:`attribute vec4 aRingSeed;
uniform float uTime;
varying vec2 vUv;
varying float vLife;
varying vec3 vWorldPos;
void main() {
vUv = uv;
float life = fract(aRingSeed.z + uTime * (0.65 + aRingSeed.w * 0.35));
vLife = life;
float rad = (0.12 + life * 0.62) * aRingSeed.w;
vec3 wp = vec3(aRingSeed.x + position.x * rad, 0.032, aRingSeed.y + position.z * rad);
vWorldPos = wp;
gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uEnergy;
uniform vec3 uLanternPos;
varying vec2 vUv;
varying float vLife;
varying vec3 vWorldPos;
void main() {
float d = length(vUv - 0.5) * 2.0;
float ring = exp(-pow((d - 0.78) * 14.0, 2.0));
float inner = exp(-pow((d - 0.48) * 18.0, 2.0)) * 0.45;
float fade = (1.0 - vLife) * smoothstep(0.0, 0.12, vLife);
float dL = length(vWorldPos - uLanternPos);
vec3 col = mix(vec3(0.45, 0.78, 0.92), vec3(1.15, 0.72, 0.30), 1.0 / (1.0 + 0.16 * dL * dL));
float a = (ring + inner) * fade * (0.28 + uEnergy * 0.45);
gl_FragColor = vec4(col * a, a);
}`})),C0=new Q.InstancedMesh(J0,Q0,RQ);C0.layers.set(DQ),C0.frustumCulled=!1;for(let FQ=0;FQ<RQ;FQ++)z.identity(),C0.setMatrixAt(FQ,z);C0.instanceMatrix.needsUpdate=!0,V.add(C0);let D0=new Q.Vector3(0,2.55,-11.4),F0=new Q.Vector2(0.5,0.72);return{id:"kyoto-bamboo-rain",scaleTier:V0.TIER_2_MEDIUM,cameraConfig:{fov:46,near:0.15,far:380,minDist:8.4,maxDist:16,baseDist:10.6},bloomConfig:{strength:0.52,radius:0.42,threshold:0.96},getSceneMetrics:()=>({heroType:"kyoto-bamboo-shrine",bambooCulms:aQ,rainStreaks:t,usesPlanarReflection:!0,usesVolumetricStrata:!0,usesAtmosphereSky:!0}),preRender(FQ,EQ,{qualityTier:w0,isSoftwareGl:q0}){d.render(FQ,V,EQ,h,{qualityTier:w0,isSoftwareGl:q0})},update({ballistics:FQ,camera:EQ,yaw:w0,pitch:q0,aspect:U0,stageRig:L0=0}){let B0=P(U0,{heroHalfWidth:5.8,heroHalfHeight:3.4,vFovDeg:46,minDist:8.6,maxDist:12.2}),P0=FQ.subEnergy??0,N0=FQ.spectralFlux??0,O0=FQ.energy??0,vQ=FQ.spectralCentroid??0.45,j0=L0===2?1.45:L0===3?0.78:L0===1?1.25:1,v0=L0===3?1.35:L0===1?0.75:1,I0=1+Math.sin(FQ.time*4.3)*0.08+Math.sin(FQ.time*9.7)*0.04,S0=(1+P0*1.15+N0*0.65)*I0*j0;w.intensity=15.5*S0,f.intensity=(22+P0*16+N0*8)*j0,l.intensity=(20+O0*12)*v0,x.intensity=10*S0,M.intensity=(1.65+O0*0.55)*v0,C.color.setRGB((1.85+P0*0.95+N0*0.45)*I0,(1.04+P0*0.52+N0*0.28)*I0,(0.34+P0*0.2)*I0);let f0=Math.sin(FQ.time*1.15)*(0.06+O0*0.08);bQ.rotation.z=f0,X0.rotation.z=-f0*0.85,g.uniforms.uTime.value=FQ.time,g.uniforms.uRippleIntensity.value=0.82+P0*0.85+N0*0.55,g.uniforms.uAudioEnergy.value=0.45+P0*0.85+N0*0.45,g.uniforms.uReflectStrength.value=0.88+(1-O0*0.15)*0.1,GQ.uniforms.uTime.value=FQ.simTime,GQ.uniforms.uWindAmp.value=0.32+O0*0.42+N0*0.25,GQ.uniforms.uLanternIntensity.value=S0,GQ.uniforms.uCentroid.value=vQ,N.uniforms.uTime.value=FQ.simTime,N.uniforms.uAudioEnergy.value=0.38+O0*0.85,N.uniforms.uHighShimmer.value=N0,N.uniforms.uOpacity.value=0.36+(1-N0*0.18)*0.12+P0*0.12,N.uniforms.uPrimaryColor.value.setRGB(0.1+vQ*0.1,0.28+vQ*0.16,0.38+vQ*0.18),nQ.uniforms.uTime.value=FQ.simTime,nQ.uniforms.uFlux.value=N0,Q0.uniforms.uTime.value=FQ.simTime,Q0.uniforms.uEnergy.value=0.35+P0*0.85+N0*0.55;let _0=Math.sin(FQ.slowTime*0.18)*0.08+w0*0.34,g0=Math.cos(FQ.slowTime*0.15)*0.03+q0*0.2,o0=Math.max(8.8,1.8+B0.distance*0.76);EQ.position.set(Math.sin(_0)*2+FQ.tremorX*0.35,2.15+g0*1.4+Math.sin(FQ.slowTime*0.35)*0.08+FQ.tremorY*0.25,o0),D0.set(Math.sin(_0)*0.55,2.75+g0*0.9,-11.4),EQ.lookAt(D0),EQ.updateMatrixWorld(),F.projectGodRayOrigin(EQ,F0);let T0=Number.isFinite(F0.visibility)?F0.visibility:1;return{godRayX:Number.isFinite(F0.x)?F0.x:0.46,godRayY:Number.isFinite(F0.y)?F0.y:0.66,godRayStrength:(0.2+N0*0.22+O0*0.1)*v0*T0,godRayColor:9228789,godRayDecay:0.955,heatShimmer:0}},dispose(){K.forEach((FQ)=>FQ.dispose?.())}}}function W(V,Y,D={}){let K=[],J=(vQ)=>{if(vQ)K.push(vQ);return vQ},S=zQ(904218),_=D.hdrFloatSupported!==!1;if(V.background=new Q.Color(264726),V.fog=new Q.FogExp2(463654,0.0145),Y.envRT?.texture)V.environment=Y.envRT.texture;let G=new Q.Vector3(0.08,0.34,-0.94).normalize(),F=J(LQ({radius:320,sunDir:[G.x,G.y,G.z],sunIntensity:0.82,sunDiscSize:0.028,turbidity:2.2,mieG:0.76,horizonHaze:0.56,horizonColor:1453652,zenithTint:198678,alpenglowColor:2902904,alpenglowStrength:0.28,starIntensity:0.9,nightFloor:0.44}));V.add(F.mesh);let v=J(cQ({count:2200,radius:240,galaxyTilt:0.35}));V.add(v.mesh);let M=new Q.HemisphereLight(5997242,857380,1.05);V.add(M);let p=new Q.DirectionalLight(10208501,1.48);p.position.set(8,26,-30),V.add(p);let w=new Q.PointLight(16755268,18,18,1.5);w.position.set(1.65,1.85,3),V.add(w);let f=new Q.PointLight(16757842,34,28,1.35);f.position.set(0,3.8,-11.5),V.add(f);let l=new Q.PointLight(16757842,22,26,1.45);l.position.set(0,5.9,-15.2),V.add(l);let x=new Q.PointLight(16752696,18,24,1.55);x.position.set(-7.2,4.2,-2.5),V.add(x);let d=new Q.PointLight(16752696,18,24,1.55);d.position.set(7.2,4.2,-5.5),V.add(d);let g=[{x:-6.4,z:5.5,h:3.1},{x:-6.1,z:2.2,h:2.85},{x:-6.5,z:-4.2,h:3},{x:-6.3,z:-9.8,h:2.9},{x:6.3,z:5.2,h:3.15},{x:5.9,z:2.4,h:2.85},{x:6.4,z:-3.2,h:3},{x:6.2,z:-8.6,h:2.9},{x:4.35,z:2.6,h:2.75}],c=J(b(g)),h=D.renderer?J(new Y0(D.renderer,{profile:"ocean",aspect:0.72,qualityTier:D.qualityTier||"high",isSoftwareGl:Boolean(D.isSoftwareGl),obstacleTex:c,baseVelHeight:160,dyeMultiplier:2,jacobiIterations:18})):null,JQ=J(_Q({yLevel:0,hdrFloatSupported:_,clipBias:0.008})),n=J(new Q.PlaneGeometry(34,72,112,112));n.rotateX(-Math.PI*0.5);let X=J(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uFluidNormalTex:{value:h?h.normalTexture:Y.basalt.normalMap},uFluidScalarTex:{value:h?h.scalarTexture:Y.noiseLut},uHasFluid:{value:h?1:0},uReflectionTex:{value:JQ.texture},uTextureMatrix:{value:JQ.textureMatrix},uSwell:{value:0.14},uTungstenGain:{value:1},uCentroid:{value:0.45},uFogColor:{value:new Q.Color(463654)},uFogDensity:{value:0.0145},uMoonDir:{value:G.clone()}},vertexShader:`uniform float uTime;
uniform float uSwell;
uniform mat4 uTextureMatrix;
varying vec3 vWorldPos;
varying vec4 vReflCoord;
varying vec2 vFluidUv;
void main() {
vec3 p = position;
p.z -= 16.0;
float w1 = sin(p.z * 0.62 + uTime * 1.15 + p.x * 0.18);
float w2 = cos(p.x * 0.85 - uTime * 0.92 + p.z * 0.34) * 0.55;
p.y += (w1 + w2) * uSwell * 0.45;
vec4 wp = modelMatrix * vec4(p, 1.0);
vWorldPos = wp.xyz;
vReflCoord = uTextureMatrix * wp;
vFluidUv = vec2((wp.x / 24.0) + 0.5, (14.0 - wp.z) / 52.0);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform sampler2D uFluidNormalTex;
uniform sampler2D uFluidScalarTex;
uniform float uHasFluid;
uniform sampler2D uReflectionTex;
uniform float uSwell;
uniform float uTungstenGain;
uniform float uCentroid;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uMoonDir;
varying vec3 vWorldPos;
varying vec4 vReflCoord;
varying vec2 vFluidUv;
void main() {
vec2 fUv = clamp(vFluidUv, vec2(0.01), vec2(0.99));
vec3 fluidN = vec3(0.0, 1.0, 0.0);
float fluidFoam = 0.0;
if (uHasFluid > 0.5) {
vec3 fn = texture2D(uFluidNormalTex, fUv).xyz * 2.0 - 1.0;
fluidN = normalize(vec3(fn.x * 0.52, 1.0, fn.y * 0.52));
vec4 sc = texture2D(uFluidScalarTex, fUv);
fluidFoam = clamp(length(sc.rgb) * 0.65, 0.0, 0.9);
}
float r1 = cos(vWorldPos.z * 3.1 + uTime * 2.1 + vWorldPos.x * 0.7) * 0.052;
float r2 = sin(vWorldPos.x * 3.8 - uTime * 1.65 + vWorldPos.z * 1.6) * 0.042;
float r3 = cos((vWorldPos.x - vWorldPos.z) * 5.8 + uTime * 2.9) * 0.022;
vec3 N = normalize(vec3(fluidN.x + r2 + r3, 1.0, fluidN.z + r1 - r3));
vec3 V = normalize(cameraPosition - vWorldPos);
float ndv = max(0.02, dot(N, V));
float fresnel = 0.032 + 0.968 * pow(1.0 - ndv, 4.2);
vec2 projUv = vReflCoord.xy / max(0.0001, vReflCoord.w);
vec2 distUv = clamp(projUv + vec2(N.x * 0.062, N.z * 0.088), vec2(0.002), vec2(0.998));
vec3 reflCol = texture2D(uReflectionTex, distUv).rgb;
vec3 deepWater = mix(vec3(0.008, 0.024, 0.048), vec3(0.018, 0.048, 0.082), fluidFoam * 0.65);
vec3 Lmoon = normalize(uMoonDir);
vec3 Hmoon = normalize(Lmoon + V);
float moonSpec = pow(max(0.0, dot(N, Hmoon)), 160.0) * (0.75 + uCentroid * 0.45);
vec3 Lbridge = normalize(vec3(0.0, 5.8, -15.2) - vWorldPos);
vec3 Hbridge = normalize(Lbridge + V);
float bridgeSpec = pow(max(0.0, dot(N, Hbridge)), 92.0) * 0.95 * uTungstenGain;
vec3 col = mix(deepWater, reflCol * 1.15, clamp(fresnel * 0.88 + 0.14, 0.0, 0.94));
col += vec3(0.55, 0.76, 1.0) * moonSpec;
col += vec3(1.18, 0.74, 0.28) * bridgeSpec * (0.55 + 0.45 * fluidFoam);
col += vec3(0.14, 0.30, 0.45) * fluidFoam * 0.12;
float camDist = length(cameraPosition - vWorldPos);
float fogF = 1.0 - exp(-pow(camDist * uFogDensity, 1.3));
col = mix(col, uFogColor, clamp(fogF, 0.0, 0.92));
gl_FragColor = vec4(col, 1.0);
}`})),Z=new Q.Mesh(n,X);V.add(Z);let z=J(new Q.MeshStandardMaterial({color:8815226,map:Y.alpineLimestone.map,normalMap:Y.alpineLimestone.normalMap,normalScale:new Q.Vector2(0.55,0.55),roughness:0.58,metalness:0.06})),L=J(new Q.BoxGeometry(10,1.45,72)),q=new Q.Mesh(L,z);q.position.set(-12.6,0.45,-16);let A=new Q.Mesh(L,z);A.position.set(12.6,0.45,-16),V.add(q,A);let B=new Q.Group;B.position.set(2.05,0.05,0.95),B.rotation.y=-0.36;let R=J(new Q.MeshStandardMaterial({color:1053466,roughness:0.15,metalness:0.55,envMapIntensity:1.5})),k=J(new Q.MeshStandardMaterial({color:8131100,roughness:0.68,metalness:0.05})),T=J(new Q.MeshStandardMaterial({color:14461006,roughness:0.22,metalness:0.92})),y=J(new Q.MeshStandardMaterial({color:14870772,roughness:0.16,metalness:0.96,envMapIntensity:1.6})),E=J(new Q.MeshBasicMaterial({color:new Q.Color(2.4,1.48,0.52)})),C=J(new Q.BoxGeometry(1.18,0.54,6.2,8,4,24)),s=C.attributes.position;for(let vQ=0;vQ<s.count;vQ++){let j0=s.getX(vQ),v0=s.getY(vQ),I0=s.getZ(vQ),S0=I0/3.1,f0=Math.max(0.08,1-Math.pow(Math.abs(S0),1.65)*0.92),_0=Math.pow(Math.abs(S0),2.15)*0.68,g0=v0<0?0.56:1;s.setXYZ(vQ,j0*f0*g0,v0+_0+0.18,I0)}C.computeVertexNormals();let qQ=new Q.Mesh(C,R);B.add(qQ);let QQ=new Q.Mesh(J(new Q.BoxGeometry(0.84,0.12,3.5)),R);QQ.position.set(0,0.24,0);let O=new Q.Mesh(J(new Q.BoxGeometry(0.76,0.34,0.92)),k);O.position.set(0,0.42,-0.15);let m=new Q.Mesh(J(new Q.BoxGeometry(0.78,0.56,0.18)),k);m.position.set(0,0.68,-0.56),m.rotation.x=-0.16,B.add(QQ,O,m);let i=new Q.Group;i.position.set(0,1.08,3.02);let e=new Q.Mesh(J(new Q.BoxGeometry(0.055,0.92,0.25)),y);e.rotation.x=0.22,i.add(e);let XQ=new Q.Mesh(J(new Q.CylinderGeometry(0.24,0.24,0.05,16,1,!1,0,Math.PI*1.15)),y);XQ.rotation.z=Math.PI*0.5,XQ.position.set(0,0.46,0.09),i.add(XQ);let $Q=J(new Q.BoxGeometry(0.045,0.048,0.24)),a=new Q.InstancedMesh($Q,y,6),ZQ=new Q.Matrix4;for(let vQ=0;vQ<6;vQ++)ZQ.makeTranslation(0,0.22-vQ*0.095,-0.15),a.setMatrixAt(vQ,ZQ);a.instanceMatrix.needsUpdate=!0,i.add(a),B.add(i);let IQ=new Q.Mesh(J(new Q.TorusGeometry(0.18,0.028,8,14,Math.PI*1.3)),T);IQ.position.set(-0.56,0.56,0.1),IQ.rotation.y=Math.PI*0.5;let SQ=IQ.clone();SQ.position.x=0.56;let MQ=new Q.Mesh(J(new Q.CylinderGeometry(0.026,0.032,3.6,8)),J(new Q.MeshStandardMaterial({color:7030056,roughness:0.52})));MQ.rotation.x=Math.PI*0.5+0.08,MQ.rotation.z=0.08,MQ.position.set(0.48,0.54,-0.65),B.add(IQ,SQ,MQ);let uQ=new Q.Mesh(J(new Q.CylinderGeometry(0.028,0.035,0.65,8)),T);uQ.position.set(0,0.92,2.15);let dQ=new Q.Mesh(J(new Q.CylinderGeometry(0.12,0.09,0.28,6)),E);dQ.position.set(0,1.34,2.15);let yQ=new Q.Mesh(J(new Q.ConeGeometry(0.16,0.12,6)),T);yQ.position.set(0,1.52,2.15),B.add(uQ,dQ,yQ),V.add(B);let oQ=J(new Q.CylinderGeometry(0.13,0.15,1,12,4));oQ.translate(0,0.5,0);let Z0=J(new Q.ShaderMaterial({uniforms:{uMoonDir:{value:G.clone()},uFogColor:{value:new Q.Color(463654)},uFogDensity:{value:0.0145}},vertexShader:`varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
vUv = uv;
vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform vec3 uMoonDir;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
float stripe = sin((vUv.y * 8.0 + vUv.x * 2.0) * 6.28318);
vec3 paint = mix(vec3(0.58, 0.12, 0.12), vec3(0.78, 0.70, 0.56), smoothstep(-0.15, 0.15, stripe));
float wetMask = smoothstep(0.0, 0.35, vWorldPos.y);
paint = mix(vec3(0.05, 0.09, 0.07), paint, wetMask);
float ndl = max(0.0, dot(normalize(vNormal), normalize(uMoonDir)));
vec3 col = paint * (0.30 + 0.62 * ndl * vec3(0.65, 0.80, 1.0)) + vec3(0.95, 0.58, 0.22) * 0.16;
float dist = length(cameraPosition - vWorldPos);
col = mix(col, uFogColor, clamp(1.0 - exp(-pow(dist * uFogDensity, 1.3)), 0.0, 0.92));
gl_FragColor = vec4(col, 1.0);
}`})),bQ=new Q.InstancedMesh(oQ,Z0,g.length),X0=new Q.Matrix4,iQ=new Q.Quaternion,xQ=new Q.Vector3,YQ=new Q.Vector3,KQ=new Q.Euler;g.forEach((vQ,j0)=>{KQ.set((S()-0.5)*0.07,S()*Math.PI*2,(S()-0.5)*0.07),iQ.setFromEuler(KQ),xQ.set(vQ.x,-0.45,vQ.z),YQ.set(1,vQ.h,1),X0.compose(xQ,iQ,YQ),bQ.setMatrixAt(j0,X0)}),bQ.instanceMatrix.needsUpdate=!0,V.add(bQ);let fQ=[5914676,4930358,6441528,4735551,5781554],lQ=J(new Q.BoxGeometry(1,1,1)),sQ=J(new Q.MeshStandardMaterial({color:16777215,map:Y.alpineLimestone.map,normalMap:Y.alpineLimestone.normalMap,normalScale:new Q.Vector2(0.45,0.45),roughness:0.7,metalness:0.06})),$0=[];for(let vQ of[-1,1]){let j0=11;while(j0>-40){let v0=6.2+S()*3.6,I0=9.2+S()*5.8,S0=7.4+S()*2.2,f0=vQ*(8.6+S0*0.5),_0=j0-v0*0.5;$0.push({side:vQ,x:f0,z:_0,w:v0,h:I0,d:S0,color:fQ[Math.floor(S()*fQ.length)]}),j0-=v0+0.25}for(let v0=0;v0<5;v0++){let I0=11+S()*6;$0.push({side:vQ,x:vQ*(17.5+v0*2.8),z:-6-v0*7.5,w:7.5,h:I0,d:7.5,color:fQ[v0%fQ.length]})}}let aQ=new Q.InstancedMesh(lQ,sQ,$0.length),OQ=new Q.Color;if($0.forEach((vQ,j0)=>{xQ.set(vQ.x,vQ.h*0.5+0.6,vQ.z),iQ.identity(),YQ.set(vQ.d,vQ.h,vQ.w),X0.compose(xQ,iQ,YQ),aQ.setMatrixAt(j0,X0),OQ.setHex(vQ.color),aQ.setColorAt(j0,OQ)}),aQ.instanceMatrix.needsUpdate=!0,aQ.instanceColor)aQ.instanceColor.needsUpdate=!0;V.add(aQ);let jQ=J(new Q.PlaneGeometry(0.92,1.72)),mQ=[];$0.forEach((vQ)=>{if(Math.abs(vQ.x)>15.5)return;let j0=vQ.side*8.54,v0=Math.floor((vQ.h-2.2)/3),I0=Math.max(2,Math.floor((vQ.w-1.2)/1.75));for(let S0=0;S0<v0;S0++)for(let f0=0;f0<I0;f0++){if(S()>=0.62)continue;let _0=vQ.z-vQ.w*0.5+1.1+f0*((vQ.w-2.2)/Math.max(1,I0-1)),g0=2.65+S0*3;mQ.push({x:j0,y:g0,z:_0,rotY:vQ.side<0?Math.PI*0.5:-Math.PI*0.5,warmth:0.65+S()*0.65})}});let GQ=new Float32Array(mQ.length);mQ.forEach((vQ,j0)=>{GQ[j0]=vQ.warmth}),jQ.setAttribute("aWinWarmth",new Q.InstancedBufferAttribute(GQ,1));let r=J(new Q.ShaderMaterial({uniforms:{uTungstenGain:{value:1},uTime:{value:0}},vertexShader:`attribute float aWinWarmth;
varying vec2 vUv;
varying float vWarmth;
void main() {
vUv = uv;
vWarmth = aWinWarmth;
gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uTungstenGain;
uniform float uTime;
varying vec2 vUv;
varying float vWarmth;
void main() {
vec2 p = vUv * 2.0 - 1.0;
float arch = p.y > 0.25 ? length(vec2(abs(p.x) * 1.18, (p.y - 0.25) / 0.75)) : abs(p.x);
if (arch > 0.96) discard;
float mullionV = smoothstep(0.05, 0.08, abs(p.x));
float mullionH = smoothstep(0.04, 0.07, abs(p.y - 0.15));
float frame = smoothstep(0.96, 0.84, arch) * mullionV * mullionH;
float shimmer = 0.94 + 0.06 * sin(uTime * 1.7 + vWarmth * 12.0);
vec3 warmCol = mix(vec3(1.10, 0.56, 0.16), vec3(1.85, 1.28, 0.58), vWarmth * 0.72);
vec3 col = warmCol * frame * shimmer * uTungstenGain;
gl_FragColor = vec4(col, 1.0);
}`})),BQ=new Q.InstancedMesh(jQ,r,Math.max(1,mQ.length));mQ.forEach((vQ,j0)=>{KQ.set(0,vQ.rotY,0),iQ.setFromEuler(KQ),xQ.set(vQ.x,vQ.y,vQ.z),YQ.set(1,1,1),X0.compose(xQ,iQ,YQ),BQ.setMatrixAt(j0,X0)}),BQ.instanceMatrix.needsUpdate=!0,V.add(BQ);let AQ=new Q.Group;AQ.position.set(0,0,-15.5);let VQ=J(new Q.MeshStandardMaterial({color:10920084,map:Y.alpineLimestone.map,normalMap:Y.alpineLimestone.normalMap,normalScale:new Q.Vector2(0.55,0.55),roughness:0.48,metalness:0.08})),kQ=new Q.Shape;kQ.moveTo(-8.8,0),kQ.lineTo(-8.8,2.35),kQ.quadraticCurveTo(0,5.1,8.8,2.35),kQ.lineTo(8.8,0),kQ.lineTo(6.1,0),kQ.quadraticCurveTo(0,4.05,-6.1,0),kQ.closePath();let hQ=J(new Q.ExtrudeGeometry(kQ,{depth:3.6,bevelEnabled:!0,bevelThickness:0.08,bevelSize:0.06,bevelSegments:2,curveSegments:28}));hQ.translate(0,0,-1.8),AQ.add(new Q.Mesh(hQ,VQ));let N=new Q.Mesh(J(new Q.BoxGeometry(0.68,0.88,3.88)),VQ);N.position.set(0,3.95,0),AQ.add(N);let t=J(new Q.BoxGeometry(17.2,0.26,0.3,24,1,1)),HQ=t.attributes.position;for(let vQ=0;vQ<HQ.count;vQ++){let j0=HQ.getX(vQ),v0=HQ.getY(vQ),I0=2.48+Math.max(0,1-j0/8.6*(j0/8.6))*1.48;HQ.setY(vQ,v0+I0)}t.computeVertexNormals();let tQ=new Q.Mesh(t,VQ);tQ.position.z=1.72;let nQ=new Q.Mesh(t,VQ);nQ.position.z=-1.72,AQ.add(tQ,nQ);let WQ=J(new Q.CylinderGeometry(0.065,0.085,0.82,8)),RQ=24,J0=new Q.InstancedMesh(WQ,VQ,RQ);for(let vQ=0;vQ<RQ;vQ++){let j0=-7.8+vQ/(RQ-1)*15.6,v0=2.08+Math.max(0,1-j0/8.6*(j0/8.6))*1.45;xQ.set(j0,v0,1.72),iQ.identity(),YQ.set(1,1,1),X0.compose(xQ,iQ,YQ),J0.setMatrixAt(vQ,X0)}J0.instanceMatrix.needsUpdate=!0,AQ.add(J0);let TQ=J(new Q.MeshStandardMaterial({color:1448222,roughness:0.45,metalness:0.82})),Q0=J(new Q.CylinderGeometry(0.05,0.08,1.85,8)),C0=J(new Q.SphereGeometry(0.22,12,10)),D0=new Q.InstancedMesh(Q0,TQ,2),F0=new Q.InstancedMesh(C0,E,2);[-1.65,1.65].forEach((vQ,j0)=>{X0.makeTranslation(0,4.75,vQ),D0.setMatrixAt(j0,X0),X0.makeTranslation(0,5.75,vQ),F0.setMatrixAt(j0,X0)}),D0.instanceMatrix.needsUpdate=!0,F0.instanceMatrix.needsUpdate=!0,AQ.add(D0,F0),V.add(AQ);let FQ=new Q.Group;FQ.position.set(0.6,0.5,-47);let EQ=J(new Q.MeshStandardMaterial({color:3425374,roughness:0.62,metalness:0.14})),w0=new Q.Mesh(J(new Q.CylinderGeometry(5.6,5.9,6.2,24)),EQ);w0.position.y=4.2;let q0=new Q.Mesh(J(new Q.SphereGeometry(5.55,24,16,0,Math.PI*2,0,Math.PI*0.52)),EQ);q0.position.y=7.1;let U0=new Q.Mesh(J(new Q.CylinderGeometry(0.95,1.2,2.5,12)),EQ);U0.position.y=13.4;let L0=new Q.Mesh(J(new Q.ConeGeometry(0.95,2.2,12)),EQ);L0.position.y=15.6,FQ.add(w0,q0,U0,L0),V.add(FQ);let B0=J(eQ({type:"valley-clouds",noise3D:Y.noise3D,blueNoise:Y.blueNoise,center:[0,2.6,-24],size:[36,4.4,30],density:0.22,steps:20,sunDir:[G.x,G.y,G.z],primaryColor:1782876,secondaryColor:16755268,accentColor:5407422,opacity:0.3,additive:!1}));V.add(B0.mesh);let P0=new Q.Vector3(0.15,2.4,-15.5),N0=new Q.Vector2(0.5,0.72);function O0(vQ,j0,v0){if(!h)return;h.resetEmitters();let I0=0.7+j0*1.15+v0*0.65;h.setEmitter(0,{x:0.36+Math.sin(vQ*0.48)*0.11,y:0.84,radius:0.036,fx:Math.sin(vQ*0.75)*0.65*I0,fy:-1.35*I0,temp:0.22,dyeR:0.06*I0,dyeG:0.22*I0,dyeB:0.36*I0,dyeA:1,active:!0}),h.setEmitter(1,{x:0.64+Math.cos(vQ*0.55)*0.11,y:0.78,radius:0.034,fx:-0.72*I0,fy:-1.15*I0,temp:0.18,dyeR:0.3*I0,dyeG:0.18*I0,dyeB:0.05*I0,dyeA:1,active:!0}),h.setEmitter(2,{x:0.46+Math.sin(vQ*0.82)*0.08,y:0.34,radius:0.032,fx:Math.cos(vQ*1.15)*0.95*I0,fy:-0.85*I0,temp:0.26,dyeR:0.26*I0,dyeG:0.2*I0,dyeB:0.1*I0,dyeA:1,active:!0})}return{id:"venice-canal",scaleTier:V0.TIER_1_MACRO,cameraConfig:{fov:46,near:0.2,far:450,minDist:9.2,maxDist:18,baseDist:12.2},bloomConfig:{strength:0.54,radius:0.42,threshold:0.96},getFluidDebugTexture:()=>h?h.scalarTexture:null,getSceneMetrics:()=>({heroType:"venice-midnight-canal",palazziCount:$0.length,litWindows:mQ.length,usesFluidSolver:Boolean(h),usesPlanarReflection:!0,usesVolumetricStrata:!0,usesAtmosphereSky:!0,fluidTelemetry:h?h.getTelemetry():null}),warmup(vQ,j0=72,v0,I0={}){if(!h||!vQ)return;h.syncBudget(vQ,{aspect:0.72,qualityTier:I0.qualityTier||"high",isSoftwareGl:Boolean(I0.isSoftwareGl)}),h.warmup(vQ,Math.max(48,j0),(S0)=>{O0(S0,0.45,0.12)},0.016666666666666666)},preRender(vQ,j0,{qualityTier:v0,isSoftwareGl:I0,dt:S0=0.016666666666666666,time:f0=0,ballistics:_0}){if(h)h.syncBudget(vQ,{aspect:0.72,qualityTier:v0,isSoftwareGl:I0}),O0(f0,_0?.energy??0.3,_0?.spectralFlux??0.08),h.step(vQ,S0,f0),X.uniforms.uFluidNormalTex.value=h.normalTexture,X.uniforms.uFluidScalarTex.value=h.scalarTexture;JQ.render(vQ,V,j0,Z,{qualityTier:v0,isSoftwareGl:I0})},update({ballistics:vQ,camera:j0,yaw:v0,pitch:I0,aspect:S0,pixelRatio:f0,stageRig:_0=0}){let g0=P(S0,{heroHalfWidth:7.4,heroHalfHeight:3.9,vFovDeg:46,minDist:9.6,maxDist:14.5}),o0=vQ.subEnergy??0,T0=vQ.spectralFlux??0,A8=vQ.energy??0,K9=vQ.spectralCentroid??0.45,y0=_0===2?1.42:_0===3?0.75:_0===1?1.25:1,n0=_0===3?1.38:_0===1?0.8:1,$8=u(2.05,0.95,vQ.simTime,0.075+o0*0.065);B.position.y=0.06+$8.y,B.rotation.x=$8.pitch,B.rotation.z=$8.roll;let b0=(0.95+o0*0.85+T0*0.48)*y0;X.uniforms.uTime.value=vQ.simTime,X.uniforms.uSwell.value=0.11+o0*0.12+T0*0.06,X.uniforms.uTungstenGain.value=b0,X.uniforms.uCentroid.value=K9,r.uniforms.uTungstenGain.value=b0,r.uniforms.uTime.value=vQ.time,w.intensity=16.5*b0,f.intensity=32*b0,l.intensity=21*b0,x.intensity=17*b0,d.intensity=17*b0,p.intensity=(1.42+A8*0.42)*n0,E.color.setRGB(2.2*b0,1.38*b0,0.5*b0),B0.uniforms.uTime.value=vQ.simTime,B0.uniforms.uAudioEnergy.value=0.35+A8*0.72,B0.uniforms.uHighShimmer.value=T0,v.update(vQ.time,f0);let l8=Math.sin(vQ.slowTime*0.16)*0.065+v0*0.32,G8=Math.cos(vQ.slowTime*0.13)*0.025+I0*0.2;j0.position.set(-0.65+Math.sin(l8)*2.1+vQ.tremorX*0.3,2.85+G8*1.4+Math.sin(vQ.slowTime*0.31)*0.1+vQ.tremorY*0.2,Math.max(9.8,g0.distance*0.94)),P0.set(0.25+Math.sin(l8)*0.7,2.75+G8*1,-15.5),j0.lookAt(P0),j0.updateMatrixWorld(),F.projectGodRayOrigin(j0,N0);let V9=Number.isFinite(N0.visibility)?N0.visibility:1;return{godRayX:Number.isFinite(N0.x)?N0.x:0.54,godRayY:Number.isFinite(N0.y)?N0.y:0.72,godRayStrength:(0.16+T0*0.18+A8*0.08)*n0*V9,godRayColor:10405887,godRayDecay:0.955,heatShimmer:0}},dispose(){K.forEach((vQ)=>vQ.dispose?.())}}}function j(V,Y){let D=[],K=(C)=>{if(C)D.push(C);return C},J=zQ(773159);V.background=new Q.Color(66053),V.fog=new Q.FogExp2(132107,0.0085);let S=K(LQ({radius:360,sunDir:[0.2,0.35,-0.92],sunIntensity:0.12,sunDiscSize:0.006,turbidity:1.1,mieG:0.72,horizonHaze:0.16,horizonColor:462110,zenithTint:66054,alpenglowColor:1451082,alpenglowStrength:0.12,starIntensity:0.95,nightFloor:0.32}));V.add(S.mesh);let _=K(cQ({count:3200,radius:220,galaxyTilt:0.55}));V.add(_.mesh);let G=[{pos:new Q.Vector3(0,0.4,-1.8),mass:1.55,seed:0.12},{pos:new Q.Vector3(-6.8,2.2,-3.5),mass:1.25,seed:0.24},{pos:new Q.Vector3(6.9,-1.8,-3.2),mass:1.28,seed:0.36},{pos:new Q.Vector3(-4.2,-3.6,1.8),mass:1.05,seed:0.48},{pos:new Q.Vector3(4.5,3.8,1.2),mass:1.12,seed:0.59},{pos:new Q.Vector3(-13.8,-0.8,-5.4),mass:1.18,seed:0.67},{pos:new Q.Vector3(14.2,1.6,-5.8),mass:1.22,seed:0.74},{pos:new Q.Vector3(-10.5,5.2,-9.2),mass:0.95,seed:0.81},{pos:new Q.Vector3(10.8,-4.8,-8.5),mass:0.96,seed:0.88},{pos:new Q.Vector3(0.8,5.6,-9.5),mass:1.04,seed:0.92},{pos:new Q.Vector3(-1.4,-5.4,-9),mass:0.98,seed:0.18},{pos:new Q.Vector3(-19.5,2.6,-7.8),mass:1.02,seed:0.42},{pos:new Q.Vector3(19.8,-1.5,-7.2),mass:1.06,seed:0.63},{pos:new Q.Vector3(0.4,-0.4,-14.2),mass:1.18,seed:0.79}],F=[[0,1],[0,2],[0,3],[0,4],[0,9],[0,10],[0,13],[1,3],[1,5],[1,7],[1,9],[2,4],[2,6],[2,8],[2,10],[3,5],[3,10],[4,6],[4,9],[5,7],[5,11],[6,8],[6,12],[7,9],[7,11],[7,13],[8,10],[8,12],[8,13],[9,13],[10,13]],v=F.map(([C,s],qQ)=>{let QQ=G[C].pos,O=G[s].pos,m=QQ.clone().lerp(O,0.34),i=QQ.clone().lerp(O,0.66),e=1.25+qQ%3*0.48;return m.x+=(J()-0.5)*e,m.y+=(J()-0.5)*e,m.z+=(J()-0.5)*e,i.x+=(J()-0.5)*e,i.y+=(J()-0.5)*e,i.z+=(J()-0.5)*e,{curve:new Q.CatmullRomCurve3([QQ,m,i,O]),mass:(G[C].mass+G[s].mass)*0.5}}),M=[],p=[],w=[],f=[],l=0;v.forEach(({curve:C,mass:s},qQ)=>{let QQ=(0.14+s*0.085)*(qQ<14?1.15:0.78),O=new Q.TubeGeometry(C,32,QQ,8,!1),m=O.attributes.position,i=O.attributes.normal,e=O.attributes.uv,XQ=new Q.Vector3;for(let a=0;a<m.count;a++){let ZQ=e.getX(a);C.getPoint(Math.max(0,Math.min(1,ZQ)),XQ);let IQ=0.52+0.85*Math.pow(Math.abs(ZQ-0.5)*2,1.85),SQ=XQ.x+(m.getX(a)-XQ.x)*IQ,MQ=XQ.y+(m.getY(a)-XQ.y)*IQ,uQ=XQ.z+(m.getZ(a)-XQ.z)*IQ;M.push(SQ,MQ,uQ),p.push(i.getX(a),i.getY(a),i.getZ(a)),w.push(ZQ,e.getY(a)+qQ*0.37)}let $Q=O.index;for(let a=0;a<$Q.count;a++)f.push($Q.getX(a)+l);l+=m.count,O.dispose()});let x=K(new Q.BufferGeometry);x.setAttribute("position",new Q.Float32BufferAttribute(M,3)),x.setAttribute("normal",new Q.Float32BufferAttribute(p,3)),x.setAttribute("uv",new Q.Float32BufferAttribute(w,2)),x.setIndex(f);let d=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uSub:{value:0.25},uFlux:{value:0.1},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vNormal = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uSub;
uniform float uFlux;
uniform float uCentroid;
uniform float uRigGain;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
vec3 N = normalize(vNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float core = pow(max(0.0, abs(dot(N, V))), 2.15);
float striation = 0.65 + 0.35 * sin(vUv.y * 18.0 + sin(vUv.x * 14.0) * 1.8);
float baoWave = 0.55 + 0.45 * sin(vUv.x * 16.0 - uTime * 1.45 + vUv.y * 4.2);
float pulse = pow(max(0.0, sin(vUv.x * 6.28318 - uTime * 0.85 + vUv.y * 2.7)), 6.0);
float nodeBoost = 0.48 + 0.98 * pow(abs(vUv.x - 0.5) * 2.0, 2.1);
vec3 plasmaDeep = mix(vec3(0.16, 0.32, 0.92), vec3(0.20, 0.62, 1.05), uCentroid);
vec3 plasmaWarm = vec3(1.18, 0.70, 0.30);
vec3 col = mix(plasmaDeep, plasmaWarm, clamp((nodeBoost - 0.82) * 0.85 + pulse * 0.25, 0.0, 1.0));
float intensity = core * striation * (0.28 + 0.34 * baoWave + pulse * (0.45 + uSub * 0.95 + uFlux * 0.65)) * nodeBoost * uRigGain;
float distFade = exp(-length(cameraPosition - vWorldPos) * 0.017);
gl_FragColor = vec4(col * intensity * distFade, clamp(intensity * distFade, 0.0, 0.90));
}`}));V.add(new Q.Mesh(x,d));let g=K(new Q.SphereGeometry(1,16,12)),c=new Float32Array(G.length);G.forEach((C,s)=>{c[s]=C.seed}),g.setAttribute("aHubSeed",new Q.InstancedBufferAttribute(c,1));let h=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uSub:{value:0.25},uFlux:{value:0.1},uRigGain:{value:1}},vertexShader:`attribute float aHubSeed;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vSeed;
void main() {
vSeed = aHubSeed;
vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uSub;
uniform float uFlux;
uniform float uRigGain;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vSeed;
void main() {
vec3 N = normalize(vNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float ndv = max(0.0, abs(dot(N, V)));
float r = sqrt(max(0.0, 1.0 - ndv * ndv));
float x = max(0.11, r * 3.2);
float nfw = (1.0 / (x * (1.0 + x) * (1.0 + x))) * pow(ndv, 1.85);
float flare = 1.0 + uSub * 0.72 + uFlux * 1.15 * pow(max(0.0, sin(uTime * 2.8 + vSeed * 25.0)), 4.0);
vec3 coreAmber = vec3(1.45, 0.96, 0.48);
vec3 haloBlue = vec3(0.26, 0.56, 1.18);
vec3 col = mix(haloBlue, coreAmber, smoothstep(0.62, 0.08, r));
float a = clamp(nfw * 0.34 * flare * uRigGain, 0.0, 1.35);
gl_FragColor = vec4(col * a, min(1.0, a));
}`})),JQ=new Q.InstancedMesh(g,h,G.length),n=new Q.Matrix4,X=new Q.Quaternion,Z=new Q.Vector3,z=new Q.Vector3;G.forEach((C,s)=>{Z.copy(C.pos),X.identity(),z.setScalar(C.mass*1.65),n.compose(Z,X,z),JQ.setMatrixAt(s,n)}),JQ.instanceMatrix.needsUpdate=!0,V.add(JQ);let L=60000,q=new Float32Array(L*3),A=new Float32Array(L*3),B=new Float32Array(L*3),R=new Q.Vector3;for(let C=0;C<L;C++){let s=0,qQ=0,QQ=0,O=0.5,m=1,i=0;if(C<38000){let a=v[C%v.length],ZQ=J();a.curve.getPoint(ZQ,R);let IQ=(0.16+Math.pow(J(),1.85)*1.65)*(0.65+Math.sin(ZQ*Math.PI)*0.65),SQ=J()*Math.PI*2,MQ=Math.acos(2*J()-1);s=R.x+Math.sin(MQ)*Math.cos(SQ)*IQ,qQ=R.y+Math.sin(MQ)*Math.sin(SQ)*IQ,QQ=R.z+Math.cos(MQ)*IQ,O=0.35+J()*0.65,m=0.65+Math.pow(J(),2.6)*2.6,i=Math.hypot(s,qQ,QQ+2)}else if(C<56000){let a=G[C%G.length],ZQ=Math.pow(J(),1.75)*3.1*a.mass,IQ=H(ZQ,1.15),SQ=J()*Math.PI*2,MQ=Math.acos(2*J()-1);s=a.pos.x+Math.sin(MQ)*Math.cos(SQ)*ZQ,qQ=a.pos.y+Math.sin(MQ)*Math.sin(SQ)*ZQ,QQ=a.pos.z+Math.cos(MQ)*ZQ,O=Math.max(0,Math.min(1,0.08+(1-Math.min(1,IQ*0.45))*0.55)),m=0.8+Math.pow(J(),2.2)*3.1,i=ZQ}else s=(J()-0.5)*48,qQ=(J()-0.5)*18,QQ=4-J()*26,O=J(),m=0.55+J()*1.45,i=Math.hypot(s,qQ,QQ);q[C*3]=s,q[C*3+1]=qQ,q[C*3+2]=QQ;let e=1-O*0.62,XQ=0.62+Math.sin(O*Math.PI)*0.24+O*0.14,$Q=0.34+O*0.66;A[C*3]=e,A[C*3+1]=XQ,A[C*3+2]=$Q,B[C*3]=m,B[C*3+1]=J()*Math.PI*2,B[C*3+2]=i}let k=K(new Q.BufferGeometry);k.setAttribute("position",new Q.BufferAttribute(q,3)),k.setAttribute("aColor",new Q.BufferAttribute(A,3)),k.setAttribute("aMeta",new Q.BufferAttribute(B,3));let T=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uPixelRatio:{value:1},uSub:{value:0.25},uFlux:{value:0.1},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`attribute vec3 aColor;
attribute vec3 aMeta;
uniform float uTime;
uniform float uPixelRatio;
uniform float uSub;
uniform float uFlux;
varying vec3 vColor;
varying float vBright;
void main() {
vec3 p = position;
float bao = sin(aMeta.z * 0.65 - uTime * 1.15) * 0.5 + 0.5;
float twinkle = 0.78 + 0.22 * sin(uTime * 2.1 + aMeta.y);
vColor = aColor;
vBright = (0.54 + 0.46 * bao + uSub * 0.55 + uFlux * 0.72 * pow(twinkle, 3.0)) * twinkle;
vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
float dist = max(1.5, -mvPos.z);
gl_PointSize = clamp((aMeta.x * 26.0 * uPixelRatio) / dist, 1.2, 11.0);
gl_Position = projectionMatrix * mvPos;
}`,fragmentShader:`precision highp float;
uniform float uCentroid;
uniform float uRigGain;
varying vec3 vColor;
varying float vBright;
void main() {
vec2 c = gl_PointCoord - 0.5;
float r2 = dot(c, c);
if (r2 > 0.25) discard;
float core = exp(-r2 * 26.0);
float halo = exp(-r2 * 7.5) * 0.42;
vec3 col = mix(vColor, vColor * vec3(0.82, 0.96, 1.22), uCentroid * 0.45);
float a = (core + halo) * vBright * 0.68 * uRigGain;
gl_FragColor = vec4(col * a, min(1.0, a));
}`}));V.add(new Q.Points(k,T));let y=K(eQ({type:"aurora",noise3D:Y.noise3D,blueNoise:Y.blueNoise,center:[0,0.2,-9.5],size:[48,18,18],density:0.26,steps:20,sunDir:[0.3,0.6,0.7],primaryColor:2513112,secondaryColor:6435524,accentColor:16757850,opacity:0.34,additive:!0}));V.add(y.mesh);let E=new rQ({mode:"orbital",targetX:0,targetY:0.2,targetZ:-4.2});return{id:"cosmic-web",scaleTier:V0.TIER_1_MACRO,cameraConfig:{fov:48,near:0.2,far:520,minDist:14,maxDist:28,baseDist:20.5},bloomConfig:{strength:0.54,radius:0.45,threshold:0.96},getSceneMetrics:()=>({heroType:"dark-matter-cosmic-web",superclusterHubs:G.length,filamentEdges:F.length,galaxyPoints:L,usesVolumetricStrata:!0,usesAtmosphereSky:!0,usesCinemaCameraRig:!0}),update({ballistics:C,camera:s,yaw:qQ,pitch:QQ,aspect:O,pixelRatio:m,stageRig:i=0}){let e=P(O,{heroHalfWidth:11.5,heroHalfHeight:6.2,vFovDeg:48,minDist:15,maxDist:23.5}),XQ=C.subEnergy??0,$Q=C.spectralFlux??0,a=C.energy??0,ZQ=C.spectralCentroid??0.45,IQ=i===1?1.22:i===2?1.12:i===3?0.82:1;return d.uniforms.uTime.value=C.simTime,d.uniforms.uSub.value=XQ,d.uniforms.uFlux.value=$Q,d.uniforms.uCentroid.value=ZQ,d.uniforms.uRigGain.value=IQ,h.uniforms.uTime.value=C.simTime,h.uniforms.uSub.value=XQ,h.uniforms.uFlux.value=$Q,h.uniforms.uRigGain.value=IQ,T.uniforms.uTime.value=C.simTime,T.uniforms.uPixelRatio.value=m,T.uniforms.uSub.value=XQ,T.uniforms.uFlux.value=$Q,T.uniforms.uCentroid.value=ZQ,T.uniforms.uRigGain.value=IQ,y.uniforms.uTime.value=C.simTime,y.uniforms.uAudioEnergy.value=0.35+a*0.85,y.uniforms.uHighShimmer.value=$Q,y.uniforms.uPrimaryColor.value.setRGB(0.14+ZQ*0.12,0.3+ZQ*0.32,0.82+ZQ*0.18),_.update(C.time,m),E.update(s,{time:C.time,slowTime:C.slowTime,aspect:O,yaw:qQ,pitch:QQ*0.65,tremorX:C.tremorX*0.18,tremorY:C.tremorY*0.18,tremorZ:C.tremorZ*0.14,adaptiveDist:e.distance}),{godRayX:0.5,godRayY:0.52,godRayStrength:0.1+$Q*0.14,godRayColor:7056895,godRayDecay:0.94,heatShimmer:0}},dispose(){D.forEach((C)=>C.dispose?.())}}}function U(V,Y,D={}){let K=[],J=(B)=>{if(B)K.push(B);return B};V.background=new Q.Color(66312),V.fog=new Q.FogExp2(132626,0.011);let S=J(LQ({radius:360,sunDir:[-0.3,0.45,-0.84],sunIntensity:0.14,sunDiscSize:0.008,turbidity:1.2,mieG:0.74,horizonHaze:0.22,horizonColor:464170,zenithTint:66055,alpenglowColor:1456232,alpenglowStrength:0.18,starIntensity:0.95,nightFloor:0.34}));V.add(S.mesh);let _=J(cQ({count:3800,radius:240,galaxyTilt:0.42}));V.add(_.mesh);let G=D.renderer?J(new Y0(D.renderer,{profile:"storm",aspect:1,qualityTier:D.qualityTier||"high",isSoftwareGl:Boolean(D.isSoftwareGl),baseVelHeight:160,dyeMultiplier:2,jacobiIterations:18})):null,F=J(new Q.PlaneGeometry(54,42,180,180));F.rotateX(-Math.PI*0.5);let v=F.attributes.position;for(let B=0;B<v.count;B++){let R=v.getX(B),k=v.getZ(B),T=UQ(R,k,0,{sep:2.85,wellDepth:2.6,strainAmp:0.52});v.setY(B,T.y-1.15)}F.computeVertexNormals();let M=J(new Q.ShaderMaterial({transparent:!0,depthWrite:!0,side:Q.DoubleSide,uniforms:{uTime:{value:0},uOrbitAngle:{value:0},uSep:{value:2.85},uWellDepth:{value:2.95},uStrainAmp:{value:0.62},uChirpPulse:{value:0},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`uniform float uOrbitAngle;
uniform float uSep;
uniform float uWellDepth;
uniform float uStrainAmp;
uniform float uChirpPulse;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vPlaneXZ;
varying float vStrain;
varying float vWell;
float evalHeight(vec2 xz, out float outStrain, out float outWell) {
vec2 bh1 = vec2(cos(uOrbitAngle), sin(uOrbitAngle)) * uSep;
vec2 bh2 = -bh1;
float d1 = length(xz - bh1);
float d2 = length(xz - bh2);
float rs = 1.32;
float well = -uWellDepth / sqrt(d1 * d1 + rs * rs) - uWellDepth / sqrt(d2 * d2 + rs * rs);
float r = length(xz);
float phi = atan(xz.y, xz.x);
float env = smoothstep(uSep * 0.45, uSep * 1.45, r);
float decay = 1.0 / sqrt(r + 1.85);
float chirp = 1.0 + uChirpPulse * exp(-pow((r - 5.5 - uChirpPulse * 10.0) * 0.35, 2.0)) * 1.25;
float wave = uStrainAmp * env * decay * chirp * cos(2.0 * phi - 0.92 * r + 2.0 * uOrbitAngle);
outStrain = wave;
outWell = well;
return well + wave;
}
void main() {
vec2 xz = position.xz;
float s0, w0, sX, wX, sZ, wZ;
float h = evalHeight(xz, s0, w0);
float eps = 0.14;
float hx = evalHeight(xz + vec2(eps, 0.0), sX, wX);
float hz = evalHeight(xz + vec2(0.0, eps), sZ, wZ);
vec3 displaced = vec3(xz.x, h - 1.15, xz.y);
vNormal = normalize(vec3(h - hx, eps, h - hz));
vec4 wp = modelMatrix * vec4(displaced, 1.0);
vWorldPos = wp.xyz;
vPlaneXZ = xz;
vStrain = s0;
vWell = w0;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uCentroid;
uniform float uRigGain;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vPlaneXZ;
varying float vStrain;
varying float vWell;
float aaGrid(vec2 coord, float thickness) {
vec2 g = abs(fract(coord - 0.5) - 0.5) / max(vec2(0.0008), fwidth(coord));
float line = min(g.x, g.y);
return 1.0 - smoothstep(thickness, thickness + 1.15, line);
}
void main() {
vec3 N = normalize(vNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float fresnel = pow(1.0 - max(0.0, abs(dot(N, V))), 2.6);
float majorG = aaGrid(vPlaneXZ * 0.625, 0.72);
float minorG = aaGrid(vPlaneXZ * 2.5, 0.42) * 0.30;
float grid = clamp(majorG + minorG, 0.0, 1.0);
float crest = smoothstep(0.02, 0.32, vStrain);
float trough = smoothstep(-0.02, -0.32, vStrain);
float wellGlow = clamp(-vWell * 0.24, 0.0, 1.0);
vec3 baseSapphire = mix(vec3(0.07, 0.38, 0.92), vec3(0.24, 0.76, 1.0), uCentroid);
vec3 crestCyan = vec3(0.48, 0.92, 1.05);
vec3 wellAmber = vec3(1.05, 0.58, 0.20);
vec3 gridCol = mix(baseSapphire, crestCyan, crest * 0.85);
gridCol = mix(gridCol, wellAmber, pow(wellGlow, 2.0) * 0.72);
vec3 surfaceSheen = mix(vec3(0.008, 0.022, 0.056), baseSapphire * 0.18, fresnel + crest * 0.35);
vec3 col = surfaceSheen + gridCol * grid * (0.72 + crest * 0.85 + wellGlow * 0.45) * uRigGain;
col += vec3(0.03, 0.12, 0.32) * trough * 0.18;
float edgeR = length(vec2(vPlaneXZ.x / 25.0, vPlaneXZ.y / 19.5));
float alpha = smoothstep(1.02, 0.56, edgeR) * clamp(0.46 + grid * 0.50 + fresnel * 0.18, 0.0, 0.96);
if (alpha < 0.01) discard;
gl_FragColor = vec4(col, alpha);
}`})),p=new Q.Mesh(F,M);p.renderOrder=1,V.add(p);let w=J(new Q.PlaneGeometry(18,18));w.rotateX(-Math.PI*0.5);let f=J(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uFluidTex:{value:G?G.scalarTexture:Y.noiseLut},uHasFluid:{value:G?1:0},uBh1:{value:new Q.Vector2(2.85,0)},uBh2:{value:new Q.Vector2(-2.85,0)},uEnergy:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
varying vec2 vXZ;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vXZ = wp.xz;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform sampler2D uFluidTex;
uniform float uHasFluid;
uniform vec2 uBh1;
uniform vec2 uBh2;
uniform float uEnergy;
uniform float uRigGain;
varying vec2 vUv;
varying vec2 vXZ;
void main() {
vec2 c = vUv * 2.0 - 1.0;
float r = length(c);
float outerMask = smoothstep(0.98, 0.35, r);
float d1 = length(vXZ - uBh1);
float d2 = length(vXZ - uBh2);
float holeCut = smoothstep(1.02, 1.55, d1) * smoothstep(1.02, 1.55, d2);
vec4 f = uHasFluid > 0.5 ? texture2D(uFluidTex, vUv) : vec4(0.10, 0.22, 0.38, 0.0);
float lum = length(f.rgb);
vec3 tinted = vec3(f.r * 0.85, f.g * 0.56, f.b * 0.92) / (1.0 + lum * 1.15);
vec3 col = tinted * (0.48 + uEnergy * 0.52) * uRigGain * outerMask * holeCut;
float a = clamp(lum * 0.32 * outerMask * holeCut, 0.0, 0.55);
gl_FragColor = vec4(col, a);
}`})),l=new Q.Mesh(w,f);l.position.y=-0.85,l.renderOrder=2,V.add(l);let x=J(new Q.SphereGeometry(1.04,32,24)),d=J(new Q.MeshBasicMaterial({color:0})),g=J(new Q.PlaneGeometry(4.2,4.2)),c=J(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uEnergy:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
vec3 center = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
vec3 toCam = normalize(cameraPosition - center);
vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
vec3 up = cross(toCam, right);
vec3 wp = center + (right * position.x + up * position.y);
gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uEnergy;
uniform float uRigGain;
varying vec2 vUv;
void main() {
vec2 p = vUv * 2.0 - 1.0;
float r = length(p);
if (r > 1.0 || r < 0.49) discard;
float ring = exp(-pow((r - 0.53) * 34.0, 2.0));
float halo = exp(-pow((r - 0.62) * 7.5, 2.0)) * 0.28;
vec3 col = mix(vec3(0.24, 0.64, 1.05), vec3(1.45, 0.98, 0.46), smoothstep(0.76, 0.51, r));
float a = (ring * 1.15 + halo) * (0.72 + uEnergy * 0.48) * uRigGain;
gl_FragColor = vec4(col * a, min(1.0, a));
}`})),h=J(new Q.RingGeometry(1.18,2.75,72,4));h.rotateX(-Math.PI*0.5);let JQ=J(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uEnergy:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec3 vLocalPos;
varying vec3 vWorldPos;
void main() {
vLocalPos = position;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uRigGain;
varying vec3 vLocalPos;
varying vec3 vWorldPos;
void main() {
float r = length(vLocalPos.xz);
float rn = clamp((r - 1.18) / 1.57, 0.0, 1.0);
float angle = atan(vLocalPos.z, vLocalPos.x);
vec3 tangent = normalize(vec3(-sin(angle), 0.0, cos(angle)));
vec3 toCam = normalize(cameraPosition - vWorldPos);
float beta = 0.48;
float doppler = 1.0 / (1.14 * (1.0 - beta * dot(tangent, toCam)));
float dopplerBoost = clamp(pow(doppler, 1.45), 0.25, 1.65);
float spiral = 0.52 + 0.48 * sin(angle * 3.0 + r * 7.2 - uTime * 4.2);
float radialFade = smoothstep(0.0, 0.14, rn) * pow(1.0 - rn, 1.65);
vec3 hotInner = vec3(1.38, 1.02, 0.58);
vec3 warmMid = vec3(0.95, 0.40, 0.12);
vec3 coolOuter = vec3(0.18, 0.56, 0.98);
vec3 col = mix(hotInner, warmMid, smoothstep(0.0, 0.55, rn));
col = mix(col, coolOuter, smoothstep(0.55, 1.0, rn) * 0.52);
float a = radialFade * spiral * dopplerBoost * (0.46 + uEnergy * 0.36) * uRigGain;
gl_FragColor = vec4(col * a, min(0.92, a));
}`}));function n(B=1){let R=new Q.Group;R.scale.setScalar(B);let k=new Q.Mesh(x,d);k.renderOrder=10;let T=new Q.Mesh(g,c);T.renderOrder=11;let y=new Q.Mesh(h,JQ);return y.renderOrder=9,R.add(k,T,y),V.add(R),R}let X=n(1.06),Z=n(0.92),z=J(eQ({type:"aurora",noise3D:Y.noise3D,blueNoise:Y.blueNoise,center:[0,8.5,-20],size:[54,14,18],density:0.22,steps:18,sunDir:[-0.3,0.5,-0.8],primaryColor:1468632,secondaryColor:3192040,accentColor:16755256,opacity:0.28,additive:!0}));V.add(z.mesh);let L=new Q.Vector3(0,-1.25,0),q=0;function A(B,R,k,T){if(!G)return;G.resetEmitters();let y=0.72+k*0.85+T*0.55,E=0.5+Math.cos(B)*R/18,C=0.5+Math.sin(B)*R/18,s=1-E,qQ=1-C,QQ=-Math.sin(B),O=Math.cos(B);G.setEmitter(0,{x:E,y:C,radius:0.026,fx:QQ*1.55*y,fy:O*1.55*y,temp:0.35,dyeR:0.28*y,dyeG:0.16*y,dyeB:0.06*y,dyeA:1,active:!0}),G.setEmitter(1,{x:s,y:qQ,radius:0.024,fx:-QQ*1.55*y,fy:-O*1.55*y,temp:0.3,dyeR:0.06*y,dyeG:0.2*y,dyeB:0.34*y,dyeA:1,active:!0})}return{id:"ligo-chirp",scaleTier:V0.TIER_1_MACRO,cameraConfig:{fov:46,near:0.2,far:520,minDist:14,maxDist:28,baseDist:19.5},bloomConfig:{strength:0.46,radius:0.38,threshold:1.04},getFluidDebugTexture:()=>G?G.scalarTexture:null,getSceneMetrics:()=>({heroType:"ligo-binary-black-holes",manifoldSubdivisions:"180x180",usesFluidSolver:Boolean(G),usesVolumetricStrata:!0,usesAtmosphereSky:!0,fluidTelemetry:G?G.getTelemetry():null}),warmup(B,R=72,k,T={}){if(!G||!B)return;G.syncBudget(B,{aspect:1,qualityTier:T.qualityTier||"high",isSoftwareGl:Boolean(T.isSoftwareGl)}),G.warmup(B,Math.max(48,R),(y)=>{A(y*0.9,2.85,0.48,0.14)},0.016666666666666666)},preRender(B,R,{qualityTier:k,isSoftwareGl:T,dt:y=0.016666666666666666,time:E=0,ballistics:C}){if(!G)return;G.syncBudget(B,{aspect:1,qualityTier:k,isSoftwareGl:T});let s=(C?.simTime??E)*0.85;A(s,2.85,C?.energy??0.35,C?.spectralFlux??0.1),G.step(B,y,E),f.uniforms.uFluidTex.value=G.scalarTexture},update({ballistics:B,camera:R,yaw:k,pitch:T,aspect:y,pixelRatio:E,dt:C=0.016666666666666666,stageRig:s=0}){let qQ=P(y,{heroHalfWidth:10.5,heroHalfHeight:5.8,vFovDeg:46,minDist:14.5,maxDist:23}),QQ=B.subEnergy??0,O=B.spectralFlux??0,m=B.energy??0,i=B.spectralCentroid??0.45,e=s===1?1.24:s===2?1.12:s===3?0.84:1;q=Math.max(O*1.4,q*Math.exp(-C*2.2));let XQ=2.95-QQ*0.25,$Q=B.simTime*0.85,a=2.75+QQ*1.05,ZQ=0.52+m*0.42+q*0.35,IQ=UQ(0,0,$Q/0.85,{sep:XQ,omega:0.85}),SQ=-1.15-QQ*0.28;X.position.set(IQ.bh1[0],SQ,IQ.bh1[1]),Z.position.set(IQ.bh2[0],SQ,IQ.bh2[1]),M.uniforms.uTime.value=B.simTime,M.uniforms.uOrbitAngle.value=$Q,M.uniforms.uSep.value=XQ,M.uniforms.uWellDepth.value=a,M.uniforms.uStrainAmp.value=ZQ,M.uniforms.uChirpPulse.value=q,M.uniforms.uCentroid.value=i,M.uniforms.uRigGain.value=e,f.uniforms.uBh1.value.set(IQ.bh1[0],IQ.bh1[1]),f.uniforms.uBh2.value.set(IQ.bh2[0],IQ.bh2[1]),f.uniforms.uEnergy.value=0.42+m*0.72,f.uniforms.uRigGain.value=e,c.uniforms.uEnergy.value=0.42+m*0.65+O*0.45,c.uniforms.uRigGain.value=e,JQ.uniforms.uTime.value=B.simTime,JQ.uniforms.uEnergy.value=0.42+QQ*0.65+m*0.4,JQ.uniforms.uRigGain.value=e,z.uniforms.uTime.value=B.simTime,z.uniforms.uAudioEnergy.value=0.35+m*0.75,z.uniforms.uHighShimmer.value=O,_.update(B.time,E);let MQ=Math.sin(B.slowTime*0.15)*0.24+k*0.52,uQ=0.46+Math.cos(B.slowTime*0.12)*0.06+T*0.28,dQ=Math.cos(uQ);return R.position.set(Math.sin(MQ)*dQ*qQ.distance+B.tremorX*0.6,Math.sin(uQ)*qQ.distance+B.tremorY*0.4,Math.cos(MQ)*dQ*qQ.distance),R.lookAt(L),{shockCenterX:0.5,shockCenterY:0.5,shockRadius:0.12+(1-Math.min(1,q))*0.45,shockStrength:q*0.008,godRayX:0.5,godRayY:0.52,godRayStrength:0.1+O*0.14,godRayColor:7722751,godRayDecay:0.945,heatShimmer:0}},dispose(){K.forEach((B)=>B.dispose?.())}}}let $=NQ["cinema-scenes-active-legacy.js"];return Object.assign({},{buildCernLhcScene:$.buildCernLhcScene},{computeKyotoTerrainHeight:pQ,computeBambooSwayOffset:o,computeVeniceCanalWave:u,computeNfwHaloDensity:H,computeLigoQuadrupoleStrain:UQ,computeLorentzHelixPoint:PQ,computeBatch3CameraFraming:P,buildKyotoBambooRainScene:I,buildVeniceCanalScene:W,buildCosmicWebScene:j,buildLigoChirpScene:U})}();if(!NQ["cinema-scenes-batch4.js"])NQ["cinema-scenes-batch4.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{createDeepStarfield:cQ}=NQ["cinema-particles.js"],{createAtmosphereSky:LQ}=NQ["atmosphere-sky.js"],{createPlanarReflection:_Q,createWetSurfaceMaterial:gQ,REFLECTION_EXCLUDE_LAYER:DQ}=NQ["planar-reflection.js"],{createVolumetricStrataLayer:eQ}=NQ["volumetric-strata.js"],{NavierStokesSolver:Y0}=NQ["fluid-solver.js"],{CinemaCameraRig:rQ}=NQ["cinema-camera.js"],{CrtBeamEngine:wQ,TRACE_MODES:zQ}=NQ["crt-beam-engine.js"];function pQ($){let V=$>>>0;return function Y(){V|=0,V=V+1831565813|0;let D=Math.imul(V^V>>>15,1|V);return D=D+Math.imul(D^D>>>7,61|D)^D,((D^D>>>14)>>>0)/4294967296}}function o($=0.42,V=0){let Y=Math.max(0,Math.min(0.92,Number($)||0)),D=Math.max(-1,Math.min(1,Number(V)||0)),K=1/Math.sqrt(Math.max(0.00001,1-Y*Y)),J=1/Math.max(0.05,K*(1-Y*D));return{gamma:K,doppler:J,intensityGain:Math.pow(J,3.2)}}function u($,V,Y=0,D=1,K=7){let J=Math.hypot($,V),S=Math.exp(-J*J*0.24),_=Math.max(0,D-0.18),G=Math.atan2(V,$),F=3.25,v=Math.cos(3.25*$+Y*0.65),M=Math.cos(3.25*(-0.5*$+0.8660254*V)-Y*0.52),p=Math.cos(3.25*(-0.5*$-0.8660254*V)+Y*0.44),w=Math.pow(Math.max(0,(v+M+p+1.5)/4.5),2.1),f=0.5+0.5*Math.cos(J*4.4-Y*1.45),l=0.5+0.5*Math.cos(G*K+Y*0.42),x=f*(0.55+0.45*l),d=0.38*Math.exp(-J*J*0.18),g=S*_*(0.95*w+0.62*x);return d+g||0}function H($,V=0,Y=1,D=0.34){let K=Math.max(0,Math.min(1,Number($)||0)),J=Math.sin(Math.PI*K),S=Math.sin(K*9.5+V*4.2+Y*6.1)*0.55+Math.sin(K*21-V*7.8+Y*11.3)*0.28+Math.cos(K*39+V*11.5+Y*3.7)*0.12,_=Math.cos(K*8.4-V*3.9+Y*4.3)*0.52+Math.sin(K*19.2+V*6.9+Y*8.9)*0.26,G=Math.sin(K*10.8+V*3.4+Y*9.4)*0.48+Math.cos(K*23.5-V*8.2+Y*5.2)*0.22;return{dx:J*D*S||0,dy:J*D*_||0,dz:J*D*G||0}}function UQ($,V,Y=3.2,D=0.08){let K=Math.max(0.15,Y),J=Math.max(0.01,D),S=Math.exp(-Math.abs(V)/J),_=Math.exp(-Math.pow(Math.abs($)/(K*0.88),1.35)),G=Math.exp(-Math.pow(Math.abs($)/(K*0.96),1.35)),F=Math.exp(-Math.pow(Math.abs($)/(K*1.12),1.35));return{r:S*_,g:S*G,b:S*F}}function PQ($,V,Y,D=Math.PI,K=1){let J=Math.sin(D*$),S=Math.sin(D*V),_=Math.sin(D*Y),G=K*(J*J+S*S+_*_),F=$*$+V*V+Y*Y,v=Math.exp(-F*0.14)*Math.max(0.05,1-G/Math.max(0.01,3*K));return{potential:G,condensateDensity:v}}function P($=1.7777777777777777,{heroHalfWidth:V=6,heroHalfHeight:Y=3.6,vFovDeg:D=46,minDist:K=8,maxDist:J=28}={}){let S=Math.max(0.75,Math.min(4.2,Number($)||1.7777777777777777)),_=D*0.5*Math.PI/180,G=Math.tan(_),F=G*S,v=Y/Math.max(0.15,G),M=V/Math.max(0.15,F),p=Math.max(K,Math.min(J,Math.max(v,M)));return{aspect:S,distance:p,tanV:G,tanH:F,isUltrawide:S>=2.35,isCompact43:S<=1.42}}function b($=0.18,V=0.96){let D=new Uint8Array(65536);for(let J=0;J<128;J++){let S=J/127*2-1;for(let _=0;_<128;_++){let G=_/127*2-1,F=Math.hypot(G,S),v=0;if(F<$)v=1;else if(F>V)v=Math.min(1,(F-V)*18);let M=(J*128+_)*4,p=Math.round(v*255);D[M]=p,D[M+1]=p,D[M+2]=p,D[M+3]=255}}let K=new Q.DataTexture(D,128,128,Q.RGBAFormat);return K.minFilter=Q.LinearFilter,K.magFilter=Q.LinearFilter,K.wrapS=Q.ClampToEdgeWrapping,K.wrapT=Q.ClampToEdgeWrapping,K.needsUpdate=!0,K}function I($,V,Y={}){let D=[],K=(O)=>{if(O)D.push(O);return O},J=pQ(811409);if($.background=new Q.Color(66053),$.fog=new Q.FogExp2(131848,0.0055),V.envRT?.texture)$.environment=V.envRT.texture;let S=K(LQ({radius:360,sunDir:[-0.24,0.12,-0.96],sunIntensity:0.14,sunDiscSize:0.006,turbidity:1.05,mieG:0.76,horizonHaze:0.14,horizonColor:657682,zenithTint:66054,alpenglowColor:2495756,alpenglowStrength:0.14,starIntensity:1,nightFloor:0.24}));$.add(S.mesh);let _=K(cQ({count:4200,radius:220,galaxyTilt:0.22}));$.add(_.mesh);let G=K(b(0.16,0.96)),F=Y.renderer?K(new Y0(Y.renderer,{profile:"magma",baseVelHeight:160,dyeMultiplier:1.8,jacobiIterations:16,obstacleTex:G})):null;if(F)F.setDynamicParams({velDissipation:0.978,scalarDissipation:0.918,vorticityStrength:8.5,buoyancy:0.14,swirlStrength:0.42});let v=K(eQ({type:"nebula",noise3D:V.noise3D,blueNoise:V.blueNoise,center:[0,0,-24],size:[44,18,12],density:0.22,steps:20,sunDir:[-0.24,0.12,-0.96],primaryColor:9058834,secondaryColor:16754754,accentColor:7121151,opacity:0.34,additive:!0}));$.add(v.mesh);let M=2.55,p=K(new Q.SphereGeometry(M,64,48)),w=K(new Q.ShaderMaterial({uniforms:{uEnergy:{value:0.35},uCentroid:{value:0.45}},vertexShader:`varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vNormal = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uEnergy;
uniform float uCentroid;
varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
vec3 N = normalize(vNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float ndv = max(0.0, dot(N, V));
float limb = pow(1.0 - ndv, 9.5);
float dopplerSide = clamp(-vWorldPos.x / 2.6, -1.0, 1.0);
vec3 rimCol = mix(vec3(1.45, 0.62, 0.18), vec3(1.85, 1.48, 1.05), dopplerSide * 0.5 + 0.5);
rimCol = mix(rimCol, vec3(1.55, 1.85, 2.25), clamp(dopplerSide, 0.0, 1.0) * uCentroid * 0.45);
vec3 col = rimCol * limb * (1.25 + uEnergy * 0.75);
gl_FragColor = vec4(col, 1.0);
}`})),f=new Q.Mesh(p,w);f.renderOrder=10,$.add(f);function l({isArch:O=!1,archSign:m=1}={}){return K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uSub:{value:0.25},uFlux:{value:0.15},uCentroid:{value:0.45},uRigGain:{value:1},uFluidTex:{value:F?F.scalarTexture:V.cloudSpriteA},uHasFluid:{value:F?1:0},uIsArch:{value:O?1:0},uArchSign:{value:m}},vertexShader:`varying vec2 vUv;
varying vec3 vLocalPos;
varying vec3 vWorldPos;
void main() {
vUv = uv;
vLocalPos = position;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uSub;
uniform float uFlux;
uniform float uCentroid;
uniform float uRigGain;
uniform sampler2D uFluidTex;
uniform float uHasFluid;
uniform float uIsArch;
uniform float uArchSign;
varying vec2 vUv;
varying vec3 vLocalPos;
varying vec3 vWorldPos;
float hash21(vec2 p) {
p = fract(p * vec2(234.34, 435.345));
p += dot(p, p + 34.23);
return fract(p.x * p.y);
}
float vnoise(vec2 p) {
vec2 i = floor(p);
vec2 f = fract(p);
vec2 u = f * f * (3.0 - 2.0 * f);
return mix(
mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
u.y
);
}
float fbmSpiral(vec2 p) {
float s = 0.0;
float a = 0.5;
for (int i = 0; i < 4; i++) {
s += a * vnoise(p);
p = p * 2.04 + vec2(1.7, 9.2);
a *= 0.5;
}
return s;
}
vec3 blackbodyRamp(float tempNorm) {
float t = clamp(tempNorm, 0.0, 1.35);
vec3 c0 = vec3(0.24, 0.03, 0.008);
vec3 c1 = vec3(0.95, 0.34, 0.05);
vec3 c2 = vec3(1.55, 0.92, 0.36);
vec3 c3 = vec3(1.95, 1.82, 1.55);
vec3 c4 = vec3(1.55, 1.92, 2.45);
vec3 col = mix(c0, c1, smoothstep(0.0, 0.32, t));
col = mix(col, c2, smoothstep(0.28, 0.65, t));
col = mix(col, c3, smoothstep(0.62, 0.98, t));
col = mix(col, c4, smoothstep(0.95, 1.35, t));
return col;
}
void main() {
float rNorm;
float angle;
float dopplerCos;
float radialMask;
if (uIsArch < 0.5) {
float r = length(vLocalPos.xz);
rNorm = clamp((r - 2.85) / 8.8, 0.0, 1.0);
angle = atan(vLocalPos.z, vLocalPos.x);
dopplerCos = clamp(-vLocalPos.x / max(0.01, r), -1.0, 1.0);
float innerFade = smoothstep(0.0, 0.065, rNorm);
float outerFade = pow(1.0 - smoothstep(0.22, 1.0, rNorm), 1.65);
radialMask = innerFade * outerFade;
} else {
vec2 p = vLocalPos.xy;
float r = length(p);
rNorm = clamp((r - 2.62) / 3.9, 0.0, 1.0);
angle = atan(p.y, p.x);
dopplerCos = clamp(-p.x / max(0.01, r), -1.0, 1.0);
float halfMask = uArchSign > 0.0
? smoothstep(-0.12, 0.24, p.y / max(0.01, r))
: smoothstep(0.12, -0.24, p.y / max(0.01, r));
float innerFade = smoothstep(0.0, 0.09, rNorm);
float outerFade = pow(1.0 - smoothstep(0.15, 1.0, rNorm), 2.1);
radialMask = innerFade * outerFade * halfMask;
}
if (radialMask < 0.002) discard;
float keplerSpin = uTime * (0.62 + 1.45 * pow(1.0 - rNorm, 1.8));
float spiralCoord = angle * 3.0 + rNorm * 13.0 - keplerSpin;
float shear1 = fbmSpiral(vec2(spiralCoord * 0.72, rNorm * 7.2 - uTime * 0.14));
float shear2 = fbmSpiral(vec2(angle * 5.0 - rNorm * 16.0 - keplerSpin * 1.35, rNorm * 10.5));
float striations = 0.5 + 0.5 * sin(rNorm * 16.0 + shear1 * 9.5 + shear2 * 4.5 - angle * 2.0 - uTime * 0.55);
float filaments = clamp(0.28 + 0.72 * (shear1 * 0.56 + shear2 * 0.44) * (0.68 + 0.32 * striations), 0.0, 1.15);
float fluidBoost = 1.0;
if (uHasFluid > 0.5) {
vec2 fUv = uIsArch < 0.5
? clamp(vLocalPos.xz / 23.0 + 0.5, vec2(0.02), vec2(0.98))
: clamp(vec2(vLocalPos.x / 13.5, vLocalPos.y / 13.5) + 0.5, vec2(0.02), vec2(0.98));
vec4 fSample = texture2D(uFluidTex, fUv);
float fMag = clamp(length(fSample.rgb), 0.0, 1.15);
fluidBoost = 0.70 + 0.64 * fMag;
}
float beta = mix(0.42, 0.14, rNorm);
float gamma = inversesqrt(max(0.05, 1.0 - beta * beta));
float D = 1.0 / max(0.30, gamma * (1.0 - beta * dopplerCos));
float beamIntensity = clamp(pow(D, 1.85), 0.26, 1.88);
float iscoBoost = exp(-rNorm * 11.0) * (0.72 + uSub * 0.55);
float flareWave = exp(-pow((rNorm - fract(uTime * 0.22)) * 8.0, 2.0)) * uFlux * 0.42;
float tempNorm = (1.0 - rNorm * 0.86) * 0.88 + (D - 1.0) * (0.45 + uCentroid * 0.24) + iscoBoost * 0.26;
vec3 col = blackbodyRamp(tempNorm);
float intensity = radialMask * filaments * fluidBoost * beamIntensity * (0.38 + uEnergy * 0.32 + uSub * 0.22 + flareWave) * uRigGain;
vec3 finalCol = col * intensity;
finalCol = finalCol / (1.0 + finalCol * 0.42);
if (uIsArch > 0.5) finalCol *= 0.74;
gl_FragColor = vec4(finalCol, clamp(intensity, 0.0, 1.0));
}`}))}let x=new Q.Group;x.rotation.z=0.14,x.rotation.x=0.12,$.add(x);let d=K(new Q.RingGeometry(2.85,11.65,144,42));d.rotateX(-Math.PI*0.5);let g=d.attributes.position;for(let O=0;O<g.count;O++){let m=g.getX(O),i=g.getZ(O),e=Math.hypot(m,i),XQ=Math.sin(Math.atan2(i,m)*2+e*0.45)*0.06*((e-2.85)/8.8);g.setY(O,XQ)}d.computeVertexNormals();let c=l({isArch:!1}),h=new Q.Mesh(d,c);h.renderOrder=6,x.add(h);let JQ=new Q.Mesh(d,c);JQ.position.y=0.14,JQ.scale.set(0.96,1,0.96),JQ.rotation.y=0.8,JQ.renderOrder=7,x.add(JQ);let n=new Q.Group;n.rotation.z=0.14,$.add(n);let X=K(new Q.RingGeometry(2.6,6.55,128,28)),Z=l({isArch:!0,archSign:1}),z=l({isArch:!0,archSign:-1}),L=new Q.Mesh(X,Z);L.position.z=-0.35,L.renderOrder=4;let q=new Q.Mesh(X,z);q.position.z=-0.42,q.scale.set(0.92,0.86,1),q.renderOrder=4,n.add(L,q);let A=K(new Q.TorusGeometry(2.68,0.052,20,128)),B=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uEnergy:{value:0.35},uFlux:{value:0.15},uCentroid:{value:0.45}},vertexShader:`varying vec3 vLocalPos;
void main() {
vLocalPos = position;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uEnergy;
uniform float uFlux;
uniform float uCentroid;
varying vec3 vLocalPos;
void main() {
float side = clamp(-vLocalPos.x / 2.68, -1.0, 1.0);
vec3 col = mix(vec3(1.55, 0.72, 0.24), vec3(2.25, 1.95, 1.48), side * 0.5 + 0.5);
col = mix(col, vec3(1.80, 2.15, 2.65), clamp(side, 0.0, 1.0) * uCentroid * 0.45);
float gain = 0.88 + uEnergy * 0.45 + uFlux * 0.35;
gl_FragColor = vec4(col * gain, 0.92);
}`})),R=new Q.Mesh(A,B);R.renderOrder=11,n.add(R);let k=28000,T=K(new Q.BufferGeometry),y=new Float32Array(k*3),E=new Float32Array(k*4);for(let O=0;O<k;O++){let m=O>k*0.86,i=m?10.5+J()*14:3.05+Math.pow(J(),1.35)*9.5,e=J()*Math.PI*2,XQ=m?(J()-0.5)*8.5:(J()-0.5)*(0.28+(i-3)*0.075);y[O*3]=Math.cos(e)*i,y[O*3+1]=XQ,y[O*3+2]=Math.sin(e)*i,E[O*4]=i,E[O*4+1]=e,E[O*4+2]=XQ,E[O*4+3]=0.45+J()*0.85}T.setAttribute("position",new Q.BufferAttribute(y,3)),T.setAttribute("aSeed",new Q.BufferAttribute(E,4));let C=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uFlux:{value:0.15},uPixelRatio:{value:1}},vertexShader:`attribute vec4 aSeed;
uniform float uTime;
uniform float uEnergy;
uniform float uPixelRatio;
varying float vDoppler;
varying float vHeat;
varying float vAlpha;
void main() {
float r = aSeed.x;
float omega = 1.65 / pow(max(2.6, r), 1.32);
float ang = aSeed.y - uTime * omega;
vec3 p = vec3(cos(ang) * r, aSeed.z, sin(ang) * r);
vec4 mv = modelViewMatrix * vec4(p, 1.0);
gl_Position = projectionMatrix * mv;
vDoppler = clamp(-p.x / max(1.0, r), -1.0, 1.0);
vHeat = clamp(1.0 - (r - 3.0) / 10.5, 0.0, 1.0);
vAlpha = smoothstep(26.0, 9.0, r) * (0.28 + vHeat * 0.52);
gl_PointSize = clamp((1.6 + aSeed.w * 2.4 + uEnergy * 1.1) * uPixelRatio * (18.0 / max(4.0, -mv.z)), 1.0, 8.0);
}`,fragmentShader:`precision highp float;
uniform float uFlux;
varying float vDoppler;
varying float vHeat;
varying float vAlpha;
void main() {
float d = length(gl_PointCoord - 0.5) * 2.0;
if (d > 1.0) discard;
float core = exp(-d * d * 4.5);
vec3 warm = mix(vec3(0.85, 0.32, 0.08), vec3(1.55, 1.12, 0.58), vHeat);
vec3 col = mix(warm * 0.55, vec3(1.65, 1.75, 2.05), clamp(vDoppler * 0.5 + 0.5, 0.0, 1.0) * vHeat);
float a = core * vAlpha * (0.65 + uFlux * 0.55);
gl_FragColor = vec4(col * a, a);
}`})),s=new Q.Points(T,C);x.add(s);let qQ=new rQ({baseRadius:17.8,minRadius:14.2,maxRadius:24.5,baseElevation:0.14,orbitSpeed:0.035});function QQ(O,m,i){if(!F)return;F.resetEmitters();let e=0.58+m*0.52+i*0.35;for(let XQ=0;XQ<4;XQ++){let $Q=O*0.85+XQ*Math.PI*0.5,a=0.25+XQ%2*0.11,ZQ=0.5+Math.cos($Q)*a,IQ=0.5+Math.sin($Q)*a,SQ=-Math.sin($Q),MQ=Math.cos($Q),uQ=XQ%2===0;F.setEmitter(XQ,{x:ZQ,y:IQ,radius:0.022,fx:SQ*2.15*e,fy:MQ*2.15*e,temp:0.32,dyeR:(uQ?0.24:0.05)*e,dyeG:(uQ?0.11:0.14)*e,dyeB:(uQ?0.02:0.24)*e,dyeA:1,active:1})}}return{id:"gargantua-accretion",scaleTier:V0.TIER_1_MACRO,exposure:0.94,cameraConfig:{fov:44,near:0.2,far:480,minDist:14,maxDist:25,baseDist:17.8},bloom:{strength:0.3,radius:0.28,threshold:1.48},getFluidDebugTexture:()=>F?F.scalarTexture:null,getSceneMetrics:()=>({heroType:"gargantua-kerr-black-hole",keplerKnots:k,usesFluidSolver:Boolean(F),usesAtmosphereSky:!0,usesVolumetricStrata:!0,fluidTelemetry:F?F.getTelemetry():null}),warmup(O,m=72,i,e={}){if(!F||!O)return;F.syncBudget(O,{aspect:1,qualityTier:e.qualityTier||"high",isSoftwareGl:Boolean(e.isSoftwareGl)}),F.warmup(O,Math.max(54,m),(XQ)=>{QQ(XQ,0.45,0.14)},0.016666666666666666)},preRender(O,m,{qualityTier:i,isSoftwareGl:e,dt:XQ=0.016666666666666666,time:$Q=0,ballistics:a}){if(!F)return;F.syncBudget(O,{aspect:1,qualityTier:i,isSoftwareGl:e}),QQ(a?.simTime??$Q,a?.energy??0.35,a?.spectralFlux??0.1),F.step(O,XQ,$Q),c.uniforms.uFluidTex.value=F.scalarTexture,Z.uniforms.uFluidTex.value=F.scalarTexture,z.uniforms.uFluidTex.value=F.scalarTexture},update({ballistics:O,camera:m,yaw:i,pitch:e,aspect:XQ,pixelRatio:$Q,stageRig:a=0}){let ZQ=P(XQ,{heroHalfWidth:10.6,heroHalfHeight:5.4,vFovDeg:44,minDist:14.8,maxDist:24.5}),IQ=O.subEnergy??0,SQ=O.spectralFlux??0,MQ=O.energy??0,uQ=O.spectralCentroid??0.45,dQ=a===1?1.22:a===2?1.14:a===3?0.85:1;w.uniforms.uEnergy.value=MQ,w.uniforms.uCentroid.value=uQ;for(let yQ of[c,Z,z])yQ.uniforms.uTime.value=O.simTime,yQ.uniforms.uEnergy.value=MQ,yQ.uniforms.uSub.value=IQ,yQ.uniforms.uFlux.value=SQ,yQ.uniforms.uCentroid.value=uQ,yQ.uniforms.uRigGain.value=dQ;return B.uniforms.uEnergy.value=MQ,B.uniforms.uFlux.value=SQ,B.uniforms.uCentroid.value=uQ,C.uniforms.uTime.value=O.simTime,C.uniforms.uEnergy.value=MQ,C.uniforms.uFlux.value=SQ,C.uniforms.uPixelRatio.value=$Q||1,v.uniforms.uTime.value=O.simTime,v.uniforms.uAudioEnergy.value=0.32+MQ*0.72,v.uniforms.uHighShimmer.value=SQ,qQ.update(m,{time:O.slowTime,yaw:i*0.42,pitch:e*0.25,radiusOverride:ZQ.distance,elevationOverride:0.14+Math.sin(O.slowTime*0.16)*0.04,tremorX:O.tremorX*0.35,tremorY:O.tremorY*0.25}),n.lookAt(m.position),n.rotateZ(0.14),{godRayX:0.46,godRayY:0.5,godRayStrength:(0.04+SQ*0.06+IQ*0.04)*dQ,godRayColor:16758892,godRayDecay:0.92,heatShimmer:0}},dispose(){D.forEach((O)=>O.dispose?.())}}}let W=NQ["cinema-scenes-active-legacy.js"];function j($,V,Y={}){let D=[],K=(yQ)=>{if(yQ)D.push(yQ);return yQ},J=Y.hdrFloatSupported!==!1;if($.background=new Q.Color(263691),$.fog=new Q.FogExp2(330002,0.016),V.envRT?.texture)$.environment=V.envRT.texture;let S=new Q.Vector3(0,0.24,-0.97).normalize(),_=K(LQ({radius:300,sunDir:[S.x,S.y,S.z],sunIntensity:0.45,sunDiscSize:0.018,turbidity:1.8,mieG:0.82,horizonHaze:0.34,horizonColor:662066,zenithTint:132104,alpenglowColor:1980508,alpenglowStrength:0.2,starIntensity:0,nightFloor:0.28}));$.add(_.mesh);let G=new Q.HemisphereLight(5411544,1182986,1);$.add(G);let F=new Q.PointLight(16751674,34,32,1.4);F.position.set(0,4.6,-4.5),$.add(F);let v=new Q.PointLight(2789119,24,28,1.45);v.position.set(-7.5,4.2,-1.5),$.add(v);let M=new Q.PointLight(5028095,24,28,1.45);M.position.set(7.5,4.2,-1.5),$.add(M);let p=K(_Q({yLevel:0,hdrFloatSupported:J,clipBias:0.008})),w=gQ({reflectionTexture:p.texture,textureMatrix:p.textureMatrix,normalMap:V.basalt.normalMap,roughnessMap:V.basalt.roughnessMap,mode:"wet-stone",rippleIntensity:0.08,reflectStrength:0.86,roughnessScale:0.14,distortion:0.005,baseColor:new Q.Color(395278),fogColor:new Q.Color(330002),fogDensity:0.016,accentLightPos:new Q.Vector3(0,4.6,-4.5),accentLightColor:new Q.Color(3841279),secondLightColor:new Q.Color(16751674)});K(w.material);let f=K(new Q.PlaneGeometry(74,74,1,1));f.rotateX(-Math.PI*0.5);let l=new Q.Mesh(f,w.material);$.add(l);let x=K(eQ({type:"street-fog",noise3D:V.noise3D,blueNoise:V.blueNoise,center:[0,4.5,-18.5],size:[46,10,12],density:0.28,steps:18,sunDir:[S.x,S.y,S.z],primaryColor:1458810,secondaryColor:16751674,accentColor:6472959,opacity:0.38,additive:!1}));$.add(x.mesh);let d=K(new Q.MeshStandardMaterial({color:1514276,normalMap:V.basalt.normalMap,normalScale:new Q.Vector2(0.26,0.26),roughness:0.38,metalness:0.84})),g=K(new Q.MeshStandardMaterial({color:14262860,normalMap:V.basalt.normalMap,normalScale:new Q.Vector2(0.18,0.18),roughness:0.22,metalness:0.92})),c=K(new Q.MeshBasicMaterial({color:new Q.Color(2.2,1.52,0.78)})),h=new Q.Group;h.position.set(0,0.02,-6.5),$.add(h);let JQ=new Q.Mesh(K(new Q.TorusGeometry(8.8,0.22,12,64,Math.PI)),d),n=new Q.Mesh(K(new Q.TorusGeometry(8.1,0.16,12,64,Math.PI)),d);n.position.z=0.55,h.add(JQ,n);let X=K(new Q.BoxGeometry(0.45,7.6,0.45)),Z=new Q.InstancedMesh(X,d,6),z=new Q.Matrix4,L=new Q.Quaternion,q=new Q.Vector3,A=new Q.Vector3(1,1,1),B=new Q.Euler;[[-8.6,3.8,0.2],[8.6,3.8,0.2],[-12.4,3.8,3.5],[12.4,3.8,3.5],[-15.8,3.8,6.2],[15.8,3.8,6.2]].forEach((yQ,oQ)=>{L.identity(),q.set(yQ[0],yQ[1],yQ[2]),z.compose(q,L,A),Z.setMatrixAt(oQ,z)}),Z.instanceMatrix.needsUpdate=!0,h.add(Z);let k=9,T=K(new Q.CylinderGeometry(0.36,0.42,0.72,16));T.rotateX(Math.PI*0.5);let y=new Q.InstancedMesh(T,d,k),E=K(new Q.CircleGeometry(0.31,16)),C=new Q.InstancedMesh(E,c,k),s=[];for(let yQ=0;yQ<k;yQ++){let oQ=0.2*Math.PI+yQ/(k-1)*0.6*Math.PI;s.push(oQ);let Z0=Math.cos(oQ)*8.15,bQ=Math.sin(oQ)*8.15;B.set(0.18,-Math.cos(oQ)*0.35,0),L.setFromEuler(B),q.set(Z0,bQ,0.62),z.compose(q,L,A),y.setMatrixAt(yQ,z),q.set(Z0,bQ,1),z.compose(q,L,A),C.setMatrixAt(yQ,z)}y.instanceMatrix.needsUpdate=!0,C.instanceMatrix.needsUpdate=!0,h.add(y,C);let qQ=K(new Q.PlaneGeometry(16.8,5.4)),QQ=K(new Q.ShaderMaterial({uniforms:{uAudioSpectrumTex:{value:V.cloudSpriteA},uSpectrumHead:{value:0},uEnergy:{value:0.35},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform sampler2D uAudioSpectrumTex;
uniform float uSpectrumHead;
uniform float uEnergy;
uniform float uCentroid;
uniform float uRigGain;
varying vec2 vUv;
void main() {
float cols = 24.0;
float cIdx = floor(vUv.x * cols);
float cFrac = fract(vUv.x * cols);
float symDist = abs((cIdx + 0.5) / cols - 0.5) * 2.0;
float binU = clamp(symDist * 0.72 + 0.03, 0.02, 0.95);
float spec = texture2D(uAudioSpectrumTex, vec2(binU, uSpectrumHead)).r;
float hLvl = clamp(0.14 + spec * 0.90 + uEnergy * 0.16 * (1.0 - symDist * 0.5), 0.06, 0.98);
float cellY = fract(vUv.y * 12.0);
float cellMask = step(0.14, cFrac) * step(cFrac, 0.86) * step(0.16, cellY) * step(cellY, 0.84);
float lit = step(vUv.y, hLvl) * cellMask;
float capPeak = smoothstep(0.06, 0.0, abs(vUv.y - hLvl)) * cellMask;
vec3 cobalt = mix(vec3(0.08, 0.34, 0.92), vec3(0.18, 0.62, 1.12), uCentroid);
vec3 tungsten = vec3(1.42, 0.76, 0.22);
vec3 barCol = mix(cobalt, tungsten, smoothstep(0.32, 0.85, vUv.y));
vec3 panelBg = vec3(0.010, 0.014, 0.024) + vec3(0.016, 0.024, 0.042) * cellMask;
vec3 col = mix(panelBg, barCol * (0.78 + uEnergy * 0.38) * uRigGain, lit);
col += vec3(1.65, 1.25, 0.78) * capPeak * 0.52 * uRigGain;
gl_FragColor = vec4(col, 1.0);
}`})),O=new Q.Mesh(qQ,QQ);O.position.set(0,2.85,-2.6),h.add(O);let m=new Q.Group;m.position.set(0,4.15,-1.6),$.add(m);let i=new Q.Mesh(K(new Q.TorusGeometry(2.38,0.18,20,64)),d),e=new Q.Mesh(K(new Q.TorusGeometry(2.14,0.09,16,64)),g);e.position.z=0.24;let XQ=new Q.Mesh(K(new Q.TorusGeometry(1.88,0.065,16,64)),d);XQ.position.z=-0.22,m.add(i,e,XQ);let $Q=K(new Q.CylinderGeometry(1.78,1.78,3.25,40,1,!1,-0.58,1.16)),a=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,side:Q.DoubleSide,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uFlux:{value:0.15},uCentroid:{value:0.45}},vertexShader:`varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vNormal = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uFlux;
uniform float uCentroid;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
vec3 N = normalize(vNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float ndv = abs(dot(N, V));
float fresnel = 0.055 + 0.945 * pow(1.0 - ndv, 3.4);
vec3 arCoat = mix(vec3(0.10, 0.56, 1.08), vec3(0.24, 0.96, 0.88), clamp(uCentroid * 0.6 + sin(vUv.x * 6.28 + uTime * 0.6) * 0.25 + 0.3, 0.0, 1.0));
float horizCaustic = exp(-pow((vUv.y - 0.5) * 11.0, 2.0)) * (0.48 + uEnergy * 0.48 + uFlux * 0.42);
vec3 col = arCoat * (fresnel * 1.05 + horizCaustic * 0.78) + vec3(1.25, 0.88, 0.46) * horizCaustic * 0.34;
float alpha = clamp(fresnel * 0.58 + horizCaustic * 0.34 + 0.06, 0.0, 0.82);
gl_FragColor = vec4(col, alpha);
}`})),ZQ=new Q.Mesh($Q,a);ZQ.position.z=-0.95,ZQ.renderOrder=7,m.add(ZQ);let IQ=K(new Q.PlaneGeometry(30,0.86)),SQ=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uSub:{value:0.25},uFlux:{value:0.15},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uSub;
uniform float uFlux;
uniform float uCentroid;
uniform float uRigGain;
varying vec2 vUv;
void main() {
vec2 p = (vUv - 0.5) * vec2(2.0, 2.0);
float wy = 0.16 + uSub * 0.06;
float lx = 0.48 + uEnergy * 0.28 + uFlux * 0.20;
float yCore = exp(-abs(p.y) / wy);
float yHalo = exp(-abs(p.y) / (wy * 3.2)) * 0.22;
float rS = exp(-pow(abs(p.x) / (lx * 0.80), 1.35));
float gS = exp(-pow(abs(p.x) / (lx * 0.96), 1.35));
float bS = exp(-pow(abs(p.x) / (lx * 1.22), 1.35));
vec3 streakCol = vec3(rS * 0.42, gS * 0.82, bS * 1.58) * (yCore * 1.15 + yHalo);
float rCenter = length(vec2(p.x * 6.5, p.y * 0.95));
float hotCore = exp(-rCenter * rCenter * 5.0) * (0.58 + uSub * 0.38 + uFlux * 0.32);
vec3 coreCol = mix(vec3(1.45, 0.96, 0.46), vec3(1.25, 1.68, 2.05), uCentroid * 0.55) * hotCore;
float edge = smoothstep(1.0, 0.84, abs(p.x)) * smoothstep(1.0, 0.55, abs(p.y));
vec3 col = (streakCol * (0.72 + uEnergy * 0.48 + uFlux * 0.38) + coreCol) * edge * uRigGain;
col = col / (1.0 + col * 0.36);
gl_FragColor = vec4(col, clamp(length(col), 0.0, 1.0));
}`})),MQ=new Q.Mesh(IQ,SQ);MQ.position.set(0,0,0.35),MQ.renderOrder=9,m.add(MQ);let uQ=new Q.Vector3(0,3.85,-3.5),dQ=new Q.Vector2(0.5,0.54);return{id:"anamorphic-rig",scaleTier:V0.TIER_1_MACRO,exposure:0.95,cameraConfig:{fov:44,near:0.2,far:360,minDist:10.4,maxDist:19.5,baseDist:13.4},bloom:{strength:0.32,radius:0.28,threshold:1.4},getSceneMetrics:()=>({heroType:"anamorphic-cinema-optical-stage",fresnelLamps:k,usesPlanarReflection:!0,usesVolumetricStrata:!0,usesAtmosphereSky:!0,usesDiegeticEq:!0}),preRender(yQ,oQ,{qualityTier:Z0,isSoftwareGl:bQ}){p.render(yQ,$,oQ,l,{qualityTier:Z0,isSoftwareGl:bQ})},update({ballistics:yQ,camera:oQ,yaw:Z0,pitch:bQ,aspect:X0,audioTextures:iQ,stageRig:xQ=0}){let YQ=P(X0,{heroHalfWidth:8.6,heroHalfHeight:4.8,vFovDeg:44,minDist:10.6,maxDist:18.8}),KQ=yQ.subEnergy??0,fQ=yQ.spectralFlux??0,lQ=yQ.energy??0,sQ=yQ.spectralCentroid??0.45,$0=xQ===1?1.24:xQ===2?1.15:xQ===3?0.85:1;if(iQ?.spectrumTex)QQ.uniforms.uAudioSpectrumTex.value=iQ.spectrumTex,QQ.uniforms.uSpectrumHead.value=iQ.spectrumHead??0;QQ.uniforms.uEnergy.value=lQ,QQ.uniforms.uCentroid.value=sQ,QQ.uniforms.uRigGain.value=$0,a.uniforms.uTime.value=yQ.simTime,a.uniforms.uEnergy.value=lQ,a.uniforms.uFlux.value=fQ,a.uniforms.uCentroid.value=sQ,SQ.uniforms.uTime.value=yQ.simTime,SQ.uniforms.uEnergy.value=lQ,SQ.uniforms.uSub.value=KQ,SQ.uniforms.uFlux.value=fQ,SQ.uniforms.uCentroid.value=sQ,SQ.uniforms.uRigGain.value=$0,c.color.setRGB((2+KQ*0.85+fQ*0.55)*$0,(1.38+KQ*0.55+fQ*0.42)*$0,(0.72+sQ*0.55)*$0),F.intensity=(30+KQ*16+fQ*12)*$0,v.intensity=(22+lQ*14)*$0,M.intensity=(22+lQ*14)*$0,e.rotation.z=Math.sin(yQ.slowTime*0.45)*0.35,m.rotation.y=Math.sin(yQ.slowTime*0.24)*0.09,w.uniforms.uTime.value=yQ.simTime,w.uniforms.uAudioEnergy.value=0.4+lQ*0.75,x.uniforms.uTime.value=yQ.simTime,x.uniforms.uAudioEnergy.value=0.34+lQ*0.7,x.uniforms.uHighShimmer.value=fQ;let aQ=Math.sin(yQ.slowTime*0.18)*0.16+Z0*0.36,OQ=Math.cos(yQ.slowTime*0.14)*0.03+bQ*0.18,jQ=YQ.distance;oQ.position.set(Math.sin(aQ)*jQ*0.72+yQ.tremorX*0.3,3.45+OQ*1.4+Math.sin(yQ.slowTime*0.28)*0.12+yQ.tremorY*0.25,jQ-1.4),uQ.set(Math.sin(aQ)*0.6,3.85,-3.5),oQ.lookAt(uQ),oQ.updateMatrixWorld(),_.projectGodRayOrigin(oQ,dQ);let mQ=Number.isFinite(dQ.visibility)?dQ.visibility:1;return{godRayX:Number.isFinite(dQ.x)?dQ.x:0.5,godRayY:Number.isFinite(dQ.y)?dQ.y:0.56,godRayStrength:(0.16+fQ*0.2+KQ*0.1)*$0*mQ,godRayColor:6600959,godRayDecay:0.95,heatShimmer:0}},dispose(){D.forEach((yQ)=>yQ.dispose?.())}}}function U($,V,Y={}){let D=[],K=(OQ)=>{if(OQ)D.push(OQ);return OQ},J=pQ(314159),S=Y.hdrFloatSupported!==!1;if($.background=new Q.Color(263952),$.fog=new Q.FogExp2(330262,0.017),V.envRT?.texture)$.environment=V.envRT.texture;let _=K(LQ({radius:320,sunDir:[0,0.3,-0.95],sunIntensity:0.18,sunDiscSize:0.01,turbidity:1.2,mieG:0.76,horizonHaze:0.24,horizonColor:662580,zenithTint:132364,alpenglowColor:1457242,alpenglowStrength:0.16,starIntensity:0.35,nightFloor:0.3}));$.add(_.mesh);let G=new Q.HemisphereLight(5683432,922656,1.05);$.add(G);let F=new Q.PointLight(3201279,30,26,1.45);F.position.set(0,4.15,0),$.add(F);let v=new Q.PointLight(16753724,18,24,1.5);v.position.set(-6.5,4.2,2),$.add(v);let M=new Q.PointLight(16751672,16,24,1.5);M.position.set(6.5,4.2,-2),$.add(M);let p=K(_Q({yLevel:0,hdrFloatSupported:S,clipBias:0.008})),w=gQ({reflectionTexture:p.texture,textureMatrix:p.textureMatrix,normalMap:V.basalt.normalMap,roughnessMap:V.basalt.roughnessMap,mode:"wet-stone",rippleIntensity:0.05,reflectStrength:0.84,roughnessScale:0.15,distortion:0.004,baseColor:new Q.Color(461846),fogColor:new Q.Color(330262),fogDensity:0.017,accentLightPos:new Q.Vector3(0,4.15,0),accentLightColor:new Q.Color(2675967),secondLightColor:new Q.Color(16751672)});K(w.material);let f=K(new Q.PlaneGeometry(60,60,1,1));f.rotateX(-Math.PI*0.5);let l=new Q.Mesh(f,w.material);$.add(l);let x=K(eQ({type:"street-fog",noise3D:V.noise3D,blueNoise:V.blueNoise,center:[0,3.8,-14],size:[34,8,10],density:0.24,steps:18,sunDir:[0,0.3,-0.95],primaryColor:1068142,secondaryColor:3725567,accentColor:16753730,opacity:0.32,additive:!1}));$.add(x.mesh);let d=4.15,g=new Q.Group;g.position.set(-0.4,d,-0.4),$.add(g);let c=K(new Q.MeshStandardMaterial({color:2503234,normalMap:V.basalt.normalMap,normalScale:new Q.Vector2(0.24,0.24),roughness:0.28,metalness:0.88})),h=K(new Q.MeshStandardMaterial({color:13658932,normalMap:V.basalt.normalMap,normalScale:new Q.Vector2(0.36,0.36),roughness:0.24,metalness:0.92})),JQ=K(new Q.MeshStandardMaterial({color:15119958,roughness:0.22,metalness:0.94})),n=K(new Q.TorusGeometry(4.45,0.26,18,64));n.rotateX(Math.PI*0.5);let X=new Q.Mesh(n,h);X.position.y=2.45;let Z=new Q.Mesh(n,h);Z.position.y=-2.45,g.add(X,Z);let z=new Q.Mesh(K(new Q.TorusGeometry(5.15,0.22,12,8)),c);z.rotation.x=Math.PI*0.5,z.position.y=-3.15,g.add(z);let L=K(new Q.CylinderGeometry(0.14,0.16,5.4,10)),q=new Q.InstancedMesh(L,c,6),A=K(new Q.CylinderGeometry(0.24,0.3,1.05,16)),B=new Q.InstancedMesh(A,JQ,6),R=new Q.Matrix4,k=new Q.Quaternion,T=new Q.Vector3,y=new Q.Vector3(1,1,1),E=new Q.Euler;for(let OQ=0;OQ<6;OQ++){let jQ=OQ/6*Math.PI*2;k.identity(),T.set(Math.cos(jQ)*4.85,-0.45,Math.sin(jQ)*4.85),R.compose(T,k,y),q.setMatrixAt(OQ,R)}q.instanceMatrix.needsUpdate=!0,[{pos:[5.2,0,0],rot:[0,0,Math.PI*0.5]},{pos:[-5.2,0,0],rot:[0,0,-Math.PI*0.5]},{pos:[0,3.35,0],rot:[0,0,0]},{pos:[0,-3.35,0],rot:[0,0,Math.PI]},{pos:[3.68,0,-3.68],rot:[0,Math.PI*0.25,Math.PI*0.5]},{pos:[-3.68,0,-3.68],rot:[0,-Math.PI*0.25,-Math.PI*0.5]}].forEach((OQ,jQ)=>{E.set(OQ.rot[0],OQ.rot[1],OQ.rot[2]),k.setFromEuler(E),T.set(OQ.pos[0],OQ.pos[1],OQ.pos[2]),R.compose(T,k,y),B.setMatrixAt(jQ,R)}),B.instanceMatrix.needsUpdate=!0,g.add(q,B);let s=K(new Q.CylinderGeometry(0.065,0.065,10.2,10,1,!0)),qQ=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,uniforms:{uTime:{value:0},uSub:{value:0.25},uFlux:{value:0.15}},vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uSub;
uniform float uFlux;
varying vec2 vUv;
void main() {
float nodes = 0.55 + 0.45 * pow(sin(vUv.y * 37.699 + uTime * 1.4), 2.0);
float edge = sin(vUv.y * 3.14159265);
vec3 col = vec3(1.65, 0.92, 0.34) * nodes * edge * (0.48 + uSub * 0.55 + uFlux * 0.40);
gl_FragColor = vec4(col, clamp(nodes * edge * 0.72, 0.0, 0.9));
}`})),QQ=new Q.InstancedMesh(s,qQ,3);[[0,0,Math.PI*0.5],[0,0,0],[Math.PI*0.5,0,0]].forEach((OQ,jQ)=>{E.set(OQ[0],OQ[1],OQ[2]),k.setFromEuler(E),T.set(0,0,0),y.set(1,jQ===1?0.66:1,1),R.compose(T,k,y),QQ.setMatrixAt(jQ,R)}),QQ.instanceMatrix.needsUpdate=!0,g.add(QQ);let O=12,m=12,i=6,e=O*m*i,XQ=K(new Q.IcosahedronGeometry(0.066,2)),$Q=new Float32Array(e*4),a=[],ZQ=0;for(let OQ=0;OQ<i;OQ++)for(let jQ=0;jQ<m;jQ++)for(let mQ=0;mQ<O;mQ++){let GQ=(mQ-(O-1)*0.5)*0.62,r=(OQ-(i-1)*0.5)*0.62,BQ=(jQ-(m-1)*0.5)*0.62,AQ=Math.min(1,Math.hypot(GQ,r*1.35,BQ)/4.4);$Q[ZQ*4]=GQ,$Q[ZQ*4+1]=r,$Q[ZQ*4+2]=BQ,$Q[ZQ*4+3]=AQ,a.push({gx:GQ,gy:r,gz:BQ,rN:AQ}),ZQ++}XQ.setAttribute("aAtomGrid",new Q.InstancedBufferAttribute($Q,4));let IQ=K(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uEnergy:{value:0.35},uSub:{value:0.25},uFlux:{value:0.15},uCentroid:{value:0.45},uRigGain:{value:1},uAudioSpectrumTex:{value:V.cloudSpriteA},uSpectrumHead:{value:0}},vertexShader:`attribute vec4 aAtomGrid;
uniform float uTime;
uniform float uEnergy;
uniform float uSub;
uniform float uFlux;
uniform sampler2D uAudioSpectrumTex;
uniform float uSpectrumHead;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vCoherence;
varying float vSpec;
void main() {
vec3 base = aAtomGrid.xyz;
float rN = aAtomGrid.w;
float binU = clamp(rN * 0.72 + 0.03, 0.02, 0.96);
float spec = texture2D(uAudioSpectrumTex, vec2(binU, uSpectrumHead)).r;
vSpec = spec;
float wave = sin(length(base.xz) * 2.1 - uTime * 2.2 + base.y * 0.8);
float dispY = wave * (0.10 + uEnergy * 0.16 + spec * 0.24) * (1.0 - rN * 0.35);
float pulseScale = (0.62 + (1.0 - rN) * 0.38 + spec * 0.42 + uSub * 0.24);
vCoherence = clamp(1.0 - rN * 0.76 + spec * 0.38 + uFlux * 0.18, 0.0, 1.15);
vec3 pLocal = position * pulseScale + vec3(0.0, dispY, 0.0);
vec4 wp = modelMatrix * instanceMatrix * vec4(pLocal, 1.0);
vWorldPos = wp.xyz;
vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uCentroid;
uniform float uRigGain;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vCoherence;
varying float vSpec;
void main() {
vec3 N = normalize(vNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float ndv = max(0.05, dot(N, V));
float fresnel = pow(1.0 - ndv, 2.2);
vec3 iceCyan = mix(vec3(0.08, 0.56, 1.24), vec3(0.24, 0.92, 1.38), uCentroid);
vec3 rubidiumGold = vec3(1.55, 0.94, 0.30);
vec3 col = mix(iceCyan, rubidiumGold, smoothstep(0.38, 0.92, vSpec) * 0.78);
col = col * (0.38 + 0.68 * vCoherence) + vec3(0.78, 1.18, 1.48) * fresnel * 0.55;
gl_FragColor = vec4(col * uRigGain, 1.0);
}`})),SQ=new Q.InstancedMesh(XQ,IQ,e);for(let OQ=0;OQ<e;OQ++){let jQ=a[OQ];T.set(jQ.gx,jQ.gy,jQ.gz),k.identity(),y.set(1,1,1),R.compose(T,k,y),SQ.setMatrixAt(OQ,R)}SQ.instanceMatrix.needsUpdate=!0,g.add(SQ);let MQ=K(new Q.PlaneGeometry(7.8,7.8,112,112));MQ.rotateX(-Math.PI*0.5);let uQ=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,extensions:{derivatives:!0},uniforms:{uTime:{value:0},uEnergy:{value:0.35},uSub:{value:0.25},uFlux:{value:0.15},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`uniform float uTime;
uniform float uEnergy;
uniform float uSub;
varying vec2 vPosXZ;
varying float vPsi;
void main() {
vec3 p = position;
float r2 = dot(p.xz, p.xz);
float peak = exp(-r2 * 0.26) * (1.25 + uSub * 1.15);
float ripple = cos(sqrt(r2) * 3.8 - uTime * 2.6) * exp(-r2 * 0.14) * (0.22 + uEnergy * 0.34);
p.y += peak + ripple;
vPosXZ = p.xz;
vPsi = peak + ripple;
gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uFlux;
uniform float uCentroid;
uniform float uRigGain;
varying vec2 vPosXZ;
varying float vPsi;
void main() {
float r = length(vPosXZ);
float mask = smoothstep(3.85, 1.85, r);
vec2 g = abs(fract(vPosXZ * 1.6129 - 0.5) - 0.5) / max(vec2(0.0005), fwidth(vPosXZ * 1.6129));
float gridLine = 1.0 - min(min(g.x, g.y), 1.0);
vec3 cyan = mix(vec3(0.12, 0.78, 1.45), vec3(0.48, 1.25, 1.55), uCentroid);
vec3 goldPeak = vec3(1.55, 1.12, 0.52);
vec3 col = mix(cyan, goldPeak, smoothstep(0.95, 1.95, vPsi));
float intensity = (0.16 + gridLine * 0.68 + smoothstep(0.35, 1.85, vPsi) * 0.65) * mask * (0.85 + uFlux * 0.35) * uRigGain;
gl_FragColor = vec4(col * intensity, clamp(intensity, 0.0, 0.92));
}`})),dQ=new Q.Mesh(MQ,uQ);dQ.position.y=-1.65,g.add(dQ);let yQ=20000,oQ=K(new Q.BufferGeometry),Z0=new Float32Array(yQ*3),bQ=new Float32Array(yQ*3);for(let OQ=0;OQ<yQ;OQ++){let jQ=Math.max(0.00001,J()),mQ=J(),GQ=Math.sqrt(-2*Math.log(jQ))*Math.cos(2*Math.PI*mQ),r=Math.min(4.2,Math.abs(GQ)*1.15),BQ=J()*Math.PI*2,AQ=Math.acos(J()*2-1);Z0[OQ*3]=Math.sin(AQ)*Math.cos(BQ)*r,Z0[OQ*3+1]=Math.cos(AQ)*r*0.58,Z0[OQ*3+2]=Math.sin(AQ)*Math.sin(BQ)*r,bQ[OQ*3]=J()*Math.PI*2,bQ[OQ*3+1]=0.45+J()*0.85,bQ[OQ*3+2]=r/4.2}oQ.setAttribute("position",new Q.BufferAttribute(Z0,3)),oQ.setAttribute("aSeed",new Q.BufferAttribute(bQ,3));let X0=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uFlux:{value:0.15},uPixelRatio:{value:1}},vertexShader:`attribute vec3 aSeed;
uniform float uTime;
uniform float uEnergy;
uniform float uPixelRatio;
varying float vRadial;
void main() {
vec3 p = position;
float breathe = 1.0 + sin(uTime * 1.4 + aSeed.x) * (0.04 + uEnergy * 0.08);
p *= breathe;
vRadial = aSeed.z;
vec4 mv = modelViewMatrix * vec4(p, 1.0);
gl_Position = projectionMatrix * mv;
gl_PointSize = clamp((1.1 + aSeed.y * 1.4) * uPixelRatio * (12.0 / max(3.0, -mv.z)), 1.0, 4.5);
}`,fragmentShader:`precision highp float;
uniform float uFlux;
varying float vRadial;
void main() {
float d = length(gl_PointCoord - 0.5) * 2.0;
if (d > 1.0) discard;
float core = exp(-d * d * 4.5);
vec3 col = mix(vec3(0.28, 1.15, 1.55), vec3(1.25, 0.84, 0.32), smoothstep(0.45, 0.95, vRadial));
float a = core * (0.07 + (1.0 - vRadial) * 0.12 + uFlux * 0.09);
gl_FragColor = vec4(col * a, a);
}`})),iQ=new Q.Points(oQ,X0);iQ.layers.set(DQ),g.add(iQ);let xQ=Y.renderer?K(new wQ(Y.renderer,{phosphor:"P31",traceMode:zQ.DUAL_TRACE,fboSize:512,segments:256,gain:1.15})):null,YQ=K(new Q.MeshStandardMaterial({color:1581616,roughness:0.6,metalness:0.32})),KQ=new Q.Group;KQ.position.set(3.95,0.92,1.85),KQ.rotation.y=-0.44,$.add(KQ);let fQ=new Q.Mesh(K(new Q.BoxGeometry(2.55,1.66,1.24)),YQ),lQ=new Q.Mesh(K(new Q.BoxGeometry(2.24,1.34,0.14)),JQ);lQ.position.set(0,0.04,0.6);let sQ=K(new Q.MeshBasicMaterial({map:xQ?xQ.texture:V.cloudSpriteA,color:new Q.Color(1.22,1.32,1.25)})),$0=new Q.Mesh(K(new Q.PlaneGeometry(2.04,1.14)),sQ);$0.position.set(0,0.04,0.68),KQ.add(fQ,lQ,$0);let aQ=new Q.Vector3(0.45,3.6,-0.3);return{id:"bose-einstein",scaleTier:V0.TIER_1_MACRO,exposure:0.96,cameraConfig:{fov:44,near:0.2,far:360,minDist:12.6,maxDist:21,baseDist:14.6},bloom:{strength:0.3,radius:0.26,threshold:1.38},getBeamTexture:()=>xQ?xQ.texture:null,getSceneMetrics:()=>({heroType:"bose-einstein-optical-lattice",latticeAtoms:e,quantumParticles:yQ,usesPlanarReflection:!0,usesCrtBeamEngine:Boolean(xQ),usesVolumetricStrata:!0,usesAtmosphereSky:!0,usesDiegeticEq:!0,beamTelemetry:xQ?xQ.getTelemetry():null}),warmup(OQ,jQ=42,mQ,GQ={}){if(!xQ||!OQ||!GQ.audioTextures?.scopeWaveTex)return;xQ.warmup(OQ,Math.min(48,Math.max(24,jQ)),{scopeWaveTex:GQ.audioTextures.scopeWaveTex,uploadAudioStep:GQ.uploadAudioStep,audioData:mQ,decayMul:1})},preRender(OQ,jQ,{qualityTier:mQ,isSoftwareGl:GQ,dt:r=0.016666666666666666,time:BQ=0,audioTextures:AQ,ballistics:VQ,phosphorDecayMul:kQ=1}){if(xQ&&AQ?.scopeWaveTex)xQ.step(OQ,{scopeWaveTex:AQ.scopeWaveTex,dt:r,time:BQ,energy:VQ?.energy??0.45,flux:VQ?.spectralFlux??0.12,idleBlend:VQ?.idleBlend??0,decayMul:kQ,sweepPhase:BQ}),sQ.map=xQ.texture;p.render(OQ,$,jQ,l,{qualityTier:mQ,isSoftwareGl:GQ})},update({ballistics:OQ,camera:jQ,yaw:mQ,pitch:GQ,aspect:r,pixelRatio:BQ,audioTextures:AQ,stageRig:VQ=0}){let kQ=P(r,{heroHalfWidth:8.2,heroHalfHeight:5.35,vFovDeg:44,minDist:12.6,maxDist:20.6}),hQ=OQ.subEnergy??0,N=OQ.spectralFlux??0,t=OQ.energy??0,HQ=OQ.spectralCentroid??0.45,tQ=VQ===1?1.24:VQ===2?1.15:VQ===3?0.85:1;if(AQ?.spectrumTex)IQ.uniforms.uAudioSpectrumTex.value=AQ.spectrumTex,IQ.uniforms.uSpectrumHead.value=AQ.spectrumHead??0;IQ.uniforms.uTime.value=OQ.simTime,IQ.uniforms.uEnergy.value=t,IQ.uniforms.uSub.value=hQ,IQ.uniforms.uFlux.value=N,IQ.uniforms.uCentroid.value=HQ,IQ.uniforms.uRigGain.value=tQ,uQ.uniforms.uTime.value=OQ.simTime,uQ.uniforms.uEnergy.value=t,uQ.uniforms.uSub.value=hQ,uQ.uniforms.uFlux.value=N,uQ.uniforms.uCentroid.value=HQ,uQ.uniforms.uRigGain.value=tQ,qQ.uniforms.uTime.value=OQ.simTime,qQ.uniforms.uSub.value=hQ,qQ.uniforms.uFlux.value=N,X0.uniforms.uTime.value=OQ.simTime,X0.uniforms.uEnergy.value=t,X0.uniforms.uFlux.value=N,X0.uniforms.uPixelRatio.value=BQ||1,SQ.rotation.y=OQ.slowTime*0.18,iQ.rotation.y=OQ.slowTime*0.14,F.intensity=(26+hQ*18+N*10)*tQ,w.uniforms.uTime.value=OQ.simTime,w.uniforms.uAudioEnergy.value=0.36+t*0.72,x.uniforms.uTime.value=OQ.simTime,x.uniforms.uAudioEnergy.value=0.32+t*0.65,x.uniforms.uHighShimmer.value=N;let nQ=Math.sin(OQ.slowTime*0.18)*0.18+mQ*0.42,WQ=0.18+Math.cos(OQ.slowTime*0.15)*0.03+GQ*0.18,RQ=kQ.distance;return jQ.position.set(0.65+Math.sin(nQ)*Math.cos(WQ)*RQ+OQ.tremorX*0.25,3.25+Math.sin(WQ)*RQ*0.65+OQ.tremorY*0.2,Math.cos(nQ)*Math.cos(WQ)*RQ),aQ.set(0.35,3.55,-0.35),jQ.lookAt(aQ),{godRayX:0.47,godRayY:0.56,godRayStrength:(0.06+N*0.08+hQ*0.04)*tQ,godRayColor:4776191,godRayDecay:0.93,heatShimmer:0}},dispose(){D.forEach((OQ)=>OQ.dispose?.())}}}return Object.assign({},{buildFerrofluidCrownScene:W.buildFerrofluidCrownScene,buildTeslaPlasmaScene:W.buildTeslaPlasmaScene},{computeRelativisticDopplerFactor:o,computeRosensweigHeight:u,computeTeslaArcPoint:H,computeAnamorphicStreakProfile:UQ,computeOpticalLatticePotential:PQ,computeBatch4CameraFraming:P,buildGargantuaAccretionScene:I,buildAnamorphicRigScene:j,buildBoseEinsteinScene:U})}();if(!NQ["cinema-scenes-batch5.js"])NQ["cinema-scenes-batch5.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{createAtmosphereSky:cQ}=NQ["atmosphere-sky.js"],{createPlanarReflection:LQ,createWetSurfaceMaterial:_Q,REFLECTION_EXCLUDE_LAYER:gQ}=NQ["planar-reflection.js"],{createVolumetricStrataLayer:DQ}=NQ["volumetric-strata.js"],{CrtBeamEngine:eQ,TRACE_MODES:Y0}=NQ["crt-beam-engine.js"];function rQ(I){let W=I>>>0;return function j(){W|=0,W=W+1831565813|0;let U=Math.imul(W^W>>>15,1|W);return U=U+Math.imul(U^U>>>7,61|U)^U,((U^U>>>14)>>>0)/4294967296}}function wQ(I=0.5,W=0,j=12,U=0.5){let $=Math.max(0,Math.min(1.15,Number(I)||0)),V=Math.max(4,Math.round(Number(j)||12)),Y=Math.max(0,Math.min(2,Number(U)||0)),D=Math.PI*2/V,S=Math.abs((W%D+D)%D-D*0.5)*Math.max(0.18,$)<0.022&&$>0.14,_=Math.abs($-0.18)<0.026||Math.abs($-0.54)<0.028||Math.abs($-0.88)<0.032||$>0.985,G=S||_?1:0,F=0.45+0.55*$+(G>0.5?6:0),v=Math.floor((W%(Math.PI*2)+Math.PI*2)%(Math.PI*2)/D)%4,p=[[0.18,1.85,1.55],[1.75,0.92,0.14],[0.12,0.56,2.05],[1.6,0.24,0.88]][v],w=(1-G)*(0.72+Y*0.78),f=Math.exp(-p[0]*F)*w,l=Math.exp(-p[1]*F)*w,x=Math.exp(-p[2]*F)*w;return{transmittance:Math.max(0,Math.min(2.5,0.2126*f+0.7152*l+0.0722*x)),stoneMask:G,color:{r:f,g:l,b:x}}}function zQ(I=0,W=0.5,j=0,U=0.5){let $=Number(I)||0,V=Number(W)||0,Y=Number(j)||0,D=Math.max(0,Math.min(2,Number(U)||0)),K=Math.sin(V)*Math.sin(V)*Math.cos(V)*Math.cos(3*$-Y*1.15),J=(63*Math.pow(Math.cos(V),5)-70*Math.pow(Math.cos(V),3)+15*Math.cos(V))*0.08*Math.sin(Y*0.85),S=Math.cos(V*6-Y*1.8)*Math.sin($*4+Y*0.65)*0.28,_=(0.22+D*0.42)*(K*0.85+J*0.55+S),G=($*3+V*5-Y*1.4)%(Math.PI*2),F=Math.abs(Math.cos(V)),v=0.08+0.92*Math.pow(Math.max(0,1-F),3.2);return{amplitude:_,phase:G,fresnelGain:v}}function pQ(I=0,W=0.86,j=0.045){let U=Math.max(0,Number(I)||0),$=Math.max(0.1,Math.min(0.99,Number(W)||0.86)),V=Math.max(0,Math.min(0.4,Number(j)||0.045)),Y=Math.pow($,U),D=Y*Math.exp(-V*1.45*U),K=Y*Math.exp(-V*0.72*U),J=Y*Math.exp(-V*0.55*U);return{luminance:0.2126*D+0.7152*K+0.0722*J,rGain:D,gGain:K,bGain:J}}function o(I=0.5,W=0,j=0,U=0.5,$=0.2){let V=Math.max(0,Math.min(1,Number(I)||0)),Y=Number(W)||0,D=Number(j)||0,K=Math.max(0,Math.min(2,Number(U)||0)),J=Math.max(0,Math.min(2,Number($)||0)),S=V*5.8-D*1.45,_=Math.cos(S)*Math.exp(-V*0.45),G=Math.sin(Y*3-V*3.2-D*0.95)*(0.35+V*0.55),F=(1-V*V)*(0.28+K*0.58),v=(0.45+K*0.62)*_+(0.26+J*0.34)*G+F,M=-Math.sin(S)*1.45-Math.cos(Y*3-V*3.2-D*0.95)*0.95,p=Math.max(0.18,Math.min(2.4,0.55+K*0.92+Math.max(0,_)*0.38+J*0.25));return{yOffset:v,velocityHint:M,filamentGlow:p}}function u(I=0.5,W=0,j=0,U=0.5){let $=Math.max(0,Math.min(1,Number(I)||0)),V=Number(W)||0,Y=Number(j)||0,D=Math.max(0,Math.min(2,Number(U)||0)),K=(G,F,v)=>{let M=Math.max(0,Math.min(1,(v-G)/Math.max(0.00001,F-G)));return M*M*(3-2*M)},J=K(0,0.085,$)*K(0,0.085,1-$),S=1+(0.04+D*0.09)*Math.sin($*14-Y*5.2+V*1.7);return{radiance:J*(0.62+D*0.95)*S,cathodeMask:J,ionizationRipple:S}}function H(I=1.7777777777777777,{heroHalfWidth:W=6.8,heroHalfHeight:j=4.2,vFovDeg:U=46,minDist:$=9,maxDist:V=26}={}){let Y=Math.max(0.75,Math.min(4.2,Number(I)||1.7777777777777777)),D=U*0.5*Math.PI/180,K=Math.tan(D),J=K*Y,S=j/Math.max(0.15,K),_=W/Math.max(0.15,J),G=Math.max($,Math.min(V,Math.max(S,_)));return{aspect:Y,distance:G,tanV:K,tanH:J}}function UQ(I,W,j={}){let U=[],$=(WQ)=>{if(WQ)U.push(WQ);return WQ},V=j.hdrFloatSupported!==!1,Y=rQ(50101);if(I.background=new Q.Color(395279),I.fog=new Q.FogExp2(461330,0.018),W.envRT?.texture)I.environment=W.envRT.texture;let D=$(cQ({preset:"alpenglow",sunElevationDeg:11.5,sunAzimuthDeg:180,turbidity:3.4,rayleigh:1.5,mieCoefficient:0.0085,exposure:0.55}));I.add(D.mesh);let K=new Q.HemisphereLight(5930168,1709072,0.85);I.add(K);let J=new Q.DirectionalLight(16757844,2.35);J.position.set(0,9,-14),I.add(J);let S=new Q.PointLight(16751672,36,26,1.45);S.position.set(0,6.2,-5.2),I.add(S);let _=new Q.PointLight(3831551,18,20,1.5);_.position.set(-5.5,4.4,-2.5),I.add(_);let G=new Q.PointLight(14697050,18,20,1.5);G.position.set(5.5,4.4,-2.5),I.add(G);let F=$(LQ({yLevel:0,hdrFloatSupported:V,clipBias:0.01})),v=_Q({reflectionTexture:F.texture,textureMatrix:F.textureMatrix,normalMap:W.basalt.normalMap,roughnessMap:W.basalt.roughnessMap,mode:"wet-stone",rippleIntensity:0.05,reflectStrength:0.78,roughnessScale:0.24,distortion:0.004,baseColor:new Q.Color(790036),fogColor:new Q.Color(461330),fogDensity:0.018,accentLightPos:new Q.Vector3(0,6.2,-7.2),accentLightColor:new Q.Color(16755268),secondLightColor:new Q.Color(3305215)});$(v.material);let M=$(new Q.PlaneGeometry(66,66,1,1));M.rotateX(-Math.PI*0.5);let p=new Q.Mesh(M,v.material);I.add(p);let w=$(DQ({type:"street-fog",noise3D:W.noise3D,blueNoise:W.blueNoise,center:[0,5.2,-16.5],size:[30,14,10],density:0.2,steps:18,colorA:new Q.Color(2902658),colorB:new Q.Color(16753736)}));I.add(w.mesh);let f=$(new Q.MeshStandardMaterial({color:2499884,roughness:0.86,metalness:0.04,normalMap:W.basalt.normalMap,normalScale:new Q.Vector2(0.24,0.24),roughnessMap:W.basalt.roughnessMap})),l=$(new Q.MeshStandardMaterial({color:1250330,roughness:0.74,metalness:0.14,normalMap:W.basalt.normalMap,normalScale:new Q.Vector2(0.22,0.22)})),x=$(new Q.MeshStandardMaterial({color:13146698,roughness:0.28,metalness:0.88})),d=$(new Q.MeshStandardMaterial({color:1579552,roughness:0.48,metalness:0.78})),g=$(new Q.MeshStandardMaterial({color:14208440,roughness:0.65,metalness:0.02,emissive:new Q.Color(3809288),emissiveIntensity:0.35})),c=5.65,h=-7.6,JQ=4.25,n=new Q.Shape;n.moveTo(-17,0),n.lineTo(17,0),n.lineTo(17,13.5),n.lineTo(-17,13.5),n.closePath();let X=new Q.Path;X.absarc(0,c,JQ+0.12,0,Math.PI*2,!0),n.holes.push(X);let Z=$(new Q.ExtrudeGeometry(n,{depth:1.15,bevelEnabled:!0,bevelThickness:0.1,bevelSize:0.08,bevelSegments:2,curveSegments:64})),z=Z.attributes.position,L=Z.attributes.uv;for(let WQ=0;WQ<z.count;WQ++)L.setXY(WQ,z.getX(WQ)*0.14,z.getY(WQ)*0.14);L.needsUpdate=!0;let q=new Q.Mesh(Z,f);q.position.set(0,0,h-0.55),I.add(q);let A=new Q.Group;A.position.set(0,c,h+0.18),I.add(A);let B=new Q.Mesh($(new Q.TorusGeometry(JQ+0.14,0.26,16,64)),f),R=new Q.Mesh($(new Q.TorusGeometry(JQ-0.08,0.065,12,64)),x);R.position.z=0.2;let k=new Q.Mesh($(new Q.TorusGeometry(JQ*0.56,0.11,12,48)),l);k.position.z=0.12;let T=new Q.Mesh($(new Q.TorusGeometry(JQ*0.21,0.11,12,36)),l);T.position.z=0.14,A.add(B,R,k,T);let y=12,E=$(new Q.BoxGeometry(0.11,JQ*1.96,0.24)),C=new Q.InstancedMesh(E,l,y/2),s=$(new Q.TorusGeometry(0.46,0.068,10,24)),qQ=new Q.InstancedMesh(s,l,y),QQ=$(new Q.OctahedronGeometry(0.16,0)),O=new Q.InstancedMesh(QQ,x,y),m=new Q.Matrix4,i=new Q.Quaternion,e=new Q.Vector3,XQ=new Q.Vector3(1,1,1),$Q=new Q.Euler;for(let WQ=0;WQ<y/2;WQ++){let RQ=WQ/(y/2)*Math.PI;$Q.set(0,0,RQ),i.setFromEuler($Q),e.set(0,0,0.12),m.compose(e,i,XQ),C.setMatrixAt(WQ,m)}for(let WQ=0;WQ<y;WQ++){let RQ=(WQ+0.5)/y*Math.PI*2,J0=JQ*0.77;i.identity(),e.set(Math.cos(RQ)*J0,Math.sin(RQ)*J0,0.12),m.compose(e,i,XQ),qQ.setMatrixAt(WQ,m);let TQ=JQ*0.56;e.set(Math.cos(RQ)*TQ,Math.sin(RQ)*TQ,0.19),m.compose(e,i,XQ),O.setMatrixAt(WQ,m)}C.instanceMatrix.needsUpdate=!0,qQ.instanceMatrix.needsUpdate=!0,O.instanceMatrix.needsUpdate=!0,A.add(C,qQ,O);let a=$(new Q.ShaderMaterial({side:Q.FrontSide,uniforms:{uTime:{value:0},uEnergy:{value:0.5},uSub:{value:0.35},uFlux:{value:0.2},uCentroid:{value:0.45},uRigGain:{value:1},uAudioSpectrumTex:{value:W.noiseLut},uSpectrumHead:{value:0}},vertexShader:`varying vec2 vUv;
varying vec3 vLocal;
void main() {
vUv = uv;
vLocal = position;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uSub;
uniform float uFlux;
uniform float uCentroid;
uniform float uRigGain;
uniform sampler2D uAudioSpectrumTex;
uniform float uSpectrumHead;
varying vec2 vUv;
varying vec3 vLocal;
float hash21(vec2 p) {
p = fract(p * vec2(234.34, 435.345));
p += dot(p, p + 34.23);
return fract(p.x * p.y);
}
void main() {
vec2 p = vUv * 2.0 - 1.0;
float r = length(p);
if (r > 1.0) discard;
float ang = atan(p.y, p.x);
float normAng = fract((ang + 3.14159265) / 6.2831853);
float petals = 12.0;
float sectorId = floor(normAng * petals);
float secU = fract(normAng * petals);
float secDist = abs(secU - 0.5) * 2.0;
float bandPos = fract(sectorId / petals * 0.78 + 0.06);
float spec = texture2D(uAudioSpectrumTex, vec2(bandPos, fract(uSpectrumHead))).r;
float liveE = clamp(spec * 0.95 + uEnergy * 0.35, 0.12, 1.45);
float lancetArch = smoothstep(0.03, 0.09, abs(r - (0.36 + 0.16 * (1.0 - secDist * secDist))));
float outerLobe = smoothstep(0.02, 0.06, abs(r - (0.72 + 0.13 * cos(secDist * 3.14159))));
float innerOculus = smoothstep(0.18, 0.22, r);
float spokeLead = smoothstep(0.025, 0.065, secDist * max(0.22, r));
float radialLead = smoothstep(0.014, 0.035, abs(fract(r * 5.0) - 0.5));
float leadMask = lancetArch * outerLobe * spokeLead * mix(0.65, 1.0, radialLead);
vec3 colRuby = vec3(1.55, 0.16, 0.24);
vec3 colSapphire = vec3(0.14, 0.44, 1.65);
vec3 colAmber = vec3(1.68, 0.92, 0.18);
vec3 colEmerald = vec3(0.14, 1.08, 0.62);
float ringZone = floor(r * 4.0);
float modIdx = mod(sectorId + ringZone, 4.0);
vec3 jewel = colAmber;
if (modIdx < 0.5) jewel = colRuby;
else if (modIdx < 1.5) jewel = colSapphire;
else if (modIdx < 2.5) jewel = colAmber;
else jewel = colEmerald;
vec3 oculusCol = mix(vec3(1.95, 1.25, 0.42), vec3(1.55, 0.45, 0.22), smoothstep(0.04, 0.19, r));
jewel = mix(oculusCol, jewel, innerOculus);
jewel = mix(jewel, jewel * vec3(0.84, 0.98, 1.24), clamp((uCentroid - 0.42) * 0.75, 0.0, 0.45));
vec2 cell = floor(vec2(normAng * 48.0, r * 18.0));
float cellVar = 0.76 + 0.42 * hash21(cell);
float ripple = 0.92 + 0.08 * sin(r * 28.0 + ang * 12.0 + uTime * 0.35);
float sunHot = exp(-dot(p - vec2(0.0, 0.18), p - vec2(0.0, 0.18)) * 1.85);
float radGain = (0.72 + sunHot * (0.68 + uSub * 0.45) + liveE * 0.52 + uFlux * 0.22) * uRigGain;
vec3 glass = jewel * cellVar * ripple * radGain * leadMask;
vec3 leadCol = vec3(0.025, 0.024, 0.030);
vec3 finalCol = mix(leadCol, glass, leadMask);
gl_FragColor = vec4(finalCol, 1.0);
}`})),ZQ=new Q.Mesh($(new Q.CircleGeometry(JQ,64)),a);ZQ.position.z=-0.02,A.add(ZQ);let IQ=new Q.Group;I.add(IQ);let SQ=[-7.6,7.6,-11.4,11.4,-7.6,7.6],MQ=[-4.2,-4.2,-1,-1,2.2,2.2],uQ=$(new Q.CylinderGeometry(0.48,0.56,12.6,16)),dQ=$(new Q.BoxGeometry(1.45,0.65,1.45)),yQ=$(new Q.CylinderGeometry(0.76,0.5,0.62,12)),oQ=$(new Q.CylinderGeometry(0.16,0.16,12.2,8)),Z0=new Q.InstancedMesh(uQ,f,SQ.length),bQ=new Q.InstancedMesh(dQ,f,SQ.length),X0=new Q.InstancedMesh(yQ,l,SQ.length),iQ=new Q.InstancedMesh(oQ,l,SQ.length*4);for(let WQ=0;WQ<SQ.length;WQ++){let RQ=SQ[WQ],J0=MQ[WQ];i.identity(),e.set(RQ,6.4,J0),m.compose(e,i,XQ),Z0.setMatrixAt(WQ,m),e.set(RQ,0.325,J0),m.compose(e,i,XQ),bQ.setMatrixAt(WQ,m),e.set(RQ,11.2,J0),m.compose(e,i,XQ),X0.setMatrixAt(WQ,m);for(let TQ=0;TQ<4;TQ++){let Q0=TQ/4*Math.PI*2+Math.PI/4;e.set(RQ+Math.cos(Q0)*0.5,6.2,J0+Math.sin(Q0)*0.5),m.compose(e,i,XQ),iQ.setMatrixAt(WQ*4+TQ,m)}}Z0.instanceMatrix.needsUpdate=!0,bQ.instanceMatrix.needsUpdate=!0,X0.instanceMatrix.needsUpdate=!0,iQ.instanceMatrix.needsUpdate=!0,IQ.add(Z0,bQ,X0,iQ);for(let WQ of[-4.2,2.2]){let RQ=new Q.Mesh($(new Q.TorusGeometry(7.6,0.32,12,48,Math.PI)),f);RQ.position.set(0,10.6,WQ),IQ.add(RQ)}let xQ=[[-4.9,-2.6],[4.9,-2.6],[-8.6,0.4],[8.6,0.4]],YQ=[],KQ=$(new Q.MeshBasicMaterial({color:new Q.Color(2.4,1.45,0.42)})),fQ=$(new Q.CylinderGeometry(0.055,0.085,2.2,10)),lQ=$(new Q.CylinderGeometry(0.32,0.48,0.24,12)),sQ=$(new Q.BoxGeometry(0.95,0.05,0.06)),$0=$(new Q.CylinderGeometry(0.042,0.046,0.38,10)),aQ=$(new Q.ConeGeometry(0.045,0.16,8));for(let[WQ,RQ]of xQ){let J0=new Q.Group;J0.position.set(WQ,0,RQ);let TQ=new Q.Mesh(lQ,d);TQ.position.y=0.12;let Q0=new Q.Mesh(fQ,d);Q0.position.y=1.22;let C0=new Q.Mesh(sQ,x);C0.position.y=2.3,J0.add(TQ,Q0,C0);for(let D0=-1;D0<=1;D0++){let F0=new Q.Mesh($0,g);F0.position.set(D0*0.36,2.5,0);let FQ=new Q.Mesh(aQ,KQ);FQ.position.set(D0*0.36,2.76,0),J0.add(F0,FQ),YQ.push({mesh:FQ,phase:Y()*Math.PI*2})}I.add(J0)}let OQ=12,jQ=$(new Q.CylinderGeometry(0.32,1.38,11.5,16,1,!0)),mQ=$(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,uniforms:{uTime:{value:0},uEnergy:{value:0.5},uFlux:{value:0.2},uRigGain:{value:1}},vertexShader:`attribute vec3 aColor;
attribute float aPhase;
varying vec2 vUv;
varying vec3 vNormalV;
varying vec3 vViewPos;
varying vec3 vCol;
varying float vPhase;
void main() {
vUv = uv;
vCol = aColor;
vPhase = aPhase;
vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
vViewPos = -mv.xyz;
vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
gl_Position = projectionMatrix * mv;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uFlux;
uniform float uRigGain;
varying vec2 vUv;
varying vec3 vNormalV;
varying vec3 vViewPos;
varying vec3 vCol;
varying float vPhase;
void main() {
vec3 V = normalize(vViewPos);
float edgeFade = pow(abs(dot(normalize(vNormalV), V)), 1.65);
float topFade = smoothstep(1.0, 0.78, vUv.y);
float botFade = smoothstep(0.0, 0.36, vUv.y);
float pulse = 0.75 + 0.25 * sin(uTime * 0.65 + vPhase);
float alpha = edgeFade * topFade * botFade * (0.048 + uEnergy * 0.048 + uFlux * 0.022) * pulse * uRigGain;
gl_FragColor = vec4(vCol * alpha * 1.45, alpha);
}`})),GQ=new Float32Array(OQ*3),r=new Float32Array(OQ),BQ=[[1.35,0.32,0.36],[0.28,0.62,1.45],[1.45,0.92,0.3],[0.24,1.08,0.68]],AQ=new Q.InstancedMesh(jQ,mQ,OQ);AQ.layers.set(gQ);for(let WQ=0;WQ<OQ;WQ++){let RQ=WQ/OQ*Math.PI*2,J0=Math.cos(RQ)*(JQ*0.56),TQ=c+Math.sin(RQ)*(JQ*0.52),Q0=new Q.Vector3(J0,TQ,h+0.5),C0=new Q.Vector3(J0*1.35,0.1,h+9.2),D0=Q0.clone().add(C0).multiplyScalar(0.5),F0=C0.clone().sub(Q0).normalize();i.setFromUnitVectors(new Q.Vector3(0,-1,0),F0),m.compose(D0,i,XQ),AQ.setMatrixAt(WQ,m);let FQ=BQ[WQ%BQ.length];GQ[WQ*3]=FQ[0],GQ[WQ*3+1]=FQ[1],GQ[WQ*3+2]=FQ[2],r[WQ]=WQ*0.95}jQ.setAttribute("aColor",new Q.InstancedBufferAttribute(GQ,3)),jQ.setAttribute("aPhase",new Q.InstancedBufferAttribute(r,1)),AQ.instanceMatrix.needsUpdate=!0,I.add(AQ);let VQ=4500,kQ=$(new Q.BufferGeometry),hQ=new Float32Array(VQ*3),N=new Float32Array(VQ*3);for(let WQ=0;WQ<VQ;WQ++)hQ[WQ*3]=(Y()-0.5)*16,hQ[WQ*3+1]=0.4+Y()*9.5,hQ[WQ*3+2]=h+0.8+Y()*11.5,N[WQ*3]=Y()*Math.PI*2,N[WQ*3+1]=0.4+Y()*0.9,N[WQ*3+2]=Y();kQ.setAttribute("position",new Q.BufferAttribute(hQ,3)),kQ.setAttribute("aSeed",new Q.BufferAttribute(N,3));let t=$(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uFlux:{value:0.2},uPixelRatio:{value:1}},vertexShader:`attribute vec3 aSeed;
uniform float uTime;
uniform float uPixelRatio;
varying float vTint;
void main() {
vec3 p = position;
p.x += sin(uTime * 0.25 * aSeed.y + aSeed.x) * 0.35;
p.y = mod(p.y + uTime * 0.14 * aSeed.y, 9.6) + 0.35;
p.z += cos(uTime * 0.22 * aSeed.y + aSeed.x) * 0.25;
vTint = aSeed.z;
vec4 mv = modelViewMatrix * vec4(p, 1.0);
gl_Position = projectionMatrix * mv;
gl_PointSize = clamp((1.3 + aSeed.y * 1.4) * uPixelRatio * (10.0 / max(3.0, -mv.z)), 1.0, 4.2);
}`,fragmentShader:`precision highp float;
uniform float uFlux;
varying float vTint;
void main() {
float d = length(gl_PointCoord - 0.5) * 2.0;
if (d > 1.0) discard;
float a = exp(-d * d * 4.5) * (0.28 + uFlux * 0.35);
vec3 col = mix(vec3(1.55, 1.15, 0.55), vec3(0.55, 0.85, 1.55), vTint);
gl_FragColor = vec4(col * a, a);
}`})),HQ=new Q.Points(kQ,t);HQ.layers.set(gQ),I.add(HQ);let tQ=new Q.Vector3(0,4.85,h),nQ={x:0.5,y:0.62,visibility:1};return{id:"cathedral-rose",scaleTier:V0.TIER_1_COSMIC,exposure:0.96,cameraConfig:{fov:46,near:0.2,far:300,minDist:14.5,maxDist:25.5,baseDist:18.8},bloom:{strength:0.3,radius:0.28,threshold:1.38},getSceneMetrics:()=>({heroType:"cathedral-rose-window",rosettePetals:y,causticShafts:OQ,incenseMotes:VQ,usesPlanarReflection:!0,usesAtmosphereSky:!0,usesVolumetricStrata:!0,usesDiegeticEq:!0}),preRender(WQ,RQ,{qualityTier:J0,isSoftwareGl:TQ}){F.render(WQ,I,RQ,p,{qualityTier:J0,isSoftwareGl:TQ})},update({ballistics:WQ,camera:RQ,yaw:J0,pitch:TQ,aspect:Q0,pixelRatio:C0,audioTextures:D0,stageRig:F0=0}){let FQ=H(Q0,{heroHalfWidth:8.8,heroHalfHeight:6.8,vFovDeg:46,minDist:16.8,maxDist:24.8}),EQ=WQ.subEnergy??0,w0=WQ.spectralFlux??0,q0=WQ.energy??0,U0=WQ.spectralCentroid??0.45,L0=F0===1?1.22:F0===2?1.14:F0===3?0.84:1;if(D0?.spectrumTex)a.uniforms.uAudioSpectrumTex.value=D0.spectrumTex,a.uniforms.uSpectrumHead.value=D0.spectrumHead??0;a.uniforms.uTime.value=WQ.simTime,a.uniforms.uEnergy.value=q0,a.uniforms.uSub.value=EQ,a.uniforms.uFlux.value=w0,a.uniforms.uCentroid.value=U0,a.uniforms.uRigGain.value=L0,mQ.uniforms.uTime.value=WQ.simTime,mQ.uniforms.uEnergy.value=q0,mQ.uniforms.uFlux.value=w0,mQ.uniforms.uRigGain.value=L0,t.uniforms.uTime.value=WQ.simTime,t.uniforms.uFlux.value=w0,t.uniforms.uPixelRatio.value=C0||1,S.intensity=(32+EQ*18+q0*14)*L0,_.intensity=(16+U0*12+q0*8)*L0,G.intensity=(16+EQ*12+q0*8)*L0;for(let O0=0;O0<YQ.length;O0++){let vQ=YQ[O0],j0=0.85+0.22*Math.sin(WQ.simTime*8.5+vQ.phase);vQ.mesh.scale.set(0.92+0.1*j0,j0,0.92+0.1*j0)}v.uniforms.uTime.value=WQ.simTime,v.uniforms.uAudioEnergy.value=0.36+q0*0.68,w.uniforms.uTime.value=WQ.simTime,w.uniforms.uAudioEnergy.value=0.3+q0*0.65,w.uniforms.uHighShimmer.value=w0;let B0=Math.sin(WQ.slowTime*0.14)*0.12+J0*0.32,P0=Math.cos(WQ.slowTime*0.12)*0.03+TQ*0.16,N0=FQ.distance;return RQ.position.set(Math.sin(B0)*N0*0.28+WQ.tremorX*0.22,3.2+P0*1.1+Math.sin(WQ.slowTime*0.22)*0.08+WQ.tremorY*0.16,h+N0),tQ.set(Math.sin(B0)*0.3,4.35,h),RQ.lookAt(tQ),RQ.updateMatrixWorld(),D.projectGodRayOrigin(RQ,nQ),{godRayX:0.5+Math.sin(B0)*0.03,godRayY:0.58,godRayStrength:(0.06+EQ*0.05+w0*0.04)*L0,godRayColor:16759912,godRayDecay:0.935,heatShimmer:0}},dispose(){U.forEach((WQ)=>WQ.dispose?.())}}}function PQ(I,W,j={}){let U=[],$=(r)=>{if(r)U.push(r);return r},V=j.hdrFloatSupported!==!1,Y=rQ(50202);if(I.background=new Q.Color(263950),I.fog=new Q.FogExp2(330002,0.017),W.envRT?.texture)I.environment=W.envRT.texture;let D=new Q.HemisphereLight(5949695,1446416,0.88);I.add(D);let K=new Q.PointLight(2676479,40,26,1.45);K.position.set(0,4.6,1.5),I.add(K);let J=new Q.PointLight(16750136,22,22,1.5);J.position.set(-6.8,6.2,-1),I.add(J);let S=new Q.PointLight(16750136,22,22,1.5);S.position.set(6.8,6.2,-1),I.add(S);let _=$(LQ({yLevel:0,hdrFloatSupported:V,clipBias:0.01})),G=_Q({reflectionTexture:_.texture,textureMatrix:_.textureMatrix,normalMap:W.basalt.normalMap,roughnessMap:W.basalt.roughnessMap,mode:"wet-stone",rippleIntensity:0.04,reflectStrength:0.86,roughnessScale:0.14,distortion:0.003,baseColor:new Q.Color(461330),fogColor:new Q.Color(330002),fogDensity:0.017,accentLightPos:new Q.Vector3(0,4.4,0),accentLightColor:new Q.Color(2545919),secondLightColor:new Q.Color(16750136)});$(G.material);let F=$(new Q.PlaneGeometry(66,66,1,1));F.rotateX(-Math.PI*0.5);let v=new Q.Mesh(F,G.material);I.add(v);let M=$(DQ({type:"street-fog",noise3D:W.noise3D,blueNoise:W.blueNoise,center:[0,4.6,-15.5],size:[34,14,10],density:0.22,steps:18,colorA:new Q.Color(1460868),colorB:new Q.Color(3197183)}));I.add(M.mesh);let p=$(new Q.MeshStandardMaterial({color:1448484,roughness:0.44,metalness:0.82})),w=$(new Q.MeshStandardMaterial({color:3950682,roughness:0.26,metalness:0.9})),f=$(new Q.MeshStandardMaterial({color:13670982,roughness:0.24,metalness:0.92})),l=$(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uEnergy:{value:0.5}},vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
varying vec2 vUv;
void main() {
vec2 p = vUv * 2.0 - 1.0;
float r = length(p);
float ang = atan(p.y, p.x);
vec3 base = vec3(0.025, 0.055, 0.11);
float ring1 = smoothstep(0.032, 0.008, abs(r - 0.88));
float ring2 = smoothstep(0.026, 0.006, abs(r - 0.62));
float ring3 = smoothstep(0.024, 0.006, abs(r - 0.34));
float core = exp(-r * r * 14.0) * 0.65;
float ticks = smoothstep(0.86, 0.96, abs(cos(ang * 12.0))) * smoothstep(0.68, 0.72, r) * smoothstep(0.86, 0.82, r);
float sweep = 0.75 + 0.25 * sin(r * 16.0 - uTime * 3.2);
vec3 cyanRing = vec3(0.18, 0.82, 1.28);
vec3 goldTick = vec3(1.18, 0.76, 0.28);
vec3 col = base
+ cyanRing * (ring1 * 0.82 + ring2 * 0.68 + ring3 * 0.78 + core) * sweep * (0.72 + uEnergy * 0.45)
+ goldTick * ticks * 0.85;
gl_FragColor = vec4(col, 1.0);
}`})),x=$(new Q.MeshBasicMaterial({color:new Q.Color(1.65,1.05,0.42)})),d=new Q.Group;I.add(d);let g=new Q.Mesh($(new Q.CylinderGeometry(3.85,4.25,0.36,6)),p);g.position.y=0.18;let c=new Q.Mesh($(new Q.CylinderGeometry(3.1,3.4,0.34,6)),w);c.position.y=0.52;let h=new Q.Mesh($(new Q.TorusGeometry(2.65,0.08,12,36)),f);h.rotation.x=Math.PI*0.5,h.position.y=0.72;let JQ=$(new Q.CircleGeometry(2.25,48));JQ.rotateX(-Math.PI*0.5);let n=new Q.Mesh(JQ,l);n.position.y=0.715,d.add(g,c,h,n);let X=12,Z=$(new Q.CylinderGeometry(0.16,0.22,0.26,12)),z=new Q.InstancedMesh(Z,w,X),L=new Q.Matrix4,q=new Q.Quaternion,A=new Q.Vector3,B=new Q.Vector3(1,1,1),R=new Q.Euler;for(let r=0;r<X;r++){let BQ=r/X*Math.PI*2;q.identity(),A.set(Math.cos(BQ)*3.05,0.76,Math.sin(BQ)*3.05),L.compose(A,q,B),z.setMatrixAt(r,L)}z.instanceMatrix.needsUpdate=!0,d.add(z);let k=new Q.Group;I.add(k);let T=new Q.Mesh($(new Q.BoxGeometry(16.6,0.24,0.52)),p);T.position.set(0,7.65,-2.2);let y=new Q.Mesh($(new Q.BoxGeometry(16.6,0.2,0.52)),p);y.position.set(0,7.05,-2.2),k.add(T,y);for(let r of[-7.8,7.8,-11.8,11.8]){let BQ=new Q.Mesh($(new Q.BoxGeometry(0.42,7.9,0.42)),p);BQ.position.set(r,3.95,r===-11.8||r===11.8?-0.8:-2.2);let AQ=new Q.Mesh($(new Q.BoxGeometry(1.1,0.24,1.1)),w);AQ.position.set(r,0.12,BQ.position.z),k.add(BQ,AQ)}let E=10,C=$(new Q.CylinderGeometry(0.2,0.26,0.42,12)),s=new Q.InstancedMesh(C,w,E),qQ=$(new Q.CircleGeometry(0.19,12)),QQ=new Q.InstancedMesh(qQ,x,E),O=$(new Q.CylinderGeometry(0.14,1.25,9.2,16,1,!0));O.translate(0,-4.6,0);let m=$(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,uniforms:{uEnergy:{value:0.5},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
varying vec3 vNormV;
varying vec3 vViewP;
void main() {
vUv = uv;
vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
vViewP = -mv.xyz;
vNormV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
gl_Position = projectionMatrix * mv;
}`,fragmentShader:`precision highp float;
uniform float uEnergy;
uniform float uCentroid;
uniform float uRigGain;
varying vec2 vUv;
varying vec3 vNormV;
varying vec3 vViewP;
void main() {
float edge = pow(abs(dot(normalize(vNormV), normalize(vViewP))), 1.75);
float lenFade = smoothstep(0.0, 0.48, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
vec3 col = mix(vec3(0.24, 0.82, 1.55), vec3(1.45, 0.82, 0.35), smoothstep(0.55, 0.95, vUv.y) * 0.45);
float a = edge * lenFade * (0.045 + uEnergy * 0.045) * uRigGain;
gl_FragColor = vec4(col * a * 1.4, a);
}`})),i=new Q.InstancedMesh(O,m,E);i.layers.set(gQ);let e=[];for(let r=0;r<E;r++){let BQ=-6.8+r/(E-1)*13.6;e.push(BQ),q.identity(),A.set(BQ,6.82,-2.2),L.compose(A,q,B),s.setMatrixAt(r,L),R.set(Math.PI*0.5,0,0),q.setFromEuler(R),A.set(BQ,6.6,-2.2),L.compose(A,q,B),QQ.setMatrixAt(r,L)}s.instanceMatrix.needsUpdate=!0,QQ.instanceMatrix.needsUpdate=!0,k.add(s,QQ,i);let XQ=$(new Q.ShaderMaterial({uniforms:{uAudioSpectrumTex:{value:W.noiseLut},uSpectrumHead:{value:0},uEnergy:{value:0.5},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform sampler2D uAudioSpectrumTex;
uniform float uSpectrumHead;
uniform float uEnergy;
uniform float uCentroid;
uniform float uRigGain;
varying vec2 vUv;
void main() {
float cols = 32.0;
float rows = 14.0;
float colIdx = floor(vUv.x * cols);
vec2 cellUv = fract(vec2(vUv.x * cols, vUv.y * rows));
float symX = abs((colIdx + 0.5) / cols - 0.5) * 2.0;
float spec = texture2D(uAudioSpectrumTex, vec2(clamp(symX * 0.82 + 0.04, 0.02, 0.96), fract(uSpectrumHead))).r;
float barH = clamp(0.14 + spec * 0.82 + uEnergy * 0.14, 0.08, 0.96);
float lit = step(vUv.y, barH);
float border = smoothstep(0.08, 0.18, cellUv.x) * smoothstep(0.08, 0.18, 1.0 - cellUv.x)
* smoothstep(0.10, 0.22, cellUv.y) * smoothstep(0.10, 0.22, 1.0 - cellUv.y);
float centerDim = mix(0.42, 1.0, smoothstep(0.18, 0.65, symX));
vec3 baseCol = mix(vec3(0.06, 0.28, 0.76), vec3(0.95, 0.52, 0.18), smoothstep(0.58, 0.94, vUv.y));
baseCol = mix(baseCol, vec3(0.18, 0.58, 0.88), clamp((uCentroid - 0.45) * 0.5, 0.0, 0.35));
vec3 dimBack = vec3(0.012, 0.020, 0.036);
vec3 col = mix(dimBack, baseCol * (0.44 + uEnergy * 0.30) * centerDim * uRigGain, lit) * border;
gl_FragColor = vec4(col, 1.0);
}`})),$Q=$(new Q.CylinderGeometry(11.8,11.8,5.4,48,1,!0,Math.PI*0.74,Math.PI*0.52));$Q.scale(-1,1,1);let a=new Q.Mesh($Q,XQ);a.position.set(0,3.1,3.6),I.add(a);let ZQ=3.65,IQ=new Q.Group;IQ.position.set(0,ZQ,0),I.add(IQ);let SQ=$(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.FrontSide,uniforms:{uTime:{value:0},uSub:{value:0.35},uFlux:{value:0.2},uEnergy:{value:0.5},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`uniform float uTime;
uniform float uSub;
uniform float uFlux;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying float vDisp;
varying vec3 vLocal;
void main() {
vec3 n = normalize(position);
float th = atan(n.z, n.x);
float ph = acos(clamp(n.y, -1.0, 1.0));
float y32 = sin(ph) * sin(ph) * cos(ph) * cos(3.0 * th - uTime * 1.15);
float stand = cos(ph * 6.0 - uTime * 1.8) * sin(th * 4.0 + uTime * 0.65) * 0.28;
float disp = (0.18 + uSub * 0.34 + uFlux * 0.14) * (y32 * 0.85 + stand);
vec3 pos = position + n * disp;
vDisp = disp;
vLocal = pos;
vec4 wp = modelMatrix * vec4(pos, 1.0);
vWorldPos = wp.xyz;
vNormalW = normalize(mat3(modelMatrix) * n);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uCentroid;
uniform float uRigGain;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying float vDisp;
varying vec3 vLocal;
void main() {
vec3 V = normalize(cameraPosition - vWorldPos);
float ndv = abs(dot(normalize(vNormalW), V));
float fresnel = 0.10 + 0.90 * pow(1.0 - ndv, 2.75);
float scan = 0.65 + 0.35 * sin(vLocal.y * 36.0 - uTime * 4.2);
float latLine = smoothstep(0.92, 0.99, abs(sin(vLocal.y * 12.0)));
vec3 colCyan = vec3(0.18, 0.96, 1.65);
vec3 colGold = vec3(1.55, 0.96, 0.38);
vec3 col = mix(colCyan, colGold, clamp(vDisp * 1.6 + 0.22, 0.0, 0.55));
col = mix(col, vec3(0.65, 1.45, 1.85), clamp((uCentroid - 0.45) * 0.7, 0.0, 0.45));
float a = clamp((fresnel * 0.76 + latLine * 0.32) * scan * (0.68 + uEnergy * 0.48), 0.0, 0.95);
gl_FragColor = vec4(col * a * 1.35 * uRigGain, a);
}`})),MQ=new Q.Mesh($(new Q.SphereGeometry(1.72,64,42)),SQ);IQ.add(MQ);let uQ=$(new Q.EdgesGeometry($(new Q.IcosahedronGeometry(2.12,1)))),dQ=$(new Q.LineBasicMaterial({color:new Q.Color(0.55,1.55,1.95),transparent:!0,opacity:0.68})),yQ=new Q.LineSegments(uQ,dQ),oQ=new Q.Mesh($(new Q.TorusGeometry(2.42,0.035,10,64)),f),Z0=new Q.Mesh($(new Q.TorusGeometry(2.64,0.028,10,64)),w);Z0.rotation.x=Math.PI*0.35,IQ.add(yQ,oQ,Z0);let bQ=16000,X0=$(new Q.BufferGeometry),iQ=new Float32Array(bQ*3),xQ=new Float32Array(bQ*3);for(let r=0;r<bQ;r++){let BQ=Y()*2-1,AQ=Y()*Math.PI*2,VQ=1.45+Math.pow(Y(),0.7)*2.45,kQ=Math.sqrt(Math.max(0,1-BQ*BQ));iQ[r*3]=kQ*Math.cos(AQ)*VQ,iQ[r*3+1]=BQ*VQ*0.85,iQ[r*3+2]=kQ*Math.sin(AQ)*VQ,xQ[r*3]=Y()*Math.PI*2,xQ[r*3+1]=0.4+Y()*0.9,xQ[r*3+2]=Y()}X0.setAttribute("position",new Q.BufferAttribute(iQ,3)),X0.setAttribute("aSeed",new Q.BufferAttribute(xQ,3));let YQ=$(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uFlux:{value:0.2},uPixelRatio:{value:1}},vertexShader:`attribute vec3 aSeed;
uniform float uTime;
uniform float uPixelRatio;
varying float vMix;
void main() {
float ang = uTime * 0.18 * aSeed.y;
float ca = cos(ang), sa = sin(ang);
vec3 p = position;
p.xz = mat2(ca, -sa, sa, ca) * p.xz;
p.y += sin(uTime * 0.8 + aSeed.x) * 0.12;
vMix = aSeed.z;
vec4 mv = modelViewMatrix * vec4(p, 1.0);
gl_Position = projectionMatrix * mv;
gl_PointSize = clamp((1.1 + aSeed.y * 1.1) * uPixelRatio * (10.0 / max(3.0, -mv.z)), 1.0, 3.6);
}`,fragmentShader:`precision highp float;
uniform float uFlux;
varying float vMix;
void main() {
float d = length(gl_PointCoord - 0.5) * 2.0;
if (d > 1.0) discard;
float a = exp(-d * d * 4.2) * (0.24 + uFlux * 0.34);
vec3 col = mix(vec3(0.28, 1.18, 1.75), vec3(1.65, 1.05, 0.42), smoothstep(0.76, 0.98, vMix));
gl_FragColor = vec4(col * a, a);
}`})),KQ=new Q.Points(X0,YQ);KQ.layers.set(gQ),IQ.add(KQ);let fQ=j.renderer?$(new eQ(j.renderer,{phosphor:"P31",traceMode:Y0.DUAL_TRACE,fboSize:512,segments:256,gain:1.15})):null,lQ=$(new Q.MeshStandardMaterial({color:1382690,roughness:0.64,metalness:0.24})),sQ=new Q.Group;sQ.position.set(3.85,1.42,1.65),sQ.rotation.y=-0.36,sQ.scale.setScalar(0.84),I.add(sQ);let $0=new Q.Mesh($(new Q.BoxGeometry(1.75,1.05,0.82)),p);$0.position.set(0,-1.24,-0.04);let aQ=new Q.Mesh($(new Q.BoxGeometry(2.35,1.52,1.12)),lQ),OQ=new Q.Mesh($(new Q.BoxGeometry(2.1,1.24,0.12)),f);OQ.position.set(0,0.04,0.54);let jQ=$(new Q.MeshBasicMaterial({map:fQ?fQ.texture:W.cloudSpriteA,color:new Q.Color(1.18,1.32,1.24)})),mQ=new Q.Mesh($(new Q.PlaneGeometry(1.92,1.06)),jQ);mQ.position.set(0,0.04,0.61),sQ.add($0,aQ,OQ,mQ);let GQ=new Q.Vector3(0.22,3.45,-0.8);return{id:"holographic-stage",scaleTier:V0.TIER_1_COSMIC,exposure:0.96,cameraConfig:{fov:45,near:0.2,far:280,minDist:11.2,maxDist:19.8,baseDist:13.8},bloom:{strength:0.32,radius:0.28,threshold:1.44},getBeamTexture:()=>fQ?fQ.texture:null,getSceneMetrics:()=>({heroType:"holographic-concert-stage",trussBeamHeads:E,lightFieldVoxels:bQ,usesPlanarReflection:!0,usesCrtBeamEngine:Boolean(fQ),usesVolumetricStrata:!0,usesDiegeticEq:!0,beamTelemetry:fQ?fQ.getTelemetry():null}),warmup(r,BQ=40,AQ,VQ={}){if(!fQ||!r||!VQ.audioTextures?.scopeWaveTex)return;fQ.warmup(r,Math.min(48,Math.max(24,BQ)),{scopeWaveTex:VQ.audioTextures.scopeWaveTex,uploadAudioStep:VQ.uploadAudioStep,audioData:AQ,decayMul:1})},preRender(r,BQ,{qualityTier:AQ,isSoftwareGl:VQ,dt:kQ=0.016666666666666666,time:hQ=0,audioTextures:N,ballistics:t,phosphorDecayMul:HQ=1}){if(fQ&&N?.scopeWaveTex)fQ.step(r,{scopeWaveTex:N.scopeWaveTex,dt:kQ,time:hQ,energy:t?.energy??0.45,flux:t?.spectralFlux??0.12,idleBlend:t?.idleBlend??0,decayMul:HQ,sweepPhase:hQ}),jQ.map=fQ.texture;_.render(r,I,BQ,v,{qualityTier:AQ,isSoftwareGl:VQ})},update({ballistics:r,camera:BQ,yaw:AQ,pitch:VQ,aspect:kQ,pixelRatio:hQ,audioTextures:N,stageRig:t=0}){let HQ=H(kQ,{heroHalfWidth:8.2,heroHalfHeight:4.9,vFovDeg:45,minDist:12.2,maxDist:20.2}),tQ=r.subEnergy??0,nQ=r.spectralFlux??0,WQ=r.energy??0,RQ=r.spectralCentroid??0.45,J0=t===1?1.24:t===2?1.14:t===3?0.84:1;if(N?.spectrumTex)XQ.uniforms.uAudioSpectrumTex.value=N.spectrumTex,XQ.uniforms.uSpectrumHead.value=N.spectrumHead??0;XQ.uniforms.uEnergy.value=WQ,XQ.uniforms.uCentroid.value=RQ,XQ.uniforms.uRigGain.value=J0,l.uniforms.uTime.value=r.simTime,l.uniforms.uEnergy.value=WQ,SQ.uniforms.uTime.value=r.simTime,SQ.uniforms.uSub.value=tQ,SQ.uniforms.uFlux.value=nQ,SQ.uniforms.uEnergy.value=WQ,SQ.uniforms.uCentroid.value=RQ,SQ.uniforms.uRigGain.value=J0,m.uniforms.uEnergy.value=WQ,m.uniforms.uCentroid.value=RQ,m.uniforms.uRigGain.value=J0,YQ.uniforms.uTime.value=r.simTime,YQ.uniforms.uFlux.value=nQ,YQ.uniforms.uPixelRatio.value=hQ||1;for(let D0=0;D0<E;D0++){let F0=e[D0],FQ=-F0*0.06+Math.sin(r.slowTime*0.55+D0*0.72)*0.22,EQ=Math.cos(r.slowTime*0.42+D0*0.65)*0.14;R.set(EQ,0,FQ),q.setFromEuler(R),A.set(F0,6.62,-2.2),L.compose(A,q,B),i.setMatrixAt(D0,L)}i.instanceMatrix.needsUpdate=!0,IQ.position.y=ZQ+Math.sin(r.slowTime*0.9)*0.16+tQ*0.18,yQ.rotation.y=r.slowTime*0.32,yQ.rotation.x=Math.sin(r.slowTime*0.24)*0.28,oQ.rotation.x=r.slowTime*0.28,oQ.rotation.y=r.slowTime*0.18,Z0.rotation.z=-r.slowTime*0.24,K.intensity=(36+tQ*20+nQ*14)*J0,J.intensity=(18+WQ*12)*J0,S.intensity=(18+WQ*12)*J0,G.uniforms.uTime.value=r.simTime,G.uniforms.uAudioEnergy.value=0.4+WQ*0.7,M.uniforms.uTime.value=r.simTime,M.uniforms.uAudioEnergy.value=0.32+WQ*0.65,M.uniforms.uHighShimmer.value=nQ;let TQ=Math.sin(r.slowTime*0.15)*0.18+AQ*0.34,Q0=Math.cos(r.slowTime*0.12)*0.03+VQ*0.16,C0=HQ.distance;return BQ.position.set(Math.sin(TQ)*C0*0.56+r.tremorX*0.25,3.55+Q0*1.3+Math.sin(r.slowTime*0.26)*0.1+r.tremorY*0.2,C0-1.2),GQ.set(Math.sin(TQ)*0.4+0.18,3.45,-1),BQ.lookAt(GQ),BQ.updateMatrixWorld(),{godRayX:0.5,godRayY:0.56,godRayStrength:(0.06+nQ*0.08+tQ*0.05)*J0,godRayColor:5953791,godRayDecay:0.93,heatShimmer:0}},dispose(){U.forEach((r)=>r.dispose?.())}}}let P=NQ["cinema-scenes-active-legacy.js"];function b(I,W,j={}){let U=[],$=(xQ)=>{if(xQ)U.push(xQ);return xQ},V=j.hdrFloatSupported!==!1;if(I.background=new Q.Color(395277),I.fog=new Q.FogExp2(461071,0.019),W.envRT?.texture)I.environment=W.envRT.texture;let Y=new Q.HemisphereLight(5408976,1971216,0.78);I.add(Y);let D=new Q.PointLight(16726088,18,22,1.5);D.position.set(-4.2,3.6,-2.5),I.add(D);let K=new Q.PointLight(2132223,18,22,1.5);K.position.set(4.2,3.6,-5.5),I.add(K);let J=new Q.PointLight(6572287,14,22,1.45);J.position.set(0,3.8,-16.8),I.add(J);let S=$(LQ({yLevel:0,hdrFloatSupported:V,clipBias:0.01})),_=_Q({reflectionTexture:S.texture,textureMatrix:S.textureMatrix,normalMap:W.basalt.normalMap,roughnessMap:W.basalt.roughnessMap,mode:"wet-stone",rippleIntensity:0.06,reflectStrength:0.58,roughnessScale:0.28,distortion:0.009,baseColor:new Q.Color(724244),fogColor:new Q.Color(395278),fogDensity:0.02,accentLightPos:new Q.Vector3(-4.2,3.6,-3),accentLightColor:new Q.Color(16726088),secondLightColor:new Q.Color(2132223)});$(_.material);let G=$(new Q.PlaneGeometry(66,76,1,1));G.rotateX(-Math.PI*0.5);let F=new Q.Mesh(G,_.material);F.position.z=-12,I.add(F);let v=$(DQ({type:"street-fog",noise3D:W.noise3D,blueNoise:W.blueNoise,center:[0,3.8,-21.5],size:[26,11,8],density:0.18,steps:16,colorA:new Q.Color(2115732),colorB:new Q.Color(14178354)}));I.add(v.mesh);let M=$(new Q.MeshStandardMaterial({color:2501172,roughness:0.8,metalness:0.05,normalMap:W.basalt.normalMap,normalScale:new Q.Vector2(0.42,0.42),roughnessMap:W.basalt.roughnessMap})),p=$(new Q.MeshStandardMaterial({color:9082020,roughness:0.24,metalness:0.92})),w=$(new Q.MeshStandardMaterial({color:1382432,roughness:0.42,metalness:0.18})),f=6,l=10.6,x=6.8,d=$(new Q.BoxGeometry(0.92,x,1.35)),g=$(new Q.BoxGeometry(l+1.84,0.95,1.35)),c=new Q.InstancedMesh(d,M,f),h=new Q.InstancedMesh(d,M,f),JQ=new Q.InstancedMesh(g,M,f),n=new Q.Matrix4,X=new Q.Quaternion,Z=new Q.Vector3,z=new Q.Vector3(1,1,1),L=new Q.Euler;for(let xQ=0;xQ<f;xQ++){let YQ=1.8-xQ*3.55;X.identity(),z.set(1,1,1),Z.set(-l*0.5-0.46,x*0.5,YQ),n.compose(Z,X,z),c.setMatrixAt(xQ,n),Z.set(l*0.5+0.46,x*0.5,YQ),n.compose(Z,X,z),h.setMatrixAt(xQ,n),Z.set(0,x+0.47,YQ),n.compose(Z,X,z),JQ.setMatrixAt(xQ,n)}c.instanceMatrix.needsUpdate=!0,h.instanceMatrix.needsUpdate=!0,JQ.instanceMatrix.needsUpdate=!0,I.add(c,h,JQ);for(let xQ of[-7.8,7.8]){let YQ=new Q.Mesh($(new Q.BoxGeometry(2.6,0.14,0.85)),w);YQ.position.set(xQ,0.54,1.2);let KQ=new Q.Mesh($(new Q.BoxGeometry(0.14,0.48,0.72)),p);KQ.position.set(xQ-1,0.24,1.2);let fQ=new Q.Mesh($(new Q.BoxGeometry(0.14,0.48,0.72)),p);fQ.position.set(xQ+1,0.24,1.2),I.add(YQ,KQ,fQ)}let q=new Q.Shape;q.moveTo(-12,0),q.lineTo(12,0),q.lineTo(12,8.5),q.lineTo(-12,8.5),q.closePath();let A=new Q.Path;A.moveTo(-3.4,1.65),A.lineTo(3.4,1.65),A.lineTo(3.4,5.45),A.lineTo(-3.4,5.45),A.closePath(),q.holes.push(A);let B=$(new Q.ExtrudeGeometry(q,{depth:0.75,bevelEnabled:!0,bevelThickness:0.08,bevelSize:0.08,bevelSegments:2})),R=new Q.Mesh(B,M);R.position.set(0,0,-18.8),I.add(R);let k=$(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uEnergy:{value:0.5},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uCentroid;
uniform float uRigGain;
varying vec2 vUv;
void main() {
vec2 p = vUv * 2.0 - 1.0;
float rim = smoothstep(1.05, 0.20, max(abs(p.x), abs(p.y)));
vec3 colA = vec3(0.08, 0.24, 0.78);
vec3 colB = vec3(0.76, 0.12, 0.26);
float blend = clamp(vUv.y * 0.85 + sin(uTime * 0.35) * 0.12 + (uCentroid - 0.45) * 0.4, 0.0, 1.0);
vec3 col = mix(colB, colA, blend) * (0.28 + rim * 0.44 + uEnergy * 0.22) * uRigGain;
gl_FragColor = vec4(col, 1.0);
}`})),T=new Q.Mesh($(new Q.PlaneGeometry(7.2,4.1)),k);T.position.set(0,3.55,-19.25),I.add(T);let y=$(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uEnergy:{value:0.5},uFlux:{value:0.2},uRigGain:{value:1},uAudioSpectrumTex:{value:W.noiseLut},uSpectrumHead:{value:0}},vertexShader:`attribute vec3 aGasColor;
attribute vec3 aTubeInfo;
varying vec2 vUv;
varying vec3 vNormV;
varying vec3 vViewP;
varying vec3 vGasCol;
varying vec3 vInfo;
void main() {
vUv = uv;
vGasCol = aGasColor;
vInfo = aTubeInfo;
vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
vViewP = -mv.xyz;
vNormV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
gl_Position = projectionMatrix * mv;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uFlux;
uniform float uRigGain;
uniform sampler2D uAudioSpectrumTex;
uniform float uSpectrumHead;
varying vec2 vUv;
varying vec3 vNormV;
varying vec3 vViewP;
varying vec3 vGasCol;
varying vec3 vInfo;
void main() {
vec3 N = normalize(vNormV);
vec3 V = normalize(vViewP);
float ndv = abs(dot(N, V));
float cathode = smoothstep(0.0, 0.08, vUv.y) * smoothstep(0.0, 0.08, 1.0 - vUv.y);
float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vInfo.x, 0.02, 0.96), fract(uSpectrumHead))).r;
float ionWave = 1.0 + (0.04 + spec * 0.10) * sin(vUv.y * 14.0 - uTime * 5.0 + vInfo.y * 1.7);
float core = pow(ndv, 3.6);
vec3 gasCore = vGasCol * (0.85 + 0.55 * core) + vec3(0.32, 0.30, 0.36) * core * 0.55;
float lum = cathode * clamp(0.58 + spec * 0.52 + uEnergy * 0.18 + uFlux * 0.12, 0.0, 1.38) * ionWave * uRigGain;
gl_FragColor = vec4(gasCore * lum, 1.0);
}`})),E=24,C=$(new Q.CylinderGeometry(0.068,0.068,1,14,1,!1)),s=$(new Q.CylinderGeometry(0.092,0.092,0.14,12)),qQ=new Float32Array(E*3),QQ=new Float32Array(E*3),O=new Q.InstancedMesh(C,y,E),m=new Q.InstancedMesh(s,p,E*2),i=[1.58,0.16,0.22],e=[0.12,0.56,1.65],XQ=[1.48,0.78,0.16],$Q=[0.96,0.22,1.58],a=0,ZQ=(xQ,YQ,KQ,fQ)=>{let lQ=xQ.clone().add(YQ).multiplyScalar(0.5),sQ=YQ.clone().sub(xQ),$0=sQ.length(),aQ=sQ.clone().normalize();X.setFromUnitVectors(new Q.Vector3(0,1,0),aQ),z.set(1,$0,1),n.compose(lQ,X,z),O.setMatrixAt(a,n),z.set(1,1,1),n.compose(xQ,X,z),m.setMatrixAt(a*2,n),n.compose(YQ,X,z),m.setMatrixAt(a*2+1,n),qQ.set(KQ,a*3),QQ.set([fQ,a,0],a*3),a++};for(let xQ=0;xQ<f;xQ++){let YQ=1.8-xQ*3.55+0.74,KQ=xQ/(f-1);ZQ(new Q.Vector3(-l*0.5+0.12,0.65,YQ),new Q.Vector3(-l*0.5+0.12,x-0.55,YQ),xQ%2===0?i:XQ,0.06+KQ*0.38),ZQ(new Q.Vector3(l*0.5-0.12,0.65,YQ),new Q.Vector3(l*0.5-0.12,x-0.55,YQ),xQ%2===0?e:$Q,0.52+KQ*0.4),ZQ(new Q.Vector3(-l*0.44,x-0.12,YQ),new Q.Vector3(l*0.44,x-0.12,YQ),xQ%3===0?XQ:xQ%3===1?e:i,0.24+KQ*0.52);let fQ=xQ%2===0?-1:1;ZQ(new Q.Vector3(fQ*(l*0.5-0.15),1.2,YQ-0.95),new Q.Vector3(fQ*(l*0.34),4.6,YQ-0.95),fQ<0?i:e,0.14+KQ*0.72)}C.setAttribute("aGasColor",new Q.InstancedBufferAttribute(qQ,3)),C.setAttribute("aTubeInfo",new Q.InstancedBufferAttribute(QQ,3)),O.instanceMatrix.needsUpdate=!0,m.instanceMatrix.needsUpdate=!0,I.add(O,m);let IQ=$(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uEnergy:{value:0.5},uSub:{value:0.35},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
varying vec3 vNormV;
varying vec3 vViewP;
void main() {
vUv = uv;
vec4 mv = modelViewMatrix * vec4(position, 1.0);
vViewP = -mv.xyz;
vNormV = normalize(normalMatrix * normal);
gl_Position = projectionMatrix * mv;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uSub;
uniform float uCentroid;
uniform float uRigGain;
varying vec2 vUv;
varying vec3 vNormV;
varying vec3 vViewP;
void main() {
float ndv = abs(dot(normalize(vNormV), normalize(vViewP)));
float cathode = smoothstep(0.0, 0.06, vUv.x) * smoothstep(0.0, 0.06, 1.0 - vUv.x);
vec3 colWarm = vec3(1.58, 0.18, 0.24);
vec3 colCool = vec3(0.14, 0.58, 1.66);
vec3 gas = mix(colWarm, colCool, clamp(vUv.x + (uCentroid - 0.45) * 0.35, 0.0, 1.0));
float core = pow(ndv, 3.6);
vec3 col = gas * (0.85 + 0.52 * core) + vec3(0.30, 0.28, 0.34) * core * 0.50;
float lum = cathode * clamp(0.68 + uEnergy * 0.40 + uSub * 0.24, 0.0, 1.35) * uRigGain;
gl_FragColor = vec4(col * lum, 1.0);
}`})),SQ=[-1.6,-5.2,-8.8,-12.4];for(let xQ=0;xQ<SQ.length;xQ++){let YQ=2.65-xQ*0.14,KQ=$(new Q.TorusGeometry(YQ,0.068,12,48,Math.PI)),fQ=new Q.Mesh(KQ,IQ);fQ.position.set(0,2.35,SQ[xQ]),I.add(fQ)}let MQ=j.renderer?$(new eQ(j.renderer,{phosphor:"P7",traceMode:Y0.DUAL_TRACE,fboSize:512,segments:256,gain:1.15})):null,uQ=$(new Q.MeshStandardMaterial({color:1448226,roughness:0.64,metalness:0.26})),dQ=new Q.Group;dQ.position.set(3.25,1.56,2.15),dQ.rotation.y=-0.34,dQ.scale.setScalar(0.8),I.add(dQ);let yQ=new Q.Mesh($(new Q.BoxGeometry(1.65,1.24,0.78)),M);yQ.position.set(0,-1.34,-0.04);let oQ=new Q.Mesh($(new Q.BoxGeometry(2.25,1.46,1.08)),uQ),Z0=new Q.Mesh($(new Q.BoxGeometry(2.02,1.2,0.12)),p);Z0.position.set(0,0.04,0.52);let bQ=$(new Q.MeshBasicMaterial({map:MQ?MQ.texture:W.cloudSpriteA,color:new Q.Color(1.24,1.22,1.28)})),X0=new Q.Mesh($(new Q.PlaneGeometry(1.86,1.02)),bQ);X0.position.set(0,0.04,0.59),dQ.add(yQ,oQ,Z0,X0);let iQ=new Q.Vector3(0.18,3.35,-15.5);return{id:"neon-gallery",scaleTier:V0.TIER_2_FLUID,exposure:0.96,cameraConfig:{fov:46,near:0.2,far:260,minDist:8.6,maxDist:16.2,baseDist:10.6},bloom:{strength:0.26,radius:0.3,threshold:1.32},getBeamTexture:()=>MQ?MQ.texture:null,getSceneMetrics:()=>({heroType:"neon-tubing-gallery",concreteBays:f,gasDischargeTubes:E+SQ.length,usesPlanarReflection:!0,usesCrtBeamEngine:Boolean(MQ),usesVolumetricStrata:!0,usesDiegeticEq:!0,beamTelemetry:MQ?MQ.getTelemetry():null}),warmup(xQ,YQ=40,KQ,fQ={}){if(!MQ||!xQ||!fQ.audioTextures?.scopeWaveTex)return;MQ.warmup(xQ,Math.min(48,Math.max(24,YQ)),{scopeWaveTex:fQ.audioTextures.scopeWaveTex,uploadAudioStep:fQ.uploadAudioStep,audioData:KQ,decayMul:1})},preRender(xQ,YQ,{qualityTier:KQ,isSoftwareGl:fQ,dt:lQ=0.016666666666666666,time:sQ=0,audioTextures:$0,ballistics:aQ,phosphorDecayMul:OQ=1}){if(MQ&&$0?.scopeWaveTex)MQ.step(xQ,{scopeWaveTex:$0.scopeWaveTex,dt:lQ,time:sQ,energy:aQ?.energy??0.45,flux:aQ?.spectralFlux??0.12,idleBlend:aQ?.idleBlend??0,decayMul:OQ,sweepPhase:sQ}),bQ.map=MQ.texture;S.render(xQ,I,YQ,F,{qualityTier:KQ,isSoftwareGl:fQ})},update({ballistics:xQ,camera:YQ,yaw:KQ,pitch:fQ,aspect:lQ,audioTextures:sQ,stageRig:$0=0}){let aQ=H(lQ,{heroHalfWidth:6.4,heroHalfHeight:4.3,vFovDeg:46,minDist:9.2,maxDist:15.2}),OQ=xQ.subEnergy??0,jQ=xQ.spectralFlux??0,mQ=xQ.energy??0,GQ=xQ.spectralCentroid??0.45,r=$0===1?1.22:$0===2?1.14:$0===3?0.84:1;if(sQ?.spectrumTex)y.uniforms.uAudioSpectrumTex.value=sQ.spectrumTex,y.uniforms.uSpectrumHead.value=sQ.spectrumHead??0;y.uniforms.uTime.value=xQ.simTime,y.uniforms.uEnergy.value=mQ,y.uniforms.uFlux.value=jQ,y.uniforms.uRigGain.value=r,IQ.uniforms.uTime.value=xQ.simTime,IQ.uniforms.uEnergy.value=mQ,IQ.uniforms.uSub.value=OQ,IQ.uniforms.uCentroid.value=GQ,IQ.uniforms.uRigGain.value=r,k.uniforms.uTime.value=xQ.simTime,k.uniforms.uEnergy.value=mQ,k.uniforms.uCentroid.value=GQ,k.uniforms.uRigGain.value=r,D.intensity=(16+OQ*10+mQ*7)*r,K.intensity=(16+jQ*10+mQ*7)*r,J.intensity=(13+mQ*8)*r,_.uniforms.uTime.value=xQ.simTime,_.uniforms.uAudioEnergy.value=0.36+mQ*0.65,v.uniforms.uTime.value=xQ.simTime,v.uniforms.uAudioEnergy.value=0.24+mQ*0.45,v.uniforms.uHighShimmer.value=jQ;let BQ=Math.sin(xQ.slowTime*0.14)*0.12+KQ*0.26,AQ=Math.cos(xQ.slowTime*0.12)*0.03+fQ*0.14;return YQ.position.set(Math.sin(BQ)*1.85+xQ.tremorX*0.18,3.25+AQ*1.1+Math.sin(xQ.slowTime*0.22)*0.1+xQ.tremorY*0.16,aQ.distance-0.6),iQ.set(Math.sin(BQ)*-1.2+0.16,3.35,-16.5),YQ.lookAt(iQ),YQ.updateMatrixWorld(),{godRayX:0.5,godRayY:0.52,godRayStrength:(0.025+jQ*0.03+OQ*0.02)*r,godRayColor:8041727,godRayDecay:0.92,heatShimmer:0}},dispose(){U.forEach((xQ)=>xQ.dispose?.())}}}return Object.assign({},{buildInfinityMirrorScene:P.buildInfinityMirrorScene,buildKineticChandelierScene:P.buildKineticChandelierScene},{computeStainedGlassTransmittance:wQ,computeHologramInterferenceField:zQ,computeInfinityBounceAttenuation:pQ,computeKineticChandelierHeight:o,computeNeonDischargeRadiance:u,computeBatch5CameraFraming:H,buildCathedralRoseScene:UQ,buildHolographicStageScene:PQ,buildNeonGalleryScene:b})}();if(!NQ["cinema-scenes-batch6.js"])NQ["cinema-scenes-batch6.js"]=function(){let Q=NQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=NQ["audio-ballistics.js"],{createAtmosphereSky:cQ,projectCrepuscularSource:LQ}=NQ["atmosphere-sky.js"],{createPlanarReflection:_Q,createWetSurfaceMaterial:gQ,REFLECTION_EXCLUDE_LAYER:DQ}=NQ["planar-reflection.js"],{createVolumetricStrataLayer:eQ}=NQ["volumetric-strata.js"],{CrtBeamEngine:Y0,TRACE_MODES:rQ}=NQ["crt-beam-engine.js"],{NavierStokesSolver:wQ}=NQ["fluid-solver.js"],zQ=new Q.Vector3,pQ=new Q.Vector3,o=new Q.Vector3,u=new Q.Vector3(0,1,0),H=new Q.Quaternion,UQ=new Q.Quaternion,PQ=new Q.Matrix4,P=new Q.Vector3,b=new Q.Color,I={x:0.5,y:0.5,visibility:0};function W(F){let v=F>>>0;return function M(){v|=0,v=v+1831565813|0;let p=Math.imul(v^v>>>15,1|v);return p=p+Math.imul(p^p>>>7,61|p)^p,((p^p>>>14)>>>0)/4294967296}}function j(F=Math.PI*0.35,v=0,M=0,p=0.4){let w=Math.max(0,Math.min(2,Number(p)||0)),f=Number(M)||0,l=Math.max(0.02,Math.min(Math.PI-0.02,(Number(F)||0)+Math.sin(f*0.72)*(0.28+w*0.32))),x=(Number(v)||0)+f*(0.85+w*0.65),d=Math.cos(l*0.5),g=Math.sin(l*0.5),c=d*d,h=g*g,JQ=Math.sin(l),n=JQ*Math.cos(x),X=Math.cos(l),Z=JQ*Math.sin(x),z=Math.min(1,2*Math.sqrt(Math.max(0,c*h)));return{theta:l,phi:x,prob0:c,prob1:h,coherence:z,blochVector:{x:n,y:X,z:Z}}}function U(F=0.5,v=0.8,M=0.6,p=0.72){let w=Math.max(-1,Math.min(1,Number(F)||0)),f=Math.max(0,Number(v)||0),l=Math.max(0,Math.min(3,Number(M)||0)),x=Math.max(-0.92,Math.min(0.92,Number(p)||0.72)),d=Math.pow(Math.max(0.02,1+x*x-2*x*w),1.5),g=(1-x*x)/(4*Math.PI*d),c=Math.exp(-f*(0.35+l*0.65)),h=Math.min(3.5,g*c*(0.5+l*1.45));return{hgPhase:g,transmittance:c,radiance:h}}function $(F=0.3,v=0,M=3.2,p=0.4){let w=Math.max(0,Math.min(1.5,Number(F)||0)),f=Math.abs(Number(v)||0),l=Math.max(1.15,Math.min(6,(Number(M)||3.2)+Math.max(0,Number(p)||0)*0.42)),x=Math.asin(1/l),d=Math.sqrt(l*l-1),g=1.306*d*0.056,c=w/Math.max(0.05,g)*Math.PI*2,h=0.42+w*0.24,JQ=Math.exp(-Math.pow(f/Math.max(0.1,h),2.2)),n=Math.exp(-w*1.35),X=0.5+0.5*Math.cos(c-f*d*3.8),Z=Math.pow(Math.max(0,X),3.6)*JQ*n,z=-Math.sin(c-f*d*3.8)*(Math.PI*2/Math.max(0.05,g))*JQ*n*0.08,L=1+0.000293*(1+Z*2.4);return{machNumber:l,machAngleRad:x,shockWavelength:g,diamondNode:Z,densityGradient:z,refractiveIndex:L}}function V(F=0,v=0,M=0.4,p=0){let w=Math.max(0,Number(F)||0),f=Number(v)||0,l=Math.max(0,Math.min(2,Number(M)||0)),x=Number(p)||0,d=w%3,g=w*0.61803398875%1*Math.PI*2,c=(w*0.38196601125%1-0.5)*2,h=g+f*(0.48+l*0.24)+d*2.094+x,JQ=Math.sin(h)*14.5+Math.sin(h*2+f*0.32)*3.4,n=7.4+Math.cos(h*1.5-f*0.26)*2.9+Math.sin(g*3+f*0.85)*(0.85+l*0.72),X=-10.5+Math.cos(h)*6.4+Math.sin(h*2-f*0.22)*2.8,Z=1.15+0.85*Math.sin(g*4-f*0.9),z=JQ+Math.cos(g*7+d)*c*Z*1.45,L=n+Math.sin(g*5-d*1.7)*c*Z*0.82,q=X+Math.sin(g*9+d*2.1)*c*Z*1.25,A=Math.cos(h)*14.5+Math.cos(h*2+f*0.32)*6.8,B=-Math.sin(h*1.5-f*0.26)*4.35,R=-Math.sin(h)*6.4+Math.cos(h*2-f*0.22)*5.6,k=Math.hypot(A,B,R)||1,T=-Math.sin(h)*0.65,y=Math.atan(T*(0.8+l*0.45)),E=0.55+0.45*Math.cos(g*2-f*0.75+d);return{x:z,y:L,z:q,vx:A/k,vy:B/k,vz:R/k,bankRoll:y,localDensity:E}}function Y(F=0,v=4,M=0,p=0.56,w=0.6){let f=Number(F)||0,l=Math.max(0,Number(v)||0),x=Number(M)||0,d=Math.max(0.1,Math.min(1.25,Number(p)||0.56)),g=Math.max(0,Math.min(2,Number(w)||0.6)),c=(l-6)*Math.tan(d),h=Math.abs(f-c),JQ=Math.exp(-Math.pow(x/12,2)),n=Math.exp(-Math.pow(h/1.15,2))*JQ,X=g*Math.exp(-l*0.085),Z=n*(0.28+X*1.15);return{beamCore:n,heightDust:X,moteRadiance:Z}}function D(F=1.7777777777777777,{heroHalfWidth:v=7.5,heroHalfHeight:M=4.6,vFovDeg:p=46,minDist:w=10.5,maxDist:f=25}={}){let l=Math.max(0.8,Math.min(4.2,Number(F)||1.7777777777777777)),x=(Number(p)||46)*Math.PI/360,d=Math.tan(x),g=d*l,c=M/Math.max(0.15,d),h=v/Math.max(0.15,g),JQ=Math.max(c,h)*1.14,n=Math.max(w,Math.min(f,JQ));return{distance:n,aspect:l,fitsHorizontal:h<=n,fitsVertical:c<=n}}let K=NQ["cinema-scenes-active-legacy.js"];function J(F,v,M={}){let p=[],w=(KQ)=>{return p.push(KQ),KQ},f=M.renderer||null,l=M.hdrFloatSupported!==!1;F.background=new Q.Color(329485),F.fog=new Q.FogExp2(395280,0.018),F.environment=v.envRT.texture;let x=w(new wQ(f,{profile:"storm",aspect:1.4,qualityTier:M.qualityTier??0,isSoftwareGl:Boolean(M.isSoftwareGl),baseVelHeight:112,dyeMultiplier:1.4,jacobiIterations:12})),d=(KQ,fQ,lQ,sQ,$0=1)=>{let aQ=KQ*0.48,OQ=(0.72+fQ*0.85)*$0,jQ=(0.58+lQ*0.72+sQ*0.42)*$0;x.resetEmitters(),x.setEmitter(0,{x:0.18+0.05*Math.sin(aQ*0.7),y:0.35+0.16*Math.cos(aQ*0.55),radius:0.085,fx:(1.15+0.35*Math.sin(aQ*0.8))*OQ,fy:Math.cos(aQ*0.9)*0.65*jQ,temp:0.92+fQ*0.45,dyeR:1.35,dyeG:0.95,dyeB:0.42,dyeA:1,active:1}),x.setEmitter(1,{x:0.82+0.05*Math.cos(aQ*0.65),y:0.65+0.16*Math.sin(aQ*0.5),radius:0.085,fx:-(1.12+0.35*Math.cos(aQ*0.75))*OQ,fy:Math.sin(aQ*0.85)*0.65*jQ,temp:0.88+lQ*0.45,dyeR:0.45,dyeG:1.15,dyeB:1.45,dyeA:1,active:1}),x.setEmitter(2,{x:0.5+0.18*Math.sin(aQ*0.42),y:0.5+0.12*Math.cos(aQ*0.58),radius:0.075,fx:Math.cos(aQ*1.1)*0.85*jQ,fy:Math.sin(aQ*1.1)*0.85*jQ,temp:1.1+fQ*0.55,dyeR:1.05,dyeG:1.15,dyeB:1.25,dyeA:1,active:1})},g=new Q.HemisphereLight(5007510,1446414,0.46);F.add(g);let c=new Q.DirectionalLight(16757852,1.35);c.position.set(-10,14,6),F.add(c);let h=new Q.DirectionalLight(4114687,1.25);h.position.set(10,14,-4),F.add(h);let JQ=new Q.PointLight(16753732,14,26,1.5);JQ.position.set(-4.2,6.2,-2),F.add(JQ);let n=new Q.PointLight(3329279,14,26,1.5);n.position.set(4.2,6.2,-3.5),F.add(n);let X=w(_Q({yLevel:0,hdrFloatSupported:l,clipBias:0.01})),Z=gQ({reflectionTexture:X.texture,textureMatrix:X.textureMatrix,normalMap:v.brutalistConcrete.normalMap,roughnessMap:v.brutalistConcrete.roughnessMap,mode:"glacial-water",rippleIntensity:0.025,reflectStrength:0.88,roughnessScale:0.16,distortion:0.003,baseColor:new Q.Color(461330),fogColor:new Q.Color(395796),fogDensity:0.016,accentLightPos:new Q.Vector3(-4,6,-2),accentLightColor:new Q.Color(16755272),secondLightColor:new Q.Color(3460351)});w(Z.material);let z=w(new Q.PlaneGeometry(76,76,1,1));z.rotateX(-Math.PI*0.5);let L=new Q.Mesh(z,Z.material);F.add(L);let q=w(eQ({type:"street-fog",noise3D:v.noise3D,blueNoise:v.blueNoise,center:[0,3.6,-13.5],size:[36,10,10],density:0.24,steps:10,colorA:new Q.Color(2386600),colorB:new Q.Color(10904616)}));F.add(q.mesh);let A=w(new Q.MeshStandardMaterial({color:5791598,map:v.brutalistConcrete.map,normalMap:v.brutalistConcrete.normalMap,normalScale:new Q.Vector2(1.25,1.25),roughnessMap:v.brutalistConcrete.roughnessMap,roughness:0.84,metalness:0.06})),B=w(new Q.MeshStandardMaterial({color:2896706,normalMap:v.brushedMetal.normalMap,roughnessMap:v.brushedMetal.roughnessMap,roughness:0.34,metalness:0.84})),R=new Q.Mesh(w(new Q.BoxGeometry(52,16,1.4)),A);R.position.set(0,8,-18),F.add(R);let k=w(new Q.BoxGeometry(1.35,13.5,1.65)),T=w(new Q.BoxGeometry(1.1,0.52,4.6));for(let KQ of[-1,1]){for(let lQ=0;lQ<4;lQ++){let sQ=new Q.Mesh(k,A);sQ.position.set(KQ*12.6,6.75,-13.5+lQ*4.8),F.add(sQ)}let fQ=new Q.Mesh(T,A);fQ.position.set(KQ*9.8,0.26,-2.5),F.add(fQ)}let y=7,E=5,C=y*E,s=9.2,qQ=w(new Q.BoxGeometry(0.28,0.34,15.5));for(let KQ=0;KQ<y;KQ++){let fQ=(KQ-(y-1)*0.5)*2.85,lQ=new Q.Mesh(qQ,B);lQ.position.set(fQ,s+0.48,-4.2),F.add(lQ)}let QQ=w(new Q.BoxGeometry(20.5,0.3,0.28));for(let KQ=0;KQ<E;KQ++){let fQ=-10.2+KQ*3,lQ=new Q.Mesh(QQ,B);lQ.position.set(0,s+0.48,fQ),F.add(lQ)}let O=w(new Q.CylinderGeometry(0.24,0.28,0.56,16)),m=new Q.InstancedMesh(O,B,C),i=w(new Q.CylinderGeometry(0.21,0.21,0.06,16)),e=w(new Q.ConeGeometry(1.14,9.5,24,1,!0));e.translate(0,-4.75,0);let XQ=new Float32Array(C*4),$Q=0;for(let KQ=0;KQ<E;KQ++)for(let fQ=0;fQ<y;fQ++){let lQ=(fQ-(y-1)*0.5)*2.85,sQ=-10.2+KQ*3;XQ[$Q*4]=fQ/(y-1),XQ[$Q*4+1]=KQ/(E-1),XQ[$Q*4+2]=lQ,XQ[$Q*4+3]=sQ,zQ.set(lQ,s,sQ),H.identity(),P.set(1,1,1),PQ.compose(zQ,H,P),m.setMatrixAt($Q,PQ),$Q++}m.instanceMatrix.needsUpdate=!0,m.frustumCulled=!1,F.add(m),i.setAttribute("aBeamMeta",new Q.InstancedBufferAttribute(XQ,4)),e.setAttribute("aBeamMeta",new Q.InstancedBufferAttribute(XQ,4));let a={uTime:{value:0},uEnergy:{value:0.45},uTransient:{value:0},uCentroid:{value:0.5},uAudioSpectrumTex:{value:v.noiseLut},uFluidScalar:{value:x.scalarTexture},uFluidNormal:{value:x.normalTexture}},ZQ=w(new Q.ShaderMaterial({uniforms:a,vertexShader:`attribute vec4 aBeamMeta;
varying vec4 vMeta;
void main() {
vMeta = aBeamMeta;
gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uTransient;
uniform float uCentroid;
uniform sampler2D uAudioSpectrumTex;
varying vec4 vMeta;
void main() {
float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vMeta.x * 0.85 + 0.06, 0.02, 0.98), 0.5)).r;
float rowWave = 0.65 + 0.35 * sin(uTime * 1.45 - vMeta.y * 4.2 + vMeta.x * 2.8);
float isCyan = smoothstep(0.35, 0.65, fract(vMeta.x * 3.0 + vMeta.y * 2.0) + (uCentroid - 0.5) * 0.25);
vec3 col = mix(vec3(1.18, 0.72, 0.28), vec3(0.28, 0.96, 1.38), isCyan);
gl_FragColor = vec4(clamp(col * rowWave * (0.62 + spec * 0.55 + uEnergy * 0.25 + uTransient * 0.45), vec3(0.0), vec3(1.85)), 1.0);
}`})),IQ=new Q.InstancedMesh(i,ZQ,C);for(let KQ=0;KQ<C;KQ++)zQ.set(XQ[KQ*4+2],s-0.28,XQ[KQ*4+3]),H.identity(),P.set(1,1,1),PQ.compose(zQ,H,P),IQ.setMatrixAt(KQ,PQ);IQ.instanceMatrix.needsUpdate=!0,IQ.frustumCulled=!1,F.add(IQ);let SQ=w(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:a,vertexShader:`attribute vec4 aBeamMeta;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldN;
varying vec4 vMeta;
void main() {
vUv = uv;
vMeta = aBeamMeta;
vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vWorldN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uTransient;
uniform float uCentroid;
uniform sampler2D uAudioSpectrumTex;
uniform sampler2D uFluidScalar;
uniform sampler2D uFluidNormal;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldN;
varying vec4 vMeta;
void main() {
vec3 N = normalize(vWorldN);
vec3 V = normalize(cameraPosition - vWorldPos);
float edge = pow(max(1e-5, abs(dot(N, V))), 1.75);
vec2 fUv = clamp(vec2((vWorldPos.x + 12.0) / 24.0, (vWorldPos.z + 13.0) / 17.0), vec2(0.01), vec2(0.99));
vec4 cfd = texture2D(uFluidScalar, fUv);
vec3 cfdN = texture2D(uFluidNormal, fUv).xyz * 2.0 - 1.0;
float fogBand = 1.0 - smoothstep(0.2, 9.2, vWorldPos.y);
float cfdFog = 0.54 + clamp(cfd.r * 0.56 + cfd.g * 0.42 + cfd.b * 0.34, 0.0, 1.25) * (0.48 + fogBand * 0.88);
float heightFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.68, 0.99, vUv.y)) * (0.42 + 0.58 * (1.0 - fogBand * 0.35));
float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vMeta.x * 0.85 + 0.06, 0.02, 0.98), 0.5)).r;
float rowWave = 0.58 + 0.42 * sin(uTime * 1.45 - vMeta.y * 4.2 + vMeta.x * 2.8);
float isCyan = smoothstep(0.35, 0.65, fract(vMeta.x * 3.0 + vMeta.y * 2.0) + (uCentroid - 0.5) * 0.25);
vec3 amberCol = vec3(1.26, 0.72, 0.24);
vec3 cyanCol = vec3(0.20, 0.90, 1.38);
vec3 col = mix(amberCol, cyanCol, isCyan);
float wisp = 0.76 + 0.42 * clamp(cfdN.x * 0.5 + cfdN.y * 0.5 + 0.5, 0.0, 1.0);
float intensity = edge * heightFade * cfdFog * wisp * rowWave * (0.30 + spec * 0.54 + uEnergy * 0.20 + uTransient * 0.42);
gl_FragColor = vec4(clamp(col * intensity * 1.28, vec3(0.0), vec3(2.4)), clamp(intensity, 0.0, 0.60));
}`})),MQ=new Q.InstancedMesh(e,SQ,C);MQ.frustumCulled=!1,F.add(MQ);let uQ={uFluidScalar:{value:x.scalarTexture},uFluidNormal:{value:x.normalTexture},uTime:{value:0},uEnergy:{value:0.45}},dQ=w(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:uQ,vertexShader:`varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform sampler2D uFluidScalar;
uniform sampler2D uFluidNormal;
uniform float uTime;
uniform float uEnergy;
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
vec4 cfd = texture2D(uFluidScalar, clamp(vUv, vec2(0.01), vec2(0.99)));
vec3 n = texture2D(uFluidNormal, clamp(vUv, vec2(0.01), vec2(0.99))).xyz * 2.0 - 1.0;
vec2 edgeD = abs(vUv - 0.5) * 2.0;
float borderFade = 1.0 - smoothstep(0.36, 1.0, max(edgeD.x, edgeD.y));
float density = clamp(cfd.r * 0.62 + cfd.g * 0.52 + cfd.b * 0.40, 0.0, 1.35) * borderFade;
vec3 col = mix(vec3(1.12, 0.64, 0.22), vec3(0.22, 0.88, 1.38), clamp(cfd.b * 0.95 + 0.30 + n.x * 0.28, 0.0, 1.0));
float a = density * (0.34 + uEnergy * 0.22);
gl_FragColor = vec4(clamp(col * a * 1.24, vec3(0.0), vec3(2.8)), clamp(a, 0.0, 0.64));
}`})),yQ=w(new Q.PlaneGeometry(24,17,1,1));yQ.rotateX(-Math.PI*0.5);let oQ=new Q.Mesh(yQ,dQ);oQ.position.set(0,0.55,-4.5);let Z0=new Q.Mesh(yQ,dQ);Z0.position.set(0,1.55,-4.5),F.add(oQ,Z0);let bQ=new Q.Vector3(0,3.65,-4.5),X0=0.45,iQ=0.35,xQ=0.25,YQ=1;return{id:"fog-matrix",scaleTier:V0.TIER_1_COSMIC,vFovDeg:46,exposure:1,chromatic:0.0009,vignette:0.24,grain:0.013,bloom:{strength:0.28,radius:0.28,threshold:1.32},cameraConfig:{baseDist:16.5,heroHalfWidth:9.2,margin:1.12,minFactor:0.88,maxFactor:1.45},getFluidTelemetry:()=>x.getTelemetry(),getFluidDebugTexture:()=>x.velocityTexture,getSceneMetrics:()=>({heroType:"volumetric-fog-matrix",beamCount:C,usesFluidSolver:!0,usesPlanarReflection:!0,usesVolumetricStrata:!0,usesDiegeticEq:!0}),warmup(KQ,fQ=48,lQ=null,sQ={}){if(!KQ)return;x.syncBudget(KQ,{aspect:1.4,qualityTier:sQ.qualityTier??0,isSoftwareGl:Boolean(sQ.isSoftwareGl)});let $0=lQ?.bass??0.52,aQ=lQ?.mid??0.4,OQ=lQ?.high??0.3;x.warmup(KQ,Math.max(36,fQ),(jQ,mQ,GQ,r)=>{d(r+1,$0,aQ,OQ,1)},0.016666666666666666),a.uFluidScalar.value=x.scalarTexture,a.uFluidNormal.value=x.normalTexture,uQ.uFluidScalar.value=x.scalarTexture,uQ.uFluidNormal.value=x.normalTexture},preRender(KQ,fQ,{qualityTier:lQ=0,isSoftwareGl:sQ=!1,dt:$0=0.016666666666666666,time:aQ=0}={}){if(x.syncBudget(KQ,{aspect:1.4,qualityTier:lQ,isSoftwareGl:sQ}))x.warmup(KQ,sQ?32:44,(jQ,mQ,GQ,r)=>{d(r+1,Math.max(0.45,X0),Math.max(0.35,iQ),Math.max(0.25,xQ),YQ)},0.016666666666666666);x.step(KQ,$0,aQ),a.uFluidScalar.value=x.scalarTexture,a.uFluidNormal.value=x.normalTexture,uQ.uFluidScalar.value=x.scalarTexture,uQ.uFluidNormal.value=x.normalTexture,X.render(KQ,F,fQ,L,{qualityTier:lQ,isSoftwareGl:sQ})},update({ballistics:KQ,camera:fQ,yaw:lQ,pitch:sQ,aspect:$0,audioTextures:aQ,stageRig:OQ=0,ballisticsMode:jQ="precision",pointer:mQ=null}){let GQ=KQ.punchGroove??KQ.subBass??KQ.bass??0,r=KQ.fastTransient??KQ.spectralFlux??0,BQ=KQ.macroEnvelope??KQ.energy??0,AQ=KQ.bands64;if(X0=GQ,iQ=KQ.mid,xQ=KQ.high,YQ=jQ==="fast"?1.15:jQ==="smooth"?0.8:1,d(KQ.simTime,GQ,KQ.mid+r*0.45,KQ.high,YQ),mQ&&mQ.active>0.01)x.setPointerWake({x:mQ.u,y:mQ.v,dx:mQ.du*18,dy:mQ.dv*18,radius:0.065,active:Math.min(0.85,mQ.active),dyeR:1.1,dyeG:1,dyeB:1.2,dyeA:0.9});let VQ=0;for(let t=0;t<E;t++)for(let HQ=0;HQ<y;HQ++){let tQ=(HQ-(y-1)*0.5)*2.85,nQ=-10.2+t*3,WQ=AQ&&AQ.length>=C?AQ[Math.min(AQ.length-1,VQ)]||0:BQ,RQ=KQ.simTime*(0.95+r*0.45)+HQ*0.58+t*0.42,J0=Math.sin(RQ)*(0.16+WQ*0.24+r*0.16),TQ=Math.cos(RQ*0.82+t*0.65)*(0.12+GQ*0.18+WQ*0.12);zQ.set(tQ,s-0.18,nQ),H.setFromAxisAngle(pQ.set(1,0,0),TQ),UQ.setFromAxisAngle(o.set(0,0,1),J0),H.multiply(UQ);let Q0=0.88+WQ*0.26+r*0.16;P.set(Q0,1,Q0),PQ.compose(zQ,H,P),MQ.setMatrixAt(VQ,PQ),VQ++}if(MQ.instanceMatrix.needsUpdate=!0,a.uTime.value=KQ.simTime,a.uEnergy.value=BQ,a.uTransient.value=Math.min(1.5,r),a.uCentroid.value=KQ.spectralCentroid??0.5,aQ?.spectrumTex)a.uAudioSpectrumTex.value=aQ.spectrumTex;if(uQ.uTime.value=KQ.simTime,uQ.uEnergy.value=BQ+r*0.35,OQ===1)g.intensity=0.28,c.intensity=1.85,h.intensity=1.65;else if(OQ===2)c.color.setHex(16007006),h.color.setHex(3718648);else if(OQ===3)g.intensity=0.08,c.intensity=0.45,h.intensity=0.45;else c.color.setHex(16757852),h.color.setHex(4114687),g.intensity=0.84,c.intensity=1.85,h.intensity=1.75;JQ.intensity=16+GQ*14+r*8,n.intensity=16+KQ.high*12+r*10,q.uniforms.uTime.value=KQ.simTime,q.uniforms.uAudioEnergy.value=BQ,q.uniforms.uHighShimmer.value=Math.min(1.2,KQ.high+r*0.5),Z.uniforms.uTime.value=KQ.simTime,Z.uniforms.uAudioEnergy.value=BQ;let kQ=D($0,{heroHalfWidth:9.6,heroHalfHeight:5.2,vFovDeg:46,minDist:15.2,maxDist:23.8}),hQ=Math.sin(KQ.slowTime*0.14)*0.14+lQ*0.4,N=3.85+Math.sin(KQ.slowTime*0.1)*0.25+sQ*2;return fQ.position.set(Math.sin(hQ)*kQ.distance,N,-4.5+Math.cos(hQ)*kQ.distance),fQ.lookAt(bQ),{heatShimmer:0,shockStrength:0}},dispose(){p.forEach((KQ)=>KQ.dispose?.())}}}function S(F,v,M={}){let p=[],w=(jQ)=>{return p.push(jQ),jQ},f=M.renderer||null,l=M.hdrFloatSupported!==!1;F.background=new Q.Color(263950),F.fog=new Q.FogExp2(329745,0.017),F.environment=v.envRT.texture;let x=w(new wQ(f,{profile:"ocean",aspect:1.8,qualityTier:M.qualityTier??0,isSoftwareGl:Boolean(M.isSoftwareGl),baseVelHeight:144,dyeMultiplier:1.8,jacobiIterations:16})),d=(jQ,mQ,GQ,r,BQ=1)=>{let AQ=(1.35+mQ*1.15)*BQ,VQ=(0.45+GQ*0.65+r*0.55)*BQ;x.resetEmitters(),x.setEmitter(0,{x:0.08,y:0.5+0.015*Math.sin(jQ*6),radius:0.068,fx:2.35*AQ,fy:Math.sin(jQ*8.2)*0.25*VQ,temp:1.55+mQ*0.75,dyeR:1.55,dyeG:0.92,dyeB:0.42,dyeA:1.1,active:1}),x.setEmitter(1,{x:0.2,y:0.6,radius:0.045,fx:1.55*AQ,fy:(0.28+Math.sin(jQ*7.5)*0.32)*VQ,temp:0.85,dyeR:0.45,dyeG:0.95,dyeB:1.45,dyeA:0.85,active:1}),x.setEmitter(2,{x:0.2,y:0.4,radius:0.045,fx:1.55*AQ,fy:-(0.28+Math.cos(jQ*7.1)*0.32)*VQ,temp:0.85,dyeR:0.45,dyeG:0.95,dyeB:1.45,dyeA:0.85,active:1})},g=new Q.HemisphereLight(5670076,1708556,0.68);F.add(g);let c=new Q.DirectionalLight(14215423,1.55);c.position.set(8,12,10),F.add(c);let h=new Q.PointLight(16745512,22,22,1.55);h.position.set(-2.4,3.9,1.2),F.add(h);let JQ=new Q.PointLight(5023999,16,20,1.55);JQ.position.set(2.2,3.9,1.4),F.add(JQ);let n=w(_Q({yLevel:0,hdrFloatSupported:l,clipBias:0.01})),X=gQ({reflectionTexture:n.texture,textureMatrix:n.textureMatrix,normalMap:v.brushedMetal.normalMap,roughnessMap:v.brushedMetal.roughnessMap,mode:"glacial-water",rippleIntensity:0.015,reflectStrength:0.72,roughnessScale:0.22,distortion:0.002,baseColor:new Q.Color(527122),fogColor:new Q.Color(329745),fogDensity:0.016,accentLightPos:new Q.Vector3(-2.4,3.9,0),accentLightColor:new Q.Color(16747052),secondLightColor:new Q.Color(5023999)});w(X.material);let Z=w(new Q.PlaneGeometry(66,66,1,1));Z.rotateX(-Math.PI*0.5);let z=new Q.Mesh(Z,X.material);F.add(z);let L=w(eQ({type:"street-fog",noise3D:v.noise3D,blueNoise:v.blueNoise,center:[3.5,4,-9.5],size:[28,10,8],density:0.14,steps:18,colorA:new Q.Color(2641538),colorB:new Q.Color(9062430)}));F.add(L.mesh);let q=w(new Q.MeshPhysicalMaterial({color:6055026,roughness:0.28,metalness:0.92,clearcoat:0.3,normalMap:v.brushedMetal.normalMap,normalScale:new Q.Vector2(0.32,0.32),roughnessMap:v.brushedMetal.roughnessMap})),A=w(new Q.MeshPhysicalMaterial({color:5524326,roughness:0.22,metalness:0.94,iridescence:0.85,iridescenceIOR:1.45,normalMap:v.brushedMetal.normalMap,normalScale:new Q.Vector2(0.24,0.24)})),B=w(new Q.MeshStandardMaterial({color:1909552,roughness:0.44,metalness:0.78,normalMap:v.brushedMetal.normalMap,normalScale:new Q.Vector2(0.22,0.22)})),R=w(new Q.MeshStandardMaterial({color:12751432,roughness:0.26,metalness:0.9})),k=new Q.Group;k.position.set(1.2,3.9,-4.6),F.add(k);let T=new Q.Mesh(w(new Q.TorusGeometry(4.35,0.24,18,72)),B),y=new Q.Mesh(w(new Q.TorusGeometry(4.14,0.08,12,72)),R);y.position.z=0.14;for(let jQ of[-3.1,3.1]){let mQ=new Q.Mesh(w(new Q.BoxGeometry(0.42,4.1,0.56)),B);mQ.position.set(jQ,-2.05,-0.15),k.add(mQ)}k.add(T,y);let E={uTime:{value:0},uMach:{value:3.2},uEnergy:{value:0.45},uFluidScalar:{value:x.scalarTexture},uFluidNormal:{value:x.normalTexture},uAudioSpectrumTex:{value:v.noiseLut}},C=w(new Q.ShaderMaterial({uniforms:E,vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uMach;
uniform float uEnergy;
uniform sampler2D uFluidScalar;
uniform sampler2D uFluidNormal;
uniform sampler2D uAudioSpectrumTex;
varying vec2 vUv;
void main() {
vec2 p = vUv * 2.0 - 1.0;
float rad = length(p);
if (rad > 1.0) discard;
float dish = 0.56 + 0.24 * (1.0 - rad * rad);
vec3 baseMirror = vec3(0.22, 0.26, 0.34) * dish;
vec2 jetUv = clamp(vec2(vUv.x * 0.92 + 0.04, (vUv.y - 0.5) * 1.15 + 0.5), vec2(0.01), vec2(0.99));
vec3 cfdN = texture2D(uFluidNormal, jetUv).xyz * 2.0 - 1.0;
vec4 cfdS = texture2D(uFluidScalar, jetUv);
float x = clamp((vUv.x - 0.02) / 0.92, 0.0, 1.0);
float y = (vUv.y - 0.5) * 2.0;
float beta = sqrt(max(0.25, uMach * uMach - 1.0));
float waveK = 38.0 / max(1.0, beta * 0.62);
float jetWidth = 0.16 + x * 0.16;
float inJet = exp(-pow(y / jetWidth, 4.0)) * smoothstep(0.0, 0.06, x) * smoothstep(0.96, 0.66, x);
float spec = texture2D(uAudioSpectrumTex, vec2(clamp(x * 0.85 + 0.05, 0.02, 0.98), 0.5)).r;
float obliqueA = sin(x * waveK - abs(y) * waveK * beta * 0.42 - uTime * 2.4);
float obliqueB = cos(x * waveK * 0.5 + abs(y) * waveK * beta * 0.26);
float knifeEdge = (obliqueA * 0.68 + obliqueB * 0.26) * inJet * (0.62 + spec * 0.48)
+ cfdN.y * (0.58 + cfdS.b * 0.42) * smoothstep(0.46, 0.06, abs(y));
vec3 brightWave = vec3(0.86, 0.94, 1.06) * max(0.0, knifeEdge) * 0.62;
vec3 darkWave = vec3(0.14, 0.17, 0.24) * max(0.0, -knifeEdge) * 0.78;
vec3 warmComp = vec3(0.72, 0.42, 0.16) * max(0.0, obliqueA) * inJet * (0.14 + uEnergy * 0.16);
float crossH = exp(-abs(y) * 220.0) * 0.16;
float crossV = exp(-abs(p.x) * 220.0) * 0.16;
float ringTick = exp(-abs(rad - 0.72) * 180.0) * 0.10;
vec3 col = max(vec3(0.02), baseMirror + brightWave - darkWave + warmComp + vec3(0.36, 0.58, 0.78) * (crossH + crossV + ringTick));
col *= smoothstep(1.0, 0.95, rad);
gl_FragColor = vec4(col, 1.0);
}`})),s=new Q.Mesh(w(new Q.CircleGeometry(4.12,72)),C);s.position.z=0.04,k.add(s);let qQ=new Q.Group;qQ.position.set(-5.65,3.9,0),F.add(qQ);let QQ=[new Q.Vector2(1.42,-2.6),new Q.Vector2(1.38,-1.6),new Q.Vector2(1.02,-0.65),new Q.Vector2(0.72,0),new Q.Vector2(0.88,0.72),new Q.Vector2(1.08,1.48),new Q.Vector2(0.98,1.48),new Q.Vector2(0.68,0)],O=w(new Q.LatheGeometry(QQ,44));O.rotateZ(-Math.PI*0.5);let m=new Q.Mesh(O,q);qQ.add(m);let i=new Q.Mesh(w(new Q.CylinderGeometry(1.12,1.02,0.85,32,1,!0)),A);i.rotation.z=-Math.PI*0.5,i.position.x=1.05,qQ.add(i);for(let jQ of[-1.8,-0.8,0.05,0.65]){let mQ=jQ<-0.5?1.44:jQ<0.3?0.92:1.06,GQ=new Q.Mesh(w(new Q.TorusGeometry(mQ,0.068,12,36)),R);GQ.rotation.y=Math.PI*0.5,GQ.position.x=jQ,qQ.add(GQ)}let e=new Q.Mesh(w(new Q.BoxGeometry(1.6,5.4,3.8)),B);e.position.set(-2.7,-1.2,0);let XQ=new Q.Mesh(w(new Q.BoxGeometry(1.1,3.9,1.6)),B);XQ.position.set(-1.1,-1.95,0),qQ.add(e,XQ);let $Q=w(new Q.CylinderGeometry(0.036,0.036,1.65,10));for(let jQ=0;jQ<8;jQ++){let mQ=jQ/8*Math.PI*2,GQ=new Q.Mesh($Q,R);GQ.rotation.z=Math.PI*0.5+0.12,GQ.position.set(0.35,Math.cos(mQ)*1.18,Math.sin(mQ)*1.18),qQ.add(GQ)}let a=9.1,ZQ=w(new Q.CylinderGeometry(0.92,0.84,a,40,48,!0));ZQ.rotateZ(-Math.PI*0.5),ZQ.translate(a*0.5,0,0);let IQ={uTime:{value:0},uMach:{value:3.2},uEnergy:{value:0.48},uCentroid:{value:0.5},uFluidScalar:{value:x.scalarTexture},uAudioSpectrumTex:{value:v.noiseLut}},SQ=w(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:IQ,vertexShader:`uniform float uTime;
uniform float uMach;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldN;
void main() {
vUv = uv;
float x = uv.y;
float beta = sqrt(max(0.3, uMach * uMach - 1.0));
float cellWave = sin(x * (28.0 / max(1.0, beta * 0.56)) - uTime * 3.5);
vec3 p = position;
float radialPinch = 1.0 + cellWave * 0.12 * exp(-x * 1.5);
p.yz *= radialPinch;
vec4 wp = modelMatrix * vec4(p, 1.0);
vWorldPos = wp.xyz;
vWorldN = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uMach;
uniform float uEnergy;
uniform float uCentroid;
uniform sampler2D uFluidScalar;
uniform sampler2D uAudioSpectrumTex;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldN;
void main() {
vec3 N = normalize(vWorldN);
vec3 V = normalize(cameraPosition - vWorldPos);
float coreAlign = pow(abs(dot(N, V)), 1.65);
float x = vUv.y;
float beta = sqrt(max(0.3, uMach * uMach - 1.0));
float freq = 38.0 / max(1.1, beta * 0.60);
vec4 cfd = texture2D(uFluidScalar, clamp(vec2(x * 0.92 + 0.04, 0.5 + (vWorldPos.y - 3.9) * 0.25), vec2(0.01), vec2(0.99)));
float spec = texture2D(uAudioSpectrumTex, vec2(clamp(x * 0.8 + 0.05, 0.02, 0.98), 0.5)).r;
float diamondPhase = 0.5 + 0.5 * cos(x * freq - 0.4);
float diamond = pow(diamondPhase, 5.4) * exp(-x * 1.65);
float outerPlasma = exp(-x * 2.15) * (0.24 + cfd.r * 0.18 + spec * 0.20);
vec3 afterburnerAmber = vec3(1.32, 0.62, 0.16);
vec3 ionizedBlue = vec3(0.34, 0.72, 1.56);
vec3 coreWhiteGold = vec3(1.48, 1.18, 0.74);
vec3 col = mix(ionizedBlue, afterburnerAmber, smoothstep(0.28, 0.88, diamond + (1.0 - uCentroid) * 0.25)) * outerPlasma
+ mix(afterburnerAmber, coreWhiteGold, pow(diamond, 1.8)) * diamond * (0.76 + uEnergy * 0.48 + spec * 0.30);
float tailFade = smoothstep(0.98, 0.64, x) * smoothstep(0.0, 0.04, x);
float alpha = clamp((outerPlasma * 0.44 + diamond * 0.72) * coreAlign * tailFade, 0.0, 0.72);
gl_FragColor = vec4(col * coreAlign * tailFade, alpha);
}`})),MQ=new Q.Mesh(ZQ,SQ);MQ.position.set(-4.18,3.9,0),F.add(MQ);let uQ=6,dQ=w(new Q.OctahedronGeometry(0.46,0));dQ.scale(1.52,0.36,0.36);let yQ=w(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uEnergy:{value:0.48},uCentroid:{value:0.5}},vertexShader:`attribute float aDecay;
varying float vDecay;
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
vDecay = aDecay;
vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vWorldN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uEnergy;
uniform float uCentroid;
varying float vDecay;
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
vec3 N = normalize(vWorldN);
vec3 V = normalize(cameraPosition - vWorldPos);
float core = pow(abs(dot(N, V)), 1.35);
float edge = pow(1.0 - abs(dot(N, V)), 1.8);
vec3 col = mix(vec3(1.38, 0.76, 0.24), vec3(0.54, 0.96, 1.62), edge * 0.65 + uCentroid * 0.35);
float amp = vDecay * (core * 0.75 + edge * 0.42) * (0.48 + uEnergy * 0.36);
gl_FragColor = vec4(col * amp * 1.05, clamp(amp, 0.0, 0.68));
}`})),oQ=new Float32Array(uQ);for(let jQ=0;jQ<uQ;jQ++)oQ[jQ]=Math.exp(-jQ*0.3);dQ.setAttribute("aDecay",new Q.InstancedBufferAttribute(oQ,1));let Z0=new Q.InstancedMesh(dQ,yQ,uQ);Z0.frustumCulled=!1,F.add(Z0);let bQ=M.renderer?w(new Y0(M.renderer,{phosphor:"P11",traceMode:rQ.DUAL_TRACE,fboSize:512,segments:256,gain:1.14})):null,X0=new Q.Group;X0.position.set(4.55,1.48,2.35),X0.rotation.y=-0.38,X0.scale.setScalar(0.82),F.add(X0);let iQ=new Q.Mesh(w(new Q.BoxGeometry(1.72,1.1,0.8)),B);iQ.position.set(0,-1.25,-0.04);let xQ=new Q.Mesh(w(new Q.BoxGeometry(2.34,1.5,1.08)),B),YQ=new Q.Mesh(w(new Q.BoxGeometry(2.08,1.22,0.12)),R);YQ.position.set(0,0.04,0.52);let KQ=w(new Q.MeshBasicMaterial({map:bQ?bQ.texture:v.cloudSpriteA,color:new Q.Color(1.06,1.18,1.38)})),fQ=new Q.Mesh(w(new Q.PlaneGeometry(1.9,1.04)),KQ);fQ.position.set(0,0.04,0.59),X0.add(iQ,xQ,YQ,fQ);let lQ=new Q.Vector3(0.45,3.65,-0.4),sQ=0.48,$0=0.36,aQ=0.28,OQ=1;return{id:"schlieren-mach",scaleTier:V0.TIER_2_FLUID,vFovDeg:44,exposure:0.96,chromatic:0.001,vignette:0.26,grain:0.014,bloom:{strength:0.3,radius:0.26,threshold:1.44},cameraConfig:{baseDist:14.5,heroHalfWidth:8.4,margin:1.12,minFactor:0.88,maxFactor:1.46},getFluidTelemetry:()=>x.getTelemetry(),getFluidDebugTexture:()=>x.velocityTexture,getBeamTexture:()=>bQ?bQ.texture:null,getSceneMetrics:()=>({heroType:"schlieren-mach-diamonds",shockDiamondCount:uQ,usesFluidSolver:!0,usesPlanarReflection:!0,usesCrtBeamEngine:Boolean(bQ),usesVolumetricStrata:!0,usesDiegeticEq:!0,beamTelemetry:bQ?bQ.getTelemetry():null}),warmup(jQ,mQ=48,GQ=null,r={}){if(!jQ)return;if(x.syncBudget(jQ,{aspect:1.8,qualityTier:r.qualityTier??0,isSoftwareGl:Boolean(r.isSoftwareGl)}),x.warmup(jQ,Math.max(36,mQ),(BQ,AQ,VQ,kQ)=>{d(kQ+1,GQ?.bass??0.5,GQ?.mid??0.4,GQ?.high??0.3,1)},0.016666666666666666),E.uFluidScalar.value=x.scalarTexture,E.uFluidNormal.value=x.normalTexture,IQ.uFluidScalar.value=x.scalarTexture,bQ&&r.audioTextures?.scopeWaveTex)bQ.warmup(jQ,32,{scopeWaveTex:r.audioTextures.scopeWaveTex,uploadAudioStep:r.uploadAudioStep,audioData:GQ,decayMul:1})},preRender(jQ,mQ,{qualityTier:GQ=0,isSoftwareGl:r=!1,dt:BQ=0.016666666666666666,time:AQ=0,audioTextures:VQ,ballistics:kQ,phosphorDecayMul:hQ=1}={}){if(x.syncBudget(jQ,{aspect:1.8,qualityTier:GQ,isSoftwareGl:r}))x.warmup(jQ,r?32:48,(t,HQ,tQ,nQ)=>{d(nQ+1,Math.max(0.45,sQ),Math.max(0.35,$0),Math.max(0.25,aQ),OQ)},0.016666666666666666);if(x.step(jQ,BQ,AQ),E.uFluidScalar.value=x.scalarTexture,E.uFluidNormal.value=x.normalTexture,IQ.uFluidScalar.value=x.scalarTexture,bQ&&VQ?.scopeWaveTex)bQ.step(jQ,{scopeWaveTex:VQ.scopeWaveTex,dt:BQ,time:AQ,energy:kQ?.energy??0.48,flux:kQ?.spectralFlux??0.16,idleBlend:kQ?.idleBlend??0,decayMul:hQ,sweepPhase:AQ}),KQ.map=bQ.texture;n.render(jQ,F,mQ,z,{qualityTier:GQ,isSoftwareGl:r})},update({ballistics:jQ,camera:mQ,yaw:GQ,pitch:r,aspect:BQ,audioTextures:AQ,stageRig:VQ=0,ballisticsMode:kQ="precision"}){sQ=jQ.bass,$0=jQ.mid,aQ=jQ.high,OQ=kQ==="fast"?1.15:kQ==="smooth"?0.8:1,d(jQ.simTime,jQ.bass,jQ.mid,jQ.high,OQ);let hQ=2.85+jQ.bass*0.85+jQ.energy*0.3,N=1.24+(hQ-2.85)*0.16;for(let nQ=0;nQ<uQ;nQ++){let WQ=-3.35+nQ*N,RQ=(1-nQ*0.115)*(0.9+jQ.energy*0.14);zQ.set(WQ,3.9,0),H.identity(),P.set(RQ*(1+jQ.bass*0.16),RQ,RQ),PQ.compose(zQ,H,P),Z0.setMatrixAt(nQ,PQ)}if(Z0.instanceMatrix.needsUpdate=!0,E.uTime.value=jQ.simTime,E.uMach.value=hQ,E.uEnergy.value=jQ.energy,IQ.uTime.value=jQ.simTime,IQ.uMach.value=hQ,IQ.uEnergy.value=jQ.energy,IQ.uCentroid.value=jQ.spectralCentroid??0.5,yQ.uniforms.uEnergy.value=jQ.energy,yQ.uniforms.uCentroid.value=jQ.spectralCentroid??0.5,AQ?.spectrumTex)E.uAudioSpectrumTex.value=AQ.spectrumTex,IQ.uAudioSpectrumTex.value=AQ.spectrumTex;if(VQ===1)g.intensity=0.44,c.intensity=2.25;else if(VQ===2)c.color.setHex(6333946);else if(VQ===3)g.intensity=0.14,c.intensity=0.5;else c.color.setHex(14215423),g.intensity=0.82,c.intensity=1.85;h.intensity=9.5+jQ.bass*7.5+jQ.coreFlash*4.5,JQ.intensity=8.5+jQ.high*7.5,L.uniforms.uTime.value=jQ.simTime,L.uniforms.uAudioEnergy.value=jQ.energy,L.uniforms.uHighShimmer.value=jQ.high,X.uniforms.uTime.value=jQ.simTime,X.uniforms.uAudioEnergy.value=jQ.energy;let t=D(BQ,{heroHalfWidth:8.6,heroHalfHeight:4.8,vFovDeg:44,minDist:13.2,maxDist:20.6}),HQ=Math.sin(jQ.slowTime*0.15)*0.1+GQ*0.38,tQ=3.85+Math.sin(jQ.slowTime*0.1)*0.28+r*2.2;return mQ.position.set(0.45+Math.sin(HQ)*t.distance,tQ,Math.cos(HQ)*t.distance),mQ.lookAt(lQ),{heatShimmer:0,shockStrength:0,schlierenStrength:0.0022+jQ.energy*0.0018,schlierenAxisY:0.52}},dispose(){p.forEach((jQ)=>jQ.dispose?.())}}}function _(F,v,M={}){let p=[],w=(ZQ)=>{return p.push(ZQ),ZQ},f=M.hdrFloatSupported!==!1;F.background=new Q.Color(1446436),F.fog=new Q.FogExp2(1906474,0.0082),F.environment=v.envRT.texture;let l=w(cQ({preset:"alpenglow",sunElevationDeg:4.2,sunAzimuthDeg:180,turbidity:4.2,rayleigh:1.9,mieCoefficient:0.011,exposure:0.72}));F.add(l.mesh);let x=new Q.HemisphereLight(7167136,2497044,0.82);F.add(x);let d=new Q.DirectionalLight(16753746,2.25);d.position.set(0,6.5,-45),F.add(d);let g=w(_Q({yLevel:0,hdrFloatSupported:f,clipBias:0.01})),c=gQ({reflectionTexture:g.texture,textureMatrix:g.textureMatrix,normalMap:v.desertSand.normalMap,roughnessMap:v.desertSand.roughnessMap,mode:"glacial-water",rippleIntensity:0.24,reflectStrength:1.15,roughnessScale:0.12,distortion:0.011,baseColor:new Q.Color(1117724),fogColor:new Q.Color(2760500),fogDensity:0.0075,accentLightPos:new Q.Vector3(0,5.5,-40),accentLightColor:new Q.Color(16751690),secondLightColor:new Q.Color(7231132)});w(c.material);let h=w(new Q.PlaneGeometry(240,180,1,1));h.rotateX(-Math.PI*0.5);let JQ=new Q.Mesh(h,c.material);JQ.position.set(0,0,-32),F.add(JQ);let n=w(eQ({type:"valley-clouds",noise3D:v.noise3D,blueNoise:v.blueNoise,center:[0,2,-34],size:[98,5.5,22],density:0.22,steps:18,colorA:new Q.Color(5390966),colorB:new Q.Color(16753756)}));F.add(n.mesh);let X=w(new Q.MeshStandardMaterial({color:1840936,roughness:0.94,metalness:0.02})),Z=w(new Q.MeshStandardMaterial({color:723474,roughness:0.92,metalness:0.02})),z=w(new Q.PlaneGeometry(260,14,160,10)),L=z.attributes.position;for(let ZQ=0;ZQ<L.count;ZQ++){let IQ=L.getX(ZQ),SQ=L.getY(ZQ),MQ=Math.max(0,(SQ+7)/14),uQ=Math.sin(IQ*0.038+0.7)*1.9+Math.cos(IQ*0.088)*0.95+Math.sin(IQ*0.19)*0.35,dQ=1-0.62*Math.exp(-Math.pow(IQ/40,2));L.setY(ZQ,SQ+(2.6+uQ)*MQ*dQ-4.2)}z.computeVertexNormals();let q=new Q.Mesh(z,X);q.position.set(0,0.85,-82),F.add(q);let A=w(new Q.CylinderGeometry(8.5,11,0.65,24)),B=new Q.Mesh(A,Z);B.scale.set(1.5,1,0.68),B.position.set(-17.8,-0.04,-5.8);let R=new Q.Mesh(A,Z);R.scale.set(1.5,1,0.68),R.position.set(17.8,-0.04,-6.2),F.add(B,R);let k=240,T=w(new Q.CylinderGeometry(0.012,0.036,2.3,5));T.translate(0,1.15,0);let y=new Q.InstancedMesh(T,Z,k),E=W(60401);for(let ZQ=0;ZQ<k;ZQ++){let SQ=(ZQ<k/2?-1:1)*(8.8+E()*14.5),MQ=-10.5+E()*10,uQ=0.75+E()*1.25;zQ.set(SQ,-0.05,MQ),H.setFromAxisAngle(pQ.set(0,0,1),(E()-0.5)*0.28),P.set(1,uQ,1),PQ.compose(zQ,H,P),y.setMatrixAt(ZQ,PQ)}y.instanceMatrix.needsUpdate=!0,F.add(y);let C=4200,s=new Float32Array([0,0.02,0.16,0,0,-0.1,-0.46,0.04,-0.06,0,0.02,0.16,0.46,0.04,-0.06,0,0,-0.1,-0.06,0,-0.1,0.06,0,-0.1,0,0.05,0.24,-0.11,-0.01,-0.28,0.11,-0.01,-0.28,0,0.01,-0.06]),qQ=w(new Q.BufferGeometry);qQ.setAttribute("position",new Q.BufferAttribute(s,3)),qQ.computeVertexNormals();let QQ=W(60499),O=new Float32Array(C*4),m=new Float32Array(C*3);for(let ZQ=0;ZQ<C;ZQ++){let IQ=ZQ%3,SQ=ZQ*0.61803398875%1*Math.PI*2,MQ=(QQ()-0.5)*2;O[ZQ*4]=SQ,O[ZQ*4+1]=MQ,O[ZQ*4+2]=IQ,O[ZQ*4+3]=7.5+QQ()*4.5;let uQ=QQ()*Math.PI*2,dQ=Math.pow(QQ(),0.55);m[ZQ*3]=Math.cos(uQ)*dQ,m[ZQ*3+1]=Math.sin(uQ)*dQ,m[ZQ*3+2]=(QQ()-0.5)*2}qQ.setAttribute("aBirdSeed",new Q.InstancedBufferAttribute(O,4)),qQ.setAttribute("aBirdOffset",new Q.InstancedBufferAttribute(m,3));let i={uTime:{value:0},uSlowTime:{value:0},uEnergy:{value:0.45},uBass:{value:0.4},uFlux:{value:0.2},uAudioSpectrumTex:{value:v.noiseLut},uSunDir:{value:new Q.Vector3(0,0.14,-1).normalize()}},e=w(new Q.ShaderMaterial({side:Q.DoubleSide,uniforms:i,vertexShader:`attribute vec4 aBirdSeed;
attribute vec3 aBirdOffset;
uniform float uTime;
uniform float uSlowTime;
uniform float uEnergy;
uniform float uBass;
uniform float uFlux;
uniform sampler2D uAudioSpectrumTex;
varying float vRim;
varying float vDensity;
varying float vWing;
vec3 evalRibbon(float sPhase, float u, float strand, float t, float spec) {
float x = sin(sPhase) * 14.5 + sin(sPhase * 2.0 + t * 0.34) * 3.6 + cos(strand * 2.1 + t * 0.22) * 2.4;
float y = 9.4 + cos(sPhase * 1.5 - t * 0.28) * 2.8 + sin(u * 3.0 + t * 0.85) * (0.85 + spec * 1.35);
float z = -17.5 + cos(sPhase) * 6.8 + sin(sPhase * 2.0 - t * 0.24) * 3.0;
return vec3(x, y, z);
}
void main() {
float u = aBirdSeed.x;
float strand = aBirdSeed.z;
float wingFreq = aBirdSeed.w;
float spec = texture2D(uAudioSpectrumTex, vec2(clamp(fract(u / 6.28318), 0.03, 0.97), 0.5)).r;
float sPhase = u + uSlowTime * (0.58 + uEnergy * 0.24) + strand * 2.094;
vec3 p0 = evalRibbon(sPhase, u, strand, uSlowTime, spec);
vec3 p1 = evalRibbon(sPhase + 0.04, u + 0.02, strand, uSlowTime, spec);
vec3 fwd = normalize(p1 - p0 + vec3(0.0001, 0.0, 0.0));
vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
vec3 up = cross(fwd, right);
float wavePinch = 0.58 + 0.88 * pow(0.5 + 0.5 * sin(u * 2.0 - uSlowTime * 1.15 + strand * 1.4), 1.5);
float ribbonW = (1.85 + uBass * 0.65) * wavePinch;
float ribbonH = (1.15 + uEnergy * 0.45) * wavePinch;
vec3 center = p0
+ right * (aBirdOffset.x * ribbonW)
+ up * (aBirdOffset.y * ribbonH)
+ fwd * (aBirdOffset.z * 0.85);
vec3 lp = position * (0.31 + 0.14 * fract(u * 13.7));
float wingSpan = abs(position.x);
float flap = sin(uTime * wingFreq + u * 9.0 + uFlux * 4.0) * 0.26;
lp.y += wingSpan * flap;
vWing = wingSpan;
vec3 worldPos = center + right * lp.x + up * lp.y + fwd * lp.z;
vec3 toSun = normalize(vec3(0.28, 0.14, -1.0));
vec3 V = normalize(cameraPosition - worldPos);
vRim = pow(max(0.0, dot(-V, toSun)), 4.0) * smoothstep(0.18, 0.46, wingSpan);
vDensity = 1.0 - clamp(wavePinch * 0.5, 0.0, 0.8);
gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}`,fragmentShader:`precision highp float;
varying float vRim;
varying float vDensity;
varying float vWing;
void main() {
vec3 plumage = mix(vec3(0.012, 0.012, 0.022), vec3(0.032, 0.028, 0.048), vDensity);
vec3 sunsetRim = vec3(0.95, 0.48, 0.18) * vRim * (0.45 + vWing * 0.85);
gl_FragColor = vec4(plumage + sunsetRim, 1.0);
}`})),XQ=new Q.InstancedMesh(qQ,e,C),$Q=new Q.Matrix4;for(let ZQ=0;ZQ<C;ZQ++)XQ.setMatrixAt(ZQ,$Q);XQ.instanceMatrix.needsUpdate=!0,XQ.frustumCulled=!1,F.add(XQ);let a=new Q.Vector3(0,6.4,-17.5);return{id:"starling-murmuration",scaleTier:V0.TIER_2_FLUID,vFovDeg:46,exposure:0.96,chromatic:0.0009,vignette:0.26,grain:0.014,bloom:{strength:0.24,radius:0.26,threshold:1.48},cameraConfig:{baseDist:16.5,heroHalfWidth:11.5,margin:1.1,minFactor:0.88,maxFactor:1.45},getSceneMetrics:()=>({heroType:"starling-murmuration-flock",birdCount:C,usesAtmosphereSky:!0,usesPlanarReflection:!0,usesVolumetricStrata:!0,usesDiegeticEq:!0}),preRender(ZQ,IQ,{qualityTier:SQ=0,isSoftwareGl:MQ=!1}={}){g.render(ZQ,F,IQ,JQ,{qualityTier:SQ,isSoftwareGl:MQ})},update({ballistics:ZQ,camera:IQ,yaw:SQ,pitch:MQ,aspect:uQ,audioTextures:dQ,stageRig:yQ=0}){if(i.uTime.value=ZQ.simTime,i.uSlowTime.value=ZQ.slowTime,i.uEnergy.value=ZQ.energy,i.uBass.value=ZQ.bass,i.uFlux.value=ZQ.spectralFlux??0.2,dQ?.spectrumTex)i.uAudioSpectrumTex.value=dQ.spectrumTex;if(yQ===1)d.intensity=2.85,x.intensity=0.56;else if(yQ===2)d.color.setHex(16739211);else if(yQ===3)d.intensity=1.05,x.intensity=0.26;else d.color.setHex(16753746),d.intensity=2.25,x.intensity=0.82;l.uniforms.uTime.value=ZQ.simTime,l.uniforms.uAudioGlow.value=ZQ.bass*0.45,n.uniforms.uTime.value=ZQ.simTime,n.uniforms.uAudioEnergy.value=ZQ.energy,n.uniforms.uHighShimmer.value=ZQ.high,c.uniforms.uTime.value=ZQ.simTime,c.uniforms.uAudioEnergy.value=ZQ.energy;let oQ=D(uQ,{heroHalfWidth:11,heroHalfHeight:5.8,vFovDeg:46,minDist:14,maxDist:22.5}),Z0=Math.sin(ZQ.slowTime*0.12)*0.12+SQ*0.36,bQ=3.25+Math.sin(ZQ.slowTime*0.09)*0.28+MQ*2;return IQ.position.set(Math.sin(Z0)*oQ.distance,bQ,-14.5+Math.cos(Z0)*oQ.distance),IQ.lookAt(a),LQ(zQ.set(0,0.08,-1),IQ,I),{heatShimmer:0,shockStrength:0,godRayX:I.x,godRayY:I.y,godRayStrength:I.visibility*(0.14+ZQ.bass*0.1),godRayColor:16756322,godRayDecay:0.9}},dispose(){p.forEach((ZQ)=>ZQ.dispose?.())}}}function G(F,v,M={}){let p=[],w=(YQ)=>{return p.push(YQ),YQ},f=M.hdrFloatSupported!==!1;F.background=new Q.Color(395277),F.fog=new Q.FogExp2(526864,0.016),F.environment=v.envRT.texture;let l=w(cQ({preset:"alpenglow",sunElevationDeg:14,sunAzimuthDeg:215,turbidity:3.4,rayleigh:1.4,mieCoefficient:0.012,exposure:1.12,sunIntensity:2.2}));F.add(l.mesh);let x=new Q.HemisphereLight(7111850,3878175,0.94);F.add(x);let d=new Q.DirectionalLight(16761458,2.85);d.position.set(-14,22,-6),F.add(d);let g=new Q.PointLight(16755276,22,30,1.45);g.position.set(1.2,4.4,-2.5),F.add(g);let c=new Q.PointLight(16758882,18,28,1.45);c.position.set(2.2,3.8,-11.5),F.add(c);let h=w(_Q({yLevel:0,hdrFloatSupported:f,clipBias:0.01})),JQ=gQ({reflectionTexture:h.texture,textureMatrix:h.textureMatrix,normalMap:v.brutalistConcrete.normalMap,roughnessMap:v.brutalistConcrete.roughnessMap,mode:"glacial-water",rippleIntensity:0.02,reflectStrength:0.96,roughnessScale:0.12,distortion:0.0025,baseColor:new Q.Color(395278),fogColor:new Q.Color(592658),fogDensity:0.013,accentLightPos:new Q.Vector3(0,8,-6),accentLightColor:new Q.Color(16760424),secondLightColor:new Q.Color(5402264)});w(JQ.material);let n=w(new Q.PlaneGeometry(66,76,1,1));n.rotateX(-Math.PI*0.5);let X=new Q.Mesh(n,JQ.material);X.position.set(0,0,-6),F.add(X);let Z=w(eQ({type:"street-fog",noise3D:v.noise3D,blueNoise:v.blueNoise,center:[0,2.8,-12],size:[32,9,14],density:0.22,steps:18,colorA:new Q.Color(3558254),colorB:new Q.Color(14455880)}));F.add(Z.mesh);let z=w(new Q.MeshStandardMaterial({color:7302248,map:v.brutalistConcrete.map,normalMap:v.brutalistConcrete.normalMap,normalScale:new Q.Vector2(1.55,1.55),roughnessMap:v.brutalistConcrete.roughnessMap,roughness:0.86,metalness:0.03})),L=w(new Q.MeshStandardMaterial({color:4606032,map:v.brutalistConcrete.map,normalMap:v.brutalistConcrete.normalMap,normalScale:new Q.Vector2(1.35,1.35),roughnessMap:v.brutalistConcrete.roughnessMap,roughness:0.88,metalness:0.04})),q=w(new Q.BoxGeometry(8.5,0.44,34)),A=new Q.Mesh(q,L);A.position.set(-7.6,0.22,-6);let B=new Q.Mesh(q,L);B.position.set(7.6,0.22,-6),F.add(A,B);let R=w(new Q.BoxGeometry(1.75,13.8,2.15)),k=w(new Q.BoxGeometry(22,1.45,1.85));for(let YQ=0;YQ<7;YQ++){let KQ=4.5-YQ*4.2,fQ=new Q.Mesh(R,z);fQ.position.set(-8.6,6.9,KQ),fQ.rotation.z=-0.055;let lQ=new Q.Mesh(R,z);lQ.position.set(8.6,6.9,KQ),lQ.rotation.z=0.055,F.add(fQ,lQ);let sQ=new Q.Mesh(k,L);sQ.position.set(0,12.8,KQ),F.add(sQ)}let T=new Q.Mesh(w(new Q.BoxGeometry(9.6,15,2.2)),z);T.position.set(-5.7,7.5,-22.5);let y=new Q.Mesh(w(new Q.BoxGeometry(9.6,15,2.2)),z);y.position.set(5.7,7.5,-22.5);let E=new Q.Mesh(w(new Q.BoxGeometry(3.2,3,2.2)),z);E.position.set(0,13.5,-22.5);let C=new Q.Mesh(w(new Q.BoxGeometry(3.8,0.62,2.2)),L);C.position.set(0,0.31,-13.5),F.add(T,y,E,C);let s=w(new Q.BoxGeometry(1.6,15,38)),qQ=new Q.Mesh(s,L);qQ.position.set(-14.5,7.5,-6);let QQ=new Q.Mesh(s,L);QQ.position.set(14.5,7.5,-6),F.add(qQ,QQ);let O=7,m=w(new Q.PlaneGeometry(2.35,17.8,1,1)),i=new Float32Array(O);for(let YQ=0;YQ<O;YQ++)i[YQ]=YQ/(O-1);m.setAttribute("aShaftIdx",new Q.InstancedBufferAttribute(i,1));let e={uTime:{value:0},uEnergy:{value:0.45},uBass:{value:0.4},uAudioSpectrumTex:{value:v.noiseLut},uNoiseLut:{value:v.noiseLut}},XQ=w(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:e,vertexShader:`attribute float aShaftIdx;
varying vec2 vUv;
varying float vIdx;
varying vec3 vWorldPos;
void main() {
vUv = uv;
vIdx = aShaftIdx;
vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:`precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uBass;
uniform sampler2D uAudioSpectrumTex;
uniform sampler2D uNoiseLut;
varying vec2 vUv;
varying float vIdx;
varying vec3 vWorldPos;
void main() {
float xNorm = abs(vUv.x - 0.5) * 2.0;
float core = exp(-xNorm * xNorm * 5.2);
float verticalFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
vec2 dustUv = vec2(vUv.x * 1.4 + vIdx * 0.37, vUv.y * 1.8 - uTime * 0.04);
float wisp = 0.72 + 0.42 * texture2D(uNoiseLut, dustUv).r;
float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vIdx * 0.82 + 0.06, 0.02, 0.98), 0.5)).r;
vec3 goldTop = vec3(1.58, 1.10, 0.56);
vec3 amberBase = vec3(1.08, 0.62, 0.24);
vec3 col = mix(amberBase, goldTop, pow(vUv.y, 0.85));
float amp = core * verticalFade * wisp * (0.28 + spec * 0.34 + uBass * 0.14);
gl_FragColor = vec4(col * amp * 1.24, clamp(amp, 0.0, 0.62));
}`})),$Q=new Q.InstancedMesh(m,XQ,O);for(let YQ=0;YQ<O;YQ++){let KQ=3.2-YQ*4,fQ=-0.35+YQ%2*0.45;zQ.set(fQ,6.8,KQ),H.setFromAxisAngle(pQ.set(0,0,1),0.44),P.set(1,1,1),PQ.compose(zQ,H,P),$Q.setMatrixAt(YQ,PQ)}$Q.instanceMatrix.needsUpdate=!0,$Q.frustumCulled=!1,F.add($Q);let a=w(new Q.PlaneGeometry(3.6,1.85,1,1));a.rotateX(-Math.PI*0.5),a.setAttribute("aShaftIdx",new Q.InstancedBufferAttribute(i,1));let ZQ=w(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:e,vertexShader:`attribute float aShaftIdx;
varying vec2 vUv;
varying float vIdx;
void main() {
vUv = uv;
vIdx = aShaftIdx;
gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`,fragmentShader:`precision highp float;
uniform float uBass;
uniform sampler2D uAudioSpectrumTex;
varying vec2 vUv;
varying float vIdx;
void main() {
vec2 p = (vUv - 0.5) * 2.0;
float glow = exp(-(p.x * p.x * 2.8 + p.y * p.y * 4.5));
float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vIdx * 0.82 + 0.06, 0.02, 0.98), 0.5)).r;
vec3 col = vec3(1.85, 1.24, 0.56) * glow * (0.55 + spec * 0.65 + uBass * 0.25);
gl_FragColor = vec4(col, clamp(glow * 0.72, 0.0, 0.78));
}`})),IQ=new Q.InstancedMesh(a,ZQ,O);for(let YQ=0;YQ<O;YQ++){let KQ=3.2-YQ*4,fQ=2.65+YQ%2*0.45;zQ.set(fQ,0.46,KQ),H.identity(),P.set(1,1,1),PQ.compose(zQ,H,P),IQ.setMatrixAt(YQ,PQ)}IQ.instanceMatrix.needsUpdate=!0,IQ.frustumCulled=!1,F.add(IQ);let SQ=w(new Q.MeshBasicMaterial({color:new Q.Color(1.65,1.18,0.82),transparent:!0,opacity:0.42,blending:Q.AdditiveBlending,depthWrite:!1})),MQ=new Q.Mesh(w(new Q.PlaneGeometry(1.78,12)),SQ);MQ.position.set(0,6.2,-21.2),F.add(MQ);let uQ=6000,dQ=W(60505),yQ=new Float32Array(uQ*3),oQ=new Float32Array(uQ*3);for(let YQ=0;YQ<uQ;YQ++){let KQ=YQ%O,fQ=3.2-KQ*4,lQ=0.6+dQ()*11.2,sQ=-0.35+KQ%2*0.45-(lQ-6.8)*Math.tan(0.44);yQ[YQ*3]=sQ+(dQ()-0.5)*2.4,yQ[YQ*3+1]=lQ,yQ[YQ*3+2]=fQ+(dQ()-0.5)*1.4,oQ[YQ*3]=dQ(),oQ[YQ*3+1]=dQ(),oQ[YQ*3+2]=0.65+dQ()*1.15}let Z0=w(new Q.BufferGeometry);Z0.setAttribute("position",new Q.BufferAttribute(yQ,3)),Z0.setAttribute("aSeed",new Q.BufferAttribute(oQ,3));let bQ={uTime:{value:0},uPixelRatio:{value:1},uFlux:{value:0.2},uEnergy:{value:0.45}},X0=w(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:bQ,vertexShader:`attribute vec3 aSeed;
uniform float uTime;
uniform float uPixelRatio;
uniform float uFlux;
uniform float uEnergy;
varying float vAlpha;
void main() {
vec3 p = position;
p.x += sin(uTime * 0.28 + aSeed.x * 16.0) * 0.28;
p.y += cos(uTime * 0.22 + aSeed.y * 14.0) * 0.24;
vec4 mv = modelViewMatrix * vec4(p, 1.0);
gl_Position = projectionMatrix * mv;
float glint = pow(0.5 + 0.5 * sin(uTime * 1.8 + aSeed.x * 28.0), 2.4);
vAlpha = (0.26 + glint * (0.64 + uFlux * 0.45 + uEnergy * 0.25));
gl_PointSize = clamp((19.0 * aSeed.z * uPixelRatio) / max(1.5, -mv.z), 1.6, 8.8);
}`,fragmentShader:`precision highp float;
varying float vAlpha;
void main() {
float d = length(gl_PointCoord - 0.5) * 2.0;
if (d > 1.0) discard;
float core = exp(-d * d * 3.8);
gl_FragColor = vec4(vec3(1.62, 1.22, 0.64) * core, core * vAlpha);
}`})),iQ=new Q.Points(Z0,X0);iQ.layers.set(DQ),F.add(iQ);let xQ=new Q.Vector3(0.9,4.4,-12.5);return{id:"brutalist-sanctuary",scaleTier:V0.TIER_1_COSMIC,vFovDeg:46,exposure:1.04,chromatic:0.0009,vignette:0.24,grain:0.014,bloom:{strength:0.34,radius:0.3,threshold:1.1},cameraConfig:{baseDist:16.5,heroHalfWidth:9.8,margin:1.12,minFactor:0.88,maxFactor:1.44},getSceneMetrics:()=>({heroType:"brutalist-light-sanctuary",shaftCount:O,dustMoteCount:uQ,usesAtmosphereSky:!0,usesPlanarReflection:!0,usesVolumetricStrata:!0,usesDiegeticEq:!0}),preRender(YQ,KQ,{qualityTier:fQ=0,isSoftwareGl:lQ=!1}={}){h.render(YQ,F,KQ,X,{qualityTier:fQ,isSoftwareGl:lQ})},update({ballistics:YQ,camera:KQ,yaw:fQ,pitch:lQ,aspect:sQ,pixelRatio:$0,audioTextures:aQ,stageRig:OQ=0}){if(e.uTime.value=YQ.simTime,e.uEnergy.value=YQ.energy,e.uBass.value=YQ.bass,aQ?.spectrumTex)e.uAudioSpectrumTex.value=aQ.spectrumTex;if(bQ.uTime.value=YQ.simTime,bQ.uPixelRatio.value=$0||1,bQ.uFlux.value=YQ.spectralFlux??0.2,bQ.uEnergy.value=YQ.energy,OQ===1)d.intensity=3.1,x.intensity=0.34;else if(OQ===2)d.color.setHex(6333946);else if(OQ===3)d.intensity=1.1,x.intensity=0.14;else d.color.setHex(16760424),d.intensity=2.85,x.intensity=0.94;g.intensity=20+YQ.bass*14,c.intensity=16+YQ.mid*12,l.uniforms.uTime.value=YQ.simTime,l.uniforms.uAudioGlow.value=YQ.bass*0.4,Z.uniforms.uTime.value=YQ.simTime,Z.uniforms.uAudioEnergy.value=YQ.energy,Z.uniforms.uHighShimmer.value=YQ.high,JQ.uniforms.uTime.value=YQ.simTime,JQ.uniforms.uAudioEnergy.value=YQ.energy;let jQ=D(sQ,{heroHalfWidth:9.8,heroHalfHeight:5.4,vFovDeg:46,minDist:14.5,maxDist:22}),mQ=-0.17+Math.sin(YQ.slowTime*0.12)*0.09+fQ*0.34,GQ=3.65+Math.sin(YQ.slowTime*0.09)*0.25+lQ*2;return KQ.position.set(Math.sin(mQ)*jQ.distance,GQ,-6+Math.cos(mQ)*jQ.distance),KQ.lookAt(xQ),LQ(zQ.set(-0.22,0.32,-1),KQ,I),{heatShimmer:0,shockStrength:0,godRayX:I.x,godRayY:I.y,godRayStrength:I.visibility*(0.14+YQ.bass*0.1),godRayColor:16761976,godRayDecay:0.9}},dispose(){p.forEach((YQ)=>YQ.dispose?.())}}}return Object.assign({},{buildQuantumBlochScene:K.buildQuantumBlochScene},{computeBlochSpinorState:j,computeFogMatrixScatter:U,computeMachDiamondField:$,computeMurmurationFlockState:V,computeBrutalistShaftIntensity:Y,computeBatch6CameraFraming:D,buildFogMatrixScene:J,buildSchlierenMachScene:S,buildStarlingMurmurationScene:_,buildBrutalistSanctuaryScene:G})}();let{registerArchivedCinemaBuilders:J$}=NQ["cinema-scenes.js"],p9=NQ["cinema-scenes-archive-core.js"],O8=NQ["cinema-scenes-batch1.js"],J9=NQ["cinema-scenes-fluid.js"],R8=NQ["cinema-scenes-rebuilds.js"],T8=NQ["cinema-scenes-batch3.js"],X9=NQ["cinema-scenes-batch4.js"],Z9=NQ["cinema-scenes-batch5.js"],b8=NQ["cinema-scenes-batch6.js"];if(J$({"caldera-infrasound":p9.buildCalderaInfrasoundScene,"theia-impact":p9.buildTheiaImpactScene,"neon-rain":O8.buildNeonRainScene,"iceland-aurora":O8.buildIcelandAuroraScene,"solar-eclipse":O8.buildSolarEclipseScene,"dolomites-alpenglow":O8.buildDolomitesAlpenglowScene,"sahara-dunes":O8.buildSaharaDunesScene,"abyssal-ink-gold":J9.buildAbyssalInkGoldScene,"pelagic-swell":J9.buildPelagicSwellScene,"supercell-mesocyclone":J9.buildSupercellMesocycloneScene,"metro-monorail":R8.buildMetroMonorailScene,"orbital-observatory":R8.buildOrbitalObservatoryScene,"subglacial-cavern":R8.buildSubglacialCavernScene,"hydrothermal-vents":R8.buildHydrothermalVentsScene,"kyoto-bamboo-rain":T8.buildKyotoBambooRainScene,"venice-canal":T8.buildVeniceCanalScene,"cosmic-web":T8.buildCosmicWebScene,"ligo-chirp":T8.buildLigoChirpScene,"gargantua-accretion":X9.buildGargantuaAccretionScene,"anamorphic-rig":X9.buildAnamorphicRigScene,"bose-einstein":X9.buildBoseEinsteinScene,"cathedral-rose":Z9.buildCathedralRoseScene,"holographic-stage":Z9.buildHolographicStageScene,"neon-gallery":Z9.buildNeonGalleryScene,"fog-matrix":b8.buildFogMatrixScene,"schlieren-mach":b8.buildSchlierenMachScene,"starling-murmuration":b8.buildStarlingMurmurationScene,"brutalist-sanctuary":b8.buildBrutalistSanctuaryScene}),window.__SONORA_ARCHIVE_LOADED_ENGINES__=window.__SONORA_ARCHIVE_LOADED_ENGINES__||{},window.__SONORA_ARCHIVE_LOADED_ENGINES__.cinema=!0,window.__SONORA_ARCHIVE_LOADED_ENGINES__.webgl&&window.__SONORA_ARCHIVE_LOADED_ENGINES__.cinema&&window.__SONORA_ARCHIVE_LOADED_ENGINES__.canvas)window.__SONORA_ARCHIVE_CHUNK_LOADED__=!0;return!0}if(window.__SONORA_ARCHIVE_READY_BY_ENGINE__=window.__SONORA_ARCHIVE_READY_BY_ENGINE__||{},window.__SONORA_MODS__)window.__SONORA_ARCHIVE_READY_BY_ENGINE__.cinema=Promise.resolve(g9());else if(window.__SONORA_BOOT_READY__&&typeof window.__SONORA_BOOT_READY__.then==="function")window.__SONORA_ARCHIVE_READY_BY_ENGINE__.cinema=window.__SONORA_BOOT_READY__.then(function(){return g9()},function(){return!1});else window.__SONORA_ARCHIVE_READY_BY_ENGINE__.cinema=Promise.resolve(!1)})();

(function(){function g9(){let IQ=window.__SONORA_MODS__;if(!IQ)return!1;if(window.__SONORA_ARCHIVE_LOADED_ENGINES__&&window.__SONORA_ARCHIVE_LOADED_ENGINES__.cinema)return!0;if(!IQ["cinema-scenes-archive-core.js"])IQ["cinema-scenes-archive-core.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{evalVolcanoTerrain:nQ,tileableFbm2D:SQ,tileableRidged2D:pQ}=IQ["cinema-math.js"],{createVolcanicEmberSystem:CQ,createKeplerDebrisSystem:zQ,createDeepStarfield:$0}=IQ["cinema-particles.js"],{NavierStokesSolver:Y0}=IQ["fluid-solver.js"];function sQ(E){let y=E>>>0;return function e(){y|=0,y=y+1831565813|0;let KQ=Math.imul(y^y>>>15,1|y);return KQ=KQ+Math.imul(KQ^KQ>>>7,61|KQ)^KQ,((KQ^KQ>>>14)>>>0)/4294967296}}function DQ({count:E,cloudTex:y,populateFn:e,fragmentBody:KQ,uniforms:O={},blending:o=Q.NormalBlending}={}){let L=new Q.PlaneGeometry(1,1),j=new Float32Array(E*3),z=new Float32Array(E*4),B=new Float32Array(E*4);for(let Y=0;Y<E;Y++)e(Y,j,z,B);L.setAttribute("aOffset",new Q.InstancedBufferAttribute(j,3)),L.setAttribute("aScaleRot",new Q.InstancedBufferAttribute(z,4)),L.setAttribute("aParams",new Q.InstancedBufferAttribute(B,4));let $=new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:o,uniforms:{uCloudTex:{value:y},uTime:{value:0},uSlowTime:{value:0},uIncandescence:{value:0.45},uCoreFlash:{value:0},...O},vertexShader:`attribute vec3 aOffset;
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
${KQ}
`}),P=new Q.InstancedMesh(L,$,E),X=new Q.Matrix4;for(let Y=0;Y<E;Y++)P.setMatrixAt(Y,X);return P.instanceMatrix.needsUpdate=!0,P.frustumCulled=!1,{mesh:P,material:$,dispose(){L.dispose(),$.dispose()}}}function AQ(E=256,y=88,e=0,KQ=-4.5){let O=new Uint8Array(E*E*4),o=y/E,L=0;for(let z=0;z<E;z++){let B=(z+0.5)/E,$=KQ+(B-0.5)*y;for(let P=0;P<E;P++){let X=(P+0.5)/E,Y=e+(X-0.5)*y,K=nQ(Y,$),W=nQ(Y+o,$).y-nQ(Y-o,$).y,F=nQ(Y,$+o).y-nQ(Y,$-o).y,C=-W,m=-F,Z=Math.hypot(C,m);if(Z>0.0001)C=Math.max(-1,Math.min(1,C/(Z+0.15))),m=Math.max(-1,Math.min(1,m/(Z+0.15)));else{let U=Y-e,h=$-KQ,n=Math.hypot(U,h)+0.0001;C=U/n*0.45,m=h/n*0.45}let x=K.craterLake>0.08||K.magma>0.14,k=Math.hypot(Y-e,$-KQ),d=!x&&k>5.8&&K.y>0.6?255:0;O[L++]=d,O[L++]=Math.max(0,Math.min(255,Math.round((C*0.5+0.5)*255))),O[L++]=Math.max(0,Math.min(255,Math.round((m*0.5+0.5)*255))),O[L++]=Math.max(0,Math.min(255,Math.round(Math.min(1,K.craterLake*1.15)*255)))}}let j=new Q.DataTexture(O,E,E,Q.RGBAFormat);return j.wrapS=Q.ClampToEdgeWrapping,j.wrapT=Q.ClampToEdgeWrapping,j.minFilter=Q.LinearFilter,j.magFilter=Q.LinearFilter,j.generateMipmaps=!1,j.needsUpdate=!0,j}function dQ(E,y,e={}){let KQ=[],O=(p)=>{return KQ.push(p),p},o=e.renderer||null;E.background=new Q.Color(197383),E.fog=new Q.FogExp2(328712,0.0044),E.environment=y.envRT.texture;let L=88,j=O(AQ(256,L,0,-4.5)),z=O(new Y0(o,{profile:"magma",aspect:1,qualityTier:e.qualityTier??0,isSoftwareGl:Boolean(e.isSoftwareGl),obstacleTex:j,slopeTex:j,baseVelHeight:224,dyeMultiplier:2,jacobiIterations:18})),B=O(new Y0(o,{profile:"storm",aspect:1,qualityTier:e.qualityTier??0,isSoftwareGl:Boolean(e.isSoftwareGl),baseVelHeight:128,dyeMultiplier:1.5,jacobiIterations:14})),$=(p,u,JQ,YQ,v=1)=>{let R=p*0.4,l=(0.72+u*0.95)*v,a=(0.58+JQ*0.72+YQ*0.35)*v;z.resetEmitters(),z.setEmitter(0,{x:0.5+0.014*Math.sin(R*0.9),y:0.5+0.014*Math.cos(R*0.7),radius:0.072,fx:Math.cos(R*0.85)*0.35*a,fy:Math.sin(R*0.75)*0.35*a,temp:1.45+u*0.65,dyeR:1.65*(0.85+u*0.45),dyeG:1.15,dyeB:0,dyeA:1.25,active:1});let ZQ=[0.22,1.38,2.55,3.85,5.15];for(let QQ=0;QQ<ZQ.length;QQ++){let FQ=ZQ[QQ]+Math.sin(R*0.5+QQ)*0.14,$Q=0.078;z.setEmitter(QQ+1,{x:0.5+Math.cos(FQ)*0.078,y:0.5+Math.sin(FQ)*0.078,radius:0.044,fx:Math.cos(FQ)*1.12*l,fy:Math.sin(FQ)*1.12*l,temp:1.25+u*0.58,dyeR:1.42*(0.82+u*0.45),dyeG:0.85,dyeB:0,dyeA:0.95,active:1})}B.resetEmitters(),B.setEmitter(0,{x:0.46+0.045*Math.sin(R*0.8),y:0.14,radius:0.095,fx:(0.48+0.25*Math.sin(R*0.6))*a,fy:(1.55+u*0.75)*l,temp:1.35+u*0.65,dyeR:1.45,dyeG:0.95+u*0.45,dyeB:0,dyeA:1,active:1}),B.setEmitter(1,{x:0.55+0.05*Math.cos(R*0.7),y:0.28,radius:0.085,fx:(0.82+0.3*Math.cos(R*0.9))*a,fy:(1.15+JQ*0.55)*l,temp:1.05+JQ*0.45,dyeR:1.15,dyeG:0.72,dyeB:0,dyeA:0.85,active:1})},P=O(new Q.SphereGeometry(280,48,32)),X=O(new Q.ShaderMaterial({side:Q.BackSide,depthWrite:!1,uniforms:{uIncandescence:{value:0.45},uLightning:{value:0}},vertexShader:`varying vec3 vDir;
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
}`}));E.add(new Q.Mesh(P,X));let Y=O($0({count:3200,radius:245,galaxyTilt:0.55}));E.add(Y.mesh);let K=200,W=148,F=210,C=128,m=O(new Q.PlaneGeometry(F,C,K,W));m.rotateX(-Math.PI*0.5);let Z=m.attributes.position,x=new Float32Array(Z.count*3);for(let p=0;p<Z.count;p++){let u=Z.getX(p),JQ=Z.getZ(p),YQ=nQ(u,JQ);Z.setY(p,YQ.y),x[p*3]=YQ.magma,x[p*3+1]=YQ.craterLake,x[p*3+2]=YQ.ridge}m.setAttribute("aMagma",new Q.BufferAttribute(x,3)),m.computeVertexNormals();let k={uSlowTime:{value:0},uIncandescence:{value:0.48},uCoreFlash:{value:0},uLightning:{value:0},uNoiseLut:{value:y.noiseLut},uCraterPos:{value:new Q.Vector3(0,9.2,-4.5)},uMagmaScalar:{value:z.scalarTexture},uMagmaNormal:{value:z.normalTexture},uFluidSpan:{value:L}},d=O(new Q.MeshStandardMaterial({color:5130832,map:y.basalt.map,normalMap:y.basalt.normalMap,normalScale:new Q.Vector2(2.1,2.1),roughnessMap:y.basalt.roughnessMap,roughness:0.94,metalness:0.06,envMapIntensity:0.24}));d.onBeforeCompile=(p)=>{Object.assign(p.uniforms,k),p.vertexShader=p.vertexShader.replace("#include <common>",`#include <common>
attribute vec3 aMagma;
varying vec3 vWorldPos;
varying vec3 vMagmaData;`).replace("#include <begin_vertex>",`#include <begin_vertex>
         vMagmaData = aMagma;
         vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`),p.fragmentShader=p.fragmentShader.replace("#include <common>",`#include <common>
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
totalEmissiveRadiance += magmaCol + ridgeBounce + stormFlash;`)};let U=new Q.Mesh(m,d);E.add(U);let h=O(new Q.PlaneGeometry(340,58,128,24)),n=h.attributes.position;for(let p=0;p<n.count;p++){let u=n.getX(p),JQ=n.getY(p),YQ=(u+170)/340,v=pQ(YQ,0.35,7,4,211)*18+SQ(YQ,0.65,5,3,73)*8,R=1-0.52*Math.exp(-Math.pow(u/36,2)),l=Math.max(0,(JQ+29)/58);n.setY(p,JQ+v*l*R-5)}h.computeVertexNormals();let S=O(new Q.MeshStandardMaterial({color:460298,roughness:0.97,metalness:0.02,envMapIntensity:0.14})),g=new Q.Mesh(h,S);g.position.set(0,-1.5,-78),E.add(g);let _=new Q.HemisphereLight(2636392,1443588,0.22);E.add(_);let H=new Q.DirectionalLight(7181008,0.68);H.position.set(-48,36,-24),E.add(H);let c=new Q.DirectionalLight(10109982,0.1);c.position.set(22,14,34),E.add(c);let i=new Q.PointLight(16727050,24,46,2);i.position.set(0,11.4,-4.5),E.add(i);let r=new Q.PointLight(11057407,0,75,2);r.position.set(2.2,20,-5),E.add(r);let J=sQ(8821),V=O(DQ({count:140,cloudTex:y.cloudSpriteA,blending:Q.NormalBlending,uniforms:{uCraterPos:{value:new Q.Vector3(0,9.6,-4.5)},uLightPos:{value:new Q.Vector3(2.2,21,-5)},uLightning:{value:0},uAshScalar:{value:B.scalarTexture},uAshNormal:{value:B.normalTexture}},populateFn:(p,u,JQ,YQ)=>{let v=p>=100,R=J()*Math.PI*2,l=v?2.5+J()*8.5:0.4+J()*3.2;u[p*3]=Math.cos(R)*l,u[p*3+1]=v?17+J()*4.5:8.8+J()*2.2,u[p*3+2]=-4.5+Math.sin(R)*l*0.8,JQ[p*4]=v?9.5+J()*9:5.8+J()*6.5,JQ[p*4+1]=J()*Math.PI*2,JQ[p*4+2]=J(),JQ[p*4+3]=v?1:0,YQ[p*4]=v?0.018+J()*0.016:0.032+J()*0.024,YQ[p*4+1]=v?9+J()*6:18.5+J()*6.5,YQ[p*4+2]=(v?14:7.5)+(J()-0.35)*9,YQ[p*4+3]=(J()-0.5)*0.14},fragmentBody:`uniform vec3 uCraterPos;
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
}`}));E.add(V.mesh);let D=O(((p)=>{let u=sQ(p),JQ=[],YQ=(R,l,a,ZQ)=>{if(ZQ<=0){JQ.push(R.x,R.y,R.z,l.x,l.y,l.z);return}let QQ=new Q.Vector3().addVectors(R,l).multiplyScalar(0.5);if(QQ.x+=(u()-0.5)*a,QQ.y+=(u()-0.5)*a*0.45,QQ.z+=(u()-0.5)*a*0.8,YQ(R,QQ,a*0.54,ZQ-1),YQ(QQ,l,a*0.54,ZQ-1),ZQ>=2&&u()>0.45){let FQ=QQ.clone().add(new Q.Vector3((u()-0.5)*a*1.8,-(0.8+u()*a*1.2),(u()-0.5)*a*1.4));YQ(QQ,FQ,a*0.42,ZQ-2)}};YQ(new Q.Vector3(1.8,25.5,-4.6),new Q.Vector3(-0.6,12.2,-4.2),3.6,4),YQ(new Q.Vector3(3.4,24,-5.2),new Q.Vector3(5.8,15,-4.8),2.5,3);let v=new Q.BufferGeometry;return v.setAttribute("position",new Q.Float32BufferAttribute(JQ,3)),v})(4242)),q=O(new Q.LineBasicMaterial({color:new Q.Color(2.2,2.35,3.8),transparent:!0,opacity:0,blending:Q.AdditiveBlending,depthWrite:!1})),I=new Q.LineSegments(D,q);E.add(I);let M=O(CQ({count:30000}));E.add(M.mesh);let G=new Q.Vector3(0,8.2,-4.5),A=0.45,T=0.35,f=0.25,b=1;return{scaleTier:V0.TIER_1_COSMIC,vFovDeg:40,initialTime:4.5,exposure:0.94,chromatic:0.0011,vignette:0.3,grain:0.015,bloom:{threshold:1.5,strength:0.28,radius:0.24},cameraConfig:{baseDist:36,heroHalfWidth:16.5,margin:1.12,minFactor:0.92,maxFactor:1.44},warmup(p,u=72,JQ=null,YQ={}){if(!p)return;let v=YQ.qualityTier??(e.qualityTier??0),R=YQ.isSoftwareGl??Boolean(e.isSoftwareGl);z.syncBudget(p,{aspect:1,qualityTier:v,isSoftwareGl:R}),B.syncBudget(p,{aspect:1,qualityTier:v,isSoftwareGl:R});let l=JQ?.bass??0.55,a=JQ?.mid??0.42,ZQ=JQ?.high??0.32;z.warmup(p,u,(QQ,FQ,$Q,LQ)=>{$(LQ+1,l,a,ZQ,1)},0.016666666666666666),B.warmup(p,Math.max(48,Math.round(u*0.8)),(QQ,FQ,$Q,LQ)=>{$(LQ+1,l,a,ZQ,1)},0.016666666666666666),k.uMagmaScalar.value=z.scalarTexture,k.uMagmaNormal.value=z.normalTexture,V.material.uniforms.uAshScalar.value=B.scalarTexture,V.material.uniforms.uAshNormal.value=B.normalTexture},update({ballistics:p,camera:u,adaptiveDist:JQ,yaw:YQ,pitch:v,pixelRatio:R,stageRig:l=0,ballisticsMode:a="precision",pointer:ZQ=null}){let QQ=p;if(A=QQ.bass,T=QQ.mid,f=QQ.high,b=a==="fast"?1.16:a==="smooth"?0.78:a==="analog"?0.66:1,$(QQ.simTime,QQ.bass,QQ.mid,QQ.high,b),ZQ&&ZQ.active>0.01)z.setPointerWake({x:ZQ.u,y:ZQ.v,dx:ZQ.du*16*b,dy:ZQ.dv*16*b,radius:0.055,active:Math.min(0.85,ZQ.active),dyeR:1.25,dyeG:0.85,dyeB:0,dyeA:0.9}),B.setPointerWake({x:ZQ.u,y:ZQ.v,dx:ZQ.du*18*b,dy:ZQ.dv*18*b,radius:0.068,active:Math.min(0.85,ZQ.active),dyeR:0.85,dyeG:0.55,dyeB:0,dyeA:0.7});if(k.uSlowTime.value=QQ.slowTime,k.uIncandescence.value=QQ.incandescence,k.uCoreFlash.value=QQ.coreFlash,k.uLightning.value=QQ.lightningFlash,X.uniforms.uIncandescence.value=QQ.incandescence,X.uniforms.uLightning.value=QQ.lightningFlash,l===1)_.intensity=0.14,H.color.setHex(11061503),H.intensity=1.38,c.color.setHex(13918248),c.intensity=0.22;else if(l===2)_.intensity=0.26,H.color.setHex(3718648),H.intensity=1.45,c.color.setHex(16007006),c.intensity=0.92;else if(l===3)_.intensity=0.03,H.color.setHex(4940944),H.intensity=0.14,c.color.setHex(5579278),c.intensity=0.02;else _.intensity=0.22,H.color.setHex(7181008),H.intensity=0.68,c.color.setHex(10109982),c.intensity=0.1;let FQ=l===3?0.85:l===1?1.15:1;if(i.intensity=(24+QQ.incandescence*28+QQ.coreFlash*28)*FQ,r.intensity=QQ.lightningFlash*28,q.opacity=QQ.lightningFlash,QQ.lightningFlash>0.01){let wQ=QQ.lightningSeed;I.rotation.y=wQ%1.2-0.6,I.position.x=Math.sin(wQ*3.1)*2.4}V.material.uniforms.uTime.value=QQ.simTime,V.material.uniforms.uSlowTime.value=QQ.slowTime,V.material.uniforms.uIncandescence.value=QQ.incandescence,V.material.uniforms.uCoreFlash.value=QQ.coreFlash,V.material.uniforms.uLightning.value=QQ.lightningFlash,M.update(QQ,R),Y.update(QQ.time,R);let $Q=Math.sin(QQ.slowTime*0.14)*0.14+YQ*0.45,LQ=12.6+Math.sin(QQ.slowTime*0.1)*0.9+v*5.2;return u.position.set(Math.sin($Q)*JQ+QQ.tremorX*14,LQ+QQ.tremorY*14,-4.5+Math.cos($Q)*JQ+QQ.tremorZ*10),u.lookAt(G.x+QQ.tremorX*4,G.y+QQ.tremorY*4,G.z),{heatShimmer:0.0014+QQ.incandescence*0.0018,shockStrength:QQ.shockwaveAmp*0.0045,shockRadius:QQ.shockwavePhase*0.85,shockCenterX:0.5,shockCenterY:0.52}},preRender(p,u,{qualityTier:JQ=0,isSoftwareGl:YQ=!1,dt:v=0.016666666666666666,time:R=0}={}){let l=z.syncBudget(p,{aspect:1,qualityTier:JQ,isSoftwareGl:YQ}),a=B.syncBudget(p,{aspect:1,qualityTier:JQ,isSoftwareGl:YQ});if(l)z.warmup(p,YQ?54:68,(ZQ,QQ,FQ,$Q)=>{$($Q+1,Math.max(0.45,A),Math.max(0.35,T),Math.max(0.25,f),b)},0.016666666666666666);if(a)B.warmup(p,YQ?42:54,(ZQ,QQ,FQ,$Q)=>{$($Q+1,Math.max(0.45,A),Math.max(0.35,T),Math.max(0.25,f),b)},0.016666666666666666);z.step(p,v,R),B.step(p,v,R),k.uMagmaScalar.value=z.scalarTexture,k.uMagmaNormal.value=z.normalTexture,V.material.uniforms.uAshScalar.value=B.scalarTexture,V.material.uniforms.uAshNormal.value=B.normalTexture},getFluidTelemetry(){return{...z.getTelemetry(),plume:B.getTelemetry()}},getFluidDebugTexture(){return z.velocityTexture},dispose(){KQ.forEach((p)=>p.dispose?.())}}}function xQ(E,y){let e=[],KQ=(D)=>{return e.push(D),D};E.background=new Q.Color(66053),E.fog=null,E.environment=y.envRT.texture;let O=new Q.Vector3(-0.76,0.34,0.55).normalize(),o=new Q.Vector3(3.15,0.72,1.35),L=KQ(new Q.SphereGeometry(280,48,32)),j=KQ(new Q.ShaderMaterial({side:Q.BackSide,depthWrite:!1,uniforms:{uNoiseLut:{value:y.noiseLut},uIncandescence:{value:0.5}},vertexShader:`varying vec3 vDir;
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
}`}));E.add(new Q.Mesh(L,j));let z=KQ($0({count:7500,radius:240,galaxyTilt:0.36}));E.add(z.mesh);let B=4.65,$=new Q.Vector3(-1.35,-0.25,0),P=new Q.Vector3().subVectors(o,$).normalize(),X=KQ(new Q.SphereGeometry(B,128,96)),Y=X.attributes.position,K=new Q.Vector3;for(let D=0;D<Y.count;D++){K.fromBufferAttribute(Y,D);let q=K.clone().normalize(),I=Math.atan2(q.z,q.x)/(Math.PI*2)+0.5,M=Math.acos(Math.max(-1,Math.min(1,q.y)))/Math.PI,G=SQ(I,M,6,4,301)*0.18+pQ(I,M,8,3,503)*0.14,A=q.dot(P),T=Math.acos(Math.max(-1,Math.min(1,A))),f=-0.58*Math.exp(-Math.pow(T/0.34,2.2)),b=0.24*Math.exp(-Math.pow((T-0.44)/0.14,2)),p=B+G+f+b;Y.setXYZ(D,q.x*p,q.y*p,q.z*p)}X.computeVertexNormals();let W={uSlowTime:{value:0},uIncandescence:{value:0.52},uCoreFlash:{value:0},uImpactDir:{value:P.clone()},uNoiseLut:{value:y.noiseLut}},F=KQ(new Q.MeshStandardMaterial({color:9472646,map:y.planetCrust.map,normalMap:y.planetCrust.normalMap,normalScale:new Q.Vector2(2.1,2.1),roughnessMap:y.planetCrust.roughnessMap,roughness:0.9,metalness:0.1,envMapIntensity:0.28}));F.onBeforeCompile=(D)=>{Object.assign(D.uniforms,W),D.vertexShader=D.vertexShader.replace("#include <common>",`#include <common>
varying vec3 vLocalDir;`).replace("#include <begin_vertex>",`#include <begin_vertex>
vLocalDir = normalize(position);`),D.fragmentShader=D.fragmentShader.replace("#include <common>",`#include <common>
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
totalEmissiveRadiance += emissiveMagma;`)};let C=new Q.Mesh(X,F);C.position.copy($),E.add(C);let m=KQ(new Q.SphereGeometry(B*1.085,72,56)),Z=KQ(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.FrontSide,uniforms:{uSunDir:{value:O.clone()},uImpactDir:{value:P.clone()},uIncandescence:{value:0.5}},vertexShader:`varying vec3 vWorldNormal;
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
}`})),x=new Q.Mesh(m,Z);x.position.copy($),E.add(x);let k=2.42,d=new Q.Vector3(5.65,1.48,2.05),U=new Q.Vector3().subVectors(o,d).normalize(),h=KQ(new Q.SphereGeometry(k,96,72)),n=h.attributes.position;for(let D=0;D<n.count;D++){K.fromBufferAttribute(n,D);let q=K.clone().normalize(),I=Math.atan2(q.z,q.x)/(Math.PI*2)+0.5,M=Math.acos(Math.max(-1,Math.min(1,q.y)))/Math.PI,G=pQ(I,M,7,4,709)*0.2+SQ(I,M,5,3,919)*0.12,A=q.dot(U),T=-0.34*Math.pow(Math.max(0,A),2),f=k+G+T;n.setXYZ(D,q.x*f,q.y*f,q.z*f)}h.computeVertexNormals();let S={uSlowTime:{value:0},uIncandescence:{value:0.52},uCoreFlash:{value:0},uImpactDir:{value:U.clone()},uNoiseLut:{value:y.noiseLut}},g=KQ(new Q.MeshStandardMaterial({color:10392200,map:y.planetCrust.map,normalMap:y.planetCrust.normalMap,normalScale:new Q.Vector2(2.1,2.1),roughnessMap:y.planetCrust.roughnessMap,roughness:0.92,metalness:0.08,envMapIntensity:0.26}));g.onBeforeCompile=(D)=>{Object.assign(D.uniforms,S),D.vertexShader=D.vertexShader.replace("#include <common>",`#include <common>
varying vec3 vLocalDir;`).replace("#include <begin_vertex>",`#include <begin_vertex>
vLocalDir = normalize(position);`),D.fragmentShader=D.fragmentShader.replace("#include <common>",`#include <common>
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
totalEmissiveRadiance += lava * smoothstep(0.12, 0.36, heat) * (0.65 + heat * 0.65);`)};let _=new Q.Mesh(h,g);_.position.copy(d),E.add(_);let H=sQ(5513),c=KQ(DQ({count:48,cloudTex:y.cloudSpriteB,blending:Q.NormalBlending,uniforms:{uImpactPos:{value:o.clone()}},populateFn:(D,q,I,M)=>{let G=D/48,A=-0.3+G*2.15+(H()-0.5)*0.28,T=0.4+Math.pow(G,0.92)*7.8+(H()-0.5)*1.1,f=(H()-0.5)*(0.8+G*2);q[D*3]=o.x+Math.cos(A)*T*0.88-G*2.4,q[D*3+1]=o.y+Math.sin(A)*T*0.42+f,q[D*3+2]=o.z+Math.sin(A)*T*0.52,I[D*4]=1.6+Math.pow(G,0.72)*3.4+H()*1.1,I[D*4+1]=H()*Math.PI*2,I[D*4+2]=H(),I[D*4+3]=G,M[D*4]=0,M[D*4+1]=0.032+(1-G)*0.022,M[D*4+2]=0.28+G*0.45,M[D*4+3]=(H()-0.5)*0.1},fragmentBody:`uniform vec3 uImpactPos;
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
}`}));E.add(c.mesh);let i=KQ(zQ({rockCount:4200,dustCount:45800,impactPoint:o,sunDir:O}));E.add(i.mesh);let r=new Q.DirectionalLight(16054271,2.15);r.position.copy(O).multiplyScalar(60),E.add(r);let J=new Q.DirectionalLight(3034245,0.24);J.position.set(28,-16,-34),E.add(J);let V=new Q.PointLight(16732692,32,38,2);V.position.copy(o).add(new Q.Vector3(0.3,0.25,0.9)),E.add(V);let N=new Q.Vector3(1.35,0.35,0.4);return{scaleTier:V0.TIER_1_COSMIC,vFovDeg:38,initialTime:6,exposure:0.98,chromatic:0.0012,vignette:0.26,grain:0.014,bloom:{threshold:1.4,strength:0.38,radius:0.38},cameraConfig:{baseDist:23.5,heroHalfWidth:10.6,margin:1.16,minFactor:0.94,maxFactor:1.48},update({ballistics:D,camera:q,adaptiveDist:I,yaw:M,pitch:G,pixelRatio:A,stageRig:T=0}){let f=D;if(W.uSlowTime.value=f.slowTime,W.uIncandescence.value=f.incandescence,W.uCoreFlash.value=f.coreFlash,S.uSlowTime.value=f.slowTime,S.uIncandescence.value=f.incandescence,S.uCoreFlash.value=f.coreFlash,Z.uniforms.uIncandescence.value=f.incandescence,j.uniforms.uIncandescence.value=f.incandescence,T===1)r.color.setHex(16777215),r.intensity=3.05,J.color.setHex(5014230),J.intensity=0.42;else if(T===2)r.color.setHex(8968447),r.intensity=2.45,J.color.setHex(16007006),J.intensity=1.35;else if(T===3)r.color.setHex(13162736),r.intensity=0.85,J.color.setHex(1451072),J.intensity=0.06;else r.color.setHex(16054271),r.intensity=2.15,J.color.setHex(3034245),J.intensity=0.24;V.intensity=(26+f.incandescence*28+f.coreFlash*32)*(T===3?0.88:1),c.material.uniforms.uTime.value=f.simTime,c.material.uniforms.uSlowTime.value=f.slowTime,c.material.uniforms.uIncandescence.value=f.incandescence,c.material.uniforms.uCoreFlash.value=f.coreFlash,i.update(f,A),z.update(f.time,A);let b=-0.18+Math.sin(f.slowTime*0.16)*0.22+M*0.65,p=0.16+Math.cos(f.slowTime*0.12)*0.08+G*0.48,u=Math.cos(p);return q.position.set(N.x+Math.sin(b)*u*I+f.tremorX*6,N.y+Math.sin(p)*I+f.tremorY*6,N.z+Math.cos(b)*u*I),q.lookAt(N),{shockCenterX:0.56,shockCenterY:0.52,shockRadius:f.shockwavePhase*0.95,shockStrength:f.shockwaveAmp*0.0085,heatShimmer:0}},dispose(){e.forEach((D)=>D.dispose?.())}}}return{buildCalderaInfrasoundScene:dQ,buildTheiaImpactScene:xQ}}();if(!IQ["atmosphere-sky.js"])IQ["atmosphere-sky.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],V0=new Q.Vector3,nQ=new Q.Vector3,SQ=new Q.Vector3;function pQ(sQ,DQ,AQ=2.4){let dQ=Math.max(0.015,Math.min(1,sQ)),xQ=1/(dQ+0.15*Math.pow(Math.max(0,93.885-Math.acos(dQ)*57.2958),-1.253)+0.04),E=0.75*(1+DQ*DQ),y=0.78,e=0.6084,KQ=0.39159999999999995/(4*Math.PI*Math.pow(Math.max(0.08,1.6084-1.56*DQ),1.5)),O=Math.max(0.5,AQ);return{opticalDepth:xQ,rayleigh:E*Math.min(8,xQ),mie:KQ*O*Math.min(6,xQ)}}function CQ(sQ,DQ,AQ){V0.copy(sQ).normalize().multiplyScalar(220).add(DQ.position),nQ.copy(V0).project(DQ),DQ.getWorldDirection(SQ);let dQ=SQ.dot(sQ);AQ.x=nQ.x*0.5+0.5,AQ.y=nQ.y*0.5+0.5;let xQ=Math.max(Math.abs(AQ.x-0.5)-0.68,Math.abs(AQ.y-0.5)-0.68,0),E=Math.max(0,1-xQ*2.2),y=Math.max(0,Math.min(1,(dQ+0.18)/0.45));return AQ.visibility=E*y,AQ}let zQ=`varying vec3 vWorldDir;
void main() {
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldDir = normalize(position);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,$0=`precision highp float;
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
}`;function Y0({radius:sQ=320,sunDir:DQ=[0.45,0.14,-0.88],sunIntensity:AQ=1.4,sunDiscSize:dQ=0.022,turbidity:xQ=2.6,mieG:E=0.8,horizonHaze:y=0.65,horizonColor:e=2897480,zenithTint:KQ=726576,alpenglowColor:O=14248008,alpenglowStrength:o=0.45,starIntensity:L=0,nightFloor:j=0.06}={}){let z=new Q.SphereGeometry(sQ,48,32),$={uSunDir:{value:new Q.Vector3(DQ[0],DQ[1],DQ[2]).normalize()},uSunIntensity:{value:AQ},uSunDiscSize:{value:dQ},uTurbidity:{value:xQ},uMieG:{value:E},uHorizonHaze:{value:y},uHorizonColor:{value:new Q.Color(e)},uZenithTint:{value:new Q.Color(KQ)},uAlpenglowColor:{value:new Q.Color(O)},uAlpenglowStrength:{value:o},uStarIntensity:{value:L},uNightFloor:{value:j},uAudioGlow:{value:0},uTime:{value:0}},P=new Q.ShaderMaterial({uniforms:$,vertexShader:zQ,fragmentShader:$0,side:Q.BackSide,depthWrite:!1,depthTest:!0,fog:!1}),X=new Q.Mesh(z,P);return X.frustumCulled=!1,X.renderOrder=-100,{mesh:X,material:P,uniforms:$,setSunDirection(Y,K,W){$.uSunDir.value.set(Y,K,W).normalize()},projectGodRayOrigin(Y,K){return CQ($.uSunDir.value,Y,K)},dispose(){z.dispose(),P.dispose()}}}return{computeRayleighMieSample:pQ,projectCrepuscularSource:CQ,createAtmosphereSky:Y0}}();if(!IQ["cinema-iceland-raymarch.js"])IQ["cinema-iceland-raymarch.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"];function V0(zQ=0,$0=!1){if($0)return{qualityTier:zQ,auroraSteps:30,reflectAuroraSteps:16,terrainSteps:78,iceSteps:84,shadowSteps:12,reflectSteps:28};let Y0=Math.max(0,Math.min(3,Math.round(Number(zQ)||0)));return[{qualityTier:0,auroraSteps:40,reflectAuroraSteps:22,terrainSteps:118,iceSteps:108,shadowSteps:22,reflectSteps:46},{qualityTier:1,auroraSteps:36,reflectAuroraSteps:20,terrainSteps:104,iceSteps:96,shadowSteps:18,reflectSteps:40},{qualityTier:2,auroraSteps:32,reflectAuroraSteps:18,terrainSteps:92,iceSteps:86,shadowSteps:16,reflectSteps:34},{qualityTier:3,auroraSteps:28,reflectAuroraSteps:16,terrainSteps:80,iceSteps:76,shadowSteps:14,reflectSteps:28}][Y0]}function nQ(zQ=256){let $0=new Uint8Array(zQ*zQ*4),Y0=1369949145,sQ=()=>{return Y0=Math.imul(Y0,1664525)+1013904223>>>0,Y0>>>24};for(let AQ=0;AQ<zQ*zQ;AQ++){let dQ=AQ*4;$0[dQ]=sQ(),$0[dQ+1]=sQ(),$0[dQ+2]=sQ(),$0[dQ+3]=sQ()}for(let AQ=0;AQ<zQ;AQ++)for(let dQ=0;dQ<zQ;dQ++){let xQ=dQ+37&zQ-1,E=AQ+17&zQ-1;$0[(AQ*zQ+dQ)*4+1]=$0[(E*zQ+xQ)*4];let y=dQ+91&zQ-1,e=AQ+53&zQ-1;$0[(AQ*zQ+dQ)*4+3]=$0[(e*zQ+y)*4+2]}let DQ=new Q.DataTexture($0,zQ,zQ,Q.RGBAFormat);return DQ.wrapS=Q.RepeatWrapping,DQ.wrapT=Q.RepeatWrapping,DQ.magFilter=Q.LinearFilter,DQ.minFilter=Q.LinearFilter,DQ.generateMipmaps=!1,DQ.needsUpdate=!0,DQ}let SQ=`varying vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.0, 1.0);
}`,pQ=`precision highp float;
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
}`;function CQ(zQ,$0,Y0={}){let{qualityTier:sQ=0,isSoftwareGl:DQ=!1}=Y0||{},AQ=new Q.Group;AQ.name="iceland-aurora-zero-polygon-raymarch",zQ.add(AQ);let dQ=nQ(256),xQ=new Q.BufferGeometry;xQ.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let E=V0(sQ,DQ),y={uNoiseTex:{value:dQ},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:3.6},uSlowTime:{value:1.8},uAudioEnergy:{value:0.42},uSubBass:{value:0.35},uSpectralFlux:{value:0.22},uHighShimmer:{value:0.28},uIdleBlend:{value:0.5},uStageRig:{value:0},uCamPos:{value:new Q.Vector3(0,3.25,16.4)},uCamTarget:{value:new Q.Vector3(0,7,-48)},uTanHalfFov:{value:Math.tan(42*Math.PI/360)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uAuroraSteps:{value:E.auroraSteps},uReflectAuroraSteps:{value:E.reflectAuroraSteps},uTerrainSteps:{value:E.terrainSteps},uIceSteps:{value:E.iceSteps},uShadowSteps:{value:E.shadowSteps},uReflectSteps:{value:E.reflectSteps}},e=new Q.ShaderMaterial({uniforms:y,vertexShader:SQ,fragmentShader:pQ,depthWrite:!1,depthTest:!1,toneMapped:!1}),KQ=new Q.Mesh(xQ,e);KQ.frustumCulled=!1,KQ.renderOrder=0,AQ.add(KQ);let O=1600,o=1200;return{root:AQ,bgColor:132626,vFovDeg:42,exposure:1.06,chromatic:0.0009,vignette:0.22,grain:0.011,anamorphic:0.09,anamorphicTint:8320459,gradeSat:1.06,bloom:{threshold:1.18,strength:0.3,radius:0.36},cameraConfig:{baseDist:26,heroHalfWidth:16.5,margin:1.08,minFactor:0.92,maxFactor:1.32},update({ballistics:L,camera:j,adaptiveDist:z,yaw:B,pitch:$,stageRig:P,qualityTier:X,colorTintHex:Y,colorTintStrength:K,resolutionWidth:W,resolutionHeight:F}){let C=Number.isFinite(X)?X:sQ;if(E=V0(C,DQ),y.uAuroraSteps.value=E.auroraSteps,y.uReflectAuroraSteps.value=E.reflectAuroraSteps,y.uTerrainSteps.value=E.terrainSteps,y.uIceSteps.value=E.iceSteps,y.uShadowSteps.value=E.shadowSteps,y.uReflectSteps.value=E.reflectSteps,W>0&&F>0)O=W,o=F,y.uResolution.value.set(W,F);let m=Math.max(0,Math.min(1.6,L.bass*0.5+L.subBass*0.24+L.incandescence*0.26));if(y.uTime.value=L.time,y.uSlowTime.value=L.slowTime,y.uAudioEnergy.value=m,y.uSubBass.value=Math.max(0,Math.min(1.5,L.subBass||0)),y.uSpectralFlux.value=Math.max(0,Math.min(1.5,L.spectralFlux||0)),y.uHighShimmer.value=Math.max(0,Math.min(1.5,L.high*0.72+L.mid*0.28)),y.uIdleBlend.value=L.idleBlend??0.5,y.uStageRig.value=Number(P)||0,Y&&K>0.001)y.uTintColor.value.set(Y),y.uTintStrength.value=Math.max(0,Math.min(0.85,K));else y.uTintColor.value.setHex(16777215),y.uTintStrength.value=0;let Z=Math.sin(L.slowTime*0.065)*1.45+B*6.8+(L.tremorX||0)*0.8,x=Math.max(1.85,3.25+Math.cos(L.slowTime*0.055)*0.16+$*2.6),k=16.4+(z-26)*0.34,d=B*3.6,U=7+$*6.2,h=-48;if(y.uCamPos.value.set(Z,x,k),y.uCamTarget.value.set(d,U,h),y.uTanHalfFov.value=Math.tan((j?.fov||42)*Math.PI/360),j)j.position.set(Z,x,k),j.lookAt(d,U,h);return{shockCenterX:0.5,shockCenterY:0.64,shockRadius:0,shockStrength:0,heatShimmer:0,godRayStrength:0}},getSceneMetrics(){return{pipeline:"zero-polygon-glsl-raymarch",polygonMeshes:0,fullscreenTriangles:1,qualityTier:E.qualityTier,auroraSteps:E.auroraSteps,reflectAuroraSteps:E.reflectAuroraSteps,terrainSteps:E.terrainSteps,iceSteps:E.iceSteps,shadowSteps:E.shadowSteps,reflectSteps:E.reflectSteps,resolution:[O,o]}},dispose(){zQ.remove(AQ),xQ.dispose(),e.dispose(),dQ.dispose()}}}return{ICELAND_AURORA_VERTEX_SHADER:SQ,ICELAND_AURORA_FRAGMENT_SHADER:pQ,getIcelandRaymarchBudget:V0,buildIcelandAuroraRaymarchScene:CQ}}();if(!IQ["cinema-neon-rain.js"])IQ["cinema-neon-rain.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{createAtmosphereSky:nQ}=IQ["atmosphere-sky.js"],{REFLECTION_EXCLUDE_LAYER:SQ,createPlanarReflection:pQ}=IQ["planar-reflection.js"],{createVolumetricStrataLayer:CQ}=IQ["volumetric-strata.js"],zQ=64;function $0(j=2049){let z=j>>>0;return()=>{return z=Math.imul(z,1664525)+1013904223>>>0,z/4294967296}}class Y0{constructor(j=64){this.bandCount=j,this.levels=new Float32Array(j),this.peaks=new Float32Array(j),this.peakHang=new Float32Array(j),this.peakVel=new Float32Array(j),this.transients=new Float32Array(j),this.averages=new Float32Array(j),this.texData=new Uint8Array(j*2*4),this.meanEnergy=0,this.bassEnergy=0,this.midEnergy=0,this.highEnergy=0}update(j,z,B=0.01667){let $=Math.max(0.001,Math.min(0.1,Number(B)||0.01667)),P=this.bandCount,X=j?.specSmooth,Y=j?.freqMain,K=j?.bands,W=X&&X.length>=16?X.length:Y&&Y.length>=16?Y.length:0,F=K&&K.length>=8?K.length:0,C=z?.time??0,m=Math.max(0,Math.min(1,z?.idleBlend??0)),Z=Math.max(Number(j?.energy)||0,(z?.bass||0)*0.5+(z?.mid||0)*0.35+(z?.high||0)*0.25),x=W>0||F>0,k=0;if(W>0)for(let J=0;J<16;J++){let V=Math.min(W-1,Math.floor(J/16*W*0.5));k+=X?X[V]||0:(Y[V]||0)/255}else if(F>0)for(let J=0;J<Math.min(16,F);J++)k+=K[J]||0;let d=k<0.002&&(Number(j?.energy)||0)<0.005,U=1-Math.exp(-$*28),h=1-Math.exp(-$*5.4),n=1-Math.exp(-$*2.2),S=Math.exp(-$*12),g=0.24,_=1.75,H=0,c=0,i=0,r=0;for(let J=0;J<P;J++){let V=J/(P-1),N=0;if(x&&!d)if(W>0){let f=Math.floor(Math.pow(V,1.62)*(W*0.7)),b=Math.max(f+1,Math.floor(Math.pow(Math.min(1,(J+1)/P),1.62)*(W*0.7))),p=0,u=0,JQ=0,YQ=Math.min(W,b);for(let R=f;R<YQ;R++){let l=X?X[R]||0:(Y[R]||0)/255;if(l>p)p=l;u+=l,JQ++}let v=JQ>0?u/JQ:0;N=p*0.62+v*0.38,N*=0.88+Math.pow(V,0.75)*0.62}else{let f=V*(F-1),b=Math.floor(f),p=Math.min(F-1,b+1),u=f-b;N=(K[b]||0)*(1-u)+(K[p]||0)*u,N*=0.92+Math.pow(V,0.7)*0.38}let D=d?0.045+0.035*Math.sin(V*10.5+C*1.15)*Math.sin(V*5.2-C*0.7):m*(0.075+0.14*Math.exp(-Math.pow((V-0.16)/0.11,2))*(0.55+0.45*Math.sin(C*2.1+V*6))+0.11*Math.exp(-Math.pow((V-0.48)/0.14,2))*(0.5+0.5*Math.cos(C*1.7-V*9))+0.08*Math.exp(-Math.pow((V-0.78)/0.12,2))*(0.5+0.5*Math.sin(C*2.9+V*13))),q=Math.max(0.02,Math.min(1,N*(1-m*0.65)+D)),I=this.levels[J],M=q>I?I+(q-I)*U:I+(q-I)*h;this.levels[J]=M;let G=Math.max(0,q-I);if(this.transients[J]=Math.min(1,Math.max(this.transients[J]*S,G*3.4)),this.averages[J]+=(M-this.averages[J])*n,M>=this.peaks[J])this.peaks[J]=M,this.peakHang[J]=g,this.peakVel[J]=0;else if(this.peakHang[J]>0)this.peakHang[J]=Math.max(0,this.peakHang[J]-$);else this.peakVel[J]+=_*$,this.peaks[J]=Math.max(M,this.peaks[J]-this.peakVel[J]*$);if(H+=M,V<0.3)c+=M;else if(V<0.68)i+=M;else r+=M;let A=J*4;this.texData[A]=Math.round(Math.max(0,Math.min(1,M))*255),this.texData[A+1]=Math.round(Math.max(0,Math.min(1,this.peaks[J]))*255),this.texData[A+2]=Math.round(Math.max(0,Math.min(1,this.transients[J]))*255),this.texData[A+3]=Math.round(Math.max(0,Math.min(1,this.averages[J]))*255);let T=(P+J)*4;this.texData[T]=Math.round(Math.max(0,Math.min(1,this.averages[J]))*255),this.texData[T+1]=Math.round(Math.max(0,Math.min(1,Math.max(M,this.peaks[J]*0.92)))*255),this.texData[T+2]=Math.round(Math.max(0,Math.min(1,Z))*255),this.texData[T+3]=255}this.meanEnergy=H/P,this.bassEnergy=c/Math.max(1,Math.floor(P*0.3)),this.midEnergy=i/Math.max(1,Math.floor(P*0.38)),this.highEnergy=r/Math.max(1,Math.ceil(P*0.32))}}function sQ(){if(typeof document==="undefined"){let Y=new Q.DataTexture(new Uint8Array([0,0,0,0]),1,1,Q.RGBAFormat);return Y.needsUpdate=!0,Y}let j=1024,z=128,B=document.createElement("canvas");B.width=j,B.height=z;let $=B.getContext("2d");$.clearRect(0,0,j,z),$.strokeStyle="rgba(170, 224, 255, 0.38)",$.lineWidth=2,$.beginPath(),$.moveTo(16,20),$.lineTo(j-16,20),$.stroke(),$.strokeStyle="rgba(140, 210, 255, 0.34)",$.lineWidth=1.5;for(let Y=0;Y<=48;Y++){let K=24+Y/48*(j-48),W=Y%6===0;$.beginPath(),$.moveTo(K,20),$.lineTo(K,W?44:33),$.stroke()}let P=[{u:0.04,text:"32Hz"},{u:0.16,text:"60Hz"},{u:0.31,text:"250Hz"},{u:0.5,text:"1kHz"},{u:0.7,text:"4kHz"},{u:0.88,text:"16kHz"}];$.font="600 26px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",$.textAlign="center",$.textBaseline="top";for(let Y of P){let K=24+Y.u*(j-48);$.fillStyle="rgba(215, 240, 255, 0.92)",$.fillText(Y.text,K,54)}$.font="600 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",$.textAlign="left",$.fillStyle="rgba(255, 165, 92, 0.78)",$.fillText("SONORA RTA-64 // SECTOR 09",24,92),$.textAlign="right",$.fillStyle="rgba(110, 232, 255, 0.78)",$.fillText("PEAK HOLD · dBFS",j-24,92);let X=new Q.CanvasTexture(B);return X.colorSpace=Q.SRGBColorSpace,X.wrapS=Q.ClampToEdgeWrapping,X.wrapT=Q.ClampToEdgeWrapping,X.minFilter=Q.LinearMipmapLinearFilter,X.magFilter=Q.LinearFilter,X.needsUpdate=!0,X}let DQ=`varying vec3 vWorldPos;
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
}`,AQ=`precision highp float;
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
}`,dQ=`varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vWorldNormal = normalize(mat3(modelMatrix) * normal);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,xQ=`precision highp float;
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
}`,E=`uniform mat4 uTextureMatrix;
varying vec4 vReflectCoord;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vReflectCoord = uTextureMatrix * wp;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,y=`precision highp float;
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
}`,e=`attribute vec3 aOffset;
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
}`,KQ=`precision highp float;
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
}`,O=`attribute vec4 aOrigin;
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
}`,o=`precision highp float;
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
}`;function L(j,z,{hdrFloatSupported:B=!0,isSoftwareGl:$=!1}={}){let P=[],X=$0(204917),Y=new Q.Object3D,K=new Q.Color,W=new Q.Color(2679551),F=new Q.Vector3,C=660514;j.background=new Q.Color(396310),j.fog=new Q.FogExp2(660514,0.0064),j.environment=z.envRT.texture,j.environmentIntensity=0.68;let m=nQ({radius:460,sunDir:[0.06,-0.14,-0.98],sunIntensity:0.16,sunDiscSize:0,turbidity:4.6,mieG:0.72,horizonHaze:0.92,horizonColor:858925,zenithTint:198416,alpenglowColor:1585740,alpenglowStrength:0.14,starIntensity:0.02,nightFloor:0.04});j.add(m.mesh),P.push(m);let Z=new Y0(64),x=new Q.DataTexture(Z.texData,64,2,Q.RGBAFormat,Q.UnsignedByteType);x.minFilter=Q.LinearFilter,x.magFilter=Q.LinearFilter,x.wrapS=Q.ClampToEdgeWrapping,x.wrapT=Q.ClampToEdgeWrapping,x.generateMipmaps=!1,x.needsUpdate=!0,P.push(x);let k=sQ();P.push(k);let d=new Q.DataTexture(new Uint8Array([0,0,0,255]),1,1,Q.RGBAFormat);d.needsUpdate=!0,P.push(d);let U=pQ({yLevel:0,hdrFloatSupported:B,clipBias:0.015});P.push(U);let h={tReflection:{value:U.texture},uTextureMatrix:{value:U.textureMatrix},tNormalMap:{value:z.basalt.normalMap},tRoughnessMap:{value:z.basalt.roughnessMap},uTime:{value:0},uAudioBass:{value:0},uAudioHigh:{value:0},uWarmAccent:{value:new Q.Color(16740912)},uCoolAccent:{value:new Q.Color(2155775)},uFogColor:{value:new Q.Color(660514)},uFogDensity:{value:0.0068}},n=new Q.ShaderMaterial({uniforms:h,vertexShader:E,fragmentShader:y,depthWrite:!0,depthTest:!0,fog:!1}),S=new Q.PlaneGeometry(360,440,1,1);S.rotateX(-Math.PI/2);let g=new Q.Mesh(S,n);g.position.set(0,0,-175),g.renderOrder=1,j.add(g),P.push(S,n);let _={tConcreteAlbedo:{value:z.brutalistConcrete.map},tConcreteNormal:{value:z.brutalistConcrete.normalMap},tConcreteRough:{value:z.brutalistConcrete.roughnessMap},uTime:{value:0},uAudioBass:{value:0},uAudioHigh:{value:0},uRimBoost:{value:1},uWarmAccent:{value:new Q.Color(16742964)},uCoolAccent:{value:new Q.Color(2286847)},uFogColor:{value:new Q.Color(660514)},uFogDensity:{value:0.0068}},H=new Q.ShaderMaterial({uniforms:_,vertexShader:DQ,fragmentShader:AQ,fog:!1});P.push(H);let c=new Q.MeshStandardMaterial({color:1712686,map:z.brushedMetal.map,normalMap:z.brushedMetal.normalMap,roughnessMap:z.brushedMetal.roughnessMap,metalness:0.82,roughness:0.36});P.push(c);let i=new Q.MeshStandardMaterial({color:2502978,map:z.brutalistConcrete.map,normalMap:z.brutalistConcrete.normalMap,roughnessMap:z.brutalistConcrete.roughnessMap,metalness:0.12,roughness:0.58});P.push(i);let r=new Q.HemisphereLight(3824268,725018,0.95);j.add(r);let J=new Q.DirectionalLight(8173823,0.85);J.position.set(-24,52,22),j.add(J);let V=new Q.PointLight(16739116,16,48,1.6);V.position.set(-12,10,-20),j.add(V);let N=new Q.PointLight(2024191,18,52,1.6);N.position.set(12,11,-24),j.add(N);let D=[],q=[],I=[],M=[],G=(w,s,uQ,iQ,cQ,jQ,RQ=14411510)=>{D.push({x:w,y:s,z:uQ,sx:iQ,sy:cQ,sz:jQ,tintHex:RQ})},A=(w,s,uQ,iQ,cQ,jQ,RQ=0,Q0=0,lQ=0,eQ=9347256)=>{q.push({x:w,y:s,z:uQ,sx:iQ,sy:cQ,sz:jQ,rx:RQ,ry:Q0,rz:lQ,tintHex:eQ})},T=(w,s,uQ,iQ,cQ,jQ,RQ=0,Q0=0,lQ=0,eQ=10005956)=>{I.push({x:w,y:s,z:uQ,sx:iQ,sy:cQ,sz:jQ,rx:RQ,ry:Q0,rz:lQ,tintHex:eQ})},f=(w,s,uQ,iQ,cQ,jQ,RQ)=>{M.push({x:w,y:s,z:uQ,sx:iQ,sy:cQ,sz:jQ,colorHex:RQ})},b=(w,s,uQ,iQ,cQ,jQ,RQ=2)=>{let Q0=jQ<0?14542322:13689589,lQ=5.4+X()*2.2;G(w,lQ*0.5,s,uQ*1.08,lQ,iQ*1.08,12372186),A(w,lQ+0.45,s,uQ*1.14,0.9,iQ*1.14,0,0,0,8031398);let eQ=cQ*0.68,C0=lQ+eQ*0.5;G(w,C0,s,uQ,eQ,iQ,Q0);let F0=lQ+eQ+1.8;T(w,F0,s,uQ*0.88,3.6,iQ*0.88,0,0,0,6452362),A(w,F0+2,s,uQ*1.05,0.75,iQ*1.05,0,0,0,8360877);let N0=cQ*0.3+X()*12,w0=uQ*(0.64+X()*0.12),NQ=iQ*(0.66+X()*0.12),rQ=F0+2.3+N0*0.5;if(G(w+jQ*(uQ*0.1),rQ,s-0.5,w0,N0,NQ,13293806),RQ>=1){let X0=w-jQ*(uQ*0.5),U0=RQ>=2?4:2;for(let P0=0;P0<U0;P0++){let A0=s+(P0/Math.max(1,U0-1)-0.5)*(iQ*0.82),v0=lQ+eQ+2.5;A(X0-jQ*0.55,v0*0.5,A0,1.15,v0,0.85,0,0,0,8228776),A(X0-jQ*0.85,1.3,A0,1.1,2.6,1,0,0,0,7176086)}if(RQ>=2){let P0=s+iQ*0.5;for(let A0 of[-0.34,0.34])A(w+A0*uQ,(lQ+eQ)*0.5,P0+0.55,0.95,lQ+eQ,1.1,0,0,0,7768226);for(let A0=0;A0<3;A0++){let v0=lQ+6.5+A0*(eQ*0.28);A(X0-jQ*0.95,v0,s,1.7,0.5,iQ*0.78,0,0,0,7110036),T(X0-jQ*1.7,v0+0.7,s,0.16,0.22,iQ*0.78)}T(X0-jQ*0.45,F0,s,0.32,0.32,iQ*0.78,0.38,0,0),T(X0-jQ*0.45,F0,s,0.32,0.32,iQ*0.78,-0.38,0,0),T(X0-jQ*0.38,(lQ+eQ)*0.5,s+iQ*0.28,0.44,eQ*0.85,0.44),f(X0-jQ*0.62,F0,s,0.2,0.24,iQ*0.72,jQ<0?16734762:2024191)}}let D0=rQ+N0*0.5;if(T(w+jQ*1.2,D0+1.6,s,w0*0.42,3.2,NQ*0.42),X()>0.22){let X0=12+X()*18,U0=w+jQ*(uQ*0.12);T(U0,D0+X0*0.5,s-0.4,0.46,X0,0.46),T(U0,D0+X0*0.55,s-0.4,2.2,0.26,0.26),f(U0,D0+X0+0.4,s-0.4,0.65,0.65,0.65,16721956)}};A(-18.5,0.16,-155,12,0.32,390,0,0,0,6056830),A(18.5,0.16,-155,12,0.32,390,0,0,0,6056830);for(let w=6;w>=-140;w-=16)for(let s of[-1,1]){let uQ=s*12.7;if(T(uQ,0.34,w,0.85,0.1,2),f(uQ,0.37,w,0.45,0.06,1.5,s<0?16729634:1627391),w<-26||w>-2)T(s*13.6,2.4,w,0.22,4.8,0.22),T(s*12.6,4.75,w,2.1,0.18,0.24),f(s*11.8,4.62,w,0.85,0.12,0.3,s<0?16755284:7399679)}for(let w=0;w<14;w++){let s=6-w*16.5;for(let uQ of[-1,1]){let iQ=12+X()*6.5,cQ=11.5+X()*4.5,jQ=36+X()*34+w*2.6,Q0=uQ*((w===0?22.8:16.8)+iQ*0.5+X()*2);b(Q0,s,iQ,cQ,jQ,uQ,w<6?2:1);for(let lQ=1;lQ<=3;lQ++){let eQ=13+X()*10,C0=12+X()*8,F0=28+X()*48+lQ*6,N0=uQ*(36+lQ*24+X()*10),w0=s-lQ*5+(X()-0.5)*12;b(N0,w0,eQ,C0,F0,uQ,lQ===1&&w<4?1:0)}}}let p=[{x:-20,z:-175,w:18,d:18,h:78,side:-1},{x:20,z:-182,w:18,d:18,h:84,side:1},{x:-16,z:-215,w:18,d:20,h:98,side:-1},{x:16,z:-222,w:18,d:20,h:102,side:1},{x:-26,z:-248,w:26,d:24,h:118,side:-1},{x:28,z:-254,w:26,d:24,h:122,side:1},{x:-9,z:-272,w:15,d:18,h:112,side:-1},{x:11,z:-286,w:16,d:18,h:124,side:1},{x:-38,z:-308,w:34,d:28,h:144,side:-1},{x:40,z:-314,w:34,d:28,h:148,side:1},{x:-1,z:-318,w:22,d:24,h:142,side:1}];for(let w of p)b(w.x,w.z,w.w,w.d,w.h,w.side,0),f(w.x-w.side*(w.w*0.22),w.h*0.42,w.z+w.d*0.52,0.35,w.h*0.52,0.25,w.side<0?2024191:16740408),f(w.x,w.h*0.72,w.z+w.d*0.52,w.w*0.58,0.32,0.25,2155775);let u=[{z:-34,y:14.5,span:35,h:4.8,d:4.6},{z:-66,y:20.5,span:37,h:5.2,d:5},{z:-108,y:27,span:40,h:4.4,d:4.6},{z:-146,y:11.5,span:44,h:2.2,d:4.2},{z:-192,y:18,span:48,h:2.4,d:4.4}];for(let w of u){T(0,w.y+w.h*0.48,w.z,w.span,0.72,w.d),T(0,w.y-w.h*0.48,w.z,w.span,0.78,w.d),G(0,w.y,w.z,w.span*0.94,w.h*0.76,w.d*0.74,11057874);for(let s=-15;s<=15;s+=5)if(T(s,w.y,w.z+w.d*0.48,0.38,w.h,0.38),T(s,w.y,w.z-w.d*0.48,0.38,w.h,0.38),s<15)T(s+2.5,w.y,w.z-w.d*0.48,0.26,w.h*1.25,0.26,0,0,0.65),T(s+2.5,w.y,w.z-w.d*0.48,0.26,w.h*1.25,0.26,0,0,-0.65);f(0,w.y-w.h*0.54,w.z,w.span*0.8,0.16,0.24,w.z<-120?16740408:2155775)}let JQ=[{name:"hero-left",pos:[-13.3,11.4,-20],rotY:0.56,w:7.4,h:12.6,cols:32,rows:48,showHud:1,mirrorMode:0,brightness:1.12,wallAnchorX:-16.8,seed:1.1},{name:"hero-right",pos:[13.3,11.8,-23.5],rotY:-0.56,w:7.4,h:12.8,cols:32,rows:48,showHud:1,mirrorMode:2,brightness:1.12,wallAnchorX:16.8,seed:2.3},{name:"bridge-near",pos:[0,14.5,-31.55],rotY:0,w:22.8,h:4.5,cols:48,rows:32,showHud:1,mirrorMode:0,brightness:1.14,wallAnchorX:0,isBridge:!0,seed:3.7},{name:"bridge-mid",pos:[0,20.5,-63.35],rotY:0,w:25,h:4.8,cols:48,rows:32,showHud:1,mirrorMode:1,brightness:1.1,wallAnchorX:0,isBridge:!0,seed:4.9},{name:"wing-left",pos:[-21.2,11.8,-11.5],rotY:0.44,w:5.8,h:13.2,cols:28,rows:46,showHud:1,mirrorMode:0,brightness:1.06,wallAnchorX:-24.5,seed:5.5},{name:"wing-right",pos:[21.2,12,-12],rotY:-0.44,w:5.8,h:13.2,cols:28,rows:46,showHud:1,mirrorMode:2,brightness:1.06,wallAnchorX:24.5,seed:6.7},{name:"vu-l1",pos:[-14.2,11.5,-45.5],rotY:0.46,w:4.4,h:13.5,cols:24,rows:42,showHud:0,mirrorMode:0,brightness:1.02,wallAnchorX:-16.8,seed:7.2},{name:"vu-r1",pos:[14.2,12.4,-50],rotY:-0.46,w:4.6,h:14,cols:24,rows:42,showHud:0,mirrorMode:2,brightness:1.02,wallAnchorX:16.8,seed:8.4},{name:"vu-l2",pos:[-14.6,15.5,-79],rotY:0.36,w:5.4,h:16,cols:24,rows:40,showHud:0,mirrorMode:0,brightness:0.98,wallAnchorX:-17.2,seed:9.1},{name:"vu-r2",pos:[14.6,16,-86],rotY:-0.36,w:5.4,h:16,cols:24,rows:40,showHud:0,mirrorMode:2,brightness:0.98,wallAnchorX:17.2,seed:10.3}],YQ=new Q.PlaneGeometry(1,1);P.push(YQ);let v=[],R=[];for(let w of JQ){let s=Math.sin(w.rotY),uQ=Math.cos(w.rotY),iQ=-0.34;T(w.pos[0]+s*-0.34,w.pos[1],w.pos[2]+uQ*-0.34,w.w+0.56,w.h+0.56,0.56,0,w.rotY,0,6846864);for(let RQ of[-1,1])T(w.pos[0]+s*0.08,w.pos[1]+RQ*(w.h*0.5+0.18),w.pos[2]+uQ*0.08,w.w+0.72,0.34,0.48,0,w.rotY,0,9085114);for(let RQ of[-1,1]){let Q0=RQ*(w.w*0.5+0.18);T(w.pos[0]+uQ*Q0+s*0.08,w.pos[1],w.pos[2]-s*Q0+uQ*0.08,0.34,w.h+0.56,0.48,0,w.rotY,0,9085114);for(let lQ of[-1,1]){let eQ=RQ*(w.w*0.5+0.24),C0=lQ*(w.h*0.5+0.24);T(w.pos[0]+uQ*eQ+s*0.14,w.pos[1]+C0,w.pos[2]-s*eQ+uQ*0.14,0.62,0.62,0.62,0,w.rotY,0,10269388)}}if(!w.isBridge){let RQ=w.wallAnchorX,Q0=Math.sign(RQ),lQ=w.pos[0]+Q0*(w.w*0.16),eQ=w.pos[2]-Math.abs(s)*(w.w*0.25)-0.85,C0=(lQ+RQ)*0.5,F0=Math.max(1.8,Math.abs(RQ-lQ)+0.45);for(let N0 of[-0.36,0,0.36]){let w0=w.pos[1]+N0*w.h;T(C0,w0,eQ,F0,0.34,0.38),T(C0,w0-0.95,eQ,F0*0.9,0.22,0.24,0,0,Q0*0.42)}}let cQ=new Q.ShaderMaterial({uniforms:{uEqDataTex:{value:x},uAudioSpectrumTex:{value:d},uScaleTex:{value:k},uSpectrumHead:{value:0},uTime:{value:0},uColumns:{value:w.cols},uRows:{value:w.rows},uShowScaleHud:{value:w.showHud},uMirrorMode:{value:w.mirrorMode},uBrightness:{value:w.brightness},uTintColor:{value:new Q.Color(2679551)},uTintStrength:{value:0},uFogColor:{value:new Q.Color(660514)},uFogDensity:{value:0.0068},uSeed:{value:w.seed}},vertexShader:dQ,fragmentShader:xQ,side:Q.FrontSide,fog:!1}),jQ=new Q.Mesh(YQ,cQ);if(jQ.name=`eq-billboard-${w.name}`,jQ.position.set(w.pos[0],w.pos[1],w.pos[2]),jQ.rotation.y=w.rotY,jQ.scale.set(w.w,w.h,1),j.add(jQ),v.push(cQ),P.push(cQ),w.name==="hero-left"||w.name==="hero-right"||w.name==="bridge-near")R.push(jQ)}let l=new Q.BoxGeometry(1,1,1);P.push(l);let a=(w,s)=>{let uQ=new Q.InstancedMesh(l,s,w.length);for(let iQ=0;iQ<w.length;iQ++){let cQ=w[iQ];Y.position.set(cQ.x,cQ.y,cQ.z),Y.rotation.set(cQ.rx||0,cQ.ry||0,cQ.rz||0),Y.scale.set(cQ.sx,cQ.sy,cQ.sz),Y.updateMatrix(),uQ.setMatrixAt(iQ,Y.matrix),K.setHex(cQ.tintHex??cQ.colorHex??16777215),uQ.setColorAt(iQ,K)}if(uQ.instanceMatrix.needsUpdate=!0,uQ.instanceColor)uQ.instanceColor.needsUpdate=!0;return uQ.computeBoundingSphere(),j.add(uQ),uQ};a(D,H),a(q,i),a(I,c);let ZQ=new Q.MeshBasicMaterial({color:16777215,toneMapped:!1});P.push(ZQ);let QQ=a(M,ZQ);for(let w=0;w<M.length;w++)K.setHex(M[w].colorHex).multiplyScalar(1.85),QQ.setColorAt(w,K);if(QQ.instanceColor)QQ.instanceColor.needsUpdate=!0;let FQ=new Q.ConeGeometry(9.5,115,24,1,!0);FQ.translate(0,57.5,0);let $Q=new Q.ShaderMaterial({uniforms:{uColor:{value:new Q.Color(9492223)},uIntensity:{value:0.24}},vertexShader:`varying vec2 vUv;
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
}`,transparent:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,fog:!1});P.push(FQ,$Q);let LQ=[],wQ=[[-20,22,-74,0,0.25],[22,24,-88,1.7,-0.24],[-44,24,-126,3.1,0.22],[46,26,-138,4.5,-0.24],[-16,38,-210,1.1,0.19],[18,40,-218,3.9,-0.19]];for(let[w,s,uQ,iQ,cQ]of wQ){let jQ=new Q.Mesh(FQ,$Q);jQ.position.set(w,s,uQ),jQ.renderOrder=5,j.add(jQ),LQ.push({mesh:jQ,phase:iQ,amp:cQ})}let kQ=CQ({type:"street-fog",noise3D:z.noise3D,blueNoise:z.blueNoise,center:[0,14,-95],size:[190,38,220],density:0.48,steps:$?10:16,primaryColor:1454669,secondaryColor:860472,accentColor:2518158,opacity:0.28});j.add(kQ.mesh),P.push(kQ);let gQ=28,mQ=new Q.PlaneGeometry(1,1),fQ=new Q.InstancedBufferGeometry;fQ.index=mQ.index,fQ.attributes.position=mQ.attributes.position,fQ.attributes.uv=mQ.attributes.uv,fQ.instanceCount=gQ,mQ.dispose();let EQ=new Float32Array(gQ*4),Z0=new Float32Array(gQ*2);for(let w=0;w<gQ;w++){let s=w%2===0?-1:1,uQ=4-Math.floor(w/2)*7.8+(X()-0.5)*2.5;EQ[w*4]=s*(12.2+X()*1.4),EQ[w*4+1]=0.65,EQ[w*4+2]=uQ,EQ[w*4+3]=X(),Z0[w*2]=3.2+X()*2.2,Z0[w*2+1]=5.5+X()*3.8}fQ.setAttribute("aOrigin",new Q.InstancedBufferAttribute(EQ,4)),fQ.setAttribute("aScale",new Q.InstancedBufferAttribute(Z0,2));let oQ={tCloudSprite:{value:z.cloudSpriteA},uTime:{value:0},uAudioBass:{value:0},uWarmAccent:{value:new Q.Color(16734764)},uCoolAccent:{value:new Q.Color(2155775)}},W0=new Q.ShaderMaterial({uniforms:oQ,vertexShader:O,fragmentShader:o,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,fog:!1}),bQ=new Q.Mesh(fQ,W0);bQ.frustumCulled=!1,bQ.renderOrder=6,j.add(bQ),P.push(fQ,W0);let PQ=84,WQ=new Q.PlaneGeometry(3.2,0.24),XQ=new Q.InstancedBufferGeometry;XQ.index=WQ.index,XQ.attributes.position=WQ.attributes.position,XQ.attributes.uv=WQ.attributes.uv,XQ.instanceCount=PQ,WQ.dispose();let _Q=new Float32Array(PQ*4);for(let w=0;w<PQ;w++){let s=w%6;_Q[w*4]=X(),_Q[w*4+1]=11.5+s*6.8+X()*2.4,_Q[w*4+2]=-36-s*34-X()*22,_Q[w*4+3]=s%2===0?1:-1}XQ.setAttribute("aMeta",new Q.InstancedBufferAttribute(_Q,4));let TQ=new Q.ShaderMaterial({uniforms:{uTime:{value:0},uAudio:{value:0}},vertexShader:`attribute vec4 aMeta;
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
}`,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,fog:!1}),tQ=new Q.Mesh(XQ,TQ);tQ.frustumCulled=!1,tQ.renderOrder=7,j.add(tQ),P.push(XQ,TQ);let J0=7000,aQ=8500,vQ=420,qQ=J0+aQ+vQ,HQ=new Q.PlaneGeometry(1,1),OQ=new Q.InstancedBufferGeometry;OQ.index=HQ.index,OQ.attributes.position=HQ.attributes.position,OQ.attributes.uv=HQ.attributes.uv,OQ.instanceCount=qQ,HQ.dispose();let t=new Float32Array(qQ*3),BQ=new Float32Array(qQ*3),MQ=0;for(let w=0;w<J0;w++,MQ++)t[MQ*3]=(X()-0.5)*160,t[MQ*3+1]=X()*52,t[MQ*3+2]=-40-X()*130,BQ[MQ*3]=X(),BQ[MQ*3+1]=0.35+X()*0.35,BQ[MQ*3+2]=0;for(let w=0;w<aQ;w++,MQ++)t[MQ*3]=(X()-0.5)*95,t[MQ*3+1]=X()*52,t[MQ*3+2]=10-X()*78,BQ[MQ*3]=X(),BQ[MQ*3+1]=0.55+X()*0.45,BQ[MQ*3+2]=1;for(let w=0;w<vQ;w++,MQ++)t[MQ*3]=(X()-0.5)*34,t[MQ*3+1]=X()*32,t[MQ*3+2]=17-X()*20,BQ[MQ*3]=X(),BQ[MQ*3+1]=0.72+X()*0.28,BQ[MQ*3+2]=2;OQ.setAttribute("aOffset",new Q.InstancedBufferAttribute(t,3)),OQ.setAttribute("aSeed",new Q.InstancedBufferAttribute(BQ,3));let VQ={uTime:{value:0},uWindShear:{value:0.105},uAudioHigh:{value:0},uAudioBass:{value:0},uWarmAccent:{value:new Q.Color(16740912)},uCoolAccent:{value:new Q.Color(2155775)}},yQ=new Q.ShaderMaterial({uniforms:VQ,vertexShader:e,fragmentShader:KQ,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,fog:!1}),hQ=new Q.Mesh(OQ,yQ);return hQ.frustumCulled=!1,hQ.layers.set(SQ),hQ.renderOrder=9,j.add(hQ),P.push(OQ,yQ),{scaleTier:V0.TIER_1_COSMIC,vFovDeg:45,initialTime:4.2,exposure:1.08,chromatic:0.0014,vignette:0.28,grain:0.014,anamorphic:0.24,bloom:{threshold:1.24,strength:0.36,radius:0.38},cameraConfig:{baseDist:28,heroHalfWidth:19.5,margin:1.12,minFactor:0.9,maxFactor:1.32},heroBillboards:R,eqAnalyzer:Z,update({ballistics:w,camera:s,adaptiveDist:uQ,yaw:iQ,pitch:cQ,dt:jQ,stageRig:RQ,audioData:Q0,audioTextures:lQ,colorTintHex:eQ,colorTintStrength:C0}){let F0=RQ===2?1.28:RQ===1?1.12:RQ===3?0.56:1;Z.update(Q0,w,jQ),x.needsUpdate=!0;let N0=(w.bass*0.52+Z.bassEnergy*0.48)*F0,w0=(w.high*0.45+Z.highEnergy*0.55)*F0,NQ=eQ&&C0>0.001?Math.min(1,C0):0;if(NQ>0.001)W.set(eQ);let rQ=RQ===2?16727192:16741936,D0=RQ===2?1897215:2155775;if(_.uWarmAccent.value.setHex(rQ),_.uCoolAccent.value.setHex(D0),NQ>0.001)_.uWarmAccent.value.lerp(W,NQ*0.55),K.setRGB(W.b*0.6+0.2,W.g*0.7+0.25,W.r*0.6+0.35),_.uCoolAccent.value.lerp(K,NQ*0.45);h.uWarmAccent.value.copy(_.uWarmAccent.value),h.uCoolAccent.value.copy(_.uCoolAccent.value),VQ.uWarmAccent.value.copy(_.uWarmAccent.value),VQ.uCoolAccent.value.copy(_.uCoolAccent.value),oQ.uWarmAccent.value.copy(_.uWarmAccent.value),oQ.uCoolAccent.value.copy(_.uCoolAccent.value),V.color.copy(_.uWarmAccent.value),N.color.copy(_.uCoolAccent.value),V.intensity=(14+N0*10)*F0,N.intensity=(16+w0*10)*F0,m.uniforms.uTime.value=w.time,m.uniforms.uAudioGlow.value=N0,_.uTime.value=w.time,_.uAudioBass.value=N0,_.uAudioHigh.value=w0,_.uRimBoost.value=F0,h.uTime.value=w.time,h.uAudioBass.value=N0,h.uAudioHigh.value=w0,oQ.uTime.value=w.time,oQ.uAudioBass.value=N0,VQ.uTime.value=w.time,VQ.uAudioBass.value=N0,VQ.uAudioHigh.value=w0,TQ.uniforms.uTime.value=w.time,TQ.uniforms.uAudio.value=N0,kQ.uniforms.uTime.value=w.time,kQ.uniforms.uAudioEnergy.value=N0,kQ.uniforms.uOpacity.value=RQ===3?0.18:0.28,$Q.uniforms.uIntensity.value=(0.2+N0*0.14)*(RQ===3?0.45:1);for(let L0=0;L0<LQ.length;L0++){let B0=LQ[L0];B0.mesh.rotation.z=Math.sin(w.slowTime*0.25+B0.phase)*B0.amp,B0.mesh.rotation.x=Math.cos(w.slowTime*0.19+B0.phase*1.3)*0.12}let X0=lQ?.spectrum||d,U0=lQ?.spectrumHead??0;for(let L0=0;L0<v.length;L0++){let B0=v[L0].uniforms;B0.uAudioSpectrumTex.value=X0,B0.uSpectrumHead.value=U0,B0.uTime.value=w.time,B0.uTintColor.value.copy(W),B0.uTintStrength.value=NQ}let P0=Math.sin(w.slowTime*0.1)*1.65+iQ*6.8+w.tremorX*1.8,A0=4.5+Math.cos(w.slowTime*0.08)*0.35+cQ*3.2+w.tremorY*1.6,v0=15.2+(uQ-28)*0.52;return s.position.set(P0,Math.max(1.8,A0),v0),F.set(iQ*2.6,11.4+cQ*5.2,-88),s.lookAt(F),{anamorphic:0.24+Z.bassEnergy*0.14,shockCenterX:0.5,shockCenterY:0.5,shockRadius:0,shockStrength:0,heatShimmer:0,godRayStrength:0}},preRender(w,s,uQ){s.layers.enable(SQ),U.render(w,j,s,g,uQ)},dispose(){P.forEach((w)=>w.dispose?.())}}}return{NEON_RAIN_BAND_COUNT:64,NeonRainEqAnalyzer:Y0,buildNeonRainMegastructureScene:L}}();if(!IQ["cinema-dolomites-raymarch.js"])IQ["cinema-dolomites-raymarch.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],nQ=0.42;function SQ(DQ=0,AQ=!1){if(AQ)return{qualityTier:Math.max(0,Math.min(3,Math.round(Number(DQ)||0))),terrainSteps:120,binaryRefineSteps:6,cloudSteps:26,crepuscularSteps:16,shadowSteps:16,stepFactor:0.38};let dQ=Math.max(0,Math.min(3,Math.round(Number(DQ)||0)));return[{qualityTier:0,terrainSteps:156,binaryRefineSteps:6,cloudSteps:36,crepuscularSteps:20,shadowSteps:24,stepFactor:0.36},{qualityTier:1,terrainSteps:140,binaryRefineSteps:6,cloudSteps:32,crepuscularSteps:18,shadowSteps:20,stepFactor:0.38},{qualityTier:2,terrainSteps:124,binaryRefineSteps:6,cloudSteps:28,crepuscularSteps:16,shadowSteps:18,stepFactor:0.4},{qualityTier:3,terrainSteps:108,binaryRefineSteps:6,cloudSteps:24,crepuscularSteps:14,shadowSteps:16,stepFactor:0.42}][dQ]}function pQ(DQ,AQ,dQ){if(!Number.isFinite(DQ))return AQ;return DQ<AQ?AQ:DQ>dQ?dQ:DQ}function CQ(DQ={},AQ=0){let dQ=Number(AQ)||0,xQ=dQ===2?1.2:dQ===1?1.12:dQ===3?0.68:1,E=pQ(DQ.subBass??DQ.bass??0,0,1.5),y=pQ(DQ.bass??E,0,1.5),e=pQ(DQ.mid??0,0,1.5),KQ=pQ(DQ.high??0,0,1.5),O=pQ(DQ.energy??y*0.55+e*0.3+KQ*0.15,0,1.5),o=pQ(DQ.incandescence??0.18+E*0.52+O*0.3,0,1.5),L=pQ(DQ.spectralFlux??0,0,1.5),j=pQ(DQ.spectralCentroid??0.36,0,1),z=pQ(DQ.idleBlend??(O<0.025?1:0),0,1),B=pQ(1-z*0.92,0.08,1),$=pQ((E*0.56+y*0.24+O*0.2)*B,0,1.35),P=pQ(($*0.88+Math.max(0,o-0.18)*0.42)*xQ,0,1.45),X=pQ(($*0.84+e*0.22*B+L*0.24)*xQ,0,1.4),Y=pQ(($*0.86+e*0.26*B)*xQ,0,1.4),K=pQ((L*0.86+Math.max(0,E-0.3)*0.34)*B*xQ,0,1.2),W=pQ((j-0.38)*0.72*B+$*0.14,-0.26,0.4);return{alpenglowBoost:P,crepuscularBoost:X,cloudBacklight:Y,ridgeFlare:K,twilightWarmth:W,activeWeight:B,rigMul:xQ,idleBlend:z}}function zQ(DQ=256){let AQ=new Uint8Array(DQ*DQ*4),dQ=1942559311,xQ=()=>{return dQ=Math.imul(dQ,1664525)+1013904223>>>0,dQ>>>24};for(let y=0;y<DQ*DQ;y++){let e=y*4;AQ[e]=xQ(),AQ[e+1]=xQ(),AQ[e+2]=xQ(),AQ[e+3]=xQ()}for(let y=0;y<DQ;y++)for(let e=0;e<DQ;e++){let KQ=e+37&DQ-1,O=y+17&DQ-1;AQ[(y*DQ+e)*4+1]=AQ[(O*DQ+KQ)*4];let o=e+91&DQ-1,L=y+53&DQ-1;AQ[(y*DQ+e)*4+3]=AQ[(L*DQ+o)*4+2]}let E=new Q.DataTexture(AQ,DQ,DQ,Q.RGBAFormat);return E.wrapS=Q.RepeatWrapping,E.wrapT=Q.RepeatWrapping,E.magFilter=Q.LinearFilter,E.minFilter=Q.LinearFilter,E.generateMipmaps=!1,E.needsUpdate=!0,E}let $0=`varying vec2 vUv;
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
}`;function sQ(DQ,AQ,dQ={}){let{qualityTier:xQ=0,isSoftwareGl:E=!1}=dQ||{},y=new Q.Group;y.name="dolomites-alpenglow-zero-polygon-raymarch",DQ.add(y);let e=zQ(256),KQ=AQ?.blueNoise||e,O=new Q.BufferGeometry;O.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let o=SQ(xQ,E),L={uNoiseTex:{value:e},uBlueNoiseTex:{value:KQ},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:3.6},uSlowTime:{value:1.8},uAlpenglowBoost:{value:0.25},uCrepuscularBoost:{value:0.2},uCloudBacklight:{value:0.2},uRidgeFlare:{value:0},uTwilightWarmth:{value:0},uStageRig:{value:0},uCamPos:{value:new Q.Vector3(-1.5,22.8,46)},uCamTarget:{value:new Q.Vector3(2,19.6,-56)},uTanHalfFov:{value:Math.tan(42*Math.PI/360)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uTerrainSteps:{value:o.terrainSteps},uCloudSteps:{value:o.cloudSteps},uCrepuscularSteps:{value:o.crepuscularSteps},uShadowSteps:{value:o.shadowSteps},uStepFactor:{value:o.stepFactor}},j=new Q.ShaderMaterial({uniforms:L,vertexShader:$0,fragmentShader:Y0,depthWrite:!1,depthTest:!1,toneMapped:!1}),z=new Q.Mesh(O,j);z.frustumCulled=!1,z.renderOrder=0,y.add(z);let B=1600,$=1200;return{root:y,scaleTier:V0.TIER_1_COSMIC,bgColor:527906,vFovDeg:42,initialTime:3.6,exposure:1.02,chromatic:0.0008,vignette:0.22,grain:0.01,anamorphic:0.08,anamorphicTint:16745044,gradeSat:1.08,bloom:{threshold:1.24,strength:0.3,radius:0.36},cameraConfig:{baseDist:46,heroHalfWidth:28,margin:1.08,minFactor:0.92,maxFactor:1.32},update({ballistics:P,camera:X,adaptiveDist:Y,yaw:K,pitch:W,stageRig:F,qualityTier:C,colorTintHex:m,colorTintStrength:Z,resolutionWidth:x,resolutionHeight:k}){let d=Number.isFinite(C)?C:xQ;if(o=SQ(d,E),L.uTerrainSteps.value=o.terrainSteps,L.uCloudSteps.value=o.cloudSteps,L.uCrepuscularSteps.value=o.crepuscularSteps,L.uShadowSteps.value=o.shadowSteps,L.uStepFactor.value=o.stepFactor,x>0&&k>0)B=x,$=k,L.uResolution.value.set(x,k);let U=CQ(P,F);if(L.uTime.value=P.time,L.uSlowTime.value=P.slowTime,L.uAlpenglowBoost.value=U.alpenglowBoost,L.uCrepuscularBoost.value=U.crepuscularBoost,L.uCloudBacklight.value=U.cloudBacklight,L.uRidgeFlare.value=U.ridgeFlare,L.uTwilightWarmth.value=U.twilightWarmth,L.uStageRig.value=Number(F)||0,m&&Z>0.001)L.uTintColor.value.set(m),L.uTintStrength.value=Math.max(0,Math.min(0.84,Z));else L.uTintColor.value.setHex(16777215),L.uTintStrength.value=0;let h=-1.5+Math.sin(P.slowTime*0.07)*2.4+K*11.5+(P.tremorX||0)*0.9,n=Math.max(16,22.8+Math.cos(P.slowTime*0.06)*0.45+W*3.8),S=46+(Y-46)*0.46,g=2+K*4.5,_=19.6+W*6,H=-56;if(L.uCamPos.value.set(h,n,S),L.uCamTarget.value.set(g,_,H),L.uTanHalfFov.value=Math.tan((X?.fov||42)*Math.PI/360),X)X.position.set(h,n,S),X.lookAt(g,_,H);return{shockCenterX:0.5,shockCenterY:0.56,shockRadius:0,shockStrength:0,heatShimmer:0,godRayStrength:0}},getSceneMetrics(){return{pipeline:"zero-polygon-glsl-raymarch",polygonMeshes:0,fullscreenTriangles:1,qualityTier:o.qualityTier,terrainSteps:o.terrainSteps,binaryRefineSteps:o.binaryRefineSteps,cloudSteps:o.cloudSteps,crepuscularSteps:o.crepuscularSteps,shadowSteps:o.shadowSteps,stepFactor:o.stepFactor,resolution:[B,$]}},dispose(){DQ.remove(y),O.dispose(),j.dispose(),e.dispose()}}}return{DOLOMITES_MAX_STEP_FACTOR:0.42,DOLOMITES_VERTEX_SHADER:$0,DOLOMITES_FRAGMENT_SHADER:Y0,getDolomitesRaymarchBudget:SQ,computeDolomitesAudioDrive:CQ,buildDolomitesRaymarchScene:sQ}}();if(!IQ["cinema-sahara-raymarch.js"])IQ["cinema-sahara-raymarch.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],nQ=0.45;function SQ(DQ=0,AQ=!1){if(AQ)return{qualityTier:Math.max(0,Math.min(3,Math.round(Number(DQ)||0))),terrainSteps:128,binaryRefineSteps:6,veilSteps:24,shadowSteps:20,stepFactor:0.42};let dQ=Math.max(0,Math.min(3,Math.round(Number(DQ)||0)));return[{qualityTier:0,terrainSteps:148,binaryRefineSteps:6,veilSteps:32,shadowSteps:28,stepFactor:0.4},{qualityTier:1,terrainSteps:132,binaryRefineSteps:6,veilSteps:28,shadowSteps:24,stepFactor:0.42},{qualityTier:2,terrainSteps:118,binaryRefineSteps:6,veilSteps:24,shadowSteps:20,stepFactor:0.44},{qualityTier:3,terrainSteps:104,binaryRefineSteps:6,veilSteps:20,shadowSteps:18,stepFactor:0.45}][dQ]}function pQ(DQ,AQ,dQ){if(!Number.isFinite(DQ))return AQ;return DQ<AQ?AQ:DQ>dQ?dQ:DQ}function CQ(DQ={},AQ=0){let dQ=Number(AQ)||0,xQ=dQ===2?1.22:dQ===1?1.12:dQ===3?0.64:1,E=pQ(DQ.subBass??DQ.bass??0,0,1.5),y=pQ(DQ.bass??E,0,1.5),e=pQ(DQ.mid??0,0,1.5),KQ=pQ(DQ.high??0,0,1.5),O=pQ(DQ.energy??y*0.55+e*0.3+KQ*0.15,0,1.5),o=pQ(DQ.incandescence??0.16+E*0.52+O*0.32,0,1.5),L=pQ(DQ.spectralFlux??0,0,1.5),j=pQ(DQ.spectralCentroid??0.38,0,1),z=pQ(DQ.idleBlend??(O<0.025?1:0),0,1),B=pQ(1-z*0.92,0.08,1),$=pQ((E*0.56+y*0.24+O*0.2)*B,0,1.35),P=pQ(($*0.9+Math.max(0,o-0.16)*0.44)*xQ,0,1.45),X=pQ(($*0.94+e*0.26*B+L*0.28)*xQ,0,1.45),Y=pQ((L*0.92+Math.max(0,y-0.28)*0.36)*B*xQ,0,1.3),K=pQ((KQ*0.62+L*0.54+e*0.2)*B*xQ,0,1.35),W=pQ((j-0.38)*0.7*B+$*0.16,-0.24,0.42);return{sunGlowBoost:P,veilBoost:X,gustBoost:Y,glintBoost:K,heatWarmth:W,activeWeight:B,rigMul:xQ,idleBlend:z}}function zQ(DQ=256){let AQ=new Uint8Array(DQ*DQ*4),dQ=1518244307,xQ=()=>{return dQ=Math.imul(dQ,1664525)+1013904223>>>0,dQ>>>24};for(let y=0;y<DQ*DQ;y++){let e=y*4;AQ[e]=xQ(),AQ[e+1]=xQ(),AQ[e+2]=xQ(),AQ[e+3]=xQ()}for(let y=0;y<DQ;y++)for(let e=0;e<DQ;e++){let KQ=e+37&DQ-1,O=y+17&DQ-1;AQ[(y*DQ+e)*4+1]=AQ[(O*DQ+KQ)*4];let o=e+91&DQ-1,L=y+53&DQ-1;AQ[(y*DQ+e)*4+3]=AQ[(L*DQ+o)*4+2]}let E=new Q.DataTexture(AQ,DQ,DQ,Q.RGBAFormat);return E.wrapS=Q.RepeatWrapping,E.wrapT=Q.RepeatWrapping,E.magFilter=Q.LinearFilter,E.minFilter=Q.LinearFilter,E.generateMipmaps=!1,E.needsUpdate=!0,E}let $0=`varying vec2 vUv;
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
}`;function sQ(DQ,AQ,dQ={}){let{qualityTier:xQ=0,isSoftwareGl:E=!1}=dQ||{},y=new Q.Group;y.name="sahara-dunes-zero-polygon-raymarch",DQ.add(y);let e=zQ(256),KQ=AQ?.blueNoise||e,O=new Q.BufferGeometry;O.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let o=SQ(xQ,E),L={uNoiseTex:{value:e},uBlueNoiseTex:{value:KQ},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:4},uSlowTime:{value:2},uSunGlowBoost:{value:0.2},uVeilBoost:{value:0.2},uGustBoost:{value:0},uGlintBoost:{value:0.16},uHeatWarmth:{value:0},uStageRig:{value:0},uCamPos:{value:new Q.Vector3(6.5,16,31)},uCamTarget:{value:new Q.Vector3(2,12.6,-54)},uTanHalfFov:{value:Math.tan(42*Math.PI/360)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uTerrainSteps:{value:o.terrainSteps},uVeilSteps:{value:o.veilSteps},uShadowSteps:{value:o.shadowSteps},uStepFactor:{value:o.stepFactor}},j=new Q.ShaderMaterial({uniforms:L,vertexShader:$0,fragmentShader:Y0,depthWrite:!1,depthTest:!1,toneMapped:!1}),z=new Q.Mesh(O,j);z.frustumCulled=!1,z.renderOrder=0,y.add(z);let B=1600,$=1200;return{root:y,scaleTier:V0.TIER_1_COSMIC,bgColor:2495760,vFovDeg:42,initialTime:4,exposure:1,chromatic:0.0008,vignette:0.24,grain:0.01,anamorphic:0.08,anamorphicTint:16752712,gradeSat:1.08,bloom:{threshold:1.24,strength:0.28,radius:0.34},cameraConfig:{baseDist:31,heroHalfWidth:26,margin:1.08,minFactor:0.9,maxFactor:1.34},update({ballistics:P,camera:X,adaptiveDist:Y,yaw:K,pitch:W,stageRig:F,qualityTier:C,colorTintHex:m,colorTintStrength:Z,resolutionWidth:x,resolutionHeight:k}){let d=Number.isFinite(C)?C:xQ;if(o=SQ(d,E),L.uTerrainSteps.value=o.terrainSteps,L.uVeilSteps.value=o.veilSteps,L.uShadowSteps.value=o.shadowSteps,L.uStepFactor.value=o.stepFactor,x>0&&k>0)B=x,$=k,L.uResolution.value.set(x,k);let U=CQ(P,F);if(L.uTime.value=P.time,L.uSlowTime.value=P.slowTime,L.uSunGlowBoost.value=U.sunGlowBoost,L.uVeilBoost.value=U.veilBoost,L.uGustBoost.value=U.gustBoost,L.uGlintBoost.value=U.glintBoost,L.uHeatWarmth.value=U.heatWarmth,L.uStageRig.value=Number(F)||0,m&&Z>0.001)L.uTintColor.value.set(m),L.uTintStrength.value=Math.max(0,Math.min(0.84,Z));else L.uTintColor.value.setHex(16777215),L.uTintStrength.value=0;let h=6.5+Math.sin(P.slowTime*0.065)*2.4+K*11+(P.tremorX||0)*0.8,n=Math.max(12.8,16+Math.cos(P.slowTime*0.055)*0.45+W*3.6),S=31+(Y-31)*0.44,g=2+K*4.5,_=12.6+W*5.2,H=-54;if(L.uCamPos.value.set(h,n,S),L.uCamTarget.value.set(g,_,H),L.uTanHalfFov.value=Math.tan((X?.fov||42)*Math.PI/360),X)X.position.set(h,n,S),X.lookAt(g,_,H);return{shockCenterX:0.5,shockCenterY:0.54,shockRadius:0,shockStrength:0,heatShimmer:0.0003+U.sunGlowBoost*0.0009,godRayStrength:0}},getSceneMetrics(){return{pipeline:"zero-polygon-glsl-raymarch",polygonMeshes:0,spriteParticles:0,fullscreenTriangles:1,qualityTier:o.qualityTier,terrainSteps:o.terrainSteps,binaryRefineSteps:o.binaryRefineSteps,veilSteps:o.veilSteps,shadowSteps:o.shadowSteps,stepFactor:o.stepFactor,resolution:[B,$]}},dispose(){DQ.remove(y),O.dispose(),j.dispose(),e.dispose()}}}return{SAHARA_MAX_STEP_FACTOR:0.45,SAHARA_VERTEX_SHADER:$0,SAHARA_FRAGMENT_SHADER:Y0,getSaharaRaymarchBudget:SQ,computeSaharaAudioDrive:CQ,buildSaharaRaymarchScene:sQ}}();if(!IQ["cinema-scenes-batch1.js"])IQ["cinema-scenes-batch1.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{tileableFbm2D:nQ,tileableRidged2D:SQ}=IQ["cinema-math.js"],{createAtmosphereSky:pQ,projectCrepuscularSource:CQ}=IQ["atmosphere-sky.js"],{REFLECTION_EXCLUDE_LAYER:zQ,createPlanarReflection:$0,createWetSurfaceMaterial:Y0}=IQ["planar-reflection.js"],{createVolumetricStrataLayer:sQ}=IQ["volumetric-strata.js"],{buildIcelandAuroraRaymarchScene:DQ}=IQ["cinema-iceland-raymarch.js"],{buildNeonRainMegastructureScene:AQ}=IQ["cinema-neon-rain.js"],{buildDolomitesRaymarchScene:dQ}=IQ["cinema-dolomites-raymarch.js"],{buildSaharaRaymarchScene:xQ}=IQ["cinema-sahara-raymarch.js"];function E(X,Y,K=4,W=17){let F=(X*0.125%1+1)%1,C=(Y*0.125%1+1)%1;return nQ(F,C,8,K,W)}function y(X,Y,K=4,W=31){let F=(X*0.125%1+1)%1,C=(Y*0.125%1+1)%1;return SQ(F,C,8,K,W)}function e(X=1337){let Y=X>>>0;return()=>{return Y=Math.imul(Y,1664525)+1013904223>>>0,Y/4294967296}}let KQ=new Q.Vector3,O={x:0.5,y:0.5,visibility:0},o=new Q.Object3D,L=new Q.Color;function j(X,Y,K={}){return AQ(X,Y,K)}function z(X,Y,K={}){return DQ(X,Y,K)}function B(X,Y){let K=[];X.background=new Q.Color(66054),X.environment=Y.envRT.texture,X.environmentIntensity=0.25;let W=pQ({radius:340,sunDir:[0,0.14,-0.99],sunIntensity:0.1,sunDiscSize:0,turbidity:1,mieG:0.85,horizonHaze:0.12,horizonColor:132107,zenithTint:66054,alpenglowColor:1451080,alpenglowStrength:0.06,starIntensity:1.35,nightFloor:0.015});X.add(W.mesh),K.push(W);let F=175,C=-182.5,m=-62,Z=new Q.SphereGeometry(F,96,48,0,Math.PI*2,0,Math.PI*0.42),x=new Q.ShaderMaterial({uniforms:{tCrust:{value:Y.planetCrust.map},uTime:{value:0},uAudio:{value:0}},vertexShader:`varying vec3 vWorldPos;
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
}`,fog:!1}),k=new Q.Mesh(Z,x);k.position.set(0,C,m),X.add(k),K.push(Z,x);let d=new Q.SphereGeometry(F*1.016,96,40,0,Math.PI*2,0,Math.PI*0.4),U=new Q.ShaderMaterial({uniforms:{uAudio:{value:0}},vertexShader:`varying vec3 vWorldPos;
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
}`,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.BackSide,fog:!1}),h=new Q.Mesh(d,U);h.position.set(0,C,m),X.add(h),K.push(d,U);let n=new Q.Vector3(0,4.6,-42),S=7.4,g=new Q.PlaneGeometry(118,72,1,1),_={tNoise:{value:Y.noiseLut},uTime:{value:0},uBass:{value:0},uHigh:{value:0},uShockPhase:{value:0},uShockAmp:{value:0},uRigColor:{value:new Q.Color(14413567)}},H=new Q.ShaderMaterial({uniforms:_,vertexShader:`varying vec2 vUv;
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
}`,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,fog:!1}),c=new Q.Mesh(g,H);c.position.copy(n),c.renderOrder=3,X.add(c),K.push(g,H);let i=new Q.SphereGeometry(S,64,48),r={tAlbedo:{value:Y.planetCrust.map},tNormal:{value:Y.planetCrust.normalMap},uEarthshine:{value:0.15},uCoronaBounce:{value:0}},J=new Q.ShaderMaterial({uniforms:r,vertexShader:`varying vec3 vWorldPos;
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
}`,fog:!1}),V=new Q.Mesh(i,J);V.position.copy(n),V.rotation.y=0.72,V.renderOrder=2,X.add(V),K.push(i,J);let N=new Q.Vector3(0,0.12,-1).normalize(),D=0,q=0;return{scaleTier:V0.TIER_1_COSMIC,vFovDeg:40,initialTime:2.8,exposure:0.98,chromatic:0.0014,vignette:0.3,grain:0.013,bloom:{threshold:1.38,strength:0.28,radius:0.3},cameraConfig:{baseDist:38,heroHalfWidth:26,margin:1.12,minFactor:0.9,maxFactor:1.42},update({ballistics:I,camera:M,adaptiveDist:G,yaw:A,pitch:T,dt:f,stageRig:b}){let p=b===2?1.25:b===1?1.12:b===3?0.56:1,u=(I.bass*0.55+I.subBass*0.15+I.incandescence*0.3)*p,JQ=(I.high*0.7+I.coreFlash*0.45)*p;if(I.coreFlash>0.28&&q<0.25)D=0,q=Math.min(0.95,0.45+I.coreFlash*0.55);if(D+=f*0.32,q=Math.max(0,q-f*0.24),D>1.2)q=0;let YQ=Math.max(D,I.shockwavePhase<1?I.shockwavePhase:D),v=Math.max(q,I.shockwaveAmp*0.75);W.uniforms.uTime.value=I.time,x.uniforms.uTime.value=I.slowTime,x.uniforms.uAudio.value=u,U.uniforms.uAudio.value=u,_.uTime.value=I.slowTime,_.uBass.value=u,_.uHigh.value=JQ,_.uShockPhase.value=YQ,_.uShockAmp.value=v,_.uRigColor.value.setHex(b===2?10416383:b===1?16773336:14413567),r.uCoronaBounce.value=u,V.rotation.y=0.72+I.slowTime*0.008;let R=Math.sin(I.slowTime*0.08)*2.4+A*12+I.tremorX*1.4,l=3.6+Math.cos(I.slowTime*0.07)*0.6+T*6+I.tremorY*1.4,a=G-38+10;return M.position.set(R,l,a),KQ.set(0,2.2,-42),M.lookAt(KQ),c.quaternion.copy(M.quaternion),N.copy(n).sub(M.position).normalize(),CQ(N,M,O),{shockCenterX:O.x,shockCenterY:O.y,shockRadius:0.12+YQ*0.42,shockStrength:v*0.006,heatShimmer:0,godRayX:O.x,godRayY:O.y,godRayStrength:O.visibility*(0.05+JQ*0.06)*(b===3?0.35:1),godRayColor:13427455,godRayDecay:0.86}},dispose(){K.forEach((I)=>I.dispose?.())}}}function $(X,Y,K={}){return dQ(X,Y,K)}function P(X,Y,K={}){return xQ(X,Y,K)}return{buildNeonRainScene:j,buildIcelandAuroraScene:z,buildSolarEclipseScene:B,buildDolomitesAlpenglowScene:$,buildSaharaDunesScene:P}}();if(!IQ["cinema-supercell-raymarch.js"])IQ["cinema-supercell-raymarch.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{NavierStokesSolver:nQ}=IQ["fluid-solver.js"],SQ=40,pQ=64;function CQ(xQ=0,E=!1){let y=Math.max(0,Math.min(3,Math.round(Number(xQ)||0)));if(E)return{qualityTier:y,cloudSteps:48,lightSteps:5,rainSteps:12,terrainSteps:36,jacobiIterations:12};return[{qualityTier:0,cloudSteps:64,lightSteps:6,rainSteps:16,terrainSteps:48,jacobiIterations:20},{qualityTier:1,cloudSteps:56,lightSteps:6,rainSteps:14,terrainSteps:42,jacobiIterations:17},{qualityTier:2,cloudSteps:48,lightSteps:5,rainSteps:12,terrainSteps:36,jacobiIterations:14},{qualityTier:3,cloudSteps:40,lightSteps:4,rainSteps:10,terrainSteps:32,jacobiIterations:12}][y]}function zQ(xQ,E,y){if(!Number.isFinite(xQ))return E;return xQ<E?E:xQ>y?y:xQ}function $0(xQ={},E=0,y="precision"){let e=Number(E)||0,KQ=y==="club"?1.18:y==="chill"?0.86:1,O=zQ(xQ.subBass??xQ.bass??0,0,1.5),o=zQ(xQ.bass??O,0,1.5),L=zQ(xQ.mid??0,0,1.5),j=zQ(xQ.high??0,0,1.5),z=zQ(xQ.energy??o*0.55+L*0.3+j*0.15,0,1.5),B=zQ(xQ.spectralFlux??0,0,1.5),$=zQ(xQ.incandescence??0.18+O*0.48+z*0.34,0,1.5),P=zQ(xQ.idleBlend??(z<0.025?1:0),0,1),X=Number.isFinite(xQ.simTime)?xQ.simTime:Number(xQ.time)||0,Y=zQ(1-P*0.9,0.1,1),K=zQ((O*0.52+o*0.28+z*0.2)*Y,0,1.4),W=zQ((0.92+O*1.15+z*0.42)*KQ,0.82,2.65),F=zQ((0.95+o*0.88+L*0.54)*KQ,0.85,2.55),C=zQ((0.48+B*1.35+j*0.45)*KQ,0.42,2.4),m=zQ((1.18+O*0.96+L*0.32)*KQ,1.05,2.6),Z=zQ(22+L*8.5+B*12.5,20,42),x=zQ(0.52+O*0.44+z*0.18,0.48,1.18),k=zQ(xQ.lightningFlash??0,0,1.5),d=zQ(xQ.coreFlash??0,0,1.5),U=Math.pow(0.5+0.5*Math.sin(X*3.15+0.6),4),h=Math.pow(0.5+0.5*Math.sin(X*4.7+2.3),5),n=zQ((K*0.72+B*0.65)*(0.48+0.78*U),0,1.35)*zQ((z-0.08)*3.5,0,1),S=zQ((L*0.55+B*0.85+j*0.32)*(0.36+0.88*h),0,1.25)*zQ((z-0.1)*3.5,0,1),g=e===3?1.28:e===2?1.14:1,_=zQ(Math.max(k*1.08+Math.max(0,d-0.35)*0.82,n)*g,0,1.55),H=zQ(Math.max(k*0.62+B*0.58*Y,S)*g,0,1.35),c=zQ(K*0.55+Math.max(0,$-0.18)*0.42,0,1.25),i=zQ(0.28+O*0.24+z*0.14,0.26,0.72);return{updraftForce:W,inflowTorque:F,shearEddyBoost:C,swirlStrength:m,vorticityStrength:Z,buoyancy:x,lightningA:_,lightningB:H,anvilGlowBoost:c,rotationSpeed:i,activeWeight:Y,modeGain:KQ,liveDrive:K}}function Y0(xQ=256){let E=new Uint8Array(xQ*xQ*4),y=999421127,e=()=>{return y=Math.imul(y,1664525)+1013904223>>>0,y>>>24};for(let O=0;O<xQ*xQ;O++){let o=O*4;E[o]=e(),E[o+1]=e(),E[o+2]=e(),E[o+3]=e()}for(let O=0;O<xQ;O++)for(let o=0;o<xQ;o++){let L=o+37&xQ-1,j=O+17&xQ-1;E[(O*xQ+o)*4+1]=E[(j*xQ+L)*4];let z=o+91&xQ-1,B=O+53&xQ-1;E[(O*xQ+o)*4+3]=E[(B*xQ+z)*4+2]}let KQ=new Q.DataTexture(E,xQ,xQ,Q.RGBAFormat);return KQ.wrapS=Q.RepeatWrapping,KQ.wrapT=Q.RepeatWrapping,KQ.magFilter=Q.LinearFilter,KQ.minFilter=Q.LinearFilter,KQ.generateMipmaps=!1,KQ.needsUpdate=!0,KQ}let sQ=`varying vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.0, 1.0);
}`,DQ=`precision highp float;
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
}`;function AQ(xQ,E,y){xQ.resetEmitters();let e=E*(0.82+y.rotationSpeed*0.55),KQ=y.updraftForce,O=y.inflowTorque,o=y.shearEddyBoost;for(let B=0;B<4;B++){let $=e+B*(Math.PI*0.5),P=0.2+0.035*Math.sin(e*1.15+B*1.7),X=0.5+Math.cos($)*P,Y=0.5+Math.sin($)*P,K=-Math.sin($),W=Math.cos($),F=-Math.cos($),C=-Math.sin($);xQ.setEmitter(B,{x:X,y:Y,radius:0.088,fx:(K*2.65+F*0.62)*O,fy:(W*2.65+C*0.62)*O,temp:1.05+KQ*0.45,dyeR:1.42*(0.78+KQ*0.28),dyeG:1.08*(0.72+O*0.3),dyeB:0,dyeA:0.92,active:1})}let L=e*1.35;xQ.setEmitter(4,{x:0.5+Math.cos(L)*0.05,y:0.5+Math.sin(L)*0.05,radius:0.115,fx:-Math.sin(L)*1.85*KQ,fy:Math.cos(L)*1.85*KQ,temp:1.35+KQ*0.55,dyeR:1.65,dyeG:1.32,dyeB:0,dyeA:1,active:1});let j=-e*0.62+0.8,z=0.34+0.04*Math.cos(e*0.9);xQ.setEmitter(5,{x:0.5+Math.cos(j)*z,y:0.5+Math.sin(j)*z,radius:0.092,fx:(-Math.sin(j)*2.15+Math.cos(j)*0.85)*o,fy:(Math.cos(j)*2.15+Math.sin(j)*0.85)*o,temp:0.85+o*0.35,dyeR:1.08,dyeG:1.24,dyeB:0,dyeA:0.82,active:1})}function dQ(xQ,E,y={}){let{renderer:e=null,qualityTier:KQ=0,isSoftwareGl:O=!1}=y||{},o=new Q.Group;o.name="supercell-mesocyclone-zero-polygon-volumetric",xQ.add(o);let L=new nQ(e,{profile:"storm",aspect:1,qualityTier:KQ,isSoftwareGl:Boolean(O),baseVelHeight:256,dyeMultiplier:2,jacobiIterations:20,wrapS:Q.ClampToEdgeWrapping,wrapT:Q.ClampToEdgeWrapping}),j=Y0(256),z=E?.blueNoise||j,B=new Q.BufferGeometry;B.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let $=CQ(KQ,O),P=$0({energy:0,bass:0,mid:0,high:0,simTime:4},0,"precision"),X=0.65,Y=1600,K=1200,W={uNoiseTex:{value:j},uBlueNoiseTex:{value:z},uFluidVel:{value:L.velocityTexture},uFluidScalar:{value:L.scalarTexture},uFluidCurl:{value:L.curlTexture},uFluidEncoded:{value:L.encodedMode?1:0},uFluidEncodeRange:{value:L.encodeRange},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:4},uSimTime:{value:4},uStormAngle:{value:X},uAnvilGlow:{value:0.25},uEnergy:{value:0},uStageRig:{value:0},uLightningA:{value:0},uLightningB:{value:0},uFlashPosA:{value:new Q.Vector3(2,16.5,-54)},uFlashPosB:{value:new Q.Vector3(-12,21,-60)},uCamPos:{value:new Q.Vector3(0,4.4,22)},uCamTarget:{value:new Q.Vector3(0,14.5,-58)},uTanHalfFov:{value:Math.tan(42*Math.PI/360)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uCloudSteps:{value:$.cloudSteps},uLightSteps:{value:$.lightSteps},uRainSteps:{value:$.rainSteps},uTerrainSteps:{value:$.terrainSteps}},F=new Q.ShaderMaterial({uniforms:W,vertexShader:sQ,fragmentShader:DQ,depthWrite:!1,depthTest:!1,toneMapped:!1}),C=new Q.Mesh(B,F);C.frustumCulled=!1,C.renderOrder=0,o.add(C);let m=()=>{W.uFluidVel.value=L.velocityTexture,W.uFluidScalar.value=L.scalarTexture,W.uFluidCurl.value=L.curlTexture,W.uFluidEncoded.value=L.encodedMode?1:0,W.uFluidEncodeRange.value=L.encodeRange};if(e){let Z=O?60:80;L.warmup(e,Z,(x,k,d,U)=>{let h=$0({bass:0.42,mid:0.36,high:0.28,energy:0.36,simTime:U+1},0,"precision");AQ(x,U+1,h)},0.02),m()}return{root:o,scaleTier:V0.TIER_1_COSMIC,bgColor:659481,vFovDeg:42,initialTime:5.5,exposure:1.02,chromatic:0.0008,vignette:0.28,grain:0.011,anamorphic:0.1,anamorphicTint:10401023,gradeSat:1.06,bloom:{threshold:1.18,strength:0.34,radius:0.36},cameraConfig:{baseDist:22,heroHalfWidth:34,margin:1.06,minFactor:0.92,maxFactor:1.28},warmup(Z,x=80,k=null,d={}){if(!Z)return;let U=d.qualityTier??KQ,h=d.isSoftwareGl??Boolean(O);L.syncBudget(Z,{aspect:1,qualityTier:U,isSoftwareGl:h});let n=k?.bass??0.48,S=k?.mid??0.4,g=k?.high??0.32,_=k?.rmsLin??0.42,H=Math.max(40,Math.min(120,Math.round(Number(x)||80)));L.warmup(Z,H,(c,i,r,J)=>{let V=$0({bass:n,mid:S,high:g,energy:_,simTime:J+1},0,"precision");AQ(c,J+1,V)},0.02),m()},update({ballistics:Z,camera:x,adaptiveDist:k,yaw:d,pitch:U,dt:h=0.016666666666666666,stageRig:n=0,ballisticsMode:S="precision",pointer:g=null,qualityTier:_,colorTintHex:H,colorTintStrength:c,resolutionWidth:i,resolutionHeight:r}){let J=Number.isFinite(_)?_:KQ;if($=CQ(J,O),W.uCloudSteps.value=$.cloudSteps,W.uLightSteps.value=$.lightSteps,W.uRainSteps.value=$.rainSteps,W.uTerrainSteps.value=$.terrainSteps,i>0&&r>0)Y=i,K=r,W.uResolution.value.set(i,r);let V=Math.max(0.004,Math.min(0.05,Number(h)||0.016666666666666666)),N=$0(Z,n,S);if(P=N,X+=V*N.rotationSpeed,W.uTime.value=Z.time,W.uSimTime.value=Z.simTime,W.uStormAngle.value=X,W.uAnvilGlow.value=N.anvilGlowBoost,W.uEnergy.value=zQ(Z.energy??0,0,1.5),W.uStageRig.value=Number(n)||0,AQ(L,Z.simTime,N),g&&g.active>0.01){let b=6.5*N.modeGain;L.setPointerWake({x:g.u,y:g.v,dx:g.du*b,dy:g.dv*b,radius:0.055,active:Math.min(0.65,g.active),dyeR:0.55,dyeG:0.65,dyeB:0,dyeA:0.45})}L.setDynamicParams({swirlStrength:N.swirlStrength,buoyancy:N.buoyancy,vorticityStrength:N.vorticityStrength,advectScale:1.02+N.liveDrive*0.28});let D=(Z.lightningSeed||0)*2.9+Math.floor(Z.simTime*1.15)*1.73,q=D*1.61+2.4;if(W.uFlashPosA.value.set(Math.cos(D)*10.5,12.5+Math.abs(Math.sin(D*1.3))*6.5,-50+Math.sin(D)*5.5),W.uFlashPosB.value.set(Math.cos(q)*18+3,19.5+Math.abs(Math.cos(q*1.1))*5.5,-53+Math.sin(q)*6.5),W.uLightningA.value=N.lightningA,W.uLightningB.value=N.lightningB,H&&c>0.001)W.uTintColor.value.set(H),W.uTintStrength.value=Math.max(0,Math.min(0.84,c));else W.uTintColor.value.setHex(16777215),W.uTintStrength.value=0;let I=Math.sin(Z.slowTime*0.085)*3.8+d*14+(Z.tremorX||0)*2.2,M=Math.max(2.6,4.4+Math.cos(Z.slowTime*0.075)*0.35+U*3.2+(Z.tremorY||0)*1.4),G=22+(k-22)*0.36,A=d*6.5,T=14.5+U*4,f=-58;if(W.uCamPos.value.set(I,M,G),W.uCamTarget.value.set(A,T,f),W.uTanHalfFov.value=Math.tan((x?.fov||42)*Math.PI/360),x)x.position.set(I,M,G),x.lookAt(A,T,f);return{shockCenterX:0.5,shockCenterY:0.45,shockRadius:0,shockStrength:0,godRayStrength:0,anamorphic:0.09+N.lightningA*0.14}},preRender(Z,x,{qualityTier:k=0,isSoftwareGl:d=!1,dt:U=0.016666666666666666,time:h=0}={}){if(L.syncBudget(Z,{aspect:1,qualityTier:k,isSoftwareGl:d}))L.warmup(Z,d?56:80,(S,g,_,H)=>{AQ(S,H+1,P)},0.02);L.step(Z,U,h),m()},getFluidTelemetry(){return L.getTelemetry()},getSceneMetrics(){let Z=L.getTelemetry();return{pipeline:"zero-polygon-cfd-volumetric-raymarch",polygonMeshes:0,billboardCards:0,fullscreenTriangles:1,qualityTier:$.qualityTier,cloudSteps:$.cloudSteps,lightSteps:$.lightSteps,rainSteps:$.rainSteps,terrainSteps:$.terrainSteps,cfdGrid:[Z.velWidth,Z.velHeight],cfdDyeGrid:[Z.dyeWidth,Z.dyeHeight],jacobiIterations:Z.jacobiIterations,cfdStepCount:Z.stepCount,resolution:[Y,K]}},dispose(){xQ.remove(o),L.dispose(),B.dispose(),F.dispose(),j.dispose()}}}return{SUPERCELL_MIN_CLOUD_STEPS:40,SUPERCELL_MAX_CLOUD_STEPS:64,SUPERCELL_VERTEX_SHADER:sQ,SUPERCELL_FRAGMENT_SHADER:DQ,getSupercellRaymarchBudget:CQ,computeSupercellAudioDrive:$0,buildSupercellVolumetricScene:dQ}}();if(!IQ["cinema-scenes-fluid.js"])IQ["cinema-scenes-fluid.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{tileableFbm2D:nQ,tileableRidged2D:SQ}=IQ["cinema-math.js"],{createAtmosphereSky:pQ,projectCrepuscularSource:CQ}=IQ["atmosphere-sky.js"],{createVolumetricStrataLayer:zQ}=IQ["volumetric-strata.js"],{NavierStokesSolver:$0}=IQ["fluid-solver.js"],{buildSupercellVolumetricScene:Y0}=IQ["cinema-supercell-raymarch.js"];function sQ(E){let y=E>>>0;return function e(){y|=0,y=y+1831565813|0;let KQ=Math.imul(y^y>>>15,1|y);return KQ=KQ+Math.imul(KQ^KQ>>>7,61|KQ)^KQ,((KQ^KQ>>>14)>>>0)/4294967296}}function DQ(E){if(E==="fast")return 1.18;if(E==="smooth")return 0.78;if(E==="analog")return 0.66;return 1}function AQ(E,y,e={}){let KQ=[],O=(g)=>{return KQ.push(g),g},o=e.renderer||null,L=Math.max(1,Math.min(3.6,Number(e.aspect)||1.7777777777777777));E.background=new Q.Color(197381),E.fog=null,E.environment=y.envRT.texture;let j=O(new $0(o,{profile:"ink",aspect:L,qualityTier:e.qualityTier??0,isSoftwareGl:Boolean(e.isSoftwareGl),baseVelHeight:160,dyeMultiplier:1.5,jacobiIterations:12})),z=(g,_,H,c,i,r=1,J=0,V=0)=>{g.resetEmitters();let N=_*0.56,D=(0.95+V*1.15+H*0.45)*r,q=(1.05+c*0.72+i*0.48+J*1.45)*r,I=1+J*0.95+V*0.35;g.setEmitter(0,{x:0.16+0.08*Math.sin(N*0.92),y:0.24+0.07*Math.cos(N*0.74),radius:0.028,fx:(3.15+0.95*Math.cos(N*1.05))*q,fy:(2.25+0.75*Math.sin(N*0.88))*D,temp:1.05+V*0.65,dyeR:1.45*(0.88+V*0.45),dyeG:0.12,dyeB:0,dyeA:1.95*(0.85+J*0.75+i*0.38),active:1}),g.setEmitter(1,{x:0.84+0.08*Math.cos(N*0.84+1.2),y:0.76+0.07*Math.sin(N*0.72),radius:0.036,fx:(-3.25-0.85*Math.sin(N*0.96))*q,fy:(-2.05-0.68*Math.cos(N*0.82))*D,temp:0.72+H*0.4,dyeR:1.95*(0.9+V*0.42),dyeG:0.08,dyeB:0,dyeA:0.85*(0.75+J*0.6),active:1}),g.setEmitter(2,{x:0.76+0.09*Math.sin(N*0.78+2.4),y:0.22+0.07*Math.cos(N*0.66+0.7),radius:0.026,fx:(-2.85+0.75*Math.cos(N*1.12))*q,fy:(2.35+0.68*Math.sin(N*0.78))*D,temp:1.12+c*0.5,dyeR:0.25,dyeG:1.35*(0.72+c*0.55+J*0.55),dyeB:0,dyeA:1.25*(0.75+i*0.55+J*0.45),active:1}),g.setEmitter(3,{x:0.24+0.08*Math.cos(N*0.72+3.8),y:0.78+0.06*Math.sin(N*0.62+1.4),radius:0.025,fx:(2.75+0.72*Math.sin(N*0.98))*q,fy:(-1.95+0.58*Math.cos(N*0.84))*D,temp:0.82+c*0.42,dyeR:0.42,dyeG:1.18*(0.68+c*0.48),dyeB:0,dyeA:1.42*(0.78+J*0.65),active:1});let M=0.5+0.24*Math.sin(N*1.18),G=0.5+0.19*Math.cos(N*1.46);g.setEmitter(4,{x:M,y:G,radius:0.022,fx:Math.cos(N*1.46)*3.45*I*r,fy:-Math.sin(N*1.18)*2.95*I*r,temp:0.95+V*0.75,dyeR:0.35,dyeG:0.22,dyeB:0,dyeA:2.35*(0.9+V*0.42+J*0.85),active:1}),g.setEmitter(5,{x:0.1+0.8*(0.5+0.5*Math.sin(N*0.58)),y:0.5+0.24*Math.cos(N*0.68),radius:0.024,fx:-Math.sin(N*0.58)*2.65*q,fy:Math.cos(N*0.68)*1.85*D,temp:0.88+J*0.55,dyeR:1.15,dyeG:0.58,dyeB:0,dyeA:1.65*(0.8+J*0.72),active:1})},B=O(new Q.PlaneGeometry(1,1,1,1)),$={uScalar:{value:j.scalarTexture},uNormal:{value:j.normalTexture},uCurl:{value:j.curlTexture},uNoiseLut:{value:y.noiseLut},uTime:{value:0},uAspect:{value:L},uBass:{value:0.35},uHigh:{value:0.25},uTransient:{value:0},uGroove:{value:0},uIncandescence:{value:0.45},uCoreFlash:{value:0},uStageRig:{value:0},uHover:{value:new Q.Vector2(0,0)}},P=O(new Q.ShaderMaterial({uniforms:$,depthWrite:!1,depthTest:!1,vertexShader:`varying vec2 vUv;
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
}`})),X=new Q.Mesh(B,P);X.position.set(0,0,0),X.renderOrder=0,E.add(X);let Y=1400,K=sQ(9901),W=O(new Q.BufferGeometry),F=new Float32Array(Y*3),C=new Float32Array(Y*3);for(let g=0;g<Y;g++)F[g*3]=(K()-0.5)*44,F[g*3+1]=(K()-0.5)*16,F[g*3+2]=0.6+K()*3.8,C[g*3]=K()*Math.PI*2,C[g*3+1]=0.35+K()*0.95,C[g*3+2]=0.7+K()*1.6;W.setAttribute("position",new Q.BufferAttribute(F,3)),W.setAttribute("aPhase",new Q.BufferAttribute(C,3));let m=O(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uPixelRatio:{value:1},uHigh:{value:0.25},uTransient:{value:0},uIncandescence:{value:0.45}},vertexShader:`attribute vec3 aPhase;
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
}`})),Z=new Q.Points(W,m);Z.renderOrder=2,E.add(Z);let x=new Q.Vector3(0,0,0),k=0.35,d=0.3,U=0.25,h=0.2,n=0.3,S=1;return{scaleTier:V0.TIER_2_ATMOSPHERIC,vFovDeg:40,initialTime:4,exposure:1.04,chromatic:0.0008,vignette:0.24,grain:0.012,bloom:{threshold:1.18,strength:0.42,radius:0.3},cameraConfig:{baseDist:16,heroHalfWidth:10,margin:1,minFactor:1,maxFactor:1},warmup(g,_=64,H=null,c={}){if(!g)return;let i=Math.max(1,Math.min(3.6,Number(c.aspect)||L));j.syncBudget(g,{aspect:i,qualityTier:c.qualityTier??(e.qualityTier??0),isSoftwareGl:c.isSoftwareGl??Boolean(e.isSoftwareGl)});let r=H?.bass??0.58,J=H?.mid??0.46,V=H?.high??0.38;j.warmup(g,_,(N,D,q,I)=>{let M=0.88+0.34*Math.sin(I*2.8);z(N,I+1.5,r*M,J,V,1.24,0.35*M,0.52*M)},0.025),$.uScalar.value=j.scalarTexture,$.uNormal.value=j.normalTexture,$.uCurl.value=j.curlTexture},update({ballistics:g,camera:_,yaw:H,pitch:c,pixelRatio:i,aspect:r,stageRig:J=0,ballisticsMode:V="precision",pointer:N=null}){let D=g,q=D.fastTransient??D.spectralFlux??0,I=D.punchGroove??D.subBass??0;k=D.bass,d=D.mid,U=D.high,h=q,n=I,S=DQ(V);let M=16;_.position.set(H*0.45,c*0.28,M),_.lookAt(x);let G=Q.MathUtils.degToRad(_.fov||40),A=2*Math.tan(G*0.5)*M*1.08,T=A*Math.max(1,r||1.7777777777777777);if(X.scale.set(T,A,1),z(j,D.simTime,D.bass,D.mid,D.high,S,q,I),N&&N.active>0.01){let f=(26+q*14)*S;j.setPointerWake({x:N.u,y:N.v,dx:N.du*f,dy:N.dv*f,radius:0.032,active:Math.min(1,N.active),dyeR:0.32,dyeG:0.18,dyeB:0,dyeA:1.65})}return j.setDynamicParams({vorticityStrength:28+D.mid*8*S+q*16,buoyancy:0.32+I*0.36*S}),$.uTime.value=D.simTime,$.uAspect.value=Math.max(1,r||1.7777777777777777),$.uBass.value=D.bass,$.uHigh.value=D.high,$.uTransient.value=q,$.uGroove.value=I,$.uIncandescence.value=D.incandescence,$.uCoreFlash.value=D.coreFlash,$.uStageRig.value=J,$.uHover.value.set(H,c),m.uniforms.uTime.value=D.simTime,m.uniforms.uPixelRatio.value=i,m.uniforms.uHigh.value=D.high,m.uniforms.uTransient.value=q,m.uniforms.uIncandescence.value=D.incandescence,{shockStrength:0,heatShimmer:0}},preRender(g,_,{qualityTier:H=0,isSoftwareGl:c=!1,aspect:i=1.7777777777777777,dt:r=0.016666666666666666,time:J=0}={}){if(j.syncBudget(g,{aspect:i,qualityTier:H,isSoftwareGl:c}))j.warmup(g,c?48:64,(N,D,q,I)=>{z(N,I+1.5,Math.max(0.45,k),Math.max(0.35,d),Math.max(0.3,U),S,h,n)},0.016666666666666666);j.step(g,r,J),$.uScalar.value=j.scalarTexture,$.uNormal.value=j.normalTexture,$.uCurl.value=j.curlTexture},getFluidTelemetry(){return j.getTelemetry()},dispose(){KQ.forEach((g)=>g.dispose?.())}}}function dQ(E,y,e={}){let KQ=[],O=(H)=>{return KQ.push(H),H},o=e.renderer||null,L=Math.max(1,Math.min(3.6,Number(e.aspect)||1.7777777777777777));E.background=new Q.Color(198674),E.fog=new Q.FogExp2(397342,0.0052),E.environment=y.envRT.texture;let j=new Q.Vector3(-0.34,0.068,-0.935).normalize(),z=O(pQ({radius:340,sunDir:[j.x,j.y,j.z],sunIntensity:0.62,sunDiscSize:0.008,turbidity:4.8,mieG:0.82,horizonHaze:0.85,horizonColor:1055788,zenithTint:132882,alpenglowColor:4941962,alpenglowStrength:0.28,starIntensity:0.48,nightFloor:0.05}));E.add(z.mesh);let B=O(zQ({type:"valley-clouds",noise3D:y.noise3D,blueNoise:y.blueNoise,center:[0,34,-108],size:[360,34,90],density:0.72,steps:e.isSoftwareGl?14:20,sunDir:[j.x,j.y,j.z],primaryColor:6060184,secondaryColor:528412,accentColor:10203852,opacity:0.78}));E.add(B.mesh);let $=O(new $0(o,{profile:"ocean",aspect:1.6,qualityTier:e.qualityTier??0,isSoftwareGl:Boolean(e.isSoftwareGl),baseVelHeight:256,dyeMultiplier:2,jacobiIterations:18,wrapS:Q.RepeatWrapping,wrapT:Q.RepeatWrapping})),P=(H,c,i,r,J,V=1)=>{H.resetEmitters();let N=c*0.28,D=(0.68+i*0.92)*V,q=(0.58+r*0.65+J*0.5)*V;for(let I=0;I<6;I++){let M=I*1.0472+N*(0.52+I%3*0.16),G=((0.1+I*0.162+0.1*Math.sin(M))%1+1)%1,A=((0.14+I*0.29%0.76+0.09*Math.cos(M*0.85))%1+1)%1,T=(I%2===0?1:-1)*(0.85+0.38*Math.sin(M*1.3));H.setEmitter(I,{x:G,y:A,radius:0.068+I%2*0.016,fx:(2.15+0.65*Math.cos(M))*q,fy:T*D,temp:0.52+i*0.55,dyeR:(1.28+J*0.58)*(0.8+i*0.42),dyeG:(1.35+i*0.95)*(0.78+r*0.5),dyeB:0,dyeA:0.9,active:1})}},X=O(new Q.PlaneGeometry(360,195,220,150));X.rotateX(-Math.PI*0.5);let Y={uTime:{value:0},uSlowTime:{value:0},uSwellAmp:{value:1},uBioGain:{value:1},uFoamGain:{value:1},uHigh:{value:0.25},uCoreFlash:{value:0},uSunDir:{value:j.clone()},uSkyHorizon:{value:new Q.Color(2045522)},uSkyZenith:{value:new Q.Color(264984)},uMoonTint:{value:new Q.Color(10404072)},uScalar:{value:$.scalarTexture},uNormal:{value:$.normalTexture},uNoiseLut:{value:y.noiseLut},uFogColor:{value:new Q.Color(397342)},uFogDensity:{value:0.0054}},K=O(new Q.ShaderMaterial({uniforms:Y,vertexShader:`uniform float uSlowTime;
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
}`})),W=new Q.Mesh(X,K);W.position.set(0,0,-28),E.add(W);let F=4200,C=sQ(6143),m=O(new Q.BufferGeometry),Z=new Float32Array(F*3),x=new Float32Array(F*4);for(let H=0;H<F;H++)Z[H*3]=(C()-0.5)*165,Z[H*3+1]=0.2+C()*3.8,Z[H*3+2]=-6-C()*88,x[H*4]=C(),x[H*4+1]=0.4+C(),x[H*4+2]=0.7+C()*1.4,x[H*4+3]=C();m.setAttribute("position",new Q.BufferAttribute(Z,3)),m.setAttribute("aAttr",new Q.BufferAttribute(x,4));let k=O(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uPixelRatio:{value:1},uHigh:{value:0.25},uBioGain:{value:1}},vertexShader:`attribute vec4 aAttr;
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
}`})),d=new Q.Points(m,k);E.add(d);let U=new Q.Vector3(0,1.2,-38),h={x:0.5,y:0.5,visibility:0},n=0.42,S=0.34,g=0.28,_=1;return{scaleTier:V0.TIER_1_COSMIC,vFovDeg:40,initialTime:5,exposure:1.02,chromatic:0.0011,vignette:0.26,grain:0.014,bloom:{threshold:1.34,strength:0.4,radius:0.34},cameraConfig:{baseDist:28,heroHalfWidth:16,margin:1.08,minFactor:0.9,maxFactor:1.25},warmup(H,c=72,i=null,r={}){if(!H)return;$.syncBudget(H,{aspect:1.6,qualityTier:r.qualityTier??(e.qualityTier??0),isSoftwareGl:r.isSoftwareGl??Boolean(e.isSoftwareGl)});let J=i?.bass??0.55,V=i?.mid??0.42,N=i?.high??0.35;$.warmup(H,c,(D,q,I,M)=>{P(D,M+1,J,V,N,1)},0.016666666666666666),Y.uScalar.value=$.scalarTexture,Y.uNormal.value=$.normalTexture},update({ballistics:H,camera:c,adaptiveDist:i,yaw:r,pitch:J,pixelRatio:V,stageRig:N=0,ballisticsMode:D="precision",pointer:q=null}){let I=H;if(n=I.bass,S=I.mid,g=I.high,_=DQ(D),N===1)z.uniforms.uSunIntensity.value=1.32,z.uniforms.uHorizonColor.value.setHex(2571864),z.uniforms.uAlpenglowColor.value.setHex(10404072),Y.uSkyHorizon.value.setHex(2967656),Y.uMoonTint.value.setHex(13953279),Y.uFogColor.value.setHex(727081);else if(N===2)z.uniforms.uSunIntensity.value=1.15,z.uniforms.uHorizonColor.value.setHex(2761788),z.uniforms.uAlpenglowColor.value.setHex(13134434),Y.uSkyHorizon.value.setHex(3156292),Y.uMoonTint.value.setHex(9364223),Y.uFogColor.value.setHex(790560);else if(N===3)z.uniforms.uSunIntensity.value=0.28,z.uniforms.uHorizonColor.value.setHex(462102),z.uniforms.uAlpenglowColor.value.setHex(1320506),Y.uSkyHorizon.value.setHex(660516),Y.uMoonTint.value.setHex(4945054),Y.uFogColor.value.setHex(198414);else z.uniforms.uSunIntensity.value=0.62,z.uniforms.uHorizonColor.value.setHex(1055788),z.uniforms.uAlpenglowColor.value.setHex(4941962),Y.uSkyHorizon.value.setHex(1452610),Y.uMoonTint.value.setHex(9155810),Y.uFogColor.value.setHex(331034);if(P($,I.simTime,I.bass,I.mid,I.high,_),q&&q.active>0.01){let T=24*_;$.setPointerWake({x:q.u,y:q.v,dx:q.du*T,dy:q.dv*T,radius:0.052,active:Math.min(1,q.active),dyeR:1.15,dyeG:1.65,dyeB:0,dyeA:0.9})}$.setDynamicParams({vorticityStrength:14.5+I.mid*5*_}),z.uniforms.uTime.value=I.time,z.uniforms.uAudioGlow.value=I.incandescence*0.45,B.uniforms.uTime.value=I.slowTime,B.uniforms.uAudioEnergy.value=I.incandescence*0.55,Y.uTime.value=I.simTime,Y.uSlowTime.value=I.slowTime,Y.uSwellAmp.value=0.88+I.subBass*0.34,Y.uBioGain.value=(N===3?1.24:1)*(0.76+I.incandescence*0.68+I.bass*0.35),Y.uFoamGain.value=0.85+I.high*0.32,Y.uHigh.value=I.high,Y.uCoreFlash.value=I.coreFlash,k.uniforms.uTime.value=I.simTime,k.uniforms.uPixelRatio.value=V,k.uniforms.uHigh.value=I.high,k.uniforms.uBioGain.value=Y.uBioGain.value;let M=Math.sin(I.slowTime*0.11)*0.16+r*0.42,G=6.2+Math.sin(I.slowTime*0.38)*0.55+J*3.8,A=Math.min(34,i*0.72);return c.position.set(Math.sin(M)*A*0.55+I.tremorX*8,Math.max(3.2,G+I.tremorY*6),12+Math.cos(M)*(A*0.45)),c.lookAt(U.x+r*6,U.y+J*3,U.z),z.projectGodRayOrigin(c,h),{godRayX:h.x,godRayY:h.y,godRayStrength:h.visibility*(N===3?0.04:0.16),godRayColor:9352412,godRayDecay:0.88}},preRender(H,c,{qualityTier:i=0,isSoftwareGl:r=!1,dt:J=0.016666666666666666,time:V=0}={}){if($.syncBudget(H,{aspect:1.6,qualityTier:i,isSoftwareGl:r}))$.warmup(H,r?54:68,(D,q,I,M)=>{P(D,M+1,Math.max(0.45,n),Math.max(0.35,S),Math.max(0.3,g),_)},0.016666666666666666);$.step(H,J,V),Y.uScalar.value=$.scalarTexture,Y.uNormal.value=$.normalTexture},getFluidTelemetry(){return $.getTelemetry()},dispose(){KQ.forEach((H)=>H.dispose?.())}}}function xQ(E,y,e={}){return Y0(E,y,e)}return{buildAbyssalInkGoldScene:AQ,buildPelagicSwellScene:dQ,buildSupercellMesocycloneScene:xQ}}();if(!IQ["cinema-metro-monorail.js"])IQ["cinema-metro-monorail.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{createPlanarReflection:nQ,REFLECTION_EXCLUDE_LAYER:SQ}=IQ["planar-reflection.js"],{createVolumetricStrataLayer:pQ}=IQ["volumetric-strata.js"],CQ=Object.freeze({vFovDeg:42,physicalScaleTier:2,trackOffset:2.48,beamWidth:0.92,beamHeight:1.56,inboundCarCount:5,outboundCarCount:4,carLength:9,carSpacing:9.68,inboundCruiseSpeed:11.2,outboundCruiseSpeed:11.6,cycleLength:184,initialTime:0,inboundStartS:-16.8,outboundStartS:-23.5,stationStartS:-20,stationEndS:-66,viaductLedSegments:48,canopyLedSegments:32,hasFeedbackBuffer:!1,usesMotionTrailSmear:!1});function zQ(J,V,N){if(!Number.isFinite(J))return V;return J<V?V:J>N?N:J}function $0(J){let V=J>>>0;return function N(){V|=0,V=V+1831565813|0;let D=Math.imul(V^V>>>15,1|V);return D=D+Math.imul(D^D>>>7,61|D)^D,((D^D>>>14)>>>0)/4294967296}}function Y0(J=0){let V=Number.isFinite(J)?J:0,N=0.0142,D=5.4*Math.sin(V*0.0142)+0.00048*V*V,q=0.07668000000000001*Math.cos(V*0.0142)+0.00096*V,I=1/Math.hypot(q,1),M=q*I,G=I,A=G,T=-M,f=Math.atan2(M,G);return{x:D,y:0,z:V,tx:M,tz:G,nx:A,nz:T,yaw:f}}function sQ(J=0,V=0,N=0){let D=Y0(J);return{x:D.x+D.nx*V,y:N,z:D.z+D.nz*V,tx:D.tx,tz:D.tz,nx:D.nx,nz:D.nz,yaw:D.yaw}}function DQ(J=0,V=0,N=1){let D=Number.isFinite(J)?J:0,q=Math.max(0,Math.floor(Number(V)||0)),I=N>=0?1:-1,M=CQ.cycleLength,G,A,T;if(I>0){A=CQ.inboundCruiseSpeed;let p=(CQ.inboundStartS+D*A+136)%M;G=(p<0?p+M:p)-136,T=-CQ.trackOffset}else{A=CQ.outboundCruiseSpeed;let p=(CQ.outboundStartS-D*A+162)%M;G=(p<0?p+M:p)-162,T=CQ.trackOffset}let f=G-q*CQ.carSpacing,b=sQ(f,T,0);return{s:f,leadS:G,x:b.x,y:b.y,z:b.z,yaw:b.yaw,tx:b.tx,tz:b.tz,nx:b.nx,nz:b.nz,speed:A,trackOffset:T}}function AQ(J={},V=0){let N=Number(V)||0,D=N===1?1.16:N===2?1.24:N===3?0.65:1,q=zQ(J.subBass??J.bass??0,0,1.5),I=zQ(J.bass??q,0,1.5),M=zQ(J.mid??0,0,1.5),G=zQ(J.high??0,0,1.5),A=zQ(J.energy??I*0.55+M*0.3+G*0.15,0,1.5),T=zQ(J.incandescence??0.18+q*0.5+A*0.32,0,1.5),f=zQ(J.spectralFlux??0,0,1.5),b=zQ(J.idleBlend??(A<0.025?1:0),0,1),p=zQ(1-b*0.94,0.06,1),u=zQ((q*0.64+I*0.36)*p*D,0,1.45),JQ=zQ((M*0.72+A*0.28)*p*D,0,1.4),YQ=zQ((G*0.75+f*0.45)*p*D,0,1.45),v=zQ((q*0.62+Math.max(0,T-0.18)*0.44)*p*D,0,1.35),R=zQ((q*0.5+A*0.38)*p*D,0,1.25),l=zQ(Math.max(0,f-0.1)*1.55*p*D,0,1.35);return{bassPulse:u,midCascade:JQ,highSparkle:YQ,mistGlow:v,headlampBoost:R,sparkFlash:l,activeWeight:p,rigMul:D,idleBlend:b}}function dQ({viaductBuf:J,canopyBuf:V,audioData:N=null,ballistics:D={},dt:q=0.016666666666666666,simTime:I=0}){let M=zQ(q,0.001,0.05),G=1-Math.exp(-M*16),A=1-Math.exp(-M*5.4),T=N?.specSmooth,f=N?.freqMain,b=T&&T.length>=16?T.length:f&&f.length>=16?f.length:0,p=(FQ)=>T?T[FQ]||0:(f[FQ]||0)/255,u=zQ(D.energy??0,0,1.5),JQ=zQ(D.subBass??D.bass??0,0,1.5),YQ=zQ(D.bass??JQ,0,1.5),v=zQ(D.mid??0,0,1.5),R=zQ(D.high??0,0,1.5),l=zQ(D.idleBlend??(u<0.025?1:0),0,1),a=1-l*0.92,ZQ=0;for(let FQ=0;FQ<J.length;FQ++){let $Q=FQ/Math.max(1,J.length-1),LQ=0;if(b>8){let Z0=Math.floor(Math.pow($Q,1.35)*(b*0.28));LQ=p(Math.min(b-1,Z0))}let wQ=0.58+0.42*Math.sin(I*3.2-FQ*0.46),kQ=zQ((LQ*0.52+(JQ*0.58+YQ*0.42)*0.72)*(0.64+0.36*wQ),0,1),gQ=0.11+0.035*Math.sin(I*1.15-FQ*0.35),mQ=zQ(gQ*(0.16+0.84*l)+kQ*a,0.07,1),fQ=Number.isFinite(J[FQ])?J[FQ]:gQ,EQ=fQ+(mQ-fQ)*(mQ>fQ?G:A);J[FQ]=EQ,ZQ+=EQ}let QQ=0;for(let FQ=0;FQ<V.length;FQ++){let $Q=FQ/Math.max(1,V.length-1),LQ=0;if(b>8){let Z0=Math.floor((0.16+Math.pow($Q,1.25)*0.56)*(b-1));LQ=p(Math.min(b-1,Z0))}let wQ=0.54+0.46*Math.sin(I*3.8-FQ*0.52),kQ=zQ((LQ*0.55+(v*0.62+R*0.38)*0.7)*(0.62+0.38*wQ),0,1),gQ=0.12+0.04*Math.cos(I*1.25-FQ*0.4),mQ=zQ(gQ*(0.16+0.84*l)+kQ*a,0.08,1),fQ=Number.isFinite(V[FQ])?V[FQ]:gQ,EQ=fQ+(mQ-fQ)*(mQ>fQ?G:A);V[FQ]=EQ,QQ+=EQ}return{viaductMean:J.length?ZQ/J.length:0,canopyMean:V.length?QQ/V.length:0}}function xQ(J=0,V=0,N=0,D=1.7777777777777777){let q=zQ(Number(J)||0,-0.85,0.85),I=zQ(Number(V)||0,-0.45,0.45),M=Number.isFinite(N)?N:0,G=zQ(Number(D)||1.7777777777777777,0.8,4.2),A=zQ((1.6-G)/0.35,0,1),T=zQ((G-1.78)/1.78,0,1),f=Math.sin(M*0.16)*0.32,b=Math.cos(M*0.12)*0.15,p=zQ(5.75+A*0.45-T*0.48+f+q*4.2,-2.5,11.5),u=zQ(4.1+A*0.22-T*0.22+b+I*2.2,1.9,8.6),JQ=zQ(16+A*1.65-T*1.25,11.5,19.2),YQ=-0.85+A*0.25+q*2.5,v=1.24+I*1.35,R=-33;return{camX:p,camY:u,camZ:JQ,targetX:YQ,targetY:v,targetZ:-33}}function E(J,V,N,{srgb:D=!0,maxAniso:q=8,repeat:I=!1,repeatX:M=1,repeatY:G=1}={}){let A=document.createElement("canvas");A.width=J,A.height=V;let T=A.getContext("2d");N(T,J,V);let f=new Q.CanvasTexture(A);if(f.colorSpace=D?Q.SRGBColorSpace:Q.NoColorSpace,f.anisotropy=Math.max(1,q),I||M!==1||G!==1)f.wrapS=Q.RepeatWrapping,f.wrapT=Q.RepeatWrapping,f.repeat.set(M,G);else f.wrapS=Q.ClampToEdgeWrapping,f.wrapT=Q.ClampToEdgeWrapping;return f.needsUpdate=!0,f}function y(J=8){let V=$0(30917),N=E(512,512,(I,M,G)=>{I.fillStyle="#434c59",I.fillRect(0,0,M,G);for(let A=0;A<4600;A++){let T=V()*M,f=V()*G,b=1+V()*3.2,p=50+Math.floor(V()*38);I.fillStyle=`rgba(${p}, ${p+5}, ${p+12}, 0.20)`,I.fillRect(T,f,b,b)}for(let A=0;A<72;A++){let T=V()*M,f=2+V()*12,b=I.createLinearGradient(0,0,0,G);b.addColorStop(0,"rgba(20, 25, 34, 0.30)"),b.addColorStop(0.5,"rgba(28, 35, 46, 0.14)"),b.addColorStop(1,"rgba(18, 22, 30, 0.26)"),I.fillStyle=b,I.fillRect(T,0,f,G)}I.strokeStyle="rgba(18, 22, 30, 0.68)",I.lineWidth=2;for(let A=0;A<G;A+=128)I.beginPath(),I.moveTo(0,A+1),I.lineTo(M,A+1),I.stroke();for(let A=0;A<M;A+=128)I.beginPath(),I.moveTo(A+1,0),I.lineTo(A+1,G),I.stroke();I.fillStyle="rgba(15, 19, 27, 0.72)";for(let A=32;A<G;A+=64)for(let T=32;T<M;T+=64)I.beginPath(),I.arc(T,A,2.8,0,Math.PI*2),I.fill()},{srgb:!0,maxAniso:J,repeat:!0}),D=$0(88413),q=E(256,256,(I,M,G)=>{I.fillStyle="#c2c2c2",I.fillRect(0,0,M,G);for(let A=0;A<48;A++){let T=D()*M,f=D()*G,b=18+D()*44,p=12+D()*34,u=I.createRadialGradient(T,f,2,T,f,Math.max(b,p));u.addColorStop(0,"rgba(48, 48, 48, 0.88)"),u.addColorStop(0.65,"rgba(92, 92, 92, 0.45)"),u.addColorStop(1,"rgba(194, 194, 194, 0)"),I.fillStyle=u,I.beginPath(),I.ellipse(T,f,b,p,0,0,Math.PI*2),I.fill()}},{srgb:!1,maxAniso:J,repeat:!0});return{map:N,roughnessMap:q}}function e(J=8){let V=$0(74191),N=document.createElement("canvas");N.width=512,N.height=1024;let D=N.getContext("2d"),q=document.createElement("canvas");q.width=512,q.height=1024;let I=q.getContext("2d");D.fillStyle="#131b2b",D.fillRect(0,0,512,1024),I.fillStyle="#000000",I.fillRect(0,0,512,1024);let M=12,G=44,A=512/M,T=1024/G;for(let p=0;p<G;p++){let u=p%12===5,JQ=u?0.02:0.08+V()*0.28,YQ=V();D.fillStyle="#090e18",D.fillRect(0,p*T,512,6);let v=!1,R="#000000";for(let l=0;l<M;l++){let a=l*A+4,ZQ=p*T+6,QQ=A-8,FQ=T-10;if(D.fillStyle="#1a2538",D.fillRect(a,ZQ,QQ,FQ),l%3===0||V()<0.45){v=!u&&V()<JQ;let $Q=V()<0.4+YQ*0.42,LQ=0.38+V()*0.62;if($Q){let wQ=Math.round(255*LQ),kQ=Math.round((190+V()*42)*LQ),gQ=Math.round((115+V()*48)*LQ);R=`rgb(${wQ},${kQ},${gQ})`}else{let wQ=Math.round((136+V()*48)*LQ),kQ=Math.round((204+V()*38)*LQ),gQ=Math.round(255*LQ);R=`rgb(${wQ},${kQ},${gQ})`}}if(v)D.fillStyle=R,D.fillRect(a+1,ZQ+1,QQ-2,FQ-2),I.fillStyle=R,I.fillRect(a+1,ZQ+1,QQ-2,FQ-2),I.fillStyle="rgba(0,0,0,0.34)",I.fillRect(a+1,ZQ+1,QQ-2,Math.max(2,FQ*0.25))}}D.fillStyle="#0a0f19";for(let p=0;p<=M;p++)D.fillRect(p*A-1.5,0,3,1024);let f=new Q.CanvasTexture(N);f.colorSpace=Q.SRGBColorSpace,f.wrapS=Q.RepeatWrapping,f.wrapT=Q.RepeatWrapping,f.anisotropy=Math.max(1,J),f.needsUpdate=!0;let b=new Q.CanvasTexture(q);return b.colorSpace=Q.SRGBColorSpace,b.wrapS=Q.RepeatWrapping,b.wrapT=Q.RepeatWrapping,b.anisotropy=Math.max(1,J),b.needsUpdate=!0,{map:f,emissiveMap:b}}function KQ(J=8){return E(1024,256,(V,N,D)=>{V.fillStyle="#060b15",V.fillRect(0,0,N,D),V.strokeStyle="#28527a",V.lineWidth=4,V.strokeRect(10,10,N-20,D-20),V.fillStyle="#18a8f0",V.fillRect(28,30,88,86),V.fillStyle="#05101d",V.font='bold 52px "Inter", system-ui, sans-serif',V.textAlign="center",V.textBaseline="middle",V.fillText("M4",72,74),V.textAlign="left",V.fillStyle="#eaf5ff",V.font='700 38px "Inter", system-ui, sans-serif',V.fillText("BAYSIDE EXPRESS  ·  HANEDA / SHIBAURA",138,58),V.fillStyle="#6ec8ff",V.font='600 23px "JetBrains Mono", ui-monospace, monospace',V.fillText("TRACK 1  APPROACHING  ·  5-CAR MONORAIL  ·  ON TIME",138,102),V.fillStyle="#1b3552",V.fillRect(28,134,N-56,3),V.fillStyle="#ffbe55",V.font='700 26px "JetBrains Mono", ui-monospace, monospace',V.fillText("01  EXPRESS  ODAIBA-BAY    00:14",34,174),V.fillStyle="#7ce2b8",V.font='600 24px "JetBrains Mono", ui-monospace, monospace',V.fillText("02  LOCAL    TENNOZU ISLE  03:40",34,218)},{srgb:!0,maxAniso:J})}function O(J=8){return E(256,64,(V,N,D)=>{V.fillStyle="#050910",V.fillRect(0,0,N,D),V.fillStyle="#ff9e2c",V.fillRect(8,10,62,44),V.fillStyle="#090b10",V.font='bold 28px "Inter", system-ui, sans-serif',V.textAlign="center",V.textBaseline="middle",V.fillText("EXP",39,33),V.fillStyle="#ffe4a8",V.textAlign="left",V.font='700 24px "JetBrains Mono", ui-monospace, monospace',V.fillText("BAYSIDE 04",82,33)},{srgb:!0,maxAniso:J})}function o(J){let V=new Q.PMREMGenerator(J);V.compileEquirectangularShader();let N=new Q.Scene;N.background=new Q.Color(396056);let D=new Q.PlaneGeometry(1,1),q=(M,G,A,T)=>{let f=new Q.MeshBasicMaterial({color:new Q.Color(M).multiplyScalar(G),side:Q.DoubleSide}),b=new Q.Mesh(D,f);b.position.set(A[0],A[1],A[2]),b.scale.set(T[0],T[1],1),b.lookAt(0,0,0),N.add(b)};q(4091060,1.15,[0,14,-4],[26,20]),q(16760436,1.4,[14,3,-6],[14,8]),q(4241663,1.15,[-14,2,-6],[14,8]),q(16748104,0.85,[0,-2,-16],[20,8]),q(9749232,1.05,[4,7,15],[14,10]);let I=V.fromScene(N,0.04);return N.traverse((M)=>{if(M.isMesh)M.material.dispose()}),D.dispose(),V.dispose(),I}function L(J,V,N,D,q=120,I=0.25,M=0.25){let G=J.length,A=[],T=[],f=[],b=[0];for(let u=1;u<G;u++){let JQ=J[u][0]-J[u-1][0],YQ=J[u][1]-J[u-1][1];b.push(b[u-1]+Math.hypot(JQ,YQ))}for(let u=0;u<=q;u++){let JQ=u/q,YQ=N+(D-N)*JQ,v=sQ(YQ,V,0),R=(YQ-N)*I;for(let l=0;l<G;l++){let a=J[l][0],ZQ=J[l][1];A.push(v.x+v.nx*a,ZQ,v.z+v.nz*a),T.push(R,b[l]*M)}}for(let u=0;u<q;u++)for(let JQ=0;JQ<G-1;JQ++){let YQ=u*G+JQ,v=(u+1)*G+JQ,R=(u+1)*G+(JQ+1),l=u*G+(JQ+1);f.push(YQ,R,v,YQ,l,R)}let p=new Q.BufferGeometry;return p.setAttribute("position",new Q.Float32BufferAttribute(A,3)),p.setAttribute("uv",new Q.Float32BufferAttribute(T,2)),p.setIndex(f),p.computeVertexNormals(),p}function j(J){let V=0,N=0;for(let f of J)V+=f.attributes.position.count,N+=f.index?f.index.count:f.attributes.position.count;let D=new Float32Array(V*3),q=new Float32Array(V*3),I=new Float32Array(V*2),M=new Uint32Array(N),G=0,A=0;for(let f of J){let b=f.attributes.position.array,p=f.attributes.normal.array,u=f.attributes.uv?f.attributes.uv.array:null;if(D.set(b,G*3),q.set(p,G*3),u)I.set(u,G*2);let JQ=f.attributes.position.count;if(f.index){let YQ=f.index.array;for(let v=0;v<YQ.length;v++)M[A+v]=YQ[v]+G;A+=YQ.length}else{for(let YQ=0;YQ<JQ;YQ++)M[A+YQ]=YQ+G;A+=JQ}G+=JQ}let T=new Q.BufferGeometry;return T.setAttribute("position",new Q.BufferAttribute(D,3)),T.setAttribute("normal",new Q.BufferAttribute(q,3)),T.setAttribute("uv",new Q.BufferAttribute(I,2)),T.setIndex(new Q.BufferAttribute(M,1)),T}function z(J,V,N,D=0.025){let q=new Q.Shape,I=Math.max(0.01,J*0.5-D),M=Math.max(0.01,V*0.5-D);q.moveTo(-I,-M),q.lineTo(I,-M),q.lineTo(I,M),q.lineTo(-I,M),q.closePath();let G=Math.max(0.02,N-D*2),A=new Q.ExtrudeGeometry(q,{depth:G,bevelEnabled:!0,bevelThickness:D,bevelSize:D,bevelSegments:1});return A.translate(0,0,-G*0.5),A.computeVertexNormals(),A}function B(){let J=new Q.Shape;J.moveTo(-1.12,-2.38),J.lineTo(1.12,-2.38),J.lineTo(1.62,-1.52),J.lineTo(3.75,-0.76),J.lineTo(3.92,-0.54),J.lineTo(3.92,0),J.lineTo(3.05,0),J.lineTo(2.96,-0.08),J.lineTo(2,-0.08),J.lineTo(1.92,0),J.lineTo(-1.92,0),J.lineTo(-2,-0.08),J.lineTo(-2.96,-0.08),J.lineTo(-3.05,0),J.lineTo(-3.92,0),J.lineTo(-3.92,-0.54),J.lineTo(-3.75,-0.76),J.lineTo(-1.62,-1.52),J.closePath();let V=new Q.ExtrudeGeometry(J,{depth:1.56,bevelEnabled:!0,bevelThickness:0.09,bevelSize:0.07,bevelSegments:2});return V.translate(0,0,-0.78),V.computeVertexNormals(),V}function $(){let J=new Q.Shape,V=1.12,N=0.92,D=0.24;J.moveTo(-0.8800000000000001,-0.92),J.lineTo(-0.32,-0.92),J.lineTo(-0.26,-0.81),J.lineTo(0.26,-0.81),J.lineTo(0.32,-0.92),J.lineTo(0.8800000000000001,-0.92),J.lineTo(1.12,-0.68),J.lineTo(1.12,-0.24),J.lineTo(1,-0.18),J.lineTo(1,0.18),J.lineTo(1.12,0.24),J.lineTo(1.12,0.68),J.lineTo(0.8800000000000001,0.92),J.lineTo(0.32,0.92),J.lineTo(0.26,0.81),J.lineTo(-0.26,0.81),J.lineTo(-0.32,0.92),J.lineTo(-0.8800000000000001,0.92),J.lineTo(-1.12,0.68),J.lineTo(-1.12,0.24),J.lineTo(-1,0.18),J.lineTo(-1,-0.18),J.lineTo(-1.12,-0.24),J.lineTo(-1.12,-0.68),J.closePath();let q=new Q.ExtrudeGeometry(J,{depth:22,bevelEnabled:!0,bevelThickness:0.06,bevelSize:0.05,bevelSegments:1});return q.rotateX(Math.PI*0.5),q.computeVertexNormals(),q}function P(){let J=CQ.beamWidth*0.5+0.045,V=CQ.beamHeight+0.03,N=[],D=z(0.08,V,0.22,0.015);D.translate(-J,-V*0.5,0);let q=z(0.08,V,0.22,0.015);q.translate(J,-V*0.5,0);let I=z(J*2+0.06,0.07,0.22,0.015);I.translate(0,0.015,0);let M=z(1.06,0.12,1.32,0.025);M.translate(0,-V-0.04,0);let G=z(1.24,0.14,1.52,0.03);G.translate(0,-V-0.15,0),N.push(D,q,I,M,G);let A=j(N);return N.forEach((T)=>T.dispose()),A}function X(){let J=[],V=z(0.05,0.56,0.18,0.012),N=z(0.11,0.11,0.14,0.02);N.translate(0.04,0.17,0);let D=z(0.11,0.11,0.14,0.02);D.translate(0.04,-0.17,0),J.push(V,N,D);let q=j(J);return J.forEach((I)=>I.dispose()),q}function Y(){let J=[],V=z(0.32,7.1,0.09,0.018);V.translate(0,2.55,0.15);let N=z(0.32,7.1,0.09,0.018);N.translate(0,2.55,-0.15);let D=z(0.12,7,0.26,0.014);D.translate(0,2.55,0);let q=z(0.56,0.28,0.58,0.03);q.translate(0,-0.92,0),J.push(V,N,D,q);let I=j(J);return J.forEach((M)=>M.dispose()),I}function K(){let N=[];for(let A of[-0.16,0.16]){let T=z(9.3,0.11,0.11,0.02);T.translate(0,0.34,A);let f=z(9.3,0.11,0.11,0.02);f.translate(0,-0.34,A),N.push(T,f)}let D=10,q=8.8/D,I=Math.hypot(q,0.68),M=Math.atan2(0.68,q);for(let A=0;A<=D;A++){let T=-4.4+A*q,f=z(0.09,0.09,0.34,0.015);f.translate(T,0.34,0);let b=z(0.09,0.09,0.34,0.015);if(b.translate(T,-0.34,0),N.push(f,b),A<D){let p=T+q*0.5,u=A%2===0?1:-1;for(let JQ of[-0.16,0.16]){let YQ=z(I,0.075,0.075,0.012);YQ.rotateZ(u*M),YQ.translate(p,0,JQ),N.push(YQ)}}}let G=j(N);return N.forEach((A)=>A.dispose()),G}function W(){let J=[],V=z(0.42,0.96,0.28,0.03),N=z(0.32,0.06,0.28,0.012);N.translate(0,0.3,0.18);let D=z(0.32,0.06,0.24,0.012);D.translate(0,-0.1,0.16),J.push(V,N,D);let q=j(J);return J.forEach((I)=>I.dispose()),q}function F(){let J=new Q.Shape;J.moveTo(7.85,0.24),J.lineTo(8.52,0.24),J.lineTo(8.78,4.92),J.lineTo(9.45,5.2),J.lineTo(9.45,5.42),J.lineTo(8.35,5.48),J.lineTo(4.6,5.88),J.lineTo(1.42,6.14),J.lineTo(1.42,5.88),J.lineTo(4.65,5.56),J.lineTo(7.72,5.05),J.lineTo(7.92,4.48),J.closePath();let V=new Q.ExtrudeGeometry(J,{depth:0.32,bevelEnabled:!0,bevelThickness:0.035,bevelSize:0.03,bevelSegments:2});return V.translate(0,0,-0.16),V.computeVertexNormals(),V}function C(){let J=[],V=z(0.14,1.28,0.22,0.02);V.translate(0,0,-1.48);let N=z(0.14,1.28,0.22,0.02);N.translate(0,0,1.48);let D=z(0.16,0.14,3.16,0.025);D.translate(0,0.58,0);let q=z(0.14,0.18,3.16,0.02);q.translate(0,-0.54,0),J.push(V,N,D,q);let I=j(J);return J.forEach((M)=>M.dispose()),I}function m(J=9){let V=new Q.Shape;V.moveTo(-1.26,0.24),V.lineTo(1.26,0.24),V.lineTo(1.34,0.86),V.lineTo(1.3,2.2),V.lineTo(1.06,2.68),V.lineTo(0.62,2.84),V.lineTo(-0.62,2.84),V.lineTo(-1.06,2.68),V.lineTo(-1.3,2.2),V.lineTo(-1.34,0.86),V.closePath();let N=new Q.ExtrudeGeometry(V,{depth:J,bevelEnabled:!0,bevelThickness:0.05,bevelSize:0.035,bevelSegments:2});return N.translate(0,0,-J*0.5),N.computeVertexNormals(),N}function Z(J=8.92){let V=new Q.Shape;V.moveTo(-1.32,0.28),V.lineTo(1.32,0.28),V.lineTo(1.28,-0.78),V.lineTo(1.12,-0.96),V.lineTo(0.55,-0.96),V.lineTo(0.5,0.04),V.lineTo(-0.5,0.04),V.lineTo(-0.55,-0.96),V.lineTo(-1.12,-0.96),V.lineTo(-1.28,-0.78),V.closePath();let N=new Q.ExtrudeGeometry(V,{depth:J,bevelEnabled:!0,bevelThickness:0.03,bevelSize:0.025,bevelSegments:1});return N.translate(0,0,-J*0.5),N.computeVertexNormals(),N}function x(){let J=new Q.Shape;J.moveTo(-0.72,0),J.lineTo(0.72,0),J.lineTo(0.58,0.26),J.lineTo(-0.58,0.26),J.closePath();let V=new Q.ExtrudeGeometry(J,{depth:2.32,bevelEnabled:!0,bevelThickness:0.04,bevelSize:0.04,bevelSegments:2});return V.translate(0,0,-1.16),V.computeVertexNormals(),V}function k(){let J=[];for(let N=0;N<4;N++){let D=N%2*0.09,q=new Q.Shape,I=1.16+D*0.5;q.moveTo(-I+0.06,0.3),q.lineTo(I-0.06,0.3),q.lineTo(I,0.86),q.lineTo(I-0.04,2.16),q.lineTo(I*0.78,2.66+D*0.3),q.lineTo(-I*0.78,2.66+D*0.3),q.lineTo(-I+0.04,2.16),q.lineTo(-I,0.86),q.closePath();let M=new Q.ExtrudeGeometry(q,{depth:0.14,bevelEnabled:!0,bevelThickness:0.02,bevelSize:0.02,bevelSegments:1});M.translate(0,0,-0.32+N*0.18),M.computeVertexNormals(),J.push(M)}let V=j(J);return J.forEach((N)=>N.dispose()),V}function d(){let J=new Q.Shape;J.moveTo(0,0.24),J.lineTo(2.96,0.28),J.lineTo(3.36,0.64),J.lineTo(3.22,1.04),J.lineTo(1.92,2.32),J.lineTo(0.94,2.74),J.lineTo(0,2.84),J.closePath();let V=new Q.ExtrudeGeometry(J,{depth:2.52,bevelEnabled:!0,bevelThickness:0.07,bevelSize:0.05,bevelSegments:3});V.translate(0,0,-1.26),V.rotateY(-Math.PI*0.5);let N=V.attributes.position;for(let D=0;D<N.count;D++){let q=N.getX(D),I=N.getY(D),M=N.getZ(D),G=zQ(M/3.42,0,1),A=I>1.85?1-(I-1.85)*0.14:1,T=(1-0.3*G*G)*A;N.setX(D,q*T)}return V.computeVertexNormals(),V}function U(){let J=Z(2.55),V=J.attributes.position;for(let N=0;N<V.count;N++){let D=V.getX(N),q=V.getY(N),I=V.getZ(N),M=zQ((I+1.275)/2.55,0,1),G=Math.abs(D),A=G>0.65?0.65+(G-0.65)*(1-0.35*M):G,T=q<-0.2?q+M*0.24:q;V.setXYZ(N,Math.sign(D)*A,T,I+1.25)}return J.computeVertexNormals(),J}function h(J=1.74,V=1.32){let N=new Q.PlaneGeometry(J,V,12,5),D=J*0.5,q=N.attributes.position;for(let I=0;I<q.count;I++){let M=q.getX(I),G=q.getY(I),A=M/D,T=-A*A*0.13,f=1-Math.max(0,G+V*0.5)*0.13;q.setXYZ(I,M*f,G,T)}return N.rotateX(-0.793),N.computeVertexNormals(),N}function n(){let J=new Q.Shape,V=0.5,N=0.085,D=0.025;J.moveTo(-0.415,-0.5),J.lineTo(0.415,-0.5),J.lineTo(0.44,-0.475),J.lineTo(0.475,-0.44),J.lineTo(0.5,-0.415),J.lineTo(0.5,0.415),J.lineTo(0.475,0.44),J.lineTo(0.44,0.475),J.lineTo(0.415,0.5),J.lineTo(-0.415,0.5),J.lineTo(-0.44,0.475),J.lineTo(-0.475,0.44),J.lineTo(-0.5,0.415),J.lineTo(-0.5,-0.415),J.lineTo(-0.475,-0.44),J.lineTo(-0.44,-0.475),J.closePath();let q=new Q.ExtrudeGeometry(J,{depth:1,bevelEnabled:!0,bevelThickness:0.008,bevelSize:0.008,bevelSegments:1});q.rotateX(-Math.PI*0.5),q.translate(0,-0.5,0),q.computeVertexNormals();let I=q.attributes.position,M=q.attributes.normal,G=new Float32Array(I.count*2);for(let A=0;A<I.count;A++){let T=I.getX(A),f=I.getY(A),b=I.getZ(A),p=Math.abs(M.getX(A)),u=Math.abs(M.getZ(A)),JQ=(p>u?b:T)+0.5,YQ=(f+0.5)*1.85;G[A*2]=JQ,G[A*2+1]=YQ}return q.setAttribute("uv",new Q.BufferAttribute(G,2)),q}function S(){let J=[],V=z(1,0.55,1,0.04);V.translate(0,-0.22,0);let N=z(0.66,0.45,0.66,0.035);N.translate(0,0.25,0);let D=z(0.08,0.65,0.08,0.015);D.translate(0,0.72,0),J.push(V,N,D);let q=j(J);return J.forEach((I)=>I.dispose()),q}let g=`precision highp float;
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
}`,_=`precision highp float;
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
}`,H=`precision highp float;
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
}`,c=`precision highp float;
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
}`,i=`precision highp float;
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
}`;function r(J,V,N={}){let D=[],q=(UQ)=>{if(UQ)D.push(UQ);return UQ},I=N.renderer||null,M=I?Math.min(8,I.capabilities.getMaxAnisotropy()):4,G=Boolean(N.hdrFloatSupported??!0),A=Boolean(N.isSoftwareGl??!1),T=594468,f=0.0104;J.background=new Q.Color(396056),J.fog=new Q.FogExp2(594468,0.0104);let b=I?q(o(I)):null;J.environment=b?b.texture:V?.envRT?.texture||null;let p=y(M);q(p.map),q(p.roughnessMap);let u=e(M);q(u.map),q(u.emissiveMap);let JQ=q(KQ(M)),YQ=q(O(M)),v={uMistGlow:{value:0.25},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0}},R=q(new Q.SphereGeometry(290,32,20)),l=q(new Q.ShaderMaterial({side:Q.BackSide,depthWrite:!1,uniforms:v,vertexShader:`varying vec3 vDir;
void main() {
vDir = normalize(position);
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:g})),a=new Q.Mesh(R,l);a.name="monorail-nocturnal-sky",a.userData.aovHideInGeoPass=!0,J.add(a);let ZQ=q(new Q.MeshStandardMaterial({color:14213096,map:p.map,roughnessMap:p.roughnessMap,roughness:0.78,metalness:0.1,...V?.brutalistConcrete?.normalMap?{normalMap:V.brutalistConcrete.normalMap}:V?.basalt?.normalMap?{normalMap:V.basalt.normalMap}:{},normalScale:new Q.Vector2(0.22,0.22),envMapIntensity:0.8})),QQ=q(new Q.MeshStandardMaterial({color:1910067,roughness:0.36,metalness:0.86,envMapIntensity:1.1})),FQ=q(new Q.MeshStandardMaterial({color:10267325,roughness:0.24,metalness:0.92,...V?.brushedMetal?.roughnessMap?{roughnessMap:V.brushedMetal.roughnessMap}:{},envMapIntensity:1.32})),$Q=q(new Q.MeshStandardMaterial({color:13673074,roughness:0.2,metalness:0.94,envMapIntensity:1.45})),LQ=q(new Q.MeshStandardMaterial({color:1185310,roughness:0.88,metalness:0.08})),wQ=36,kQ=-230,gQ=128,mQ=CQ.beamWidth*0.5,fQ=CQ.beamHeight,EQ=0.095,Z0=[[-mQ+EQ,0],[mQ-EQ,0],[mQ,-EQ],[mQ,-fQ+EQ],[mQ-EQ,-fQ],[-mQ+EQ,-fQ],[-mQ,-fQ+EQ],[-mQ,-EQ],[-mQ+EQ,0]],oQ=L(Z0,-CQ.trackOffset,wQ,kQ,gQ,0.24,0.45),W0=L(Z0,CQ.trackOffset,wQ,kQ,gQ,0.24,0.45),bQ=CQ.stationStartS,PQ=CQ.stationEndS,WQ=0.24,XQ=[[4.06,WQ-0.02],[9.72,WQ-0.02],[9.72,-1.35],[9.25,-1.82],[4.48,-1.82],[4.06,-0.35],[4.06,WQ-0.02]],_Q=L(XQ,0,bQ,PQ,32,0.22,0.35),TQ=z(5.6,2.02,0.48,0.04),tQ=sQ(bQ-0.18,6.89,-0.8);TQ.rotateY(tQ.yaw),TQ.translate(tQ.x,tQ.y,tQ.z);let J0=z(5.6,2.02,0.48,0.04),aQ=sQ(PQ+0.18,6.89,-0.8);J0.rotateY(aQ.yaw),J0.translate(aQ.x,aQ.y,aQ.z);let vQ=q(j([oQ,W0,_Q,TQ,J0]));[oQ,W0,_Q,TQ,J0].forEach((UQ)=>UQ.dispose());let qQ=new Q.Mesh(vQ,ZQ);qQ.name="monorail-concrete-straddle-beams",qQ.layers.set(SQ),J.add(qQ);let HQ=[[-0.032,0.052],[0.022,0.052],[0.042,0.032],[0.042,-0.032],[0.022,-0.052],[-0.032,-0.052],[-0.042,-0.032],[-0.042,0.032],[-0.032,0.052]],OQ=(UQ,j0,K0)=>{let O0=HQ.map(([M0,g0])=>[M0*j0+j0*(mQ+0.052),g0+K0]);return L(O0,UQ,wQ,kQ,104,0.25,1)},t=[OQ(-CQ.trackOffset,1,-0.44),OQ(-CQ.trackOffset,1,-0.78),OQ(-CQ.trackOffset,-1,-0.44),OQ(CQ.trackOffset,-1,-0.44),OQ(CQ.trackOffset,-1,-0.78),OQ(CQ.trackOffset,1,-0.44),OQ(CQ.trackOffset,1,-0.78)],BQ=q(j(t));t.forEach((UQ)=>UQ.dispose());let MQ=new Q.Mesh(BQ,$Q);MQ.name="monorail-side-power-rails",MQ.layers.set(SQ),J.add(MQ);let VQ=new Q.Matrix4,yQ=new Q.Vector3,hQ=new Q.Quaternion,w=new Q.Vector3(1,1,1),s=new Q.Euler,uQ=54,iQ=q(X()),cQ=new Q.InstancedMesh(iQ,QQ,uQ*2);cQ.name="monorail-power-rail-brackets",cQ.layers.set(SQ);for(let UQ=0;UQ<uQ;UQ++){let j0=28-UQ*4.2,K0=Y0(j0);s.set(0,K0.yaw,0),hQ.setFromEuler(s);let O0=sQ(j0,-CQ.trackOffset+mQ+0.02,-0.61);yQ.set(O0.x,O0.y,O0.z),VQ.compose(yQ,hQ,w),cQ.setMatrixAt(UQ*2,VQ);let M0=sQ(j0,CQ.trackOffset+mQ+0.02,-0.61);yQ.set(M0.x,M0.y,M0.z),VQ.compose(yQ,hQ,w),cQ.setMatrixAt(UQ*2+1,VQ)}cQ.instanceMatrix.needsUpdate=!0,cQ.computeBoundingSphere(),J.add(cQ);let RQ=q(L([[-1.42,-0.84],[1.42,-0.84],[1.48,-0.9],[1.42,-0.98],[-1.42,-0.98],[-1.48,-0.9],[-1.42,-0.84]],0,wQ,kQ,96,0.4,0.8)),Q0=new Q.Mesh(RQ,QQ);Q0.name="monorail-maintenance-catwalk",Q0.layers.set(SQ),J.add(Q0);let lQ=[[-0.022,0.028],[0.022,0.028],[0.028,0],[0.022,-0.028],[-0.022,-0.028],[-0.028,0],[-0.022,0.028]],eQ=[L(lQ.map(([UQ,j0])=>[UQ-1.36,j0-0.16]),0,wQ,kQ,88,0.2,1),L(lQ.map(([UQ,j0])=>[UQ+1.36,j0-0.16]),0,wQ,kQ,88,0.2,1),L(lQ.map(([UQ,j0])=>[UQ-1.36,j0-0.48]),0,wQ,kQ,88,0.2,1),L(lQ.map(([UQ,j0])=>[UQ+1.36,j0-0.48]),0,wQ,kQ,88,0.2,1)],C0=q(j(eQ));eQ.forEach((UQ)=>UQ.dispose());let F0=new Q.Mesh(C0,FQ);F0.name="monorail-catwalk-handrails",F0.layers.set(SQ),J.add(F0);let N0=20,w0=4,NQ=q(B()),rQ=q($()),D0=q(P()),X0=new Q.InstancedMesh(NQ,ZQ,N0),U0=new Q.InstancedMesh(rQ,ZQ,N0+w0),P0=new Q.InstancedMesh(D0,LQ,N0*2);X0.name="monorail-t-pylon-caps",U0.name="monorail-t-pylon-columns",P0.name="monorail-expansion-joints",X0.layers.set(SQ),U0.layers.set(SQ),P0.layers.set(SQ);for(let UQ=0;UQ<N0;UQ++){let j0=24-UQ*12.6,K0=Y0(j0);s.set(0,K0.yaw,0),hQ.setFromEuler(s),yQ.set(K0.x,-1.78,K0.z),VQ.compose(yQ,hQ,w),X0.setMatrixAt(UQ,VQ),yQ.set(K0.x,-3.92,K0.z),VQ.compose(yQ,hQ,w),U0.setMatrixAt(UQ,VQ);for(let O0=0;O0<2;O0++){let M0=O0===0?-CQ.trackOffset:CQ.trackOffset,g0=sQ(j0,M0,0);yQ.set(g0.x,g0.y,g0.z),VQ.compose(yQ,hQ,w),P0.setMatrixAt(UQ*2+O0,VQ)}}for(let UQ=0;UQ<w0;UQ++){let j0=bQ-5-UQ*((bQ-PQ-10)/(w0-1)),K0=sQ(j0,6.9,-1.82);s.set(0,K0.yaw,0),hQ.setFromEuler(s),yQ.set(K0.x,K0.y,K0.z),VQ.compose(yQ,hQ,w),U0.setMatrixAt(N0+UQ,VQ)}X0.instanceMatrix.needsUpdate=!0,U0.instanceMatrix.needsUpdate=!0,P0.instanceMatrix.needsUpdate=!0,X0.computeBoundingSphere(),U0.computeBoundingSphere(),P0.computeBoundingSphere(),J.add(X0,U0,P0);let A0=[-2.5,-72,-104,-136,-168,-200],v0=Y();v0.translate(-4.38,0,0);let L0=Y();L0.translate(4.38,0,0);let B0=K();B0.translate(0,5.76,0);let GQ=W();GQ.translate(-CQ.trackOffset,5.05,0);let q0=W();q0.translate(CQ.trackOffset,5.05,0);let x0=q(j([v0,L0,B0,GQ,q0]));[v0,L0,B0,GQ,q0].forEach((UQ)=>UQ.dispose());let I0=q(new Q.CircleGeometry(0.125,16)),S0=new Q.InstancedMesh(x0,QQ,A0.length),y0=q(new Q.MeshBasicMaterial({color:16777215,side:Q.DoubleSide,toneMapped:!1})),f0=new Q.InstancedMesh(I0,y0,A0.length*2);S0.name="monorail-signal-gantry-trusses",f0.name="monorail-signal-aspect-lamps";let H0=new Q.Color;for(let UQ=0;UQ<A0.length;UQ++){let j0=A0[UQ],K0=Y0(j0);s.set(0,K0.yaw,0),hQ.setFromEuler(s),yQ.set(K0.x,0,K0.z),VQ.compose(yQ,hQ,w),S0.setMatrixAt(UQ,VQ);for(let O0=0;O0<2;O0++){let M0=O0===0?-CQ.trackOffset:CQ.trackOffset,g0=sQ(j0,M0,5.05);if(yQ.set(g0.x+K0.tx*0.16,g0.y+0.1,g0.z+K0.tz*0.16),VQ.compose(yQ,hQ,w),f0.setMatrixAt(UQ*2+O0,VQ),O0===0)H0.setRGB(0.24,2.45,1.18);else H0.setRGB(2.45,1.42,0.22);f0.setColorAt(UQ*2+O0,H0)}}if(S0.instanceMatrix.needsUpdate=!0,f0.instanceMatrix.needsUpdate=!0,f0.instanceColor)f0.instanceColor.needsUpdate=!0;S0.computeBoundingSphere(),f0.computeBoundingSphere(),J.add(S0,f0);let n0=CQ.viaductLedSegments,t0=q(z(0.095,0.165,3.05,0.018)),G8=q(new Q.MeshBasicMaterial({color:16777215,toneMapped:!1})),k0=new Q.InstancedMesh(t0,G8,n0*3);k0.name="monorail-viaduct-diegetic-led-ribs",k0.layers.set(SQ);let o0=new Q.Color;for(let UQ=0;UQ<n0;UQ++){let j0=18-UQ*3.55,K0=Y0(j0);s.set(0,K0.yaw,0),hQ.setFromEuler(s);let O0=sQ(j0,-CQ.trackOffset+mQ+0.046,-1.18);yQ.set(O0.x,O0.y,O0.z),VQ.compose(yQ,hQ,w),k0.setMatrixAt(UQ*3,VQ);let M0=sQ(j0,CQ.trackOffset+mQ+0.046,-1.18);yQ.set(M0.x,M0.y,M0.z),VQ.compose(yQ,hQ,w),k0.setMatrixAt(UQ*3+1,VQ);let g0=sQ(j0,-(CQ.trackOffset+mQ+0.046),-1.18);yQ.set(g0.x,g0.y,g0.z),VQ.compose(yQ,hQ,w),k0.setMatrixAt(UQ*3+2,VQ),o0.setRGB(1.15,0.5,0.16),k0.setColorAt(UQ*3,o0),k0.setColorAt(UQ*3+1,o0),k0.setColorAt(UQ*3+2,o0)}if(k0.instanceMatrix.needsUpdate=!0,k0.instanceColor)k0.instanceColor.needsUpdate=!0;k0.computeBoundingSphere(),J.add(k0);let z8=q(nQ({yLevel:WQ,hdrFloatSupported:G,clipBias:0.012})),d0=q(L([[4.1,WQ],[9.65,WQ]],0,bQ,PQ,32,0.18,0.25)),S8={tReflection:{value:z8.texture},uTextureMatrix:{value:z8.textureMatrix},tConcreteMap:{value:p.map},tRoughMap:{value:p.roughnessMap},uFogColor:{value:new Q.Color(594468)},uFogDensity:{value:0.0104},uMistGlow:{value:0.25}},E8=q(new Q.ShaderMaterial({uniforms:S8,vertexShader:`uniform mat4 uTextureMatrix;
varying vec4 vReflectCoord;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vWorldPos = wp.xyz;
vReflectCoord = uTextureMatrix * wp;
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:i})),M8=new Q.Mesh(d0,E8);M8.name="monorail-station-wet-platform",J.add(M8);let X$=[[4.26,WQ+0.025],[4.7,WQ+0.025]],Z$=q(L(X$,0,bQ,PQ,32,0.4,1)),K$=q(new Q.MeshStandardMaterial({color:16762932,emissive:16754712,emissiveIntensity:0.96,roughness:0.45,metalness:0.08})),h9=new Q.Mesh(Z$,K$);h9.name="monorail-station-tactile-strip",J.add(h9);let o8=13,V$=q(C()),Y$=q(z(0.05,0.92,2.68,0.01)),W$=q(new Q.MeshStandardMaterial({color:9227508,emissive:1591408,emissiveIntensity:0.35,roughness:0.12,metalness:0.25,transparent:!0,opacity:0.46,depthWrite:!1})),f8=new Q.InstancedMesh(V$,QQ,o8),_8=new Q.InstancedMesh(Y$,W$,o8);f8.name="monorail-platform-gate-frames",_8.name="monorail-platform-gate-glass";for(let UQ=0;UQ<o8;UQ++){let j0=bQ-1.8-UQ*((bQ-PQ-3.6)/(o8-1)),K0=sQ(j0,4.18,WQ+0.64);s.set(0,K0.yaw,0),hQ.setFromEuler(s),yQ.set(K0.x,K0.y,K0.z),VQ.compose(yQ,hQ,w),f8.setMatrixAt(UQ,VQ),yQ.set(K0.x,K0.y+0.04,K0.z),VQ.compose(yQ,hQ,w),_8.setMatrixAt(UQ,VQ)}f8.instanceMatrix.needsUpdate=!0,_8.instanceMatrix.needsUpdate=!0,f8.computeBoundingSphere(),_8.computeBoundingSphere(),J.add(f8,_8);let W9=10,j$=q(F()),y8=new Q.InstancedMesh(j$,QQ,W9);y8.name="monorail-station-canopy-ribs";for(let UQ=0;UQ<W9;UQ++){let j0=bQ-1-UQ*((bQ-PQ-2)/(W9-1)),K0=Y0(j0);s.set(0,K0.yaw,0),hQ.setFromEuler(s),yQ.set(K0.x,0,K0.z),VQ.compose(yQ,hQ,w),y8.setMatrixAt(UQ,VQ)}y8.instanceMatrix.needsUpdate=!0,y8.computeBoundingSphere(),J.add(y8);let q$=q(L([[1.46,6.08],[4.62,5.82],[9.45,5.32],[9.45,5.48],[4.62,5.98],[1.46,6.22],[1.46,6.08]],0,bQ+0.6,PQ-0.6,32,0.25,0.5)),F$=q(new Q.MeshStandardMaterial({color:3560564,roughness:0.14,metalness:0.58,transparent:!0,opacity:0.74,envMapIntensity:1.45})),u9=new Q.Mesh(q$,F$);u9.name="monorail-station-canopy-glass",J.add(u9);let z$=q(L([[4.85,5.66],[6.65,5.46]],0,bQ-0.6,PQ+0.6,24,0.2,1)),D$=q(new Q.MeshBasicMaterial({color:new Q.Color(1.52,1.1,0.64),side:Q.DoubleSide,toneMapped:!1})),m9=new Q.Mesh(z$,D$);m9.name="monorail-station-warm-cove-light",J.add(m9);let k8=CQ.canopyLedSegments,I$=q(z(0.18,0.2,1.2,0.025)),L$=q(new Q.MeshBasicMaterial({color:16777215,toneMapped:!1})),u0=new Q.InstancedMesh(I$,L$,k8*2);u0.name="monorail-station-canopy-diegetic-leds";for(let UQ=0;UQ<k8;UQ++){let j0=bQ-0.6-UQ*((bQ-PQ-1.2)/(k8-1)),K0=sQ(j0,1.44,6.02);s.set(0,K0.yaw,0),hQ.setFromEuler(s),yQ.set(K0.x,K0.y,K0.z),VQ.compose(yQ,hQ,w),u0.setMatrixAt(UQ*2,VQ);let O0=sQ(j0,4.38,5.72);yQ.set(O0.x,O0.y,O0.z),VQ.compose(yQ,hQ,w),u0.setMatrixAt(UQ*2+1,VQ),o0.setRGB(0.28,0.94,1.38),u0.setColorAt(UQ*2,o0),u0.setColorAt(UQ*2+1,o0)}if(u0.instanceMatrix.needsUpdate=!0,u0.instanceColor)u0.instanceColor.needsUpdate=!0;u0.computeBoundingSphere(),J.add(u0);let D8=new Float32Array(k8);D8.fill(0.14);let g8=new Float32Array(n0);g8.fill(0.12);let p8=new Q.Group,i8=sQ(-23.5,5.65,4.32);p8.position.set(i8.x,i8.y,i8.z),p8.rotation.y=i8.yaw-0.12,p8.name="monorail-station-departure-board";let H9=z(4.65,1.28,0.26,0.035),j9=z(0.09,1.25,0.09,0.015);j9.translate(-1.65,0.98,0);let q9=z(0.09,1.25,0.09,0.015);q9.translate(1.65,0.98,0);let N$=q(j([H9,j9,q9]));[H9,j9,q9].forEach((UQ)=>UQ.dispose());let w$=new Q.Mesh(N$,QQ),h8={uBoardTex:{value:JQ},uBands:{value:D8},uActivity:{value:0.25},uShowSpectrum:{value:1},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0}},U$=q(new Q.ShaderMaterial({uniforms:h8,vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:c,toneMapped:!1})),P$=q(new Q.PlaneGeometry(4.38,1.08)),d9=new Q.Mesh(P$,U$);d9.position.z=0.14,p8.add(w$,d9),J.add(p8);let s8=CQ.inboundCarCount+CQ.outboundCarCount,C$=CQ.inboundCarCount-1+(CQ.outboundCarCount-1),R9=q(new Q.MeshStandardMaterial({color:14082028,roughness:0.24,metalness:0.8,...V?.brushedMetal?.roughnessMap?{roughnessMap:V.brushedMetal.roughnessMap}:{},envMapIntensity:1.42})),T9=q(new Q.MeshStandardMaterial({color:1317670,roughness:0.3,metalness:0.74,envMapIntensity:1.14})),I8=q(new Q.MeshStandardMaterial({color:1611496,emissive:811698,emissiveIntensity:1.05,roughness:0.22,metalness:0.58})),u8={uCabinGlow:{value:1.54},uTime:{value:0},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0}},v$=q(new Q.ShaderMaterial({uniforms:u8,vertexShader:`varying vec2 vUv;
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
}`,fragmentShader:_,toneMapped:!1})),x$=q(m(CQ.carLength)),b9=Z(CQ.carLength-0.08),F9=x();F9.translate(0,2.82,2.1);let z9=x();z9.translate(0,2.82,-2.1);let B$=q(j([b9,F9,z9]));[b9,F9,z9].forEach((UQ)=>UQ.dispose());let m8=new Q.PlaneGeometry(CQ.carLength*0.88,0.94);m8.rotateY(-Math.PI*0.5),m8.rotateZ(-0.02985),m8.translate(-1.37,1.56,0);let H8=new Q.PlaneGeometry(CQ.carLength*0.88,0.94);H8.rotateY(Math.PI*0.5),H8.rotateZ(0.02985),H8.translate(1.37,1.56,0);let O$=q(j([m8,H8]));m8.dispose(),H8.dispose();let D9=z(0.048,0.22,CQ.carLength*0.97,0.011);D9.translate(-1.384,0.86,0);let I9=z(0.048,0.22,CQ.carLength*0.97,0.011);I9.translate(1.384,0.86,0);let A$=q(j([D9,I9]));D9.dispose(),I9.dispose();let G$=q(k()),L8=new Q.InstancedMesh(x$,R9,s8),N8=new Q.InstancedMesh(B$,T9,s8),w8=new Q.InstancedMesh(O$,v$,s8),U8=new Q.InstancedMesh(A$,I8,s8),P8=new Q.InstancedMesh(G$,LQ,C$);[L8,N8,w8,U8,P8].forEach((UQ)=>{UQ.frustumCulled=!1}),L8.name="monorail-train-bodies",N8.name="monorail-train-straddle-skirts",w8.name="monorail-train-parallax-windows",U8.name="monorail-train-livery-stripes",P8.name="monorail-train-articulated-bellows",J.add(L8,N8,w8,U8,P8);let S$=q(new Q.SphereGeometry(0.11,10,8)),l9=q(new Q.MeshBasicMaterial({color:new Q.Color(0.6,1.55,2.35),transparent:!0,opacity:0,blending:Q.AdditiveBlending,depthWrite:!1,toneMapped:!1})),J8=new Q.InstancedMesh(S$,l9,CQ.inboundCarCount*2);J8.frustumCulled=!1,J8.name="monorail-power-rail-sparks",J8.layers.set(SQ),J.add(J8);let t8=3,h0=CQ.carLength*0.5-0.06,c9=d();c9.translate(0,0,h0);let M$=q(c9),L9=U();L9.translate(0,0,CQ.carLength*0.5-0.08);let N9=h(1.88,1.44);N9.translate(0,1.68,h0+2.68);let f$=q(j([L9,N9]));L9.dispose(),N9.dispose();let n9=h(1.72,1.28);n9.translate(0,1.68,h0+2.72);let _$=q(n9),y$=q(new Q.MeshStandardMaterial({color:792618,roughness:0.06,metalness:0.82,envMapIntensity:1.95})),E9=z(1.52,0.3,0.28,0.028);E9.translate(0,0.72,h0+3.33);let k$=q(E9),X8=new Q.InstancedMesh(M$,R9,t8),Z8=new Q.InstancedMesh(f$,T9,t8),K8=new Q.InstancedMesh(_$,y$,t8),V8=new Q.InstancedMesh(k$,LQ,t8);[X8,Z8,K8,V8].forEach((UQ)=>{UQ.frustumCulled=!1}),X8.name="monorail-cab-noses",Z8.name="monorail-cab-cowlings-and-visors",K8.name="monorail-cab-windshields",V8.name="monorail-cab-lamp-nacelles",J.add(X8,Z8,K8,V8);let i0=new Q.Group;i0.name="monorail-hero-lead-cab",J.add(i0);let r8=z(0.05,0.2,2.35,0.012);r8.rotateY(0.145),r8.translate(-1.2,0.86,h0+1.15);let a8=z(0.05,0.2,2.35,0.012);a8.rotateY(-0.145),a8.translate(1.2,0.86,h0+1.15);let g$=q(j([r8,a8]));r8.dispose(),a8.dispose();let p$=new Q.Mesh(g$,I8);i0.add(p$);let h$=q(new Q.PlaneGeometry(0.96,0.21)),u$=q(new Q.MeshBasicMaterial({map:YQ,toneMapped:!1})),w9=new Q.Mesh(h$,u$);w9.position.set(0,2.02,h0+2.4),w9.rotation.x=-0.793,i0.add(w9);let m$=q(new Q.MeshBasicMaterial({color:new Q.Color(2.65,2.44,2.04),toneMapped:!1})),U9=z(0.38,0.16,0.1,0.018);U9.translate(-0.48,0.72,h0+3.45);let P9=z(0.38,0.16,0.1,0.018);P9.translate(0.48,0.72,h0+3.45);let C9=z(0.46,0.055,0.09,0.012);C9.translate(0,0.72,h0+3.44);let H$=q(j([U9,P9,C9]));[U9,P9,C9].forEach((UQ)=>UQ.dispose());let d$=new Q.Mesh(H$,m$);i0.add(d$);let e8=new Q.ConeGeometry(1.08,15.5,20,1,!0);e8.rotateX(-Math.PI*0.5),e8.translate(-0.48,0.58,h0+11.2);let Q9=new Q.ConeGeometry(1.08,15.5,20,1,!0);Q9.rotateX(-Math.PI*0.5),Q9.translate(0.48,0.58,h0+11.2);let R$=q(j([e8,Q9]));e8.dispose(),Q9.dispose();let o9={uIntensity:{value:0.22},uColor:{value:new Q.Color(1,0.94,0.8)}},T$=q(new Q.ShaderMaterial({uniforms:o9,vertexShader:`varying vec2 vUv;
varying vec3 vNorm;
varying vec3 vView;
void main() {
vUv = uv;
vec4 wp = modelMatrix * vec4(position, 1.0);
vNorm = normalize(mat3(modelMatrix) * normal);
vView = normalize(cameraPosition - wp.xyz);
gl_Position = projectionMatrix * viewMatrix * wp;
}`,fragmentShader:H,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,toneMapped:!1})),v9=new Q.Mesh(R$,T$);v9.layers.set(SQ),v9.userData.aovHideInGeoPass=!0,i0.add(v9);let x9=new Q.PointLight(16773332,9.5,34,1.5);x9.position.set(0,1.35,h0+5.8),i0.add(x9);let b$=q(new Q.MeshBasicMaterial({color:new Q.Color(2.95,0.16,0.22),toneMapped:!1})),B9=z(1.38,0.11,0.1,0.016);B9.translate(0,0.72,h0+3.44);let O9=z(0.36,0.17,0.1,0.018);O9.translate(-0.48,0.72,h0+3.46);let A9=z(0.36,0.17,0.1,0.018);A9.translate(0.48,0.72,h0+3.46);let l$=q(j([B9,O9,A9]));[B9,O9,A9].forEach((UQ)=>UQ.dispose());let C8=new Q.InstancedMesh(l$,b$,2);C8.frustumCulled=!1,C8.name="monorail-ruby-tail-lamps",J.add(C8);let R0=$0(49103),G9=74,c$=q(n()),n$=q(S()),E$=q(new Q.MeshStandardMaterial({color:16777215,map:u.map,emissiveMap:u.emissiveMap,emissive:16768952,emissiveIntensity:0.56,roughness:0.44,metalness:0.52,envMapIntensity:0.62})),o$=q(new Q.MeshStandardMaterial({color:1120295,roughness:0.52,metalness:0.64})),i$=q(new Q.SphereGeometry(0.28,8,8)),i9=q(new Q.MeshBasicMaterial({color:new Q.Color(2.4,0.18,0.18),toneMapped:!1})),r0=new Q.InstancedMesh(c$,E$,G9),d8=new Q.InstancedMesh(n$,o$,G9),R8=[];r0.name="monorail-nocturnal-skyline-towers",d8.name="monorail-skyline-penthouses";let $9=new Q.Color;for(let UQ=0;UQ<G9;UQ++){let j0=UQ%2===0?-1:1,K0=UQ>=46,O0=K0?-112-R0()*122:10-UQ*4.3-R0()*6,M0=Y0(O0),g0=j0>0&&O0<-12&&O0>-74?20.5:16.5,x8=K0?j0*(12+R0()*66):j0*(g0+UQ%3*11.2+R0()*13.5),B8=6.8+R0()*11.5,a0=7.2+R0()*12,e0=K0?34+R0()*74:24+R0()*58,e9=-19,O8=M0.x+M0.nx*x8,Q8=M0.z+M0.nz*x8;s.set(0,M0.yaw+(R0()-0.5)*0.08,0),hQ.setFromEuler(s),yQ.set(O8,-19+e0*0.5,Q8),w.set(B8,e0,a0),VQ.compose(yQ,hQ,w),r0.setMatrixAt(UQ,VQ);let _0=K0?0.58+UQ%5*0.05:0.76+UQ%4*0.07;$9.setRGB(_0*0.92,_0*0.96,_0*1.06),r0.setColorAt(UQ,$9);let $8=B8*(0.58+R0()*0.22),p0=a0*(0.58+R0()*0.22),m0=3.2+R0()*5.8;if(yQ.set(O8,-19+e0+m0*0.45,Q8),w.set($8,m0,p0),VQ.compose(yQ,hQ,w),d8.setMatrixAt(UQ,VQ),e0>42&&R8.length<32)R8.push({x:O8,y:-19+e0+m0+0.65,z:Q8})}if(r0.instanceMatrix.needsUpdate=!0,r0.instanceColor)r0.instanceColor.needsUpdate=!0;d8.instanceMatrix.needsUpdate=!0,r0.computeBoundingSphere(),d8.computeBoundingSphere(),J.add(r0,d8);let T8=new Q.InstancedMesh(i$,i9,Math.max(1,R8.length));T8.name="monorail-aviation-beacons",w.set(1,1,1),hQ.identity();for(let UQ=0;UQ<R8.length;UQ++){let j0=R8[UQ];yQ.set(j0.x,j0.y,j0.z),VQ.compose(yQ,hQ,w),T8.setMatrixAt(UQ,VQ)}T8.instanceMatrix.needsUpdate=!0,T8.computeBoundingSphere(),J.add(T8);let s9=q(new Q.PlaneGeometry(260,340));s9.rotateX(-Math.PI*0.5);let s$=q(new Q.MeshStandardMaterial({color:593432,roughness:0.4,metalness:0.28,envMapIntensity:0.45})),J9=new Q.Mesh(s9,s$);J9.position.set(0,-18.5,-100),J9.name="monorail-lower-boulevard",J9.layers.set(SQ),J.add(J9);let S9=28,t$=q(z(0.16,0.1,3.2,0.02)),r$=q(new Q.MeshBasicMaterial({color:16777215,toneMapped:!1})),s0=new Q.InstancedMesh(t$,r$,S9);s0.frustumCulled=!1,s0.name="monorail-boulevard-traffic-streaks",s0.layers.set(SQ);let t9=[],M9=$0(61421);for(let UQ=0;UQ<S9;UQ++){let j0=UQ%2===0?1:-1;t9.push({s0:-180+M9()*200,lane:j0*(4.2+M9()*5.4),speed:6.5+M9()*5,dir:j0}),s0.setColorAt(UQ,j0>0?$9.setRGB(1.42,1.12,0.66):$9.setRGB(1.75,0.1,0.14))}if(s0.instanceColor)s0.instanceColor.needsUpdate=!0;J.add(s0);let T0=null;if(V?.noise3D&&V?.blueNoise)T0=q(pQ({type:"street-fog",noise3D:V.noise3D,blueNoise:V.blueNoise,center:[0,-9.2,-92],size:[148,17,210],density:0.72,steps:A?6:18,primaryColor:2509698,secondaryColor:1990804,accentColor:16754776,opacity:0.58,additive:!1})),T0.mesh.name="monorail-volumetric-canyon-mist",T0.mesh.layers.set(SQ),T0.mesh.userData.aovHideInGeoPass=!0,J.add(T0.mesh);let r9=new Q.DirectionalLight(9353970,1.58);r9.position.set(-16,28,22),J.add(r9);let a$=new Q.HemisphereLight(5011128,2628888,0.82);J.add(a$);let f9=sQ(-28,5.8,4.6),_9=new Q.PointLight(16758888,12.5,30,1.55);_9.position.set(f9.x,f9.y,f9.z),J.add(_9);let y9=sQ(-54,5.8,4.6),k9=new Q.PointLight(16758888,11,30,1.55);k9.position.set(y9.x,y9.y,y9.z),J.add(k9);let a9=new Q.Vector3,b0=new Q.Color(16777215),Y8=new Q.Color,W8=new Q.Color,j8=new Q.Color,v8=new Q.Vector3(1,1,1),E0={leadCarS:CQ.inboundStartS,leadCarX:0,leadCarZ:CQ.inboundStartS,outboundCarS:CQ.outboundStartS,viaductLedMean:0.12,canopyLedMean:0.14,bassPulse:0,midCascade:0,mistGlow:0,hasFeedbackBuffer:!1,usesMotionTrailSmear:!1};return{scaleTier:V0.TIER_2_ATMOSPHERIC,vFovDeg:CQ.vFovDeg,initialTime:CQ.initialTime,exposure:1.06,chromatic:0.0004,vignette:0.22,grain:0.008,anamorphic:0.12,anamorphicTint:7784703,gradeSat:1.06,bloom:{threshold:1.26,strength:0.35,radius:0.33},cameraConfig:{baseDist:16,heroHalfWidth:7.4,margin:1.08,minFactor:0.94,maxFactor:1.24},update({ballistics:UQ,camera:j0,yaw:K0,pitch:O0,aspect:M0,dt:g0,stageRig:x8,audioData:B8,colorTintHex:a0,colorTintStrength:e0,showEqLine:e9,eqLineStyle:O8}){let Q8=Number(x8)||0,_0=AQ(UQ,Q8),$8=xQ(K0,O0,UQ.slowTime,M0);j0.layers.enable(SQ),j0.position.set($8.camX,$8.camY,$8.camZ),a9.set($8.targetX,$8.targetY,$8.targetZ),j0.lookAt(a9),j0.updateMatrixWorld(!0);let p0=a0&&e0>0.001?zQ(e0,0,0.85):0;if(p0>0.001)b0.set(a0);else b0.setHex(16777215);if(v.uMistGlow.value=0.2+_0.mistGlow*0.85,v.uTintColor.value.copy(b0),v.uTintStrength.value=p0,T0)if(T0.uniforms.uTime.value=UQ.simTime,T0.uniforms.uAudioEnergy.value=_0.mistGlow,T0.uniforms.uHighShimmer.value=_0.highSparkle,T0.uniforms.uOpacity.value=0.46+_0.mistGlow*0.22,p0>0.001)T0.uniforms.uSecondaryColor.value.setHex(1990804).lerp(b0,p0*0.45);else T0.uniforms.uSecondaryColor.value.setHex(1990804);S8.uMistGlow.value=0.22+_0.mistGlow*0.65;let m0=0,Q$=0,q8=null;for(let G0=0;G0<CQ.inboundCarCount;G0++){let z0=DQ(UQ.simTime,G0,1);if(s.set(0,z0.yaw,0),hQ.setFromEuler(s),yQ.set(z0.x,z0.y,z0.z),VQ.compose(yQ,hQ,v8),L8.setMatrixAt(m0,VQ),N8.setMatrixAt(m0,VQ),w8.setMatrixAt(m0,VQ),U8.setMatrixAt(m0,VQ),G0===0)i0.position.set(z0.x,z0.y,z0.z),i0.rotation.y=z0.yaw,X8.setMatrixAt(0,VQ),Z8.setMatrixAt(0,VQ),K8.setMatrixAt(0,VQ),V8.setMatrixAt(0,VQ),E0.leadCarS=z0.s,E0.leadCarX=z0.x,E0.leadCarZ=z0.z;if(G0===CQ.inboundCarCount-1)s.set(0,z0.yaw+Math.PI,0),hQ.setFromEuler(s),yQ.set(z0.x,z0.y,z0.z),VQ.compose(yQ,hQ,v8),X8.setMatrixAt(2,VQ),Z8.setMatrixAt(2,VQ),K8.setMatrixAt(2,VQ),V8.setMatrixAt(2,VQ),C8.setMatrixAt(1,VQ);let l0=_0.sparkFlash>0.08?0.45+0.85*Math.abs(Math.sin(UQ.time*18+G0*2.3)):0.001;if(s.set(0,z0.yaw,0),hQ.setFromEuler(s),w.setScalar(l0),yQ.set(z0.x+z0.nx*0.54+z0.tx*2.6,-0.44,z0.z+z0.nz*0.54+z0.tz*2.6),VQ.compose(yQ,hQ,w),J8.setMatrixAt(G0*2,VQ),yQ.set(z0.x+z0.nx*0.54-z0.tx*2.6,-0.78,z0.z+z0.nz*0.54-z0.tz*2.6),VQ.compose(yQ,hQ,w),J8.setMatrixAt(G0*2+1,VQ),q8){let c0=(q8.s+z0.s)*0.5,Z9=sQ(c0,-CQ.trackOffset,0);s.set(0,Z9.yaw,0),hQ.setFromEuler(s),yQ.set(Z9.x,Z9.y,Z9.z),VQ.compose(yQ,hQ,v8),P8.setMatrixAt(Q$++,VQ)}q8=z0,m0++}q8=null;for(let G0=0;G0<CQ.outboundCarCount;G0++){let z0=DQ(UQ.simTime,G0,-1);if(s.set(0,z0.yaw,0),hQ.setFromEuler(s),yQ.set(z0.x,z0.y,z0.z),VQ.compose(yQ,hQ,v8),L8.setMatrixAt(m0,VQ),N8.setMatrixAt(m0,VQ),w8.setMatrixAt(m0,VQ),U8.setMatrixAt(m0,VQ),G0===0)X8.setMatrixAt(1,VQ),Z8.setMatrixAt(1,VQ),K8.setMatrixAt(1,VQ),V8.setMatrixAt(1,VQ),C8.setMatrixAt(0,VQ),E0.outboundCarS=z0.s;if(q8){let l0=(q8.s+z0.s)*0.5,c0=sQ(l0,CQ.trackOffset,0);s.set(0,c0.yaw,0),hQ.setFromEuler(s),yQ.set(c0.x,c0.y,c0.z),VQ.compose(yQ,hQ,v8),P8.setMatrixAt(Q$++,VQ)}q8=z0,m0++}L8.instanceMatrix.needsUpdate=!0,N8.instanceMatrix.needsUpdate=!0,w8.instanceMatrix.needsUpdate=!0,U8.instanceMatrix.needsUpdate=!0,P8.instanceMatrix.needsUpdate=!0,X8.instanceMatrix.needsUpdate=!0,Z8.instanceMatrix.needsUpdate=!0,K8.instanceMatrix.needsUpdate=!0,V8.instanceMatrix.needsUpdate=!0,C8.instanceMatrix.needsUpdate=!0,J8.instanceMatrix.needsUpdate=!0,l9.opacity=zQ(_0.sparkFlash*0.88,0,0.92);let $$=dQ({viaductBuf:g8,canopyBuf:D8,audioData:B8,ballistics:UQ,dt:g0,simTime:UQ.simTime}),e$=O8!=="off"&&e9!==!1,X9=O8==="off"?0.55:1;if(Y8.setRGB(0.68,0.17,0.08),W8.setRGB(1.98,0.98,0.28),Q8===2)Y8.setRGB(0.58,0.12,0.36),W8.setRGB(1.95,0.46,0.94);if(p0>0.001)Y8.lerp(b0,p0*0.56),W8.lerp(b0,p0*0.62);let F8=Q8===3?0.58:1;for(let G0=0;G0<n0;G0++){let z0=g8[G0]*X9,l0=(0.38+z0*1.58+_0.bassPulse*0.46*X9)*F8;j8.copy(Y8).lerp(W8,zQ(z0*1.18,0,1)).multiplyScalar(l0),k0.setColorAt(G0*3,j8),k0.setColorAt(G0*3+1,j8),k0.setColorAt(G0*3+2,j8)}if(k0.instanceColor)k0.instanceColor.needsUpdate=!0;if(Y8.setRGB(0.14,0.56,1.02),W8.setRGB(1.22,1.94,2.18),p0>0.001)Y8.lerp(b0,p0*0.64),W8.lerp(b0,p0*0.54);for(let G0=0;G0<k8;G0++){let z0=D8[G0]*X9,l0=(0.4+z0*1.52+_0.midCascade*0.44*X9)*F8;j8.copy(Y8).lerp(W8,zQ(z0*1.2,0,1)).multiplyScalar(l0),u0.setColorAt(G0*2,j8),u0.setColorAt(G0*2+1,j8)}if(u0.instanceColor)u0.instanceColor.needsUpdate=!0;if(h8.uActivity.value=zQ(_0.midCascade*0.72+_0.highSparkle*0.35,0,1.3),h8.uShowSpectrum.value=e$?1:0.25,h8.uTintColor.value.copy(b0),h8.uTintStrength.value=p0,u8.uCabinGlow.value=(1.44+_0.bassPulse*0.26+_0.midCascade*0.18)*(Q8===3?0.75:1),u8.uTime.value=UQ.simTime,u8.uTintColor.value.copy(b0),u8.uTintStrength.value=p0,p0>0.001)I8.color.setHex(1611496).lerp(b0,p0*0.68),I8.emissive.setHex(811698).lerp(b0,p0*0.68);else I8.color.setHex(1611496),I8.emissive.setHex(811698);o9.uIntensity.value=(0.2+_0.headlampBoost*0.18)*F8,x9.intensity=(8.8+_0.headlampBoost*4.5)*F8,y0.color.setScalar((0.88+_0.highSparkle*0.42)*F8),_9.intensity=(12+_0.midCascade*2.8)*F8,k9.intensity=(10.5+_0.midCascade*2.4)*F8;for(let G0=0;G0<S9;G0++){let z0=t9[G0],l0=z0.s0+z0.dir*UQ.simTime*z0.speed;l0=((l0+210)%230+230)%230-210;let c0=sQ(l0,z0.lane,-18.25);s.set(0,c0.yaw,0),hQ.setFromEuler(s),yQ.set(c0.x,c0.y,c0.z),VQ.compose(yQ,hQ,v8),s0.setMatrixAt(G0,VQ)}s0.instanceMatrix.needsUpdate=!0;let Q6=0.55+0.45*Math.sin(UQ.simTime*2.4);return i9.color.setRGB(2+Q6*1.1,0.14,0.16),E0.viaductLedMean=$$.viaductMean,E0.canopyLedMean=$$.canopyMean,E0.bassPulse=_0.bassPulse,E0.midCascade=_0.midCascade,E0.mistGlow=_0.mistGlow,{anamorphic:0.11+_0.headlampBoost*0.06}},warmup(UQ,j0=28,K0=null,O0={}){g8.fill(0.11),D8.fill(0.12);let M0=K0?zQ(K0.energy??K0.rms??0,0,1.2):0,g0=Number.isFinite(O0?.ballistics?.simTime)?O0.ballistics.simTime:0.25,x8={energy:M0,bass:K0?zQ(K0.bass??M0,0,1.2):0,mid:K0?zQ(K0.mid??M0,0,1.2):0,high:K0?zQ(K0.high??M0,0,1.2):0,idleBlend:M0<0.04?1:0,simTime:g0},B8=Math.max(12,Math.min(64,Math.round(Number(j0)||28)));for(let a0=0;a0<B8;a0++)dQ({viaductBuf:g8,canopyBuf:D8,audioData:K0,ballistics:x8,dt:0.020833333333333332,simTime:g0})},preRender(UQ,j0,K0){z8.render(UQ,J,j0,M8,{qualityTier:K0?.qualityTier??0,isSoftwareGl:Boolean(K0?.isSoftwareGl)})},getSceneMetrics(){return{...E0}},dispose(){if(J.environment===b?.texture)J.environment=null;D.forEach((UQ)=>{try{UQ.dispose?.()}catch{}})}}}return{MONORAIL_SPEC:CQ,MONORAIL_SKY_FRAGMENT_SHADER:g,MONORAIL_CABIN_WINDOW_FRAGMENT_SHADER:_,HEADLAMP_CONE_FRAGMENT_SHADER:H,STATION_BOARD_SPECTRUM_FRAGMENT_SHADER:c,WET_PLATFORM_FRAGMENT_SHADER:i,evalViaductCurve:Y0,evalTrackPoint:sQ,computeMonorailTrainKinematics:DQ,computeMonorailAudioDrive:AQ,updateMonorailSpectrumBands:dQ,computeMonorailCameraPose:xQ,buildMetroMonorailScene:r}}();if(!IQ["cinema-orbital-observatory.js"])IQ["cinema-orbital-observatory.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],nQ=Object.freeze({cupolaRadius:5.6,vFovDeg:42,sillTopLipY:-1.66,headerBottomLipY:1.72,avionicsTopY:-1.735,avionicsBottomY:-1.935,avionicsHeightRatio:0.052,unobstructedCenterRatio43:0.8,unobstructedCenterRatio329:0.79,mullionAzimuthsDeg:Object.freeze([-74,-50,-25.2,25.2,50,74]),maxCamOffsetX:0.42,maxCamOffsetY:0.24,maxCamLookYawRad:0.14,maxCamLookPitchRad:0.095,sillHarmonicBandCount:32});function SQ(O,o,L){if(!Number.isFinite(O))return o;return O<o?o:O>L?L:O}function pQ(O={},o=0){let L=Number(o)||0,j=L===1?1.16:L===2?1.24:L===3?0.68:1,z=SQ(O.subBass??O.bass??0,0,1.5),B=SQ(O.bass??z,0,1.5),$=SQ(O.mid??0,0,1.5),P=SQ(O.high??0,0,1.5),X=SQ(O.energy??B*0.55+$*0.3+P*0.15,0,1.5),Y=SQ(O.incandescence??0.18+z*0.52+X*0.3,0,1.5),K=SQ(O.spectralFlux??0,0,1.5),W=SQ(O.lightningFlash??0,0,1.5),F=SQ(O.idleBlend??(X<0.025?1:0),0,1),C=SQ(1-F*0.94,0.06,1),m=SQ((z*0.58+B*0.24+X*0.18)*C,0,1.4),Z=SQ((m*0.72+Math.max(0,Y-0.18)*0.38)*j,0,1.35),x=SQ((m*0.78+$*0.24*C)*j,0,1.4),k=SQ((m*0.56+$*0.34*C+X*0.2*C)*j,0,1.25),d=SQ((m*0.85+P*0.32*C+Math.max(0,Y-0.18)*0.36)*j,0,1.45),U=SQ((Math.max(0,K-0.1)*1.15+W*0.95)*C,0,1.25),h=SQ((X*0.72+m*0.35+K*0.28)*C,0,1.35),n=SQ((K*0.92+Math.max(0,z-0.35)*0.45)*C,0,1.25);return{limbBoost:Z,airglowBoost:x,cityRadianceBoost:k,auroraBoost:d,stormFlash:U,sillActivity:h,sillPulse:n,activeWeight:C,rigMul:j,idleBlend:F}}function CQ(O=0,o=0,L=0,j=1.7777777777777777){let z=SQ(Number(O)||0,-1.1,1.1),B=SQ(Number(o)||0,-0.55,0.55),$=Number.isFinite(L)?L:0,P=SQ(Number(j)||1.7777777777777777,0.75,4.2),X=Math.sin($*0.11)*0.045,Y=Math.cos($*0.085)*0.028,K=SQ(z*0.36+X,-nQ.maxCamOffsetX,nQ.maxCamOffsetX),W=SQ(B*0.34+Y,-nQ.maxCamOffsetY,nQ.maxCamOffsetY),C=0.08-SQ((P-1.55)/1.9,0,1)*0.14,m=SQ(z*0.12+Math.sin($*0.07)*0.012,-nQ.maxCamLookYawRad,nQ.maxCamLookYawRad),Z=SQ(-0.02+B*0.14+Math.cos($*0.065)*0.008,-nQ.maxCamLookPitchRad-0.02,nQ.maxCamLookPitchRad),x=20,k=K+Math.sin(m)*Math.cos(Z)*20,d=W+Math.sin(Z)*20,U=C-Math.cos(m)*Math.cos(Z)*20,h=z*0.88+$*0.028,n=SQ(B*0.36,-0.22,0.22),S=Math.hypot(K,W,C),g=nQ.cupolaRadius-S;return{camX:K,camY:W,camZ:C,targetX:k,targetY:d,targetZ:U,lookYaw:m,lookPitch:Z,earthLonOffset:h,earthLatTilt:n,cupolaClearance:g}}function zQ({smoothBuf:O,audioData:o=null,ballistics:L={},dt:j=0.016666666666666666,simTime:z=0}){let B=O.length,$=SQ(j,0.001,0.05),P=1-Math.exp(-$*12),X=1-Math.exp(-$*4.5),Y=o?.specSmooth,K=o?.freqMain,W=Y&&Y.length>=16?Y.length:K&&K.length>=16?K.length:0,F=SQ(L.energy??0,0,1.5),C=SQ(L.bass??0,0,1.5),m=SQ(L.mid??0,0,1.5),Z=SQ(L.high??0,0,1.5),x=SQ(L.idleBlend??(F<0.025?1:0),0,1),k=0,d=0;for(let U=0;U<B;U++){let h=U/Math.max(1,B-1),n=Math.abs(h-0.5)*2,S=0;if(W>8){let V=Math.floor(Math.pow(n,1.45)*(W*0.65)),N=Math.max(0,Math.min(W-1,V-1)),D=Math.max(0,Math.min(W-1,V)),q=Math.max(0,Math.min(W-1,V+1)),I=(M)=>Y?Y[M]||0:(K[M]||0)/255;S=I(N)*0.25+I(D)*0.5+I(q)*0.25}let g=C*Math.exp(-n*2.8)*0.72+m*Math.exp(-Math.pow((n-0.45)/0.34,2))*0.66+Z*Math.exp(-Math.pow((n-0.85)/0.3,2))*0.54,_=0.55+0.45*Math.sin(z*(2.6+n*1.9)-U*0.42),H=SQ((S*0.58+g*0.52)*(0.65+0.35*_),0,0.96),c=0.09+0.035*Math.sin(z*0.9+h*Math.PI*4)*Math.sin(h*Math.PI),i=SQ(c*(0.2+0.8*x)+H*(1-x*0.9),0.04,0.96),r=Number.isFinite(O[U])?O[U]:c,J=r+(i-r)*(i>r?P:X);if(O[U]=J,k+=J,J>d)d=J}return{meanLevel:B>0?k/B:0,peakLevel:d}}function $0(O=256){let o=new Uint8Array(O*O*4),L=1369949145,j=()=>{return L=Math.imul(L,1664525)+1013904223>>>0,L>>>24};for(let B=0;B<O*O;B++){let $=B*4;o[$]=j(),o[$+1]=j(),o[$+2]=j(),o[$+3]=j()}for(let B=0;B<O;B++)for(let $=0;$<O;$++){let P=$+37&O-1,X=B+17&O-1;o[(B*O+$)*4+1]=o[(X*O+P)*4];let Y=$+89&O-1,K=B+53&O-1;o[(B*O+$)*4+3]=o[(K*O+Y)*4+2]}let z=new Q.DataTexture(o,O,O,Q.RGBAFormat);return z.wrapS=Q.RepeatWrapping,z.wrapT=Q.RepeatWrapping,z.magFilter=Q.LinearFilter,z.minFilter=Q.LinearFilter,z.generateMipmaps=!1,z.needsUpdate=!0,z}function Y0(O=256,o=4){let L=new Uint8Array(O*O*4),j=new Uint8Array(O*O*4),z=2654435769,B=()=>{return z=Math.imul(z,1664525)+1013904223>>>0,(z>>>8)/16777216},$=new Float32Array(O);for(let X=0;X<O;X++)$[X]=B();for(let X=0;X<O;X++){let Y=$[X]*0.65+$[X+1&O-1]*0.35;for(let K=0;K<O;K++){let W=B(),F=0.5+0.5*Math.sin(K/O*Math.PI*6+Y*4),C=SQ(0.45+(Y-0.5)*0.42+(W-0.5)*0.16+(F-0.5)*0.08,0,1),m=SQ(0.32+(1-Y)*0.16+(W-0.5)*0.06,0.18,0.58),Z=(X*O+K)*4,x=Math.round(C*255),k=Math.round(m*255);L[Z]=x,L[Z+1]=x,L[Z+2]=x,L[Z+3]=255,j[Z]=k,j[Z+1]=k,j[Z+2]=k,j[Z+3]=255}}let P=(X,Y,K)=>{let W=new Q.DataTexture(X,O,O,Q.RGBAFormat);return W.wrapS=Q.RepeatWrapping,W.wrapT=Q.RepeatWrapping,W.repeat.set(Y,K),W.generateMipmaps=!0,W.minFilter=Q.LinearMipmapLinearFilter,W.magFilter=Q.LinearFilter,W.anisotropy=o,W.needsUpdate=!0,W};return{bumpMap:P(L,2,4),roughnessMap:P(j,2,4)}}function sQ(O=128,o=4){let L=new Uint8Array(O*O*4),j=new Uint8Array(O*O*4);for(let B=0;B<O;B++)for(let $=0;$<O;$++){let P=$>>2&3,X=B>>2&3,Y=(P+X&3)<2?1:0,K=(($&3)+0.5)/4,W=((B&3)+0.5)/4,F=Y>0.5?Math.sin(K*Math.PI):Math.sin(W*Math.PI),C=SQ(0.28+F*0.55+Y*0.12,0,1),m=SQ(0.62+(1-F)*0.24,0.54,0.88),Z=(B*O+$)*4,x=Math.round(C*255),k=Math.round(m*255);L[Z]=x,L[Z+1]=x,L[Z+2]=x,L[Z+3]=255,j[Z]=k,j[Z+1]=k,j[Z+2]=k,j[Z+3]=255}let z=(B)=>{let $=new Q.DataTexture(B,O,O,Q.RGBAFormat);return $.wrapS=Q.RepeatWrapping,$.wrapT=Q.RepeatWrapping,$.repeat.set(6,3),$.generateMipmaps=!0,$.minFilter=Q.LinearMipmapLinearFilter,$.magFilter=Q.LinearFilter,$.anisotropy=o,$.needsUpdate=!0,$};return{bumpMap:z(L),roughnessMap:z(j)}}function DQ(O){let o=new Q.PMREMGenerator(O);o.compileEquirectangularShader();let L=new Q.Scene;L.background=new Q.Color(66053);let j=new Q.PlaneGeometry(1,1),z=($,P,X,Y)=>{let K=new Q.MeshBasicMaterial({color:new Q.Color($).multiplyScalar(P),side:Q.DoubleSide}),W=new Q.Mesh(j,K);W.position.set(X[0],X[1],X[2]),W.scale.set(Y[0],Y[1],1),W.lookAt(0,0,0),L.add(W)};z(4952022,0.56,[0,-10,-13],[22,14]),z(15388842,0.44,[-14,-4,-9],[12,10]),z(8938054,0.24,[13,-5,-10],[10,8]),z(2636376,0.36,[0,5,12],[14,10]);let B=o.fromScene(L,0.04);return L.traverse(($)=>{if($.isMesh)$.material.dispose()}),j.dispose(),o.dispose(),B}let AQ=`varying vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.9999, 1.0);
}`,dQ=`precision highp float;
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
}`,xQ=`precision highp float;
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
}`,E=`precision highp float;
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
}`;function y(O,o,L){let j=O*0.5,z=L*0.5,B=Math.min(O,L)*0.24,$=new Q.Shape;$.moveTo(-j+B,-z),$.lineTo(j-B,-z),$.lineTo(j,-z+B),$.lineTo(j,z-B),$.lineTo(j-B,z),$.lineTo(-j+B,z),$.lineTo(-j,z-B),$.lineTo(-j,-z+B),$.closePath();let P=new Q.ExtrudeGeometry($,{depth:o,bevelEnabled:!0,bevelThickness:0.015,bevelSize:0.012,bevelSegments:2,curveSegments:1});return P.rotateX(-Math.PI*0.5),P.translate(0,-o*0.5,0),P.computeVertexNormals(),P}function e(O,o,L,j,z,B=!1){let $=[],P=[],X=[],Y=B?[{r:o,y:j},{r:o,y:L},{r:O+0.055,y:L-0.022},{r:O,y:L+0.032},{r:O,y:j}]:[{r:o,y:L},{r:o,y:j},{r:O+0.055,y:j+0.02},{r:O,y:j-0.032},{r:O,y:L}],K=Y.length,W=z.length;for(let C=0;C<W;C++){let m=C/Math.max(1,W-1),Z=z[C]*Math.PI/180,x=Math.sin(Z),k=-Math.cos(Z);for(let d=0;d<K;d++){let{r:U,y:h}=Y[d];$.push(x*U,h,k*U),P.push(m*5,d/(K-1))}}for(let C=0;C<W-1;C++)for(let m=0;m<K-1;m++){let Z=C*K+m,x=(C+1)*K+m,k=(C+1)*K+(m+1),d=C*K+(m+1);X.push(Z,x,k,Z,k,d)}let F=new Q.BufferGeometry;return F.setAttribute("position",new Q.Float32BufferAttribute($,3)),F.setAttribute("uv",new Q.Float32BufferAttribute(P,2)),F.setIndex(X),F.computeVertexNormals(),F}function KQ(O,o,L={}){let j=[],z=(BQ)=>{if(BQ)j.push(BQ);return BQ},B=L.renderer||null,$=B?Math.min(8,B.capabilities.getMaxAnisotropy()):4;O.background=new Q.Color(0),O.fog=null;let P=B?z(DQ(B)):null;O.environment=P?P.texture:o?.envRT?.texture||null;let X=z($0(256)),Y=z(new Q.BufferGeometry);Y.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let K=new Q.Vector3(-0.73,0.315,-0.606).normalize(),W={uNoiseTex:{value:X},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:2.5},uSlowTime:{value:0.9},uCamPos:{value:new Q.Vector3(0,0,0)},uCamForward:{value:new Q.Vector3(0,0,-1)},uCamRight:{value:new Q.Vector3(1,0,0)},uCamUp:{value:new Q.Vector3(0,1,0)},uTanHalfFov:{value:Math.tan(nQ.vFovDeg*Math.PI/360)},uSunDir:{value:K.clone()},uEarthLonOffset:{value:0},uEarthLatTilt:{value:0},uLimbBoost:{value:0},uAirglowBoost:{value:0},uCityBoost:{value:0},uAuroraBoost:{value:0},uStormFlash:{value:0},uStormSeed:{value:1.7},uStageRig:{value:0},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0}},F=z(new Q.ShaderMaterial({uniforms:W,vertexShader:AQ,fragmentShader:dQ,depthTest:!1,depthWrite:!1,toneMapped:!1})),C=new Q.Mesh(Y,F);C.name="orbital-earth-optical-backdrop",C.frustumCulled=!1,C.renderOrder=-10,C.userData.aovHideInGeoPass=!0,O.add(C);let m=new Q.Group;m.name="iss-cupola-titanium-framing",O.add(m);let Z=Y0(256,$);z(Z.bumpMap),z(Z.roughnessMap);let x=sQ(128,$);z(x.bumpMap),z(x.roughnessMap);let k=z(new Q.MeshStandardMaterial({color:2238774,metalness:0.42,roughness:0.64,bumpMap:Z.bumpMap,bumpScale:0.01,roughnessMap:Z.roughnessMap,envMapIntensity:0.36,side:Q.DoubleSide})),d=z(new Q.MeshStandardMaterial({color:3884889,metalness:0.8,roughness:0.34,bumpMap:Z.bumpMap,bumpScale:0.005,envMapIntensity:0.68,side:Q.DoubleSide})),U=z(new Q.MeshStandardMaterial({color:2238774,metalness:0.24,roughness:0.78,bumpMap:Z.bumpMap,bumpScale:0.008,envMapIntensity:0.24,side:Q.DoubleSide})),h=z(new Q.MeshStandardMaterial({color:1448740,metalness:0.14,roughness:0.78,bumpMap:x.bumpMap,bumpScale:0.014,roughnessMap:x.roughnessMap,envMapIntensity:0.48,side:Q.DoubleSide})),n=z(new Q.MeshStandardMaterial({color:6451332,metalness:0.86,roughness:0.28,envMapIntensity:0.9})),S=nQ.cupolaRadius,g=[-86,-74,-50,-25.2,25.2,50,74,86],_=Math.cos(25.2*Math.PI/180),H=z(e(S-0.1,S+0.58,-2.75,nQ.sillTopLipY,g,!1)),c=new Q.Mesh(H,k);c.name="cupola-lower-sill",m.add(c);let i=z(e(S-0.135,S-0.055,nQ.sillTopLipY-0.042,nQ.sillTopLipY+0.01,g,!1)),r=new Q.Mesh(i,U);r.name="cupola-lower-sill-bevel-trim",m.add(r);let J=z(e(S-0.14,S+0.36,-2.78,-1.965,g,!1)),V=new Q.Mesh(J,h);V.name="cupola-lower-carbon-liner",m.add(V);let N=z(e(S-0.08,S+0.52,nQ.headerBottomLipY,2.95,g,!0)),D=new Q.Mesh(N,k);D.name="cupola-upper-header",m.add(D);let q=z(e(S-0.12,S-0.04,nQ.headerBottomLipY-0.01,nQ.headerBottomLipY+0.042,g,!0)),I=new Q.Mesh(q,U);I.name="cupola-upper-header-bevel-trim",m.add(I);let M=4.05,G=z(y(0.155,M,0.25)),A=z(y(0.068,M-0.06,0.28)),T=z(y(0.115,M-0.1,0.08)),f=nQ.mullionAzimuthsDeg,b=new Q.InstancedMesh(G,k,f.length),p=new Q.InstancedMesh(A,d,f.length),u=new Q.InstancedMesh(T,h,f.length);b.name="cupola-mullion-ribs",p.name="cupola-mullion-flanges",u.name="cupola-mullion-carbon-caps";let JQ=new Q.Matrix4,YQ=new Q.Quaternion,v=new Q.Vector3,R=new Q.Vector3(1,1,1),l=new Q.Euler,a=z(new Q.CylinderGeometry(0.026,0.03,0.026,6));a.rotateX(Math.PI*0.5);let ZQ=[];for(let BQ=0;BQ<f.length;BQ++){let MQ=f[BQ]*Math.PI/180,VQ=Math.sin(MQ),yQ=-Math.cos(MQ),hQ=S-0.04;v.set(VQ*hQ,0.04,yQ*hQ),l.set(0.045*Math.cos(MQ),-MQ,-0.045*Math.sin(MQ),"YXZ"),YQ.setFromEuler(l),JQ.compose(v,YQ,R),b.setMatrixAt(BQ,JQ),v.set(VQ*(hQ-0.025),0.04,yQ*(hQ-0.025)),JQ.compose(v,YQ,R),p.setMatrixAt(BQ,JQ),v.set(VQ*(hQ-0.115),0.04,yQ*(hQ-0.115)),JQ.compose(v,YQ,R),u.setMatrixAt(BQ,JQ);for(let w=0;w<5;w++){let s=-1.42+w*0.72,uQ=hQ-0.158-s*0.042;ZQ.push({x:VQ*uQ,y:s,z:yQ*uQ,ang:MQ})}}let QQ=-(S-0.1)*_;for(let BQ of[-2.08,-1.78,-1.46,1.46,1.78,2.08])ZQ.push({x:BQ,y:-1.835,z:QQ+0.018,ang:0});b.instanceMatrix.needsUpdate=!0,p.instanceMatrix.needsUpdate=!0,u.instanceMatrix.needsUpdate=!0,b.computeBoundingSphere(),p.computeBoundingSphere(),u.computeBoundingSphere(),m.add(b,p,u);let FQ=new Q.InstancedMesh(a,n,ZQ.length);FQ.name="cupola-recessed-fasteners";for(let BQ=0;BQ<ZQ.length;BQ++){let MQ=ZQ[BQ];v.set(MQ.x,MQ.y,MQ.z),l.set(0,-MQ.ang,0),YQ.setFromEuler(l),JQ.compose(v,YQ,R),FQ.setMatrixAt(BQ,JQ)}FQ.instanceMatrix.needsUpdate=!0,FQ.computeBoundingSphere(),m.add(FQ);let $Q={uEarthshineCol:{value:new Q.Color(5416703)},uIntensity:{value:0.58}},LQ=z(new Q.ShaderMaterial({uniforms:$Q,vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:E,transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.FrontSide})),wQ=[{a0:-25,a1:25},{a0:-49.8,a1:-25.4},{a0:25.4,a1:49.8}];for(let BQ=0;BQ<wQ.length;BQ++){let MQ=wQ[BQ],VQ=(MQ.a0+MQ.a1)*0.5*Math.PI/180,yQ=(MQ.a1-MQ.a0)*Math.PI/180,hQ=2*(S-0.02)*Math.sin(yQ*0.5),w=nQ.headerBottomLipY-nQ.sillTopLipY,s=z(new Q.PlaneGeometry(hQ,w,1,1)),uQ=new Q.Mesh(s,LQ),iQ=(S-0.02)*Math.cos(yQ*0.5);uQ.position.set(Math.sin(VQ)*iQ,0.03,-Math.cos(VQ)*iQ),uQ.rotation.y=-VQ,uQ.renderOrder=4,uQ.userData.aovHideInGeoPass=!0,uQ.name=`cupola-glass-ar-corner-${BQ}`,m.add(uQ)}let kQ=new Float32Array(nQ.sillHarmonicBandCount);kQ.fill(0.09);let gQ=2.52,mQ=nQ.avionicsTopY-nQ.avionicsBottomY,fQ=(nQ.avionicsTopY+nQ.avionicsBottomY)*0.5,EQ=QQ+0.032,Z0=z(y(gQ+0.095,mQ+0.068,0.036)),oQ=new Q.Mesh(Z0,d);oQ.position.set(0,fQ,EQ-0.018),oQ.rotation.x=-0.06,oQ.name="cupola-sill-avionics-bezel",m.add(oQ);let W0={uTime:{value:0},uBands:{value:kQ},uActivity:{value:0.15},uFluxPulse:{value:0},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uStageRig:{value:0}},bQ=z(new Q.ShaderMaterial({uniforms:W0,vertexShader:`varying vec2 vUv;
void main() {
vUv = uv;
gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,fragmentShader:xQ,toneMapped:!1})),PQ=z(new Q.PlaneGeometry(gQ,mQ,1,1)),WQ=new Q.Mesh(PQ,bQ);WQ.position.set(0,fQ,EQ+0.022),WQ.rotation.x=-0.06,WQ.renderOrder=5,WQ.name="cupola-sill-avionics-display",m.add(WQ);let XQ=new Q.DirectionalLight(4949448,0.34);XQ.position.set(-4.5,-7.5,-4),O.add(XQ);let _Q=new Q.DirectionalLight(16110244,0.64);_Q.position.set(-9,2.2,-5),O.add(_Q);let TQ=new Q.PointLight(9283272,1.15,18,1.4);TQ.position.set(0.3,-0.35,1.8),O.add(TQ);let tQ=new Q.HemisphereLight(4611458,3300238,0.58);O.add(tQ);let J0=new Q.Vector3,aQ=new Q.Vector3,vQ=new Q.Vector3,qQ=new Q.Vector3,HQ=new Q.Vector3,OQ=new Q.Color(16777215),t={orbitYaw:0,orbitPitch:0,earthLonOffset:0,earthLatTilt:0,camX:0,camY:0,camZ:0,cupolaClearance:nQ.cupolaRadius,sillHeightRatio:nQ.avionicsHeightRatio,unobstructedCenterRatio:nQ.unobstructedCenterRatio43,hasClutterMeshes:!1,limbBoost:0,airglowBoost:0,cityRadianceBoost:0,auroraBoost:0,stormFlash:0,sillMeanLevel:0.09};return{scaleTier:V0.TIER_1_COSMIC,vFovDeg:nQ.vFovDeg,initialTime:2.8,exposure:1.06,chromatic:0.0005,vignette:0.18,grain:0.009,anamorphic:0.08,anamorphicTint:7258879,gradeSat:1.06,bloom:{threshold:1.22,strength:0.34,radius:0.34},cameraConfig:{baseDist:5.6,heroHalfWidth:4.2,margin:1.04,minFactor:0.96,maxFactor:1.12},update({ballistics:BQ,camera:MQ,yaw:VQ,pitch:yQ,aspect:hQ,dt:w,stageRig:s,audioData:uQ,colorTintHex:iQ,colorTintStrength:cQ,resolutionWidth:jQ,resolutionHeight:RQ}){let Q0=Number(s)||0,lQ=pQ(BQ,Q0),eQ=CQ(VQ,yQ,BQ.slowTime,hQ);if(MQ.position.set(eQ.camX,eQ.camY,eQ.camZ),J0.set(eQ.targetX,eQ.targetY,eQ.targetZ),MQ.lookAt(J0),MQ.updateMatrixWorld(!0),aQ.set(0,0,-1).transformDirection(MQ.matrixWorld).normalize(),vQ.set(1,0,0).transformDirection(MQ.matrixWorld).normalize(),qQ.set(0,1,0).transformDirection(MQ.matrixWorld).normalize(),Q0===2)HQ.set(-0.79,0.23,-0.57).normalize();else if(Q0===1)HQ.set(-0.65,0.37,-0.66).normalize();else HQ.copy(K);let C0=iQ&&cQ>0.001?SQ(cQ,0,0.85):0;if(C0>0.001)OQ.set(iQ);else OQ.setHex(16777215);let F0=Math.max(64,Number(jQ)||1600),N0=Math.max(64,Number(RQ)||1200);W.uResolution.value.set(F0,N0),W.uTime.value=BQ.time,W.uSlowTime.value=BQ.slowTime,W.uCamPos.value.copy(MQ.position),W.uCamForward.value.copy(aQ),W.uCamRight.value.copy(vQ),W.uCamUp.value.copy(qQ),W.uTanHalfFov.value=Math.tan((MQ.fov||nQ.vFovDeg)*Math.PI/360),W.uSunDir.value.copy(HQ),W.uEarthLonOffset.value=eQ.earthLonOffset,W.uEarthLatTilt.value=eQ.earthLatTilt,W.uLimbBoost.value=lQ.limbBoost,W.uAirglowBoost.value=lQ.airglowBoost,W.uCityBoost.value=lQ.cityRadianceBoost,W.uAuroraBoost.value=lQ.auroraBoost,W.uStormFlash.value=lQ.stormFlash,W.uStormSeed.value=BQ.lightningSeed||1.7,W.uStageRig.value=Q0,W.uTintColor.value.copy(OQ),W.uTintStrength.value=C0;let w0=zQ({smoothBuf:kQ,audioData:uQ,ballistics:BQ,dt:w,simTime:BQ.simTime});W0.uTime.value=BQ.simTime,W0.uActivity.value=lQ.sillActivity,W0.uFluxPulse.value=lQ.sillPulse,W0.uTintColor.value.copy(OQ),W0.uTintStrength.value=C0,W0.uStageRig.value=Q0;let NQ=Q0===3?0.62:Q0===1?1.12:1;if(XQ.intensity=(0.34+lQ.limbBoost*0.14)*NQ,_Q.intensity=(0.56+lQ.limbBoost*0.16)*NQ,$Q.uIntensity.value=(0.48+lQ.limbBoost*0.18)*NQ,C0>0.001)$Q.uEarthshineCol.value.setHex(5416703).lerp(OQ,C0*0.5);else $Q.uEarthshineCol.value.setHex(5416703);return t.orbitYaw=eQ.lookYaw,t.orbitPitch=eQ.lookPitch,t.earthLonOffset=eQ.earthLonOffset,t.earthLatTilt=eQ.earthLatTilt,t.camX=eQ.camX,t.camY=eQ.camY,t.camZ=eQ.camZ,t.cupolaClearance=eQ.cupolaClearance,t.unobstructedCenterRatio=hQ>2.2?nQ.unobstructedCenterRatio329:nQ.unobstructedCenterRatio43,t.limbBoost=lQ.limbBoost,t.airglowBoost=lQ.airglowBoost,t.cityRadianceBoost=lQ.cityRadianceBoost,t.auroraBoost=lQ.auroraBoost,t.stormFlash=lQ.stormFlash,t.sillMeanLevel=w0.meanLevel,{anamorphic:0.07+lQ.limbBoost*0.05}},getSceneMetrics(){return{...t}},dispose(){if(O.environment===P?.texture)O.environment=null;j.forEach((BQ)=>{try{BQ.dispose?.()}catch{}})}}}return{ORBITAL_CUPOLA_SPEC:nQ,ORBITAL_EARTH_VERTEX_SHADER:AQ,ORBITAL_EARTH_FRAGMENT_SHADER:dQ,ORBITAL_SILL_AVIONICS_FRAGMENT_SHADER:xQ,computeOrbitalAudioDrive:pQ,computeOrbitalCameraPose:CQ,updateOrbitalSillHarmonics:zQ,buildOrbitalObservatoryScene:KQ}}();if(!IQ["cinema-subglacial-cavern.js"])IQ["cinema-subglacial-cavern.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],nQ=20,SQ=-3.8,pQ=1.62;function CQ(y,e,KQ){if(!Number.isFinite(y))return e;return y<e?e:y>KQ?KQ:y}function zQ(y){let e=Number(y)||0;return Math.sin(e*0.068)*1.95+Math.cos(e*0.031)*0.72}function $0(y,e){let KQ=zQ(e),O=14.5,o=CQ((Number(y)-KQ)/14.5,-1,1),j=1.15+Math.sqrt(Math.max(0.02,1-o*o*0.92))*6.45,z=Math.sin(e*0.26+y*0.14)*0.34+Math.cos(y*0.38-e*0.18)*0.22,B=Math.sin(e*0.085)*0.42;return j+z+B}function Y0({smoothBuf:y,peakBuf:e,audioData:KQ=null,ballistics:O={},dt:o=0.016666666666666666,simTime:L=0}){let j=y.length,z=CQ(o,0.001,0.05),B=1-Math.exp(-z*11.5),$=1-Math.exp(-z*3.8),P=z*0.42,X=KQ?.specSmooth,Y=KQ?.freqMain,K=X&&X.length>=16?X.length:Y&&Y.length>=16?Y.length:0,W=CQ(O.energy??0,0,1.5),F=CQ(O.bass??0,0,1.5),C=CQ(O.mid??0,0,1.5),m=CQ(O.high??0,0,1.5),Z=CQ(O.idleBlend??(W<0.04?1:0),0,1),x=0,k=0,d=0;for(let U=0;U<j;U++){let h=U/Math.max(1,j-1),n=0;if(K>8){let D=Math.floor(Math.pow(h,1.48)*(K*0.68)),q=Math.max(0,Math.min(K-1,D-1)),I=Math.max(0,Math.min(K-1,D)),M=Math.max(0,Math.min(K-1,D+1)),G=(A)=>X?X[A]||0:(Y[A]||0)/255;n=G(q)*0.25+G(I)*0.5+G(M)*0.25}let S=F*Math.exp(-h*3.1)*0.92+C*Math.exp(-Math.pow((h-0.44)/0.3,2))*0.88+m*Math.exp(-Math.pow((h-0.82)/0.28,2))*0.82,g=0.5+0.5*Math.sin(L*(3.1+h*2.4)-U*0.88)*(0.62+0.38*Math.cos(L*1.65+U*1.32)),_=Math.pow(CQ(n,0,1),1.15),H=CQ(_*(0.46+0.56*g)+S*(0.32+0.52*g)+W*0.08*g,0,0.98),c=0.095+0.045*Math.sin(L*1.1-U*0.48)+0.025*Math.cos(L*0.65+U*0.78),i=CQ(c*(0.15+0.85*Z)+H*(1-Z*0.88),0.06,0.98),r=Number.isFinite(y[U])?y[U]:c,J=r+(i-r)*(i>r?B:$),V=Math.abs(J-r);if(V>k)k=V;y[U]=J;let N=Number.isFinite(e[U])?e[U]:J;if(e[U]=Math.max(J,Math.max(0.06,N-P)),x+=J,J>d)d=J}return{meanHeight:x/Math.max(1,j),maxHeight:d,maxDelta:k}}function sQ(y=1.7777777777777777){let e=CQ(Number(y)||1.7777777777777777,0.8,4.2),KQ=CQ((e-1.333)/2.223,0,1);return{vFovDeg:47-KQ*5.5,posY:1.92-KQ*0.14,posZ:3.15-KQ*0.45,lookY:1.85-KQ*0.1,lookZ:-15.5}}function DQ(y=0,e=!1){let KQ=Math.max(0,Math.min(3,Math.round(Number(y)||0)));if(e)return{qualityTier:KQ,primarySteps:90,reflectSteps:52,volSteps:22,sssProbes:3};return[{qualityTier:0,primarySteps:112,reflectSteps:64,volSteps:28,sssProbes:3},{qualityTier:1,primarySteps:96,reflectSteps:54,volSteps:24,sssProbes:3},{qualityTier:2,primarySteps:82,reflectSteps:44,volSteps:20,sssProbes:3},{qualityTier:3,primarySteps:70,reflectSteps:36,volSteps:16,sssProbes:2}][KQ]}function AQ(y=256){let e=new Uint8Array(y*y*4),KQ=999184925,O=()=>{return KQ=Math.imul(KQ,1664525)+1013904223>>>0,KQ>>>24};for(let L=0;L<y*y;L++){let j=L*4;e[j]=O(),e[j+1]=O(),e[j+2]=O(),e[j+3]=O()}for(let L=0;L<y;L++)for(let j=0;j<y;j++){let z=(L*y+j)*4,B=j-37+y&y-1,P=((L-17+y&y-1)*y+B)*4;e[z+1]=e[P]}let o=new Q.DataTexture(e,y,y,Q.RGBAFormat);return o.wrapS=Q.RepeatWrapping,o.wrapT=Q.RepeatWrapping,o.magFilter=Q.LinearFilter,o.minFilter=Q.LinearFilter,o.generateMipmaps=!1,o.needsUpdate=!0,o}let dQ=`out vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.0, 1.0);
}`,xQ=`precision highp float;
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
}`;function E(y,e,KQ={}){let{qualityTier:O=0,isSoftwareGl:o=!1}=KQ||{},L=[],j=(h)=>{return L.push(h),h};y.background=new Q.Color(133656),y.fog=null;let z=j(AQ(256)),B=new Uint8Array(256);for(let h=0;h<64;h++)B[h*4]=36,B[h*4+1]=42,B[h*4+2]=0,B[h*4+3]=255;let $=j(new Q.DataTexture(B,64,1,Q.RGBAFormat));$.wrapS=Q.ClampToEdgeWrapping,$.wrapT=Q.ClampToEdgeWrapping,$.magFilter=Q.LinearFilter,$.minFilter=Q.LinearFilter,$.generateMipmaps=!1,$.needsUpdate=!0;let P=j(new Q.DataTexture(new Uint8Array([0,0,0,255]),1,1,Q.RGBAFormat));P.needsUpdate=!0;let X=new Float32Array(20),Y=new Float32Array(20);X.fill(0.14),Y.fill(0.16);let K=DQ(O,o),W=1600,F=1200,C={meanHeight:0.14,maxHeight:0.18,maxDelta:0},m=j(new Q.BufferGeometry);m.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let Z={uNoiseTex:{value:z},uBandTex:{value:$},uAudioSpectrumTex:{value:KQ.audioTextures?.spectrumTex||P},uSpectrumHead:{value:0},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:2.6},uSimTime:{value:2.6},uEnergy:{value:0},uBass:{value:0},uMid:{value:0},uHigh:{value:0},uIncand:{value:0.25},uStageRig:{value:0},uCamPos:{value:new Q.Vector3(0,1.85,3)},uCamTarget:{value:new Q.Vector3(0,1.8,-15.5)},uTanHalfFov:{value:Math.tan(45*Math.PI/360)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uPrimarySteps:{value:K.primarySteps},uReflectSteps:{value:K.reflectSteps},uVolSteps:{value:K.volSteps}},x=j(new Q.ShaderMaterial({glslVersion:Q.GLSL3,uniforms:Z,vertexShader:dQ,fragmentShader:xQ,depthTest:!1,depthWrite:!1,toneMapped:!1})),k=new Q.Mesh(m,x);k.frustumCulled=!1,k.renderOrder=0,y.add(k);let d=new Q.Vector3,U=(h)=>{let n=Math.round(CQ(h,0,1)*255);for(let S=0;S<20;S++){let g=S*4;B[g]=Math.round(CQ(X[S],0,1)*255),B[g+1]=Math.round(CQ(Y[S],0,1)*255),B[g+2]=n,B[g+3]=255}$.needsUpdate=!0};return{scaleTier:V0.TIER_2_FLUID,vFovDeg:46,initialTime:2.6,exposure:0.96,chromatic:0.0007,vignette:0.26,grain:0.011,anamorphic:0.1,anamorphicTint:5430527,bloom:{threshold:1.48,strength:0.24,radius:0.28},cameraConfig:{baseDist:14,heroHalfWidth:9.5,margin:1.08,minFactor:0.9,maxFactor:1.3},getSceneMetrics(){return{pipeline:"zero-polygon-glsl3-raymarch",polygonMeshes:0,spectrumColumns:40,meanColumnHeight:Number(C.meanHeight.toFixed(4)),maxColumnHeight:Number(C.maxHeight.toFixed(4)),maxBandDelta:Number(C.maxDelta.toFixed(4)),primarySteps:K.primarySteps,reflectSteps:K.reflectSteps,volSteps:K.volSteps,sssProbes:K.sssProbes,resolution:[W,F]}},warmup(h,n=24,S=null,g={}){let _=S?CQ(S.energy??S.rms??0,0,1.2):0,H=g.ballistics||{energy:_,bass:S?CQ(S.bass??_,0,1.2):0,mid:S?CQ(S.mid??_,0,1.2):0,high:S?CQ(S.high??_,0,1.2):0,idleBlend:_<0.04?1:0,simTime:2.6},c=Math.max(4,Math.min(48,Math.round(n)));for(let i=0;i<c;i++)C=Y0({smoothBuf:X,peakBuf:Y,audioData:S,ballistics:H,dt:0.020833333333333332,simTime:(H.simTime||2.6)+i*0.020833333333333332});U(H.energy||0)},update({ballistics:h,camera:n,yaw:S=0,pitch:g=0,aspect:_=1.7777777777777777,dt:H=0.016666666666666666,stageRig:c=0,audioData:i=null,audioTextures:r=null,qualityTier:J=0,colorTintHex:V=null,colorTintStrength:N=0,resolutionWidth:D=1600,resolutionHeight:q=1200}){let I=h.simTime;if(W=Math.max(1,Math.round(D||1600)),F=Math.max(1,Math.round(q||1200)),K=DQ(J,o),Z.uPrimarySteps.value=K.primarySteps,Z.uReflectSteps.value=K.reflectSteps,Z.uVolSteps.value=K.volSteps,Z.uResolution.value.set(W,F),r?.spectrumTex)Z.uAudioSpectrumTex.value=r.spectrumTex,Z.uSpectrumHead.value=r.spectrumHead??0;if(C=Y0({smoothBuf:X,peakBuf:Y,audioData:i,ballistics:h,dt:H,simTime:I}),U(h.energy||0),Z.uTime.value=h.time,Z.uSimTime.value=I,Z.uEnergy.value=h.energy,Z.uBass.value=h.bass,Z.uMid.value=h.mid,Z.uHigh.value=h.high,Z.uIncand.value=h.incandescence,Z.uStageRig.value=Number(c)||0,V&&N>0.001)Z.uTintColor.value.set(V),Z.uTintStrength.value=CQ(N,0,1);else Z.uTintColor.value.setRGB(1,1,1),Z.uTintStrength.value=0;let M=sQ(_);if(Math.abs(n.fov-M.vFovDeg)>0.05)n.fov=M.vFovDeg,n.updateProjectionMatrix();let G=M.posZ+Math.sin(h.slowTime*0.14)*0.48,T=zQ(G)+Math.sin(h.slowTime*0.18)*0.55+S*2.2,f=Math.max(0.65,M.posY+Math.cos(h.slowTime*0.16)*0.14+g*1.15),b=zQ(M.lookZ);return n.position.set(T,f,G),d.set(b+S*1.6,M.lookY+g*0.9,M.lookZ),n.lookAt(d),Z.uCamPos.value.copy(n.position),Z.uCamTarget.value.copy(d),Z.uTanHalfFov.value=Math.tan(n.fov*Math.PI/360),null},dispose(){L.forEach((h)=>h.dispose?.())}}}return{SUBGLACIAL_BAND_COUNT:20,SUBGLACIAL_COL_START_Z:-3.8,SUBGLACIAL_COL_STEP_Z:1.62,getSubglacialTunnelCenterX:zQ,computeSubglacialCeilingHeight:$0,updateSubglacialSpectrumBands:Y0,computeSubglacialCamera:sQ,getSubglacialRaymarchBudget:DQ,buildSubglacialCavernScene:E}}();if(!IQ["cinema-hydrothermal-vents.js"])IQ["cinema-hydrothermal-vents.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{NavierStokesSolver:nQ}=IQ["fluid-solver.js"],SQ=Object.freeze([Object.freeze({id:0,x:-1.65,z:-4.85,height:4.95,baseRadius:1.52,topRadius:0.36,seed:1.35,domainX:0.44}),Object.freeze({id:1,x:2.35,z:-5.95,height:5.55,baseRadius:1.66,topRadius:0.4,seed:3.1,domainX:0.58}),Object.freeze({id:2,x:-5.85,z:-6.35,height:4.35,baseRadius:1.44,topRadius:0.34,seed:5.25,domainX:0.28}),Object.freeze({id:3,x:6.45,z:-6.75,height:4.65,baseRadius:1.48,topRadius:0.35,seed:7.4,domainX:0.74}),Object.freeze({id:4,x:-10.45,z:-8.9,height:5.2,baseRadius:1.7,topRadius:0.38,seed:9.15,domainX:0.14})]);function pQ(j,z,B){if(!Number.isFinite(j))return z;return j<z?z:j>B?B:j}function CQ(j){let z=j>>>0;return function B(){z|=0,z=z+1831565813|0;let $=Math.imul(z^z>>>15,1|z);return $=$+Math.imul($^$>>>7,61|$)^$,(($^$>>>14)>>>0)/4294967296}}function zQ(j,z){let B=Math.sin(z*0.085)*2.15,$=Math.abs(j-B),P=Math.min(4.85,Math.pow($*0.145,1.62)*3.95),X=Math.sin(j*0.36+z*0.26)*0.46+Math.cos(j*0.68-z*0.52)*0.24+Math.sin(j*1.28+z*1.12)*0.12,Y=-Math.exp(-$*$*0.36)*0.58;return-3.2+P+X+Y}function $0(j,z,B=SQ){let $=zQ(j,z);for(let P=0;P<B.length;P++){let X=B[P],Y=X.baseY??zQ(X.x,X.z)-0.35,K=j-X.x,W=z-X.z,F=Math.hypot(K,W),C=(X.baseRadius||X.radius||1.55)*1.28;if(F<C){let m=Math.max(0,1-F/C),Z=Y+(X.height||4.8)+0.28,x=Y+(Z-Y)*Math.pow(m,0.55);if(x>$)$=x}}return $}function Y0(j,z,B,$=SQ,P=1.85,X=0.72){let Y=Math.max(P,X*1.85),K=Number.isFinite(j)?j:0,W=Number.isFinite(B)?B:-2.5,F=Number.isFinite(z)?z:1.5;for(let x=0;x<2;x++)for(let k=0;k<$.length;k++){let d=$[k],U=d.baseRadius||d.radius||1.55,n=(d.baseY??zQ(d.x,d.z)-0.35)+(d.height||4.8),S=K-d.x,g=W-d.z,_=Math.hypot(S,g),H=U*1.25+X*1.85;if(_<H){if(F<n+Y)if(_>0.01){let c=(H-_)*1.08;K+=S/_*c,W+=g/_*c}else K+=H}}let C=zQ(j,B),m=zQ(K,W),Z=$0(K,W,$);return F=Math.max(F,C+Y,m+Y,Z+Y),{x:K,y:F,z:W,terrainY:m,obstacleY:Z,clearance:F-Z,terrainClearance:F-m}}function sQ(j,z=0,B=26,$=1){let P=Math.max(12,Number(B)||26),X=(((Number(j)||0)+(Number(z)||0)*3.7)%P+P)%P,Y=3.6,K=1;if(X<3.6){let F=X/3.6;K=0.24+0.76*(0.5-0.5*Math.cos(F*Math.PI))}else if(X>P-3.6){let F=(P-X)/3.6;K=0.24+0.76*(0.5-0.5*Math.cos(F*Math.PI))}let W=0.9+0.1*Math.sin((Number(j)||0)*0.42+(Number(z)||0)*1.9);return pQ(K*W*pQ($,0,1),0,1)}function DQ(j=1.7777777777777777){let z=pQ(Number(j)||1.7777777777777777,0.75,4.2),B=pQ((z-1.333)/2.223,0,1);return{vFovDeg:43-B*7.5,posY:0.95-B*0.28,posZ:11.4-B*2.15,lookY:0.05-B*0.18,lookZ:-5.4}}function AQ(j={},z=0,B="precision"){let $=Number(z)||0,P=B==="club"?1.18:B==="chill"?0.86:1,X=pQ(j.subBass??j.bass??0,0,1.5),Y=pQ(j.bass??X,0,1.5),K=pQ(j.mid??0,0,1.5),W=pQ(j.high??0,0,1.5),F=pQ(j.energy??Y*0.55+K*0.3+W*0.15,0,1.5),C=pQ(j.spectralFlux??0,0,1.5),m=pQ(j.incandescence??0.2+X*0.45+F*0.35,0,1.5),Z=pQ((0.58+X*0.56+F*0.24)*P,0.52,1.45),x=pQ((1.05+X*1.15+F*0.45)*P,0.95,2.85),k=pQ(19.5+K*9.5+C*13,18,42),d=pQ((0.62+X*0.92+m*0.52)*($===3?0.78:1),0.45,2.35),U=pQ((0.45+F*1.15+Y*0.65)*P,0.35,2.4),h=pQ((0.18+C*1.35+W*0.75)*P,0.15,2.2);return{buoyancy:Z,plumeForce:x,vorticity:k,throatGlow:d,bioPulse:U,combSpark:h,energy:F,subBass:X,mid:K,high:W,flux:C,modeGain:P}}function dQ(j=0,z=!1){let B=Math.max(0,Math.min(3,Math.round(Number(j)||0)));if(z)return{qualityTier:B,solidSteps:82,plumeSteps:24,shadowSteps:10,jacobiIterations:12};return[{qualityTier:0,solidSteps:96,plumeSteps:32,shadowSteps:12,jacobiIterations:18},{qualityTier:1,solidSteps:84,plumeSteps:26,shadowSteps:10,jacobiIterations:16},{qualityTier:2,solidSteps:74,plumeSteps:22,shadowSteps:8,jacobiIterations:14},{qualityTier:3,solidSteps:64,plumeSteps:18,shadowSteps:6,jacobiIterations:12}][B]}function xQ(j=256){let z=new Uint8Array(j*j*4),B=1369950691,$=()=>{return B=Math.imul(B,1664525)+1013904223>>>0,B>>>24};for(let X=0;X<j*j;X++){let Y=X*4;z[Y]=$(),z[Y+1]=$(),z[Y+2]=$(),z[Y+3]=$()}for(let X=0;X<j;X++)for(let Y=0;Y<j;Y++){let K=Y+37&j-1,W=X+17&j-1;z[(X*j+Y)*4+1]=z[(W*j+K)*4];let F=Y+89&j-1,C=X+53&j-1;z[(X*j+Y)*4+3]=z[(C*j+F)*4+2]}let P=new Q.DataTexture(z,j,j,Q.RGBAFormat);return P.wrapS=Q.RepeatWrapping,P.wrapT=Q.RepeatWrapping,P.magFilter=Q.LinearFilter,P.minFilter=Q.LinearFilter,P.generateMipmaps=!1,P.needsUpdate=!0,P}let E=`out vec2 vUv;
void main() {
vUv = position.xy * 0.5 + 0.5;
gl_Position = vec4(position.xy, 0.0, 1.0);
}`,y=`precision highp float;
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
}`;function e(){let B=[],$=[],P=[],X=[];for(let W=0;W<=28;W++){let F=W/28,C=F*Math.PI*0.56,m=F>0.82?Math.pow((F-0.82)/0.18,1.5)*0.08:0,Z=Math.pow(Math.sin(C),0.86)*0.96-m,x=Math.pow(Math.max(0,Math.cos(C)),0.78)*0.68-0.06-(F>0.86?(F-0.86)*0.35:0),k=Math.pow(Math.max(0,(F-0.6)/0.4),1.5);for(let d=0;d<=56;d++){let U=d/56,h=U*Math.PI*2,n=1+0.062*Math.cos(h*16)*k+0.024*Math.cos(h*8)*Math.sin(F*Math.PI),S=Math.max(0.002,Z*n),g=x-0.042*Math.abs(Math.sin(h*8))*k,_=Math.cos(h)*S,H=Math.sin(h)*S;B.push(_,g,H),$.push(_,g+0.35,H),P.push(U,F)}}let Y=57;for(let W=0;W<28;W++)for(let F=0;F<56;F++){let C=W*Y+F,m=C+1,Z=C+Y,x=Z+1;X.push(C,Z,m,m,Z,x)}let K=new Q.BufferGeometry;return K.setAttribute("position",new Q.Float32BufferAttribute(B,3)),K.setAttribute("normal",new Q.Float32BufferAttribute($,3)),K.setAttribute("uv",new Q.Float32BufferAttribute(P,2)),K.setIndex(X),K.computeVertexNormals(),K}function KQ(){let B=[],$=[],P=[];for(let K=0;K<=18;K++){let W=K/18,F=W*Math.PI,C=Math.sin(F)*(0.42*(1-W*0.35))+0.08*(1-W),m=0.24+Math.cos(F)*0.16-W*0.14;for(let Z=0;Z<=48;Z++){let x=Z/48,k=x*Math.PI*2,d=0.45+0.55*Math.pow(0.5+0.5*Math.cos(k*4),1.65),U=1+0.08*Math.sin(k*16+W*6),h=Math.max(0.004,C*d*U);B.push(Math.cos(k)*h,m,Math.sin(k)*h),$.push(x,W)}}let X=49;for(let K=0;K<18;K++)for(let W=0;W<48;W++){let F=K*X+W,C=F+1,m=F+X,Z=m+1;P.push(F,m,C,C,m,Z)}let Y=new Q.BufferGeometry;return Y.setAttribute("position",new Q.Float32BufferAttribute(B,3)),Y.setAttribute("uv",new Q.Float32BufferAttribute($,2)),Y.setIndex(P),Y.computeVertexNormals(),Y}function O(){let j=[],z=[],B=[],$=[],P=0,X=({ringR:K,length:W,halfWidth:F,angle:C,segs:m,seed:Z,isOral:x})=>{let k=Math.cos(C)*K,d=Math.sin(C)*K,U=-Math.sin(C),h=Math.cos(C),n=Math.cos(C),S=Math.sin(C);for(let g=0;g<=m;g++){let _=g/m,H=(x?0.04:-0.18)-_*W,c=x?(0.55+0.45*Math.sin(_*Math.PI*0.92))*(1-_*0.72)*(1+0.34*Math.sin(_*26+Z*6.28)):1-_*0.84,i=F*Math.max(0.08,c),r=x?_*5.2+Z*6.28:_*2.1+Z*6.28,J=Math.cos(r),V=Math.sin(r),N=(U*J+n*V)*i,D=(h*J+S*V)*i;j.push(k-N,H,d-D),j.push(k+N,H,d+D),z.push(0,_,1,_),B.push(Z,x?1:0,C,Z,x?1:0,C)}for(let g=0;g<m;g++){let _=P+g*2,H=_+1,c=_+2,i=_+3;$.push(_,c,H,H,c,i)}P+=(m+1)*2};for(let K=0;K<4;K++)X({ringR:0.15,length:2.55+K%2*0.34,halfWidth:0.175,angle:K/4*Math.PI*2+0.35,segs:34,seed:K/4,isOral:!0});for(let K=0;K<20;K++){let W=K/20;X({ringR:0.72+0.05*Math.sin(K*2.1),length:2.1+0.92*Math.abs(Math.sin(K*1.7+0.4)),halfWidth:0.015,angle:W*Math.PI*2,segs:28,seed:W,isOral:!1})}let Y=new Q.BufferGeometry;return Y.setAttribute("position",new Q.Float32BufferAttribute(j,3)),Y.setAttribute("uv",new Q.Float32BufferAttribute(z,2)),Y.setAttribute("aMeta",new Q.Float32BufferAttribute(B,3)),Y.setIndex($),Y.computeVertexNormals(),Y}function o(j,z,B){j.resetEmitters();let $=B.plumeForce,P=0.55+B.energy*0.45;for(let K=0;K<SQ.length;K++){let W=SQ[K],F=Math.sin(z*(1.8+K*0.25)+W.seed),C=Math.cos(z*(1.1+K*0.18)+W.seed*1.7);j.setEmitter(K,{x:W.domainX+C*0.012,y:0.09,radius:0.044+(K<2?0.01:0),fx:C*0.55*P,fy:(2.35+0.45*F)*$,temp:1.35+B.subBass*0.65,dyeR:1.48*(0.85+B.energy*0.35),dyeG:1.12*(0.8+B.mid*0.32),dyeB:0,dyeA:0.95,active:1})}let X=0.5+Math.sin(z*0.42)*0.32,Y=0.56+Math.cos(z*0.36)*0.14;j.setEmitter(5,{x:X,y:Y,radius:0.085,fx:Math.cos(z*0.55)*1.15*P,fy:0.85*$,temp:0.55,dyeR:0.32,dyeG:0.45,dyeB:0,dyeA:0.35,active:1})}function L(j,z,B={}){let{renderer:$=null,qualityTier:P=0,isSoftwareGl:X=!1}=B||{},Y=[],K=(v)=>{return Y.push(v),v};j.background=new Q.Color(67087),j.fog=null;let W=new nQ($,{profile:"ink",aspect:1.6,qualityTier:P,isSoftwareGl:Boolean(X),baseVelHeight:224,dyeMultiplier:1.75,jacobiIterations:18,wrapS:Q.ClampToEdgeWrapping,wrapT:Q.ClampToEdgeWrapping}),F=K(xQ(256)),C=z?.blueNoise||F,m=SQ.map((v)=>({...v,baseY:zQ(v.x,v.z)-0.35})),Z=m.map((v)=>new Q.Vector4(v.x,v.baseY,v.z,v.height)),x=m.map((v)=>new Q.Vector4(v.baseRadius,v.topRadius,v.seed,v.domainX)),k=dQ(P,X),d=AQ({energy:0,bass:0,mid:0,high:0,simTime:2.5},0,"precision"),U=1600,h=1200,n=K(new Q.BufferGeometry);n.setAttribute("position",new Q.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));let S=[new Q.Vector3(-3.6,1.4,-2.6),new Q.Vector3(0.4,1.8,-2.2),new Q.Vector3(4.1,1.3,-3.1),new Q.Vector3(-7.6,2,-4.6)],g=[new Q.Color(2680063),new Q.Color(13125887),new Q.Color(3841279),new Q.Color(3077304)],_={uNoiseTex:{value:F},uBlueNoiseTex:{value:C},uFluidScalar:{value:W.scalarTexture},uFluidVel:{value:W.velocityTexture},uFluidNormal:{value:W.normalTexture},uFluidEncoded:{value:W.encodedMode?1:0},uFluidEncodeRange:{value:W.encodeRange},uResolution:{value:new Q.Vector2(1600,1200)},uTime:{value:2.5},uSimTime:{value:2.5},uThroatGlow:{value:0.72},uBioPulse:{value:0.55},uEnergy:{value:0},uStageRig:{value:0},uCamPos:{value:new Q.Vector3(0,0.85,10.6)},uCamTarget:{value:new Q.Vector3(0,0,-5.4)},uTanHalfFov:{value:Math.tan(40*Math.PI/360)},uViewProjMatrix:{value:new Q.Matrix4},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uJellyLights:{value:S},uJellyCols:{value:g},uSolidSteps:{value:k.solidSteps},uPlumeSteps:{value:k.plumeSteps},uShadowSteps:{value:k.shadowSteps},uChimneyPos:{value:Z},uChimneyMeta:{value:x}},H=K(new Q.ShaderMaterial({glslVersion:Q.GLSL3,uniforms:_,vertexShader:E,fragmentShader:y,depthTest:!1,depthWrite:!0,toneMapped:!1})),c=new Q.Mesh(n,H);c.frustumCulled=!1,c.renderOrder=0,j.add(c);let i=()=>{_.uFluidScalar.value=W.scalarTexture,_.uFluidVel.value=W.velocityTexture,_.uFluidNormal.value=W.normalTexture,_.uFluidEncoded.value=W.encodedMode?1:0,_.uFluidEncodeRange.value=W.encodeRange};if($){W.setDynamicParams({buoyancy:0.68,vorticityStrength:21,swirlStrength:0.14});let v=X?64:80;W.warmup($,v,(R,l,a,ZQ)=>{let QQ=AQ({bass:0.38,mid:0.34,high:0.25,energy:0.34,simTime:ZQ+1},0,"precision");o(R,ZQ+1,QQ)},0.020833333333333332),i()}let r=K(e()),J=K(KQ()),V=K(O()),N=[{core:1623295,rim:7796479,organ:4385023,accent:10772223},{core:9323775,rim:16742632,organ:16732872,accent:5433599},{core:2527999,rim:8182015,organ:6468863,accent:12744959},{core:1501364,rim:9371616,organ:3735504,accent:4761855}],q=[{cx:-3.55,cz:-1.95,baseY:1.25,radX:1.25,radZ:0.85,speed:0.22,phase:0.35,cycle:28,scale:0.92,pal:0},{cx:-0.25,cz:-1.4,baseY:1.95,radX:1.05,radZ:0.8,speed:0.19,phase:1.65,cycle:30,scale:1.04,pal:1},{cx:4.35,cz:-2.45,baseY:1.35,radX:1.25,radZ:0.9,speed:0.24,phase:2.85,cycle:26,scale:0.88,pal:2},{cx:-0.95,cz:-7.85,baseY:2.75,radX:1.45,radZ:1,speed:0.18,phase:4.1,cycle:29,scale:0.74,pal:3},{cx:-7.95,cz:-3.45,baseY:1.68,radX:1.55,radZ:1.1,speed:0.2,phase:0.95,cycle:27,scale:0.94,pal:3},{cx:8.35,cz:-3.8,baseY:1.65,radX:1.6,radZ:1.05,speed:0.21,phase:3.45,cycle:31,scale:0.9,pal:0},{cx:-11.4,cz:-5.2,baseY:2.15,radX:1.75,radZ:1.2,speed:0.17,phase:5.05,cycle:28,scale:0.86,pal:1},{cx:11.6,cz:-5.1,baseY:2.05,radX:1.75,radZ:1.15,speed:0.18,phase:2.25,cycle:29,scale:0.84,pal:2}].map((v,R)=>{let l=N[v.pal%N.length],a=new Q.Group;j.add(a);let ZQ=K(new Q.ShaderMaterial({transparent:!0,depthTest:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.NormalBlending,uniforms:{uTime:{value:0},uPhase:{value:v.phase},uOpacity:{value:1},uCoreCol:{value:new Q.Color(l.core)},uRimCol:{value:new Q.Color(l.rim)},uAccentCol:{value:new Q.Color(l.accent)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uBioPulse:{value:0.55},uCombSpark:{value:0.25}},vertexShader:`uniform float uTime;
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
}`})),QQ=K(new Q.ShaderMaterial({transparent:!0,depthTest:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uPhase:{value:v.phase},uOpacity:{value:1},uOrganCol:{value:new Q.Color(l.organ)},uAccentCol:{value:new Q.Color(l.accent)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uBioPulse:{value:0.55}},vertexShader:`uniform float uTime;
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
}`})),FQ=K(new Q.ShaderMaterial({transparent:!0,depthTest:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uPhase:{value:v.phase},uOpacity:{value:1},uCoreCol:{value:new Q.Color(l.core)},uRimCol:{value:new Q.Color(l.rim)},uAccentCol:{value:new Q.Color(l.accent)},uTintColor:{value:new Q.Color(16777215)},uTintStrength:{value:0},uBioPulse:{value:0.55},uVelDrift:{value:new Q.Vector3(0,0,0)}},vertexShader:`attribute vec3 aMeta;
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
}`})),$Q=new Q.Mesh(J,QQ);$Q.renderOrder=10;let LQ=new Q.Mesh(V,FQ);LQ.renderOrder=12;let wQ=new Q.Mesh(r,ZQ);return wQ.renderOrder=14,a.add($Q,LQ,wQ),a.scale.setScalar(v.scale),{spec:v,group:a,bellMat:ZQ,organMat:QQ,appendMat:FQ,idx:R,prevPos:new Q.Vector3(v.cx,v.baseY,v.cz),lastAlpha:1,lastClearance:2}}),I=CQ(7419),M=X?320:680,G=K(new Q.BufferGeometry),A=new Float32Array(M*3),T=new Float32Array(M);for(let v=0;v<M;v++)A[v*3]=(I()-0.5)*32,A[v*3+1]=-2.2+I()*9.5,A[v*3+2]=6.5-I()*19,T[v]=I();G.setAttribute("position",new Q.BufferAttribute(A,3)),G.setAttribute("aSeed",new Q.BufferAttribute(T,1));let f=K(new Q.ShaderMaterial({transparent:!0,depthTest:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uBioPulse:{value:0.5},uPixelRatio:{value:1}},vertexShader:`attribute float aSeed;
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
}`})),b=new Q.Points(G,f);b.renderOrder=18,j.add(b);let p=new Q.Vector3,u=new Q.Vector3,JQ=2,YQ=0;return{scaleTier:V0.TIER_2_FLUID,vFovDeg:40,initialTime:2.6,exposure:1.08,chromatic:0.0007,vignette:0.24,grain:0.01,anamorphic:0.09,anamorphicTint:5433599,bloom:{threshold:1.32,strength:0.36,radius:0.34},cameraConfig:{baseDist:11.4,heroHalfWidth:10.2,margin:1.06,minFactor:0.85,maxFactor:1.25},warmup(v,R=80,l=null,a={}){if(!v)return;let ZQ=a.qualityTier??P,QQ=a.isSoftwareGl??Boolean(X);W.syncBudget(v,{aspect:1.6,qualityTier:ZQ,isSoftwareGl:QQ});let FQ=l?.bass??0.42,$Q=l?.mid??0.36,LQ=l?.high??0.28,wQ=l?.rmsLin??0.36,kQ=Math.max(48,Math.min(120,Math.round(Number(R)||80)));W.warmup(v,kQ,(gQ,mQ,fQ,EQ)=>{let Z0=AQ({bass:FQ,mid:$Q,high:LQ,energy:wQ,simTime:EQ+1},0,"precision");o(gQ,EQ+1,Z0)},0.020833333333333332),i()},update({ballistics:v,camera:R,yaw:l=0,pitch:a=0,aspect:ZQ=1.7777777777777777,pixelRatio:QQ=1,dt:FQ=0.016666666666666666,stageRig:$Q=0,ballisticsMode:LQ="precision",pointer:wQ=null,qualityTier:kQ,colorTintHex:gQ,colorTintStrength:mQ,resolutionWidth:fQ,resolutionHeight:EQ}){let Z0=Number.isFinite(kQ)?kQ:P;if(k=dQ(Z0,X),_.uSolidSteps.value=k.solidSteps,_.uPlumeSteps.value=k.plumeSteps,_.uShadowSteps.value=k.shadowSteps,fQ>0&&EQ>0)U=fQ,h=EQ,_.uResolution.value.set(fQ,EQ);let oQ=v.simTime,W0=Math.max(0.004,Math.min(0.05,Number(FQ)||0.016666666666666666)),bQ=AQ(v,$Q,LQ);if(d=bQ,_.uTime.value=v.time,_.uSimTime.value=oQ,_.uThroatGlow.value=bQ.throatGlow,_.uBioPulse.value=bQ.bioPulse,_.uEnergy.value=bQ.energy,_.uStageRig.value=Number($Q)||0,o(W,oQ,bQ),wQ&&wQ.active>0.01)W.setPointerWake({x:wQ.u,y:wQ.v,dx:wQ.du*4.5,dy:wQ.dv*4.5,radius:0.045,active:Math.min(0.55,wQ.active),dyeR:0.35,dyeG:0.45,dyeB:0,dyeA:0.3});W.setDynamicParams({buoyancy:bQ.buoyancy,vorticityStrength:bQ.vorticity,advectScale:0.9+bQ.energy*0.25});let PQ=Boolean(gQ&&mQ>0.001),WQ=PQ?pQ(mQ,0,0.85):0;if(PQ)_.uTintColor.value.set(gQ);else _.uTintColor.value.setHex(16777215);_.uTintStrength.value=WQ;let XQ=DQ(ZQ);if(R&&Math.abs(R.fov-XQ.vFovDeg)>0.04)R.fov=XQ.vFovDeg,R.updateProjectionMatrix();let _Q=Math.sin(v.slowTime*0.11)*1.15+l*3.8,TQ=pQ(XQ.posY+Math.cos(v.slowTime*0.09)*0.16+a*1.65,-0.35,3.2),tQ=XQ.posZ,J0=l*2.1,aQ=XQ.lookY+a*1.15,vQ=XQ.lookZ;if(R)R.position.set(_Q,TQ,tQ),p.set(J0,aQ,vQ),R.lookAt(p),R.updateMatrixWorld(!0),_.uViewProjMatrix.value.multiplyMatrices(R.projectionMatrix,R.matrixWorldInverse);_.uCamPos.value.set(_Q,TQ,tQ),_.uCamTarget.value.set(J0,aQ,vQ),_.uTanHalfFov.value=Math.tan((R?.fov||XQ.vFovDeg)*Math.PI/360);let qQ=999;for(let HQ=0;HQ<q.length;HQ++){let OQ=q[HQ],t=OQ.spec,BQ=oQ*t.speed+t.phase,MQ=Math.sin(oQ*2.15+t.phase*1.9-0.65),VQ=t.cx+Math.sin(BQ)*t.radX+Math.sin(BQ*0.5)*0.35,yQ=t.cz+Math.cos(BQ*0.76)*t.radZ,hQ=t.baseY+Math.sin(BQ*1.18)*0.68+MQ*0.12,w=0.94*t.scale,s=Y0(VQ,hQ,yQ,m,1.85,w);if(OQ.lastClearance=s.clearance,s.clearance<qQ)qQ=s.clearance;u.set((s.x-OQ.prevPos.x)/W0,(s.y-OQ.prevPos.y)/W0,(s.z-OQ.prevPos.z)/W0),OQ.prevPos.set(s.x,s.y,s.z),OQ.group.position.set(s.x,s.y,s.z),OQ.group.rotation.z=pQ(-Math.cos(BQ)*0.22-u.x*0.04,-0.34,0.34),OQ.group.rotation.x=pQ(Math.sin(BQ*0.76)*0.14+u.z*0.04,-0.26,0.26),OQ.group.rotation.y=BQ*0.28+t.phase;let uQ=Math.hypot(s.x-_Q,s.y-TQ,s.z-tQ),iQ=pQ(1-Math.max(0,uQ-15)/14,0.15,1),cQ=sQ(oQ,t.phase,t.cycle,iQ),jQ=Math.abs(cQ-OQ.lastAlpha);if(jQ>YQ&&oQ>0.1)YQ=jQ;if(OQ.lastAlpha=cQ,OQ.bellMat.uniforms.uTime.value=oQ,OQ.bellMat.uniforms.uOpacity.value=cQ,OQ.bellMat.uniforms.uBioPulse.value=bQ.bioPulse,OQ.bellMat.uniforms.uCombSpark.value=bQ.combSpark,OQ.bellMat.uniforms.uTintStrength.value=WQ,PQ)OQ.bellMat.uniforms.uTintColor.value.set(gQ);if(OQ.organMat.uniforms.uTime.value=oQ,OQ.organMat.uniforms.uOpacity.value=cQ,OQ.organMat.uniforms.uBioPulse.value=bQ.bioPulse,OQ.organMat.uniforms.uTintStrength.value=WQ,PQ)OQ.organMat.uniforms.uTintColor.value.set(gQ);if(OQ.appendMat.uniforms.uTime.value=oQ,OQ.appendMat.uniforms.uOpacity.value=cQ,OQ.appendMat.uniforms.uBioPulse.value=bQ.bioPulse,OQ.appendMat.uniforms.uTintStrength.value=WQ,OQ.appendMat.uniforms.uVelDrift.value.set(pQ(u.x,-1.5,1.5),pQ(u.y,-1,1),pQ(u.z,-1.5,1.5)),PQ)OQ.appendMat.uniforms.uTintColor.value.set(gQ);if(HQ<4){S[HQ].set(s.x,s.y,s.z);let RQ=N[t.pal%N.length];if(g[HQ].setHex(RQ.rim),PQ)g[HQ].lerp(_.uTintColor.value,WQ*0.65)}}return JQ=qQ,f.uniforms.uTime.value=oQ,f.uniforms.uBioPulse.value=bQ.bioPulse,f.uniforms.uPixelRatio.value=Math.min(2,QQ||1),{anamorphic:0.08+bQ.bioPulse*0.06}},preRender(v,R,{qualityTier:l=0,isSoftwareGl:a=!1,dt:ZQ=0.016666666666666666,time:QQ=0}={}){if(W.syncBudget(v,{aspect:1.6,qualityTier:l,isSoftwareGl:a}))W.warmup(v,a?56:80,($Q,LQ,wQ,kQ)=>{o($Q,kQ+1,d)},0.020833333333333332);W.step(v,ZQ,QQ),i()},getFluidTelemetry(){return W.getTelemetry()},getSceneMetrics(){let v=W.getTelemetry();return{pipeline:"hybrid-raymarch-cfd-3d-jellyfish",chimneyCount:m.length,jellyCount:q.length,minJellyClearance:Number(JQ.toFixed(3)),zeroRockClipping:JQ>=1.5,maxAlphaStep:Number(YQ.toFixed(5)),cfdGrid:[v.velWidth,v.velHeight],cfdDyeGrid:[v.dyeWidth,v.dyeHeight],jacobiIterations:v.jacobiIterations,cfdStepCount:v.stepCount,solidSteps:k.solidSteps,plumeSteps:k.plumeSteps,resolution:[U,h],chimneysWorld:m.map((R)=>({x:R.x,baseY:Number(R.baseY.toFixed(2)),topY:Number((R.baseY+R.height).toFixed(2)),z:R.z})),jelliesWorld:q.map((R)=>({x:Number(R.group.position.x.toFixed(2)),y:Number(R.group.position.y.toFixed(2)),z:Number(R.group.position.z.toFixed(2)),scale:R.spec.scale,alpha:Number(R.lastAlpha.toFixed(3)),clearance:Number(R.lastClearance.toFixed(3))}))}},dispose(){W.dispose(),Y.forEach((v)=>v.dispose?.())}}}return{HYDROTHERMAL_CHIMNEYS:SQ,getAbyssTerrainHeight:zQ,getSeafloorAndVentHeight:$0,enforceJellyfishClearance:Y0,computeJellyfishLifecycleAlpha:sQ,computeUltrawideAbyssCamera:DQ,computeHydrothermalAudioDrive:AQ,getHydrothermalRaymarchBudget:dQ,buildHydrothermalVentsScene:L}}();if(!IQ["cinema-scenes-rebuilds.js"])IQ["cinema-scenes-rebuilds.js"]=function(){let Q=IQ["cinema-sony-turntable.js"],V0=IQ["cinema-metro-monorail.js"],nQ=IQ["cinema-orbital-observatory.js"],SQ=IQ["cinema-subglacial-cavern.js"],pQ=IQ["cinema-hydrothermal-vents.js"];return Object.assign({},{buildSonyTurntableScene:Q.buildSonyTurntableScene,computeTurntableTonearmAngle:Q.computeTurntableTonearmAngle},{buildMetroMonorailScene:V0.buildMetroMonorailScene,MONORAIL_SPEC:V0.MONORAIL_SPEC,evalViaductCurve:V0.evalViaductCurve,evalTrackPoint:V0.evalTrackPoint,computeMonorailTrainKinematics:V0.computeMonorailTrainKinematics,computeMonorailAudioDrive:V0.computeMonorailAudioDrive,updateMonorailSpectrumBands:V0.updateMonorailSpectrumBands,computeMonorailCameraPose:V0.computeMonorailCameraPose},{buildOrbitalObservatoryScene:nQ.buildOrbitalObservatoryScene,ORBITAL_CUPOLA_SPEC:nQ.ORBITAL_CUPOLA_SPEC,computeOrbitalAudioDrive:nQ.computeOrbitalAudioDrive,computeOrbitalCameraPose:nQ.computeOrbitalCameraPose,updateOrbitalSillHarmonics:nQ.updateOrbitalSillHarmonics},{buildSubglacialCavernScene:SQ.buildSubglacialCavernScene,computeSubglacialCeilingHeight:SQ.computeSubglacialCeilingHeight,getSubglacialTunnelCenterX:SQ.getSubglacialTunnelCenterX,updateSubglacialSpectrumBands:SQ.updateSubglacialSpectrumBands,computeSubglacialCamera:SQ.computeSubglacialCamera,getSubglacialRaymarchBudget:SQ.getSubglacialRaymarchBudget},{buildHydrothermalVentsScene:pQ.buildHydrothermalVentsScene,getAbyssTerrainHeight:pQ.getAbyssTerrainHeight,getSeafloorAndVentHeight:pQ.getSeafloorAndVentHeight,enforceJellyfishClearance:pQ.enforceJellyfishClearance,computeUltrawideAbyssCamera:pQ.computeUltrawideAbyssCamera},{})}();if(!IQ["cinema-scenes-batch3.js"])IQ["cinema-scenes-batch3.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{createDeepStarfield:nQ}=IQ["cinema-particles.js"],{createAtmosphereSky:SQ}=IQ["atmosphere-sky.js"],{createPlanarReflection:pQ,createWetSurfaceMaterial:CQ,REFLECTION_EXCLUDE_LAYER:zQ}=IQ["planar-reflection.js"],{createVolumetricStrataLayer:$0}=IQ["volumetric-strata.js"],{NavierStokesSolver:Y0}=IQ["fluid-solver.js"],{CinemaCameraRig:sQ}=IQ["cinema-camera.js"],{CrtBeamEngine:DQ,TRACE_MODES:AQ}=IQ["crt-beam-engine.js"];function dQ(X){let Y=X>>>0;return function K(){Y|=0,Y=Y+1831565813|0;let W=Math.imul(Y^Y>>>15,1|Y);return W=W+Math.imul(W^W>>>7,61|W)^W,((W^W>>>14)>>>0)/4294967296}}function xQ(X,Y){let K=2.35+Math.sin(Y*0.14)*0.25,W=Math.max(0,Math.abs(X)-K),F=Math.min(3.6,Math.pow(W*0.22,1.45)*2.8),C=(Math.sin(X*0.34+Y*0.22)*0.32+Math.cos(X*0.52-Y*0.41)*0.18)*Math.min(1,W*0.35);return F+C}function E(X,Y,K=0.42,W=0){let F=Math.max(0,Math.min(1.5,Number(X)||0)),C=F*F,m=Math.sin(Y*0.85+W)+0.36*Math.sin(Y*1.92+W*1.7),Z=Math.cos(Y*0.63+W*1.3)*0.45;return{dx:C*K*m||0,dz:C*K*Z||0}}function y(X,Y,K,W=0.085){let F=Math.sin(Y*0.62+K*1.15+X*0.18),C=Math.cos(X*0.85-K*0.92+Y*0.34)*0.55,m=Math.sin((X+Y)*1.35+K*1.65)*0.22,Z=(F+C+m)*W,x=Math.cos(Y*0.62+K*1.15+X*0.18)*0.62*W*0.45,k=-Math.sin(X*0.85-K*0.92+Y*0.34)*0.85*W*0.55;return{y:Z,pitch:x,roll:k}}function e(X,Y=1.25){let K=Math.max(0.08,Math.abs(Number(X)||0)),W=Math.max(0.1,Number(Y)||1.25),F=K/W;return 1/(F*(1+F)*(1+F))}function KQ(X,Y,K=0,{sep:W=2.85,omega:F=0.85,wellDepth:C=2.95,wellRadius:m=1.35,strainAmp:Z=0.62,kWave:x=0.92}={}){let k=K*F,d=Math.cos(k)*W,U=Math.sin(k)*W,h=-d,n=-U,S=Math.hypot(X-d,Y-U),g=Math.hypot(X-h,Y-n),_=-C/Math.sqrt(S*S+m*m),H=-C/Math.sqrt(g*g+m*m),c=Math.hypot(X,Y),i=Math.atan2(Y,X),r=Math.min(1,Math.max(0,(c-W*0.55)/(W*1.15))),J=1/Math.sqrt(c+1.85),V=Z*r*J*Math.cos(2*i-x*c+2*k);return{y:_+H+V,strain:V,well:_+H,bh1:[d,U],bh2:[h,n]}}function O(X,{radius:Y=2.2,charge:K=1,phi0:W=0,vz:F=3.2}={}){let C=K>=0?1:-1,m=Math.max(0.2,Number(Y)||2.2),Z=Number(X)||0;return{x:m*(Math.cos(C*Z+W)-Math.cos(W)),y:m*(Math.sin(C*Z+W)-Math.sin(W)),z:F*Z}}function o(X=1.7777777777777777,{heroHalfWidth:Y=6.5,heroHalfHeight:K=3.8,vFovDeg:W=46,minDist:F=8,maxDist:C=36}={}){let m=Math.max(0.85,Math.min(4.2,Number(X)||1.7777777777777777)),Z=W*0.5*Math.PI/180,x=Math.tan(Z),k=x*m,d=K/x,U=Y/k,h=Math.max(F,Math.min(C,Math.max(d,U))),n=Math.max(0,Math.min(1,(m-1.33)/2.2));return{distance:h,aspect:m,wideFactor:n,visibleHalfWidth:h*k,visibleHalfHeight:h*x}}function L(X){let K=new Uint8Array(65536);for(let F=0;F<128;F++){let m=14-F/127*52;for(let Z=0;Z<128;Z++){let k=(Z/127-0.5)*24,d=0;if(Math.abs(k)>7.6)d=Math.max(d,Math.min(1,(Math.abs(k)-7.6)*0.85));if(Math.abs(m+15.5)<2.2&&Math.abs(k)>5.5)d=1;let h=(k-2.15)/1.05,n=(m-0.85)/3.4;if(h*h+n*n<1)d=Math.max(d,0.92);for(let _=0;_<X.length;_++){let H=X[_],c=Math.hypot(k-H.x,m-H.z);if(c<0.72)d=Math.max(d,1-c/0.72)}let S=(F*128+Z)*4,g=Math.round(Math.min(1,d)*255);K[S]=g,K[S+1]=g,K[S+2]=g,K[S+3]=255}}let W=new Q.DataTexture(K,128,128,Q.RGBAFormat);return W.minFilter=Q.LinearFilter,W.magFilter=Q.LinearFilter,W.wrapS=Q.ClampToEdgeWrapping,W.wrapT=Q.ClampToEdgeWrapping,W.needsUpdate=!0,W}function j(X,Y,K={}){let W=[],F=(NQ)=>{if(NQ)W.push(NQ);return NQ},C=dQ(410927),m=K.hdrFloatSupported!==!1;if(X.background=new Q.Color(397336),X.fog=new Q.FogExp2(728104,0.02),Y.envRT?.texture)X.environment=Y.envRT.texture;let Z=new Q.Vector3(-0.14,0.27,-0.95).normalize(),x=F(SQ({radius:260,sunDir:[Z.x,Z.y,Z.z],sunIntensity:0.85,sunDiscSize:0.036,turbidity:3,mieG:0.78,horizonHaze:0.68,horizonColor:1587272,zenithTint:331290,alpenglowColor:3040370,alpenglowStrength:0.36,starIntensity:0.45,nightFloor:0.52}));X.add(x.mesh);let k=new Q.HemisphereLight(6002352,924706,1.15);X.add(k);let d=new Q.DirectionalLight(10278130,1.75);d.position.set(-10,22,-26),X.add(d);let U=new Q.Vector3(-2.75,1.85,2.35),h=new Q.PointLight(16751675,16,20,1.6);h.position.copy(U),X.add(h);let n=new Q.PointLight(16749108,24,30,1.45);n.position.set(0,4.4,-10.8),X.add(n);let S=new Q.PointLight(4626612,22,34,1.4);S.position.set(0,3.8,-20.5),X.add(S);let g=new Q.PointLight(16753736,10.5,18,1.65);g.position.set(3.35,2,-3.55),X.add(g);let _=F(pQ({yLevel:0.02,hdrFloatSupported:m,clipBias:0.008})),H=CQ({reflectionTexture:_.texture,textureMatrix:_.textureMatrix,normalMap:Y.basalt.normalMap,roughnessMap:Y.basalt.roughnessMap,mode:"rain-asphalt",rippleIntensity:1,reflectStrength:0.9,roughnessScale:0.22,distortion:0.026,baseColor:new Q.Color(792092),fogColor:new Q.Color(728104),fogDensity:0.02,accentLightPos:U.clone(),accentLightColor:new Q.Color(16751675),secondLightColor:new Q.Color(5416644)});F(H.material);let c=F(new Q.PlaneGeometry(52,68,1,1));c.rotateX(-Math.PI*0.5);let i=new Q.Mesh(c,H.material);i.position.set(0,0.02,-16),X.add(i);let r=F(new Q.BoxGeometry(1,0.07,1)),J=F(new Q.MeshStandardMaterial({color:2766396,map:Y.basalt.map,normalMap:Y.basalt.normalMap,normalScale:new Q.Vector2(0.45,0.45),roughness:0.24,metalness:0.08})),V=34,N=new Q.InstancedMesh(r,J,V),D=new Q.Matrix4,q=new Q.Quaternion,I=new Q.Vector3,M=new Q.Vector3,G=new Q.Euler;for(let NQ=0;NQ<V;NQ++){let rQ=7.5-NQ*1.15,D0=Math.sin(rQ*0.22)*0.48+(NQ%2===0?-0.52:0.52);G.set(0,(C()-0.5)*0.14,0),q.setFromEuler(G),M.set(1.25+C()*0.45,1,0.78+C()*0.26),I.set(D0,0.015,rQ),D.compose(I,q,M),N.setMatrixAt(NQ,D)}N.instanceMatrix.needsUpdate=!0,X.add(N);let A=F(new Q.PlaneGeometry(68,66,72,64));A.rotateX(-Math.PI*0.5);let T=A.attributes.position;for(let NQ=0;NQ<T.count;NQ++){let rQ=T.getX(NQ),D0=T.getZ(NQ)-15,X0=xQ(rQ,D0),U0=Math.abs(rQ)<2.25?-0.18:X0-0.06;T.setXYZ(NQ,rQ,U0,D0)}A.computeVertexNormals();let f=F(new Q.MeshStandardMaterial({color:1718313,map:Y.alpineLimestone.map,normalMap:Y.alpineLimestone.normalMap,normalScale:new Q.Vector2(0.7,0.7),roughness:0.74,metalness:0.04})),b=new Q.Mesh(A,f);X.add(b);let p=F(new Q.MeshStandardMaterial({color:5397858,map:Y.basalt.map,normalMap:Y.basalt.normalMap,normalScale:new Q.Vector2(0.55,0.55),roughness:0.58,metalness:0.08})),u=F(new Q.MeshBasicMaterial({color:new Q.Color(1.95,1.12,0.36)}));function JQ(NQ,rQ,D0=1){let X0=new Q.Group,U0=Math.max(0.02,xQ(NQ,rQ)-0.05);X0.position.set(NQ,U0,rQ),X0.scale.setScalar(D0);let P0=new Q.Mesh(F(new Q.CylinderGeometry(0.56,0.68,0.28,6)),p);P0.position.y=0.14,X0.add(P0);let A0=new Q.Mesh(F(new Q.CylinderGeometry(0.21,0.27,1.15,10)),p);A0.position.y=0.85,X0.add(A0);let v0=new Q.Mesh(F(new Q.CylinderGeometry(0.52,0.3,0.24,6)),p);v0.position.y=1.52,X0.add(v0);let L0=new Q.Mesh(F(new Q.CylinderGeometry(0.26,0.26,0.48,6)),u);L0.position.y=1.88,X0.add(L0);let B0=F(new Q.BoxGeometry(0.065,0.52,0.065)),GQ=new Q.InstancedMesh(B0,p,6);for(let S0=0;S0<6;S0++){let y0=S0/6*Math.PI*2;I.set(Math.cos(y0)*0.34,1.88,Math.sin(y0)*0.34),q.identity(),M.set(1,1,1),D.compose(I,q,M),GQ.setMatrixAt(S0,D)}GQ.instanceMatrix.needsUpdate=!0,X0.add(GQ);let q0=new Q.Mesh(F(new Q.ConeGeometry(0.84,0.42,6)),p);q0.position.y=2.34,X0.add(q0);let x0=new Q.Mesh(F(new Q.CylinderGeometry(0.76,0.88,0.08,6)),p);x0.position.y=2.15,X0.add(x0);let I0=new Q.Mesh(F(new Q.SphereGeometry(0.14,12,10)),p);return I0.scale.set(1,1.38,1),I0.position.y=2.62,X0.add(I0),X.add(X0),{group:X0,core:L0}}JQ(-2.75,2.35,1.05),JQ(3.35,-3.55,0.92);let YQ=F(new Q.MeshStandardMaterial({color:12724252,normalMap:Y.basalt.normalMap,normalScale:new Q.Vector2(0.14,0.14),roughness:0.26,metalness:0.12,emissive:new Q.Color(3540997),emissiveIntensity:0.55})),v=F(new Q.MeshStandardMaterial({color:1382430,roughness:0.22,metalness:0.38})),R=F(new Q.MeshStandardMaterial({color:15119444,roughness:0.24,metalness:0.88})),l=new Q.Group;l.position.set(0,0.02,-11.4);let a=F(new Q.CylinderGeometry(0.42,0.5,0.85,16)),ZQ=new Q.Mesh(a,v);ZQ.position.set(-2.55,0.42,0);let QQ=new Q.Mesh(a,v);QQ.position.set(2.55,0.42,0),l.add(ZQ,QQ);let FQ=F(new Q.CylinderGeometry(0.3,0.36,6.2,18)),$Q=new Q.Mesh(FQ,YQ);$Q.position.set(-2.45,3.45,0),$Q.rotation.z=-0.028;let LQ=new Q.Mesh(FQ,YQ);LQ.position.set(2.45,3.45,0),LQ.rotation.z=0.028,l.add($Q,LQ);let wQ=new Q.Mesh(F(new Q.BoxGeometry(7.2,0.34,0.36)),YQ);wQ.position.set(0,5.15,0),l.add(wQ);let kQ=new Q.Mesh(F(new Q.BoxGeometry(7.9,0.42,0.52)),YQ);kQ.position.set(0,6.38,0),l.add(kQ);let gQ=F(new Q.BoxGeometry(8.8,0.3,0.72,24,1,1)),mQ=gQ.attributes.position;for(let NQ=0;NQ<mQ.count;NQ++){let rQ=mQ.getX(NQ),D0=mQ.getY(NQ),X0=Math.pow(Math.abs(rQ)/4.4,2.3)*0.62;mQ.setY(NQ,D0+X0)}gQ.computeVertexNormals();let fQ=new Q.Mesh(gQ,v);fQ.position.set(0,6.72,0),l.add(fQ);let EQ=new Q.Mesh(F(new Q.BoxGeometry(0.76,1.05,0.16)),v);EQ.position.set(0,5.76,0.06);let Z0=new Q.Mesh(F(new Q.BoxGeometry(0.62,0.88,0.19)),R);Z0.position.set(0,5.76,0.06),l.add(EQ,Z0);let oQ=F(new Q.SphereGeometry(0.28,14,12));oQ.scale(1,1.38,1);let W0=new Q.Mesh(oQ,u);W0.position.set(-1.55,4.52,0);let bQ=new Q.Mesh(oQ,u);bQ.position.set(1.55,4.52,0),l.add(W0,bQ),X.add(l);let PQ=new Q.Group;PQ.position.set(0,0.25,-24.5);let WQ=new Q.Mesh(F(new Q.BoxGeometry(4.2,2.2,3.2)),v);WQ.position.y=1.1;let XQ=new Q.Mesh(F(new Q.PlaneGeometry(1.6,1.1)),u);XQ.position.set(0,1.35,1.62);let _Q=new Q.Mesh(F(new Q.ConeGeometry(3.8,1.55,4)),v);_Q.rotation.y=Math.PI*0.25,_Q.position.y=2.95,PQ.add(WQ,XQ,_Q),X.add(PQ);let TQ=F(new Q.CylinderGeometry(0.055,0.06,1,8)),tQ=F(new Q.MeshStandardMaterial({color:4543540,roughness:0.42,metalness:0.06})),J0=[];for(let NQ of[-1,1])for(let rQ=6.5;rQ>=-18.5;rQ-=2.5){let D0=NQ*(2.65+Math.sin(rQ*0.14)*0.25),X0=xQ(D0,rQ);if(J0.push({pos:[D0,X0+0.65,rQ],rot:[0,0,0],scale:[1.3,1.35,1.3]}),rQ>-18.5){let U0=rQ-2.5,P0=NQ*(2.65+Math.sin(U0*0.14)*0.25),A0=(D0+P0)*0.5,v0=(rQ+U0)*0.5,L0=Math.atan2(P0-D0,U0-rQ);J0.push({pos:[A0,X0+1.05,v0],rot:[Math.PI*0.5,L0,0],scale:[0.95,2.58,0.95]}),J0.push({pos:[A0,X0+0.48,v0],rot:[Math.PI*0.5,L0,0],scale:[0.95,2.58,0.95]})}}let aQ=new Q.InstancedMesh(TQ,tQ,J0.length);J0.forEach((NQ,rQ)=>{G.set(NQ.rot[0],NQ.rot[1],NQ.rot[2]),q.setFromEuler(G),I.set(NQ.pos[0],NQ.pos[1],NQ.pos[2]),M.set(NQ.scale[0],NQ.scale[1],NQ.scale[2]),D.compose(I,q,M),aQ.setMatrixAt(rQ,D)}),aQ.instanceMatrix.needsUpdate=!0,X.add(aQ);let vQ=220,qQ=F(new Q.CylinderGeometry(0.11,0.165,1,10,14,!1));qQ.translate(0,0.5,0);let HQ=new Float32Array(vQ*4),OQ=[];for(let NQ=0;NQ<vQ;NQ++){let rQ=NQ%2===0?-1:1,X0=7.2-Math.pow(C(),0.78)*44,U0=3.05+Math.pow(C(),1.25)*24,P0=rQ*U0+(C()-0.5)*0.9;if(Math.hypot(P0-U.x,X0-U.z)<1.45)P0-=1.5;let A0=xQ(P0,X0)-0.12,v0=11.5+C()*11.5,L0=0.72+C()*0.68,B0=-rQ*(0.28+C()*0.65),GQ=(C()-0.5)*0.45,q0=C()*Math.PI*2;HQ[NQ*4]=v0,HQ[NQ*4+1]=B0,HQ[NQ*4+2]=GQ,HQ[NQ*4+3]=q0,OQ.push({x:P0,y:A0,z:X0,height:v0,rScale:L0,leanX:B0,leanZ:GQ,phase:q0})}qQ.setAttribute("aCulmMeta",new Q.InstancedBufferAttribute(HQ,4));let t=F(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uWindAmp:{value:0.42},uLanternPos:{value:U.clone()},uLanternIntensity:{value:1},uToriiPos:{value:new Q.Vector3(0,4.1,-11.2)},uMoonDir:{value:Z.clone()},uFogColor:{value:new Q.Color(728104)},uFogDensity:{value:0.02},uCentroid:{value:0.45}},vertexShader:`attribute vec4 aCulmMeta;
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
}`})),BQ=new Q.InstancedMesh(qQ,t,vQ);BQ.frustumCulled=!1;for(let NQ=0;NQ<vQ;NQ++){let rQ=OQ[NQ];I.set(rQ.x,rQ.y,rQ.z),q.identity(),M.set(rQ.rScale,rQ.height,rQ.rScale),D.compose(I,q,M),BQ.setMatrixAt(NQ,D)}BQ.instanceMatrix.needsUpdate=!0,X.add(BQ);let MQ=640,VQ=F(new Q.PlaneGeometry(1.15,0.34,3,1)),yQ=VQ.attributes.position;for(let NQ=0;NQ<yQ.count;NQ++){let rQ=yQ.getX(NQ),D0=yQ.getY(NQ),X0=1-Math.pow(Math.abs(rQ)/0.58,1.8);yQ.setY(NQ,D0*Math.max(0.08,X0)),yQ.setZ(NQ,-rQ*rQ*0.28)}VQ.computeVertexNormals();let hQ=F(new Q.MeshStandardMaterial({color:1919544,roughness:0.36,metalness:0.05,side:Q.DoubleSide})),w=new Q.InstancedMesh(VQ,hQ,MQ);for(let NQ=0;NQ<MQ;NQ++){let rQ=OQ[NQ%OQ.length],D0=0.42+C()*0.52,X0=rQ.y+rQ.height*D0,U0=rQ.x+rQ.leanX*D0*D0*1.6+(C()-0.5)*1.1,P0=rQ.z+rQ.leanZ*D0*D0*1.4+(C()-0.5)*1.1;G.set((C()-0.5)*0.7,C()*Math.PI*2,-0.35+(C()-0.5)*0.6),q.setFromEuler(G),M.set(0.8+C()*1.1,0.8+C()*0.9,1),I.set(U0,X0,P0),D.compose(I,q,M),w.setMatrixAt(NQ,D)}w.instanceMatrix.needsUpdate=!0,X.add(w);let s=F($0({type:"street-fog",noise3D:Y.noise3D,blueNoise:Y.blueNoise,center:[0,2.3,-12],size:[46,5.4,34],density:0.32,steps:22,sunDir:[Z.x,Z.y,Z.z],primaryColor:2052708,secondaryColor:16751675,accentColor:7321807,opacity:0.42,additive:!1}));X.add(s.mesh);let uQ=1800,iQ=F(new Q.PlaneGeometry(0.022,0.78)),cQ=new Float32Array(uQ*4);for(let NQ=0;NQ<uQ;NQ++)cQ[NQ*4]=(C()-0.5)*34,cQ[NQ*4+1]=C()*16,cQ[NQ*4+2]=7.5-C()*34,cQ[NQ*4+3]=0.72+C()*0.65;iQ.setAttribute("aRainSeed",new Q.InstancedBufferAttribute(cQ,4));let jQ=F(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uFlux:{value:0},uLanternPos:{value:U.clone()},uToriiPos:{value:new Q.Vector3(0,4.1,-11.2)}},vertexShader:`attribute vec4 aRainSeed;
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
}`})),RQ=new Q.InstancedMesh(iQ,jQ,uQ);RQ.layers.set(zQ),RQ.frustumCulled=!1;for(let NQ=0;NQ<uQ;NQ++)D.identity(),RQ.setMatrixAt(NQ,D);RQ.instanceMatrix.needsUpdate=!0,X.add(RQ);let Q0=110,lQ=F(new Q.PlaneGeometry(1,1));lQ.rotateX(-Math.PI*0.5);let eQ=new Float32Array(Q0*4);for(let NQ=0;NQ<Q0;NQ++)eQ[NQ*4]=(C()-0.5)*10.5,eQ[NQ*4+1]=7-C()*26,eQ[NQ*4+2]=C(),eQ[NQ*4+3]=0.55+C()*0.75;lQ.setAttribute("aRingSeed",new Q.InstancedBufferAttribute(eQ,4));let C0=F(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uLanternPos:{value:U.clone()}},vertexShader:`attribute vec4 aRingSeed;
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
}`})),F0=new Q.InstancedMesh(lQ,C0,Q0);F0.layers.set(zQ),F0.frustumCulled=!1;for(let NQ=0;NQ<Q0;NQ++)D.identity(),F0.setMatrixAt(NQ,D);F0.instanceMatrix.needsUpdate=!0,X.add(F0);let N0=new Q.Vector3(0,2.55,-11.4),w0=new Q.Vector2(0.5,0.72);return{id:"kyoto-bamboo-rain",scaleTier:V0.TIER_2_MEDIUM,cameraConfig:{fov:46,near:0.15,far:380,minDist:8.4,maxDist:16,baseDist:10.6},bloomConfig:{strength:0.52,radius:0.42,threshold:0.96},getSceneMetrics:()=>({heroType:"kyoto-bamboo-shrine",bambooCulms:vQ,rainStreaks:uQ,usesPlanarReflection:!0,usesVolumetricStrata:!0,usesAtmosphereSky:!0}),preRender(NQ,rQ,{qualityTier:D0,isSoftwareGl:X0}){_.render(NQ,X,rQ,i,{qualityTier:D0,isSoftwareGl:X0})},update({ballistics:NQ,camera:rQ,yaw:D0,pitch:X0,aspect:U0,stageRig:P0=0}){let A0=o(U0,{heroHalfWidth:5.8,heroHalfHeight:3.4,vFovDeg:46,minDist:8.6,maxDist:12.2}),v0=NQ.subEnergy??0,L0=NQ.spectralFlux??0,B0=NQ.energy??0,GQ=NQ.spectralCentroid??0.45,q0=P0===2?1.45:P0===3?0.78:P0===1?1.25:1,x0=P0===3?1.35:P0===1?0.75:1,I0=1+Math.sin(NQ.time*4.3)*0.08+Math.sin(NQ.time*9.7)*0.04,S0=(1+v0*1.15+L0*0.65)*I0*q0;h.intensity=15.5*S0,n.intensity=(22+v0*16+L0*8)*q0,S.intensity=(20+B0*12)*x0,g.intensity=10*S0,d.intensity=(1.65+B0*0.55)*x0,u.color.setRGB((1.85+v0*0.95+L0*0.45)*I0,(1.04+v0*0.52+L0*0.28)*I0,(0.34+v0*0.2)*I0);let y0=Math.sin(NQ.time*1.15)*(0.06+B0*0.08);W0.rotation.z=y0,bQ.rotation.z=-y0*0.85,H.uniforms.uTime.value=NQ.time,H.uniforms.uRippleIntensity.value=0.82+v0*0.85+L0*0.55,H.uniforms.uAudioEnergy.value=0.45+v0*0.85+L0*0.45,H.uniforms.uReflectStrength.value=0.88+(1-B0*0.15)*0.1,t.uniforms.uTime.value=NQ.simTime,t.uniforms.uWindAmp.value=0.32+B0*0.42+L0*0.25,t.uniforms.uLanternIntensity.value=S0,t.uniforms.uCentroid.value=GQ,s.uniforms.uTime.value=NQ.simTime,s.uniforms.uAudioEnergy.value=0.38+B0*0.85,s.uniforms.uHighShimmer.value=L0,s.uniforms.uOpacity.value=0.36+(1-L0*0.18)*0.12+v0*0.12,s.uniforms.uPrimaryColor.value.setRGB(0.1+GQ*0.1,0.28+GQ*0.16,0.38+GQ*0.18),jQ.uniforms.uTime.value=NQ.simTime,jQ.uniforms.uFlux.value=L0,C0.uniforms.uTime.value=NQ.simTime,C0.uniforms.uEnergy.value=0.35+v0*0.85+L0*0.55;let f0=Math.sin(NQ.slowTime*0.18)*0.08+D0*0.34,H0=Math.cos(NQ.slowTime*0.15)*0.03+X0*0.2,n0=Math.max(8.8,1.8+A0.distance*0.76);rQ.position.set(Math.sin(f0)*2+NQ.tremorX*0.35,2.15+H0*1.4+Math.sin(NQ.slowTime*0.35)*0.08+NQ.tremorY*0.25,n0),N0.set(Math.sin(f0)*0.55,2.75+H0*0.9,-11.4),rQ.lookAt(N0),rQ.updateMatrixWorld(),x.projectGodRayOrigin(rQ,w0);let t0=Number.isFinite(w0.visibility)?w0.visibility:1;return{godRayX:Number.isFinite(w0.x)?w0.x:0.46,godRayY:Number.isFinite(w0.y)?w0.y:0.66,godRayStrength:(0.2+L0*0.22+B0*0.1)*x0*t0,godRayColor:9228789,godRayDecay:0.955,heatShimmer:0}},dispose(){W.forEach((NQ)=>NQ.dispose?.())}}}function z(X,Y,K={}){let W=[],F=(GQ)=>{if(GQ)W.push(GQ);return GQ},C=dQ(904218),m=K.hdrFloatSupported!==!1;if(X.background=new Q.Color(264726),X.fog=new Q.FogExp2(463654,0.0145),Y.envRT?.texture)X.environment=Y.envRT.texture;let Z=new Q.Vector3(0.08,0.34,-0.94).normalize(),x=F(SQ({radius:320,sunDir:[Z.x,Z.y,Z.z],sunIntensity:0.82,sunDiscSize:0.028,turbidity:2.2,mieG:0.76,horizonHaze:0.56,horizonColor:1453652,zenithTint:198678,alpenglowColor:2902904,alpenglowStrength:0.28,starIntensity:0.9,nightFloor:0.44}));X.add(x.mesh);let k=F(nQ({count:2200,radius:240,galaxyTilt:0.35}));X.add(k.mesh);let d=new Q.HemisphereLight(5997242,857380,1.05);X.add(d);let U=new Q.DirectionalLight(10208501,1.48);U.position.set(8,26,-30),X.add(U);let h=new Q.PointLight(16755268,18,18,1.5);h.position.set(1.65,1.85,3),X.add(h);let n=new Q.PointLight(16757842,34,28,1.35);n.position.set(0,3.8,-11.5),X.add(n);let S=new Q.PointLight(16757842,22,26,1.45);S.position.set(0,5.9,-15.2),X.add(S);let g=new Q.PointLight(16752696,18,24,1.55);g.position.set(-7.2,4.2,-2.5),X.add(g);let _=new Q.PointLight(16752696,18,24,1.55);_.position.set(7.2,4.2,-5.5),X.add(_);let H=[{x:-6.4,z:5.5,h:3.1},{x:-6.1,z:2.2,h:2.85},{x:-6.5,z:-4.2,h:3},{x:-6.3,z:-9.8,h:2.9},{x:6.3,z:5.2,h:3.15},{x:5.9,z:2.4,h:2.85},{x:6.4,z:-3.2,h:3},{x:6.2,z:-8.6,h:2.9},{x:4.35,z:2.6,h:2.75}],c=F(L(H)),i=K.renderer?F(new Y0(K.renderer,{profile:"ocean",aspect:0.72,qualityTier:K.qualityTier||"high",isSoftwareGl:Boolean(K.isSoftwareGl),obstacleTex:c,baseVelHeight:160,dyeMultiplier:2,jacobiIterations:18})):null,r=F(pQ({yLevel:0,hdrFloatSupported:m,clipBias:0.008})),J=F(new Q.PlaneGeometry(34,72,112,112));J.rotateX(-Math.PI*0.5);let V=F(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uFluidNormalTex:{value:i?i.normalTexture:Y.basalt.normalMap},uFluidScalarTex:{value:i?i.scalarTexture:Y.noiseLut},uHasFluid:{value:i?1:0},uReflectionTex:{value:r.texture},uTextureMatrix:{value:r.textureMatrix},uSwell:{value:0.14},uTungstenGain:{value:1},uCentroid:{value:0.45},uFogColor:{value:new Q.Color(463654)},uFogDensity:{value:0.0145},uMoonDir:{value:Z.clone()}},vertexShader:`uniform float uTime;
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
}`})),N=new Q.Mesh(J,V);X.add(N);let D=F(new Q.MeshStandardMaterial({color:8815226,map:Y.alpineLimestone.map,normalMap:Y.alpineLimestone.normalMap,normalScale:new Q.Vector2(0.55,0.55),roughness:0.58,metalness:0.06})),q=F(new Q.BoxGeometry(10,1.45,72)),I=new Q.Mesh(q,D);I.position.set(-12.6,0.45,-16);let M=new Q.Mesh(q,D);M.position.set(12.6,0.45,-16),X.add(I,M);let G=new Q.Group;G.position.set(2.05,0.05,0.95),G.rotation.y=-0.36;let A=F(new Q.MeshStandardMaterial({color:1053466,roughness:0.15,metalness:0.55,envMapIntensity:1.5})),T=F(new Q.MeshStandardMaterial({color:8131100,roughness:0.68,metalness:0.05})),f=F(new Q.MeshStandardMaterial({color:14461006,roughness:0.22,metalness:0.92})),b=F(new Q.MeshStandardMaterial({color:14870772,roughness:0.16,metalness:0.96,envMapIntensity:1.6})),p=F(new Q.MeshBasicMaterial({color:new Q.Color(2.4,1.48,0.52)})),u=F(new Q.BoxGeometry(1.18,0.54,6.2,8,4,24)),JQ=u.attributes.position;for(let GQ=0;GQ<JQ.count;GQ++){let q0=JQ.getX(GQ),x0=JQ.getY(GQ),I0=JQ.getZ(GQ),S0=I0/3.1,y0=Math.max(0.08,1-Math.pow(Math.abs(S0),1.65)*0.92),f0=Math.pow(Math.abs(S0),2.15)*0.68,H0=x0<0?0.56:1;JQ.setXYZ(GQ,q0*y0*H0,x0+f0+0.18,I0)}u.computeVertexNormals();let YQ=new Q.Mesh(u,A);G.add(YQ);let v=new Q.Mesh(F(new Q.BoxGeometry(0.84,0.12,3.5)),A);v.position.set(0,0.24,0);let R=new Q.Mesh(F(new Q.BoxGeometry(0.76,0.34,0.92)),T);R.position.set(0,0.42,-0.15);let l=new Q.Mesh(F(new Q.BoxGeometry(0.78,0.56,0.18)),T);l.position.set(0,0.68,-0.56),l.rotation.x=-0.16,G.add(v,R,l);let a=new Q.Group;a.position.set(0,1.08,3.02);let ZQ=new Q.Mesh(F(new Q.BoxGeometry(0.055,0.92,0.25)),b);ZQ.rotation.x=0.22,a.add(ZQ);let QQ=new Q.Mesh(F(new Q.CylinderGeometry(0.24,0.24,0.05,16,1,!1,0,Math.PI*1.15)),b);QQ.rotation.z=Math.PI*0.5,QQ.position.set(0,0.46,0.09),a.add(QQ);let FQ=F(new Q.BoxGeometry(0.045,0.048,0.24)),$Q=new Q.InstancedMesh(FQ,b,6),LQ=new Q.Matrix4;for(let GQ=0;GQ<6;GQ++)LQ.makeTranslation(0,0.22-GQ*0.095,-0.15),$Q.setMatrixAt(GQ,LQ);$Q.instanceMatrix.needsUpdate=!0,a.add($Q),G.add(a);let wQ=new Q.Mesh(F(new Q.TorusGeometry(0.18,0.028,8,14,Math.PI*1.3)),f);wQ.position.set(-0.56,0.56,0.1),wQ.rotation.y=Math.PI*0.5;let kQ=wQ.clone();kQ.position.x=0.56;let gQ=new Q.Mesh(F(new Q.CylinderGeometry(0.026,0.032,3.6,8)),F(new Q.MeshStandardMaterial({color:7030056,roughness:0.52})));gQ.rotation.x=Math.PI*0.5+0.08,gQ.rotation.z=0.08,gQ.position.set(0.48,0.54,-0.65),G.add(wQ,kQ,gQ);let mQ=new Q.Mesh(F(new Q.CylinderGeometry(0.028,0.035,0.65,8)),f);mQ.position.set(0,0.92,2.15);let fQ=new Q.Mesh(F(new Q.CylinderGeometry(0.12,0.09,0.28,6)),p);fQ.position.set(0,1.34,2.15);let EQ=new Q.Mesh(F(new Q.ConeGeometry(0.16,0.12,6)),f);EQ.position.set(0,1.52,2.15),G.add(mQ,fQ,EQ),X.add(G);let Z0=F(new Q.CylinderGeometry(0.13,0.15,1,12,4));Z0.translate(0,0.5,0);let oQ=F(new Q.ShaderMaterial({uniforms:{uMoonDir:{value:Z.clone()},uFogColor:{value:new Q.Color(463654)},uFogDensity:{value:0.0145}},vertexShader:`varying vec2 vUv;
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
}`})),W0=new Q.InstancedMesh(Z0,oQ,H.length),bQ=new Q.Matrix4,PQ=new Q.Quaternion,WQ=new Q.Vector3,XQ=new Q.Vector3,_Q=new Q.Euler;H.forEach((GQ,q0)=>{_Q.set((C()-0.5)*0.07,C()*Math.PI*2,(C()-0.5)*0.07),PQ.setFromEuler(_Q),WQ.set(GQ.x,-0.45,GQ.z),XQ.set(1,GQ.h,1),bQ.compose(WQ,PQ,XQ),W0.setMatrixAt(q0,bQ)}),W0.instanceMatrix.needsUpdate=!0,X.add(W0);let TQ=[5914676,4930358,6441528,4735551,5781554],tQ=F(new Q.BoxGeometry(1,1,1)),J0=F(new Q.MeshStandardMaterial({color:16777215,map:Y.alpineLimestone.map,normalMap:Y.alpineLimestone.normalMap,normalScale:new Q.Vector2(0.45,0.45),roughness:0.7,metalness:0.06})),aQ=[];for(let GQ of[-1,1]){let q0=11;while(q0>-40){let x0=6.2+C()*3.6,I0=9.2+C()*5.8,S0=7.4+C()*2.2,y0=GQ*(8.6+S0*0.5),f0=q0-x0*0.5;aQ.push({side:GQ,x:y0,z:f0,w:x0,h:I0,d:S0,color:TQ[Math.floor(C()*TQ.length)]}),q0-=x0+0.25}for(let x0=0;x0<5;x0++){let I0=11+C()*6;aQ.push({side:GQ,x:GQ*(17.5+x0*2.8),z:-6-x0*7.5,w:7.5,h:I0,d:7.5,color:TQ[x0%TQ.length]})}}let vQ=new Q.InstancedMesh(tQ,J0,aQ.length),qQ=new Q.Color;if(aQ.forEach((GQ,q0)=>{WQ.set(GQ.x,GQ.h*0.5+0.6,GQ.z),PQ.identity(),XQ.set(GQ.d,GQ.h,GQ.w),bQ.compose(WQ,PQ,XQ),vQ.setMatrixAt(q0,bQ),qQ.setHex(GQ.color),vQ.setColorAt(q0,qQ)}),vQ.instanceMatrix.needsUpdate=!0,vQ.instanceColor)vQ.instanceColor.needsUpdate=!0;X.add(vQ);let HQ=F(new Q.PlaneGeometry(0.92,1.72)),OQ=[];aQ.forEach((GQ)=>{if(Math.abs(GQ.x)>15.5)return;let q0=GQ.side*8.54,x0=Math.floor((GQ.h-2.2)/3),I0=Math.max(2,Math.floor((GQ.w-1.2)/1.75));for(let S0=0;S0<x0;S0++)for(let y0=0;y0<I0;y0++){if(C()>=0.62)continue;let f0=GQ.z-GQ.w*0.5+1.1+y0*((GQ.w-2.2)/Math.max(1,I0-1)),H0=2.65+S0*3;OQ.push({x:q0,y:H0,z:f0,rotY:GQ.side<0?Math.PI*0.5:-Math.PI*0.5,warmth:0.65+C()*0.65})}});let t=new Float32Array(OQ.length);OQ.forEach((GQ,q0)=>{t[q0]=GQ.warmth}),HQ.setAttribute("aWinWarmth",new Q.InstancedBufferAttribute(t,1));let BQ=F(new Q.ShaderMaterial({uniforms:{uTungstenGain:{value:1},uTime:{value:0}},vertexShader:`attribute float aWinWarmth;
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
}`})),MQ=new Q.InstancedMesh(HQ,BQ,Math.max(1,OQ.length));OQ.forEach((GQ,q0)=>{_Q.set(0,GQ.rotY,0),PQ.setFromEuler(_Q),WQ.set(GQ.x,GQ.y,GQ.z),XQ.set(1,1,1),bQ.compose(WQ,PQ,XQ),MQ.setMatrixAt(q0,bQ)}),MQ.instanceMatrix.needsUpdate=!0,X.add(MQ);let VQ=new Q.Group;VQ.position.set(0,0,-15.5);let yQ=F(new Q.MeshStandardMaterial({color:10920084,map:Y.alpineLimestone.map,normalMap:Y.alpineLimestone.normalMap,normalScale:new Q.Vector2(0.55,0.55),roughness:0.48,metalness:0.08})),hQ=new Q.Shape;hQ.moveTo(-8.8,0),hQ.lineTo(-8.8,2.35),hQ.quadraticCurveTo(0,5.1,8.8,2.35),hQ.lineTo(8.8,0),hQ.lineTo(6.1,0),hQ.quadraticCurveTo(0,4.05,-6.1,0),hQ.closePath();let w=F(new Q.ExtrudeGeometry(hQ,{depth:3.6,bevelEnabled:!0,bevelThickness:0.08,bevelSize:0.06,bevelSegments:2,curveSegments:28}));w.translate(0,0,-1.8),VQ.add(new Q.Mesh(w,yQ));let s=new Q.Mesh(F(new Q.BoxGeometry(0.68,0.88,3.88)),yQ);s.position.set(0,3.95,0),VQ.add(s);let uQ=F(new Q.BoxGeometry(17.2,0.26,0.3,24,1,1)),iQ=uQ.attributes.position;for(let GQ=0;GQ<iQ.count;GQ++){let q0=iQ.getX(GQ),x0=iQ.getY(GQ),I0=2.48+Math.max(0,1-q0/8.6*(q0/8.6))*1.48;iQ.setY(GQ,x0+I0)}uQ.computeVertexNormals();let cQ=new Q.Mesh(uQ,yQ);cQ.position.z=1.72;let jQ=new Q.Mesh(uQ,yQ);jQ.position.z=-1.72,VQ.add(cQ,jQ);let RQ=F(new Q.CylinderGeometry(0.065,0.085,0.82,8)),Q0=24,lQ=new Q.InstancedMesh(RQ,yQ,Q0);for(let GQ=0;GQ<Q0;GQ++){let q0=-7.8+GQ/(Q0-1)*15.6,x0=2.08+Math.max(0,1-q0/8.6*(q0/8.6))*1.45;WQ.set(q0,x0,1.72),PQ.identity(),XQ.set(1,1,1),bQ.compose(WQ,PQ,XQ),lQ.setMatrixAt(GQ,bQ)}lQ.instanceMatrix.needsUpdate=!0,VQ.add(lQ);let eQ=F(new Q.MeshStandardMaterial({color:1448222,roughness:0.45,metalness:0.82})),C0=F(new Q.CylinderGeometry(0.05,0.08,1.85,8)),F0=F(new Q.SphereGeometry(0.22,12,10)),N0=new Q.InstancedMesh(C0,eQ,2),w0=new Q.InstancedMesh(F0,p,2);[-1.65,1.65].forEach((GQ,q0)=>{bQ.makeTranslation(0,4.75,GQ),N0.setMatrixAt(q0,bQ),bQ.makeTranslation(0,5.75,GQ),w0.setMatrixAt(q0,bQ)}),N0.instanceMatrix.needsUpdate=!0,w0.instanceMatrix.needsUpdate=!0,VQ.add(N0,w0),X.add(VQ);let NQ=new Q.Group;NQ.position.set(0.6,0.5,-47);let rQ=F(new Q.MeshStandardMaterial({color:3425374,roughness:0.62,metalness:0.14})),D0=new Q.Mesh(F(new Q.CylinderGeometry(5.6,5.9,6.2,24)),rQ);D0.position.y=4.2;let X0=new Q.Mesh(F(new Q.SphereGeometry(5.55,24,16,0,Math.PI*2,0,Math.PI*0.52)),rQ);X0.position.y=7.1;let U0=new Q.Mesh(F(new Q.CylinderGeometry(0.95,1.2,2.5,12)),rQ);U0.position.y=13.4;let P0=new Q.Mesh(F(new Q.ConeGeometry(0.95,2.2,12)),rQ);P0.position.y=15.6,NQ.add(D0,X0,U0,P0),X.add(NQ);let A0=F($0({type:"valley-clouds",noise3D:Y.noise3D,blueNoise:Y.blueNoise,center:[0,2.6,-24],size:[36,4.4,30],density:0.22,steps:20,sunDir:[Z.x,Z.y,Z.z],primaryColor:1782876,secondaryColor:16755268,accentColor:5407422,opacity:0.3,additive:!1}));X.add(A0.mesh);let v0=new Q.Vector3(0.15,2.4,-15.5),L0=new Q.Vector2(0.5,0.72);function B0(GQ,q0,x0){if(!i)return;i.resetEmitters();let I0=0.7+q0*1.15+x0*0.65;i.setEmitter(0,{x:0.36+Math.sin(GQ*0.48)*0.11,y:0.84,radius:0.036,fx:Math.sin(GQ*0.75)*0.65*I0,fy:-1.35*I0,temp:0.22,dyeR:0.06*I0,dyeG:0.22*I0,dyeB:0.36*I0,dyeA:1,active:!0}),i.setEmitter(1,{x:0.64+Math.cos(GQ*0.55)*0.11,y:0.78,radius:0.034,fx:-0.72*I0,fy:-1.15*I0,temp:0.18,dyeR:0.3*I0,dyeG:0.18*I0,dyeB:0.05*I0,dyeA:1,active:!0}),i.setEmitter(2,{x:0.46+Math.sin(GQ*0.82)*0.08,y:0.34,radius:0.032,fx:Math.cos(GQ*1.15)*0.95*I0,fy:-0.85*I0,temp:0.26,dyeR:0.26*I0,dyeG:0.2*I0,dyeB:0.1*I0,dyeA:1,active:!0})}return{id:"venice-canal",scaleTier:V0.TIER_1_MACRO,cameraConfig:{fov:46,near:0.2,far:450,minDist:9.2,maxDist:18,baseDist:12.2},bloomConfig:{strength:0.54,radius:0.42,threshold:0.96},getFluidDebugTexture:()=>i?i.scalarTexture:null,getSceneMetrics:()=>({heroType:"venice-midnight-canal",palazziCount:aQ.length,litWindows:OQ.length,usesFluidSolver:Boolean(i),usesPlanarReflection:!0,usesVolumetricStrata:!0,usesAtmosphereSky:!0,fluidTelemetry:i?i.getTelemetry():null}),warmup(GQ,q0=72,x0,I0={}){if(!i||!GQ)return;i.syncBudget(GQ,{aspect:0.72,qualityTier:I0.qualityTier||"high",isSoftwareGl:Boolean(I0.isSoftwareGl)}),i.warmup(GQ,Math.max(48,q0),(S0)=>{B0(S0,0.45,0.12)},0.016666666666666666)},preRender(GQ,q0,{qualityTier:x0,isSoftwareGl:I0,dt:S0=0.016666666666666666,time:y0=0,ballistics:f0}){if(i)i.syncBudget(GQ,{aspect:0.72,qualityTier:x0,isSoftwareGl:I0}),B0(y0,f0?.energy??0.3,f0?.spectralFlux??0.08),i.step(GQ,S0,y0),V.uniforms.uFluidNormalTex.value=i.normalTexture,V.uniforms.uFluidScalarTex.value=i.scalarTexture;r.render(GQ,X,q0,N,{qualityTier:x0,isSoftwareGl:I0})},update({ballistics:GQ,camera:q0,yaw:x0,pitch:I0,aspect:S0,pixelRatio:y0,stageRig:f0=0}){let H0=o(S0,{heroHalfWidth:7.4,heroHalfHeight:3.9,vFovDeg:46,minDist:9.6,maxDist:14.5}),n0=GQ.subEnergy??0,t0=GQ.spectralFlux??0,G8=GQ.energy??0,k0=GQ.spectralCentroid??0.45,o0=f0===2?1.42:f0===3?0.75:f0===1?1.25:1,z8=f0===3?1.38:f0===1?0.8:1,n8=y(2.05,0.95,GQ.simTime,0.075+n0*0.065);G.position.y=0.06+n8.y,G.rotation.x=n8.pitch,G.rotation.z=n8.roll;let d0=(0.95+n0*0.85+t0*0.48)*o0;V.uniforms.uTime.value=GQ.simTime,V.uniforms.uSwell.value=0.11+n0*0.12+t0*0.06,V.uniforms.uTungstenGain.value=d0,V.uniforms.uCentroid.value=k0,BQ.uniforms.uTungstenGain.value=d0,BQ.uniforms.uTime.value=GQ.time,h.intensity=16.5*d0,n.intensity=32*d0,S.intensity=21*d0,g.intensity=17*d0,_.intensity=17*d0,U.intensity=(1.42+G8*0.42)*z8,p.color.setRGB(2.2*d0,1.38*d0,0.5*d0),A0.uniforms.uTime.value=GQ.simTime,A0.uniforms.uAudioEnergy.value=0.35+G8*0.72,A0.uniforms.uHighShimmer.value=t0,k.update(GQ.time,y0);let S8=Math.sin(GQ.slowTime*0.16)*0.065+x0*0.32,E8=Math.cos(GQ.slowTime*0.13)*0.025+I0*0.2;q0.position.set(-0.65+Math.sin(S8)*2.1+GQ.tremorX*0.3,2.85+E8*1.4+Math.sin(GQ.slowTime*0.31)*0.1+GQ.tremorY*0.2,Math.max(9.8,H0.distance*0.94)),v0.set(0.25+Math.sin(S8)*0.7,2.75+E8*1,-15.5),q0.lookAt(v0),q0.updateMatrixWorld(),x.projectGodRayOrigin(q0,L0);let M8=Number.isFinite(L0.visibility)?L0.visibility:1;return{godRayX:Number.isFinite(L0.x)?L0.x:0.54,godRayY:Number.isFinite(L0.y)?L0.y:0.72,godRayStrength:(0.16+t0*0.18+G8*0.08)*z8*M8,godRayColor:10405887,godRayDecay:0.955,heatShimmer:0}},dispose(){W.forEach((GQ)=>GQ.dispose?.())}}}function B(X,Y){let K=[],W=(u)=>{if(u)K.push(u);return u},F=dQ(773159);X.background=new Q.Color(66053),X.fog=new Q.FogExp2(132107,0.0085);let C=W(SQ({radius:360,sunDir:[0.2,0.35,-0.92],sunIntensity:0.12,sunDiscSize:0.006,turbidity:1.1,mieG:0.72,horizonHaze:0.16,horizonColor:462110,zenithTint:66054,alpenglowColor:1451082,alpenglowStrength:0.12,starIntensity:0.95,nightFloor:0.32}));X.add(C.mesh);let m=W(nQ({count:3200,radius:220,galaxyTilt:0.55}));X.add(m.mesh);let Z=[{pos:new Q.Vector3(0,0.4,-1.8),mass:1.55,seed:0.12},{pos:new Q.Vector3(-6.8,2.2,-3.5),mass:1.25,seed:0.24},{pos:new Q.Vector3(6.9,-1.8,-3.2),mass:1.28,seed:0.36},{pos:new Q.Vector3(-4.2,-3.6,1.8),mass:1.05,seed:0.48},{pos:new Q.Vector3(4.5,3.8,1.2),mass:1.12,seed:0.59},{pos:new Q.Vector3(-13.8,-0.8,-5.4),mass:1.18,seed:0.67},{pos:new Q.Vector3(14.2,1.6,-5.8),mass:1.22,seed:0.74},{pos:new Q.Vector3(-10.5,5.2,-9.2),mass:0.95,seed:0.81},{pos:new Q.Vector3(10.8,-4.8,-8.5),mass:0.96,seed:0.88},{pos:new Q.Vector3(0.8,5.6,-9.5),mass:1.04,seed:0.92},{pos:new Q.Vector3(-1.4,-5.4,-9),mass:0.98,seed:0.18},{pos:new Q.Vector3(-19.5,2.6,-7.8),mass:1.02,seed:0.42},{pos:new Q.Vector3(19.8,-1.5,-7.2),mass:1.06,seed:0.63},{pos:new Q.Vector3(0.4,-0.4,-14.2),mass:1.18,seed:0.79}],x=[[0,1],[0,2],[0,3],[0,4],[0,9],[0,10],[0,13],[1,3],[1,5],[1,7],[1,9],[2,4],[2,6],[2,8],[2,10],[3,5],[3,10],[4,6],[4,9],[5,7],[5,11],[6,8],[6,12],[7,9],[7,11],[7,13],[8,10],[8,12],[8,13],[9,13],[10,13]],k=x.map(([u,JQ],YQ)=>{let v=Z[u].pos,R=Z[JQ].pos,l=v.clone().lerp(R,0.34),a=v.clone().lerp(R,0.66),ZQ=1.25+YQ%3*0.48;return l.x+=(F()-0.5)*ZQ,l.y+=(F()-0.5)*ZQ,l.z+=(F()-0.5)*ZQ,a.x+=(F()-0.5)*ZQ,a.y+=(F()-0.5)*ZQ,a.z+=(F()-0.5)*ZQ,{curve:new Q.CatmullRomCurve3([v,l,a,R]),mass:(Z[u].mass+Z[JQ].mass)*0.5}}),d=[],U=[],h=[],n=[],S=0;k.forEach(({curve:u,mass:JQ},YQ)=>{let v=(0.14+JQ*0.085)*(YQ<14?1.15:0.78),R=new Q.TubeGeometry(u,32,v,8,!1),l=R.attributes.position,a=R.attributes.normal,ZQ=R.attributes.uv,QQ=new Q.Vector3;for(let $Q=0;$Q<l.count;$Q++){let LQ=ZQ.getX($Q);u.getPoint(Math.max(0,Math.min(1,LQ)),QQ);let wQ=0.52+0.85*Math.pow(Math.abs(LQ-0.5)*2,1.85),kQ=QQ.x+(l.getX($Q)-QQ.x)*wQ,gQ=QQ.y+(l.getY($Q)-QQ.y)*wQ,mQ=QQ.z+(l.getZ($Q)-QQ.z)*wQ;d.push(kQ,gQ,mQ),U.push(a.getX($Q),a.getY($Q),a.getZ($Q)),h.push(LQ,ZQ.getY($Q)+YQ*0.37)}let FQ=R.index;for(let $Q=0;$Q<FQ.count;$Q++)n.push(FQ.getX($Q)+S);S+=l.count,R.dispose()});let g=W(new Q.BufferGeometry);g.setAttribute("position",new Q.Float32BufferAttribute(d,3)),g.setAttribute("normal",new Q.Float32BufferAttribute(U,3)),g.setAttribute("uv",new Q.Float32BufferAttribute(h,2)),g.setIndex(n);let _=W(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uSub:{value:0.25},uFlux:{value:0.1},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec3 vNormal;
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
}`}));X.add(new Q.Mesh(g,_));let H=W(new Q.SphereGeometry(1,16,12)),c=new Float32Array(Z.length);Z.forEach((u,JQ)=>{c[JQ]=u.seed}),H.setAttribute("aHubSeed",new Q.InstancedBufferAttribute(c,1));let i=W(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uSub:{value:0.25},uFlux:{value:0.1},uRigGain:{value:1}},vertexShader:`attribute float aHubSeed;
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
}`})),r=new Q.InstancedMesh(H,i,Z.length),J=new Q.Matrix4,V=new Q.Quaternion,N=new Q.Vector3,D=new Q.Vector3;Z.forEach((u,JQ)=>{N.copy(u.pos),V.identity(),D.setScalar(u.mass*1.65),J.compose(N,V,D),r.setMatrixAt(JQ,J)}),r.instanceMatrix.needsUpdate=!0,X.add(r);let q=60000,I=new Float32Array(q*3),M=new Float32Array(q*3),G=new Float32Array(q*3),A=new Q.Vector3;for(let u=0;u<q;u++){let JQ=0,YQ=0,v=0,R=0.5,l=1,a=0;if(u<38000){let $Q=k[u%k.length],LQ=F();$Q.curve.getPoint(LQ,A);let wQ=(0.16+Math.pow(F(),1.85)*1.65)*(0.65+Math.sin(LQ*Math.PI)*0.65),kQ=F()*Math.PI*2,gQ=Math.acos(2*F()-1);JQ=A.x+Math.sin(gQ)*Math.cos(kQ)*wQ,YQ=A.y+Math.sin(gQ)*Math.sin(kQ)*wQ,v=A.z+Math.cos(gQ)*wQ,R=0.35+F()*0.65,l=0.65+Math.pow(F(),2.6)*2.6,a=Math.hypot(JQ,YQ,v+2)}else if(u<56000){let $Q=Z[u%Z.length],LQ=Math.pow(F(),1.75)*3.1*$Q.mass,wQ=e(LQ,1.15),kQ=F()*Math.PI*2,gQ=Math.acos(2*F()-1);JQ=$Q.pos.x+Math.sin(gQ)*Math.cos(kQ)*LQ,YQ=$Q.pos.y+Math.sin(gQ)*Math.sin(kQ)*LQ,v=$Q.pos.z+Math.cos(gQ)*LQ,R=Math.max(0,Math.min(1,0.08+(1-Math.min(1,wQ*0.45))*0.55)),l=0.8+Math.pow(F(),2.2)*3.1,a=LQ}else JQ=(F()-0.5)*48,YQ=(F()-0.5)*18,v=4-F()*26,R=F(),l=0.55+F()*1.45,a=Math.hypot(JQ,YQ,v);I[u*3]=JQ,I[u*3+1]=YQ,I[u*3+2]=v;let ZQ=1-R*0.62,QQ=0.62+Math.sin(R*Math.PI)*0.24+R*0.14,FQ=0.34+R*0.66;M[u*3]=ZQ,M[u*3+1]=QQ,M[u*3+2]=FQ,G[u*3]=l,G[u*3+1]=F()*Math.PI*2,G[u*3+2]=a}let T=W(new Q.BufferGeometry);T.setAttribute("position",new Q.BufferAttribute(I,3)),T.setAttribute("aColor",new Q.BufferAttribute(M,3)),T.setAttribute("aMeta",new Q.BufferAttribute(G,3));let f=W(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uPixelRatio:{value:1},uSub:{value:0.25},uFlux:{value:0.1},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`attribute vec3 aColor;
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
}`}));X.add(new Q.Points(T,f));let b=W($0({type:"aurora",noise3D:Y.noise3D,blueNoise:Y.blueNoise,center:[0,0.2,-9.5],size:[48,18,18],density:0.26,steps:20,sunDir:[0.3,0.6,0.7],primaryColor:2513112,secondaryColor:6435524,accentColor:16757850,opacity:0.34,additive:!0}));X.add(b.mesh);let p=new sQ({mode:"orbital",targetX:0,targetY:0.2,targetZ:-4.2});return{id:"cosmic-web",scaleTier:V0.TIER_1_MACRO,cameraConfig:{fov:48,near:0.2,far:520,minDist:14,maxDist:28,baseDist:20.5},bloomConfig:{strength:0.54,radius:0.45,threshold:0.96},getSceneMetrics:()=>({heroType:"dark-matter-cosmic-web",superclusterHubs:Z.length,filamentEdges:x.length,galaxyPoints:q,usesVolumetricStrata:!0,usesAtmosphereSky:!0,usesCinemaCameraRig:!0}),update({ballistics:u,camera:JQ,yaw:YQ,pitch:v,aspect:R,pixelRatio:l,stageRig:a=0}){let ZQ=o(R,{heroHalfWidth:11.5,heroHalfHeight:6.2,vFovDeg:48,minDist:15,maxDist:23.5}),QQ=u.subEnergy??0,FQ=u.spectralFlux??0,$Q=u.energy??0,LQ=u.spectralCentroid??0.45,wQ=a===1?1.22:a===2?1.12:a===3?0.82:1;return _.uniforms.uTime.value=u.simTime,_.uniforms.uSub.value=QQ,_.uniforms.uFlux.value=FQ,_.uniforms.uCentroid.value=LQ,_.uniforms.uRigGain.value=wQ,i.uniforms.uTime.value=u.simTime,i.uniforms.uSub.value=QQ,i.uniforms.uFlux.value=FQ,i.uniforms.uRigGain.value=wQ,f.uniforms.uTime.value=u.simTime,f.uniforms.uPixelRatio.value=l,f.uniforms.uSub.value=QQ,f.uniforms.uFlux.value=FQ,f.uniforms.uCentroid.value=LQ,f.uniforms.uRigGain.value=wQ,b.uniforms.uTime.value=u.simTime,b.uniforms.uAudioEnergy.value=0.35+$Q*0.85,b.uniforms.uHighShimmer.value=FQ,b.uniforms.uPrimaryColor.value.setRGB(0.14+LQ*0.12,0.3+LQ*0.32,0.82+LQ*0.18),m.update(u.time,l),p.update(JQ,{time:u.time,slowTime:u.slowTime,aspect:R,yaw:YQ,pitch:v*0.65,tremorX:u.tremorX*0.18,tremorY:u.tremorY*0.18,tremorZ:u.tremorZ*0.14,adaptiveDist:ZQ.distance}),{godRayX:0.5,godRayY:0.52,godRayStrength:0.1+FQ*0.14,godRayColor:7056895,godRayDecay:0.94,heatShimmer:0}},dispose(){K.forEach((u)=>u.dispose?.())}}}function $(X,Y,K={}){let W=[],F=(G)=>{if(G)W.push(G);return G};X.background=new Q.Color(66312),X.fog=new Q.FogExp2(132626,0.011);let C=F(SQ({radius:360,sunDir:[-0.3,0.45,-0.84],sunIntensity:0.14,sunDiscSize:0.008,turbidity:1.2,mieG:0.74,horizonHaze:0.22,horizonColor:464170,zenithTint:66055,alpenglowColor:1456232,alpenglowStrength:0.18,starIntensity:0.95,nightFloor:0.34}));X.add(C.mesh);let m=F(nQ({count:3800,radius:240,galaxyTilt:0.42}));X.add(m.mesh);let Z=K.renderer?F(new Y0(K.renderer,{profile:"storm",aspect:1,qualityTier:K.qualityTier||"high",isSoftwareGl:Boolean(K.isSoftwareGl),baseVelHeight:160,dyeMultiplier:2,jacobiIterations:18})):null,x=F(new Q.PlaneGeometry(54,42,180,180));x.rotateX(-Math.PI*0.5);let k=x.attributes.position;for(let G=0;G<k.count;G++){let A=k.getX(G),T=k.getZ(G),f=KQ(A,T,0,{sep:2.85,wellDepth:2.6,strainAmp:0.52});k.setY(G,f.y-1.15)}x.computeVertexNormals();let d=F(new Q.ShaderMaterial({transparent:!0,depthWrite:!0,side:Q.DoubleSide,uniforms:{uTime:{value:0},uOrbitAngle:{value:0},uSep:{value:2.85},uWellDepth:{value:2.95},uStrainAmp:{value:0.62},uChirpPulse:{value:0},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`uniform float uOrbitAngle;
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
}`})),U=new Q.Mesh(x,d);U.renderOrder=1,X.add(U);let h=F(new Q.PlaneGeometry(18,18));h.rotateX(-Math.PI*0.5);let n=F(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uFluidTex:{value:Z?Z.scalarTexture:Y.noiseLut},uHasFluid:{value:Z?1:0},uBh1:{value:new Q.Vector2(2.85,0)},uBh2:{value:new Q.Vector2(-2.85,0)},uEnergy:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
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
}`})),S=new Q.Mesh(h,n);S.position.y=-0.85,S.renderOrder=2,X.add(S);let g=F(new Q.SphereGeometry(1.04,32,24)),_=F(new Q.MeshBasicMaterial({color:0})),H=F(new Q.PlaneGeometry(4.2,4.2)),c=F(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uEnergy:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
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
}`})),i=F(new Q.RingGeometry(1.18,2.75,72,4));i.rotateX(-Math.PI*0.5);let r=F(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uEnergy:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec3 vLocalPos;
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
}`}));function J(G=1){let A=new Q.Group;A.scale.setScalar(G);let T=new Q.Mesh(g,_);T.renderOrder=10;let f=new Q.Mesh(H,c);f.renderOrder=11;let b=new Q.Mesh(i,r);return b.renderOrder=9,A.add(T,f,b),X.add(A),A}let V=J(1.06),N=J(0.92),D=F($0({type:"aurora",noise3D:Y.noise3D,blueNoise:Y.blueNoise,center:[0,8.5,-20],size:[54,14,18],density:0.22,steps:18,sunDir:[-0.3,0.5,-0.8],primaryColor:1468632,secondaryColor:3192040,accentColor:16755256,opacity:0.28,additive:!0}));X.add(D.mesh);let q=new Q.Vector3(0,-1.25,0),I=0;function M(G,A,T,f){if(!Z)return;Z.resetEmitters();let b=0.72+T*0.85+f*0.55,p=0.5+Math.cos(G)*A/18,u=0.5+Math.sin(G)*A/18,JQ=1-p,YQ=1-u,v=-Math.sin(G),R=Math.cos(G);Z.setEmitter(0,{x:p,y:u,radius:0.026,fx:v*1.55*b,fy:R*1.55*b,temp:0.35,dyeR:0.28*b,dyeG:0.16*b,dyeB:0.06*b,dyeA:1,active:!0}),Z.setEmitter(1,{x:JQ,y:YQ,radius:0.024,fx:-v*1.55*b,fy:-R*1.55*b,temp:0.3,dyeR:0.06*b,dyeG:0.2*b,dyeB:0.34*b,dyeA:1,active:!0})}return{id:"ligo-chirp",scaleTier:V0.TIER_1_MACRO,cameraConfig:{fov:46,near:0.2,far:520,minDist:14,maxDist:28,baseDist:19.5},bloomConfig:{strength:0.46,radius:0.38,threshold:1.04},getFluidDebugTexture:()=>Z?Z.scalarTexture:null,getSceneMetrics:()=>({heroType:"ligo-binary-black-holes",manifoldSubdivisions:"180x180",usesFluidSolver:Boolean(Z),usesVolumetricStrata:!0,usesAtmosphereSky:!0,fluidTelemetry:Z?Z.getTelemetry():null}),warmup(G,A=72,T,f={}){if(!Z||!G)return;Z.syncBudget(G,{aspect:1,qualityTier:f.qualityTier||"high",isSoftwareGl:Boolean(f.isSoftwareGl)}),Z.warmup(G,Math.max(48,A),(b)=>{M(b*0.9,2.85,0.48,0.14)},0.016666666666666666)},preRender(G,A,{qualityTier:T,isSoftwareGl:f,dt:b=0.016666666666666666,time:p=0,ballistics:u}){if(!Z)return;Z.syncBudget(G,{aspect:1,qualityTier:T,isSoftwareGl:f});let JQ=(u?.simTime??p)*0.85;M(JQ,2.85,u?.energy??0.35,u?.spectralFlux??0.1),Z.step(G,b,p),n.uniforms.uFluidTex.value=Z.scalarTexture},update({ballistics:G,camera:A,yaw:T,pitch:f,aspect:b,pixelRatio:p,dt:u=0.016666666666666666,stageRig:JQ=0}){let YQ=o(b,{heroHalfWidth:10.5,heroHalfHeight:5.8,vFovDeg:46,minDist:14.5,maxDist:23}),v=G.subEnergy??0,R=G.spectralFlux??0,l=G.energy??0,a=G.spectralCentroid??0.45,ZQ=JQ===1?1.24:JQ===2?1.12:JQ===3?0.84:1;I=Math.max(R*1.4,I*Math.exp(-u*2.2));let QQ=2.95-v*0.25,FQ=G.simTime*0.85,$Q=2.75+v*1.05,LQ=0.52+l*0.42+I*0.35,wQ=KQ(0,0,FQ/0.85,{sep:QQ,omega:0.85}),kQ=-1.15-v*0.28;V.position.set(wQ.bh1[0],kQ,wQ.bh1[1]),N.position.set(wQ.bh2[0],kQ,wQ.bh2[1]),d.uniforms.uTime.value=G.simTime,d.uniforms.uOrbitAngle.value=FQ,d.uniforms.uSep.value=QQ,d.uniforms.uWellDepth.value=$Q,d.uniforms.uStrainAmp.value=LQ,d.uniforms.uChirpPulse.value=I,d.uniforms.uCentroid.value=a,d.uniforms.uRigGain.value=ZQ,n.uniforms.uBh1.value.set(wQ.bh1[0],wQ.bh1[1]),n.uniforms.uBh2.value.set(wQ.bh2[0],wQ.bh2[1]),n.uniforms.uEnergy.value=0.42+l*0.72,n.uniforms.uRigGain.value=ZQ,c.uniforms.uEnergy.value=0.42+l*0.65+R*0.45,c.uniforms.uRigGain.value=ZQ,r.uniforms.uTime.value=G.simTime,r.uniforms.uEnergy.value=0.42+v*0.65+l*0.4,r.uniforms.uRigGain.value=ZQ,D.uniforms.uTime.value=G.simTime,D.uniforms.uAudioEnergy.value=0.35+l*0.75,D.uniforms.uHighShimmer.value=R,m.update(G.time,p);let gQ=Math.sin(G.slowTime*0.15)*0.24+T*0.52,mQ=0.46+Math.cos(G.slowTime*0.12)*0.06+f*0.28,fQ=Math.cos(mQ);return A.position.set(Math.sin(gQ)*fQ*YQ.distance+G.tremorX*0.6,Math.sin(mQ)*YQ.distance+G.tremorY*0.4,Math.cos(gQ)*fQ*YQ.distance),A.lookAt(q),{shockCenterX:0.5,shockCenterY:0.5,shockRadius:0.12+(1-Math.min(1,I))*0.45,shockStrength:I*0.008,godRayX:0.5,godRayY:0.52,godRayStrength:0.1+R*0.14,godRayColor:7722751,godRayDecay:0.945,heatShimmer:0}},dispose(){W.forEach((G)=>G.dispose?.())}}}let P=IQ["cinema-scenes-active-legacy.js"];return Object.assign({},{buildCernLhcScene:P.buildCernLhcScene},{computeKyotoTerrainHeight:xQ,computeBambooSwayOffset:E,computeVeniceCanalWave:y,computeNfwHaloDensity:e,computeLigoQuadrupoleStrain:KQ,computeLorentzHelixPoint:O,computeBatch3CameraFraming:o,buildKyotoBambooRainScene:j,buildVeniceCanalScene:z,buildCosmicWebScene:B,buildLigoChirpScene:$})}();if(!IQ["cinema-scenes-batch4.js"])IQ["cinema-scenes-batch4.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{createDeepStarfield:nQ}=IQ["cinema-particles.js"],{createAtmosphereSky:SQ}=IQ["atmosphere-sky.js"],{createPlanarReflection:pQ,createWetSurfaceMaterial:CQ,REFLECTION_EXCLUDE_LAYER:zQ}=IQ["planar-reflection.js"],{createVolumetricStrataLayer:$0}=IQ["volumetric-strata.js"],{NavierStokesSolver:Y0}=IQ["fluid-solver.js"],{CinemaCameraRig:sQ}=IQ["cinema-camera.js"],{CrtBeamEngine:DQ,TRACE_MODES:AQ}=IQ["crt-beam-engine.js"];function dQ($){let P=$>>>0;return function X(){P|=0,P=P+1831565813|0;let Y=Math.imul(P^P>>>15,1|P);return Y=Y+Math.imul(Y^Y>>>7,61|Y)^Y,((Y^Y>>>14)>>>0)/4294967296}}function xQ($=0.42,P=0){let X=Math.max(0,Math.min(0.92,Number($)||0)),Y=Math.max(-1,Math.min(1,Number(P)||0)),K=1/Math.sqrt(Math.max(0.00001,1-X*X)),W=1/Math.max(0.05,K*(1-X*Y));return{gamma:K,doppler:W,intensityGain:Math.pow(W,3.2)}}function E($,P,X=0,Y=1,K=7){let W=Math.hypot($,P),F=Math.exp(-W*W*0.24),C=Math.max(0,Y-0.18),m=Math.atan2(P,$),Z=3.25,x=Math.cos(3.25*$+X*0.65),k=Math.cos(3.25*(-0.5*$+0.8660254*P)-X*0.52),d=Math.cos(3.25*(-0.5*$-0.8660254*P)+X*0.44),U=Math.pow(Math.max(0,(x+k+d+1.5)/4.5),2.1),h=0.5+0.5*Math.cos(W*4.4-X*1.45),n=0.5+0.5*Math.cos(m*K+X*0.42),S=h*(0.55+0.45*n),g=0.38*Math.exp(-W*W*0.18),_=F*C*(0.95*U+0.62*S);return g+_||0}function y($,P=0,X=1,Y=0.34){let K=Math.max(0,Math.min(1,Number($)||0)),W=Math.sin(Math.PI*K),F=Math.sin(K*9.5+P*4.2+X*6.1)*0.55+Math.sin(K*21-P*7.8+X*11.3)*0.28+Math.cos(K*39+P*11.5+X*3.7)*0.12,C=Math.cos(K*8.4-P*3.9+X*4.3)*0.52+Math.sin(K*19.2+P*6.9+X*8.9)*0.26,m=Math.sin(K*10.8+P*3.4+X*9.4)*0.48+Math.cos(K*23.5-P*8.2+X*5.2)*0.22;return{dx:W*Y*F||0,dy:W*Y*C||0,dz:W*Y*m||0}}function e($,P,X=3.2,Y=0.08){let K=Math.max(0.15,X),W=Math.max(0.01,Y),F=Math.exp(-Math.abs(P)/W),C=Math.exp(-Math.pow(Math.abs($)/(K*0.88),1.35)),m=Math.exp(-Math.pow(Math.abs($)/(K*0.96),1.35)),Z=Math.exp(-Math.pow(Math.abs($)/(K*1.12),1.35));return{r:F*C,g:F*m,b:F*Z}}function KQ($,P,X,Y=Math.PI,K=1){let W=Math.sin(Y*$),F=Math.sin(Y*P),C=Math.sin(Y*X),m=K*(W*W+F*F+C*C),Z=$*$+P*P+X*X,x=Math.exp(-Z*0.14)*Math.max(0.05,1-m/Math.max(0.01,3*K));return{potential:m,condensateDensity:x}}function O($=1.7777777777777777,{heroHalfWidth:P=6,heroHalfHeight:X=3.6,vFovDeg:Y=46,minDist:K=8,maxDist:W=28}={}){let F=Math.max(0.75,Math.min(4.2,Number($)||1.7777777777777777)),C=Y*0.5*Math.PI/180,m=Math.tan(C),Z=m*F,x=X/Math.max(0.15,m),k=P/Math.max(0.15,Z),d=Math.max(K,Math.min(W,Math.max(x,k)));return{aspect:F,distance:d,tanV:m,tanH:Z,isUltrawide:F>=2.35,isCompact43:F<=1.42}}function o($=0.18,P=0.96){let Y=new Uint8Array(65536);for(let W=0;W<128;W++){let F=W/127*2-1;for(let C=0;C<128;C++){let m=C/127*2-1,Z=Math.hypot(m,F),x=0;if(Z<$)x=1;else if(Z>P)x=Math.min(1,(Z-P)*18);let k=(W*128+C)*4,d=Math.round(x*255);Y[k]=d,Y[k+1]=d,Y[k+2]=d,Y[k+3]=255}}let K=new Q.DataTexture(Y,128,128,Q.RGBAFormat);return K.minFilter=Q.LinearFilter,K.magFilter=Q.LinearFilter,K.wrapS=Q.ClampToEdgeWrapping,K.wrapT=Q.ClampToEdgeWrapping,K.needsUpdate=!0,K}function L($,P,X={}){let Y=[],K=(v)=>{if(v)Y.push(v);return v},W=dQ(811409);if($.background=new Q.Color(66053),$.fog=new Q.FogExp2(131848,0.0055),P.envRT?.texture)$.environment=P.envRT.texture;let F=K(SQ({radius:360,sunDir:[-0.24,0.12,-0.96],sunIntensity:0.14,sunDiscSize:0.006,turbidity:1.05,mieG:0.76,horizonHaze:0.14,horizonColor:657682,zenithTint:66054,alpenglowColor:2495756,alpenglowStrength:0.14,starIntensity:1,nightFloor:0.24}));$.add(F.mesh);let C=K(nQ({count:4200,radius:220,galaxyTilt:0.22}));$.add(C.mesh);let m=K(o(0.16,0.96)),Z=X.renderer?K(new Y0(X.renderer,{profile:"magma",baseVelHeight:160,dyeMultiplier:1.8,jacobiIterations:16,obstacleTex:m})):null;if(Z)Z.setDynamicParams({velDissipation:0.978,scalarDissipation:0.918,vorticityStrength:8.5,buoyancy:0.14,swirlStrength:0.42});let x=K($0({type:"nebula",noise3D:P.noise3D,blueNoise:P.blueNoise,center:[0,0,-24],size:[44,18,12],density:0.22,steps:20,sunDir:[-0.24,0.12,-0.96],primaryColor:9058834,secondaryColor:16754754,accentColor:7121151,opacity:0.34,additive:!0}));$.add(x.mesh);let k=2.55,d=K(new Q.SphereGeometry(k,64,48)),U=K(new Q.ShaderMaterial({uniforms:{uEnergy:{value:0.35},uCentroid:{value:0.45}},vertexShader:`varying vec3 vNormal;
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
}`})),h=new Q.Mesh(d,U);h.renderOrder=10,$.add(h);function n({isArch:v=!1,archSign:R=1}={}){return K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uSub:{value:0.25},uFlux:{value:0.15},uCentroid:{value:0.45},uRigGain:{value:1},uFluidTex:{value:Z?Z.scalarTexture:P.cloudSpriteA},uHasFluid:{value:Z?1:0},uIsArch:{value:v?1:0},uArchSign:{value:R}},vertexShader:`varying vec2 vUv;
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
}`}))}let S=new Q.Group;S.rotation.z=0.14,S.rotation.x=0.12,$.add(S);let g=K(new Q.RingGeometry(2.85,11.65,144,42));g.rotateX(-Math.PI*0.5);let _=g.attributes.position;for(let v=0;v<_.count;v++){let R=_.getX(v),l=_.getZ(v),a=Math.hypot(R,l),ZQ=Math.sin(Math.atan2(l,R)*2+a*0.45)*0.06*((a-2.85)/8.8);_.setY(v,ZQ)}g.computeVertexNormals();let H=n({isArch:!1}),c=new Q.Mesh(g,H);c.renderOrder=6,S.add(c);let i=new Q.Mesh(g,H);i.position.y=0.14,i.scale.set(0.96,1,0.96),i.rotation.y=0.8,i.renderOrder=7,S.add(i);let r=new Q.Group;r.rotation.z=0.14,$.add(r);let J=K(new Q.RingGeometry(2.6,6.55,128,28)),V=n({isArch:!0,archSign:1}),N=n({isArch:!0,archSign:-1}),D=new Q.Mesh(J,V);D.position.z=-0.35,D.renderOrder=4;let q=new Q.Mesh(J,N);q.position.z=-0.42,q.scale.set(0.92,0.86,1),q.renderOrder=4,r.add(D,q);let I=K(new Q.TorusGeometry(2.68,0.052,20,128)),M=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uEnergy:{value:0.35},uFlux:{value:0.15},uCentroid:{value:0.45}},vertexShader:`varying vec3 vLocalPos;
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
}`})),G=new Q.Mesh(I,M);G.renderOrder=11,r.add(G);let A=28000,T=K(new Q.BufferGeometry),f=new Float32Array(A*3),b=new Float32Array(A*4);for(let v=0;v<A;v++){let R=v>A*0.86,l=R?10.5+W()*14:3.05+Math.pow(W(),1.35)*9.5,a=W()*Math.PI*2,ZQ=R?(W()-0.5)*8.5:(W()-0.5)*(0.28+(l-3)*0.075);f[v*3]=Math.cos(a)*l,f[v*3+1]=ZQ,f[v*3+2]=Math.sin(a)*l,b[v*4]=l,b[v*4+1]=a,b[v*4+2]=ZQ,b[v*4+3]=0.45+W()*0.85}T.setAttribute("position",new Q.BufferAttribute(f,3)),T.setAttribute("aSeed",new Q.BufferAttribute(b,4));let p=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uFlux:{value:0.15},uPixelRatio:{value:1}},vertexShader:`attribute vec4 aSeed;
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
}`})),u=new Q.Points(T,p);S.add(u);let JQ=new sQ({baseRadius:17.8,minRadius:14.2,maxRadius:24.5,baseElevation:0.14,orbitSpeed:0.035});function YQ(v,R,l){if(!Z)return;Z.resetEmitters();let a=0.58+R*0.52+l*0.35;for(let ZQ=0;ZQ<4;ZQ++){let QQ=v*0.85+ZQ*Math.PI*0.5,FQ=0.25+ZQ%2*0.11,$Q=0.5+Math.cos(QQ)*FQ,LQ=0.5+Math.sin(QQ)*FQ,wQ=-Math.sin(QQ),kQ=Math.cos(QQ),gQ=ZQ%2===0;Z.setEmitter(ZQ,{x:$Q,y:LQ,radius:0.022,fx:wQ*2.15*a,fy:kQ*2.15*a,temp:0.32,dyeR:(gQ?0.24:0.05)*a,dyeG:(gQ?0.11:0.14)*a,dyeB:(gQ?0.02:0.24)*a,dyeA:1,active:1})}}return{id:"gargantua-accretion",scaleTier:V0.TIER_1_MACRO,exposure:0.94,cameraConfig:{fov:44,near:0.2,far:480,minDist:14,maxDist:25,baseDist:17.8},bloom:{strength:0.3,radius:0.28,threshold:1.48},getFluidDebugTexture:()=>Z?Z.scalarTexture:null,getSceneMetrics:()=>({heroType:"gargantua-kerr-black-hole",keplerKnots:A,usesFluidSolver:Boolean(Z),usesAtmosphereSky:!0,usesVolumetricStrata:!0,fluidTelemetry:Z?Z.getTelemetry():null}),warmup(v,R=72,l,a={}){if(!Z||!v)return;Z.syncBudget(v,{aspect:1,qualityTier:a.qualityTier||"high",isSoftwareGl:Boolean(a.isSoftwareGl)}),Z.warmup(v,Math.max(54,R),(ZQ)=>{YQ(ZQ,0.45,0.14)},0.016666666666666666)},preRender(v,R,{qualityTier:l,isSoftwareGl:a,dt:ZQ=0.016666666666666666,time:QQ=0,ballistics:FQ}){if(!Z)return;Z.syncBudget(v,{aspect:1,qualityTier:l,isSoftwareGl:a}),YQ(FQ?.simTime??QQ,FQ?.energy??0.35,FQ?.spectralFlux??0.1),Z.step(v,ZQ,QQ),H.uniforms.uFluidTex.value=Z.scalarTexture,V.uniforms.uFluidTex.value=Z.scalarTexture,N.uniforms.uFluidTex.value=Z.scalarTexture},update({ballistics:v,camera:R,yaw:l,pitch:a,aspect:ZQ,pixelRatio:QQ,stageRig:FQ=0}){let $Q=O(ZQ,{heroHalfWidth:10.6,heroHalfHeight:5.4,vFovDeg:44,minDist:14.8,maxDist:24.5}),LQ=v.subEnergy??0,wQ=v.spectralFlux??0,kQ=v.energy??0,gQ=v.spectralCentroid??0.45,mQ=FQ===1?1.22:FQ===2?1.14:FQ===3?0.85:1;U.uniforms.uEnergy.value=kQ,U.uniforms.uCentroid.value=gQ;for(let fQ of[H,V,N])fQ.uniforms.uTime.value=v.simTime,fQ.uniforms.uEnergy.value=kQ,fQ.uniforms.uSub.value=LQ,fQ.uniforms.uFlux.value=wQ,fQ.uniforms.uCentroid.value=gQ,fQ.uniforms.uRigGain.value=mQ;return M.uniforms.uEnergy.value=kQ,M.uniforms.uFlux.value=wQ,M.uniforms.uCentroid.value=gQ,p.uniforms.uTime.value=v.simTime,p.uniforms.uEnergy.value=kQ,p.uniforms.uFlux.value=wQ,p.uniforms.uPixelRatio.value=QQ||1,x.uniforms.uTime.value=v.simTime,x.uniforms.uAudioEnergy.value=0.32+kQ*0.72,x.uniforms.uHighShimmer.value=wQ,JQ.update(R,{time:v.slowTime,yaw:l*0.42,pitch:a*0.25,radiusOverride:$Q.distance,elevationOverride:0.14+Math.sin(v.slowTime*0.16)*0.04,tremorX:v.tremorX*0.35,tremorY:v.tremorY*0.25}),r.lookAt(R.position),r.rotateZ(0.14),{godRayX:0.46,godRayY:0.5,godRayStrength:(0.04+wQ*0.06+LQ*0.04)*mQ,godRayColor:16758892,godRayDecay:0.92,heatShimmer:0}},dispose(){Y.forEach((v)=>v.dispose?.())}}}let j=IQ["cinema-scenes-active-legacy.js"];function z($,P,X={}){let Y=[],K=(fQ)=>{if(fQ)Y.push(fQ);return fQ},W=X.hdrFloatSupported!==!1;if($.background=new Q.Color(263691),$.fog=new Q.FogExp2(330002,0.016),P.envRT?.texture)$.environment=P.envRT.texture;let F=new Q.Vector3(0,0.24,-0.97).normalize(),C=K(SQ({radius:300,sunDir:[F.x,F.y,F.z],sunIntensity:0.45,sunDiscSize:0.018,turbidity:1.8,mieG:0.82,horizonHaze:0.34,horizonColor:662066,zenithTint:132104,alpenglowColor:1980508,alpenglowStrength:0.2,starIntensity:0,nightFloor:0.28}));$.add(C.mesh);let m=new Q.HemisphereLight(5411544,1182986,1);$.add(m);let Z=new Q.PointLight(16751674,34,32,1.4);Z.position.set(0,4.6,-4.5),$.add(Z);let x=new Q.PointLight(2789119,24,28,1.45);x.position.set(-7.5,4.2,-1.5),$.add(x);let k=new Q.PointLight(5028095,24,28,1.45);k.position.set(7.5,4.2,-1.5),$.add(k);let d=K(pQ({yLevel:0,hdrFloatSupported:W,clipBias:0.008})),U=CQ({reflectionTexture:d.texture,textureMatrix:d.textureMatrix,normalMap:P.basalt.normalMap,roughnessMap:P.basalt.roughnessMap,mode:"wet-stone",rippleIntensity:0.08,reflectStrength:0.86,roughnessScale:0.14,distortion:0.005,baseColor:new Q.Color(395278),fogColor:new Q.Color(330002),fogDensity:0.016,accentLightPos:new Q.Vector3(0,4.6,-4.5),accentLightColor:new Q.Color(3841279),secondLightColor:new Q.Color(16751674)});K(U.material);let h=K(new Q.PlaneGeometry(74,74,1,1));h.rotateX(-Math.PI*0.5);let n=new Q.Mesh(h,U.material);$.add(n);let S=K($0({type:"street-fog",noise3D:P.noise3D,blueNoise:P.blueNoise,center:[0,4.5,-18.5],size:[46,10,12],density:0.28,steps:18,sunDir:[F.x,F.y,F.z],primaryColor:1458810,secondaryColor:16751674,accentColor:6472959,opacity:0.38,additive:!1}));$.add(S.mesh);let g=K(new Q.MeshStandardMaterial({color:1514276,normalMap:P.basalt.normalMap,normalScale:new Q.Vector2(0.26,0.26),roughness:0.38,metalness:0.84})),_=K(new Q.MeshStandardMaterial({color:14262860,normalMap:P.basalt.normalMap,normalScale:new Q.Vector2(0.18,0.18),roughness:0.22,metalness:0.92})),H=K(new Q.MeshBasicMaterial({color:new Q.Color(2.2,1.52,0.78)})),c=new Q.Group;c.position.set(0,0.02,-6.5),$.add(c);let i=new Q.Mesh(K(new Q.TorusGeometry(8.8,0.22,12,64,Math.PI)),g),r=new Q.Mesh(K(new Q.TorusGeometry(8.1,0.16,12,64,Math.PI)),g);r.position.z=0.55,c.add(i,r);let J=K(new Q.BoxGeometry(0.45,7.6,0.45)),V=new Q.InstancedMesh(J,g,6),N=new Q.Matrix4,D=new Q.Quaternion,q=new Q.Vector3,I=new Q.Vector3(1,1,1),M=new Q.Euler;[[-8.6,3.8,0.2],[8.6,3.8,0.2],[-12.4,3.8,3.5],[12.4,3.8,3.5],[-15.8,3.8,6.2],[15.8,3.8,6.2]].forEach((fQ,EQ)=>{D.identity(),q.set(fQ[0],fQ[1],fQ[2]),N.compose(q,D,I),V.setMatrixAt(EQ,N)}),V.instanceMatrix.needsUpdate=!0,c.add(V);let A=9,T=K(new Q.CylinderGeometry(0.36,0.42,0.72,16));T.rotateX(Math.PI*0.5);let f=new Q.InstancedMesh(T,g,A),b=K(new Q.CircleGeometry(0.31,16)),p=new Q.InstancedMesh(b,H,A),u=[];for(let fQ=0;fQ<A;fQ++){let EQ=0.2*Math.PI+fQ/(A-1)*0.6*Math.PI;u.push(EQ);let Z0=Math.cos(EQ)*8.15,oQ=Math.sin(EQ)*8.15;M.set(0.18,-Math.cos(EQ)*0.35,0),D.setFromEuler(M),q.set(Z0,oQ,0.62),N.compose(q,D,I),f.setMatrixAt(fQ,N),q.set(Z0,oQ,1),N.compose(q,D,I),p.setMatrixAt(fQ,N)}f.instanceMatrix.needsUpdate=!0,p.instanceMatrix.needsUpdate=!0,c.add(f,p);let JQ=K(new Q.PlaneGeometry(16.8,5.4)),YQ=K(new Q.ShaderMaterial({uniforms:{uAudioSpectrumTex:{value:P.cloudSpriteA},uSpectrumHead:{value:0},uEnergy:{value:0.35},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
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
}`})),v=new Q.Mesh(JQ,YQ);v.position.set(0,2.85,-2.6),c.add(v);let R=new Q.Group;R.position.set(0,4.15,-1.6),$.add(R);let l=new Q.Mesh(K(new Q.TorusGeometry(2.38,0.18,20,64)),g),a=new Q.Mesh(K(new Q.TorusGeometry(2.14,0.09,16,64)),_);a.position.z=0.24;let ZQ=new Q.Mesh(K(new Q.TorusGeometry(1.88,0.065,16,64)),g);ZQ.position.z=-0.22,R.add(l,a,ZQ);let QQ=K(new Q.CylinderGeometry(1.78,1.78,3.25,40,1,!1,-0.58,1.16)),FQ=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,side:Q.DoubleSide,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uFlux:{value:0.15},uCentroid:{value:0.45}},vertexShader:`varying vec3 vNormal;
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
}`})),$Q=new Q.Mesh(QQ,FQ);$Q.position.z=-0.95,$Q.renderOrder=7,R.add($Q);let LQ=K(new Q.PlaneGeometry(30,0.86)),wQ=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uSub:{value:0.25},uFlux:{value:0.15},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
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
}`})),kQ=new Q.Mesh(LQ,wQ);kQ.position.set(0,0,0.35),kQ.renderOrder=9,R.add(kQ);let gQ=new Q.Vector3(0,3.85,-3.5),mQ=new Q.Vector2(0.5,0.54);return{id:"anamorphic-rig",scaleTier:V0.TIER_1_MACRO,exposure:0.95,cameraConfig:{fov:44,near:0.2,far:360,minDist:10.4,maxDist:19.5,baseDist:13.4},bloom:{strength:0.32,radius:0.28,threshold:1.4},getSceneMetrics:()=>({heroType:"anamorphic-cinema-optical-stage",fresnelLamps:A,usesPlanarReflection:!0,usesVolumetricStrata:!0,usesAtmosphereSky:!0,usesDiegeticEq:!0}),preRender(fQ,EQ,{qualityTier:Z0,isSoftwareGl:oQ}){d.render(fQ,$,EQ,n,{qualityTier:Z0,isSoftwareGl:oQ})},update({ballistics:fQ,camera:EQ,yaw:Z0,pitch:oQ,aspect:W0,audioTextures:bQ,stageRig:PQ=0}){let WQ=O(W0,{heroHalfWidth:8.6,heroHalfHeight:4.8,vFovDeg:44,minDist:10.6,maxDist:18.8}),XQ=fQ.subEnergy??0,_Q=fQ.spectralFlux??0,TQ=fQ.energy??0,tQ=fQ.spectralCentroid??0.45,J0=PQ===1?1.24:PQ===2?1.15:PQ===3?0.85:1;if(bQ?.spectrumTex)YQ.uniforms.uAudioSpectrumTex.value=bQ.spectrumTex,YQ.uniforms.uSpectrumHead.value=bQ.spectrumHead??0;YQ.uniforms.uEnergy.value=TQ,YQ.uniforms.uCentroid.value=tQ,YQ.uniforms.uRigGain.value=J0,FQ.uniforms.uTime.value=fQ.simTime,FQ.uniforms.uEnergy.value=TQ,FQ.uniforms.uFlux.value=_Q,FQ.uniforms.uCentroid.value=tQ,wQ.uniforms.uTime.value=fQ.simTime,wQ.uniforms.uEnergy.value=TQ,wQ.uniforms.uSub.value=XQ,wQ.uniforms.uFlux.value=_Q,wQ.uniforms.uCentroid.value=tQ,wQ.uniforms.uRigGain.value=J0,H.color.setRGB((2+XQ*0.85+_Q*0.55)*J0,(1.38+XQ*0.55+_Q*0.42)*J0,(0.72+tQ*0.55)*J0),Z.intensity=(30+XQ*16+_Q*12)*J0,x.intensity=(22+TQ*14)*J0,k.intensity=(22+TQ*14)*J0,a.rotation.z=Math.sin(fQ.slowTime*0.45)*0.35,R.rotation.y=Math.sin(fQ.slowTime*0.24)*0.09,U.uniforms.uTime.value=fQ.simTime,U.uniforms.uAudioEnergy.value=0.4+TQ*0.75,S.uniforms.uTime.value=fQ.simTime,S.uniforms.uAudioEnergy.value=0.34+TQ*0.7,S.uniforms.uHighShimmer.value=_Q;let aQ=Math.sin(fQ.slowTime*0.18)*0.16+Z0*0.36,vQ=Math.cos(fQ.slowTime*0.14)*0.03+oQ*0.18,qQ=WQ.distance;EQ.position.set(Math.sin(aQ)*qQ*0.72+fQ.tremorX*0.3,3.45+vQ*1.4+Math.sin(fQ.slowTime*0.28)*0.12+fQ.tremorY*0.25,qQ-1.4),gQ.set(Math.sin(aQ)*0.6,3.85,-3.5),EQ.lookAt(gQ),EQ.updateMatrixWorld(),C.projectGodRayOrigin(EQ,mQ);let HQ=Number.isFinite(mQ.visibility)?mQ.visibility:1;return{godRayX:Number.isFinite(mQ.x)?mQ.x:0.5,godRayY:Number.isFinite(mQ.y)?mQ.y:0.56,godRayStrength:(0.16+_Q*0.2+XQ*0.1)*J0*HQ,godRayColor:6600959,godRayDecay:0.95,heatShimmer:0}},dispose(){Y.forEach((fQ)=>fQ.dispose?.())}}}function B($,P,X={}){let Y=[],K=(vQ)=>{if(vQ)Y.push(vQ);return vQ},W=dQ(314159),F=X.hdrFloatSupported!==!1;if($.background=new Q.Color(263952),$.fog=new Q.FogExp2(330262,0.017),P.envRT?.texture)$.environment=P.envRT.texture;let C=K(SQ({radius:320,sunDir:[0,0.3,-0.95],sunIntensity:0.18,sunDiscSize:0.01,turbidity:1.2,mieG:0.76,horizonHaze:0.24,horizonColor:662580,zenithTint:132364,alpenglowColor:1457242,alpenglowStrength:0.16,starIntensity:0.35,nightFloor:0.3}));$.add(C.mesh);let m=new Q.HemisphereLight(5683432,922656,1.05);$.add(m);let Z=new Q.PointLight(3201279,30,26,1.45);Z.position.set(0,4.15,0),$.add(Z);let x=new Q.PointLight(16753724,18,24,1.5);x.position.set(-6.5,4.2,2),$.add(x);let k=new Q.PointLight(16751672,16,24,1.5);k.position.set(6.5,4.2,-2),$.add(k);let d=K(pQ({yLevel:0,hdrFloatSupported:F,clipBias:0.008})),U=CQ({reflectionTexture:d.texture,textureMatrix:d.textureMatrix,normalMap:P.basalt.normalMap,roughnessMap:P.basalt.roughnessMap,mode:"wet-stone",rippleIntensity:0.05,reflectStrength:0.84,roughnessScale:0.15,distortion:0.004,baseColor:new Q.Color(461846),fogColor:new Q.Color(330262),fogDensity:0.017,accentLightPos:new Q.Vector3(0,4.15,0),accentLightColor:new Q.Color(2675967),secondLightColor:new Q.Color(16751672)});K(U.material);let h=K(new Q.PlaneGeometry(60,60,1,1));h.rotateX(-Math.PI*0.5);let n=new Q.Mesh(h,U.material);$.add(n);let S=K($0({type:"street-fog",noise3D:P.noise3D,blueNoise:P.blueNoise,center:[0,3.8,-14],size:[34,8,10],density:0.24,steps:18,sunDir:[0,0.3,-0.95],primaryColor:1068142,secondaryColor:3725567,accentColor:16753730,opacity:0.32,additive:!1}));$.add(S.mesh);let g=4.15,_=new Q.Group;_.position.set(-0.4,g,-0.4),$.add(_);let H=K(new Q.MeshStandardMaterial({color:2503234,normalMap:P.basalt.normalMap,normalScale:new Q.Vector2(0.24,0.24),roughness:0.28,metalness:0.88})),c=K(new Q.MeshStandardMaterial({color:13658932,normalMap:P.basalt.normalMap,normalScale:new Q.Vector2(0.36,0.36),roughness:0.24,metalness:0.92})),i=K(new Q.MeshStandardMaterial({color:15119958,roughness:0.22,metalness:0.94})),r=K(new Q.TorusGeometry(4.45,0.26,18,64));r.rotateX(Math.PI*0.5);let J=new Q.Mesh(r,c);J.position.y=2.45;let V=new Q.Mesh(r,c);V.position.y=-2.45,_.add(J,V);let N=new Q.Mesh(K(new Q.TorusGeometry(5.15,0.22,12,8)),H);N.rotation.x=Math.PI*0.5,N.position.y=-3.15,_.add(N);let D=K(new Q.CylinderGeometry(0.14,0.16,5.4,10)),q=new Q.InstancedMesh(D,H,6),I=K(new Q.CylinderGeometry(0.24,0.3,1.05,16)),M=new Q.InstancedMesh(I,i,6),G=new Q.Matrix4,A=new Q.Quaternion,T=new Q.Vector3,f=new Q.Vector3(1,1,1),b=new Q.Euler;for(let vQ=0;vQ<6;vQ++){let qQ=vQ/6*Math.PI*2;A.identity(),T.set(Math.cos(qQ)*4.85,-0.45,Math.sin(qQ)*4.85),G.compose(T,A,f),q.setMatrixAt(vQ,G)}q.instanceMatrix.needsUpdate=!0,[{pos:[5.2,0,0],rot:[0,0,Math.PI*0.5]},{pos:[-5.2,0,0],rot:[0,0,-Math.PI*0.5]},{pos:[0,3.35,0],rot:[0,0,0]},{pos:[0,-3.35,0],rot:[0,0,Math.PI]},{pos:[3.68,0,-3.68],rot:[0,Math.PI*0.25,Math.PI*0.5]},{pos:[-3.68,0,-3.68],rot:[0,-Math.PI*0.25,-Math.PI*0.5]}].forEach((vQ,qQ)=>{b.set(vQ.rot[0],vQ.rot[1],vQ.rot[2]),A.setFromEuler(b),T.set(vQ.pos[0],vQ.pos[1],vQ.pos[2]),G.compose(T,A,f),M.setMatrixAt(qQ,G)}),M.instanceMatrix.needsUpdate=!0,_.add(q,M);let u=K(new Q.CylinderGeometry(0.065,0.065,10.2,10,1,!0)),JQ=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,uniforms:{uTime:{value:0},uSub:{value:0.25},uFlux:{value:0.15}},vertexShader:`varying vec2 vUv;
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
}`})),YQ=new Q.InstancedMesh(u,JQ,3);[[0,0,Math.PI*0.5],[0,0,0],[Math.PI*0.5,0,0]].forEach((vQ,qQ)=>{b.set(vQ[0],vQ[1],vQ[2]),A.setFromEuler(b),T.set(0,0,0),f.set(1,qQ===1?0.66:1,1),G.compose(T,A,f),YQ.setMatrixAt(qQ,G)}),YQ.instanceMatrix.needsUpdate=!0,_.add(YQ);let v=12,R=12,l=6,a=v*R*l,ZQ=K(new Q.IcosahedronGeometry(0.066,2)),QQ=new Float32Array(a*4),FQ=[],$Q=0;for(let vQ=0;vQ<l;vQ++)for(let qQ=0;qQ<R;qQ++)for(let HQ=0;HQ<v;HQ++){let OQ=(HQ-(v-1)*0.5)*0.62,t=(vQ-(l-1)*0.5)*0.62,BQ=(qQ-(R-1)*0.5)*0.62,MQ=Math.min(1,Math.hypot(OQ,t*1.35,BQ)/4.4);QQ[$Q*4]=OQ,QQ[$Q*4+1]=t,QQ[$Q*4+2]=BQ,QQ[$Q*4+3]=MQ,FQ.push({gx:OQ,gy:t,gz:BQ,rN:MQ}),$Q++}ZQ.setAttribute("aAtomGrid",new Q.InstancedBufferAttribute(QQ,4));let LQ=K(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uEnergy:{value:0.35},uSub:{value:0.25},uFlux:{value:0.15},uCentroid:{value:0.45},uRigGain:{value:1},uAudioSpectrumTex:{value:P.cloudSpriteA},uSpectrumHead:{value:0}},vertexShader:`attribute vec4 aAtomGrid;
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
}`})),wQ=new Q.InstancedMesh(ZQ,LQ,a);for(let vQ=0;vQ<a;vQ++){let qQ=FQ[vQ];T.set(qQ.gx,qQ.gy,qQ.gz),A.identity(),f.set(1,1,1),G.compose(T,A,f),wQ.setMatrixAt(vQ,G)}wQ.instanceMatrix.needsUpdate=!0,_.add(wQ);let kQ=K(new Q.PlaneGeometry(7.8,7.8,112,112));kQ.rotateX(-Math.PI*0.5);let gQ=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,extensions:{derivatives:!0},uniforms:{uTime:{value:0},uEnergy:{value:0.35},uSub:{value:0.25},uFlux:{value:0.15},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`uniform float uTime;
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
}`})),mQ=new Q.Mesh(kQ,gQ);mQ.position.y=-1.65,_.add(mQ);let fQ=20000,EQ=K(new Q.BufferGeometry),Z0=new Float32Array(fQ*3),oQ=new Float32Array(fQ*3);for(let vQ=0;vQ<fQ;vQ++){let qQ=Math.max(0.00001,W()),HQ=W(),OQ=Math.sqrt(-2*Math.log(qQ))*Math.cos(2*Math.PI*HQ),t=Math.min(4.2,Math.abs(OQ)*1.15),BQ=W()*Math.PI*2,MQ=Math.acos(W()*2-1);Z0[vQ*3]=Math.sin(MQ)*Math.cos(BQ)*t,Z0[vQ*3+1]=Math.cos(MQ)*t*0.58,Z0[vQ*3+2]=Math.sin(MQ)*Math.sin(BQ)*t,oQ[vQ*3]=W()*Math.PI*2,oQ[vQ*3+1]=0.45+W()*0.85,oQ[vQ*3+2]=t/4.2}EQ.setAttribute("position",new Q.BufferAttribute(Z0,3)),EQ.setAttribute("aSeed",new Q.BufferAttribute(oQ,3));let W0=K(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uEnergy:{value:0.35},uFlux:{value:0.15},uPixelRatio:{value:1}},vertexShader:`attribute vec3 aSeed;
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
}`})),bQ=new Q.Points(EQ,W0);bQ.layers.set(zQ),_.add(bQ);let PQ=X.renderer?K(new DQ(X.renderer,{phosphor:"P31",traceMode:AQ.DUAL_TRACE,fboSize:512,segments:256,gain:1.15})):null,WQ=K(new Q.MeshStandardMaterial({color:1581616,roughness:0.6,metalness:0.32})),XQ=new Q.Group;XQ.position.set(3.95,0.92,1.85),XQ.rotation.y=-0.44,$.add(XQ);let _Q=new Q.Mesh(K(new Q.BoxGeometry(2.55,1.66,1.24)),WQ),TQ=new Q.Mesh(K(new Q.BoxGeometry(2.24,1.34,0.14)),i);TQ.position.set(0,0.04,0.6);let tQ=K(new Q.MeshBasicMaterial({map:PQ?PQ.texture:P.cloudSpriteA,color:new Q.Color(1.22,1.32,1.25)})),J0=new Q.Mesh(K(new Q.PlaneGeometry(2.04,1.14)),tQ);J0.position.set(0,0.04,0.68),XQ.add(_Q,TQ,J0);let aQ=new Q.Vector3(0.45,3.6,-0.3);return{id:"bose-einstein",scaleTier:V0.TIER_1_MACRO,exposure:0.96,cameraConfig:{fov:44,near:0.2,far:360,minDist:12.6,maxDist:21,baseDist:14.6},bloom:{strength:0.3,radius:0.26,threshold:1.38},getBeamTexture:()=>PQ?PQ.texture:null,getSceneMetrics:()=>({heroType:"bose-einstein-optical-lattice",latticeAtoms:a,quantumParticles:fQ,usesPlanarReflection:!0,usesCrtBeamEngine:Boolean(PQ),usesVolumetricStrata:!0,usesAtmosphereSky:!0,usesDiegeticEq:!0,beamTelemetry:PQ?PQ.getTelemetry():null}),warmup(vQ,qQ=42,HQ,OQ={}){if(!PQ||!vQ||!OQ.audioTextures?.scopeWaveTex)return;PQ.warmup(vQ,Math.min(48,Math.max(24,qQ)),{scopeWaveTex:OQ.audioTextures.scopeWaveTex,uploadAudioStep:OQ.uploadAudioStep,audioData:HQ,decayMul:1})},preRender(vQ,qQ,{qualityTier:HQ,isSoftwareGl:OQ,dt:t=0.016666666666666666,time:BQ=0,audioTextures:MQ,ballistics:VQ,phosphorDecayMul:yQ=1}){if(PQ&&MQ?.scopeWaveTex)PQ.step(vQ,{scopeWaveTex:MQ.scopeWaveTex,dt:t,time:BQ,energy:VQ?.energy??0.45,flux:VQ?.spectralFlux??0.12,idleBlend:VQ?.idleBlend??0,decayMul:yQ,sweepPhase:BQ}),tQ.map=PQ.texture;d.render(vQ,$,qQ,n,{qualityTier:HQ,isSoftwareGl:OQ})},update({ballistics:vQ,camera:qQ,yaw:HQ,pitch:OQ,aspect:t,pixelRatio:BQ,audioTextures:MQ,stageRig:VQ=0}){let yQ=O(t,{heroHalfWidth:8.2,heroHalfHeight:5.35,vFovDeg:44,minDist:12.6,maxDist:20.6}),hQ=vQ.subEnergy??0,w=vQ.spectralFlux??0,s=vQ.energy??0,uQ=vQ.spectralCentroid??0.45,iQ=VQ===1?1.24:VQ===2?1.15:VQ===3?0.85:1;if(MQ?.spectrumTex)LQ.uniforms.uAudioSpectrumTex.value=MQ.spectrumTex,LQ.uniforms.uSpectrumHead.value=MQ.spectrumHead??0;LQ.uniforms.uTime.value=vQ.simTime,LQ.uniforms.uEnergy.value=s,LQ.uniforms.uSub.value=hQ,LQ.uniforms.uFlux.value=w,LQ.uniforms.uCentroid.value=uQ,LQ.uniforms.uRigGain.value=iQ,gQ.uniforms.uTime.value=vQ.simTime,gQ.uniforms.uEnergy.value=s,gQ.uniforms.uSub.value=hQ,gQ.uniforms.uFlux.value=w,gQ.uniforms.uCentroid.value=uQ,gQ.uniforms.uRigGain.value=iQ,JQ.uniforms.uTime.value=vQ.simTime,JQ.uniforms.uSub.value=hQ,JQ.uniforms.uFlux.value=w,W0.uniforms.uTime.value=vQ.simTime,W0.uniforms.uEnergy.value=s,W0.uniforms.uFlux.value=w,W0.uniforms.uPixelRatio.value=BQ||1,wQ.rotation.y=vQ.slowTime*0.18,bQ.rotation.y=vQ.slowTime*0.14,Z.intensity=(26+hQ*18+w*10)*iQ,U.uniforms.uTime.value=vQ.simTime,U.uniforms.uAudioEnergy.value=0.36+s*0.72,S.uniforms.uTime.value=vQ.simTime,S.uniforms.uAudioEnergy.value=0.32+s*0.65,S.uniforms.uHighShimmer.value=w;let cQ=Math.sin(vQ.slowTime*0.18)*0.18+HQ*0.42,jQ=0.18+Math.cos(vQ.slowTime*0.15)*0.03+OQ*0.18,RQ=yQ.distance;return qQ.position.set(0.65+Math.sin(cQ)*Math.cos(jQ)*RQ+vQ.tremorX*0.25,3.25+Math.sin(jQ)*RQ*0.65+vQ.tremorY*0.2,Math.cos(cQ)*Math.cos(jQ)*RQ),aQ.set(0.35,3.55,-0.35),qQ.lookAt(aQ),{godRayX:0.47,godRayY:0.56,godRayStrength:(0.06+w*0.08+hQ*0.04)*iQ,godRayColor:4776191,godRayDecay:0.93,heatShimmer:0}},dispose(){Y.forEach((vQ)=>vQ.dispose?.())}}}return Object.assign({},{buildFerrofluidCrownScene:j.buildFerrofluidCrownScene,buildTeslaPlasmaScene:j.buildTeslaPlasmaScene},{computeRelativisticDopplerFactor:xQ,computeRosensweigHeight:E,computeTeslaArcPoint:y,computeAnamorphicStreakProfile:e,computeOpticalLatticePotential:KQ,computeBatch4CameraFraming:O,buildGargantuaAccretionScene:L,buildAnamorphicRigScene:z,buildBoseEinsteinScene:B})}();if(!IQ["cinema-scenes-batch5.js"])IQ["cinema-scenes-batch5.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{createAtmosphereSky:nQ}=IQ["atmosphere-sky.js"],{createPlanarReflection:SQ,createWetSurfaceMaterial:pQ,REFLECTION_EXCLUDE_LAYER:CQ}=IQ["planar-reflection.js"],{createVolumetricStrataLayer:zQ}=IQ["volumetric-strata.js"],{CrtBeamEngine:$0,TRACE_MODES:Y0}=IQ["crt-beam-engine.js"];function sQ(L){let j=L>>>0;return function z(){j|=0,j=j+1831565813|0;let B=Math.imul(j^j>>>15,1|j);return B=B+Math.imul(B^B>>>7,61|B)^B,((B^B>>>14)>>>0)/4294967296}}function DQ(L=0.5,j=0,z=12,B=0.5){let $=Math.max(0,Math.min(1.15,Number(L)||0)),P=Math.max(4,Math.round(Number(z)||12)),X=Math.max(0,Math.min(2,Number(B)||0)),Y=Math.PI*2/P,F=Math.abs((j%Y+Y)%Y-Y*0.5)*Math.max(0.18,$)<0.022&&$>0.14,C=Math.abs($-0.18)<0.026||Math.abs($-0.54)<0.028||Math.abs($-0.88)<0.032||$>0.985,m=F||C?1:0,Z=0.45+0.55*$+(m>0.5?6:0),x=Math.floor((j%(Math.PI*2)+Math.PI*2)%(Math.PI*2)/Y)%4,d=[[0.18,1.85,1.55],[1.75,0.92,0.14],[0.12,0.56,2.05],[1.6,0.24,0.88]][x],U=(1-m)*(0.72+X*0.78),h=Math.exp(-d[0]*Z)*U,n=Math.exp(-d[1]*Z)*U,S=Math.exp(-d[2]*Z)*U;return{transmittance:Math.max(0,Math.min(2.5,0.2126*h+0.7152*n+0.0722*S)),stoneMask:m,color:{r:h,g:n,b:S}}}function AQ(L=0,j=0.5,z=0,B=0.5){let $=Number(L)||0,P=Number(j)||0,X=Number(z)||0,Y=Math.max(0,Math.min(2,Number(B)||0)),K=Math.sin(P)*Math.sin(P)*Math.cos(P)*Math.cos(3*$-X*1.15),W=(63*Math.pow(Math.cos(P),5)-70*Math.pow(Math.cos(P),3)+15*Math.cos(P))*0.08*Math.sin(X*0.85),F=Math.cos(P*6-X*1.8)*Math.sin($*4+X*0.65)*0.28,C=(0.22+Y*0.42)*(K*0.85+W*0.55+F),m=($*3+P*5-X*1.4)%(Math.PI*2),Z=Math.abs(Math.cos(P)),x=0.08+0.92*Math.pow(Math.max(0,1-Z),3.2);return{amplitude:C,phase:m,fresnelGain:x}}function dQ(L=0,j=0.86,z=0.045){let B=Math.max(0,Number(L)||0),$=Math.max(0.1,Math.min(0.99,Number(j)||0.86)),P=Math.max(0,Math.min(0.4,Number(z)||0.045)),X=Math.pow($,B),Y=X*Math.exp(-P*1.45*B),K=X*Math.exp(-P*0.72*B),W=X*Math.exp(-P*0.55*B);return{luminance:0.2126*Y+0.7152*K+0.0722*W,rGain:Y,gGain:K,bGain:W}}function xQ(L=0.5,j=0,z=0,B=0.5,$=0.2){let P=Math.max(0,Math.min(1,Number(L)||0)),X=Number(j)||0,Y=Number(z)||0,K=Math.max(0,Math.min(2,Number(B)||0)),W=Math.max(0,Math.min(2,Number($)||0)),F=P*5.8-Y*1.45,C=Math.cos(F)*Math.exp(-P*0.45),m=Math.sin(X*3-P*3.2-Y*0.95)*(0.35+P*0.55),Z=(1-P*P)*(0.28+K*0.58),x=(0.45+K*0.62)*C+(0.26+W*0.34)*m+Z,k=-Math.sin(F)*1.45-Math.cos(X*3-P*3.2-Y*0.95)*0.95,d=Math.max(0.18,Math.min(2.4,0.55+K*0.92+Math.max(0,C)*0.38+W*0.25));return{yOffset:x,velocityHint:k,filamentGlow:d}}function E(L=0.5,j=0,z=0,B=0.5){let $=Math.max(0,Math.min(1,Number(L)||0)),P=Number(j)||0,X=Number(z)||0,Y=Math.max(0,Math.min(2,Number(B)||0)),K=(m,Z,x)=>{let k=Math.max(0,Math.min(1,(x-m)/Math.max(0.00001,Z-m)));return k*k*(3-2*k)},W=K(0,0.085,$)*K(0,0.085,1-$),F=1+(0.04+Y*0.09)*Math.sin($*14-X*5.2+P*1.7);return{radiance:W*(0.62+Y*0.95)*F,cathodeMask:W,ionizationRipple:F}}function y(L=1.7777777777777777,{heroHalfWidth:j=6.8,heroHalfHeight:z=4.2,vFovDeg:B=46,minDist:$=9,maxDist:P=26}={}){let X=Math.max(0.75,Math.min(4.2,Number(L)||1.7777777777777777)),Y=B*0.5*Math.PI/180,K=Math.tan(Y),W=K*X,F=z/Math.max(0.15,K),C=j/Math.max(0.15,W),m=Math.max($,Math.min(P,Math.max(F,C)));return{aspect:X,distance:m,tanV:K,tanH:W}}function e(L,j,z={}){let B=[],$=(jQ)=>{if(jQ)B.push(jQ);return jQ},P=z.hdrFloatSupported!==!1,X=sQ(50101);if(L.background=new Q.Color(395279),L.fog=new Q.FogExp2(461330,0.018),j.envRT?.texture)L.environment=j.envRT.texture;let Y=$(nQ({preset:"alpenglow",sunElevationDeg:11.5,sunAzimuthDeg:180,turbidity:3.4,rayleigh:1.5,mieCoefficient:0.0085,exposure:0.55}));L.add(Y.mesh);let K=new Q.HemisphereLight(5930168,1709072,0.85);L.add(K);let W=new Q.DirectionalLight(16757844,2.35);W.position.set(0,9,-14),L.add(W);let F=new Q.PointLight(16751672,36,26,1.45);F.position.set(0,6.2,-5.2),L.add(F);let C=new Q.PointLight(3831551,18,20,1.5);C.position.set(-5.5,4.4,-2.5),L.add(C);let m=new Q.PointLight(14697050,18,20,1.5);m.position.set(5.5,4.4,-2.5),L.add(m);let Z=$(SQ({yLevel:0,hdrFloatSupported:P,clipBias:0.01})),x=pQ({reflectionTexture:Z.texture,textureMatrix:Z.textureMatrix,normalMap:j.basalt.normalMap,roughnessMap:j.basalt.roughnessMap,mode:"wet-stone",rippleIntensity:0.05,reflectStrength:0.78,roughnessScale:0.24,distortion:0.004,baseColor:new Q.Color(790036),fogColor:new Q.Color(461330),fogDensity:0.018,accentLightPos:new Q.Vector3(0,6.2,-7.2),accentLightColor:new Q.Color(16755268),secondLightColor:new Q.Color(3305215)});$(x.material);let k=$(new Q.PlaneGeometry(66,66,1,1));k.rotateX(-Math.PI*0.5);let d=new Q.Mesh(k,x.material);L.add(d);let U=$(zQ({type:"street-fog",noise3D:j.noise3D,blueNoise:j.blueNoise,center:[0,5.2,-16.5],size:[30,14,10],density:0.2,steps:18,colorA:new Q.Color(2902658),colorB:new Q.Color(16753736)}));L.add(U.mesh);let h=$(new Q.MeshStandardMaterial({color:2499884,roughness:0.86,metalness:0.04,normalMap:j.basalt.normalMap,normalScale:new Q.Vector2(0.24,0.24),roughnessMap:j.basalt.roughnessMap})),n=$(new Q.MeshStandardMaterial({color:1250330,roughness:0.74,metalness:0.14,normalMap:j.basalt.normalMap,normalScale:new Q.Vector2(0.22,0.22)})),S=$(new Q.MeshStandardMaterial({color:13146698,roughness:0.28,metalness:0.88})),g=$(new Q.MeshStandardMaterial({color:1579552,roughness:0.48,metalness:0.78})),_=$(new Q.MeshStandardMaterial({color:14208440,roughness:0.65,metalness:0.02,emissive:new Q.Color(3809288),emissiveIntensity:0.35})),H=5.65,c=-7.6,i=4.25,r=new Q.Shape;r.moveTo(-17,0),r.lineTo(17,0),r.lineTo(17,13.5),r.lineTo(-17,13.5),r.closePath();let J=new Q.Path;J.absarc(0,H,i+0.12,0,Math.PI*2,!0),r.holes.push(J);let V=$(new Q.ExtrudeGeometry(r,{depth:1.15,bevelEnabled:!0,bevelThickness:0.1,bevelSize:0.08,bevelSegments:2,curveSegments:64})),N=V.attributes.position,D=V.attributes.uv;for(let jQ=0;jQ<N.count;jQ++)D.setXY(jQ,N.getX(jQ)*0.14,N.getY(jQ)*0.14);D.needsUpdate=!0;let q=new Q.Mesh(V,h);q.position.set(0,0,c-0.55),L.add(q);let I=new Q.Group;I.position.set(0,H,c+0.18),L.add(I);let M=new Q.Mesh($(new Q.TorusGeometry(i+0.14,0.26,16,64)),h),G=new Q.Mesh($(new Q.TorusGeometry(i-0.08,0.065,12,64)),S);G.position.z=0.2;let A=new Q.Mesh($(new Q.TorusGeometry(i*0.56,0.11,12,48)),n);A.position.z=0.12;let T=new Q.Mesh($(new Q.TorusGeometry(i*0.21,0.11,12,36)),n);T.position.z=0.14,I.add(M,G,A,T);let f=12,b=$(new Q.BoxGeometry(0.11,i*1.96,0.24)),p=new Q.InstancedMesh(b,n,f/2),u=$(new Q.TorusGeometry(0.46,0.068,10,24)),JQ=new Q.InstancedMesh(u,n,f),YQ=$(new Q.OctahedronGeometry(0.16,0)),v=new Q.InstancedMesh(YQ,S,f),R=new Q.Matrix4,l=new Q.Quaternion,a=new Q.Vector3,ZQ=new Q.Vector3(1,1,1),QQ=new Q.Euler;for(let jQ=0;jQ<f/2;jQ++){let RQ=jQ/(f/2)*Math.PI;QQ.set(0,0,RQ),l.setFromEuler(QQ),a.set(0,0,0.12),R.compose(a,l,ZQ),p.setMatrixAt(jQ,R)}for(let jQ=0;jQ<f;jQ++){let RQ=(jQ+0.5)/f*Math.PI*2,Q0=i*0.77;l.identity(),a.set(Math.cos(RQ)*Q0,Math.sin(RQ)*Q0,0.12),R.compose(a,l,ZQ),JQ.setMatrixAt(jQ,R);let lQ=i*0.56;a.set(Math.cos(RQ)*lQ,Math.sin(RQ)*lQ,0.19),R.compose(a,l,ZQ),v.setMatrixAt(jQ,R)}p.instanceMatrix.needsUpdate=!0,JQ.instanceMatrix.needsUpdate=!0,v.instanceMatrix.needsUpdate=!0,I.add(p,JQ,v);let FQ=$(new Q.ShaderMaterial({side:Q.FrontSide,uniforms:{uTime:{value:0},uEnergy:{value:0.5},uSub:{value:0.35},uFlux:{value:0.2},uCentroid:{value:0.45},uRigGain:{value:1},uAudioSpectrumTex:{value:j.noiseLut},uSpectrumHead:{value:0}},vertexShader:`varying vec2 vUv;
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
}`})),$Q=new Q.Mesh($(new Q.CircleGeometry(i,64)),FQ);$Q.position.z=-0.02,I.add($Q);let LQ=new Q.Group;L.add(LQ);let wQ=[-7.6,7.6,-11.4,11.4,-7.6,7.6],kQ=[-4.2,-4.2,-1,-1,2.2,2.2],gQ=$(new Q.CylinderGeometry(0.48,0.56,12.6,16)),mQ=$(new Q.BoxGeometry(1.45,0.65,1.45)),fQ=$(new Q.CylinderGeometry(0.76,0.5,0.62,12)),EQ=$(new Q.CylinderGeometry(0.16,0.16,12.2,8)),Z0=new Q.InstancedMesh(gQ,h,wQ.length),oQ=new Q.InstancedMesh(mQ,h,wQ.length),W0=new Q.InstancedMesh(fQ,n,wQ.length),bQ=new Q.InstancedMesh(EQ,n,wQ.length*4);for(let jQ=0;jQ<wQ.length;jQ++){let RQ=wQ[jQ],Q0=kQ[jQ];l.identity(),a.set(RQ,6.4,Q0),R.compose(a,l,ZQ),Z0.setMatrixAt(jQ,R),a.set(RQ,0.325,Q0),R.compose(a,l,ZQ),oQ.setMatrixAt(jQ,R),a.set(RQ,11.2,Q0),R.compose(a,l,ZQ),W0.setMatrixAt(jQ,R);for(let lQ=0;lQ<4;lQ++){let eQ=lQ/4*Math.PI*2+Math.PI/4;a.set(RQ+Math.cos(eQ)*0.5,6.2,Q0+Math.sin(eQ)*0.5),R.compose(a,l,ZQ),bQ.setMatrixAt(jQ*4+lQ,R)}}Z0.instanceMatrix.needsUpdate=!0,oQ.instanceMatrix.needsUpdate=!0,W0.instanceMatrix.needsUpdate=!0,bQ.instanceMatrix.needsUpdate=!0,LQ.add(Z0,oQ,W0,bQ);for(let jQ of[-4.2,2.2]){let RQ=new Q.Mesh($(new Q.TorusGeometry(7.6,0.32,12,48,Math.PI)),h);RQ.position.set(0,10.6,jQ),LQ.add(RQ)}let PQ=[[-4.9,-2.6],[4.9,-2.6],[-8.6,0.4],[8.6,0.4]],WQ=[],XQ=$(new Q.MeshBasicMaterial({color:new Q.Color(2.4,1.45,0.42)})),_Q=$(new Q.CylinderGeometry(0.055,0.085,2.2,10)),TQ=$(new Q.CylinderGeometry(0.32,0.48,0.24,12)),tQ=$(new Q.BoxGeometry(0.95,0.05,0.06)),J0=$(new Q.CylinderGeometry(0.042,0.046,0.38,10)),aQ=$(new Q.ConeGeometry(0.045,0.16,8));for(let[jQ,RQ]of PQ){let Q0=new Q.Group;Q0.position.set(jQ,0,RQ);let lQ=new Q.Mesh(TQ,g);lQ.position.y=0.12;let eQ=new Q.Mesh(_Q,g);eQ.position.y=1.22;let C0=new Q.Mesh(tQ,S);C0.position.y=2.3,Q0.add(lQ,eQ,C0);for(let F0=-1;F0<=1;F0++){let N0=new Q.Mesh(J0,_);N0.position.set(F0*0.36,2.5,0);let w0=new Q.Mesh(aQ,XQ);w0.position.set(F0*0.36,2.76,0),Q0.add(N0,w0),WQ.push({mesh:w0,phase:X()*Math.PI*2})}L.add(Q0)}let vQ=12,qQ=$(new Q.CylinderGeometry(0.32,1.38,11.5,16,1,!0)),HQ=$(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,uniforms:{uTime:{value:0},uEnergy:{value:0.5},uFlux:{value:0.2},uRigGain:{value:1}},vertexShader:`attribute vec3 aColor;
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
}`})),OQ=new Float32Array(vQ*3),t=new Float32Array(vQ),BQ=[[1.35,0.32,0.36],[0.28,0.62,1.45],[1.45,0.92,0.3],[0.24,1.08,0.68]],MQ=new Q.InstancedMesh(qQ,HQ,vQ);MQ.layers.set(CQ);for(let jQ=0;jQ<vQ;jQ++){let RQ=jQ/vQ*Math.PI*2,Q0=Math.cos(RQ)*(i*0.56),lQ=H+Math.sin(RQ)*(i*0.52),eQ=new Q.Vector3(Q0,lQ,c+0.5),C0=new Q.Vector3(Q0*1.35,0.1,c+9.2),F0=eQ.clone().add(C0).multiplyScalar(0.5),N0=C0.clone().sub(eQ).normalize();l.setFromUnitVectors(new Q.Vector3(0,-1,0),N0),R.compose(F0,l,ZQ),MQ.setMatrixAt(jQ,R);let w0=BQ[jQ%BQ.length];OQ[jQ*3]=w0[0],OQ[jQ*3+1]=w0[1],OQ[jQ*3+2]=w0[2],t[jQ]=jQ*0.95}qQ.setAttribute("aColor",new Q.InstancedBufferAttribute(OQ,3)),qQ.setAttribute("aPhase",new Q.InstancedBufferAttribute(t,1)),MQ.instanceMatrix.needsUpdate=!0,L.add(MQ);let VQ=4500,yQ=$(new Q.BufferGeometry),hQ=new Float32Array(VQ*3),w=new Float32Array(VQ*3);for(let jQ=0;jQ<VQ;jQ++)hQ[jQ*3]=(X()-0.5)*16,hQ[jQ*3+1]=0.4+X()*9.5,hQ[jQ*3+2]=c+0.8+X()*11.5,w[jQ*3]=X()*Math.PI*2,w[jQ*3+1]=0.4+X()*0.9,w[jQ*3+2]=X();yQ.setAttribute("position",new Q.BufferAttribute(hQ,3)),yQ.setAttribute("aSeed",new Q.BufferAttribute(w,3));let s=$(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uFlux:{value:0.2},uPixelRatio:{value:1}},vertexShader:`attribute vec3 aSeed;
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
}`})),uQ=new Q.Points(yQ,s);uQ.layers.set(CQ),L.add(uQ);let iQ=new Q.Vector3(0,4.85,c),cQ={x:0.5,y:0.62,visibility:1};return{id:"cathedral-rose",scaleTier:V0.TIER_1_COSMIC,exposure:0.96,cameraConfig:{fov:46,near:0.2,far:300,minDist:14.5,maxDist:25.5,baseDist:18.8},bloom:{strength:0.3,radius:0.28,threshold:1.38},getSceneMetrics:()=>({heroType:"cathedral-rose-window",rosettePetals:f,causticShafts:vQ,incenseMotes:VQ,usesPlanarReflection:!0,usesAtmosphereSky:!0,usesVolumetricStrata:!0,usesDiegeticEq:!0}),preRender(jQ,RQ,{qualityTier:Q0,isSoftwareGl:lQ}){Z.render(jQ,L,RQ,d,{qualityTier:Q0,isSoftwareGl:lQ})},update({ballistics:jQ,camera:RQ,yaw:Q0,pitch:lQ,aspect:eQ,pixelRatio:C0,audioTextures:F0,stageRig:N0=0}){let w0=y(eQ,{heroHalfWidth:8.8,heroHalfHeight:6.8,vFovDeg:46,minDist:16.8,maxDist:24.8}),NQ=jQ.subEnergy??0,rQ=jQ.spectralFlux??0,D0=jQ.energy??0,X0=jQ.spectralCentroid??0.45,U0=N0===1?1.22:N0===2?1.14:N0===3?0.84:1;if(F0?.spectrumTex)FQ.uniforms.uAudioSpectrumTex.value=F0.spectrumTex,FQ.uniforms.uSpectrumHead.value=F0.spectrumHead??0;FQ.uniforms.uTime.value=jQ.simTime,FQ.uniforms.uEnergy.value=D0,FQ.uniforms.uSub.value=NQ,FQ.uniforms.uFlux.value=rQ,FQ.uniforms.uCentroid.value=X0,FQ.uniforms.uRigGain.value=U0,HQ.uniforms.uTime.value=jQ.simTime,HQ.uniforms.uEnergy.value=D0,HQ.uniforms.uFlux.value=rQ,HQ.uniforms.uRigGain.value=U0,s.uniforms.uTime.value=jQ.simTime,s.uniforms.uFlux.value=rQ,s.uniforms.uPixelRatio.value=C0||1,F.intensity=(32+NQ*18+D0*14)*U0,C.intensity=(16+X0*12+D0*8)*U0,m.intensity=(16+NQ*12+D0*8)*U0;for(let L0=0;L0<WQ.length;L0++){let B0=WQ[L0],GQ=0.85+0.22*Math.sin(jQ.simTime*8.5+B0.phase);B0.mesh.scale.set(0.92+0.1*GQ,GQ,0.92+0.1*GQ)}x.uniforms.uTime.value=jQ.simTime,x.uniforms.uAudioEnergy.value=0.36+D0*0.68,U.uniforms.uTime.value=jQ.simTime,U.uniforms.uAudioEnergy.value=0.3+D0*0.65,U.uniforms.uHighShimmer.value=rQ;let P0=Math.sin(jQ.slowTime*0.14)*0.12+Q0*0.32,A0=Math.cos(jQ.slowTime*0.12)*0.03+lQ*0.16,v0=w0.distance;return RQ.position.set(Math.sin(P0)*v0*0.28+jQ.tremorX*0.22,3.2+A0*1.1+Math.sin(jQ.slowTime*0.22)*0.08+jQ.tremorY*0.16,c+v0),iQ.set(Math.sin(P0)*0.3,4.35,c),RQ.lookAt(iQ),RQ.updateMatrixWorld(),Y.projectGodRayOrigin(RQ,cQ),{godRayX:0.5+Math.sin(P0)*0.03,godRayY:0.58,godRayStrength:(0.06+NQ*0.05+rQ*0.04)*U0,godRayColor:16759912,godRayDecay:0.935,heatShimmer:0}},dispose(){B.forEach((jQ)=>jQ.dispose?.())}}}function KQ(L,j,z={}){let B=[],$=(t)=>{if(t)B.push(t);return t},P=z.hdrFloatSupported!==!1,X=sQ(50202);if(L.background=new Q.Color(263950),L.fog=new Q.FogExp2(330002,0.017),j.envRT?.texture)L.environment=j.envRT.texture;let Y=new Q.HemisphereLight(5949695,1446416,0.88);L.add(Y);let K=new Q.PointLight(2676479,40,26,1.45);K.position.set(0,4.6,1.5),L.add(K);let W=new Q.PointLight(16750136,22,22,1.5);W.position.set(-6.8,6.2,-1),L.add(W);let F=new Q.PointLight(16750136,22,22,1.5);F.position.set(6.8,6.2,-1),L.add(F);let C=$(SQ({yLevel:0,hdrFloatSupported:P,clipBias:0.01})),m=pQ({reflectionTexture:C.texture,textureMatrix:C.textureMatrix,normalMap:j.basalt.normalMap,roughnessMap:j.basalt.roughnessMap,mode:"wet-stone",rippleIntensity:0.04,reflectStrength:0.86,roughnessScale:0.14,distortion:0.003,baseColor:new Q.Color(461330),fogColor:new Q.Color(330002),fogDensity:0.017,accentLightPos:new Q.Vector3(0,4.4,0),accentLightColor:new Q.Color(2545919),secondLightColor:new Q.Color(16750136)});$(m.material);let Z=$(new Q.PlaneGeometry(66,66,1,1));Z.rotateX(-Math.PI*0.5);let x=new Q.Mesh(Z,m.material);L.add(x);let k=$(zQ({type:"street-fog",noise3D:j.noise3D,blueNoise:j.blueNoise,center:[0,4.6,-15.5],size:[34,14,10],density:0.22,steps:18,colorA:new Q.Color(1460868),colorB:new Q.Color(3197183)}));L.add(k.mesh);let d=$(new Q.MeshStandardMaterial({color:1448484,roughness:0.44,metalness:0.82})),U=$(new Q.MeshStandardMaterial({color:3950682,roughness:0.26,metalness:0.9})),h=$(new Q.MeshStandardMaterial({color:13670982,roughness:0.24,metalness:0.92})),n=$(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uEnergy:{value:0.5}},vertexShader:`varying vec2 vUv;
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
}`})),S=$(new Q.MeshBasicMaterial({color:new Q.Color(1.65,1.05,0.42)})),g=new Q.Group;L.add(g);let _=new Q.Mesh($(new Q.CylinderGeometry(3.85,4.25,0.36,6)),d);_.position.y=0.18;let H=new Q.Mesh($(new Q.CylinderGeometry(3.1,3.4,0.34,6)),U);H.position.y=0.52;let c=new Q.Mesh($(new Q.TorusGeometry(2.65,0.08,12,36)),h);c.rotation.x=Math.PI*0.5,c.position.y=0.72;let i=$(new Q.CircleGeometry(2.25,48));i.rotateX(-Math.PI*0.5);let r=new Q.Mesh(i,n);r.position.y=0.715,g.add(_,H,c,r);let J=12,V=$(new Q.CylinderGeometry(0.16,0.22,0.26,12)),N=new Q.InstancedMesh(V,U,J),D=new Q.Matrix4,q=new Q.Quaternion,I=new Q.Vector3,M=new Q.Vector3(1,1,1),G=new Q.Euler;for(let t=0;t<J;t++){let BQ=t/J*Math.PI*2;q.identity(),I.set(Math.cos(BQ)*3.05,0.76,Math.sin(BQ)*3.05),D.compose(I,q,M),N.setMatrixAt(t,D)}N.instanceMatrix.needsUpdate=!0,g.add(N);let A=new Q.Group;L.add(A);let T=new Q.Mesh($(new Q.BoxGeometry(16.6,0.24,0.52)),d);T.position.set(0,7.65,-2.2);let f=new Q.Mesh($(new Q.BoxGeometry(16.6,0.2,0.52)),d);f.position.set(0,7.05,-2.2),A.add(T,f);for(let t of[-7.8,7.8,-11.8,11.8]){let BQ=new Q.Mesh($(new Q.BoxGeometry(0.42,7.9,0.42)),d);BQ.position.set(t,3.95,t===-11.8||t===11.8?-0.8:-2.2);let MQ=new Q.Mesh($(new Q.BoxGeometry(1.1,0.24,1.1)),U);MQ.position.set(t,0.12,BQ.position.z),A.add(BQ,MQ)}let b=10,p=$(new Q.CylinderGeometry(0.2,0.26,0.42,12)),u=new Q.InstancedMesh(p,U,b),JQ=$(new Q.CircleGeometry(0.19,12)),YQ=new Q.InstancedMesh(JQ,S,b),v=$(new Q.CylinderGeometry(0.14,1.25,9.2,16,1,!0));v.translate(0,-4.6,0);let R=$(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.DoubleSide,uniforms:{uEnergy:{value:0.5},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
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
}`})),l=new Q.InstancedMesh(v,R,b);l.layers.set(CQ);let a=[];for(let t=0;t<b;t++){let BQ=-6.8+t/(b-1)*13.6;a.push(BQ),q.identity(),I.set(BQ,6.82,-2.2),D.compose(I,q,M),u.setMatrixAt(t,D),G.set(Math.PI*0.5,0,0),q.setFromEuler(G),I.set(BQ,6.6,-2.2),D.compose(I,q,M),YQ.setMatrixAt(t,D)}u.instanceMatrix.needsUpdate=!0,YQ.instanceMatrix.needsUpdate=!0,A.add(u,YQ,l);let ZQ=$(new Q.ShaderMaterial({uniforms:{uAudioSpectrumTex:{value:j.noiseLut},uSpectrumHead:{value:0},uEnergy:{value:0.5},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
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
}`})),QQ=$(new Q.CylinderGeometry(11.8,11.8,5.4,48,1,!0,Math.PI*0.74,Math.PI*0.52));QQ.scale(-1,1,1);let FQ=new Q.Mesh(QQ,ZQ);FQ.position.set(0,3.1,3.6),L.add(FQ);let $Q=3.65,LQ=new Q.Group;LQ.position.set(0,$Q,0),L.add(LQ);let wQ=$(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,side:Q.FrontSide,uniforms:{uTime:{value:0},uSub:{value:0.35},uFlux:{value:0.2},uEnergy:{value:0.5},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`uniform float uTime;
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
}`})),kQ=new Q.Mesh($(new Q.SphereGeometry(1.72,64,42)),wQ);LQ.add(kQ);let gQ=$(new Q.EdgesGeometry($(new Q.IcosahedronGeometry(2.12,1)))),mQ=$(new Q.LineBasicMaterial({color:new Q.Color(0.55,1.55,1.95),transparent:!0,opacity:0.68})),fQ=new Q.LineSegments(gQ,mQ),EQ=new Q.Mesh($(new Q.TorusGeometry(2.42,0.035,10,64)),h),Z0=new Q.Mesh($(new Q.TorusGeometry(2.64,0.028,10,64)),U);Z0.rotation.x=Math.PI*0.35,LQ.add(fQ,EQ,Z0);let oQ=16000,W0=$(new Q.BufferGeometry),bQ=new Float32Array(oQ*3),PQ=new Float32Array(oQ*3);for(let t=0;t<oQ;t++){let BQ=X()*2-1,MQ=X()*Math.PI*2,VQ=1.45+Math.pow(X(),0.7)*2.45,yQ=Math.sqrt(Math.max(0,1-BQ*BQ));bQ[t*3]=yQ*Math.cos(MQ)*VQ,bQ[t*3+1]=BQ*VQ*0.85,bQ[t*3+2]=yQ*Math.sin(MQ)*VQ,PQ[t*3]=X()*Math.PI*2,PQ[t*3+1]=0.4+X()*0.9,PQ[t*3+2]=X()}W0.setAttribute("position",new Q.BufferAttribute(bQ,3)),W0.setAttribute("aSeed",new Q.BufferAttribute(PQ,3));let WQ=$(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uTime:{value:0},uFlux:{value:0.2},uPixelRatio:{value:1}},vertexShader:`attribute vec3 aSeed;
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
}`})),XQ=new Q.Points(W0,WQ);XQ.layers.set(CQ),LQ.add(XQ);let _Q=z.renderer?$(new $0(z.renderer,{phosphor:"P31",traceMode:Y0.DUAL_TRACE,fboSize:512,segments:256,gain:1.15})):null,TQ=$(new Q.MeshStandardMaterial({color:1382690,roughness:0.64,metalness:0.24})),tQ=new Q.Group;tQ.position.set(3.85,1.42,1.65),tQ.rotation.y=-0.36,tQ.scale.setScalar(0.84),L.add(tQ);let J0=new Q.Mesh($(new Q.BoxGeometry(1.75,1.05,0.82)),d);J0.position.set(0,-1.24,-0.04);let aQ=new Q.Mesh($(new Q.BoxGeometry(2.35,1.52,1.12)),TQ),vQ=new Q.Mesh($(new Q.BoxGeometry(2.1,1.24,0.12)),h);vQ.position.set(0,0.04,0.54);let qQ=$(new Q.MeshBasicMaterial({map:_Q?_Q.texture:j.cloudSpriteA,color:new Q.Color(1.18,1.32,1.24)})),HQ=new Q.Mesh($(new Q.PlaneGeometry(1.92,1.06)),qQ);HQ.position.set(0,0.04,0.61),tQ.add(J0,aQ,vQ,HQ);let OQ=new Q.Vector3(0.22,3.45,-0.8);return{id:"holographic-stage",scaleTier:V0.TIER_1_COSMIC,exposure:0.96,cameraConfig:{fov:45,near:0.2,far:280,minDist:11.2,maxDist:19.8,baseDist:13.8},bloom:{strength:0.32,radius:0.28,threshold:1.44},getBeamTexture:()=>_Q?_Q.texture:null,getSceneMetrics:()=>({heroType:"holographic-concert-stage",trussBeamHeads:b,lightFieldVoxels:oQ,usesPlanarReflection:!0,usesCrtBeamEngine:Boolean(_Q),usesVolumetricStrata:!0,usesDiegeticEq:!0,beamTelemetry:_Q?_Q.getTelemetry():null}),warmup(t,BQ=40,MQ,VQ={}){if(!_Q||!t||!VQ.audioTextures?.scopeWaveTex)return;_Q.warmup(t,Math.min(48,Math.max(24,BQ)),{scopeWaveTex:VQ.audioTextures.scopeWaveTex,uploadAudioStep:VQ.uploadAudioStep,audioData:MQ,decayMul:1})},preRender(t,BQ,{qualityTier:MQ,isSoftwareGl:VQ,dt:yQ=0.016666666666666666,time:hQ=0,audioTextures:w,ballistics:s,phosphorDecayMul:uQ=1}){if(_Q&&w?.scopeWaveTex)_Q.step(t,{scopeWaveTex:w.scopeWaveTex,dt:yQ,time:hQ,energy:s?.energy??0.45,flux:s?.spectralFlux??0.12,idleBlend:s?.idleBlend??0,decayMul:uQ,sweepPhase:hQ}),qQ.map=_Q.texture;C.render(t,L,BQ,x,{qualityTier:MQ,isSoftwareGl:VQ})},update({ballistics:t,camera:BQ,yaw:MQ,pitch:VQ,aspect:yQ,pixelRatio:hQ,audioTextures:w,stageRig:s=0}){let uQ=y(yQ,{heroHalfWidth:8.2,heroHalfHeight:4.9,vFovDeg:45,minDist:12.2,maxDist:20.2}),iQ=t.subEnergy??0,cQ=t.spectralFlux??0,jQ=t.energy??0,RQ=t.spectralCentroid??0.45,Q0=s===1?1.24:s===2?1.14:s===3?0.84:1;if(w?.spectrumTex)ZQ.uniforms.uAudioSpectrumTex.value=w.spectrumTex,ZQ.uniforms.uSpectrumHead.value=w.spectrumHead??0;ZQ.uniforms.uEnergy.value=jQ,ZQ.uniforms.uCentroid.value=RQ,ZQ.uniforms.uRigGain.value=Q0,n.uniforms.uTime.value=t.simTime,n.uniforms.uEnergy.value=jQ,wQ.uniforms.uTime.value=t.simTime,wQ.uniforms.uSub.value=iQ,wQ.uniforms.uFlux.value=cQ,wQ.uniforms.uEnergy.value=jQ,wQ.uniforms.uCentroid.value=RQ,wQ.uniforms.uRigGain.value=Q0,R.uniforms.uEnergy.value=jQ,R.uniforms.uCentroid.value=RQ,R.uniforms.uRigGain.value=Q0,WQ.uniforms.uTime.value=t.simTime,WQ.uniforms.uFlux.value=cQ,WQ.uniforms.uPixelRatio.value=hQ||1;for(let F0=0;F0<b;F0++){let N0=a[F0],w0=-N0*0.06+Math.sin(t.slowTime*0.55+F0*0.72)*0.22,NQ=Math.cos(t.slowTime*0.42+F0*0.65)*0.14;G.set(NQ,0,w0),q.setFromEuler(G),I.set(N0,6.62,-2.2),D.compose(I,q,M),l.setMatrixAt(F0,D)}l.instanceMatrix.needsUpdate=!0,LQ.position.y=$Q+Math.sin(t.slowTime*0.9)*0.16+iQ*0.18,fQ.rotation.y=t.slowTime*0.32,fQ.rotation.x=Math.sin(t.slowTime*0.24)*0.28,EQ.rotation.x=t.slowTime*0.28,EQ.rotation.y=t.slowTime*0.18,Z0.rotation.z=-t.slowTime*0.24,K.intensity=(36+iQ*20+cQ*14)*Q0,W.intensity=(18+jQ*12)*Q0,F.intensity=(18+jQ*12)*Q0,m.uniforms.uTime.value=t.simTime,m.uniforms.uAudioEnergy.value=0.4+jQ*0.7,k.uniforms.uTime.value=t.simTime,k.uniforms.uAudioEnergy.value=0.32+jQ*0.65,k.uniforms.uHighShimmer.value=cQ;let lQ=Math.sin(t.slowTime*0.15)*0.18+MQ*0.34,eQ=Math.cos(t.slowTime*0.12)*0.03+VQ*0.16,C0=uQ.distance;return BQ.position.set(Math.sin(lQ)*C0*0.56+t.tremorX*0.25,3.55+eQ*1.3+Math.sin(t.slowTime*0.26)*0.1+t.tremorY*0.2,C0-1.2),OQ.set(Math.sin(lQ)*0.4+0.18,3.45,-1),BQ.lookAt(OQ),BQ.updateMatrixWorld(),{godRayX:0.5,godRayY:0.56,godRayStrength:(0.06+cQ*0.08+iQ*0.05)*Q0,godRayColor:5953791,godRayDecay:0.93,heatShimmer:0}},dispose(){B.forEach((t)=>t.dispose?.())}}}let O=IQ["cinema-scenes-active-legacy.js"];function o(L,j,z={}){let B=[],$=(PQ)=>{if(PQ)B.push(PQ);return PQ},P=z.hdrFloatSupported!==!1;if(L.background=new Q.Color(395277),L.fog=new Q.FogExp2(461071,0.019),j.envRT?.texture)L.environment=j.envRT.texture;let X=new Q.HemisphereLight(5408976,1971216,0.78);L.add(X);let Y=new Q.PointLight(16726088,18,22,1.5);Y.position.set(-4.2,3.6,-2.5),L.add(Y);let K=new Q.PointLight(2132223,18,22,1.5);K.position.set(4.2,3.6,-5.5),L.add(K);let W=new Q.PointLight(6572287,14,22,1.45);W.position.set(0,3.8,-16.8),L.add(W);let F=$(SQ({yLevel:0,hdrFloatSupported:P,clipBias:0.01})),C=pQ({reflectionTexture:F.texture,textureMatrix:F.textureMatrix,normalMap:j.basalt.normalMap,roughnessMap:j.basalt.roughnessMap,mode:"wet-stone",rippleIntensity:0.06,reflectStrength:0.58,roughnessScale:0.28,distortion:0.009,baseColor:new Q.Color(724244),fogColor:new Q.Color(395278),fogDensity:0.02,accentLightPos:new Q.Vector3(-4.2,3.6,-3),accentLightColor:new Q.Color(16726088),secondLightColor:new Q.Color(2132223)});$(C.material);let m=$(new Q.PlaneGeometry(66,76,1,1));m.rotateX(-Math.PI*0.5);let Z=new Q.Mesh(m,C.material);Z.position.z=-12,L.add(Z);let x=$(zQ({type:"street-fog",noise3D:j.noise3D,blueNoise:j.blueNoise,center:[0,3.8,-21.5],size:[26,11,8],density:0.18,steps:16,colorA:new Q.Color(2115732),colorB:new Q.Color(14178354)}));L.add(x.mesh);let k=$(new Q.MeshStandardMaterial({color:2501172,roughness:0.8,metalness:0.05,normalMap:j.basalt.normalMap,normalScale:new Q.Vector2(0.42,0.42),roughnessMap:j.basalt.roughnessMap})),d=$(new Q.MeshStandardMaterial({color:9082020,roughness:0.24,metalness:0.92})),U=$(new Q.MeshStandardMaterial({color:1382432,roughness:0.42,metalness:0.18})),h=6,n=10.6,S=6.8,g=$(new Q.BoxGeometry(0.92,S,1.35)),_=$(new Q.BoxGeometry(n+1.84,0.95,1.35)),H=new Q.InstancedMesh(g,k,h),c=new Q.InstancedMesh(g,k,h),i=new Q.InstancedMesh(_,k,h),r=new Q.Matrix4,J=new Q.Quaternion,V=new Q.Vector3,N=new Q.Vector3(1,1,1),D=new Q.Euler;for(let PQ=0;PQ<h;PQ++){let WQ=1.8-PQ*3.55;J.identity(),N.set(1,1,1),V.set(-n*0.5-0.46,S*0.5,WQ),r.compose(V,J,N),H.setMatrixAt(PQ,r),V.set(n*0.5+0.46,S*0.5,WQ),r.compose(V,J,N),c.setMatrixAt(PQ,r),V.set(0,S+0.47,WQ),r.compose(V,J,N),i.setMatrixAt(PQ,r)}H.instanceMatrix.needsUpdate=!0,c.instanceMatrix.needsUpdate=!0,i.instanceMatrix.needsUpdate=!0,L.add(H,c,i);for(let PQ of[-7.8,7.8]){let WQ=new Q.Mesh($(new Q.BoxGeometry(2.6,0.14,0.85)),U);WQ.position.set(PQ,0.54,1.2);let XQ=new Q.Mesh($(new Q.BoxGeometry(0.14,0.48,0.72)),d);XQ.position.set(PQ-1,0.24,1.2);let _Q=new Q.Mesh($(new Q.BoxGeometry(0.14,0.48,0.72)),d);_Q.position.set(PQ+1,0.24,1.2),L.add(WQ,XQ,_Q)}let q=new Q.Shape;q.moveTo(-12,0),q.lineTo(12,0),q.lineTo(12,8.5),q.lineTo(-12,8.5),q.closePath();let I=new Q.Path;I.moveTo(-3.4,1.65),I.lineTo(3.4,1.65),I.lineTo(3.4,5.45),I.lineTo(-3.4,5.45),I.closePath(),q.holes.push(I);let M=$(new Q.ExtrudeGeometry(q,{depth:0.75,bevelEnabled:!0,bevelThickness:0.08,bevelSize:0.08,bevelSegments:2})),G=new Q.Mesh(M,k);G.position.set(0,0,-18.8),L.add(G);let A=$(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uEnergy:{value:0.5},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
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
}`})),T=new Q.Mesh($(new Q.PlaneGeometry(7.2,4.1)),A);T.position.set(0,3.55,-19.25),L.add(T);let f=$(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uEnergy:{value:0.5},uFlux:{value:0.2},uRigGain:{value:1},uAudioSpectrumTex:{value:j.noiseLut},uSpectrumHead:{value:0}},vertexShader:`attribute vec3 aGasColor;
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
}`})),b=24,p=$(new Q.CylinderGeometry(0.068,0.068,1,14,1,!1)),u=$(new Q.CylinderGeometry(0.092,0.092,0.14,12)),JQ=new Float32Array(b*3),YQ=new Float32Array(b*3),v=new Q.InstancedMesh(p,f,b),R=new Q.InstancedMesh(u,d,b*2),l=[1.58,0.16,0.22],a=[0.12,0.56,1.65],ZQ=[1.48,0.78,0.16],QQ=[0.96,0.22,1.58],FQ=0,$Q=(PQ,WQ,XQ,_Q)=>{let TQ=PQ.clone().add(WQ).multiplyScalar(0.5),tQ=WQ.clone().sub(PQ),J0=tQ.length(),aQ=tQ.clone().normalize();J.setFromUnitVectors(new Q.Vector3(0,1,0),aQ),N.set(1,J0,1),r.compose(TQ,J,N),v.setMatrixAt(FQ,r),N.set(1,1,1),r.compose(PQ,J,N),R.setMatrixAt(FQ*2,r),r.compose(WQ,J,N),R.setMatrixAt(FQ*2+1,r),JQ.set(XQ,FQ*3),YQ.set([_Q,FQ,0],FQ*3),FQ++};for(let PQ=0;PQ<h;PQ++){let WQ=1.8-PQ*3.55+0.74,XQ=PQ/(h-1);$Q(new Q.Vector3(-n*0.5+0.12,0.65,WQ),new Q.Vector3(-n*0.5+0.12,S-0.55,WQ),PQ%2===0?l:ZQ,0.06+XQ*0.38),$Q(new Q.Vector3(n*0.5-0.12,0.65,WQ),new Q.Vector3(n*0.5-0.12,S-0.55,WQ),PQ%2===0?a:QQ,0.52+XQ*0.4),$Q(new Q.Vector3(-n*0.44,S-0.12,WQ),new Q.Vector3(n*0.44,S-0.12,WQ),PQ%3===0?ZQ:PQ%3===1?a:l,0.24+XQ*0.52);let _Q=PQ%2===0?-1:1;$Q(new Q.Vector3(_Q*(n*0.5-0.15),1.2,WQ-0.95),new Q.Vector3(_Q*(n*0.34),4.6,WQ-0.95),_Q<0?l:a,0.14+XQ*0.72)}p.setAttribute("aGasColor",new Q.InstancedBufferAttribute(JQ,3)),p.setAttribute("aTubeInfo",new Q.InstancedBufferAttribute(YQ,3)),v.instanceMatrix.needsUpdate=!0,R.instanceMatrix.needsUpdate=!0,L.add(v,R);let LQ=$(new Q.ShaderMaterial({uniforms:{uTime:{value:0},uEnergy:{value:0.5},uSub:{value:0.35},uCentroid:{value:0.45},uRigGain:{value:1}},vertexShader:`varying vec2 vUv;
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
}`})),wQ=[-1.6,-5.2,-8.8,-12.4];for(let PQ=0;PQ<wQ.length;PQ++){let WQ=2.65-PQ*0.14,XQ=$(new Q.TorusGeometry(WQ,0.068,12,48,Math.PI)),_Q=new Q.Mesh(XQ,LQ);_Q.position.set(0,2.35,wQ[PQ]),L.add(_Q)}let kQ=z.renderer?$(new $0(z.renderer,{phosphor:"P7",traceMode:Y0.DUAL_TRACE,fboSize:512,segments:256,gain:1.15})):null,gQ=$(new Q.MeshStandardMaterial({color:1448226,roughness:0.64,metalness:0.26})),mQ=new Q.Group;mQ.position.set(3.25,1.56,2.15),mQ.rotation.y=-0.34,mQ.scale.setScalar(0.8),L.add(mQ);let fQ=new Q.Mesh($(new Q.BoxGeometry(1.65,1.24,0.78)),k);fQ.position.set(0,-1.34,-0.04);let EQ=new Q.Mesh($(new Q.BoxGeometry(2.25,1.46,1.08)),gQ),Z0=new Q.Mesh($(new Q.BoxGeometry(2.02,1.2,0.12)),d);Z0.position.set(0,0.04,0.52);let oQ=$(new Q.MeshBasicMaterial({map:kQ?kQ.texture:j.cloudSpriteA,color:new Q.Color(1.24,1.22,1.28)})),W0=new Q.Mesh($(new Q.PlaneGeometry(1.86,1.02)),oQ);W0.position.set(0,0.04,0.59),mQ.add(fQ,EQ,Z0,W0);let bQ=new Q.Vector3(0.18,3.35,-15.5);return{id:"neon-gallery",scaleTier:V0.TIER_2_FLUID,exposure:0.96,cameraConfig:{fov:46,near:0.2,far:260,minDist:8.6,maxDist:16.2,baseDist:10.6},bloom:{strength:0.26,radius:0.3,threshold:1.32},getBeamTexture:()=>kQ?kQ.texture:null,getSceneMetrics:()=>({heroType:"neon-tubing-gallery",concreteBays:h,gasDischargeTubes:b+wQ.length,usesPlanarReflection:!0,usesCrtBeamEngine:Boolean(kQ),usesVolumetricStrata:!0,usesDiegeticEq:!0,beamTelemetry:kQ?kQ.getTelemetry():null}),warmup(PQ,WQ=40,XQ,_Q={}){if(!kQ||!PQ||!_Q.audioTextures?.scopeWaveTex)return;kQ.warmup(PQ,Math.min(48,Math.max(24,WQ)),{scopeWaveTex:_Q.audioTextures.scopeWaveTex,uploadAudioStep:_Q.uploadAudioStep,audioData:XQ,decayMul:1})},preRender(PQ,WQ,{qualityTier:XQ,isSoftwareGl:_Q,dt:TQ=0.016666666666666666,time:tQ=0,audioTextures:J0,ballistics:aQ,phosphorDecayMul:vQ=1}){if(kQ&&J0?.scopeWaveTex)kQ.step(PQ,{scopeWaveTex:J0.scopeWaveTex,dt:TQ,time:tQ,energy:aQ?.energy??0.45,flux:aQ?.spectralFlux??0.12,idleBlend:aQ?.idleBlend??0,decayMul:vQ,sweepPhase:tQ}),oQ.map=kQ.texture;F.render(PQ,L,WQ,Z,{qualityTier:XQ,isSoftwareGl:_Q})},update({ballistics:PQ,camera:WQ,yaw:XQ,pitch:_Q,aspect:TQ,audioTextures:tQ,stageRig:J0=0}){let aQ=y(TQ,{heroHalfWidth:6.4,heroHalfHeight:4.3,vFovDeg:46,minDist:9.2,maxDist:15.2}),vQ=PQ.subEnergy??0,qQ=PQ.spectralFlux??0,HQ=PQ.energy??0,OQ=PQ.spectralCentroid??0.45,t=J0===1?1.22:J0===2?1.14:J0===3?0.84:1;if(tQ?.spectrumTex)f.uniforms.uAudioSpectrumTex.value=tQ.spectrumTex,f.uniforms.uSpectrumHead.value=tQ.spectrumHead??0;f.uniforms.uTime.value=PQ.simTime,f.uniforms.uEnergy.value=HQ,f.uniforms.uFlux.value=qQ,f.uniforms.uRigGain.value=t,LQ.uniforms.uTime.value=PQ.simTime,LQ.uniforms.uEnergy.value=HQ,LQ.uniforms.uSub.value=vQ,LQ.uniforms.uCentroid.value=OQ,LQ.uniforms.uRigGain.value=t,A.uniforms.uTime.value=PQ.simTime,A.uniforms.uEnergy.value=HQ,A.uniforms.uCentroid.value=OQ,A.uniforms.uRigGain.value=t,Y.intensity=(16+vQ*10+HQ*7)*t,K.intensity=(16+qQ*10+HQ*7)*t,W.intensity=(13+HQ*8)*t,C.uniforms.uTime.value=PQ.simTime,C.uniforms.uAudioEnergy.value=0.36+HQ*0.65,x.uniforms.uTime.value=PQ.simTime,x.uniforms.uAudioEnergy.value=0.24+HQ*0.45,x.uniforms.uHighShimmer.value=qQ;let BQ=Math.sin(PQ.slowTime*0.14)*0.12+XQ*0.26,MQ=Math.cos(PQ.slowTime*0.12)*0.03+_Q*0.14;return WQ.position.set(Math.sin(BQ)*1.85+PQ.tremorX*0.18,3.25+MQ*1.1+Math.sin(PQ.slowTime*0.22)*0.1+PQ.tremorY*0.16,aQ.distance-0.6),bQ.set(Math.sin(BQ)*-1.2+0.16,3.35,-16.5),WQ.lookAt(bQ),WQ.updateMatrixWorld(),{godRayX:0.5,godRayY:0.52,godRayStrength:(0.025+qQ*0.03+vQ*0.02)*t,godRayColor:8041727,godRayDecay:0.92,heatShimmer:0}},dispose(){B.forEach((PQ)=>PQ.dispose?.())}}}return Object.assign({},{buildInfinityMirrorScene:O.buildInfinityMirrorScene,buildKineticChandelierScene:O.buildKineticChandelierScene},{computeStainedGlassTransmittance:DQ,computeHologramInterferenceField:AQ,computeInfinityBounceAttenuation:dQ,computeKineticChandelierHeight:xQ,computeNeonDischargeRadiance:E,computeBatch5CameraFraming:y,buildCathedralRoseScene:e,buildHolographicStageScene:KQ,buildNeonGalleryScene:o})}();if(!IQ["cinema-scenes-batch6.js"])IQ["cinema-scenes-batch6.js"]=function(){let Q=IQ["../../node_modules/three/build/three.module.js"],{SCALE_TIERS:V0}=IQ["audio-ballistics.js"],{createAtmosphereSky:nQ,projectCrepuscularSource:SQ}=IQ["atmosphere-sky.js"],{createPlanarReflection:pQ,createWetSurfaceMaterial:CQ,REFLECTION_EXCLUDE_LAYER:zQ}=IQ["planar-reflection.js"],{createVolumetricStrataLayer:$0}=IQ["volumetric-strata.js"],{CrtBeamEngine:Y0,TRACE_MODES:sQ}=IQ["crt-beam-engine.js"],{NavierStokesSolver:DQ}=IQ["fluid-solver.js"],AQ=new Q.Vector3,dQ=new Q.Vector3,xQ=new Q.Vector3,E=new Q.Vector3(0,1,0),y=new Q.Quaternion,e=new Q.Quaternion,KQ=new Q.Matrix4,O=new Q.Vector3,o=new Q.Color,L={x:0.5,y:0.5,visibility:0};function j(Z){let x=Z>>>0;return function k(){x|=0,x=x+1831565813|0;let d=Math.imul(x^x>>>15,1|x);return d=d+Math.imul(d^d>>>7,61|d)^d,((d^d>>>14)>>>0)/4294967296}}function z(Z=Math.PI*0.35,x=0,k=0,d=0.4){let U=Math.max(0,Math.min(2,Number(d)||0)),h=Number(k)||0,n=Math.max(0.02,Math.min(Math.PI-0.02,(Number(Z)||0)+Math.sin(h*0.72)*(0.28+U*0.32))),S=(Number(x)||0)+h*(0.85+U*0.65),g=Math.cos(n*0.5),_=Math.sin(n*0.5),H=g*g,c=_*_,i=Math.sin(n),r=i*Math.cos(S),J=Math.cos(n),V=i*Math.sin(S),N=Math.min(1,2*Math.sqrt(Math.max(0,H*c)));return{theta:n,phi:S,prob0:H,prob1:c,coherence:N,blochVector:{x:r,y:J,z:V}}}function B(Z=0.5,x=0.8,k=0.6,d=0.72){let U=Math.max(-1,Math.min(1,Number(Z)||0)),h=Math.max(0,Number(x)||0),n=Math.max(0,Math.min(3,Number(k)||0)),S=Math.max(-0.92,Math.min(0.92,Number(d)||0.72)),g=Math.pow(Math.max(0.02,1+S*S-2*S*U),1.5),_=(1-S*S)/(4*Math.PI*g),H=Math.exp(-h*(0.35+n*0.65)),c=Math.min(3.5,_*H*(0.5+n*1.45));return{hgPhase:_,transmittance:H,radiance:c}}function $(Z=0.3,x=0,k=3.2,d=0.4){let U=Math.max(0,Math.min(1.5,Number(Z)||0)),h=Math.abs(Number(x)||0),n=Math.max(1.15,Math.min(6,(Number(k)||3.2)+Math.max(0,Number(d)||0)*0.42)),S=Math.asin(1/n),g=Math.sqrt(n*n-1),_=1.306*g*0.056,H=U/Math.max(0.05,_)*Math.PI*2,c=0.42+U*0.24,i=Math.exp(-Math.pow(h/Math.max(0.1,c),2.2)),r=Math.exp(-U*1.35),J=0.5+0.5*Math.cos(H-h*g*3.8),V=Math.pow(Math.max(0,J),3.6)*i*r,N=-Math.sin(H-h*g*3.8)*(Math.PI*2/Math.max(0.05,_))*i*r*0.08,D=1+0.000293*(1+V*2.4);return{machNumber:n,machAngleRad:S,shockWavelength:_,diamondNode:V,densityGradient:N,refractiveIndex:D}}function P(Z=0,x=0,k=0.4,d=0){let U=Math.max(0,Number(Z)||0),h=Number(x)||0,n=Math.max(0,Math.min(2,Number(k)||0)),S=Number(d)||0,g=U%3,_=U*0.61803398875%1*Math.PI*2,H=(U*0.38196601125%1-0.5)*2,c=_+h*(0.48+n*0.24)+g*2.094+S,i=Math.sin(c)*14.5+Math.sin(c*2+h*0.32)*3.4,r=7.4+Math.cos(c*1.5-h*0.26)*2.9+Math.sin(_*3+h*0.85)*(0.85+n*0.72),J=-10.5+Math.cos(c)*6.4+Math.sin(c*2-h*0.22)*2.8,V=1.15+0.85*Math.sin(_*4-h*0.9),N=i+Math.cos(_*7+g)*H*V*1.45,D=r+Math.sin(_*5-g*1.7)*H*V*0.82,q=J+Math.sin(_*9+g*2.1)*H*V*1.25,I=Math.cos(c)*14.5+Math.cos(c*2+h*0.32)*6.8,M=-Math.sin(c*1.5-h*0.26)*4.35,G=-Math.sin(c)*6.4+Math.cos(c*2-h*0.22)*5.6,A=Math.hypot(I,M,G)||1,T=-Math.sin(c)*0.65,f=Math.atan(T*(0.8+n*0.45)),b=0.55+0.45*Math.cos(_*2-h*0.75+g);return{x:N,y:D,z:q,vx:I/A,vy:M/A,vz:G/A,bankRoll:f,localDensity:b}}function X(Z=0,x=4,k=0,d=0.56,U=0.6){let h=Number(Z)||0,n=Math.max(0,Number(x)||0),S=Number(k)||0,g=Math.max(0.1,Math.min(1.25,Number(d)||0.56)),_=Math.max(0,Math.min(2,Number(U)||0.6)),H=(n-6)*Math.tan(g),c=Math.abs(h-H),i=Math.exp(-Math.pow(S/12,2)),r=Math.exp(-Math.pow(c/1.15,2))*i,J=_*Math.exp(-n*0.085),V=r*(0.28+J*1.15);return{beamCore:r,heightDust:J,moteRadiance:V}}function Y(Z=1.7777777777777777,{heroHalfWidth:x=7.5,heroHalfHeight:k=4.6,vFovDeg:d=46,minDist:U=10.5,maxDist:h=25}={}){let n=Math.max(0.8,Math.min(4.2,Number(Z)||1.7777777777777777)),S=(Number(d)||46)*Math.PI/360,g=Math.tan(S),_=g*n,H=k/Math.max(0.15,g),c=x/Math.max(0.15,_),i=Math.max(H,c)*1.14,r=Math.max(U,Math.min(h,i));return{distance:r,aspect:n,fitsHorizontal:c<=r,fitsVertical:H<=r}}let K=IQ["cinema-scenes-active-legacy.js"];function W(Z,x,k={}){let d=[],U=(XQ)=>{return d.push(XQ),XQ},h=k.renderer||null,n=k.hdrFloatSupported!==!1;Z.background=new Q.Color(329485),Z.fog=new Q.FogExp2(395280,0.018),Z.environment=x.envRT.texture;let S=U(new DQ(h,{profile:"storm",aspect:1.4,qualityTier:k.qualityTier??0,isSoftwareGl:Boolean(k.isSoftwareGl),baseVelHeight:112,dyeMultiplier:1.4,jacobiIterations:12})),g=(XQ,_Q,TQ,tQ,J0=1)=>{let aQ=XQ*0.48,vQ=(0.72+_Q*0.85)*J0,qQ=(0.58+TQ*0.72+tQ*0.42)*J0;S.resetEmitters(),S.setEmitter(0,{x:0.18+0.05*Math.sin(aQ*0.7),y:0.35+0.16*Math.cos(aQ*0.55),radius:0.085,fx:(1.15+0.35*Math.sin(aQ*0.8))*vQ,fy:Math.cos(aQ*0.9)*0.65*qQ,temp:0.92+_Q*0.45,dyeR:1.35,dyeG:0.95,dyeB:0.42,dyeA:1,active:1}),S.setEmitter(1,{x:0.82+0.05*Math.cos(aQ*0.65),y:0.65+0.16*Math.sin(aQ*0.5),radius:0.085,fx:-(1.12+0.35*Math.cos(aQ*0.75))*vQ,fy:Math.sin(aQ*0.85)*0.65*qQ,temp:0.88+TQ*0.45,dyeR:0.45,dyeG:1.15,dyeB:1.45,dyeA:1,active:1}),S.setEmitter(2,{x:0.5+0.18*Math.sin(aQ*0.42),y:0.5+0.12*Math.cos(aQ*0.58),radius:0.075,fx:Math.cos(aQ*1.1)*0.85*qQ,fy:Math.sin(aQ*1.1)*0.85*qQ,temp:1.1+_Q*0.55,dyeR:1.05,dyeG:1.15,dyeB:1.25,dyeA:1,active:1})},_=new Q.HemisphereLight(5007510,1446414,0.46);Z.add(_);let H=new Q.DirectionalLight(16757852,1.35);H.position.set(-10,14,6),Z.add(H);let c=new Q.DirectionalLight(4114687,1.25);c.position.set(10,14,-4),Z.add(c);let i=new Q.PointLight(16753732,14,26,1.5);i.position.set(-4.2,6.2,-2),Z.add(i);let r=new Q.PointLight(3329279,14,26,1.5);r.position.set(4.2,6.2,-3.5),Z.add(r);let J=U(pQ({yLevel:0,hdrFloatSupported:n,clipBias:0.01})),V=CQ({reflectionTexture:J.texture,textureMatrix:J.textureMatrix,normalMap:x.brutalistConcrete.normalMap,roughnessMap:x.brutalistConcrete.roughnessMap,mode:"glacial-water",rippleIntensity:0.025,reflectStrength:0.88,roughnessScale:0.16,distortion:0.003,baseColor:new Q.Color(461330),fogColor:new Q.Color(395796),fogDensity:0.016,accentLightPos:new Q.Vector3(-4,6,-2),accentLightColor:new Q.Color(16755272),secondLightColor:new Q.Color(3460351)});U(V.material);let N=U(new Q.PlaneGeometry(76,76,1,1));N.rotateX(-Math.PI*0.5);let D=new Q.Mesh(N,V.material);Z.add(D);let q=U($0({type:"street-fog",noise3D:x.noise3D,blueNoise:x.blueNoise,center:[0,3.6,-13.5],size:[36,10,10],density:0.24,steps:10,colorA:new Q.Color(2386600),colorB:new Q.Color(10904616)}));Z.add(q.mesh);let I=U(new Q.MeshStandardMaterial({color:5791598,map:x.brutalistConcrete.map,normalMap:x.brutalistConcrete.normalMap,normalScale:new Q.Vector2(1.25,1.25),roughnessMap:x.brutalistConcrete.roughnessMap,roughness:0.84,metalness:0.06})),M=U(new Q.MeshStandardMaterial({color:2896706,normalMap:x.brushedMetal.normalMap,roughnessMap:x.brushedMetal.roughnessMap,roughness:0.34,metalness:0.84})),G=new Q.Mesh(U(new Q.BoxGeometry(52,16,1.4)),I);G.position.set(0,8,-18),Z.add(G);let A=U(new Q.BoxGeometry(1.35,13.5,1.65)),T=U(new Q.BoxGeometry(1.1,0.52,4.6));for(let XQ of[-1,1]){for(let TQ=0;TQ<4;TQ++){let tQ=new Q.Mesh(A,I);tQ.position.set(XQ*12.6,6.75,-13.5+TQ*4.8),Z.add(tQ)}let _Q=new Q.Mesh(T,I);_Q.position.set(XQ*9.8,0.26,-2.5),Z.add(_Q)}let f=7,b=5,p=f*b,u=9.2,JQ=U(new Q.BoxGeometry(0.28,0.34,15.5));for(let XQ=0;XQ<f;XQ++){let _Q=(XQ-(f-1)*0.5)*2.85,TQ=new Q.Mesh(JQ,M);TQ.position.set(_Q,u+0.48,-4.2),Z.add(TQ)}let YQ=U(new Q.BoxGeometry(20.5,0.3,0.28));for(let XQ=0;XQ<b;XQ++){let _Q=-10.2+XQ*3,TQ=new Q.Mesh(YQ,M);TQ.position.set(0,u+0.48,_Q),Z.add(TQ)}let v=U(new Q.CylinderGeometry(0.24,0.28,0.56,16)),R=new Q.InstancedMesh(v,M,p),l=U(new Q.CylinderGeometry(0.21,0.21,0.06,16)),a=U(new Q.ConeGeometry(1.14,9.5,24,1,!0));a.translate(0,-4.75,0);let ZQ=new Float32Array(p*4),QQ=0;for(let XQ=0;XQ<b;XQ++)for(let _Q=0;_Q<f;_Q++){let TQ=(_Q-(f-1)*0.5)*2.85,tQ=-10.2+XQ*3;ZQ[QQ*4]=_Q/(f-1),ZQ[QQ*4+1]=XQ/(b-1),ZQ[QQ*4+2]=TQ,ZQ[QQ*4+3]=tQ,AQ.set(TQ,u,tQ),y.identity(),O.set(1,1,1),KQ.compose(AQ,y,O),R.setMatrixAt(QQ,KQ),QQ++}R.instanceMatrix.needsUpdate=!0,R.frustumCulled=!1,Z.add(R),l.setAttribute("aBeamMeta",new Q.InstancedBufferAttribute(ZQ,4)),a.setAttribute("aBeamMeta",new Q.InstancedBufferAttribute(ZQ,4));let FQ={uTime:{value:0},uEnergy:{value:0.45},uTransient:{value:0},uCentroid:{value:0.5},uAudioSpectrumTex:{value:x.noiseLut},uFluidScalar:{value:S.scalarTexture},uFluidNormal:{value:S.normalTexture}},$Q=U(new Q.ShaderMaterial({uniforms:FQ,vertexShader:`attribute vec4 aBeamMeta;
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
}`})),LQ=new Q.InstancedMesh(l,$Q,p);for(let XQ=0;XQ<p;XQ++)AQ.set(ZQ[XQ*4+2],u-0.28,ZQ[XQ*4+3]),y.identity(),O.set(1,1,1),KQ.compose(AQ,y,O),LQ.setMatrixAt(XQ,KQ);LQ.instanceMatrix.needsUpdate=!0,LQ.frustumCulled=!1,Z.add(LQ);let wQ=U(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:FQ,vertexShader:`attribute vec4 aBeamMeta;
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
}`})),kQ=new Q.InstancedMesh(a,wQ,p);kQ.frustumCulled=!1,Z.add(kQ);let gQ={uFluidScalar:{value:S.scalarTexture},uFluidNormal:{value:S.normalTexture},uTime:{value:0},uEnergy:{value:0.45}},mQ=U(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:gQ,vertexShader:`varying vec2 vUv;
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
}`})),fQ=U(new Q.PlaneGeometry(24,17,1,1));fQ.rotateX(-Math.PI*0.5);let EQ=new Q.Mesh(fQ,mQ);EQ.position.set(0,0.55,-4.5);let Z0=new Q.Mesh(fQ,mQ);Z0.position.set(0,1.55,-4.5),Z.add(EQ,Z0);let oQ=new Q.Vector3(0,3.65,-4.5),W0=0.45,bQ=0.35,PQ=0.25,WQ=1;return{id:"fog-matrix",scaleTier:V0.TIER_1_COSMIC,vFovDeg:46,exposure:1,chromatic:0.0009,vignette:0.24,grain:0.013,bloom:{strength:0.28,radius:0.28,threshold:1.32},cameraConfig:{baseDist:16.5,heroHalfWidth:9.2,margin:1.12,minFactor:0.88,maxFactor:1.45},getFluidTelemetry:()=>S.getTelemetry(),getFluidDebugTexture:()=>S.velocityTexture,getSceneMetrics:()=>({heroType:"volumetric-fog-matrix",beamCount:p,usesFluidSolver:!0,usesPlanarReflection:!0,usesVolumetricStrata:!0,usesDiegeticEq:!0}),warmup(XQ,_Q=48,TQ=null,tQ={}){if(!XQ)return;S.syncBudget(XQ,{aspect:1.4,qualityTier:tQ.qualityTier??0,isSoftwareGl:Boolean(tQ.isSoftwareGl)});let J0=TQ?.bass??0.52,aQ=TQ?.mid??0.4,vQ=TQ?.high??0.3;S.warmup(XQ,Math.max(36,_Q),(qQ,HQ,OQ,t)=>{g(t+1,J0,aQ,vQ,1)},0.016666666666666666),FQ.uFluidScalar.value=S.scalarTexture,FQ.uFluidNormal.value=S.normalTexture,gQ.uFluidScalar.value=S.scalarTexture,gQ.uFluidNormal.value=S.normalTexture},preRender(XQ,_Q,{qualityTier:TQ=0,isSoftwareGl:tQ=!1,dt:J0=0.016666666666666666,time:aQ=0}={}){if(S.syncBudget(XQ,{aspect:1.4,qualityTier:TQ,isSoftwareGl:tQ}))S.warmup(XQ,tQ?32:44,(qQ,HQ,OQ,t)=>{g(t+1,Math.max(0.45,W0),Math.max(0.35,bQ),Math.max(0.25,PQ),WQ)},0.016666666666666666);S.step(XQ,J0,aQ),FQ.uFluidScalar.value=S.scalarTexture,FQ.uFluidNormal.value=S.normalTexture,gQ.uFluidScalar.value=S.scalarTexture,gQ.uFluidNormal.value=S.normalTexture,J.render(XQ,Z,_Q,D,{qualityTier:TQ,isSoftwareGl:tQ})},update({ballistics:XQ,camera:_Q,yaw:TQ,pitch:tQ,aspect:J0,audioTextures:aQ,stageRig:vQ=0,ballisticsMode:qQ="precision",pointer:HQ=null}){let OQ=XQ.punchGroove??XQ.subBass??XQ.bass??0,t=XQ.fastTransient??XQ.spectralFlux??0,BQ=XQ.macroEnvelope??XQ.energy??0,MQ=XQ.bands64;if(W0=OQ,bQ=XQ.mid,PQ=XQ.high,WQ=qQ==="fast"?1.15:qQ==="smooth"?0.8:1,g(XQ.simTime,OQ,XQ.mid+t*0.45,XQ.high,WQ),HQ&&HQ.active>0.01)S.setPointerWake({x:HQ.u,y:HQ.v,dx:HQ.du*18,dy:HQ.dv*18,radius:0.065,active:Math.min(0.85,HQ.active),dyeR:1.1,dyeG:1,dyeB:1.2,dyeA:0.9});let VQ=0;for(let s=0;s<b;s++)for(let uQ=0;uQ<f;uQ++){let iQ=(uQ-(f-1)*0.5)*2.85,cQ=-10.2+s*3,jQ=MQ&&MQ.length>=p?MQ[Math.min(MQ.length-1,VQ)]||0:BQ,RQ=XQ.simTime*(0.95+t*0.45)+uQ*0.58+s*0.42,Q0=Math.sin(RQ)*(0.16+jQ*0.24+t*0.16),lQ=Math.cos(RQ*0.82+s*0.65)*(0.12+OQ*0.18+jQ*0.12);AQ.set(iQ,u-0.18,cQ),y.setFromAxisAngle(dQ.set(1,0,0),lQ),e.setFromAxisAngle(xQ.set(0,0,1),Q0),y.multiply(e);let eQ=0.88+jQ*0.26+t*0.16;O.set(eQ,1,eQ),KQ.compose(AQ,y,O),kQ.setMatrixAt(VQ,KQ),VQ++}if(kQ.instanceMatrix.needsUpdate=!0,FQ.uTime.value=XQ.simTime,FQ.uEnergy.value=BQ,FQ.uTransient.value=Math.min(1.5,t),FQ.uCentroid.value=XQ.spectralCentroid??0.5,aQ?.spectrumTex)FQ.uAudioSpectrumTex.value=aQ.spectrumTex;if(gQ.uTime.value=XQ.simTime,gQ.uEnergy.value=BQ+t*0.35,vQ===1)_.intensity=0.28,H.intensity=1.85,c.intensity=1.65;else if(vQ===2)H.color.setHex(16007006),c.color.setHex(3718648);else if(vQ===3)_.intensity=0.08,H.intensity=0.45,c.intensity=0.45;else H.color.setHex(16757852),c.color.setHex(4114687),_.intensity=0.84,H.intensity=1.85,c.intensity=1.75;i.intensity=16+OQ*14+t*8,r.intensity=16+XQ.high*12+t*10,q.uniforms.uTime.value=XQ.simTime,q.uniforms.uAudioEnergy.value=BQ,q.uniforms.uHighShimmer.value=Math.min(1.2,XQ.high+t*0.5),V.uniforms.uTime.value=XQ.simTime,V.uniforms.uAudioEnergy.value=BQ;let yQ=Y(J0,{heroHalfWidth:9.6,heroHalfHeight:5.2,vFovDeg:46,minDist:15.2,maxDist:23.8}),hQ=Math.sin(XQ.slowTime*0.14)*0.14+TQ*0.4,w=3.85+Math.sin(XQ.slowTime*0.1)*0.25+tQ*2;return _Q.position.set(Math.sin(hQ)*yQ.distance,w,-4.5+Math.cos(hQ)*yQ.distance),_Q.lookAt(oQ),{heatShimmer:0,shockStrength:0}},dispose(){d.forEach((XQ)=>XQ.dispose?.())}}}function F(Z,x,k={}){let d=[],U=(qQ)=>{return d.push(qQ),qQ},h=k.renderer||null,n=k.hdrFloatSupported!==!1;Z.background=new Q.Color(263950),Z.fog=new Q.FogExp2(329745,0.017),Z.environment=x.envRT.texture;let S=U(new DQ(h,{profile:"ocean",aspect:1.8,qualityTier:k.qualityTier??0,isSoftwareGl:Boolean(k.isSoftwareGl),baseVelHeight:144,dyeMultiplier:1.8,jacobiIterations:16})),g=(qQ,HQ,OQ,t,BQ=1)=>{let MQ=(1.35+HQ*1.15)*BQ,VQ=(0.45+OQ*0.65+t*0.55)*BQ;S.resetEmitters(),S.setEmitter(0,{x:0.08,y:0.5+0.015*Math.sin(qQ*6),radius:0.068,fx:2.35*MQ,fy:Math.sin(qQ*8.2)*0.25*VQ,temp:1.55+HQ*0.75,dyeR:1.55,dyeG:0.92,dyeB:0.42,dyeA:1.1,active:1}),S.setEmitter(1,{x:0.2,y:0.6,radius:0.045,fx:1.55*MQ,fy:(0.28+Math.sin(qQ*7.5)*0.32)*VQ,temp:0.85,dyeR:0.45,dyeG:0.95,dyeB:1.45,dyeA:0.85,active:1}),S.setEmitter(2,{x:0.2,y:0.4,radius:0.045,fx:1.55*MQ,fy:-(0.28+Math.cos(qQ*7.1)*0.32)*VQ,temp:0.85,dyeR:0.45,dyeG:0.95,dyeB:1.45,dyeA:0.85,active:1})},_=new Q.HemisphereLight(5670076,1708556,0.68);Z.add(_);let H=new Q.DirectionalLight(14215423,1.55);H.position.set(8,12,10),Z.add(H);let c=new Q.PointLight(16745512,22,22,1.55);c.position.set(-2.4,3.9,1.2),Z.add(c);let i=new Q.PointLight(5023999,16,20,1.55);i.position.set(2.2,3.9,1.4),Z.add(i);let r=U(pQ({yLevel:0,hdrFloatSupported:n,clipBias:0.01})),J=CQ({reflectionTexture:r.texture,textureMatrix:r.textureMatrix,normalMap:x.brushedMetal.normalMap,roughnessMap:x.brushedMetal.roughnessMap,mode:"glacial-water",rippleIntensity:0.015,reflectStrength:0.72,roughnessScale:0.22,distortion:0.002,baseColor:new Q.Color(527122),fogColor:new Q.Color(329745),fogDensity:0.016,accentLightPos:new Q.Vector3(-2.4,3.9,0),accentLightColor:new Q.Color(16747052),secondLightColor:new Q.Color(5023999)});U(J.material);let V=U(new Q.PlaneGeometry(66,66,1,1));V.rotateX(-Math.PI*0.5);let N=new Q.Mesh(V,J.material);Z.add(N);let D=U($0({type:"street-fog",noise3D:x.noise3D,blueNoise:x.blueNoise,center:[3.5,4,-9.5],size:[28,10,8],density:0.14,steps:18,colorA:new Q.Color(2641538),colorB:new Q.Color(9062430)}));Z.add(D.mesh);let q=U(new Q.MeshPhysicalMaterial({color:6055026,roughness:0.28,metalness:0.92,clearcoat:0.3,normalMap:x.brushedMetal.normalMap,normalScale:new Q.Vector2(0.32,0.32),roughnessMap:x.brushedMetal.roughnessMap})),I=U(new Q.MeshPhysicalMaterial({color:5524326,roughness:0.22,metalness:0.94,iridescence:0.85,iridescenceIOR:1.45,normalMap:x.brushedMetal.normalMap,normalScale:new Q.Vector2(0.24,0.24)})),M=U(new Q.MeshStandardMaterial({color:1909552,roughness:0.44,metalness:0.78,normalMap:x.brushedMetal.normalMap,normalScale:new Q.Vector2(0.22,0.22)})),G=U(new Q.MeshStandardMaterial({color:12751432,roughness:0.26,metalness:0.9})),A=new Q.Group;A.position.set(1.2,3.9,-4.6),Z.add(A);let T=new Q.Mesh(U(new Q.TorusGeometry(4.35,0.24,18,72)),M),f=new Q.Mesh(U(new Q.TorusGeometry(4.14,0.08,12,72)),G);f.position.z=0.14;for(let qQ of[-3.1,3.1]){let HQ=new Q.Mesh(U(new Q.BoxGeometry(0.42,4.1,0.56)),M);HQ.position.set(qQ,-2.05,-0.15),A.add(HQ)}A.add(T,f);let b={uTime:{value:0},uMach:{value:3.2},uEnergy:{value:0.45},uFluidScalar:{value:S.scalarTexture},uFluidNormal:{value:S.normalTexture},uAudioSpectrumTex:{value:x.noiseLut}},p=U(new Q.ShaderMaterial({uniforms:b,vertexShader:`varying vec2 vUv;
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
}`})),u=new Q.Mesh(U(new Q.CircleGeometry(4.12,72)),p);u.position.z=0.04,A.add(u);let JQ=new Q.Group;JQ.position.set(-5.65,3.9,0),Z.add(JQ);let YQ=[new Q.Vector2(1.42,-2.6),new Q.Vector2(1.38,-1.6),new Q.Vector2(1.02,-0.65),new Q.Vector2(0.72,0),new Q.Vector2(0.88,0.72),new Q.Vector2(1.08,1.48),new Q.Vector2(0.98,1.48),new Q.Vector2(0.68,0)],v=U(new Q.LatheGeometry(YQ,44));v.rotateZ(-Math.PI*0.5);let R=new Q.Mesh(v,q);JQ.add(R);let l=new Q.Mesh(U(new Q.CylinderGeometry(1.12,1.02,0.85,32,1,!0)),I);l.rotation.z=-Math.PI*0.5,l.position.x=1.05,JQ.add(l);for(let qQ of[-1.8,-0.8,0.05,0.65]){let HQ=qQ<-0.5?1.44:qQ<0.3?0.92:1.06,OQ=new Q.Mesh(U(new Q.TorusGeometry(HQ,0.068,12,36)),G);OQ.rotation.y=Math.PI*0.5,OQ.position.x=qQ,JQ.add(OQ)}let a=new Q.Mesh(U(new Q.BoxGeometry(1.6,5.4,3.8)),M);a.position.set(-2.7,-1.2,0);let ZQ=new Q.Mesh(U(new Q.BoxGeometry(1.1,3.9,1.6)),M);ZQ.position.set(-1.1,-1.95,0),JQ.add(a,ZQ);let QQ=U(new Q.CylinderGeometry(0.036,0.036,1.65,10));for(let qQ=0;qQ<8;qQ++){let HQ=qQ/8*Math.PI*2,OQ=new Q.Mesh(QQ,G);OQ.rotation.z=Math.PI*0.5+0.12,OQ.position.set(0.35,Math.cos(HQ)*1.18,Math.sin(HQ)*1.18),JQ.add(OQ)}let FQ=9.1,$Q=U(new Q.CylinderGeometry(0.92,0.84,FQ,40,48,!0));$Q.rotateZ(-Math.PI*0.5),$Q.translate(FQ*0.5,0,0);let LQ={uTime:{value:0},uMach:{value:3.2},uEnergy:{value:0.48},uCentroid:{value:0.5},uFluidScalar:{value:S.scalarTexture},uAudioSpectrumTex:{value:x.noiseLut}},wQ=U(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:LQ,vertexShader:`uniform float uTime;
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
}`})),kQ=new Q.Mesh($Q,wQ);kQ.position.set(-4.18,3.9,0),Z.add(kQ);let gQ=6,mQ=U(new Q.OctahedronGeometry(0.46,0));mQ.scale(1.52,0.36,0.36);let fQ=U(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:{uEnergy:{value:0.48},uCentroid:{value:0.5}},vertexShader:`attribute float aDecay;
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
}`})),EQ=new Float32Array(gQ);for(let qQ=0;qQ<gQ;qQ++)EQ[qQ]=Math.exp(-qQ*0.3);mQ.setAttribute("aDecay",new Q.InstancedBufferAttribute(EQ,1));let Z0=new Q.InstancedMesh(mQ,fQ,gQ);Z0.frustumCulled=!1,Z.add(Z0);let oQ=k.renderer?U(new Y0(k.renderer,{phosphor:"P11",traceMode:sQ.DUAL_TRACE,fboSize:512,segments:256,gain:1.14})):null,W0=new Q.Group;W0.position.set(4.55,1.48,2.35),W0.rotation.y=-0.38,W0.scale.setScalar(0.82),Z.add(W0);let bQ=new Q.Mesh(U(new Q.BoxGeometry(1.72,1.1,0.8)),M);bQ.position.set(0,-1.25,-0.04);let PQ=new Q.Mesh(U(new Q.BoxGeometry(2.34,1.5,1.08)),M),WQ=new Q.Mesh(U(new Q.BoxGeometry(2.08,1.22,0.12)),G);WQ.position.set(0,0.04,0.52);let XQ=U(new Q.MeshBasicMaterial({map:oQ?oQ.texture:x.cloudSpriteA,color:new Q.Color(1.06,1.18,1.38)})),_Q=new Q.Mesh(U(new Q.PlaneGeometry(1.9,1.04)),XQ);_Q.position.set(0,0.04,0.59),W0.add(bQ,PQ,WQ,_Q);let TQ=new Q.Vector3(0.45,3.65,-0.4),tQ=0.48,J0=0.36,aQ=0.28,vQ=1;return{id:"schlieren-mach",scaleTier:V0.TIER_2_FLUID,vFovDeg:44,exposure:0.96,chromatic:0.001,vignette:0.26,grain:0.014,bloom:{strength:0.3,radius:0.26,threshold:1.44},cameraConfig:{baseDist:14.5,heroHalfWidth:8.4,margin:1.12,minFactor:0.88,maxFactor:1.46},getFluidTelemetry:()=>S.getTelemetry(),getFluidDebugTexture:()=>S.velocityTexture,getBeamTexture:()=>oQ?oQ.texture:null,getSceneMetrics:()=>({heroType:"schlieren-mach-diamonds",shockDiamondCount:gQ,usesFluidSolver:!0,usesPlanarReflection:!0,usesCrtBeamEngine:Boolean(oQ),usesVolumetricStrata:!0,usesDiegeticEq:!0,beamTelemetry:oQ?oQ.getTelemetry():null}),warmup(qQ,HQ=48,OQ=null,t={}){if(!qQ)return;if(S.syncBudget(qQ,{aspect:1.8,qualityTier:t.qualityTier??0,isSoftwareGl:Boolean(t.isSoftwareGl)}),S.warmup(qQ,Math.max(36,HQ),(BQ,MQ,VQ,yQ)=>{g(yQ+1,OQ?.bass??0.5,OQ?.mid??0.4,OQ?.high??0.3,1)},0.016666666666666666),b.uFluidScalar.value=S.scalarTexture,b.uFluidNormal.value=S.normalTexture,LQ.uFluidScalar.value=S.scalarTexture,oQ&&t.audioTextures?.scopeWaveTex)oQ.warmup(qQ,32,{scopeWaveTex:t.audioTextures.scopeWaveTex,uploadAudioStep:t.uploadAudioStep,audioData:OQ,decayMul:1})},preRender(qQ,HQ,{qualityTier:OQ=0,isSoftwareGl:t=!1,dt:BQ=0.016666666666666666,time:MQ=0,audioTextures:VQ,ballistics:yQ,phosphorDecayMul:hQ=1}={}){if(S.syncBudget(qQ,{aspect:1.8,qualityTier:OQ,isSoftwareGl:t}))S.warmup(qQ,t?32:48,(s,uQ,iQ,cQ)=>{g(cQ+1,Math.max(0.45,tQ),Math.max(0.35,J0),Math.max(0.25,aQ),vQ)},0.016666666666666666);if(S.step(qQ,BQ,MQ),b.uFluidScalar.value=S.scalarTexture,b.uFluidNormal.value=S.normalTexture,LQ.uFluidScalar.value=S.scalarTexture,oQ&&VQ?.scopeWaveTex)oQ.step(qQ,{scopeWaveTex:VQ.scopeWaveTex,dt:BQ,time:MQ,energy:yQ?.energy??0.48,flux:yQ?.spectralFlux??0.16,idleBlend:yQ?.idleBlend??0,decayMul:hQ,sweepPhase:MQ}),XQ.map=oQ.texture;r.render(qQ,Z,HQ,N,{qualityTier:OQ,isSoftwareGl:t})},update({ballistics:qQ,camera:HQ,yaw:OQ,pitch:t,aspect:BQ,audioTextures:MQ,stageRig:VQ=0,ballisticsMode:yQ="precision"}){tQ=qQ.bass,J0=qQ.mid,aQ=qQ.high,vQ=yQ==="fast"?1.15:yQ==="smooth"?0.8:1,g(qQ.simTime,qQ.bass,qQ.mid,qQ.high,vQ);let hQ=2.85+qQ.bass*0.85+qQ.energy*0.3,w=1.24+(hQ-2.85)*0.16;for(let cQ=0;cQ<gQ;cQ++){let jQ=-3.35+cQ*w,RQ=(1-cQ*0.115)*(0.9+qQ.energy*0.14);AQ.set(jQ,3.9,0),y.identity(),O.set(RQ*(1+qQ.bass*0.16),RQ,RQ),KQ.compose(AQ,y,O),Z0.setMatrixAt(cQ,KQ)}if(Z0.instanceMatrix.needsUpdate=!0,b.uTime.value=qQ.simTime,b.uMach.value=hQ,b.uEnergy.value=qQ.energy,LQ.uTime.value=qQ.simTime,LQ.uMach.value=hQ,LQ.uEnergy.value=qQ.energy,LQ.uCentroid.value=qQ.spectralCentroid??0.5,fQ.uniforms.uEnergy.value=qQ.energy,fQ.uniforms.uCentroid.value=qQ.spectralCentroid??0.5,MQ?.spectrumTex)b.uAudioSpectrumTex.value=MQ.spectrumTex,LQ.uAudioSpectrumTex.value=MQ.spectrumTex;if(VQ===1)_.intensity=0.44,H.intensity=2.25;else if(VQ===2)H.color.setHex(6333946);else if(VQ===3)_.intensity=0.14,H.intensity=0.5;else H.color.setHex(14215423),_.intensity=0.82,H.intensity=1.85;c.intensity=9.5+qQ.bass*7.5+qQ.coreFlash*4.5,i.intensity=8.5+qQ.high*7.5,D.uniforms.uTime.value=qQ.simTime,D.uniforms.uAudioEnergy.value=qQ.energy,D.uniforms.uHighShimmer.value=qQ.high,J.uniforms.uTime.value=qQ.simTime,J.uniforms.uAudioEnergy.value=qQ.energy;let s=Y(BQ,{heroHalfWidth:8.6,heroHalfHeight:4.8,vFovDeg:44,minDist:13.2,maxDist:20.6}),uQ=Math.sin(qQ.slowTime*0.15)*0.1+OQ*0.38,iQ=3.85+Math.sin(qQ.slowTime*0.1)*0.28+t*2.2;return HQ.position.set(0.45+Math.sin(uQ)*s.distance,iQ,Math.cos(uQ)*s.distance),HQ.lookAt(TQ),{heatShimmer:0,shockStrength:0,schlierenStrength:0.0022+qQ.energy*0.0018,schlierenAxisY:0.52}},dispose(){d.forEach((qQ)=>qQ.dispose?.())}}}function C(Z,x,k={}){let d=[],U=($Q)=>{return d.push($Q),$Q},h=k.hdrFloatSupported!==!1;Z.background=new Q.Color(1446436),Z.fog=new Q.FogExp2(1906474,0.0082),Z.environment=x.envRT.texture;let n=U(nQ({preset:"alpenglow",sunElevationDeg:4.2,sunAzimuthDeg:180,turbidity:4.2,rayleigh:1.9,mieCoefficient:0.011,exposure:0.72}));Z.add(n.mesh);let S=new Q.HemisphereLight(7167136,2497044,0.82);Z.add(S);let g=new Q.DirectionalLight(16753746,2.25);g.position.set(0,6.5,-45),Z.add(g);let _=U(pQ({yLevel:0,hdrFloatSupported:h,clipBias:0.01})),H=CQ({reflectionTexture:_.texture,textureMatrix:_.textureMatrix,normalMap:x.desertSand.normalMap,roughnessMap:x.desertSand.roughnessMap,mode:"glacial-water",rippleIntensity:0.24,reflectStrength:1.15,roughnessScale:0.12,distortion:0.011,baseColor:new Q.Color(1117724),fogColor:new Q.Color(2760500),fogDensity:0.0075,accentLightPos:new Q.Vector3(0,5.5,-40),accentLightColor:new Q.Color(16751690),secondLightColor:new Q.Color(7231132)});U(H.material);let c=U(new Q.PlaneGeometry(240,180,1,1));c.rotateX(-Math.PI*0.5);let i=new Q.Mesh(c,H.material);i.position.set(0,0,-32),Z.add(i);let r=U($0({type:"valley-clouds",noise3D:x.noise3D,blueNoise:x.blueNoise,center:[0,2,-34],size:[98,5.5,22],density:0.22,steps:18,colorA:new Q.Color(5390966),colorB:new Q.Color(16753756)}));Z.add(r.mesh);let J=U(new Q.MeshStandardMaterial({color:1840936,roughness:0.94,metalness:0.02})),V=U(new Q.MeshStandardMaterial({color:723474,roughness:0.92,metalness:0.02})),N=U(new Q.PlaneGeometry(260,14,160,10)),D=N.attributes.position;for(let $Q=0;$Q<D.count;$Q++){let LQ=D.getX($Q),wQ=D.getY($Q),kQ=Math.max(0,(wQ+7)/14),gQ=Math.sin(LQ*0.038+0.7)*1.9+Math.cos(LQ*0.088)*0.95+Math.sin(LQ*0.19)*0.35,mQ=1-0.62*Math.exp(-Math.pow(LQ/40,2));D.setY($Q,wQ+(2.6+gQ)*kQ*mQ-4.2)}N.computeVertexNormals();let q=new Q.Mesh(N,J);q.position.set(0,0.85,-82),Z.add(q);let I=U(new Q.CylinderGeometry(8.5,11,0.65,24)),M=new Q.Mesh(I,V);M.scale.set(1.5,1,0.68),M.position.set(-17.8,-0.04,-5.8);let G=new Q.Mesh(I,V);G.scale.set(1.5,1,0.68),G.position.set(17.8,-0.04,-6.2),Z.add(M,G);let A=240,T=U(new Q.CylinderGeometry(0.012,0.036,2.3,5));T.translate(0,1.15,0);let f=new Q.InstancedMesh(T,V,A),b=j(60401);for(let $Q=0;$Q<A;$Q++){let wQ=($Q<A/2?-1:1)*(8.8+b()*14.5),kQ=-10.5+b()*10,gQ=0.75+b()*1.25;AQ.set(wQ,-0.05,kQ),y.setFromAxisAngle(dQ.set(0,0,1),(b()-0.5)*0.28),O.set(1,gQ,1),KQ.compose(AQ,y,O),f.setMatrixAt($Q,KQ)}f.instanceMatrix.needsUpdate=!0,Z.add(f);let p=4200,u=new Float32Array([0,0.02,0.16,0,0,-0.1,-0.46,0.04,-0.06,0,0.02,0.16,0.46,0.04,-0.06,0,0,-0.1,-0.06,0,-0.1,0.06,0,-0.1,0,0.05,0.24,-0.11,-0.01,-0.28,0.11,-0.01,-0.28,0,0.01,-0.06]),JQ=U(new Q.BufferGeometry);JQ.setAttribute("position",new Q.BufferAttribute(u,3)),JQ.computeVertexNormals();let YQ=j(60499),v=new Float32Array(p*4),R=new Float32Array(p*3);for(let $Q=0;$Q<p;$Q++){let LQ=$Q%3,wQ=$Q*0.61803398875%1*Math.PI*2,kQ=(YQ()-0.5)*2;v[$Q*4]=wQ,v[$Q*4+1]=kQ,v[$Q*4+2]=LQ,v[$Q*4+3]=7.5+YQ()*4.5;let gQ=YQ()*Math.PI*2,mQ=Math.pow(YQ(),0.55);R[$Q*3]=Math.cos(gQ)*mQ,R[$Q*3+1]=Math.sin(gQ)*mQ,R[$Q*3+2]=(YQ()-0.5)*2}JQ.setAttribute("aBirdSeed",new Q.InstancedBufferAttribute(v,4)),JQ.setAttribute("aBirdOffset",new Q.InstancedBufferAttribute(R,3));let l={uTime:{value:0},uSlowTime:{value:0},uEnergy:{value:0.45},uBass:{value:0.4},uFlux:{value:0.2},uAudioSpectrumTex:{value:x.noiseLut},uSunDir:{value:new Q.Vector3(0,0.14,-1).normalize()}},a=U(new Q.ShaderMaterial({side:Q.DoubleSide,uniforms:l,vertexShader:`attribute vec4 aBirdSeed;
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
}`})),ZQ=new Q.InstancedMesh(JQ,a,p),QQ=new Q.Matrix4;for(let $Q=0;$Q<p;$Q++)ZQ.setMatrixAt($Q,QQ);ZQ.instanceMatrix.needsUpdate=!0,ZQ.frustumCulled=!1,Z.add(ZQ);let FQ=new Q.Vector3(0,6.4,-17.5);return{id:"starling-murmuration",scaleTier:V0.TIER_2_FLUID,vFovDeg:46,exposure:0.96,chromatic:0.0009,vignette:0.26,grain:0.014,bloom:{strength:0.24,radius:0.26,threshold:1.48},cameraConfig:{baseDist:16.5,heroHalfWidth:11.5,margin:1.1,minFactor:0.88,maxFactor:1.45},getSceneMetrics:()=>({heroType:"starling-murmuration-flock",birdCount:p,usesAtmosphereSky:!0,usesPlanarReflection:!0,usesVolumetricStrata:!0,usesDiegeticEq:!0}),preRender($Q,LQ,{qualityTier:wQ=0,isSoftwareGl:kQ=!1}={}){_.render($Q,Z,LQ,i,{qualityTier:wQ,isSoftwareGl:kQ})},update({ballistics:$Q,camera:LQ,yaw:wQ,pitch:kQ,aspect:gQ,audioTextures:mQ,stageRig:fQ=0}){if(l.uTime.value=$Q.simTime,l.uSlowTime.value=$Q.slowTime,l.uEnergy.value=$Q.energy,l.uBass.value=$Q.bass,l.uFlux.value=$Q.spectralFlux??0.2,mQ?.spectrumTex)l.uAudioSpectrumTex.value=mQ.spectrumTex;if(fQ===1)g.intensity=2.85,S.intensity=0.56;else if(fQ===2)g.color.setHex(16739211);else if(fQ===3)g.intensity=1.05,S.intensity=0.26;else g.color.setHex(16753746),g.intensity=2.25,S.intensity=0.82;n.uniforms.uTime.value=$Q.simTime,n.uniforms.uAudioGlow.value=$Q.bass*0.45,r.uniforms.uTime.value=$Q.simTime,r.uniforms.uAudioEnergy.value=$Q.energy,r.uniforms.uHighShimmer.value=$Q.high,H.uniforms.uTime.value=$Q.simTime,H.uniforms.uAudioEnergy.value=$Q.energy;let EQ=Y(gQ,{heroHalfWidth:11,heroHalfHeight:5.8,vFovDeg:46,minDist:14,maxDist:22.5}),Z0=Math.sin($Q.slowTime*0.12)*0.12+wQ*0.36,oQ=3.25+Math.sin($Q.slowTime*0.09)*0.28+kQ*2;return LQ.position.set(Math.sin(Z0)*EQ.distance,oQ,-14.5+Math.cos(Z0)*EQ.distance),LQ.lookAt(FQ),SQ(AQ.set(0,0.08,-1),LQ,L),{heatShimmer:0,shockStrength:0,godRayX:L.x,godRayY:L.y,godRayStrength:L.visibility*(0.14+$Q.bass*0.1),godRayColor:16756322,godRayDecay:0.9}},dispose(){d.forEach(($Q)=>$Q.dispose?.())}}}function m(Z,x,k={}){let d=[],U=(WQ)=>{return d.push(WQ),WQ},h=k.hdrFloatSupported!==!1;Z.background=new Q.Color(395277),Z.fog=new Q.FogExp2(526864,0.016),Z.environment=x.envRT.texture;let n=U(nQ({preset:"alpenglow",sunElevationDeg:14,sunAzimuthDeg:215,turbidity:3.4,rayleigh:1.4,mieCoefficient:0.012,exposure:1.12,sunIntensity:2.2}));Z.add(n.mesh);let S=new Q.HemisphereLight(7111850,3878175,0.94);Z.add(S);let g=new Q.DirectionalLight(16761458,2.85);g.position.set(-14,22,-6),Z.add(g);let _=new Q.PointLight(16755276,22,30,1.45);_.position.set(1.2,4.4,-2.5),Z.add(_);let H=new Q.PointLight(16758882,18,28,1.45);H.position.set(2.2,3.8,-11.5),Z.add(H);let c=U(pQ({yLevel:0,hdrFloatSupported:h,clipBias:0.01})),i=CQ({reflectionTexture:c.texture,textureMatrix:c.textureMatrix,normalMap:x.brutalistConcrete.normalMap,roughnessMap:x.brutalistConcrete.roughnessMap,mode:"glacial-water",rippleIntensity:0.02,reflectStrength:0.96,roughnessScale:0.12,distortion:0.0025,baseColor:new Q.Color(395278),fogColor:new Q.Color(592658),fogDensity:0.013,accentLightPos:new Q.Vector3(0,8,-6),accentLightColor:new Q.Color(16760424),secondLightColor:new Q.Color(5402264)});U(i.material);let r=U(new Q.PlaneGeometry(66,76,1,1));r.rotateX(-Math.PI*0.5);let J=new Q.Mesh(r,i.material);J.position.set(0,0,-6),Z.add(J);let V=U($0({type:"street-fog",noise3D:x.noise3D,blueNoise:x.blueNoise,center:[0,2.8,-12],size:[32,9,14],density:0.22,steps:18,colorA:new Q.Color(3558254),colorB:new Q.Color(14455880)}));Z.add(V.mesh);let N=U(new Q.MeshStandardMaterial({color:7302248,map:x.brutalistConcrete.map,normalMap:x.brutalistConcrete.normalMap,normalScale:new Q.Vector2(1.55,1.55),roughnessMap:x.brutalistConcrete.roughnessMap,roughness:0.86,metalness:0.03})),D=U(new Q.MeshStandardMaterial({color:4606032,map:x.brutalistConcrete.map,normalMap:x.brutalistConcrete.normalMap,normalScale:new Q.Vector2(1.35,1.35),roughnessMap:x.brutalistConcrete.roughnessMap,roughness:0.88,metalness:0.04})),q=U(new Q.BoxGeometry(8.5,0.44,34)),I=new Q.Mesh(q,D);I.position.set(-7.6,0.22,-6);let M=new Q.Mesh(q,D);M.position.set(7.6,0.22,-6),Z.add(I,M);let G=U(new Q.BoxGeometry(1.75,13.8,2.15)),A=U(new Q.BoxGeometry(22,1.45,1.85));for(let WQ=0;WQ<7;WQ++){let XQ=4.5-WQ*4.2,_Q=new Q.Mesh(G,N);_Q.position.set(-8.6,6.9,XQ),_Q.rotation.z=-0.055;let TQ=new Q.Mesh(G,N);TQ.position.set(8.6,6.9,XQ),TQ.rotation.z=0.055,Z.add(_Q,TQ);let tQ=new Q.Mesh(A,D);tQ.position.set(0,12.8,XQ),Z.add(tQ)}let T=new Q.Mesh(U(new Q.BoxGeometry(9.6,15,2.2)),N);T.position.set(-5.7,7.5,-22.5);let f=new Q.Mesh(U(new Q.BoxGeometry(9.6,15,2.2)),N);f.position.set(5.7,7.5,-22.5);let b=new Q.Mesh(U(new Q.BoxGeometry(3.2,3,2.2)),N);b.position.set(0,13.5,-22.5);let p=new Q.Mesh(U(new Q.BoxGeometry(3.8,0.62,2.2)),D);p.position.set(0,0.31,-13.5),Z.add(T,f,b,p);let u=U(new Q.BoxGeometry(1.6,15,38)),JQ=new Q.Mesh(u,D);JQ.position.set(-14.5,7.5,-6);let YQ=new Q.Mesh(u,D);YQ.position.set(14.5,7.5,-6),Z.add(JQ,YQ);let v=7,R=U(new Q.PlaneGeometry(2.35,17.8,1,1)),l=new Float32Array(v);for(let WQ=0;WQ<v;WQ++)l[WQ]=WQ/(v-1);R.setAttribute("aShaftIdx",new Q.InstancedBufferAttribute(l,1));let a={uTime:{value:0},uEnergy:{value:0.45},uBass:{value:0.4},uAudioSpectrumTex:{value:x.noiseLut},uNoiseLut:{value:x.noiseLut}},ZQ=U(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,side:Q.DoubleSide,blending:Q.AdditiveBlending,uniforms:a,vertexShader:`attribute float aShaftIdx;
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
}`})),QQ=new Q.InstancedMesh(R,ZQ,v);for(let WQ=0;WQ<v;WQ++){let XQ=3.2-WQ*4,_Q=-0.35+WQ%2*0.45;AQ.set(_Q,6.8,XQ),y.setFromAxisAngle(dQ.set(0,0,1),0.44),O.set(1,1,1),KQ.compose(AQ,y,O),QQ.setMatrixAt(WQ,KQ)}QQ.instanceMatrix.needsUpdate=!0,QQ.frustumCulled=!1,Z.add(QQ);let FQ=U(new Q.PlaneGeometry(3.6,1.85,1,1));FQ.rotateX(-Math.PI*0.5),FQ.setAttribute("aShaftIdx",new Q.InstancedBufferAttribute(l,1));let $Q=U(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:a,vertexShader:`attribute float aShaftIdx;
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
}`})),LQ=new Q.InstancedMesh(FQ,$Q,v);for(let WQ=0;WQ<v;WQ++){let XQ=3.2-WQ*4,_Q=2.65+WQ%2*0.45;AQ.set(_Q,0.46,XQ),y.identity(),O.set(1,1,1),KQ.compose(AQ,y,O),LQ.setMatrixAt(WQ,KQ)}LQ.instanceMatrix.needsUpdate=!0,LQ.frustumCulled=!1,Z.add(LQ);let wQ=U(new Q.MeshBasicMaterial({color:new Q.Color(1.65,1.18,0.82),transparent:!0,opacity:0.42,blending:Q.AdditiveBlending,depthWrite:!1})),kQ=new Q.Mesh(U(new Q.PlaneGeometry(1.78,12)),wQ);kQ.position.set(0,6.2,-21.2),Z.add(kQ);let gQ=6000,mQ=j(60505),fQ=new Float32Array(gQ*3),EQ=new Float32Array(gQ*3);for(let WQ=0;WQ<gQ;WQ++){let XQ=WQ%v,_Q=3.2-XQ*4,TQ=0.6+mQ()*11.2,tQ=-0.35+XQ%2*0.45-(TQ-6.8)*Math.tan(0.44);fQ[WQ*3]=tQ+(mQ()-0.5)*2.4,fQ[WQ*3+1]=TQ,fQ[WQ*3+2]=_Q+(mQ()-0.5)*1.4,EQ[WQ*3]=mQ(),EQ[WQ*3+1]=mQ(),EQ[WQ*3+2]=0.65+mQ()*1.15}let Z0=U(new Q.BufferGeometry);Z0.setAttribute("position",new Q.BufferAttribute(fQ,3)),Z0.setAttribute("aSeed",new Q.BufferAttribute(EQ,3));let oQ={uTime:{value:0},uPixelRatio:{value:1},uFlux:{value:0.2},uEnergy:{value:0.45}},W0=U(new Q.ShaderMaterial({transparent:!0,depthWrite:!1,blending:Q.AdditiveBlending,uniforms:oQ,vertexShader:`attribute vec3 aSeed;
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
}`})),bQ=new Q.Points(Z0,W0);bQ.layers.set(zQ),Z.add(bQ);let PQ=new Q.Vector3(0.9,4.4,-12.5);return{id:"brutalist-sanctuary",scaleTier:V0.TIER_1_COSMIC,vFovDeg:46,exposure:1.04,chromatic:0.0009,vignette:0.24,grain:0.014,bloom:{strength:0.34,radius:0.3,threshold:1.1},cameraConfig:{baseDist:16.5,heroHalfWidth:9.8,margin:1.12,minFactor:0.88,maxFactor:1.44},getSceneMetrics:()=>({heroType:"brutalist-light-sanctuary",shaftCount:v,dustMoteCount:gQ,usesAtmosphereSky:!0,usesPlanarReflection:!0,usesVolumetricStrata:!0,usesDiegeticEq:!0}),preRender(WQ,XQ,{qualityTier:_Q=0,isSoftwareGl:TQ=!1}={}){c.render(WQ,Z,XQ,J,{qualityTier:_Q,isSoftwareGl:TQ})},update({ballistics:WQ,camera:XQ,yaw:_Q,pitch:TQ,aspect:tQ,pixelRatio:J0,audioTextures:aQ,stageRig:vQ=0}){if(a.uTime.value=WQ.simTime,a.uEnergy.value=WQ.energy,a.uBass.value=WQ.bass,aQ?.spectrumTex)a.uAudioSpectrumTex.value=aQ.spectrumTex;if(oQ.uTime.value=WQ.simTime,oQ.uPixelRatio.value=J0||1,oQ.uFlux.value=WQ.spectralFlux??0.2,oQ.uEnergy.value=WQ.energy,vQ===1)g.intensity=3.1,S.intensity=0.34;else if(vQ===2)g.color.setHex(6333946);else if(vQ===3)g.intensity=1.1,S.intensity=0.14;else g.color.setHex(16760424),g.intensity=2.85,S.intensity=0.94;_.intensity=20+WQ.bass*14,H.intensity=16+WQ.mid*12,n.uniforms.uTime.value=WQ.simTime,n.uniforms.uAudioGlow.value=WQ.bass*0.4,V.uniforms.uTime.value=WQ.simTime,V.uniforms.uAudioEnergy.value=WQ.energy,V.uniforms.uHighShimmer.value=WQ.high,i.uniforms.uTime.value=WQ.simTime,i.uniforms.uAudioEnergy.value=WQ.energy;let qQ=Y(tQ,{heroHalfWidth:9.8,heroHalfHeight:5.4,vFovDeg:46,minDist:14.5,maxDist:22}),HQ=-0.17+Math.sin(WQ.slowTime*0.12)*0.09+_Q*0.34,OQ=3.65+Math.sin(WQ.slowTime*0.09)*0.25+TQ*2;return XQ.position.set(Math.sin(HQ)*qQ.distance,OQ,-6+Math.cos(HQ)*qQ.distance),XQ.lookAt(PQ),SQ(AQ.set(-0.22,0.32,-1),XQ,L),{heatShimmer:0,shockStrength:0,godRayX:L.x,godRayY:L.y,godRayStrength:L.visibility*(0.14+WQ.bass*0.1),godRayColor:16761976,godRayDecay:0.9}},dispose(){d.forEach((WQ)=>WQ.dispose?.())}}}return Object.assign({},{buildQuantumBlochScene:K.buildQuantumBlochScene},{computeBlochSpinorState:z,computeFogMatrixScatter:B,computeMachDiamondField:$,computeMurmurationFlockState:P,computeBrutalistShaftIntensity:X,computeBatch6CameraFraming:Y,buildFogMatrixScene:W,buildSchlierenMachScene:F,buildStarlingMurmurationScene:C,buildBrutalistSanctuaryScene:m})}();let{registerArchivedCinemaBuilders:J$}=IQ["cinema-scenes.js"],p9=IQ["cinema-scenes-archive-core.js"],A8=IQ["cinema-scenes-batch1.js"],K9=IQ["cinema-scenes-fluid.js"],b8=IQ["cinema-scenes-rebuilds.js"],l8=IQ["cinema-scenes-batch3.js"],V9=IQ["cinema-scenes-batch4.js"],Y9=IQ["cinema-scenes-batch5.js"],c8=IQ["cinema-scenes-batch6.js"];if(J$({"caldera-infrasound":p9.buildCalderaInfrasoundScene,"theia-impact":p9.buildTheiaImpactScene,"neon-rain":A8.buildNeonRainScene,"iceland-aurora":A8.buildIcelandAuroraScene,"solar-eclipse":A8.buildSolarEclipseScene,"dolomites-alpenglow":A8.buildDolomitesAlpenglowScene,"sahara-dunes":A8.buildSaharaDunesScene,"abyssal-ink-gold":K9.buildAbyssalInkGoldScene,"pelagic-swell":K9.buildPelagicSwellScene,"supercell-mesocyclone":K9.buildSupercellMesocycloneScene,"metro-monorail":b8.buildMetroMonorailScene,"orbital-observatory":b8.buildOrbitalObservatoryScene,"subglacial-cavern":b8.buildSubglacialCavernScene,"hydrothermal-vents":b8.buildHydrothermalVentsScene,"kyoto-bamboo-rain":l8.buildKyotoBambooRainScene,"venice-canal":l8.buildVeniceCanalScene,"cosmic-web":l8.buildCosmicWebScene,"ligo-chirp":l8.buildLigoChirpScene,"gargantua-accretion":V9.buildGargantuaAccretionScene,"anamorphic-rig":V9.buildAnamorphicRigScene,"bose-einstein":V9.buildBoseEinsteinScene,"cathedral-rose":Y9.buildCathedralRoseScene,"holographic-stage":Y9.buildHolographicStageScene,"neon-gallery":Y9.buildNeonGalleryScene,"fog-matrix":c8.buildFogMatrixScene,"schlieren-mach":c8.buildSchlierenMachScene,"starling-murmuration":c8.buildStarlingMurmurationScene,"brutalist-sanctuary":c8.buildBrutalistSanctuaryScene}),window.__SONORA_ARCHIVE_LOADED_ENGINES__=window.__SONORA_ARCHIVE_LOADED_ENGINES__||{},window.__SONORA_ARCHIVE_LOADED_ENGINES__.cinema=!0,window.__SONORA_ARCHIVE_LOADED_ENGINES__.webgl&&window.__SONORA_ARCHIVE_LOADED_ENGINES__.cinema&&window.__SONORA_ARCHIVE_LOADED_ENGINES__.canvas)window.__SONORA_ARCHIVE_CHUNK_LOADED__=!0;return!0}if(window.__SONORA_ARCHIVE_READY_BY_ENGINE__=window.__SONORA_ARCHIVE_READY_BY_ENGINE__||{},window.__SONORA_MODS__)window.__SONORA_ARCHIVE_READY_BY_ENGINE__.cinema=Promise.resolve(g9());else if(window.__SONORA_BOOT_READY__&&typeof window.__SONORA_BOOT_READY__.then==="function")window.__SONORA_ARCHIVE_READY_BY_ENGINE__.cinema=window.__SONORA_BOOT_READY__.then(function(){return g9()},function(){return!1});else window.__SONORA_ARCHIVE_READY_BY_ENGINE__.cinema=Promise.resolve(!1)})();

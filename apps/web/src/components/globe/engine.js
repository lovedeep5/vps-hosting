/* eslint-disable */
// Ported from style-guide-v4.html (keep both in sync). Plain JS on purpose: hot render loop.
// createGlobe(canvas,{reduce}) -> {start, stop, destroy}. Listens for the window 'themechange' event.
/* Particle globe. Everything is a particle, splatted into an additive light buffer (sub-pixel,
   dense areas glow) and tone mapped, like the old fibre sphere:
   land = shimmering dots on a 1° grid, borders and coastlines = chains of finer dots,
   ocean = faint dots drifting in slow currents, plus a dust shell for the atmosphere.
   The far side shows through faintly. Flights hop city to city as particle streams along raised
   great-circle arcs. Hover: spin eases to a stop, the country under the cursor lights up yellow,
   and particles part around the cursor on a slow elastic spring. Drag turns it with momentum;
   click bursts the surface and sends a flight to the clicked spot. */
let geoP=null;
const DEG=Math.PI/180;
const uv=(lon,lat)=>{const l=lon*DEG,p=lat*DEG,c=Math.cos(p);return[c*Math.sin(l),Math.sin(p),c*Math.cos(l)]};
/* Map data: vendor/world.js (Natural Earth 10m, India point of view, simplified, ~54 KB), local and offline.
   window.WORLD={q,a,c}: a = space-separated arcs (shared borders stored once), each a run of
   delta + zigzag base64 varints in units of q degrees; c = [[name,[[[arc ref,...] ring,...] polygon,...]],...],
   ref ~i means arc i reversed. Decoded here into flat [lon,lat,...] rings. */
function loadGeo(){return geoP||(geoP=import('./world-data.js').then(mod=>{
  const W=mod.default;
  const B='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_',arcs=W.a.split(' ').map(str=>{
    const o=[];let v=0,sh=0,n=0,x=0,y=0;
    for(let i=0;i<str.length;i++){const c=B.indexOf(str[i]);v|=(c&31)<<sh;sh+=5;if(c&32)continue;
      const d=v&1?-((v+1)>>1):v>>1;v=sh=0;if(n++&1){y+=d;o.push(x*W.q,y*W.q)}else x+=d}
    return o});
  const ring=refs=>{const o=[];for(const r of refs){const a=r<0?arcs[~r]:arcs[r],m=a.length/2;
    for(let k=0;k<m-(m>1?1:0);k++){const j=r<0?m-1-k:k;o.push(a[2*j],a[2*j+1])}}return o};
  const feats=[];
  for(const[name,ps]of W.c){const polys=ps.map(p=>p.map(ring)),b=[1e9,1e9,-1e9,-1e9];
    for(const p of polys)for(const r of p)for(let i=0;i<r.length;i+=2){const x=r[i],y=r[i+1];if(x<b[0])b[0]=x;if(y<b[1])b[1]=y;if(x>b[2])b[2]=x;if(y>b[3])b[3]=y}
    feats.push({name,polys,b,idx:feats.length})}
  const inRing=(r,x,y)=>{let c=false;for(let i=0,j=r.length-2;i<r.length;j=i,i+=2){const xi=r[i],yi=r[i+1],xj=r[j],yj=r[j+1];
    if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)c=!c}return c};
  const hit=(x,y)=>{for(const f of feats){const b=f.b;if(x<b[0]||x>b[2]||y<b[1]||y>b[3])continue;
    for(const p of f.polys){let c=false;for(const r of p)if(inRing(r,x,y))c=!c;if(c)return f}}return null};
  // land particles on a ~1° grid, each tagged with its country
  const land=[],lf=[];
  for(let lat=-56;lat<=78;lat+=1){const st=1/Math.max(.25,Math.cos(lat*DEG)),o=((lat*7.3)%st+st)%st;
    for(let lon=-180+o;lon<180;lon+=st){const f=hit(lon,lat);if(f){land.push(...uv(lon,lat));lf.push(f.idx)}}}
  // border and coastline particles, sampled every ~0.6° along the arcs
  const bord=[];
  for(const a of arcs)for(let i=2;i<a.length;i+=2){const x0=a[i-2],y0=a[i-1],x1=a[i],y1=a[i+1];
    const L=Math.hypot((x1-x0)*Math.cos((y0+y1)/2*DEG),y1-y0),n=Math.max(1,Math.round(L/.6));
    for(let k=0;k<n;k++)bord.push(...uv(x0+(x1-x0)*k/n,y0+(y1-y0)*k/n))}
  return{feats,hit,land:new Float32Array(land),lf:new Int16Array(lf),bord:new Float32Array(bord)}})
  .catch(e=>{console.warn('globe data unavailable',e);return null}))}

const CITIES=[['NYC',-74,40.7],['SFO',-122.4,37.8,-1],['TOR',-79.4,43.7,-1],['GRU',-46.6,-23.5],['LON',-.1,51.5,-1],['FRA',8.7,50.1],
  ['JNB',28,-26.2],['DXB',55.3,25.3,-1],['BOM',72.9,19.1],['SIN',103.8,1.35],['TYO',139.7,35.7],['SYD',151.2,-33.9]]
  .map(([n,lon,lat,side])=>({n,v:uv(lon,lat),side:side||1}));

export function createGlobe(canvas,{reduce=false}={}){
  const ctx=canvas.getContext('2d');let W=0,H=0,q=1,bw=0,bh=0,acc=null,img=null,raf=0,run=false,last=0,geo=null,t=0;
  const hash=i=>{const s=Math.sin(i*12.9898)*43758.5453;return s-Math.floor(s)};
  // surface particles: kind 0 land, 1 border, 2 ocean. Ocean ones move, so they keep lon/lat.
  let N=0,PX,PY,PZ,KIND,FEAT,SEED,OX,OY,VX,VY,SX,SY;
  const OCN=2400,olon=new Float32Array(OCN),olat=new Float32Array(OCN),ospd=new Float32Array(OCN);
  for(let i=0;i<OCN;i++){const y=1-2*(i+.5)/OCN,lat=Math.asin(y);olat[i]=lat;olon[i]=(i*2.39996323)%(2*Math.PI);
    const band=Math.abs(lat)<.4?-1:1;ospd[i]=band*(.012+hash(i+3)*.02)}
  const dust=[];
  for(let i=0;i<1700;i++){const u=Math.random()*2-1,th=Math.random()*Math.PI*2,rr=Math.sqrt(1-u*u),
    near=i<1200,d=near?1.02+Math.pow(Math.random(),3)*.2:1.28+Math.random()*.6;
    dust.push([Math.cos(th)*rr*d,u*d,Math.sin(th)*rr*d,Math.random(),near?1:0])}
  function build(){const L=geo?geo.land.length/3:0,Bn=geo?geo.bord.length/3:0;N=L+Bn+OCN;
    PX=new Float32Array(N);PY=new Float32Array(N);PZ=new Float32Array(N);KIND=new Uint8Array(N);FEAT=new Int16Array(N).fill(-1);SEED=new Float32Array(N);
    OX=new Float32Array(N);OY=new Float32Array(N);VX=new Float32Array(N);VY=new Float32Array(N);SX=new Float32Array(N);SY=new Float32Array(N);
    let j=0;
    for(let i=0;i<L;i++,j++){PX[j]=geo.land[i*3];PY[j]=geo.land[i*3+1];PZ[j]=geo.land[i*3+2];FEAT[j]=geo.lf[i];SEED[j]=hash(j+1)}
    for(let i=0;i<Bn;i++,j++){PX[j]=geo.bord[i*3];PY[j]=geo.bord[i*3+1];PZ[j]=geo.bord[i*3+2];KIND[j]=1;SEED[j]=hash(j+1)}
    for(let i=0;i<OCN;i++,j++){KIND[j]=2;SEED[j]=hash(i+7)}}
  build();
  const SPIN=.07,mouse={x:0,y:0,tx:0,ty:0},rot={yaw:-.95,vel:SPIN,drag:false,lx:0,ly:0,lt:0,moved:0,tilt:.2};
  const ptr={x:-1e4,y:-1e4,on:false},hov={f:null,a:0,idx:-1},intro={e:1,v:0},sp={s:0,v:0,target:0},pv={x:0,y:0,set:false};
  let flights=[],ripples=[],rings=[],nextAt=.4,at=CITIES[4],R=1,cx=0,cy=0,cY=1,sY=0,cT=1,sT=0,energy=0;
  const P=[0,0,0];
  const view=(x,y,z,o)=>{const x1=x*cY+z*sY,z1=z*cY-x*sY;o[0]=x1;o[1]=y*cT-z1*sT;o[2]=y*sT+z1*cT;return o};
  const SH=[.04,.36,.2],IM=[.32,.8,.53],LI=[.62,.96,.76],WH=[1,.97,.91],YL=[1,.84,.25];
  const mix3=(a,b,k)=>[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k];
  function size(){const b=canvas.getBoundingClientRect();W=b.width;H=b.height;if(!W||!H)return;
    q=Math.min(devicePixelRatio||1,1.5);bw=Math.max(2,Math.round(W*q));bh=Math.max(2,Math.round(H*q));
    canvas.width=bw;canvas.height=bh;acc=new Float32Array(bw*bh*3);img=ctx.createImageData(bw,bh)}
  function splat(x,y,r,g,b){x*=q;y*=q;const ix=x|0,iy=y|0;if(ix<0||iy<0||ix>=bw-1||iy>=bh-1)return;
    const fx=x-ix,fy=y-iy,w00=(1-fx)*(1-fy),w10=fx*(1-fy),w01=(1-fx)*fy,w11=fx*fy,o=(iy*bw+ix)*3,o2=o+bw*3;
    acc[o]+=r*w00;acc[o+1]+=g*w00;acc[o+2]+=b*w00;acc[o+3]+=r*w10;acc[o+4]+=g*w10;acc[o+5]+=b*w10;
    acc[o2]+=r*w01;acc[o2+1]+=g*w01;acc[o2+2]+=b*w01;acc[o2+3]+=r*w11;acc[o2+4]+=g*w11;acc[o2+5]+=b*w11}
  const RING=[[1,0],[.5,.87],[-.5,.87],[-1,0],[-.5,-.87],[.5,-.87]];
  function dot(x,y,c,a,sz){if(a<=.002)return;let r=c[0]*a,g=c[1]*a,b=c[2]*a;
    if(!sz||sz<1.35){splat(x,y,r,g,b);return}
    const k=(sz-1)*.5,area=Math.min(4,sz*sz*.55);r*=area;g*=area;b*=area;
    splat(x,y,r*.4,g*.4,b*.4);for(const[u,v]of RING)splat(x+u*k,y+v*k,r*.1,g*.1,b*.1)}
  // push a screen point away from the hover pivot (gentle, so the country stays readable)
  let QX=0,QY=0;
  const spread=(x,y,w)=>{QX=x;QY=y;if(sp.s<.001&&sp.s>-.001)return;const dx=x-pv.x,dy=y-pv.y,d=Math.hypot(dx,dy)+.001;
    const amt=sp.s*w*(4+30*Math.exp(-d*d/7000))*Math.min(1,d/10);QX=x+dx/d*amt;QY=y+dy/d*amt};
  const slerp=(a,b,om,s,o)=>{const k=Math.sin(om),u=Math.sin((1-s)*om)/k,w=Math.sin(s*om)/k;
    o[0]=a[0]*u+b[0]*w;o[1]=a[1]*u+b[1]*w;o[2]=a[2]*u+b[2]*w;return o};
  const ease=s=>s<.5?2*s*s:1-Math.pow(-2*s+2,2)/2;
  const ang=(a,b)=>Math.acos(Math.max(-1,Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])));
  function launch(from,to){const om=ang(from.v,to.v);if(om<.05)return;flights.push({a:from.v,b:to.v,om,h:.05+.2*om/Math.PI,p:0,dur:2.6+om*1.4,id:Math.random()*1e3})}
  function nextFlight(){const opts=CITIES.filter(c=>c!==at&&ang(c.v,at.v)>.45&&ang(c.v,at.v)<2.4);
    const to=opts.length?opts[Math.floor(Math.random()*opts.length)]:CITIES[(CITIES.indexOf(at)+5)%CITIES.length]||CITIES[4];launch(at,to);at=to}
  const arcPt=(f,s,o)=>{slerp(f.a,f.b,f.om,s,o);const k=1+f.h*Math.sin(Math.PI*s);view(o[0]*k,o[1]*k,o[2]*k,o);
    return o[2]>0||o[0]*o[0]+o[1]*o[1]>1};
  function frame(dt){
    if(!W)size();if(!acc)return;acc.fill(0);t+=dt;
    mouse.x+=(mouse.tx-mouse.x)*.04;mouse.y+=(mouse.ty-mouse.y)*.04;
    sp.v+=(1.2*(sp.target-sp.s)-1.35*sp.v)*dt;sp.s+=sp.v*dt;
    if(sp.target>0){if(!pv.set){pv.x=ptr.x;pv.y=ptr.y;pv.set=true}const k=1-Math.exp(-dt/.8);pv.x+=(ptr.x-pv.x)*k;pv.y+=(ptr.y-pv.y)*k}
    if(!rot.drag){const want=ptr.on?0:SPIN;rot.vel+=(want-rot.vel)*(1-Math.exp(-dt/(ptr.on?.8:2.4)));rot.yaw+=rot.vel*dt}
    hov.a+=((hov.f&&ptr.on?1:0)-hov.a)*(1-Math.exp(-dt/.25));if(hov.f)hov.idx=hov.f.idx;
    if(intro.e!==1||intro.v){intro.v+=(45*(1-intro.e)-12*intro.v)*dt;intro.e+=intro.v*dt;
      if(Math.abs(1-intro.e)<.001&&Math.abs(intro.v)<.001){intro.e=1;intro.v=0}}
    const e=intro.e,ea=Math.min(1,Math.max(0,e));
    R=Math.min(W,H)*.34;cx=W/2;cy=H*.47;
    const Y=rot.yaw+mouse.x*.2,T=rot.tilt+mouse.y*.12;cY=Math.cos(Y);sY=Math.sin(Y);cT=Math.cos(T);sT=Math.sin(T);
    for(let i=rings.length-1;i>=0;i--)if(t-rings[i].t0>1.6)rings.splice(i,1);
    const live=energy>0;energy=0;
    const L0=-.45,L1=.5,L2=.74,moving=sp.s>.001||sp.s<-.001;
    // surface
    for(let j=0;j<N;j++){const kind=KIND[j],seed=SEED[j];let x,y,z;
      if(kind===2){const o=j-(N-OCN);olon[o]+=ospd[o]*dt;const la=olat[o]+.04*Math.sin(t*.3+olon[o]*3),c=Math.cos(la);
        x=c*Math.sin(olon[o]);y=Math.sin(la);z=c*Math.cos(olon[o])}else{x=PX[j];y=PY[j];z=PZ[j]}
      const k=(1+(kind===0?.008*Math.sin(t*1.1+seed*40):0))*(e<1?1+(1-e)*(seed-.3)*1.4:1);
      view(x*k,y*k,z*k,P);const nz=P[2],front=nz>0;
      if(!front&&kind===2)continue;
      let px=cx+P[0]*R,py=cy-P[1]*R;SX[j]=px;SY[j]=py;
      if(live||OX[j]||OY[j]){VX[j]+=(-100*OX[j]-8*VX[j])*dt;VY[j]+=(-100*OY[j]-8*VY[j])*dt;OX[j]+=VX[j]*dt;OY[j]+=VY[j]*dt;
        if(Math.abs(OX[j])+Math.abs(OY[j])+Math.abs(VX[j])+Math.abs(VY[j])<.02)OX[j]=OY[j]=VX[j]=VY[j]=0;else energy++}
      px+=OX[j];py+=OY[j];
      if(moving){spread(px,py,(.7+.6*seed)*(front?1:.5));px=QX;py=QY}
      const light=front?Math.max(0,P[0]*L0+P[1]*L1+nz*L2):0,rim=front?Math.pow(1-nz,3)*Math.max(0,-P[0]*.55-P[1]*.85):0;
      let boost=0;for(const r of rings){const age=t-r.t0,dd=Math.hypot(px-r.x,py-r.y)-age*420;boost+=Math.exp(-dd*dd/600)*(1-age/1.6)}
      const tw=.8+.2*Math.sin(t*2+seed*50);
      if(kind===0){const hl=FEAT[j]===hov.idx?hov.a:0;
        let a=(front?(.2+.6*light)*Math.min(1,nz*4+.15)+rim*1.3:.05)*tw+boost*.8;a*=ea;
        let c=mix3(IM,LI,light*.8);if(hl>0)c=mix3(c,YL,hl),a*=1+hl*(front?.9:0);
        dot(px,py,c,a,.9+Math.pow(seed,6)*1.8+rim*.8+hl*.4)}
      else if(kind===1){let a=(front?(.28+.4*light)*Math.min(1,nz*4+.1)+rim*1.2:.035)*ea*(.85+.15*Math.sin(t*1.6-j*.05))+boost;
        dot(px,py,mix3(LI,WH,.3+rim*.5),a,.9)}
      else{const a=(.05+.07*light)*Math.min(1,nz*3)*ea*tw+boost*.5;dot(px,py,mix3(SH,IM,.6),a,.9+Math.pow(seed,8)*1.2)}}
    // atmosphere dust
    for(const[dx0,dy0,dz0,r,near]of dust){const drift=(near?.02:.04)*Math.sin(t*.25+dx0*7+dz0*5+r*6);
      view(dx0*(1+drift),dy0*(1+drift),dz0*(1+drift),P);
      const nl=Math.max(0,(P[0]*-.55-P[1]*.85)/Math.hypot(P[0],P[1],.001));
      let px=cx+P[0]*R,py=cy-P[1]*R;if(moving){spread(px,py,(near?1.1:1.3)*(.7+.6*r));px=QX;py=QY}
      dot(px,py,mix3(LI,WH,nl*.5),(near?.05+nl*.2:.04+r*.06)*(P[2]>0?1:.5)*ea,.9+Math.pow(r,5)*2)}
    // flights as particle streams
    if(!reduce&&run){nextAt-=dt;if(nextAt<=0&&flights.length<5){nextFlight();nextAt=1.6+Math.random()*.8}}
    for(let j=flights.length-1;j>=0;j--){const f=flights[j],prev=f.p;f.p+=dt/f.dur;
      if(prev<1&&f.p>=1)ripples.push({v:f.b,t:0});if(f.p>=1.55){flights.splice(j,1);continue}
      const head=ease(Math.min(1,f.p)),tail=ease(Math.min(1,Math.max(0,(f.p-.5)/1.05))),fade=(f.p>1.3?1-(f.p-1.3)/.25:1)*ea;
      for(let k=0;k<=36;k++)if(arcPt(f,k/36,P))dot(cx+P[0]*R,cy-P[1]*R,LI,.07*fade);
      const M=70;
      for(let k=0;k<=M;k++){const u=k/M,s=tail+(head-tail)*u;if(!arcPt(f,s,P))continue;
        const hs=hash(f.id+k),sc=(1-u)*(1-u)*7,wob=Math.sin(t*3+hs*20);
        const px=cx+P[0]*R+(hs-.5)*sc+wob*sc*.3,py=cy-P[1]*R+(hash(f.id+k+.5)-.5)*sc;
        dot(px,py,mix3(YL,WH,u*u*.6),Math.pow(u,1.4)*.9*fade,.9+u*1.1)}
      if(f.p<1&&arcPt(f,head,P)){const x=cx+P[0]*R,y=cy-P[1]*R;dot(x,y,WH,1.4*ea,3.2);dot(x,y,YL,.5*ea,5.5)}}
    // tone map the light buffer to transparent pixels; on the light theme the same light is drawn as dark ink
    const d=img.data,n=bw*bh,LT=document.documentElement.dataset.theme==='light',dk=LT?.36*255:255,am=LT?3.6:2.1;
    for(let p=0,o=0,j=0;p<n;p++,o+=3,j+=4){const r=acc[o],g=acc[o+1],b=acc[o+2];
      if(r+g+b<.002){d[j+3]=0;continue}
      const vr=r/(1+r*.55),vg=g/(1+g*.55),vb=b/(1+b*.55),m=Math.max(vr,vg,vb,1e-4),a=Math.min(1,m*am);
      d[j]=vr/m*dk;d[j+1]=vg/m*dk;d[j+2]=vb/m*dk;d[j+3]=a*255}
    ctx.putImageData(img,0,0);
    // crisp overlay in CSS pixels: soft halo behind, landing ripples, cities, hover label
    const TC=LT?{tx:'24,28,26',ring:'30,120,75',yl:'176,124,0',bg:'rgba(250,250,247,.92)',halo:'60,160,100'}:{tx:'240,238,228',ring:'158,245,194',yl:'255,214,64',bg:'rgba(8,8,8,.85)',halo:'82,204,135'};
    ctx.setTransform(q,0,0,q,0,0);ctx.globalAlpha=ea;
    ctx.globalCompositeOperation='destination-over';
    const g=ctx.createRadialGradient(cx,cy,R*.7,cx,cy,R*1.35);g.addColorStop(0,`rgba(${TC.halo},.07)`);g.addColorStop(.75,`rgba(${TC.halo},.05)`);g.addColorStop(1,`rgba(${TC.halo},0)`);
    ctx.fillStyle=g;ctx.beginPath();ctx.arc(cx,cy,R*1.35,0,7);ctx.fill();ctx.globalCompositeOperation='source-over';
    for(let j=ripples.length-1;j>=0;j--){const r=ripples[j];r.t+=dt;if(r.t>1.6){ripples.splice(j,1);continue}
      view(...r.v,P);if(P[2]<0)continue;const k=r.t/1.6;
      ctx.strokeStyle=`rgba(${TC.yl},${(1-k)*.8})`;ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(cx+P[0]*R,cy-P[1]*R,3+k*18,0,7);ctx.stroke()}
    ctx.font='500 9.5px "Geist Mono", ui-monospace, monospace';ctx.textBaseline='middle';
    for(const c of CITIES){view(...c.v,P);if(P[2]<.05)continue;const x=cx+P[0]*R,y=cy-P[1]*R,a=Math.min(1,P[2]*2);
      ctx.fillStyle=`rgba(${TC.tx},${a*.95})`;ctx.beginPath();ctx.arc(x,y,1.8,0,7);ctx.fill();
      ctx.strokeStyle=`rgba(${TC.ring},${a*.35})`;ctx.lineWidth=1;ctx.beginPath();ctx.arc(x,y,4.5+Math.sin(t*2+c.v[0]*9)*.8,0,7);ctx.stroke();
      ctx.fillStyle=`rgba(${TC.tx},${a*.55})`;ctx.textAlign=c.side>0?'left':'right';ctx.fillText(c.n,x+8*c.side,y)}
    ctx.textAlign='left';
    if(hov.f&&hov.a>.05){const tx=hov.f.name.toUpperCase(),w=ctx.measureText(tx).width;let x=ptr.x+16,y=ptr.y-18;if(x+w+18>W)x=ptr.x-w-34;
      ctx.globalAlpha=ea*hov.a;ctx.fillStyle=TC.bg;ctx.fillRect(x,y-9,w+18,18);ctx.strokeStyle=`rgba(${TC.yl},.5)`;ctx.lineWidth=1;ctx.strokeRect(x+.5,y-8.5,w+17,17);
      ctx.fillStyle=`rgb(${TC.yl})`;ctx.fillRect(x+6,y-2,4,4);ctx.fillStyle=`rgba(${TC.tx},.95)`;ctx.fillText(tx,x+14,y)}
    ctx.globalAlpha=1;ctx.setTransform(1,0,0,1,0,0);
  }
  function invert(x,y){const vx=(x-cx)/R,vy=(cy-y)/R,d=vx*vx+vy*vy;if(d>1)return null;const vz=Math.sqrt(1-d);
    const y0=vy*cT+vz*sT,z1=-vy*sT+vz*cT,x0=vx*cY-z1*sY,z0=vx*sY+z1*cY;
    return{v:[x0,y0,z0],lon:Math.atan2(x0,z0)/DEG,lat:Math.asin(Math.max(-1,Math.min(1,y0)))/DEG}}
  function burst(x,y){rings.push({x,y,t0:t});energy=1;
    for(let j=0;j<N;j++){const dx=SX[j]-x,dy=SY[j]-y,d=Math.hypot(dx,dy);if(d>150)continue;
      const f=Math.pow(1-d/150,2)*(.6+SEED[j]*.8);VX[j]+=dx/(d+1)*f*700;VY[j]+=dy/(d+1)*f*700-f*100}}
  const local=ev=>{const b=canvas.getBoundingClientRect();return[ev.clientX-b.left,ev.clientY-b.top]};
  canvas.addEventListener('pointermove',ev=>{const[x,y]=local(ev);ptr.x=x;ptr.y=y;
    if(rot.drag){const now=performance.now(),dx=ev.clientX-rot.lx,dy=ev.clientY-rot.ly,dtm=Math.max(8,now-rot.lt)/1000;
      rot.moved+=Math.abs(dx)+Math.abs(dy);rot.yaw+=dx*.006;rot.vel=dx*.006/dtm;
      rot.tilt=Math.max(-.6,Math.min(.9,rot.tilt+dy*.004));rot.lx=ev.clientX;rot.ly=ev.clientY;rot.lt=now;hov.f=null;return}
    const g=invert(x,y),touch=ev.pointerType==='touch';ptr.on=!!g&&!touch;hov.f=g&&geo?geo.hit(g.lon,g.lat):null;
    const near=Math.hypot(x-cx,y-cy)<R*1.2;if(near&&!touch&&!reduce)sp.target=1;else{sp.target=0;pv.set=false}
    if(reduce)frame(0)});
  canvas.addEventListener('pointerdown',ev=>{sp.target=0;rot.drag=true;rot.lx=ev.clientX;rot.ly=ev.clientY;rot.lt=performance.now();rot.moved=0;rot.vel=0;
    canvas.setPointerCapture(ev.pointerId);canvas.style.cursor='grabbing'});
  const up=ev=>{if(!rot.drag)return;rot.drag=false;canvas.style.cursor='';
    if(rot.moved<6){const[x,y]=local(ev),g=invert(x,y);
      if(g&&!reduce){burst(x,y);launch(at,{v:g.v});at={n:'',v:g.v}}}
    else if(performance.now()-rot.lt>80)rot.vel=0};
  canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);
  canvas.addEventListener('pointerleave',()=>{ptr.on=false;hov.f=null;sp.target=0;pv.set=false});
  const onResize=()=>{W=0;if(!run)frame(0)},onTheme=()=>{if(!run)frame(0)},onMove=ev=>{mouse.tx=(ev.clientX/innerWidth-.5);mouse.ty=(ev.clientY/innerHeight-.5)};
  addEventListener('resize',onResize);addEventListener('themechange',onTheme);addEventListener('pointermove',onMove);
  let dead=false;
  function loop(now){raf=requestAnimationFrame(loop);const dt=Math.min(.05,(now-(last||now))/1000);last=now;
    try{frame(dt)}catch(err){console.error('globe frame',err);flights=[];ripples=[];W=0}}
  loadGeo().then(g=>{if(dead)return;geo=g;build();if(!run)frame(0)});
  return{start(){if(run)return;W=0;
      if(reduce){intro.e=1;intro.v=0;flights=[];at=CITIES[4];
        for(const[a,b,p]of[[0,4,.62],[5,8,1.15],[8,9,.45],[9,10,.85],[3,0,.3]]){launch(CITIES[a],CITIES[b]);flights[flights.length-1].p=p}
        frame(0);return}
      run=true;last=0;
      intro.e=0;intro.v=0;
      raf=requestAnimationFrame(loop)},
    stop(){run=false;cancelAnimationFrame(raf)},
    destroy(){dead=true;run=false;cancelAnimationFrame(raf);removeEventListener('resize',onResize);removeEventListener('themechange',onTheme);removeEventListener('pointermove',onMove)}}
}

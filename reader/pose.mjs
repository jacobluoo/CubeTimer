// Finds the whole cube (position, size, tilt) in a frame by fitting a 3D model to the colours.
import { lab } from '../public/vision.js';
import { STICKERS } from '../public/cube.js';
export const F=520; // focal length in px at 640 wide (guess, ~63 deg); a frame shrunk to width W has F*W/640
// ---- colour: log-likelihood style scores, 0 = perfect. order W R G Y O B, then skin, background
const HUE=[0,20,142,106,41,270];
const hd=(a,b)=>{let d=Math.abs(a-b)%360;return d>180?360-d:d;};
export function scores(L,a,b,o=new Float32Array(8)){
 const C=Math.hypot(a,b),h=(Math.atan2(b,a)*180/Math.PI+360)%360;
 o[0]=-0.5*(Math.max(0,C-3)/6)**2-0.5*(Math.max(0,86-L)/8)**2;
 for(const c of [1,2,3,4,5]){const s=(c===1||c===4?9:14)+60/Math.max(C,4);o[c]=-0.5*(hd(h,HUE[c])/s)**2-0.5*(Math.max(0,20-C)/6)**2-0.5*(Math.max(0,(c===3?60:c===4?42:c===5?14:25)-L)/8)**2;}
 o[6]=-0.5*(Math.max(0,Math.abs(C-9)-5)/4)**2-(C>7?0.5*(Math.max(0,hd(h,50)-20)/12)**2:0)-0.5*(Math.max(0,55-L)/8)**2-0.5*(Math.max(0,L-88)/5)**2;
 o[7]=-0.5*(Math.max(0,L-42)/6)**2-0.5*(Math.max(0,C-9)/4)**2;
 for(let i=0;i<8;i++)if(o[i]<-8)o[i]=-8;
 return o;}
const LUT=new Float32Array(32768*3);for(let i=0;i<32768;i++){const p=lab([(i>>10)*8+4,(i>>5&31)*8+4,(i&31)*8+4]);LUT.set(p,i*3);}
// frame -> planar L,a,b with 3x3 blur
export function prep(d,W,H){const n=W*H,o=new Float32Array(n*3);
 for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x;let r=0,g=0,b=0;for(let v=-W;v<=W;v+=W)for(let u=-1;u<2;u++){const k=(i+u+v)*4;r+=d[k];g+=d[k+1];b+=d[k+2];}
  const q=((r/72|0)<<10|(g/72|0)<<5|(b/72|0))*3;o[i*3]=LUT[q];o[i*3+1]=LUT[q+1];o[i*3+2]=LUT[q+2];}
 return {o,W,H};}

// row-wise running counts of strongly coloured pixels near the cube
// I.strong (optional) = [chroma, lightness] that counts as strongly coloured
export function mask(I,c,R=85){const{o,W,H}=I,[SC,SL]=I.strong||[24,24],cum=new Uint16Array((W+1)*H);let total=0;
 for(let y=0;y<H;y++){let k=0;for(let x=0;x<W;x++){const j=(y*W+x)*3;if(Math.hypot(x-c.x,y-c.y)<R){const C=Math.hypot(o[j+1],o[j+2]);if(C>SC&&o[j]>SL&&!(I.clutter&&I.clutter(o[j],o[j+1],o[j+2])<-1))k++;}cum[y*(W+1)+x+1]=k;}total+=k;}
 I.cum=cum;I.total=total;return I;}
const CORN=[];for(const x of[-1.5,1.5])for(const y of[-1.5,1.5])for(const z of[-1.5,1.5])CORN.push([x,y,z]);
function inside(I,pr){ // coloured pixels inside the cube outline, padded a little
 const{W,H,cum}=I,p=CORN.map(c=>pr(c.map(v=>v*1.04)));let y0=1e9,y1=-1e9;for(const q of p){if(q[1]<y0)y0=q[1];if(q[1]>y1)y1=q[1];}
 y0=Math.max(0,Math.ceil(y0));y1=Math.min(H-1,Math.floor(y1));const n=y1-y0+1;if(n<1)return 0;LO.fill(1e9,0,n);HI.fill(-1e9,0,n);
 for(let i=0;i<8;i++)for(let j=i+1;j<8;j++){let[ax,ay]=p[i],[bx,by]=p[j];if(ay>by){[ax,ay,bx,by]=[bx,by,ax,ay];}const m=(bx-ax)/(by-ay||1e-9);for(let y=Math.max(y0,Math.ceil(ay));y<=Math.min(y1,by);y++){const x=ax+m*(y-ay),k=y-y0;if(x<LO[k])LO[k]=x;if(x>HI[k])HI[k]=x;}}
 let s=0;for(let k=0;k<n;k++){if(HI[k]<LO[k])continue;const a=Math.max(0,Math.min(W,Math.round(LO[k]))),b=Math.max(0,Math.min(W,Math.round(HI[k])+1)),r=(k+y0)*(W+1);s+=cum[r+b]-cum[r+a];}
 return s;}
const LO=new Float64Array(2000),HI=new Float64Array(2000);
// ---- geometry
export const qmul=(a,b)=>[a[0]*b[0]-a[1]*b[1]-a[2]*b[2]-a[3]*b[3],a[0]*b[1]+a[1]*b[0]+a[2]*b[3]-a[3]*b[2],a[0]*b[2]-a[1]*b[3]+a[2]*b[0]+a[3]*b[1],a[0]*b[3]+a[1]*b[2]-a[2]*b[1]+a[3]*b[0]];
export const qnorm=q=>{const n=Math.hypot(...q);return q.map(v=>v/n);};
export function qmat([w,x,y,z]){return [1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y),2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x),2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)];}
export const rotvec=(x,y,z)=>{const a=Math.hypot(x,y,z);if(a<1e-9)return[1,0,0,0];const s=Math.sin(a/2)/a;return[Math.cos(a/2),x*s,y*s,z*s];};
// tangent axes of each face: columns (c) and rows (r) of stickers 0..8
export const FR=[0,1,2,3,4,5].map(f=>{const p=i=>STICKERS[f*9+i].pos;const ce=p(4);return{n:STICKERS[f*9+4].n,u:p(5).map((v,k)=>v-ce[k]),v:p(7).map((v,k)=>v-ce[k])};});
const SAMP=[[0,0],[-.27,-.27],[.27,-.27],[-.27,.27],[.27,.27]],CSAMP=[[-.33,0],[.33,0],[0,-.33],[0,.33],[-.24,-.24]];
// pose {q,x,y,s}: centre pixel and px per cell at the centre depth. Camera x right, y down, z away.
export function project(P,W,H){const F1=F*W/640,m=qmat(P.q),z=F1/P.s,cx=(P.x-W/2)/P.s,cy=(P.y-H/2)/P.s;
 return p=>{const X=m[0]*p[0]+m[1]*p[1]+m[2]*p[2]+cx,Y=m[3]*p[0]+m[4]*p[1]+m[5]*p[2]+cy,Z=m[6]*p[0]+m[7]*p[1]+m[8]*p[2]+z;return[W/2+F1*X/Z,H/2+F1*Y/Z];};}
export function visible(P,W,H){const m=qmat(P.q),z=F*W/640/P.s,c=[(P.x-W/2)/P.s,(P.y-H/2)/P.s,z],out=[];
 for(let f=0;f<6;f++){const n=FR[f].n,k=[0,3,6].map(r=>m[r]*n[0]+m[r+1]*n[1]+m[r+2]*n[2]);const t=[0,1,2].map(i=>c[i]+1.5*k[i]);const cos=-(k[0]*t[0]+k[1]*t[1]+k[2]*t[2])/Math.hypot(...t);out.push(cos);}
 return out;}
const tmp=new Float32Array(8);
// Read all visible cells. cb(face, cell, meanLab, het, weight)
export function read(I,P,cb,outside){const{o,W,H}=I,pr=project(P,W,H),vis=visible(P,W,H);
 for(let f=0;f<6;f++){if(vis[f]<0.17)continue;const{n,u,v}=FR[f],wt=Math.min(1,vis[f]/0.5);
  for(let i=0;i<9;i++){const r=(i/3|0)-1,c=i%3-1,S=i===4?CSAMP:SAMP;let L=0,a=0,b=0,q=0,k=0;
   for(const[sc,sr]of S){const C=c+sc,R=r+sr;const[x,y]=pr([1.5*n[0]+C*u[0]+R*v[0],1.5*n[1]+C*u[1]+R*v[1],1.5*n[2]+C*u[2]+R*v[2]]);const X=Math.round(x),Y=Math.round(y);if(X<1||Y<1||X>=W-1||Y>=H-1)continue;const j=(Y*W+X)*3;const l=o[j],aa=o[j+1],bb=o[j+2];L+=l;a+=aa;b+=bb;q+=.09*l*l+aa*aa+bb*bb;k++;}
   if(!k){cb(f,i,0,0,0,999,wt);continue;}
   L/=k;a/=k;b/=k;cb(f,i,L,a,b,Math.max(0,q/k-(.09*L*L+a*a+b*b)),wt);}
  if(outside){for(let e=0;e<4;e++){const d=e<2?u:v,sg=e%2?1:-1; // neighbour face across this edge
    const nf=FR.findIndex(g=>g.n.every((w,k)=>w===sg*d[k]));if(vis[nf]>0.02)continue;
    for(let t=-1;t<=1;t++){const g=e<2?v:u;const at=m=>{const[x,y]=pr([0,1,2].map(k=>1.5*n[k]+sg*m*d[k]+t*g[k]));const X=Math.round(x),Y=Math.round(y);return X<1||Y<1||X>=W-1||Y>=H-1?-1:(Y*W+X)*3;};
     const j=at(1.78),i=at(1.2);if(j<0||i<0)continue;outside(o,j,i,wt);}}}}}
// How much one cell looks like a piece. clutter (optional, I.clutter) = f(L,a,b) <= 0, lower for colours that are common around the cube.
export function cellGain(L,a,b,het,clutter){scores(L,a,b,tmp);let m=-8;for(let c=0;c<6;c++)if(tmp[c]>m)m=tmp[c];
 if(tmp[7]>m&&tmp[7]>tmp[6])return -1;let g=Math.max(-.6,1+m*.4);if(tmp[6]>m)g=Math.min(g,0);if(clutter)g=Math.min(g,1+clutter(L,a,b));return g-Math.min(1.2,het/130);}
export function score(I,P){let s=0,w=0;
 read(I,P,(f,i,L,a,b,het,wt)=>{w+=wt;s+=wt*cellGain(L,a,b,het,I.clutter);},(o,j,i,wt)=>{const C=Math.hypot(o[j+1],o[j+2]);const d=Math.hypot(.3*(o[j]-o[i]),o[j+1]-o[i+1],o[j+2]-o[i+2]);
   if(C>22)s-=.5*wt; else if(d<6&&o[j]>45)s-=.3*wt; else if(d>14)s+=.15*wt;});
 if(I.cum)s-=1.1*(I.total-inside(I,project(P,I.W,I.H)))/(P.s*P.s);if(I.size)s-=1.5*((P.s/I.size-1)/.06)**2;
 return s;}
let seedState=1;export const seed=n=>{seedState=n|0;};
const rand=()=>{seedState=(seedState+0x6d2b79f5)|0;let t=Math.imul(seedState^seedState>>>15,1|seedState);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
export const random=rand;const rnd=()=>rand()*2-1;
export function refine(I,P,n=200,big=1){let best={...P,e:score(I,P)};let k=big;
 for(let i=0;i<n;i++){k=big*(1-.85*i/n);const m=i%4;const Q={q:best.q,x:best.x,y:best.y,s:best.s};
  if(m!==1)Q.q=qnorm(qmul(rotvec(rnd()*.25*k,rnd()*.25*k,rnd()*.25*k),Q.q));if(m!==0){Q.x+=rnd()*6*k;Q.y+=rnd()*6*k;}if(m===2)Q.s*=1+rnd()*.06*k;
  if(Q.s<14||Q.s>45)continue;const e=score(I,Q);if(e>best.e)best={...Q,e};}
 return best;}
const G24=(()=>{const g=[[1,0,0,0]],h=Math.SQRT1_2;const gen=[[h,h,0,0],[h,0,h,0]];for(let i=0;i<g.length;i++)for(const x of gen){const y=qmul(g[i],x);if(!g.some(z=>Math.abs(z.reduce((t,v,k)=>t+v*y[k],0))>.99))g.push(y);}return g;})();
export {G24};
export const angle=(p,q)=>2*Math.acos(Math.min(1,Math.abs(p.reduce((t,v,k)=>t+v*q[k],0))));
export const symAngle=(p,q)=>Math.min(...G24.map(g=>angle(qmul(p,g),q)));
// blob of saturated colour -> where to look
export function locate(I){const{o,W,H}=I,[SC,SL]=I.strong?[I.strong[0]+2,I.strong[1]+4]:[26,28],cell=8,gw=W/cell,gh=H/cell,g=new Float32Array(gw*gh);
 for(let y=1;y<H-1;y+=2)for(let x=1;x<W-1;x+=2){const j=(y*W+x)*3;const C=Math.hypot(o[j+1],o[j+2]);if(C>SC&&o[j]>SL)g[(y/cell|0)*gw+(x/cell|0)]++;}
 let b=[0,W/2,H/2];for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){let s=0,sx=0,sy=0;for(let v=-6;v<=6;v++)for(let u=-6;u<=6;u++){const X=x+u,Y=y+v;if(X<0||Y<0||X>=gw||Y>=gh)continue;const k=g[Y*gw+X];s+=k;sx+=k*X;sy+=k*Y;}if(s>b[0])b=[s,(sx/s+.5)*cell,(sy/s+.5)*cell];}
 return{x:b[1],y:b[2],mass:b[0]};}
export function detect(I,{coarse=5000,keep=40,iters=250,size=[23,32],hints=[],top=6}={}){const c=locate(I),L=[];mask(I,c);I.c=c;
 for(let i=0;i<coarse;i++){const q=qnorm([gauss(),gauss(),gauss(),gauss()]);const P={q,x:c.x+rnd()*26,y:c.y+rnd()*26,s:size[0]+rand()*(size[1]-size[0])};P.e=score(I,P);L.push(P);}
 for(const h of hints)L.push({...h,e:score(I,h)+3});
 L.sort((a,b)=>b.e-a.e);const R=L.slice(0,keep).map(p=>refine(I,p,iters)).sort((a,b)=>b.e-a.e),out=[];
 for(const p of R){if(out.every(o=>Math.hypot(o.x-p.x,o.y-p.y)>5||symAngle(o.q,p.q)>.2))out.push(refine(I,p,200,.3));if(out.length===top)break;}
 return out.sort((a,b)=>b.e-a.e);}
const gauss=()=>Math.sqrt(-2*Math.log(1-rand()))*Math.cos(2*Math.PI*rand());
export function wire(P,W,H,line,c=[255,0,255]){const pr=project(P,W,H),vis=visible(P,W,H);for(let f=0;f<6;f++){if(vis[f]<.05)continue;const{n,u,v}=FR[f];const at=(a,b)=>pr([0,1,2].map(k=>1.5*n[k]+a*u[k]+b*v[k]));for(const t of[-1.5,-.5,.5,1.5]){line(at(t,-1.5),at(t,1.5),c);line(at(-1.5,t),at(1.5,t),c);}}}

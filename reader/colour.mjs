// How likely each cube colour is for a measured patch. The mixtures were measured by hand from one real solve,
// so another camera or light needs its own. A finger over a piece counts as no evidence, not as white.
// mixtures in Lab: [weight, L,a,b, sL,sa,sb]
import { lab } from '../public/vision.js';
const M=[
 [[.7,98,-1,3,3,1.8,3],[.3,87,-1,1,7,3,5]],
 [[.6,57,29,11,13,9,5],[.25,71,35,14,7,5,4],[.15,45,30,8,7,7,4]],
 [[.45,88,-26,21,9,7,5],[.25,64,-12,18,10,6,5],[.3,58,-27,16,8,5,5]],
 [[.55,94,-9,30,7,4,8],[.25,98,-6,19,3,3.5,6],[.2,82,-8,26,7,5,7]],
 [[.4,72,22,19,12,7,5],[.15,95,-3,21,3.5,4,5],[.3,87,12,17,4,4,4],[.15,93,4,13,4,4,3.5]],
 [[.4,72,0,-19,11,4,6],[.2,52,0,-9,10,4,6],[.25,46,2,-18,7,4,4],[.15,73,-6,-36,8,5,7]],
];
const SK=[[.5,61,8,6,10,4,4],[.3,76,6,4,8,4,5],[.2,75,-1,0,9,2.5,4]],BG=[[.6,44,2,-2,7,6,7],[.4,22,2,2,10,4,5]];
const dens=(g,L,a,b)=>{let s=0;for(const[w,l,x,y,p,q,r]of g)s+=w/(p*q*r)*Math.exp(-.5*(((L-l)/p)**2+((a-x)/q)**2+((b-y)/r)**2));return s;};
export function llr(L,a,b,het,{occ=.3,sc=.6,mix=M}={}){const c=mix.map(g=>typeof g==='function'?g(L,a,b):dens(g,L,a,b)),sk=dens(SK,L,a,b),bg=dens(BG,L,a,b),u=1.2e-5;
 const l=c.map(v=>(1-occ)*v+occ*sk+u),q=(l.reduce((x,y)=>x+y)/6*.8+bg*.2);const h=1-.6*Math.min(1,het/130);
 return l.map(v=>Math.max(-2,Math.log(v/q)*sc)*h);}

// A learned colour gets paler, stronger, lighter or darker as the camera adjusts, but its hue moves less, so its spread is
// longer along the line from grey: [weight, L, chroma, cos hue, sin hue, sL, sChroma, sAcross].
const leaning=(g,L,a,b)=>{let s=0;for(const[w,l,c,x,y,p,q,r]of g)s+=w/(p*q*r)*Math.exp(-.5*(((L-l)/p)**2+((a*x+b*y-c)/q)**2+((b*x-a*y)/r)**2));return s;};
const around=([L,a,b])=>{const c=Math.hypot(a,b);return[1,L,c,c?a/c:1,c?b/c:0,L>88?9:13,4+.3*c,4+.1*c];};
// Glare: a face tilted at the lamp is overexposed. The strongest channels clip first, so orange turns yellow and yellow turns white.
const toRgb=([L,a,b])=>{const y=(L+16)/116,f=v=>v>6/29?v**3:(v-4/29)*3*(6/29)**2,X=f(y+a/500)*.95047,Y=f(y),Z=f(y-b/200)*1.08883;
 return[3.2406*X-1.5372*Y-.4986*Z,-.9689*X+1.8758*Y+.0415*Z,.0557*X-.204*Y+1.057*Z].map(v=>{v=Math.min(1,Math.max(0,v));return 255*(v>.0031308?1.055*v**(1/2.4)-.055:12.92*v);});};
const GLARE=[[.12,1.2],[.12,1.45],[.06,1.8]];
const glare=q=>GLARE.map(([w,k])=>{const c=lab(toRgb(q).map(v=>Math.min(255,v*k+(k-1)*30)));return[w,...c,3,3,4];});
/** The ranges above blended with how each colour looked in this video at the start and at the end (see fit/calibrate.mjs).
 *  `own` is the share given to this video. Returns u => densities, where u runs from 0 at the start to 1 at the end. */
export function palette(cal,own=.7){
 const learn=list=>[0,1,2,3,4,5].map(k=>list.filter(r=>r.means[k]).map(r=>{const g=around(r.means[k]);g[0]=r.p;return g;}));
 const shine=[0,1,2,3,4,5].map(k=>{const r=[...cal.start,...cal.end].find(r=>r.means[k]);return r&&k?glare(r.means[k]):[];});
 const S=learn(cal.start),E=learn(cal.end),sum=g=>g.reduce((x,q)=>x+q[0],0),all=[...S.map((s,k)=>[...s,...E[k]])];
 // A hand-measured range that looks more like another colour of this video is doubtful here.
 const M2=M.map((g,k)=>g.map(q=>{const d=all.map(o=>leaning(o,q[1],q[2],q[3])/Math.max(.5,sum(o))+1e-6);return[q[0]*Math.min(1,2*d[k]/(d[k]+Math.max(...d.filter((_,j)=>j!==k)))),...q.slice(1)];}));
 return u=>M2.map((prior,k)=>{const a=sum(S[k]),b=sum(E[k]),wa=own*a*(b?1-u*b:1),wb=own*b*(a?u:1),left=1-wa-wb;
  const mine=[...S[k].map(q=>[wa*q[0]/a,...q.slice(1)]),...E[k].map(q=>[wb*q[0]/b,...q.slice(1)])],old=prior.map(q=>[q[0]*left,...q.slice(1)]);
  return(L,A,B)=>dens(old,L,A,B)+leaning(mine,L,A,B)+dens(shine[k],L,A,B);});}

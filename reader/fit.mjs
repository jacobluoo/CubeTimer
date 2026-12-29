// node reader/fit.mjs   Fits the cube in every saved frame, in parallel. Writes cand-*.json next to the frames.
// Uses the cube size found by fit/calibrate.mjs when that has been run, and 28 px per cell otherwise.
import { readdirSync, unlinkSync, writeFileSync } from 'node:fs'; import path from 'node:path';
import { DIR, times } from './frames.mjs'; import * as p from './pose.mjs';
import { ready } from './fit/scaled.mjs'; import { chunks } from './fit/workers.mjs';
if (process.argv[2] === undefined) {
  for (const f of readdirSync(DIR)) if (/^cand-\d+\.json$/.test(f)) unlinkSync(path.join(DIR, f));
  await chunks(import.meta.url, times.length);
  console.log('fitted', times.length, 'frames'); process.exit();
}
p.seed(+process.argv[2] + 1 + 1000 * (+process.env.SEED || 0));
const a=+process.argv[2],b=Math.min(times.length,+process.argv[3]),I=[],R=[];
const strip=({q,x,y,s,e})=>({q,x,y,s,e});
for(let i=a;i<b;i++){const im=ready(i);R[i]=p.detect(im,{coarse:4000,keep:30,iters:200,size:[im.size*.93,im.size*1.09],hints:(R[i-1]||[]).slice(0,3),top:8}).map(strip);I[i]=im;}
for(let i=b-2;i>=a;i--){const have=R[i];for(const h of R[i+1].slice(0,2)){const r=p.refine(I[i],strip(h),200,.8);const k=have.findIndex(o=>Math.hypot(o.x-r.x,o.y-r.y)<5&&p.symAngle(o.q,r.q)<.2);if(k<0)have.push(strip(r));else if(have[k].e<r.e)have[k]=strip(r);}have.sort((x,y)=>y.e-x.e);}
writeFileSync(path.join(DIR,`cand-${a}.json`),JSON.stringify(Array.from({length:b-a},(_,j)=>({i:a+j,c:R[a+j].slice(0,8)}))));

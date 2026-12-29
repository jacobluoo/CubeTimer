// Reads the frames that extract.mjs saved, and writes PNG contact sheets.
import { tmpdir } from 'node:os'; import path from 'node:path';
export const DIR=process.env.CUBE_READER_DIR||path.join(tmpdir(),'cube-reader');
// The frames can live apart from a version's own working files, so several versions can share them.
export const FRAMES_DIR=process.env.CUBE_READER_FRAMES||DIR;
import { deflateSync } from 'node:zlib'; import { openSync, readSync, readFileSync, writeFileSync } from 'node:fs';
export const W=640,H=360,times=JSON.parse(readFileSync(path.join(FRAMES_DIR,'times.json')));
let fd; // opened when first needed: after a live solve there are times but no frames
export function frame(i){fd??=openSync(path.join(FRAMES_DIR,'frames.rgba'));const b=new Uint8Array(W*H*4);readSync(fd,b,0,b.length,i*b.length);return b;}
const T=new Uint32Array(256).map((_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
const crc=b=>{let c=~0;for(const x of b)c=T[(c^x)&255]^(c>>>8);return ~c>>>0;};
export function png(file,rgb,w,h){const raw=Buffer.alloc((w*3+1)*h);for(let y=0;y<h;y++)Buffer.from(rgb.buffer,rgb.byteOffset+y*w*3,w*3).copy(raw,y*(w*3+1)+1);
 const ch=(t,d)=>{const b=Buffer.concat([Buffer.from(t),d]),o=Buffer.alloc(b.length+8);o.writeUInt32BE(d.length);b.copy(o,4);o.writeUInt32BE(crc(b),b.length+4);return o;};
 const hd=Buffer.alloc(13);hd.writeUInt32BE(w);hd.writeUInt32BE(h,4);hd[8]=8;hd[9]=2;
 writeFileSync(file,Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),ch('IHDR',hd),ch('IDAT',deflateSync(raw,{level:3})),ch('IEND',Buffer.alloc(0))]));}
// tiles: [{i, draw(put)}] crop box, scale
export function sheet(file,list,{x0=290,y0=100,w=280,h=240,z=2,cols=4,overlay}={}){const rows=Math.ceil(list.length/cols),Wd=cols*w*z,Hd=rows*h*z,o=new Uint8Array(Wd*Hd*3);
 list.forEach((i,n)=>{const f=frame(i),X=n%cols*w*z,Y=Math.floor(n/cols)*h*z;
  for(let y=0;y<h*z;y++)for(let x=0;x<w*z;x++){const k=((y0+Math.floor(y/z))*W+x0+Math.floor(x/z))*4,q=((Y+y)*Wd+X+x)*3;o[q]=f[k];o[q+1]=f[k+1];o[q+2]=f[k+2];}
  const put=(x,y,c)=>{x=Math.round((x-x0)*z);y=Math.round((y-y0)*z);if(x<0||y<0||x>=w*z||y>=h*z)return;const q=((Y+y)*Wd+X+x)*3;o[q]=c[0];o[q+1]=c[1];o[q+2]=c[2];};
  const line=(a,b,c)=>{const n=Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])*z)+1;for(let t=0;t<=n;t++)put(a[0]+(b[0]-a[0])*t/n,a[1]+(b[1]-a[1])*t/n,c);};
  const dot=(p,c,r=2)=>{for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++)put(p[0]+x/z,p[1]+y/z,c);};
  overlay?.(i,{put,line,dot},f,n);});
 png(file,o,Wd,Hd);}

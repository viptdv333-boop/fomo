import assert from 'node:assert/strict';
import { fitImage, clampImageView, zoomImageView, IMAGE_PADDING } from '../src/lib/image-viewer';
for (const viewport of [{width:393,height:852},{width:1280,height:720},{width:852,height:393}]) {
  for (const natural of [{width:2400,height:900},{width:900,height:2400},{width:100,height:100}]) {
    const fit = fitImage(natural,viewport);
    assert(fit.width <= viewport.width-2*IMAGE_PADDING && fit.height <= viewport.height-2*IMAGE_PADDING);
    assert(Math.abs(fit.width/fit.height-natural.width/natural.height)<1e-10);
    for (const k of [1,2.5,8]) {
      const max = clampImageView({k,x:1e6,y:1e6},fit,viewport);
      const min = clampImageView({k,x:-1e6,y:-1e6},fit,viewport);
      assert.equal(max.x,-min.x); assert.equal(max.y,-min.y);
      if(fit.width*k>viewport.width-32) assert(Math.abs(viewport.width/2+min.x+fit.width*k/2-(viewport.width-16))<1e-8,'Right price scale is reachable');
      if(fit.height*k>viewport.height-32) assert(Math.abs(viewport.height/2+min.y+fit.height*k/2-(viewport.height-16))<1e-8,'Bottom edge is reachable');
      if(k===1) assert(max.x===0&&max.y===0);
    }
  }
}
const size={width:1000,height:600},viewport={width:1032,height:632};
const start={k:2,x:30,y:-15},point={x:120,y:40};
const next=zoomImageView(start,3,point,size,viewport);
assert(Math.abs((point.x-start.x)/start.k-(point.x-next.x)/next.k)<1e-10,'Zoom preserves the pixel under the cursor');
assert(Math.abs((point.y-start.y)/start.k-(point.y-next.y)/next.k)<1e-10);
assert.equal(zoomImageView(start,100,point,size,viewport).k,8);
assert.equal(zoomImageView(start,0.1,point,size,viewport).k,1);
console.log('PASS image viewer geometry: aspect fit, every edge reachable, bounds/reset, cursor focal pixel and zoom limits');

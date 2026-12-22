import { validBoundary } from '../docs/outages.mjs';

// Bin edges by latitude once so each address tests only nearby edges.
// Even/odd crossing preserves holes. Never break ties by download order.
export function areas(features, label, buffer = 4) {
  const bands = new Map();
  const dx = buffer / 75000, dy = buffer / 111000;
  features.forEach(({geometry,attributes}, index) => {
    if (!validBoundary(geometry)) throw Error('Invalid area ' + index);
    const code = String(label(attributes,index));
    const edges = new Map();
    for (const ring of geometry.rings) {
      let [a,b] = ring.at(-1);
      for (const [c,d] of ring) {
        const first = Math.floor((Math.min(b,d)-dy)*2000);
        const last = Math.floor((Math.max(b,d)+dy)*2000);
        for (let i=first;i<=last;i++) {
          if (!edges.has(i)) edges.set(i,[]);
          edges.get(i).push([a,b,c,d]);
        }
        a=c;
        b=d;
      }
    }
    for (const [band,segments] of edges) {
      if (!bands.has(band)) bands.set(band,[]);
      bands.get(band).push([code,segments]);
    }
  });
  return (x,y) => {
    let result = '-';
    for (const [code,segments] of bands.get(Math.floor(y*2000)) || []) {
      let inside = false;
      for (const [a,b,c,d] of segments) {
        if ((b>y)!==(d>y) && x < (c-a)*(y-b)/(d-b)+a) inside=!inside;
        if (x+dx<Math.min(a,c) || x-dx>Math.max(a,c) || y+dy<Math.min(b,d) || y-dy>Math.max(b,d)) continue;
        const u=(c-a)*75000, v=(d-b)*111000;
        const px=(x-a)*75000, py=(y-b)*111000;
        const t=Math.max(0,Math.min(1,(px*u+py*v)/(u*u+v*v || 1)));
        if ((px-t*u)**2+(py-t*v)**2<=buffer*buffer) return '?';
      }
      if (inside) {
        if (result !== '-' && result !== code) return '?';
        result=code;
      }
    }
    return result;
  };
}

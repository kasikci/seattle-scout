// Local equirectangular distances in meters at Seattle's latitude.
export const cell = ([x,y]) => [Math.floor((x+122.5)*75),Math.floor((y-47.4)*110)];
export const tile = point => cell(point).join('-');
export const distance = ([x,y],[a,b]) => Math.hypot((x-a)*75000,(y-b)*111000);

export function pathDistance([x,y],paths) {
  let nearest = Infinity;
  for (const path of paths) {
    for (let i=1;i<path.length;i++) {
      const [a,b]=path[i-1], [c,d]=path[i];
      const u=(c-a)*75000, v=(d-b)*111000;
      const dx=(x-a)*75000, dy=(y-b)*111000;
      const t=Math.max(0,Math.min(1,(dx*u+dy*v)/(u*u+v*v || 1)));
      nearest=Math.min(nearest,t===1 ? distance([x,y],path[i]) : Math.hypot(dx-t*u,dy-t*v));
    }
  }
  return nearest;
}

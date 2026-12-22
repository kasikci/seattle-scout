import test from 'node:test';
import assert from 'node:assert/strict';
import { areas } from '../scripts/areas.mjs';
import { tile, pathDistance, distance } from '../docs/geo.mjs';

const pt = [-122.35,47.62];
const rect = r => [[pt[0]-r,pt[1]-r],[pt[0]+r,pt[1]-r],[pt[0]+r,pt[1]+r],[pt[0]-r,pt[1]+r]];
const shape = (...rings) => ({geometry:{rings}});
test('rejects holes, close edges and conflicting districts',()=>{
  const find = areas([shape(rect(.02),rect(.01))],()=>1);
  assert.equal(find(...pt),'-');
  assert.equal(find(-122.335,47.62),'1');
  assert.equal(find(-122.33002,47.62),'?');
  assert.equal(find(-122.35,47.64001),'?');
  assert.equal(areas([shape(rect(.01)),shape(rect(.03))],(_,i)=>i+1)(...pt),'?');
});
test('distance to a street uses the segment, including endpoints',()=>{
  const path = [[[-122.36,47.62],[-122.34,47.62]]];
  assert.ok(pathDistance(pt,path)<.01);
  assert.equal(pathDistance([-122.33,47.62],path),distance([-122.33,47.62],path[0][1]));
  assert.notEqual(tile(pt),tile([-122.37,47.62]));
});

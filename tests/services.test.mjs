import test from 'node:test';
import assert from 'node:assert/strict';
import { bins, council, nearby, bathrooms, localDate } from '../docs/services.mjs';

const day = Date.parse('2026-12-22T17:00:00Z');
const point = [-122.35,47.62];
const fresh = {times:{built:day,potholes:day,parking:day,since:'2025-12-22'}};
test('uses Seattle dates even during the previous Pacific evening',()=>{
  assert.equal(localDate(Date.parse('2026-12-23T06:00:00Z')),'2026-12-22');
});
test('shifts Friday pickups on Christmas',()=>{
  assert.match(bins('555A712',day).rows[0][1],/Sat, Dec 26/);
});
test('ambiguous and mixed routes do not show a schedule',()=>{
  for (const facts of ['223A613','?22A315',null]) assert.equal(bins(facts,day).state,'unknown');
});
test('district lookup uses the actual member directory',()=>{
  assert.match(council('333A715',{members:{7:['Pat','p@example.com','123']}}).value,/Pat/);
  assert.equal(council('333A?15',{members:{}}).state,'unknown');
});
test('reported restroom status never guarantees open doors',()=>{
  const r=bathrooms(point,{restrooms:[[point,'Park','North','OPEN','PARK HOURS','YEAR ROUND',null,day]]});
  assert.match(r.value,/Park/);
  assert.doesNotMatch(r.value,/open now/i);
});
test('excludes distant open work and counts only local permit applications',()=>{
  const result=nearby(point,{built:day,parking:[],potholes:[[[-122.36,47.62],'Test','PENDING WORK REQUEST',day]],permits:[[point,'Here','1','New','Issued','2026-11-15']]},fresh,day);
  assert.match(result.permits.value,/1 permit/);
  assert.match(result.potholes.value,/No open/);
  assert.equal(result.parking.state,'unknown');
});
test('stale or mixed releases cannot imply a clean block',()=>{
  const tile={built:day,potholes:[],permits:[],parking:[]};
  assert.equal(nearby(point,tile,fresh,day+10*86400000).potholes.state,'unknown');
  assert.throws(()=>nearby(point,{...tile,built:1},fresh,day));
});
test('the two SPU recycling cycles alternate across Pacific midnight',()=>{
  const after=Date.parse('2026-12-23T08:00:00Z');
  assert.match(bins('222A613',after-1).rows[2][1],/Tue, Dec 22/);
  assert.match(bins('222A613',after).rows[2][1],/Tue, Jan 5/);
  assert.match(bins('222B613',day).rows[2][1],/Tue, Dec 29/);
});
test('Thanksgiving moves Friday routes to Saturday',()=>{
  const thursday=Date.parse('2026-11-26T17:00:00Z');
  assert.match(bins('555B613',thursday).rows[0][1],/Sat, Nov 28/);
});
test('estimates are identified on the collection card',()=>{
  assert.match(bins('222A613',day).value,/est\./i);
});
test('the restroom summary keeps the distance together and the detail keeps the full name',()=>{
  const r=bathrooms(point,{restrooms:[[[-122.354,47.62],'Ballard Commons Park','','OPEN']]});
  assert.equal(r.value,'0.2 mi · Ballard Commons');
  assert.equal(r.title,'Ballard Commons Park');
});

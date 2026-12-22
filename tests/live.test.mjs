import test from 'node:test';
import assert from 'node:assert/strict';
import { water, snow, power, powerFeed } from '../docs/live.mjs';
const point=[-122.35,47.62];
const geometry={rings:[[[-122.36,47.61],[-122.34,47.61],[-122.35,47.63]]]};
const site={point,facts:'111A613',accuracy:0};
const now=Date.parse('2026-12-22T21:00:00Z');
const wp = status=>({geometry,attributes:{OUTAGE_STATUS:status,ESTIMATED_START_DATE:'12/23/2026 10:00 AM',ESTIMATED_END_DATE:'12/23/2026 02:00 PM'}});
test('reused check times reflect Pacific daylight and standard time on each date',async()=>{
  const {stamp}=await import('../docs/live.mjs');
  assert.match(stamp(Date.parse('2026-07-12T19:30:00Z')),/Jul 12.*12:30 PM PDT/);
  assert.match(stamp(Date.parse('2026-12-22T19:30:00Z')),/Dec 22.*11:30 AM PST/);
});

test('distinguishes planned, active and expired SPU work',()=>{
  assert.equal(water(site,{features:[wp('ACTIVE')]},now).tone,'alert');
  assert.match(water(site,{features:[wp('UPCOMING')]},now).value,/Planned/);
  assert.equal(water(site,{features:[wp('UPCOMING')]},now+2*86400000).state,'unknown');
  assert.equal(water(site,{features:[wp('RESTORED')]},now).tone,'good');
});
test('partial, malformed and out-of-area water responses stay unverified',()=>{
  for (const data of [{features:[],exceededTransferLimit:true},{features:[{}]},null]) {
    assert.equal(water(site,data,now).state,'unknown');
  }
  assert.equal(water({...site,facts:null},{features:[]},now).state,'unknown');
});
test('snow checks recent tracks, missing feeds and proximity',()=>{
  const path={features:[{geometry:{paths:[[point,[-122.34,47.62]]]},attributes:{DATETIMESTAMP:now-600000,Vehicle_Type:'Plow'}}]};
  const none={features:[]};
  assert.match(snow(point,[path,none,none],now).value,/10 min/);
  assert.equal(snow(point,[none,null,none],now).state,'unknown');
  assert.match(snow(point,[none,none,none],now).value,/No track/);
});
test('power never reports clear if a required boundary failed',async()=>{
  const area={service:geometry.rings,networks:[[[[0,0],[1,1],[1,0]]]]};
  const get=async()=>null;
  assert.equal((await power(site,area,[{id:1}],get)).state,'unknown');
  assert.equal((await power(site,area,[{id:1,polygons:geometry}],get)).tone,'alert');
  assert.equal((await power(site,area,[],get)).tone,'good');
});

test('snow loads capped citywide data and scopes only overflowing layers to a shared area',async()=>{
  const {snowFeed,snowLayers}=await import('../docs/live.mjs');
  const urls=[];
  const get=async url=>{
    urls.push(new URL(url));
    return {features:[],exceededTransferLimit:urls.length===2||urls.length===4};
  };
  const layers=await snowLayers(point,snowFeed(get),get);
  assert.equal(urls.length,4);
  for (const url of urls.slice(0,3)) {
    assert.equal(url.searchParams.get('resultRecordCount'),'100');
    assert.equal(url.searchParams.has('geometry'),false);
  }
  assert.equal(urls[3].pathname,urls[1].pathname);
  assert.ok(urls[3].searchParams.has('geometry'));
  assert.equal(snow(point,layers,now).state,'unknown');
});
test('supplemental outage shapes survive same-tab reloads only at the same live revision',async()=>{
  const area={service:geometry.rings,networks:[[[[0,0],[1,1],[1,0]]]]};
  let saved, calls=0;
  const store={getItem:()=>saved,setItem:(_,value)=>{ saved=value; }};
  const get=async()=>{calls++;return geometry;};
  for (const version of [9,9,10]) {
    const events=[{id:15,lastUpdatedTime:version}];
    assert.equal((await power(site,area,events,get,()=>false,store)).tone,'alert');
  }
  assert.equal(calls,2);
});

test('the power feed and versioned boundary file start in the same round trip', async()=>{
  const requests=[];
  const result=powerFeed(async url=>{
    requests.push(url);
    return url.includes('outage-index') ? {'12:9::::':geometry.rings} : [{id:12,lastUpdatedTime:9}];
  });
  assert.equal(requests.length,2);
  assert.deepEqual((await result)[0].polygons.rings,geometry.rings);
});

test('a complete feed need not wait for an unavailable index',async()=>{
  const supplied=[{id:7,polygons:geometry}];
  const result=await powerFeed(url=>url.includes('outage-index')?new Promise(()=>{}):Promise.resolve(supplied));
  assert.deepEqual(result,supplied);
});

test('citywide answers require a recent snapshot and every corresponding active boundary',async()=>{
  const {recentReports}=await import('../docs/live.mjs');
  const area={service:geometry.rings,networks:[[[[0,0],[1,1],[1,0]]]]};
  const data={at:now-60000,power:[{id:12,lastUpdatedTime:9}],water:{features:[]},snow:Array(3).fill({features:[]})};
  const index={'12:9::::':geometry.rings};
  const hits=await recentReports(site,area,data,index,now);
  assert.equal(hits.power.tone,'alert');
  assert.equal(hits.water.tone,'good');
  assert.equal(hits.snow.state,'ready');
  assert.equal((await recentReports(site,area,data,{},now)).power,undefined);
  assert.equal((await recentReports(site,area,data,{'12:8::::':geometry.rings},now)).power,undefined);
  for(const at of [0,null,now+1,now-300000]) {
    assert.deepEqual(await recentReports(site,area,{...data,at},index,now),{});
  }
});

test('a failed snapshot layer does not delay a complete independent answer',async()=>{
  const {recentReports}=await import('../docs/live.mjs');
  const data={at:now,water:{features:[]},power:null,snow:null};
  assert.deepEqual(Object.keys(await recentReports(site,null,data,null,now)),['water']);
});

test('a small set of new active pins starts immediately and the lookup shares the same requests',async()=>{
  const area={service:geometry.rings,networks:[[[[0,0],[1,1],[1,0]]]]};
  const pin={id:20,lastUpdatedTime:1};
  const future={...pin,id:21,startTime:Date.now()+100000};
  const calls=[];
  const get=async url=>{
    calls.push(url);
    return url.endsWith('/events')?[pin,future]:geometry;
  };
  const events=await powerFeed(get,{});
  assert.equal(calls.length,2);
  assert.match(calls[1],/\/20\/polygons$/);
  assert.equal((await power(site,area,events,get)).tone,'alert');
  assert.equal(calls.length,2);
});

test('a large backlog and previously validated versions cause no speculative downloads',async()=>{
  const pins=Array.from({length:5},(_,id)=>({id,lastUpdatedTime:9}));
  const store={getItem:()=>JSON.stringify({'0:9::::':geometry.rings})};
  for(const rows of [pins,pins.slice(0,1)]) {
    const calls=[];
    await powerFeed(async url=>{calls.push(url);return rows;},{},store);
    assert.equal(calls.length,1);
  }
});

test('a completed live power check skips the second citywide polygon scan',async()=>{
  const {recentReports}=await import('../docs/live.mjs');
  const data={at:now,water:{features:[]},get power(){assert.fail('read a superseded snapshot');}};
  const result=await recentReports(site,null,data,{},now,id=>id==='water');
  assert.deepEqual(Object.keys(result),['water']);
});

test('a late refresh caps boundary traffic across matches and never clears incomplete coverage',async()=>{
  const area={service:geometry.rings,networks:[[[[0,0],[1,1],[1,0]]]]};
  const pins=Array.from({length:53},(_,id)=>({id,lastUpdatedTime:1}));
  const outside={rings:[[[0,0],[1,1],[1,0]]]};
  let calls=0;
  const get=async()=>{calls++;return outside;};
  for(let i=0;i<2;i++) {
    const result=await power(site,area,pins,get);
    assert.equal(result.state,'unknown');
    assert.match(result.note,/City Light/);
    assert.ok(calls<=8);
  }
  assert.equal((await power(site,area,[...pins,{polygons:geometry}],get)).tone,'alert');
});

test('a manual live check reuses verified versions and can finish a backlog',async()=>{
  const area={service:geometry.rings,networks:[[[[0,0],[1,1],[1,0]]]]};
  const pins=Array.from({length:10},(_,id)=>({id,lastUpdatedTime:1}));
  let saved,calls=0;
  const store={getItem:()=>saved,setItem:(_,s)=>{saved=s;}};
  const get=async()=>{calls++;return {rings:[[[0,0],[1,1],[1,0]]]};};
  const check=()=>power(site,area,pins.slice(),get,undefined,store);
  assert.equal((await check()).state,'unknown');
  assert.equal(calls,8);
  assert.equal((await check()).tone,'good');
  assert.equal(calls,10);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { countVisit } from '../docs/visits.mjs';

const origin='https://seattle.bariskasikci.org';
function page({site=origin,navigator={},hidden=false,privateMode=false,blocked=false,fallback=false}={}) {
  const calls=[],idle=[];
  const document=Object.assign(new EventTarget(),{hidden});
  const privacy={checked:privateMode};
  const win=Object.assign(new EventTarget(),{
    navigator,document,location:new URL(site+'/?private=query#fragment'),
    requestIdleCallback:fallback?undefined:callback=>idle.push(callback),
    setTimeout(callback,delay) { assert.ok(delay>0); idle.push(callback); },
    async fetch(url,options) {
      calls.push({url,options});
      if(blocked) throw Error('Blocked');
    },
  });
  countVisit(win,privacy);
  return {
    calls,privacy,document,
    load:()=>win.dispatchEvent(new Event('load')),
    flush:()=>idle.splice(0).forEach(callback=>callback()),
    show() { document.hidden=false; document.dispatchEvent(new Event('visibilitychange')); },
  };
}

test('Scout counts one visible visit after load and idle without sending the URL or search data',()=>{
  const p=page();
  p.flush();
  assert.equal(p.calls.length,0);
  p.load();
  assert.equal(p.calls.length,0);
  p.flush();
  p.show();
  p.flush();
  assert.deepEqual(p.calls,[{url:'https://seattlescout.goatcounter.com/count?p=/',options:{
    mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',
    priority:'low',cache:'no-store',
  }}]);
});

test('previews, Seattle Power, HTTP and automated benchmarks do not count',()=>{
  for(const site of ['http://127.0.0.1:18744','https://power.bariskasikci.org',origin+'.example.org',
    'http://seattle.bariskasikci.org','https://kasikci.github.io/seattle-scout']){
    const p=page({site});
    p.load(); p.flush();
    assert.equal(p.calls.length,0,site);
  }
  const p=page({navigator:{webdriver:true}});
  p.load(); p.flush();
  assert.equal(p.calls.length,0);
});

test('Global Privacy Control, Do Not Track and Scout private mode suppress counting',()=>{
  for(const options of [{navigator:{doNotTrack:'1'}},{navigator:{globalPrivacyControl:true}},{privateMode:true}]){
    const p=page(options);
    p.load(); p.flush();
    assert.equal(p.calls.length,0);
  }
  const p=page();
  p.load();
  p.privacy.checked=true;
  p.flush();
  assert.equal(p.calls.length,0);
});

test('a background tab waits for visibility, even when hidden during the idle wait',()=>{
  const p=page({hidden:true});
  p.load(); p.flush();
  assert.equal(p.calls.length,0);
  p.show();
  p.document.hidden=true;
  p.flush();
  assert.equal(p.calls.length,0);
  p.show(); p.flush(); p.show(); p.flush();
  assert.equal(p.calls.length,1);
});

test('a blocked counter fails silently with no retries, including on the timer fallback',async()=>{
  const p=page({blocked:true,fallback:true});
  p.load();
  assert.equal(p.calls.length,0);
  p.flush();
  await new Promise(resolve=>setImmediate(resolve));
  p.show(); p.flush();
  assert.equal(p.calls.length,1);
});

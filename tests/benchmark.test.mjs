import test from 'node:test';
import assert from 'node:assert/strict';
import { sources } from '../docs/sources.mjs';
import { passes, series } from '../benchmarks/check.mjs';

const fields=value=>Object.fromEntries(Object.keys(sources).map(key=>[key,value]));
const row={mode:'cold',trial:1,statuses:fields('ready'),services:fields(999),all:999,feedCache:[]};
const thirty=Array.from({length:30},(_,i)=>({...row,trial:i+1}));

test('the target requires 30 distinct cold visits with all nine services ready',()=>{
  assert.equal(series(thirty),true);
  assert.equal(series([...thirty.slice(1),thirty[1]]),false);
  assert.equal(series([...thirty.slice(1),{...row,mode:'repeat'}]),false);
  assert.equal(passes({...row,statuses:{...row.statuses,power:'unknown'}}),false);
});

test('first answers and cached feeds cannot mask a slow or incomplete live check',()=>{
  assert.equal(passes({...row,firstAll:200,services:{...row.services,power:1000},all:1000}),false);
  assert.equal(passes({...row,firstAll:200,services:{power:200},all:200}),false);
  assert.equal(passes({...row,feedCache:['water']}),false);
});

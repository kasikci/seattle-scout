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

test('Eastside timings require all nine Eastside results and keep Seattle checks separate',async()=>{
  const {catalog}=await import('../docs/eastside.mjs');
  const services=Object.fromEntries(Object.keys(catalog).map(id=>[id,250]));
  const statuses=Object.fromEntries(Object.keys(catalog).map(id=>[id,'ready']));
  const east=thirty.map(trial=>({...trial,services,statuses,all:250}));
  assert.equal(series(east,catalog),true);
  assert.equal(series(east),false);
  assert.equal(series(thirty,catalog),false);
  assert.equal(passes({...east[0],statuses:{...statuses,school:'unknown'}},catalog),false);
});

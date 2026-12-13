import test from 'node:test';
import assert from 'node:assert/strict';
import { medianKnownRaceMoneySek, knownRaceMoneyCoverage } from '../src/statistics/horse-card-money-median.js';

test('race money medians resist an unusually large derby prize',()=>{
  const first=medianKnownRaceMoneySek([30000,30000,120000,2000000]);
  assert.deepEqual(first,{medianSek:75000,knownStarts:4});
  const earned=medianKnownRaceMoneySek([0,8000,16000,2000000,20000]);
  assert.deepEqual(earned,{medianSek:16000,knownStarts:5});
  assert.equal(medianKnownRaceMoneySek([0,0,5000000]).medianSek,0);
});

test('one known result, even-count midpoint, unknown results and zero remain distinct',()=>{
  assert.deepEqual(medianKnownRaceMoneySek([null,undefined,-1,NaN,Infinity]),{medianSek:null,knownStarts:0});
  assert.deepEqual(medianKnownRaceMoneySek([null,0,undefined]),{medianSek:0,knownStarts:1});
  assert.deepEqual(medianKnownRaceMoneySek([7001,7002]),{medianSek:7001.5,knownStarts:2});
  assert.deepEqual(medianKnownRaceMoneySek([7000,10000,30000]),{medianSek:10000,knownStarts:3});
  assert.deepEqual(medianKnownRaceMoneySek([10000.25,'10000','',-100]),{medianSek:null,knownStarts:0});
  const source=[7000,50000,20000];
  medianKnownRaceMoneySek(source);
  assert.deepEqual(source,[7000,50000,20000],'source order stays unchanged');
});

test('coverage reports the actual verified sample without inventing unknown career starts',()=>{
  assert.deepEqual(knownRaceMoneyCoverage(2,3,32),{knownStarts:2,careerStarts:32,complete:false});
  assert.deepEqual(knownRaceMoneyCoverage(3,3,3),{knownStarts:3,careerStarts:3,complete:true});
  assert.deepEqual(knownRaceMoneyCoverage(2,2,null),{knownStarts:2,careerStarts:null,complete:false});
  assert.deepEqual(knownRaceMoneyCoverage(0,0,3),{knownStarts:0,careerStarts:3,complete:false});
  assert.deepEqual(knownRaceMoneyCoverage(2,2,1),{knownStarts:2,careerStarts:1,complete:false});
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, createContext } from 'node:vm';

const source=readFileSync(new URL('../src/entity-detail-statistics-ui-v2.js',import.meta.url),'utf8');

test('displayed pace rounds across minute boundary without invalid 60 seconds',()=>{
  const start=source.indexOf('function hpPace(value)');
  const end=source.indexOf('function hpCard(',start);
  assert.ok(start>=0&&end>start,'pace formatter must be present in embedded UI');
  const context=createContext({});
  new Script(source.slice(start,end)+'\nthis.formatPace=hpPace;').runInContext(context);
  const pace=context.formatPace;
  assert.equal(pace(59.94),'0.59,9 min/km');
  assert.equal(pace(59.95),'1.00,0 min/km');
  assert.equal(pace(59.96),'1.00,0 min/km');
  assert.equal(pace(119.96),'2.00,0 min/km');
  assert.equal(pace(60),'1.00,0 min/km');
  assert.equal(pace(60.05),'1.00,1 min/km');
  for(const invalid of [null,undefined,'',0,-1,'abc',Infinity]){
    assert.equal(pace(invalid),'—');
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { getTrendLeaderboard } from '../src/statistics/trend.js';
import { getHorseRankings } from '../src/statistics/horses.js';
import { getDriverRankings } from '../src/statistics/drivers.js';
import { getTrainerRankings } from '../src/statistics/trainers.js';
import { getFilteredEntityStatBreakdowns } from '../src/routes/entity-stat-breakdowns.js';

function setup() {
  const {db,env}=createTestEnv();
  db.prepare("INSERT INTO tracks(id,canonical_name) VALUES('t-official','Synthetic track')").run();
  db.prepare("INSERT INTO horses(id,canonical_name,breed,sex,birth_year) VALUES('h-official','Synthetic horse','varmblodig travare','sto',2021)").run();
  db.prepare("INSERT INTO drivers(id,canonical_name) VALUES('d-official','Synthetic driver')").run();
  db.prepare("INSERT INTO trainers(id,canonical_name) VALUES('tr-official','Synthetic trainer')").run();
  const rows=[
    ['r1','2026-09-10','official',1,'1',1000,0],
    ['r2','2026-09-11','provisional',1,'1',90000,0],
    ['r3','2026-09-12','final',1,'1',80000,0],
    ['r4','2026-09-13','reference',1,'1',70000,0],
    ['r5','2026-09-14',null,1,'1',60000,0],
    ['r6','2026-09-15','official',1,'1=',0,0],
    ['r7','2026-09-16','official',2,'2',null,0],
    ['r8','2026-09-17','official',1,'1',99999,1],
    ['r9','2026-09-18',undefined,null,null,null,0],
    ['r10','2026-09-20','official',1,'1',10000,0]
  ];
  rows.forEach(([id,date,status,placing,placingText,prize,scratched],index)=>{
    db.prepare('INSERT INTO races(id,track_id,race_date,race_number,distance_m,start_method,source_quality) VALUES(?,?,?,?,2140,?,?)')
      .run(id,'t-official',date,index+1,'auto','verified');
    const entryId='e-'+id;
    db.prepare('INSERT INTO race_entries(id,race_id,horse_id,driver_id,trainer_id,start_number,scratched) VALUES(?,?,?,?,?,1,?)')
      .run(entryId,id,'h-official','d-official','tr-official',scratched);
    if(status!==undefined)db.prepare('INSERT INTO race_results(race_entry_id,placing,placing_text,prize_sek,gallop,disqualified,result_status) VALUES(?,?,?,?,0,0,?)')
      .run(entryId,placing,placingText,prize,status);
  });
  return {env};
}

test('official-only outcomes agree across horse, driver, trainer and Trend at historical cutoff',async()=>{
  const {env}=setup();
  const opts={period:'all',asOfDate:'2026-09-16'};
  const horse=(await getHorseRankings(env,opts)).rankings.highestWinRate.find(x=>x.id==='h-official');
  const driver=(await getDriverRankings(env,opts)).rankings.highestWinRate.find(x=>x.id==='d-official');
  const trainer=(await getTrainerRankings(env,opts)).rankings.highestWinRate.find(x=>x.id==='tr-official');
  const trend=(await getTrendLeaderboard(env,{category:'horses',period:'2w',asOfDate:'2026-09-16'})).items.find(x=>x.id==='h-official');
  for(const [name,row] of Object.entries({horse,driver,trainer,trend})){
    assert.ok(row,name);
    assert.equal(row.starts,3,name+' starts');
    assert.equal(row.wins,2,name+' wins');
    assert.equal(row.top3,3,name+' top 3');
    assert.equal(row.prizeSek,1000,name+' known prize');
  }
  assert.equal(horse.prizeVerifiedStarts,2,'known zero is counted, null is not');
});

test('filtered entity breakdowns exclude incomplete and provisional statuses, scratches and missing rows',async()=>{
  const {env}=setup();
  const expected={starts:4,wins:3,top3:4,prizeVerifiedStarts:3,prizeSek:11000};
  for(const [type,id] of [['horses','h-official'],['drivers','d-official'],['trainers','tr-official']]){
    const result=await getFilteredEntityStatBreakdowns(env,type,id,{year:2026});
    assert.ok(result,type);
    for(const [key,value]of Object.entries(expected))assert.equal(result.summary[key],value,type+' '+key);
  }
  const earlier=(await getHorseRankings(env,{period:'all',asOfDate:'2026-09-12'})).rankings.highestWinRate.find(x=>x.id==='h-official');
  assert.equal(earlier.starts,1,'as-of excludes future results and unverified rows');
});

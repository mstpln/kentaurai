import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { getCalendarYearDetailStatistics, getCalendarYearDetailForm } from '../src/entity-detail-calendar-statistics.js';
import { getFilteredEntityStatBreakdowns } from '../src/routes/entity-stat-breakdowns.js';

function setup() {
  const {db,env}=createTestEnv();
  db.prepare("INSERT INTO tracks(id,canonical_name) VALUES('ct','Synthetic track')").run();
  db.prepare("INSERT INTO horses(id,canonical_name,breed) VALUES('ch','Synthetic horse','varmblodig travare'),('ch-opponent','Synthetic opponent','varmblodig travare')").run();
  db.prepare("INSERT INTO drivers(id,canonical_name) VALUES('cd','Synthetic driver')").run();
  db.prepare("INSERT INTO trainers(id,canonical_name) VALUES('c-tr','Synthetic trainer')").run();
  const observations=[
    ['official-1','2026-09-10','official',1,1000,0],
    ['pending','2026-09-11','pending',1,60000,0],
    ['provisional','2026-09-12','provisional',1,70000,0],
    ['final','2026-09-13','final',1,80000,0],
    ['reference','2026-09-14','reference',1,90000,0],
    ['official-2','2026-09-15','official',1,0,0],
    ['official-3','2026-09-16','official',2,null,0],
    ['scratch','2026-09-17','official',1,99999,1],
    ['missing','2026-09-18',undefined,null,null,0],
    ['future','2026-09-20','official',1,10000,0]
  ];
  observations.forEach(([key,date,status,placing,prize,scratched],i)=>{
    db.prepare('INSERT INTO races(id,track_id,race_date,race_number,start_method,distance_m,first_prize_sek) VALUES(?,?,?,?,?,2140,50000)')
      .run('cr-'+key,'ct',date,i+1,'auto');
    db.prepare('INSERT INTO race_entries(id,race_id,horse_id,driver_id,trainer_id,start_number,scratched) VALUES(?,?,?,?,?,1,?)')
      .run('ce-'+key,'cr-'+key,'ch','cd','c-tr',scratched);
    // Keep placing=2 within a real field size; an invalid solo runner would have no result-score sample.
    if(key==='official-3') db.prepare("INSERT INTO race_entries(id,race_id,horse_id,start_number,scratched) VALUES('ce-opponent','cr-official-3','ch-opponent',2,0)").run();
    if(status!==undefined) db.prepare('INSERT INTO race_results(race_entry_id,placing,prize_sek,gallop,disqualified,result_status) VALUES(?,?,?,0,0,?)')
      .run('ce-'+key,placing,prize,status);
  });
  return {env};
}

test('calendar summaries match filtered detail rankings and reject unverified outcomes',async()=>{
  const {env}=setup();
  for(const [type,id] of [['horses','ch'],['drivers','cd'],['trainers','c-tr']]){
    const calendar=await getCalendarYearDetailStatistics(env,type,id,{year:2026,asOfDate:'2026-09-16',includeSpecials:false});
    assert.ok(calendar,type);
    assert.deepEqual({starts:calendar.summary.starts,wins:calendar.summary.wins,prize:calendar.summary.prizeSek,
      prizeVerifiedStarts:calendar.summary.prizeVerifiedStarts,top3:calendar.summary.top3},
      {starts:3,wins:2,prize:1000,prizeVerifiedStarts:2,top3:3},type);
    const breakdown=await getFilteredEntityStatBreakdowns(env,type,id,{year:2026});
    assert.equal(breakdown.summary.starts,4,type+' full year official starts');
    assert.equal(breakdown.summary.wins,3,type+' full year official wins');
  }
});

test('calendar form ignores pending/final/reference outcomes and preserves race-date cutoff',async()=>{
  const {env}=setup();
  const horse=await getCalendarYearDetailForm(env,'horses','ch',{year:2026,asOfDate:'2026-09-16'});
  assert.equal(horse.formLast.usedStarts,3);
  assert.deepEqual(horse.formLast.starts.map(x=>x.raceId),['cr-official-3','cr-official-2','cr-official-1']);
  for(const [type,id] of [['drivers','cd'],['trainers','c-tr']]){
    const person=await getCalendarYearDetailForm(env,type,id,{year:2026,asOfDate:'2026-09-16'});
    assert.equal(person.formLast.usedStarts,3,type);
  }
});

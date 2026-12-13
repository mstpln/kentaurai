import test from 'node:test';
import assert from 'node:assert/strict';

import { stableId } from '../src/ids.js';
import {
  ensurePostRaceSettlementJobs,
  getPostRaceSettlementJob,
  runNextPostRaceSettlement,
  runPostRaceSettlementBatch
} from '../src/post-race-settlement-v1.js';
import { createTestEnv } from './helpers/d1.js';
import worker from '../src/worker-pwa.js';

const DATE='2099-05-10';
const ROUND_ID='V85_2099-05-10_96_1';

function person(id, firstName, lastName) {
  return { id, firstName, lastName, homeTrack:{ id:96, name:'Synthetic Foreign Park' } };
}

function racePayload(raceNumber,{final=true,countryCode='NO'}={}) {
  const raceId=`${DATE}_96_${raceNumber}`;
  const horseExternalId=7000+raceNumber;
  const start={
    id:`${raceId}_1`,
    number:1,
    postPosition:1,
    distance:2140,
    horse:{
      id:horseExternalId,
      name:`Synthetic Winner ${raceNumber}`,
      trainer:person(9000+raceNumber,'Tina','Trainer')
    },
    driver:person(8000+raceNumber,'Dora','Driver')
  };
  if(final){
    start.result={
      place:1,
      finishOrder:1,
      kmTime:{minutes:1,seconds:12,tenths:raceNumber%10},
      prizeMoney:10000,
      finalOdds:2.5,
      startNumber:1
    };
  }
  return {
    id:raceId,
    name:'Synthetic post-race',
    date:DATE,
    number:raceNumber,
    distance:2140,
    startMethod:'auto',sport:'trot',
    startTime:`${DATE}T1${raceNumber}:00:20Z`,
    scheduledStartTime:`${DATE}T1${raceNumber}:00:00Z`,
    status:final?'results':'ongoing',
    track:{id:96,name:'Synthetic Foreign Park',countryCode,sportSystemCode:'T'},
    starts:[start]
  };
}


function gamePayload(gameType='V85'){
  const roundId=`${gameType}_${DATE}_96_1`;
  const races=Array.from({length:gameType==='V75'?7:8},(_,i)=>{
    const race=racePayload(i+1);
    race.starts[0].pools={[gameType]:{betDistribution:10000}};
    return race;
  });
  return {
    id:roundId,
    status:'results',
    pools:{
      [gameType]:{
        id:roundId,status:'results',timestamp:'2099-05-10 22:00:00',
        turnover:125000000,betType:gameType,systemCount:25000,
        result:{payouts:{
          ...(gameType==='V75'?{}:{8:{systems:5,payout:2500000}}),
          7:{systems:75,payout:125000},
          6:{systems:900,payout:12500},
          5:{systems:4200,payout:2500}
        }}
      }
    },
    races,
    version:209905100001
  };
}

function seedUnsettledRound(db,{countryCode='NO',liveEntryIds=false,gameType='V85',saved=true}={}) {
  const roundId=`${gameType}_${DATE}_96_1`;
  db.prepare("INSERT INTO tracks (id,canonical_name,country_code) VALUES ('track_settlement','Synthetic Foreign Park',?)").run(countryCode);
  db.prepare(`INSERT INTO game_rounds
    (id,game_type,round_date,scheduled_start_at,status)
    VALUES (?,?,?,'${DATE}T11:00:00Z','bettable')`).run(roundId,gameType,DATE);

  const systemId='system_settlement';
  if(saved) db.prepare(`INSERT INTO systems
    (id,game_round_id,system_type,budget_sek,row_count,spike_count,created_at)
    VALUES (?,?,'main',200,1,3,'${DATE}T09:00:00Z')`).run(systemId,roundId);

  for(let leg=1;leg<=(gameType==='V75'?7:8);leg++){
    const raceId=`${DATE}_96_${leg}`;
    const horseId=stableId('horse','official',String(7000+leg));
    const sourceStartId=`${raceId}_1`;
    const entryId=liveEntryIds?stableId('entry','official',raceId,sourceStartId):stableId('entry',raceId,horseId);
    db.prepare(`INSERT INTO races
      (id,track_id,race_date,race_number,scheduled_start_at,distance_m,start_method,status,source_quality)
      VALUES (?,'track_settlement',?,?,?,2140,'auto','scheduled','normalized_verified_subset')`)
      .run(raceId,DATE,leg,`${DATE}T1${leg}:00:00Z`);
    db.prepare(`INSERT INTO game_legs (game_round_id,leg_number,race_id) VALUES (?,?,?)`).run(roundId,leg,raceId);
    db.prepare(`INSERT INTO horses (id,canonical_name) VALUES (?,?)`).run(horseId,`Synthetic Winner ${leg}`);
    db.prepare(`INSERT INTO horse_external_ids (horse_id,source_type,external_id) VALUES (?,'official',?)`).run(horseId,String(7000+leg));
    db.prepare(`INSERT INTO race_entries
      (id,race_id,horse_id,source_start_id,start_number,actual_start_distance_m,scratched,data_quality)
      VALUES (?,?,?,?,1,2140,0,'official_declared_start_scratch_unverified')`).run(entryId,raceId,horseId,liveEntryIds?sourceStartId:null);
    if(saved) db.prepare(`INSERT INTO system_selections (system_id,leg_number,race_entry_id,is_spike)
      VALUES (?,?,?,?)`).run(systemId,leg,entryId,leg<=3?1:0);
  }
  return {systemId:saved?systemId:null,roundId};
}

function response(payload){return new Response(JSON.stringify(payload),{headers:{'content-type':'application/json'}});}

function seedVerifiedWinners(db,roundId) {
  const sourceId='synthetic-existing-official-results';
  db.prepare(`INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status)
    VALUES (?,'official_provider',?,'${DATE}T22:00:00Z','normalized_verified_subset')`).run(sourceId,`game:${roundId}`);
  db.prepare(`INSERT INTO race_results (race_entry_id,placing,result_status,source_record_id)
    SELECT re.id,1,'official',? FROM race_entries re JOIN game_legs gl ON gl.race_id=re.race_id
    WHERE gl.game_round_id=?`).run(sourceId,roundId);
}

test('named V75 recovery settles an unsaved seven-leg round and reuses final results idempotently', async()=>{
  const {env,db}=createTestEnv();
  const {roundId}=seedUnsettledRound(db,{gameType:'V75',saved:false,liveEntryIds:true});
  assert.equal((await ensurePostRaceSettlementJobs(env,'2099-05-15T00:00:00Z')).created,0,
    'routine settlement does not discover an unlimited backlog of unsaved rounds');
  const fetched=[];
  const fetchImpl=async(url)=>{
    const id=url.split('/').pop();
    fetched.push(id);
    return response(id===roundId?gamePayload('V75'):racePayload(Number(id.split('_').pop())));
  };
  let result;
  for(let batch=0;batch<3;batch++) result=await runPostRaceSettlementBatch(env,{roundId,now:`2099-05-11T00:0${batch}:00Z`,fetchImpl});
  assert.equal(result.status,'completed');
  assert.equal(result.settledLegs,7);
  assert.equal(fetched.length,8);
  assert.equal(fetched.includes(`${DATE}_96_8`),false);
  const final=db.prepare('SELECT highest_payout_level,game_type FROM game_round_final_results WHERE game_round_id=?').get(roundId);
  assert.equal(final.highest_payout_level,7);
  assert.equal(final.game_type,'V75');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM betting_snapshots WHERE game_round_id=?').get(roundId).n,7);
  const repeat=await runNextPostRaceSettlement(env,{roundId,now:'2099-05-11T00:04:00Z',fetchImpl:async()=>{throw new Error('must not refetch');}});
  assert.equal(repeat.status,'completed');
  assert.equal(repeat.reused,true);
  assert.equal((await getPostRaceSettlementJob(env,roundId)).settled_legs,7);
});

test('default settlement discovers recent unsaved active games, retains queued backlog and excludes unsaved historical V85', async()=>{
  for(const gameType of ['V75','V86','V85']) {
    const {env,db}=createTestEnv();
    const {roundId}=seedUnsettledRound(db,{gameType,saved:false,liveEntryIds:true});
    db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status,metadata_json) VALUES ('source_recent','official_provider',?,'2099-05-10T09:00:00Z','captured_unmapped','{\"normalizationOwner\":\"v75_backfill\"}')").run('game:'+roundId);
    assert.equal((await ensurePostRaceSettlementJobs(env,'2099-05-11T00:00:00Z')).created,0,
      'partial game capture cannot enter automatic settlement even when leg links exist');
    db.prepare("UPDATE source_records SET quality_status='normalized_verified_subset' WHERE id='source_recent'").run();
    assert.equal((await ensurePostRaceSettlementJobs(env,'2099-05-11T00:00:00Z')).created,0,
      'a final-game recovery source alone is not proof of completed live normalization');
    db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('obs_recent','game_round',?,'source_recent','2099-05-10T09:00:00Z','{}','normalized_verified_subset')").run(roundId);
    db.prepare("UPDATE source_records SET external_id='game:unrelated-round' WHERE id='source_recent'").run();
    assert.equal((await ensurePostRaceSettlementJobs(env,'2099-05-11T00:00:00Z')).created,0,
      'normalization provenance must identify this exact official game');
    db.prepare("UPDATE source_records SET external_id=? WHERE id='source_recent'").run('game:'+roundId);
    assert.equal((await ensurePostRaceSettlementJobs(env,'2099-05-10T16:44:00Z')).created,0);
    const queued=await ensurePostRaceSettlementJobs(env,'2099-05-11T00:00:00Z');
    assert.equal(queued.created,gameType==='V85'?0:1);
    if(gameType==='V85') continue;
    const later=await runNextPostRaceSettlement(env,{now:'2099-05-20T00:00:00Z',fetchImpl:async()=>response(racePayload(1))});
    assert.equal(later.roundId,roundId);
    assert.equal(later.status,'running');
    assert.equal(later.settledLegs,1);
  }
});

test('recent-game eligibility looks up official provenance by exact identity without scanning the normalized source population', async()=>{
  const {env,db}=createTestEnv();
  let eligibleSql;
  const observedEnv={...env,DB:new Proxy(env.DB,{
    get(target,key){
      if(key==='prepare') return sql=>{
        if(sql.includes('AS last_known_start')) eligibleSql=sql;
        return target.prepare(sql);
      };
      const value=Reflect.get(target,key);
      return typeof value==='function'?value.bind(target):value;
    }
  })};
  await ensurePostRaceSettlementJobs(observedEnv,'2099-05-11T00:00:00Z');
  const plan=db.prepare('EXPLAIN QUERY PLAN '+eligibleSql)
    .all(null,null,null,'2099-05-08','2099-05-11','2099-05-11','2099-05-11T00:00:00Z');
  assert.ok(plan.some(row=>/SEARCH sr USING INDEX idx_source_records_unique_external \(source_type=\? AND external_id=\?\)/.test(row.detail)),
    'the normalized source prerequisite must use the exact game identity index');
  assert.ok(!plan.some(row=>/SCAN sr|SEARCH sr USING INDEX .*quality/.test(row.detail)));
});

test('V75 settlement eligibility respects the relaunch date and exact leg count', async()=>{
  const {env,db}=createTestEnv();
  const {roundId}=seedUnsettledRound(db,{gameType:'V75'});
  db.prepare("UPDATE game_rounds SET round_date='2026-11-27' WHERE id=?").run(roundId);
  assert.equal((await ensurePostRaceSettlementJobs(env,'2100-01-01T00:00:00Z',{roundId})).eligible,0);
  db.prepare("UPDATE game_rounds SET round_date='2026-11-28' WHERE id=?").run(roundId);
  assert.equal((await ensurePostRaceSettlementJobs(env,'2100-01-01T00:00:00Z',{roundId})).eligible,1);
  db.prepare('DELETE FROM post_race_settlement_jobs WHERE game_round_id=?').run(roundId);
  db.prepare('DELETE FROM game_legs WHERE game_round_id=? AND leg_number=7').run(roundId);
  assert.equal((await ensurePostRaceSettlementJobs(env,'2100-01-01T00:00:00Z',{roundId})).eligible,0);
});

test('recovery recaptures missing active-entry results even after every winner is known', async()=>{
  const {env,db}=createTestEnv();
  const {roundId}=seedUnsettledRound(db,{gameType:'V75',saved:false,liveEntryIds:true});
  seedVerifiedWinners(db,roundId);
  const raceId=`${DATE}_96_1`;
  const loser=structuredClone(racePayload(1).starts[0]);
  loser.id=raceId+'_2'; loser.number=2; loser.postPosition=2;
  loser.horse.id=17001; loser.horse.name='Synthetic Second';
  loser.result.place=2; loser.result.finishOrder=2; loser.result.startNumber=2;
  const horseId=stableId('horse','official','17001');
  const entryId=stableId('entry','official',raceId,loser.id);
  db.prepare("INSERT INTO horses (id,canonical_name) VALUES (?,'Synthetic Second')").run(horseId);
  db.prepare("INSERT INTO horse_external_ids (horse_id,source_type,external_id) VALUES (?,'official','17001')").run(horseId);
  db.prepare("INSERT INTO race_entries (id,race_id,horse_id,source_start_id,start_number,scratched) VALUES (?,?,?,?,2,0)").run(entryId,raceId,horseId,loser.id);
  const fullRace=racePayload(1);
  fullRace.starts.push(loser);
  const finalGame=gamePayload('V75');
  finalGame.races[0].starts[0].pools.V75.betDistribution=7000;
  finalGame.races[0].starts.push({...loser,pools:{V75:{betDistribution:3000}}});
  const fetched=[];
  const fetchImpl=async(url)=>{
    const id=url.split('/').pop(); fetched.push(id);
    return response(id===roundId?finalGame:fullRace);
  };
  const result=await runNextPostRaceSettlement(env,{roundId,now:'2099-05-11T00:00:00Z',fetchImpl});
  assert.equal(result.status,'completed');
  assert.equal(result.settledLegs,7);
  assert.deepEqual(fetched,[raceId,roundId]);
  assert.equal(db.prepare('SELECT placing FROM race_results WHERE race_entry_id=?').get(entryId).placing,2);

  db.prepare('DELETE FROM race_results WHERE race_entry_id=?').run(entryId);
  const recovered=await runNextPostRaceSettlement(env,{roundId,now:'2099-05-11T00:01:00Z',fetchImpl});
  assert.equal(recovered.status,'completed');
  assert.equal(fetched.length,3,'completed jobs reopen only for the newly missing race result');
  assert.equal(db.prepare('SELECT placing FROM race_results WHERE race_entry_id=?').get(entryId).placing,2);
});

test('V75 settlement waits for all payout tiers and refreshes an incomplete stored final row', async()=>{
  const {env,db}=createTestEnv();
  const {roundId}=seedUnsettledRound(db,{gameType:'V75',saved:false,liveEntryIds:true});
  seedVerifiedWinners(db,roundId);
  const first=await runNextPostRaceSettlement(env,{roundId,now:'2099-05-11T00:00:00Z',fetchImpl:async()=>response(gamePayload('V75'))});
  assert.equal(first.status,'completed');
  const incomplete=gamePayload('V75');
  delete incomplete.pools.V75.result.payouts['5'];
  db.prepare("UPDATE game_round_final_results SET payouts_json=? WHERE game_round_id=?")
    .run(JSON.stringify({'7':{payoutSek:1250,jackpot:false},'6':{payoutSek:125,jackpot:false}}),roundId);
  const waiting=await runNextPostRaceSettlement(env,{roundId,now:'2099-05-11T00:01:00Z',fetchImpl:async()=>response(incomplete)});
  assert.equal(waiting.status,'waiting');
  assert.equal(waiting.reason,'payouts_incomplete');
  assert.equal((await getPostRaceSettlementJob(env,roundId)).status,'waiting');
  const recovered=await runNextPostRaceSettlement(env,{roundId,now:'2099-05-11T00:07:00Z',fetchImpl:async()=>response(gamePayload('V75'))});
  assert.equal(recovered.status,'completed');
  assert.equal(Object.keys(JSON.parse(db.prepare('SELECT payouts_json FROM game_round_final_results WHERE game_round_id=?').get(roundId).payouts_json)).length,3);
});

test('post-race settlement creates recovery jobs for saved unresolved rounds, including foreign tracks', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db,{countryCode:'NO'});
  const created=await ensurePostRaceSettlementJobs(env,'2099-05-11T00:00:00Z');
  assert.equal(created.eligible,1);
  assert.equal(created.created,1);
  const job=await getPostRaceSettlementJob(env,ROUND_ID);
  assert.equal(job.status,'pending');
  assert.equal(job.settled_legs,0);
});

test('post-race settlement captures and normalizes exact known legs without relying on Swedish historical discovery', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db,{countryCode:'NO'});
  const requested=[];
  const fetchImpl=async(url)=>{
    const raceId=url.split('/').pop();
    requested.push(raceId);
    return response(racePayload(Number(raceId.split('_').pop())));
  };
  const result=await runNextPostRaceSettlement(env,{roundId:ROUND_ID,now:'2099-05-11T00:00:00Z',fetchImpl});
  assert.equal(result.status,'running');
  assert.equal(result.legNumber,1);
  assert.equal(result.settledLegs,1);
  assert.deepEqual(requested,[`${DATE}_96_1`]);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM race_results rr JOIN race_entries re ON re.id=rr.race_entry_id WHERE re.race_id=? AND rr.placing=1`).get(`${DATE}_96_1`).n,1);
});

test('post-race settlement waits and retries when official results are not final, without writing guessed results', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db);
  const result=await runNextPostRaceSettlement(env,{
    roundId:ROUND_ID,
    now:'2099-05-11T00:00:00Z',
    fetchImpl:async()=>response(racePayload(1,{final:false}))
  });
  assert.equal(result.status,'waiting');
  assert.equal(result.reason,'results_not_final');
  assert.equal(result.settledLegs,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM race_results').get().n,0);
  const job=await getPostRaceSettlementJob(env,ROUND_ID);
  assert.equal(job.status,'waiting');
  assert.ok(job.next_check_at>'2099-05-11T00:00:00Z');
});

test('bounded settlement batch settles three legs per invocation and completes idempotently with X-Labs date job', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db);
  const fetchImpl=async(url)=>{
    if(url.includes('/games/'))return response(gamePayload());
    const raceId=url.split('/').pop();
    return response(racePayload(Number(raceId.split('_').pop())));
  };
  let result=await runPostRaceSettlementBatch(env,{roundId:ROUND_ID,now:'2099-05-11T00:00:00Z',fetchImpl});
  assert.equal(result.stepCount,3);
  assert.equal(result.settledLegs,3);
  result=await runPostRaceSettlementBatch(env,{roundId:ROUND_ID,now:'2099-05-11T00:01:00Z',fetchImpl});
  assert.equal(result.settledLegs,6);
  result=await runPostRaceSettlementBatch(env,{roundId:ROUND_ID,now:'2099-05-11T00:02:00Z',fetchImpl});
  assert.equal(result.status,'completed');
  assert.equal(result.settledLegs,8);

  const job=await getPostRaceSettlementJob(env,ROUND_ID);
  assert.equal(job.status,'completed');
  assert.equal(job.settled_legs,8);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM xlabs_backfill_jobs WHERE scope='daily_v85_v86' AND start_date=? AND end_date=?`).get(DATE,DATE).n,1);
  const finalGame=db.prepare('SELECT highest_payout_raw,highest_payout_sek,source_record_id FROM game_round_final_results WHERE game_round_id=?').get(ROUND_ID);
  assert.equal(finalGame.highest_payout_raw,2500000);
  assert.equal(finalGame.highest_payout_sek,25000);
  assert.ok(finalGame.source_record_id);
  const closing=db.prepare('SELECT COUNT(*) n FROM betting_snapshots bs WHERE bs.game_round_id=? AND bs.source_record_id=?').get(ROUND_ID,finalGame.source_record_id).n;
  assert.equal(closing,8);

  const again=await runNextPostRaceSettlement(env,{roundId:ROUND_ID,now:'2099-05-11T00:03:00Z',fetchImpl:async()=>{throw new Error('must not refetch');}});
  assert.equal(again.status,'completed');
  assert.equal(again.reused,true);
});

test('same-day settlement starts only after the latest known race start plus safety delay', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db);
  let created=await ensurePostRaceSettlementJobs(env,`${DATE}T18:30:00Z`);
  assert.equal(created.created,0);
  created=await ensurePostRaceSettlementJobs(env,`${DATE}T18:46:00Z`);
  assert.equal(created.created,1);
});


test('post-race settlement operational routes remain behind ADMIN_TOKEN', async()=>{
  const {env}=createTestEnv();
  env.ADMIN_TOKEN='synthetic-admin';
  const denied=await worker.fetch(new Request('https://example.test/v1/post-race/settle-next',{method:'POST'}),env);
  assert.equal(denied.status,401);
  const allowed=await worker.fetch(new Request('https://example.test/v1/post-race/settle-next',{
    method:'POST',
    headers:{authorization:'Bearer synthetic-admin'}
  }),env);
  assert.equal(allowed.status,200);
  assert.equal((await allowed.json()).status,'idle');

  const statusDenied=await worker.fetch(new Request('https://example.test/v1/post-race/settlement/missing'),env);
  assert.equal(statusDenied.status,401);
});


test('post-race settlement preserves existing live race-entry identity when ordinary-race results are normalized', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db,{liveEntryIds:true});
  const raceId=`${DATE}_96_1`;
  const sourceStartId=`${raceId}_1`;
  const expectedEntryId=stableId('entry','official',raceId,sourceStartId);
  const result=await runNextPostRaceSettlement(env,{
    roundId:ROUND_ID,
    now:'2099-05-11T00:00:00Z',
    fetchImpl:async()=>response(racePayload(1))
  });
  assert.equal(result.status,'running');
  assert.equal(db.prepare('SELECT id FROM race_entries WHERE race_id=?').get(raceId).id,expectedEntryId);
  assert.equal(db.prepare('SELECT race_entry_id FROM race_results WHERE race_entry_id=?').get(expectedEntryId).race_entry_id,expectedEntryId);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM race_entries WHERE race_id=?').get(raceId).n,1);
});



test('final settlement market repair reuses source-start race entries without full game normalization', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db,{liveEntryIds:true});

  for(let leg=1;leg<=8;leg++){
    const raceId=`${DATE}_96_${leg}`;
    const sourceStartId=`${raceId}_1`;
    const entryId=stableId('entry','official',raceId,sourceStartId);
    db.prepare("INSERT INTO race_results (race_entry_id,placing,result_status,gallop,disqualified) VALUES (?,1,'official',0,0)")
      .run(entryId);
  }

  const result=await runNextPostRaceSettlement(env,{
    roundId:ROUND_ID,
    now:'2099-05-11T00:00:00Z',
    fetchImpl:async(url)=>{
      assert.match(url,/\/games\//);
      return response(gamePayload());
    }
  });

  assert.equal(result.status,'completed');
  assert.equal(result.settledLegs,8);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM race_entries re JOIN game_legs gl ON gl.race_id=re.race_id WHERE gl.game_round_id=?").get(ROUND_ID).n,8);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM game_round_final_results WHERE game_round_id=?").get(ROUND_ID).n,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM betting_snapshots WHERE game_round_id=?").get(ROUND_ID).n,8);
  const finalSource=db.prepare("SELECT source_record_id FROM game_round_final_results WHERE game_round_id=?").get(ROUND_ID).source_record_id;
  const source=db.prepare("SELECT quality_status,metadata_json FROM source_records WHERE id=?").get(finalSource);
  assert.equal(source.quality_status,'normalized_verified_subset');
  assert.equal(JSON.parse(source.metadata_json).normalizationOwner,'post_race_settlement_final');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM import_runs WHERE source_type='official_provider_normalize' AND json_extract(metadata_json,'$.sourceRecordId')=?").get(finalSource).n,0);
  for(let leg=1;leg<=8;leg++){
    const raceId=`${DATE}_96_${leg}`;
    const sourceStartId=`${raceId}_1`;
    const entryId=stableId('entry','official',raceId,sourceStartId);
    const stored=db.prepare("SELECT id,source_start_id FROM race_entries WHERE race_id=?").get(raceId);
    assert.equal(stored.id,entryId);
    assert.equal(stored.source_start_id,sourceStartId);
  }
});

test('settlement closing-market repair tolerates a final source-start remap when canonical horse identity is stable', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db,{liveEntryIds:true});

  for(let leg=1;leg<=8;leg++){
    const raceId=`${DATE}_96_${leg}`;
    const sourceStartId=`${raceId}_1`;
    const entryId=stableId('entry','official',raceId,sourceStartId);
    db.prepare("INSERT INTO race_results (race_entry_id,placing,result_status,gallop,disqualified) VALUES (?,1,'official',0,0)")
      .run(entryId);
  }

  const payload=gamePayload();
  const raceId=`${DATE}_96_1`;
  const originalSourceStartId=`${raceId}_1`;
  payload.races[0].starts[0].id=`${raceId}_final_remap`;

  const result=await runNextPostRaceSettlement(env,{
    roundId:ROUND_ID,
    now:'2099-05-11T00:00:00Z',
    fetchImpl:async()=>response(payload)
  });

  assert.equal(result.status,'completed');
  const entryId=stableId('entry','official',raceId,originalSourceStartId);
  const stored=db.prepare('SELECT id,source_start_id FROM race_entries WHERE race_id=?').get(raceId);
  assert.equal(stored.id,entryId);
  assert.equal(stored.source_start_id,originalSourceStartId);
  const finalSource=db.prepare("SELECT source_record_id FROM game_round_final_results WHERE game_round_id=?").get(ROUND_ID).source_record_id;
  assert.equal(db.prepare("SELECT COUNT(*) n FROM betting_snapshots WHERE source_record_id=?").get(finalSource).n,8);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM normalized_observations WHERE source_record_id=? AND entity_type='race_entry'").get(finalSource).n,0);
});

test('final game normalization safely reuses a stored source-start entry when horse identity is absent', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db,{liveEntryIds:true});

  for(let leg=1;leg<=8;leg++){
    const raceId=`${DATE}_96_${leg}`;
    const sourceStartId=`${raceId}_1`;
    const entryId=stableId('entry','official',raceId,sourceStartId);
    db.prepare("INSERT INTO race_results (race_entry_id,placing,result_status,gallop,disqualified) VALUES (?,1,'official',0,0)")
      .run(entryId);
  }

  const payload=gamePayload();
  delete payload.races[0].starts[0].horse.id;
  const result=await runNextPostRaceSettlement(env,{
    roundId:ROUND_ID,
    now:'2099-05-11T00:00:00Z',
    fetchImpl:async()=>response(payload)
  });

  assert.equal(result.status,'completed');
  const raceId=`${DATE}_96_1`;
  const sourceStartId=`${raceId}_1`;
  const entryId=stableId('entry','official',raceId,sourceStartId);
  const stored=db.prepare("SELECT id,horse_id,source_start_id FROM race_entries WHERE race_id=?").get(raceId);
  assert.equal(stored.id,entryId);
  assert.ok(stored.horse_id);
  assert.equal(stored.source_start_id,sourceStartId);
  const finalSource=db.prepare("SELECT source_record_id FROM game_round_final_results WHERE game_round_id=?").get(ROUND_ID).source_record_id;
  assert.equal(db.prepare("SELECT COUNT(*) n FROM normalized_observations WHERE source_record_id=? AND entity_type='race_entry'").get(finalSource).n,0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM betting_snapshots WHERE source_record_id=?").get(finalSource).n,8);
});

test('final official results without exactly one winner fail closed for manual review', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db);
  const payload=racePayload(1);
  payload.starts[0].result={place:null,finishOrder:null,disqualified:true,galloped:false,prizeMoney:0,finalOdds:9};
  const result=await runNextPostRaceSettlement(env,{
    roundId:ROUND_ID,
    now:'2099-05-11T00:00:00Z',
    fetchImpl:async()=>response(payload)
  });
  assert.equal(result.status,'manual_review');
  assert.equal(result.reason,'missing_unique_winner');
  assert.equal(result.legNumber,1);
  const job=await getPostRaceSettlementJob(env,ROUND_ID);
  assert.equal(job.status,'manual_review');
  assert.match(job.last_error,/final official results but no unique factual winner/);
});


test('post-race settlement safely binds final results to an existing start when horse identity is missing', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db,{liveEntryIds:true});
  const raceId=`${DATE}_96_1`;
  const sourceStartId=`${raceId}_1`;
  const entryId=stableId('entry','official',raceId,sourceStartId);

  db.prepare('UPDATE race_entries SET horse_id=NULL, declared_horse_name=? WHERE id=?')
    .run('Synthetic Winner 1',entryId);

  const payload=racePayload(1);
  payload.starts[0].horse={};

  const result=await runNextPostRaceSettlement(env,{
    roundId:ROUND_ID,
    now:'2099-05-11T00:00:00Z',
    fetchImpl:async()=>response(payload)
  });

  assert.equal(result.status,'running');
  assert.equal(result.settledLegs,1);
  const stored=db.prepare('SELECT id,horse_id,declared_horse_name FROM race_entries WHERE race_id=? AND start_number=1').get(raceId);
  assert.equal(stored.id,entryId);
  assert.equal(stored.horse_id,null);
  assert.equal(stored.declared_horse_name,'Synthetic Winner 1');
  assert.equal(db.prepare('SELECT placing FROM race_results WHERE race_entry_id=?').get(entryId).placing,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM race_entries WHERE race_id=?').get(raceId).n,1);
});

test('post-race settlement fails closed when missing horse identity cannot be matched uniquely', async()=>{
  const {env,db}=createTestEnv();
  seedUnsettledRound(db,{liveEntryIds:true});
  const raceId=`${DATE}_96_1`;
  const payload=racePayload(1);
  payload.starts[0].id='unknown_source_start';
  payload.starts[0].number=99;
  payload.starts[0].horse={ name:'Unknown horse' };
  delete payload.starts[0].horse.id;

  await assert.rejects(
    ()=>runNextPostRaceSettlement(env,{
      roundId:ROUND_ID,
      now:'2099-05-11T00:00:00Z',
      fetchImpl:async()=>response(payload)
    }),
    /missing horse identity/
  );
  assert.equal(db.prepare('SELECT COUNT(*) n FROM race_results').get().n,0);
});

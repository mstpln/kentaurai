import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { syncTravdataPersonal, getTravdataPersonal } from '../src/travdata-personal.js';
import { manualWinningRowCounts, evaluateManualPayout, settleNextTravdataManualSystems } from '../src/travdata-manual-settlement.js';
import { ensurePostRaceSettlementJobs } from '../src/post-race-settlement-v1.js';

const legs=Array.from({length:8},()=>[1,2]);
const winners=Array.from({length:8},()=>1);
const payouts={
  '8':{payoutSek:1000},'7':{payoutSek:100},
  '6':{payoutSek:10},'5':{payoutSek:1}
};

async function seed(env,{scratched=false,payoutsValue=payouts,gameType='V85',date='2026-11-07'}={}){
  const roundId=gameType+'_'+date;
  const legCount=gameType==='V75'?7:8;
  await env.DB.prepare("INSERT INTO horses(id,canonical_name) VALUES ('horse-a','A'),('horse-b','B')").run();
  await env.DB.prepare(
    "INSERT INTO game_rounds(id,game_type,round_date,status) VALUES (?,?,?,'results')"
  ).bind(roundId,gameType,date).run();
  for(let i=1;i<=legCount;i++){
    await env.DB.prepare('INSERT INTO races(id,race_date,race_number,status) VALUES (?,?,?,?)')
      .bind('settle-race-'+i,date,i,'results').run();
    await env.DB.prepare('INSERT INTO game_legs(game_round_id,leg_number,race_id) VALUES (?,?,?)')
      .bind(roundId,i,'settle-race-'+i).run();
    for(let number=1;number<=2;number++){
      await env.DB.prepare('INSERT INTO race_entries(id,race_id,horse_id,start_number,scratched) VALUES (?,?,?,?,?)')
        .bind('settle-entry-'+i+'-'+number,'settle-race-'+i,
          number===1?'horse-a':'horse-b',number,Number(scratched&&i===1&&number===2)).run();
      if(number===1)await env.DB.prepare(
        "INSERT INTO race_results(race_entry_id,placing,result_status) VALUES (?,1,'official')"
      ).bind('settle-entry-'+i+'-'+number).run();
    }
  }
  await env.DB.prepare(
    "INSERT INTO source_records(id,source_type,fetched_at) VALUES ('final-source','official_provider','2026-11-07T17:00:00Z')"
  ).run();
  await env.DB.prepare(
    "INSERT INTO game_round_final_results(game_round_id,game_type,source_record_id,captured_at,status,payouts_json) " +
    "VALUES (?,?,'final-source',?,'results',?)"
  ).bind(roundId,gameType,date+'T17:00:00Z',JSON.stringify(payoutsValue)).run();
  await syncTravdataPersonal(env,{systems:[{
    id:'system-test',roundId,gameType,
    systemName:'Matematiskt',legs:legs.slice(0,legCount),
    createdAt:'2026-11-07T12:00:00.000Z',updatedAt:'2026-11-07T12:00:00.000Z'
  }]});
  return roundId;
}

test('the exact-row distribution includes lower-tier wins on covered systems', () => {
  const rows=manualWinningRowCounts(legs,winners);
  assert.deepEqual(rows.slice(5),[56,28,8,1]);
  assert.equal(rows.reduce((a,b)=>a+b,0),256);
  const result=evaluateManualPayout(legs,winners,'V85',payouts);
  assert.equal(result.state,'settled');
  assert.equal(result.payoutSek,2136);
  assert.equal(result.correctLegs,8);
  assert.deepEqual(result.winningLines,{'5':56,'6':28,'7':8,'8':1});
});

test('seven-leg V75 settles exact 7/6/5 rows and does not inherit V85 tiers or its leg count', () => {
  const seven=legs.slice(0,7),sevenWinners=winners.slice(0,7);
  const distribution=manualWinningRowCounts(seven,sevenWinners,'V75');
  assert.deepEqual(distribution.slice(5),[21,7,1]);
  assert.equal(distribution.reduce((a,b)=>a+b,0),128);
  const outcome=evaluateManualPayout(seven,sevenWinners,'V75',payouts);
  assert.equal(outcome.state,'settled');
  assert.equal(outcome.payoutSek,191);
  assert.equal(outcome.correctLegs,7);
  assert.deepEqual(outcome.winningLines,{'5':21,'6':7,'7':1});
  assert.equal(evaluateManualPayout(legs,winners,'V75',payouts).state,'manual_review');
  assert.equal(evaluateManualPayout(seven,sevenWinners,'V86',payouts).state,'manual_review');
  assert.equal(evaluateManualPayout([[1,1],...seven.slice(1)],sevenWinners,'V75',payouts).state,'manual_review');
  assert.equal(evaluateManualPayout(seven,[0,...sevenWinners.slice(1)],'V75',payouts).state,'manual_review');
  assert.deepEqual(evaluateManualPayout(legs,winners,'V86',payouts).winningLines,{'6':28,'7':8,'8':1});
});

test('V75 saved systems settle once at 60 ore and retain a seven-leg result', async () => {
  const {env}=createTestEnv();
  await seed(env,{gameType:'V75',date:'2026-12-05'});
  const status=await settleNextTravdataManualSystems(env,{now:'2026-12-06T05:15:00Z'});
  assert.equal(status.settled,1);
  const {systems}=await getTravdataPersonal(env);
  assert.equal(systems[0].stakeSek,76.8);
  assert.equal(systems[0].payoutSek,191);
  assert.equal(systems[0].netSek,114.2);
  assert.equal(systems[0].correctLegs,7);
  assert.deepEqual(systems[0].winnerNumbers,winners.slice(0,7));
  assert.equal((await settleNextTravdataManualSystems(env,{now:'2026-12-06T05:15:00Z'})).processed,0);
});

test('only an explicit tier jackpot converts an unknown tier amount to calculated zero', async () => {
  const jackpotPayouts={
    '7':{payoutSek:100},'6':{payoutSek:10},'5':{payoutSek:null,jackpot:true}
  };
  const rawBefore=JSON.stringify(jackpotPayouts);
  const outcome=evaluateManualPayout(legs.slice(0,7),winners.slice(0,7),'V75',jackpotPayouts);
  assert.equal(outcome.state,'settled');
  assert.equal(outcome.payoutSek,170);
  assert.deepEqual(outcome.winningLines,{'5':21,'6':7,'7':1});
  assert.equal(JSON.stringify(jackpotPayouts),rawBefore);
  for (const tier of [undefined,{payoutSek:null},{payoutSek:null,jackpot:false},{payoutSek:null,jackpot:'true'}]) {
    const unresolved=evaluateManualPayout(legs.slice(0,7),winners.slice(0,7),'V75',{
      ...jackpotPayouts,'5':tier,jackpot:true
    });
    assert.equal(unresolved.state,'manual_review');
    assert.equal(unresolved.reason,'verified_payout_tier_missing');
  }
  const {env}=createTestEnv();
  const roundId=await seed(env,{gameType:'V75',date:'2026-12-05',payoutsValue:jackpotPayouts});
  const status=await settleNextTravdataManualSystems(env,{now:'2026-12-06T05:15:00Z'});
  assert.equal(status.settled,1);
  const {systems}=await getTravdataPersonal(env);
  assert.equal(systems[0].payoutSek,170);
  assert.equal(systems[0].netSek,93.2);
  const storedRaw=await env.DB.prepare('SELECT payouts_json FROM game_round_final_results WHERE game_round_id=?').bind(roundId).first();
  assert.equal(storedRaw.payouts_json,rawBefore);
  assert.equal(JSON.parse(storedRaw.payouts_json)['5'].payoutSek,null);
});

test('automatic manual-system settlement uses only official unique winners and verified payouts', async () => {
  const {env}=createTestEnv();
  await seed(env);
  const status=await settleNextTravdataManualSystems(env,{now:'2026-11-08T05:15:00Z'});
  assert.equal(status.processed,1);
  assert.equal(status.settled,1);
  const {systems}=await getTravdataPersonal(env);
  assert.equal(systems.length,1);
  assert.equal(systems[0].payoutSek,2136);
  assert.equal(systems[0].stakeSek,128);
  assert.equal(systems[0].netSek,2008);
  assert.equal(systems[0].correctLegs,8);
  assert.deepEqual(systems[0].winnerNumbers,winners);
  assert.equal((await settleNextTravdataManualSystems(env,{now:'2026-11-08T05:15:00Z'})).processed,0);
});

test('selected scratches are left for manual reserve review, never guessed',async()=>{
  const {env}=createTestEnv();
  await seed(env,{scratched:true});
  const status=await settleNextTravdataManualSystems(env,{now:'2026-11-08T05:15:00Z'});
  assert.equal(status.manualReview,1);
  const {systems}=await getTravdataPersonal(env);
  assert.equal(systems[0].settlementState,'manual_review');
  assert.equal(systems[0].payoutSek,null);
});

test('a missing paid tier is not converted to zero',async()=>{
  const {env}=createTestEnv();
  await seed(env,{payoutsValue:{...payouts,'6':{payoutSek:null}}});
  const status=await settleNextTravdataManualSystems(env,{now:'2026-11-08T05:15:00Z'});
  assert.equal(status.manualReview,1);
  const {systems}=await getTravdataPersonal(env);
  assert.equal(systems[0].payoutSek,null);
});

test('missing final results leave a due-state checkpoint rather than faking a winner',async()=>{
  const {env}=createTestEnv();
  await seed(env);
  await env.DB.prepare("DELETE FROM game_round_final_results WHERE game_round_id='V85_2026-11-07'").run();
  const status=await settleNextTravdataManualSystems(env,{now:'2026-11-08T05:15:00Z'});
  assert.equal(status.pending,1);
  const row=await env.DB.prepare(
    "SELECT settlement_state,next_check_at FROM travdata_manual_systems WHERE id='system-test'"
  ).first();
  assert.equal(row.settlement_state,'pending');
  assert.equal(row.next_check_at,'2026-11-08T17:15:00.000Z');
});

test('official finalization job is created for a manual-only saved V85 round',async()=>{
  const {env}=createTestEnv();
  await seed(env);
  const count=await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM systems WHERE game_round_id='V85_2026-11-07'"
  ).first();
  assert.equal(count.n,0);
  await env.DB.prepare("DELETE FROM game_round_final_results WHERE game_round_id='V85_2026-11-07'").run();
  const scheduled=await ensurePostRaceSettlementJobs(env,'2026-11-08T05:15:00Z');
  assert.equal(scheduled.eligible,1);
  assert.equal(scheduled.created,1);
  const record=await env.DB.prepare(
    "SELECT game_round_id,status FROM post_race_settlement_jobs WHERE game_round_id='V85_2026-11-07'"
  ).first();
  assert.equal(record.status,'pending');
});

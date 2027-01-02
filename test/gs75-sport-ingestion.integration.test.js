import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { assertCapturedGameSport, assertCapturedRaceSport, assertNormalizationGameSport, classifyCalendarGameSport } from '../src/import/official-sport.js';
import { captureGame, captureRace } from '../src/provider/official.js';
import {
  activeGameIdsFromCalendar, captureUpcomingOfficialGames, normalizeNextPendingOfficialGame
} from '../src/import/official-live-scheduled.js';
import { getUpcomingGameRound, listUpcomingGames } from '../src/routes/upcoming-games.js';
import { validateOfficialGamePayload } from '../src/import/official-live.js';
import { validateOfficialRacePayload } from '../src/import/official-historical-race.js';
import { persistFinalGameResult } from '../src/game-final-result-v1.js';

const DATE = '2099-07-14';
const GAME = `GS75_${DATE}_930_1`;
const RACE = leg => `${DATE}_930_${leg}`;
const json = payload => new Response(JSON.stringify(payload), {
  headers: { 'content-type': 'application/json' }
});

function game() {
  return {
    id:GAME, status:'bettable',
    pools:{ GS75:{ id:GAME,betType:'GS75',status:'bettable',turnover:1500000 } },
    races:Array.from({ length:7 },(_,index) => {
      const leg = index + 1, id = RACE(leg);
      return {
        id,date:DATE,number:leg,distance:2140,startMethod:'auto',
        name:leg===4?'Synthetic monté (ridden trotting)':'Synthetic trot',
        scheduledStartTime:`${DATE}T16:${String(leg*5).padStart(2,'0')}:00Z`,
        track:{ id:930,name:'Synthetic Nordic Park',countryCode:'NO' },
        starts:[1,2].map(n=>({
          id:`${id}_${n}`,number:n,postPosition:n,distance:2140,
          horse:{ id:930000+leg*10+n,name:`Synthetic Trot Horse ${leg}-${n}`,
            trainer:{ id:980000+leg*10+n,firstName:'Synthetic',lastName:'Trainer' } },
          driver:{ id:970000+leg*10+n,firstName:'Synthetic',lastName:'Driver' },
          pools:{ GS75:{ betDistribution:n===1?6500:3500 } }
        }))
      };
    })
  };
}

function calendar({ gallopLeg = 0, missingLeg = 0, duplicateLeg = 0, conflictingLeg = 0 } = {}) {
  const trotting = [], gallop = [];
  for(let leg=1;leg<=7;leg++){
    if(leg===missingLeg)continue;
    const race = {id:RACE(leg)};
    if(leg===conflictingLeg)race.sport='gallop';
    (leg===gallopLeg?gallop:trotting).push(race);
    if(leg===duplicateLeg)trotting.push({id:RACE(leg)});
  }
  return {
    date:DATE,tracks:[
      {id:930,countryCode:'NO',sport:'trot',races:trotting},
      ...(gallop.length?[{id:931,countryCode:'SE',sport:'gallop',races:gallop}]:[])
    ],
    games:{ GS75:[{ id:GAME,status:'bettable',races:Array.from({length:7},(_,i)=>RACE(i+1)) }] }
  };
}

async function capture(env, observed, { fixture=calendar(), details=game() } = {}) {
  return captureUpcomingOfficialGames(env, '2099-07-13T05:15:00Z', {
    includeToday:false,daysAhead:1,
    fetchImpl:async url=>{
      observed.push(url);
      if(url.endsWith('/calendar/day/'+DATE))return json(fixture);
      if(url.endsWith('/games/'+GAME))return json(details);
      throw new Error('unexpected synthetic provider request');
    }
  });
}

test('GS75 is eligible only when every calendar leg has unique verified trot sport',()=>{
  const valid=calendar();
  assert.equal(classifyCalendarGameSport(valid,valid.games.GS75[0]).status,'trot');
  assert.deepEqual(activeGameIdsFromCalendar(valid,DATE),[GAME]);
  for(const kind of [
    {gallopLeg:7},
    {missingLeg:3},
    {duplicateLeg:2},
    {conflictingLeg:4}
  ]){
    const fixture=calendar(kind);
    const check=classifyCalendarGameSport(fixture,fixture.games.GS75[0]);
    assert.notEqual(check.status,'trot',JSON.stringify(kind));
    assert.deepEqual(activeGameIdsFromCalendar(fixture,DATE),[]);
  }
});

test('V75 and V86 also reject games with a single galopp leg before requesting details',()=>{
  for(const [type,legs] of [['V75',7],['V86',8]]){
    const gameId=`${type}_${DATE}_930_1`;
    const trotting=Array.from({length:legs-1},(_,i)=>({id:RACE(i+1)}));
    const gallopRace=`${DATE}_931_${legs}`;
    const fixture={date:DATE,tracks:[
      {id:930,sport:'trot',races:trotting},
      {id:931,sport:'gallop',races:[{id:gallopRace}]}
    ],games:{[type]:[{id:gameId,races:[...trotting.map(race=>race.id),gallopRace]}]}};
    assert.equal(classifyCalendarGameSport(fixture,fixture.games[type][0]).status,'gallop');
    assert.deepEqual(activeGameIdsFromCalendar(fixture,DATE),[]);
  }
});

test('all-gallop, mixed and unknown GS75 never fetch a detailed game or persist racing entities',async()=>{
  for(const [fixture,expected] of [
    [calendar({gallopLeg:7}),'gallop'],
    [calendar({missingLeg:3}),'unverified'],
    [calendar({duplicateLeg:2}),'unverified'],
    [calendar({conflictingLeg:4}),'unverified']
  ]){
    const { env, db }=createTestEnv();
    const calls=[];
    const result=await capture(env,calls,{fixture});
    assert.equal(calls.length,1,'calendar only, no game request');
    assert.deepEqual(result.capturedGameIds,[]);
    assert.equal(result.skippedGallopRounds,expected==='gallop'?1:0);
    assert.equal(result.skippedUnverifiedSportRounds,expected==='unverified'?1:0);
    for(const table of ['game_rounds','game_legs','races','race_entries','horses','drivers','trainers','tracks']){
      assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,0,table);
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM source_records WHERE external_id LIKE 'game:GS75_%'").get().n,0);
  }
});

test('foreign GS75 trot including monté uses one calendar plus one game and completes 7 legs and 14 starts',async()=>{
  const { env,db }=createTestEnv();
  const calls=[];
  const details=game();
  details.races.forEach((race,i)=>{race.sport=i===3?'monté':'trot'});
  const result=await capture(env,calls,{details});
  assert.deepEqual(result.capturedGameIds,[GAME]);
  assert.equal(calls.length,2,'no extra sport API lookups');
  assert.equal(result.skippedGallopRounds,0);
  assert.equal(result.skippedUnverifiedSportRounds,0);
  let normalized;
  for(let i=0;i<5;i++){
    normalized=await normalizeNextPendingOfficialGame(env,{maxSteps:12});
    if(normalized.status==='completed_source')break;
  }
  assert.equal(normalized.status,'completed_source');
  assert.equal(normalized.normalized.raceCount,7);
  assert.equal(normalized.normalized.entryCount,14);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM game_legs WHERE game_round_id=?").get(GAME).n,7);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM races").get().n,7);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM race_entries").get().n,14);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM horses").get().n,14);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM betting_snapshots WHERE game_round_id=?").get(GAME).n,14);
  const rounds=await listUpcomingGames(env,{gameType:'GS75',asOfDate:DATE,asOfNow:DATE+'T08:00:00Z'});
  assert.equal(rounds.items.length,1);
  assert.equal(rounds.items[0].id,GAME);
  assert.equal(rounds.items[0].legCount,7);
  const detail=await getUpcomingGameRound(env,GAME);
  assert.equal(detail.legs.length,7);
  assert.equal(detail.legs[3].raceName,'Synthetic monté (ridden trotting)');
  assert.equal(detail.legs[3].trackName,'Synthetic Nordic Park');

  const source=db.prepare("SELECT id,fetched_at FROM source_records WHERE external_id=?").get('game:'+GAME);
  const horses=db.prepare("SELECT id FROM horses ORDER BY id LIMIT 1").get();
  const now='2099-07-14T12:00:00Z';
  db.prepare(`INSERT INTO external_horse_stat_snapshots
    (id,horse_id,game_round_id,context_type,context_label,observed_at,source_record_id)
    VALUES ('synthetic_gs75_stat',?,?,'gs75','GS75',?,?)`).run(horses.id,GAME,now,source.id);
  db.prepare(`INSERT INTO travdata_manual_systems
    (id,game_round_id,game_type,system_name,selections_json,row_count,stake_sek,created_at,updated_at)
    VALUES ('synthetic_gs75_ticket',?,'GS75','Synthetic',?,16,16,?,?)`)
    .run(GAME,JSON.stringify([[1],[1],[1],[1,2],[1,2],[1,2],[1,2]]),now,now);
  const final=game();
  final.status='results';
  final.pools.GS75.result={payouts:{
    7:{systems:3,payout:500000},
    6:{systems:80,payout:15000},
    5:{systems:700,payout:1200}
  }};
  const officialFinal=await captureGame(env,GAME,{
    fetchImpl:async()=>json(final),
    verifiedCalendarRaceIds:Array.from({length:7},(_,i)=>RACE(i+1)),
    metadata:{normalizationOwner:'post_race_settlement_final'}
  });
  const payout=await persistFinalGameResult(env,final,{
    sourceRecordId:officialFinal.sourceRecordId,capturedAt:officialFinal.fetchedAt
  });
  assert.equal(payout.gameType,'GS75');
  assert.deepEqual(payout.payouts.map(row=>row.level),[7,6,5]);
  assert.equal(db.prepare("SELECT game_type FROM game_round_final_results WHERE game_round_id=?").get(GAME).game_type,'GS75');
  assert.equal(db.prepare("SELECT game_type FROM travdata_manual_systems WHERE id='synthetic_gs75_ticket'").get().game_type,'GS75');
  const rerun=await normalizeNextPendingOfficialGame(env);
  assert.equal(rerun.status,'idle','completed snapshots are not reprocessed');
});

test('a later gallop or changed race list is rejected before any R2 game details are saved',async()=>{
  for(const variant of ['gallop','changed','unverified']){
    const {env,db}=createTestEnv();
    const calls=[];
    const details=game();
    if(variant==='gallop')details.races[3].sport='gallop';
    if(variant==='changed')details.races[3].id=DATE+'_931_4';
    if(variant==='unverified'){
      // Direct capture with no calendar proof must refuse missing nested sport.
      await assert.rejects(()=>captureGame(env,GAME,{
        fetchImpl:async()=>json(details)
      }),/sport is unverified/);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM source_records').get().n,0);
      continue;
    }
    await assert.rejects(()=>capture(env,calls,{details}),/scheduled live capture operation/);
    assert.equal(calls.length,2);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM source_records WHERE external_id LIKE 'game:GS75_%'").get().n,0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horses').get().n,0);
  }
});

test('direct gallop race capture and historical normalization validation are rejected',async()=>{
  const {env,db}=createTestEnv();
  const bad={id:RACE(1),date:DATE,number:1,track:{id:930,name:'Synthetic Gallop',sport:'gallop'},
    sport:'gallop',starts:[{id:RACE(1)+'_1',number:1,horse:{name:'Synthetic Gallop'}}]};
  await assert.rejects(()=>captureRace(env,RACE(1),{
    fetchImpl:async()=>json(bad)
  }),/trotting races/);
  assert.throws(()=>validateOfficialRacePayload(bad),/trotting races/);
  const badGame=game();
  badGame.races[0].sport='gallop';
  assert.throws(()=>validateOfficialGamePayload(badGame),/trotting races/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM source_records').get().n,0);
});

test('race-level monté is compatible with verified trot and never overrides a conflicting declaration',()=>{
  const fixture=calendar();
  fixture.tracks[0].races[1].sport='monté';
  assert.deepEqual(activeGameIdsFromCalendar(fixture,DATE),[GAME]);
  const details=game(), ids=details.races.map(r=>r.id);
  const race=details.races[1];
  race.sport=' MONTÉ '.normalize('NFD');
  race.track.sport='trot';
  assertCapturedRaceSport(race);
  assertCapturedGameSport(details,ids);
  assertNormalizationGameSport(details,JSON.stringify({sportCheck:'trot',verifiedCalendarRaceIds:ids}));
  assert.throws(()=>assertCapturedGameSport(details,ids.slice().reverse()),/differ/);
  assert.throws(()=>assertCapturedGameSport(details),/unverified/);
  for (const invalid of ['gallop','unknown','monte','monté mix','',false,{}]) {
    for (const [sport,trackSport] of [['monté',invalid],[invalid,'trot']]) {
      race.sport=sport;
      race.track.sport=trackSport;
      assert.throws(()=>assertCapturedRaceSport(race,race.id),/trotting/);
      assert.throws(()=>assertCapturedGameSport(details,ids),/trotting/);
      assert.throws(()=>assertNormalizationGameSport(details),/trotting/);
    }
    fixture.tracks[0].sport=invalid;
    assert.deepEqual(activeGameIdsFromCalendar(fixture,DATE),[]);
  }
});

test('a monté leg cannot mask a gallop leg in the same game',async()=>{
  const {env,db}=createTestEnv();
  const details=game();
  details.races[1].sport='monté';
  details.races[6].sport='gallop';
  await assert.rejects(capture(env,[],{details}),e=>e.morningDetails.failureCounts.sport_declaration_conflict===1);
  assert.equal(db.prepare("SELECT count(*) n FROM source_records WHERE external_id=?").get('game:'+GAME).n,0);
});

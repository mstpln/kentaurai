import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { getGameStatistics, getWinnerContextsForRound } from '../src/routes/game-statistics.js';

function seedRound(db){
  db.prepare("INSERT INTO tracks(id,canonical_name,country_code) VALUES('qa_track','Synthetic QA Track','SE')").run();
  db.prepare("INSERT INTO horses(id,canonical_name) VALUES('qa_horse','Synthetic QA Horse')").run();
  db.prepare("INSERT INTO game_rounds(id,game_type,round_date,status) VALUES('qa_round','V86','2099-12-10','finished')").run();
  db.prepare("INSERT INTO systems(id,game_round_id,system_type,budget_sek,row_count,spike_count,created_at) VALUES('qa_system','qa_round','main',200,100,3,'2099-12-10T09:00:00Z')").run();
  for(let leg=1;leg<=8;leg++){
    const raceId='qa_race_'+leg,entryId='qa_entry_'+leg;
    db.prepare('INSERT INTO races(id,track_id,race_date,race_number,status) VALUES (?,?,?,?,?)')
      .run(raceId,'qa_track','2099-12-10',leg,'results');
    db.prepare('INSERT INTO game_legs(game_round_id,leg_number,race_id) VALUES (?,?,?)')
      .run('qa_round',leg,raceId);
    db.prepare('INSERT INTO race_entries(id,race_id,horse_id,start_number,scratched) VALUES (?,?,?,?,0)')
      .run(entryId,raceId,'qa_horse',1);
    db.prepare("INSERT INTO race_results(race_entry_id,placing,result_status) VALUES (?,1,'official')").run(entryId);
    if(leg<=3)db.prepare('INSERT INTO system_selections(system_id,leg_number,race_entry_id,is_spike) VALUES(?,?,?,1)')
      .run('qa_system',leg,entryId);
  }
}

test('retrospective game statistics count only official winners, never provisional placement labels',async()=>{
  for(const status of ['final','reference','pending']){
    const {env,db}=createTestEnv();seedRound(db);
    const before=await getGameStatistics(env,{gameType:'V86'});
    assert.equal(before.spikes.total,3);
    assert.equal(before.spikes.winners,3);
    db.prepare('UPDATE race_results SET result_status=? WHERE race_entry_id=?').run(status,'qa_entry_2');
    const after=await getGameStatistics(env,{gameType:'V86'});
    assert.equal(after.spikes.total,0,'incomplete official results must not masquerade as settled');
    assert.equal(after.spikes.winners,0);
    const winners=await getWinnerContextsForRound(env,'qa_round');
    assert.equal(winners.has('qa_system:2'),false,'provisional winner must not be used by after-race analysis');
    assert.equal(winners.get('qa_system:1')?.raceEntryId,'qa_entry_1');
    db.prepare("UPDATE race_results SET result_status='official' WHERE race_entry_id='qa_entry_2'").run();
    const restored=await getGameStatistics(env,{gameType:'V86'});
    assert.equal(restored.spikes.total,3);
    assert.equal(restored.spikes.winners,3);
  }
});

test('provisional additional winner does not create ambiguity in official winners',async()=>{
  const {env,db}=createTestEnv();seedRound(db);
  db.prepare("INSERT INTO horses(id,canonical_name) VALUES('qa_horse_alt','Synthetic QA Provisional')").run();
  db.prepare("INSERT INTO race_entries(id,race_id,horse_id,start_number,scratched) VALUES('qa_provisional','qa_race_1','qa_horse_alt',2,0)").run();
  db.prepare("INSERT INTO race_results(race_entry_id,placing,result_status) VALUES('qa_provisional',1,'reference')").run();
  const stats=await getGameStatistics(env,{gameType:'V86'});
  assert.equal(stats.spikes.total,3);
  assert.equal(stats.spikes.winners,3);
});

test('two official winners in the same leg are ambiguous, not statistical wins or AI review evidence',async()=>{
  const {env,db}=createTestEnv();seedRound(db);
  db.prepare("INSERT INTO horses(id,canonical_name) VALUES('qa_horse_deadheat','Synthetic QA Joint Winner')").run();
  db.prepare("INSERT INTO race_entries(id,race_id,horse_id,start_number,scratched) VALUES('qa_joint','qa_race_1','qa_horse_deadheat',2,0)").run();
  db.prepare("INSERT INTO race_results(race_entry_id,placing,result_status) VALUES('qa_joint',1,'official')").run();
  const stats=await getGameStatistics(env,{gameType:'V86'});
  assert.equal(stats.spikes.total,0,'ambiguous leg makes round ineligible for performance statistics');
  const contexts=await getWinnerContextsForRound(env,'qa_round');
  assert.equal(contexts.has('qa_system:1'),false);
  assert.equal(contexts.get('qa_system:2')?.raceEntryId,'qa_entry_2');
});

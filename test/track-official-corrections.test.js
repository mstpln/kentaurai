import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { getTrackDetail } from '../src/routes/tracks.js';
import { correctOfficialTrackBase, correctOfficialTrackProfile, getOfficialTrackCorrection } from '../src/track-official-corrections.js';

test('official corrections override only the five verified Swedish facts in response models',()=>{
  const cases=[
    ['Hagmyren',{home_stretch_m:161,angled_mobile_wing:1},170,true],
    ['Umåker',{home_stretch_m:184,angled_mobile_wing:1},190,true],
    ['Örebro',{home_stretch_m:175,angled_mobile_wing:1},178,true],
    ['Romme',{home_stretch_m:205,angled_mobile_wing:1},205,false],
    ['Rättvik',{home_stretch_m:187,angled_mobile_wing:1},187,false],
    ['Tingsryd',{home_stretch_m:218,angled_mobile_wing:0},285,true]
  ];
  for(const [name,input,stretch,angled] of cases){
    const original={id:'synthetic-'+name,canonical_name:name,country_code:'SE',...input};
    const corrected=correctOfficialTrackBase(original);
    assert.equal(corrected.home_stretch_m,stretch,name+' stretch');
    assert.equal(Boolean(corrected.angled_mobile_wing),angled,name+' wing');
    assert.deepEqual(original,{id:'synthetic-'+name,canonical_name:name,country_code:'SE',...input},'original source row never mutated');
    const api=correctOfficialTrackProfile({homeStretchM:input.home_stretch_m,angledMobileWing:Boolean(input.angled_mobile_wing)},original);
    assert.equal(api.homeStretchM,stretch);
    assert.equal(api.angledMobileWing,angled);
    assert.equal(api.officialCorrection.sourceType,'official_sport');
    assert.match(api.officialCorrection.sourceUrl,/^https:\/\/www\.travsport\.se\//);
  }
  assert.equal(getOfficialTrackCorrection({canonical_name:'Romme',country_code:'NO'}),null);
  assert.equal(getOfficialTrackCorrection({canonical_name:'Synthetic Track',country_code:'SE'}),null);
  assert.equal(correctOfficialTrackBase({canonical_name:'Romme',country_code:'NO',angled_mobile_wing:1}).angled_mobile_wing,1);
});

test('API shell and profile facts consistently favor the same verified correction without changing stored history',async()=>{
  const {env,db}=createTestEnv();
  db.prepare("INSERT INTO tracks(id,canonical_name,country_code,home_stretch_m,angled_mobile_wing) VALUES ('track-h','Hagmyren','SE',161,0),('track-r','Romme','SE',205,1)").run();
  db.prepare(`INSERT INTO track_profile_fact_observations
    (id,track_id,fact_type,numeric_value,evidence_type,source_type,source_url,verified_at,status)
    VALUES ('old-profile','track-h','home_stretch_m',161,'verified','secondary','https://example.test/old','2026-09-10T12:00:00Z','active')`).run();
  for(const [id,expectedStretch,expectedAngled] of [['track-h',170,false],['track-r',205,false]]){
    const shell=await getTrackDetail(env,id,{includeCoverage:false,includeProfileFacts:false,includeHomeTrainerCount:false});
    const profile=await getTrackDetail(env,id,{includeCoverage:false,includeProfileFacts:true,includeHomeTrainerCount:false});
    for(const result of [shell,profile]){
      assert.equal(result.profile.homeStretchM,expectedStretch);
      assert.equal(result.profile.angledMobileWing,expectedAngled);
      assert.match(result.profile.officialCorrection.sourceUrl,/travsport\.se/);
    }
    assert.equal(shell.profile.homeStretchM,profile.profile.homeStretchM);
  }
  assert.equal(db.prepare("SELECT home_stretch_m FROM tracks WHERE id='track-h'").get().home_stretch_m,161,'legacy normalized row remains intact pending private reconciliation');
  assert.equal(db.prepare("SELECT numeric_value FROM track_profile_fact_observations WHERE id='old-profile'").get().numeric_value,161,'original observation preserved');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { compareHorseCardSample,createReadOnlyHorseCardEnv } from '../scripts/diagnose-horse-cards.mjs';
import { classifyHorseCardIdentity, summarizeHorseCardReports } from '../src/horse-card-verification.js';

test('production horse-card comparison exposes counts and detects mismatches without identities or money',()=>{
  const raw={money:[{horse_id:'private-synthetic',money_sek:240000}],ages:new Map([['private-synthetic',6]]),
    stats:[{horse_id:'private-synthetic',snapshot_scope:'life',starts:24,wins:6},{horse_id:'private-synthetic',snapshot_scope:'year:2099',starts:8,wins:2,seconds:1,thirds:1}]};
  const cards=[{horseId:'private-synthetic',careerEarningsSek:240000,careerWinRate:.25,age:6,yearStats:{currentYear:{starts:8,wins:2,seconds:1,thirds:1}}}];
  let report=compareHorseCardSample(cards,raw,2099);
  assert.equal(report.checks.money.matched,1);assert.equal(report.checks.winRate.matched,1);
  assert.equal(report.checks.previousYear.unknown,1);assert.equal(report.invariantFailures,0);
  assert.doesNotMatch(JSON.stringify(report),/private-synthetic|240000/);
  cards[0].careerEarningsSek=12;
  report=compareHorseCardSample(cards,raw,2099);
  assert.equal(report.checks.money.mismatched,1);
});

test('production diagnostic rejects writes and cannot access R2 directly',async()=>{
  const {env}=createReadOnlyHorseCardEnv({CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),D1_DATABASE_ID:'a'.repeat(36),CLOUDFLARE_API_TOKEN:'synthetic'},{fetchImpl:()=>{throw new Error('must not fetch')}});
  assert.throws(()=>env.DB.prepare('UPDATE horses SET career_earnings_sek=1'),/diagnostic_unavailable/);
  assert.equal(env.RAW_BUCKET,undefined,'the runner does not have or require direct R2 object access');
});


test('read-only diagnostics classify remote D1 failures without revealing SQL or responses',async()=>{
  const adapter=createReadOnlyHorseCardEnv({CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),D1_DATABASE_ID:'a'.repeat(36),CLOUDFLARE_API_TOKEN:'synthetic'},
    {fetchImpl:async()=>new Response('private error details',{status:504})});
  await assert.rejects(()=>adapter.env.DB.prepare('SELECT 1 AS money_sek').all(),/diagnostic_unavailable/);
  assert.equal(adapter.hasFailed(),true);
  assert.deepEqual(adapter.errors,{money:'http_504'});
  assert.equal(adapter.stages.money.requests,1);
  assert.doesNotMatch(JSON.stringify(adapter.errors),/private error details/);
});


test('horse-card verification capability is scoped to fresh exact-deployment GET only',async()=>{
  const {horseCardVerificationAuthorized,handleHorseCardVerification,HORSE_CARD_VERIFY_PATH}=await import('../src/horse-card-verification-capability.js');
  const now=Date.now(),token='a'.repeat(64),sha='b'.repeat(40);
  const env={KENTAURAI_DEPLOY_SHA:sha,HORSE_CARD_VERIFY_CAPABILITY:JSON.stringify({token,issued_at:now-1,expires_at:now+60000,deployment_sha:sha})};
  const request=(path=HORSE_CARD_VERIFY_PATH,method='GET',auth='Bearer '+token)=>new Request('https://synthetic.example'+path,{method,headers:{authorization:auth}});
  assert.equal(horseCardVerificationAuthorized(request(),env,now),true);
  assert.equal(horseCardVerificationAuthorized(request(HORSE_CARD_VERIFY_PATH,'POST'),env,now),false);
  assert.equal(horseCardVerificationAuthorized(request('/v1/admin/anything'),env,now),false);
  assert.equal(horseCardVerificationAuthorized(request(HORSE_CARD_VERIFY_PATH+'?other=1'),env,now),false);
  assert.equal(horseCardVerificationAuthorized(request(HORSE_CARD_VERIFY_PATH+'?product=V75&leg=7'),env,now),true);
  assert.equal(horseCardVerificationAuthorized(request(HORSE_CARD_VERIFY_PATH+'?product=V86&leg=8'),env,now),true);
  assert.equal(horseCardVerificationAuthorized(request(HORSE_CARD_VERIFY_PATH+'?product=V75&leg=8'),env,now),false);
  assert.equal(horseCardVerificationAuthorized(request(HORSE_CARD_VERIFY_PATH+'?product=V86&leg=1&round=arbitrary'),env,now),false);
  assert.equal(horseCardVerificationAuthorized(request(),{...env,KENTAURAI_DEPLOY_SHA:'c'.repeat(40)},now),false);
  assert.equal(horseCardVerificationAuthorized(request(),env,now+60001),false);
  assert.equal(horseCardVerificationAuthorized(request(HORSE_CARD_VERIFY_PATH,'GET','Bearer wrong'),env,now),false);
  assert.equal((await handleHorseCardVerification(request(HORSE_CARD_VERIFY_PATH,'GET','Bearer wrong'),env)).status,401);
});


test('annual source conflict is not accepted without an independent historical lower bound',()=>{
  const raw={money:[],ages:new Map(),stats:[{horse_id:'synthetic',snapshot_scope:'year:2098',starts:12,wins:3,seconds:2,thirds:1}]};
  const known={year:2098,starts:4,wins:4,seconds:0,thirds:0};
  const card={horseId:'synthetic',yearStats:{prevYear:{...known,partial:true}},
    annualSourceConflicts:{prevYear:{official:{year:2098,starts:12,wins:3,seconds:2,thirds:1},knownMinimum:known,reason:'podium_below_known'}}};
  assert.equal(compareHorseCardSample([card],raw,2099).checks.previousYear.mismatched,1);
  const independent=new Map([['synthetic|2098',{...known,classified:4}]]);
  const checked=compareHorseCardSample([card],raw,2099,independent);
  assert.equal(checked.checks.previousYear.sourceConflicts,1);
  assert.equal(checked.checks.previousYear.mismatched,0);
  assert.equal(checked.annualConflictReasons.podium_below_known,1);
  card.annualSourceConflicts.prevYear.official.wins=2;
  assert.equal(compareHorseCardSample([card],raw,2099,independent).checks.previousYear.mismatched,1);
});


test('extended verification detects wrong first-prize arithmetic, telemetry, form and display values independently',async()=>{
  const {compareExtendedHorseCards}=await import('../src/horse-card-extended-verification.js');
  const card={raceEntryId:'synthetic-entry',horseId:'synthetic-horse',actualStartDistanceM:2140,
    firstPrizeCoverage:{knownStarts:2,careerStarts:2,complete:true},medianFirstPrizeSek:20000,
    earningsCoverage:{knownStarts:2,careerStarts:2,complete:true},medianEarningsPerStartSek:4000,
    fastestFirst200:{value:'1.12,0'},fastestLast400:{value:'1.10,0'},
    matchingRecord:{value:'1.14,0',distanceGroup:'2140',startMethod:'auto',
      raceEntryId:'previous-1',placing:1,trackName:'Synthetic Park',year:2099},betPercent:50,
    recentStarts:[{raceEntryId:'previous-1',race_date:'2099-01-02',placing:1},{raceEntryId:'previous-2',race_date:'2099-01-01',placing:2}]};
  const prior=[{prior_entry_id:'previous-1',race_date:'2099-01-02',placing:1,first_prize_sek:10000,prize_sek:8000,track_name:'Synthetic Park',start_method:'auto',distance_m:2140,km_time:'1.14,0'},
    {prior_entry_id:'previous-2',race_date:'2099-01-01',placing:2,first_prize_sek:30000,prize_sek:0,track_name:'Synthetic Park',start_method:'auto',distance_m:2140,km_time:'1.15,0'}];
  const evidence={prior:new Map([['synthetic-entry',prior]]),telemetry:new Map([['synthetic-entry',[
    {start_method:'auto',first_200_time:'1.12,0',last_400_time:'1.10,0'},
    {start_method:'volt',first_200_time:'1.07,0',last_400_time:'1.11,0'}]]]),
    records:new Map(),market:new Map([['synthetic-entry',50]]),forms:new Map([['synthetic-entry',{usedStarts:1,score:75,
      evidence:[{raceEntryId:'previous-1',components:{result:100,difficulty:50,work:null,speed:null},performanceScore:75,recencyWeight:.35}]}]])};
  const raw={equipment:new Map([['synthetic-horse',{barefootFront:null,barefootRear:null,sulkyType:null}]])};
  let report=compareExtendedHorseCards([card],raw,{distanceM:2140,startMethod:'auto'},evidence);
  assert.equal(Object.values(report).reduce((sum,x)=>sum+x.mismatched,0),0);
  assert.equal(report.formArithmetic.matched,1);
  assert.equal(report.firstPrize.matched,1);
  assert.equal(report.earningsMedian.matched,1);
  assert.equal(report.earningsCoverage.matched,1);
  assert.equal(report.record.matched,1);
  const unplacedEvidence={...evidence,prior:new Map([['synthetic-entry',
    prior.map((row,i)=>i===0?{...row,placing:0}:row)]])};
  const zeroRecord={...card,matchingRecord:{...card.matchingRecord,placing:0}};
  const zeroReport=compareExtendedHorseCards([zeroRecord],raw,{distanceM:2140,startMethod:'auto'},unplacedEvidence);
  assert.equal(zeroReport.record.matched,1,'independent QA accepts a source-backed unplaced record');
  const unknownRecord={...card,matchingRecord:{...card.matchingRecord,placing:null}};
  const unknownReport=compareExtendedHorseCards([unknownRecord],raw,{distanceM:2140,startMethod:'auto'},unplacedEvidence);
  assert.equal(unknownReport.record.mismatched,1,'missing placement must not pass as official zero');
  assert.doesNotMatch(JSON.stringify(report),/synthetic-horse|previous-1|20000/);
  card.medianFirstPrizeSek=30000;card.medianEarningsPerStartSek=10000;
  card.matchingRecord.placing=4;card.fastestFirst200.value='0.00,0';
  evidence.forms.get('synthetic-entry').score=99;
  report=compareExtendedHorseCards([card],raw,{distanceM:2140,startMethod:'auto'},evidence);
  assert.equal(report.firstPrize.mismatched,1);
  assert.equal(report.earningsMedian.mismatched,1);
  assert.equal(report.record.mismatched,1);
  assert.equal(report.first200.mismatched,1);
  assert.equal(report.formArithmetic.mismatched,1);
});

test('Bjerke-like unmapped starters remain separate visible declarations, never linked by null',()=>{
  const cards=Array.from({length:12},(_,i)=>({
    raceEntryId:'synthetic_start_'+i,horseId:i===0?'synthetic_permanent_horse':null,
    horseName:'Declared Synthetic Horse '+i
  }));
  const identities=classifyHorseCardIdentity(cards,12);
  assert.equal(identities.linked.length,1);
  assert.equal(identities.unlinkedEntries,11);
  assert.deepEqual(identities.linked.map(x=>x.raceEntryId),['synthetic_start_0']);
  assert.equal(classifyHorseCardIdentity(cards,11),null,'missing declared start fails');
  assert.equal(classifyHorseCardIdentity([...cards,{...cards[0]}],13),null,'duplicate start ID fails');
  assert.equal(classifyHorseCardIdentity([...cards.slice(0,2),{...cards[2],horseName:''},...cards.slice(3)],12),null,'missing display label fails');
  assert.equal(classifyHorseCardIdentity([...cards.slice(0,2),{...cards[2],horseId:'synthetic_permanent_horse'},...cards.slice(3)],12),null,'duplicate real ID fails');
});

test('partial verified first-prize sample is valid but fabricated or contradictory coverage fails',()=>{
  const baseline={horseId:'synthetic',careerEarningsSek:null,medianFirstPrizeSek:75000,
    firstPrizeCoverage:{knownStarts:2,careerStarts:30,complete:false},
    medianEarningsPerStartSek:15000,
    earningsCoverage:{knownStarts:1,careerStarts:30,complete:false}};
  const raw={money:[],ages:new Map(),stats:[]};
  const evaluate=card=>compareHorseCardSample([card],raw,2099).invariantFailures;
  assert.equal(evaluate(baseline),0,'two of thirty verified prizes are valid');
  assert.equal(evaluate({...baseline,firstPrizeCoverage:{knownStarts:1,careerStarts:30,complete:false}}),0);
  assert.equal(evaluate({...baseline,firstPrizeCoverage:{knownStarts:30,careerStarts:30,complete:true}}),0);
  assert.ok(evaluate({...baseline,firstPrizeCoverage:{knownStarts:0,careerStarts:30,complete:false}})>0);
  assert.ok(evaluate({...baseline,firstPrizeCoverage:{knownStarts:31,careerStarts:30,complete:false}})>0);
  assert.ok(evaluate({...baseline,firstPrizeCoverage:{knownStarts:2,careerStarts:30,complete:true}})>0);
  assert.ok(evaluate({...baseline,medianFirstPrizeSek:Infinity})>0);
  assert.ok(evaluate({...baseline,medianEarningsPerStartSek:Infinity})>0);
  assert.ok(evaluate({...baseline,earningsCoverage:{knownStarts:0,careerStarts:30,complete:false}})>0);
  assert.ok(evaluate({...baseline,earningsCoverage:{knownStarts:31,careerStarts:30,complete:false}})>0);
});

test('unlinked-only legs remain visible without manufacturing source-statistic success',()=>{
  const emptyChecks=Object.fromEntries(['money','winRate','age','currentYear','previousYear']
    .map(key=>[key,{matched:0,mismatched:0,unknown:0,sourceConflicts:0}]));
  const identityOnly={sampleAvailable:true,cards:11,linkedEntries:0,unlinkedEntries:11,
    identityOnly:true,sourceAvailable:false,checks:emptyChecks,invariantFailures:0};
  const summary=summarizeHorseCardReports({V86:identityOnly});
  assert.equal(summary.passed,true,'the leg is valid for visibility, not statistical accuracy');
  assert.equal(summary.coverage,0,'no measured history was verified');
  assert.equal(summary.identityOnlyLegs,1);
  const invalidArithmetic={...identityOnly,invariantFailures:1};
  assert.equal(summarizeHorseCardReports({V86:invalidArithmetic}).passed,false,
    'an identity-only leg may not hide invalid arithmetic');
  const broken={...identityOnly,errorStage:'card_read'};
  assert.equal(summarizeHorseCardReports({V86:broken}).passed,false);
  const linkedWithoutSource={...identityOnly,identityOnly:false,linkedEntries:1,unlinkedEntries:10};
  assert.equal(summarizeHorseCardReports({V86:linkedWithoutSource}).passed,false);
});

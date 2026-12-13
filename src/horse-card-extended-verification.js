import { getUpcomingLegHorseForms, roundMarketCutoff } from './routes/upcoming-games.js';
import { officialSourceEventDateSql } from './import/official-horse-money.js';

const keys=['firstPrize','firstPrizeCoverage','earningsMedian','earningsCoverage','first200','last400','record','formSequence','formArithmetic','equipment','market'];
const weights=[.30,.30,.20,.20],recency=[.35,.25,.18,.13,.09];
const components=['result','difficulty','work','speed'];
function number(value){return typeof value==='number'&&Number.isFinite(value)?value:null;}
function pace(value){
  const m=typeof value==='string'?value.trim().match(/^(\d+)[.:]([0-5]\d)[,.](\d)(?:\s*min\/km)?$/i):null;
  if(!m)return null;
  const tenths=Number(m[1])*600+Number(m[2])*10+Number(m[3]);
  return Number.isSafeInteger(tenths)&&tenths>0?tenths:null;
}
function method(value){
  const s=String(value??'').trim().toLowerCase();
  return ['auto','autostart'].includes(s)?'auto':['volt','volte','voltstart'].includes(s)?'volt':s||'unknown';
}
function group(meters){
  if(meters==null||!Number.isFinite(Number(meters)))return 'unknown';
  const n=Number(meters);
  const standard=[640,1640,2140,2640,3140,3640,4140].find(x=>Math.abs(x-n)<=100);
  return standard?String(standard):n>2640?'other-long':'unknown';
}
function recordGroupMatches(raw,expected){
  return expected!=='unknown'&&(raw===expected||raw==='short'&&expected==='1640'
    ||raw==='medium'&&expected==='2140'||raw==='long'&&['2640','3140'].includes(expected));
}
function minimum(values){const known=values.filter(x=>x!=null);return known.length?Math.min(...known):null;}
// Deliberately independent of the card calculator: compare the output against
// a second median computed from final, cutoff-eligible database result rows.
function median(values){
  const known=values.filter(x=>Number.isSafeInteger(x)&&x>=0).sort((a,b)=>a-b);
  if(!known.length)return null;
  const mid=Math.floor(known.length/2);
  return known.length%2?known[mid]:known[mid-1]+(known[mid]-known[mid-1])/2;
}
function same(a,b){return (a??null)===(b??null);}
function check(counter,expected,actual){
  if(expected==null&&actual==null)counter.unknown++;
  else if(same(expected,actual))counter.matched++;
  else counter.mismatched++;
}
function groupBy(rows,key){
  const map=new Map();
  for(const row of rows||[]){const id=row[key];if(!map.has(id))map.set(id,[]);map.get(id).push(row);}
  return map;
}
function normalizedGear(value){
  return [value?.barefootFront??null,value?.barefootRear??null,value?.sulkyType??null];
}
function paceRecord(row){
  const m=number(row.time_minutes),s=number(row.time_seconds),t=number(row.time_tenths);
  if(!Number.isSafeInteger(m)||!Number.isSafeInteger(s)||!Number.isSafeInteger(t)||m<0||s<0||s>59||t<0||t>9)return null;
  const total=m*600+s*10+t;
  return Number.isSafeInteger(total)&&total>0?total:null;
}
// The diagnostic independently selects final distinct prior races and direct
// measurements. It never uses displayed derived figures as their own oracle.
export async function readExtendedHorseCardEvidence(env,round,leg,cutoff,now) {
  const priorCondition="((hr.scheduled_start_at IS NOT NULL AND julianday(hr.scheduled_start_at)<julianday(?)) OR (hr.scheduled_start_at IS NULL AND hr.race_date<?))";
  const marketCutoff=roundMarketCutoff(round,leg);
  const [{results:prior},{results:telemetry},{results:records},{results:market}]=await Promise.all([
    env.DB.prepare(`
      WITH candidates AS (
        SELECT cur.id current_entry_id,hre.id prior_entry_id,hr.id prior_race_id,hr.race_date,hr.race_number,
          hr.scheduled_start_at,hr.start_method,hr.distance_m,hre.actual_start_distance_m,hre.handicap_m,
          hr.first_prize_sek,rr.prize_sek,ht.canonical_name track_name,rr.placing,rr.placing_text,rr.gallop,rr.disqualified,rr.km_time,
          ROW_NUMBER() OVER (PARTITION BY cur.id,hr.id ORDER BY hre.id DESC) AS duplicate_rank
        FROM race_entries cur INDEXED BY idx_entries_race
        CROSS JOIN race_entries hre INDEXED BY idx_entries_horse_race ON hre.horse_id=cur.horse_id AND hre.id<>cur.id AND COALESCE(hre.scratched,0)=0
        CROSS JOIN races hr ON hr.id=hre.race_id
        CROSS JOIN race_results rr ON rr.race_entry_id=hre.id
        LEFT JOIN tracks ht ON ht.id=hr.track_id
        LEFT JOIN source_records sr ON sr.id=rr.source_record_id
        WHERE cur.race_id=? AND rr.result_status IN ('official','final') AND `+priorCondition+`
          AND (rr.source_record_id IS NULL OR julianday(sr.fetched_at)<=julianday(?))
      )
      SELECT * FROM candidates WHERE duplicate_rank=1
      ORDER BY current_entry_id,race_date DESC,julianday(scheduled_start_at) DESC,race_number DESC,prior_entry_id DESC
    `).bind(leg.raceId,cutoff,round.roundDate,cutoff).all(),
    env.DB.prepare(`
      WITH ranked AS (
        SELECT cur.id current_entry_id,hre.id prior_entry_id,hr.start_method,xd.first_200_time,xd.last_400_time,
          ROW_NUMBER() OVER(PARTITION BY cur.id,hre.id ORDER BY julianday(sr.fetched_at) DESC,xd.id DESC) AS rn
        FROM race_entries cur INDEXED BY idx_entries_race
        CROSS JOIN race_entries hre INDEXED BY idx_entries_horse_race ON hre.horse_id=cur.horse_id AND hre.id<>cur.id AND COALESCE(hre.scratched,0)=0
        CROSS JOIN races hr ON hr.id=hre.race_id
        CROSS JOIN xlabs_data xd INDEXED BY idx_xlabs_entry ON xd.race_entry_id=hre.id
        CROSS JOIN source_records sr ON sr.id=xd.source_record_id
        WHERE cur.race_id=? AND xd.quality_status='xlabs-telemetry-v1' AND sr.source_type='xlabs_race_json'
          AND `+priorCondition+` AND julianday(sr.fetched_at)<=julianday(?)
      )
      SELECT * FROM ranked WHERE rn=1
    `).bind(leg.raceId,cutoff,round.roundDate,cutoff).all(),
    env.DB.prepare(`
      WITH horses_here AS MATERIALIZED(SELECT DISTINCT horse_id FROM race_entries INDEXED BY idx_entries_race WHERE race_id=?),
      candidates AS MATERIALIZED(
        SELECT hrs.* FROM horses_here h
        CROSS JOIN horse_record_snapshots hrs INDEXED BY idx_horse_record_snapshots_asof ON hrs.horse_id=h.horse_id
        WHERE hrs.record_scope IN ('life','current') AND hrs.quality_status='verified_official_snapshot'
      )
      SELECT DISTINCT hrs.horse_id,hrs.start_method,hrs.distance_group,hrs.time_minutes,hrs.time_seconds,hrs.time_tenths
      FROM candidates hrs
      WHERE EXISTS(
        SELECT 1 FROM source_records sr
        JOIN official_snapshot_source_sync os ON os.source_record_id=sr.id AND os.status='complete'
        WHERE sr.id=hrs.source_record_id AND sr.source_type='official_provider' AND sr.quality_status='normalized_verified_subset'
          AND julianday(hrs.observed_at)<=julianday(?) AND julianday(sr.fetched_at)<=julianday(?)
          AND COALESCE(`+officialSourceEventDateSql('sr')+`,date(hrs.observed_at))<=date(?)
      ) OR EXISTS(
        SELECT 1 FROM official_snapshot_observations oo INDEXED BY idx_official_snapshot_observations_snapshot_lookup
        CROSS JOIN source_records sr ON sr.id=oo.source_record_id
        CROSS JOIN official_snapshot_source_sync os ON os.source_record_id=sr.id AND os.status='complete'
        WHERE oo.snapshot_family='horse_record' AND oo.snapshot_id=hrs.id AND oo.entity_key=hrs.horse_id
          AND oo.scope_key=hrs.record_scope||':'||hrs.record_ordinal
          AND sr.source_type='official_provider' AND sr.quality_status='normalized_verified_subset'
          AND julianday(hrs.observed_at)<=julianday(oo.observed_at)
          AND julianday(oo.observed_at)<=julianday(?) AND julianday(sr.fetched_at)<=julianday(?)
          AND COALESCE(`+officialSourceEventDateSql('sr')+`,date(oo.observed_at))<=date(?)
      )
    `).bind(leg.raceId,cutoff,cutoff,round.roundDate,cutoff,cutoff,round.roundDate).all(),
    env.DB.prepare(`
      WITH candidates AS (
        SELECT bs.race_entry_id,bs.bet_percent,ROW_NUMBER() OVER(
          PARTITION BY bs.race_entry_id ORDER BY julianday(bs.captured_at) DESC,bs.id DESC) rn
        FROM race_entries cur INDEXED BY idx_entries_race
        CROSS JOIN betting_snapshots bs INDEXED BY idx_betting_snapshots_entry_time ON bs.race_entry_id=cur.id
        CROSS JOIN source_records sr ON sr.id=bs.source_record_id
        WHERE cur.race_id=? AND bs.game_round_id=? AND bs.leg_number=? AND bs.bet_percent BETWEEN 0 AND 100
          AND sr.source_type='official_provider' AND sr.quality_status='normalized_verified_subset'
          AND julianday(bs.captured_at)<=julianday(?) AND julianday(sr.fetched_at)<=julianday(?)
      )
      SELECT race_entry_id,bet_percent FROM candidates WHERE rn=1
    `).bind(leg.raceId,round.id,leg.legNumber,marketCutoff,marketCutoff).all()
  ]);
  const forms=await getUpcomingLegHorseForms(env,round.id,leg.legNumber,{asOfInstant:now.toISOString(),includeEvidence:true});
  if(!forms||!Array.isArray(forms.forms))throw Error('horse_card_form_unavailable');
  return {prior:groupBy(prior,'current_entry_id'),telemetry:groupBy(telemetry,'current_entry_id'),
    records:groupBy(records,'horse_id'),market:new Map((market||[]).map(x=>[x.race_entry_id,x.bet_percent])),
    forms:new Map(forms.forms.map(x=>[x.raceEntryId,x]))};
}
export function compareExtendedHorseCards(cards,raw,leg,evidence){
  const checks=Object.fromEntries(keys.map(key=>[key,{matched:0,mismatched:0,unknown:0,sourceConflicts:0}]));
  const rawRecords=groupBy(raw?.records,'horse_id');
  for(const card of cards){
    const id=card.raceEntryId,prior=evidence.prior.get(id)||[],telemetry=evidence.telemetry.get(id)||[];
    const validPrizes=prior.map(x=>number(x.first_prize_sek))
      .filter(x=>Number.isSafeInteger(x)&&x>=0);
    const validEarned=prior.map(x=>number(x.prize_sek))
      .filter(x=>Number.isSafeInteger(x)&&x>=0);
    // A verified partial sample is valid for both medians; completeness is
    // metadata only and never a minimum sample requirement.
    const life=card.firstPrizeCoverage?.careerStarts;
    const officialLife=(raw?.stats||[]).find(x=>x.horse_id===card.horseId&&x.snapshot_scope==='life');
    const podium=[1,2,3].map(place=>prior.filter(x=>x.placing===place).length);
    const classified=prior.filter(x=>Number.isSafeInteger(x.placing)&&x.placing>=0||x.disqualified===1).length;
    const counts=['wins','seconds','thirds'].map(key=>officialLife?.[key]??null);
    const eligibleOfficialLife=Number.isSafeInteger(officialLife?.starts)&&officialLife.starts>0&&officialLife.starts>=prior.length
      &&counts.every((value,i)=>value==null||Number.isSafeInteger(value)&&value>=podium[i]&&value<=officialLife.starts)
      &&classified-podium.reduce((sum,n)=>sum+n,0)+counts.reduce((sum,value,i)=>sum+(value??podium[i]),0)<=officialLife.starts;
    const complete=Number.isSafeInteger(life)&&life>0&&life===prior.length;
    check(checks.firstPrizeCoverage,true,card.firstPrizeCoverage?.knownStarts===validPrizes.length
      &&card.firstPrizeCoverage?.complete===(complete&&life===validPrizes.length)
      &&(!eligibleOfficialLife||life===officialLife.starts));
    check(checks.firstPrize,median(validPrizes),card.medianFirstPrizeSek);
    const earningsLife=card.earningsCoverage?.careerStarts;
    check(checks.earningsCoverage,true,card.earningsCoverage?.knownStarts===validEarned.length
      &&card.earningsCoverage?.complete===(Number.isSafeInteger(earningsLife)&&earningsLife>0
        &&earningsLife===prior.length&&earningsLife===validEarned.length)
      &&earningsLife===life);
    check(checks.earningsMedian,median(validEarned),card.medianEarningsPerStartSek);
    const startMethod=method(leg.startMethod);
    const first200=minimum(telemetry.filter(x=>startMethod!=='unknown'&&method(x.start_method)===startMethod).map(x=>pace(x.first_200_time)));
    const last400=minimum(telemetry.map(x=>pace(x.last_400_time)));
    for(const [key,expected,value] of [['first200',first200,card.fastestFirst200?.value],['last400',last400,card.fastestLast400?.value]]){
      const actual=pace(value);
      if(value!=null&&actual==null)checks[key].mismatched++;
      else check(checks[key],expected,actual);
    }
    const distanceGroup=group(card.actualStartDistanceM??(leg.distanceM==null?null:leg.distanceM+(card.handicapM||0)));
    const qualifyingResults=prior.filter(x=>x.disqualified!==1&&startMethod!=='unknown'&&method(x.start_method)===startMethod&&distanceGroup!=='unknown'
      &&group(x.actual_start_distance_m??(x.distance_m==null?null:x.distance_m+(x.handicap_m||0)))===distanceGroup);
    const fromResults=qualifyingResults.map(x=>pace(x.km_time));
    const fromRecords=[...(evidence.records.get(card.horseId)||[]),...(rawRecords.get(card.horseId)||[])]
      .filter(x=>startMethod!=='unknown'&&method(x.start_method)===startMethod&&recordGroupMatches(String(x.distance_group??'').toLowerCase(),distanceGroup)).map(paceRecord);
    const expectedRecord=minimum([...fromResults,...fromRecords]),recordValue=card.matchingRecord?.value,actualRecord=pace(recordValue);
    // Attribution is allowed only when the selected record pace is found in
    // an eligible final result; a faster snapshot record has unknown origin.
    const origin=expectedRecord==null?null:qualifyingResults.find(x=>pace(x.km_time)===expectedRecord);
    const originPlace=Number.isSafeInteger(origin?.placing)&&origin.placing>=0?origin.placing:null;
    const originTrack=typeof origin?.track_name==='string'&&origin.track_name.trim()?origin.track_name.trim():null;
    const originYear=typeof origin?.race_date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(origin.race_date)
      ?Number(origin.race_date.slice(0,4)):null;
    if(card.matchingRecord?.distanceGroup!==distanceGroup||card.matchingRecord?.startMethod!==startMethod
      ||recordValue!=null&&actualRecord==null
      ||(card.matchingRecord?.raceEntryId??null)!==(origin?.prior_entry_id??null)
      ||(card.matchingRecord?.placing??null)!==originPlace
      ||(card.matchingRecord?.trackName??null)!==originTrack
      ||(card.matchingRecord?.year??null)!==originYear)checks.record.mismatched++;
    else check(checks.record,expectedRecord,actualRecord);
    const expected=prior.slice(0,5),actual=card.recentStarts||[];
    check(checks.formSequence,true,actual.length===expected.length&&expected.every((x,i)=>
      actual[i]?.raceEntryId===x.prior_entry_id&&actual[i]?.race_date===x.race_date&&same(actual[i]?.placing,x.placing)
      &&same(actual[i]?.placing_text,x.placing_text)&&same(actual[i]?.gallop,x.gallop)&&same(actual[i]?.disqualified,x.disqualified)));
    const form=evidence.forms.get(id);
    let valid=!!form,numerator=0,denominator=0,previous=-1;
    for(const start of form?.evidence||[]){
      const position=actual.findIndex(x=>x.raceEntryId===start.raceEntryId);
      if(position<=previous||position<0||position>=5||start.recencyWeight!==recency[position]){valid=false;continue;}
      previous=position;
      let total=0,weight=0;
      for(let i=0;i<components.length;i++){
        const rawValue=start.components?.[components[i]];
        if(rawValue==null)continue;
        if(number(rawValue)==null||rawValue<0||rawValue>100){valid=false;continue;}
        total+=rawValue*weights[i];weight+=weights[i];
      }
      if(weight===0||Math.abs(total/weight-start.performanceScore)>1e-8){valid=false;continue;}
      numerator+=total/weight*recency[position];denominator+=recency[position];
    }
    const score=denominator>0?Math.round(Math.max(1,Math.min(100,numerator/denominator))):null;
    valid=valid&&form.usedStarts===(form.evidence||[]).length&&same(form.score,score);
    if(!valid)checks.formArithmetic.mismatched++;
    else if(score==null)checks.formArithmetic.unknown++;
    else checks.formArithmetic.matched++;
    if(raw?.equipment?.has(card.horseId)){
      const expectedGear=normalizedGear(raw.equipment.get(card.horseId)),actualGear=normalizedGear(card.equipment);
      if(expectedGear.every(x=>x==null)&&actualGear.every(x=>x==null))checks.equipment.unknown++;
      else check(checks.equipment,true,expectedGear.every((x,i)=>same(x,actualGear[i])));
    }else checks.equipment.unknown++;
    check(checks.market,evidence.market.get(id)??null,card.betPercent);
  }
  return checks;
}

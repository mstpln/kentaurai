import { collectPreMarketAnalysisDataV3, assertAnalysisPackMarketBlind } from './analysis-pack-v3.js';
import { loadMarketDeadlineV3, loadVerifiedMarketRowsV3 } from './analysis-market-pack-v3.js';
import { getCalendarYearHorseFormsBatch, getCalendarYearPersonFormsBatch } from './entity-detail-calendar-statistics.js';
import { isActiveGameType, isSupportedGameDate } from './game-types.js';
import { firstLegStartSql } from './analysis-round-time.js';
import { swedenDateKey } from './statistics/core.js';
import { getOfficialPersonAnnualSnapshotsAsOf } from './import/official-snapshots.js';

export const ROUND_EXPORT_PATH = '/app/api/round-export';
export const ROUND_EXPORT_LIMITS = Object.freeze({
  advisoryRows:250_000, rowsRead:4_000_000, statements:900, durationMs:180_000, bytes:20*1024*1024
});

class ExportError extends Error {
  constructor(code,status) { super(code); this.code=code; this.status=status; }
}

// The only capability exposed to the collectors is read-only SQL. Serialize
// even Promise.all calls so a failed budget check also cancels queued reads.
// D1 bills scanned rows, not just returned rows; each completed statement
// reports its actual scan count. A single query may cross the ceiling.
const OVERLOAD_BACKOFF_MS=Object.freeze([1000,2500,5000,8000,12000,16000]);
// D1 documents this as a queue-full rejection, before a query can run. Do
// not retry timeout, generic HTTP 429, CPU, billing, or unknown errors: those
// may have consumed unmetered work. Completed statements are never retried.
function isD1QueueOverload(error){
  return !(error instanceof ExportError)&&/\b(?:database|d1)\b[^\n]*\boverloaded\b/i.test(String(error?.message||''));
}
export function boundedExportReader(db, limits=ROUND_EXPORT_LIMITS, now=Date.now, delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))) {
  const started=now();
  const metrics={rowsRead:0,rowsWritten:0,statements:0,d1DurationMs:0,overloadRetries:0};
  let tail=Promise.resolve(), stopped=false;
  const budgetReason=()=>metrics.rowsRead>=limits.rowsRead?'read_budget':metrics.statements>=limits.statements?'statement_budget':now()-started>=limits.durationMs?'time_budget':null;
  function stop(code='export_cost_limit') {
    stopped=true;
    throw new ExportError(code,429);
  }
  function check() {
    if(stopped||metrics.rowsRead>=limits.rowsRead||metrics.statements>=limits.statements||now()-started>=limits.durationMs) stop();
  }
  function execute(sql,bindings,first,column) {
    const job=tail.then(async()=>{
      for(;;){
        check();
        metrics.statements++;
        try {
          const statement=db.prepare(first?'SELECT * FROM ('+sql+') AS export_first LIMIT 1':sql);
          const result=await (bindings.length?statement.bind(...bindings):statement).all();
          const meta=result?.meta;
          if(!meta||!Number.isSafeInteger(meta.rows_read)||meta.rows_read<0||!Number.isSafeInteger(meta.rows_written)||meta.rows_written<0) stop('export_usage_unavailable');
          metrics.rowsRead+=meta.rows_read;
          metrics.rowsWritten+=meta.rows_written;
          metrics.d1DurationMs+=Number.isFinite(meta.duration)?meta.duration:0;
          if(metrics.rowsWritten!==0) stop('export_read_only_violation');
          if(metrics.rowsRead>limits.rowsRead||now()-started>=limits.durationMs) stop();
          if(!first)return result;
          const row=result.results?.[0]??null;
          if(row===null||column===undefined)return row;
          if(!Object.hasOwn(row,column))throw new Error('D1 column not found');
          return row[column];
        } catch(error) {
          const wait=OVERLOAD_BACKOFF_MS[metrics.overloadRetries];
          if(!stopped&&isD1QueueOverload(error)&&wait!==undefined&&metrics.statements<limits.statements&&metrics.rowsRead<limits.rowsRead&&now()-started+wait+1500<limits.durationMs){
            metrics.overloadRetries++;
            await delay(wait);
            continue;
          }
          stopped=true;
          throw error;
        }
      }
    });
    tail=job.catch(()=>{});
    return job;
  }
  function prepare(sql) {
    // All SQL is authored in the existing application; user input is bound.
    // No run/batch/raw/exec, writable CTEs or multiple statements allowed.
    const normalized=String(sql).trim().replace(/;\s*$/,'');
    const withoutLiterals=normalized.replace(/'(?:''|[^'])*'/g,"''");
    if(!/^(SELECT|WITH)\b/i.test(normalized)||/;|\b(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX)\b/i.test(withoutLiterals)) {
      stopped=true;
      throw new ExportError('export_read_only_violation',503);
    }
    function bound(bindings) {
      return Object.freeze({bind:(...values)=>bound(values),all:()=>execute(normalized,bindings,false),first:(column)=>execute(normalized,bindings,true,column)});
    }
    return bound([]);
  }
  return {env:{DB:Object.freeze({prepare})},metrics,finish:async()=>{await tail;},stop:()=>{stopped=true;},canRead:()=>!stopped&&metrics.rowsRead<limits.rowsRead&&metrics.statements<limits.statements&&now()-started<limits.durationMs,elapsed:()=>now()-started,budgetReason};
}

const PLAYER_PROFILE = Object.freeze({
  language:'sv',
  principles:[
    'Börja med sportslig bedömning utan att låta streck eller odds styra rankingen. Väg sedan den egna vinstchansen mot marknaden. En välgrundad favorit får vara stark; tvinga inte fram skrällar eller jämna ut skillnader.',
    'Kapacitet, klass, motståndets kvalitet, form och prestationer i rätt sammanhang väger tungt. Bedöm både topprestationer och återkommande nivå, inte bara resultatraden. Hög startpoäng är en positiv statistisk signal om hårdhet/kapacitet, inte ett direkt fartmått.',
    'Spårtrappa: hög intjäning och härdning är viktiga fördelar. Loppen körs ofta annorlunda än vanliga autolopp; spår 6–8 kan ha relativt bättre utfall än i andra autolopp. Kontrollera alltid proposition, jämförbar population, faktisk bana och urval; behandla inte detta som en universell spårbonus.',
    'Voltstart: faktisk volt och spår, springspår, tillägg, startförmåga och galopprisk är viktiga. Skilj startnummer från faktiskt spår och jämför inom relevant startmetod, distans, bantyp och proposition.',
    'Ston kan ha svårare mot valacker och hingstar; unga hästar (2–4 år) kan ha svårare mot äldre. Åldersskillnaden är ofta mindre påtaglig i slutet av kalenderåret. Pröva mot individuell mognad, klass, köns-/åldersvillkor och jämförbara prestationer; ingen fast schablon eller automatisk nedgradering.',
    'Värdera loppbild: spetschans, position, tempo, överpace, ryggar, dödens och beroende av ett specifikt scenario. Använd uppmätt X-Labs-fart, avslutning, positionsförändring och extra distans där täckning finns. Skilj faktisk prestation från hypotetisk loppbild.',
    'Väg kuskens och tränarens aktuella form, relevant kontext, kombinationen med hästen, utrustning, vila, galoppmönster och banans geometri/utfall. Kontextnära statistik med tillräckligt urval väger mer än breda genomsnitt; dubbelräkna inte korrelerade mått.',
    'Saknade värden betyder okänt, inte noll eller negativt. Ange osäkerhet, stickprov och täckning. Använd inte råa procentsatser från små urval som säkra sannolikheter och hitta inte på uppgifter.'
  ]
});


const EVIDENCE_FIELDS=Object.freeze(['evidence_source','evidence_level','sample_size','relevant_sample_size','coverage','confidence','as_of','feature_version']);
// Keep the actual metric value readable beside an indexed metadata tuple.
// Repeated identical sample/coverage/provenance metadata is stored once,
// losslessly, without copying a second full round-sized object in memory.
function evidenceEncoding() {
  const catalog=[],refs=new Map(),sourceCatalog=[],sourceIndices=new Map();
  function replacer(_key,value) {
    if(_key==='source_refs'&&Array.isArray(value)&&value.length&&value.every(ref=>ref&&typeof ref==='object'&&typeof ref.source_record_id==='string')){
      return {catalog_indices:value.map(ref=>{
        const signature=JSON.stringify(ref);
        if(!sourceIndices.has(signature)){sourceIndices.set(signature,sourceCatalog.length);sourceCatalog.push(ref);}
        return sourceIndices.get(signature);
      })};
    }
    if(!value||typeof value!=='object'||Array.isArray(value))return value;
    if(value.contract_version==='kentaurai-evidence-v1'&&Object.hasOwn(value,'value')&&EVIDENCE_FIELDS.every(key=>Object.hasOwn(value,key))) {
      const tuple=EVIDENCE_FIELDS.map(key=>value[key]);
      const signature=JSON.stringify(tuple);
      if(!refs.has(signature)){refs.set(signature,catalog.length);catalog.push(tuple);}
      const extras=Object.fromEntries(Object.entries(value).filter(([key])=>key!=='contract_version'&&key!=='value'&&!EVIDENCE_FIELDS.includes(key)));
      return {value:value.value,evidence_ref:refs.get(signature),...extras};
    }
    return value;
  }
  return {catalog,sourceCatalog,replacer};
}

async function startPointsForHorses(env,ids,asOf) {
  const values=new Map();
  for(let i=0;i<ids.length;i+=48) {
    const group=ids.slice(i,i+48);
    const {results}=await env.DB.prepare(`
      WITH ranked AS (
        SELECT p.horse_id,p.points,p.observed_at,p.race_entry_id,p.source_record_id,
          ROW_NUMBER() OVER(PARTITION BY p.horse_id ORDER BY julianday(p.observed_at) DESC,p.id DESC) rn
        FROM horse_start_points p INDEXED BY idx_horse_start_points_horse_observed CROSS JOIN source_records sr ON sr.id=p.source_record_id
        WHERE p.horse_id IN (${group.map(()=>'?').join(',')})
          AND sr.source_type='official_provider' AND sr.quality_status='normalized_verified_subset'
          AND julianday(p.observed_at)<=julianday(?) AND julianday(sr.fetched_at)<=julianday(?)
      ) SELECT horse_id,points,observed_at,race_entry_id,source_record_id FROM ranked WHERE rn=1
    `).bind(...group,asOf,asOf).all();
    for(const {horse_id,...row} of results)values.set(horse_id,row);
  }
  return values;
}

async function officialRaceConditions(env,roundId,asOf) {
  const {results}=await env.DB.prepare(`
    SELECT c.race_id,c.track_status,c.temperature_c,c.wind_mps,c.wind_direction,c.precipitation_mm,
      sr.fetched_at AS observed_at,c.source_record_id
    FROM game_legs gl CROSS JOIN race_conditions c ON c.race_id=gl.race_id
    CROSS JOIN source_records sr ON sr.id=c.source_record_id
    WHERE gl.game_round_id=? AND sr.source_type='official_provider'
      AND sr.quality_status='normalized_verified_subset' AND julianday(sr.fetched_at)<=julianday(?)
  `).bind(roundId,asOf).all();
  return new Map(results.map(({race_id,...row})=>[race_id,row]));
}

function marketSeries(rows, odds=false) {
  const groups=new Map();
  for(const row of rows) {
    const key=JSON.stringify([row.race_entry_id,odds?row.market_type:'streck']);
    if(!groups.has(key))groups.set(key,{race_entry_id:row.race_entry_id,leg_number:row.leg_number,
      ...(odds?{market_type:row.market_type}:{}),snapshots:[]});
    groups.get(key).snapshots.push(odds?{captured_at:row.captured_at,odds:row.odds}:{captured_at:row.captured_at,market_ownership_percent:row.market_ownership_percent,market_rank:row.market_rank});
  }
  return [...groups.values()].map(group=>{
    group.snapshots.sort((a,b)=>Date.parse(a.captured_at)-Date.parse(b.captured_at));
    return {...group,opening:group.snapshots[0],latest:group.snapshots.at(-1),snapshot_count:group.snapshots.length};
  });
}

const EXPORT_STAGES=new Set(['official_driver_stats','official_trainer_stats','round_identity','current_facts','relevant_history','performance_features','equipment_response','person_context','race_priors','xlabs_profiles','trajectory_trip','track_analysis','deadline','horse_form','driver_form','trainer_form','start_points','conditions','sport_validation','market','serialization','collection']);
function exportStage(error,fallback='collection'){
 const stage=error?.step1Stage||error?.exportStage||fallback;
 return EXPORT_STAGES.has(stage)?stage:'collection';
}
function exportFailureReason(error){
 const message=String(error?.message||'').toLowerCase();
 if(message.includes('without an as-of official observation'))return 'missing_observation';
 if(message.includes('no verified')&&message.includes('cutoff'))return 'missing_cutoff';
 if(message.includes('too many sql variables')||message.includes('too many terms')||message.includes('too many bound'))return 'query_limit';
 if(message.includes('cpu')||message.includes('timeout')||message.includes('timed out'))return 'query_timeout';
 if(message.includes('too many api requests')||message.includes('subrequest'))return 'invocation_query_limit';
 if(message.includes('overloaded'))return 'database_overloaded';
 if(message.includes('daily')&&(message.includes('quota')||message.includes('limit')))return 'daily_query_quota';
 if(message.includes('too many requests')||message.includes('rate limit')||/\b429\b/.test(message))return 'database_rate_limit';
 if(message.includes('quota'))return 'query_quota';
 if(message.includes('no such index')||message.includes('no such column')||message.includes('no such table'))return 'schema';
 return 'unavailable';
}

export async function buildRoundDataExport(env,roundId,{asOf=new Date().toISOString(),limits=ROUND_EXPORT_LIMITS}={}) {
  const reader=boundedExportReader(env.DB,limits);
  let ok=false,failureCode=null,stage='round_identity',failureStage=null,failureReason=null,exportStatus=null,unavailableSections=[];
  try {
    const ro=reader.env;
    const round=await ro.DB.prepare(`SELECT gr.id,gr.game_type,gr.round_date,gr.status,gr.bet_stop_at,gr.scheduled_start_at,${firstLegStartSql()} AS first_leg_start FROM game_rounds gr WHERE gr.id=? LIMIT 1`).bind(roundId).first();
    if(!round||!isActiveGameType(round.game_type)||!isSupportedGameDate(round.game_type,round.round_date))throw new ExportError('export_round_not_found',404);
    stage='deadline';
    const deadline=await loadMarketDeadlineV3(ro,roundId,asOf);
    if([deadline.deadline_at,round.bet_stop_at,round.scheduled_start_at,round.first_leg_start].some(value=>value&&Date.parse(asOf)>=Date.parse(value)))throw new ExportError('export_round_closed',409);
    const sections={};
    // A verified, explicitly limited data file is preferable to throwing away
    // the already-collected round. All reads still share the same strict meter.
    // Missing usage metadata and the read-only invariant remain fail-closed.
    async function runExportStage(name,operation,fallback,{advanced=false}={}){
      stage=name;
      const state=sections[name]??={status:'unavailable',completed:0,requested:0,reason:null};
      state.requested++;
      function unavailable(reason){state.reason??=reason;state.status=state.completed?'partial':'unavailable';return fallback;}
      if(!reader.canRead())return unavailable(reader.budgetReason()||'cost_or_time_guard');
      if(reader.elapsed()>=Math.max(0,limits.durationMs-1500))return unavailable('time_budget');
      if(advanced&&reader.metrics.rowsRead>=Math.floor(limits.rowsRead*.85))return unavailable('advanced_read_headroom');
      try{const value=await operation();state.completed++;state.status=state.completed===state.requested?'complete':'partial';return value;}
      catch(error){
        if(error instanceof ExportError&&error.code!=='export_cost_limit')throw error;
        return unavailable(error instanceof ExportError?(reader.budgetReason()||'cost_or_time_guard'):exportFailureReason(error));
      }
    }
    let market={betting:[],odds:[]},startPoints=new Map(),conditions=new Map(),forms=new Map(),driverForms=new Map(),trainerForms=new Map();
    const providerCache={asOf:null,driver:new Map(),trainer:new Map()};
    let personFormStartDate=null;
    stage='collection';
    const collected=await collectPreMarketAnalysisDataV3(ro,roundId,{asOf,standaloneRoundExport:true,runExportStage,personProviderCache:providerCache,
      afterCurrentFacts:async context=>{
        sections.current_facts={status:'complete',completed:1,requested:1,reason:null};
        market=await runExportStage('market',()=>loadVerifiedMarketRowsV3(ro,roundId,deadline.cutoff),market);
        startPoints=await runExportStage('start_points',()=>startPointsForHorses(ro,context.horseIds,context.asOf),startPoints);
        conditions=await runExportStage('conditions',()=>officialRaceConditions(ro,roundId,context.asOf),conditions);
        providerCache.asOf=new Date(context.asOf).toISOString();
        providerCache.driver=await runExportStage('official_driver_stats',()=>getOfficialPersonAnnualSnapshotsAsOf(ro,'driver',context.driverIds,context.asOf),providerCache.driver);
        providerCache.trainer=await runExportStage('official_trainer_stats',()=>getOfficialPersonAnnualSnapshotsAsOf(ro,'trainer',context.trainerIds,context.asOf),providerCache.trainer);
      },
      afterHistoryAndTrack:async context=>{
        const date=swedenDateKey(new Date(context.asOf));
        const formOptions={asOfDate:date,asOfInstant:context.asOf,year:Number(date.slice(0,4)),raceScope:'all',startMethod:'all',distanceGroup:'all',formAcrossYears:true,formTargetDate:round.round_date,exportFieldCache:{cutoff:new Date(context.asOf).toISOString(),fields:new Map()}};
        personFormStartDate=new Date(Date.parse(context.asOf)-365*86400000).toISOString().slice(0,10);
        const personFormOptions={...formOptions,minRaceDate:personFormStartDate};
        // Score one complete leg at a time; already-scored horses survive a
        // later budget stop. Each horse's Form formula is unchanged.
        for(const raceId of [...new Set(context.rows.map(row=>row.race_id))]){
          const ids=[...new Set(context.rows.filter(row=>row.race_id===raceId).map(row=>row.horse_id).filter(id=>id&&!forms.has(id)))];
          if(ids.length){const batch=await runExportStage('horse_form',()=>getCalendarYearHorseFormsBatch(ro,ids,formOptions),new Map());for(const [id,value] of batch)forms.set(id,value);}
        }
        for(const [role,idKey,dest] of [['drivers','driver_id',driverForms],['trainers','trainer_id',trainerForms]]){
          const ids=[...new Set(context.rows.map(row=>row[idKey]).filter(Boolean))];
          for(let offset=0;offset<ids.length;offset+=16){const batch=await runExportStage(role==='drivers'?'driver_form':'trainer_form',()=>getCalendarYearPersonFormsBatch(ro,role,ids.slice(offset,offset+16),personFormOptions),new Map());for(const [id,value] of batch)dest.set(id,value);}
        }
      }
    });
    if(!personFormStartDate)personFormStartDate=new Date(Date.parse(collected.asOf)-365*86400000).toISOString().slice(0,10);
    const incomplete=Object.entries(sections).filter(([,state])=>state.status!=='complete').map(([name])=>name);
    const collectionStatus=incomplete.length?'limited':'complete';
    const firstIncomplete=incomplete[0]??null;
    const firstReason=firstIncomplete?sections[firstIncomplete].reason:null;
    exportStatus=collectionStatus;unavailableSections=incomplete;
    // Coverage counts cannot imply there was no source evidence when a query
    // was not completed. The per-section manifest distinguishes these cases.
    for(const [section,key] of [['relevant_history','relevant_history'],['equipment_response','current_equipment'],['xlabs_profiles','xlabs_measured_history'],['trajectory_trip','trajectory_reconstruction_selected_history'],['trajectory_trip','trip_scenario_selected_history']])if(sections[section]?.status!=='complete')collected.sourceFamilyCoverage[key]=null;
    // Deduplicate repeated track/method/distance context without dropping any
    // evidence. Entry IDs are the common key across sports and market.
    const trackContexts={}, trackKeys=new Map();
    const seen=new Set();
    const legs=collected.legs.map(leg=>{
      let trackContextId=null;
      if(leg.track_analysis) {
        const key=JSON.stringify(leg.track_analysis);
        if(!trackKeys.has(key)){trackKeys.set(key,'track_context_'+(trackKeys.size+1));trackContexts[trackKeys.get(key)]=leg.track_analysis;}
        trackContextId=trackKeys.get(key);
      }
      const {track_analysis,...other}=leg;
      return {...other,race:{...other.race,conditions:conditions.get(other.race.race_id)||null},track_context_id:trackContextId,entries:leg.entries.map(entry=>{
        if(seen.has(entry.race_entry_id))throw new ExportError('export_duplicate_entry',503);
        seen.add(entry.race_entry_id);
        const {current_signals,...facts}=entry;
        return {...facts,official_start_points:startPoints.get(entry.horse_id)||null,horse_form_index:entry.current_facts.analysis_eligible?(forms.get(entry.horse_id)||null):null};
      })};
    });
    // Keep the market-dependent portion of the driver's UI score out of sports.
    const sports={as_of:collected.asOf,track_contexts:trackContexts,legs,official_person_annual:{driver:Object.fromEntries(providerCache.driver),trainer:Object.fromEntries(providerCache.trainer)},person_form_scope:{start_date:personFormStartDate,max_starts:30,as_of:collected.asOf},
      driver_form_sport:Object.fromEntries([...driverForms].map(([id,form])=>[id,{version:form.version,score:form.marketBlindScore,used_starts:form.usedStarts,requested_starts:form.requestedStarts}])),
      trainer_form:Object.fromEntries([...trainerForms].map(([id,form])=>[id,{version:form.version,score:form.score,used_starts:form.usedStarts,requested_starts:form.requestedStarts,components:form.components}]))};
    stage='sport_validation';
    assertAnalysisPackMarketBlind(sports);
    const betting=marketSeries(market.betting.filter(row=>seen.has(row.race_entry_id)));
    const odds=marketSeries(market.odds.filter(row=>seen.has(row.race_entry_id)),true);
    const encoding=evidenceEncoding();
    const payload={
      contract_version:'kentaurai-round-data-export-v1',
      generated_at:asOf,
      data_mode:env.PREVIEW_DATA_MODE==='synthetic'?'synthetic_preview':'verified_stored_data',
      round:collected.round,
      collection:{status:collectionStatus,analysis_ready:collectionStatus==='complete',first_incomplete_section:firstIncomplete,first_incomplete_reason:firstReason,sections,unavailable_sections:incomplete,rows_read:reader.metrics.rowsRead,rows_written:reader.metrics.rowsWritten,statements:reader.metrics.statements,overload_retries:reader.metrics.overloadRetries,d1_duration_ms:reader.metrics.d1DurationMs,collection_duration_ms:reader.elapsed(),read_budget:limits.rowsRead,statement_budget:limits.statements,time_budget_ms:limits.durationMs},
      reading_guide:{
        sport_first:'Read sports before market. One shared file is not a technically blinded analysis.',
        joins:'race_entry_id joins sports and market; track_context_id refers to sports.track_contexts. Driver/trainer Form tables are keyed by participant ID. Driver Form with historical market expectation belongs to market; sports includes its results-only score.',
        missing:'Check collection.sections first: limited or unavailable sections were not fully read, so null or empty arrays in them are unknown, not zero or proof that evidence does not exist. In completed sections empty arrays mean no qualifying stored rows. Counts/coverage refer to eligible stored evidence, not necessarily complete careers.',
        units:'SEK; distances in metres; rates usually 0–1, market_ownership_percent 0–100; raw provider fields retain provider units; use unit metadata where present.',
        provenance:'As-of official stored observations and derived features; no live refresh. Scratched entries remain in start lists but have no analysis features.',
        evidence_envelope:{contract_version:'kentaurai-evidence-v1',representation:'A metric with evidence_ref retains its value inline, and resolves its other evidence fields from evidence_catalog[evidence_ref] (zero-based index) using the following ordered field names. Other properties remain named fields.',fields:EVIDENCE_FIELDS},
        source_refs:'When source_refs contains catalog_indices, resolve each zero-based index in source_ref_catalog. Empty source_refs arrays remain empty.',
        population_scope:'Track, race-prior and X-Labs population comparisons use the selected track and latest 365 days; national comparisons are not calculated. X-Labs population diagnostics and backoff reference this local population, not a national benchmark. Individual horse X-Labs history is unaffected. Person Form uses up to 30 starts in the same recent 365-day window. Full horse-specific stored history aggregates are unaffected.',
        history:'Full stored safe-history aggregates and selected relevant individual starts, not an unrestricted career database dump. Current/previous calendar-year scopes follow the round date. Age is the latest official reported age with its observation timestamp.'
      },
      player_profile:PLAYER_PROFILE,
      sports,
      market:{...deadline,driver_form_with_historical_market:Object.fromEntries([...driverForms].map(([id,form])=>[id,{version:form.version,score:form.score,used_starts:form.usedStarts,requested_starts:form.requestedStarts,components:form.components}])),source_quality:'normalized_verified_subset',betting,odds,
        coverage:{entries:seen.size,with_betting:sections.market?.status==='complete'?new Set(betting.map(row=>row.race_entry_id)).size:null,with_odds:sections.market?.status==='complete'?new Set(odds.map(row=>row.race_entry_id)).size:null}},
      coverage:{source_families:collected.sourceFamilyCoverage,source_freshness:collected.sourceFreshness,warnings:collected.warnings,
        feature_versions:collected.featureVersions,parser_versions:collected.parserVersions,reconstruction_versions:collected.reconstructionVersions,evidence_contract:collected.evidenceContractVersion},
      evidence_catalog:encoding.catalog,source_ref_catalog:encoding.sourceCatalog
    };
    stage='serialization';
    const content=JSON.stringify(payload,encoding.replacer);
    if(content.length>limits.bytes)throw new ExportError('export_file_too_large',413);
    const bytes=new TextEncoder().encode(content).byteLength;
    if(bytes>limits.bytes)throw new ExportError('export_file_too_large',413);
    if(collectionStatus==='complete'&&reader.elapsed()>=limits.durationMs)throw new ExportError('export_cost_limit',429);
    ok=true;
    const stamp=new Date(asOf).toISOString().replace(/[-:.]/g,'');
    return {content,bytes,collectionStatus,incomplete,firstIncomplete,firstReason,durationMs:reader.elapsed(),coverageSummary:{legs:legs.length,entries:seen.size,horseForm:legs.flatMap(leg=>leg.entries).filter(entry=>entry.horse_form_index?.score!=null).length,driverForm:[...driverForms.values()].filter(form=>form.score!=null).length,trainerForm:[...trainerForms.values()].filter(form=>form.score!=null).length,sections:Object.keys(sections).length},filename:'kentaurai-'+round.game_type+'-'+String(round.round_date).replace(/[^0-9-]/g,'')+'-'+stamp+(collectionStatus==='limited'?'-begransad':'')+'.json',metrics:{...reader.metrics}};
  } catch(error) {
    failureCode=error instanceof ExportError?error.code:'export_data_unavailable';
    failureStage=exportStage(error,stage);failureReason=error instanceof ExportError?failureCode:exportFailureReason(error);
    if(error&&typeof error==='object'){error.exportStage=failureStage;error.exportReason=failureReason;}
    throw error;
  } finally {
    reader.stop();
    await reader.finish();
    const safetyStop=['export_cost_limit','export_read_only_violation','export_usage_unavailable','export_file_too_large'].includes(failureCode);
    console.info(JSON.stringify({event:'d1_cost_operation',operation:'round_data_export',...reader.metrics,durationMs:reader.elapsed(),safetyStop:safetyStop||exportStatus==='limited',safetyWarning:reader.metrics.rowsRead>limits.advisoryRows,ok,exportStatus,unavailableSections,...(failureCode?{failureCode,failureStage,failureReason}:{})}));
  }
}

// A per-isolate single-flight and cooldown complement the authenticated UI.
// No distributed rate limit or database writes are introduced.
let busy=false,lastStartedAt=0,lastFinishedAt=0;
function errorResponse(code,status,detail={}) {
  return new Response(JSON.stringify({error:code,...detail}),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...(status===429?{'retry-after':'30'}:{})}});
}
export async function handleRoundDataExport(request,env) {
  if(request.method!=='GET')return errorResponse('method_not_allowed',405);
  const url=new URL(request.url);
  const keys=[...url.searchParams.keys()];
  const id=url.searchParams.get('round_id');
  if(keys.length!==1||keys[0]!=='round_id'||!id||id.length>240||/[\x00-\x1f\x7f]/.test(id))return errorResponse('invalid_round_id',400);
  const fetchSite=request.headers.get('sec-fetch-site');
  if((fetchSite&&fetchSite!=='same-origin')||request.headers.get('x-kentaurai-export')!=='1')return errorResponse('forbidden',403);
  if(busy||Date.now()-Math.max(lastStartedAt,lastFinishedAt)<30_000)return errorResponse('export_busy',429);
  busy=true;
  lastStartedAt=Date.now();
  try {
    // Reuse the already configured limiter under a distinct key, not the
    // login counter. Fail closed if production's protection is unavailable.
    if(typeof env.APP_LOGIN_RATE_LIMITER?.limit==='function') {
      let decision;
      try{decision=await env.APP_LOGIN_RATE_LIMITER.limit({key:'kentaurai-round-data-export'});}
      catch{return errorResponse('export_rate_limit_unavailable',503);}
      if(decision?.success!==true)return errorResponse('export_busy',429);
    }else if(env.PREVIEW_DATA_MODE!=='synthetic')return errorResponse('export_rate_limit_unavailable',503);
    const result=await buildRoundDataExport(env,id);
    return new Response(result.content,{headers:{
      'content-type':'application/json; charset=utf-8','content-disposition':'attachment; filename="'+result.filename+'"',
      'cache-control':'private, no-store','x-content-type-options':'nosniff',
      'x-export-rows-read':String(result.metrics.rowsRead),'x-export-rows-written':String(result.metrics.rowsWritten),'x-export-legs':String(result.coverageSummary.legs),'x-export-entries':String(result.coverageSummary.entries),'x-export-horse-form':String(result.coverageSummary.horseForm),'x-export-driver-form':String(result.coverageSummary.driverForm),'x-export-trainer-form':String(result.coverageSummary.trainerForm),'x-export-sections':String(result.coverageSummary.sections),'x-export-statements':String(result.metrics.statements),'x-export-duration-ms':String(result.durationMs),'x-export-overload-retries':String(result.metrics.overloadRetries),'x-export-first-incomplete':result.firstIncomplete||'','x-export-first-reason':result.firstReason||'','x-export-bytes':String(result.bytes),'x-export-status':result.collectionStatus,'x-export-unavailable-sections':result.incomplete.join(',')
    }});
  } catch(error) {
    const stage=exportStage(error), reason=error instanceof ExportError?error.code:exportFailureReason(error);
    if(error instanceof ExportError)return errorResponse(error.code,error.status,{stage});
    console.warn('round data export unavailable',stage,reason);
    return errorResponse('export_data_unavailable',503,{stage,reason});
  } finally {lastFinishedAt=Date.now();busy=false;}
}
